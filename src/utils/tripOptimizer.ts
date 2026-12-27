import {
  DayItinerary,
  FixedStopBooking,
  GroupMember,
  SavedPlace,
  TripConfig,
} from '../types/trip';
import {
  getTodayIso,
  getWeekdayFromIso,
  isPlaceOpenAnyTimeOnWeekday,
} from './openingHours';
import {
  FixedStopOptimizeScope,
  getFixedStopsForDate,
  isDayDateLocked,
  normalizeFixedStops,
  normalizeLockedDayDates,
  normalizeLockedStopDurations,
} from './fixedStops';
import {
  DEFAULT_DAILY_PACE_CONFIG,
  GroupDerivedProfile,
  applyGroupPreferencesToConfig,
  computeGroupScore,
  deriveGroupProfile,
  getPlaceVoteStatus,
} from './optimizer/groupScoring';
import {
  ALL_HYBRID_OPTIONS,
  DEFAULT_HYBRID_OPTIONS,
  MIX_WALK_METRO_OPTIONS,
  PACE_PRESETS,
  ResolvedDayConfig,
  calculateDistanceMeters,
  deriveTravelModeFromOptions,
  estimateTransitDurationMinutes,
  formatDistance,
  formatDuration,
  hasCustomDayOverride,
  normalizeAllowedTransitOptions,
  resolveEffectiveDayConfig,
  resolveTransitLeg,
  resolveTripDateRange,
} from './optimizer/transitAndConfig';
import {
  AlternativeDayMatch,
  ClosedStopViolation,
  evaluateMustSeeWarnings,
  findBestAlternativeDayForStop,
  findFirstClosedStopInSequence,
  insertFixedStopChronologically,
  insertStopIntoBestPosition,
  recalculateDayTimes,
} from './optimizer/manualOperations';
import {
  buildDayAnchors,
  buildEligiblePools,
  classifyPlaceType,
  getCategoryDwellTimeMinutes,
  getRoutingProfile,
  selectOpeningHoursCandidates,
} from './optimizer/dwellAndScoring';
import { buildSingleDayItinerary } from './optimizer/dayBuilder';

export {
  ALL_HYBRID_OPTIONS,
  DEFAULT_DAILY_PACE_CONFIG,
  DEFAULT_HYBRID_OPTIONS,
  MIX_WALK_METRO_OPTIONS,
  PACE_PRESETS,
  applyGroupPreferencesToConfig,
  calculateDistanceMeters,
  classifyPlaceType,
  computeGroupScore,
  deriveGroupProfile,
  deriveTravelModeFromOptions,
  estimateTransitDurationMinutes,
  evaluateMustSeeWarnings,
  findBestAlternativeDayForStop,
  findFirstClosedStopInSequence,
  formatDistance,
  formatDuration,
  getCategoryDwellTimeMinutes,
  getPlaceVoteStatus,
  hasCustomDayOverride,
  insertStopIntoBestPosition,
  normalizeAllowedTransitOptions,
  recalculateDayTimes,
  resolveEffectiveDayConfig,
  resolveTransitLeg,
  resolveTripDateRange,
  selectOpeningHoursCandidates,
};
export type {
  AlternativeDayMatch,
  ClosedStopViolation,
  GroupDerivedProfile,
  ResolvedDayConfig,
};

export function optimizeGroupTrip(
  places: SavedPlace[],
  members: GroupMember[],
  config: TripConfig,
  existingItineraries?: DayItinerary[]
): DayItinerary[] {
  const pools = buildEligiblePools(places, config, members);
  const allFixedStops = normalizeFixedStops(config.fixedStops);
  const lockedDayDates = normalizeLockedDayDates(config.lockedDayDates);
  const lockedDateSet = new Set(lockedDayDates);
  const lockedStopDurations = normalizeLockedStopDurations(config.lockedStopDurations);
  const dateIsos = resolveTripDateRange(config);
  const dateSet = new Set(dateIsos);
  const inRangeFixedStops = allFixedStops.filter((fs) => dateSet.has(fs.dateIso));

  const preservedLockedByDate = new Map<string, DayItinerary>();
  if (Array.isArray(existingItineraries) && lockedDateSet.size > 0) {
    for (const day of existingItineraries) {
      if (day?.dateIso && lockedDateSet.has(day.dateIso) && dateSet.has(day.dateIso)) {
        preservedLockedByDate.set(day.dateIso, day);
      }
    }
  }

  if (
    pools.poolSource.length === 0 &&
    inRangeFixedStops.length === 0 &&
    preservedLockedByDate.size === 0
  ) {
    return [];
  }

  const placesById = new Map<string, SavedPlace>();
  for (const p of places) {
    placesById.set(p.id, p);
  }

  const daysCount = dateIsos.length;
  const discoveryMode = config.discoveryMode || 'balanced';
  const variationSeed = config.variationSeed || 0;
  const globalRoutingProfile = getRoutingProfile(config.travelMode, config.allowedTransitOptions);

  const groupProfile = deriveGroupProfile(members);
  const scoreMap = new Map<string, number>();
  for (const p of pools.poolSource) {
    scoreMap.set(p.id, computeGroupScore(p, members, discoveryMode, groupProfile));
  }

  const usageCount = new Map<string, number>();
  pools.poolSource.forEach((p) => usageCount.set(p.id, 0));

  // Reserve all stops already frozen inside locked days so unlocked days never duplicate them
  const reservedPlaceIdSet = new Set<string>();
  preservedLockedByDate.forEach((lockedDay) => {
    lockedDay.stops.forEach((st) => {
      if (st.anchorKind || st.removedState) return;
      reservedPlaceIdSet.add(st.placeId);
      usageCount.set(st.placeId, (usageCount.get(st.placeId) || 0) + 1);
    });
  });

  // Reserve every in-range fixed stop up front so it is never duplicated onto another day
  for (const fs of inRangeFixedStops) {
    reservedPlaceIdSet.add(fs.placeId);
    usageCount.set(fs.placeId, (usageCount.get(fs.placeId) || 0) + 1);
  }

  const fallbackCenterAnchor = {
    lat: config.destinationCenter?.lat ?? inRangeFixedStops[0]?.placeSnapshot.lat ?? 0,
    lng: config.destinationCenter?.lng ?? inRangeFixedStops[0]?.placeSnapshot.lng ?? 0,
    zoneHint: config.destination || 'Area',
  };

  const anchors =
    pools.poolSource.length > 0
      ? buildDayAnchors(
          pools.poolSource,
          daysCount,
          scoreMap,
          globalRoutingProfile,
          discoveryMode,
          variationSeed
        )
      : Array.from({ length: daysCount }, () => fallbackCenterAnchor);

  // Assign every non-fixed, non-locked-day Must-see place to the best open UNLOCKED day
  const mustSeePlaces = pools.poolSource.filter(
    (p) => !reservedPlaceIdSet.has(p.id) && getPlaceVoteStatus(p, members) === 'must_see'
  );
  const dayMustSees: Array<SavedPlace[]> = Array.from({ length: daysCount }, () => []);

  for (const ms of mustSeePlaces) {
    let bestDayIdx = -1;
    let bestDayCost = Infinity;
    for (let dIdx = 0; dIdx < daysCount; dIdx++) {
      if (preservedLockedByDate.has(dateIsos[dIdx])) continue;
      const wd = getWeekdayFromIso(dateIsos[dIdx]);
      const openStatus = isPlaceOpenAnyTimeOnWeekday(ms, wd);
      if (openStatus === 'closed') continue;

      const anchor = anchors[dIdx];
      const dist = anchor
        ? calculateDistanceMeters(ms.lat, ms.lng, anchor.lat, anchor.lng)
        : 0;
      const loadPenalty = dayMustSees[dIdx].length * 3500;
      const openBonus = openStatus === 'open' ? -2500 : 0;
      const cost = dist + loadPenalty + openBonus;
      if (cost < bestDayCost) {
        bestDayCost = cost;
        bestDayIdx = dIdx;
      }
    }
    if (bestDayIdx >= 0) {
      dayMustSees[bestDayIdx].push(ms);
    }
  }

  const dayItineraries: DayItinerary[] = [];

  for (let dayIdx = 0; dayIdx < daysCount; dayIdx++) {
    const dateIso = dateIsos[dayIdx];
    const preserved = preservedLockedByDate.get(dateIso);
    if (preserved) {
      dayItineraries.push({
        ...preserved,
        dayNumber: dayIdx + 1,
      });
      continue;
    }

    const eff = resolveEffectiveDayConfig(config, dateIso);
    const dayFixedStops = getFixedStopsForDate(inRangeFixedStops, dateIso);

    let anchor = anchors[dayIdx] || fallbackCenterAnchor;
    if (eff.travelMode !== config.travelMode && pools.poolSource.length > 0) {
      const customProfile = getRoutingProfile(eff.travelMode, eff.allowedTransitOptions);
      const customAnchors = buildDayAnchors(
        pools.poolSource,
        daysCount,
        scoreMap,
        customProfile,
        discoveryMode,
        eff.variationSeed
      );
      if (customAnchors[dayIdx]) {
        anchor = customAnchors[dayIdx];
      }
    }

    // If this day has fixed stops and no custom anchor override, bias the zone anchor slightly toward the first fixed stop
    if (dayFixedStops.length > 0 && pools.poolSource.length === 0) {
      const firstFixed = placesById.get(dayFixedStops[0].placeId) || dayFixedStops[0].placeSnapshot;
      anchor = { lat: firstFixed.lat, lng: firstFixed.lng, zoneHint: firstFixed.title };
    }

    const dayPlan = buildSingleDayItinerary({
      dayIdx,
      dateIso,
      anchor,
      eff,
      pools,
      scoreMap,
      usageCount,
      guaranteedMustSees: dayMustSees[dayIdx],
      fixedStops: dayFixedStops,
      placesById,
      lockedStopDurations,
      hardReservedIds: reservedPlaceIdSet,
    });

    dayItineraries.push(dayPlan);
  }

  return dayItineraries;
}

/**
 * Re-optimizes ONLY a single day (targetDayIndex), keeping all other days completely frozen,
 * preserving all fixed/booked stops on that date, and preventing duplicates with stops already scheduled on other days.
 */
export function optimizeSingleDay(
  places: SavedPlace[],
  members: GroupMember[],
  config: TripConfig,
  currentItineraries: DayItinerary[],
  targetDayIndex: number,
  options?: {
    guaranteedExtraPlaces?: SavedPlace[];
    overrideAnchor?: { lat: number; lng: number; zoneHint: string };
  }
): DayItinerary[] {
  if (targetDayIndex < 0 || targetDayIndex >= currentItineraries.length) {
    return currentItineraries;
  }

  const targetDay = currentItineraries[targetDayIndex];
  const dateIsos = resolveTripDateRange(config);
  const dateIso = targetDay.dateIso || dateIsos[targetDayIndex] || getTodayIso();

  // Locked days are strictly immune to single-day optimization
  if (isDayDateLocked(config.lockedDayDates, dateIso)) {
    return currentItineraries;
  }

  const pools = buildEligiblePools(places, config, members);
  const allFixedStops = normalizeFixedStops(config.fixedStops);
  const lockedStopDurations = normalizeLockedStopDurations(config.lockedStopDurations);
  const dayFixedStops = getFixedStopsForDate(allFixedStops, dateIso);

  if (
    pools.poolSource.length === 0 &&
    dayFixedStops.length === 0 &&
    (!options?.guaranteedExtraPlaces || options.guaranteedExtraPlaces.length === 0)
  ) {
    return currentItineraries;
  }

  const placesById = new Map<string, SavedPlace>();
  for (const p of places) {
    placesById.set(p.id, p);
  }

  const eff = resolveEffectiveDayConfig(config, dateIso);
  const discoveryMode = config.discoveryMode || 'balanced';
  const routingProfile = getRoutingProfile(eff.travelMode, eff.allowedTransitOptions);

  const groupProfile = deriveGroupProfile(members);
  const scoreMap = new Map<string, number>();
  for (const p of pools.poolSource) {
    scoreMap.set(p.id, computeGroupScore(p, members, discoveryMode, groupProfile));
  }

  // Mark all sightseeing places used in OTHER days + ALL fixed stops as already reserved
  const usageCount = new Map<string, number>();
  pools.poolSource.forEach((p) => usageCount.set(p.id, 0));
  currentItineraries.forEach((day, idx) => {
    if (idx === targetDayIndex) return;
    day.stops.forEach((st) => {
      if (st.anchorKind || st.removedState) return;
      usageCount.set(st.placeId, (usageCount.get(st.placeId) || 0) + 1);
    });
  });

  const fixedPlaceIdSet = new Set<string>();
  for (const fs of allFixedStops) {
    fixedPlaceIdSet.add(fs.placeId);
    usageCount.set(fs.placeId, (usageCount.get(fs.placeId) || 0) + 1);
  }

  // Preserve unscheduled non-fixed Must-see places that are open on this weekday
  const weekday = getWeekdayFromIso(dateIso);
  const openUnscheduledMustSees = pools.poolSource.filter(
    (p) =>
      !fixedPlaceIdSet.has(p.id) &&
      getPlaceVoteStatus(p, members) === 'must_see' &&
      (usageCount.get(p.id) || 0) === 0 &&
      isPlaceOpenAnyTimeOnWeekday(p, weekday) !== 'closed'
  );

  const fallbackCenterAnchor = {
    lat: config.destinationCenter?.lat ?? dayFixedStops[0]?.placeSnapshot.lat ?? 0,
    lng: config.destinationCenter?.lng ?? dayFixedStops[0]?.placeSnapshot.lng ?? 0,
    zoneHint: config.destination || 'Area',
  };

  const anchors =
    pools.poolSource.length > 0
      ? buildDayAnchors(
          pools.poolSource,
          Math.max(1, currentItineraries.length),
          scoreMap,
          routingProfile,
          discoveryMode,
          eff.variationSeed
        )
      : [fallbackCenterAnchor];
  const anchor = options?.overrideAnchor || anchors[targetDayIndex] || anchors[0] || fallbackCenterAnchor;

  const extraGuaranteed = (options?.guaranteedExtraPlaces || []).filter(
    (p) => !fixedPlaceIdSet.has(p.id)
  );
  const mergedGuaranteedMap = new Map<string, SavedPlace>();
  for (const p of extraGuaranteed) mergedGuaranteedMap.set(p.id, p);
  for (const p of openUnscheduledMustSees) {
    if (!mergedGuaranteedMap.has(p.id)) mergedGuaranteedMap.set(p.id, p);
  }

  const hardReservedIds = new Set<string>(fixedPlaceIdSet);
  currentItineraries.forEach((day, idx) => {
    if (idx === targetDayIndex) return;
    if (!isDayDateLocked(config.lockedDayDates, day.dateIso)) return;
    day.stops.forEach((st) => {
      if (st.anchorKind || st.removedState) return;
      hardReservedIds.add(st.placeId);
    });
  });

  const updatedDay = buildSingleDayItinerary({
    dayIdx: targetDayIndex,
    dateIso,
    anchor,
    eff,
    pools,
    scoreMap,
    usageCount,
    guaranteedMustSees: Array.from(mergedGuaranteedMap.values()),
    fixedStops: dayFixedStops,
    placesById,
    lockedStopDurations,
    hardReservedIds,
  });

  return currentItineraries.map((day, idx) => (idx === targetDayIndex ? updatedDay : day));
}

export interface ApplyFixedStopToItinerariesParams {
  places: SavedPlace[];
  members: GroupMember[];
  config: TripConfig;
  currentItineraries: DayItinerary[];
  booking: FixedStopBooking;
  optimizeScope?: FixedStopOptimizeScope;
}

/**
 * Applies a newly saved/updated `booking` onto `currentItineraries` with explicit selective
 * optimization granularity:
 * - `'both'`: optimizes both the target day and any source day(s) where the stop previously lived.
 * - `'target_only'`: optimizes the target day; preserves exact stop order on source day(s).
 * - `'source_only'`: preserves exact stop order on the target day (chronological insert); optimizes source day(s).
 * - `'none'`: moves/inserts chronologically and recalculates times without re-optimizing any day.
 */
export function applyFixedStopToItineraries({
  places,
  members,
  config,
  currentItineraries,
  booking,
  optimizeScope = 'target_only',
}: ApplyFixedStopToItinerariesParams): DayItinerary[] {
  const targetDayIdx = currentItineraries.findIndex((d) => d.dateIso === booking.dateIso);
  const resolvedPlace =
    places.find((p) => p.id === booking.placeId) || booking.placeSnapshot;
  const placesWithTarget = places.some((p) => p.id === booking.placeId)
    ? places
    : [...places, resolvedPlace];

  // 1. Track and clean any active occurrences of this place on OTHER unlocked days
  const sourceDayIndices: number[] = [];
  let workingItins = currentItineraries.map((day, idx) => {
    if (idx === targetDayIdx) return day;
    if (isDayDateLocked(config.lockedDayDates, day.dateIso)) return day;
    const hasActiveOnOtherDay = day.stops.some(
      (s) =>
        !s.removedState &&
        !s.anchorKind &&
        (s.placeId === booking.placeId || s.place.id === booking.placeId)
    );
    if (!hasActiveOnOtherDay) return day;
    sourceDayIndices.push(idx);
    const cleanedStops = day.stops.filter(
      (s) =>
        s.anchorKind ||
        s.removedState ||
        (s.placeId !== booking.placeId && s.place.id !== booking.placeId)
    );
    return recalculateDayTimes({ ...day, stops: cleanedStops }, config);
  });

  const shouldOptimizeTarget =
    optimizeScope === 'both' || optimizeScope === 'target_only';
  const shouldOptimizeSource =
    optimizeScope === 'both' || optimizeScope === 'source_only';

  // 2. Update the target day FIRST so source-day optimization sees booking.placeId as already scheduled
  if (
    targetDayIdx >= 0 &&
    !isDayDateLocked(config.lockedDayDates, workingItins[targetDayIdx]?.dateIso)
  ) {
    if (shouldOptimizeTarget) {
      workingItins = optimizeSingleDay(
        placesWithTarget,
        members,
        config,
        workingItins,
        targetDayIdx
      );
    } else {
      workingItins = workingItins.map((day, idx) =>
        idx === targetDayIdx
          ? insertFixedStopChronologically(day, booking, resolvedPlace, config)
          : day
      );
    }
  }

  // 3. Optionally optimize each unlocked source day from which the stop was moved
  if (shouldOptimizeSource && sourceDayIndices.length > 0) {
    for (const srcIdx of sourceDayIndices) {
      if (isDayDateLocked(config.lockedDayDates, workingItins[srcIdx]?.dateIso)) continue;
      workingItins = optimizeSingleDay(
        placesWithTarget,
        members,
        config,
        workingItins,
        srcIdx
      );
    }
  }

  return workingItins;
}

export interface AddOrMovePlaceToDayResult {
  status:
    | 'ok'
    | 'already_in_target_day'
    | 'target_day_locked'
    | 'source_day_locked'
    | 'fixed_on_other_day'
    | 'invalid';
  nextItineraries?: DayItinerary[];
  sourceDayNumber?: number;
  targetDayNumber?: number;
  wasMoved?: boolean;
}

/**
 * Adds a place (not currently in `targetDayNumber`) into `targetDayNumber` and automatically
 * re-optimizes that day around its stops & nearby places. If the place was already scheduled
 * on another day, removes it from the source day and re-optimizes BOTH days (respecting locked
 * days, fixed bookings, and locked durations).
 */
export function addOrMovePlaceIntoDayAndOptimize(params: {
  places: SavedPlace[];
  members: GroupMember[];
  config: TripConfig;
  currentItineraries: DayItinerary[];
  place: SavedPlace;
  targetDayNumber: number;
}): AddOrMovePlaceToDayResult {
  const { places, members, config, currentItineraries, place, targetDayNumber } = params;
  const targetDayIdx = currentItineraries.findIndex((d) => d.dayNumber === targetDayNumber);
  if (targetDayIdx < 0) return { status: 'invalid' };

  const targetDay = currentItineraries[targetDayIdx];
  if (isDayDateLocked(config.lockedDayDates, targetDay.dateIso)) {
    return { status: 'target_day_locked', targetDayNumber };
  }

  const alreadyInTarget = targetDay.stops.some(
    (s) => !s.removedState && !s.anchorKind && (s.placeId === place.id || s.place.id === place.id)
  );
  if (alreadyInTarget) {
    return { status: 'already_in_target_day', targetDayNumber };
  }

  // Prevent silently moving a stop that is hard-locked via `Fissa` on another date
  const fixedOther = (config.fixedStops || []).find(
    (fs) => fs.placeId === place.id && fs.dateIso !== targetDay.dateIso
  );
  if (fixedOther) {
    const fixedDay = currentItineraries.find((d) => d.dateIso === fixedOther.dateIso);
    return {
      status: 'fixed_on_other_day',
      sourceDayNumber: fixedDay?.dayNumber,
      targetDayNumber,
    };
  }

  const sourceDayIdx = currentItineraries.findIndex(
    (d, idx) =>
      idx !== targetDayIdx &&
      d.stops.some(
        (s) => !s.removedState && !s.anchorKind && (s.placeId === place.id || s.place.id === place.id)
      )
  );

  if (sourceDayIdx >= 0) {
    const sourceDay = currentItineraries[sourceDayIdx];
    if (isDayDateLocked(config.lockedDayDates, sourceDay.dateIso)) {
      return {
        status: 'source_day_locked',
        sourceDayNumber: sourceDay.dayNumber,
        targetDayNumber,
      };
    }
  }

  // Ensure the added place is eligible (un-excluded) in the optimization pool
  const cleanedConfig: TripConfig = {
    ...config,
    excludedPlaceIds: (config.excludedPlaceIds || []).filter((id) => id !== place.id),
  };

  const placesWithTarget = places.some((p) => p.id === place.id) ? places : [...places, place];

  // Clean the place from sourceDay first so targetDay optimization sees it as free
  let workingItins = currentItineraries.map((day, idx) => {
    if (idx !== sourceDayIdx) return day;
    const remaining = day.stops.filter(
      (s) => s.anchorKind || s.removedState || (s.placeId !== place.id && s.place.id !== place.id)
    );
    return recalculateDayTimes({ ...day, stops: remaining }, cleanedConfig);
  });

  // Compute a neighborhood-friendly anchor blending existing stops of targetDay with the newly added place
  const existingSights = targetDay.stops.filter((s) => !s.anchorKind && !s.removedState);
  let anchorLat = place.lat;
  let anchorLng = place.lng;
  if (existingSights.length > 0) {
    const avgLat = existingSights.reduce((sum, s) => sum + s.place.lat, 0) / existingSights.length;
    const avgLng = existingSights.reduce((sum, s) => sum + s.place.lng, 0) / existingSights.length;
    anchorLat = avgLat * 0.55 + place.lat * 0.45;
    anchorLng = avgLng * 0.55 + place.lng * 0.45;
  }

  workingItins = optimizeSingleDay(
    placesWithTarget,
    members,
    cleanedConfig,
    workingItins,
    targetDayIdx,
    {
      guaranteedExtraPlaces: [place],
      overrideAnchor: {
        lat: anchorLat,
        lng: anchorLng,
        zoneHint: place.title,
      },
    }
  );

  // Fallback: if optimizer trimmed/skipped the place (e.g. tight window or unknown hours), insert into best geographic slot
  const targetAfter = workingItins[targetDayIdx];
  const isNowInTarget = targetAfter.stops.some(
    (s) => !s.removedState && !s.anchorKind && (s.placeId === place.id || s.place.id === place.id)
  );
  if (!isNowInTarget) {
    const lockedDur = cleanedConfig.lockedStopDurations?.[place.id];
    const fallbackDuration =
      typeof lockedDur === 'number'
        ? lockedDur
        : getCategoryDwellTimeMinutes(place, cleanedConfig.groupPace).durationMinutes;
    const insertedStops = insertStopIntoBestPosition(targetAfter, {
      stopIndex: targetAfter.stops.length + 1,
      placeId: place.id,
      place,
      arrivalTime: targetAfter.startTime || cleanedConfig.startTime || '09:00',
      departureTime: targetAfter.startTime || cleanedConfig.startTime || '10:00',
      durationMinutes: fallbackDuration,
    });
    workingItins = workingItins.map((d, idx) =>
      idx === targetDayIdx ? recalculateDayTimes({ ...d, stops: insertedStops }, cleanedConfig) : d
    );
  }

  // If moved from another day, also re-optimize the source day
  if (sourceDayIdx >= 0) {
    workingItins = optimizeSingleDay(
      placesWithTarget,
      members,
      cleanedConfig,
      workingItins,
      sourceDayIdx
    );
  }

  return {
    status: 'ok',
    nextItineraries: workingItins,
    sourceDayNumber: sourceDayIdx >= 0 ? currentItineraries[sourceDayIdx].dayNumber : undefined,
    targetDayNumber,
    wasMoved: sourceDayIdx >= 0,
  };
}

