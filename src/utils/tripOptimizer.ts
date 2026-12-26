import { DayItinerary, GroupMember, SavedPlace, TripConfig } from '../types/trip';
import {
  getTodayIso,
  getWeekdayFromIso,
  isPlaceOpenAnyTimeOnWeekday,
} from './openingHours';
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
  if (pools.poolSource.length === 0) return [];

  const dateIsos = resolveTripDateRange(config);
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

  const anchors = buildDayAnchors(
    pools.poolSource,
    daysCount,
    scoreMap,
    globalRoutingProfile,
    discoveryMode,
    variationSeed
  );

  // Assign every Must-see place (that is NOT confirmed closed on all dates) to the best open day
  const mustSeePlaces = pools.poolSource.filter(
    (p) => getPlaceVoteStatus(p, members) === 'must_see'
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

    let anchor = anchors[dayIdx];
    if (eff.travelMode !== config.travelMode) {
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

    const dayPlan = buildSingleDayItinerary({
      dayIdx,
      dateIso,
      anchor,
      eff,
      pools,
      scoreMap,
      usageCount,
      guaranteedMustSees: dayMustSees[dayIdx],
    });

    dayItineraries.push(dayPlan);
  }

  return dayItineraries;
}

/**
 * Re-optimizes ONLY a single day (targetDayIndex), keeping all other days completely frozen
 * and preventing duplicates with stops already scheduled on other days.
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
  if (pools.poolSource.length === 0) return currentItineraries;

  const targetDay = currentItineraries[targetDayIndex];
  const dateIsos = resolveTripDateRange(config);
  const dateIso = targetDay.dateIso || dateIsos[targetDayIndex] || getTodayIso();
  const eff = resolveEffectiveDayConfig(config, dateIso);
  const discoveryMode = config.discoveryMode || 'balanced';
  const routingProfile = getRoutingProfile(eff.travelMode, eff.allowedTransitOptions);

  const groupProfile = deriveGroupProfile(members);
  const scoreMap = new Map<string, number>();
  for (const p of pools.poolSource) {
    scoreMap.set(p.id, computeGroupScore(p, members, discoveryMode, groupProfile));
  }

  // Mark all sightseeing places used in OTHER days as already used so Day X doesn't duplicate them
  const usageCount = new Map<string, number>();
  pools.poolSource.forEach((p) => usageCount.set(p.id, 0));
  currentItineraries.forEach((day, idx) => {
    if (idx === targetDayIndex) return;
    day.stops.forEach((st) => {
      if (st.anchorKind || st.removedState) return;
      usageCount.set(st.placeId, (usageCount.get(st.placeId) || 0) + 1);
    });
  });

  // Preserve unscheduled Must-see places that are open on this weekday
  const weekday = getWeekdayFromIso(dateIso);
  const openUnscheduledMustSees = pools.poolSource.filter(
    (p) =>
      getPlaceVoteStatus(p, members) === 'must_see' &&
      (usageCount.get(p.id) || 0) === 0 &&
      isPlaceOpenAnyTimeOnWeekday(p, weekday) !== 'closed'
  );

  const anchors = buildDayAnchors(
    pools.poolSource,
    Math.max(1, currentItineraries.length),
    scoreMap,
    routingProfile,
    discoveryMode,
    eff.variationSeed
  );
  const anchor = anchors[targetDayIndex] || anchors[0];

  const updatedDay = buildSingleDayItinerary({
    dayIdx: targetDayIndex,
    dateIso,
    anchor,
    eff,
    pools,
    scoreMap,
    usageCount,
    guaranteedMustSees: openUnscheduledMustSees,
  });

  return currentItineraries.map((day, idx) => (idx === targetDayIndex ? updatedDay : day));
}
