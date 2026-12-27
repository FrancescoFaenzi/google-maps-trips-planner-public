import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DayItinerary, ItineraryStop } from '../types/trip';
import {
  ComputedLegRoute,
  RouteFallbackReason,
  buildLegCacheKey,
  computeRealLegRoute,
  getCachedLegRoute,
} from '../utils/mapRoutes';
import { formatMinutesClock, parseHHMMToMinutes } from '../utils/timeUtils';
import { AppLanguage } from '../i18n/LanguageContext';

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
  prevDepartureTime?: string;
  cacheKey?: string;
  realRoute?: ComputedLegRoute;
  isEstimatedFallback: boolean;
  fallbackReason?: RouteFallbackReason;
  routeSource?: 'routes' | 'transitous' | 'estimated';
  legDurationMinutes?: number;
  legDistanceMeters?: number;
  usedRealDuration: boolean;
  fixedConflictMinutes?: number;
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
 * Supports on-demand per-leg retry when a leg falls back to an estimate, and guarantees
 * cleanup of `loadingTransitKeys` even on rapid day-switching cancellations.
 */
export function useLiveDayTransit(
  routesLib: google.maps.RoutesLibrary | null,
  activeDay: DayItinerary | undefined,
  effectiveStartTime: string | undefined,
  lang: AppLanguage = 'it'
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
  const langRef = useRef<AppLanguage>(lang);
  activeDayRef.current = activeDay;
  transitPairsRef.current = activeDayTransitPairs;
  langRef.current = lang;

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
      if (hit && !hit.usedFallback) {
        cachedHits[pair.cacheKey] = hit;
      } else {
        missing.push(pair);
      }
    }

    if (Object.keys(cachedHits).length > 0) {
      setComputedTransitLegs((prev) => ({ ...prev, ...cachedHits }));
    }

    if (!routesLib?.Route?.computeRoutes || missing.length === 0) return;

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
      const CONCURRENCY = 1;
      let cursor = 0;

      const worker = async () => {
        while (cursor < missing.length) {
          if (cancelled) return;
          const item = missing[cursor++];
          try {
            const res = await computeRealLegRoute(routesLib, daySnapshot, item.from, item.to, {
              lang: langRef.current,
            });
            if (!cancelled) {
              setComputedTransitLegs((prev) => ({ ...prev, [res.cacheKey]: res }));
            }
          } catch (err) {
            console.warn('Timeline transit Routes API fetch error:', err);
          } finally {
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

  /**
   * Manually retries a single leg (bypassing any prior fallback state) when the user clicks "Riprova / Retry".
   */
  const retryTransitLeg = useCallback(
    async (stopIdx: number) => {
      const daySnapshot = activeDayRef.current;
      if (!daySnapshot) return;

      let prevActive: ItineraryStop | null = null;
      let targetPair: { from: ItineraryStop; to: ItineraryStop; cacheKey: string } | null = null;

      for (let i = 0; i < daySnapshot.stops.length; i++) {
        const s = daySnapshot.stops[i];
        if (s.removedState) continue;
        if (s.isHypothesis && s.overlapsWithStopTitle) continue;
        if (i === stopIdx && prevActive) {
          targetPair = {
            from: prevActive,
            to: s,
            cacheKey: buildLegCacheKey(prevActive, s, daySnapshot),
          };
          break;
        }
        prevActive = s;
      }

      if (!targetPair) return;

      const { from, to, cacheKey } = targetPair;
      setLoadingTransitKeys((prev) => ({ ...prev, [cacheKey]: true }));
      try {
        const res = await computeRealLegRoute(routesLib, daySnapshot, from, to, {
          lang: langRef.current,
          forceRefresh: true,
        });
        setComputedTransitLegs((prev) => ({ ...prev, [res.cacheKey]: res }));
      } catch (err) {
        console.warn('Manual leg retry error:', err);
      } finally {
        setLoadingTransitKeys((prev) => {
          if (!prev[cacheKey]) return prev;
          const next = { ...prev };
          delete next[cacheKey];
          return next;
        });
      }
    },
    [routesLib]
  );

  const liveDaySchedule = useMemo<LiveDaySchedule | null>(() => {
    if (!activeDay) return null;

    const byIdx: Record<number, LiveDayScheduleEntry> = {};
    let runningMins = parseHHMMToMinutes(
      activeDay.startTime || effectiveStartTime || '08:30',
      510
    );
    let firstActiveStartTime: string | null = null;
    let prevActive: ItineraryStop | null = null;
    let prevActiveDepartureClock: string | undefined;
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
          isEstimatedFallback: false,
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
          isEstimatedFallback: false,
          usedRealDuration: false,
        };
        continue;
      }

      let cacheKey: string | undefined;
      let realRoute: ComputedLegRoute | undefined;
      let isEstimatedFallback = false;
      let fallbackReason: RouteFallbackReason | undefined;
      let routeSource: 'routes' | 'transitous' | 'estimated' | undefined;
      let legDurationMinutes: number | undefined;
      let legDistanceMeters: number | undefined;
      let usedRealDuration = false;
      const prevDepartureTime = prevActiveDepartureClock || prevActive?.departureTime;

      if (prevActive && stop.transitFromPrevious) {
        cacheKey = buildLegCacheKey(prevActive, stop, activeDay);
        const candidateRoute = getCachedLegRoute(cacheKey) || computedTransitLegs[cacheKey];
        if (candidateRoute && !candidateRoute.usedFallback) {
          realRoute = candidateRoute;
          routeSource = candidateRoute.routeSource || 'routes';
          legDurationMinutes = Math.max(1, candidateRoute.durationMinutes);
          legDistanceMeters =
            candidateRoute.distanceMeters || stop.transitFromPrevious.distanceMeters;
          usedRealDuration = true;
          hasRealRoutesApplied = true;
        } else {
          if (candidateRoute?.usedFallback) {
            isEstimatedFallback = true;
            fallbackReason = candidateRoute.fallbackReason;
            routeSource = 'estimated';
          }
          legDurationMinutes = stop.transitFromPrevious.durationMinutes;
          legDistanceMeters = stop.transitFromPrevious.distanceMeters;
        }
        totalTransitMins += legDurationMinutes;
        totalDistanceMeters += legDistanceMeters;
        runningMins += legDurationMinutes;
      }

      // Fixed / booked stops ALWAYS keep their locked startTime & departureTime
      if (stop.fixedBooking) {
        const fixedStartMins = parseHHMMToMinutes(stop.fixedBooking.startTime, runningMins);
        const dur = stop.fixedBooking.durationMinutes || stop.durationMinutes;
        const fixedEndMins = fixedStartMins + dur;
        const liveConflict =
          prevActive && runningMins > fixedStartMins ? runningMins - fixedStartMins : 0;
        const arrivalTime = formatMinutesClock(fixedStartMins);
        const departureTime = formatMinutesClock(fixedEndMins);

        if (!firstActiveStartTime) {
          firstActiveStartTime = arrivalTime;
        }
        runningMins = Math.max(runningMins, fixedEndMins);

        byIdx[i] = {
          arrivalTime,
          departureTime,
          prevDepartureTime,
          cacheKey,
          realRoute,
          isEstimatedFallback,
          fallbackReason,
          routeSource,
          legDurationMinutes,
          legDistanceMeters,
          usedRealDuration,
          fixedConflictMinutes: liveConflict > 0 ? liveConflict : undefined,
        };
        lastActiveArrivalTime = arrivalTime;
        prevActive = stop;
        prevActiveDepartureClock = departureTime;
        continue;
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
        prevDepartureTime,
        cacheKey,
        realRoute,
        isEstimatedFallback,
        fallbackReason,
        routeSource,
        legDurationMinutes,
        legDistanceMeters,
        usedRealDuration,
      };
      lastActiveArrivalTime = arrivalTime;
      prevActive = stop;
      prevActiveDepartureClock = departureTime;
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
    retryTransitLeg,
  };
}
