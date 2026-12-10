import { AnchorStopKind, ItineraryStop, SavedPlace } from '../../types/trip';
import {
  evaluatePlaceOpening,
  getDayOpenIntervals,
  isPlacePermanentlyOrTempClosed,
} from '../openingHours';
import { formatMinutesClock, parseHHMMToMinutes } from '../timeUtils';
import {
  ResolvedDayConfig,
  calculateDistanceMeters,
  estimateTransitDurationMinutes,
  formatDistance,
  formatDuration,
  resolveTransitLeg,
} from './transitAndConfig';
import {
  CategoryPools,
  classifyPlaceType,
  getCategoryDwellTimeMinutes,
} from './dwellAndScoring';

export interface PlannedItem {
  place: SavedPlace;
  explicitSlot?: 'breakfast' | 'lunch' | 'aperitivo' | 'dinner';
  anchorKind?: AnchorStopKind;
  customDurationMinutes?: number;
  customLabel?: string;
}

export interface SimulatedTimeline {
  stops: ItineraryStop[];
  totalDist: number;
  totalTransitMins: number;
  finalMins: number;
}

function timeToMinutes(timeStr: string): number {
  return parseHHMMToMinutes(timeStr, 510);
}

function minutesToTime(totalMins: number): string {
  return formatMinutesClock(totalMins);
}

export function getItemDurationAndRationale(
  item: PlannedItem,
  eff: ResolvedDayConfig
): { durationMins: number; rationale: string } {
  if (item.anchorKind === 'morning_start') {
    return { durationMins: 0, rationale: 'Partenza mattutina dalla base' };
  }
  if (item.anchorKind === 'midday_break') {
    const dur = item.customDurationMinutes ?? 60;
    return { durationMins: dur, rationale: item.customLabel || `Sosta intermedia (${dur}m)` };
  }
  if (item.anchorKind === 'evening_return') {
    return { durationMins: 0, rationale: 'Rientro definitivo serale' };
  }
  if (item.explicitSlot === 'breakfast') {
    const durationMins = eff.groupPace === 'relaxed' ? 50 : eff.groupPace === 'packed' ? 30 : 40;
    return { durationMins, rationale: `Colazione e caffè (${durationMins}m)` };
  }
  if (item.explicitSlot === 'lunch') {
    const durationMins = eff.groupPace === 'relaxed' ? 90 : eff.groupPace === 'packed' ? 60 : 75;
    return { durationMins, rationale: `Pranzo (${durationMins}m)` };
  }
  if (item.explicitSlot === 'aperitivo') {
    const durationMins = eff.groupPace === 'relaxed' ? 70 : eff.groupPace === 'packed' ? 45 : 55;
    return { durationMins, rationale: `Aperitivo / Wine Bar (${durationMins}m)` };
  }
  if (item.explicitSlot === 'dinner') {
    const durationMins = eff.groupPace === 'relaxed' ? 110 : eff.groupPace === 'packed' ? 75 : 90;
    return { durationMins, rationale: `Cena (${durationMins}m)` };
  }
  const dwell = getCategoryDwellTimeMinutes(item.place, eff.groupPace);
  return { durationMins: dwell.durationMinutes, rationale: dwell.rationale };
}

export function simulateDayTimeline(params: {
  seq: PlannedItem[];
  startMins: number;
  endMins: number;
  weekday: number;
  eff: ResolvedDayConfig;
}): SimulatedTimeline {
  const { seq, startMins, endMins, weekday, eff } = params;

  const estimateRemainingMinutesFrom = (fromIdx: number): number => {
    let rem = 0;
    for (let k = fromIdx; k < seq.length; k++) {
      if (k > fromIdx) {
        const prevP = seq[k - 1].place;
        const currP = seq[k].place;
        const d = calculateDistanceMeters(prevP.lat, prevP.lng, currP.lat, currP.lng);
        rem += estimateTransitDurationMinutes(d, eff.travelMode, eff.allowedTransitOptions);
      }
      rem += getItemDurationAndRationale(seq[k], eff).durationMins;
    }
    return rem;
  };

  const builtStops: ItineraryStop[] = [];
  let currentMins = startMins;
  let totalDist = 0;
  let totalTransitMins = 0;

  seq.forEach((item, stopIdx) => {
    const p = item.place;
    let transitInfo = undefined;

    if (stopIdx > 0) {
      const prevPlace = seq[stopIdx - 1].place;
      const dist = calculateDistanceMeters(prevPlace.lat, prevPlace.lng, p.lat, p.lng);
      const isEveningTransfer =
        item.explicitSlot === 'dinner' ||
        item.explicitSlot === 'aperitivo' ||
        (item.anchorKind === 'evening_return' && currentMins >= 1170);
      const leg = resolveTransitLeg(
        dist,
        eff.travelMode,
        eff.allowedTransitOptions,
        isEveningTransfer
      );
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

    // Logistical Anchor Stops
    if (item.anchorKind) {
      if (item.anchorKind === 'morning_start') {
        const t = minutesToTime(startMins);
        builtStops.push({
          stopIndex: stopIdx + 1,
          placeId: p.id,
          place: p,
          arrivalTime: t,
          departureTime: t,
          durationMinutes: 0,
          dwellRationale: 'Partenza mattutina dalla base',
          anchorKind: 'morning_start',
        });
        return;
      }

      if (item.anchorKind === 'midday_break') {
        const dur = item.customDurationMinutes ?? 60;
        const arrivalMins = currentMins;
        const arrivalTime = minutesToTime(arrivalMins);
        currentMins += dur;
        const departureTime = minutesToTime(currentMins);
        builtStops.push({
          stopIndex: stopIdx + 1,
          placeId: p.id,
          place: p,
          arrivalTime,
          departureTime,
          durationMinutes: dur,
          dwellRationale: item.customLabel || `Sosta intermedia (${dur}m)`,
          anchorKind: 'midday_break',
          transitFromPrevious: transitInfo,
        });
        return;
      }

      // evening_return — final arrival time counts toward endMins!
      const arrivalTime = minutesToTime(currentMins);
      builtStops.push({
        stopIndex: stopIdx + 1,
        placeId: p.id,
        place: p,
        arrivalTime,
        departureTime: arrivalTime,
        durationMinutes: 0,
        dwellRationale: 'Rientro definitivo serale',
        anchorKind: 'evening_return',
        transitFromPrevious: transitInfo,
      });
      return;
    }

    const { durationMins, rationale } = getItemDurationAndRationale(item, eff);
    const remainingFromHere = estimateRemainingMinutesFrom(stopIdx);
    const maxStartWithinWindow = endMins - remainingFromHere;

    // Gentle meal-time alignment ONLY up to what fits cleanly inside the configured endTime
    if (item.explicitSlot === 'lunch' && startMins <= 630 && currentMins < 720) {
      if (maxStartWithinWindow > currentMins) {
        currentMins = Math.max(currentMins, Math.min(735, maxStartWithinWindow));
      }
    } else if (item.explicitSlot === 'aperitivo' && startMins <= 720 && currentMins < 1020) {
      if (maxStartWithinWindow > currentMins) {
        currentMins = Math.max(currentMins, Math.min(1050, maxStartWithinWindow));
      }
    } else if (item.explicitSlot === 'dinner' && startMins <= 780 && currentMins < 1140) {
      if (maxStartWithinWindow > currentMins) {
        currentMins = Math.max(currentMins, Math.min(1170, maxStartWithinWindow));
      }
    }

    // Gentle alignment if we arrive <= 60 min before venue's verified opening interval (only if it won't breach endMins)
    const dayIntervals = getDayOpenIntervals(p, weekday);
    if (dayIntervals && dayIntervals.length > 0) {
      const alreadyFits = dayIntervals.some(
        ([s, e]) => currentMins >= s && currentMins + durationMins <= e
      );
      if (!alreadyFits) {
        const nextOpen = dayIntervals.find(
          ([s, e]) => s > currentMins && s - currentMins <= 60 && s + durationMins <= e
        );
        if (nextOpen && nextOpen[0] <= maxStartWithinWindow) {
          currentMins = nextOpen[0];
        }
      }
    }

    const arrivalMins = currentMins;
    const arrivalTime = minutesToTime(arrivalMins);
    currentMins += durationMins;
    const departureTime = minutesToTime(currentMins);

    const openEval = evaluatePlaceOpening(p, weekday, arrivalMins, durationMins);

    builtStops.push({
      stopIndex: stopIdx + 1,
      placeId: p.id,
      place: p,
      arrivalTime,
      departureTime,
      durationMinutes: durationMins,
      dwellRationale: rationale,
      transitFromPrevious: transitInfo,
      mealSlot: item.explicitSlot,
      openingStatus: openEval.status,
      openingSummary: openEval.summary,
    });
  });

  return {
    stops: builtStops,
    totalDist,
    totalTransitMins,
    finalMins: currentMins,
  };
}

/**
 * Iteratively trims excess stops exceeding `endMins` and enforces the strict
 * zero out-of-hours guarantee (reorder -> swap with open alternative -> drop).
 */
export function trimAndRepairDayTimeline(params: {
  plannedSequence: PlannedItem[];
  startMins: number;
  endMins: number;
  weekday: number;
  eff: ResolvedDayConfig;
  pools: CategoryPools;
  scoreMap: Map<string, number>;
  usageCount: Map<string, number>;
  todayChosenIds: Set<string>;
  mustSeeIdSet: Set<string>;
}): {
  workingSeq: PlannedItem[];
  sim: SimulatedTimeline;
  trimmedStopsCount: number;
} {
  const {
    plannedSequence,
    startMins,
    endMins,
    weekday,
    eff,
    pools,
    scoreMap,
    usageCount,
    todayChosenIds,
    mustSeeIdSet,
  } = params;

  const simulate = (seq: PlannedItem[]) =>
    simulateDayTimeline({ seq, startMins, endMins, weekday, eff });

  let workingSeq = [...plannedSequence];
  let sim = simulate(workingSeq);
  let trimmedStopsCount = 0;

  // Iteratively trim lowest-priority excess sightseeing stops until day finishes within endTime
  while (sim.finalMins > endMins) {
    const tier1Indices: number[] = [];
    const tier2Indices: number[] = [];

    for (let idx = 0; idx < workingSeq.length; idx++) {
      const it = workingSeq[idx];
      if (it.anchorKind || it.explicitSlot) continue;
      if (mustSeeIdSet.has(it.place.id)) {
        tier2Indices.push(idx);
      } else {
        tier1Indices.push(idx);
      }
    }

    const candidates = tier1Indices.length > 0 ? tier1Indices : tier2Indices;
    if (candidates.length === 0) break;

    let dropIdx = candidates[candidates.length - 1];
    let lowestKeepPriority = Number.POSITIVE_INFINITY;

    for (const idx of candidates) {
      const it = workingSeq[idx];
      const stopSim = sim.stops[idx];
      const closedPenalty = stopSim?.openingStatus === 'closed' ? -10000 : 0;
      const groupScore = scoreMap.get(it.place.id) || 0;
      const latePositionBias = -idx * 0.15;
      const keepPriority = closedPenalty + groupScore + latePositionBias;

      if (keepPriority < lowestKeepPriority) {
        lowestKeepPriority = keepPriority;
        dropIdx = idx;
      }
    }

    const [removed] = workingSeq.splice(dropIdx, 1);
    trimmedStopsCount++;
    if (removed && !removed.anchorKind) {
      const prevCount = usageCount.get(removed.place.id) || 0;
      if (prevCount > 0) {
        usageCount.set(removed.place.id, prevCount - 1);
      }
    }

    sim = simulate(workingSeq);
  }

  // STRICT ZERO OUT-OF-HOURS GUARANTEE:
  // Repair order: (1) reorder within day -> (2) swap with verified-open same-category alternative -> (3) drop.
  const countClosedStops = (stopsList: ItineraryStop[]) =>
    stopsList.filter((s) => !s.anchorKind && s.openingStatus === 'closed').length;

  const pickReplacementPoolForItem = (item: PlannedItem): SavedPlace[] => {
    if (item.explicitSlot === 'breakfast') return pools.cafePool;
    if (item.explicitSlot === 'lunch' || item.explicitSlot === 'dinner') return pools.restaurantPool;
    if (item.explicitSlot === 'aperitivo')
      return pools.barPool.length > 0 ? pools.barPool : pools.cafePool;
    const cls = classifyPlaceType(item.place);
    if (cls.isMuseum) return pools.museumPool;
    if (cls.isCafe) return pools.cafePool;
    if (cls.isRestaurant) return pools.restaurantPool;
    if (cls.isBar) return pools.barPool;
    if (cls.isShop) return pools.shopPool;
    if (cls.isNature) return pools.naturePool;
    return pools.monumentPool;
  };

  let repairGuard = 0;
  while (repairGuard < 24 && countClosedStops(sim.stops) > 0) {
    repairGuard++;
    const closedCountBefore = countClosedStops(sim.stops);
    const closedIdx = sim.stops.findIndex((s) => !s.anchorKind && s.openingStatus === 'closed');
    if (closedIdx < 0) break;

    const targetItem = workingSeq[closedIdx];
    const targetStop = sim.stops[closedIdx];
    let repaired = false;

    // Attempt 1: Try moving this stop to another non-anchor position in the day where it is OPEN
    if (!targetItem.explicitSlot) {
      let bestMoveSeq: PlannedItem[] | null = null;
      let bestMoveSim: SimulatedTimeline | null = null;
      let bestMoveClosedCount = closedCountBefore;

      for (let pos = 0; pos < workingSeq.length; pos++) {
        if (pos === closedIdx) continue;
        if (workingSeq[pos].anchorKind === 'morning_start' && pos === 0) continue;
        if (workingSeq[pos].anchorKind === 'evening_return') continue;

        const trial = [...workingSeq];
        const [moved] = trial.splice(closedIdx, 1);
        const insertAt = pos > closedIdx ? pos - 1 : pos;
        trial.splice(insertAt, 0, moved);

        const trialSim = simulate(trial);
        const trialClosed = countClosedStops(trialSim.stops);
        if (trialClosed < bestMoveClosedCount && trialSim.finalMins <= endMins) {
          bestMoveClosedCount = trialClosed;
          bestMoveSeq = trial;
          bestMoveSim = trialSim;
          if (trialClosed === 0) break;
        }
      }

      if (bestMoveSeq && bestMoveSim) {
        workingSeq = bestMoveSeq;
        sim = bestMoveSim;
        repaired = true;
      }
    }

    // Attempt 2: Swap with a nearby verified-open same-category candidate at this exact arrival time
    if (!repaired && targetStop) {
      const arrivalMins = timeToMinutes(targetStop.arrivalTime);
      const currentIds = new Set(workingSeq.map((x) => x.place.id));
      const candidatePool = pickReplacementPoolForItem(targetItem);
      const openReplacements = candidatePool
        .filter((cand) => {
          if (currentIds.has(cand.id)) return false;
          if (isPlacePermanentlyOrTempClosed(cand)) return false;
          const dur = targetItem.explicitSlot
            ? targetStop.durationMinutes
            : cand.suggestedDurationMinutes || targetStop.durationMinutes || 60;
          return evaluatePlaceOpening(cand, weekday, arrivalMins, dur).status === 'open';
        })
        .sort((a, b) => {
          const uA = usageCount.get(a.id) || 0;
          const uB = usageCount.get(b.id) || 0;
          if (uA !== uB) return uA - uB;
          const dA = calculateDistanceMeters(
            targetItem.place.lat,
            targetItem.place.lng,
            a.lat,
            a.lng
          );
          const dB = calculateDistanceMeters(
            targetItem.place.lat,
            targetItem.place.lng,
            b.lat,
            b.lng
          );
          return dA - dB;
        });

      for (const repl of openReplacements.slice(0, 5)) {
        const trial = workingSeq.map((item, idx) =>
          idx === closedIdx ? { ...item, place: repl } : item
        );
        const trialSim = simulate(trial);
        const trialClosed = countClosedStops(trialSim.stops);
        if (trialClosed < closedCountBefore && trialSim.finalMins <= endMins) {
          const prevOld = usageCount.get(targetItem.place.id) || 0;
          if (prevOld > 0) usageCount.set(targetItem.place.id, prevOld - 1);
          usageCount.set(repl.id, (usageCount.get(repl.id) || 0) + 1);
          todayChosenIds.add(repl.id);

          workingSeq = trial;
          sim = trialSim;
          repaired = true;
          break;
        }
      }
    }

    // Attempt 3: Strictly drop the closed stop so zero out-of-hours stops ever appear
    if (!repaired) {
      const [removed] = workingSeq.splice(closedIdx, 1);
      trimmedStopsCount++;
      if (removed && !removed.anchorKind) {
        const prevCount = usageCount.get(removed.place.id) || 0;
        if (prevCount > 0) {
          usageCount.set(removed.place.id, prevCount - 1);
        }
      }
      sim = simulate(workingSeq);
    }
  }

  return { workingSeq, sim, trimmedStopsCount };
}
