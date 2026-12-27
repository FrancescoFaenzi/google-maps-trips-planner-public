import { Dispatch, MutableRefObject, SetStateAction, useCallback } from 'react';
import {
  AnchorLocation,
  BoundingBox,
  DayItinerary,
  DayOverrideConfig,
  FixedStopBooking,
  GroupMember,
  LatLngPoint,
  MapListSource,
  PlaceRole,
  SavedGroupSnapshot,
  SavedPlace,
  TripConfig,
} from '../types/trip';
import { DEFAULT_TRAVEL_GROUP } from '../data/defaultLists';
import { DB_KEYS, dbDeleteKey, dbSet } from '../utils/localDb';
import {
  computePolygonBounds,
  computePolygonCenter,
  filterPlacesByArea,
} from '../utils/spatialClusters';
import {
  addOrMovePlaceIntoDayAndOptimize,
  applyFixedStopToItineraries,
  applyGroupPreferencesToConfig,
  calculateDistanceMeters,
  hasCustomDayOverride,
  optimizeSingleDay,
} from '../utils/tripOptimizer';
import {
  FixedStopOptimizeScope,
  detectFixedStopOverlap,
  getFixedStopEndTime,
  getFixedStopsForDate,
  isDayDateLocked,
  removeFixedStop,
  snapDurationMinutes,
  upsertFixedStop,
} from '../utils/fixedStops';
import { recalculateDayTimes } from '../utils/optimizer/manualOperations';
import {
  applyAnchorLocationPatch,
  createInitialTripConfig,
  getAnchorSlotName,
} from '../utils/tripConfigHelpers';
import { clampEndDate, getDateRangeIso } from '../utils/openingHours';
import { ActiveTab } from '../components/Navbar';
import { PlaceEnrichmentUpdate } from '../components/MapView';
import { AnchorPickRequest } from '../components/TripPlannerView';
import { AnchorSlotTarget } from '../components/DailyAnchorsPanel';
import { AppLanguage } from '../i18n/LanguageContext';

export interface MustSeeRecalcPromptState {
  placeId: string;
  placeTitle: string;
  isNowMustSee: boolean;
  dayNumber: number;
}

interface UseWorkspaceActionsParams {
  lang: AppLanguage;
  langRef: MutableRefObject<AppLanguage>;
  tx: (it: string, en: string) => string;
  lists: MapListSource[];
  allPlaces: SavedPlace[];
  areaPlaces: SavedPlace[];
  members: GroupMember[];
  savedGroups: SavedGroupSnapshot[];
  tripConfig: TripConfig;
  itineraries: DayItinerary[];
  enabledListIds: string[];
  activeDayNumber: number;
  anchorPickRequest: AnchorPickRequest | null;
  allPlacesRef: MutableRefObject<SavedPlace[]>;
  tripConfigRef: MutableRefObject<TripConfig>;
  membersRef: MutableRefObject<GroupMember[]>;
  enabledListIdsRef: MutableRefObject<string[]>;
  itinerariesRef: MutableRefObject<DayItinerary[]>;
  itinerarySnapshotLockedRef: MutableRefObject<boolean>;
  cancelAllBackgroundTasks: () => void;
  setActiveTab: Dispatch<SetStateAction<ActiveTab>>;
  setSelectedPlaceId: Dispatch<SetStateAction<string | null>>;
  setTripConfig: Dispatch<SetStateAction<TripConfig>>;
  setItineraries: Dispatch<SetStateAction<DayItinerary[]>>;
  setAnchorPickRequest: Dispatch<SetStateAction<AnchorPickRequest | null>>;
  setMustSeeRecalcPrompt: Dispatch<SetStateAction<MustSeeRecalcPromptState | null>>;
  persistLists: (next: MapListSource[]) => void;
  persistMembers: (next: GroupMember[]) => void;
  persistSavedGroups: (next: SavedGroupSnapshot[]) => void;
  persistPlacesDelta: (nextAll: SavedPlace[], changedPlaces: SavedPlace[]) => void;
  persistSinglePlace: (nextAll: SavedPlace[], updatedPlace: SavedPlace) => void;
  regenerateItineraryForArea: (
    placesForArea: SavedPlace[],
    nextConfig: TripConfig,
    activeMembers?: GroupMember[],
    activeEnabledIds?: string[]
  ) => void;
  showQuickToast: (
    text: string,
    tone?: 'success' | 'error',
    options?: { showLibraryLink?: boolean }
  ) => void;
  onResetTableColumns?: () => void;
}

export function useWorkspaceActions({
  lang,
  langRef,
  tx,
  lists,
  allPlaces,
  areaPlaces,
  members,
  savedGroups,
  tripConfig,
  itineraries,
  enabledListIds,
  activeDayNumber,
  anchorPickRequest,
  allPlacesRef,
  tripConfigRef,
  membersRef,
  enabledListIdsRef,
  itinerariesRef,
  itinerarySnapshotLockedRef,
  cancelAllBackgroundTasks,
  setActiveTab,
  setSelectedPlaceId,
  setTripConfig,
  setItineraries,
  setAnchorPickRequest,
  setMustSeeRecalcPrompt,
  persistLists,
  persistMembers,
  persistSavedGroups,
  persistPlacesDelta,
  persistSinglePlace,
  regenerateItineraryForArea,
  showQuickToast,
  onResetTableColumns,
}: UseWorkspaceActionsParams) {
  // Destination handlers
  const handleSelectCustomPlace = (payload: {
    name: string;
    center: { lat: number; lng: number };
    bounds?: BoundingBox;
    areaType: 'city' | 'region' | 'country';
  }) => {
    setSelectedPlaceId(null);
    cancelAllBackgroundTasks();

    const nextConfig: TripConfig = {
      ...tripConfig,
      title: payload.name,
      destination: payload.name,
      destinationCenter: payload.center,
      destinationBounds: payload.bounds,
      areaType: payload.areaType,
      customPolygon: undefined,
      dailyAnchors: undefined,
      excludedPlaceIds: undefined,
      variationSeed: 0,
      dayOverrides: {},
    };
    const nextArea = filterPlacesByArea(
      allPlaces,
      payload.center,
      payload.bounds,
      payload.areaType
    );
    regenerateItineraryForArea(nextArea, nextConfig);
  };

  const handlePlanFromVisibleArea = (
    bounds: BoundingBox,
    center: { lat: number; lng: number }
  ) => {
    setSelectedPlaceId(null);
    cancelAllBackgroundTasks();

    const spreadKm =
      calculateDistanceMeters(bounds.south, bounds.west, bounds.north, bounds.east) / 1000;
    const areaType: 'city' | 'region' | 'country' =
      spreadKm > 250 ? 'country' : spreadKm > 40 ? 'region' : 'city';

    const nextArea = filterPlacesByArea(allPlaces, center, bounds, areaType);
    const nextConfig: TripConfig = {
      ...tripConfig,
      title: tx(`Area mappa (${nextArea.length} pin)`, `Map area (${nextArea.length} pins)`),
      destination: tx(
        `Area mappa (${center.lat.toFixed(2)}, ${center.lng.toFixed(2)})`,
        `Map area (${center.lat.toFixed(2)}, ${center.lng.toFixed(2)})`
      ),
      destinationCenter: center,
      destinationBounds: bounds,
      areaType,
      customPolygon: undefined,
      variationSeed: 0,
      dayOverrides: {},
    };

    regenerateItineraryForArea(nextArea, nextConfig);
    setActiveTab('planner');
  };

  const handleApplyCustomPolygon = (polygon: LatLngPoint[]) => {
    if (!polygon || polygon.length < 3) return;
    setSelectedPlaceId(null);
    cancelAllBackgroundTasks();

    const polyBounds = computePolygonBounds(polygon);
    const polyCenter = computePolygonCenter(polygon);
    const baseDestName =
      tripConfig.destination.replace(/\s*\((?:Lazo|Lasso)\)$/i, '').trim() ||
      tx('Sottoarea', 'Sub-area');
    const lassoSuffix = tx('(Lazo)', '(Lasso)');
    const nextArea = filterPlacesByArea(
      allPlaces,
      polyCenter,
      polyBounds,
      tripConfig.areaType || 'city',
      polygon
    );

    const nextConfig: TripConfig = {
      ...tripConfig,
      title: `${baseDestName} ${lassoSuffix}`,
      destination: `${baseDestName} ${lassoSuffix}`,
      destinationCenter: polyCenter,
      destinationBounds: polyBounds,
      customPolygon: polygon,
      variationSeed: 0,
      dayOverrides: {},
    };

    regenerateItineraryForArea(nextArea, nextConfig);
    showQuickToast(
      tx(
        `Sottoarea Lazo applicata (${nextArea.length} luoghi nel perimetro). Itinerario aggiornato.`,
        `Lasso sub-area applied (${nextArea.length} places inside perimeter). Itinerary updated.`
      )
    );
  };

  const handleClearCustomPolygon = () => {
    cancelAllBackgroundTasks();
    const cleanDest =
      tripConfig.destination.replace(/\s*\((?:Lazo|Lasso)\)$/i, '').trim() ||
      tripConfig.destination;
    const nextConfig: TripConfig = {
      ...tripConfig,
      title: cleanDest,
      destination: cleanDest,
      customPolygon: undefined,
      variationSeed: 0,
    };
    const nextArea = filterPlacesByArea(
      allPlaces,
      nextConfig.destinationCenter,
      nextConfig.destinationBounds,
      nextConfig.areaType || 'city'
    );
    regenerateItineraryForArea(nextArea, nextConfig);
    showQuickToast(
      tx(
        'Sottoarea Lazo rimossa: ripristinato il perimetro della destinazione.',
        'Lasso sub-area removed: destination perimeter restored.'
      )
    );
  };

  // Global criteria update (preserves existing per-day overrides for customized days)
  const handleUpdateConfig = (nextConfig: TripConfig) => {
    regenerateItineraryForArea(areaPlaces, nextConfig);
  };

  // Start Date / End Date change (1-30 days inclusive; keeps overrides for dates still within range)
  const handleUpdateDates = (newStart: string, newEnd: string) => {
    const clampedEnd = clampEndDate(newStart, newEnd);
    const validDates = new Set(getDateRangeIso(newStart, clampedEnd));
    const prunedOverrides: Record<string, DayOverrideConfig> = {};
    for (const [iso, ov] of Object.entries(tripConfig.dayOverrides || {})) {
      if (validDates.has(iso)) {
        prunedOverrides[iso] = ov;
      }
    }
    const nextConfig: TripConfig = {
      ...tripConfig,
      startDate: newStart,
      endDate: clampedEnd,
      daysCount: validDates.size,
      dayOverrides: prunedOverrides,
    };
    regenerateItineraryForArea(areaPlaces, nextConfig);
  };

  // Per-day override update -> re-optimizes ONLY that specific day and protects against background wipe
  const handleUpdateDayOverride = (dateIso: string, patch: Partial<DayOverrideConfig>) => {
    if (isDayDateLocked(tripConfigRef.current.lockedDayDates, dateIso)) {
      showQuickToast(
        tx(
          'Questa giornata è bloccata. Sbloccala prima di modificarne i criteri.',
          'This day is locked. Unlock it before changing its criteria.'
        ),
        'error'
      );
      return;
    }
    const prevOv = tripConfig.dayOverrides?.[dateIso] || {};
    const nextOv: DayOverrideConfig = { ...prevOv, ...patch };
    const nextOverrides = { ...(tripConfig.dayOverrides || {}) };
    if (!hasCustomDayOverride(nextOv) && nextOv.variationSeed === undefined) {
      delete nextOverrides[dateIso];
    } else {
      nextOverrides[dateIso] = nextOv;
    }
    const nextConfig: TripConfig = {
      ...tripConfig,
      enabledListIds,
      dayOverrides: nextOverrides,
    };

    const targetIdx = itineraries.findIndex((d) => d.dateIso === dateIso);
    tripConfigRef.current = nextConfig;
    setTripConfig(nextConfig);
    void dbSet(DB_KEYS.TRIP_CONFIG, nextConfig);

    if (targetIdx >= 0) {
      const updatedPlan = optimizeSingleDay(
        areaPlaces,
        members,
        nextConfig,
        itineraries,
        targetIdx
      );
      itinerarySnapshotLockedRef.current = true;
      itinerariesRef.current = updatedPlan;
      setItineraries(updatedPlan);
      void dbSet(DB_KEYS.ITINERARIES, updatedPlan);
    } else {
      regenerateItineraryForArea(areaPlaces, nextConfig);
    }
  };

  // Reset a customized day back to inheriting Global criteria -> re-optimizes ONLY that day!
  // Fixed/booked stops on that date are ALWAYS preserved (only global reset clears them).
  const handleResetDayOverride = (dateIso: string) => {
    if (isDayDateLocked(tripConfigRef.current.lockedDayDates, dateIso)) {
      showQuickToast(
        tx(
          'Questa giornata è bloccata. Sbloccala prima di ripristinare i criteri da Globale.',
          'This day is locked. Unlock it before resetting criteria to Global.'
        ),
        'error'
      );
      return;
    }
    const nextOverrides = { ...(tripConfig.dayOverrides || {}) };
    delete nextOverrides[dateIso];
    const nextConfig: TripConfig = {
      ...tripConfig,
      enabledListIds,
      dayOverrides: nextOverrides,
    };

    const targetIdx = itineraries.findIndex((d) => d.dateIso === dateIso);
    tripConfigRef.current = nextConfig;
    setTripConfig(nextConfig);
    void dbSet(DB_KEYS.TRIP_CONFIG, nextConfig);

    if (targetIdx >= 0) {
      const updatedPlan = optimizeSingleDay(
        areaPlaces,
        members,
        nextConfig,
        itineraries,
        targetIdx
      );
      itinerarySnapshotLockedRef.current = true;
      itinerariesRef.current = updatedPlan;
      setItineraries(updatedPlan);
      void dbSet(DB_KEYS.ITINERARIES, updatedPlan);
    } else {
      regenerateItineraryForArea(areaPlaces, nextConfig);
    }

    const keptFixedCount = getFixedStopsForDate(nextConfig.fixedStops, dateIso).length;
    if (keptFixedCount > 0) {
      showQuickToast(
        tx(
          `Criteri del giorno ripristinati da Globale. ${
            keptFixedCount === 1
              ? 'La tappa prenotata/fissata di questo giorno è rimasta bloccata'
              : `Le ${keptFixedCount} tappe prenotate/fissate di questo giorno sono rimaste bloccate`
          } (solo «Ripristina tutto ai predefiniti» le rimuove).`,
          `Day criteria reset to Global. ${
            keptFixedCount === 1
              ? 'The booked/fixed stop on this day remains locked'
              : `All ${keptFixedCount} booked/fixed stops on this day remain locked`
          } (only "Reset all to defaults" removes them).`
        )
      );
    }
  };

  // Apply an anchor location (Base / Morning Start / Midday Break / Evening Return) globally or for a specific day
  const handleApplyAnchorLocation = (
    scope: 'global' | 'day',
    slot: AnchorSlotTarget,
    location: AnchorLocation,
    dateIso?: string
  ) => {
    const slotLabel = getAnchorSlotName(slot, lang);
    if (scope === 'global') {
      const nextAnchors = applyAnchorLocationPatch(
        tripConfigRef.current.dailyAnchors,
        slot,
        location
      );
      handleUpdateConfig({
        ...tripConfigRef.current,
        dailyAnchors: nextAnchors,
      });
      showQuickToast(
        tx(
          `${slotLabel} globale impostata: ${location.label}`,
          `Global ${slotLabel.toLowerCase()} set: ${location.label}`
        )
      );
      return;
    }

    if (dateIso) {
      if (isDayDateLocked(tripConfigRef.current.lockedDayDates, dateIso)) {
        showQuickToast(
          tx(
            'Questa giornata è bloccata. Sbloccala prima di modificare i punti di ancoraggio.',
            'This day is locked. Unlock it before editing daily anchor locations.'
          ),
          'error'
        );
        return;
      }
      const prevDayAnchors = tripConfigRef.current.dayOverrides?.[dateIso]?.dailyAnchors;
      const nextDayAnchors = applyAnchorLocationPatch(prevDayAnchors, slot, location);
      handleUpdateDayOverride(dateIso, { dailyAnchors: nextDayAnchors });
      showQuickToast(
        tx(
          `${slotLabel} aggiornata per la giornata: ${location.label}`,
          `${slotLabel} updated for the day: ${location.label}`
        )
      );
    }
  };

  const handleRequestPickAnchorOnMap = (req: AnchorPickRequest) => {
    setAnchorPickRequest(req);
    setActiveTab('map');
  };

  // Global reset to factory defaults (keeping ONLY destination/bounds/polygon + start/end dates)
  // Also clears all fixed/booked stops, locked days, locked stop durations, and table column prefs.
  const handleResetGlobalDefaults = useCallback(() => {
    const current = tripConfigRef.current;
    const previousFixedCount = (current.fixedStops || []).length;
    const previousLockedDaysCount = (current.lockedDayDates || []).length;
    const previousLockedDurCount = Object.keys(current.lockedStopDurations || {}).length;
    const defaults = createInitialTripConfig();
    const allEnabledLists = lists.map((l) => ({ ...l, enabled: true }));
    persistLists(allEnabledLists);
    const allEnabledIds = allEnabledLists.map((l) => l.id);

    const resetCfg: TripConfig = {
      ...defaults,
      title: current.title,
      destination: current.destination,
      destinationCenter: current.destinationCenter,
      destinationBounds: current.destinationBounds,
      customPolygon: current.customPolygon,
      areaType: current.areaType,
      startDate: current.startDate,
      endDate: current.endDate,
      daysCount: current.daysCount,
      dailyAnchors: undefined,
      excludedPlaceIds: undefined,
      fixedStops: [],
      lockedDayDates: [],
      lockedStopDurations: {},
      variationSeed: 0,
      dayOverrides: {},
      enabledListIds: allEnabledIds,
    };

    void dbDeleteKey(DB_KEYS.TABLE_VISIBLE_COLUMNS);
    onResetTableColumns?.();

    const freshArea = filterPlacesByArea(
      allPlacesRef.current,
      resetCfg.destinationCenter,
      resetCfg.destinationBounds,
      resetCfg.areaType || 'city',
      resetCfg.customPolygon
    );
    regenerateItineraryForArea(freshArea, resetCfg, membersRef.current, allEnabledIds);
    const hadAnyLocks =
      previousFixedCount > 0 || previousLockedDaysCount > 0 || previousLockedDurCount > 0;
    showQuickToast(
      langRef.current === 'en'
        ? hadAnyLocks
          ? 'Global and daily settings reset to defaults, including locked days, fixed stops, locked durations, and table columns (destination and dates kept).'
          : 'Global and all daily settings reset to defaults (destination and dates kept).'
        : hadAnyLocks
        ? 'Impostazioni globali e giornaliere ripristinate ai predefiniti, inclusi blocchi giornata, tappe fissate, durate bloccate e colonne tabella (meta e date mantenute).'
        : 'Impostazioni globali e di tutti i giorni ripristinate ai predefiniti (meta e date mantenute).'
    );
  }, [
    allPlacesRef,
    langRef,
    lists,
    membersRef,
    onResetTableColumns,
    persistLists,
    regenerateItineraryForArea,
    showQuickToast,
    tripConfigRef,
  ]);

  // Upsert (lock or update) a fixed/booked stop pinned to a real calendar date, start time, and duration
  const handleUpsertFixedStop = useCallback(
    (
      booking: FixedStopBooking,
      options?: {
        preserveCurrentDayLayout?: boolean;
        optimizeScope?: FixedStopOptimizeScope;
      }
    ): boolean => {
      const currentCfg = tripConfigRef.current;
      if (isDayDateLocked(currentCfg.lockedDayDates, booking.dateIso)) {
        showQuickToast(
          tx(
            'La giornata di destinazione è bloccata. Sbloccala prima di fissare tappe su quella data.',
            'The target day is locked. Unlock it before locking stops on that date.'
          ),
          'error'
        );
        return false;
      }
      const sourceDayWithPlace = itinerariesRef.current.find(
        (d) =>
          d.dateIso !== booking.dateIso &&
          d.stops.some(
            (s) =>
              !s.removedState &&
              !s.anchorKind &&
              (s.placeId === booking.placeId || s.place.id === booking.placeId)
          )
      );
      if (
        sourceDayWithPlace &&
        isDayDateLocked(currentCfg.lockedDayDates, sourceDayWithPlace.dateIso)
      ) {
        showQuickToast(
          tx(
            `Il Giorno ${sourceDayWithPlace.dayNumber} è bloccato. Sbloccalo prima di spostare questa tappa.`,
            `Day ${sourceDayWithPlace.dayNumber} is locked. Unlock it before moving this stop.`
          ),
          'error'
        );
        return false;
      }
      const conflict = detectFixedStopOverlap(currentCfg.fixedStops, booking);
      if (conflict) {
        const conflictEnd = getFixedStopEndTime(conflict);
        showQuickToast(
          tx(
            `Sovrapposizione con «${conflict.placeSnapshot.title}» (${conflict.startTime}–${conflictEnd}). Scegli un altro orario.`,
            `Overlaps with "${conflict.placeSnapshot.title}" (${conflict.startTime}–${conflictEnd}). Pick another time.`
          ),
          'error'
        );
        return false;
      }

      const nextFixedStops = upsertFixedStop(currentCfg.fixedStops, booking);
      const nextExcluded = (currentCfg.excludedPlaceIds || []).filter(
        (id) => id !== booking.placeId
      );
      const nextConfig: TripConfig = {
        ...currentCfg,
        enabledListIds: enabledListIdsRef.current,
        fixedStops: nextFixedStops,
        excludedPlaceIds: nextExcluded.length > 0 ? nextExcluded : undefined,
      };

      tripConfigRef.current = nextConfig;
      setTripConfig(nextConfig);
      void dbSet(DB_KEYS.TRIP_CONFIG, nextConfig);

      const currentItins = itinerariesRef.current;
      const targetDayIdx = currentItins.findIndex((d) => d.dateIso === booking.dateIso);

      const effectiveScope: FixedStopOptimizeScope =
        options?.optimizeScope ??
        (options?.preserveCurrentDayLayout ? 'none' : 'target_only');

      const currentArea = filterPlacesByArea(
        allPlacesRef.current,
        nextConfig.destinationCenter,
        nextConfig.destinationBounds,
        nextConfig.areaType || 'city',
        nextConfig.customPolygon
      );
      const allPlacesIncludingTarget = currentArea.some((p) => p.id === booking.placeId)
        ? currentArea
        : [
            ...currentArea,
            ...allPlacesRef.current.filter((p) => p.id === booking.placeId),
          ];

      const workingItins = applyFixedStopToItineraries({
        places: allPlacesIncludingTarget,
        members: membersRef.current,
        config: nextConfig,
        currentItineraries: currentItins,
        booking,
        optimizeScope: effectiveScope,
      });

      itinerarySnapshotLockedRef.current = true;
      itinerariesRef.current = workingItins;
      setItineraries(workingItins);
      void dbSet(DB_KEYS.ITINERARIES, workingItins);

      const endTime = getFixedStopEndTime(booking);
      if (targetDayIdx >= 0) {
        const dayNum = workingItins[targetDayIdx].dayNumber;
        const optSuffix =
          effectiveScope === 'both'
            ? tx(' Entrambi i giorni ottimizzati.', ' Both days optimized.')
            : effectiveScope === 'source_only'
            ? tx(' Giorno di origine ottimizzato.', ' Source day optimized.')
            : effectiveScope === 'none'
            ? tx(' Ordine delle altre tappe invariato.', ' Other stops order preserved.')
            : tx(' Giorno ottimizzato attorno alla tappa.', ' Day optimized around stop.');
        showQuickToast(
          tx(
            `«${booking.placeSnapshot.title}» fissata in G${dayNum} (${booking.startTime}–${endTime}).${optSuffix}`,
            `"${booking.placeSnapshot.title}" locked on D${dayNum} (${booking.startTime}–${endTime}).${optSuffix}`
          )
        );
      } else {
        showQuickToast(
          tx(
            `«${booking.placeSnapshot.title}» fissata per il ${booking.dateIso} (${booking.startTime}–${endTime}). Fuori dalle date attuali del viaggio.`,
            `"${booking.placeSnapshot.title}" locked for ${booking.dateIso} (${booking.startTime}–${endTime}). Outside current trip dates.`
          )
        );
      }
      return true;
    },
    [
      allPlacesRef,
      enabledListIdsRef,
      itinerariesRef,
      itinerarySnapshotLockedRef,
      membersRef,
      setItineraries,
      setTripConfig,
      showQuickToast,
      tripConfigRef,
      tx,
    ]
  );

  // Unlock (remove fixed booking lock) while keeping the stop in its current timeline slot
  const handleRemoveFixedStop = useCallback(
    (placeId: string) => {
      const currentCfg = tripConfigRef.current;
      const existing = (currentCfg.fixedStops || []).find((fs) => fs.placeId === placeId);
      if (existing && isDayDateLocked(currentCfg.lockedDayDates, existing.dateIso)) {
        showQuickToast(
          tx(
            'Questa giornata è bloccata. Sbloccala prima di sbloccare una tappa fissata.',
            'This day is locked. Unlock the day before unlocking a fixed stop.'
          ),
          'error'
        );
        return;
      }
      const nextFixedStops = removeFixedStop(currentCfg.fixedStops, placeId);
      const nextConfig: TripConfig = {
        ...currentCfg,
        fixedStops: nextFixedStops,
      };

      tripConfigRef.current = nextConfig;
      setTripConfig(nextConfig);
      void dbSet(DB_KEYS.TRIP_CONFIG, nextConfig);

      let touchedItinerary = false;
      const nextItins = itinerariesRef.current.map((day) => {
        const hasLocked = day.stops.some(
          (s) => (s.placeId === placeId || s.place.id === placeId) && Boolean(s.fixedBooking)
        );
        if (!hasLocked) return day;
        touchedItinerary = true;
        const clearedStops = day.stops.map((s) =>
          s.placeId === placeId || s.place.id === placeId
            ? { ...s, fixedBooking: undefined, fixedConflictMinutes: undefined }
            : s
        );
        return recalculateDayTimes({ ...day, stops: clearedStops }, nextConfig);
      });

      if (touchedItinerary) {
        itinerarySnapshotLockedRef.current = true;
        itinerariesRef.current = nextItins;
        setItineraries(nextItins);
        void dbSet(DB_KEYS.ITINERARIES, nextItins);
      }

      if (existing) {
        showQuickToast(
          tx(
            `Blocco rimosso per «${existing.placeSnapshot.title}». Ora puoi spostarla o ri-ottimizzarla liberamente.`,
            `Lock removed for "${existing.placeSnapshot.title}". You can now move or re-optimize it freely.`
          )
        );
      }
    },
    [
      itinerariesRef,
      itinerarySnapshotLockedRef,
      setItineraries,
      setTripConfig,
      showQuickToast,
      tripConfigRef,
      tx,
    ]
  );

  const handleCompleteAnchorPick = (location: AnchorLocation) => {
    if (anchorPickRequest) {
      handleApplyAnchorLocation(
        anchorPickRequest.scope,
        anchorPickRequest.slot,
        location,
        anchorPickRequest.dateIso
      );
    }
    setAnchorPickRequest(null);
    setActiveTab('planner');
  };

  const handleCancelAnchorPick = () => {
    setAnchorPickRequest(null);
    setActiveTab('planner');
  };

  // Single-day optimization CTA -> rotates ONLY Day X's variationSeed & re-optimizes ONLY Day X!
  const handleOptimizeSingleDay = (dayIndex: number) => {
    const targetDay = itineraries[dayIndex];
    if (!targetDay) return;
    const dateIso = targetDay.dateIso;
    if (isDayDateLocked(tripConfigRef.current.lockedDayDates, dateIso)) {
      showQuickToast(
        tx(
          `Il Giorno ${targetDay.dayNumber} è bloccato. Sbloccalo per poterlo ri-ottimizzare.`,
          `Day ${targetDay.dayNumber} is locked. Unlock it before re-optimizing.`
        ),
        'error'
      );
      return;
    }
    const prevOv = tripConfig.dayOverrides?.[dateIso] || {};
    const currentSeed = prevOv.variationSeed ?? tripConfig.variationSeed ?? 0;
    const nextOv: DayOverrideConfig = {
      ...prevOv,
      variationSeed: currentSeed + 1,
    };
    const nextConfig: TripConfig = {
      ...tripConfig,
      enabledListIds,
      dayOverrides: {
        ...(tripConfig.dayOverrides || {}),
        [dateIso]: nextOv,
      },
    };

    const updatedPlan = optimizeSingleDay(
      areaPlaces,
      members,
      nextConfig,
      itineraries,
      dayIndex
    );

    itinerarySnapshotLockedRef.current = true;
    tripConfigRef.current = nextConfig;
    itinerariesRef.current = updatedPlan;
    setTripConfig(nextConfig);
    setItineraries(updatedPlan);
    void dbSet(DB_KEYS.TRIP_CONFIG, nextConfig);
    void dbSet(DB_KEYS.ITINERARIES, updatedPlan);
  };

  // Toggle full-day lock (immune to all optimizations AND manual edits until unlocked)
  const handleToggleLockDay = useCallback(
    (dateIso: string) => {
      const current = tripConfigRef.current;
      const prevLocked = current.lockedDayDates || [];
      const wasLocked = prevLocked.includes(dateIso);
      const nextLocked = wasLocked
        ? prevLocked.filter((d) => d !== dateIso)
        : [...prevLocked, dateIso];
      const nextConfig: TripConfig = {
        ...current,
        lockedDayDates: nextLocked,
      };
      tripConfigRef.current = nextConfig;
      setTripConfig(nextConfig);
      void dbSet(DB_KEYS.TRIP_CONFIG, nextConfig);

      const dayMatch = itinerariesRef.current.find((d) => d.dateIso === dateIso);
      const dayTag = dayMatch ? `G${dayMatch.dayNumber}` : dateIso;
      const dayTagEn = dayMatch ? `Day ${dayMatch.dayNumber}` : dateIso;
      showQuickToast(
        wasLocked
          ? tx(
              `${dayTag} sbloccata: ora puoi modificarla o ri-ottimizzarla.`,
              `${dayTagEn} unlocked: you can edit or re-optimize it again.`
            )
          : tx(
              `${dayTag} bloccata: protetta da ottimizzazioni e modifiche manuali finché non la sblocchi.`,
              `${dayTagEn} locked: protected from all optimizations and manual edits until unlocked.`
            )
      );
    },
    [itinerariesRef, setTripConfig, showQuickToast, tripConfigRef, tx]
  );

  // Toggle per-stop duration lock (preserves exact 15-min duration while allowing day/time moves)
  const handleToggleLockStopDuration = useCallback(
    (placeId: string, currentDurationMinutes: number) => {
      const current = tripConfigRef.current;
      const containingDay = itinerariesRef.current.find((d) =>
        d.stops.some(
          (s) =>
            !s.removedState &&
            !s.anchorKind &&
            (s.placeId === placeId || s.place.id === placeId)
        )
      );
      if (containingDay && isDayDateLocked(current.lockedDayDates, containingDay.dateIso)) {
        showQuickToast(
          tx(
            `Il Giorno ${containingDay.dayNumber} è bloccato. Sbloccalo prima di modificare la durata.`,
            `Day ${containingDay.dayNumber} is locked. Unlock it before changing duration locks.`
          ),
          'error'
        );
        return;
      }

      const prevMap = { ...(current.lockedStopDurations || {}) };
      const wasLocked = prevMap[placeId] !== undefined;
      const snappedMinutes = snapDurationMinutes(currentDurationMinutes, 480);

      if (wasLocked) {
        delete prevMap[placeId];
      } else {
        prevMap[placeId] = snappedMinutes;
      }

      const nextConfig: TripConfig = {
        ...current,
        lockedStopDurations: prevMap,
      };
      tripConfigRef.current = nextConfig;
      setTripConfig(nextConfig);
      void dbSet(DB_KEYS.TRIP_CONFIG, nextConfig);

      // If locking and the displayed stop wasn't yet snapped to a 15-min multiple, sync it immediately
      if (!wasLocked && containingDay) {
        const needsSnap = containingDay.stops.some(
          (s) =>
            !s.removedState &&
            !s.anchorKind &&
            (s.placeId === placeId || s.place.id === placeId) &&
            s.durationMinutes !== snappedMinutes
        );
        if (needsSnap) {
          const updatedItins = itinerariesRef.current.map((d) => {
            if (d.dateIso !== containingDay.dateIso) return d;
            const nextStops = d.stops.map((s) =>
              !s.removedState &&
              !s.anchorKind &&
              (s.placeId === placeId || s.place.id === placeId)
                ? { ...s, durationMinutes: snappedMinutes }
                : s
            );
            return recalculateDayTimes({ ...d, stops: nextStops }, nextConfig);
          });
          itinerarySnapshotLockedRef.current = true;
          itinerariesRef.current = updatedItins;
          setItineraries(updatedItins);
          void dbSet(DB_KEYS.ITINERARIES, updatedItins);
        }
      }

      showQuickToast(
        wasLocked
          ? tx(
              'Durata sbloccata: ora puoi modificarla o lasciarla adattare.',
              'Duration unlocked: you can edit it or let the optimizer adjust it.'
            )
          : tx(
              `Durata bloccata a ${snappedMinutes} min: resterà fissa anche durante le ottimizzazioni.`,
              `Duration locked at ${snappedMinutes} min: it will stay fixed across optimizations.`
            )
      );
    },
    [
      itinerariesRef,
      itinerarySnapshotLockedRef,
      setItineraries,
      setTripConfig,
      showQuickToast,
      tripConfigRef,
      tx,
    ]
  );

  // Quick-add or move-with-optimization from the Map InfoWindow
  const handleAddOrMovePlaceFromMap = useCallback(
    (place: SavedPlace, targetDayNumber: number): boolean => {
      const currentCfg = tripConfigRef.current;
      const currentItins = itinerariesRef.current;

      const currentArea = filterPlacesByArea(
        allPlacesRef.current,
        currentCfg.destinationCenter,
        currentCfg.destinationBounds,
        currentCfg.areaType || 'city',
        currentCfg.customPolygon
      );
      const placesWithTarget = currentArea.some((p) => p.id === place.id)
        ? currentArea
        : [...currentArea, place];

      const nextExcluded = (currentCfg.excludedPlaceIds || []).filter((id) => id !== place.id);
      const cfgToUse: TripConfig =
        nextExcluded.length !== (currentCfg.excludedPlaceIds || []).length
          ? {
              ...currentCfg,
              excludedPlaceIds: nextExcluded.length > 0 ? nextExcluded : undefined,
            }
          : currentCfg;

      const result = addOrMovePlaceIntoDayAndOptimize({
        places: placesWithTarget,
        members: membersRef.current,
        config: cfgToUse,
        currentItineraries: currentItins,
        place,
        targetDayNumber,
      });

      if (result.status === 'target_day_locked') {
        showQuickToast(
          tx(
            `Il Giorno ${targetDayNumber} è bloccato. Sbloccalo prima di aggiungere tappe.`,
            `Day ${targetDayNumber} is locked. Unlock it before adding stops.`
          ),
          'error'
        );
        return false;
      }
      if (result.status === 'source_day_locked') {
        showQuickToast(
          tx(
            `Il Giorno ${result.sourceDayNumber} è bloccato. Sbloccalo prima di spostare «${place.title}».`,
            `Day ${result.sourceDayNumber} is locked. Unlock it before moving "${place.title}".`
          ),
          'error'
        );
        return false;
      }
      if (result.status === 'fixed_on_other_day') {
        showQuickToast(
          tx(
            `«${place.title}» è fissata con prenotazione nel Giorno ${result.sourceDayNumber}. Modificala da «Fissa» per spostarla.`,
            `"${place.title}" is locked as a fixed booking on Day ${result.sourceDayNumber}. Edit it via "Lock" to move it.`
          ),
          'error'
        );
        return false;
      }
      if (result.status === 'already_in_target_day') {
        showQuickToast(
          tx(
            `«${place.title}» è già presente nel Giorno ${targetDayNumber}.`,
            `"${place.title}" is already in Day ${targetDayNumber}.`
          )
        );
        return false;
      }
      if (result.status !== 'ok' || !result.nextItineraries) {
        showQuickToast(
          tx('Impossibile aggiungere la tappa al giorno selezionato.', 'Unable to add stop to the selected day.'),
          'error'
        );
        return false;
      }

      if (cfgToUse !== currentCfg) {
        tripConfigRef.current = cfgToUse;
        setTripConfig(cfgToUse);
        void dbSet(DB_KEYS.TRIP_CONFIG, cfgToUse);
      }

      itinerarySnapshotLockedRef.current = true;
      itinerariesRef.current = result.nextItineraries;
      setItineraries(result.nextItineraries);
      void dbSet(DB_KEYS.ITINERARIES, result.nextItineraries);

      showQuickToast(
        result.wasMoved && result.sourceDayNumber
          ? tx(
              `«${place.title}» spostata da G${result.sourceDayNumber} a G${targetDayNumber} con entrambi i giorni ottimizzati.`,
              `"${place.title}" moved from D${result.sourceDayNumber} to D${targetDayNumber} with both days optimized.`
            )
          : tx(
              `«${place.title}» aggiunta a G${targetDayNumber} con percorso e orari ottimizzati.`,
              `"${place.title}" added to D${targetDayNumber} with route and schedule optimized.`
            )
      );
      return true;
    },
    [
      allPlacesRef,
      itinerariesRef,
      itinerarySnapshotLockedRef,
      membersRef,
      setItineraries,
      setTripConfig,
      showQuickToast,
      tripConfigRef,
      tx,
    ]
  );

  const handleToggleListEnabled = (listId: string) => {
    const nextLists = lists.map((l) => (l.id === listId ? { ...l, enabled: !l.enabled } : l));
    persistLists(nextLists);
    const nextEnabledIds = nextLists.filter((l) => l.enabled).map((l) => l.id);
    regenerateItineraryForArea(areaPlaces, tripConfig, members, nextEnabledIds);
  };

  const handleChangePlaceRole = (placeId: string, newRole: PlaceRole) => {
    let updatedPlace: SavedPlace | null = null;
    const nextPlaces = allPlacesRef.current.map((p) => {
      if (p.id !== placeId) return p;
      updatedPlace = { ...p, role: newRole, userRoleOverride: true };
      return updatedPlace;
    });
    if (updatedPlace) {
      persistSinglePlace(nextPlaces, updatedPlace);
    }
  };

  // Apply any Travel Group change directly to Global Config & re-optimize inheriting days
  const applyGroupChangeAndReoptimize = useCallback(
    (nextMembers: GroupMember[], toastMsg?: string) => {
      persistMembers(nextMembers);
      const updatedCfg = applyGroupPreferencesToConfig(tripConfigRef.current, nextMembers);
      const currentArea = filterPlacesByArea(
        allPlacesRef.current,
        updatedCfg.destinationCenter,
        updatedCfg.destinationBounds,
        updatedCfg.areaType || 'city',
        updatedCfg.customPolygon
      );
      regenerateItineraryForArea(currentArea, updatedCfg, nextMembers, enabledListIdsRef.current);
      if (toastMsg) showQuickToast(toastMsg);
    },
    [
      allPlacesRef,
      enabledListIdsRef,
      persistMembers,
      regenerateItineraryForArea,
      showQuickToast,
      tripConfigRef,
    ]
  );

  const handleSaveCurrentGroup = (name: string, note?: string) => {
    const cleanMembers: GroupMember[] = members.map((m) => ({
      ...m,
      dietary: [...(m.dietary || [])],
      interests: [...(m.interests || [])],
      mustSeePlaceIds: [],
    }));
    const snapshot: SavedGroupSnapshot = {
      id: `grp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      savedAt: new Date().toISOString(),
      note,
      members: cleanMembers,
    };
    persistSavedGroups([snapshot, ...savedGroups]);
    showQuickToast(
      tx(`Gruppo "${name}" salvato nella libreria.`, `Group "${name}" saved to library.`)
    );
  };

  const handleLoadSavedGroup = (snapshot: SavedGroupSnapshot) => {
    const loadedMembers: GroupMember[] = snapshot.members.map((m, idx) => ({
      ...m,
      id: m.id || `m-${Date.now()}-${idx}`,
      dietary: [...(m.dietary || [])],
      interests: [...(m.interests || [])],
      mustSeePlaceIds: [],
    }));
    applyGroupChangeAndReoptimize(
      loadedMembers,
      tx(
        `Gruppo "${snapshot.name}" caricato e applicato all'itinerario globale.`,
        `Group "${snapshot.name}" loaded and applied to the global itinerary.`
      )
    );
  };

  const handleDeleteSavedGroup = (id: string) => {
    persistSavedGroups(savedGroups.filter((g) => g.id !== id));
  };

  const handleImportSavedGroup = (snapshot: SavedGroupSnapshot) => {
    persistSavedGroups([snapshot, ...savedGroups]);
  };

  const handleResetGroupToDefault = () => {
    const freshDefault: GroupMember[] = DEFAULT_TRAVEL_GROUP.map((m) => ({
      ...m,
      dietary: [...(m.dietary || [])],
      interests: [...(m.interests || [])],
      mustSeePlaceIds: [],
    }));
    const defaultMemberId = freshDefault[0]?.id || 'traveler-primary';

    const remappedChanged: SavedPlace[] = [];
    const nextAllPlaces = allPlacesRef.current.map((p) => {
      const votes = p.votes;
      if (!votes) return p;
      const values = Object.values(votes);
      const hasYes = values.includes('yes');
      const hasNo = values.includes('no');
      if (!hasYes && !hasNo) return p;
      const alreadyClean =
        Object.keys(votes).length === 1 && votes[defaultMemberId] === (hasYes ? 'yes' : 'no');
      if (alreadyClean) return p;
      const updated: SavedPlace = {
        ...p,
        votes: { [defaultMemberId]: hasYes ? 'yes' : 'no' },
      };
      remappedChanged.push(updated);
      return updated;
    });

    if (remappedChanged.length > 0) {
      persistPlacesDelta(nextAllPlaces, remappedChanged);
    }

    applyGroupChangeAndReoptimize(
      freshDefault,
      tx(
        'Travel Group ripristinato al default (Gruppi Salvati e Must-see mantenuti).',
        'Travel Group reset to default (Saved Groups and Must-sees kept).'
      )
    );
  };

  const handleVote = (
    placeId: string,
    memberId: string,
    vote: 'yes' | 'no' | 'neutral',
    options?: { suppressGlobalPrompt?: boolean }
  ) => {
    let targetPlaceTitle = '';
    let updatedPlaceRecord: SavedPlace | null = null;

    const nextPlaces = allPlacesRef.current.map((p) => {
      if (p.id !== placeId) return p;
      targetPlaceTitle = p.title;
      const nextVotes: Record<string, 'yes' | 'no' | 'neutral'> = { ...(p.votes || {}) };
      if (vote === 'yes') {
        Object.keys(nextVotes).forEach((mid) => {
          if (nextVotes[mid] === 'no') nextVotes[mid] = 'neutral';
        });
        nextVotes[memberId] = 'yes';
      } else if (vote === 'no') {
        Object.keys(nextVotes).forEach((mid) => {
          if (nextVotes[mid] === 'yes') nextVotes[mid] = 'neutral';
        });
        nextVotes[memberId] = 'no';
      } else {
        Object.keys(nextVotes).forEach((mid) => {
          nextVotes[mid] = 'neutral';
        });
      }
      updatedPlaceRecord = { ...p, votes: nextVotes };
      return updatedPlaceRecord;
    });

    if (updatedPlaceRecord) {
      persistSinglePlace(nextPlaces, updatedPlaceRecord);
    }

    if (vote !== 'yes') {
      const hadMemberMustSee = membersRef.current.some((m) =>
        (m.mustSeePlaceIds || []).includes(placeId)
      );
      if (hadMemberMustSee) {
        const cleanedMembers = membersRef.current.map((m) => ({
          ...m,
          mustSeePlaceIds: (m.mustSeePlaceIds || []).filter((id) => id !== placeId),
        }));
        persistMembers(cleanedMembers);
      }
    }

    let dayContainingStop: number | null = null;
    for (const day of itineraries) {
      for (const st of day.stops) {
        if (st.place.id === placeId || st.placeId === placeId) {
          if (!targetPlaceTitle) targetPlaceTitle = st.place.title;
          if (dayContainingStop === null && !st.removedState && !st.anchorKind) {
            dayContainingStop = day.dayNumber;
          }
        }
      }
    }

    if (vote === 'no') {
      setMustSeeRecalcPrompt(null);
      const latestCfg = tripConfigRef.current;
      const freshArea = filterPlacesByArea(
        nextPlaces,
        latestCfg.destinationCenter,
        latestCfg.destinationBounds,
        latestCfg.areaType || 'city',
        latestCfg.customPolygon
      );
      regenerateItineraryForArea(
        freshArea,
        latestCfg,
        membersRef.current,
        enabledListIdsRef.current
      );
      return;
    }

    if (options?.suppressGlobalPrompt) {
      setMustSeeRecalcPrompt(null);
      return;
    }

    if (itineraries.length > 0) {
      const fallbackDay =
        itineraries.find((d) => d.dayNumber === activeDayNumber)?.dayNumber ||
        itineraries[0].dayNumber;
      setMustSeeRecalcPrompt({
        placeId,
        placeTitle: targetPlaceTitle || tx('tappa selezionata', 'selected stop'),
        isNowMustSee: vote === 'yes',
        dayNumber: dayContainingStop ?? fallbackDay,
      });
    }
  };

  const handleEnrichAreaPlaces = (updates: PlaceEnrichmentUpdate[]) => {
    const byId: Record<string, PlaceEnrichmentUpdate> = {};
    updates.forEach((u) => {
      byId[u.id] = u;
    });
    const now = new Date().toISOString();
    const changed: SavedPlace[] = [];
    const nextPlaces = allPlacesRef.current.map((p) => {
      const u = byId[p.id];
      if (!u) return p;
      const updated: SavedPlace = {
        ...p,
        rating: u.rating ?? p.rating,
        userRatingsTotal: u.userRatingsTotal ?? p.userRatingsTotal,
        googlePlaceId: u.googlePlaceId ?? p.googlePlaceId,
        openingHoursText: u.openingHoursText ?? p.openingHoursText,
        openingPeriods: u.openingPeriods !== undefined ? u.openingPeriods : p.openingPeriods,
        isOpen24Hours: u.isOpen24Hours !== undefined ? u.isOpen24Hours : p.isOpen24Hours,
        businessStatus: u.businessStatus ?? p.businessStatus,
        websiteUrl: u.websiteUrl ?? p.websiteUrl,
        googleMapsUrl: u.googleMapsUrl ?? p.googleMapsUrl,
        isReservable: u.isReservable !== undefined ? u.isReservable : p.isReservable,
        priceLevel: u.priceLevel !== undefined ? u.priceLevel : p.priceLevel,
        servesVegetarianFood:
          u.servesVegetarianFood !== undefined ? u.servesVegetarianFood : p.servesVegetarianFood,
        primaryPlaceType: u.primaryPlaceType ?? p.primaryPlaceType,
        googlePlaceTypes: u.googlePlaceTypes ?? p.googlePlaceTypes,
        isEnriched: true,
        enrichedAt: now,
      };
      changed.push(updated);
      return updated;
    });
    persistPlacesDelta(nextPlaces, changed);
  };

  return {
    handleSelectCustomPlace,
    handlePlanFromVisibleArea,
    handleApplyCustomPolygon,
    handleClearCustomPolygon,
    handleUpdateConfig,
    handleUpdateDates,
    handleUpdateDayOverride,
    handleResetDayOverride,
    handleApplyAnchorLocation,
    handleRequestPickAnchorOnMap,
    handleResetGlobalDefaults,
    handleUpsertFixedStop,
    handleRemoveFixedStop,
    handleCompleteAnchorPick,
    handleCancelAnchorPick,
    handleOptimizeSingleDay,
    handleToggleLockDay,
    handleToggleLockStopDuration,
    handleAddOrMovePlaceFromMap,
    handleToggleListEnabled,
    handleChangePlaceRole,
    applyGroupChangeAndReoptimize,
    handleSaveCurrentGroup,
    handleLoadSavedGroup,
    handleDeleteSavedGroup,
    handleImportSavedGroup,
    handleResetGroupToDefault,
    handleVote,
    handleEnrichAreaPlaces,
  };
}
