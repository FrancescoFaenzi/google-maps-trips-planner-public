import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearSessionLegCache,
  computeRealLegRoute,
  getRoutesApiCircuitBreaker,
  resetRoutesApiCircuitBreaker,
} from '../mapRoutes';
import type { DayItinerary, ItineraryStop } from '../../types/trip';

function makeStop(
  id: string,
  title: string,
  lat: number,
  lng: number,
  mode: 'METRO' | 'WALK',
  stopIndex: number,
  depTime: string,
  arrTime: string
): ItineraryStop {
  return {
    stopIndex,
    placeId: id,
    place: {
      id,
      title,
      address: 'Paris, France',
      lat,
      lng,
      listIds: ['l1'],
      listNames: ['Paris'],
      category: 'Sightseeing',
      role: 'attraction',
      votes: {},
    },
    arrivalTime: arrTime,
    departureTime: depTime,
    durationMinutes: 60,
    transitFromPrevious:
      stopIndex > 0
        ? {
            mode,
            modeLabel: mode === 'WALK' ? 'A piedi' : 'Metro / Bus',
            durationMinutes: 15,
            distanceMeters: mode === 'WALK' ? 600 : 3400,
            formattedDistance: mode === 'WALK' ? '600 m' : '3.4 km',
            formattedDuration: '15m',
          }
        : undefined,
  };
}

function makeDay(stops: ItineraryStop[]): DayItinerary {
  return {
    dayNumber: 1,
    date: 'Gio 24 Dic',
    dateIso: '2026-12-24',
    weekday: 4,
    title: 'Giorno 1',
    color: '#2563EB',
    startTime: '09:00',
    endTime: '18:00',
    totalDurationMinutes: 15,
    totalDistanceMeters: 3400,
    effectiveTravelMode: 'TRANSIT',
    stops,
  };
}

describe('mapRoutes hybrid Google Routes + Transitous fallback', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    clearSessionLegCache();
    resetRoutesApiCircuitBreaker();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('falls back to Transitous when Google Routes hits daily quota and returns real line 11 without firing error banner', async () => {
    const computeRoutes = vi.fn().mockRejectedValue(
      new Error('ROUTES_COMPUTE_ROUTES: RESOURCE_EXHAUSTED: Quota exceeded')
    );
    const mockRoutesLib = {
      Route: { computeRoutes },
    } as unknown as google.maps.RoutesLibrary;

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ok: true,
        provider: 'transitous',
        route: {
          distanceMeters: 3600,
          durationMinutes: 22,
          hasTransitLeg: true,
          segments: [
            {
              visualMode: 'walk',
              vehicleType: 'WALK',
              distanceMeters: 400,
              durationMinutes: 6,
              path: [
                { lat: 48.8571, lng: 2.3414 },
                { lat: 48.8584, lng: 2.347 },
              ],
            },
            {
              visualMode: 'metro',
              vehicleType: 'SUBWAY',
              vehicleName: 'SUBWAY',
              lineShortName: '11',
              lineName: 'Rosny-Bois-Perrier',
              badgeLineColor: '#6e491e',
              badgeTextColor: '#ffffff',
              departureStop: 'Châtelet',
              arrivalStop: 'Pyrénées',
              stopCount: 7,
              distanceMeters: 2600,
              durationMinutes: 8,
              path: [
                { lat: 48.8584, lng: 2.347 },
                { lat: 48.8738, lng: 2.3852 },
              ],
            },
            {
              visualMode: 'walk',
              vehicleType: 'WALK',
              distanceMeters: 600,
              durationMinutes: 8,
              path: [
                { lat: 48.8738, lng: 2.3852 },
                { lat: 48.8809, lng: 2.3828 },
              ],
            },
          ],
        },
      }),
    });
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    const s1 = makeStop('p1', 'River Bridge', 48.8571, 2.3414, 'METRO', 0, '10:00', '09:00');
    const s2 = makeStop('p2', 'Hillside Park', 48.8809, 2.3828, 'METRO', 1, '11:22', '10:22');
    const day = makeDay([s1, s2]);

    const res = await computeRealLegRoute(mockRoutesLib, day, s1, s2, { lang: 'it' });

    expect(res.usedFallback).toBe(false);
    expect(res.routeSource).toBe('transitous');
    expect(res.segments).toHaveLength(3);
    expect(res.segments[1].lineShortName).toBe('11');
    expect(res.segments[1].departureStop).toBe('Châtelet');
    expect(res.segments[1].arrivalStop).toBe('Pyrénées');
    expect(res.segments[1].routeSource).toBe('transitous');
    expect(getRoutesApiCircuitBreaker()).toBe('quota');
    expect(mockFetch).toHaveBeenCalledTimes(1);

    // Subsequent leg after circuit breaker skips Google Routes and calls Transitous directly
    const s3 = makeStop('p3', 'East District', 48.8721, 2.3769, 'METRO', 2, '12:30', '11:30');
    const day2 = makeDay([s1, s2, s3]);
    const res2 = await computeRealLegRoute(mockRoutesLib, day2, s2, s3, { lang: 'it' });
    expect(computeRoutes).toHaveBeenCalledTimes(1);
    expect(res2.usedFallback).toBe(false);
    expect(res2.routeSource).toBe('transitous');
  });

  it('conserves Google Routes quota on WALKING legs by routing via Transitous first', async () => {
    const computeRoutes = vi.fn();
    const mockRoutesLib = {
      Route: { computeRoutes },
    } as unknown as google.maps.RoutesLibrary;

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ok: true,
        provider: 'transitous',
        route: {
          distanceMeters: 520,
          durationMinutes: 7,
          hasTransitLeg: false,
          segments: [
            {
              visualMode: 'walk',
              vehicleType: 'WALK',
              distanceMeters: 520,
              durationMinutes: 7,
              path: [
                { lat: 48.8571, lng: 2.3414 },
                { lat: 48.8606, lng: 2.3376 },
              ],
            },
          ],
        },
      }),
    }) as unknown as typeof fetch;

    const s1 = makeStop('p1', 'River Bridge', 48.8571, 2.3414, 'WALK', 0, '10:00', '09:00');
    const s2 = makeStop('p2', 'City Museum', 48.8606, 2.3376, 'WALK', 1, '11:07', '10:07');
    const day = makeDay([s1, s2]);

    const res = await computeRealLegRoute(mockRoutesLib, day, s1, s2, { lang: 'en' });
    expect(computeRoutes).not.toHaveBeenCalled();
    expect(res.usedFallback).toBe(false);
    expect(res.routeSource).toBe('transitous');
    expect(res.segments[0].visualMode).toBe('walk');
  });
});
