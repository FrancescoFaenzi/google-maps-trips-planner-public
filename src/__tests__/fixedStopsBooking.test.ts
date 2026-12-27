import { describe, expect, it } from 'vitest';
import {
  FixedStopBooking,
  GroupMember,
  SavedPlace,
  TripConfig,
} from '../types/trip';
import {
  DEFAULT_DAILY_PACE_CONFIG,
  applyFixedStopToItineraries,
  optimizeGroupTrip,
  optimizeSingleDay,
} from '../utils/tripOptimizer';
import {
  insertFixedStopChronologically,
  moveStopToSpecificDay,
  recalculateDayTimes,
  reorderStopInDayStops,
} from '../utils/optimizer/manualOperations';
import {
  detectFixedStopOverlap,
  getFixedStopEndTime,
  getOutOfRangeFixedStops,
  normalizeFixedStops,
} from '../utils/fixedStops';
import { normalizeTripConfig } from '../utils/tripConfigHelpers';
import { parseHHMMToMinutes } from '../utils/timeUtils';

const TEST_MEMBERS: GroupMember[] = [
  {
    id: 'traveler-1',
    name: 'Alex',
    avatarColor: '#2563EB',
    role: 'Leader',
    budget: '$$',
    dietary: [],
    interests: ['Culture & Museum', 'Food & Drink'],
    pace: 'moderate',
    mustSeePlaceIds: [],
  },
];

function makePlace(overrides: Partial<SavedPlace> & { id: string; title: string }): SavedPlace {
  return {
    id: overrides.id,
    title: overrides.title,
    address: overrides.address || '100 Central Ave, Demo City',
    lat: overrides.lat ?? 48.8566,
    lng: overrides.lng ?? 2.3522,
    listIds: overrides.listIds || ['list-main'],
    listNames: overrides.listNames || ['Main'],
    listType: 'custom',
    category: overrides.category || 'Culture & Museum',
    role: overrides.role || 'attraction',
    votes: overrides.votes || {},
    rating: overrides.rating ?? 4.7,
    openingPeriods: overrides.openingPeriods,
    isOpen24Hours: overrides.isOpen24Hours ?? true,
    isEnriched: true,
  };
}

function makeFixedBooking(
  place: SavedPlace,
  dateIso: string,
  startTime: string,
  durationMinutes: number,
  bookingNote?: string
): FixedStopBooking {
  return {
    placeId: place.id,
    dateIso,
    startTime,
    durationMinutes,
    bookingNote,
    lockedAt: '2026-05-01T09:00:00.000Z',
    placeSnapshot: { ...place },
  };
}

function makeBaseConfig(overrides: Partial<TripConfig> = {}): TripConfig {
  return {
    title: 'Demo City Trip',
    destination: 'Demo City',
    destinationCenter: { lat: 48.8566, lng: 2.3522 },
    startDate: '2026-05-14',
    endDate: '2026-05-15',
    daysCount: 2,
    startTime: '09:00',
    endTime: '20:30',
    travelMode: 'HYBRID',
    allowedTransitOptions: ['walk', 'metro'],
    groupPace: 'moderate',
    dailyPaceConfig: { ...DEFAULT_DAILY_PACE_CONFIG },
    includeBreakfastWindow: false,
    includeLunchWindow: true,
    includeAperitivoWindow: false,
    includeDinnerWindow: true,
    variationSeed: 0,
    enabledListIds: ['list-main'],
    dayOverrides: {},
    fixedStops: [],
    ...overrides,
  };
}

const DEMO_PLACES: SavedPlace[] = [
  makePlace({ id: 'p-museum-1', title: 'Grand Art Museum', lat: 48.8606, lng: 2.3376, category: 'Culture & Museum' }),
  makePlace({ id: 'p-museum-2', title: 'Modern Design Gallery', lat: 48.8601, lng: 2.3522, category: 'Culture & Museum' }),
  makePlace({ id: 'p-monument-1', title: 'Central Arch', lat: 48.8738, lng: 2.295, category: 'Sightseeing' }),
  makePlace({ id: 'p-monument-2', title: 'River Promenade Tower', lat: 48.8584, lng: 2.2945, category: 'Sightseeing' }),
  makePlace({ id: 'p-monument-3', title: 'Old Town Square', lat: 48.853, lng: 2.3499, category: 'Sightseeing' }),
  makePlace({ id: 'p-park-1', title: 'Botanical Gardens', lat: 48.8462, lng: 2.3372, category: 'Nature & Outdoors' }),
  makePlace({ id: 'p-shop-1', title: 'Artisan Market Hall', lat: 48.862, lng: 2.347, category: 'Shopping & Nightlife' }),
  makePlace({ id: 'p-rest-1', title: 'Bistro Soleil', lat: 48.8575, lng: 2.348, category: 'Food & Drink', role: 'food' }),
  makePlace({ id: 'p-rest-2', title: 'Trattoria Verde', lat: 48.8615, lng: 2.341, category: 'Food & Drink', role: 'food' }),
  makePlace({ id: 'p-rest-3', title: 'Brasserie Nord', lat: 48.8545, lng: 2.343, category: 'Food & Drink', role: 'food' }),
  makePlace({ id: 'p-rest-4', title: 'Osteria Ponte', lat: 48.859, lng: 2.356, category: 'Food & Drink', role: 'food' }),
  makePlace({ id: 'p-cafe-1', title: 'Morning Roasters', lat: 48.855, lng: 2.351, category: 'Cafe & Bakery', role: 'food' }),
];

describe('Fixed / Booked Stops — Optimizer & Manual Edits', () => {
  it('keeps a fixed stop pinned to exact date, startTime, duration, and note across global and single-day optimizations', () => {
    const bookedMuseum = DEMO_PLACES[0];
    const booking = makeFixedBooking(
      bookedMuseum,
      '2026-05-14',
      '10:30',
      90,
      'Ticket #TM-9012'
    );
    const config = makeBaseConfig({ fixedStops: [booking] });

    // Global optimization across multiple seeds must preserve the fixed stop untouched
    for (const seed of [0, 1, 2]) {
      const plan = optimizeGroupTrip(DEMO_PLACES, TEST_MEMBERS, {
        ...config,
        variationSeed: seed,
      });

      const day1 = plan.find((d) => d.dateIso === '2026-05-14')!;
      const day2 = plan.find((d) => d.dateIso === '2026-05-15')!;

      const lockedStop = day1.stops.find((s) => s.place.id === bookedMuseum.id);
      expect(lockedStop).toBeDefined();
      expect(lockedStop!.arrivalTime).toBe('10:30');
      expect(lockedStop!.departureTime).toBe('12:00');
      expect(lockedStop!.durationMinutes).toBe(90);
      expect(lockedStop!.fixedBooking?.bookingNote).toBe('Ticket #TM-9012');

      // Must NEVER be duplicated on Day 2
      expect(day2.stops.some((s) => s.place.id === bookedMuseum.id)).toBe(false);

      // No free stop in Day 1 should overlap [10:30, 12:00]
      for (const s of day1.stops) {
        if (s.place.id === bookedMuseum.id || s.anchorKind) continue;
        const sStart = parseHHMMToMinutes(s.arrivalTime);
        const sEnd = parseHHMMToMinutes(s.departureTime);
        const overlapsFixed = sStart < 12 * 60 && sEnd > 10 * 60 + 30;
        expect(overlapsFixed).toBe(false);
      }
    }

    // Single-day optimization on Day 1 must also keep the fixed stop pinned
    const initialPlan = optimizeGroupTrip(DEMO_PLACES, TEST_MEMBERS, config);
    const reoptDay1 = optimizeSingleDay(
      DEMO_PLACES,
      TEST_MEMBERS,
      { ...config, dayOverrides: { '2026-05-14': { variationSeed: 5 } } },
      initialPlan,
      0
    );
    const pinnedAfterSingleDay = reoptDay1[0].stops.find((s) => s.place.id === bookedMuseum.id);
    expect(pinnedAfterSingleDay).toBeDefined();
    expect(pinnedAfterSingleDay!.arrivalTime).toBe('10:30');
    expect(pinnedAfterSingleDay!.departureTime).toBe('12:00');
    expect(pinnedAfterSingleDay!.durationMinutes).toBe(90);
  });

  it('satisfies lunch meal slot when a restaurant is fixed at 13:00 (no duplicate lunch)', () => {
    const bookedLunch = DEMO_PLACES.find((p) => p.id === 'p-rest-1')!;
    const booking = makeFixedBooking(bookedLunch, '2026-05-14', '13:00', 75, 'Table for 2');
    const config = makeBaseConfig({
      fixedStops: [booking],
      includeLunchWindow: true,
      includeDinnerWindow: true,
    });

    const plan = optimizeGroupTrip(DEMO_PLACES, TEST_MEMBERS, config);
    const day1 = plan[0];

    const lockedLunch = day1.stops.find((s) => s.place.id === bookedLunch.id);
    expect(lockedLunch).toBeDefined();
    expect(lockedLunch!.arrivalTime).toBe('13:00');
    expect(lockedLunch!.departureTime).toBe('14:15');

    // No other restaurant should be placed in the lunch window [11:30, 15:00]
    const otherLunchRestaurants = day1.stops.filter(
      (s) =>
        s.place.id !== bookedLunch.id &&
        s.place.role === 'food' &&
        s.place.category === 'Food & Drink' &&
        parseHHMMToMinutes(s.arrivalTime) >= 11 * 60 + 30 &&
        parseHHMMToMinutes(s.arrivalTime) <= 15 * 60
    );
    expect(otherLunchRestaurants).toHaveLength(0);
  });

  it('never trims or drops a fixed stop even when scheduled past endTime or marked closed by opening hours', () => {
    const closedLateVenue = makePlace({
      id: 'p-late-show',
      title: 'Evening Concert Hall',
      lat: 48.865,
      lng: 2.33,
      category: 'Culture & Museum',
      isOpen24Hours: false,
      // Only open 09:00-11:00 on Thursdays (2026-05-14 is Thursday, day=4)
      openingPeriods: [
        {
          openDay: 4,
          openMinutes: 9 * 60,
          closeDay: 4,
          closeMinutes: 11 * 60,
        },
      ],
    });
    const booking = makeFixedBooking(closedLateVenue, '2026-05-14', '21:00', 90, 'VIP Seats');
    const config = makeBaseConfig({
      endTime: '19:30',
      fixedStops: [booking],
    });

    const plan = optimizeGroupTrip([...DEMO_PLACES, closedLateVenue], TEST_MEMBERS, config);
    const day1 = plan[0];
    const lockedStop = day1.stops.find((s) => s.place.id === closedLateVenue.id);
    expect(lockedStop).toBeDefined();
    expect(lockedStop!.arrivalTime).toBe('21:00');
    expect(lockedStop!.departureTime).toBe('22:30');
    expect(lockedStop!.durationMinutes).toBe(90);
  });

  it('keeps fixed stop pinned during manual recalculateDayTimes and reports fixedConflictMinutes on overrun', () => {
    const bookedStopPlace = DEMO_PLACES[1];
    const booking = makeFixedBooking(bookedStopPlace, '2026-05-14', '10:15', 60);
    const config = makeBaseConfig({ fixedStops: [booking], startTime: '09:00' });

    const plan = optimizeGroupTrip(DEMO_PLACES, TEST_MEMBERS, config);
    const day1 = plan[0];

    // Insert an unlocked stop before the fixed stop with a huge duration (120m starting 09:00 -> ends 11:00)
    const manualDay = {
      ...day1,
      stops: [
        {
          stopIndex: 1,
          placeId: 'p-monument-1',
          place: DEMO_PLACES[2],
          arrivalTime: '09:00',
          departureTime: '11:00',
          durationMinutes: 120,
          recommendedSlot: 'morning' as const,
        },
        {
          stopIndex: 2,
          placeId: bookedStopPlace.id,
          place: bookedStopPlace,
          arrivalTime: '10:15',
          departureTime: '11:15',
          durationMinutes: 60,
          recommendedSlot: 'morning' as const,
          fixedBooking: booking,
        },
      ],
    };

    const recalculated = recalculateDayTimes(manualDay, config);
    const pinned = recalculated.stops.find((s) => s.place.id === bookedStopPlace.id)!;
    expect(pinned.arrivalTime).toBe('10:15');
    expect(pinned.departureTime).toBe('11:15');
    expect((pinned.fixedConflictMinutes || 0) > 40).toBe(true);
  });

  it('blocks reordering or moving a fixed stop across days in manualOperations', () => {
    const bookedMuseum = DEMO_PLACES[0];
    const booking = makeFixedBooking(bookedMuseum, '2026-05-14', '11:00', 60);
    const config = makeBaseConfig({ fixedStops: [booking] });
    const plan = optimizeGroupTrip(DEMO_PLACES, TEST_MEMBERS, config);
    const day1 = plan[0];
    const lockedIdx = day1.stops.findIndex((s) => s.place.id === bookedMuseum.id);
    const lockedStop = day1.stops[lockedIdx];
    expect(lockedIdx).toBeGreaterThanOrEqual(0);

    expect(
      reorderStopInDayStops(day1.stops, lockedIdx, lockedIdx === 0 ? 1 : 0)
    ).toBeNull();

    expect(
      moveStopToSpecificDay({
        itineraries: plan,
        sourceDayNumber: 1,
        stopIndex: lockedStop.stopIndex,
        targetDayNumber: 2,
        config,
      }).status
    ).toBe('invalid');
  });

  it('validates fixed-stop overlaps, out-of-range dates, and config normalization', () => {
    const p1 = DEMO_PLACES[0];
    const p2 = DEMO_PLACES[1];
    const existing = [makeFixedBooking(p1, '2026-05-14', '10:00', 90)]; // 10:00 - 11:30

    // Overlapping candidate on same date -> conflict
    expect(
      detectFixedStopOverlap(existing, {
        placeId: p2.id,
        dateIso: '2026-05-14',
        startTime: '11:00',
        durationMinutes: 60,
      })?.placeId
    ).toBe(p1.id);

    // Adjacent back-to-back (11:30 - 12:30) -> allowed
    expect(
      detectFixedStopOverlap(existing, {
        placeId: p2.id,
        dateIso: '2026-05-14',
        startTime: '11:30',
        durationMinutes: 60,
      })
    ).toBeNull();

    // Same time on different calendar date -> allowed
    expect(
      detectFixedStopOverlap(existing, {
        placeId: p2.id,
        dateIso: '2026-05-15',
        startTime: '10:00',
        durationMinutes: 90,
      })
    ).toBeNull();

    // Updating the same placeId -> does not conflict with itself
    expect(
      detectFixedStopOverlap(existing, {
        placeId: p1.id,
        dateIso: '2026-05-14',
        startTime: '10:30',
        durationMinutes: 60,
      })
    ).toBeNull();

    // Out-of-range detection when trip dates shift
    const shiftedOut = getOutOfRangeFixedStops(existing, '2026-05-16', '2026-05-18');
    expect(shiftedOut).toHaveLength(1);
    expect(shiftedOut[0].placeId).toBe(p1.id);
    expect(getOutOfRangeFixedStops(existing, '2026-05-14', '2026-05-16')).toHaveLength(0);

    // End time formatting and normalization
    expect(getFixedStopEndTime({ startTime: '10:30', durationMinutes: 90 })).toBe('12:00');
    const normalized = normalizeFixedStops([
      ...existing,
      // Malformed entry should be discarded safely
      { placeId: '', dateIso: 'bad', startTime: '99:99', durationMinutes: 60 } as unknown as FixedStopBooking,
    ]);
    expect(normalized).toHaveLength(1);

    const normalizedCfg = normalizeTripConfig({
      ...makeBaseConfig({ fixedStops: existing }),
    });
    expect(normalizedCfg.fixedStops).toHaveLength(1);
    expect(normalizedCfg.fixedStops?.[0].placeId).toBe(p1.id);
  });

  it('supports all 4 selective day optimization scopes (none, target_only, source_only, both) on cross-day Fissa', () => {
    const baseCfg = makeBaseConfig();
    const initialPlan = optimizeGroupTrip(DEMO_PLACES, TEST_MEMBERS, baseCfg);
    const day1 = initialPlan[0];
    const day2 = initialPlan[1];

    const movableFromDay1 = day1.stops.find((s) => !s.anchorKind && !s.removedState)!;
    expect(movableFromDay1).toBeDefined();

    const day1RemainingIds = day1.stops
      .filter((s) => !s.anchorKind && !s.removedState && s.placeId !== movableFromDay1.placeId)
      .map((s) => s.placeId);
    const day2OriginalIds = day2.stops
      .filter((s) => !s.anchorKind && !s.removedState)
      .map((s) => s.placeId);

    const movedBooking = makeFixedBooking(
      movableFromDay1.place,
      day2.dateIso,
      '14:00',
      60,
      'Cross-day lock'
    );
    const nextCfg: TripConfig = {
      ...baseCfg,
      fixedStops: [movedBooking],
    };

    // 1. optimizeScope = 'none': preserves exact stop order on BOTH source (Day 1) and target (Day 2)
    const planNone = applyFixedStopToItineraries({
      places: DEMO_PLACES,
      members: TEST_MEMBERS,
      config: nextCfg,
      currentItineraries: initialPlan,
      booking: movedBooking,
      optimizeScope: 'none',
    });
    const d1NoneIds = planNone[0].stops
      .filter((s) => !s.anchorKind && !s.removedState)
      .map((s) => s.placeId);
    const d2NoneIds = planNone[1].stops
      .filter((s) => !s.anchorKind && !s.removedState)
      .map((s) => s.placeId);
    expect(d1NoneIds).toEqual(day1RemainingIds);
    expect(d2NoneIds.filter((id) => id !== movableFromDay1.placeId)).toEqual(day2OriginalIds);
    const pinnedNone = planNone[1].stops.find((s) => s.placeId === movableFromDay1.placeId)!;
    expect(pinnedNone.arrivalTime).toBe('14:00');
    expect(pinnedNone.departureTime).toBe('15:00');

    // 2. optimizeScope = 'target_only': keeps Day 1 exact order, optimizes Day 2 around pinned stop
    const planTargetOnly = applyFixedStopToItineraries({
      places: DEMO_PLACES,
      members: TEST_MEMBERS,
      config: nextCfg,
      currentItineraries: initialPlan,
      booking: movedBooking,
      optimizeScope: 'target_only',
    });
    const d1TargetOnlyIds = planTargetOnly[0].stops
      .filter((s) => !s.anchorKind && !s.removedState)
      .map((s) => s.placeId);
    expect(d1TargetOnlyIds).toEqual(day1RemainingIds);
    const pinnedTargetOnly = planTargetOnly[1].stops.find(
      (s) => s.placeId === movableFromDay1.placeId
    )!;
    expect(pinnedTargetOnly.arrivalTime).toBe('14:00');
    expect(pinnedTargetOnly.departureTime).toBe('15:00');

    // 3. optimizeScope = 'source_only': preserves Day 2 existing order, optimizes Day 1 without duplicating moved stop
    const planSourceOnly = applyFixedStopToItineraries({
      places: DEMO_PLACES,
      members: TEST_MEMBERS,
      config: nextCfg,
      currentItineraries: initialPlan,
      booking: movedBooking,
      optimizeScope: 'source_only',
    });
    const d2SourceOnlyIds = planSourceOnly[1].stops
      .filter((s) => !s.anchorKind && !s.removedState)
      .map((s) => s.placeId);
    expect(d2SourceOnlyIds.filter((id) => id !== movableFromDay1.placeId)).toEqual(day2OriginalIds);
    expect(planSourceOnly[0].stops.some((s) => s.placeId === movableFromDay1.placeId)).toBe(false);
    expect(
      planSourceOnly[1].stops.find((s) => s.placeId === movableFromDay1.placeId)?.arrivalTime
    ).toBe('14:00');

    // 4. optimizeScope = 'both': optimizes both days while keeping moved stop pinned on Day 2 and absent from Day 1
    const planBoth = applyFixedStopToItineraries({
      places: DEMO_PLACES,
      members: TEST_MEMBERS,
      config: nextCfg,
      currentItineraries: initialPlan,
      booking: movedBooking,
      optimizeScope: 'both',
    });
    expect(planBoth[0].stops.some((s) => s.placeId === movableFromDay1.placeId)).toBe(false);
    const pinnedBoth = planBoth[1].stops.find((s) => s.placeId === movableFromDay1.placeId)!;
    expect(pinnedBoth.arrivalTime).toBe('14:00');
    expect(pinnedBoth.departureTime).toBe('15:00');
  });

  it('inserts a fixed stop chronologically without reordering surrounding stops', () => {
    const config = makeBaseConfig();
    const initialPlan = optimizeGroupTrip(DEMO_PLACES, TEST_MEMBERS, config);
    const day1 = initialPlan[0];
    const extraPlace = makePlace({
      id: 'p-custom-extra',
      title: 'Hidden Courtyard Museum',
      lat: 48.857,
      lng: 2.345,
    });
    const booking = makeFixedBooking(extraPlace, day1.dateIso, '11:30', 45);
    const nextCfg: TripConfig = { ...config, fixedStops: [booking] };

    const updatedDay = insertFixedStopChronologically(day1, booking, extraPlace, nextCfg);
    const nonAnchorIdsBefore = day1.stops
      .filter((s) => !s.anchorKind && !s.removedState)
      .map((s) => s.placeId);
    const nonAnchorIdsAfter = updatedDay.stops
      .filter((s) => !s.anchorKind && !s.removedState)
      .map((s) => s.placeId);

    expect(nonAnchorIdsAfter).toContain(extraPlace.id);
    expect(nonAnchorIdsAfter.filter((id) => id !== extraPlace.id)).toEqual(nonAnchorIdsBefore);
    const inserted = updatedDay.stops.find((s) => s.placeId === extraPlace.id)!;
    expect(inserted.arrivalTime).toBe('11:30');
    expect(inserted.departureTime).toBe('12:15');
  });

  it('returns movedPlaceId and preview destination times on moveStopToSpecificDay conflict for jump-to-day modal', () => {
    // 2026-05-14 is Thursday (day=4), 2026-05-15 is Friday (day=5).
    // Create a place open on Thursday all day, but closed on Friday.
    const thursdayOnly = makePlace({
      id: 'p-thu-only',
      title: 'Thursday Only Gallery',
      lat: 48.859,
      lng: 2.349,
      isOpen24Hours: false,
      openingPeriods: [
        {
          openDay: 4,
          openMinutes: 8 * 60,
          closeDay: 4,
          closeMinutes: 22 * 60,
        },
      ],
    });
    const config = makeBaseConfig();
    const plan = optimizeGroupTrip([...DEMO_PLACES, thursdayOnly], TEST_MEMBERS, config);
    // Ensure thursdayOnly is on Day 1
    const day1WithThu = insertFixedStopChronologically(
      plan[0],
      makeFixedBooking(thursdayOnly, plan[0].dateIso, '10:00', 60),
      thursdayOnly,
      config
    );
    // Clear fixedBooking so it can be manually moved across days
    day1WithThu.stops = day1WithThu.stops.map((s) =>
      s.placeId === thursdayOnly.id ? { ...s, fixedBooking: undefined } : s
    );
    const testPlan = [day1WithThu, plan[1]];
    const thuStop = day1WithThu.stops.find((s) => s.placeId === thursdayOnly.id)!;

    const result = moveStopToSpecificDay({
      itineraries: testPlan,
      sourceDayNumber: 1,
      stopIndex: thuStop.stopIndex,
      targetDayNumber: 2,
      config,
      forceOverride: false,
    });

    expect(result.status).toBe('conflict');
    expect(result.movedPlaceId).toBe(thursdayOnly.id);
    expect(result.targetArrivalTime).toMatch(/^\d{2}:\d{2}$/);
    expect(result.targetDepartureTime).toMatch(/^\d{2}:\d{2}$/);
  });
});

