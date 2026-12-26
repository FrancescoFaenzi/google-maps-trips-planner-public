import { describe, expect, it } from 'vitest';
import {
  BookingVerification,
  DayItinerary,
  MapListSource,
  SavedDaySnapshot,
  SavedPlace,
  TripConfig,
} from '../types/trip';
import { shouldReoptimizeAfterPlacesEnrichment } from '../hooks/usePlacesEnrichment';
import {
  MAX_TRIP_DAYS,
  buildAppendSavedDayReload,
  buildReplaceSavedDayReload,
  buildStandaloneSavedDayReload,
} from '../utils/savedDayReloadHelpers';
import { buildSyncReplacedListIds } from '../hooks/useCatalogActions';
import {
  pruneOrphanedItineraryStops,
  reconcileCatalogWithBatches,
} from '../utils/catalogReconciliation';
import { runCancellableBookingBatch } from '../hooks/useBookingVerification';
import { createAsyncRequestGuard } from '../utils/asyncRequestGuard';
import { addDaysIso } from '../utils/openingHours';

function makePlace(overrides: Partial<SavedPlace> = {}): SavedPlace {
  return {
    id: overrides.id || 'place-1',
    title: overrides.title || 'Colosseo',
    address: overrides.address || 'Piazza del Colosseo, Roma',
    lat: overrides.lat ?? 41.8902,
    lng: overrides.lng ?? 12.4922,
    category: overrides.category || 'Sightseeing',
    role: overrides.role || 'attraction',
    votes: overrides.votes || {},
    listIds: overrides.listIds || ['list-a'],
    listNames: overrides.listNames || ['Lista A'],
    ...overrides,
  };
}

function makeConfig(overrides: Partial<TripConfig> = {}): TripConfig {
  return {
    title: 'Roma',
    destination: 'Roma',
    destinationCenter: { lat: 41.8902, lng: 12.4922 },
    startDate: '2026-05-01',
    endDate: '2026-05-02',
    daysCount: 2,
    startTime: '09:30',
    endTime: '21:30',
    travelMode: 'WALK',
    groupPace: 'moderate',
    includeLunchWindow: true,
    includeDinnerWindow: true,
    ...overrides,
  };
}

function makeDay(dayNumber: number, dateIso: string, place?: SavedPlace): DayItinerary {
  const p = place || makePlace({ id: `p-day-${dayNumber}`, title: `Tappa ${dayNumber}` });
  return {
    dayNumber,
    date: dateIso,
    dateIso,
    weekday: 5,
    title: `Giorno ${dayNumber}`,
    startTime: '09:30',
    endTime: '18:00',
    totalDistanceMeters: 1200,
    totalDurationMinutes: 90,
    color: '#2563eb',
    stops: [
      {
        stopIndex: 0,
        placeId: p.id,
        place: p,
        arrivalTime: '09:30',
        departureTime: '11:00',
        durationMinutes: 90,
      },
    ],
  };
}

describe('R4-MAL-1: Snapshot protection against background Places enrichment', () => {
  it('blocks automatic re-optimization when itinerary snapshot is locked', () => {
    expect(
      shouldReoptimizeAfterPlacesEnrichment({
        isSnapshotLocked: true,
        hasUpdatedPlaces: true,
        runIsCurrent: true,
      })
    ).toBe(false);
  });

  it('blocks re-optimization when run is stale or no places were updated', () => {
    expect(
      shouldReoptimizeAfterPlacesEnrichment({
        isSnapshotLocked: false,
        hasUpdatedPlaces: true,
        runIsCurrent: false,
      })
    ).toBe(false);
    expect(
      shouldReoptimizeAfterPlacesEnrichment({
        isSnapshotLocked: false,
        hasUpdatedPlaces: false,
        runIsCurrent: true,
      })
    ).toBe(false);
  });

  it('allows re-optimization only when unlocked, current, and fresh data arrived', () => {
    expect(
      shouldReoptimizeAfterPlacesEnrichment({
        isSnapshotLocked: false,
        hasUpdatedPlaces: true,
        runIsCurrent: true,
      })
    ).toBe(true);
  });
});

describe('R4-MAL-2: Saved-day reload integrity (standalone, replace, append)', () => {
  it('standalone reload clears dailyAnchors, excludedPlaceIds, customPolygon, and variationSeed', () => {
    const dirtyConfig = makeConfig({
      customPolygon: [
        { lat: 41.8, lng: 12.4 },
        { lat: 41.9, lng: 12.5 },
        { lat: 41.85, lng: 12.55 },
      ],
      dailyAnchors: {
        baseLocation: {
          label: 'Hotel Vecchio',
          address: 'Via Roma',
          lat: 41.9,
          lng: 12.5,
          source: 'places',
        },
        startEnabled: true,
      },
      excludedPlaceIds: ['old-excluded-1'],
      variationSeed: 7,
      dayOverrides: {
        '2026-05-01': { groupPace: 'packed' },
      },
    });

    const venicePlace = makePlace({
      id: 'venice-1',
      title: 'Piazza San Marco',
      lat: 45.4342,
      lng: 12.3388,
    });
    const hydratedDay = makeDay(1, '2026-06-10', venicePlace);
    const snapshot: SavedDaySnapshot = {
      id: 'snap-venice',
      name: 'Giornata a Venezia',
      destination: 'Venezia',
      savedAt: '2026-04-01T10:00:00Z',
      sourceDateIso: '2026-06-10',
      originalDayNumber: 1,
      day: hydratedDay,
    };

    const res = buildStandaloneSavedDayReload(snapshot, hydratedDay, dirtyConfig);
    expect(res.ok).toBe(true);
    expect(res.nextConfig.customPolygon).toBeUndefined();
    expect(res.nextConfig.dailyAnchors).toBeUndefined();
    expect(res.nextConfig.excludedPlaceIds).toBeUndefined();
    expect(res.nextConfig.variationSeed).toBe(0);
    expect(res.nextConfig.daysCount).toBe(1);
    expect(res.nextConfig.dayOverrides).toEqual({});
    expect(res.nextConfig.destinationCenter.lat).toBeCloseTo(45.4342, 3);
    expect(res.nextConfig.destinationBounds).toBeDefined();
  });

  it('replace reload deletes stale dayOverrides[dateIso] when saved snapshot has none', () => {
    const currentConfig = makeConfig({
      dayOverrides: {
        '2026-05-01': { groupPace: 'relaxed', startTime: '11:00' },
        '2026-05-02': { groupPace: 'packed' },
      },
    });
    const currentItineraries = [
      makeDay(1, '2026-05-01'),
      makeDay(2, '2026-05-02'),
    ];
    const replacementDay = makeDay(1, '2026-06-01', makePlace({ id: 'new-1', title: 'Pantheon' }));
    const snapshotWithoutOverride: SavedDaySnapshot = {
      id: 'snap-1',
      name: 'Giorno sostitutivo',
      destination: 'Roma',
      savedAt: '2026-04-01T10:00:00Z',
      sourceDateIso: '2026-06-01',
      originalDayNumber: 1,
      day: replacementDay,
    };

    const res = buildReplaceSavedDayReload(
      snapshotWithoutOverride,
      replacementDay,
      currentConfig,
      currentItineraries,
      0
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.nextConfig.dayOverrides?.['2026-05-01']).toBeUndefined();
    expect(res.nextConfig.dayOverrides?.['2026-05-02']).toEqual({ groupPace: 'packed' });
    expect(res.nextItineraries[0].stops[0].placeId).toBe('new-1');
  });

  it('append reload enforces the 30-day maximum trip span coherently', () => {
    const startIso = '2026-05-01';
    const thirtyDays: DayItinerary[] = Array.from({ length: MAX_TRIP_DAYS }, (_, i) =>
      makeDay(i + 1, addDaysIso(startIso, i))
    );
    const fullConfig = makeConfig({
      startDate: startIso,
      endDate: addDaysIso(startIso, MAX_TRIP_DAYS - 1),
      daysCount: MAX_TRIP_DAYS,
    });
    const extraDay = makeDay(1, '2026-07-01');
    const snapshot: SavedDaySnapshot = {
      id: 'snap-extra',
      name: 'Giorno 31',
      destination: 'Roma',
      savedAt: '2026-04-01T10:00:00Z',
      sourceDateIso: '2026-07-01',
      originalDayNumber: 1,
      day: extraDay,
    };

    const blocked = buildAppendSavedDayReload(snapshot, extraDay, fullConfig, thirtyDays);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.reason).toBe('MAX_DAYS_EXCEEDED');
    }

    // 29 days -> appending 30th day succeeds and updates config endDate/daysCount
    const twentyNineDays = thirtyDays.slice(0, MAX_TRIP_DAYS - 1);
    const config29 = makeConfig({
      startDate: startIso,
      endDate: addDaysIso(startIso, MAX_TRIP_DAYS - 2),
      daysCount: MAX_TRIP_DAYS - 1,
    });
    const allowed = buildAppendSavedDayReload(snapshot, extraDay, config29, twentyNineDays);
    expect(allowed.ok).toBe(true);
    if (allowed.ok) {
      expect(allowed.nextItineraries).toHaveLength(MAX_TRIP_DAYS);
      expect(allowed.nextConfig.daysCount).toBe(MAX_TRIP_DAYS);
      expect(allowed.targetDayNumber).toBe(MAX_TRIP_DAYS);
    }
  });
});

describe('R4-MAL-4: Atomic default restore, metadata preservation, and orphan pruning', () => {
  it('buildSyncReplacedListIds drops old Takeout lists while preserving failed default lists', () => {
    const existingPlaces = [
      makePlace({ id: 'p1', listIds: ['takeout-old'] }),
      makePlace({ id: 'p2', listIds: ['default-ok', 'default-failed'] }),
    ];

    const replaced = buildSyncReplacedListIds({
      existingPlaces,
      succeededListIds: new Set(['default-ok']),
      failedListIds: new Set(['default-failed']),
      replaceAllExistingLists: true,
    });

    expect(replaced.has('default-ok')).toBe(true);
    expect(replaced.has('takeout-old')).toBe(true);
    expect(replaced.has('default-failed')).toBe(false);
  });

  it('restoring default lists preserves user votes, manual role override, booking verification, and Places metadata', () => {
    const existingPlace = makePlace({
      id: 'takeout-colosseo',
      title: 'Colosseo',
      lat: 41.8902,
      lng: 12.4922,
      listIds: ['takeout-old'],
      listNames: ['Takeout'],
      votes: { 'm-1': 'yes' },
      role: 'food',
      userRoleOverride: true,
      bookingVerification: {
        status: 'mandatory',
        reason: 'Manual note',
        source: 'manual',
        verifiedAt: '2026-04-01T10:00:00Z',
      },
      openingPeriods: [{ openDay: 1, openMinutes: 540, closeDay: 1, closeMinutes: 1080 }],
      isEnriched: true,
      enrichedAt: '2026-04-01T10:00:00Z',
    });

    const defaultList: MapListSource = {
      id: 'default-sightseeing',
      label: 'Sightseeing',
      sourceType: 'shared_url',
      listType: 'custom',
      defaultRole: 'attraction',
      defaultCategory: 'Sightseeing',
      defaultIcon: 'camera',
      enabled: true,
      color: '#2563eb',
      itemCount: 1,
      isDefault: true,
    };

    const replacedListIds = buildSyncReplacedListIds({
      existingPlaces: [existingPlace],
      succeededListIds: new Set([defaultList.id]),
      failedListIds: new Set(),
      replaceAllExistingLists: true,
    });

    const reconciled = reconcileCatalogWithBatches({
      existingPlaces: [existingPlace],
      batches: [
        {
          list: defaultList,
          items: [
            {
              title: 'Colosseo',
              address: 'Piazza del Colosseo, Roma',
              lat: 41.89021,
              lng: 12.49221,
            },
          ],
        },
      ],
      replacedListIds,
    });

    expect(reconciled).toHaveLength(1);
    const restored = reconciled[0];
    expect(restored.listIds).toEqual(['default-sightseeing']);
    expect(restored.votes).toEqual({ 'm-1': 'yes' });
    expect(restored.role).toBe('food');
    expect(restored.userRoleOverride).toBe(true);
    expect(restored.bookingVerification?.source).toBe('manual');
    expect(restored.openingPeriods).toHaveLength(1);
  });

  it('prunes stops removed during remote sync from active itineraries', () => {
    const p1 = makePlace({ id: 'keep-1', title: 'Pantheon' });
    const p2 = makePlace({ id: 'removed-2', title: 'Removed Bistro' });
    const day = makeDay(1, '2026-05-01', p1);
    day.stops.push({
      stopIndex: 1,
      placeId: p2.id,
      place: p2,
      arrivalTime: '12:30',
      departureTime: '14:00',
      durationMinutes: 90,
      mealSlot: 'lunch',
    });

    const pruned = pruneOrphanedItineraryStops([day], new Set(['keep-1']));
    expect(pruned.removedCount).toBe(1);
    expect(pruned.itineraries[0].stops).toHaveLength(1);
    expect(pruned.itineraries[0].stops[0].placeId).toBe('keep-1');
  });
});

describe('R4-MAL-5: Cooperative cancellation in booking verification batch', () => {
  it('stops dispatching remaining places once cancelled mid-flight', async () => {
    const items = [
      makePlace({ id: 'b-1', title: 'Museo 1' }),
      makePlace({ id: 'b-2', title: 'Museo 2' }),
      makePlace({ id: 'b-3', title: 'Museo 3' }),
      makePlace({ id: 'b-4', title: 'Museo 4' }),
    ];

    let cancelled = false;
    const dispatched: string[] = [];

    const result = await runCancellableBookingBatch(
      items,
      async (place) => {
        dispatched.push(place.id);
        await new Promise((resolve) => setTimeout(resolve, 10));
        if (place.id === 'b-1') {
          cancelled = true;
        }
        return {
          status: 'recommended',
          reason: 'Checked',
          source: 'places_api',
          verifiedAt: '2026-04-01T10:00:00Z',
        } as BookingVerification;
      },
      {
        concurrency: 1,
        isCancelled: () => cancelled,
      }
    );

    expect(result.cancelled).toBe(true);
    expect(dispatched).toEqual(['b-1']);
    expect(Object.keys(result.results)).toHaveLength(0);
    expect(result.done).toBe(0);
  });
});

describe('R4-ERR-1: AsyncRequestGuard prevents stale responses and post-unmount updates', () => {
  it('invalidates older tokens when a newer request starts or guard is invalidated/disposed', () => {
    const guard = createAsyncRequestGuard();
    const token1 = guard.next();
    expect(guard.isCurrent(token1)).toBe(true);

    const token2 = guard.next();
    expect(guard.isCurrent(token1)).toBe(false);
    expect(guard.isCurrent(token2)).toBe(true);

    guard.invalidate();
    expect(guard.isCurrent(token2)).toBe(false);
    expect(guard.isAlive()).toBe(true);

    const token3 = guard.next();
    expect(guard.isCurrent(token3)).toBe(true);

    guard.dispose();
    expect(guard.isCurrent(token3)).toBe(false);
    expect(guard.isAlive()).toBe(false);
  });
});
