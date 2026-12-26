import { describe, expect, it, beforeEach } from 'vitest';
import {
  DayItinerary,
  GroupMember,
  MapListSource,
  SavedPlace,
  TripConfig,
} from '../types/trip';
import { mergeMultiListPlaces } from '../utils/mapsListClassifier';
import {
  computeGroupScore,
  deriveGroupProfile,
  getPlaceVoteStatus,
} from '../utils/optimizer/groupScoring';
import { buildWorkspaceBackup, parseWorkspaceBackup } from '../utils/localDb';
import { evaluatePlaceOpening, getDayOpenIntervals } from '../utils/openingHours';
import { escapeIcsText, foldIcsLine, generateICSFile } from '../utils/calendarExport';
import { isInherentlyOpenPublicPlace } from '../shared/bookingRules';
import {
  ComputedLegRoute,
  MAX_SESSION_LEG_CACHE,
  clearSessionLegCache,
  getCachedLegRoute,
  getSessionLegCacheSize,
  setCachedLegRoute,
} from '../utils/mapRoutes';
import { resolveMonotonicMinutes, shiftIsoDateDays } from '../utils/timeUtils';
import { CodedAppError, localizeUnknownError } from '../shared/errorCodes';

function makeList(
  id: string,
  label: string,
  sourceType: MapListSource['sourceType'] = 'shared_url'
): MapListSource {
  return {
    id,
    label,
    sourceType,
    listType: 'favorite',
    defaultRole: 'food',
    defaultCategory: 'Food & Drink',
    defaultIcon: 'burger',
    enabled: true,
    color: '#2563EB',
    itemCount: 1,
    syncStatus: 'synced',
  };
}

function makePlace(overrides: Partial<SavedPlace> = {}): SavedPlace {
  return {
    id: 'p-1',
    title: 'Example Corner Bistro',
    address: '20 Example Avenue, Example City',
    lat: 48.852,
    lng: 2.352,
    category: 'Food & Drink',
    role: 'food',
    tags: ['bistro'],
    listIds: ['list-1'],
    listNames: ['Preferiti'],
    votes: {},
    ...overrides,
  };
}

function makeMember(overrides: Partial<GroupMember> = {}): GroupMember {
  return {
    id: 'm-1',
    name: 'Io (Organizzatore)',
    role: 'Leader',
    pace: 'moderate',
    budget: '$$',
    dietary: ['None'],
    interests: ['Food & Drink', 'Culture & Museum'],
    avatarColor: '#2563EB',
    mustSeePlaceIds: [],
    ...overrides,
  };
}

describe('MAL-1: Lossless multi-list place merge', () => {
  it('preserves enriched metadata, votes, booking verification, and custom role when re-merging', () => {
    const existing = makePlace({
      id: 'existing-1',
      rating: 4.8,
      userRatingsTotal: 2100,
      priceLevel: 2,
      openingPeriods: [{ openDay: 1, openMinutes: 720, closeDay: 1, closeMinutes: 1380 }],
      openingHoursText: ['Monday: 12:00 – 23:00'],
      isEnriched: true,
      enrichedAt: '2026-01-10T10:00:00Z',
      votes: { 'm-1': 'yes' },
      role: 'food',
      bookingVerification: {
        status: 'recommended',
        reason: 'Google Places indicates reservations',
        source: 'places_api',
        verifiedAt: '2026-01-10T10:00:00Z',
      },
    });

    const list1 = makeList('list-1', 'Preferiti');
    const list2 = makeList('list-2', 'Want to go');

    const merged = mergeMultiListPlaces(
      [
        {
          list: list2,
          items: [
            {
              title: 'Example Corner Bistro',
              address: '20 Example Avenue, Example City',
              lat: 48.852,
              lng: 2.352,
            },
          ],
        },
      ],
      [existing]
    );

    expect(merged).toHaveLength(1);
    const result = merged[0];
    expect(result.rating).toBe(4.8);
    expect(result.userRatingsTotal).toBe(2100);
    expect(result.priceLevel).toBe(2);
    expect(result.openingPeriods).toEqual(existing.openingPeriods);
    expect(result.isEnriched).toBe(true);
    expect(result.votes).toEqual({ 'm-1': 'yes' });
    expect(result.bookingVerification?.status).toBe('recommended');
    expect(result.listIds).toContain('list-2');
    expect(result.listNames).toContain('Want to go');
    expect(list1.id).toBe('list-1');
  });
});

describe('ERR-2: Deterministic FNV-1a IDs for coordinate-less CSV places', () => {
  it('assigns distinct deterministic IDs to coordinate-less places without colliding', () => {
    const csvList = makeList('takeout-csv', 'Da visitare', 'takeout_json');

    const batch = [
      {
        list: csvList,
        items: [
          {
            title: 'Caffè Florian',
            address: '',
            lat: 0,
            lng: 0,
            needsGeocoding: true,
            googleMapsUrl: 'https://www.google.com/maps/place/Caffe+Florian',
          },
          {
            title: 'Osteria alle Testiere',
            address: '',
            lat: 0,
            lng: 0,
            needsGeocoding: true,
            googleMapsUrl: 'https://www.google.com/maps/place/Osteria+alle+Testiere',
          },
        ],
      },
    ];

    const run1 = mergeMultiListPlaces(batch);
    const run2 = mergeMultiListPlaces(batch);

    expect(run1).toHaveLength(2);
    expect(run1[0].id).not.toBe(run1[1].id);
    expect(run1.map((p) => p.id)).toEqual(run2.map((p) => p.id));
  });
});

describe('MAL-5: Canonical vote status resolution', () => {
  it('resolves must_see, skip, and neutral consistently across members', () => {
    const m1 = makeMember({ id: 'm-1' });
    const m2 = makeMember({ id: 'm-2', name: 'Elena', role: 'Traveler' });

    expect(getPlaceVoteStatus(makePlace({ votes: { 'm-1': 'yes' } }), [m1, m2])).toBe('must_see');
    expect(
      getPlaceVoteStatus(makePlace({ votes: { 'm-1': 'yes', 'm-2': 'no' } }), [m1, m2])
    ).toBe('skip');
    expect(getPlaceVoteStatus(makePlace({ votes: {} }), [m1, m2])).toBe('neutral');
  });
});

describe('MAL-6: Workspace backup v3 round-trip and v2 backwards compatibility', () => {
  it('serializes and restores savedTrips, savedDays, savedGroups, and bookingCache in v3', () => {
    const place = makePlace();
    const member = makeMember();
    const list = makeList('list-1', 'Preferiti');
    const config: TripConfig = {
      title: 'Viaggio a Parigi',
      destination: 'Parigi',
      destinationCenter: { lat: 48.8566, lng: 2.3522 },
      daysCount: 3,
      startDate: '2026-06-10',
      endDate: '2026-06-12',
      startTime: '09:00',
      endTime: '21:00',
      includeLunchWindow: true,
      includeDinnerWindow: true,
      groupPace: 'moderate',
      travelMode: 'HYBRID',
      discoveryMode: 'balanced',
    };

    const backupJson = buildWorkspaceBackup({
      lists: [list],
      places: [place],
      members: [member],
      tripConfig: config,
      itineraries: [],
      savedTrips: [
        {
          id: 'trip-1',
          name: 'Parigi 3g',
          savedAt: '2026-06-01T00:00:00Z',
          destination: 'Parigi',
          startDate: '2026-06-10',
          endDate: '2026-06-12',
          daysCount: 3,
          tripConfig: config,
          itineraries: [],
        },
      ],
      savedDays: [],
      savedGroups: [
        {
          id: 'grp-1',
          name: 'Amici',
          savedAt: '2026-06-01T00:00:00Z',
          members: [member],
        },
      ],
      bookingCache: {
        'bistrot::48.85': {
          status: 'recommended',
          reason: 'Verified',
          source: 'places_api',
          verifiedAt: '2026-06-01T00:00:00Z',
        },
      },
    });

    const parsed = parseWorkspaceBackup(backupJson);
    expect(parsed.version).toBe(3);
    expect(parsed.savedTrips).toHaveLength(1);
    expect(parsed.savedGroups).toHaveLength(1);
    expect(parsed.bookingCache?.['bistrot::48.85']?.status).toBe('recommended');
  });

  it('parses legacy v2 backups cleanly without crashing on missing v3 fields', () => {
    const legacyV2 = JSON.stringify({
      version: 2,
      exportedAt: '2025-11-01T00:00:00Z',
      lists: [makeList('list-1', 'Preferiti')],
      places: [makePlace()],
      members: [makeMember()],
      tripConfig: undefined,
      itineraries: [],
    });

    const parsed = parseWorkspaceBackup(legacyV2);
    expect(parsed.version).toBe(2);
    expect(parsed.places).toHaveLength(1);
    expect(parsed.savedTrips).toBeUndefined();
    expect(parsed.savedDays).toBeUndefined();
    expect(parsed.savedGroups).toBeUndefined();
    expect(parsed.bookingCache).toBeUndefined();
  });
});

describe('ERR-1 & ERR-4: Overnight hours, midnight rollover, and RFC 5545 ICS formatting', () => {
  it('computes overnight spillover intervals and evaluates post-midnight visits as open', () => {
    // Open Friday (5) 22:00 (1320) -> Saturday (6) 02:00 (120)
    const lateBar = makePlace({
      id: 'bar-1',
      title: 'Harry’s New York Bar',
      isEnriched: true,
      openingPeriods: [{ openDay: 5, openMinutes: 1320, closeDay: 6, closeMinutes: 120 }],
    });

    const fridayIntervals = getDayOpenIntervals(lateBar, 5);
    const saturdayIntervals = getDayOpenIntervals(lateBar, 6);

    expect(fridayIntervals).toEqual([[1320, 1560]]);
    expect(saturdayIntervals).toEqual([[0, 120]]);

    // Unwrapped arrival at 25:00 (1500m) on Friday evening is open
    expect(evaluatePlaceOpening(lateBar, 5, 1500, 45).status).toBe('open');
    // Saturday 01:00 (60m) is also open thanks to spillover from Friday
    expect(evaluatePlaceOpening(lateBar, 6, 60, 45).status).toBe('open');
  });

  it('escapes RFC 5545 special chars and folds UTF-8 lines to <= 75 octets', () => {
    expect(escapeIcsText('Caffè; Milano, Italia\\Nord\nNote')).toBe(
      'Caffè\\; Milano\\, Italia\\\\Nord\\nNote'
    );

    const longLine =
      'DESCRIPTION:' +
      'Àèìòù café — itinerario panoramico con tapas, musei e viste meravigliose! '.repeat(4);
    const folded = foldIcsLine(longLine);
    const encoder = new TextEncoder();
    const parts = folded.split('\r\n');
    expect(parts.length).toBeGreaterThan(1);
    for (let i = 0; i < parts.length; i++) {
      expect(encoder.encode(parts[i]).length).toBeLessThanOrEqual(75);
      if (i > 0) {
        expect(parts[i].startsWith(' ')).toBe(true);
      }
    }
  });

  it('rolls DTSTART/DTEND cleanly to the next calendar date when crossing midnight', () => {
    expect(resolveMonotonicMinutes('00:30', 1410)).toBe(1470);
    expect(shiftIsoDateDays('2026-06-15', 1)).toBe('2026-06-16');

    const day: DayItinerary = {
      dayNumber: 1,
      date: 'lun 15 giu',
      dateIso: '2026-06-15',
      weekday: 1,
      color: '#2563EB',
      title: 'Serata a Parigi',
      totalDistanceMeters: 500,
      totalDurationMinutes: 90,
      startTime: '23:00',
      endTime: '02:00',
      stops: [
        {
          stopIndex: 0,
          placeId: 'bar-1',
          place: makePlace({ title: 'Jazz Club; Le Caveau, Paris' }),
          arrivalTime: '23:30',
          departureTime: '01:00',
          durationMinutes: 90,
        },
      ],
    };

    const ics = generateICSFile([day], 'Viaggio Parigi', 'it');
    expect(ics).toContain('DTSTART:20260615T233000');
    expect(ics).toContain('DTEND:20260616T010000');
    expect(ics).toContain('@googlemapstripsplanner.app');
    expect(ics).toContain('Jazz Club\\; Le Caveau\\, Paris');
  });
});

describe('ARC-2: Unified open public place booking rules', () => {
  it('treats cemeteries and parks as open public spaces, but not ticketed museums', () => {
    expect(
      isInherentlyOpenPublicPlace({
        title: 'Cimetière du Père-Lachaise',
        category: 'Sightseeing',
        primaryPlaceType: 'cemetery',
      })
    ).toBe(true);

    expect(
      isInherentlyOpenPublicPlace({
        title: 'Jardin du Luxembourg',
        category: 'Nature & Outdoors',
        primaryPlaceType: 'park',
      })
    ).toBe(true);

    expect(
      isInherentlyOpenPublicPlace({
        title: 'Musée du Louvre',
        category: 'Culture & Museum',
        primaryPlaceType: 'museum',
      })
    ).toBe(false);
  });
});

describe('PRF-3: Hoisted GroupDerivedProfile equivalence in computeGroupScore', () => {
  it('produces identical scores with and without precomputedProfile', () => {
    const members = [
      makeMember({ id: 'm-1', budget: '$$', dietary: ['Vegetarian'] }),
      makeMember({ id: 'm-2', name: 'Luca', role: 'Traveler', budget: '$$$' }),
    ];
    const place = makePlace({
      rating: 4.7,
      userRatingsTotal: 850,
      priceLevel: 2,
      servesVegetarianFood: true,
      listIds: ['list-1', 'list-2'],
      listNames: ['Preferiti', 'Want to go'],
      votes: { 'm-1': 'yes' },
    });

    const profile = deriveGroupProfile(members);
    const uncached = computeGroupScore(place, members, 'balanced');
    const cached = computeGroupScore(place, members, 'balanced', profile);
    expect(cached).toBe(uncached);
  });
});

describe('PRF-4: Bounded LRU session leg route cache', () => {
  beforeEach(() => {
    clearSessionLegCache();
  });

  it('caps cache size at MAX_SESSION_LEG_CACHE and preserves recently accessed entries', () => {
    const makeLeg = (key: string): ComputedLegRoute => ({
      cacheKey: key,
      dayNumber: 1,
      fromStopIndex: 0,
      toStopIndex: 1,
      distanceMeters: 420,
      durationMinutes: 6,
      usedFallback: false,
      hasWalking: true,
      segments: [],
    });

    for (let i = 0; i < MAX_SESSION_LEG_CACHE; i++) {
      setCachedLegRoute(`leg-${i}`, makeLeg(`leg-${i}`));
    }
    expect(getSessionLegCacheSize()).toBe(MAX_SESSION_LEG_CACHE);

    // Touch leg-0 to promote it to MRU so leg-1 becomes LRU
    expect(getCachedLegRoute('leg-0')).toBeDefined();

    // Inserting one more evicts leg-1, keeping leg-0
    setCachedLegRoute('leg-overflow', makeLeg('leg-overflow'));
    expect(getSessionLegCacheSize()).toBe(MAX_SESSION_LEG_CACHE);
    expect(getCachedLegRoute('leg-0')).toBeDefined();
    expect(getCachedLegRoute('leg-1')).toBeUndefined();
    expect(getCachedLegRoute('leg-overflow')).toBeDefined();
  });
});

describe('INC-1: Structured error code localization', () => {
  it('localizes CodedAppError and fallback codes accurately in both Italian and English', () => {
    const coded = new CodedAppError('MAPS_LIST_TIMEOUT', 'Timeout');
    expect(localizeUnknownError(coded, 'it', 'SYNC_FAILED')).toMatch(/Timeout/i);
    expect(localizeUnknownError(coded, 'en', 'SYNC_FAILED')).toMatch(/Timed out/i);

    expect(localizeUnknownError(null, 'it', 'INVALID_BACKUP_FORMAT')).toContain('non valido');
    expect(localizeUnknownError(null, 'en', 'INVALID_BACKUP_FORMAT')).toContain('Invalid JSON');
  });
});
