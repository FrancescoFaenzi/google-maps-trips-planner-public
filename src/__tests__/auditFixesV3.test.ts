import { describe, it, expect } from 'vitest';
import {
  BookingVerification,
  DayItinerary,
  GroupMember,
  SavedPlace,
  TripConfig,
} from '../types/trip';
import { computeStandaloneDayGeography } from '../utils/tripConfigHelpers';
import { pruneOrphanedItineraryStops } from '../utils/catalogReconciliation';
import {
  evaluateMustSeeWarnings,
  findFirstClosedStopInSequence,
  recalculateDayTimes,
} from '../utils/optimizer/manualOperations';
import { DEFAULT_DAILY_PACE_CONFIG } from '../utils/tripOptimizer';
import { mergeBookingVerificationDelta } from '../hooks/useBookingVerification';
import { generateICSFile } from '../utils/calendarExport';
import {
  localizeTransitDetails,
  localizeTransitModeLabel,
  localizeTripTitle,
} from '../i18n/LanguageContext';

function makePlace(overrides: Partial<SavedPlace> & { id: string; title: string }): SavedPlace {
  return {
    address: 'Rome, Italy',
    lat: 41.8902,
    lng: 12.4922,
    category: 'Sightseeing',
    role: 'attraction',
    listIds: ['list-main'],
    listNames: ['Main List'],
    listType: 'custom',
    votes: {},
    ...overrides,
  };
}

function makeBaseConfig(overrides: Partial<TripConfig> = {}): TripConfig {
  return {
    title: 'Viaggio a Roma',
    destination: 'Roma',
    destinationCenter: { lat: 41.9028, lng: 12.4964 },
    areaType: 'city',
    startDate: '2026-10-12', // Monday (weekday 1)
    endDate: '2026-10-12',
    daysCount: 1,
    startTime: '09:00',
    endTime: '19:00',
    travelMode: 'HYBRID',
    allowedTransitOptions: ['walk', 'metro'],
    groupPace: 'moderate',
    dailyPaceConfig: DEFAULT_DAILY_PACE_CONFIG,
    includeBreakfastWindow: false,
    includeLunchWindow: true,
    includeDinnerWindow: false,
    discoveryMode: 'balanced',
    enabledListIds: ['list-main'],
    dayOverrides: {},
    ...overrides,
  };
}

describe('R3-MAL-1: Standalone saved day geography recalculation', () => {
  it('derives fresh centroid and bounding box from loaded day stops instead of inheriting stale trip bounds', () => {
    const kyotoDay: DayItinerary = {
      dayNumber: 1,
      date: 'Lun 12 Ott',
      dateIso: '2026-10-12',
      weekday: 1,
      title: 'Giorno 1 Kyoto',
      color: '#2563EB',
      startTime: '09:00',
      endTime: '18:00',
      totalDistanceMeters: 2200,
      totalDurationMinutes: 240,
      stops: [
        {
          stopIndex: 1,
          placeId: 'k1',
          place: makePlace({ id: 'k1', title: 'Kiyomizu-dera', lat: 34.9949, lng: 135.785 }),
          arrivalTime: '09:00',
          departureTime: '10:30',
          durationMinutes: 90,
        },
        {
          stopIndex: 2,
          placeId: 'k2',
          place: makePlace({ id: 'k2', title: 'Fushimi Inari', lat: 34.9671, lng: 135.7727 }),
          arrivalTime: '11:00',
          departureTime: '12:30',
          durationMinutes: 90,
        },
      ],
    };

    const parisFallback = { lat: 48.8566, lng: 2.3522 };
    const geo = computeStandaloneDayGeography(kyotoDay, parisFallback);

    expect(geo.center.lat).toBeCloseTo((34.9949 + 34.9671) / 2, 3);
    expect(geo.center.lng).toBeCloseTo((135.785 + 135.7727) / 2, 3);
    expect(geo.bounds).toBeDefined();
    expect(geo.bounds!.south).toBeLessThan(34.9671);
    expect(geo.bounds!.north).toBeGreaterThan(34.9949);
    expect(geo.bounds!.west).toBeLessThan(135.7727);
    expect(geo.bounds!.east).toBeGreaterThan(135.785);
    expect(geo.bounds!.south).toBeGreaterThan(30); // Definitely NOT Paris
  });

  it('falls back to fallbackCenter and undefined bounds when day has no valid coordinates', () => {
    const emptyDay: DayItinerary = {
      dayNumber: 1,
      date: 'Lun 12 Ott',
      dateIso: '2026-10-12',
      weekday: 1,
      title: 'Empty Day',
      color: '#2563EB',
      startTime: '09:00',
      endTime: '18:00',
      totalDistanceMeters: 0,
      totalDurationMinutes: 0,
      stops: [],
    };
    const fallback = { lat: 48.8566, lng: 2.3522 };
    const geo = computeStandaloneDayGeography(emptyDay, fallback);
    expect(geo.center).toEqual(fallback);
    expect(geo.bounds).toBeUndefined();
  });
});

describe('R3-MAL-2: Pruned list stops trigger full timeline recalculation', () => {
  it('recomputes arrival/departure times and transit leg after pruning a removed list stop', () => {
    const p1 = makePlace({ id: 'p1', title: 'Colosseo', lat: 41.8902, lng: 12.4922 });
    const pRemoved = makePlace({
      id: 'p-drop',
      title: 'Removed Spot',
      lat: 41.8986,
      lng: 12.4768,
      listIds: ['list-drop'],
    });
    const p3 = makePlace({ id: 'p3', title: 'Fontana di Trevi', lat: 41.9009, lng: 12.4833 });

    const day: DayItinerary = {
      dayNumber: 1,
      date: 'Lun 12 Ott',
      dateIso: '2026-10-12',
      weekday: 1,
      title: 'Giorno 1',
      color: '#2563EB',
      startTime: '09:00',
      endTime: '13:00',
      totalDistanceMeters: 3000,
      totalDurationMinutes: 240,
      stops: [
        {
          stopIndex: 1,
          placeId: 'p1',
          place: p1,
          arrivalTime: '09:00',
          departureTime: '10:00',
          durationMinutes: 60,
        },
        {
          stopIndex: 2,
          placeId: 'p-drop',
          place: pRemoved,
          arrivalTime: '10:20',
          departureTime: '11:20',
          durationMinutes: 60,
          transitFromPrevious: {
            mode: 'WALK',
            modeLabel: 'A piedi',
            durationMinutes: 20,
            distanceMeters: 1500,
            formattedDistance: '1.5 km',
            formattedDuration: '20m',
          },
        },
        {
          stopIndex: 3,
          placeId: 'p3',
          place: p3,
          arrivalTime: '11:40',
          departureTime: '12:40',
          durationMinutes: 60,
          transitFromPrevious: {
            mode: 'WALK',
            modeLabel: 'A piedi',
            durationMinutes: 20,
            distanceMeters: 1500,
            formattedDistance: '1.5 km',
            formattedDuration: '20m',
          },
        },
      ],
    };

    const validIds = new Set(['p1', 'p3']);
    const { itineraries: pruned, removedCount } = pruneOrphanedItineraryStops([day], validIds);
    expect(removedCount).toBe(1);

    const recalculated = recalculateDayTimes(pruned[0], makeBaseConfig());
    expect(recalculated.stops).toHaveLength(2);
    expect(recalculated.stops[0].arrivalTime).toBe('09:00');
    expect(recalculated.stops[0].departureTime).toBe('10:00');
    // Stop 2 (p3) must no longer start at the stale 11:40 slot
    expect(recalculated.stops[1].arrivalTime < '11:00').toBe(true);
    expect(recalculated.stops[1].transitFromPrevious).toBeDefined();
    expect(recalculated.stops[1].transitFromPrevious!.distanceMeters).toBeGreaterThan(0);
  });
});

describe('R3-MAL-4: Closed-place pre-validation before catalog mutation', () => {
  it('blocks a permanently closed or weekday-closed replacement candidate before saving', () => {
    const openStop = makePlace({
      id: 'p-open',
      title: 'Open Gallery',
      businessStatus: 'OPERATIONAL',
      openingPeriods: [{ openDay: 1, openMinutes: 540, closeDay: 1, closeMinutes: 1080 }], // Mon 09:00-18:00
    });
    const closedMondayStop = makePlace({
      id: 'p-closed-mon',
      title: 'Monday Closed Museum',
      businessStatus: 'OPERATIONAL',
      // Only open Tuesday (weekday 2)
      openingPeriods: [{ openDay: 2, openMinutes: 540, closeDay: 2, closeMinutes: 1080 }],
    });

    const baseDay: DayItinerary = {
      dayNumber: 1,
      date: 'Lun 12 Ott',
      dateIso: '2026-10-12', // Monday (weekday 1)
      weekday: 1,
      title: 'Giorno 1',
      color: '#2563EB',
      startTime: '09:00',
      endTime: '18:00',
      totalDistanceMeters: 0,
      totalDurationMinutes: 60,
      stops: [],
    };

    const cfg = makeBaseConfig();

    const conflictClosed = findFirstClosedStopInSequence(
      baseDay,
      [
        {
          stopIndex: 1,
          placeId: closedMondayStop.id,
          place: closedMondayStop,
          arrivalTime: '10:00',
          departureTime: '11:00',
          durationMinutes: 60,
        },
      ],
      cfg
    );
    expect(conflictClosed).not.toBeNull();
    expect(conflictClosed?.placeTitle).toBe('Monday Closed Museum');

    const conflictOpen = findFirstClosedStopInSequence(
      baseDay,
      [
        {
          stopIndex: 1,
          placeId: openStop.id,
          place: openStop,
          arrivalTime: '10:00',
          departureTime: '11:00',
          durationMinutes: 60,
        },
      ],
      cfg
    );
    expect(conflictOpen).toBeNull();
  });
});

describe('R3-MAL-5: Concurrent manual booking override protection', () => {
  it('preserves a manual booking override written while an automatic batch is in flight', () => {
    const batchStartedAt = '2026-10-12T10:00:00.000Z';

    const manualOverride: BookingVerification = {
      status: 'mandatory',
      reason: 'Impostato manualmente: prenotazione obbligatoria.',
      source: 'manual',
      verifiedAt: '2026-10-12T10:00:05.000Z', // Created AFTER batch started
    };
    const oldAutoEntry: BookingVerification = {
      status: 'unknown',
      reason: 'Nessun dato certo su prenotazione: controlla dal link luogo.',
      source: 'places_api',
      verifiedAt: '2026-10-12T09:00:00.000Z',
    };

    const latestCache: Record<string, BookingVerification> = {
      'place-a': manualOverride,
      'place-b': oldAutoEntry,
    };

    const batchResults: Record<string, BookingVerification> = {
      'place-a': {
        status: 'not_needed',
        reason: 'Google Places indica accesso libero senza prenotazione.',
        source: 'website_check',
        verifiedAt: '2026-10-12T10:00:08.000Z',
      },
      'place-b': {
        status: 'recommended',
        reason: 'Google Places segnala prenotazione tavolo disponibile; consigliata.',
        source: 'website_check',
        verifiedAt: '2026-10-12T10:00:08.000Z',
      },
    };

    const { mergedCache, appliedKeys } = mergeBookingVerificationDelta(
      latestCache,
      batchResults,
      batchStartedAt
    );

    // Concurrent manual override must survive untouched
    expect(mergedCache['place-a']).toEqual(manualOverride);
    expect(appliedKeys.has('place-a')).toBe(false);
    // Non-conflicting automatic result must be merged in
    expect(mergedCache['place-b']).toEqual(batchResults['place-b']);
    expect(appliedKeys.has('place-b')).toBe(true);
  });
});

describe('R3-MAL-6: Accurate Must-see warning filtering', () => {
  it('excludes disabled lists, excludedPlaceIds, needsGeocoding, and non-visitable roles from Must-see warnings', () => {
    const eligibleUnscheduled = makePlace({
      id: 'ms-eligible',
      title: 'Pantheon',
      listIds: ['list-main'],
      role: 'attraction',
    });
    const excludedByUser = makePlace({
      id: 'ms-excluded',
      title: 'Excluded Villa',
      listIds: ['list-main'],
      role: 'attraction',
    });
    const disabledListPlace = makePlace({
      id: 'ms-disabled-list',
      title: 'Disabled List Spot',
      listIds: ['list-disabled'],
      role: 'attraction',
    });
    const lodgingPlace = makePlace({
      id: 'ms-hotel',
      title: 'Hotel Base',
      listIds: ['list-main'],
      role: 'lodging',
    });
    const needsGeoPlace = makePlace({
      id: 'ms-no-geo',
      title: 'Unresolved Pin',
      listIds: ['list-main'],
      role: 'attraction',
      needsGeocoding: true,
    });

    const members: GroupMember[] = [
      {
        id: 'm1',
        name: 'Marco',
        avatarColor: '#2563EB',
        role: 'Leader',
        pace: 'moderate',
        budget: '$$',
        dietary: [],
        interests: ['Sightseeing'],
        mustSeePlaceIds: [
          'ms-eligible',
          'ms-excluded',
          'ms-disabled-list',
          'ms-hotel',
          'ms-no-geo',
        ],
      },
    ];

    const config = makeBaseConfig({
      enabledListIds: ['list-main'],
      excludedPlaceIds: ['ms-excluded'],
    });

    const warnings = evaluateMustSeeWarnings(
      [eligibleUnscheduled, excludedByUser, disabledListPlace, lodgingPlace, needsGeoPlace],
      members,
      config,
      []
    );

    expect(warnings.map((w) => w.placeId)).toEqual(['ms-eligible']);
  });
});

describe('R3-INC-1: Complete EN localization for ICS export, long-distance transit, and trip titles', () => {
  it('localizes openingSummary in EN ICS export without Italian leftovers', () => {
    const day: DayItinerary = {
      dayNumber: 1,
      date: 'Lun 12 Ott',
      dateIso: '2026-10-12',
      weekday: 1,
      title: 'Giorno 1',
      color: '#2563EB',
      startTime: '09:00',
      endTime: '12:00',
      totalDistanceMeters: 500,
      totalDurationMinutes: 120,
      stops: [
        {
          stopIndex: 1,
          placeId: 'p1',
          place: makePlace({ id: 'p1', title: 'Galleria Borghese' }),
          arrivalTime: '09:00',
          departureTime: '10:30',
          durationMinutes: 90,
          openingSummary: 'Aperto 09:00–19:00',
        },
        {
          stopIndex: 2,
          placeId: 'p2',
          place: makePlace({ id: 'p2', title: 'Museo Chiuso' }),
          arrivalTime: '11:00',
          departureTime: '12:00',
          durationMinutes: 60,
          openingSummary: 'Chiuso lunedì',
        },
      ],
    };

    const icsEn = generateICSFile([day], 'Trip to Rome', 'en');
    // Unfold RFC 5545 folded lines before inspecting content
    const unfoldedEn = icsEn.replace(/\r\n /g, '');
    expect(unfoldedEn).toContain('Hours: Open 09:00–19:00');
    expect(unfoldedEn).toContain('Hours: Closed Monday');
    expect(unfoldedEn).not.toContain('Aperto ');
    expect(unfoldedEn).not.toContain('Chiuso lunedì');
  });

  it('translates all long-distance transit labels and details in EN mode', () => {
    expect(localizeTransitModeLabel('Volo', 'en')).toBe('Flight');
    expect(localizeTransitModeLabel('Treno Espresso', 'en')).toBe('Express Train');
    expect(localizeTransitDetails('Volo regionale', 'en')).toBe('Regional flight');
    expect(localizeTransitDetails('Volo interno / lungo raggio', 'en')).toBe(
      'Domestic / long-haul flight'
    );
    expect(localizeTransitDetails('Ferrovia lunga percorrenza', 'en')).toBe('Long-distance rail');
    expect(localizeTransitDetails('Tappa autostradale', 'en')).toBe('Highway leg');
    expect(localizeTransitDetails('Trasferimento lungo raggio', 'en')).toBe('Long-range transfer');
  });

  it('localizes auto-generated trip titles bidirectionally between IT and EN', () => {
    expect(localizeTripTitle('Viaggio a Roma', 'en')).toBe('Trip to Roma');
    expect(localizeTripTitle('Area mappa (Lazo)', 'en')).toBe('Map area (Lasso)');
    expect(localizeTripTitle('Sottoarea Trastevere', 'en')).toBe('Sub-area Trastevere');
    expect(localizeTripTitle('Trip to Rome', 'it')).toBe('Viaggio a Rome');
    expect(localizeTripTitle('Map area (Lasso)', 'it')).toBe('Area mappa (Lazo)');
  });
});
