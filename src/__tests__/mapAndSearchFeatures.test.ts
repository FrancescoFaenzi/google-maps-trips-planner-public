import { describe, expect, it } from 'vitest';
import {
  ROUTE_LEGEND_COLORS,
  RouteVisualSegment,
  attachSegmentScheduleTimes,
  getMapCompactModeLetter,
} from '../utils/mapRoutes';
import {
  computeMapAreaKey,
  filterMapSavedPlaces,
  findPlaceInItineraries,
  searchItineraryStops,
} from '../utils/mapAndItineraryHelpers';
import { DayItinerary, SavedPlace } from '../types/trip';

function makePlace(id: string, title: string, address = 'Paris, France'): SavedPlace {
  return {
    id,
    title,
    address,
    lat: 48.8566,
    lng: 2.3522,
    listIds: ['list-1'],
    listNames: ['Favoriti'],
    category: 'Sightseeing',
    role: 'attraction',
    votes: {},
  };
}

function makeDay(dayNumber: number, places: SavedPlace[]): DayItinerary {
  return {
    dayNumber,
    title: `Giorno ${dayNumber}`,
    date: `Gio ${dayNumber} Mag`,
    dateIso: `2026-05-0${dayNumber}`,
    weekday: dayNumber,
    color: dayNumber === 1 ? '#2563EB' : '#059669',
    startTime: '09:00',
    endTime: '18:00',
    totalDistanceMeters: 3000,
    totalDurationMinutes: 30,
    stops: places.map((place, i) => ({
      stopIndex: i + 1,
      placeId: place.id,
      place,
      arrivalTime: `${String(9 + i * 2).padStart(2, '0')}:00`,
      departureTime: `${String(10 + i * 2).padStart(2, '0')}:30`,
      durationMinutes: 90,
    })),
  };
}

describe('Map mode colors, compact codes, and leg schedule times', () => {
  it('assigns strongly distinct colors across all transport modes, especially metro vs bus vs train', () => {
    expect(ROUTE_LEGEND_COLORS.metro).not.toBe(ROUTE_LEGEND_COLORS.bus);
    expect(ROUTE_LEGEND_COLORS.metro).not.toBe(ROUTE_LEGEND_COLORS.train);
    expect(ROUTE_LEGEND_COLORS.metro).not.toBe(ROUTE_LEGEND_COLORS.tram);
    expect(ROUTE_LEGEND_COLORS.bus).not.toBe(ROUTE_LEGEND_COLORS.train);
    expect(ROUTE_LEGEND_COLORS.bus).not.toBe(ROUTE_LEGEND_COLORS.tram);
    expect(ROUTE_LEGEND_COLORS.walk).not.toBe(ROUTE_LEGEND_COLORS.metro);
    expect(ROUTE_LEGEND_COLORS.taxi).not.toBe(ROUTE_LEGEND_COLORS.car);
  });

  it('maps each non-walk mode to its compact icon-free single letter', () => {
    expect(getMapCompactModeLetter('metro')).toBe('M');
    expect(getMapCompactModeLetter('bus')).toBe('B');
    expect(getMapCompactModeLetter('train')).toBe('T');
    expect(getMapCompactModeLetter('tram')).toBe('T');
    expect(getMapCompactModeLetter('taxi')).toBe('X');
    expect(getMapCompactModeLetter('car')).toBe('A');
    expect(getMapCompactModeLetter('airplane')).toBe('V');
    expect(getMapCompactModeLetter('walk')).toBeNull();
  });

  it('attaches sequential departure and arrival times across multi-segment transit legs', () => {
    const baseSeg = (
      id: string,
      visualMode: RouteVisualSegment['visualMode'],
      durationMinutes: number
    ): RouteVisualSegment => ({
      id,
      dayNumber: 1,
      fromTitle: 'Louvre',
      toTitle: 'Orsay',
      visualMode,
      color: ROUTE_LEGEND_COLORS[visualMode],
      isDashed: visualMode === 'walk',
      isGeodesic: false,
      path: [
        { lat: 48.86, lng: 2.33 },
        { lat: 48.86, lng: 2.32 },
      ],
      midpoint: { lat: 48.86, lng: 2.325 },
      durationMinutes,
      distanceMeters: 800,
    });

    const timed = attachSegmentScheduleTimes(
      [baseSeg('s1', 'walk', 4), baseSeg('s2', 'metro', 12), baseSeg('s3', 'walk', 5)],
      '10:30',
      '10:51'
    );

    expect(timed[0].departureTime).toBe('10:30');
    expect(timed[0].arrivalTime).toBe('10:34');
    expect(timed[1].departureTime).toBe('10:34');
    expect(timed[1].arrivalTime).toBe('10:46');
    expect(timed[2].departureTime).toBe('10:46');
    expect(timed[2].arrivalTime).toBe('10:51');
  });
});

describe('Map Saved Places visibility toggles and camera area key', () => {
  const pDay1 = makePlace('p1', 'Louvre');
  const pDay2 = makePlace('p2', 'Montmartre');
  const pUnvisited = makePlace('p3', 'Canal Saint-Martin');
  const all = [pDay1, pDay2, pUnvisited];

  it('hides Saved Places not touched by the selected day when showNonItinerarySaved is false', () => {
    const filtered = filterMapSavedPlaces({
      places: all,
      activeItineraryPlaceIds: new Set(['p1']),
      allItineraryPlaceIds: new Set(['p1', 'p2']),
      showNonItinerarySaved: false,
      onlyUnvisitedSavedMode: false,
    });
    expect(filtered.map((p) => p.id)).toEqual(['p1']);
  });

  it('shows strictly Saved Places untouched across ALL days when onlyUnvisitedSavedMode is true', () => {
    const filtered = filterMapSavedPlaces({
      places: all,
      activeItineraryPlaceIds: new Set(['p1']),
      allItineraryPlaceIds: new Set(['p1', 'p2']),
      showNonItinerarySaved: true,
      onlyUnvisitedSavedMode: true,
    });
    expect(filtered.map((p) => p.id)).toEqual(['p3']);
  });

  it('produces stable camera area keys for identical bounds and changes on new area', () => {
    const k1 = computeMapAreaKey(
      { lat: 48.8566, lng: 2.3522 },
      { north: 48.9, south: 48.8, east: 2.4, west: 2.2 }
    );
    const k2 = computeMapAreaKey(
      { lat: 48.8566, lng: 2.3522 },
      { north: 48.9, south: 48.8, east: 2.4, west: 2.2 }
    );
    const kRome = computeMapAreaKey(
      { lat: 41.9028, lng: 12.4964 },
      { north: 42.0, south: 41.8, east: 12.6, west: 12.4 }
    );
    expect(k1).toBe(k2);
    expect(k1).not.toBe(kRome);
  });
});

describe('Cross-day Itinerary stop search and Map-to-Itinerary locator', () => {
  const p1 = makePlace('p1', 'Musée du Louvre', 'Rue de Rivoli, Paris');
  const p2 = makePlace('p2', 'Café de Flore', '172 Bd Saint-Germain, Paris');
  const p3 = makePlace('p3', 'Basilique du Sacré-Cœur', 'Montmartre, Paris');
  const itineraries = [makeDay(1, [p1, p2]), makeDay(2, [p3])];

  it('finds a place across days with accent-insensitive matching and skips removed stops', () => {
    const res = searchItineraryStops(itineraries, 'cafe');
    expect(res).toHaveLength(1);
    expect(res[0].placeId).toBe('p2');
    expect(res[0].dayNumber).toBe(1);
    expect(res[0].displaySightNumber).toBe(2);

    const resDay2 = searchItineraryStops(itineraries, 'sacre');
    expect(resDay2).toHaveLength(1);
    expect(resDay2[0].dayNumber).toBe(2);
    expect(resDay2[0].placeId).toBe('p3');
  });

  it('locates exact day, stop number, and schedule for Map-to-Itinerary jump', () => {
    const loc = findPlaceInItineraries(itineraries, 'p3');
    expect(loc).not.toBeNull();
    expect(loc?.dayNumber).toBe(2);
    expect(loc?.displaySightNumber).toBe(1);
    expect(loc?.arrivalTime).toBe('09:00');
    expect(loc?.departureTime).toBe('10:30');
    expect(findPlaceInItineraries(itineraries, 'missing')).toBeNull();
  });
});
