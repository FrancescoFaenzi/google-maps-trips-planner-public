import { describe, it, expect } from 'vitest';
import {
  DayItinerary,
  GroupMember,
  MapListSource,
  SavedPlace,
  TripConfig,
} from '../types/trip';
import {
  pruneOrphanedItineraryStops,
  reconcileCatalogWithBatches,
  removeListFromCatalog,
} from '../utils/catalogReconciliation';
import { hydrateItinerariesStable } from '../utils/itineraryHydration';
import { computeSafeTransitDepartureDate } from '../utils/mapRoutes';
import { extractGooglePlaceMetadata } from '../utils/placesEnrichment';
import { localizeBookingReason } from '../i18n/LanguageContext';
import { optimizeGroupTrip, DEFAULT_DAILY_PACE_CONFIG } from '../utils/tripOptimizer';

function makePlace(overrides: Partial<SavedPlace> & { id: string; title: string }): SavedPlace {
  return {
    address: 'Paris, France',
    lat: 48.8566,
    lng: 2.3522,
    category: 'Culture & Museum',
    role: 'attraction',
    listIds: ['list-a'],
    listNames: ['List A'],
    listType: 'custom',
    votes: {},
    ...overrides,
  };
}

function makeList(overrides: Partial<MapListSource> & { id: string; label: string }): MapListSource {
  return {
    sourceType: 'shared_url',
    listType: 'custom',
    defaultRole: 'attraction',
    defaultCategory: 'Culture & Museum',
    defaultIcon: 'bookmark',
    color: '#2563EB',
    enabled: true,
    itemCount: 1,
    ...overrides,
  };
}

describe('NEW-MAL-1/2/4/5: Scoped catalog reconciliation & list removal', () => {
  it('NEW-MAL-1: adding a new URL list preserves all pre-existing lists and places', () => {
    const existingPlace = makePlace({
      id: 'p-louvre',
      title: 'Louvre Museum',
      lat: 48.8606,
      lng: 2.3376,
      listIds: ['takeout-fav'],
      listNames: ['Luoghi preferiti'],
      votes: { m1: 'yes' },
      isEnriched: true,
    });

    const newUrlList = makeList({
      id: 'url-bistro',
      label: 'Bistrot Parigi',
      sourceType: 'shared_url',
    });

    const reconciled = reconcileCatalogWithBatches({
      existingPlaces: [existingPlace],
      batches: [
        {
          list: newUrlList,
          items: [
            {
              title: 'Le Comptoir',
              address: 'Paris',
              lat: 48.852,
              lng: 2.3388,
            },
          ],
        },
      ],
      replacedListIds: new Set(['url-bistro']),
    });

    expect(reconciled.length).toBe(2);
    const preserved = reconciled.find((p) => p.title === 'Louvre Museum');
    expect(preserved).toBeDefined();
    expect(preserved?.votes).toEqual({ m1: 'yes' });
    expect(preserved?.listIds).toEqual(['takeout-fav']);
    expect(reconciled.some((p) => p.title === 'Le Comptoir')).toBe(true);
  });

  it('NEW-MAL-2: partial sync failure retains failed list places and preserves dual membership across Takeout + URL', () => {
    const urlOk = makeList({ id: 'url-ok', label: 'URL OK', sourceType: 'shared_url' });

    const sharedPlace = makePlace({
      id: 'p-shared',
      title: 'Musée d’Orsay',
      lat: 48.86,
      lng: 2.3266,
      listIds: ['takeout-1', 'url-ok'],
      listNames: ['Takeout', 'URL OK'],
      listType: 'favorite',
    });
    const failedOnlyPlace = makePlace({
      id: 'p-failed-only',
      title: 'Café de Flore',
      lat: 48.854,
      lng: 2.3325,
      listIds: ['url-failed'],
      listNames: ['URL Failed'],
    });

    // Only url-ok succeeded and is replaced (empty batch removes it from url-ok, NOT from takeout-1)
    const reconciled = reconcileCatalogWithBatches({
      existingPlaces: [sharedPlace, failedOnlyPlace],
      batches: [
        {
          list: { ...urlOk, itemCount: 0 },
          items: [],
        },
      ],
      replacedListIds: new Set(['url-ok']),
    });

    // Failed list's place is untouched
    expect(reconciled.some((p) => p.id === 'p-failed-only')).toBe(true);
    // Shared place remains because it still belongs to takeout-1
    const remainingShared = reconciled.find((p) => p.id === 'p-shared');
    expect(remainingShared).toBeDefined();
    expect(remainingShared?.listIds).toEqual(['takeout-1']);
  });

  it('NEW-MAL-4: Takeout re-import preserves user votes, booking verification, and surviving shared URL lists', () => {
    const enrichedPlace = makePlace({
      id: 'p-1',
      title: 'Sainte-Chapelle',
      lat: 48.8554,
      lng: 2.345,
      listIds: ['takeout-old'],
      listNames: ['Preferiti'],
      votes: { m1: 'yes' },
      role: 'attraction',
      userRoleOverride: true,
      isEnriched: true,
      bookingVerification: {
        status: 'mandatory',
        reason: 'Impostato manualmente: prenotazione obbligatoria.',
        source: 'manual',
        verifiedAt: '2026-06-01T10:00:00.000Z',
      },
    });
    const urlOnlyPlace = makePlace({
      id: 'p-2',
      title: 'Example Corner Bistro',
      lat: 48.852,
      lng: 2.352,
      listIds: ['url-1'],
      listNames: ['Restaurants'],
    });

    const reconciled = reconcileCatalogWithBatches({
      existingPlaces: [enrichedPlace, urlOnlyPlace],
      batches: [
        {
          list: makeList({
            id: 'takeout-old',
            label: 'Preferiti',
            sourceType: 'takeout_json',
            listType: 'favorite',
          }),
          items: [
            {
              title: 'Sainte-Chapelle',
              address: 'Paris',
              lat: 48.8554,
              lng: 2.345,
            },
          ],
        },
      ],
      replacedListIds: new Set(['takeout-old']),
    });

    const sc = reconciled.find((p) => p.title === 'Sainte-Chapelle');
    expect(sc?.votes).toEqual({ m1: 'yes' });
    expect(sc?.bookingVerification?.status).toBe('mandatory');
    expect(sc?.userRoleOverride).toBe(true);
    expect(reconciled.some((p) => p.title === 'Example Corner Bistro')).toBe(true);
  });

  it('NEW-MAL-5: removing a list drops exclusive places, retains multi-list places, and prunes orphaned itinerary stops', () => {
    const pExclusive = makePlace({
      id: 'p-ex',
      title: 'Exclusive Spot',
      listIds: ['list-drop'],
      listNames: ['Drop Me'],
    });
    const pShared = makePlace({
      id: 'p-sh',
      title: 'Shared Spot',
      listIds: ['list-drop', 'list-keep'],
      listNames: ['Drop Me', 'Keep Me'],
    });

    const remainingPlaces = removeListFromCatalog([pExclusive, pShared], 'list-drop');
    expect(remainingPlaces).toHaveLength(1);
    expect(remainingPlaces[0].id).toBe('p-sh');
    expect(remainingPlaces[0].listIds).toEqual(['list-keep']);

    const validPlaceIds = new Set(remainingPlaces.map((p) => p.id));

    const fakeDay: DayItinerary = {
      dayNumber: 1,
      date: 'Lun 12 Ott',
      dateIso: '2026-10-12',
      weekday: 1,
      title: 'Giorno 1',
      color: '#2563EB',
      startTime: '09:00',
      endTime: '19:00',
      totalDistanceMeters: 1000,
      totalDurationMinutes: 120,
      stops: [
        {
          stopIndex: 1,
          placeId: 'anchor-start',
          place: makePlace({ id: 'anchor-start', title: 'Hotel' }),
          arrivalTime: '09:00',
          departureTime: '09:00',
          durationMinutes: 0,
          anchorKind: 'morning_start',
        },
        {
          stopIndex: 2,
          placeId: 'p-ex',
          place: pExclusive,
          arrivalTime: '09:20',
          departureTime: '10:20',
          durationMinutes: 60,
        },
        {
          stopIndex: 3,
          placeId: 'p-sh',
          place: pShared,
          arrivalTime: '10:40',
          departureTime: '11:40',
          durationMinutes: 60,
        },
      ],
    };

    const { itineraries: pruned, removedCount } = pruneOrphanedItineraryStops(
      [fakeDay],
      validPlaceIds
    );
    expect(removedCount).toBe(1);
    expect(pruned[0].stops.map((s) => s.placeId)).toEqual(['anchor-start', 'p-sh']);
    expect(pruned[0].stops.map((s) => s.stopIndex)).toEqual([1, 2]);
  });
});

describe('NEW-ERR-1: Midnight 00:xx transit departure calculation', () => {
  it('preserves hour 00 for 00:00 and 00:20 instead of falling back to 10:xx', () => {
    const d1 = computeSafeTransitDepartureDate('2099-07-15', '00:20');
    expect(d1.getHours()).toBe(0);
    expect(d1.getMinutes()).toBe(20);

    const d2 = computeSafeTransitDepartureDate('2099-07-15', '00:00');
    expect(d2.getHours()).toBe(0);
    expect(d2.getMinutes()).toBe(0);

    const d3 = computeSafeTransitDepartureDate('2099-07-15', '23:45');
    expect(d3.getHours()).toBe(23);
    expect(d3.getMinutes()).toBe(45);
  });
});

describe('NEW-PRF-1: Reference-stable itinerary hydration', () => {
  it('keeps exact === identity when an unrelated place changes and updates only affected stops', () => {
    const p1 = makePlace({ id: 'p-1', title: 'Stop 1', votes: {} });
    const p2 = makePlace({ id: 'p-2', title: 'Unrelated Place', votes: {} });
    const day: DayItinerary = {
      dayNumber: 1,
      date: 'Lun 12 Ott',
      dateIso: '2026-10-12',
      weekday: 1,
      title: 'Giorno 1',
      color: '#2563EB',
      startTime: '09:00',
      endTime: '19:00',
      totalDistanceMeters: 0,
      totalDurationMinutes: 60,
      stops: [
        {
          stopIndex: 1,
          placeId: 'p-1',
          place: p1,
          arrivalTime: '09:00',
          departureTime: '10:00',
          durationMinutes: 60,
        },
      ],
    };

    const map1 = new Map<string, SavedPlace>([
      ['p-1', p1],
      ['p-2', p2],
    ]);
    const hydrated1 = hydrateItinerariesStable([day], map1, null);

    // Mutate only unrelated p-2
    const map2 = new Map<string, SavedPlace>([
      ['p-1', p1],
      ['p-2', { ...p2, votes: { m1: 'yes' } }],
    ]);
    const hydrated2 = hydrateItinerariesStable([day], map2, hydrated1);
    expect(hydrated2).toBe(hydrated1);
    expect(hydrated2[0]).toBe(hydrated1[0]);
    expect(hydrated2[0].stops[0]).toBe(hydrated1[0].stops[0]);

    // Now mutate p-1 (which IS in the itinerary)
    const map3 = new Map<string, SavedPlace>([
      ['p-1', { ...p1, votes: { m1: 'yes' } }],
      ['p-2', p2],
    ]);
    const hydrated3 = hydrateItinerariesStable([day], map3, hydrated2);
    expect(hydrated3).not.toBe(hydrated2);
    expect(hydrated3[0].stops[0].place.votes).toEqual({ m1: 'yes' });
  });
});

describe('NEW-ARC-2: Unified Google Places metadata mapper', () => {
  it('extracts normalized metadata consistently from Google Places objects', () => {
    const meta = extractGooglePlaceMetadata({
      id: 'ChIJ_test',
      rating: 4.7,
      userRatingCount: 1520,
      priceLevel: 'PRICE_LEVEL_MODERATE',
      websiteURI: 'https://example.com',
      googleMapsURI: 'https://maps.google.com/?cid=123',
      isReservable: true,
      servesVegetarianFood: true,
      businessStatus: 'OPERATIONAL',
      primaryType: 'museum',
      types: ['museum', 'tourist_attraction'],
      regularOpeningHours: {
        weekdayDescriptions: ['Monday: 9:00 AM – 6:00 PM'],
        periods: [
          {
            open: { day: 1, hour: 9, minute: 0 },
            close: { day: 1, hour: 18, minute: 0 },
          },
        ],
      },
    });

    expect(meta.googlePlaceId).toBe('ChIJ_test');
    expect(meta.priceLevel).toBe(2);
    expect(meta.isReservable).toBe(true);
    expect(meta.servesVegetarianFood).toBe(true);
    expect(meta.openingPeriods).toHaveLength(1);
    expect(meta.openingPeriods?.[0]).toEqual({
      openDay: 1,
      openMinutes: 540,
      closeDay: 1,
      closeMinutes: 1080,
    });
  });
});

describe('NEW-INC-1: Full EN localization of deterministic booking reasons', () => {
  const allItalianReasons = [
    'Il sito ufficiale indica prenotazione obbligatoria o ingresso a fascia oraria.',
    'Il sito ufficiale segnala prenotazione anticipata obbligatoria.',
    'Il sito ufficiale indica accesso libero senza prenotazione.',
    'Biglietteria/prenotazione trovata sul sito ufficiale; consigliata in anticipo.',
    'Link di prenotazione tavolo rilevato sul sito ufficiale.',
    'Prenotazione o acquisto biglietti disponibile sul sito ufficiale.',
    'Sito non leggibile automaticamente o senza indicazioni esplicite: verifica dal link.',
    'Nessun dato certo su Google Places: verifica disponibilità dal link.',
    'Google Places segnala prenotazione tavolo attiva; consigliata.',
    'Google Places segnala prenotazione tavolo disponibile; consigliata.',
    'Prenotabile secondo Google Places; verifica fasce orarie dal sito.',
    'Google Places segnala possibilità di prenotazione anticipata.',
    'Google Places indica accesso diretto senza prenotazione.',
    'Google Places indica accesso libero senza prenotazione.',
    'Spazio pubblico aperto, nessuna prenotazione richiesta.',
    'Prenotazione non confermata da Google Places: avvia verifica sito ufficiale.',
    'Nessun dato certo su prenotazione: controlla dal link luogo.',
    'Impostato manualmente: prenotazione obbligatoria.',
    'Impostato manualmente: consigliato prenotare.',
    'Impostato manualmente: nessuna prenotazione necessaria.',
    'Impostato manualmente: da verificare.',
  ];

  it('translates every Italian booking reason to pure English in EN mode', () => {
    const italianMarkers =
      /\b(prenotazione|ufficiale|consigliata|consigliato|nessuna|verifica|tavolo|biglietti|spazio|impostato|controlla)\b/i;
    for (const reason of allItalianReasons) {
      const en = localizeBookingReason(reason, 'en');
      expect(en).not.toBe(reason);
      expect(italianMarkers.test(en)).toBe(false);
    }
  });

  it('preserves Italian reasons unchanged in IT mode', () => {
    for (const reason of allItalianReasons) {
      expect(localizeBookingReason(reason, 'it')).toBe(reason);
    }
  });
});

describe('NEW-ARC-3: Core optimizeGroupTrip invariants', () => {
  it('respects configured start/end time window bounds and includes must-see stops', () => {
    const members: GroupMember[] = [
      {
        id: 'm1',
        name: 'Alice',
        avatarColor: '#2563EB',
        role: 'Leader',
        pace: 'moderate',
        budget: '$$',
        dietary: [],
        interests: ['Culture & Museum', 'Food & Drink'],
        mustSeePlaceIds: ['p-must'],
      },
    ];
    const places: SavedPlace[] = [
      makePlace({
        id: 'p-must',
        title: 'Must See Museum',
        lat: 48.8606,
        lng: 2.3376,
        category: 'Culture & Museum',
        role: 'attraction',
        votes: { m1: 'yes' },
      }),
      makePlace({
        id: 'p-lunch',
        title: 'Bistrot Central',
        lat: 48.8595,
        lng: 2.34,
        category: 'Food & Drink',
        role: 'food',
        votes: { m1: 'yes' },
      }),
      makePlace({
        id: 'p-walk',
        title: 'Jardin des Tuileries',
        lat: 48.8635,
        lng: 2.3275,
        category: 'Nature & Outdoors',
        role: 'attraction',
        votes: { m1: 'yes' },
      }),
    ];
    const config: TripConfig = {
      title: 'Test Paris',
      destination: 'Parigi',
      destinationCenter: { lat: 48.86, lng: 2.337 },
      areaType: 'city',
      startDate: '2026-10-12',
      endDate: '2026-10-12',
      daysCount: 1,
      startTime: '09:30',
      endTime: '18:00',
      travelMode: 'HYBRID',
      allowedTransitOptions: ['walk', 'metro'],
      groupPace: 'moderate',
      dailyPaceConfig: DEFAULT_DAILY_PACE_CONFIG,
      includeBreakfastWindow: false,
      includeLunchWindow: true,
      includeDinnerWindow: false,
      discoveryMode: 'balanced',
      enabledListIds: ['list-a'],
      dayOverrides: {},
    };

    const days = optimizeGroupTrip(places, members, config);
    expect(days).toHaveLength(1);
    expect(days[0].startTime).toBe('09:30');
    expect(days[0].targetEndTime).toBe('18:00');
    expect(days[0].endTime <= '18:00').toBe(true);
    expect(days[0].stops.some((s) => s.placeId === 'p-must')).toBe(true);
  });
});
