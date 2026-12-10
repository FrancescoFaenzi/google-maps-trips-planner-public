import { useEffect, useMemo, useRef, useState } from 'react';
import { DayItinerary, ItineraryStop } from '../types/trip';
import {
  ComputedLegRoute,
  buildLegCacheKey,
  computeRealLegRoute,
  getCachedLegRoute,
} from '../utils/mapRoutes';
import { formatMinutesClock, parseHHMMToMinutes } from '../utils/timeUtils';

function isPublicTransitMode(mode?: string): boolean {
  return (
    mode === 'TRANSIT' ||
    mode === 'METRO' ||
    mode === 'BUS' ||
    mode === 'TRAM' ||
    mode === 'TRAIN'
  );
}

export interface LiveDayScheduleEntry {
  arrivalTime: string;
  departureTime: string;
  cacheKey?: string;
  realRoute?: ComputedLegRoute;
  legDurationMinutes?: number;
  legDistanceMeters?: number;
  usedRealDuration: boolean;
}

export interface LiveDaySchedule {
  byIdx: Record<number, LiveDayScheduleEntry>;
  totalTransitMins: number;
  totalDistanceMeters: number;
  startTime: string;
  endTime: string;
  hasRealRoutesApplied: boolean;
}

/**
 * Fetches live Google Routes API transit details for the currently active day
 * and derives an in-memory real-time schedule without mutating persisted itineraries.
 * Guarantees cleanup of `loadingTransitKeys` even on rapid day-switching cancellations (NEW-ERR-2).
 */
export function useLiveDayTransit(
  routesLib: google.maps.RoutesLibrary | null,
  activeDay: DayItinerary | undefined,
  effectiveStartTime: string | undefined
) {
  const [computedTransitLegs, setComputedTransitLegs] = useState<
    Record<string, ComputedLegRoute>
  >({});
  const [loadingTransitKeys, setLoadingTransitKeys] = useState<Record<string, boolean>>({});

  const activeDayTransitPairs = useMemo(() => {
    if (!activeDay) return [];
    const pairs: Array<{
      stopIdx: number;
      cacheKey: string;
      from: ItineraryStop;
      to: ItineraryStop;
    }> = [];
    let prevActive: ItineraryStop | null = null;
    for (let i = 0; i < activeDay.stops.length; i++) {
      const stop = activeDay.stops[i];
      if (stop.removedState) continue;
      if (stop.isHypothesis && stop.overlapsWithStopTitle) continue;
      if (prevActive && isPublicTransitMode(stop.transitFromPrevious?.mode)) {
        pairs.push({
          stopIdx: i,
          cacheKey: buildLegCacheKey(prevActive, stop, activeDay),
          from: prevActive,
          to: stop,
        });
      }
      prevActive = stop;
    }
    return pairs;
  }, [activeDay]);

  const activeDayRef = useRef<DayItinerary | undefined>(activeDay);
  const transitPairsRef = useRef(activeDayTransitPairs);
  activeDayRef.current = activeDay;
  transitPairsRef.current = activeDayTransitPairs;

  const activeDayTransitSignature = useMemo(
    () =>
      activeDay
        ? `${activeDay.dateIso || activeDay.dayNumber}|${activeDayTransitPairs
            .map((p) => p.cacheKey)
            .join(';')}`
        : '',
    [activeDay, activeDayTransitPairs]
  );

  useEffect(() => {
    const daySnapshot = activeDayRef.current;
    const pairsSnapshot = transitPairsRef.current;
    if (!daySnapshot || pairsSnapshot.length === 0) return;

    const cachedHits: Record<string, ComputedLegRoute> = {};
    const missing: typeof pairsSnapshot = [];
    for (const pair of pairsSnapshot) {
      const hit = getCachedLegRoute(pair.cacheKey);
      if (hit) {
        cachedHits[pair.cacheKey] = hit;
      } else {
        missing.push(pair);
      }
    }

    if (Object.keys(cachedHits).length > 0) {
      setComputedTransitLegs((prev) => ({ ...prev, ...cachedHits }));
    }

    if (!routesLib || missing.length === 0) return;

    let cancelled = false;
    const missingKeys = missing.map((m) => m.cacheKey);

    setLoadingTransitKeys((prev) => {
      const next = { ...prev };
      for (const key of missingKeys) {
        next[key] = true;
      }
      return next;
    });

    const clearKey = (cacheKey: string) => {
      setLoadingTransitKeys((prev) => {
        if (!prev[cacheKey]) return prev;
        const next = { ...prev };
        delete next[cacheKey];
        return next;
      });
    };

    (async () => {
      const CONCURRENCY = 2;
      let cursor = 0;

      const worker = async () => {
        while (cursor < missing.length) {
          if (cancelled) return;
          const item = missing[cursor++];
          try {
            const res = await computeRealLegRoute(routesLib, daySnapshot, item.from, item.to);
            if (!cancelled) {
              setComputedTransitLegs((prev) => ({ ...prev, [res.cacheKey]: res }));
            }
          } catch (err) {
            console.warn('Timeline transit Routes API fetch error:', err);
          } finally {
            // Always release loading indicator even if effect was cancelled mid-flight
            clearKey(item.cacheKey);
          }
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(CONCURRENCY, missing.length) }, () => worker())
      );
    })();

    return () => {
      cancelled = true;
      // Immediately clear all keys started by this batch so switching days rapidly never leaves stuck spinners
      setLoadingTransitKeys((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const key of missingKeys) {
          if (next[key]) {
            delete next[key];
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    };
  }, [routesLib, activeDayTransitSignature]);

  const liveDaySchedule = useMemo<LiveDaySchedule | null>(() => {
    if (!activeDay) return null;

    const byIdx: Record<number, LiveDayScheduleEntry> = {};
    let runningMins = parseHHMMToMinutes(
      activeDay.startTime || effectiveStartTime || '08:30',
      510
    );
    let firstActiveStartTime: string | null = null;
    let prevActive: ItineraryStop | null = null;
    let totalTransitMins = 0;
    let totalDistanceMeters = 0;
    let hasRealRoutesApplied = false;
    let lastActiveArrivalTime: string | null = null;

    for (let i = 0; i < activeDay.stops.length; i++) {
      const stop = activeDay.stops[i];
      if (stop.removedState) {
        byIdx[i] = {
          arrivalTime: stop.arrivalTime,
          departureTime: stop.departureTime,
          usedRealDuration: false,
        };
        continue;
      }

      // Parallel overlapping hypothesis: aligns with preceding active stop's start time without advancing clock
      if (stop.isHypothesis && stop.overlapsWithStopTitle) {
        const alignedArrival =
          lastActiveArrivalTime || stop.arrivalTime || formatMinutesClock(runningMins);
        const alignedDeparture = formatMinutesClock(
          parseHHMMToMinutes(alignedArrival, runningMins) + (stop.durationMinutes || 60)
        );
        byIdx[i] = {
          arrivalTime: alignedArrival,
          departureTime: alignedDeparture,
          usedRealDuration: false,
        };
        continue;
      }

      let cacheKey: string | undefined;
      let realRoute: ComputedLegRoute | undefined;
      let legDurationMinutes: number | undefined;
      let legDistanceMeters: number | undefined;
      let usedRealDuration = false;

      if (prevActive && stop.transitFromPrevious) {
        cacheKey = buildLegCacheKey(prevActive, stop, activeDay);
        const candidateRoute = computedTransitLegs[cacheKey] || getCachedLegRoute(cacheKey);
        if (candidateRoute && !candidateRoute.usedFallback) {
          realRoute = candidateRoute;
          legDurationMinutes = Math.max(1, candidateRoute.durationMinutes);
          legDistanceMeters =
            candidateRoute.distanceMeters || stop.transitFromPrevious.distanceMeters;
          usedRealDuration = true;
          hasRealRoutesApplied = true;
        } else {
          legDurationMinutes = stop.transitFromPrevious.durationMinutes;
          legDistanceMeters = stop.transitFromPrevious.distanceMeters;
        }
        totalTransitMins += legDurationMinutes;
        totalDistanceMeters += legDistanceMeters;
        runningMins += legDurationMinutes;
      }

      const arrivalTime = formatMinutesClock(runningMins);
      if (!firstActiveStartTime) {
        firstActiveStartTime = arrivalTime;
      }

      let departureTime = arrivalTime;
      if (stop.anchorKind !== 'morning_start' && stop.anchorKind !== 'evening_return') {
        runningMins += stop.durationMinutes;
        departureTime = formatMinutesClock(runningMins);
      }

      byIdx[i] = {
        arrivalTime,
        departureTime,
        cacheKey,
        realRoute,
        legDurationMinutes,
        legDistanceMeters,
        usedRealDuration,
      };
      lastActiveArrivalTime = arrivalTime;
      prevActive = stop;
    }

    return {
      byIdx,
      totalTransitMins,
      totalDistanceMeters,
      startTime: firstActiveStartTime || activeDay.startTime,
      endTime: formatMinutesClock(runningMins),
      hasRealRoutesApplied,
    };
  }, [activeDay, computedTransitLegs, effectiveStartTime]);

  return {
    loadingTransitKeys,
    liveDaySchedule,
  };
}
