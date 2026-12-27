import { AnchorStopKind, FixedStopBooking, ItineraryStop, SavedPlace } from '../../types/trip';
import {
  evaluatePlaceOpening,
  getDayOpenIntervals,
  isPlacePermanentlyOrTempClosed,
} from '../openingHours';
import {
  clampFixedDuration,
  getFixedStopStartMinutes,
  snapDurationMinutes,
} from '../fixedStops';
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
  fixedBooking?: FixedStopBooking;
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
  eff: ResolvedDayConfig,
  lockedStopDurations?: Record<string, number>
): { durationMins: number; rationale: string } {
  if (item.fixedBooking) {
    const dur = clampFixedDuration(item.fixedBooking.durationMinutes);
    return {
      durationMins: dur,
      rationale: item.customLabel || `Prenotazione fissa (${dur}m)`,
    };
  }
  if (item.anchorKind === 'morning_start') {
    return { durationMins: 0, rationale: 'Partenza mattutina dalla base' };
  }
  if (item.anchorKind === 'midday_break') {
    const dur = snapDurationMinutes(item.customDurationMinutes ?? 60, 240);
    return { durationMins: dur, rationale: item.customLabel || `Sosta intermedia (${dur}m)` };
  }
  if (item.anchorKind === 'evening_return') {
    return { durationMins: 0, rationale: 'Rientro definitivo serale' };
  }
  const lockedDuration = lockedStopDurations?.[item.place.id];
  if (typeof lockedDuration === 'number' && Number.isFinite(lockedDuration)) {
    const dur = snapDurationMinutes(lockedDuration);
    return {
      durationMins: dur,
      rationale: item.customLabel || `Durata bloccata (${dur}m)`,
    };
  }
  if (item.explicitSlot === 'breakfast') {
    const durationMins = eff.groupPace === 'relaxed' ? 45 : eff.groupPace === 'packed' ? 30 : 45;
    return { durationMins, rationale: `Colazione e caffè (${durationMins}m)` };
  }
  if (item.explicitSlot === 'lunch') {
    const durationMins = eff.groupPace === 'relaxed' ? 90 : eff.groupPace === 'packed' ? 60 : 75;
    return { durationMins, rationale: `Pranzo (${durationMins}m)` };
  }
  if (item.explicitSlot === 'aperitivo') {
    const durationMins = eff.groupPace === 'relaxed' ? 75 : eff.groupPace === 'packed' ? 45 : 60;
    return { durationMins, rationale: `Aperitivo / Wine Bar (${durationMins}m)` };
  }
  if (item.explicitSlot === 'dinner') {
    const durationMins = eff.groupPace === 'relaxed' ? 105 : eff.groupPace === 'packed' ? 75 : 90;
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
  lockedStopDurations?: Record<string, number>;
}): SimulatedTimeline {
  const { seq, startMins, endMins, weekday, eff, lockedStopDurations } = params;

  const estimateRemainingMinutesUntil = (fromIdx: number, untilExclusiveIdx: number): number => {
    let rem = 0;
    const limit = Math.min(seq.length, untilExclusiveIdx);
    for (let k = fromIdx; k < limit; k++) {
      if (k > fromIdx) {
        const prevP = seq[k - 1].place;
        const currP = seq[k].place;
        const d = calculateDistanceMeters(prevP.lat, prevP.lng, currP.lat, currP.lng);
        rem += estimateTransitDurationMinutes(d, eff.travelMode, eff.allowedTransitOptions);
      }
      rem += getItemDurationAndRationale(seq[k], eff, lockedStopDurations).durationMins;
    }
    // Include transit leg into the barrier fixed stop if stopping at a fixed barrier
    if (limit < seq.length && limit > fromIdx) {
      const prevP = seq[limit - 1].place;
      const barrierP = seq[limit].place;
      const d = calculateDistanceMeters(prevP.lat, prevP.lng, barrierP.lat, barrierP.lng);
      rem += estimateTransitDurationMinutes(d, eff.travelMode, eff.allowedTransitOptions);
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

    // Hard-locked Fixed / Booked Stop — arrivalTime and departureTime NEVER shift!
    if (item.fixedBooking) {
      const fixedStartMins = getFixedStopStartMinutes(item.fixedBooking);
      const durationMins = clampFixedDuration(item.fixedBooking.durationMinutes);
      const fixedEndMins = fixedStartMins + durationMins;
      const conflictMins = stopIdx > 0 && currentMins > fixedStartMins ? currentMins - fixedStartMins : 0;

      const arrivalTime = minutesToTime(fixedStartMins);
      const departureTime = minutesToTime(fixedEndMins);
      const openEval = evaluatePlaceOpening(p, weekday, fixedStartMins, durationMins);

      currentMins = Math.max(currentMins, fixedEndMins);

      builtStops.push({
        stopIndex: stopIdx + 1,
        placeId: p.id,
        place: p,
        arrivalTime,
        departureTime,
        durationMinutes: durationMins,
        dwellRationale: item.customLabel || `Prenotazione fissa (${durationMins}m)`,
        transitFromPrevious: transitInfo,
        mealSlot: item.explicitSlot,
        openingStatus: openEval.status,
        openingSummary: openEval.summary,
        fixedBooking: item.fixedBooking,
        fixedConflictMinutes: conflictMins > 0 ? conflictMins : undefined,
      });
      return;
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

    const { durationMins, rationale } = getItemDurationAndRationale(
      item,
      eff,
      lockedStopDurations
    );

    // Find next fixed barrier after this stop so gentle waiting never pushes into a booking
    let nextFixedIdx = -1;
    for (let k = stopIdx + 1; k < seq.length; k++) {
      if (seq[k].fixedBooking) {
        nextFixedIdx = k;
        break;
      }
    }

    let maxStartWithinWindow: number;
    if (nextFixedIdx >= 0) {
      const nextFixedStart = getFixedStopStartMinutes(seq[nextFixedIdx].fixedBooking!);
      const remainingBeforeFixed = estimateRemainingMinutesUntil(stopIdx, nextFixedIdx);
      maxStartWithinWindow = nextFixedStart - remainingBeforeFixed;
    } else {
      const remainingFromHere = estimateRemainingMinutesUntil(stopIdx, seq.length);
      maxStartWithinWindow = endMins - remainingFromHere;
    }

    // Gentle meal-time alignment ONLY up to what fits cleanly inside the configured window/barrier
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

    // Gentle alignment if we arrive <= 60 min before venue's verified opening interval (only if it won't breach window/barrier)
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
 * Iteratively trims excess stops exceeding fixed barriers or `endMins` and enforces the strict
 * zero out-of-hours guarantee (reorder -> swap with open alternative -> drop).
 * Fixed/booked stops are strictly protected and NEVER trimmed, moved, swapped, or dropped.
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
  lockedStopDurations?: Record<string, number>;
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
    lockedStopDurations,
  } = params;

  const simulate = (seq: PlannedItem[]) =>
    simulateDayTimeline({ seq, startMins, endMins, weekday, eff, lockedStopDurations });

  const countFixedConflicts = (stopsList: ItineraryStop[]) =>
    stopsList.reduce((acc, s) => acc + ((s.fixedConflictMinutes || 0) > 0 ? 1 : 0), 0);

  let workingSeq = [...plannedSequence];
  let sim = simulate(workingSeq);
  let trimmedStopsCount = 0;

  // Phase A: Trim free stops that overflow into any subsequent fixed stop
  let fixedTrimGuard = 0;
  while (fixedTrimGuard < 32) {
    fixedTrimGuard++;
    const conflictIdx = sim.stops.findIndex(
      (s) => Boolean(s.fixedBooking) && (s.fixedConflictMinutes || 0) > 0
    );
    if (conflictIdx < 0) break;

    // Locate start of the window immediately preceding this fixed stop
    let prevBarrierIdx = -1;
    for (let k = conflictIdx - 1; k >= 0; k--) {
      if (workingSeq[k].fixedBooking) {
        prevBarrierIdx = k;
        break;
      }
    }

    const tier1: number[] = [];
    const tier2: number[] = [];
    const tier3: number[] = [];
    for (let idx = prevBarrierIdx + 1; idx < conflictIdx; idx++) {
      const it = workingSeq[idx];
      if (it.anchorKind || it.fixedBooking) continue;
      if (it.explicitSlot) {
        tier3.push(idx);
      } else if (mustSeeIdSet.has(it.place.id)) {
        tier2.push(idx);
      } else {
        tier1.push(idx);
      }
    }

    const candidates = tier1.length > 0 ? tier1 : tier2.length > 0 ? tier2 : tier3;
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
    if (removed && !removed.anchorKind && !removed.fixedBooking) {
      const prevCount = usageCount.get(removed.place.id) || 0;
      if (prevCount > 0) {
        usageCount.set(removed.place.id, prevCount - 1);
      }
    }
    sim = simulate(workingSeq);
  }

  // Phase B: Iteratively trim lowest-priority excess sightseeing stops until day finishes within endTime
  // Only trims stops that actually reduce finalMins (so fixed bookings past endTime never wipe earlier windows).
  while (sim.finalMins > endMins) {
    const tier1Indices: number[] = [];
    const tier2Indices: number[] = [];

    for (let idx = 0; idx < workingSeq.length; idx++) {
      const it = workingSeq[idx];
      if (it.anchorKind || it.explicitSlot || it.fixedBooking) continue;
      if (mustSeeIdSet.has(it.place.id)) {
        tier2Indices.push(idx);
      } else {
        tier1Indices.push(idx);
      }
    }

    const candidates = tier1Indices.length > 0 ? tier1Indices : tier2Indices;
    if (candidates.length === 0) break;

    let dropIdx = -1;
    let lowestKeepPriority = Number.POSITIVE_INFINITY;

    for (const idx of candidates) {
      // Verify dropping this stop actually decreases finalMins (avoid futile drops before a late fixed stop)
      const trialSeq = workingSeq.filter((_, i) => i !== idx);
      const trialSim = simulate(trialSeq);
      if (trialSim.finalMins >= sim.finalMins) continue;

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

    if (dropIdx < 0) break;

    const [removed] = workingSeq.splice(dropIdx, 1);
    trimmedStopsCount++;
    if (removed && !removed.anchorKind && !removed.fixedBooking) {
      const prevCount = usageCount.get(removed.place.id) || 0;
      if (prevCount > 0) {
        usageCount.set(removed.place.id, prevCount - 1);
      }
    }

    sim = simulate(workingSeq);
  }

  // STRICT ZERO OUT-OF-HOURS GUARANTEE (for non-fixed stops; fixed stops are NEVER touched):
  // Repair order: (1) reorder within day -> (2) swap with verified-open same-category alternative -> (3) drop.
  const countClosedStops = (stopsList: ItineraryStop[]) =>
    stopsList.filter((s) => !s.anchorKind && !s.fixedBooking && s.openingStatus === 'closed').length;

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
    const conflictsBefore = countFixedConflicts(sim.stops);
    const closedIdx = sim.stops.findIndex(
      (s) => !s.anchorKind && !s.fixedBooking && s.openingStatus === 'closed'
    );
    if (closedIdx < 0) break;

    const targetItem = workingSeq[closedIdx];
    const targetStop = sim.stops[closedIdx];
    let repaired = false;

    // Attempt 1: Try moving this stop to another non-anchor position in the day where it is OPEN
    if (!targetItem.explicitSlot && !targetItem.fixedBooking) {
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
        if (
          trialClosed < bestMoveClosedCount &&
          trialSim.finalMins <= Math.max(endMins, sim.finalMins) &&
          countFixedConflicts(trialSim.stops) <= conflictsBefore
        ) {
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
    if (!repaired && targetStop && !targetItem.fixedBooking) {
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
        if (
          trialClosed < closedCountBefore &&
          trialSim.finalMins <= Math.max(endMins, sim.finalMins) &&
          countFixedConflicts(trialSim.stops) <= conflictsBefore
        ) {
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
    if (!repaired && !targetItem.fixedBooking) {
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
