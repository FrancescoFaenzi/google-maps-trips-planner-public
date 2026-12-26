import { useCallback } from 'react';
import {
  BookingVerification,
  DayItinerary,
  GroupMember,
  MapListSource,
  SavedDaySnapshot,
  SavedGroupSnapshot,
  SavedPlace,
  SavedTripSnapshot,
  TripConfig,
} from '../types/trip';
import { DEFAULT_SHARED_LISTS, TAKEOUT_STARRED_ASSET_URL } from '../data/defaultLists';
import {
  DB_KEYS,
  buildWorkspaceBackup,
  dbPutPlacesBatch,
  dbSet,
  parseWorkspaceBackup,
} from '../utils/localDb';
import { ListBatchInput, RawImportedPlace, isLodgingListLabel } from '../utils/mapsListClassifier';
import {
  pruneOrphanedItineraryStops,
  reconcileCatalogWithBatches,
  removeListFromCatalog,
} from '../utils/catalogReconciliation';
import { parseTakeoutBundleFiles, parseTakeoutGeoJSONToRaw } from '../utils/takeoutParser';
import { detectDestinationClusters, filterPlacesByArea } from '../utils/spatialClusters';
import { optimizeGroupTrip } from '../utils/tripOptimizer';
import { recalculateDayTimes } from '../utils/optimizer/manualOperations';
import { createInitialTripConfig, normalizeTripConfig } from '../utils/tripConfigHelpers';
import { addDaysIso, getTodayIso } from '../utils/openingHours';
import { downloadFile } from '../utils/calendarExport';
import { localizeErrorCode, localizeUnknownError } from '../shared/errorCodes';
import { GeocodedPlaceUpdate, TakeoutUploadSummary } from '../components/SavedPlacesView';
import { AppLanguage } from '../i18n/LanguageContext';

interface UseCatalogActionsParams {
  langRef: React.MutableRefObject<AppLanguage>;
  tx: (it: string, en: string) => string;
  lists: MapListSource[];
  allPlaces: SavedPlace[];
  members: GroupMember[];
  tripConfig: TripConfig;
  itineraries: DayItinerary[];
  hydratedItineraries: DayItinerary[];
  savedTrips: SavedTripSnapshot[];
  savedDays: SavedDaySnapshot[];
  savedGroups: SavedGroupSnapshot[];
  bookingCache: Record<string, BookingVerification>;
  selectedPlaceId: string | null;
  allPlacesRef: React.MutableRefObject<SavedPlace[]>;
  tripConfigRef: React.MutableRefObject<TripConfig>;
  membersRef: React.MutableRefObject<GroupMember[]>;
  enabledListIdsRef: React.MutableRefObject<string[]>;
  itinerariesRef: React.MutableRefObject<DayItinerary[]>;
  selectedPlaceIdRef: React.MutableRefObject<string | null>;
  onBeforeWorkspaceReset: () => void;
  onLockItinerarySnapshot: () => void;
  onUnlockItinerarySnapshot: () => void;
  setLists: React.Dispatch<React.SetStateAction<MapListSource[]>>;
  setAllPlaces: React.Dispatch<React.SetStateAction<SavedPlace[]>>;
  setTripConfig: React.Dispatch<React.SetStateAction<TripConfig>>;
  setItineraries: React.Dispatch<React.SetStateAction<DayItinerary[]>>;
  setSavedTrips: React.Dispatch<React.SetStateAction<SavedTripSnapshot[]>>;
  setSavedDays: React.Dispatch<React.SetStateAction<SavedDaySnapshot[]>>;
  setSelectedPlaceId: React.Dispatch<React.SetStateAction<string | null>>;
  setIsSyncing: React.Dispatch<React.SetStateAction<boolean>>;
  setSyncBannerError: React.Dispatch<React.SetStateAction<string | null>>;
  setLastSyncedAt: React.Dispatch<React.SetStateAction<string | null>>;
  setMustSeeRecalcPrompt: React.Dispatch<
    React.SetStateAction<{
      placeId: string;
      placeTitle: string;
      isNowMustSee: boolean;
      dayNumber: number;
    } | null>
  >;
  persistLists: (next: MapListSource[]) => void;
  persistPlaces: (next: SavedPlace[]) => void;
  persistPlacesDelta: (nextAll: SavedPlace[], changedPlaces: SavedPlace[]) => void;
  persistMembers: (next: GroupMember[]) => void;
  persistSavedGroups: (next: SavedGroupSnapshot[]) => void;
  hydrateBookingCache: (loaded: Record<string, BookingVerification>) => void;
  updateItinerariesPersist: (next: DayItinerary[]) => void;
  regenerateItineraryForArea: (
    placesForArea: SavedPlace[],
    nextConfig: TripConfig,
    activeMembers?: GroupMember[],
    activeEnabledIds?: string[]
  ) => void;
  showQuickToast: (
    text: string,
    tone?: 'success' | 'error',
    options?: { showLibraryLink?: boolean }
  ) => void;
}

export interface SyncSharedListsOptions {
  /**
   * When true (used by atomic default-lists restore), replaces all previous non-default list
   * memberships while still matching against `currentPlaces` to preserve user votes, manual roles,
   * booking overrides, and fresh Places metadata (R4-MAL-4).
   */
  replaceAllExistingLists?: boolean;
}

/**
 * Computes the exact set of list IDs to replace during a shared-list sync.
 * In normal sync mode, only succeeded shared list IDs are replaced (failed lists are preserved).
 * In `replaceAllExistingLists` mode (default restore), all previous list IDs are replaced except
 * any target shared list that failed to sync, preserving user votes & metadata on matching places.
 */
export function buildSyncReplacedListIds(params: {
  existingPlaces: SavedPlace[];
  succeededListIds: Set<string>;
  failedListIds: Set<string>;
  replaceAllExistingLists?: boolean;
}): Set<string> {
  const replaced = new Set<string>(params.succeededListIds);
  if (params.replaceAllExistingLists) {
    for (const p of params.existingPlaces) {
      for (const lid of p.listIds) {
        if (!params.failedListIds.has(lid)) {
          replaced.add(lid);
        }
      }
    }
  }
  return replaced;
}

/**
 * Resolves an updated TripConfig (and matching area places) when a user adds new places
 * starting from an empty catalog or an area with 0 valid places, so first-run third-party
 * users who link a shared Google Maps list immediately jump to their main cluster.
 */
export function resolveAutoFocusTripConfigForNewPlaces(params: {
  currentConfig: TripConfig;
  allPlaces: SavedPlace[];
  enabledListIds: string[];
  lang: AppLanguage;
  forceDetect?: boolean;
}): { nextConfig: TripConfig; areaPlaces: SavedPlace[]; changedDestination: boolean } {
  const validOnly = params.allPlaces.filter((p) => !p.needsGeocoding);
  let nextConfig: TripConfig = {
    ...params.currentConfig,
    enabledListIds: params.enabledListIds,
    customPolygon: params.forceDetect ? undefined : params.currentConfig.customPolygon,
  };

  const currentArea = filterPlacesByArea(
    validOnly,
    nextConfig.destinationCenter,
    nextConfig.destinationBounds,
    nextConfig.areaType || 'city',
    nextConfig.customPolygon
  );

  let changedDestination = false;
  if ((params.forceDetect || currentArea.length === 0) && validOnly.length > 0) {
    const clusters = detectDestinationClusters(validOnly);
    if (clusters.length > 0) {
      const top = clusters[0];
      nextConfig = {
        ...nextConfig,
        destination: top.name,
        title: params.lang === 'en' ? `Trip to ${top.name}` : `Viaggio a ${top.name}`,
        destinationCenter: top.center,
        destinationBounds: top.bounds,
        areaType: top.recommendedAreaType || 'city',
        customPolygon: undefined,
      };
      changedDestination = true;
    }
  }

  const areaPlaces = filterPlacesByArea(
    validOnly,
    nextConfig.destinationCenter,
    nextConfig.destinationBounds,
    nextConfig.areaType || 'city',
    nextConfig.customPolygon
  );

  return { nextConfig, areaPlaces, changedDestination };
}

/**
 * Encapsulates catalog & list sync, Takeout import, CSV geocoding application, and backup
 * export/import. Fixes R3-MAL-2, R3-MAL-3, R3-MAL-6, R3-PRF-2, R3-INC-1, R4-MAL-4, R4-MAL-5.
 */
export function useCatalogActions({
  langRef,
  tx,
  lists,
  allPlaces,
  members,
  tripConfig,
  itineraries,
  hydratedItineraries,
  savedTrips,
  savedDays,
  savedGroups,
  bookingCache,
  selectedPlaceId,
  allPlacesRef,
  tripConfigRef,
  membersRef,
  enabledListIdsRef,
  itinerariesRef,
  selectedPlaceIdRef,
  onBeforeWorkspaceReset,
  onLockItinerarySnapshot,
  onUnlockItinerarySnapshot,
  setLists,
  setAllPlaces,
  setTripConfig,
  setItineraries,
  setSavedTrips,
  setSavedDays,
  setSelectedPlaceId,
  setIsSyncing,
  setSyncBannerError,
  setLastSyncedAt,
  setMustSeeRecalcPrompt,
  persistLists,
  persistPlaces,
  persistPlacesDelta,
  persistMembers,
  persistSavedGroups,
  hydrateBookingCache,
  updateItinerariesPersist,
  regenerateItineraryForArea,
  showQuickToast,
}: UseCatalogActionsParams) {
  // Sync all shared Google Maps lists via our Express backend
  const syncSharedLists = useCallback(
    async (
      targetLists: MapListSource[],
      currentPlaces: SavedPlace[],
      selectDefaultDestinationIfEmpty: boolean = false,
      options?: SyncSharedListsOptions
    ): Promise<boolean> => {
      const sharedLists = targetLists.filter((l) => l.sourceType === 'shared_url' && l.url);
      if (sharedLists.length === 0) return false;

      setIsSyncing(true);
      setSyncBannerError(null);
      if (!options?.replaceAllExistingLists) {
        setLists((prev) =>
          prev.map((l) =>
            l.sourceType === 'shared_url' ? { ...l, syncStatus: 'syncing', syncError: undefined } : l
          )
        );
      }

      try {
        const resp = await fetch('/api/sync-maps-lists', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            lists: sharedLists.map((l) => ({ id: l.id, label: l.label, url: l.url })),
          }),
        });

        const payload = await resp.json();
        if (!resp.ok || !payload.ok) {
          throw new Error(
            localizeErrorCode(payload.errorCode, langRef.current, payload.error)
          );
        }

        const syncedAt: string = payload.syncedAt || new Date().toISOString();
        const resultById: Record<
          string,
          {
            ok: boolean;
            listName?: string;
            reportedTotal?: number;
            count?: number;
            items?: RawImportedPlace[];
            error?: string;
            errorCode?: string;
          }
        > = {};

        for (const r of payload.results || []) {
          resultById[r.id] = r;
        }

        const updatedLists: MapListSource[] = targetLists.map((l) => {
          if (l.sourceType !== 'shared_url') return l;
          const res = resultById[l.id];
          if (!res) return l;
          if (!res.ok) {
            return {
              ...l,
              syncStatus: 'error',
              syncError: res.errorCode
                ? localizeErrorCode(res.errorCode, langRef.current, res.error)
                : res.error || (langRef.current === 'en' ? 'Sync error' : 'Errore sync'),
            };
          }
          return {
            ...l,
            remoteName: res.listName,
            reportedTotal: res.reportedTotal,
            itemCount: res.count ?? 0,
            lastSyncedAt: syncedAt,
            syncStatus: 'synced',
            syncError: undefined,
          };
        });

        const batches: ListBatchInput[] = [];
        const failedSharedLabels: string[] = [];
        const failedListIds = new Set<string>();
        for (const l of updatedLists) {
          if (l.sourceType !== 'shared_url') continue;
          const res = resultById[l.id];
          if (res?.ok && Array.isArray(res.items)) {
            batches.push({ list: l, items: res.items });
          } else if (res && !res.ok) {
            failedSharedLabels.push(l.label);
            failedListIds.add(l.id);
          }
        }

        // Atomic safety guard: during default-list restore, never overwrite local lists/catalog if 0 shared lists succeeded
        if (options?.replaceAllExistingLists && batches.length === 0) {
          throw new Error(
            langRef.current === 'en'
              ? 'Unable to download any default shared lists. Your current lists and places were kept intact.'
              : 'Impossibile scaricare le liste predefinite. Le tue liste e i tuoi luoghi correnti sono stati mantenuti intatti.'
          );
        }

        const succeededListIds = new Set(batches.map((b) => b.list.id));
        const replacedListIds = buildSyncReplacedListIds({
          existingPlaces: currentPlaces,
          succeededListIds,
          failedListIds,
          replaceAllExistingLists: options?.replaceAllExistingLists,
        });
        const finalPlaces = reconcileCatalogWithBatches({
          existingPlaces: currentPlaces,
          batches,
          replacedListIds,
        });

        const countByListId: Record<string, number> = {};
        for (const p of finalPlaces) {
          for (const lid of p.listIds) {
            countByListId[lid] = (countByListId[lid] || 0) + 1;
          }
        }
        const adjustedLists = updatedLists.map((l) => {
          const actual = countByListId[l.id];
          return typeof actual === 'number' ? { ...l, itemCount: actual } : l;
        });

        setLists(adjustedLists);
        allPlacesRef.current = finalPlaces;
        setAllPlaces(finalPlaces);
        setLastSyncedAt(syncedAt);

        const validPlaceIds = new Set(finalPlaces.map((p) => p.id));
        if (selectedPlaceIdRef.current && !validPlaceIds.has(selectedPlaceIdRef.current)) {
          setSelectedPlaceId(null);
        }

        await Promise.all([
          dbSet(DB_KEYS.LISTS, adjustedLists),
          dbPutPlacesBatch(finalPlaces, true),
          dbSet(DB_KEYS.LAST_SYNC_AT, syncedAt),
        ]);

        if (failedSharedLabels.length > 0) {
          showQuickToast(
            langRef.current === 'en'
              ? `Sync completed with warnings: ${failedSharedLabels.join(', ')} could not be refreshed (previous local places were kept safely).`
              : `Sincronizzazione parziale: ${failedSharedLabels.join(', ')} non aggiornata (i luoghi locali precedenti sono stati preservati).`,
            'error'
          );
        }

        if (selectDefaultDestinationIfEmpty && finalPlaces.length > 0) {
          const clusters = detectDestinationClusters(finalPlaces, 4);
          const parisCluster = clusters.find((c) => c.name.toLowerCase().includes('parigi'));
          const chosen = parisCluster || clusters[0];
          if (chosen) {
            const startDate = getTodayIso();
            const endDate = addDaysIso(startDate, Math.max(1, chosen.recommendedDays) - 1);
            const nextConfig = normalizeTripConfig({
              ...createInitialTripConfig(),
              title: chosen.name,
              destination: chosen.name,
              destinationCenter: chosen.center,
              destinationBounds: chosen.bounds,
              areaType: chosen.recommendedAreaType,
              startDate,
              endDate,
              daysCount: chosen.recommendedDays,
              enabledListIds: adjustedLists.filter((l) => l.enabled).map((l) => l.id),
            });
            const area = filterPlacesByArea(
              finalPlaces,
              chosen.center,
              chosen.bounds,
              chosen.recommendedAreaType
            );
            // R3-MAL-6: Use live membersRef.current instead of hardcoded DEFAULT_TRAVEL_GROUP
            onUnlockItinerarySnapshot();
            const plan = optimizeGroupTrip(area, membersRef.current, nextConfig);
            tripConfigRef.current = nextConfig;
            setTripConfig(nextConfig);
            setItineraries(plan);
            await Promise.all([
              dbSet(DB_KEYS.TRIP_CONFIG, nextConfig),
              dbSet(DB_KEYS.ITINERARIES, plan),
            ]);
          }
        } else if (itinerariesRef.current.length > 0) {
          // R4-MAL-4: Prune stops removed remotely from Google Maps lists and recalculate times
          const currentItins = itinerariesRef.current;
          const { itineraries: prunedItineraries, removedCount } = pruneOrphanedItineraryStops(
            currentItins,
            validPlaceIds
          );
          if (removedCount > 0) {
            const recalculated = prunedItineraries.map((day, idx) =>
              day.stops.length !== currentItins[idx]?.stops.length
                ? recalculateDayTimes(day, tripConfigRef.current)
                : day
            );
            updateItinerariesPersist(recalculated);
          }
        }

        return true;
      } catch (err) {
        if (!options?.replaceAllExistingLists) {
          setLists((prev) =>
            prev.map((l) =>
              l.sourceType === 'shared_url' && l.syncStatus === 'syncing'
                ? { ...l, syncStatus: 'error' }
                : l
            )
          );
        }
        setSyncBannerError(localizeUnknownError(err, langRef.current, 'SYNC_FAILED'));
        return false;
      } finally {
        setIsSyncing(false);
      }
    },
    [
      langRef,
      allPlacesRef,
      membersRef,
      tripConfigRef,
      itinerariesRef,
      selectedPlaceIdRef,
      onUnlockItinerarySnapshot,
      setIsSyncing,
      setSyncBannerError,
      setLists,
      setAllPlaces,
      setSelectedPlaceId,
      setLastSyncedAt,
      setTripConfig,
      setItineraries,
      updateItinerariesPersist,
      showQuickToast,
    ]
  );

  const handleAddSharedList = useCallback(
    async (label: string, url: string) => {
      const resp = await fetch('/api/import-maps-list', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, label }),
      });
      const payload = await resp.json();
      if (!resp.ok || !payload.ok) {
        throw new Error(
          localizeErrorCode(payload.errorCode, langRef.current, payload.error)
        );
      }

      const isLodgingList = isLodgingListLabel(label);
      const newList: MapListSource = {
        id: `list-custom-${Date.now()}`,
        label,
        url,
        sourceType: 'shared_url',
        listType: 'custom',
        defaultRole: isLodgingList ? 'lodging' : 'attraction',
        defaultCategory: isLodgingList ? 'Other' : 'Sightseeing',
        defaultIcon: isLodgingList ? 'hotel' : 'bookmark',
        color: '#0891B2',
        enabled: true,
        isDefault: false,
        itemCount: payload.count ?? 0,
        reportedTotal: payload.reportedTotal,
        remoteName: payload.listName,
        lastSyncedAt: new Date().toISOString(),
        syncStatus: 'synced',
      };

      const hadNoPlacesBefore = allPlacesRef.current.length === 0;
      const nextLists = [...lists, newList];
      const merged = reconcileCatalogWithBatches({
        existingPlaces: allPlacesRef.current,
        batches: [{ list: newList, items: payload.items || [] }],
        replacedListIds: new Set([newList.id]),
      });

      persistLists(nextLists);
      persistPlaces(merged);

      const currentCfg = tripConfigRef.current;
      const enabledNextIds = nextLists.filter((l) => l.enabled).map((l) => l.id);

      if (hadNoPlacesBefore) {
        const { nextConfig, areaPlaces } = resolveAutoFocusTripConfigForNewPlaces({
          currentConfig: currentCfg,
          allPlaces: merged,
          enabledListIds: enabledNextIds,
          lang: langRef.current,
          forceDetect: true,
        });
        onUnlockItinerarySnapshot();
        regenerateItineraryForArea(areaPlaces, nextConfig, membersRef.current, enabledNextIds);
      } else if (currentCfg.enabledListIds && !currentCfg.enabledListIds.includes(newList.id)) {
        const nextCfg: TripConfig = {
          ...currentCfg,
          enabledListIds: [...currentCfg.enabledListIds, newList.id],
        };
        tripConfigRef.current = nextCfg;
        setTripConfig(nextCfg);
        void dbSet(DB_KEYS.TRIP_CONFIG, nextCfg);
      }
    },
    [
      lists,
      allPlacesRef,
      tripConfigRef,
      membersRef,
      langRef,
      onUnlockItinerarySnapshot,
      persistLists,
      persistPlaces,
      setTripConfig,
      regenerateItineraryForArea,
    ]
  );

  // R3-MAL-2: When removing a list, recalculate times on days whose orphaned stops were pruned
  // and clear selectedPlaceId if the selected place no longer exists in the catalog.
  const handleRemoveList = useCallback(
    (listId: string) => {
      const nextLists = lists.filter((l) => l.id !== listId);
      const nextPlaces = removeListFromCatalog(allPlacesRef.current, listId);
      const validPlaceIds = new Set(nextPlaces.map((p) => p.id));

      persistLists(nextLists);
      persistPlaces(nextPlaces);

      if (selectedPlaceId && !validPlaceIds.has(selectedPlaceId)) {
        setSelectedPlaceId(null);
      }

      let activeCfg = tripConfigRef.current;
      if (activeCfg.enabledListIds && activeCfg.enabledListIds.includes(listId)) {
        activeCfg = {
          ...activeCfg,
          enabledListIds: activeCfg.enabledListIds.filter((id) => id !== listId),
        };
        tripConfigRef.current = activeCfg;
        setTripConfig(activeCfg);
        void dbSet(DB_KEYS.TRIP_CONFIG, activeCfg);
      }

      const { itineraries: prunedItineraries, removedCount } = pruneOrphanedItineraryStops(
        itineraries,
        validPlaceIds
      );
      if (removedCount > 0) {
        const recalculated = prunedItineraries.map((day, idx) =>
          day.stops.length !== itineraries[idx]?.stops.length
            ? recalculateDayTimes(day, activeCfg)
            : day
        );
        updateItinerariesPersist(recalculated);
      }
    },
    [
      lists,
      allPlacesRef,
      selectedPlaceId,
      tripConfigRef,
      itineraries,
      persistLists,
      persistPlaces,
      setSelectedPlaceId,
      setTripConfig,
      updateItinerariesPersist,
    ]
  );

  // R3-MAL-3: Include list-starred-takeout in tripConfig.enabledListIds when loaded
  const handleLoadTakeoutStarredAsset = useCallback(async () => {
    if (!TAKEOUT_STARRED_ASSET_URL) {
      throw new Error(
        tx(
          'Nessun set Starred predefinito incluso: carica il tuo archivio Google Takeout dallo Step 1.',
          'No bundled Starred set included: upload your own Google Takeout archive in Step 1.'
        )
      );
    }
    const resp = await fetch(TAKEOUT_STARRED_ASSET_URL);
    if (!resp.ok) {
      throw new Error(
        tx('Impossibile leggere il file Takeout Starred.', 'Unable to read the Takeout Starred file.')
      );
    }
    const text = await resp.text();
    const parsed = parseTakeoutGeoJSONToRaw(text);

    const starredList: MapListSource =
      lists.find((l) => l.id === 'list-starred-takeout') ||
      DEFAULT_SHARED_LISTS.find((l) => l.id === 'list-starred-takeout') || {
        id: 'list-starred-takeout',
        label: 'Starred / Logistica (Takeout)',
        url: TAKEOUT_STARRED_ASSET_URL,
        sourceType: 'takeout_json',
        listType: 'starred',
        defaultRole: 'logistics',
        defaultCategory: 'Other',
        defaultIcon: 'star',
        color: '#EAB308',
        enabled: true,
        isDefault: true,
        itemCount: 0,
        syncStatus: 'idle',
      };

    const updatedStarred: MapListSource = {
      ...starredList,
      enabled: true,
      itemCount: parsed.items.filter((i) => !i.needsGeocoding).length,
      reportedTotal: parsed.stats.totalFeatures,
      lastSyncedAt: new Date().toISOString(),
      syncStatus: 'synced',
    };

    const nextLists = lists.some((l) => l.id === updatedStarred.id)
      ? lists.map((l) => (l.id === updatedStarred.id ? updatedStarred : l))
      : [...lists, updatedStarred];

    const merged = reconcileCatalogWithBatches({
      existingPlaces: allPlacesRef.current,
      batches: [{ list: updatedStarred, items: parsed.items }],
      replacedListIds: new Set([updatedStarred.id]),
    });
    persistLists(nextLists);
    persistPlaces(merged);

    const currentCfg = tripConfigRef.current;
    if (currentCfg.enabledListIds && !currentCfg.enabledListIds.includes(updatedStarred.id)) {
      const nextCfg: TripConfig = {
        ...currentCfg,
        enabledListIds: [...currentCfg.enabledListIds, updatedStarred.id],
      };
      tripConfigRef.current = nextCfg;
      setTripConfig(nextCfg);
      void dbSet(DB_KEYS.TRIP_CONFIG, nextCfg);
    }
  }, [lists, allPlacesRef, tripConfigRef, tx, persistLists, persistPlaces, setTripConfig]);

  const handleUploadTakeoutFiles = useCallback(
    async (files: File[]): Promise<TakeoutUploadSummary> => {
      const parsed = await parseTakeoutBundleFiles(files);
      onBeforeWorkspaceReset();

      const incomingTakeoutLists = parsed.bundles.map((b) => b.list);
      const incomingIds = new Set(incomingTakeoutLists.map((l) => l.id));

      const survivingSharedLists = lists.filter(
        (l) => l.sourceType === 'shared_url' && !incomingIds.has(l.id)
      );
      const replacedLocalListIds = new Set<string>([
        ...lists.filter((l) => l.sourceType !== 'shared_url').map((l) => l.id),
        ...incomingTakeoutLists.map((l) => l.id),
      ]);

      const nextLists = [...incomingTakeoutLists, ...survivingSharedLists];
      const mergedPlaces = reconcileCatalogWithBatches({
        existingPlaces: allPlacesRef.current,
        batches: parsed.bundles.map((b) => ({ list: b.list, items: b.items })),
        replacedListIds: replacedLocalListIds,
      });

      const validPlaceIds = new Set(mergedPlaces.map((p) => p.id));
      if (selectedPlaceIdRef.current && !validPlaceIds.has(selectedPlaceIdRef.current)) {
        setSelectedPlaceId(null);
      }

      const nowIso = new Date().toISOString();
      persistLists(nextLists);
      persistPlaces(mergedPlaces);
      setLastSyncedAt(nowIso);
      void dbSet(DB_KEYS.LAST_SYNC_AT, nowIso);
      setMustSeeRecalcPrompt(null);

      const validOnly = mergedPlaces.filter((p) => !p.needsGeocoding);
      const currentCfg = tripConfigRef.current;
      const enabledNextIds = nextLists.filter((l) => l.enabled).map((l) => l.id);
      let nextCfg: TripConfig = {
        ...currentCfg,
        enabledListIds: enabledNextIds,
        customPolygon: undefined,
      };

      const currentArea = filterPlacesByArea(
        validOnly,
        nextCfg.destinationCenter,
        nextCfg.destinationBounds,
        nextCfg.areaType || 'city'
      );

      if (currentArea.length === 0 && validOnly.length > 0) {
        const clusters = detectDestinationClusters(validOnly);
        if (clusters.length > 0) {
          const top = clusters[0];
          nextCfg = {
            ...nextCfg,
            destination: top.name,
            title:
              langRef.current === 'en' ? `Trip to ${top.name}` : `Viaggio a ${top.name}`,
            destinationCenter: top.center,
            destinationBounds: top.bounds,
            areaType: 'city',
          };
        }
      }

      const finalArea = filterPlacesByArea(
        validOnly,
        nextCfg.destinationCenter,
        nextCfg.destinationBounds,
        nextCfg.areaType || 'city'
      );
      regenerateItineraryForArea(finalArea, nextCfg, membersRef.current, enabledNextIds);

      return {
        listCount: nextLists.length,
        validPlacesCount: parsed.totalValidPlaces,
        needsGeocodingCount: parsed.totalNeedsGeocoding,
      };
    },
    [
      lists,
      allPlacesRef,
      tripConfigRef,
      membersRef,
      selectedPlaceIdRef,
      langRef,
      onBeforeWorkspaceReset,
      persistLists,
      persistPlaces,
      setSelectedPlaceId,
      setLastSyncedAt,
      setMustSeeRecalcPrompt,
      regenerateItineraryForArea,
    ]
  );

  // R4-MAL-4: Atomic & non-destructive restore. Does NOT persist defaults before server response
  // succeeds, and reconciles against live `allPlacesRef.current` so votes, manual roles,
  // manual booking overrides, and fresh Places metadata are preserved on matching places.
  const handleRestoreDefaultLists = useCallback(async () => {
    if (DEFAULT_SHARED_LISTS.length === 0) return;
    onBeforeWorkspaceReset();
    const restoredDefaults = DEFAULT_SHARED_LISTS.map((l) => ({ ...l }));
    const ok = await syncSharedLists(restoredDefaults, allPlacesRef.current, true, {
      replaceAllExistingLists: true,
    });
    if (ok) {
      setMustSeeRecalcPrompt(null);
      setSelectedPlaceId(null);
    }
  }, [
    onBeforeWorkspaceReset,
    allPlacesRef,
    syncSharedLists,
    setMustSeeRecalcPrompt,
    setSelectedPlaceId,
  ]);

  // R3-PRF-2: Preserve all Google Places metadata already fetched during CSV geocoding
  // and mark `isEnriched: true` so `usePlacesEnrichment` does not call Places API a second time.
  const handleApplyGeocodedPlaces = useCallback(
    (updates: GeocodedPlaceUpdate[]) => {
      if (updates.length === 0) return;
      const byId: Record<string, GeocodedPlaceUpdate> = {};
      for (const u of updates) {
        byId[u.id] = u;
      }

      const nowIso = new Date().toISOString();
      const changed: SavedPlace[] = [];
      const nextPlaces = allPlacesRef.current.map((p) => {
        const u = byId[p.id];
        if (!u) return p;
        const updated: SavedPlace = {
          ...p,
          lat: u.lat,
          lng: u.lng,
          address: u.address || p.address,
          googlePlaceId: u.googlePlaceId ?? p.googlePlaceId,
          googleMapsUrl: u.googleMapsUrl ?? p.googleMapsUrl,
          rating: u.rating ?? p.rating,
          userRatingsTotal: u.userRatingsTotal ?? p.userRatingsTotal,
          priceLevel: u.priceLevel ?? p.priceLevel,
          openingHoursText: u.openingHoursText ?? p.openingHoursText,
          openingPeriods: u.openingPeriods !== undefined ? u.openingPeriods : p.openingPeriods,
          isOpen24Hours: u.isOpen24Hours ?? p.isOpen24Hours,
          businessStatus: u.businessStatus ?? p.businessStatus,
          websiteUrl: u.websiteUrl ?? p.websiteUrl,
          isReservable: u.isReservable ?? p.isReservable,
          servesVegetarianFood: u.servesVegetarianFood ?? p.servesVegetarianFood,
          primaryPlaceType: u.primaryPlaceType ?? p.primaryPlaceType,
          googlePlaceTypes: u.googlePlaceTypes ?? p.googlePlaceTypes,
          isEnriched: u.isEnriched ?? true,
          enrichedAt: u.enrichedAt ?? nowIso,
          needsGeocoding: false,
        };
        changed.push(updated);
        return updated;
      });

      const validCountByListId: Record<string, number> = {};
      for (const p of nextPlaces) {
        if (p.needsGeocoding) continue;
        for (const lid of p.listIds || []) {
          validCountByListId[lid] = (validCountByListId[lid] || 0) + 1;
        }
      }

      const nextLists = lists.map((l) => ({
        ...l,
        itemCount: validCountByListId[l.id] ?? l.itemCount,
      }));

      persistPlacesDelta(nextPlaces, changed);
      persistLists(nextLists);

      if (itineraries.length === 0) {
        const validOnly = nextPlaces.filter((p) => !p.needsGeocoding);
        const currentCfg = tripConfigRef.current;
        const area = filterPlacesByArea(
          validOnly,
          currentCfg.destinationCenter,
          currentCfg.destinationBounds,
          currentCfg.areaType || 'city',
          currentCfg.customPolygon
        );
        if (area.length > 0) {
          regenerateItineraryForArea(area, currentCfg, membersRef.current, enabledListIdsRef.current);
        }
      }
    },
    [
      allPlacesRef,
      lists,
      itineraries.length,
      tripConfigRef,
      membersRef,
      enabledListIdsRef,
      persistPlacesDelta,
      persistLists,
      regenerateItineraryForArea,
    ]
  );

  const handleExportBackup = useCallback(() => {
    const json = buildWorkspaceBackup({
      lists,
      places: allPlaces,
      members,
      tripConfig,
      itineraries: hydratedItineraries,
      savedTrips,
      savedDays,
      savedGroups,
      bookingCache,
    });
    downloadFile(
      json,
      `GoogleMapsTripsPlanner_Backup_${new Date().toISOString().split('T')[0]}.json`,
      'application/json'
    );
  }, [
    lists,
    allPlaces,
    members,
    tripConfig,
    hydratedItineraries,
    savedTrips,
    savedDays,
    savedGroups,
    bookingCache,
  ]);

  // R3-MAL-2 & R4-MAL-1/5: Authoritative workspace restore cancels background tasks,
  // locks snapshot against automatic re-optimization, and resets all optional fields cleanly.
  const handleImportBackup = useCallback(
    async (file: File) => {
      const text = await file.text();
      const backup = parseWorkspaceBackup(text);

      onBeforeWorkspaceReset();
      onLockItinerarySnapshot();
      setSelectedPlaceId(null);
      persistLists(backup.lists);
      persistPlaces(backup.places);
      if (backup.members.length > 0) persistMembers(backup.members);
      if (backup.tripConfig) {
        const normalized = normalizeTripConfig(backup.tripConfig);
        tripConfigRef.current = normalized;
        setTripConfig(normalized);
        void dbSet(DB_KEYS.TRIP_CONFIG, normalized);
      }
      if (Array.isArray(backup.itineraries)) {
        setItineraries(backup.itineraries);
        void dbSet(DB_KEYS.ITINERARIES, backup.itineraries);
      }

      const nextSavedTrips = Array.isArray(backup.savedTrips) ? backup.savedTrips : [];
      setSavedTrips(nextSavedTrips);
      void dbSet(DB_KEYS.SAVED_TRIPS, nextSavedTrips);

      const nextSavedDays = Array.isArray(backup.savedDays) ? backup.savedDays : [];
      setSavedDays(nextSavedDays);
      void dbSet(DB_KEYS.SAVED_DAYS, nextSavedDays);

      const nextSavedGroups = Array.isArray(backup.savedGroups) ? backup.savedGroups : [];
      persistSavedGroups(nextSavedGroups);

      const nextBookingCache =
        backup.bookingCache && typeof backup.bookingCache === 'object' ? backup.bookingCache : {};
      hydrateBookingCache(nextBookingCache);
      void dbSet(DB_KEYS.BOOKING_CACHE, nextBookingCache);

      setMustSeeRecalcPrompt(null);
    },
    [
      onBeforeWorkspaceReset,
      onLockItinerarySnapshot,
      setSelectedPlaceId,
      persistLists,
      persistPlaces,
      persistMembers,
      tripConfigRef,
      setTripConfig,
      setItineraries,
      setSavedTrips,
      setSavedDays,
      persistSavedGroups,
      hydrateBookingCache,
      setMustSeeRecalcPrompt,
    ]
  );

  return {
    syncSharedLists,
    handleAddSharedList,
    handleRemoveList,
    handleLoadTakeoutStarredAsset,
    handleUploadTakeoutFiles,
    handleRestoreDefaultLists,
    handleApplyGeocodedPlaces,
    handleExportBackup,
    handleImportBackup,
  };
}
