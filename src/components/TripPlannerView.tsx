import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import {
  ChevronUp,
  ChevronDown,
  Compass,
  AlertTriangle,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import {
  AnchorLocation,
  BookingStatusLevel,
  BookingVerification,
  DailyPaceConfig,
  DayItinerary,
  DayOverrideConfig,
  GroupMember,
  ItineraryStop,
  MapListSource,
  MustSeeWarning,
  SavedPlace,
  TripConfig,
} from '../types/trip';
import {
  DEFAULT_DAILY_PACE_CONFIG,
  PACE_PRESETS,
  deriveGroupProfile,
  normalizeAllowedTransitOptions,
  resolveEffectiveDayConfig,
} from '../utils/tripOptimizer';
import {
  addDaysIso,
  clampEndDate,
  getInclusiveDaysCount,
  isEnrichmentFresh,
} from '../utils/openingHours';
import {
  computeDayStopDisplayNumbers,
  countSightseeingStops,
  resolveEffectiveAnchors,
} from '../utils/anchors';
import { AnchorLocationPickerModal } from './AnchorLocationPickerModal';
import { AnchorSlotTarget } from './DailyAnchorsPanel';
import { StopAlternativeModal } from './StopAlternativeModal';
import { GlobalTripCriteriaCard } from './planner/GlobalTripCriteriaCard';
import { DayOverridePanel } from './planner/DayOverridePanel';
import { DayAdditionsPanel } from './planner/DayAdditionsPanel';
import { DayTimelineHeader } from './planner/DayTimelineHeader';
import { StopTimelineCard } from './planner/StopTimelineCard';
import { countTotalStops, matchPresetId } from './planner/plannerHelpers';
import { computeWindowOverflowMinutes } from '../utils/timeWindow';
import { useLiveDayTransit } from '../hooks/useLiveDayTransit';
import { useTransientMessage } from '../hooks/useTransientMessage';
import { getDayUnverifiedHypotheses } from '../utils/stopAlternatives';
import {
  formatLocalizedDayLabel,
  localizeMustSeeWarningReason,
  useLanguage,
} from '../i18n/LanguageContext';

export interface OpeningHoursVerificationStatus {
  isVerifying: boolean;
  done: number;
  total: number;
  currentPlaceTitle?: string;
}

export interface BookingVerificationProgress {
  isVerifying: boolean;
  done: number;
  total: number;
  currentPlaceTitle?: string;
  activePlaceIds: string[];
  error?: string | null;
}

export interface AnchorPickRequest {
  scope: 'global' | 'day';
  dateIso?: string;
  dayNumber?: number;
  slot: AnchorSlotTarget;
  slotLabel: string;
}

interface TripPlannerViewProps {
  itineraries: DayItinerary[];
  savedPlaces: SavedPlace[];
  allPlaces: SavedPlace[];
  lists: MapListSource[];
  members: GroupMember[];
  mustSeeWarnings: MustSeeWarning[];
  config: TripConfig;
  selectedDayNumber: number;
  onSelectDayNumber: (dayNumber: number) => void;
  openingHoursStatus: OpeningHoursVerificationStatus;
  bookingCache: Record<string, BookingVerification>;
  bookingProgress: BookingVerificationProgress;
  onUpdateConfig: (config: TripConfig) => void;
  onUpdateDates: (startDate: string, endDate: string) => void;
  onUpdateDayOverride: (dateIso: string, patch: Partial<DayOverrideConfig>) => void;
  onResetDayOverride: (dateIso: string) => void;
  onResetGlobalDefaults: () => void;
  onApplyAnchorLocation: (
    scope: 'global' | 'day',
    slot: AnchorSlotTarget,
    location: AnchorLocation,
    dateIso?: string
  ) => void;
  onRequestPickAnchorOnMap: (request: AnchorPickRequest) => void;
  onOptimizeSingleDay: (dayIndex: number) => void;
  onVerifyOpeningHours: () => void;
  onVerifyBookingPlaces: (places: SavedPlace[], forceRefresh?: boolean) => void;
  onSetManualBookingStatus: (
    place: SavedPlace,
    status: BookingStatusLevel,
    existingUrl?: string
  ) => void;
  onClearCustomPolygon?: () => void;
  onRequestSaveTrip: () => void;
  onRequestSaveDay: (day: DayItinerary) => void;
  onOpenSavedLibrary: () => void;
  savedLibraryCount: number;
  onToggleListEnabled: (listId: string) => void;
  onRegenerateTrip: () => void;
  onMoveStop: (dayNumber: number, stopIndex: number, direction: 'up' | 'down') => void;
  onRemoveStopFromTrip: (dayNumber: number, stopIndex: number) => void;
  onMoveStopToAnotherDay: (dayNumber: number, stopIndex: number) => void;
  onRestoreStop: (dayNumber: number, stopIndex: number) => void;
  onCancelMiddayBreakInDay: (dayNumber: number, stopIndex: number) => void;
  onReplaceStop: (dayNumber: number, stopIndex: number, newPlace: SavedPlace) => void;
  onSaveMapsPlaceAndReplaceStop: (
    dayNumber: number,
    stopIndex: number,
    newPlace: SavedPlace
  ) => void;
  onRestoreReplacedStop: (dayNumber: number, stopIndex: number) => void;
  onAddStopToDay: (dayNumber: number, place: SavedPlace) => void;
  onAddHypothesisToDay: (
    dayNumber: number,
    place: SavedPlace,
    overlapWithStopIndex?: number
  ) => void;
  onRemoveHypothesisStop: (dayNumber: number, stopIndex: number) => void;
  onAdjustDuration: (dayNumber: number, stopIndex: number, deltaMinutes: number) => void;
  onVote: (placeId: string, memberId: string, vote: 'yes' | 'no' | 'neutral') => void;
  onSelectPlaceForMap: (place: SavedPlace) => void;
  onSwitchToMap: () => void;
  onSwitchToPlaces?: () => void;
}

export const TripPlannerView: React.FC<TripPlannerViewProps> = ({
  itineraries,
  savedPlaces,
  allPlaces,
  lists,
  members,
  mustSeeWarnings,
  config,
  selectedDayNumber,
  onSelectDayNumber,
  openingHoursStatus,
  bookingCache,
  bookingProgress,
  onUpdateConfig,
  onUpdateDates,
  onUpdateDayOverride,
  onResetDayOverride,
  onResetGlobalDefaults,
  onApplyAnchorLocation,
  onRequestPickAnchorOnMap,
  onOptimizeSingleDay,
  onVerifyOpeningHours,
  onVerifyBookingPlaces,
  onSetManualBookingStatus,
  onClearCustomPolygon,
  onRequestSaveTrip,
  onRequestSaveDay,
  onOpenSavedLibrary,
  savedLibraryCount,
  onToggleListEnabled,
  onRegenerateTrip,
  onMoveStop,
  onRemoveStopFromTrip,
  onMoveStopToAnotherDay,
  onRestoreStop,
  onCancelMiddayBreakInDay,
  onReplaceStop,
  onSaveMapsPlaceAndReplaceStop,
  onRestoreReplacedStop,
  onAddStopToDay,
  onAddHypothesisToDay,
  onRemoveHypothesisStop,
  onAdjustDuration,
  onVote,
  onSelectPlaceForMap,
  onSwitchToMap,
  onSwitchToPlaces,
}) => {
  const { lang, tx } = useLanguage();
  const routesLib = useMapsLibrary('routes');
  const selectedDayIndex = useMemo(() => {
    if (itineraries.length === 0) return 0;
    const found = itineraries.findIndex((d) => d.dayNumber === selectedDayNumber);
    return found >= 0 ? found : 0;
  }, [itineraries, selectedDayNumber]);

  const setSelectedDayIndex = useCallback(
    (next: number | ((prev: number) => number)) => {
      if (itineraries.length === 0) return;
      const targetIdx = typeof next === 'function' ? next(selectedDayIndex) : next;
      const clamped = Math.max(0, Math.min(itineraries.length - 1, targetIdx));
      const targetDay = itineraries[clamped];
      if (targetDay) {
        onSelectDayNumber(targetDay.dayNumber);
      }
    },
    [itineraries, selectedDayIndex, onSelectDayNumber]
  );
  const [showAddPickerForDay, setShowAddPickerForDay] = useState<number | null>(null);
  const [addPickerSearch, setAddPickerSearch] = useState<string>('');
  const [optimizeFeedback, showOptimizeFeedback] = useTransientMessage<string>(null);
  const [dayFeedback, showDayFeedback] = useTransientMessage<string>(null);
  const [confirmGlobalReset, setConfirmGlobalReset] = useState<boolean>(false);
  const [showHypothesesBox, setShowHypothesesBox] = useState<boolean>(false);
  const [overlapTargetByPlaceId, setOverlapTargetByPlaceId] = useState<Record<string, number>>({});
  const [openBookingMenuStopKey, setOpenBookingMenuStopKey] = useState<string | null>(null);
  const [openRemoveMenuIdx, setOpenRemoveMenuIdx] = useState<number | null>(null);
  const [alternativeModalState, setAlternativeModalState] = useState<{
    isOpen: boolean;
    dayNumber: number;
    stopIdx: number;
  } | null>(null);
  const [anchorPickerState, setAnchorPickerState] = useState<{
    isOpen: boolean;
    scope: 'global' | 'day';
    dateIso?: string;
    dayNumber?: number;
    slot: AnchorSlotTarget;
  }>({ isOpen: false, scope: 'global', slot: 'base' });

  const globalResolvedAnchors = useMemo(
    () => resolveEffectiveAnchors(config.dailyAnchors, undefined),
    [config.dailyAnchors]
  );

  const groupProfile = useMemo(() => deriveGroupProfile(members), [members]);
  const globalAllowedOptions = useMemo(
    () => normalizeAllowedTransitOptions(config.travelMode, config.allowedTransitOptions),
    [config.travelMode, config.allowedTransitOptions]
  );

  const activeDay = itineraries[selectedDayIndex] || itineraries[0];

  const globalPace = config.dailyPaceConfig || DEFAULT_DAILY_PACE_CONFIG;
  const globalPresetId = useMemo(() => matchPresetId(globalPace), [globalPace]);
  const globalTotalStops = countTotalStops(globalPace);

  const inclusiveDays = getInclusiveDaysCount(config.startDate, config.endDate);
  const maxEndDate = addDaysIso(config.startDate, 29);

  // Opening hours coverage stats for active destination
  const openingCoverage = useMemo(() => {
    const eligible = savedPlaces.filter(
      (p) => !p.needsGeocoding && p.role !== 'utility' && p.role !== 'logistics' && p.role !== 'lodging'
    );
    const verified = eligible.filter((p) => isEnrichmentFresh(p)).length;
    return { verified, total: eligible.length };
  }, [savedPlaces]);

  // Active Day effective config (global defaults merged with per-day overrides)
  const dayEffective = useMemo(() => {
    if (!activeDay) return null;
    return resolveEffectiveDayConfig(config, activeDay.dateIso);
  }, [config, activeDay]);

  const activeDayOverride = activeDay ? config.dayOverrides?.[activeDay.dateIso] : undefined;
  const isDayTimeWindowCustomized = Boolean(
    activeDayOverride &&
      (activeDayOverride.startTime !== undefined || activeDayOverride.endTime !== undefined)
  );
  const activeDayTargetEnd = activeDay?.targetEndTime || dayEffective?.endTime || config.endTime;
  const activeDayTargetStart =
    activeDay?.targetStartTime || dayEffective?.startTime || config.startTime;

  useEffect(() => {
    setOpenRemoveMenuIdx(null);
    setAlternativeModalState(null);
  }, [selectedDayIndex, activeDay?.dateIso]);

  const { loadingTransitKeys, liveDaySchedule } = useLiveDayTransit(
    routesLib,
    activeDay,
    dayEffective?.startTime || config.startTime
  );

  const dayUnverifiedHypotheses = useMemo(() => {
    if (!activeDay) return [];
    return getDayUnverifiedHypotheses({
      day: activeDay,
      areaPlaces: savedPlaces,
      itineraries,
      members,
      config,
      limit: 12,
    });
  }, [activeDay, savedPlaces, itineraries, members, config]);

  const overlapTargetStops = useMemo(() => {
    if (!activeDay) return [];
    return activeDay.stops.filter(
      (s) => !s.removedState && !s.anchorKind && !(s.isHypothesis && s.overlapsWithStopTitle)
    );
  }, [activeDay]);

  const effectiveDisplayStartTime = liveDaySchedule?.startTime || activeDay?.startTime || '08:30';
  const effectiveDisplayEndTime = liveDaySchedule?.endTime || activeDay?.endTime || '20:30';
  const effectiveDisplayTransitMins =
    liveDaySchedule?.totalTransitMins ?? activeDay?.totalDurationMinutes ?? 0;
  const effectiveDisplayDistanceMeters =
    liveDaySchedule?.totalDistanceMeters ?? activeDay?.totalDistanceMeters ?? 0;

  const activeDayOverflowMins = activeDay
    ? computeWindowOverflowMinutes(
        effectiveDisplayEndTime,
        activeDayTargetEnd,
        effectiveDisplayStartTime
      )
    : 0;

  const dayPresetId = useMemo(
    () => (dayEffective ? matchPresetId(dayEffective.dailyPaceConfig) : 'custom'),
    [dayEffective]
  );

  const handleStartDateChange = (newStart: string) => {
    if (!newStart) return;
    // Preserve previous duration length when moving startDate forward/backward
    const nextEnd = clampEndDate(newStart, addDaysIso(newStart, inclusiveDays - 1));
    onUpdateDates(newStart, nextEnd);
  };

  const handleEndDateChange = (newEnd: string) => {
    if (!newEnd) return;
    const clamped = clampEndDate(config.startDate, newEnd);
    onUpdateDates(config.startDate, clamped);
  };

  const handleRegenerateGlobal = () => {
    onRegenerateTrip();
    const nextVar = (config.variationSeed || 0) + 1;
    showOptimizeFeedback(
      tx(
        `Itinerario completo ottimizzato (variante #${nextVar + 1})`,
        `Full itinerary optimized (variant #${nextVar + 1})`
      ),
      3500
    );
    try {
      confetti({
        particleCount: 38,
        spread: 55,
        origin: { y: 0.7 },
      });
    } catch {
      // Confetti fallback
    }
  };

  const handleOptimizeActiveDay = () => {
    if (!activeDay) return;
    onOptimizeSingleDay(selectedDayIndex);
    const localizedDate = formatLocalizedDayLabel(activeDay.dateIso, lang, activeDay.date);
    showDayFeedback(
      tx(
        `Giorno ${activeDay.dayNumber} (${localizedDate}) ri-ottimizzato senza toccare gli altri giorni`,
        `Day ${activeDay.dayNumber} (${localizedDate}) re-optimized without changing other days`
      ),
      3500
    );
  };

  const updateDayPaceCategory = (key: keyof DailyPaceConfig, delta: number, maxVal: number) => {
    if (!activeDay || !dayEffective) return;
    const current = dayEffective.dailyPaceConfig[key];
    const nextVal = Math.max(0, Math.min(maxVal, current + delta));
    onUpdateDayOverride(activeDay.dateIso, {
      dailyPaceConfig: {
        ...dayEffective.dailyPaceConfig,
        [key]: nextVal,
      },
    });
  };

  const applyPresetToActiveDay = (preset: (typeof PACE_PRESETS)[number]) => {
    if (!activeDay) return;
    onUpdateDayOverride(activeDay.dateIso, {
      groupPace: preset.groupPace,
      dailyPaceConfig: { ...preset.config },
    });
  };

  const assignedPlaceIds = useMemo(
    () =>
      new Set(
        activeDay?.stops.filter((s) => !s.removedState).map((s) => s.placeId) || []
      ),
    [activeDay]
  );

  const unassignedPlaces = useMemo(() => {
    if (showAddPickerForDay === null) return [];
    const query = addPickerSearch.trim().toLowerCase();
    return savedPlaces
      .filter(
        (p) =>
          !assignedPlaceIds.has(p.id) &&
          !p.needsGeocoding &&
          p.role !== 'utility' &&
          p.role !== 'logistics' &&
          p.businessStatus !== 'CLOSED_PERMANENTLY'
      )
      .filter(
        (p) => !query || `${p.title} ${p.address}`.toLowerCase().includes(query)
      )
      .slice(0, 60);
  }, [showAddPickerForDay, savedPlaces, assignedPlaceIds, addPickerSearch]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      {/* =====================================================================
          1. GLOBAL TRIP CRITERIA CARD (Start/End Date + Global Defaults)
      ====================================================================== */}
      <GlobalTripCriteriaCard
        config={config}
        itineraries={itineraries}
        savedPlaces={savedPlaces}
        lists={lists}
        members={members}
        groupProfile={groupProfile}
        globalResolvedAnchors={globalResolvedAnchors}
        globalAllowedOptions={globalAllowedOptions}
        globalPresetId={globalPresetId}
        globalTotalStops={globalTotalStops}
        inclusiveDays={inclusiveDays}
        maxEndDate={maxEndDate}
        openingCoverage={openingCoverage}
        openingHoursStatus={openingHoursStatus}
        bookingProgress={bookingProgress}
        savedLibraryCount={savedLibraryCount}
        confirmGlobalReset={confirmGlobalReset}
        optimizeFeedback={optimizeFeedback}
        onStartDateChange={handleStartDateChange}
        onEndDateChange={handleEndDateChange}
        onUpdateConfig={onUpdateConfig}
        onRegenerateGlobal={handleRegenerateGlobal}
        onRequestSaveTrip={onRequestSaveTrip}
        onOpenSavedLibrary={onOpenSavedLibrary}
        onSetConfirmGlobalReset={setConfirmGlobalReset}
        onResetGlobalDefaults={onResetGlobalDefaults}
        onSwitchToMap={onSwitchToMap}
        onClearCustomPolygon={onClearCustomPolygon}
        onOpenGlobalAnchorPicker={(slot) =>
          setAnchorPickerState({
            isOpen: true,
            scope: 'global',
            slot,
          })
        }
        onToggleListEnabled={onToggleListEnabled}
        onVerifyOpeningHours={onVerifyOpeningHours}
        onVerifyBookingPlaces={onVerifyBookingPlaces}
      />

      {/* Unscheduled Must-See Warning Banner */}
      {mustSeeWarnings.length > 0 && (
        <div className="mb-5 bg-rose-50 border border-rose-200 rounded-2xl p-4 shadow-2xs">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div className="text-xs text-rose-900">
              <div className="font-bold text-sm text-rose-950 mb-1">
                {tx(
                  `Attenzione: ${mustSeeWarnings.length} ${
                    mustSeeWarnings.length === 1
                      ? 'luogo Must-see non è stato inserito'
                      : 'luoghi Must-see non sono stati inseriti'
                  } nell'itinerario`,
                  `Warning: ${mustSeeWarnings.length} Must-see ${
                    mustSeeWarnings.length === 1 ? 'place could not be scheduled' : 'places could not be scheduled'
                  } in the itinerary`
                )}
              </div>
              <ul className="space-y-1">
                {mustSeeWarnings.map((w) => (
                  <li key={w.placeId} className="flex items-center gap-1.5 flex-wrap">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                    <strong className="font-semibold">{w.title}:</strong>
                    <span>{localizeMustSeeWarningReason(w.reason, lang)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          2. ITINERARY DAYS NAVIGATION & PER-DAY CUSTOMIZATION + TIMELINE
      ====================================================================== */}
      {itineraries.length === 0 ? (
        <div className="text-center py-16 bg-white border border-slate-200 rounded-2xl">
          <Compass className="w-10 h-10 text-slate-300 mx-auto mb-3" />
          {allPlaces.length === 0 ? (
            <>
              <h3 className="text-base font-semibold text-slate-800">
                {tx(
                  'Nessun luogo ancora importato',
                  'No places imported yet'
                )}
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto mt-1 mb-4">
                {tx(
                  'Prima di generare un itinerario, carica il tuo Google Takeout oppure collega almeno un link condiviso di Google Maps nella scheda Liste & Luoghi.',
                  'Before generating an itinerary, upload your Google Takeout archive or link at least one shared Google Maps list in the Lists & Places tab.'
                )}
              </p>
              {onSwitchToPlaces && (
                <button
                  type="button"
                  onClick={onSwitchToPlaces}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 cursor-pointer"
                >
                  {tx('Vai a Liste & Luoghi', 'Go to Lists & Places')}
                </button>
              )}
            </>
          ) : (
            <>
              <h3 className="text-base font-semibold text-slate-800">
                {tx(
                  'Nessun itinerario generato per questa area',
                  'No itinerary generated for this area'
                )}
              </h3>
              <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1 mb-4">
                {tx(
                  'Verifica che ci siano luoghi salvati nell\'area scelta o clicca su "Ottimizza tutto il viaggio".',
                  'Check that there are saved places in the selected area or click "Optimize full trip".'
                )}
              </p>
              <button
                type="button"
                onClick={handleRegenerateGlobal}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 cursor-pointer"
              >
                {tx('Genera Itinerario', 'Generate Itinerary')}
              </button>
            </>
          )}
        </div>
      ) : (
        <div>
          {/* Day Navigation Tabs with Real Calendar Dates */}
          <div className="mb-5 space-y-2.5">
            {itineraries.length > 7 && (
              <div className="flex items-center gap-2 overflow-x-auto pb-1 text-xs font-semibold text-slate-600">
                <span className="text-[10px] uppercase font-bold text-slate-400">
                  {tx('Settimana:', 'Week:')}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedDayIndex(0)}
                  className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                >
                  {tx('Sett. 1 (G1–G7)', 'Wk 1 (D1–D7)')}
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDayIndex(Math.min(7, itineraries.length - 1))}
                  className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                >
                  {tx('Sett. 2 (G8–G14)', 'Wk 2 (D8–D14)')}
                </button>
                {itineraries.length > 14 && (
                  <button
                    type="button"
                    onClick={() => setSelectedDayIndex(Math.min(14, itineraries.length - 1))}
                    className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                  >
                    {tx('Sett. 3 (G15–G21)', 'Wk 3 (D15–D21)')}
                  </button>
                )}
                {itineraries.length > 21 && (
                  <button
                    type="button"
                    onClick={() => setSelectedDayIndex(Math.min(21, itineraries.length - 1))}
                    className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                  >
                    {tx(`Sett. 4+ (G22–G${itineraries.length})`, `Wk 4+ (D22–D${itineraries.length})`)}
                  </button>
                )}
              </div>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={selectedDayIndex === 0}
                onClick={() => setSelectedDayIndex((prev) => Math.max(0, prev - 1))}
                className="p-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-30 disabled:cursor-not-allowed shrink-0 cursor-pointer shadow-2xs"
                title={tx('Giorno precedente', 'Previous day')}
              >
                <ChevronUp className="w-4 h-4 -rotate-90" />
              </button>

              <div className="flex-1 flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
                {itineraries.map((day, idx) => {
                  const isSelected = selectedDayIndex === idx;
                  return (
                    <button
                      key={day.dateIso || day.dayNumber}
                      type="button"
                      onClick={() => setSelectedDayIndex(idx)}
                      className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-bold transition-all whitespace-nowrap cursor-pointer ${
                        isSelected
                          ? 'bg-slate-900 text-white shadow-sm'
                          : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: day.color }}
                      />
                      <span>
                        {tx('G', 'D')}
                        {day.dayNumber}
                      </span>
                      <span className="text-xs font-medium opacity-90">
                        {formatLocalizedDayLabel(day.dateIso, lang, day.date)}
                      </span>
                      <span className="text-xs font-normal opacity-70 tabular-nums">
                        · {countSightseeingStops(day.stops)}
                      </span>
                      {day.isCustomized && (
                        <span
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                            isSelected
                              ? 'bg-amber-400/20 text-amber-200 border border-amber-400/40'
                              : 'bg-amber-50 text-amber-700 border border-amber-200'
                          }`}
                          title={tx(
                            'Questo giorno ha impostazioni personalizzate',
                            'This day has custom settings'
                          )}
                        >
                          {tx('Pers.', 'Custom')}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                disabled={selectedDayIndex === itineraries.length - 1}
                onClick={() =>
                  setSelectedDayIndex((prev) => Math.min(itineraries.length - 1, prev + 1))
                }
                className="p-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-30 disabled:cursor-not-allowed shrink-0 cursor-pointer shadow-2xs"
                title={tx('Giorno successivo', 'Next day')}
              >
                <ChevronDown className="w-4 h-4 -rotate-90" />
              </button>

              {itineraries.length > 5 && (
                <select
                  value={selectedDayIndex}
                  onChange={(e) => setSelectedDayIndex(Number(e.target.value))}
                  className="text-xs font-bold text-slate-800 bg-white border border-slate-200 rounded-xl px-3 py-2 shrink-0 cursor-pointer shadow-2xs focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  title={tx('Seleziona giorno', 'Select day')}
                >
                  {itineraries.map((d, idx) => (
                    <option key={`nav-day-${d.dateIso || d.dayNumber}`} value={idx}>
                      {tx('G', 'D')}
                      {d.dayNumber} · {formatLocalizedDayLabel(d.dateIso, lang, d.date)}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {/* Active Day Overview Banner */}
          {activeDay && (
            <DayTimelineHeader
              activeDay={activeDay}
              config={config}
              effectiveDisplayDistanceMeters={effectiveDisplayDistanceMeters}
              effectiveDisplayTransitMins={effectiveDisplayTransitMins}
              effectiveDisplayStartTime={effectiveDisplayStartTime}
              effectiveDisplayEndTime={effectiveDisplayEndTime}
              hasRealRoutesApplied={Boolean(liveDaySchedule?.hasRealRoutesApplied)}
              activeDayOverflowMins={activeDayOverflowMins}
              activeDayTargetStart={activeDayTargetStart}
              activeDayTargetEnd={activeDayTargetEnd}
              bookingProgress={bookingProgress}
              onRequestSaveDay={onRequestSaveDay}
              onVerifyBookingPlaces={onVerifyBookingPlaces}
            />
          )}

          {/* =================================================================
              3. PER-DAY SETTINGS CARD
          ================================================================== */}
          {activeDay && dayEffective && (
            <DayOverridePanel
              activeDay={activeDay}
              dayEffective={dayEffective}
              config={config}
              isDayTimeWindowCustomized={isDayTimeWindowCustomized}
              dayPresetId={dayPresetId}
              dayFeedback={dayFeedback}
              onResetDayOverride={onResetDayOverride}
              onOptimizeActiveDay={handleOptimizeActiveDay}
              onUpdateDayOverride={onUpdateDayOverride}
              onApplyPresetToActiveDay={applyPresetToActiveDay}
              onUpdateDayPaceCategory={updateDayPaceCategory}
              onOpenDayAnchorPicker={(slot) =>
                setAnchorPickerState({
                  isOpen: true,
                  scope: 'day',
                  dateIso: activeDay.dateIso,
                  dayNumber: activeDay.dayNumber,
                  slot,
                })
              }
            />
          )}

          {/* =================================================================
              4. TIMELINE OF STOPS (With Verified Opening Hours + Live Transit Lines)
          ================================================================== */}
          {activeDay && (
            <div className="space-y-4 mb-8">
              {(() => {
                const stopDisplayNumbers = computeDayStopDisplayNumbers(activeDay.stops);
                const movableIndices = activeDay.stops
                  .map((s, idx) =>
                    !s.removedState &&
                    s.anchorKind !== 'morning_start' &&
                    s.anchorKind !== 'evening_return'
                      ? idx
                      : -1
                  )
                  .filter((idx) => idx >= 0);
                const minMovableIdx = movableIndices.length > 0 ? movableIndices[0] : -1;
                const maxMovableIdx =
                  movableIndices.length > 0 ? movableIndices[movableIndices.length - 1] : -1;

                return activeDay.stops.map((stop, stopIdx) => {
                  const isRemoved = Boolean(stop.removedState);
                  const displaySightNumber = stopDisplayNumbers[stopIdx] || 0;
                  const canMoveUp =
                    !isRemoved &&
                    stop.anchorKind !== 'morning_start' &&
                    stop.anchorKind !== 'evening_return' &&
                    minMovableIdx >= 0 &&
                    stopIdx > minMovableIdx;
                  const canMoveDown =
                    !isRemoved &&
                    stop.anchorKind !== 'morning_start' &&
                    stop.anchorKind !== 'evening_return' &&
                    maxMovableIdx >= 0 &&
                    stopIdx < maxMovableIdx;
                  const masterPlace =
                    allPlaces.find((p) => p.id === stop.place.id) || stop.place;

                  return (
                    <StopTimelineCard
                      key={`${stop.placeId}-${stopIdx}`}
                      activeDay={activeDay}
                      itineraries={itineraries}
                      stop={stop}
                      stopIdx={stopIdx}
                      displaySightNumber={displaySightNumber}
                      canMoveUp={canMoveUp}
                      canMoveDown={canMoveDown}
                      liveEntry={liveDaySchedule?.byIdx[stopIdx]}
                      loadingTransitKeys={loadingTransitKeys}
                      masterPlace={masterPlace}
                      members={members}
                      bookingCache={bookingCache}
                      bookingProgress={bookingProgress}
                      openBookingMenuStopKey={openBookingMenuStopKey}
                      setOpenBookingMenuStopKey={setOpenBookingMenuStopKey}
                      openRemoveMenuIdx={openRemoveMenuIdx}
                      setOpenRemoveMenuIdx={setOpenRemoveMenuIdx}
                      onSelectDayIndex={setSelectedDayIndex}
                      onOpenDayAnchorPicker={(slot) =>
                        setAnchorPickerState({
                          isOpen: true,
                          scope: 'day',
                          dateIso: activeDay.dateIso,
                          dayNumber: activeDay.dayNumber,
                          slot,
                        })
                      }
                      onOpenAlternativeModal={(dayNumber, idx) =>
                        setAlternativeModalState({
                          isOpen: true,
                          dayNumber,
                          stopIdx: idx,
                        })
                      }
                      onMoveStop={onMoveStop}
                      onRemoveStopFromTrip={onRemoveStopFromTrip}
                      onMoveStopToAnotherDay={onMoveStopToAnotherDay}
                      onRestoreStop={onRestoreStop}
                      onCancelMiddayBreakInDay={onCancelMiddayBreakInDay}
                      onRestoreReplacedStop={onRestoreReplacedStop}
                      onRemoveHypothesisStop={onRemoveHypothesisStop}
                      onAdjustDuration={onAdjustDuration}
                      onVerifyBookingPlaces={onVerifyBookingPlaces}
                      onSetManualBookingStatus={onSetManualBookingStatus}
                      onVote={onVote}
                      onSelectPlaceForMap={onSelectPlaceForMap}
                      onSwitchToMap={onSwitchToMap}
                    />
                  );
                });
              })()}

              <DayAdditionsPanel
                activeDay={activeDay}
                showAddPickerForDay={showAddPickerForDay}
                addPickerSearch={addPickerSearch}
                unassignedPlaces={unassignedPlaces}
                dayUnverifiedHypotheses={dayUnverifiedHypotheses}
                showHypothesesBox={showHypothesesBox}
                overlapTargetStops={overlapTargetStops}
                overlapTargetByPlaceId={overlapTargetByPlaceId}
                onSetShowAddPickerForDay={setShowAddPickerForDay}
                onSetAddPickerSearch={setAddPickerSearch}
                onAddStopToDay={onAddStopToDay}
                onToggleHypothesesBox={() => setShowHypothesesBox((prev) => !prev)}
                onSelectOverlapTarget={(placeId, stopIndex) =>
                  setOverlapTargetByPlaceId((prev) => ({
                    ...prev,
                    [placeId]: stopIndex,
                  }))
                }
                onAddHypothesisToDay={onAddHypothesisToDay}
              />
            </div>
          )}
        </div>
      )}

      {/* Anchor Location Picker Modal (Google Places New + Saved Places + Pick on Map) */}
      {(() => {
        const slotLabels: Record<AnchorSlotTarget, string> = {
          base: tx('Base del soggiorno (Hotel / Abitazione)', 'Stay Base (Hotel / Home)'),
          start: tx('Partenza al mattino', 'Morning start'),
          midday: tx('Sosta intermedia', 'Midday break'),
          end: tx('Rientro serale', 'Evening return'),
        };
        const isDayScope = anchorPickerState.scope === 'day';
        const scopeLabel = isDayScope
          ? `${tx('Giorno', 'Day')} ${anchorPickerState.dayNumber}`
          : tx('Globale (tutto il viaggio)', 'Global (entire trip)');
        const modalTitle = `${slotLabels[anchorPickerState.slot]} · ${scopeLabel}`;
        const activeResolved =
          isDayScope && anchorPickerState.dateIso
            ? resolveEffectiveAnchors(
                config.dailyAnchors,
                config.dayOverrides?.[anchorPickerState.dateIso]?.dailyAnchors
              )
            : globalResolvedAnchors;
        const currentLoc =
          anchorPickerState.slot === 'base'
            ? activeResolved.baseLocation
            : anchorPickerState.slot === 'start'
            ? activeResolved.startLocation
            : anchorPickerState.slot === 'midday'
            ? activeResolved.middayBreak.location
            : activeResolved.endLocation;

        return (
          <AnchorLocationPickerModal
            isOpen={anchorPickerState.isOpen}
            title={modalTitle}
            subtitle={
              isDayScope
                ? tx(
                    'Questa scelta verrà applicata solo a questa giornata (personalizzata).',
                    'This choice will apply only to this day (customized).'
                  )
                : tx(
                    'Questa scelta verrà ereditata da tutte le giornate non personalizzate.',
                    'This choice will be inherited by all non-customized days.'
                  )
            }
            currentLocation={currentLoc}
            savedPlaces={savedPlaces}
            destinationCenter={config.destinationCenter}
            destinationName={config.destination}
            onSelectLocation={(loc) => {
              onApplyAnchorLocation(
                anchorPickerState.scope,
                anchorPickerState.slot,
                loc,
                anchorPickerState.dateIso
              );
            }}
            onRequestPickOnMap={() =>
              onRequestPickAnchorOnMap({
                scope: anchorPickerState.scope,
                dateIso: anchorPickerState.dateIso,
                dayNumber: anchorPickerState.dayNumber,
                slot: anchorPickerState.slot,
                slotLabel: modalTitle,
              })
            }
            onClose={() => setAnchorPickerState((prev) => ({ ...prev, isOpen: false }))}
          />
        );
      })()}

      {/* Stop Alternative Picker Modal (Auto Proposals + Saved Places + Google Maps Search & Save) */}
      {alternativeModalState?.isOpen &&
        activeDay &&
        activeDay.dayNumber === alternativeModalState.dayNumber &&
        (() => {
          const targetStop = activeDay.stops[alternativeModalState.stopIdx];
          if (!targetStop || targetStop.removedState || targetStop.anchorKind) return null;

          let prevActiveStop: ItineraryStop | null = null;
          for (let i = alternativeModalState.stopIdx - 1; i >= 0; i--) {
            if (!activeDay.stops[i].removedState) {
              prevActiveStop = activeDay.stops[i];
              break;
            }
          }
          let nextActiveStop: ItineraryStop | null = null;
          for (let i = alternativeModalState.stopIdx + 1; i < activeDay.stops.length; i++) {
            if (!activeDay.stops[i].removedState) {
              nextActiveStop = activeDay.stops[i];
              break;
            }
          }

          return (
            <StopAlternativeModal
              isOpen={true}
              day={activeDay}
              stop={targetStop}
              prevActiveStop={prevActiveStop}
              nextActiveStop={nextActiveStop}
              areaPlaces={savedPlaces}
              allPlaces={allPlaces}
              lists={lists}
              itineraries={itineraries}
              members={members}
              config={config}
              onReplaceWithSavedPlace={(place) => {
                onReplaceStop(activeDay.dayNumber, targetStop.stopIndex, place);
                setAlternativeModalState(null);
              }}
              onSaveNewMapsPlaceAndReplace={(newPlace) => {
                onSaveMapsPlaceAndReplaceStop(activeDay.dayNumber, targetStop.stopIndex, newPlace);
                setAlternativeModalState(null);
              }}
              onClose={() => setAlternativeModalState(null)}
            />
          );
        })()}
    </div>
  );
};
