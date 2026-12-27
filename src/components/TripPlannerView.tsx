import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import {
  ChevronUp,
  ChevronDown,
  Compass,
  AlertTriangle,
  Search,
  X,
  ArrowRight,
  Plus,
  Lock,
  CalendarDays,
  Unlock,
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
import {
  getFixedStopEndTime,
  getFixedStopsForDate,
  getOutOfRangeFixedStops,
  hydrateFixedStopPlace,
  isDayDateLocked,
} from '../utils/fixedStops';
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
import { computeDropTargetIndex } from '../utils/optimizer/manualOperations';
import { PendingManualMove } from '../hooks/useItineraryEditing';
import { useLiveDayTransit } from '../hooks/useLiveDayTransit';
import { useTransientMessage } from '../hooks/useTransientMessage';
import { getDayUnverifiedHypotheses } from '../utils/stopAlternatives';
import { searchItineraryStops } from '../utils/mapAndItineraryHelpers';
import {
  formatLocalizedDayLabel,
  localizeCategoryLabel,
  localizeMustSeeWarningReason,
  localizeOpeningSummary,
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

export interface ItineraryFocusRequest {
  dayNumber: number;
  placeId: string;
  nonce: number;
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
  itineraryFocusRequest?: ItineraryFocusRequest | null;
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
  onToggleLockDay: (dateIso: string) => void;
  onToggleLockStopDuration: (placeId: string, durationMinutes: number) => void;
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
  onReorderStop: (dayNumber: number, fromStopIndex: number, toStopIndex: number) => void;
  onMoveStopToDay: (sourceDayNumber: number, stopIndex: number, targetDayNumber: number) => void;
  pendingManualMove: PendingManualMove | null;
  onConfirmPendingManualMove: () => void;
  onDismissPendingManualMove: () => void;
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
  onAddStopToDay: (dayNumber: number, place: SavedPlace, insertAtArrayIndex?: number) => void;
  onAddHypothesisToDay: (
    dayNumber: number,
    place: SavedPlace,
    overlapWithStopIndex?: number
  ) => void;
  onRemoveHypothesisStop: (dayNumber: number, stopIndex: number) => void;
  onAdjustDuration: (dayNumber: number, stopIndex: number, deltaMinutes: number) => void;
  onQuickLockStop?: (dayDateIso: string, stop: ItineraryStop, displayedStartTime?: string) => void;
  onOpenFixedStopModal?: (
    place: SavedPlace,
    prefill?: { dateIso?: string; startTime?: string; durationMinutes?: number }
  ) => void;
  onUnlockFixedStop?: (placeId: string) => void;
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
  itineraryFocusRequest,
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
  onToggleLockDay,
  onToggleLockStopDuration,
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
  onReorderStop,
  onMoveStopToDay,
  pendingManualMove,
  onConfirmPendingManualMove,
  onDismissPendingManualMove,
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
  onQuickLockStop,
  onOpenFixedStopModal,
  onUnlockFixedStop,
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
  const [insertAtSlot, setInsertAtSlot] = useState<{
    dayNumber: number;
    arrayIndex: number;
    beforeTitle: string;
  } | null>(null);
  const [insertSlotSearch, setInsertSlotSearch] = useState<string>('');
  const [optimizeFeedback, showOptimizeFeedback] = useTransientMessage<string>(null);
  const [dayFeedback, showDayFeedback] = useTransientMessage<string>(null);
  const [confirmGlobalReset, setConfirmGlobalReset] = useState<boolean>(false);
  const [showHypothesesBox, setShowHypothesesBox] = useState<boolean>(false);
  const [overlapTargetByPlaceId, setOverlapTargetByPlaceId] = useState<Record<string, number>>({});
  const [openRemoveMenuIdx, setOpenRemoveMenuIdx] = useState<number | null>(null);
  const [openMoveDayMenuIdx, setOpenMoveDayMenuIdx] = useState<number | null>(null);
  const [draggingStop, setDraggingStop] = useState<{
    dayNumber: number;
    stopIdx: number;
    stopIndex: number;
    placeTitle: string;
    canMoveAcrossDays: boolean;
  } | null>(null);
  const [dropTargetStop, setDropTargetStop] = useState<{
    stopIdx: number;
    position: 'before' | 'after';
  } | null>(null);
  const [dropTargetDayNumber, setDropTargetDayNumber] = useState<number | null>(null);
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

  // Cross-day Itinerary stop search & smooth scroll + highlight
  const [itinerarySearchQuery, setItinerarySearchQuery] = useState<string>('');
  const [isItinerarySearchFocused, setIsItinerarySearchFocused] = useState<boolean>(false);
  const [highlightedPlaceId, setHighlightedPlaceId] = useState<string | null>(null);
  const [pendingScrollTarget, setPendingScrollTarget] = useState<{
    dayNumber: number;
    placeId: string;
    nonce: number;
  } | null>(null);
  const [jumpAfterForcedMove, setJumpAfterForcedMove] = useState<boolean>(true);
  const highlightTimerRef = useRef<number | null>(null);
  const lastHandledFocusNonceRef = useRef<number>(0);

  useEffect(() => {
    if (!pendingManualMove) return;
    setJumpAfterForcedMove(true);
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onDismissPendingManualMove();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [pendingManualMove, onDismissPendingManualMove]);

  const itinerarySearchResults = useMemo(
    () => searchItineraryStops(itineraries, itinerarySearchQuery).slice(0, 12),
    [itineraries, itinerarySearchQuery]
  );

  // If the search query doesn't match any scheduled stop, check if it matches a Saved Place in the active area
  const unscheduledSearchMatches = useMemo(() => {
    const q = itinerarySearchQuery.trim().toLowerCase();
    if (!q || itinerarySearchResults.length > 0) return [];
    const scheduledIds = new Set<string>();
    itineraries.forEach((d) =>
      d.stops.forEach((s) => {
        if (!s.removedState) scheduledIds.add(s.place.id);
      })
    );
    return savedPlaces
      .filter(
        (p) =>
          !scheduledIds.has(p.id) &&
          !p.needsGeocoding &&
          p.role !== 'utility' &&
          p.role !== 'logistics' &&
          `${p.title} ${p.address}`.toLowerCase().includes(q)
      )
      .slice(0, 4);
  }, [itinerarySearchQuery, itinerarySearchResults.length, itineraries, savedPlaces]);

  const jumpToItineraryStop = useCallback(
    (dayNumber: number, placeId: string) => {
      onSelectDayNumber(dayNumber);
      setPendingScrollTarget({ dayNumber, placeId, nonce: Date.now() });
      setIsItinerarySearchFocused(false);
    },
    [onSelectDayNumber]
  );

  // Honor external Map-to-Itinerary jump requests
  useEffect(() => {
    if (!itineraryFocusRequest) return;
    if (itineraryFocusRequest.nonce === lastHandledFocusNonceRef.current) return;
    lastHandledFocusNonceRef.current = itineraryFocusRequest.nonce;
    onSelectDayNumber(itineraryFocusRequest.dayNumber);
    setPendingScrollTarget({
      dayNumber: itineraryFocusRequest.dayNumber,
      placeId: itineraryFocusRequest.placeId,
      nonce: itineraryFocusRequest.nonce,
    });
  }, [itineraryFocusRequest, onSelectDayNumber]);

  // Execute smooth scroll + transient highlight once the target day is mounted
  useEffect(() => {
    if (!pendingScrollTarget) return;
    if (selectedDayNumber !== pendingScrollTarget.dayNumber) return;

    let rafId = 0;
    const timeoutId = window.setTimeout(() => {
      rafId = window.requestAnimationFrame(() => {
        const nodes = document.querySelectorAll<HTMLElement>('[data-stop-place-id]');
        let targetEl: HTMLElement | null = null;
        nodes.forEach((node) => {
          if (node.dataset.stopPlaceId === pendingScrollTarget.placeId && !targetEl) {
            targetEl = node;
          }
        });
        if (targetEl) {
          (targetEl as HTMLElement).scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        setHighlightedPlaceId(pendingScrollTarget.placeId);
        if (highlightTimerRef.current) {
          window.clearTimeout(highlightTimerRef.current);
        }
        highlightTimerRef.current = window.setTimeout(() => {
          setHighlightedPlaceId(null);
        }, 2800);
        setPendingScrollTarget(null);
      });
    }, 60);

    return () => {
      window.clearTimeout(timeoutId);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [pendingScrollTarget, selectedDayNumber, itineraries]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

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

  const outOfRangeFixedStops = useMemo(
    () => getOutOfRangeFixedStops(config.fixedStops, config.startDate, config.endDate),
    [config.fixedStops, config.startDate, config.endDate]
  );

  const activeDayFixedCount = useMemo(
    () => (activeDay ? getFixedStopsForDate(config.fixedStops, activeDay.dateIso).length : 0),
    [config.fixedStops, activeDay]
  );

  const isActiveDayLocked = Boolean(
    activeDay && isDayDateLocked(config.lockedDayDates, activeDay.dateIso)
  );

  useEffect(() => {
    setOpenRemoveMenuIdx(null);
    setOpenMoveDayMenuIdx(null);
    setAlternativeModalState(null);
    setInsertAtSlot(null);
    setInsertSlotSearch('');
    setDraggingStop(null);
    setDropTargetStop(null);
    setDropTargetDayNumber(null);
  }, [selectedDayIndex, activeDay?.dateIso]);

  const resetDragState = useCallback(() => {
    setDraggingStop(null);
    setDropTargetStop(null);
    setDropTargetDayNumber(null);
  }, []);

  const handleDragStartStop = useCallback(
    (
      e: React.DragEvent,
      stopIdx: number,
      stopIndex: number,
      placeTitle: string,
      canMoveAcrossDays: boolean
    ) => {
      if (!activeDay) return;
      e.dataTransfer.effectAllowed = 'move';
      try {
        e.dataTransfer.setData('text/plain', String(stopIndex));
      } catch {
        // Some browsers disallow setData in restricted drag contexts
      }
      setOpenRemoveMenuIdx(null);
      setOpenMoveDayMenuIdx(null);
      setDraggingStop({
        dayNumber: activeDay.dayNumber,
        stopIdx,
        stopIndex,
        placeTitle,
        canMoveAcrossDays,
      });
    },
    [activeDay]
  );

  const handleDragOverStop = useCallback(
    (e: React.DragEvent, targetStopIdx: number) => {
      if (!activeDay || !draggingStop || draggingStop.dayNumber !== activeDay.dayNumber) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (draggingStop.stopIdx === targetStopIdx) {
        if (dropTargetStop !== null) setDropTargetStop(null);
        return;
      }
      const rect = e.currentTarget.getBoundingClientRect();
      const position: 'before' | 'after' =
        e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
      const resolvedIdx = computeDropTargetIndex(draggingStop.stopIdx, targetStopIdx, position);
      if (resolvedIdx === draggingStop.stopIdx) {
        if (dropTargetStop !== null) setDropTargetStop(null);
        return;
      }
      if (
        dropTargetStop?.stopIdx !== targetStopIdx ||
        dropTargetStop?.position !== position
      ) {
        setDropTargetStop({ stopIdx: targetStopIdx, position });
      }
    },
    [activeDay, draggingStop, dropTargetStop]
  );

  const handleDragLeaveStop = useCallback(
    (e: React.DragEvent, targetStopIdx: number) => {
      if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
      setDropTargetStop((prev) => (prev?.stopIdx === targetStopIdx ? null : prev));
    },
    []
  );

  const handleDropOnStop = useCallback(
    (e: React.DragEvent, targetStopIdx: number) => {
      e.preventDefault();
      if (!activeDay || !draggingStop || draggingStop.dayNumber !== activeDay.dayNumber) {
        resetDragState();
        return;
      }
      const rect = e.currentTarget.getBoundingClientRect();
      const fallbackPos: 'before' | 'after' =
        e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
      const position =
        dropTargetStop?.stopIdx === targetStopIdx ? dropTargetStop.position : fallbackPos;
      const targetIdx = computeDropTargetIndex(draggingStop.stopIdx, targetStopIdx, position);
      const sourceDayNum = activeDay.dayNumber;
      const fromStopIndex = draggingStop.stopIndex;
      const fromIdx = draggingStop.stopIdx;
      resetDragState();
      if (targetIdx !== fromIdx) {
        onReorderStop(sourceDayNum, fromStopIndex, targetIdx + 1);
      }
    },
    [activeDay, draggingStop, dropTargetStop, onReorderStop, resetDragState]
  );

  const { loadingTransitKeys, liveDaySchedule, retryTransitLeg } = useLiveDayTransit(
    routesLib,
    activeDay,
    dayEffective?.startTime || config.startTime,
    lang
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
    if (showAddPickerForDay === null && insertAtSlot === null) return [];
    const query = (insertAtSlot ? insertSlotSearch : addPickerSearch).trim().toLowerCase();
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
  }, [showAddPickerForDay, insertAtSlot, savedPlaces, assignedPlaceIds, addPickerSearch, insertSlotSearch]);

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

      {/* Out-of-Range Fixed/Booked Stops Banner (when trip dates shifted past a booked calendar date) */}
      {outOfRangeFixedStops.length > 0 && (
        <div
          role="status"
          className="mb-5 bg-indigo-50/75 border border-indigo-200 rounded-2xl p-4 shadow-2xs"
        >
          <div className="flex items-start gap-2.5">
            <Lock className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0 text-xs text-indigo-950">
              <div className="font-bold text-sm text-indigo-950 mb-1">
                {tx(
                  `${outOfRangeFixedStops.length} ${
                    outOfRangeFixedStops.length === 1
                      ? 'tappa prenotata/fissata è fuori dalle date attuali del viaggio'
                      : 'tappe prenotate/fissate sono fuori dalle date attuali del viaggio'
                  }`,
                  `${outOfRangeFixedStops.length} booked/fixed ${
                    outOfRangeFixedStops.length === 1 ? 'stop is' : 'stops are'
                  } outside the current trip dates`
                )}
              </div>
              <p className="text-indigo-900/90 mb-2.5">
                {tx(
                  `Le tappe fissate restano ancorate alla loro data di calendario reale (${config.startDate} – ${config.endDate} attuale). Puoi spostarle su un giorno del viaggio o rimuovere il blocco:`,
                  `Fixed stops stay anchored to their real calendar date (current trip: ${config.startDate} – ${config.endDate}). You can reassign them to a trip day or remove the lock:`
                )}
              </p>
              <div className="space-y-2">
                {outOfRangeFixedStops.map((fs) => {
                  const fullPlace =
                    allPlaces.find((p) => p.id === fs.placeId) || hydrateFixedStopPlace(fs);
                  const endTime = getFixedStopEndTime(fs);
                  return (
                    <div
                      key={fs.placeId}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white border border-indigo-200/80 rounded-xl px-3 py-2"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 truncate">
                          {fullPlace.title}
                        </div>
                        <div className="text-[11px] text-slate-600 font-mono tabular-nums flex items-center gap-1.5 flex-wrap">
                          <span>{fs.dateIso}</span>
                          <span className="text-slate-300">·</span>
                          <span>
                            {fs.startTime}–{endTime} ({fs.durationMinutes}m)
                          </span>
                          {fs.bookingNote && (
                            <>
                              <span className="text-slate-300">·</span>
                              <span className="font-sans text-indigo-800 truncate">
                                {fs.bookingNote}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {onOpenFixedStopModal && (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenFixedStopModal(fullPlace, {
                                dateIso: activeDay?.dateIso || config.startDate,
                                startTime: fs.startTime,
                                durationMinutes: fs.durationMinutes,
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer transition-colors"
                          >
                            <CalendarDays className="w-3 h-3" />
                            <span>{tx('Sposta nel viaggio', 'Reassign date')}</span>
                          </button>
                        )}
                        {onUnlockFixedStop && (
                          <button
                            type="button"
                            onClick={() => onUnlockFixedStop(fs.placeId)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-semibold cursor-pointer transition-colors"
                          >
                            <Unlock className="w-3 h-3" />
                            <span>{tx('Rimuovi blocco', 'Remove lock')}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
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
          {/* Day Navigation Tabs + Cross-Day Itinerary Stop Search */}
          <div className="mb-5 space-y-2.5">
            {/* Cross-day stop search bar */}
            <div className="relative max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={itinerarySearchQuery}
                onFocus={() => setIsItinerarySearchFocused(true)}
                onBlur={() => {
                  window.setTimeout(() => setIsItinerarySearchFocused(false), 180);
                }}
                onChange={(e) => {
                  setItinerarySearchQuery(e.target.value);
                  setIsItinerarySearchFocused(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setItinerarySearchQuery('');
                    setIsItinerarySearchFocused(false);
                  } else if (e.key === 'Enter' && itinerarySearchResults.length > 0) {
                    e.preventDefault();
                    const top = itinerarySearchResults[0];
                    jumpToItineraryStop(top.dayNumber, top.placeId);
                  }
                }}
                placeholder={tx(
                  "Cerca una tappa nell'itinerario (es. Louvre, Café...)",
                  'Search a stop across all days (e.g. Louvre, Café...)'
                )}
                className="w-full h-9 pl-9 pr-8 text-xs font-medium bg-white border border-slate-200 rounded-xl shadow-2xs focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400 text-slate-900 placeholder:text-slate-400"
              />
              {itinerarySearchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setItinerarySearchQuery('');
                    setIsItinerarySearchFocused(false);
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label={tx('Pulisci ricerca', 'Clear search')}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}

              {isItinerarySearchFocused && itinerarySearchQuery.trim().length > 0 && (
                <div className="absolute left-0 right-0 top-full mt-1.5 z-30 bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden max-h-80 overflow-y-auto">
                  {itinerarySearchResults.length > 0 ? (
                    <div className="divide-y divide-slate-100">
                      {itinerarySearchResults.map((res, idx) => (
                        <button
                          key={`${res.dayNumber}-${res.stopIndex}-${res.placeId}-${idx}`}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            jumpToItineraryStop(res.dayNumber, res.placeId);
                          }}
                          className="w-full px-3 py-2.5 text-left hover:bg-blue-50/70 transition-colors flex items-center justify-between gap-2.5 cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 mb-0.5">
                              <span
                                className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-extrabold text-white shrink-0"
                                style={{ backgroundColor: res.dayColor }}
                              >
                                {tx(`G${res.dayNumber}`, `D${res.dayNumber}`)}
                              </span>
                              {!res.anchorKind && res.displaySightNumber > 0 && (
                                <span className="font-mono text-slate-800">
                                  #{res.displaySightNumber}
                                </span>
                              )}
                              <span className="font-mono text-slate-500 tabular-nums">
                                {res.arrivalTime}–{res.departureTime}
                              </span>
                            </div>
                            <div className="text-xs font-bold text-slate-900 truncate">
                              {res.title}
                            </div>
                            {res.address && (
                              <div className="text-[11px] text-slate-500 truncate">
                                {res.address}
                              </div>
                            )}
                          </div>
                          <ArrowRight className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="p-3 text-xs text-slate-600 space-y-2">
                      <p className="font-medium text-slate-700">
                        {tx(
                          `Nessuna tappa trovata nell'itinerario per «${itinerarySearchQuery.trim()}».`,
                          `No itinerary stop matches "${itinerarySearchQuery.trim()}".`
                        )}
                      </p>
                      {unscheduledSearchMatches.length > 0 && activeDay && (
                        <div className="pt-1.5 border-t border-slate-100 space-y-1.5">
                          <p className="text-[11px] font-semibold text-slate-500">
                            {tx(
                              'Trovato nei tuoi Saved Places (non ancora in itinerario):',
                              'Found in your Saved Places (not scheduled yet):'
                            )}
                          </p>
                          {unscheduledSearchMatches.map((p) => (
                            <div
                              key={p.id}
                              className="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5"
                            >
                              <span className="text-[11px] font-semibold text-slate-800 truncate">
                                {p.title}
                              </span>
                              <button
                                type="button"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  onAddStopToDay(activeDay.dayNumber, p);
                                  setItinerarySearchQuery('');
                                  setIsItinerarySearchFocused(false);
                                  setPendingScrollTarget({
                                    dayNumber: activeDay.dayNumber,
                                    placeId: p.id,
                                    nonce: Date.now(),
                                  });
                                }}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-bold shrink-0 cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                                <span>
                                  {tx(`Aggiungi a G${activeDay.dayNumber}`, `Add to D${activeDay.dayNumber}`)}
                                </span>
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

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
                  const isThisDayLocked = isDayDateLocked(config.lockedDayDates, day.dateIso);
                  const canDropHere = Boolean(
                    !isThisDayLocked &&
                      draggingStop &&
                      draggingStop.canMoveAcrossDays &&
                      day.dayNumber !== draggingStop.dayNumber
                  );
                  const isDropHover = canDropHere && dropTargetDayNumber === day.dayNumber;

                  return (
                    <button
                      key={day.dateIso || day.dayNumber}
                      type="button"
                      onClick={() => setSelectedDayIndex(idx)}
                      onDragOver={(e) => {
                        if (!canDropHere) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        if (dropTargetDayNumber !== day.dayNumber) {
                          setDropTargetDayNumber(day.dayNumber);
                        }
                      }}
                      onDragLeave={(e) => {
                        if (!canDropHere) return;
                        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                        setDropTargetDayNumber((prev) => (prev === day.dayNumber ? null : prev));
                      }}
                      onDrop={(e) => {
                        if (!canDropHere || !draggingStop) return;
                        e.preventDefault();
                        const srcDay = draggingStop.dayNumber;
                        const srcStopIndex = draggingStop.stopIndex;
                        resetDragState();
                        onMoveStopToDay(srcDay, srcStopIndex, day.dayNumber);
                      }}
                      className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-bold transition-all whitespace-nowrap cursor-pointer ${
                        isDropHover
                          ? 'bg-blue-600 text-white border-2 border-blue-600 ring-2 ring-blue-300 shadow-sm scale-[1.03]'
                          : canDropHere
                          ? 'bg-blue-50/70 text-blue-900 border-2 border-dashed border-blue-400 hover:bg-blue-100/80'
                          : isSelected
                          ? 'bg-slate-900 text-white shadow-sm'
                          : isThisDayLocked
                          ? 'bg-slate-100 text-slate-700 border border-slate-300 hover:bg-slate-200/70'
                          : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: isDropHover ? '#FFFFFF' : day.color }}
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
                      {isThisDayLocked && (
                        <span
                          className={`inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded ${
                            isSelected
                              ? 'bg-white/20 text-amber-200'
                              : 'bg-slate-200 text-slate-800 border border-slate-300'
                          }`}
                          title={tx('Giornata bloccata', 'Locked day')}
                        >
                          <Lock className="w-2.5 h-2.5" />
                        </span>
                      )}
                      {(() => {
                        const dayFixedCount = getFixedStopsForDate(
                          config.fixedStops,
                          day.dateIso
                        ).length;
                        if (dayFixedCount === 0) return null;
                        return (
                          <span
                            className={`inline-flex items-center gap-0.5 text-[10px] font-bold font-mono tabular-nums ${
                              isSelected ? 'text-indigo-200' : 'text-indigo-700'
                            }`}
                            title={tx(
                              `${dayFixedCount} ${
                                dayFixedCount === 1
                                  ? 'tappa prenotata/fissata'
                                  : 'tappe prenotate/fissate'
                              } in questo giorno`,
                              `${dayFixedCount} booked/fixed ${
                                dayFixedCount === 1 ? 'stop' : 'stops'
                              } on this day`
                            )}
                          >
                            <Lock className="w-2.5 h-2.5" />
                            <span>{dayFixedCount}</span>
                          </span>
                        );
                      })()}
                      {day.isCustomized && !canDropHere && (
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

            {draggingStop && (
              <div className="mt-2 flex items-center gap-2 text-xs text-blue-800 bg-blue-50 border border-blue-200 rounded-lg px-3 py-1.5">
                <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0 animate-pulse" />
                <span>
                  {draggingStop.canMoveAcrossDays
                    ? tx(
                        `Trascinamento di «${draggingStop.placeTitle}»: rilascia tra le tappe per riordinare o su un tab Giorno qui sopra per spostarla di giornata.`,
                        `Dragging "${draggingStop.placeTitle}": drop between stops to reorder or onto a Day tab above to move it to another day.`
                      )
                    : tx(
                        `Trascinamento di «${draggingStop.placeTitle}»: rilascia sopra o sotto un'altra tappa per riordinare.`,
                        `Dragging "${draggingStop.placeTitle}": drop above or below another stop to reorder.`
                      )}
                </span>
              </div>
            )}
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
              isDayLocked={isActiveDayLocked}
              onToggleLockDay={onToggleLockDay}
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
              fixedStopsCountForDay={activeDayFixedCount}
              isDayLocked={isActiveDayLocked}
              onToggleLockDay={onToggleLockDay}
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
          {pendingManualMove && (() => {
            const isCrossDayMove =
              pendingManualMove.kind === 'move_to_day' &&
              typeof pendingManualMove.targetDayNumber === 'number';
            const destDayNumber = isCrossDayMove
              ? pendingManualMove.targetDayNumber!
              : pendingManualMove.sourceDayNumber;
            const destDayObj = itineraries.find((d) => d.dayNumber === destDayNumber);
            const destTimeRange =
              pendingManualMove.targetArrivalTime && pendingManualMove.targetDepartureTime
                ? `${pendingManualMove.targetArrivalTime}–${pendingManualMove.targetDepartureTime}`
                : pendingManualMove.targetArrivalTime || null;

            const handleConfirmForcedMove = () => {
              const shouldJump = jumpAfterForcedMove && Boolean(pendingManualMove.placeId);
              const targetDay = destDayNumber;
              const targetPlaceId = pendingManualMove.placeId;
              onConfirmPendingManualMove();
              if (shouldJump) {
                jumpToItineraryStop(targetDay, targetPlaceId);
              }
            };

            return (
              <div
                className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4"
                role="dialog"
                aria-modal="true"
                aria-labelledby="forced-move-modal-title"
                onMouseDown={(e) => {
                  if (e.target === e.currentTarget) onDismissPendingManualMove();
                }}
              >
                <div className="w-full max-w-md rounded-2xl bg-white border border-amber-200 shadow-2xl overflow-hidden">
                  <div className="px-5 py-4 bg-amber-50/80 border-b border-amber-200 flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0 mt-0.5">
                        <AlertTriangle className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <h3
                          id="forced-move-modal-title"
                          className="text-sm font-bold text-amber-950 leading-snug"
                        >
                          {pendingManualMove.kind === 'insert_at'
                            ? tx(
                                'Inserimento manuale fuori orario di apertura',
                                'Manual insertion falls outside opening hours'
                              )
                            : isCrossDayMove
                            ? tx(
                                `Spostamento al Giorno ${destDayNumber} fuori orario`,
                                `Move to Day ${destDayNumber} falls outside opening hours`
                              )
                            : tx(
                                'Spostamento manuale fuori orario di apertura',
                                'Manual move falls outside opening hours'
                              )}
                        </h3>
                        {destTimeRange && (
                          <div className="mt-1 flex items-center gap-1.5 text-[11px] font-mono font-semibold text-amber-900 tabular-nums flex-wrap">
                            <CalendarDays className="w-3 h-3 shrink-0" />
                            <span>
                              {tx(`Giorno ${destDayNumber}`, `Day ${destDayNumber}`)}
                              {destDayObj
                                ? ` · ${formatLocalizedDayLabel(destDayObj.dateIso, lang, destDayObj.date)}`
                                : ''}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{destTimeRange}</span>
                          </div>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={onDismissPendingManualMove}
                      className="p-1.5 rounded-lg text-amber-700/70 hover:text-amber-950 hover:bg-amber-100/80 transition-colors cursor-pointer shrink-0"
                      aria-label={tx('Chiudi', 'Close')}
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="p-5 space-y-4">
                    <p className="text-xs leading-relaxed text-slate-700">
                      {tx(
                        `Spostando «${pendingManualMove.placeTitle}», la tappa «${pendingManualMove.violation.placeTitle}» (G${pendingManualMove.violationDayNumber}) cadrebbe alle ${pendingManualMove.violation.arrivalTime}–${pendingManualMove.violation.departureTime} (${localizeOpeningSummary(pendingManualMove.violation.summary, lang) || pendingManualMove.violation.summary}). Vuoi forzare comunque lo spostamento?`,
                        `Moving "${pendingManualMove.placeTitle}" would put "${pendingManualMove.violation.placeTitle}" (D${pendingManualMove.violationDayNumber}) at ${pendingManualMove.violation.arrivalTime}–${pendingManualMove.violation.departureTime} (${localizeOpeningSummary(pendingManualMove.violation.summary, lang) || pendingManualMove.violation.summary}). Force the move anyway?`
                      )}
                    </p>

                    <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 cursor-pointer hover:bg-slate-100/70 transition-colors">
                      <input
                        type="checkbox"
                        checked={jumpAfterForcedMove}
                        onChange={(e) => setJumpAfterForcedMove(e.target.checked)}
                        className="mt-0.5 accent-blue-600 cursor-pointer shrink-0"
                      />
                      <span className="text-xs text-slate-800 leading-snug">
                        <strong className="font-semibold block text-slate-900">
                          {isCrossDayMove
                            ? tx(
                                `Vai subito al Giorno ${destDayNumber}${
                                  pendingManualMove.targetArrivalTime
                                    ? ` (${pendingManualMove.targetArrivalTime})`
                                    : ''
                                }`,
                                `Go straight to Day ${destDayNumber}${
                                  pendingManualMove.targetArrivalTime
                                    ? ` (${pendingManualMove.targetArrivalTime})`
                                    : ''
                                }`
                              )
                            : tx(
                                `Scorri alla nuova posizione${
                                  pendingManualMove.targetArrivalTime
                                    ? ` (${pendingManualMove.targetArrivalTime})`
                                    : ''
                                }`,
                                `Scroll to new position${
                                  pendingManualMove.targetArrivalTime
                                    ? ` (${pendingManualMove.targetArrivalTime})`
                                    : ''
                                }`
                              )}
                        </strong>
                        <span className="text-[11px] text-slate-500">
                          {isCrossDayMove
                            ? tx(
                                'Apre automaticamente la giornata di destinazione ed evidenzia la tappa spostata',
                                'Automatically opens the target day and highlights the moved stop'
                              )
                            : tx(
                                'Evidenzia subito la tappa nella nuova fascia oraria',
                                'Immediately highlights the stop in its new time slot'
                              )}
                        </span>
                      </span>
                    </label>

                    <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={onDismissPendingManualMove}
                        className="px-3.5 py-2 rounded-lg text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 transition-colors cursor-pointer"
                      >
                        {tx('Annulla', 'Cancel')}
                      </button>
                      <button
                        type="button"
                        onClick={handleConfirmForcedMove}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 transition-colors cursor-pointer shadow-2xs whitespace-nowrap"
                      >
                        <span>
                          {pendingManualMove.kind === 'insert_at'
                            ? tx('Forza inserimento', 'Force insert')
                            : isCrossDayMove && jumpAfterForcedMove
                            ? tx(`Forza e vai al G${destDayNumber}`, `Force & go to D${destDayNumber}`)
                            : tx('Forza spostamento', 'Force move')}
                        </span>
                        {isCrossDayMove && jumpAfterForcedMove && (
                          <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          {activeDay && (
            <div className="bg-slate-100/80 border border-slate-200/90 rounded-2xl p-3.5 sm:p-5 space-y-1.5 mb-8">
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
                  const isFixedStop = Boolean(stop.fixedBooking);
                  const isDurationLocked = Boolean(
                    !stop.anchorKind &&
                      !isFixedStop &&
                      config.lockedStopDurations?.[stop.placeId] !== undefined
                  );
                  const displaySightNumber = stopDisplayNumbers[stopIdx] || 0;
                  const isMovable =
                    !isActiveDayLocked &&
                    !isRemoved &&
                    !isFixedStop &&
                    stop.anchorKind !== 'morning_start' &&
                    stop.anchorKind !== 'evening_return';
                  const canMoveAcrossDays =
                    !isActiveDayLocked &&
                    !isRemoved &&
                    !isFixedStop &&
                    !stop.anchorKind &&
                    itineraries.length > 1;
                  const canMoveUp =
                    isMovable && minMovableIdx >= 0 && stopIdx > minMovableIdx;
                  const canMoveDown =
                    isMovable && maxMovableIdx >= 0 && stopIdx < maxMovableIdx;
                  const isDraggingThisCard =
                    draggingStop?.dayNumber === activeDay.dayNumber &&
                    draggingStop?.stopIdx === stopIdx;
                  const dropIndicator =
                    dropTargetStop?.stopIdx === stopIdx ? dropTargetStop.position : null;
                  const masterPlace =
                    allPlaces.find((p) => p.id === stop.place.id) || stop.place;
                  const canInsertBefore =
                    !isActiveDayLocked &&
                    !isRemoved &&
                    stop.anchorKind !== 'morning_start';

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
                      isMovable={isMovable}
                      canMoveAcrossDays={canMoveAcrossDays}
                      isDayLocked={isActiveDayLocked}
                      isDurationLocked={isDurationLocked}
                      lockedDayDates={config.lockedDayDates}
                      isDraggingThisCard={isDraggingThisCard}
                      isHighlighted={highlightedPlaceId === stop.place.id}
                      dropIndicator={dropIndicator}
                      liveEntry={liveDaySchedule?.byIdx[stopIdx]}
                      loadingTransitKeys={loadingTransitKeys}
                      masterPlace={masterPlace}
                      members={members}
                      bookingCache={bookingCache}
                      bookingProgress={bookingProgress}
                      openRemoveMenuIdx={openRemoveMenuIdx}
                      setOpenRemoveMenuIdx={setOpenRemoveMenuIdx}
                      openMoveDayMenuIdx={openMoveDayMenuIdx}
                      setOpenMoveDayMenuIdx={setOpenMoveDayMenuIdx}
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
                      onMoveStopToDay={onMoveStopToDay}
                      onDragStartStop={handleDragStartStop}
                      onDragOverStop={handleDragOverStop}
                      onDragLeaveStop={handleDragLeaveStop}
                      onDropOnStop={handleDropOnStop}
                      onDragEndStop={resetDragState}
                      onRemoveStopFromTrip={onRemoveStopFromTrip}
                      onMoveStopToAnotherDay={onMoveStopToAnotherDay}
                      onRestoreStop={onRestoreStop}
                      onCancelMiddayBreakInDay={onCancelMiddayBreakInDay}
                      onRestoreReplacedStop={onRestoreReplacedStop}
                      onRemoveHypothesisStop={onRemoveHypothesisStop}
                      onAdjustDuration={onAdjustDuration}
                      onToggleLockDuration={onToggleLockStopDuration}
                      onInsertStopBefore={
                        canInsertBefore
                          ? () => {
                              setInsertSlotSearch('');
                              setInsertAtSlot({
                                dayNumber: activeDay.dayNumber,
                                arrayIndex: stopIdx,
                                beforeTitle: stop.place.title,
                              });
                            }
                          : undefined
                      }
                      onQuickLockStop={onQuickLockStop}
                      onOpenFixedStopModal={onOpenFixedStopModal}
                      onUnlockFixedStop={onUnlockFixedStop}
                      onVerifyBookingPlaces={onVerifyBookingPlaces}
                      onSetManualBookingStatus={onSetManualBookingStatus}
                      onVote={onVote}
                      onSelectPlaceForMap={onSelectPlaceForMap}
                      onSwitchToMap={onSwitchToMap}
                      onRetryTransitLeg={(idx) => void retryTransitLeg(idx)}
                    />
                  );
                });
              })()}

              <DayAdditionsPanel
                activeDay={activeDay}
                isDayLocked={isActiveDayLocked}
                showAddPickerForDay={showAddPickerForDay}
                addPickerSearch={addPickerSearch}
                unassignedPlaces={unassignedPlaces}
                dayUnverifiedHypotheses={dayUnverifiedHypotheses}
                showHypothesesBox={showHypothesesBox}
                overlapTargetStops={overlapTargetStops}
                overlapTargetByPlaceId={overlapTargetByPlaceId}
                onSetShowAddPickerForDay={setShowAddPickerForDay}
                onSetAddPickerSearch={setAddPickerSearch}
                onAddStopToDay={(dayNum, place) => onAddStopToDay(dayNum, place)}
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

      {/* Between-Stops Insert Picker Modal */}
      {insertAtSlot && activeDay && insertAtSlot.dayNumber === activeDay.dayNumber && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="insert-between-modal-title"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) {
              setInsertAtSlot(null);
              setInsertSlotSearch('');
            }
          }}
        >
          <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] font-bold uppercase tracking-wider text-blue-700 mb-0.5">
                  {tx(`Giorno ${activeDay.dayNumber}`, `Day ${activeDay.dayNumber}`)}
                </div>
                <h3
                  id="insert-between-modal-title"
                  className="text-sm font-bold text-slate-900 leading-snug"
                >
                  {tx(
                    `Inserisci una tappa prima di «${insertAtSlot.beforeTitle}»`,
                    `Insert a stop before "${insertAtSlot.beforeTitle}"`
                  )}
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {tx(
                    'Scegli un luogo dai tuoi Saved Places: verrà inserito esattamente tra queste due tappe ricalcolando gli orari.',
                    'Choose a place from your Saved Places: it will be inserted right between these two stops with recalculated times.'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setInsertAtSlot(null);
                  setInsertSlotSearch('');
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
                aria-label={tx('Chiudi', 'Close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  autoFocus
                  value={insertSlotSearch}
                  onChange={(e) => setInsertSlotSearch(e.target.value)}
                  placeholder={tx(
                    'Cerca tra i tuoi luoghi salvati per nome o indirizzo...',
                    'Search your saved places by name or address...'
                  )}
                  className="w-full h-9 pl-8 pr-3 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-blue-500"
                />
              </div>

              {unassignedPlaces.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center">
                  {tx(
                    'Nessun altro luogo salvato disponibile da inserire in questa area.',
                    'No other saved places available to insert in this area.'
                  )}
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-72 overflow-y-auto pr-1">
                  {unassignedPlaces.map((p) => (
                    <button
                      key={`insert-slot-${p.id}`}
                      type="button"
                      onClick={() => {
                        const targetSlot = insertAtSlot;
                        setInsertAtSlot(null);
                        setInsertSlotSearch('');
                        onAddStopToDay(targetSlot.dayNumber, p, targetSlot.arrayIndex);
                      }}
                      className="text-left p-2.5 bg-white border border-slate-200 hover:border-blue-500 hover:bg-blue-50/40 rounded-lg text-xs cursor-pointer flex items-center justify-between gap-2 transition-colors"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-slate-900 block truncate">
                          {p.title}
                        </span>
                        <span className="text-[11px] text-slate-500 block truncate">
                          {localizeCategoryLabel(p.category, lang)}
                        </span>
                      </div>
                      <Plus className="w-4 h-4 text-blue-600 shrink-0" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
