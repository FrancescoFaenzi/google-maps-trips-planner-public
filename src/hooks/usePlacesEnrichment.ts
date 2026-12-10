import { useCallback, useEffect, useRef, useState } from 'react';
import { DayItinerary, GroupMember, SavedPlace, TripConfig } from '../types/trip';
import { selectOpeningHoursCandidates } from '../utils/tripOptimizer';
import { isEnrichmentFresh } from '../utils/openingHours';
import { enrichPlacesPoolWithConcurrency } from '../utils/placesEnrichment';
import { OpeningHoursVerificationStatus } from '../components/TripPlannerView';

interface UsePlacesEnrichmentParams {
  placesLib: google.maps.PlacesLibrary | null;
  activeTab: string;
  areaPlaces: SavedPlace[];
  tripConfig: TripConfig;
  itineraries: DayItinerary[];
  allPlacesRef: React.MutableRefObject<SavedPlace[]>;
  tripConfigRef: React.MutableRefObject<TripConfig>;
  membersRef: React.MutableRefObject<GroupMember[]>;
  enabledListIdsRef: React.MutableRefObject<string[]>;
  isSnapshotLockedRef: React.MutableRefObject<boolean>;
  onPersistPlacesBatch: (nextAllPlaces: SavedPlace[], changedPlaces: SavedPlace[]) => void;
  onReoptimizeWithFreshPlaces: (nextAllPlaces: SavedPlace[]) => void;
}

/**
 * Pure guard deciding whether completing an automatic Places enrichment pass may re-optimize
 * the full itinerary. Returns `false` when the active itinerary was loaded from Saved Library,
 * restored from Backup/IndexedDB, or manually edited by the user (R4-MAL-1).
 */
export function shouldReoptimizeAfterPlacesEnrichment(params: {
  isSnapshotLocked: boolean;
  hasUpdatedPlaces: boolean;
  runIsCurrent: boolean;
}): boolean {
  return params.runIsCurrent && params.hasUpdatedPlaces && !params.isSnapshotLocked;
}

/**
 * Single unified Google Places API (New) enrichment hook.
 * Consolidates both area opening-hours verification and active itinerary stop metadata backfill,
 * backed by in-flight deduplication in `placesEnrichment.ts` so a place is never queried twice concurrently.
 */
export function usePlacesEnrichment({
  placesLib,
  activeTab,
  areaPlaces,
  tripConfig,
  itineraries,
  allPlacesRef,
  tripConfigRef,
  membersRef,
  enabledListIdsRef,
  isSnapshotLockedRef,
  onPersistPlacesBatch,
  onReoptimizeWithFreshPlaces,
}: UsePlacesEnrichmentParams) {
  const [openingHoursStatus, setOpeningHoursStatus] = useState<OpeningHoursVerificationStatus>({
    isVerifying: false,
    done: 0,
    total: 0,
  });

  const verifyRunIdRef = useRef<number>(0);
  const isAreaVerifyingRef = useRef<boolean>(false);
  const lastAutoVerifiedKeyRef = useRef<string>('');
  const lastItineraryEnrichKeyRef = useRef<string>('');

  const cancelPendingVerification = useCallback(() => {
    verifyRunIdRef.current++;
    isAreaVerifyingRef.current = false;
    lastAutoVerifiedKeyRef.current = '';
    lastItineraryEnrichKeyRef.current = '';
    setOpeningHoursStatus({ isVerifying: false, done: 0, total: 0 });
  }, []);

  const verifyTripOpeningHours = useCallback(
    async (targetAreaPlaces: SavedPlace[], targetConfig: TripConfig) => {
      if (!placesLib || targetAreaPlaces.length === 0) return;

      const configWithLists: TripConfig = {
        ...targetConfig,
        enabledListIds: enabledListIdsRef.current,
      };
      const candidates = selectOpeningHoursCandidates(
        targetAreaPlaces,
        membersRef.current,
        configWithLists
      );
      if (candidates.length === 0) return;

      const runId = ++verifyRunIdRef.current;
      isAreaVerifyingRef.current = true;
      setOpeningHoursStatus({
        isVerifying: true,
        done: 0,
        total: candidates.length,
        currentPlaceTitle: candidates[0]?.title,
      });

      const enrichedPlaces = await enrichPlacesPoolWithConcurrency(placesLib, candidates, {
        concurrency: 3,
        shouldAbort: () => verifyRunIdRef.current !== runId,
        onPlaceDone: (updated, completed, total) => {
          if (verifyRunIdRef.current !== runId) return;
          setOpeningHoursStatus({
            isVerifying: true,
            done: completed,
            total,
            currentPlaceTitle: updated?.title || candidates[Math.min(completed, total - 1)]?.title,
          });
        },
      });

      if (verifyRunIdRef.current !== runId) return;
      isAreaVerifyingRef.current = false;

      const now = new Date().toISOString();
      const updatedById = new Map<string, SavedPlace>();
      for (const ep of enrichedPlaces) {
        updatedById.set(ep.id, ep);
      }

      // Mark unmatched candidates as checked with empty periods so custom pins aren't re-queried for 14 days
      for (const c of candidates) {
        if (!updatedById.has(c.id)) {
          updatedById.set(c.id, {
            ...c,
            openingPeriods: c.openingPeriods ?? [],
            isOpen24Hours: c.isOpen24Hours ?? false,
            isEnriched: true,
            enrichedAt: now,
          });
        }
      }

      if (updatedById.size > 0) {
        const changed: SavedPlace[] = [];
        const nextAllPlaces = allPlacesRef.current.map((p) => {
          const patched = updatedById.get(p.id);
          if (!patched) return p;
          // Preserve latest user votes/role/booking overrides in case user interacted during async lookup
          const merged: SavedPlace = {
            ...patched,
            votes: p.votes,
            role: p.userRoleOverride ? p.role : patched.role,
            userRoleOverride: p.userRoleOverride,
            bookingVerification: p.bookingVerification ?? patched.bookingVerification,
          };
          changed.push(merged);
          return merged;
        });

        onPersistPlacesBatch(nextAllPlaces, changed);
        if (
          shouldReoptimizeAfterPlacesEnrichment({
            isSnapshotLocked: isSnapshotLockedRef.current,
            hasUpdatedPlaces: changed.length > 0,
            runIsCurrent: verifyRunIdRef.current === runId,
          })
        ) {
          onReoptimizeWithFreshPlaces(nextAllPlaces);
        }
      }

      setOpeningHoursStatus({
        isVerifying: false,
        done: candidates.length,
        total: candidates.length,
      });
    },
    [
      placesLib,
      allPlacesRef,
      membersRef,
      enabledListIdsRef,
      isSnapshotLockedRef,
      onPersistPlacesBatch,
      onReoptimizeWithFreshPlaces,
    ]
  );

  // Automatic area opening-hours verification when entering Planner (re-triggers on destination, dates, Lasso polygon, or enabled lists change; 14-day cache)
  useEffect(() => {
    if (activeTab !== 'planner' || !placesLib || areaPlaces.length === 0) return;
    const polySig =
      tripConfig.customPolygon && tripConfig.customPolygon.length >= 3
        ? tripConfig.customPolygon
            .map((pt) => `${pt.lat.toFixed(3)},${pt.lng.toFixed(3)}`)
            .join(';')
        : 'none';
    const listsSig = [...(tripConfig.enabledListIds || [])].sort().join(',');
    const key = `${tripConfig.destination}|${tripConfig.destinationCenter.lat.toFixed(3)},${tripConfig.destinationCenter.lng.toFixed(3)}|${tripConfig.startDate}|${tripConfig.endDate}|${polySig}|${listsSig}`;
    if (lastAutoVerifiedKeyRef.current === key) return;
    lastAutoVerifiedKeyRef.current = key;
    void verifyTripOpeningHours(areaPlaces, tripConfig);
  }, [activeTab, placesLib, areaPlaces, tripConfig, verifyTripOpeningHours]);

  // Lightweight backfill for active itinerary stops missing websiteUrl/isReservable (skipped while area verification is running)
  useEffect(() => {
    if (activeTab !== 'planner' || !placesLib || itineraries.length === 0) return;
    if (isAreaVerifyingRef.current) return;

    const missingStops: SavedPlace[] = [];
    const seenIds = new Set<string>();
    const liveById = new Map<string, SavedPlace>();
    for (const p of allPlacesRef.current) {
      liveById.set(p.id, p);
    }

    for (const day of itineraries) {
      for (const stop of day.stops) {
        if (stop.anchorKind || stop.removedState) continue;
        const p = liveById.get(stop.placeId) || stop.place;
        if (seenIds.has(p.id)) continue;
        seenIds.add(p.id);
        const needsLinkMeta =
          !isEnrichmentFresh(p) ||
          (p.websiteUrl === undefined && p.isReservable === undefined && !p.googlePlaceId);
        if (needsLinkMeta && !p.needsGeocoding) {
          missingStops.push(p);
        }
      }
    }

    if (missingStops.length === 0) return;
    const enrichKey = missingStops.map((p) => p.id).sort().join('|');
    if (lastItineraryEnrichKeyRef.current === enrichKey) return;
    lastItineraryEnrichKeyRef.current = enrichKey;

    let cancelled = false;
    (async () => {
      const batch = missingStops.slice(0, 25);
      const enriched = await enrichPlacesPoolWithConcurrency(placesLib, batch, {
        concurrency: 3,
        shouldAbort: () => cancelled,
      });

      if (cancelled || enriched.length === 0) return;

      const updatedById = new Map<string, SavedPlace>();
      for (const ep of enriched) {
        updatedById.set(ep.id, ep);
      }

      const changed: SavedPlace[] = [];
      const nextAll = allPlacesRef.current.map((p) => {
        const patched = updatedById.get(p.id);
        if (!patched) return p;
        const merged: SavedPlace = {
          ...patched,
          votes: p.votes,
          role: p.userRoleOverride ? p.role : patched.role,
          userRoleOverride: p.userRoleOverride,
          bookingVerification: p.bookingVerification ?? patched.bookingVerification,
        };
        changed.push(merged);
        return merged;
      });

      if (changed.length > 0) {
        // Hydrated itineraries automatically reflect live `allPlaces` metadata via useMemo in App!
        onPersistPlacesBatch(nextAll, changed);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeTab, placesLib, itineraries, allPlacesRef, tripConfigRef, onPersistPlacesBatch]);

  return {
    openingHoursStatus,
    verifyTripOpeningHours,
    cancelPendingVerification,
  };
}
