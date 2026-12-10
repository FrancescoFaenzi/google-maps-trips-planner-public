import {
  DayItinerary,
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
 * Simulates a candidate stop sequence for a day and returns the first non-anchor active stop
 * that would fall outside its published Google Maps opening hours, or null if all stops are valid.
 */
export function findFirstClosedStopInSequence(
  day: DayItinerary,
  stops: ItineraryStop[],
  config: TripConfig
): ClosedStopViolation | null {
  const eff = resolveEffectiveDayConfig(config, day.dateIso);
  const weekday = typeof day.weekday === 'number' ? day.weekday : getWeekdayFromIso(day.dateIso);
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

    const arrivalMins = currentMins;
    const dur = Math.max(15, stop.durationMinutes || 60);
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
 * live opening hours evaluation. Tracks unwrapped monotonic `currentMins` so late-night
 * schedules past midnight evaluate accurately.
 */
export function recalculateDayTimes(day: DayItinerary, config: TripConfig): DayItinerary {
  const eff = resolveEffectiveDayConfig(config, day.dateIso);
  const weekday = typeof day.weekday === 'number' ? day.weekday : getWeekdayFromIso(day.dateIso);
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

    const arrivalMins = currentMins;
    const arrivalTime = formatMinutesClock(arrivalMins);
    if (!firstActiveArrivalTime) {
      firstActiveArrivalTime = arrivalTime;
    }

    if (stop.anchorKind === 'morning_start' || stop.anchorKind === 'evening_return') {
      const nextStop: ItineraryStop = {
        ...stop,
        stopIndex: idx + 1,
        arrivalTime,
        departureTime: arrivalTime,
        durationMinutes: 0,
        transitFromPrevious: transitInfo,
        openingStatus: undefined,
        openingSummary: undefined,
      };
      lastActiveStop = nextStop;
      lastActiveArrivalMins = arrivalMins;
      return nextStop;
    }

    if (stop.anchorKind === 'midday_break') {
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
      };
      lastActiveStop = nextStop;
      lastActiveArrivalMins = arrivalMins;
      return nextStop;
    }

    currentMins = arrivalMins + stop.durationMinutes;
    const departureTime = formatMinutesClock(currentMins);

    const openEval = evaluatePlaceOpening(
      stop.place,
      weekday,
      arrivalMins,
      stop.durationMinutes
    );

    const nextStop: ItineraryStop = {
      ...stop,
      stopIndex: idx + 1,
      arrivalTime,
      departureTime,
      transitFromPrevious: transitInfo,
      openingStatus: openEval.status,
      openingSummary: openEval.summary,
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
