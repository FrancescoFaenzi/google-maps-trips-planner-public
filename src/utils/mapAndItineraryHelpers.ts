import { BoundingBox, DayItinerary, SavedPlace } from '../types/trip';
import { computeDayStopDisplayNumbers } from './anchors';

export interface SavedMapCamera {
  center: { lat: number; lng: number };
  zoom: number;
  areaKey: string;
}

export interface ItineraryPlaceLocation {
  dayNumber: number;
  dayColor: string;
  stopIndex: number;
  displaySightNumber: number;
  arrivalTime: string;
  departureTime: string;
  isHypothesis: boolean;
}

export interface ItinerarySearchResult {
  dayNumber: number;
  dayColor: string;
  dayDate: string;
  dayDateIso: string;
  stopIndex: number;
  displaySightNumber: number;
  placeId: string;
  title: string;
  address: string;
  category: string;
  arrivalTime: string;
  departureTime: string;
  isHypothesis: boolean;
  anchorKind?: string;
}

/**
 * Deterministic area signature used to decide whether a saved map camera
 * (center + zoom) should be restored when returning to the Map tab, or
 * invalidated because the user switched destination / area bounds.
 */
export function computeMapAreaKey(
  center: { lat: number; lng: number },
  bounds?: BoundingBox
): string {
  const hasValidBounds =
    bounds &&
    Number.isFinite(bounds.north) &&
    Number.isFinite(bounds.south) &&
    Number.isFinite(bounds.east) &&
    Number.isFinite(bounds.west);
  if (hasValidBounds) {
    return `${bounds.north.toFixed(3)}_${bounds.south.toFixed(3)}_${bounds.east.toFixed(3)}_${bounds.west.toFixed(3)}`;
  }
  return `${center.lat.toFixed(4)}_${center.lng.toFixed(4)}`;
}

/**
 * Pure filter for Saved Places rendered on the Map according to the two visibility toggles:
 * 1) `onlyUnvisitedSavedMode`: hides all itinerary stops/routes and shows ONLY Saved Places
 *    that are not touched in ANY day of the trip.
 * 2) `showNonItinerarySaved === false`: hides Saved Places not touched by the currently
 *    displayed day (or any day in 'all' view).
 */
export function filterMapSavedPlaces(params: {
  places: SavedPlace[];
  activeItineraryPlaceIds: ReadonlySet<string>;
  allItineraryPlaceIds: ReadonlySet<string>;
  showNonItinerarySaved: boolean;
  onlyUnvisitedSavedMode: boolean;
}): SavedPlace[] {
  const {
    places,
    activeItineraryPlaceIds,
    allItineraryPlaceIds,
    showNonItinerarySaved,
    onlyUnvisitedSavedMode,
  } = params;

  if (onlyUnvisitedSavedMode) {
    return places.filter((p) => !allItineraryPlaceIds.has(p.id));
  }

  if (!showNonItinerarySaved) {
    return places.filter((p) => activeItineraryPlaceIds.has(p.id));
  }

  return places;
}

/**
 * Finds the first active occurrence of `placeId` across all trip days.
 */
export function findPlaceInItineraries(
  itineraries: DayItinerary[],
  placeId: string
): ItineraryPlaceLocation | null {
  for (const day of itineraries) {
    const displayNums = computeDayStopDisplayNumbers(day.stops);
    for (let idx = 0; idx < day.stops.length; idx++) {
      const stop = day.stops[idx];
      if (stop.removedState || stop.anchorKind) continue;
      if (stop.placeId === placeId || stop.place.id === placeId) {
        return {
          dayNumber: day.dayNumber,
          dayColor: day.color,
          stopIndex: stop.stopIndex,
          displaySightNumber: displayNums[idx] || stop.stopIndex,
          arrivalTime: stop.arrivalTime,
          departureTime: stop.departureTime,
          isHypothesis: Boolean(stop.isHypothesis),
        };
      }
    }
  }
  return null;
}

/**
 * Searches all active stops across all days of the itinerary by title, address,
 * category, or list name (case- and accent-insensitive).
 */
export function searchItineraryStops(
  itineraries: DayItinerary[],
  rawQuery: string
): ItinerarySearchResult[] {
  const normalize = (s: string) =>
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();

  const q = normalize(rawQuery);
  if (!q) return [];

  const results: Array<{ score: number; item: ItinerarySearchResult }> = [];

  for (const day of itineraries) {
    const displayNums = computeDayStopDisplayNumbers(day.stops);
    for (let idx = 0; idx < day.stops.length; idx++) {
      const stop = day.stops[idx];
      if (stop.removedState) continue;

      const normTitle = normalize(stop.place.title || '');
      const normAddr = normalize(stop.place.address || '');
      const normCat = normalize(stop.place.category || '');
      const normLists = normalize((stop.place.listNames || []).join(' '));

      let score = 0;
      if (normTitle.startsWith(q)) score = 100;
      else if (normTitle.includes(q)) score = 80;
      else if (normAddr.includes(q)) score = 50;
      else if (normCat.includes(q) || normLists.includes(q)) score = 35;

      if (score > 0) {
        // Slightly prefer sightseeing/meal stops over logistical anchors on equal match
        if (!stop.anchorKind) score += 5;
        results.push({
          score,
          item: {
            dayNumber: day.dayNumber,
            dayColor: day.color,
            dayDate: day.date,
            dayDateIso: day.dateIso,
            stopIndex: stop.stopIndex,
            displaySightNumber: displayNums[idx] || 0,
            placeId: stop.place.id,
            title: stop.place.title,
            address: stop.place.address || '',
            category: stop.place.category || '',
            arrivalTime: stop.arrivalTime,
            departureTime: stop.departureTime,
            isHypothesis: Boolean(stop.isHypothesis),
            anchorKind: stop.anchorKind,
          },
        });
      }
    }
  }

  results.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.item.dayNumber !== b.item.dayNumber) return a.item.dayNumber - b.item.dayNumber;
    return a.item.stopIndex - b.item.stopIndex;
  });

  return results.map((r) => r.item);
}
