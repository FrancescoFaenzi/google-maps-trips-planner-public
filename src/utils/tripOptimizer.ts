import { DayItinerary, GroupMember, SavedPlace, TripConfig } from '../types/trip';
import {
  getTodayIso,
  getWeekdayFromIso,
  isPlaceOpenAnyTimeOnWeekday,
} from './openingHours';
import { getFixedStopsForDate, normalizeFixedStops } from './fixedStops';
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
  config: TripConfig
): DayItinerary[] {
  const pools = buildEligiblePools(places, config, members);
  const allFixedStops = normalizeFixedStops(config.fixedStops);
  const dateIsos = resolveTripDateRange(config);
  const dateSet = new Set(dateIsos);
  const inRangeFixedStops = allFixedStops.filter((fs) => dateSet.has(fs.dateIso));

  if (pools.poolSource.length === 0 && inRangeFixedStops.length === 0) return [];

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

  // Reserve every in-range fixed stop up front so it is never duplicated onto another day
  const fixedPlaceIdSet = new Set<string>();
  for (const fs of inRangeFixedStops) {
    fixedPlaceIdSet.add(fs.placeId);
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

  // Assign every non-fixed Must-see place (that is NOT confirmed closed on all dates) to the best open day
  const mustSeePlaces = pools.poolSource.filter(
    (p) => !fixedPlaceIdSet.has(p.id) && getPlaceVoteStatus(p, members) === 'must_see'
  );
  const dayMustSees: Array<SavedPlace[]> = Array.from({ length: daysCount }, () => []);

  for (const ms of mustSeePlaces) {
    let bestDayIdx = -1;
    let bestDayCost = Infinity;
    for (let dIdx = 0; dIdx < daysCount; dIdx++) {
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
  targetDayIndex: number
): DayItinerary[] {
  if (targetDayIndex < 0 || targetDayIndex >= currentItineraries.length) {
    return currentItineraries;
  }

  const pools = buildEligiblePools(places, config, members);
  const allFixedStops = normalizeFixedStops(config.fixedStops);
  const targetDay = currentItineraries[targetDayIndex];
  const dateIsos = resolveTripDateRange(config);
  const dateIso = targetDay.dateIso || dateIsos[targetDayIndex] || getTodayIso();
  const dayFixedStops = getFixedStopsForDate(allFixedStops, dateIso);

  if (pools.poolSource.length === 0 && dayFixedStops.length === 0) return currentItineraries;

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
  const anchor = anchors[targetDayIndex] || anchors[0] || fallbackCenterAnchor;

  const updatedDay = buildSingleDayItinerary({
    dayIdx: targetDayIndex,
    dateIso,
    anchor,
    eff,
    pools,
    scoreMap,
    usageCount,
    guaranteedMustSees: openUnscheduledMustSees,
    fixedStops: dayFixedStops,
    placesById,
  });

  return currentItineraries.map((day, idx) => (idx === targetDayIndex ? updatedDay : day));
}
