import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DayItinerary, ItineraryStop, SavedPlace } from '../types/trip';
import {
  RouteVisualSegment,
  attachSegmentScheduleTimes,
  buildLegCacheKey,
  classifyRouteError,
  clearSessionLegCache,
  computeRealLegRoute,
  computeSafeTransitDepartureDate,
  getCachedLegRoute,
  getFallbackReasonLabel,
  getSessionLegCacheSize,
  getVisualModeLabel,
  resolveCompactLineCode,
  setCachedLegRoute,
} from '../utils/mapRoutes';
import {
  localizeDwellRationale,
  localizeTransitModeLabel,
} from '../i18n/LanguageContext';

function makePlace(id: string, title: string, lat: number, lng: number): SavedPlace {
  return {
    id,
    title,
    address: `${title}, Paris`,
    lat,
    lng,
    listIds: ['list-1'],
    listNames: ['Preferiti'],
    listType: 'favorite',
    category: 'Sightseeing',
    role: 'attraction',
    votes: {},
  };
}

function makeStop(
  stopIndex: number,
  place: SavedPlace,
  arrivalTime: string,
  departureTime: string,
  mode: 'METRO' | 'WALK' | 'TAXI' = 'METRO'
): ItineraryStop {
  return {
    stopIndex,
    placeId: place.id,
    place,
    arrivalTime,
    departureTime,
    durationMinutes: 60,
    transitFromPrevious:
      stopIndex > 1
        ? {
            mode,
            modeLabel: mode === 'METRO' ? 'Metro / Bus' : mode === 'WALK' ? 'A piedi' : 'Taxi / Uber',
            durationMinutes: 15,
            distanceMeters: 3400,
            formattedDistance: '3.4 km',
            formattedDuration: '15m',
          }
        : undefined,
  };
}

function makeDay(stops: ItineraryStop[]): DayItinerary {
  return {
    dayNumber: 5,
    date: 'gio 25 dic',
    dateIso: '2026-12-25',
    weekday: 5,
    title: 'Giorno 5',
    color: '#2563EB',
    startTime: '09:00',
    endTime: '19:00',
    totalDistanceMeters: 3400,
    totalDurationMinutes: 15,
    stops,
    effectiveTravelMode: 'TRANSIT',
  };
}

function makeModernTransitRouteResponse() {
  return {
    routes: [
      {
        distanceMeters: 3400,
        durationMillis: 900000,
        legs: [
          {
            distanceMeters: 3400,
            durationMillis: 900000,
            steps: [
              {
                travelMode: 'WALKING',
                distanceMeters: 250,
                staticDurationMillis: 180000,
                path: [
                  { lat: () => 48.8571, lng: () => 2.3414 },
                  { lat: () => 48.858, lng: () => 2.342 },
                ],
              },
              {
                travelMode: 'TRANSIT',
                distanceMeters: 2800,
                staticDurationMillis: 480000,
                path: [
                  { lat: () => 48.858, lng: () => 2.342 },
                  { lat: () => 48.868, lng: () => 2.31 },
                ],
                transitDetails: {
                  departureStop: { name: 'River Bridge' },
                  arrivalStop: { name: 'Central Plaza' },
                  stopCount: 5,
                  transitLine: {
                    name: 'Métro 1',
                    color: '#FFCD00',
                    textColor: '#000000',
                    vehicle: { vehicleType: 'SUBWAY', name: 'Metro' },
                  },
                },
              },
              {
                travelMode: 'WALKING',
                distanceMeters: 350,
                staticDurationMillis: 240000,
                path: [
                  { lat: () => 48.868, lng: () => 2.31 },
                  { lat: () => 48.8698, lng: () => 2.3075 },
                ],
              },
            ],
          },
        ],
      },
    ],
  };
}

describe('Transit resilience (Route.computeRoutes only) & IT/EN localization', () => {
  beforeEach(() => {
    clearSessionLegCache();
  });

  it('never caches failed fallback legs in sessionLegCache', () => {
    const p1 = makePlace('p1', 'River Bridge', 48.8571, 2.3414);
    const p2 = makePlace('p2', 'Central Pastry Shop', 48.8698, 2.3075);
    const s1 = makeStop(1, p1, '12:35', '13:35');
    const s2 = makeStop(2, p2, '13:50', '14:50', 'METRO');
    const day = makeDay([s1, s2]);
    const key = buildLegCacheKey(s1, s2, day, 'it');

    setCachedLegRoute(key, {
      cacheKey: key,
      dayNumber: 5,
      fromStopIndex: 1,
      toStopIndex: 2,
      distanceMeters: 3400,
      durationMinutes: 15,
      segments: [],
      hasWalking: false,
      usedFallback: true,
      routeSource: 'estimated',
    });

    expect(getCachedLegRoute(key)).toBeUndefined();
    expect(getSessionLegCacheSize()).toBe(0);
  });

  it('extracts compact line codes cleanly when Google omits lineShortName (codes, named lines, tripShortText)', () => {
    expect(resolveCompactLineCode('4', 'Ligne 4', 'METRO')).toBe('4');
    expect(resolveCompactLineCode(undefined, 'Ligne 4', 'METRO')).toBe('4');
    expect(resolveCompactLineCode(undefined, 'Paris Metro Line 4', 'METRO')).toBe('4');
    expect(resolveCompactLineCode(undefined, 'Métro 14', 'METRO')).toBe('14');
    expect(resolveCompactLineCode(undefined, 'RER C', 'RER')).toBe('C');
    expect(resolveCompactLineCode(undefined, 'RER Line C', 'RER')).toBe('C');
    expect(resolveCompactLineCode(undefined, 'Bus 96', 'BUS')).toBe('96');
    expect(resolveCompactLineCode(undefined, 'Tram T3a', 'TRAM')).toBe('T3a');
    expect(resolveCompactLineCode(undefined, 'Line M2 (North)', 'METRO')).toBe('M2');
    expect(resolveCompactLineCode(undefined, 'Jubilee Line', 'METRO')).toBe('Jubilee');
    expect(resolveCompactLineCode(undefined, 'METRO', 'METRO', 'RER B')).toBe('RER B');
    expect(resolveCompactLineCode(undefined, 'METRO', 'METRO')).toBeUndefined();
  });

  it('parses modern Route.computeRoutes sequential walk + metro + walk steps with official line codes', async () => {
    const p1 = makePlace('p1', 'River Bridge', 48.8571, 2.3414);
    const p2 = makePlace('p2', 'Central Pastry Shop', 48.8698, 2.3075);
    const s1 = makeStop(1, p1, '12:35', '13:35');
    const s2 = makeStop(2, p2, '13:50', '14:50', 'METRO');
    const day = makeDay([s1, s2]);

    const computeRoutes = vi.fn().mockResolvedValue(makeModernTransitRouteResponse());
    const routesLib = {
      Route: { computeRoutes },
    } as unknown as google.maps.RoutesLibrary;

    const result = await computeRealLegRoute(routesLib, day, s1, s2, { lang: 'it' });

    expect(computeRoutes).toHaveBeenCalledTimes(1);
    expect(result.usedFallback).toBe(false);
    expect(result.routeSource).toBe('routes');
    expect(result.segments).toHaveLength(3);
    expect(result.segments[0].visualMode).toBe('walk');
    expect(result.segments[0].departureTime).toBe('13:35');
    expect(result.segments[0].arrivalTime).toBe('13:38');
    expect(result.segments[1].visualMode).toBe('metro');
    expect(result.segments[1].lineShortName).toBe('1');
    expect(result.segments[1].departureStop).toBe('River Bridge');
    expect(result.segments[1].arrivalStop).toBe('Central Plaza');
    expect(result.segments[1].departureTime).toBe('13:38');
    expect(result.segments[1].arrivalTime).toBe('13:46');
    expect(result.segments[2].visualMode).toBe('walk');
    expect(result.segments[2].departureTime).toBe('13:46');
    expect(result.segments[2].arrivalTime).toBe('13:50');
  });

  it('halts immediately on quota/auth errors without secondary calls or caching, and recovers on manual Retry', async () => {
    const p1 = makePlace('p1', 'River Bridge', 48.8571, 2.3414);
    const p2 = makePlace('p2', 'Central Pastry Shop', 48.8698, 2.3075);
    const s1 = makeStop(1, p1, '12:35', '13:35');
    const s2 = makeStop(2, p2, '13:50', '14:50', 'METRO');
    const day = makeDay([s1, s2]);

    const failingComputeRoutes = vi.fn().mockRejectedValue(new Error('429 RESOURCE_EXHAUSTED'));
    const failingLib = {
      Route: { computeRoutes: failingComputeRoutes },
    } as unknown as google.maps.RoutesLibrary;

    const firstAttempt = await computeRealLegRoute(failingLib, day, s1, s2, { lang: 'it' });
    // Must halt after 1 call on quota error — no retry amplification or legacy DirectionsService
    expect(failingComputeRoutes).toHaveBeenCalledTimes(1);
    expect(firstAttempt.usedFallback).toBe(true);
    expect(firstAttempt.routeSource).toBe('estimated');
    expect(firstAttempt.fallbackReason).toBe('quota');
    expect(firstAttempt.segments[0].fallbackReason).toBe('quota');
    expect(getCachedLegRoute(firstAttempt.cacheKey)).toBeUndefined();

    // Circuit breaker must short-circuit subsequent automatic legs with 0 additional network calls
    const p3 = makePlace('p3', 'City Museum', 48.8606, 2.3376);
    const s3 = makeStop(3, p3, '15:05', '16:30', 'METRO');
    const secondLegBlocked = await computeRealLegRoute(failingLib, day, s2, s3, { lang: 'it' });
    expect(failingComputeRoutes).toHaveBeenCalledTimes(1);
    expect(secondLegBlocked.usedFallback).toBe(true);
    expect(secondLegBlocked.fallbackReason).toBe('quota');

    // Verify request omits non-standard internalUsageAttributionIds header override on ComputeRoutesRequest
    const sentRequest = failingComputeRoutes.mock.calls[0][0] as Record<string, unknown>;
    expect(sentRequest.internalUsageAttributionIds).toBeUndefined();

    // User clicks manual "Riprova / Retry" (forceRefresh resets circuit breaker)
    const recoveringComputeRoutes = vi.fn().mockResolvedValue(makeModernTransitRouteResponse());
    const recoveringLib = {
      Route: { computeRoutes: recoveringComputeRoutes },
    } as unknown as google.maps.RoutesLibrary;

    const retryAttempt = await computeRealLegRoute(recoveringLib, day, s1, s2, {
      lang: 'it',
      forceRefresh: true,
    });
    expect(retryAttempt.usedFallback).toBe(false);
    expect(retryAttempt.routeSource).toBe('routes');
    expect(retryAttempt.segments[1].lineShortName).toBe('1');
    expect(retryAttempt.segments[1].departureStop).toBe('River Bridge');
    expect(getCachedLegRoute(retryAttempt.cacheKey)).toBeDefined();
  });

  it('retries cleanly without departureTime/language when primary Route.computeRoutes throws a non-quota validation error', async () => {
    const p1 = makePlace('p1', 'River Bridge', 48.8571, 2.3414);
    const p2 = makePlace('p2', 'Central Pastry Shop', 48.8698, 2.3075);
    const s1 = makeStop(1, p1, '12:35', '13:35');
    const s2 = makeStop(2, p2, '13:50', '14:50', 'METRO');
    const day = makeDay([s1, s2]);

    const computeRoutes = vi
      .fn()
      .mockRejectedValueOnce(new Error('INVALID_ARGUMENT: departureTime out of range'))
      .mockResolvedValueOnce(makeModernTransitRouteResponse());

    const routesLib = {
      Route: { computeRoutes },
    } as unknown as google.maps.RoutesLibrary;

    const result = await computeRealLegRoute(routesLib, day, s1, s2, { lang: 'it' });
    expect(computeRoutes).toHaveBeenCalledTimes(2);
    const secondReq = computeRoutes.mock.calls[1][0] as Record<string, unknown>;
    expect(secondReq.departureTime).toBeUndefined();
    expect(secondReq.language).toBeUndefined();
    expect(result.usedFallback).toBe(false);
    expect(result.segments[1].lineShortName).toBe('1');
  });

  it('retries Route.computeRoutes with a midday window when night TRANSIT returns 0 routes', async () => {
    const p1 = makePlace('p1', 'River Bridge', 48.8571, 2.3414);
    const p2 = makePlace('p2', 'Central Pastry Shop', 48.8698, 2.3075);
    const s1 = makeStop(1, p1, '01:00', '02:00');
    const s2 = makeStop(2, p2, '02:15', '03:00', 'METRO');
    const day = makeDay([s1, s2]);

    const computeRoutes = vi
      .fn()
      .mockResolvedValueOnce({ routes: [] })
      .mockResolvedValueOnce(makeModernTransitRouteResponse());

    const routesLib = {
      Route: { computeRoutes },
    } as unknown as google.maps.RoutesLibrary;

    const result = await computeRealLegRoute(routesLib, day, s1, s2, { lang: 'en' });
    expect(computeRoutes).toHaveBeenCalledTimes(2);
    expect(result.usedFallback).toBe(false);
    expect(result.routeSource).toBe('routes');
    expect(result.segments[1].lineShortName).toBe('1');
  });

  it('shares language-independent leg cache keys to save quota and localizes modes & fallback reasons in IT/EN', () => {
    const p1 = makePlace('p1', 'Louvre', 48.8606, 2.3376);
    const p2 = makePlace('p2', 'Orsay', 48.86, 2.3266);
    const s1 = makeStop(1, p1, '09:00', '10:30');
    const s2 = makeStop(2, p2, '10:45', '12:00', 'METRO');
    const day = makeDay([s1, s2]);

    // Language toggle should reuse cached routes instead of re-querying Google Routes API
    expect(buildLegCacheKey(s1, s2, day, 'it')).toBe(buildLegCacheKey(s1, s2, day, 'en'));

    // Far-future trip dates (> 14 days) must map into the 14-day GTFS window
    const farFutureDate = computeSafeTransitDepartureDate('2028-07-15', '10:00', 2.35);
    const diffDays = (farFutureDate.getTime() - Date.now()) / (24 * 60 * 60 * 1000);
    expect(diffDays).toBeGreaterThanOrEqual(0);
    expect(diffDays).toBeLessThanOrEqual(14.5);

    expect(classifyRouteError(new Error('429 RESOURCE_EXHAUSTED'))).toBe('quota');
    expect(classifyRouteError(new Error('403 PERMISSION_DENIED billing'))).toBe('billing');
    expect(getFallbackReasonLabel('quota', 'it')).toBe('Quota Google Routes esaurita');
    expect(getFallbackReasonLabel('quota', 'en')).toBe('Google Routes quota reached');
    expect(getFallbackReasonLabel('billing', 'it')).toBe('Google Routes non autorizzata');
    expect(getFallbackReasonLabel('billing', 'en')).toBe('Google Routes API unauthorized');

    expect(getVisualModeLabel('walk', 'it')).toBe('A piedi');
    expect(getVisualModeLabel('walk', 'en')).toBe('Walk');
    expect(getVisualModeLabel('train', 'it')).toBe('TRENO');
    expect(getVisualModeLabel('train', 'en')).toBe('TRAIN');
    expect(getVisualModeLabel('car', 'it')).toBe('AUTO');
    expect(getVisualModeLabel('car', 'en')).toBe('CAR');
    expect(getVisualModeLabel('airplane', 'it')).toBe('VOLO');
    expect(getVisualModeLabel('airplane', 'en')).toBe('FLIGHT');
    expect(localizeTransitModeLabel('Treno / RER', 'en')).toBe('Train / RER');
    expect(localizeDwellRationale('Pasto / degustazione (1h 15m, ritmo bilanciato)', 'en')).toBe(
      'Meal / tasting (1h 15m, balanced pace)'
    );
  });

  it('anchors multi-step walk -> metro -> walk schedule clocks seamlessly', () => {
    const baseSeg = (
      id: string,
      visualMode: RouteVisualSegment['visualMode'],
      durationMinutes: number
    ): RouteVisualSegment => ({
      id,
      dayNumber: 1,
      fromTitle: 'A',
      toTitle: 'B',
      path: [
        { lat: 48.85, lng: 2.34 },
        { lat: 48.86, lng: 2.35 },
      ],
      midpoint: { lat: 48.855, lng: 2.345 },
      visualMode,
      isDashed: visualMode === 'walk',
      isGeodesic: false,
      color: '#2563EB',
      distanceMeters: 500,
      durationMinutes,
    });

    const anchored = attachSegmentScheduleTimes(
      [baseSeg('1', 'walk', 3), baseSeg('2', 'metro', 9), baseSeg('3', 'walk', 3)],
      '13:35',
      '13:50'
    );

    expect(anchored.map((s) => `${s.departureTime}->${s.arrivalTime}`)).toEqual([
      '13:35->13:38',
      '13:38->13:47',
      '13:47->13:50',
    ]);
  });
});
