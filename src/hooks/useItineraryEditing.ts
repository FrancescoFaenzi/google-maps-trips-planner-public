import { useCallback, useEffect, useState } from 'react';
import {
  AnchorLocation,
  DayItinerary,
  MapListSource,
  SavedPlace,
  TripConfig,
} from '../types/trip';
import { DB_KEYS, dbSet } from '../utils/localDb';
import {
  ClosedStopViolation,
  findBestAlternativeDayForStop,
  findFirstClosedStopInSequence,
  insertStopIntoBestPosition,
  moveStopToSpecificDay,
  recalculateDayTimes,
  reorderStopInDayStops,
} from '../utils/optimizer/manualOperations';
import { resolveEffectiveDayConfig } from '../utils/optimizer/transitAndConfig';
import {
  clampFixedDuration,
  detectFixedStopOverlap,
  getFixedStopEndTime,
  isDayDateLocked,
  snapDurationMinutes,
  upsertFixedStop,
} from '../utils/fixedStops';
import { addMinutesFromClock } from '../utils/timeUtils';
import { AppLanguage, localizeOpeningSummary } from '../i18n/LanguageContext';

export interface PendingManualMove {
  kind: 'reorder' | 'move_to_day' | 'insert_at';
  sourceDayNumber: number;
  stopIndex: number;
  placeId: string;
  placeTitle: string;
  targetStopIndex?: number;
  targetDayNumber?: number;
  insertPlace?: SavedPlace;
  insertAtArrayIndex?: number;
  targetArrivalTime?: string;
  targetDepartureTime?: string;
  violation: ClosedStopViolation;
  violationDayNumber: number;
}

interface UseItineraryEditingParams {
  lang: AppLanguage;
  tx: (it: string, en: string) => string;
  itineraries: DayItinerary[];
  lists: MapListSource[];
  allPlacesRef: React.MutableRefObject<SavedPlace[]>;
  tripConfigRef: React.MutableRefObject<TripConfig>;
  setTripConfig: React.Dispatch<React.SetStateAction<TripConfig>>;
  updateItinerariesPersist: (next: DayItinerary[]) => void;
  persistSinglePlace: (nextAll: SavedPlace[], updatedPlace: SavedPlace) => void;
  persistLists: (next: MapListSource[]) => void;
  showQuickToast: (
    text: string,
    tone?: 'success' | 'error',
    options?: { showLibraryLink?: boolean }
  ) => void;
}

/**
 * Encapsulates all manual itinerary timeline edits (reorder, remove, move across days,
 * cancel/restore break, replace/save Google Maps stop, add stop/hypothesis, duration adjustment).
 * Fixes R3-MAL-4 + R3-PRF-1 by validating opening hours BEFORE saving a new Google Maps place
 * and persisting via O(1) `persistSinglePlace`.
 */
export function useItineraryEditing({
  lang,
  tx,
  itineraries,
  lists,
  allPlacesRef,
  tripConfigRef,
  setTripConfig,
  updateItinerariesPersist,
  persistSinglePlace,
  persistLists,
  showQuickToast,
}: UseItineraryEditingParams) {
  const [pendingManualMove, setPendingManualMove] = useState<PendingManualMove | null>(null);

  // Clear any pending override banner whenever itineraries change
  useEffect(() => {
    setPendingManualMove(null);
  }, [itineraries]);

  const dismissPendingManualMove = useCallback(() => {
    setPendingManualMove(null);
  }, []);

  const guardLockedDay = useCallback(
    (day: DayItinerary | undefined): boolean => {
      if (!day) return false;
      if (isDayDateLocked(tripConfigRef.current.lockedDayDates, day.dateIso)) {
        showQuickToast(
          tx(
            `Il Giorno ${day.dayNumber} è bloccato. Sbloccalo prima di modificare le tappe.`,
            `Day ${day.dayNumber} is locked. Unlock it before editing stops.`
          ),
          'error'
        );
        return true;
      }
      return false;
    },
    [tripConfigRef, showQuickToast, tx]
  );

  const handleReorderStop = useCallback(
    (
      dayNumber: number,
      fromStopIndex: number,
      toStopIndex: number,
      forceOverride = false
    ) => {
      const sourceDay = itineraries.find((d) => d.dayNumber === dayNumber);
      if (!sourceDay || guardLockedDay(sourceDay)) return;

      const fromIdx = fromStopIndex - 1;
      const toIdx = toStopIndex - 1;
      const movedStop = sourceDay.stops[fromIdx];
      const nextStops = reorderStopInDayStops(sourceDay.stops, fromIdx, toIdx);
      if (!movedStop || !nextStops) return;

      if (!forceOverride) {
        const violation = findFirstClosedStopInSequence(
          sourceDay,
          nextStops,
          tripConfigRef.current
        );
        if (violation) {
          const previewDay = recalculateDayTimes(
            { ...sourceDay, stops: nextStops },
            tripConfigRef.current
          );
          const previewStop = previewDay.stops.find(
            (s) => !s.removedState && !s.anchorKind && s.placeId === movedStop.placeId
          );
          setPendingManualMove({
            kind: 'reorder',
            sourceDayNumber: dayNumber,
            stopIndex: fromStopIndex,
            placeId: movedStop.place.id,
            placeTitle: movedStop.place.title,
            targetStopIndex: toStopIndex,
            targetArrivalTime: previewStop?.arrivalTime,
            targetDepartureTime: previewStop?.departureTime,
            violation,
            violationDayNumber: dayNumber,
          });
          return;
        }
      }

      setPendingManualMove(null);
      updateItinerariesPersist(
        itineraries.map((day) =>
          day.dayNumber === dayNumber
            ? recalculateDayTimes({ ...day, stops: nextStops }, tripConfigRef.current)
            : day
        )
      );

      if (forceOverride) {
        showQuickToast(
          tx(
            `«${movedStop.place.title}» spostata manualmente nel Giorno ${dayNumber} (fuori orario confermato).`,
            `"${movedStop.place.title}" manually moved in Day ${dayNumber} (out-of-hours override confirmed).`
          )
        );
      }
    },
    [itineraries, tripConfigRef, tx, showQuickToast, updateItinerariesPersist, guardLockedDay]
  );

  const handleMoveStop = useCallback(
    (dayNumber: number, stopIndex: number, direction: 'up' | 'down') => {
      const sourceDay = itineraries.find((d) => d.dayNumber === dayNumber);
      if (!sourceDay || guardLockedDay(sourceDay)) return;

      const arr = sourceDay.stops;
      const i = stopIndex - 1;
      if (!arr[i] || arr[i].removedState || arr[i].fixedBooking) return;
      if (arr[i].anchorKind === 'morning_start' || arr[i].anchorKind === 'evening_return') return;

      const step = direction === 'up' ? -1 : 1;
      let target = i + step;
      while (target >= 0 && target < arr.length && arr[target].removedState) {
        target += step;
      }
      if (target < 0 || target >= arr.length) return;
      if (
        arr[target]?.anchorKind === 'morning_start' ||
        arr[target]?.anchorKind === 'evening_return'
      ) {
        return;
      }

      handleReorderStop(dayNumber, stopIndex, target + 1, false);
    },
    [itineraries, handleReorderStop, guardLockedDay]
  );

  const handleMoveStopToDay = useCallback(
    (
      sourceDayNumber: number,
      stopIndex: number,
      targetDayNumber: number,
      forceOverride = false
    ) => {
      const sourceDay = itineraries.find((d) => d.dayNumber === sourceDayNumber);
      const targetDay = itineraries.find((d) => d.dayNumber === targetDayNumber);
      const targetStop = sourceDay?.stops[stopIndex - 1];
      if (!sourceDay || !targetDay || !targetStop || targetStop.removedState || targetStop.anchorKind || targetStop.fixedBooking) return;
      if (guardLockedDay(sourceDay) || guardLockedDay(targetDay)) return;

      const existingExcluded = tripConfigRef.current.excludedPlaceIds || [];
      let activeCfg = tripConfigRef.current;
      let shouldPersistCfg = false;
      if (existingExcluded.includes(targetStop.placeId)) {
        activeCfg = {
          ...activeCfg,
          excludedPlaceIds: existingExcluded.filter((id) => id !== targetStop.placeId),
        };
        shouldPersistCfg = true;
      }

      const result = moveStopToSpecificDay({
        itineraries,
        sourceDayNumber,
        stopIndex,
        targetDayNumber,
        config: activeCfg,
        forceOverride,
      });

      if (result.status === 'already_present') {
        showQuickToast(
          tx(
            `«${targetStop.place.title}» è già presente nel Giorno ${targetDayNumber}.`,
            `"${targetStop.place.title}" is already in Day ${targetDayNumber}.`
          )
        );
        return;
      }

      if (result.status === 'conflict' && result.violation) {
        setPendingManualMove({
          kind: 'move_to_day',
          sourceDayNumber,
          stopIndex,
          placeId: targetStop.place.id,
          placeTitle: targetStop.place.title,
          targetDayNumber,
          targetArrivalTime: result.targetArrivalTime,
          targetDepartureTime: result.targetDepartureTime,
          violation: result.violation,
          violationDayNumber: result.violationDayNumber ?? targetDayNumber,
        });
        return;
      }

      if (result.status !== 'moved' || !result.nextItineraries) return;

      if (shouldPersistCfg) {
        tripConfigRef.current = activeCfg;
        setTripConfig(activeCfg);
        void dbSet(DB_KEYS.TRIP_CONFIG, activeCfg);
      }

      setPendingManualMove(null);
      updateItinerariesPersist(result.nextItineraries);
      showQuickToast(
        forceOverride
          ? tx(
              `«${targetStop.place.title}» spostata nel Giorno ${targetDayNumber} (fuori orario confermato).`,
              `"${targetStop.place.title}" moved to Day ${targetDayNumber} (out-of-hours override confirmed).`
            )
          : tx(
              `«${targetStop.place.title}» spostata nel Giorno ${targetDayNumber}.`,
              `"${targetStop.place.title}" moved to Day ${targetDayNumber}.`
            )
      );
    },
    [itineraries, tripConfigRef, setTripConfig, updateItinerariesPersist, showQuickToast, tx, guardLockedDay]
  );

  const handleRemoveStopFromTrip = useCallback(
    (dayNumber: number, stopIndex: number) => {
      const sourceDay = itineraries.find((d) => d.dayNumber === dayNumber);
      const target = sourceDay?.stops[stopIndex - 1];
      if (!sourceDay || !target || target.removedState || target.anchorKind || target.fixedBooking) return;
      if (guardLockedDay(sourceDay)) return;

      const existingExcluded = tripConfigRef.current.excludedPlaceIds || [];
      const nextExcluded = existingExcluded.includes(target.placeId)
        ? existingExcluded
        : [...existingExcluded, target.placeId];
      const nextCfg: TripConfig = {
        ...tripConfigRef.current,
        excludedPlaceIds: nextExcluded,
      };
      tripConfigRef.current = nextCfg;
      setTripConfig(nextCfg);
      void dbSet(DB_KEYS.TRIP_CONFIG, nextCfg);

      const nowIso = new Date().toISOString();
      const nextItineraries = itineraries.map((day) => {
        if (day.dayNumber !== dayNumber) return day;
        const updatedStops = day.stops.map((s, idx) =>
          idx === stopIndex - 1
            ? {
                ...s,
                removedState: {
                  reason: 'removed_from_trip' as const,
                  removedAt: nowIso,
                  originalDurationMinutes: s.durationMinutes,
                },
              }
            : s
        );
        return recalculateDayTimes({ ...day, stops: updatedStops }, nextCfg);
      });

      updateItinerariesPersist(nextItineraries);
      showQuickToast(
        tx(
          `«${target.place.title}» rimossa dal Giorno ${dayNumber} e dal viaggio. Puoi ripristinarla in qualsiasi momento.`,
          `"${target.place.title}" removed from Day ${dayNumber} and from the trip. You can restore it anytime.`
        )
      );
    },
    [itineraries, tripConfigRef, setTripConfig, updateItinerariesPersist, showQuickToast, tx, guardLockedDay]
  );

  const handleMoveStopToAnotherDay = useCallback(
    (dayNumber: number, stopIndex: number) => {
      const sourceDayIndex = itineraries.findIndex((d) => d.dayNumber === dayNumber);
      const sourceDay = sourceDayIndex >= 0 ? itineraries[sourceDayIndex] : undefined;
      const target = sourceDay?.stops[stopIndex - 1];
      if (!sourceDay || !target || target.removedState || target.anchorKind || target.fixedBooking) return;
      if (guardLockedDay(sourceDay)) return;

      const best = findBestAlternativeDayForStop(
        target.place,
        target.durationMinutes,
        sourceDayIndex,
        itineraries,
        tripConfigRef.current
      );

      if (!best) {
        showQuickToast(
          itineraries.length < 2
            ? tx(
                'Serve un viaggio di almeno 2 giorni per spostare automaticamente una tappa.',
                'A trip of at least 2 days is needed to automatically move a stop.'
              )
            : tx(
                `Nessun altro giorno compatibile trovato per «${target.place.title}» (già presente o chiuso negli altri giorni).`,
                `No other compatible day found for "${target.place.title}" (already present or closed on other days).`
              )
        );
        return;
      }

      const existingExcluded = tripConfigRef.current.excludedPlaceIds || [];
      let activeCfg = tripConfigRef.current;
      if (existingExcluded.includes(target.placeId)) {
        activeCfg = {
          ...activeCfg,
          excludedPlaceIds: existingExcluded.filter((id) => id !== target.placeId),
        };
        tripConfigRef.current = activeCfg;
        setTripConfig(activeCfg);
        void dbSet(DB_KEYS.TRIP_CONFIG, activeCfg);
      }

      const nowIso = new Date().toISOString();
      const movedCopy: DayItinerary['stops'][number] = {
        stopIndex: 1,
        placeId: target.placeId,
        place: target.place,
        arrivalTime: '10:00',
        departureTime: '11:00',
        durationMinutes: target.durationMinutes,
        mealSlot: target.mealSlot,
      };

      const nextItineraries = itineraries.map((day, idx) => {
        if (idx === sourceDayIndex) {
          const updatedStops = day.stops.map((s, sIdx) =>
            sIdx === stopIndex - 1
              ? {
                  ...s,
                  removedState: {
                    reason: 'moved_to_day' as const,
                    removedAt: nowIso,
                    targetDayNumber: best.dayNumber,
                    targetDayDateIso: best.dateIso,
                    originalDurationMinutes: s.durationMinutes,
                  },
                }
              : s
          );
          return recalculateDayTimes({ ...day, stops: updatedStops }, activeCfg);
        }

        if (idx === best.targetDayIndex) {
          const insertedStops = insertStopIntoBestPosition(day, movedCopy);
          return recalculateDayTimes({ ...day, stops: insertedStops }, activeCfg);
        }

        return day;
      });

      updateItinerariesPersist(nextItineraries);
      showQuickToast(
        tx(
          `«${target.place.title}» spostata e ottimizzata nel Giorno ${best.dayNumber}.`,
          `"${target.place.title}" moved and optimized into Day ${best.dayNumber}.`
        )
      );
    },
    [itineraries, tripConfigRef, setTripConfig, updateItinerariesPersist, showQuickToast, tx, guardLockedDay]
  );

  const handleCancelMiddayBreakInDay = useCallback(
    (dayNumber: number, stopIndex: number) => {
      const sourceDay = itineraries.find((d) => d.dayNumber === dayNumber);
      const target = sourceDay?.stops[stopIndex - 1];
      if (!sourceDay || !target || target.removedState || target.anchorKind !== 'midday_break') {
        return;
      }
      if (guardLockedDay(sourceDay)) return;

      const eff = resolveEffectiveDayConfig(tripConfigRef.current, sourceDay.dateIso);
      const prevOv = tripConfigRef.current.dayOverrides?.[sourceDay.dateIso] || {};
      const fallbackBreakLoc: AnchorLocation = {
        label: target.place.title,
        address: target.place.address,
        lat: target.place.lat,
        lng: target.place.lng,
        googlePlaceId: target.place.googlePlaceId,
        savedPlaceId: target.place.id,
        googleMapsUrl: target.place.googleMapsUrl,
        source: 'saved',
      };
      const nextCfg: TripConfig = {
        ...tripConfigRef.current,
        dayOverrides: {
          ...(tripConfigRef.current.dayOverrides || {}),
          [sourceDay.dateIso]: {
            ...prevOv,
            dailyAnchors: {
              ...(prevOv.dailyAnchors || {}),
              middayBreak: {
                ...(prevOv.dailyAnchors?.middayBreak || {}),
                location:
                  prevOv.dailyAnchors?.middayBreak?.location ??
                  eff.anchors.middayBreak.location ??
                  fallbackBreakLoc,
                targetTime:
                  prevOv.dailyAnchors?.middayBreak?.targetTime ??
                  eff.anchors.middayBreak.targetTime,
                durationMinutes:
                  prevOv.dailyAnchors?.middayBreak?.durationMinutes ??
                  target.durationMinutes,
                enabled: false,
              },
            },
          },
        },
      };
      tripConfigRef.current = nextCfg;
      setTripConfig(nextCfg);
      void dbSet(DB_KEYS.TRIP_CONFIG, nextCfg);

      const nowIso = new Date().toISOString();
      const nextItineraries = itineraries.map((day) => {
        if (day.dayNumber !== dayNumber) return day;
        const updatedStops = day.stops.map((s, idx) =>
          idx === stopIndex - 1
            ? {
                ...s,
                removedState: {
                  reason: 'cancelled_break' as const,
                  removedAt: nowIso,
                  originalDurationMinutes: s.durationMinutes,
                },
              }
            : s
        );
        return recalculateDayTimes({ ...day, stops: updatedStops }, nextCfg);
      });

      updateItinerariesPersist(nextItineraries);
      showQuickToast(
        tx(
          `Sosta intermedia annullata per il Giorno ${dayNumber}. Puoi ripristinarla direttamente dalla tappa.`,
          `Midday break cancelled for Day ${dayNumber}. You can restore it directly from the stop.`
        )
      );
    },
    [itineraries, tripConfigRef, setTripConfig, updateItinerariesPersist, showQuickToast, tx, guardLockedDay]
  );

  const handleRestoreStop = useCallback(
    (dayNumber: number, stopIndex: number) => {
      const sourceDay = itineraries.find((d) => d.dayNumber === dayNumber);
      const target = sourceDay?.stops[stopIndex - 1];
      if (!sourceDay || !target || !target.removedState) return;
      if (guardLockedDay(sourceDay)) return;

      const { reason, targetDayNumber, targetDayDateIso, originalDurationMinutes } =
        target.removedState;
      let nextCfg = tripConfigRef.current;
      let cfgChanged = false;

      if (reason === 'removed_from_trip') {
        const existingExcluded = nextCfg.excludedPlaceIds || [];
        if (existingExcluded.includes(target.placeId)) {
          nextCfg = {
            ...nextCfg,
            excludedPlaceIds: existingExcluded.filter((id) => id !== target.placeId),
          };
          cfgChanged = true;
        }
      } else if (reason === 'cancelled_break') {
        const eff = resolveEffectiveDayConfig(nextCfg, sourceDay.dateIso);
        const prevOv = nextCfg.dayOverrides?.[sourceDay.dateIso] || {};
        const fallbackBreakLoc: AnchorLocation = {
          label: target.place.title,
          address: target.place.address,
          lat: target.place.lat,
          lng: target.place.lng,
          googlePlaceId: target.place.googlePlaceId,
          savedPlaceId: target.place.id,
          googleMapsUrl: target.place.googleMapsUrl,
          source: 'saved',
        };
        nextCfg = {
          ...nextCfg,
          dayOverrides: {
            ...(nextCfg.dayOverrides || {}),
            [sourceDay.dateIso]: {
              ...prevOv,
              dailyAnchors: {
                ...(prevOv.dailyAnchors || {}),
                middayBreak: {
                  ...(prevOv.dailyAnchors?.middayBreak || {}),
                  location:
                    prevOv.dailyAnchors?.middayBreak?.location ??
                    eff.anchors.middayBreak.location ??
                    fallbackBreakLoc,
                  durationMinutes:
                    originalDurationMinutes ??
                    prevOv.dailyAnchors?.middayBreak?.durationMinutes ??
                    target.durationMinutes,
                  enabled: true,
                },
              },
            },
          },
        };
        cfgChanged = true;
      }

      const candidateRestoredStops = sourceDay.stops.map((s, idx) => {
        if (idx !== stopIndex - 1) return s;
        const restored = {
          ...s,
          durationMinutes: originalDurationMinutes ?? s.durationMinutes,
        };
        delete restored.removedState;
        return restored;
      });
      const restoreViolation = findFirstClosedStopInSequence(
        sourceDay,
        candidateRestoredStops,
        nextCfg
      );
      if (restoreViolation) {
        const localizedSummary =
          localizeOpeningSummary(restoreViolation.summary, lang) || restoreViolation.summary;
        showQuickToast(
          tx(
            `Ripristino bloccato: «${restoreViolation.placeTitle}» andrebbe fuori orario (${restoreViolation.arrivalTime}–${restoreViolation.departureTime}, ${localizedSummary}).`,
            `Restore blocked: "${restoreViolation.placeTitle}" would fall outside opening hours (${restoreViolation.arrivalTime}–${restoreViolation.departureTime}, ${localizedSummary}).`
          ),
          'error'
        );
        return;
      }

      if (cfgChanged) {
        tripConfigRef.current = nextCfg;
        setTripConfig(nextCfg);
        void dbSet(DB_KEYS.TRIP_CONFIG, nextCfg);
      }

      let removedFromOtherDayNum: number | null = null;
      const nextItineraries = itineraries.map((day) => {
        if (day.dayNumber === dayNumber) {
          return recalculateDayTimes({ ...day, stops: candidateRestoredStops }, nextCfg);
        }

        if (reason === 'moved_to_day') {
          const isExpectedDest =
            (targetDayDateIso && day.dateIso === targetDayDateIso) ||
            (targetDayNumber && day.dayNumber === targetDayNumber);
          if (isExpectedDest) {
            const removeIdx = day.stops.findIndex(
              (s) => !s.anchorKind && !s.removedState && s.placeId === target.placeId
            );
            if (removeIdx >= 0) {
              removedFromOtherDayNum = day.dayNumber;
              const remaining = day.stops.filter((_, idx) => idx !== removeIdx);
              return recalculateDayTimes({ ...day, stops: remaining }, nextCfg);
            }
          }
        }

        return day;
      });

      updateItinerariesPersist(nextItineraries);
      if (reason === 'cancelled_break') {
        showQuickToast(
          tx(
            `Sosta intermedia ripristinata nel Giorno ${dayNumber}.`,
            `Midday break restored in Day ${dayNumber}.`
          )
        );
      } else if (reason === 'moved_to_day' && removedFromOtherDayNum) {
        showQuickToast(
          tx(
            `«${target.place.title}» ripristinata nel Giorno ${dayNumber} e rimossa dal Giorno ${removedFromOtherDayNum}.`,
            `"${target.place.title}" restored in Day ${dayNumber} and removed from Day ${removedFromOtherDayNum}.`
          )
        );
      } else {
        showQuickToast(
          tx(
            `«${target.place.title}» ripristinata nel Giorno ${dayNumber}.`,
            `"${target.place.title}" restored in Day ${dayNumber}.`
          )
        );
      }
    },
    [itineraries, tripConfigRef, setTripConfig, updateItinerariesPersist, showQuickToast, lang, tx, guardLockedDay]
  );

  const handleReplaceStopInDay = useCallback(
    (
      dayNumber: number,
      stopIndex: number,
      newPlace: SavedPlace,
      customToastMessage?: string
    ): boolean => {
      const sourceDay = itineraries.find((d) => d.dayNumber === dayNumber);
      const target = sourceDay?.stops[stopIndex - 1];
      if (!sourceDay || !target || target.removedState || target.anchorKind || target.fixedBooking) return false;
      if (guardLockedDay(sourceDay)) return false;

      const nowIso = new Date().toISOString();
      const originalSnapshot = target.replacedOriginal || {
        placeId: target.placeId,
        place: target.place,
        durationMinutes: target.durationMinutes,
        dwellRationale: target.dwellRationale,
        mealSlot: target.mealSlot,
        replacedAt: nowIso,
      };

      const nextDuration = target.mealSlot
        ? snapDurationMinutes(target.durationMinutes, 300)
        : snapDurationMinutes(
            tripConfigRef.current.lockedStopDurations?.[newPlace.id] ??
              newPlace.suggestedDurationMinutes ??
              target.durationMinutes ??
              60,
            300
          );

      const candidateStops = sourceDay.stops.map((s, idx) => {
        if (idx !== stopIndex - 1) return s;
        return {
          ...s,
          placeId: newPlace.id,
          place: newPlace,
          durationMinutes: nextDuration,
          dwellRationale: undefined,
          mealSlot: target.mealSlot,
          replacedOriginal: originalSnapshot,
        };
      });

      const violation = findFirstClosedStopInSequence(
        sourceDay,
        candidateStops,
        tripConfigRef.current
      );
      if (violation) {
        const localizedSummary = localizeOpeningSummary(violation.summary, lang) || violation.summary;
        showQuickToast(
          tx(
            `Sostituzione bloccata: «${violation.placeTitle}» andrebbe fuori orario (${violation.arrivalTime}–${violation.departureTime}, ${localizedSummary}).`,
            `Replacement blocked: "${violation.placeTitle}" would fall outside opening hours (${violation.arrivalTime}–${violation.departureTime}, ${localizedSummary}).`
          ),
          'error'
        );
        return false;
      }

      const existingExcluded = tripConfigRef.current.excludedPlaceIds || [];
      let activeCfg = tripConfigRef.current;
      if (existingExcluded.includes(newPlace.id)) {
        activeCfg = {
          ...activeCfg,
          excludedPlaceIds: existingExcluded.filter((id) => id !== newPlace.id),
        };
        tripConfigRef.current = activeCfg;
        setTripConfig(activeCfg);
        void dbSet(DB_KEYS.TRIP_CONFIG, activeCfg);
      }

      const nextItineraries = itineraries.map((day) =>
        day.dayNumber === dayNumber
          ? recalculateDayTimes({ ...day, stops: candidateStops }, activeCfg)
          : day
      );

      updateItinerariesPersist(nextItineraries);
      showQuickToast(
        customToastMessage ||
          tx(
            `Tappa sostituita con «${newPlace.title}». Orari del Giorno ${dayNumber} aggiornati.`,
            `Stop replaced with "${newPlace.title}". Day ${dayNumber} schedule updated.`
          )
      );
      return true;
    },
    [itineraries, tripConfigRef, setTripConfig, updateItinerariesPersist, showQuickToast, lang, tx, guardLockedDay]
  );

  // R3-MAL-4 & R3-PRF-1: Validate opening hours via handleReplaceStopInDay BEFORE persisting
  // the new place, and persist via O(1) `persistSinglePlace` instead of rewriting the full catalog.
  const handleSaveMapsPlaceAndReplaceStop = useCallback(
    (dayNumber: number, stopIndex: number, newPlace: SavedPlace) => {
      const existing = allPlacesRef.current.find(
        (p) =>
          p.id === newPlace.id ||
          (Boolean(newPlace.googlePlaceId) && p.googlePlaceId === newPlace.googlePlaceId)
      );

      const candidatePlace: SavedPlace = existing || { ...newPlace, isCustomAdded: true };

      const replaced = handleReplaceStopInDay(
        dayNumber,
        stopIndex,
        candidatePlace,
        existing
          ? tx(
              `«${candidatePlace.title}» era già nei Luoghi salvati ed è stata inserita nel Giorno ${dayNumber}.`,
              `"${candidatePlace.title}" was already in Saved Places and has been inserted into Day ${dayNumber}.`
            )
          : tx(
              `«${candidatePlace.title}» salvata nei Luoghi salvati e inserita nel Giorno ${dayNumber}.`,
              `"${candidatePlace.title}" saved to Saved Places and inserted into Day ${dayNumber}.`
            )
      );

      if (!replaced || existing) return;

      const nextAllPlaces = [candidatePlace, ...allPlacesRef.current];
      persistSinglePlace(nextAllPlaces, candidatePlace);

      if (candidatePlace.listIds.length > 0) {
        const addedListSet = new Set(candidatePlace.listIds);
        const nextLists = lists.map((l) =>
          addedListSet.has(l.id) ? { ...l, itemCount: (l.itemCount || 0) + 1 } : l
        );
        persistLists(nextLists);
      }
    },
    [allPlacesRef, lists, handleReplaceStopInDay, persistSinglePlace, persistLists, tx]
  );

  const handleRestoreReplacedStop = useCallback(
    (dayNumber: number, stopIndex: number) => {
      const sourceDay = itineraries.find((d) => d.dayNumber === dayNumber);
      const target = sourceDay?.stops[stopIndex - 1];
      if (!sourceDay || !target || !target.replacedOriginal) return;
      if (guardLockedDay(sourceDay)) return;

      const orig = target.replacedOriginal;
      const candidateStops = sourceDay.stops.map((s, idx) => {
        if (idx !== stopIndex - 1) return s;
        const restored = {
          ...s,
          placeId: orig.placeId,
          place: orig.place,
          durationMinutes: orig.durationMinutes,
          dwellRationale: orig.dwellRationale,
          mealSlot: orig.mealSlot,
        };
        delete restored.replacedOriginal;
        return restored;
      });

      const violation = findFirstClosedStopInSequence(
        sourceDay,
        candidateStops,
        tripConfigRef.current
      );
      if (violation) {
        const localizedSummary = localizeOpeningSummary(violation.summary, lang) || violation.summary;
        showQuickToast(
          tx(
            `Ripristino bloccato: «${violation.placeTitle}» andrebbe fuori orario (${violation.arrivalTime}–${violation.departureTime}, ${localizedSummary}).`,
            `Restore blocked: "${violation.placeTitle}" would fall outside opening hours (${violation.arrivalTime}–${violation.departureTime}, ${localizedSummary}).`
          ),
          'error'
        );
        return;
      }

      const nextItineraries = itineraries.map((day) =>
        day.dayNumber === dayNumber
          ? recalculateDayTimes({ ...day, stops: candidateStops }, tripConfigRef.current)
          : day
      );

      updateItinerariesPersist(nextItineraries);
      showQuickToast(
        tx(
          `Ripristinata la tappa originale «${orig.place.title}» nel Giorno ${dayNumber}.`,
          `Restored original stop "${orig.place.title}" in Day ${dayNumber}.`
        )
      );
    },
    [itineraries, tripConfigRef, updateItinerariesPersist, showQuickToast, lang, tx, guardLockedDay]
  );

  const handleAddStopToDay = useCallback(
    (
      dayNumber: number,
      place: SavedPlace,
      insertAtArrayIndex?: number,
      forceOverride = false
    ) => {
      const sourceDay = itineraries.find((d) => d.dayNumber === dayNumber);
      if (!sourceDay || guardLockedDay(sourceDay)) return;

      const alreadyInDay = sourceDay.stops.some(
        (s) => !s.removedState && !s.anchorKind && (s.placeId === place.id || s.place.id === place.id)
      );
      if (alreadyInDay) {
        showQuickToast(
          tx(
            `«${place.title}» è già presente nel Giorno ${dayNumber}.`,
            `"${place.title}" is already in Day ${dayNumber}.`
          )
        );
        return;
      }

      const lockedDur = tripConfigRef.current.lockedStopDurations?.[place.id];
      const baseDur = snapDurationMinutes(lockedDur ?? place.suggestedDurationMinutes ?? 60, 300);

      const newStop = {
        stopIndex: sourceDay.stops.length + 1,
        placeId: place.id,
        place,
        arrivalTime: '14:00',
        departureTime: addMinutesFromClock('14:00', baseDur).hhmm,
        durationMinutes: baseDur,
      };
      const arr = [...sourceDay.stops];
      let morningIdx = -1;
      let eveningIdx = -1;
      for (let idx = 0; idx < arr.length; idx++) {
        if (arr[idx].anchorKind === 'morning_start' && !arr[idx].removedState) {
          morningIdx = idx;
        }
        if (arr[idx].anchorKind === 'evening_return' && !arr[idx].removedState) {
          eveningIdx = idx;
        }
      }

      const minAllowedIdx = morningIdx >= 0 ? morningIdx + 1 : 0;
      const maxAllowedIdx = eveningIdx >= 0 ? eveningIdx : arr.length;

      let chosenInsertIdx = maxAllowedIdx;
      if (typeof insertAtArrayIndex === 'number' && Number.isFinite(insertAtArrayIndex)) {
        chosenInsertIdx = Math.max(minAllowedIdx, Math.min(maxAllowedIdx, Math.round(insertAtArrayIndex)));
      }
      arr.splice(chosenInsertIdx, 0, newStop);

      if (!forceOverride) {
        const violation = findFirstClosedStopInSequence(sourceDay, arr, tripConfigRef.current);
        if (violation) {
          const previewDay = recalculateDayTimes(
            { ...sourceDay, stops: arr },
            tripConfigRef.current
          );
          const previewStop = previewDay.stops.find(
            (s) => !s.removedState && !s.anchorKind && s.placeId === place.id
          );
          setPendingManualMove({
            kind: 'insert_at',
            sourceDayNumber: dayNumber,
            stopIndex: chosenInsertIdx + 1,
            placeId: place.id,
            placeTitle: place.title,
            targetDayNumber: dayNumber,
            insertPlace: place,
            insertAtArrayIndex: chosenInsertIdx,
            targetArrivalTime: previewStop?.arrivalTime,
            targetDepartureTime: previewStop?.departureTime,
            violation,
            violationDayNumber: dayNumber,
          });
          return;
        }
      }

      const existingExcluded = tripConfigRef.current.excludedPlaceIds || [];
      let activeCfg = tripConfigRef.current;
      if (existingExcluded.includes(place.id)) {
        activeCfg = {
          ...activeCfg,
          excludedPlaceIds: existingExcluded.filter((id) => id !== place.id),
        };
        tripConfigRef.current = activeCfg;
        setTripConfig(activeCfg);
        void dbSet(DB_KEYS.TRIP_CONFIG, activeCfg);
      }

      setPendingManualMove(null);
      updateItinerariesPersist(
        itineraries.map((day) =>
          day.dayNumber === dayNumber ? recalculateDayTimes({ ...day, stops: arr }, activeCfg) : day
        )
      );
      showQuickToast(
        forceOverride
          ? tx(
              `«${place.title}» inserita nel Giorno ${dayNumber} (fuori orario confermato).`,
              `"${place.title}" inserted into Day ${dayNumber} (out-of-hours override confirmed).`
            )
          : tx(
              `«${place.title}» inserita nel Giorno ${dayNumber}.`,
              `"${place.title}" inserted into Day ${dayNumber}.`
            )
      );
    },
    [itineraries, tripConfigRef, setTripConfig, updateItinerariesPersist, showQuickToast, tx, guardLockedDay]
  );

  const confirmPendingManualMove = useCallback(() => {
    if (!pendingManualMove) return;
    if (
      pendingManualMove.kind === 'reorder' &&
      typeof pendingManualMove.targetStopIndex === 'number'
    ) {
      handleReorderStop(
        pendingManualMove.sourceDayNumber,
        pendingManualMove.stopIndex,
        pendingManualMove.targetStopIndex,
        true
      );
      return;
    }
    if (
      pendingManualMove.kind === 'move_to_day' &&
      typeof pendingManualMove.targetDayNumber === 'number'
    ) {
      handleMoveStopToDay(
        pendingManualMove.sourceDayNumber,
        pendingManualMove.stopIndex,
        pendingManualMove.targetDayNumber,
        true
      );
      return;
    }
    if (
      pendingManualMove.kind === 'insert_at' &&
      pendingManualMove.insertPlace
    ) {
      handleAddStopToDay(
        pendingManualMove.sourceDayNumber,
        pendingManualMove.insertPlace,
        pendingManualMove.insertAtArrayIndex,
        true
      );
    }
  }, [pendingManualMove, handleReorderStop, handleMoveStopToDay, handleAddStopToDay]);

  const handleAddHypothesisToDay = useCallback(
    (dayNumber: number, place: SavedPlace, overlapWithStopIndex?: number) => {
      const sourceDay = itineraries.find((d) => d.dayNumber === dayNumber);
      if (!sourceDay || guardLockedDay(sourceDay)) return;

      const dur = snapDurationMinutes(place.suggestedDurationMinutes || 60, 300);
      const arr = [...sourceDay.stops];

      if (overlapWithStopIndex !== undefined) {
        const targetIdx = overlapWithStopIndex - 1;
        const targetStop = arr[targetIdx];
        if (!targetStop || targetStop.removedState) return;
        const hypothesisStop: DayItinerary['stops'][number] = {
          stopIndex: targetIdx + 2,
          placeId: place.id,
          place,
          arrivalTime: targetStop.arrivalTime,
          departureTime: addMinutesFromClock(targetStop.arrivalTime, dur).hhmm,
          durationMinutes: dur,
          isHypothesis: true,
          overlapsWithStopTitle: targetStop.place.title,
        };
        arr.splice(targetIdx + 1, 0, hypothesisStop);

        updateItinerariesPersist(
          itineraries.map((day) =>
            day.dayNumber === dayNumber
              ? recalculateDayTimes({ ...day, stops: arr }, tripConfigRef.current)
              : day
          )
        );
        showQuickToast(
          tx(
            `Ipotesi «${place.title}» affiancata in fascia a «${targetStop.place.title}» (sempre rimovibile).`,
            `Option "${place.title}" placed alongside "${targetStop.place.title}" (removable anytime).`
          )
        );
        return;
      }

      const hypothesisStop: DayItinerary['stops'][number] = {
        stopIndex: arr.length + 1,
        placeId: place.id,
        place,
        arrivalTime: '14:00',
        departureTime: addMinutesFromClock('14:00', dur).hhmm,
        durationMinutes: dur,
        isHypothesis: true,
      };
      let eveningIdx = -1;
      for (let idx = arr.length - 1; idx >= 0; idx--) {
        if (arr[idx].anchorKind === 'evening_return' && !arr[idx].removedState) {
          eveningIdx = idx;
          break;
        }
      }
      if (eveningIdx >= 0) {
        arr.splice(eveningIdx, 0, hypothesisStop);
      } else {
        arr.push(hypothesisStop);
      }

      const violation = findFirstClosedStopInSequence(sourceDay, arr, tripConfigRef.current);
      if (violation) {
        showQuickToast(
          tx(
            `Inserimento sequenziale bloccato: «${violation.placeTitle}» andrebbe fuori orario (${violation.arrivalTime}–${violation.departureTime}). Usa "Affianca a una tappa" per sovrapporla senza spostare gli orari.`,
            `Sequential insertion blocked: "${violation.placeTitle}" would fall outside opening hours (${violation.arrivalTime}–${violation.departureTime}). Use "Pair with a stop" to overlap it without shifting times.`
          ),
          'error'
        );
        return;
      }

      updateItinerariesPersist(
        itineraries.map((day) =>
          day.dayNumber === dayNumber
            ? recalculateDayTimes({ ...day, stops: arr }, tripConfigRef.current)
            : day
        )
      );
      showQuickToast(
        tx(
          `Ipotesi «${place.title}» aggiunta al Giorno ${dayNumber} (orari non pubblicati, rimovibile in 1 clic).`,
          `Option "${place.title}" added to Day ${dayNumber} (unpublished hours, 1-click removable).`
        )
      );
    },
    [itineraries, tripConfigRef, updateItinerariesPersist, showQuickToast, tx, guardLockedDay]
  );

  const handleRemoveHypothesisStop = useCallback(
    (dayNumber: number, stopIndex: number) => {
      const sourceDay = itineraries.find((d) => d.dayNumber === dayNumber);
      const target = sourceDay?.stops[stopIndex - 1];
      if (!sourceDay || !target || guardLockedDay(sourceDay)) return;

      const remaining = sourceDay.stops.filter((_, idx) => idx !== stopIndex - 1);
      updateItinerariesPersist(
        itineraries.map((day) =>
          day.dayNumber === dayNumber
            ? recalculateDayTimes({ ...day, stops: remaining }, tripConfigRef.current)
            : day
        )
      );
      showQuickToast(
        tx(
          `Ipotesi «${target.place.title}» rimossa dal Giorno ${dayNumber}.`,
          `Option "${target.place.title}" removed from Day ${dayNumber}.`
        )
      );
    },
    [itineraries, tripConfigRef, updateItinerariesPersist, showQuickToast, tx, guardLockedDay]
  );

  const handleAdjustDuration = useCallback(
    (dayNumber: number, stopIndex: number, deltaMinutes: number) => {
      const sourceDay = itineraries.find((d) => d.dayNumber === dayNumber);
      if (!sourceDay || guardLockedDay(sourceDay)) return;
      const targetStop = sourceDay.stops[stopIndex - 1];
      if (!targetStop || targetStop.removedState) return;

      let activeCfg = tripConfigRef.current;
      let syncedFixedBooking = targetStop.fixedBooking;

      if (
        !targetStop.anchorKind &&
        !syncedFixedBooking &&
        activeCfg.lockedStopDurations?.[targetStop.placeId] !== undefined
      ) {
        showQuickToast(
          tx(
            'La durata di questa tappa è bloccata. Sbloccala prima di modificarla.',
            'This stop duration is locked. Unlock it before changing it.'
          ),
          'error'
        );
        return;
      }

      if (syncedFixedBooking) {
        const nextDur = clampFixedDuration(targetStop.durationMinutes + deltaMinutes);
        const overlap = detectFixedStopOverlap(activeCfg.fixedStops, {
          placeId: targetStop.placeId,
          dateIso: sourceDay.dateIso,
          startTime: syncedFixedBooking.startTime,
          durationMinutes: nextDur,
        });
        if (overlap) {
          showQuickToast(
            tx(
              `Durata bloccata: si sovrapporrebbe alla tappa fissata «${overlap.placeSnapshot.title}» (${overlap.startTime}–${getFixedStopEndTime(overlap)}).`,
              `Duration blocked: it would overlap fixed stop "${overlap.placeSnapshot.title}" (${overlap.startTime}–${getFixedStopEndTime(overlap)}).`
            ),
            'error'
          );
          return;
        }
        const updatedBooking = {
          ...syncedFixedBooking,
          durationMinutes: nextDur,
          lockedAt: new Date().toISOString(),
          placeSnapshot: targetStop.place,
        };
        syncedFixedBooking = updatedBooking;
        activeCfg = {
          ...activeCfg,
          fixedStops: upsertFixedStop(activeCfg.fixedStops, updatedBooking),
        };
      }

      let syncedMidday: { dateIso: string; durationMinutes: number } | null = null;
      const arr = sourceDay.stops.map((s, idx) => {
        if (idx !== stopIndex - 1) return s;
        if (s.anchorKind === 'midday_break') {
          const nextDur = snapDurationMinutes(s.durationMinutes + deltaMinutes, 240);
          syncedMidday = { dateIso: sourceDay.dateIso, durationMinutes: nextDur };
          return { ...s, durationMinutes: nextDur };
        }
        if (syncedFixedBooking) {
          return {
            ...s,
            durationMinutes: syncedFixedBooking.durationMinutes,
            fixedBooking: syncedFixedBooking,
          };
        }
        return {
          ...s,
          durationMinutes: snapDurationMinutes(s.durationMinutes + deltaMinutes, 300),
        };
      });

      const violation = findFirstClosedStopInSequence(sourceDay, arr, activeCfg);
      if (violation) {
        const localizedSummary = localizeOpeningSummary(violation.summary, lang) || violation.summary;
        showQuickToast(
          tx(
            `Durata bloccata: «${violation.placeTitle}» andrebbe fuori orario (${violation.arrivalTime}–${violation.departureTime}, ${localizedSummary}).`,
            `Duration change blocked: "${violation.placeTitle}" would fall outside opening hours (${violation.arrivalTime}–${violation.departureTime}, ${localizedSummary}).`
          ),
          'error'
        );
        return;
      }

      if (targetStop.fixedBooking) {
        tripConfigRef.current = activeCfg;
        setTripConfig(activeCfg);
        void dbSet(DB_KEYS.TRIP_CONFIG, activeCfg);
      }

      updateItinerariesPersist(
        itineraries.map((day) =>
          day.dayNumber === dayNumber
            ? recalculateDayTimes({ ...day, stops: arr }, activeCfg)
            : day
        )
      );

      if (syncedMidday) {
        const { dateIso, durationMinutes } = syncedMidday;
        const prevOv = activeCfg.dayOverrides?.[dateIso] || {};
        const nextCfg: TripConfig = {
          ...activeCfg,
          dayOverrides: {
            ...(activeCfg.dayOverrides || {}),
            [dateIso]: {
              ...prevOv,
              dailyAnchors: {
                ...(prevOv.dailyAnchors || {}),
                middayBreak: {
                  ...(prevOv.dailyAnchors?.middayBreak || {}),
                  enabled: true,
                  durationMinutes,
                },
              },
            },
          },
        };
        tripConfigRef.current = nextCfg;
        setTripConfig(nextCfg);
        void dbSet(DB_KEYS.TRIP_CONFIG, nextCfg);
      }
    },
    [itineraries, tripConfigRef, setTripConfig, updateItinerariesPersist, showQuickToast, lang, tx, guardLockedDay]
  );

  return {
    pendingManualMove,
    dismissPendingManualMove,
    confirmPendingManualMove,
    handleReorderStop,
    handleMoveStop,
    handleMoveStopToDay,
    handleRemoveStopFromTrip,
    handleMoveStopToAnotherDay,
    handleCancelMiddayBreakInDay,
    handleRestoreStop,
    handleReplaceStopInDay,
    handleSaveMapsPlaceAndReplaceStop,
    handleRestoreReplacedStop,
    handleAddStopToDay,
    handleAddHypothesisToDay,
    handleRemoveHypothesisStop,
    handleAdjustDuration,
  };
}
