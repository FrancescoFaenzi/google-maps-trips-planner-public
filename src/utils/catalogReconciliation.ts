import { DayItinerary, SavedPlace } from '../types/trip';
import { ListBatchInput, mergeMultiListPlaces } from './mapsListClassifier';
import { calculateDistanceMeters } from './timeUtils';

function normalizeTitleKey(title: string): string {
  return (title || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function spatialBucketKey(lat: number, lng: number): string {
  return `${Math.round(lat * 1000)}_${Math.round(lng * 1000)}`;
}

export interface ReconcileCatalogOptions {
  /** Current full place catalog in memory/DB */
  existingPlaces: SavedPlace[];
  /** Newly fetched/parsed list batches to reconcile */
  batches: ListBatchInput[];
  /**
   * Explicit set of list IDs whose membership is being authoritatively replaced by `batches`.
   * - Adding 1 new URL list -> `new Set([newList.id])`
   * - Loading Starred asset -> `new Set(['list-starred-takeout'])`
   * - Syncing shared lists -> `new Set(succeededSharedListIds)` (failed/timed-out lists are NOT replaced!)
   * - Re-uploading Takeout -> `new Set(previousTakeoutListIdsAndNewIds)`
   * Any list ID NOT in `replacedListIds` is preserved untouched along with all its places and metadata.
   */
  replacedListIds: Set<string>;
}

/**
 * Deterministic, scope-aware catalog reconciliation engine.
 * Guarantees that updating/adding/syncing a subset of lists can NEVER wipe places
 * from unrelated lists, failed sync lists, or mixed Takeout+URL memberships, while
 * preserving 100% of user votes, custom roles, opening hours, ratings, and bookings.
 */
export function reconcileCatalogWithBatches({
  existingPlaces,
  batches,
  replacedListIds,
}: ReconcileCatalogOptions): SavedPlace[] {
  // 1. Merge incoming batches while preserving enriched metadata & votes from existingPlaces
  const incomingMerged = mergeMultiListPlaces(batches, existingPlaces);

  // Strip custom-added auto-appends from incomingMerged that were not actually in batches
  // so we handle all preserved existing places uniformly in step 3 without duplicates.
  const incomingListIds = new Set(batches.map((b) => b.list.id));
  const incomingPlaces: SavedPlace[] = [];
  for (const p of incomingMerged) {
    if (p.listIds.some((id) => incomingListIds.has(id))) {
      incomingPlaces.push({
        ...p,
        listIds: [...p.listIds],
        listNames: [...p.listNames],
        tags: p.tags ? [...p.tags] : undefined,
      });
    }
  }

  // 2. Index incoming places for O(1) reconciliation against surviving existing memberships
  const incomingById = new Map<string, SavedPlace>();
  const incomingByKg = new Map<string, SavedPlace>();
  const incomingSpatial = new Map<string, SavedPlace[]>();

  for (const p of incomingPlaces) {
    incomingById.set(p.id, p);
    if (p.kgId) incomingByKg.set(p.kgId, p);
    if (Number.isFinite(p.lat) && Number.isFinite(p.lng) && !(p.lat === 0 && p.lng === 0)) {
      const k = spatialBucketKey(p.lat, p.lng);
      const arr = incomingSpatial.get(k);
      if (arr) arr.push(p);
      else incomingSpatial.set(k, [p]);
    }
  }

  const findIncomingMatch = (ep: SavedPlace): SavedPlace | undefined => {
    const byId = incomingById.get(ep.id);
    if (byId) return byId;
    if (ep.kgId) {
      const byKg = incomingByKg.get(ep.kgId);
      if (byKg) return byKg;
    }
    if (Number.isFinite(ep.lat) && Number.isFinite(ep.lng) && !(ep.lat === 0 && ep.lng === 0)) {
      const candidates = incomingSpatial.get(spatialBucketKey(ep.lat, ep.lng));
      if (candidates) {
        const epNorm = normalizeTitleKey(ep.title);
        for (const cand of candidates) {
          if (calculateDistanceMeters(ep.lat, ep.lng, cand.lat, cand.lng) <= 45) {
            const candNorm = normalizeTitleKey(cand.title);
            if (
              candNorm === epNorm ||
              (epNorm.length > 5 && (candNorm.includes(epNorm) || epNorm.includes(candNorm)))
            ) {
              return cand;
            }
          }
        }
      }
    }
    return undefined;
  };

  // 3. Preserve non-replaced list memberships and custom places
  const preservedExtras: SavedPlace[] = [];
  const preservedIds = new Set<string>(incomingPlaces.map((p) => p.id));

  for (const ep of existingPlaces) {
    const keptIds: string[] = [];
    const keptNames: string[] = [];
    for (let i = 0; i < ep.listIds.length; i++) {
      const lid = ep.listIds[i];
      if (!replacedListIds.has(lid)) {
        keptIds.push(lid);
        if (ep.listNames[i]) keptNames.push(ep.listNames[i]);
      }
    }

    const match = findIncomingMatch(ep);
    if (match) {
      // Union surviving non-replaced memberships back onto the matched incoming place
      for (let i = 0; i < keptIds.length; i++) {
        const lid = keptIds[i];
        const lname = keptNames[i];
        if (!match.listIds.includes(lid)) {
          match.listIds.push(lid);
        }
        if (lname && !match.listNames.includes(lname)) {
          match.listNames.push(lname);
        }
        if (lname && match.tags && !match.tags.includes(lname)) {
          match.tags.push(lname);
        }
      }
      if (ep.isCustomAdded) {
        match.isCustomAdded = true;
      }
      continue;
    }

    if (keptIds.length > 0 || ep.isCustomAdded) {
      if (!preservedIds.has(ep.id)) {
        preservedIds.add(ep.id);
        preservedExtras.push(
          keptIds.length === ep.listIds.length
            ? ep
            : {
                ...ep,
                listIds: keptIds,
                listNames: keptNames,
              }
        );
      }
    }
  }

  return [...incomingPlaces, ...preservedExtras];
}

/**
 * Removes a list from every place in the catalog, deleting places that no longer
 * belong to any list (unless manually added as custom places).
 */
export function removeListFromCatalog(places: SavedPlace[], listId: string): SavedPlace[] {
  const result: SavedPlace[] = [];
  for (const p of places) {
    if (!p.listIds.includes(listId)) {
      result.push(p);
      continue;
    }
    const remainingIds: string[] = [];
    const remainingNames: string[] = [];
    for (let i = 0; i < p.listIds.length; i++) {
      if (p.listIds[i] !== listId) {
        remainingIds.push(p.listIds[i]);
        if (p.listNames[i]) remainingNames.push(p.listNames[i]);
      }
    }
    if (remainingIds.length > 0 || p.isCustomAdded) {
      result.push({
        ...p,
        listIds: remainingIds,
        listNames: remainingNames,
      });
    }
  }
  return result;
}

/**
 * Removes itinerary stops whose placeId no longer exists in the active catalog
 * (while preserving anchor stops such as hotel start/midday/return).
 */
export function pruneOrphanedItineraryStops(
  itineraries: DayItinerary[],
  validPlaceIds: Set<string>
): { itineraries: DayItinerary[]; removedCount: number } {
  let removedCount = 0;
  const next = itineraries.map((day) => {
    const filteredStops = day.stops.filter((stop) => {
      if (stop.anchorKind) return true;
      if (validPlaceIds.has(stop.placeId)) return true;
      removedCount += 1;
      return false;
    });
    if (filteredStops.length === day.stops.length) return day;
    return {
      ...day,
      stops: filteredStops.map((stop, idx) => ({
        ...stop,
        stopIndex: idx + 1,
      })),
    };
  });
  return { itineraries: removedCount > 0 ? next : itineraries, removedCount };
}
