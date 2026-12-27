import {
  DayItinerary,
  FixedStopBooking,
  GroupMember,
  ItineraryStop,
  MustSeeWarning,
  SavedPlace,
  TripConfig,
} from '../../types/trip';
import {
  evaluatePlaceOpening,
  getWeekdayFromIso,
  isPlaceOpenAnyTimeOnWeekday,
} from '../openingHours';
import {
  clampFixedDuration,
  getFixedStopEndTime,
  getFixedStopStartMinutes,
  getFixedStopsForDate,
  inferFixedMealSlot,
  isDayDateLocked,
  snapDurationMinutes,
} from '../fixedStops';
import { formatMinutesClock, parseHHMMToMinutes } from '../timeUtils';
import { normalizeTimeWindow } from '../timeWindow';
import { getPlaceVoteStatus } from './groupScoring';
import {
  calculateDistanceMeters,
  formatDistance,
  formatDuration,
  resolveEffectiveDayConfig,
  resolveTransitLeg,
  resolveTripDateRange,
} from './transitAndConfig';

export interface AlternativeDayMatch {
  targetDayIndex: number;
  dayNumber: number;
  dateIso: string;
}

export interface ClosedStopViolation {
  placeTitle: string;
  arrivalTime: string;
  departureTime: string;
  summary: string;
}

/**
 * Evaluates all eligible Must-see places in the active area and reports any that could not be
 * scheduled (e.g. permanently/temporarily closed, or closed on every selected trip date).
 * Respects `config.enabledListIds`, `config.excludedPlaceIds`, and non-sightseeing roles (R3-MAL-6).
 */
export function evaluateMustSeeWarnings(
  places: SavedPlace[],
  members: GroupMember[],
  config: TripConfig,
  itineraries: DayItinerary[]
): MustSeeWarning[] {
  const scheduledIds = new Set<string>();
  itineraries.forEach((d) =>
    d.stops.forEach((s) => {
      if (!s.removedState) scheduledIds.add(s.placeId);
    })
  );

  const enabledListSet =
    config.enabledListIds && config.enabledListIds.length > 0
      ? new Set(config.enabledListIds)
      : null;
  const excludedSet =
    config.excludedPlaceIds && config.excludedPlaceIds.length > 0
      ? new Set(config.excludedPlaceIds)
      : null;

  const dateIsos = resolveTripDateRange(config);
  const warnings: MustSeeWarning[] = [];

  for (const p of places) {
    if (p.needsGeocoding) continue;
    if (p.role === 'utility' || p.role === 'logistics' || p.role === 'lodging') continue;
    if (excludedSet && excludedSet.has(p.id)) continue;
    if (enabledListSet && p.listIds && p.listIds.length > 0) {
      if (!p.listIds.some((id) => enabledListSet.has(id))) continue;
    }
    if (getPlaceVoteStatus(p, members) !== 'must_see') continue;
    if (scheduledIds.has(p.id)) continue;

    if (p.businessStatus === 'CLOSED_PERMANENTLY') {
      warnings.push({
        placeId: p.id,
        title: p.title,
        reason: 'Risulta chiuso definitivamente su Google Places.',
      });
      continue;
    }
    if (p.businessStatus === 'CLOSED_TEMPORARILY') {
      warnings.push({
        placeId: p.id,
        title: p.title,
        reason: 'Risulta chiuso temporaneamente su Google Places.',
      });
      continue;
    }

    const allDaysClosed =
      dateIsos.length > 0 &&
      dateIsos.every((iso) => isPlaceOpenAnyTimeOnWeekday(p, getWeekdayFromIso(iso)) === 'closed');
    if (allDaysClosed) {
      warnings.push({
        placeId: p.id,
        title: p.title,
        reason: 'Chiuso in tutte le date selezionate del viaggio.',
      });
    } else {
      warnings.push({
        placeId: p.id,
        title: p.title,
        reason: 'Non inserito per vincoli di orario o perimetro attivo.',
      });
    }
  }

  return warnings;
}

/**
 * Simulates a candidate stop sequence for a day and returns the first non-anchor, non-fixed active stop
 * that would fall outside its published Google Maps opening hours, or null if all stops are valid.
 */
export function findFirstClosedStopInSequence(
  day: DayItinerary,
  stops: ItineraryStop[],
  config: TripConfig
): ClosedStopViolation | null {
  const eff = resolveEffectiveDayConfig(config, day.dateIso);
  const weekday = typeof day.weekday === 'number' ? day.weekday : getWeekdayFromIso(day.dateIso);
  const fixedForDay = new Map<string, FixedStopBooking>(
    getFixedStopsForDate(config.fixedStops, day.dateIso).map((fs) => [fs.placeId, fs])
  );
  let currentMins = parseHHMMToMinutes(eff.startTime || '08:30');
  let lastActive: ItineraryStop | null = null;

  for (const stop of stops) {
    if (stop.removedState) continue;
    // Parallel/overlapping hypotheses explicitly chosen by the user don't shift main timeline clock
    if (stop.isHypothesis && stop.overlapsWithStopTitle) {
      continue;
    }

    if (lastActive) {
      const dist = calculateDistanceMeters(
        lastActive.place.lat,
        lastActive.place.lng,
        stop.place.lat,
        stop.place.lng
      );
      const leg = resolveTransitLeg(dist, eff.travelMode, eff.allowedTransitOptions);
      currentMins += leg.durationMinutes;
    }

    if (stop.anchorKind === 'morning_start' || stop.anchorKind === 'evening_return') {
      lastActive = stop;
      continue;
    }
    if (stop.anchorKind === 'midday_break') {
      currentMins += Math.max(15, Math.min(240, stop.durationMinutes || 60));
      lastActive = stop;
      continue;
    }

    const activeFixed = fixedForDay.get(stop.placeId) || stop.fixedBooking;
    if (activeFixed) {
      const fixedStartMins = getFixedStopStartMinutes(activeFixed);
      const fixedDur = clampFixedDuration(activeFixed.durationMinutes);
      currentMins = Math.max(currentMins, fixedStartMins + fixedDur);
      lastActive = stop;
      continue;
    }

    const arrivalMins = currentMins;
    const lockedDur = config.lockedStopDurations?.[stop.placeId];
    const dur =
      typeof lockedDur === 'number' && Number.isFinite(lockedDur)
        ? snapDurationMinutes(lockedDur)
        : Math.max(15, stop.durationMinutes || 60);
    const evalRes = evaluatePlaceOpening(stop.place, weekday, arrivalMins, dur);
    if (evalRes.status === 'closed') {
      return {
        placeTitle: stop.place.title,
        arrivalTime: formatMinutesClock(arrivalMins),
        departureTime: formatMinutesClock(arrivalMins + dur),
        summary: evalRes.summary,
      };
    }

    currentMins += dur;
    lastActive = stop;
  }

  return null;
}

/**
 * Inserts `newStop` into the geographically best position among the active stops of `day`,
 * strictly respecting Morning Start (index 0) and Evening Return (last index) boundaries.
 */
export function insertStopIntoBestPosition(
  day: DayItinerary,
  newStop: ItineraryStop
): ItineraryStop[] {
  const arr = [...day.stops];
  const activeIndices: number[] = [];
  arr.forEach((s, idx) => {
    if (!s.removedState) activeIndices.push(idx);
  });

  if (activeIndices.length === 0) {
    return [...arr, newStop];
  }

  const firstActiveIdx = activeIndices[0];
  const lastActiveIdx = activeIndices[activeIndices.length - 1];
  const hasStartAnchor = arr[firstActiveIdx]?.anchorKind === 'morning_start';
  const hasEndAnchor = arr[lastActiveIdx]?.anchorKind === 'evening_return';

  const minPos = hasStartAnchor ? 1 : 0;
  const maxPos = hasEndAnchor ? activeIndices.length - 1 : activeIndices.length;

  let bestInsertArrayIdx = hasEndAnchor ? lastActiveIdx : arr.length;
  let bestDeltaMeters = Number.POSITIVE_INFINITY;

  for (let pos = minPos; pos <= maxPos; pos++) {
    const prevStop = pos > 0 ? arr[activeIndices[pos - 1]] : null;
    const nextStop = pos < activeIndices.length ? arr[activeIndices[pos]] : null;

    let delta = 0;
    if (prevStop && nextStop) {
      const direct = calculateDistanceMeters(
        prevStop.place.lat,
        prevStop.place.lng,
        nextStop.place.lat,
        nextStop.place.lng
      );
      const via =
        calculateDistanceMeters(
          prevStop.place.lat,
          prevStop.place.lng,
          newStop.place.lat,
          newStop.place.lng
        ) +
        calculateDistanceMeters(
          newStop.place.lat,
          newStop.place.lng,
          nextStop.place.lat,
          nextStop.place.lng
        );
      delta = via - direct;
    } else if (prevStop) {
      delta = calculateDistanceMeters(
        prevStop.place.lat,
        prevStop.place.lng,
        newStop.place.lat,
        newStop.place.lng
      );
    } else if (nextStop) {
      delta = calculateDistanceMeters(
        newStop.place.lat,
        newStop.place.lng,
        nextStop.place.lat,
        nextStop.place.lng
      );
    }

    if (delta < bestDeltaMeters) {
      bestDeltaMeters = delta;
      bestInsertArrayIdx = pos < activeIndices.length ? activeIndices[pos] : arr.length;
    }
  }

  arr.splice(bestInsertArrayIdx, 0, newStop);
  return arr;
}

/**
 * Finds the best alternative day in the itinerary for rescheduling a stop removed from `sourceDayIndex`.
 * Evaluates weekday opening status, geographic proximity to that day's active stops, and remaining time headroom.
 */
export function findBestAlternativeDayForStop(
  place: SavedPlace,
  stopDurationMinutes: number,
  sourceDayIndex: number,
  itineraries: DayItinerary[],
  config: TripConfig
): AlternativeDayMatch | null {
  if (itineraries.length < 2) return null;

  let best: { match: AlternativeDayMatch; score: number } | null = null;

  for (let idx = 0; idx < itineraries.length; idx++) {
    if (idx === sourceDayIndex) continue;
    const day = itineraries[idx];

    if (isDayDateLocked(config.lockedDayDates, day.dateIso)) {
      continue;
    }

    if (day.stops.some((s) => !s.removedState && s.placeId === place.id)) {
      continue;
    }

    const weekday = typeof day.weekday === 'number' ? day.weekday : getWeekdayFromIso(day.dateIso);
    const openStatus = isPlaceOpenAnyTimeOnWeekday(place, weekday);
    if (openStatus === 'closed') continue;

    const eff = resolveEffectiveDayConfig(config, day.dateIso);
    const { endMins } = normalizeTimeWindow(eff.startTime, eff.endTime);
    const activeStops = day.stops.filter((s) => !s.removedState);
    const activeSights = activeStops.filter((s) => !s.anchorKind);

    const trialStop: ItineraryStop = {
      stopIndex: 1,
      placeId: place.id,
      place,
      arrivalTime: eff.startTime,
      departureTime: eff.startTime,
      durationMinutes: stopDurationMinutes,
    };
    const trialStops = insertStopIntoBestPosition(day, trialStop);
    const closedViolation = findFirstClosedStopInSequence(day, trialStops, config);
    if (closedViolation) continue;

    let avgDistMeters = 2500;
    if (activeSights.length > 0) {
      let minDist = Infinity;
      let sumDist = 0;
      for (const st of activeSights) {
        const d = calculateDistanceMeters(place.lat, place.lng, st.place.lat, st.place.lng);
        if (d < minDist) minDist = d;
        sumDist += d;
      }
      avgDistMeters = minDist * 0.65 + (sumDist / activeSights.length) * 0.35;
    }

    const dayEndMins = parseHHMMToMinutes(day.endTime || eff.startTime);
    const headroomMins = endMins - dayEndMins;
    const fitsComfortably = headroomMins >= stopDurationMinutes + 15;

    let score = 0;
    score += openStatus === 'open' ? 25 : 0;
    score += fitsComfortably ? 35 : Math.max(-45, (headroomMins - stopDurationMinutes) * 0.45);
    score += Math.max(-40, 28 - avgDistMeters / 220);
    score -= activeSights.length * 2.5;

    if (!best || score > best.score) {
      best = {
        match: {
          targetDayIndex: idx,
          dayNumber: day.dayNumber,
          dateIso: day.dateIso,
        },
        score,
      };
    }
  }

  return best ? best.match : null;
}

/**
 * Pure schedule recalculation for a single DayItinerary using per-day effective config +
 * live opening hours evaluation + hard-locked fixed stops preservation.
 * Tracks unwrapped monotonic `currentMins` so late-night schedules past midnight evaluate accurately.
 */
export function recalculateDayTimes(day: DayItinerary, config: TripConfig): DayItinerary {
  const eff = resolveEffectiveDayConfig(config, day.dateIso);
  const weekday = typeof day.weekday === 'number' ? day.weekday : getWeekdayFromIso(day.dateIso);
  const hasConfigFixedList = Array.isArray(config.fixedStops);
  const fixedForDay = new Map<string, FixedStopBooking>(
    getFixedStopsForDate(config.fixedStops, day.dateIso).map((fs) => [fs.placeId, fs])
  );

  let currentMins = parseHHMMToMinutes(eff.startTime || '08:30');
  let totalDist = 0;
  let totalTransitMins = 0;
  let lastActiveStop: ItineraryStop | null = null;
  let lastActiveArrivalMins = currentMins;
  let firstActiveArrivalTime: string | null = null;

  const updatedStops = day.stops.map((stop, idx) => {
    if (stop.removedState) {
      return {
        ...stop,
        stopIndex: idx + 1,
        transitFromPrevious: undefined,
        fixedConflictMinutes: undefined,
      };
    }

    if (stop.isHypothesis && stop.overlapsWithStopTitle) {
      const alignedMins = lastActiveStop ? lastActiveArrivalMins : currentMins;
      const alignedArrival = formatMinutesClock(alignedMins);
      const dur = stop.durationMinutes || 60;
      const alignedDeparture = formatMinutesClock(alignedMins + dur);
      const openEval = evaluatePlaceOpening(stop.place, weekday, alignedMins, dur);
      return {
        ...stop,
        stopIndex: idx + 1,
        arrivalTime: alignedArrival,
        departureTime: alignedDeparture,
        transitFromPrevious: undefined,
        openingStatus: openEval.status,
        openingSummary: openEval.summary,
        fixedConflictMinutes: undefined,
      };
    }

    let transitInfo = undefined;
    if (lastActiveStop) {
      const prev = lastActiveStop.place;
      const dist = calculateDistanceMeters(prev.lat, prev.lng, stop.place.lat, stop.place.lng);
      const leg = resolveTransitLeg(dist, eff.travelMode, eff.allowedTransitOptions);
      totalDist += dist;
      totalTransitMins += leg.durationMinutes;
      transitInfo = {
        distanceMeters: dist,
        durationMinutes: leg.durationMinutes,
        mode: leg.resolvedMode,
        modeLabel: leg.modeLabel,
        formattedDistance: formatDistance(dist),
        formattedDuration: formatDuration(leg.durationMinutes),
        details: leg.details,
      };
      currentMins += leg.durationMinutes;
    }

    if (stop.anchorKind === 'morning_start' || stop.anchorKind === 'evening_return') {
      const arrivalMins = currentMins;
      const arrivalTime = formatMinutesClock(arrivalMins);
      if (!firstActiveArrivalTime) {
        firstActiveArrivalTime = arrivalTime;
      }
      const nextStop: ItineraryStop = {
        ...stop,
        stopIndex: idx + 1,
        arrivalTime,
        departureTime: arrivalTime,
        durationMinutes: 0,
        transitFromPrevious: transitInfo,
        openingStatus: undefined,
        openingSummary: undefined,
        fixedBooking: undefined,
        fixedConflictMinutes: undefined,
      };
      lastActiveStop = nextStop;
      lastActiveArrivalMins = arrivalMins;
      return nextStop;
    }

    if (stop.anchorKind === 'midday_break') {
      const arrivalMins = currentMins;
      const arrivalTime = formatMinutesClock(arrivalMins);
      if (!firstActiveArrivalTime) {
        firstActiveArrivalTime = arrivalTime;
      }
      const breakDur = Math.max(15, Math.min(240, stop.durationMinutes || 60));
      currentMins = arrivalMins + breakDur;
      const departureTime = formatMinutesClock(currentMins);
      const nextStop: ItineraryStop = {
        ...stop,
        stopIndex: idx + 1,
        arrivalTime,
        departureTime,
        durationMinutes: breakDur,
        transitFromPrevious: transitInfo,
        openingStatus: undefined,
        openingSummary: undefined,
        fixedBooking: undefined,
        fixedConflictMinutes: undefined,
      };
      lastActiveStop = nextStop;
      lastActiveArrivalMins = arrivalMins;
      return nextStop;
    }

    // Resolve whether this stop is hard-locked as a fixed booking on this calendar date
    const activeFixed = hasConfigFixedList
      ? fixedForDay.get(stop.placeId)
      : stop.fixedBooking;

    if (activeFixed) {
      const fixedStartMins = getFixedStopStartMinutes(activeFixed);
      const dur = clampFixedDuration(activeFixed.durationMinutes);
      const fixedEndMins = fixedStartMins + dur;
      const conflictMins =
        lastActiveStop && currentMins > fixedStartMins ? currentMins - fixedStartMins : 0;

      const arrivalTime = formatMinutesClock(fixedStartMins);
      const departureTime = formatMinutesClock(fixedEndMins);
      if (!firstActiveArrivalTime) {
        firstActiveArrivalTime = arrivalTime;
      }

      const openEval = evaluatePlaceOpening(stop.place, weekday, fixedStartMins, dur);
      currentMins = Math.max(currentMins, fixedEndMins);

      const nextStop: ItineraryStop = {
        ...stop,
        stopIndex: idx + 1,
        arrivalTime,
        departureTime,
        durationMinutes: dur,
        transitFromPrevious: transitInfo,
        openingStatus: openEval.status,
        openingSummary: openEval.summary,
        fixedBooking: activeFixed,
        fixedConflictMinutes: conflictMins > 0 ? conflictMins : undefined,
      };
      lastActiveStop = nextStop;
      lastActiveArrivalMins = fixedStartMins;
      return nextStop;
    }

    const arrivalMins = currentMins;
    const arrivalTime = formatMinutesClock(arrivalMins);
    if (!firstActiveArrivalTime) {
      firstActiveArrivalTime = arrivalTime;
    }

    const lockedDur = config.lockedStopDurations?.[stop.placeId];
    const effectiveDur =
      typeof lockedDur === 'number' && Number.isFinite(lockedDur)
        ? snapDurationMinutes(lockedDur)
        : Math.max(15, stop.durationMinutes || 60);

    currentMins = arrivalMins + effectiveDur;
    const departureTime = formatMinutesClock(currentMins);

    const openEval = evaluatePlaceOpening(
      stop.place,
      weekday,
      arrivalMins,
      effectiveDur
    );

    const nextStop: ItineraryStop = {
      ...stop,
      stopIndex: idx + 1,
      arrivalTime,
      departureTime,
      durationMinutes: effectiveDur,
      transitFromPrevious: transitInfo,
      openingStatus: openEval.status,
      openingSummary: openEval.summary,
      fixedBooking: undefined,
      fixedConflictMinutes: undefined,
    };
    lastActiveStop = nextStop;
    lastActiveArrivalMins = arrivalMins;
    return nextStop;
  });

  return {
    ...day,
    stops: updatedStops,
    totalDistanceMeters: totalDist,
    totalDurationMinutes: totalTransitMins,
    startTime: firstActiveArrivalTime || eff.startTime || '08:30',
    endTime: formatMinutesClock(currentMins),
    targetStartTime: eff.startTime,
    targetEndTime: eff.endTime,
    effectiveTravelMode: eff.travelMode,
  };
}

/**
 * Computes the final 0-based destination index in a stop array when dragging `fromIdx`
 * and dropping either `'before'` or `'after'` `targetIdx`.
 */
export function computeDropTargetIndex(
  fromIdx: number,
  targetIdx: number,
  position: 'before' | 'after'
): number {
  const rawInsertSlot = position === 'before' ? targetIdx : targetIdx + 1;
  return fromIdx < rawInsertSlot ? rawInsertSlot - 1 : rawInsertSlot;
}

/**
 * Pure helper that moves a single movable stop from `fromIdx` to `toIdx` (0-based),
 * strictly keeping `morning_start` pinned at the start, `evening_return` pinned at the end,
 * and preventing fixed/booked stops from being dragged.
 * Returns null if the stop is not movable or the move would be a no-op.
 */
export function reorderStopInDayStops(
  stops: ItineraryStop[],
  fromIdx: number,
  toIdx: number
): ItineraryStop[] | null {
  const source = stops[fromIdx];
  if (
    !source ||
    source.removedState ||
    source.fixedBooking ||
    source.anchorKind === 'morning_start' ||
    source.anchorKind === 'evening_return'
  ) {
    return null;
  }

  const movableIndices: number[] = [];
  stops.forEach((s, idx) => {
    if (
      !s.removedState &&
      s.anchorKind !== 'morning_start' &&
      s.anchorKind !== 'evening_return'
    ) {
      movableIndices.push(idx);
    }
  });
  if (movableIndices.length < 2) return null;

  const minMovableIdx = movableIndices[0];
  const maxMovableIdx = movableIndices[movableIndices.length - 1];
  const clampedTo = Math.max(minMovableIdx, Math.min(maxMovableIdx, toIdx));
  if (clampedTo === fromIdx) return null;

  const next = [...stops];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(clampedTo, 0, moved);
  return next;
}

export interface MoveStopToSpecificDayParams {
  itineraries: DayItinerary[];
  sourceDayNumber: number;
  stopIndex: number; // 1-based stopIndex
  targetDayNumber: number;
  config: TripConfig;
  forceOverride?: boolean;
  nowIso?: string;
}

export interface MoveStopToSpecificDayResult {
  status: 'moved' | 'conflict' | 'already_present' | 'invalid';
  nextItineraries?: DayItinerary[];
  violation?: ClosedStopViolation;
  violationDayNumber?: number;
  movedPlaceId?: string;
  movedPlaceTitle?: string;
  targetArrivalTime?: string;
  targetDepartureTime?: string;
}

/**
 * Pure cross-day move from `sourceDayNumber` to an explicit `targetDayNumber`.
 * Validates opening hours on both destination and source days unless `forceOverride` is true.
 * Preserves reversible ghost cards (`removedState.reason === 'moved_to_day'`) on the source day.
 */
export function moveStopToSpecificDay({
  itineraries,
  sourceDayNumber,
  stopIndex,
  targetDayNumber,
  config,
  forceOverride = false,
  nowIso = new Date().toISOString(),
}: MoveStopToSpecificDayParams): MoveStopToSpecificDayResult {
  if (sourceDayNumber === targetDayNumber) {
    return { status: 'invalid' };
  }

  const sourceDayIdx = itineraries.findIndex((d) => d.dayNumber === sourceDayNumber);
  const targetDayIdx = itineraries.findIndex((d) => d.dayNumber === targetDayNumber);
  if (sourceDayIdx < 0 || targetDayIdx < 0) {
    return { status: 'invalid' };
  }

  const sourceDay = itineraries[sourceDayIdx];
  const targetDay = itineraries[targetDayIdx];
  const targetStop = sourceDay.stops[stopIndex - 1];
  if (!targetStop || targetStop.removedState || targetStop.anchorKind || targetStop.fixedBooking) {
    return { status: 'invalid' };
  }

  if (targetDay.stops.some((s) => !s.removedState && s.placeId === targetStop.placeId)) {
    return { status: 'already_present', movedPlaceTitle: targetStop.place.title };
  }

  const movedCopy: ItineraryStop = {
    stopIndex: 1,
    placeId: targetStop.placeId,
    place: targetStop.place,
    arrivalTime: '10:00',
    departureTime: '11:00',
    durationMinutes: targetStop.durationMinutes,
    mealSlot: targetStop.mealSlot,
    isHypothesis: targetStop.isHypothesis,
  };

  // Remove any stale removed ghost of the same place on the target day before inserting
  const cleanedTargetDay: DayItinerary = {
    ...targetDay,
    stops: targetDay.stops.filter(
      (s) => !(s.removedState && s.placeId === targetStop.placeId)
    ),
  };
  const candidateTargetStops = insertStopIntoBestPosition(cleanedTargetDay, movedCopy);

  const candidateSourceStops = sourceDay.stops.map((s, sIdx) =>
    sIdx === stopIndex - 1
      ? {
          ...s,
          removedState: {
            reason: 'moved_to_day' as const,
            removedAt: nowIso,
            targetDayNumber: targetDay.dayNumber,
            targetDayDateIso: targetDay.dateIso,
            originalDurationMinutes: s.durationMinutes,
          },
        }
      : s
  );

  if (!forceOverride) {
    const previewTargetDay = recalculateDayTimes(
      { ...cleanedTargetDay, stops: candidateTargetStops },
      config
    );
    const previewMovedStop = previewTargetDay.stops.find(
      (s) => !s.removedState && !s.anchorKind && s.placeId === targetStop.placeId
    );

    const targetViolation = findFirstClosedStopInSequence(
      cleanedTargetDay,
      candidateTargetStops,
      config
    );
    if (targetViolation) {
      return {
        status: 'conflict',
        violation: targetViolation,
        violationDayNumber: targetDay.dayNumber,
        movedPlaceId: targetStop.placeId,
        movedPlaceTitle: targetStop.place.title,
        targetArrivalTime: previewMovedStop?.arrivalTime,
        targetDepartureTime: previewMovedStop?.departureTime,
      };
    }

    const sourceViolation = findFirstClosedStopInSequence(
      sourceDay,
      candidateSourceStops,
      config
    );
    if (sourceViolation) {
      return {
        status: 'conflict',
        violation: sourceViolation,
        violationDayNumber: sourceDay.dayNumber,
        movedPlaceId: targetStop.placeId,
        movedPlaceTitle: targetStop.place.title,
        targetArrivalTime: previewMovedStop?.arrivalTime,
        targetDepartureTime: previewMovedStop?.departureTime,
      };
    }
  }

  const nextItineraries = itineraries.map((day, idx) => {
    if (idx === sourceDayIdx) {
      return recalculateDayTimes({ ...day, stops: candidateSourceStops }, config);
    }
    if (idx === targetDayIdx) {
      return recalculateDayTimes({ ...cleanedTargetDay, stops: candidateTargetStops }, config);
    }
    return day;
  });

  const committedMovedStop = nextItineraries[targetDayIdx]?.stops.find(
    (s) => !s.removedState && !s.anchorKind && s.placeId === targetStop.placeId
  );

  return {
    status: 'moved',
    nextItineraries,
    movedPlaceId: targetStop.placeId,
    movedPlaceTitle: targetStop.place.title,
    targetArrivalTime: committedMovedStop?.arrivalTime,
    targetDepartureTime: committedMovedStop?.departureTime,
  };
}

/**
 * Inserts or updates a fixed stop inside `day` at the chronological position matching
 * `booking.startTime`, preserving the exact relative order of all other stops in the day
 * (no re-optimization of surrounding stops). Respects `morning_start` and `evening_return` anchors.
 */
export function insertFixedStopChronologically(
  day: DayItinerary,
  booking: FixedStopBooking,
  place: SavedPlace,
  config: TripConfig
): DayItinerary {
  const existingStop = day.stops.find(
    (s) =>
      !s.removedState &&
      !s.anchorKind &&
      (s.placeId === booking.placeId || s.place.id === booking.placeId)
  );

  // Remove any active or stale ghost copy of this place in the target day first
  const remaining = day.stops.filter(
    (s) => s.anchorKind || (s.placeId !== booking.placeId && s.place.id !== booking.placeId)
  );

  const fixedStop: ItineraryStop = {
    ...(existingStop || {
      stopIndex: 1,
      placeId: booking.placeId,
      place,
      arrivalTime: booking.startTime,
      departureTime: getFixedStopEndTime(booking),
      durationMinutes: clampFixedDuration(booking.durationMinutes),
    }),
    placeId: booking.placeId,
    place,
    arrivalTime: booking.startTime,
    departureTime: getFixedStopEndTime(booking),
    durationMinutes: clampFixedDuration(booking.durationMinutes),
    mealSlot: existingStop?.mealSlot ?? inferFixedMealSlot(place, booking.startTime),
    fixedBooking: booking,
    removedState: undefined,
  };

  const targetStartMins = getFixedStopStartMinutes(booking);

  let morningEndIdx = 0;
  let eveningStartIdx = remaining.length;
  for (let i = 0; i < remaining.length; i++) {
    const s = remaining[i];
    if (!s.removedState && s.anchorKind === 'morning_start') {
      morningEndIdx = i + 1;
    }
    if (!s.removedState && s.anchorKind === 'evening_return') {
      eveningStartIdx = Math.min(eveningStartIdx, i);
    }
  }

  let insertIdx = eveningStartIdx;
  for (let i = morningEndIdx; i < eveningStartIdx; i++) {
    const s = remaining[i];
    if (s.removedState) continue;
    const stopStartMins = s.fixedBooking
      ? getFixedStopStartMinutes(s.fixedBooking)
      : parseHHMMToMinutes(s.arrivalTime, 720);
    if (stopStartMins > targetStartMins) {
      insertIdx = i;
      break;
    }
  }

  const nextStops = [...remaining];
  nextStops.splice(insertIdx, 0, fixedStop);
  return recalculateDayTimes({ ...day, stops: nextStops }, config);
}


