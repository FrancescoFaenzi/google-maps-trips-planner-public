import { describe, expect, it } from 'vitest';
import {
  classifyPlaceFromContext,
  isLodgingListLabel,
  reconcileLodgingListMetadata,
  reconcileLodgingListRoles,
} from '../utils/mapsListClassifier';
import {
  isPlaceMatchingAnchor,
  resolveEffectiveAnchors,
  savedPlaceToAnchorLocation,
} from '../utils/anchors';
import { applyAnchorLocationPatch, createInitialTripConfig } from '../utils/tripConfigHelpers';
import { buildEligiblePools } from '../utils/optimizer/dwellAndScoring';
import { GroupMember, MapListSource, SavedPlace } from '../types/trip';
import { computeToolbarClearedFocusCenter } from '../components/map/MapControllers';

function makeList(overrides: Partial<MapListSource>): MapListSource {
  return {
    id: 'list-stays',
    label: 'Hotels',
    sourceType: 'shared_url',
    listType: 'custom',
    defaultRole: 'attraction',
    defaultCategory: 'Sightseeing',
    defaultIcon: 'bookmark',
    color: '#0891B2',
    enabled: true,
    isDefault: false,
    itemCount: 1,
    syncStatus: 'synced',
    ...overrides,
  };
}

function makePlace(overrides: Partial<SavedPlace>): SavedPlace {
  return {
    id: 'place-sample-stay',
    title: '100 Temple Avenue',
    address: '100 Temple Avenue, Example City',
    lat: 48.85,
    lng: 2.35,
    category: 'Sightseeing',
    role: 'attraction',
    customIcon: 'flag',
    listType: 'custom',
    listIds: ['list-stays'],
    listNames: ['Hotels'],
    tags: ['Hotels', 'Monumento'],
    votes: {},
    ...overrides,
  };
}

describe('Hotel / Lodging list classification and migration', () => {
  it('recognizes IT/EN lodging list labels without false positives', () => {
    expect(isLodgingListLabel('Hotels')).toBe(true);
    expect(isLodgingListLabel('Alloggi Vacanza')).toBe(true);
    expect(isLodgingListLabel('Airbnb & B&B')).toBe(true);
    expect(isLodgingListLabel('Accommodation')).toBe(true);
    expect(isLodgingListLabel('Dining')).toBe(false);
    expect(isLodgingListLabel('General Favorites')).toBe(false);
    expect(isLodgingListLabel('Want to go')).toBe(false);
  });

  it('classifies street-address lodging containing a monument keyword inside a lodging list as lodging/hotel (not Monument)', () => {
    const hotelList = makeList({ label: 'Hotels' });
    const classified = classifyPlaceFromContext(
      {
        title: '100 Temple Avenue',
        address: '100 Temple Avenue, Example City',
        lat: 48.85,
        lng: 2.35,
      },
      hotelList
    );

    expect(classified.role).toBe('lodging');
    expect(classified.customIcon).toBe('hotel');
    expect(classified.category).toBe('Other');
    expect(classified.tags).toContain('Alloggio');
  });

  it('migrates already-imported lodging list places while respecting userRoleOverride and specialized food lists', () => {
    const hotelList = makeList({ id: 'list-stays', label: 'Hotels' });
    const foodList = makeList({
      id: 'list-dining',
      label: 'Restaurants',
      defaultRole: 'food',
      defaultCategory: 'Food & Drink',
      defaultIcon: 'meat',
    });

    const { lists: nextLists, changed } = reconcileLodgingListMetadata([hotelList, foodList]);
    expect(changed).toBe(true);
    expect(nextLists[0].defaultRole).toBe('lodging');
    expect(nextLists[0].defaultIcon).toBe('hotel');

    const addressHotel = makePlace({ id: 'p-1', title: '100 Temple Avenue' });
    const userOverridden = makePlace({
      id: 'p-2',
      title: 'Historic Palace',
      userRoleOverride: true,
    });
    const hotelRestaurant = makePlace({
      id: 'p-3',
      title: 'Grand Hotel Brasserie',
      role: 'food',
      category: 'Food & Drink',
      customIcon: 'meat',
      listIds: ['list-stays', 'list-dining'],
      listNames: ['Hotels', 'Restaurants'],
    });

    const { places, changedPlaces } = reconcileLodgingListRoles(
      [addressHotel, userOverridden, hotelRestaurant],
      nextLists
    );

    expect(changedPlaces.map((p) => p.id)).toEqual(['p-1']);
    expect(places[0].role).toBe('lodging');
    expect(places[0].customIcon).toBe('hotel');
    expect(places[0].tags).not.toContain('Monumento');
    expect(places[0].tags).toContain('Alloggio');
    // Respects explicit user override
    expect(places[1].role).toBe('attraction');
    // Does not hijack a restaurant that is also in a food list
    expect(places[2].role).toBe('food');
  });
});

describe('Global Stay Base selection from Lists & Map', () => {
  it('inherits global base on standard days while preserving per-day anchor overrides', () => {
    const place = makePlace({
      id: 'p-stay-base',
      title: '100 Temple Avenue',
      role: 'lodging',
      customIcon: 'hotel',
    });
    const anchorLoc = savedPlaceToAnchorLocation(place);
    const globalAnchors = applyAnchorLocationPatch(undefined, 'base', anchorLoc);

    const day1CustomBase = {
      label: 'Central Train Station',
      address: '1 Station Square, Example City',
      lat: 48.8443,
      lng: 2.3744,
      source: 'places' as const,
    };
    const day1Override = applyAnchorLocationPatch(undefined, 'base', day1CustomBase);

    const resolvedDay1 = resolveEffectiveAnchors(globalAnchors, day1Override);
    const resolvedDay2 = resolveEffectiveAnchors(globalAnchors, undefined);

    expect(resolvedDay1.baseLocation?.label).toBe('Central Train Station');
    expect(resolvedDay1.hasDayAnchorOverride).toBe(true);
    expect(resolvedDay2.baseLocation?.label).toBe('100 Temple Avenue');
    expect(resolvedDay2.startEnabled).toBe(true);
    expect(resolvedDay2.endEnabled).toBe(true);
    expect(isPlaceMatchingAnchor(place, resolvedDay2.baseLocation)).toBe(true);
    expect(isPlaceMatchingAnchor(place, resolvedDay1.baseLocation)).toBe(false);
  });

  it('excludes a place selected as global Stay Base from sightseeing candidate pools even if its role is attraction', () => {
    const baseAttraction = makePlace({
      id: 'p-base-attr',
      title: '100 Temple Avenue',
      role: 'attraction',
      category: 'Sightseeing',
      listIds: ['list-want'],
      listNames: ['Want to go'],
    });
    const museum = makePlace({
      id: 'p-museum',
      title: 'City Art Museum',
      role: 'attraction',
      category: 'Culture & Museum',
      lat: 48.8606,
      lng: 2.3376,
      listIds: ['list-want'],
      listNames: ['Want to go'],
    });

    const baseConfig = createInitialTripConfig();
    const configWithBase = {
      ...baseConfig,
      enabledListIds: ['list-want'],
      dailyAnchors: applyAnchorLocationPatch(
        undefined,
        'base',
        savedPlaceToAnchorLocation(baseAttraction)
      ),
    };
    const members: GroupMember[] = [
      {
        id: 'm1',
        name: 'Tester',
        avatarColor: '#2563EB',
        role: 'Leader',
        pace: 'moderate',
        budget: '$$',
        dietary: [],
        interests: ['Culture & Museum', 'Sightseeing'],
        mustSeePlaceIds: [],
      },
    ];

    const pools = buildEligiblePools([baseAttraction, museum], configWithBase, members);
    const allPooledIds = [
      ...pools.museumPool,
      ...pools.monumentPool,
      ...pools.restaurantPool,
      ...pools.cafePool,
      ...pools.barPool,
      ...pools.shopPool,
      ...pools.naturePool,
    ].map((p) => p.id);

    expect(allPooledIds).not.toContain('p-base-attr');
    expect(allPooledIds).toContain('p-museum');
  });
});

describe('False-positive lodging guard and map focus centering', () => {
  it('never classifies food/shop items matching lodging keywords (e.g. a bakery containing "Relais") as lodging', () => {
    const diningList = makeList({
      id: 'list-gastronomy',
      label: 'Gastronomy',
      defaultRole: 'food',
      defaultCategory: 'Food & Drink',
      defaultIcon: 'burger',
    });
    const breakfastList = makeList({
      id: 'list-breakfast',
      label: 'Breakfast & Cafe',
      defaultRole: 'food',
      defaultCategory: 'Cafe & Bakery',
      defaultIcon: 'croissant',
    });
    const shopsList = makeList({
      id: 'list-shopping',
      label: 'Shopping',
      defaultRole: 'attraction',
      defaultCategory: 'Shopping & Nightlife',
      defaultIcon: 'bag',
    });

    const bakery = classifyPlaceFromContext(
      {
        title: 'Sample Bakery Relais',
        address: '15 Example Street, Example City',
        lat: 48.855,
        lng: 2.355,
      },
      diningList
    );
    expect(bakery.role).toBe('food');
    expect(bakery.category).toBe('Cafe & Bakery');
    expect(bakery.tags).not.toContain('Alloggio');

    const pastry = classifyPlaceFromContext(
      {
        title: 'Relais Bakery Corner',
        address: 'Example City',
        lat: 48.86,
        lng: 2.35,
      },
      breakfastList
    );
    expect(pastry.role).toBe('food');

    const shop = classifyPlaceFromContext(
      {
        title: 'Locanda Craft Shop',
        address: 'Example City',
        lat: 45.46,
        lng: 9.19,
      },
      shopsList
    );
    expect(shop.role).toBe('attraction');
  });

  it('reverts already-imported false lodging entries in food lists while keeping real lodging items and user overrides intact', () => {
    const hotelList = makeList({
      id: 'list-stays',
      label: 'Hotels',
      defaultRole: 'lodging',
      defaultCategory: 'Other',
      defaultIcon: 'hotel',
    });
    const diningList = makeList({
      id: 'list-gastronomy',
      label: 'Gastronomy',
      defaultRole: 'food',
      defaultCategory: 'Food & Drink',
      defaultIcon: 'burger',
    });

    const falseLodging = makePlace({
      id: 'p-bakery',
      title: 'Sample Bakery Relais',
      address: '15 Example Street, Example City',
      role: 'lodging',
      category: 'Other',
      customIcon: 'hotel',
      listIds: ['list-gastronomy'],
      listNames: ['Gastronomy'],
      tags: ['Gastronomy', 'Alloggio'],
    });
    const manualLodgingOverride = makePlace({
      id: 'p-manual',
      title: 'Sample Relais Manual',
      role: 'lodging',
      category: 'Other',
      customIcon: 'hotel',
      listIds: ['list-gastronomy'],
      listNames: ['Gastronomy'],
      tags: ['Gastronomy', 'Alloggio'],
      userRoleOverride: true,
    });
    const realHotel = makePlace({
      id: 'p-hotel',
      title: '100 Temple Avenue',
      role: 'lodging',
      category: 'Other',
      customIcon: 'hotel',
      listIds: ['list-stays'],
      listNames: ['Hotels'],
      tags: ['Hotels', 'Alloggio'],
    });

    const { places, changedPlaces } = reconcileLodgingListRoles(
      [falseLodging, manualLodgingOverride, realHotel],
      [hotelList, diningList]
    );

    expect(changedPlaces.map((p) => p.id)).toEqual(['p-bakery']);
    expect(places[0].role).toBe('food');
    expect(places[0].category).toBe('Cafe & Bakery');
    expect(places[0].tags).not.toContain('Alloggio');
    expect(places[1].role).toBe('lodging');
    expect(places[2].role).toBe('lodging');
  });

  it('shifts focused camera center slightly north so pin and InfoWindow clear the floating top toolbar', () => {
    const target = { lat: 48.85, lng: 2.35 };
    const shifted = computeToolbarClearedFocusCenter(target.lat, target.lng, 16);
    expect(shifted.lng).toBe(target.lng);
    expect(shifted.lat).toBeGreaterThan(target.lat);
    expect(shifted.lat - target.lat).toBeGreaterThan(0.0004);
    expect(shifted.lat - target.lat).toBeLessThan(0.002);
  });
});
