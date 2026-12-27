import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { APIProvider, useMapsLibrary } from '@vis.gl/react-google-maps';
import { Loader2, RefreshCw, AlertCircle, Star, X } from 'lucide-react';
import {
  BookingVerification,
  DayItinerary,
  GroupMember,
  ItineraryStop,
  MapListSource,
  SavedDaySnapshot,
  SavedGroupSnapshot,
  SavedPlace,
  SavedTripSnapshot,
  TripConfig,
} from './types/trip';
import {
  DEFAULT_SHARED_LISTS,
  DEFAULT_TRAVEL_GROUP,
  TAKEOUT_STARRED_ASSET_URL,
} from './data/defaultLists';
import {
  DB_KEYS,
  dbGet,
  dbGetAllPlaces,
  dbPutPlace,
  dbPutPlacesBatch,
  dbSet,
  subscribeStorageErrors,
} from './utils/localDb';
import { hydrateItinerariesStable } from './utils/itineraryHydration';
import { filterPlacesByArea } from './utils/spatialClusters';
import {
  ItineraryPlaceLocation,
  SavedMapCamera,
  findPlaceInItineraries,
} from './utils/mapAndItineraryHelpers';
import { evaluateMustSeeWarnings, optimizeGroupTrip } from './utils/tripOptimizer';
import { createInitialTripConfig, normalizeTripConfig } from './utils/tripConfigHelpers';
import { isPlaceMatchingAnchor, savedPlaceToAnchorLocation } from './utils/anchors';
import {
  reconcileLodgingListMetadata,
  reconcileLodgingListRoles,
} from './utils/mapsListClassifier';
import { ActiveTab, Navbar } from './components/Navbar';
import { DestinationSelector } from './components/DestinationSelector';
import { MapFocusPlaceRequest, MapView } from './components/MapView';
import {
  AnchorPickRequest,
  ItineraryFocusRequest,
  TripPlannerView,
} from './components/TripPlannerView';
import { SavedPlacesView } from './components/SavedPlacesView';
import { ItineraryTableView } from './components/ItineraryTableView';
import { GroupRosterView } from './components/GroupRosterView';
import { SavedItinerariesModal } from './components/SavedItinerariesModal';
import { SaveSnapshotModal } from './components/SaveSnapshotModal';
import { FixedStopModal, FixedStopTripDayOption } from './components/FixedStopModal';
import { TabErrorBoundary } from './components/TabErrorBoundary';
import { findFixedStopByPlaceId } from './utils/fixedStops';
import {
  DEFAULT_VISIBLE_TABLE_COLUMNS,
  TableColumnId,
  normalizeVisibleTableColumns,
} from './utils/itineraryCsvExport';
import { usePlacesEnrichment } from './hooks/usePlacesEnrichment';
import { useBookingVerification } from './hooks/useBookingVerification';
import { useSavedLibrary } from './hooks/useSavedLibrary';
import { useItineraryEditing } from './hooks/useItineraryEditing';
import { useCatalogActions } from './hooks/useCatalogActions';
import { MustSeeRecalcPromptState, useWorkspaceActions } from './hooks/useWorkspaceActions';
import { AppLanguage, LanguageProvider, useLanguage } from './i18n/LanguageContext';

const MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

function AppContent() {
  const { lang, tx } = useLanguage();
  const langRef = useRef<AppLanguage>(lang);
  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  const placesLib = useMapsLibrary('places');

  const [activeTab, setActiveTab] = useState<ActiveTab>('map');
  const [isBootstrapping, setIsBootstrapping] = useState<boolean>(true);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [syncBannerError, setSyncBannerError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const [lists, setLists] = useState<MapListSource[]>(DEFAULT_SHARED_LISTS);
  const [allPlaces, setAllPlaces] = useState<SavedPlace[]>([]);
  const [members, setMembers] = useState<GroupMember[]>(DEFAULT_TRAVEL_GROUP);
  const [tripConfig, setTripConfig] = useState<TripConfig>(createInitialTripConfig);
  const [itineraries, setItineraries] = useState<DayItinerary[]>([]);

  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const [focusPlaceRequest, setFocusPlaceRequest] = useState<MapFocusPlaceRequest | null>(null);
  const [savedMapCamera, setSavedMapCamera] = useState<SavedMapCamera | null>(null);
  const [itineraryFocusRequest, setItineraryFocusRequest] =
    useState<ItineraryFocusRequest | null>(null);
  const [activeDayNumber, setActiveDayNumber] = useState<number>(1);
  const [mapShowAllDays, setMapShowAllDays] = useState<boolean>(false);
  const [anchorPickRequest, setAnchorPickRequest] = useState<AnchorPickRequest | null>(null);
  const [fixedModalState, setFixedModalState] = useState<{
    place: SavedPlace;
    initialDateIso?: string;
    initialStartTime?: string;
    initialDurationMinutes?: number;
  } | null>(null);

  const [savedGroups, setSavedGroups] = useState<SavedGroupSnapshot[]>([]);
  const [tableVisibleColumns, setTableVisibleColumns] = useState<TableColumnId[]>(
    DEFAULT_VISIBLE_TABLE_COLUMNS
  );
  const [savedToast, setSavedToast] = useState<{
    text: string;
    tone: 'success' | 'error';
    showLibraryLink?: boolean;
  } | null>(null);

  // Refs to access latest collections inside async callbacks without stale closures
  const allPlacesRef = useRef<SavedPlace[]>(allPlaces);
  const tripConfigRef = useRef<TripConfig>(tripConfig);
  const membersRef = useRef<GroupMember[]>(members);
  const enabledListIdsRef = useRef<string[]>([]);
  const itinerariesRef = useRef<DayItinerary[]>(itineraries);
  const selectedPlaceIdRef = useRef<string | null>(selectedPlaceId);
  // R4-MAL-1: Protects loaded saved trips/days, imported backups, persisted reloads, and manually edited
  // timelines from being silently overwritten when background Google Places enrichment finishes.
  const itinerarySnapshotLockedRef = useRef<boolean>(false);

  const handleSelectMapPlace = useCallback((p: SavedPlace | null) => {
    setSelectedPlaceId(p ? p.id : null);
  }, []);

  const handleSaveMapCamera = useCallback((cam: SavedMapCamera) => {
    setSavedMapCamera(cam);
  }, []);

  const handleJumpToItineraryStop = useCallback((dayNumber: number, placeId: string) => {
    setActiveDayNumber(dayNumber);
    setMapShowAllDays(false);
    setItineraryFocusRequest({
      dayNumber,
      placeId,
      nonce: Date.now(),
    });
    setActiveTab('planner');
  }, []);

  // Keep shared activeDayNumber valid whenever itineraries are loaded, shortened, or regenerated
  useEffect(() => {
    if (itineraries.length === 0) return;
    if (!itineraries.some((d) => d.dayNumber === activeDayNumber)) {
      setActiveDayNumber(itineraries[0].dayNumber);
    }
  }, [itineraries, activeDayNumber]);

  const handleSelectPlannerDayNumber = useCallback((dayNumber: number) => {
    setActiveDayNumber(dayNumber);
    setMapShowAllDays(false);
  }, []);

  const handleSelectMapDayFilter = useCallback((filter: number | 'all') => {
    if (filter === 'all') {
      setMapShowAllDays(true);
    } else {
      setActiveDayNumber(filter);
      setMapShowAllDays(false);
    }
  }, []);

  const mapActiveDayFilter: number | 'all' = useMemo(() => {
    if (itineraries.length === 0) return 'all';
    if (mapShowAllDays) return 'all';
    const exists = itineraries.some((d) => d.dayNumber === activeDayNumber);
    return exists ? activeDayNumber : itineraries[0].dayNumber;
  }, [itineraries, mapShowAllDays, activeDayNumber]);

  const [mustSeeRecalcPrompt, setMustSeeRecalcPrompt] =
    useState<MustSeeRecalcPromptState | null>(null);

  const hasBundledStarredAsset = useMemo(
    () =>
      Boolean(
        TAKEOUT_STARRED_ASSET_URL &&
          DEFAULT_SHARED_LISTS.some((l) => l.id === 'list-starred-takeout')
      ),
    []
  );

  const hasCustomTakeoutReplacement = useMemo(() => {
    const defaultSharedIds = DEFAULT_SHARED_LISTS.filter(
      (l) => l.sourceType === 'shared_url'
    ).map((l) => l.id);
    if (defaultSharedIds.length === 0) return false;
    const currentIds = new Set(lists.map((l) => l.id));
    return !defaultSharedIds.every((id) => currentIds.has(id));
  }, [lists]);

  const [storageError, setStorageError] = useState<{
    isQuotaExceeded: boolean;
    message: string;
  } | null>(null);

  const [routesApiNotice, setRoutesApiNotice] = useState<'quota' | 'billing' | null>(null);

  useEffect(() => {
    const onRoutesError = (ev: Event) => {
      const detail = (ev as CustomEvent<{ reason?: string }>).detail;
      if (detail?.reason === 'quota' || detail?.reason === 'billing') {
        setRoutesApiNotice(detail.reason);
      }
    };
    const onRoutesRecovered = () => {
      setRoutesApiNotice(null);
    };
    window.addEventListener('gmp-routes-error', onRoutesError);
    window.addEventListener('gmp-routes-recovered', onRoutesRecovered);
    return () => {
      window.removeEventListener('gmp-routes-error', onRoutesError);
      window.removeEventListener('gmp-routes-recovered', onRoutesRecovered);
    };
  }, []);

  useEffect(() => {
    return subscribeStorageErrors((ev) => {
      setStorageError({
        isQuotaExceeded: ev.isQuotaExceeded,
        message: ev.message,
      });
    });
  }, []);

  const toastTimerRef = useRef<number | null>(null);
  const showQuickToast = useCallback(
    (
      text: string,
      tone: 'success' | 'error' = 'success',
      options?: { showLibraryLink?: boolean }
    ) => {
      setSavedToast({ text, tone, showLibraryLink: Boolean(options?.showLibraryLink) });
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = window.setTimeout(
        () => setSavedToast(null),
        tone === 'error' ? 5500 : 3800
      );
    },
    []
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    allPlacesRef.current = allPlaces;
  }, [allPlaces]);

  useEffect(() => {
    tripConfigRef.current = tripConfig;
  }, [tripConfig]);

  useEffect(() => {
    membersRef.current = members;
  }, [members]);

  useEffect(() => {
    itinerariesRef.current = itineraries;
  }, [itineraries]);

  useEffect(() => {
    selectedPlaceIdRef.current = selectedPlaceId;
  }, [selectedPlaceId]);

  const enabledListIds = useMemo(
    () => lists.filter((l) => l.enabled).map((l) => l.id),
    [lists]
  );

  useEffect(() => {
    enabledListIdsRef.current = enabledListIds;
  }, [enabledListIds]);

  const areaPlaces = useMemo(() => {
    return filterPlacesByArea(
      allPlaces,
      tripConfig.destinationCenter,
      tripConfig.destinationBounds,
      tripConfig.areaType || 'city',
      tripConfig.customPolygon
    );
  }, [
    allPlaces,
    tripConfig.destinationCenter,
    tripConfig.destinationBounds,
    tripConfig.areaType,
    tripConfig.customPolygon,
  ]);

  // Single source of truth lookup + hydrated itineraries (ARC-3)
  const placesById = useMemo(() => {
    const map = new Map<string, SavedPlace>();
    for (const p of allPlaces) {
      map.set(p.id, p);
    }
    return map;
  }, [allPlaces]);

  const prevHydratedItinerariesRef = useRef<DayItinerary[] | null>(null);
  const hydratedItineraries = useMemo(() => {
    const next = hydrateItinerariesStable(
      itineraries,
      placesById,
      prevHydratedItinerariesRef.current
    );
    prevHydratedItinerariesRef.current = next;
    return next;
  }, [itineraries, placesById]);

  const mustSeeWarnings = useMemo(
    () => evaluateMustSeeWarnings(areaPlaces, members, tripConfig, hydratedItineraries),
    [areaPlaces, members, tripConfig, hydratedItineraries]
  );

  // Full collection replace in IndexedDB `places_by_id` (used for sync/import/restore)
  const persistPlaces = useCallback((next: SavedPlace[]) => {
    allPlacesRef.current = next;
    setAllPlaces(next);
    void dbPutPlacesBatch(next, true);
  }, []);

  // Incremental batch upsert in IndexedDB `places_by_id` (used for enrichment/geocoding/remap)
  const persistPlacesDelta = useCallback((nextAll: SavedPlace[], changedPlaces: SavedPlace[]) => {
    allPlacesRef.current = nextAll;
    setAllPlaces(nextAll);
    if (changedPlaces.length > 0) {
      void dbPutPlacesBatch(changedPlaces, false);
    }
  }, []);

  // O(1) single-record write in IndexedDB `places_by_id` (used for vote/role/manual booking/Maps add)
  const persistSinglePlace = useCallback((nextAll: SavedPlace[], updatedPlace: SavedPlace) => {
    allPlacesRef.current = nextAll;
    setAllPlaces(nextAll);
    void dbPutPlace(updatedPlace);
  }, []);

  const persistLists = useCallback((next: MapListSource[]) => {
    setLists(next);
    void dbSet(DB_KEYS.LISTS, next);
  }, []);

  const persistMembers = useCallback((next: GroupMember[]) => {
    membersRef.current = next;
    setMembers(next);
    void dbSet(DB_KEYS.MEMBERS, next);
  }, []);

  const persistSavedGroups = useCallback((next: SavedGroupSnapshot[]) => {
    setSavedGroups(next);
    void dbSet(DB_KEYS.SAVED_GROUPS, next);
  }, []);

  const lockItinerarySnapshot = useCallback(() => {
    itinerarySnapshotLockedRef.current = true;
  }, []);

  const unlockItinerarySnapshot = useCallback(() => {
    itinerarySnapshotLockedRef.current = false;
  }, []);

  const updateItinerariesPersist = useCallback((next: DayItinerary[]) => {
    itinerarySnapshotLockedRef.current = true;
    itinerariesRef.current = next;
    setItineraries(next);
    void dbSet(DB_KEYS.ITINERARIES, next);
  }, []);

  const handleChangeTableVisibleColumns = useCallback((cols: TableColumnId[]) => {
    const normalized = normalizeVisibleTableColumns(cols);
    setTableVisibleColumns(normalized);
    void dbSet(DB_KEYS.TABLE_VISIBLE_COLUMNS, normalized);
  }, []);

  const handleResetTableColumns = useCallback(() => {
    setTableVisibleColumns([...DEFAULT_VISIBLE_TABLE_COLUMNS]);
  }, []);

  const regenerateItineraryForArea = useCallback(
    (
      placesForArea: SavedPlace[],
      nextConfig: TripConfig,
      activeMembers: GroupMember[] = membersRef.current,
      activeEnabledIds: string[] = enabledListIdsRef.current
    ): DayItinerary[] => {
      itinerarySnapshotLockedRef.current = false;
      const normalized = normalizeTripConfig({
        ...nextConfig,
        enabledListIds: activeEnabledIds,
      });
      const plan = optimizeGroupTrip(
        placesForArea,
        activeMembers,
        normalized,
        itinerariesRef.current
      );
      tripConfigRef.current = normalized;
      itinerariesRef.current = plan;
      setTripConfig(normalized);
      setItineraries(plan);
      void dbSet(DB_KEYS.TRIP_CONFIG, normalized);
      void dbSet(DB_KEYS.ITINERARIES, plan);
      return plan;
    },
    []
  );

  const handleAddPlaceFromMap = useCallback(
    (newPlace: SavedPlace): SavedPlace => {
      const existing = allPlacesRef.current.find(
        (p) =>
          (newPlace.googlePlaceId && p.googlePlaceId === newPlace.googlePlaceId) ||
          p.id === newPlace.id
      );
      if (existing) {
        return existing;
      }

      const nextAllPlaces = [newPlace, ...allPlacesRef.current];
      persistSinglePlace(nextAllPlaces, newPlace);

      const primaryListId = newPlace.listIds[0] || 'list-manual-map';
      const primaryListName =
        newPlace.listNames[0] || tx('Salvati da Mappa', 'Saved from Map');
      const listExists = lists.some((l) => l.id === primaryListId);
      const nextLists: MapListSource[] = listExists
        ? lists.map((l) =>
            l.id === primaryListId
              ? { ...l, enabled: true, itemCount: l.itemCount + 1 }
              : l
          )
        : [
            ...lists,
            {
              id: primaryListId,
              label: primaryListName,
              color: '#059669',
              listType: 'custom',
              sourceType: 'takeout_json',
              defaultRole: newPlace.role,
              defaultCategory: newPlace.category,
              defaultIcon: newPlace.customIcon || 'flag',
              enabled: true,
              itemCount: 1,
            },
          ];
      persistLists(nextLists);

      showQuickToast(
        tx(
          `«${newPlace.title}» aggiunto a «${primaryListName}».`,
          `"${newPlace.title}" added to "${primaryListName}".`
        )
      );
      return newPlace;
    },
    [lists, persistSinglePlace, persistLists, showQuickToast, tx]
  );

  const handleOptimizeForMustSee = useCallback(
    (
      placeId: string
    ): {
      placed: ItineraryPlaceLocation | null;
      warningReason?: string;
    } => {
      const latestCfg = tripConfigRef.current;
      const nextExcluded = (latestCfg.excludedPlaceIds || []).filter((id) => id !== placeId);
      const nextCfg: TripConfig = {
        ...latestCfg,
        excludedPlaceIds: nextExcluded,
      };
      const freshArea = filterPlacesByArea(
        allPlacesRef.current,
        nextCfg.destinationCenter,
        nextCfg.destinationBounds,
        nextCfg.areaType || 'city',
        nextCfg.customPolygon
      );
      const nextPlan = regenerateItineraryForArea(
        freshArea,
        nextCfg,
        membersRef.current,
        enabledListIdsRef.current
      );
      const placed = findPlaceInItineraries(nextPlan, placeId);
      if (placed) {
        return { placed };
      }
      const warnings = evaluateMustSeeWarnings(
        freshArea,
        membersRef.current,
        nextCfg,
        nextPlan
      );
      const matchWarning = warnings.find((w) => w.placeId === placeId);
      return {
        placed: null,
        warningReason: matchWarning?.reason,
      };
    },
    [regenerateItineraryForArea]
  );

  const handleReoptimizeAfterEnrich = useCallback(
    (nextAllPlaces: SavedPlace[]) => {
      if (itinerarySnapshotLockedRef.current) return;
      const latestCfg = tripConfigRef.current;
      const freshArea = filterPlacesByArea(
        nextAllPlaces,
        latestCfg.destinationCenter,
        latestCfg.destinationBounds,
        latestCfg.areaType || 'city',
        latestCfg.customPolygon
      );
      regenerateItineraryForArea(freshArea, latestCfg);
    },
    [regenerateItineraryForArea]
  );

  const { openingHoursStatus, verifyTripOpeningHours, cancelPendingVerification } =
    usePlacesEnrichment({
      placesLib,
      activeTab,
      areaPlaces,
      tripConfig,
      itineraries,
      allPlacesRef,
      tripConfigRef,
      membersRef,
      enabledListIdsRef,
      isSnapshotLockedRef: itinerarySnapshotLockedRef,
      onPersistPlacesBatch: persistPlacesDelta,
      onReoptimizeWithFreshPlaces: handleReoptimizeAfterEnrich,
    });

  const {
    bookingCache,
    bookingProgress,
    hydrateBookingCache,
    cancelPendingBookingChecks,
    handleVerifyBookingPlaces,
    handleSetManualBookingStatus,
  } = useBookingVerification({
    allPlacesRef,
    tripConfigRef,
    langRef,
    onPersistPlacesBatch: persistPlacesDelta,
    onPersistSinglePlace: persistSinglePlace,
    showQuickToast,
  });

  // Unified background-task cancellation coordinator (R4-MAL-1, R4-MAL-4, R4-MAL-5)
  const cancelAllBackgroundTasks = useCallback(() => {
    cancelPendingVerification();
    cancelPendingBookingChecks();
    setFocusPlaceRequest(null);
  }, [cancelPendingVerification, cancelPendingBookingChecks]);

  const handleBeforeLoadSnapshot = useCallback(() => {
    cancelAllBackgroundTasks();
    itinerarySnapshotLockedRef.current = true;
  }, [cancelAllBackgroundTasks]);

  const {
    savedTrips,
    savedDays,
    setSavedTrips,
    setSavedDays,
    showSavedLibraryModal,
    setShowSavedLibraryModal,
    saveDialogState,
    setSaveDialogState,
    handleOpenSaveTripModal,
    handleOpenSaveDayModal,
    handleConfirmSaveSnapshot,
    handleLoadSavedTrip,
    handleLoadSavedDay,
    handleRenameSavedTrip,
    handleRenameSavedDay,
    handleDeleteSavedTrip,
    handleDeleteSavedDay,
    handleExportSavedTripJson,
    handleExportSavedDayJson,
    handleImportSavedJsonFile,
  } = useSavedLibrary({
    lang,
    tx,
    tripConfig,
    tripConfigRef,
    itineraries,
    hydratedItineraries,
    placesById,
    onBeforeLoadSnapshot: handleBeforeLoadSnapshot,
    setTripConfig,
    setItineraries,
    setSelectedPlaceId,
    setActiveTab,
    showQuickToast,
  });

  const {
    syncSharedLists,
    handleAddSharedList,
    handleRemoveList,
    handleLoadTakeoutStarredAsset,
    handleUploadTakeoutFiles,
    handleRestoreDefaultLists,
    handleApplyGeocodedPlaces,
    handleExportBackup,
    handleImportBackup,
  } = useCatalogActions({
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
    onBeforeWorkspaceReset: cancelAllBackgroundTasks,
    onLockItinerarySnapshot: lockItinerarySnapshot,
    onUnlockItinerarySnapshot: unlockItinerarySnapshot,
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
  });

  const {
    pendingManualMove,
    dismissPendingManualMove,
    confirmPendingManualMove,
    handleReorderStop,
    handleMoveStop,
    handleMoveStopToDay,
    handleRemoveStopFromTrip,
    handleMoveStopToAnotherDay,
    handleCancelMiddayBreakInDay,
    handleRestoreStop,
    handleReplaceStopInDay,
    handleSaveMapsPlaceAndReplaceStop,
    handleRestoreReplacedStop,
    handleAddStopToDay,
    handleAddHypothesisToDay,
    handleRemoveHypothesisStop,
    handleAdjustDuration,
  } = useItineraryEditing({
    lang,
    tx,
    itineraries,
    lists,
    allPlacesRef,
    tripConfigRef,
    setTripConfig,
    updateItinerariesPersist,
    persistSinglePlace,
    persistLists,
    showQuickToast,
  });

  // Initial load from IndexedDB -> auto-sync on first launch if local DB is empty
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [
          savedLists,
          savedPlaces,
          savedMembers,
          savedConfig,
          savedItineraries,
          savedSyncAt,
          loadedSavedTrips,
          loadedSavedDays,
          loadedSavedGroups,
          loadedBookingCache,
          loadedTableVisibleColumns,
        ] = await Promise.all([
          dbGet<MapListSource[]>(DB_KEYS.LISTS),
          dbGetAllPlaces(),
          dbGet<GroupMember[]>(DB_KEYS.MEMBERS),
          dbGet<TripConfig>(DB_KEYS.TRIP_CONFIG),
          dbGet<DayItinerary[]>(DB_KEYS.ITINERARIES),
          dbGet<string>(DB_KEYS.LAST_SYNC_AT),
          dbGet<SavedTripSnapshot[]>(DB_KEYS.SAVED_TRIPS),
          dbGet<SavedDaySnapshot[]>(DB_KEYS.SAVED_DAYS),
          dbGet<SavedGroupSnapshot[]>(DB_KEYS.SAVED_GROUPS),
          dbGet<Record<string, BookingVerification>>(DB_KEYS.BOOKING_CACHE),
          dbGet<TableColumnId[]>(DB_KEYS.TABLE_VISIBLE_COLUMNS),
        ]);

        if (!active) return;

        if (loadedTableVisibleColumns) {
          setTableVisibleColumns(normalizeVisibleTableColumns(loadedTableVisibleColumns));
        }

        const rawEffectiveLists =
          savedLists && savedLists.length > 0 ? savedLists : DEFAULT_SHARED_LISTS;
        const { lists: effectiveLists, changed: lodgingListMetaChanged } =
          reconcileLodgingListMetadata(rawEffectiveLists);
        const effectiveMembers =
          savedMembers && savedMembers.length > 0 ? savedMembers : DEFAULT_TRAVEL_GROUP;

        setLists(effectiveLists);
        if (lodgingListMetaChanged && savedLists && savedLists.length > 0) {
          void dbSet(DB_KEYS.LISTS, effectiveLists);
        }
        membersRef.current = effectiveMembers;
        setMembers(effectiveMembers);
        if (savedSyncAt) setLastSyncedAt(savedSyncAt);
        if (Array.isArray(loadedSavedTrips)) setSavedTrips(loadedSavedTrips);
        if (Array.isArray(loadedSavedDays)) setSavedDays(loadedSavedDays);
        if (Array.isArray(loadedSavedGroups)) setSavedGroups(loadedSavedGroups);
        if (loadedBookingCache && typeof loadedBookingCache === 'object') {
          hydrateBookingCache(loadedBookingCache);
        }

        if (savedPlaces && savedPlaces.length > 0) {
          const { places: reconciledPlaces, changedPlaces: lodgingRoleChanges } =
            reconcileLodgingListRoles(savedPlaces, effectiveLists);
          if (lodgingRoleChanges.length > 0) {
            void dbPutPlacesBatch(lodgingRoleChanges, false);
          }
          allPlacesRef.current = reconciledPlaces;
          setAllPlaces(reconciledPlaces);
          if (savedConfig) {
            const normalizedCfg = normalizeTripConfig(savedConfig);
            tripConfigRef.current = normalizedCfg;
            setTripConfig(normalizedCfg);

            const hasValidDates =
              Array.isArray(savedItineraries) &&
              savedItineraries.length > 0 &&
              savedItineraries.every(
                (d) =>
                  Boolean(d?.dateIso) &&
                  typeof d.weekday === 'number' &&
                  Array.isArray(d.stops) &&
                  d.stops.every(
                    (s) =>
                      Boolean(s?.place) &&
                      Number.isFinite(s.place.lat) &&
                      Number.isFinite(s.place.lng)
                  )
              );

            if (hasValidDates) {
              // Preserve restored persisted itinerary from silent background re-optimization (R4-MAL-1)
              itinerarySnapshotLockedRef.current = true;
              itinerariesRef.current = savedItineraries;
              setItineraries(savedItineraries);
            } else {
              itinerarySnapshotLockedRef.current = false;
              const area = filterPlacesByArea(
                reconciledPlaces,
                normalizedCfg.destinationCenter,
                normalizedCfg.destinationBounds,
                normalizedCfg.areaType || 'city',
                normalizedCfg.customPolygon
              );
              const freshPlan = optimizeGroupTrip(area, effectiveMembers, {
                ...normalizedCfg,
                enabledListIds: effectiveLists.filter((l) => l.enabled).map((l) => l.id),
              });
              itinerariesRef.current = freshPlan;
              setItineraries(freshPlan);
              void dbSet(DB_KEYS.TRIP_CONFIG, normalizedCfg);
              void dbSet(DB_KEYS.ITINERARIES, freshPlan);
            }
          }
          setIsBootstrapping(false);
        } else {
          setIsBootstrapping(false);
          if (effectiveLists.length === 0) {
            setActiveTab('places');
          } else {
            await syncSharedLists(effectiveLists, [], true);
          }
        }
      } catch (err) {
        console.error('Bootstrap error:', err);
        setIsBootstrapping(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [syncSharedLists, hydrateBookingCache, setSavedTrips, setSavedDays]);

  const {
    handleSelectCustomPlace,
    handlePlanFromVisibleArea,
    handleApplyCustomPolygon,
    handleClearCustomPolygon,
    handleUpdateConfig,
    handleUpdateDates,
    handleUpdateDayOverride,
    handleResetDayOverride,
    handleApplyAnchorLocation,
    handleRequestPickAnchorOnMap,
    handleResetGlobalDefaults,
    handleUpsertFixedStop,
    handleRemoveFixedStop,
    handleCompleteAnchorPick,
    handleCancelAnchorPick,
    handleOptimizeSingleDay,
    handleToggleLockDay,
    handleToggleLockStopDuration,
    handleAddOrMovePlaceFromMap,
    handleToggleListEnabled,
    handleChangePlaceRole,
    applyGroupChangeAndReoptimize,
    handleSaveCurrentGroup,
    handleLoadSavedGroup,
    handleDeleteSavedGroup,
    handleImportSavedGroup,
    handleResetGroupToDefault,
    handleVote,
    handleEnrichAreaPlaces,
  } = useWorkspaceActions({
    lang,
    langRef,
    tx,
    lists,
    allPlaces,
    areaPlaces,
    members,
    savedGroups,
    tripConfig,
    itineraries,
    enabledListIds,
    activeDayNumber,
    anchorPickRequest,
    allPlacesRef,
    tripConfigRef,
    membersRef,
    enabledListIdsRef,
    itinerariesRef,
    itinerarySnapshotLockedRef,
    cancelAllBackgroundTasks,
    setActiveTab,
    setSelectedPlaceId,
    setTripConfig,
    setItineraries,
    setAnchorPickRequest,
    setMustSeeRecalcPrompt,
    persistLists,
    persistMembers,
    persistSavedGroups,
    persistPlacesDelta,
    persistSinglePlace,
    regenerateItineraryForArea,
    showQuickToast,
    onResetTableColumns: handleResetTableColumns,
  });

  const tripDateOptions = useMemo<FixedStopTripDayOption[]>(
    () =>
      hydratedItineraries.map((d) => ({
        dateIso: d.dateIso,
        dayNumber: d.dayNumber,
        label: d.date,
      })),
    [hydratedItineraries]
  );

  const findCurrentScheduledSlotForPlace = useCallback(
    (placeId: string) => {
      for (const day of hydratedItineraries) {
        const match = day.stops.find(
          (s) =>
            !s.removedState &&
            !s.anchorKind &&
            (s.placeId === placeId || s.place.id === placeId)
        );
        if (match) {
          return {
            dayNumber: day.dayNumber,
            dateIso: day.dateIso,
            arrivalTime: match.arrivalTime,
            departureTime: match.departureTime,
            durationMinutes: match.durationMinutes,
          };
        }
      }
      return null;
    },
    [hydratedItineraries]
  );

  const handleOpenFixedStopModal = useCallback(
    (
      place: SavedPlace,
      prefill?: {
        dateIso?: string;
        startTime?: string;
        durationMinutes?: number;
      }
    ) => {
      const existing = findFixedStopByPlaceId(tripConfigRef.current.fixedStops, place.id);
      const scheduled = findCurrentScheduledSlotForPlace(place.id);
      const activeDay = hydratedItineraries.find((d) => d.dayNumber === activeDayNumber);
      setFixedModalState({
        place,
        initialDateIso:
          existing?.dateIso ||
          prefill?.dateIso ||
          scheduled?.dateIso ||
          activeDay?.dateIso ||
          hydratedItineraries[0]?.dateIso ||
          tripConfigRef.current.startDate,
        initialStartTime:
          existing?.startTime || prefill?.startTime || scheduled?.arrivalTime || '10:00',
        initialDurationMinutes:
          existing?.durationMinutes ||
          prefill?.durationMinutes ||
          scheduled?.durationMinutes ||
          place.suggestedDurationMinutes ||
          60,
      });
    },
    [activeDayNumber, findCurrentScheduledSlotForPlace, hydratedItineraries]
  );

  const fixedModalCurrentSlot = useMemo(() => {
    if (!fixedModalState) return null;
    return findCurrentScheduledSlotForPlace(fixedModalState.place.id);
  }, [fixedModalState, findCurrentScheduledSlotForPlace]);

  const handleQuickLockStop = useCallback(
    (dayDateIso: string, stop: ItineraryStop, displayedStartTime?: string) => {
      if (stop.anchorKind || stop.removedState) return;
      const startTime =
        displayedStartTime && /^\d{2}:\d{2}$/.test(displayedStartTime)
          ? displayedStartTime
          : stop.arrivalTime;
      handleOpenFixedStopModal(stop.place, {
        dateIso: dayDateIso,
        startTime,
        durationMinutes: stop.durationMinutes,
      });
    },
    [handleOpenFixedStopModal]
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <Navbar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        totalPlacesCount={allPlaces.length}
        activeAreaPlacesCount={areaPlaces.length}
        tripTitle={tripConfig.destination}
      />

      {!MAPS_API_KEY && (
        <div
          role="status"
          className="bg-amber-50 border-b border-amber-200 px-4 py-2.5 text-xs text-amber-950 print:hidden"
        >
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-start sm:items-center gap-2">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5 sm:mt-0" />
              <span>
                {tx(
                  'Chiave Google Maps non configurata: imposta VITE_GOOGLE_MAPS_API_KEY nei Secrets di AI Studio (o nel file .env locale) abilitando Maps JavaScript API, Places API (New) e Routes API per usare mappa, ricerca città e orari. Puoi comunque già importare Takeout o link condivisi.',
                  'Google Maps API key not configured: set VITE_GOOGLE_MAPS_API_KEY in AI Studio Secrets (or local .env) with Maps JavaScript API, Places API (New), and Routes API enabled to unlock the map, city search, and opening hours. You can already import Takeout or shared links.'
                )}
              </span>
            </div>
          </div>
        </div>
      )}

      {routesApiNotice && (
        <div
          role="status"
          className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-xs text-amber-950 print:hidden"
        >
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                {routesApiNotice === 'quota'
                  ? tx(
                      'Google Routes API ha raggiunto il limite giornaliero di richieste sul progetto Google Cloud attivo: i numeri di linea e le fermate live torneranno disponibili al ripristino della quota o aumentando il limite del progetto.',
                      'Google Routes API reached its daily request limit on the active Google Cloud project: live transit line numbers and stops will resume once quota resets or project quota is increased.'
                    )
                  : tx(
                      'Google Routes API non è autorizzata per la chiave attiva (verifica Routes API e fatturazione su Google Cloud): le tratte mostrano percorsi stimati senza numero di linea.',
                      'Google Routes API is not authorized for the active key (check Routes API and billing in Google Cloud): legs are shown as estimates without line numbers.'
                    )}{' '}
                <a
                  href="https://developers.google.com/maps/documentation/routes/usage-and-billing"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline font-semibold text-amber-950 hover:text-amber-800"
                >
                  {tx('Dettagli quota', 'Quota details')}
                </a>
              </span>
            </div>
            <button
              type="button"
              onClick={() => setRoutesApiNotice(null)}
              className="text-amber-800 underline hover:text-amber-950 cursor-pointer shrink-0 font-semibold"
            >
              {tx('Chiudi', 'Close')}
            </button>
          </div>
        </div>
      )}

      {storageError && (
        <div
          role="alert"
          className="bg-amber-50 border-b border-amber-300 px-4 py-2.5 text-xs font-semibold text-amber-950 print:hidden"
        >
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                {storageError.isQuotaExceeded
                  ? tx(
                      'Spazio locale del browser esaurito (IndexedDB): le ultime modifiche potrebbero non essere salvate. Esporta un backup JSON o libera spazio.',
                      'Browser local storage quota exceeded (IndexedDB): recent changes may not be saved. Export a JSON backup or free up space.'
                    )
                  : tx(
                      `Errore nel salvataggio locale del browser (${storageError.message}). Esporta un backup JSON per sicurezza.`,
                      `Browser local storage save error (${storageError.message}). Export a JSON backup to keep your data safe.`
                    )}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setStorageError(null)}
              className="text-amber-800 underline hover:text-amber-950 cursor-pointer shrink-0"
            >
              {tx('Chiudi', 'Close')}
            </button>
          </div>
        </div>
      )}

      {savedToast && (
        <div
          className={`border-b px-4 py-2 text-xs font-semibold print:hidden ${
            savedToast.tone === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-900'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-2">
            <span>{savedToast.text}</span>
            {savedToast.tone === 'success' && savedToast.showLibraryLink ? (
              <button
                type="button"
                onClick={() => setShowSavedLibraryModal(true)}
                className="text-emerald-700 underline hover:text-emerald-950 cursor-pointer shrink-0"
              >
                {tx('Apri Salvati', 'Open Saved')}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setSavedToast(null)}
                className={`${
                  savedToast.tone === 'error'
                    ? 'text-rose-700 hover:text-rose-950'
                    : 'text-emerald-700 hover:text-emerald-950'
                } underline cursor-pointer shrink-0`}
              >
                {tx('Chiudi', 'Close')}
              </button>
            )}
          </div>
        </div>
      )}

      <DestinationSelector
        activeDestination={tripConfig.destination}
        activeAreaType={tripConfig.areaType || 'city'}
        startDate={tripConfig.startDate}
        endDate={tripConfig.endDate}
        activeAreaPlacesCount={areaPlaces.length}
        onSelectCustomPlace={handleSelectCustomPlace}
        onOpenPlannerDates={() => setActiveTab('planner')}
      />

      {/* Non-intrusive Must-see Recalculation Prompt Banner (synced across Itinerary & Map) */}
      {mustSeeRecalcPrompt && itineraries.length > 0 && (
        <div className="bg-emerald-50 border-b border-emerald-200 px-4 py-2.5 print:hidden">
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-emerald-950">
            <div className="flex items-center gap-2 min-w-0">
              <Star
                className={`w-4 h-4 shrink-0 ${
                  mustSeeRecalcPrompt.isNowMustSee
                    ? 'text-emerald-600 fill-emerald-600'
                    : 'text-slate-500'
                }`}
              />
              <span className="truncate">
                <strong>
                  {mustSeeRecalcPrompt.isNowMustSee
                    ? tx(
                        `Must-see attivato per «${mustSeeRecalcPrompt.placeTitle}»`,
                        `Must-see enabled for "${mustSeeRecalcPrompt.placeTitle}"`
                      )
                    : tx(
                        `Must-see rimosso da «${mustSeeRecalcPrompt.placeTitle}»`,
                        `Must-see removed from "${mustSeeRecalcPrompt.placeTitle}"`
                      )}
                </strong>{' '}
                —{' '}
                {tx(
                  `Vuoi ricalcolare il Giorno ${mustSeeRecalcPrompt.dayNumber} per aggiornare percorso e priorità?`,
                  `Do you want to recalculate Day ${mustSeeRecalcPrompt.dayNumber} to update route and priorities?`
                )}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  const targetIdx = itineraries.findIndex(
                    (d) => d.dayNumber === mustSeeRecalcPrompt.dayNumber
                  );
                  const safeIdx = targetIdx >= 0 ? targetIdx : 0;
                  handleOptimizeSingleDay(safeIdx);
                  setMustSeeRecalcPrompt(null);
                  const resolvedDayNum =
                    itineraries[safeIdx]?.dayNumber || mustSeeRecalcPrompt.dayNumber;
                  showQuickToast(
                    tx(
                      `Giorno ${resolvedDayNum} ricalcolato con i Must-see aggiornati.`,
                      `Day ${resolvedDayNum} recalculated with updated Must-sees.`
                    )
                  );
                }}
                className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer transition-colors"
              >
                {tx(
                  `Ricalcola Giorno ${mustSeeRecalcPrompt.dayNumber}`,
                  `Recalculate Day ${mustSeeRecalcPrompt.dayNumber}`
                )}
              </button>
              {itineraries.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    const latestCfg = tripConfigRef.current;
                    const freshArea = filterPlacesByArea(
                      allPlacesRef.current,
                      latestCfg.destinationCenter,
                      latestCfg.destinationBounds,
                      latestCfg.areaType || 'city',
                      latestCfg.customPolygon
                    );
                    regenerateItineraryForArea(
                      freshArea,
                      latestCfg,
                      membersRef.current,
                      enabledListIdsRef.current
                    );
                    setMustSeeRecalcPrompt(null);
                    showQuickToast(
                      tx(
                        'Intero viaggio riottimizzato con i Must-see aggiornati.',
                        'Entire trip re-optimized with updated Must-sees.'
                      )
                    );
                  }}
                  className="px-2.5 py-1 rounded-lg bg-white hover:bg-emerald-100/70 text-emerald-900 border border-emerald-300 font-semibold cursor-pointer transition-colors"
                >
                  {tx('Ottimizza tutto il viaggio', 'Optimize entire trip')}
                </button>
              )}
              <button
                type="button"
                onClick={() => setMustSeeRecalcPrompt(null)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-emerald-800 hover:bg-emerald-100 font-semibold cursor-pointer"
                title={tx(
                  "Mantieni l'ordine attuale senza ricalcolare",
                  'Keep the current order without recalculating'
                )}
              >
                <X className="w-3.5 h-3.5" />
                <span>{tx('Mantieni così', 'Keep as is')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Initial Sync or Error Banner */}
      {(isBootstrapping || (isSyncing && allPlaces.length === 0)) && (
        <div className="bg-blue-50 border-b border-blue-200 px-4 py-3">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-3 text-xs text-blue-900">
            <div className="flex items-center gap-2.5">
              <Loader2 className="w-4 h-4 animate-spin text-blue-600 shrink-0" />
              <span className="font-semibold">
                {tx(
                  'Sincronizzazione live delle liste condivise di Google Maps in corso...',
                  'Live sync of shared Google Maps lists in progress...'
                )}
              </span>
            </div>
            <span className="text-blue-700 hidden sm:inline">
              {tx(
                'Verranno salvate in locale (IndexedDB) per caricamenti istantanei.',
                'They will be saved locally (IndexedDB) for instant loading.'
              )}
            </span>
          </div>
        </div>
      )}

      {syncBannerError && (
        <div className="bg-rose-50 border-b border-rose-200 px-4 py-2.5">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-3 text-xs text-rose-800">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{syncBannerError}</span>
            </div>
            <button
              type="button"
              onClick={() => void syncSharedLists(lists, allPlaces, allPlaces.length === 0)}
              className="px-2.5 py-1 rounded bg-rose-600 text-white font-semibold hover:bg-rose-700 flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" /> {tx('Riprova', 'Retry')}
            </button>
          </div>
        </div>
      )}

      {/* Active Workspace Tab */}
      <main className="flex-1 flex flex-col">
        {activeTab === 'map' && !isBootstrapping && !isSyncing && allPlaces.length === 0 && (
          <div className="bg-blue-50 border-b border-blue-200 px-4 py-2.5 print:hidden">
            <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-blue-950">
              <span>
                {tx(
                  'Nessun luogo ancora importato: carica il tuo Google Takeout oppure collega almeno un link condiviso di Google Maps per visualizzare i pin sulla mappa.',
                  'No places imported yet: upload your Google Takeout archive or link at least one shared Google Maps list to display pins on the map.'
                )}
              </span>
              <button
                type="button"
                onClick={() => setActiveTab('places')}
                className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold cursor-pointer shrink-0 self-start sm:self-auto"
              >
                {tx('Importa luoghi', 'Import places')}
              </button>
            </div>
          </div>
        )}
        {activeTab === 'map' && (
          <TabErrorBoundary tabNameIt="Mappa" tabNameEn="Map" lang={lang}>
            <MapView
              allPlaces={allPlaces}
              areaPlaces={areaPlaces}
              lists={lists}
              itineraries={hydratedItineraries}
              members={members}
              center={tripConfig.destinationCenter}
              bounds={tripConfig.destinationBounds}
              savedCamera={savedMapCamera}
              onSaveCamera={handleSaveMapCamera}
              customPolygon={tripConfig.customPolygon}
              selectedPlaceId={selectedPlaceId}
              focusPlaceRequest={focusPlaceRequest}
              activeDayFilter={mapActiveDayFilter}
              onSelectDayFilter={handleSelectMapDayFilter}
              anchorPickRequest={anchorPickRequest}
              onCompleteAnchorPick={handleCompleteAnchorPick}
              onCancelAnchorPick={handleCancelAnchorPick}
              onSelectPlace={handleSelectMapPlace}
              onVote={handleVote}
              onChangePlaceRole={handleChangePlaceRole}
              onPlanFromVisibleArea={handlePlanFromVisibleArea}
              onApplyCustomPolygon={handleApplyCustomPolygon}
              onClearCustomPolygon={handleClearCustomPolygon}
              onAddPlaceFromMap={handleAddPlaceFromMap}
              onOptimizeForMustSee={handleOptimizeForMustSee}
              onJumpToItineraryStop={handleJumpToItineraryStop}
              fixedStops={tripConfig.fixedStops || []}
              lockedDayDates={tripConfig.lockedDayDates || []}
              onOpenFixedStopModal={(place) => handleOpenFixedStopModal(place)}
              onAddOrMovePlaceToDay={handleAddOrMovePlaceFromMap}
              globalBaseLocation={tripConfig.dailyAnchors?.baseLocation || null}
              onSetPlaceAsGlobalBase={(place) => {
                if (!isPlaceMatchingAnchor(place, tripConfigRef.current.dailyAnchors?.baseLocation)) {
                  handleApplyAnchorLocation('global', 'base', savedPlaceToAnchorLocation(place));
                }
                setActiveTab('planner');
              }}
            />
          </TabErrorBoundary>
        )}

        {activeTab === 'planner' && (
          <TabErrorBoundary tabNameIt="Itinerario" tabNameEn="Itinerary" lang={lang}>
            <TripPlannerView
              itineraries={hydratedItineraries}
              selectedDayNumber={activeDayNumber}
              onSelectDayNumber={handleSelectPlannerDayNumber}
              itineraryFocusRequest={itineraryFocusRequest}
              savedPlaces={areaPlaces}
              allPlaces={allPlaces}
              lists={lists}
              members={members}
              mustSeeWarnings={mustSeeWarnings}
              config={tripConfig}
              openingHoursStatus={openingHoursStatus}
              bookingCache={bookingCache}
              bookingProgress={bookingProgress}
              onUpdateConfig={handleUpdateConfig}
              onUpdateDates={handleUpdateDates}
              onUpdateDayOverride={handleUpdateDayOverride}
              onResetDayOverride={handleResetDayOverride}
              onResetGlobalDefaults={handleResetGlobalDefaults}
              onApplyAnchorLocation={handleApplyAnchorLocation}
              onRequestPickAnchorOnMap={handleRequestPickAnchorOnMap}
              onOptimizeSingleDay={handleOptimizeSingleDay}
              onVerifyOpeningHours={() => void verifyTripOpeningHours(areaPlaces, tripConfig)}
              onVerifyBookingPlaces={(places, force) =>
                void handleVerifyBookingPlaces(places, force)
              }
              onSetManualBookingStatus={handleSetManualBookingStatus}
              onClearCustomPolygon={handleClearCustomPolygon}
              onRequestSaveTrip={handleOpenSaveTripModal}
              onRequestSaveDay={handleOpenSaveDayModal}
              onOpenSavedLibrary={() => setShowSavedLibraryModal(true)}
              savedLibraryCount={savedTrips.length + savedDays.length}
              onToggleListEnabled={handleToggleListEnabled}
              onRegenerateTrip={() => {
                const nextSeed = (tripConfig.variationSeed || 0) + 1;
                regenerateItineraryForArea(areaPlaces, {
                  ...tripConfig,
                  variationSeed: nextSeed,
                });
              }}
              onMoveStop={handleMoveStop}
              onReorderStop={handleReorderStop}
              onMoveStopToDay={handleMoveStopToDay}
              pendingManualMove={pendingManualMove}
              onConfirmPendingManualMove={confirmPendingManualMove}
              onDismissPendingManualMove={dismissPendingManualMove}
              onRemoveStopFromTrip={handleRemoveStopFromTrip}
              onMoveStopToAnotherDay={handleMoveStopToAnotherDay}
              onRestoreStop={handleRestoreStop}
              onCancelMiddayBreakInDay={handleCancelMiddayBreakInDay}
              onReplaceStop={handleReplaceStopInDay}
              onSaveMapsPlaceAndReplaceStop={handleSaveMapsPlaceAndReplaceStop}
              onRestoreReplacedStop={handleRestoreReplacedStop}
              onAddStopToDay={handleAddStopToDay}
              onAddHypothesisToDay={handleAddHypothesisToDay}
              onRemoveHypothesisStop={handleRemoveHypothesisStop}
              onAdjustDuration={handleAdjustDuration}
              onToggleLockDay={handleToggleLockDay}
              onToggleLockStopDuration={handleToggleLockStopDuration}
              onQuickLockStop={handleQuickLockStop}
              onOpenFixedStopModal={handleOpenFixedStopModal}
              onUnlockFixedStop={handleRemoveFixedStop}
              onVote={handleVote}
              onSelectPlaceForMap={(place) => {
                setSelectedPlaceId(place.id);
                setMapShowAllDays(false);
              }}
              onSwitchToMap={() => setActiveTab('map')}
              onSwitchToPlaces={() => setActiveTab('places')}
            />
          </TabErrorBoundary>
        )}

        {activeTab === 'table' && (
          <TabErrorBoundary tabNameIt="Tabella" tabNameEn="Table" lang={lang}>
            <ItineraryTableView
              itineraries={hydratedItineraries}
              config={tripConfig}
              members={members}
              visibleColumns={tableVisibleColumns}
              onChangeVisibleColumns={handleChangeTableVisibleColumns}
              onJumpToItineraryStop={handleJumpToItineraryStop}
            />
          </TabErrorBoundary>
        )}

        {activeTab === 'places' && (
          <TabErrorBoundary tabNameIt="Liste & Luoghi" tabNameEn="Lists & Places" lang={lang}>
            <SavedPlacesView
              allPlaces={allPlaces}
              areaPlaces={areaPlaces}
              activeDestination={tripConfig.destination}
              lists={lists}
              members={members}
              isSyncing={isSyncing}
              lastSyncedAt={lastSyncedAt}
              hasCustomTakeoutReplacement={hasCustomTakeoutReplacement}
              hasBundledStarredAsset={hasBundledStarredAsset}
              onSyncAllLists={() => void syncSharedLists(lists, allPlaces, allPlaces.length === 0)}
              onAddSharedList={handleAddSharedList}
              onRemoveList={handleRemoveList}
              onToggleListEnabled={handleToggleListEnabled}
              onLoadTakeoutStarredAsset={handleLoadTakeoutStarredAsset}
              onUploadTakeoutFiles={handleUploadTakeoutFiles}
              onRestoreDefaultLists={handleRestoreDefaultLists}
              onApplyGeocodedPlaces={handleApplyGeocodedPlaces}
              onEnrichAreaPlaces={handleEnrichAreaPlaces}
              onExportBackup={handleExportBackup}
              onImportBackup={handleImportBackup}
              onChangePlaceRole={handleChangePlaceRole}
              onVote={handleVote}
              onLocateOnMap={(place) => {
                setSelectedPlaceId(place.id);
                setFocusPlaceRequest({
                  placeId: place.id,
                  lat: place.lat,
                  lng: place.lng,
                  nonce: Date.now(),
                });
                setActiveTab('map');
              }}
              fixedStops={tripConfig.fixedStops || []}
              onOpenFixedStopModal={(place) => handleOpenFixedStopModal(place)}
              globalBaseLocation={tripConfig.dailyAnchors?.baseLocation || null}
              onSetPlaceAsGlobalBase={(place) => {
                if (!isPlaceMatchingAnchor(place, tripConfigRef.current.dailyAnchors?.baseLocation)) {
                  handleApplyAnchorLocation('global', 'base', savedPlaceToAnchorLocation(place));
                }
                setActiveTab('planner');
              }}
            />
          </TabErrorBoundary>
        )}

        {activeTab === 'group' && (
          <TabErrorBoundary tabNameIt="Gruppo" tabNameEn="Group" lang={lang}>
            <GroupRosterView
              members={members}
              places={areaPlaces}
              savedGroups={savedGroups}
              onAddMember={(m) =>
                applyGroupChangeAndReoptimize(
                  [...members, m],
                  tx(
                    `${m.name} aggiunto al gruppo: itinerario globale aggiornato.`,
                    `${m.name} added to the group: global itinerary updated.`
                  )
                )
              }
              onUpdateMember={(m) =>
                applyGroupChangeAndReoptimize(
                  members.map((existing) => (existing.id === m.id ? m : existing)),
                  tx(
                    `Preferenze di ${m.name} aggiornate: itinerario globale ricalcolato.`,
                    `${m.name}'s preferences updated: global itinerary recalculated.`
                  )
                )
              }
              onDeleteMember={(id) =>
                applyGroupChangeAndReoptimize(
                  members.filter((m) => m.id !== id),
                  tx(
                    'Partecipante rimosso: itinerario globale ricalcolato.',
                    'Traveler removed: global itinerary recalculated.'
                  )
                )
              }
              onSelectMustSee={(memberId, placeId) => {
                const nextMembers = members.map((m) => {
                  if (m.id !== memberId) return m;
                  const exists = m.mustSeePlaceIds.includes(placeId);
                  return {
                    ...m,
                    mustSeePlaceIds: exists
                      ? m.mustSeePlaceIds.filter((id) => id !== placeId)
                      : [...m.mustSeePlaceIds, placeId],
                  };
                });
                applyGroupChangeAndReoptimize(nextMembers);
              }}
              onSaveCurrentGroup={handleSaveCurrentGroup}
              onLoadSavedGroup={handleLoadSavedGroup}
              onDeleteSavedGroup={handleDeleteSavedGroup}
              onImportSavedGroup={handleImportSavedGroup}
              onResetToDefault={handleResetGroupToDefault}
            />
          </TabErrorBoundary>
        )}
      </main>

      <SaveSnapshotModal
        isOpen={saveDialogState.isOpen}
        mode={saveDialogState.isOpen ? saveDialogState.mode : 'trip'}
        defaultName={saveDialogState.isOpen ? saveDialogState.defaultName : ''}
        subtitle={saveDialogState.isOpen ? saveDialogState.subtitle : ''}
        onClose={() => setSaveDialogState({ isOpen: false })}
        onConfirm={handleConfirmSaveSnapshot}
      />

      <SavedItinerariesModal
        isOpen={showSavedLibraryModal}
        onClose={() => setShowSavedLibraryModal(false)}
        savedTrips={savedTrips}
        savedDays={savedDays}
        currentItineraries={hydratedItineraries}
        currentDestination={tripConfig.destination}
        onLoadTrip={handleLoadSavedTrip}
        onLoadDay={handleLoadSavedDay}
        onRenameTrip={handleRenameSavedTrip}
        onRenameDay={handleRenameSavedDay}
        onDeleteTrip={handleDeleteSavedTrip}
        onDeleteDay={handleDeleteSavedDay}
        onExportTripJson={handleExportSavedTripJson}
        onExportDayJson={handleExportSavedDayJson}
        onImportJsonFile={handleImportSavedJsonFile}
      />

      <FixedStopModal
        isOpen={Boolean(fixedModalState)}
        place={fixedModalState?.place || null}
        existingBooking={
          fixedModalState
            ? findFixedStopByPlaceId(tripConfig.fixedStops, fixedModalState.place.id)
            : undefined
        }
        currentScheduledSlot={fixedModalCurrentSlot}
        initialDateIso={fixedModalState?.initialDateIso}
        initialStartTime={fixedModalState?.initialStartTime}
        initialDurationMinutes={fixedModalState?.initialDurationMinutes}
        tripDates={tripDateOptions}
        tripStartDate={tripConfig.startDate}
        tripEndDate={tripConfig.endDate}
        allFixedStops={tripConfig.fixedStops || []}
        lockedDayDates={tripConfig.lockedDayDates || []}
        isDurationLocked={Boolean(
          fixedModalState &&
            tripConfig.lockedStopDurations?.[fixedModalState.place.id] !== undefined
        )}
        onToggleLockDuration={handleToggleLockStopDuration}
        onSave={(booking, optimizeScope) => {
          const ok = handleUpsertFixedStop(booking, { optimizeScope });
          if (ok) setFixedModalState(null);
        }}
        onUnlock={(placeId) => {
          handleRemoveFixedStop(placeId);
          setFixedModalState(null);
        }}
        onClose={() => setFixedModalState(null)}
      />
    </div>
  );
}

export default function App() {
  return (
    <LanguageProvider>
      <APIProvider apiKey={MAPS_API_KEY} language="it" libraries={['routes', 'places', 'marker']}>
        <AppContent />
      </APIProvider>
    </LanguageProvider>
  );
}
