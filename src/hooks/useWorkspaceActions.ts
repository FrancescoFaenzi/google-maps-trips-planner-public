import { Dispatch, MutableRefObject, SetStateAction, useCallback } from 'react';
import {
  AnchorLocation,
  BoundingBox,
  DayItinerary,
  DayOverrideConfig,
  GroupMember,
  LatLngPoint,
  MapListSource,
  PlaceRole,
  SavedGroupSnapshot,
  SavedPlace,
  TripConfig,
} from '../types/trip';
import { DEFAULT_TRAVEL_GROUP } from '../data/defaultLists';
import { DB_KEYS, dbSet } from '../utils/localDb';
import {
  computePolygonBounds,
  computePolygonCenter,
  filterPlacesByArea,
} from '../utils/spatialClusters';
import {
  applyGroupPreferencesToConfig,
  calculateDistanceMeters,
  hasCustomDayOverride,
  optimizeSingleDay,
} from '../utils/tripOptimizer';
import {
  applyAnchorLocationPatch,
  createInitialTripConfig,
  getAnchorSlotName,
} from '../utils/tripConfigHelpers';
import { clampEndDate, getDateRangeIso } from '../utils/openingHours';
import { ActiveTab } from '../components/Navbar';
import { PlaceEnrichmentUpdate } from '../components/MapView';
import { AnchorPickRequest } from '../components/TripPlannerView';
import { AnchorSlotTarget } from '../components/DailyAnchorsPanel';
import { AppLanguage } from '../i18n/LanguageContext';

export interface MustSeeRecalcPromptState {
  placeId: string;
  placeTitle: string;
  isNowMustSee: boolean;
  dayNumber: number;
}

interface UseWorkspaceActionsParams {
  lang: AppLanguage;
  langRef: MutableRefObject<AppLanguage>;
  tx: (it: string, en: string) => string;
  lists: MapListSource[];
  allPlaces: SavedPlace[];
  areaPlaces: SavedPlace[];
  members: GroupMember[];
  savedGroups: SavedGroupSnapshot[];
  tripConfig: TripConfig;
  itineraries: DayItinerary[];
  enabledListIds: string[];
  activeDayNumber: number;
  anchorPickRequest: AnchorPickRequest | null;
  allPlacesRef: MutableRefObject<SavedPlace[]>;
  tripConfigRef: MutableRefObject<TripConfig>;
  membersRef: MutableRefObject<GroupMember[]>;
  enabledListIdsRef: MutableRefObject<string[]>;
  itinerariesRef: MutableRefObject<DayItinerary[]>;
  itinerarySnapshotLockedRef: MutableRefObject<boolean>;
  cancelAllBackgroundTasks: () => void;
  setActiveTab: Dispatch<SetStateAction<ActiveTab>>;
  setSelectedPlaceId: Dispatch<SetStateAction<string | null>>;
  setTripConfig: Dispatch<SetStateAction<TripConfig>>;
  setItineraries: Dispatch<SetStateAction<DayItinerary[]>>;
  setAnchorPickRequest: Dispatch<SetStateAction<AnchorPickRequest | null>>;
  setMustSeeRecalcPrompt: Dispatch<SetStateAction<MustSeeRecalcPromptState | null>>;
  persistLists: (next: MapListSource[]) => void;
  persistMembers: (next: GroupMember[]) => void;
  persistSavedGroups: (next: SavedGroupSnapshot[]) => void;
  persistPlacesDelta: (nextAll: SavedPlace[], changedPlaces: SavedPlace[]) => void;
  persistSinglePlace: (nextAll: SavedPlace[], updatedPlace: SavedPlace) => void;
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

export function useWorkspaceActions({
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
}: UseWorkspaceActionsParams) {
  // Destination handlers
  const handleSelectCustomPlace = (payload: {
    name: string;
    center: { lat: number; lng: number };
    bounds?: BoundingBox;
    areaType: 'city' | 'region' | 'country';
  }) => {
    setSelectedPlaceId(null);
    cancelAllBackgroundTasks();

    const nextConfig: TripConfig = {
      ...tripConfig,
      title: payload.name,
      destination: payload.name,
      destinationCenter: payload.center,
      destinationBounds: payload.bounds,
      areaType: payload.areaType,
      customPolygon: undefined,
      dailyAnchors: undefined,
      excludedPlaceIds: undefined,
      variationSeed: 0,
      dayOverrides: {},
    };
    const nextArea = filterPlacesByArea(
      allPlaces,
      payload.center,
      payload.bounds,
      payload.areaType
    );
    regenerateItineraryForArea(nextArea, nextConfig);
  };

  const handlePlanFromVisibleArea = (
    bounds: BoundingBox,
    center: { lat: number; lng: number }
  ) => {
    setSelectedPlaceId(null);
    cancelAllBackgroundTasks();

    const spreadKm =
      calculateDistanceMeters(bounds.south, bounds.west, bounds.north, bounds.east) / 1000;
    const areaType: 'city' | 'region' | 'country' =
      spreadKm > 250 ? 'country' : spreadKm > 40 ? 'region' : 'city';

    const nextArea = filterPlacesByArea(allPlaces, center, bounds, areaType);
    const nextConfig: TripConfig = {
      ...tripConfig,
      title: tx(`Area mappa (${nextArea.length} pin)`, `Map area (${nextArea.length} pins)`),
      destination: tx(
        `Area mappa (${center.lat.toFixed(2)}, ${center.lng.toFixed(2)})`,
        `Map area (${center.lat.toFixed(2)}, ${center.lng.toFixed(2)})`
      ),
      destinationCenter: center,
      destinationBounds: bounds,
      areaType,
      customPolygon: undefined,
      variationSeed: 0,
      dayOverrides: {},
    };

    regenerateItineraryForArea(nextArea, nextConfig);
    setActiveTab('planner');
  };

  const handleApplyCustomPolygon = (polygon: LatLngPoint[]) => {
    if (!polygon || polygon.length < 3) return;
    setSelectedPlaceId(null);
    cancelAllBackgroundTasks();

    const polyBounds = computePolygonBounds(polygon);
    const polyCenter = computePolygonCenter(polygon);
    const baseDestName =
      tripConfig.destination.replace(/\s*\((?:Lazo|Lasso)\)$/i, '').trim() ||
      tx('Sottoarea', 'Sub-area');
    const lassoSuffix = tx('(Lazo)', '(Lasso)');
    const nextArea = filterPlacesByArea(
      allPlaces,
      polyCenter,
      polyBounds,
      tripConfig.areaType || 'city',
      polygon
    );

    const nextConfig: TripConfig = {
      ...tripConfig,
      title: `${baseDestName} ${lassoSuffix}`,
      destination: `${baseDestName} ${lassoSuffix}`,
      destinationCenter: polyCenter,
      destinationBounds: polyBounds,
      customPolygon: polygon,
      variationSeed: 0,
      dayOverrides: {},
    };

    regenerateItineraryForArea(nextArea, nextConfig);
    showQuickToast(
      tx(
        `Sottoarea Lazo applicata (${nextArea.length} luoghi nel perimetro). Itinerario aggiornato.`,
        `Lasso sub-area applied (${nextArea.length} places inside perimeter). Itinerary updated.`
      )
    );
  };

  const handleClearCustomPolygon = () => {
    cancelAllBackgroundTasks();
    const cleanDest =
      tripConfig.destination.replace(/\s*\((?:Lazo|Lasso)\)$/i, '').trim() ||
      tripConfig.destination;
    const nextConfig: TripConfig = {
      ...tripConfig,
      title: cleanDest,
      destination: cleanDest,
      customPolygon: undefined,
      variationSeed: 0,
    };
    const nextArea = filterPlacesByArea(
      allPlaces,
      nextConfig.destinationCenter,
      nextConfig.destinationBounds,
      nextConfig.areaType || 'city'
    );
    regenerateItineraryForArea(nextArea, nextConfig);
    showQuickToast(
      tx(
        'Sottoarea Lazo rimossa: ripristinato il perimetro della destinazione.',
        'Lasso sub-area removed: destination perimeter restored.'
      )
    );
  };

  // Global criteria update (preserves existing per-day overrides for customized days)
  const handleUpdateConfig = (nextConfig: TripConfig) => {
    regenerateItineraryForArea(areaPlaces, nextConfig);
  };

  // Start Date / End Date change (1-30 days inclusive; keeps overrides for dates still within range)
  const handleUpdateDates = (newStart: string, newEnd: string) => {
    const clampedEnd = clampEndDate(newStart, newEnd);
    const validDates = new Set(getDateRangeIso(newStart, clampedEnd));
    const prunedOverrides: Record<string, DayOverrideConfig> = {};
    for (const [iso, ov] of Object.entries(tripConfig.dayOverrides || {})) {
      if (validDates.has(iso)) {
        prunedOverrides[iso] = ov;
      }
    }
    const nextConfig: TripConfig = {
      ...tripConfig,
      startDate: newStart,
      endDate: clampedEnd,
      daysCount: validDates.size,
      dayOverrides: prunedOverrides,
    };
    regenerateItineraryForArea(areaPlaces, nextConfig);
  };

  // Per-day override update -> re-optimizes ONLY that specific day and protects against background wipe
  const handleUpdateDayOverride = (dateIso: string, patch: Partial<DayOverrideConfig>) => {
    const prevOv = tripConfig.dayOverrides?.[dateIso] || {};
    const nextOv: DayOverrideConfig = { ...prevOv, ...patch };
    const nextOverrides = { ...(tripConfig.dayOverrides || {}) };
    if (!hasCustomDayOverride(nextOv) && nextOv.variationSeed === undefined) {
      delete nextOverrides[dateIso];
    } else {
      nextOverrides[dateIso] = nextOv;
    }
    const nextConfig: TripConfig = {
      ...tripConfig,
      enabledListIds,
      dayOverrides: nextOverrides,
    };

    const targetIdx = itineraries.findIndex((d) => d.dateIso === dateIso);
    tripConfigRef.current = nextConfig;
    setTripConfig(nextConfig);
    void dbSet(DB_KEYS.TRIP_CONFIG, nextConfig);

    if (targetIdx >= 0) {
      const updatedPlan = optimizeSingleDay(
        areaPlaces,
        members,
        nextConfig,
        itineraries,
        targetIdx
      );
      itinerarySnapshotLockedRef.current = true;
      itinerariesRef.current = updatedPlan;
      setItineraries(updatedPlan);
      void dbSet(DB_KEYS.ITINERARIES, updatedPlan);
    } else {
      regenerateItineraryForArea(areaPlaces, nextConfig);
    }
  };

  // Reset a customized day back to inheriting Global criteria -> re-optimizes ONLY that day!
  const handleResetDayOverride = (dateIso: string) => {
    const nextOverrides = { ...(tripConfig.dayOverrides || {}) };
    delete nextOverrides[dateIso];
    const nextConfig: TripConfig = {
      ...tripConfig,
      enabledListIds,
      dayOverrides: nextOverrides,
    };

    const targetIdx = itineraries.findIndex((d) => d.dateIso === dateIso);
    tripConfigRef.current = nextConfig;
    setTripConfig(nextConfig);
    void dbSet(DB_KEYS.TRIP_CONFIG, nextConfig);

    if (targetIdx >= 0) {
      const updatedPlan = optimizeSingleDay(
        areaPlaces,
        members,
        nextConfig,
        itineraries,
        targetIdx
      );
      itinerarySnapshotLockedRef.current = true;
      itinerariesRef.current = updatedPlan;
      setItineraries(updatedPlan);
      void dbSet(DB_KEYS.ITINERARIES, updatedPlan);
    } else {
      regenerateItineraryForArea(areaPlaces, nextConfig);
    }
  };

  // Apply an anchor location (Base / Morning Start / Midday Break / Evening Return) globally or for a specific day
  const handleApplyAnchorLocation = (
    scope: 'global' | 'day',
    slot: AnchorSlotTarget,
    location: AnchorLocation,
    dateIso?: string
  ) => {
    const slotLabel = getAnchorSlotName(slot, lang);
    if (scope === 'global') {
      const nextAnchors = applyAnchorLocationPatch(
        tripConfigRef.current.dailyAnchors,
        slot,
        location
      );
      handleUpdateConfig({
        ...tripConfigRef.current,
        dailyAnchors: nextAnchors,
      });
      showQuickToast(
        tx(
          `${slotLabel} globale impostata: ${location.label}`,
          `Global ${slotLabel.toLowerCase()} set: ${location.label}`
        )
      );
      return;
    }

    if (dateIso) {
      const prevDayAnchors = tripConfigRef.current.dayOverrides?.[dateIso]?.dailyAnchors;
      const nextDayAnchors = applyAnchorLocationPatch(prevDayAnchors, slot, location);
      handleUpdateDayOverride(dateIso, { dailyAnchors: nextDayAnchors });
      showQuickToast(
        tx(
          `${slotLabel} aggiornata per la giornata: ${location.label}`,
          `${slotLabel} updated for the day: ${location.label}`
        )
      );
    }
  };

  const handleRequestPickAnchorOnMap = (req: AnchorPickRequest) => {
    setAnchorPickRequest(req);
    setActiveTab('map');
  };

  // Global reset to factory defaults (keeping ONLY destination/bounds/polygon + start/end dates)
  const handleResetGlobalDefaults = useCallback(() => {
    const current = tripConfigRef.current;
    const defaults = createInitialTripConfig();
    const allEnabledLists = lists.map((l) => ({ ...l, enabled: true }));
    persistLists(allEnabledLists);
    const allEnabledIds = allEnabledLists.map((l) => l.id);

    const resetCfg: TripConfig = {
      ...defaults,
      title: current.title,
      destination: current.destination,
      destinationCenter: current.destinationCenter,
      destinationBounds: current.destinationBounds,
      customPolygon: current.customPolygon,
      areaType: current.areaType,
      startDate: current.startDate,
      endDate: current.endDate,
      daysCount: current.daysCount,
      dailyAnchors: undefined,
      excludedPlaceIds: undefined,
      variationSeed: 0,
      dayOverrides: {},
      enabledListIds: allEnabledIds,
    };

    const freshArea = filterPlacesByArea(
      allPlacesRef.current,
      resetCfg.destinationCenter,
      resetCfg.destinationBounds,
      resetCfg.areaType || 'city',
      resetCfg.customPolygon
    );
    regenerateItineraryForArea(freshArea, resetCfg, membersRef.current, allEnabledIds);
    showQuickToast(
      langRef.current === 'en'
        ? 'Global and all daily settings reset to defaults (destination and dates kept).'
        : 'Impostazioni globali e di tutti i giorni ripristinate ai predefiniti (meta e date mantenute).'
    );
  }, [
    allPlacesRef,
    langRef,
    lists,
    membersRef,
    persistLists,
    regenerateItineraryForArea,
    showQuickToast,
    tripConfigRef,
  ]);

  const handleCompleteAnchorPick = (location: AnchorLocation) => {
    if (anchorPickRequest) {
      handleApplyAnchorLocation(
        anchorPickRequest.scope,
        anchorPickRequest.slot,
        location,
        anchorPickRequest.dateIso
      );
    }
    setAnchorPickRequest(null);
    setActiveTab('planner');
  };

  const handleCancelAnchorPick = () => {
    setAnchorPickRequest(null);
    setActiveTab('planner');
  };

  // Single-day optimization CTA -> rotates ONLY Day X's variationSeed & re-optimizes ONLY Day X!
  const handleOptimizeSingleDay = (dayIndex: number) => {
    const targetDay = itineraries[dayIndex];
    if (!targetDay) return;
    const dateIso = targetDay.dateIso;
    const prevOv = tripConfig.dayOverrides?.[dateIso] || {};
    const currentSeed = prevOv.variationSeed ?? tripConfig.variationSeed ?? 0;
    const nextOv: DayOverrideConfig = {
      ...prevOv,
      variationSeed: currentSeed + 1,
    };
    const nextConfig: TripConfig = {
      ...tripConfig,
      enabledListIds,
      dayOverrides: {
        ...(tripConfig.dayOverrides || {}),
        [dateIso]: nextOv,
      },
    };

    const updatedPlan = optimizeSingleDay(
      areaPlaces,
      members,
      nextConfig,
      itineraries,
      dayIndex
    );

    itinerarySnapshotLockedRef.current = true;
    tripConfigRef.current = nextConfig;
    itinerariesRef.current = updatedPlan;
    setTripConfig(nextConfig);
    setItineraries(updatedPlan);
    void dbSet(DB_KEYS.TRIP_CONFIG, nextConfig);
    void dbSet(DB_KEYS.ITINERARIES, updatedPlan);
  };

  const handleToggleListEnabled = (listId: string) => {
    const nextLists = lists.map((l) => (l.id === listId ? { ...l, enabled: !l.enabled } : l));
    persistLists(nextLists);
    const nextEnabledIds = nextLists.filter((l) => l.enabled).map((l) => l.id);
    regenerateItineraryForArea(areaPlaces, tripConfig, members, nextEnabledIds);
  };

  const handleChangePlaceRole = (placeId: string, newRole: PlaceRole) => {
    let updatedPlace: SavedPlace | null = null;
    const nextPlaces = allPlacesRef.current.map((p) => {
      if (p.id !== placeId) return p;
      updatedPlace = { ...p, role: newRole, userRoleOverride: true };
      return updatedPlace;
    });
    if (updatedPlace) {
      persistSinglePlace(nextPlaces, updatedPlace);
    }
  };

  // Apply any Travel Group change directly to Global Config & re-optimize inheriting days
  const applyGroupChangeAndReoptimize = useCallback(
    (nextMembers: GroupMember[], toastMsg?: string) => {
      persistMembers(nextMembers);
      const updatedCfg = applyGroupPreferencesToConfig(tripConfigRef.current, nextMembers);
      const currentArea = filterPlacesByArea(
        allPlacesRef.current,
        updatedCfg.destinationCenter,
        updatedCfg.destinationBounds,
        updatedCfg.areaType || 'city',
        updatedCfg.customPolygon
      );
      regenerateItineraryForArea(currentArea, updatedCfg, nextMembers, enabledListIdsRef.current);
      if (toastMsg) showQuickToast(toastMsg);
    },
    [
      allPlacesRef,
      enabledListIdsRef,
      persistMembers,
      regenerateItineraryForArea,
      showQuickToast,
      tripConfigRef,
    ]
  );

  const handleSaveCurrentGroup = (name: string, note?: string) => {
    const cleanMembers: GroupMember[] = members.map((m) => ({
      ...m,
      dietary: [...(m.dietary || [])],
      interests: [...(m.interests || [])],
      mustSeePlaceIds: [],
    }));
    const snapshot: SavedGroupSnapshot = {
      id: `grp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      savedAt: new Date().toISOString(),
      note,
      members: cleanMembers,
    };
    persistSavedGroups([snapshot, ...savedGroups]);
    showQuickToast(
      tx(`Gruppo "${name}" salvato nella libreria.`, `Group "${name}" saved to library.`)
    );
  };

  const handleLoadSavedGroup = (snapshot: SavedGroupSnapshot) => {
    const loadedMembers: GroupMember[] = snapshot.members.map((m, idx) => ({
      ...m,
      id: m.id || `m-${Date.now()}-${idx}`,
      dietary: [...(m.dietary || [])],
      interests: [...(m.interests || [])],
      mustSeePlaceIds: [],
    }));
    applyGroupChangeAndReoptimize(
      loadedMembers,
      tx(
        `Gruppo "${snapshot.name}" caricato e applicato all'itinerario globale.`,
        `Group "${snapshot.name}" loaded and applied to the global itinerary.`
      )
    );
  };

  const handleDeleteSavedGroup = (id: string) => {
    persistSavedGroups(savedGroups.filter((g) => g.id !== id));
  };

  const handleImportSavedGroup = (snapshot: SavedGroupSnapshot) => {
    persistSavedGroups([snapshot, ...savedGroups]);
  };

  const handleResetGroupToDefault = () => {
    const freshDefault: GroupMember[] = DEFAULT_TRAVEL_GROUP.map((m) => ({
      ...m,
      dietary: [...(m.dietary || [])],
      interests: [...(m.interests || [])],
      mustSeePlaceIds: [],
    }));
    const defaultMemberId = freshDefault[0]?.id || 'traveler-primary';

    const remappedChanged: SavedPlace[] = [];
    const nextAllPlaces = allPlacesRef.current.map((p) => {
      const votes = p.votes;
      if (!votes) return p;
      const values = Object.values(votes);
      const hasYes = values.includes('yes');
      const hasNo = values.includes('no');
      if (!hasYes && !hasNo) return p;
      const alreadyClean =
        Object.keys(votes).length === 1 && votes[defaultMemberId] === (hasYes ? 'yes' : 'no');
      if (alreadyClean) return p;
      const updated: SavedPlace = {
        ...p,
        votes: { [defaultMemberId]: hasYes ? 'yes' : 'no' },
      };
      remappedChanged.push(updated);
      return updated;
    });

    if (remappedChanged.length > 0) {
      persistPlacesDelta(nextAllPlaces, remappedChanged);
    }

    applyGroupChangeAndReoptimize(
      freshDefault,
      tx(
        'Travel Group ripristinato al default (Gruppi Salvati e Must-see mantenuti).',
        'Travel Group reset to default (Saved Groups and Must-sees kept).'
      )
    );
  };

  const handleVote = (
    placeId: string,
    memberId: string,
    vote: 'yes' | 'no' | 'neutral',
    options?: { suppressGlobalPrompt?: boolean }
  ) => {
    let targetPlaceTitle = '';
    let updatedPlaceRecord: SavedPlace | null = null;

    const nextPlaces = allPlacesRef.current.map((p) => {
      if (p.id !== placeId) return p;
      targetPlaceTitle = p.title;
      const nextVotes: Record<string, 'yes' | 'no' | 'neutral'> = { ...(p.votes || {}) };
      if (vote === 'yes') {
        Object.keys(nextVotes).forEach((mid) => {
          if (nextVotes[mid] === 'no') nextVotes[mid] = 'neutral';
        });
        nextVotes[memberId] = 'yes';
      } else if (vote === 'no') {
        Object.keys(nextVotes).forEach((mid) => {
          if (nextVotes[mid] === 'yes') nextVotes[mid] = 'neutral';
        });
        nextVotes[memberId] = 'no';
      } else {
        Object.keys(nextVotes).forEach((mid) => {
          nextVotes[mid] = 'neutral';
        });
      }
      updatedPlaceRecord = { ...p, votes: nextVotes };
      return updatedPlaceRecord;
    });

    if (updatedPlaceRecord) {
      persistSinglePlace(nextPlaces, updatedPlaceRecord);
    }

    if (vote !== 'yes') {
      const hadMemberMustSee = membersRef.current.some((m) =>
        (m.mustSeePlaceIds || []).includes(placeId)
      );
      if (hadMemberMustSee) {
        const cleanedMembers = membersRef.current.map((m) => ({
          ...m,
          mustSeePlaceIds: (m.mustSeePlaceIds || []).filter((id) => id !== placeId),
        }));
        persistMembers(cleanedMembers);
      }
    }

    let dayContainingStop: number | null = null;
    for (const day of itineraries) {
      for (const st of day.stops) {
        if (st.place.id === placeId || st.placeId === placeId) {
          if (!targetPlaceTitle) targetPlaceTitle = st.place.title;
          if (dayContainingStop === null && !st.removedState && !st.anchorKind) {
            dayContainingStop = day.dayNumber;
          }
        }
      }
    }

    if (vote === 'no') {
      setMustSeeRecalcPrompt(null);
      const latestCfg = tripConfigRef.current;
      const freshArea = filterPlacesByArea(
        nextPlaces,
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
      return;
    }

    if (options?.suppressGlobalPrompt) {
      setMustSeeRecalcPrompt(null);
      return;
    }

    if (itineraries.length > 0) {
      const fallbackDay =
        itineraries.find((d) => d.dayNumber === activeDayNumber)?.dayNumber ||
        itineraries[0].dayNumber;
      setMustSeeRecalcPrompt({
        placeId,
        placeTitle: targetPlaceTitle || tx('tappa selezionata', 'selected stop'),
        isNowMustSee: vote === 'yes',
        dayNumber: dayContainingStop ?? fallbackDay,
      });
    }
  };

  const handleEnrichAreaPlaces = (updates: PlaceEnrichmentUpdate[]) => {
    const byId: Record<string, PlaceEnrichmentUpdate> = {};
    updates.forEach((u) => {
      byId[u.id] = u;
    });
    const now = new Date().toISOString();
    const changed: SavedPlace[] = [];
    const nextPlaces = allPlacesRef.current.map((p) => {
      const u = byId[p.id];
      if (!u) return p;
      const updated: SavedPlace = {
        ...p,
        rating: u.rating ?? p.rating,
        userRatingsTotal: u.userRatingsTotal ?? p.userRatingsTotal,
        googlePlaceId: u.googlePlaceId ?? p.googlePlaceId,
        openingHoursText: u.openingHoursText ?? p.openingHoursText,
        openingPeriods: u.openingPeriods !== undefined ? u.openingPeriods : p.openingPeriods,
        isOpen24Hours: u.isOpen24Hours !== undefined ? u.isOpen24Hours : p.isOpen24Hours,
        businessStatus: u.businessStatus ?? p.businessStatus,
        websiteUrl: u.websiteUrl ?? p.websiteUrl,
        googleMapsUrl: u.googleMapsUrl ?? p.googleMapsUrl,
        isReservable: u.isReservable !== undefined ? u.isReservable : p.isReservable,
        priceLevel: u.priceLevel !== undefined ? u.priceLevel : p.priceLevel,
        servesVegetarianFood:
          u.servesVegetarianFood !== undefined ? u.servesVegetarianFood : p.servesVegetarianFood,
        primaryPlaceType: u.primaryPlaceType ?? p.primaryPlaceType,
        googlePlaceTypes: u.googlePlaceTypes ?? p.googlePlaceTypes,
        isEnriched: true,
        enrichedAt: now,
      };
      changed.push(updated);
      return updated;
    });
    persistPlacesDelta(nextPlaces, changed);
  };

  return {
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
    handleCompleteAnchorPick,
    handleCancelAnchorPick,
    handleOptimizeSingleDay,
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
  };
}
