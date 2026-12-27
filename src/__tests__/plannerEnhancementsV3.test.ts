import { describe, expect, it } from 'vitest';
import {
  DayItinerary,
  FixedStopBooking,
  GroupMember,
  SavedPlace,
  TripConfig,
} from '../types/trip';
import {
  DEFAULT_DAILY_PACE_CONFIG,
  addOrMovePlaceIntoDayAndOptimize,
  applyFixedStopToItineraries,
  optimizeGroupTrip,
  optimizeSingleDay,
} from '../utils/tripOptimizer';
import {
  findBestAlternativeDayForStop,
  recalculateDayTimes,
} from '../utils/optimizer/manualOperations';
import {
  DURATION_STEP_MINUTES,
  isDayDateLocked,
  normalizeLockedDayDates,
  normalizeLockedStopDurations,
  snapDurationMinutes,
} from '../utils/fixedStops';
import {
  areInSameNeighborhood,
  extractNeighborhoodKey,
  extractNeighborhoodLabel,
} from '../utils/neighborhood';
import {
  classifyOutdoorScenicPlace,
  estimateDaylightWindow,
  getSeasonForDateAndLat,
  scoreOutdoorTimeSlot,
} from '../utils/solarDaylight';
import {
  DEFAULT_VISIBLE_TABLE_COLUMNS,
  ITINERARY_TABLE_COLUMNS,
  escapeCsvCell,
  generateItineraryCsv,
  normalizeVisibleTableColumns,
} from '../utils/itineraryCsvExport';
import { optimizeBlockRoute } from '../utils/optimizer/dwellAndScoring';
import { normalizeTripConfig } from '../utils/tripConfigHelpers';

const TEST_MEMBERS: GroupMember[] = [
  {
    id: 'traveler-1',
    name: 'Alex',
    avatarColor: '#2563EB',
    role: 'Leader',
    budget: '$$',
    dietary: [],
    interests: ['Culture & Museum', 'Nature & Outdoors', 'Sightseeing', 'Food & Drink'],
    pace: 'moderate',
    mustSeePlaceIds: [],
  },
];

function makePlace(
  overrides: Partial<SavedPlace> & { id: string; title: string }
): SavedPlace {
  return {
    id: overrides.id,
    title: overrides.title,
    address: overrides.address || '10 Rue de Rivoli, 75004 Paris, France',
    lat: overrides.lat ?? 48.8566,
    lng: overrides.lng ?? 2.3522,
    listIds: overrides.listIds || ['list-main'],
    listNames: overrides.listNames || ['Main'],
    listType: 'custom',
    category: overrides.category || 'Sightseeing',
    role: overrides.role || 'attraction',
    votes: overrides.votes || {},
    rating: overrides.rating ?? 4.7,
    openingPeriods: overrides.openingPeriods,
    isOpen24Hours: overrides.isOpen24Hours ?? true,
    isEnriched: true,
    note: overrides.note,
    primaryPlaceType: overrides.primaryPlaceType,
    googlePlaceTypes: overrides.googlePlaceTypes,
  };
}

function makeBaseConfig(overrides: Partial<TripConfig> = {}): TripConfig {
  return normalizeTripConfig({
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
    lockedDayDates: [],
    lockedStopDurations: {},
    ...overrides,
  });
}

describe('Neighborhood affinity & walking-mode cohesion', () => {
  it('parses neighborhood/postal district keys and labels reliably', () => {
    const maraisA = makePlace({
      id: 'm1',
      title: 'Place des Vosges',
      address: 'Place des Vosges, 75004 Paris, France',
    });
    const maraisB = makePlace({
      id: 'm2',
      title: 'Musée Carnavalet',
      address: '23 Rue de Sévigné, 75004 Paris, France',
    });
    const leftBank = makePlace({
      id: 'lb1',
      title: 'Jardin du Luxembourg',
      address: 'Rue de Médicis, 75006 Paris, France',
    });

    expect(extractNeighborhoodKey(maraisA)).toBe('zip:75004');
    expect(areInSameNeighborhood(maraisA, maraisB)).toBe(true);
    expect(areInSameNeighborhood(maraisA, leftBank)).toBe(false);
    expect(extractNeighborhoodLabel(maraisA)).toContain('75004');
  });

  it('orders stops in the same neighborhood consecutively in WALK mode', () => {
    const start = { lat: 48.855, lng: 2.356 };
    // Three equidistant stops (~320m each), two in 75004 and one across the river in 75005
    const marais1 = makePlace({
      id: 'w-m1',
      title: 'Marais Gallery A',
      address: '5 Rue des Francs-Bourgeois, 75004 Paris, France',
      lat: 48.8565,
      lng: 2.359,
    });
    const marais2 = makePlace({
      id: 'w-m2',
      title: 'Marais Courtyard B',
      address: '14 Rue Pavée, 75004 Paris, France',
      lat: 48.858,
      lng: 2.361,
    });
    const latin = makePlace({
      id: 'w-l1',
      title: 'Latin Quarter Chapel',
      address: '12 Rue Monge, 75005 Paris, France',
      lat: 48.8535,
      lng: 2.353,
    });

    const ordered = optimizeBlockRoute(
      [{ place: latin }, { place: marais2 }, { place: marais1 }],
      start,
      undefined,
      { preferNeighborhoodCohesion: true }
    );
    // The two 75004 stops should be grouped adjacent to each other
    const idx1 = ordered.findIndex((item) => item.place.id === 'w-m1');
    const idx2 = ordered.findIndex((item) => item.place.id === 'w-m2');
    expect(Math.abs(idx1 - idx2)).toBe(1);
  });
});

describe('Solar daylight & seasonal outdoor scenic optimization', () => {
  it('computes distinct summer vs winter daylight windows and hemispheres', () => {
    expect(getSeasonForDateAndLat('2026-07-15', 48.85)).toBe('summer');
    expect(getSeasonForDateAndLat('2026-12-20', 48.85)).toBe('winter');
    expect(getSeasonForDateAndLat('2026-07-15', -33.86)).toBe('winter');

    const summer = estimateDaylightWindow(48.85, '2026-07-15');
    const winter = estimateDaylightWindow(48.85, '2026-12-20');
    expect(summer.sunsetMins - winter.sunsetMins).toBeGreaterThan(210);
    expect(summer.daylightLengthMins).toBeGreaterThan(winter.daylightLengthMins + 360);
  });

  it('classifies gardens/parks/viewpoints separately from indoor museums and scores daylight slots', () => {
    const garden = makePlace({
      id: 'g1',
      title: 'Jardin des Tuileries',
      category: 'Nature & Outdoors',
      lat: 48.8635,
      lng: 2.3275,
    });
    const viewpoint = makePlace({
      id: 'v1',
      title: 'Belvedere Terrazza Panoramica',
      category: 'Viewpoint',
      lat: 48.8635,
      lng: 2.3275,
    });
    const museum = makePlace({
      id: 'mu1',
      title: 'National Art Museum',
      category: 'Culture & Museum',
      lat: 48.8635,
      lng: 2.3275,
    });

    expect(classifyOutdoorScenicPlace(garden)).toBe('garden_park');
    expect(classifyOutdoorScenicPlace(viewpoint)).toBe('viewpoint_scenic');
    expect(classifyOutdoorScenicPlace(museum)).toBe('none');
    expect(scoreOutdoorTimeSlot(museum, '2026-12-20', 1140, 60)).toBe(0);

    // Winter: garden at 12:00 (bright) strongly beats 19:00 (after sunset)
    const winterMidday = scoreOutdoorTimeSlot(garden, '2026-12-20', 720, 60);
    const winterDark = scoreOutdoorTimeSlot(garden, '2026-12-20', 1140, 60);
    expect(winterMidday).toBeGreaterThan(50);
    expect(winterDark).toBeLessThan(-80);

    // Summer: garden in fresh morning (09:30) beats harsh midday peak heat (13:30)
    const summerMorning = scoreOutdoorTimeSlot(garden, '2026-07-15', 570, 60);
    const summerMidday = scoreOutdoorTimeSlot(garden, '2026-07-15', 810, 60);
    expect(summerMorning).toBeGreaterThan(summerMidday + 40);

    // Viewpoint near golden hour beats midday glare
    const summerDaylight = estimateDaylightWindow(48.8635, '2026-07-15');
    const viewpointGolden = scoreOutdoorTimeSlot(
      viewpoint,
      '2026-07-15',
      summerDaylight.eveningGoldenStartMins + 10,
      60
    );
    const viewpointMidday = scoreOutdoorTimeSlot(viewpoint, '2026-07-15', 810, 60);
    expect(viewpointGolden).toBeGreaterThan(viewpointMidday + 40);
  });
});

describe('15-minute duration step & per-stop duration locks', () => {
  it('snaps all durations to multiples of 15 with 15-minute minimum', () => {
    expect(DURATION_STEP_MINUTES).toBe(15);
    expect(snapDurationMinutes(5)).toBe(15);
    expect(snapDurationMinutes(22)).toBe(15);
    expect(snapDurationMinutes(23)).toBe(30);
    expect(snapDurationMinutes(50)).toBe(45);
    expect(snapDurationMinutes(90)).toBe(90);

    const normalized = normalizeLockedStopDurations({
      p1: 20,
      p2: 105,
      p3: 0,
    });
    expect(normalized.p1).toBe(15);
    expect(normalized.p2).toBe(105);
    expect(normalized.p3).toBe(15);
  });

  it('preserves locked stop duration across global and single-day optimizations while allowing day/time reassignment', () => {
    const places: SavedPlace[] = [
      makePlace({
        id: 'p-locked-dur',
        title: 'Must-See Sculpture Hall',
        category: 'Culture & Museum',
        lat: 48.86,
        lng: 2.34,
        votes: { 'traveler-1': 'yes' },
      }),
      makePlace({
        id: 'p-other-1',
        title: 'Historic Square',
        lat: 48.856,
        lng: 2.352,
      }),
      makePlace({
        id: 'p-other-2',
        title: 'River Bridge',
        lat: 48.858,
        lng: 2.346,
      }),
      makePlace({
        id: 'p-food-1',
        title: 'Corner Bistro',
        category: 'Food & Drink',
        role: 'food',
        lat: 48.859,
        lng: 2.345,
      }),
    ];

    const config = makeBaseConfig({
      daysCount: 1,
      startDate: '2026-05-14',
      endDate: '2026-05-14',
      lockedStopDurations: { 'p-locked-dur': 135 },
    });

    const plan = optimizeGroupTrip(places, TEST_MEMBERS, config);
    const stop = plan[0].stops.find((s) => !s.anchorKind && s.place.id === 'p-locked-dur');
    expect(stop).toBeDefined();
    expect(stop!.durationMinutes).toBe(135);

    // Every active sightseeing stop duration must be >= 15 and a multiple of 15
    for (const st of plan[0].stops) {
      if (st.anchorKind || st.removedState) continue;
      expect(st.durationMinutes).toBeGreaterThanOrEqual(15);
      expect(st.durationMinutes % 15).toBe(0);
    }

    // Recalculate and optimizeSingleDay must also keep 135 min
    const reopt = optimizeSingleDay(places, TEST_MEMBERS, config, plan, 0);
    const reoptStop = reopt[0].stops.find((s) => !s.anchorKind && s.place.id === 'p-locked-dur');
    expect(reoptStop?.durationMinutes).toBe(135);

    const recalculated = recalculateDayTimes(reopt[0], config);
    const recalcStop = recalculated.stops.find((s) => !s.anchorKind && s.place.id === 'p-locked-dur');
    expect(recalcStop?.durationMinutes).toBe(135);
  });
});

describe('Full day lock protection', () => {
  const PLACES: SavedPlace[] = [
    makePlace({ id: 'a1', title: 'Grand Museum', lat: 48.8606, lng: 2.3376 }),
    makePlace({ id: 'a2', title: 'Old Town Tower', lat: 48.853, lng: 2.3499 }),
    makePlace({ id: 'a3', title: 'Royal Gardens', lat: 48.8462, lng: 2.3372, category: 'Nature & Outdoors' }),
    makePlace({ id: 'a4', title: 'West Arch', lat: 48.8738, lng: 2.295 }),
    makePlace({ id: 'a5', title: 'River Overlook', lat: 48.8584, lng: 2.2945 }),
    makePlace({ id: 'a6', title: 'Market Hall', lat: 48.862, lng: 2.347 }),
    makePlace({ id: 'f1', title: 'Bistro One', lat: 48.8575, lng: 2.348, category: 'Food & Drink', role: 'food' }),
    makePlace({ id: 'f2', title: 'Bistro Two', lat: 48.8615, lng: 2.341, category: 'Food & Drink', role: 'food' }),
  ];

  it('normalizes locked day dates and keeps locked day immune to global, single-day, fixed-stop, and alternative-day ops', () => {
    expect(normalizeLockedDayDates(['2026-05-14', 'invalid', '2026-05-14'])).toEqual(['2026-05-14']);

    const baseCfg = makeBaseConfig();
    const initialPlan = optimizeGroupTrip(PLACES, TEST_MEMBERS, baseCfg);
    expect(initialPlan).toHaveLength(2);
    const day1Date = initialPlan[0].dateIso;
    const day1StopIdsBefore = initialPlan[0].stops
      .filter((s) => !s.removedState && !s.anchorKind)
      .map((s) => s.place.id);
    expect(day1StopIdsBefore.length).toBeGreaterThan(0);

    const lockedCfg = makeBaseConfig({
      lockedDayDates: [day1Date],
      variationSeed: 5,
      travelMode: 'WALK',
    });
    expect(isDayDateLocked(lockedCfg.lockedDayDates, day1Date)).toBe(true);

    // 1. Global re-optimization preserves Day 1 verbatim & never duplicates its stops into Day 2
    const afterGlobal = optimizeGroupTrip(PLACES, TEST_MEMBERS, lockedCfg, initialPlan);
    const day1StopIdsAfter = afterGlobal[0].stops
      .filter((s) => !s.removedState && !s.anchorKind)
      .map((s) => s.place.id);
    expect(day1StopIdsAfter).toEqual(day1StopIdsBefore);

    const day2StopIdsAfter = new Set(
      afterGlobal[1].stops
        .filter((s) => !s.removedState && !s.anchorKind)
        .map((s) => s.place.id)
    );
    for (const id of day1StopIdsBefore) {
      expect(day2StopIdsAfter.has(id)).toBe(false);
    }

    // 2. Single-day optimization on locked Day 1 is a no-op
    const afterSingleDay = optimizeSingleDay(PLACES, TEST_MEMBERS, lockedCfg, initialPlan, 0);
    expect(afterSingleDay[0]).toEqual(initialPlan[0]);

    // 3. applyFixedStopToItineraries skips locked Day 1
    const extraPlace = makePlace({ id: 'extra-locked-test', title: 'Secret Chapel', lat: 48.855, lng: 2.345 });
    const booking: FixedStopBooking = {
      placeId: extraPlace.id,
      dateIso: day1Date,
      startTime: '11:00',
      durationMinutes: 60,
      lockedAt: '2026-05-01T00:00:00.000Z',
      placeSnapshot: extraPlace,
    };
    const afterFixed = applyFixedStopToItineraries({
      places: [...PLACES, extraPlace],
      members: TEST_MEMBERS,
      config: { ...lockedCfg, fixedStops: [booking] },
      currentItineraries: initialPlan,
      booking,
      optimizeScope: 'target_only',
    });
    expect(afterFixed[0].stops.some((s) => s.place.id === extraPlace.id)).toBe(false);

    // 4. findBestAlternativeDayForStop never suggests a locked day
    const altDay = findBestAlternativeDayForStop(extraPlace, 60, 1, initialPlan, lockedCfg);
    expect(altDay).toBeNull();
  });
});

describe('Map quick-add & move-with-optimization', () => {
  const BASE_PLACES: SavedPlace[] = [
    makePlace({ id: 'm-a1', title: 'Stop Alpha', lat: 48.86, lng: 2.34 }),
    makePlace({ id: 'm-a2', title: 'Stop Beta', lat: 48.854, lng: 2.35 }),
    makePlace({ id: 'm-a3', title: 'Stop Gamma', lat: 48.868, lng: 2.31 }),
    makePlace({ id: 'm-a4', title: 'Stop Delta', lat: 48.852, lng: 2.31 }),
    makePlace({ id: 'm-f1', title: 'Cafe One', lat: 48.857, lng: 2.345, category: 'Food & Drink', role: 'food' }),
  ];

  it('adds an unscheduled place to target day and moves a scheduled place from another day optimizing both', () => {
    const cfg = makeBaseConfig();
    const initialPlan = optimizeGroupTrip(BASE_PLACES, TEST_MEMBERS, cfg);
    expect(initialPlan).toHaveLength(2);

    const newPlace = makePlace({
      id: 'm-new',
      title: 'Newly Discovered Terrace',
      lat: 48.859,
      lng: 2.344,
    });

    // Add unscheduled place into Day 1
    const addRes = addOrMovePlaceIntoDayAndOptimize({
      places: [...BASE_PLACES, newPlace],
      members: TEST_MEMBERS,
      config: cfg,
      currentItineraries: initialPlan,
      place: newPlace,
      targetDayNumber: 1,
    });
    expect(addRes.status).toBe('ok');
    expect(addRes.wasMoved).toBe(false);
    expect(addRes.nextItineraries).toBeDefined();
    expect(
      addRes.nextItineraries![0].stops.some((s) => !s.removedState && s.place.id === 'm-new')
    ).toBe(true);

    // Move 'm-new' from Day 1 to Day 2
    const moveRes = addOrMovePlaceIntoDayAndOptimize({
      places: [...BASE_PLACES, newPlace],
      members: TEST_MEMBERS,
      config: cfg,
      currentItineraries: addRes.nextItineraries!,
      place: newPlace,
      targetDayNumber: 2,
    });
    expect(moveRes.status).toBe('ok');
    expect(moveRes.wasMoved).toBe(true);
    expect(moveRes.sourceDayNumber).toBe(1);
    expect(
      moveRes.nextItineraries![0].stops.some((s) => !s.removedState && s.place.id === 'm-new')
    ).toBe(false);
    expect(
      moveRes.nextItineraries![1].stops.some((s) => !s.removedState && s.place.id === 'm-new')
    ).toBe(true);

    // Blocked when target day is locked
    const lockedTargetRes = addOrMovePlaceIntoDayAndOptimize({
      places: [...BASE_PLACES, newPlace],
      members: TEST_MEMBERS,
      config: { ...cfg, lockedDayDates: [moveRes.nextItineraries![0].dateIso] },
      currentItineraries: moveRes.nextItineraries!,
      place: newPlace,
      targetDayNumber: 1,
    });
    expect(lockedTargetRes.status).toBe('target_day_locked');
  });
});

describe('Summary Table column persistence & full CSV export', () => {
  it('normalizes persisted visible columns and falls back cleanly on empty/invalid values', () => {
    expect(normalizeVisibleTableColumns(null)).toEqual(DEFAULT_VISIBLE_TABLE_COLUMNS);
    expect(normalizeVisibleTableColumns([])).toEqual(DEFAULT_VISIBLE_TABLE_COLUMNS);
    expect(normalizeVisibleTableColumns(['day', 'title', 'unknown_col', 'day'])).toEqual([
      'day',
      'title',
    ]);
  });

  it('escapes RFC-4180 CSV cells and ALWAYS exports all 17 complete columns with UTF-8 BOM', () => {
    expect(escapeCsvCell('Simple')).toBe('Simple');
    expect(escapeCsvCell('Comma, inside')).toBe('"Comma, inside"');
    expect(escapeCsvCell('Quote "test"')).toBe('"Quote ""test"""');
    expect(escapeCsvCell('Line1\nLine2')).toBe('"Line1\nLine2"');

    const place = makePlace({
      id: 'csv-p1',
      title: 'Palais, "Royal" Garden',
      address: '8 Rue de Montpensier, 75001 Paris, France',
      note: 'Ingressi sud\nPorta B',
      votes: { 'traveler-1': 'yes' },
    });
    const booking: FixedStopBooking = {
      placeId: place.id,
      dateIso: '2026-05-14',
      startTime: '10:30',
      durationMinutes: 90,
      bookingNote: 'TKT-9981',
      lockedAt: '2026-05-01T00:00:00.000Z',
      placeSnapshot: place,
    };
    const cfg = makeBaseConfig({
      daysCount: 1,
      startDate: '2026-05-14',
      endDate: '2026-05-14',
      fixedStops: [booking],
      lockedStopDurations: { [place.id]: 90 },
    });
    const plan: DayItinerary[] = optimizeGroupTrip([place], TEST_MEMBERS, cfg);

    const csvIt = generateItineraryCsv(plan, cfg, TEST_MEMBERS, 'it');
    expect(csvIt.startsWith('\uFEFF')).toBe(true);

    // Header row must contain ALL 17 columns regardless of any UI column selection
    const firstLine = csvIt.slice(1).split('\r\n')[0];
    const headerCols = firstLine.split(',');
    expect(headerCols).toHaveLength(ITINERARY_TABLE_COLUMNS.length);
    expect(ITINERARY_TABLE_COLUMNS.length).toBe(17);

    // Escaped title, booking code, and neighborhood must all be present
    expect(csvIt).toContain('"Palais, ""Royal"" Garden"');
    expect(csvIt).toContain('TKT-9981');
    expect(csvIt).toContain('75001');
    expect(csvIt).toContain('Fissa · Prenotata');
  });
});
