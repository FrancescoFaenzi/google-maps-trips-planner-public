import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Map as GoogleMap,
  AdvancedMarker,
  RenderingType,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  Bed,
  Flag,
  Loader2,
  Footprints,
  Route as RouteIcon,
  Home,
  Sunrise,
  Layers,
  MapPinPlus,
  X,
} from 'lucide-react';
import {
  AnchorLocation,
  BoundingBox,
  DayItinerary,
  FixedStopBooking,
  GroupMember,
  LatLngPoint,
  MapListSource,
  OpeningPeriod,
  PlaceCategory,
  PlaceRole,
  SavedPlace,
} from '../types/trip';
import { buildViewportClusters, MapClusterItem } from '../utils/spatialClusters';
import { sanitizeExternalUrl } from '../utils/bookingVerification';
import { getPlaceVoteStatus } from '../utils/tripOptimizer';
import {
  PLACES_ENRICHMENT_FIELDS,
  extractGooglePlaceMetadata,
  parseGooglePriceLevel,
} from '../utils/placesEnrichment';
import {
  areCloseCoords,
  computeDayStopDisplayNumbers,
  isStopIncludedInRoute,
} from '../utils/anchors';
import { AnchorPickRequest } from './TripPlannerView';
import {
  ComputedLegRoute,
  ROUTE_LEGEND_COLORS,
  RouteVisualSegment,
  attachSegmentScheduleTimes,
  buildLegCacheKey,
  computeRealLegRoute,
  getCachedLegRoute,
  resolveCompactLineCode,
  resolveTransitVehicleLabels,
} from '../utils/mapRoutes';
import { TransitModeBadge } from './shared/TransitModeBadge';
import {
  ItineraryPlaceLocation,
  SavedMapCamera,
  computeMapAreaKey,
  filterMapSavedPlaces,
} from '../utils/mapAndItineraryHelpers';
import { useLanguage } from '../i18n/LanguageContext';
import { createAsyncRequestGuard } from '../utils/asyncRequestGuard';
import {
  GroupedAnchorPin,
  LassoDrawMode,
  MapAnchorPickController,
  MapCameraController,
  MapFocusPathRequest,
  MapFocusPlaceRequest,
  MapLassoController,
  MapPoiAndAddPlaceController,
  MapPoiStyleController,
  MapZoomActions,
  RealRoutePolylinesOverlay,
  computeToolbarClearedFocusCenter,
  getPlaceMarkerStyle,
  getRouteModeBadgeMeta,
  getSegmentLegId,
} from './map/MapControllers';
import { MapTopToolbar, PickedAnchorDraft } from './map/MapTopToolbar';
import {
  DraftNewMapPlace,
  InlineMustSeeState,
  ItineraryStopMeta,
  MapInfoWindows,
} from './map/MapInfoWindows';

export type { MapFocusPlaceRequest };

export interface PlaceEnrichmentUpdate {
  id: string;
  rating?: number;
  userRatingsTotal?: number;
  priceLevel?: number;
  servesVegetarianFood?: boolean;
  primaryPlaceType?: string;
  googlePlaceTypes?: string[];
  googlePlaceId?: string;
  openingHoursText?: string[];
  openingPeriods?: OpeningPeriod[];
  isOpen24Hours?: boolean;
  businessStatus?: string;
  websiteUrl?: string;
  googleMapsUrl?: string;
  isReservable?: boolean;
}

export function mapPriceLevelStringToNumber(
  raw?: google.maps.places.PriceLevelString | string | number | null
): number | undefined {
  return parseGooglePriceLevel(raw);
}

function deriveCategoryFromRoleAndTypes(role: PlaceRole, primaryType?: string): PlaceCategory {
  if (role === 'lodging' || role === 'utility' || role === 'logistics') return 'Other';
  const pt = (primaryType || '').toLowerCase();
  if (pt.includes('cafe') || pt.includes('bakery') || pt.includes('coffee')) {
    return 'Cafe & Bakery';
  }
  if (role === 'food') return 'Food & Drink';
  if (pt.includes('museum') || pt.includes('art_gallery') || pt.includes('church')) {
    return 'Culture & Museum';
  }
  if (pt.includes('park') || pt.includes('garden') || pt.includes('nature')) {
    return 'Nature & Outdoors';
  }
  if (pt.includes('shop') || pt.includes('store') || pt.includes('market') || pt.includes('bar')) {
    return 'Shopping & Nightlife';
  }
  return 'Sightseeing';
}

interface MapViewProps {
  allPlaces: SavedPlace[];
  areaPlaces: SavedPlace[];
  lists: MapListSource[];
  itineraries: DayItinerary[];
  members: GroupMember[];
  center: { lat: number; lng: number };
  bounds?: BoundingBox;
  savedCamera?: SavedMapCamera | null;
  onSaveCamera?: (cam: SavedMapCamera) => void;
  customPolygon?: LatLngPoint[];
  selectedPlaceId: string | null;
  focusPlaceRequest?: MapFocusPlaceRequest | null;
  activeDayFilter: number | 'all';
  onSelectDayFilter: (filter: number | 'all') => void;
  anchorPickRequest?: AnchorPickRequest | null;
  onCompleteAnchorPick?: (loc: AnchorLocation) => void;
  onCancelAnchorPick?: () => void;
  onSelectPlace: (place: SavedPlace | null) => void;
  onVote: (
    placeId: string,
    memberId: string,
    vote: 'yes' | 'no' | 'neutral',
    options?: { suppressGlobalPrompt?: boolean }
  ) => void;
  onChangePlaceRole: (placeId: string, newRole: PlaceRole) => void;
  onPlanFromVisibleArea: (bounds: BoundingBox, center: { lat: number; lng: number }) => void;
  onApplyCustomPolygon: (polygon: LatLngPoint[]) => void;
  onClearCustomPolygon: () => void;
  onAddPlaceFromMap: (place: SavedPlace) => SavedPlace;
  onOptimizeForMustSee: (placeId: string) => {
    placed: ItineraryPlaceLocation | null;
    warningReason?: string;
  };
  onJumpToItineraryStop: (dayNumber: number, placeId: string) => void;
  fixedStops?: FixedStopBooking[];
  lockedDayDates?: string[];
  onOpenFixedStopModal?: (place: SavedPlace) => void;
  onAddOrMovePlaceToDay?: (place: SavedPlace, targetDayNumber: number) => boolean;
  globalBaseLocation?: AnchorLocation | null;
  onSetPlaceAsGlobalBase?: (place: SavedPlace) => void;
}

export const MapView: React.FC<MapViewProps> = ({
  allPlaces,
  areaPlaces,
  lists,
  itineraries,
  members,
  center,
  bounds,
  savedCamera,
  onSaveCamera,
  customPolygon,
  selectedPlaceId,
  focusPlaceRequest,
  activeDayFilter,
  onSelectDayFilter,
  anchorPickRequest,
  onCompleteAnchorPick,
  onCancelAnchorPick,
  onSelectPlace,
  onVote,
  onChangePlaceRole,
  onPlanFromVisibleArea,
  onApplyCustomPolygon,
  onClearCustomPolygon,
  onAddPlaceFromMap,
  onOptimizeForMustSee,
  onJumpToItineraryStop,
  fixedStops = [],
  lockedDayDates = [],
  onOpenFixedStopModal,
  onAddOrMovePlaceToDay,
  globalBaseLocation,
  onSetPlaceAsGlobalBase,
}) => {
  const { lang, tx } = useLanguage();
  const placesLib = useMapsLibrary('places');
  const routesLib = useMapsLibrary('routes');

  const currentAreaKey = useMemo(
    () => computeMapAreaKey(center, bounds),
    [center.lat, center.lng, bounds?.north, bounds?.south, bounds?.east, bounds?.west]
  );
  const initialCamera =
    savedCamera && savedCamera.areaKey === currentAreaKey ? savedCamera : null;
  const hasInitialFocus =
    Boolean(focusPlaceRequest) &&
    Number.isFinite(focusPlaceRequest!.lat) &&
    Number.isFinite(focusPlaceRequest!.lng);
  const initialMapZoom = hasInitialFocus ? 16 : initialCamera?.zoom ?? 12;
  const initialMapCenter = hasInitialFocus
    ? computeToolbarClearedFocusCenter(
        focusPlaceRequest!.lat,
        focusPlaceRequest!.lng,
        initialMapZoom
      )
    : initialCamera?.center ?? center;

  const [viewportBounds, setViewportBounds] = useState<BoundingBox | null>(bounds || null);
  const [viewportZoom, setViewportZoom] = useState<number>(initialMapZoom);
  const [viewportCenter, setViewportCenter] = useState<{ lat: number; lng: number }>(
    initialMapCenter
  );

  // Native Google Maps POI visibility (hidden by default; streets/squares/bridges & metro/train stations stay visible)
  const [showMapsPois, setShowMapsPois] = useState<boolean>(false);

  // Saved Places visibility toggles
  const [showNonItinerarySaved, setShowNonItinerarySaved] = useState<boolean>(true);
  const [onlyUnvisitedSavedMode, setOnlyUnvisitedSavedMode] = useState<boolean>(false);

  // Draft popup state when user clicks a native Google Maps POI
  const [draftNewPlace, setDraftNewPlace] = useState<DraftNewMapPlace | null>(null);

  // Inline 2-step Must-see optimization & jump flow inside the existing Place InfoWindow
  const [inlineMustSeeState, setInlineMustSeeState] = useState<InlineMustSeeState | null>(null);

  // Graphical Lasso / Polygon sub-area drawing state
  const [lassoMode, setLassoMode] = useState<LassoDrawMode>('off');
  const [draftVertexCount, setDraftVertexCount] = useState<number>(0);
  const [finishPolygonNonce, setFinishPolygonNonce] = useState<number>(0);

  // Click-on-Map Anchor Picker draft state
  const [pickedAnchorDraft, setPickedAnchorDraft] = useState<PickedAnchorDraft | null>(null);
  const [selectedAnchorPin, setSelectedAnchorPin] = useState<GroupedAnchorPin | null>(null);

  // Left-click highlight & auto-center state (popups are strictly triggered by right-click)
  const [highlightedLegKey, setHighlightedLegKey] = useState<string | null>(null);
  const [highlightedPinId, setHighlightedPinId] = useState<string | null>(null);
  const [highlightedPoiPoint, setHighlightedPoiPoint] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const [focusPathRequest, setFocusPathRequest] = useState<MapFocusPathRequest | null>(null);
  const lastItemRightClickAtRef = useRef<number>(0);

  const markItemRightClick = useCallback(() => {
    lastItemRightClickAtRef.current = performance.now();
  }, []);

  const shouldIgnoreMapRightClick = useCallback(() => {
    return performance.now() - lastItemRightClickAtRef.current < 220;
  }, []);

  const clearHighlights = useCallback(() => {
    setHighlightedLegKey(null);
    setHighlightedPinId(null);
    setHighlightedPoiPoint(null);
  }, []);

  const anchorLookupGuardRef = useRef(createAsyncRequestGuard());
  const addPlaceLookupGuardRef = useRef(createAsyncRequestGuard());

  useEffect(() => {
    const anchorGuard = createAsyncRequestGuard();
    const addPlaceGuard = createAsyncRequestGuard();
    anchorLookupGuardRef.current = anchorGuard;
    addPlaceLookupGuardRef.current = addPlaceGuard;
    return () => {
      anchorGuard.dispose();
      addPlaceGuard.dispose();
    };
  }, []);

  // Dismiss inline Must-see prompt if the user closes or switches to a different place
  useEffect(() => {
    setInlineMustSeeState((prev) => (prev && prev.placeId === selectedPlaceId ? prev : null));
  }, [selectedPlaceId]);

  useEffect(() => {
    anchorLookupGuardRef.current.invalidate();
    if (anchorPickRequest) {
      setLassoMode('off');
      setDraftNewPlace(null);
      setSelectedSegmentState(null);
      setSelectedAnchorPin(null);
      clearHighlights();
      onSelectPlace(null);
    } else {
      setPickedAnchorDraft(null);
    }
  }, [anchorPickRequest, onSelectPlace, clearHighlights]);

  // Dismiss any open POI draft popup or highlight if user switches into lasso drawing
  useEffect(() => {
    if (lassoMode !== 'off') {
      setDraftNewPlace(null);
      clearHighlights();
    }
  }, [lassoMode, clearHighlights]);

  // Clear active leg/pin highlights when switching day filter or saved-only view
  useEffect(() => {
    clearHighlights();
  }, [activeDayFilter, onlyUnvisitedSavedMode, clearHighlights]);

  // Press Escape to clear active map highlight and close open popups
  useEffect(() => {
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      if (lassoMode !== 'off' || anchorPickRequest) return;
      clearHighlights();
      setSelectedSegmentState(null);
      setSelectedAnchorPin(null);
      setDraftNewPlace(null);
      onSelectPlace(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lassoMode, anchorPickRequest, clearHighlights, onSelectPlace]);

  const handleMapClickForAnchor = useCallback(
    async (pt: { lat: number; lng: number }) => {
      const guard = anchorLookupGuardRef.current;
      const reqToken = guard.next();
      const coordFallback = `${pt.lat.toFixed(5)}, ${pt.lng.toFixed(5)}`;
      setPickedAnchorDraft({
        lat: pt.lat,
        lng: pt.lng,
        label: tx('Base / Alloggio su mappa', 'Base / Hotel on map'),
        address: coordFallback,
        isLookingUp: Boolean(placesLib),
      });

      if (!placesLib) return;
      try {
        const { Place } = placesLib;
        const res = await Place.searchNearby({
          locationRestriction: {
            center: pt,
            radius: 45,
          },
          fields: ['id', 'displayName', 'formattedAddress', 'googleMapsURI'],
          maxResultCount: 1,
        });
        if (!guard.isCurrent(reqToken)) return;
        const nearest = res.places?.[0];
        setPickedAnchorDraft((prev) => {
          if (!prev || prev.lat !== pt.lat || prev.lng !== pt.lng) return prev;
          if (!nearest) return { ...prev, isLookingUp: false };
          return {
            ...prev,
            label: nearest.displayName || prev.label,
            address: nearest.formattedAddress || prev.address,
            googlePlaceId: nearest.id || undefined,
            googleMapsUrl: sanitizeExternalUrl(nearest.googleMapsURI),
            isLookingUp: false,
          };
        });
      } catch {
        if (!guard.isCurrent(reqToken)) return;
        setPickedAnchorDraft((prev) => (prev ? { ...prev, isLookingUp: false } : null));
      }
    },
    [placesLib, tx]
  );

  // Pick a native Google Maps POI or arbitrary point on the map to save as a new Saved Place
  const allPlacesRef = useRef<SavedPlace[]>(allPlaces);
  useEffect(() => {
    allPlacesRef.current = allPlaces;
  }, [allPlaces]);

  const handlePickNewPlaceFromMap = useCallback(
    async (payload: { lat: number; lng: number; googlePlaceId?: string }) => {
      const guard = addPlaceLookupGuardRef.current;
      const reqToken = guard.next();
      onSelectPlace(null);
      setSelectedSegmentState(null);
      setSelectedAnchorPin(null);

      const coordAddress = `${payload.lat.toFixed(5)}, ${payload.lng.toFixed(5)}`;

      // Check immediate match by googlePlaceId before network lookup
      if (payload.googlePlaceId) {
        const existingById = allPlacesRef.current.find(
          (p) => p.googlePlaceId && p.googlePlaceId === payload.googlePlaceId
        );
        if (existingById) {
          setDraftNewPlace({
            lat: existingById.lat,
            lng: existingById.lng,
            title: existingById.title,
            address: existingById.address,
            googlePlaceId: existingById.googlePlaceId,
            googleMapsUrl: existingById.googleMapsUrl,
            isLoading: false,
            existingPlaceId: existingById.id,
          });
          return;
        }
      }

      setDraftNewPlace({
        lat: payload.lat,
        lng: payload.lng,
        title: '',
        address: coordAddress,
        googlePlaceId: payload.googlePlaceId,
        googleMapsUrl: `https://www.google.com/maps/search/?api=1&query=${payload.lat},${payload.lng}`,
        isLoading: Boolean(placesLib),
      });

      if (!placesLib) return;

      try {
        const { Place } = placesLib;
        let fetchedPlace: unknown = null;

        if (payload.googlePlaceId) {
          const pInstance = new Place({ id: payload.googlePlaceId });
          await pInstance.fetchFields({
            fields: [...PLACES_ENRICHMENT_FIELDS],
          });
          fetchedPlace = pInstance;
        } else {
          const res = await Place.searchNearby({
            locationRestriction: {
              center: { lat: payload.lat, lng: payload.lng },
              radius: 40,
            },
            fields: [...PLACES_ENRICHMENT_FIELDS],
            maxResultCount: 1,
          });
          fetchedPlace = res.places?.[0] || null;
        }

        if (!guard.isCurrent(reqToken)) return;

        if (!fetchedPlace) {
          setDraftNewPlace((prev) => (prev ? { ...prev, isLoading: false } : null));
          return;
        }

        const meta = extractGooglePlaceMetadata(fetchedPlace);
        const resolvedLat = meta.lat ?? payload.lat;
        const resolvedLng = meta.lng ?? payload.lng;
        const resolvedTitle = meta.displayName || '';

        // Detect existing saved place by googlePlaceId or near-identical coordinates + name
        const duplicate = allPlacesRef.current.find((p) => {
          if (meta.googlePlaceId && p.googlePlaceId === meta.googlePlaceId) return true;
          if (
            resolvedTitle &&
            p.title.trim().toLowerCase() === resolvedTitle.trim().toLowerCase() &&
            areCloseCoords(p, { lat: resolvedLat, lng: resolvedLng }, 80)
          ) {
            return true;
          }
          return false;
        });

        setDraftNewPlace({
          lat: resolvedLat,
          lng: resolvedLng,
          title: duplicate?.title || resolvedTitle,
          address: duplicate?.address || meta.formattedAddress || coordAddress,
          googlePlaceId: meta.googlePlaceId || payload.googlePlaceId,
          googleMapsUrl:
            meta.googleMapsUrl ||
            `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
              resolvedTitle || `${resolvedLat},${resolvedLng}`
            )}`,
          rating: meta.rating,
          userRatingsTotal: meta.userRatingsTotal,
          priceLevel: meta.priceLevel,
          servesVegetarianFood: meta.servesVegetarianFood,
          primaryPlaceType: meta.primaryPlaceType,
          googlePlaceTypes: meta.googlePlaceTypes,
          openingHoursText: meta.openingHoursText,
          openingPeriods: meta.openingPeriods,
          isOpen24Hours: meta.isOpen24Hours,
          businessStatus: meta.businessStatus,
          websiteUrl: meta.websiteUrl,
          isReservable: meta.isReservable,
          isLoading: false,
          existingPlaceId: duplicate?.id,
        });
      } catch {
        if (!guard.isCurrent(reqToken)) return;
        setDraftNewPlace((prev) => (prev ? { ...prev, isLoading: false } : null));
      }
    },
    [placesLib, onSelectPlace]
  );

  const handleConfirmAddDraftPlace = useCallback(
    (form: { title: string; listId: string; role: PlaceRole; addToDayNumber?: number }) => {
      if (!draftNewPlace) return;
      const targetList = lists.find((l) => l.id === form.listId);
      const listId = targetList?.id || form.listId || 'list-manual-map';
      const listName = targetList?.label || tx('Salvati da Mappa', 'Saved from Map');
      const now = new Date().toISOString();
      const newPlace: SavedPlace = {
        id: `place-map-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        title: form.title,
        address: draftNewPlace.address,
        lat: draftNewPlace.lat,
        lng: draftNewPlace.lng,
        listIds: [listId],
        listNames: [listName],
        listType: targetList?.listType || 'custom',
        customIcon: targetList?.defaultIcon,
        category: deriveCategoryFromRoleAndTypes(form.role, draftNewPlace.primaryPlaceType),
        role: form.role,
        votes: {},
        isCustomAdded: true,
        savedAt: now,
        googlePlaceId: draftNewPlace.googlePlaceId,
        googleMapsUrl:
          draftNewPlace.googleMapsUrl ||
          `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
            `${form.title} ${draftNewPlace.address}`.trim()
          )}`,
        websiteUrl: draftNewPlace.websiteUrl,
        rating: draftNewPlace.rating,
        userRatingsTotal: draftNewPlace.userRatingsTotal,
        priceLevel: draftNewPlace.priceLevel,
        servesVegetarianFood: draftNewPlace.servesVegetarianFood,
        primaryPlaceType: draftNewPlace.primaryPlaceType,
        googlePlaceTypes: draftNewPlace.googlePlaceTypes,
        openingHoursText: draftNewPlace.openingHoursText,
        openingPeriods: draftNewPlace.openingPeriods,
        isOpen24Hours: draftNewPlace.isOpen24Hours,
        businessStatus: draftNewPlace.businessStatus,
        isReservable: draftNewPlace.isReservable,
        isEnriched: Boolean(
          draftNewPlace.googlePlaceId ||
            draftNewPlace.openingHoursText?.length ||
            draftNewPlace.rating
        ),
        enrichedAt: now,
      };

      const saved = onAddPlaceFromMap(newPlace);
      if (typeof form.addToDayNumber === 'number' && onAddOrMovePlaceToDay) {
        onAddOrMovePlaceToDay(saved, form.addToDayNumber);
      }
      setDraftNewPlace(null);
      onSelectPlace(saved);
    },
    [draftNewPlace, lists, onAddPlaceFromMap, onAddOrMovePlaceToDay, onSelectPlace, tx]
  );

  const [computeAllDaysNonce, setComputeAllDaysNonce] = useState<number>(0);
  const [computedLegsByKey, setComputedLegsByKey] = useState<Record<string, ComputedLegRoute>>({});
  const [isComputingRoutes, setIsComputingRoutes] = useState<boolean>(false);
  const [retryingLegKey, setRetryingLegKey] = useState<string | null>(null);
  const [selectedSegmentState, setSelectedSegmentState] = useState<{
    segment: RouteVisualSegment;
    position: { lat: number; lng: number };
  } | null>(null);

  const itinerariesRef = useRef<DayItinerary[]>(itineraries);
  useEffect(() => {
    itinerariesRef.current = itineraries;
  }, [itineraries]);

  const langRef = useRef(lang);
  langRef.current = lang;

  // Primitive serialized key of legs to compute so useEffect never triggers infinite loops
  const targetLegsSignature = useMemo(() => {
    if (itineraries.length === 0) return '';
    const days =
      activeDayFilter === 'all'
        ? itineraries
        : itineraries.filter((d) => d.dayNumber === activeDayFilter);

    const keys: string[] = [];
    for (const day of days) {
      const activeStops = day.stops.filter((s) => isStopIncludedInRoute(s));
      for (let i = 1; i < activeStops.length; i++) {
        keys.push(buildLegCacheKey(activeStops[i - 1], activeStops[i], day));
      }
    }
    return `${activeDayFilter}|${computeAllDaysNonce}|${keys.join(';')}`;
  }, [itineraries, activeDayFilter, computeAllDaysNonce]);

  // Automatically compute real Google Maps Routes API legs for the displayed day (or all days on demand)
  useEffect(() => {
    if (!routesLib?.Route?.computeRoutes || !targetLegsSignature) {
      setIsComputingRoutes(false);
      return;
    }

    const currentItineraries = itinerariesRef.current;
    const daysToRender =
      activeDayFilter === 'all'
        ? currentItineraries
        : currentItineraries.filter((d) => d.dayNumber === activeDayFilter);

    const pairs: Array<{
      key: string;
      day: DayItinerary;
      from: DayItinerary['stops'][number];
      to: DayItinerary['stops'][number];
    }> = [];

    for (const day of daysToRender) {
      const activeStops = day.stops.filter((s) => isStopIncludedInRoute(s));
      for (let i = 1; i < activeStops.length; i++) {
        const from = activeStops[i - 1];
        const to = activeStops[i];
        pairs.push({
          key: buildLegCacheKey(from, to, day),
          day,
          from,
          to,
        });
      }
    }

    if (pairs.length === 0) {
      setIsComputingRoutes(false);
      return;
    }

    const cachedSnapshot: Record<string, ComputedLegRoute> = {};
    const missingPairs: typeof pairs = [];
    for (const pair of pairs) {
      const hit = getCachedLegRoute(pair.key);
      if (hit && !hit.usedFallback) {
        cachedSnapshot[pair.key] = hit;
      } else {
        missingPairs.push(pair);
      }
    }

    if (Object.keys(cachedSnapshot).length > 0) {
      setComputedLegsByKey((prev) => ({ ...prev, ...cachedSnapshot }));
    }

    if (activeDayFilter === 'all' && computeAllDaysNonce === 0) {
      setIsComputingRoutes(false);
      return;
    }

    if (missingPairs.length === 0) {
      setIsComputingRoutes(false);
      return;
    }

    let cancelled = false;
    setIsComputingRoutes(true);

    (async () => {
      const CONCURRENCY = 1;
      let cursor = 0;

      const worker = async () => {
        while (cursor < missingPairs.length) {
          if (cancelled) return;
          const item = missingPairs[cursor++];
          try {
            const result = await computeRealLegRoute(routesLib, item.day, item.from, item.to, {
              lang: langRef.current,
            });
            if (!cancelled) {
              setComputedLegsByKey((prev) => ({ ...prev, [result.cacheKey]: result }));
            }
          } catch (err) {
            console.warn('Leg route computation error:', err);
          }
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(CONCURRENCY, missingPairs.length) }, () => worker())
      );

      if (!cancelled) {
        setIsComputingRoutes(false);
      }
    })();

    return () => {
      cancelled = true;
      setIsComputingRoutes(false);
    };
  }, [routesLib, activeDayFilter, computeAllDaysNonce, targetLegsSignature]);

  // On-demand retry for an estimated fallback segment directly from the Map route tooltip
  const handleRetrySegmentLeg = useCallback(
    async (seg: RouteVisualSegment) => {
      const currentItineraries = itinerariesRef.current;
      let match: {
        day: DayItinerary;
        from: DayItinerary['stops'][number];
        to: DayItinerary['stops'][number];
        key: string;
      } | null = null;

      for (const day of currentItineraries) {
        if (day.dayNumber !== seg.dayNumber) continue;
        const activeStops = day.stops.filter((s) => isStopIncludedInRoute(s));
        for (let i = 1; i < activeStops.length; i++) {
          const from = activeStops[i - 1];
          const to = activeStops[i];
          const key = buildLegCacheKey(from, to, day);
          if (
            (seg.legCacheKey && key === seg.legCacheKey) ||
            (from.place.title === seg.fromTitle && to.place.title === seg.toTitle)
          ) {
            match = { day, from, to, key };
            break;
          }
        }
        if (match) break;
      }

      if (!match) return;

      setRetryingLegKey(match.key);
      try {
        const result = await computeRealLegRoute(routesLib, match.day, match.from, match.to, {
          lang: langRef.current,
          forceRefresh: true,
        });
        setComputedLegsByKey((prev) => ({ ...prev, [result.cacheKey]: result }));
        const timed = attachSegmentScheduleTimes(
          result.segments,
          match.from.departureTime,
          match.to.arrivalTime
        );
        const preferred =
          timed.find(
            (s) =>
              s.visualMode !== 'walk' &&
              Boolean(s.lineShortName || s.lineName || s.departureStop)
          ) || timed[0];
        if (preferred) {
          setSelectedSegmentState((prev) =>
            prev
              ? {
                  segment: preferred,
                  position: preferred.midpoint,
                }
              : prev
          );
        }
      } catch (err) {
        console.warn('Manual map segment retry error:', err);
      } finally {
        setRetryingLegKey((prev) => (prev === match?.key ? null : prev));
      }
    },
    [routesLib]
  );

  // Assemble visible visual route segments (empty when `onlyUnvisitedSavedMode` is enabled)
  const { visibleRouteSegments, hasUncachedAllDayLegs, hasWalkingSegments } = useMemo(() => {
    if (itineraries.length === 0 || onlyUnvisitedSavedMode) {
      return {
        visibleRouteSegments: [] as RouteVisualSegment[],
        hasUncachedAllDayLegs: false,
        hasWalkingSegments: false,
      };
    }

    const days =
      activeDayFilter === 'all'
        ? itineraries
        : itineraries.filter((d) => d.dayNumber === activeDayFilter);

    const segs: RouteVisualSegment[] = [];
    let uncached = false;
    let walking = false;

    for (const day of days) {
      const activeStops = day.stops.filter((s) => isStopIncludedInRoute(s));
      for (let i = 1; i < activeStops.length; i++) {
        const from = activeStops[i - 1];
        const to = activeStops[i];
        const key = buildLegCacheKey(from, to, day);
        const computed = getCachedLegRoute(key) || computedLegsByKey[key];
        if (computed) {
          if (computed.hasWalking) walking = true;
          const timedSegments = attachSegmentScheduleTimes(
            computed.segments,
            from.departureTime,
            to.arrivalTime
          );
          segs.push(...timedSegments);
        } else {
          uncached = true;
        }
      }
    }

    return {
      visibleRouteSegments: segs,
      hasUncachedAllDayLegs: uncached,
      hasWalkingSegments: walking,
    };
  }, [itineraries, activeDayFilter, computedLegsByKey, onlyUnvisitedSavedMode]);

  const zoomToClusterRef = useRef<(item: MapClusterItem) => void>(() => {});
  const registerZoomHandler = useCallback((fn: (item: MapClusterItem) => void) => {
    zoomToClusterRef.current = fn;
  }, []);

  const handleCameraUpdate = useCallback(
    (b: BoundingBox | null, z: number, c: { lat: number; lng: number }) => {
      setViewportBounds(b);
      setViewportZoom(z);
      setViewportCenter(c);
      onSaveCamera?.({
        center: c,
        zoom: z,
        areaKey: currentAreaKey,
      });
    },
    [onSaveCamera, currentAreaKey]
  );

  // Enabled list lookup dictionary
  const enabledListDict = useMemo(() => {
    const dict: Record<string, boolean> = {};
    lists.forEach((l) => {
      dict[l.id] = l.enabled;
    });
    return dict;
  }, [lists]);

  // Places eligible for map rendering (filtered by enabled lists, hiding utility/logistics clutter,
  // while always preserving an explicitly selected/located place so "Show on map" never hides it)
  const visibleMapPlaces = useMemo(() => {
    return allPlaces.filter((p) => {
      if (p.needsGeocoding) return false;
      if (selectedPlaceId && p.id === selectedPlaceId) return true;
      if (p.role === 'utility' || p.role === 'logistics') {
        return false;
      }
      if (p.listIds && p.listIds.length > 0) {
        return p.listIds.some((id) => enabledListDict[id] !== false);
      }
      return true;
    });
  }, [allPlaces, enabledListDict, selectedPlaceId]);

  // Memoized O(1) lookup dictionary scoped solely to `allPlaces`
  const masterById = useMemo(() => {
    const dict: Record<string, SavedPlace> = {};
    for (const p of allPlaces) {
      dict[p.id] = p;
    }
    return dict;
  }, [allPlaces]);

  // Lookup of ALL active stops across ALL trip days (used for "Solo non visitati" + Map-to-Itinerary jump)
  const { allDaysItineraryDict, allItineraryPlaceIds } = useMemo(() => {
    const dict: Record<string, ItineraryStopMeta> = {};
    const ids = new Set<string>();
    for (const day of itineraries) {
      const displayNumbers = computeDayStopDisplayNumbers(day.stops);
      day.stops.forEach((s, idx) => {
        if (s.anchorKind || s.removedState) return;
        const pid = s.place.id;
        ids.add(pid);
        if (!dict[pid]) {
          dict[pid] = {
            dayNumber: day.dayNumber,
            stopIndex: displayNumbers[idx] || 0,
            color: day.color,
            arrivalTime: s.arrivalTime,
            departureTime: s.departureTime,
            isHypothesis: Boolean(s.isHypothesis),
          };
        }
      });
    }
    return { allDaysItineraryDict: dict, allItineraryPlaceIds: ids };
  }, [itineraries]);

  // Always show active itinerary sightseeing & hypothesis stops individually with 1:1 numbering parity with TripPlannerView
  const itineraryOverlayStops = useMemo(() => {
    if (onlyUnvisitedSavedMode) return [];
    const list: Array<{
      stopIndex: number;
      dayNumber: number;
      color: string;
      place: SavedPlace;
      arrivalTime: string;
      departureTime: string;
      isHypothesis: boolean;
    }> = [];
    const targetDays =
      activeDayFilter === 'all'
        ? itineraries
        : itineraries.filter((d) => d.dayNumber === activeDayFilter);
    targetDays.forEach((day) => {
      const displayNumbers = computeDayStopDisplayNumbers(day.stops);
      day.stops.forEach((s, idx) => {
        if (s.anchorKind || s.removedState) return;
        list.push({
          stopIndex: displayNumbers[idx] || 0,
          dayNumber: day.dayNumber,
          color: day.color,
          place: masterById[s.place.id] || s.place,
          arrivalTime: s.arrivalTime,
          departureTime: s.departureTime,
          isHypothesis: Boolean(s.isHypothesis),
        });
      });
    });
    return list;
  }, [itineraries, activeDayFilter, masterById, onlyUnvisitedSavedMode]);

  // Map Itinerary stop lookup (placeId -> sequence metadata) for deduplicating markers & enriching InfoWindow
  const { itineraryStopDict, activeItineraryPlaceIds } = useMemo(() => {
    const dict: Record<string, ItineraryStopMeta> = {};
    const ids = new Set<string>();
    for (const st of itineraryOverlayStops) {
      ids.add(st.place.id);
      if (!dict[st.place.id]) {
        dict[st.place.id] = {
          dayNumber: st.dayNumber,
          stopIndex: st.stopIndex,
          color: st.color,
          arrivalTime: st.arrivalTime,
          departureTime: st.departureTime,
          isHypothesis: st.isHypothesis,
        };
      }
    }
    return { itineraryStopDict: dict, activeItineraryPlaceIds: ids };
  }, [itineraryOverlayStops]);

  // Count of Saved Places in the active area untouched across ALL itinerary days
  const unvisitedSavedCount = useMemo(() => {
    return areaPlaces.filter(
      (p) =>
        !p.needsGeocoding &&
        p.role !== 'utility' &&
        p.role !== 'logistics' &&
        !allItineraryPlaceIds.has(p.id) &&
        (!p.listIds || p.listIds.length === 0 || p.listIds.some((id) => enabledListDict[id] !== false))
    ).length;
  }, [areaPlaces, allItineraryPlaceIds, enabledListDict]);

  // Apply the two new Saved Places visibility toggles before clustering
  const filteredMapPlaces = useMemo(() => {
    return filterMapSavedPlaces({
      places: visibleMapPlaces,
      activeItineraryPlaceIds,
      allItineraryPlaceIds,
      showNonItinerarySaved,
      onlyUnvisitedSavedMode,
    });
  }, [
    visibleMapPlaces,
    activeItineraryPlaceIds,
    allItineraryPlaceIds,
    showNonItinerarySaved,
    onlyUnvisitedSavedMode,
  ]);

  // Ensure an explicit "Show on map" focus request always reveals the target pin
  const lastHandledFocusNonceRef = useRef<number>(0);
  useEffect(() => {
    if (!focusPlaceRequest || focusPlaceRequest.nonce === lastHandledFocusNonceRef.current) return;
    lastHandledFocusNonceRef.current = focusPlaceRequest.nonce;
    setShowNonItinerarySaved(true);
    if (onlyUnvisitedSavedMode && allItineraryPlaceIds.has(focusPlaceRequest.placeId)) {
      setOnlyUnvisitedSavedMode(false);
    }
  }, [focusPlaceRequest, onlyUnvisitedSavedMode, allItineraryPlaceIds]);

  // Compute viewport clusters at 60fps, always keeping an explicitly selected place unclustered
  const clusteredMarkers = useMemo(() => {
    const baseClusters = buildViewportClusters(filteredMapPlaces, viewportBounds, viewportZoom, 140);
    if (!selectedPlaceId) return baseClusters;
    const alreadyIndividual = baseClusters.some(
      (item) => !item.isCluster && item.place?.id === selectedPlaceId
    );
    if (alreadyIndividual) return baseClusters;
    const target = filteredMapPlaces.find((p) => p.id === selectedPlaceId);
    if (!target) return baseClusters;
    return [
      ...baseClusters,
      {
        id: target.id,
        isCluster: false,
        lat: target.lat,
        lng: target.lng,
        count: 1,
        places: [target],
        place: target,
        dominantColor: target.role === 'lodging' ? '#0891B2' : '#059669',
      },
    ];
  }, [filteredMapPlaces, viewportBounds, viewportZoom, selectedPlaceId]);

  // Dedicated anchor pins (hidden in "Solo non visitati" mode)
  const groupedAnchorPins = useMemo<GroupedAnchorPin[]>(() => {
    if (onlyUnvisitedSavedMode) return [];
    const targetDays =
      activeDayFilter === 'all'
        ? itineraries
        : itineraries.filter((d) => d.dayNumber === activeDayFilter);

    const groups: GroupedAnchorPin[] = [];

    targetDays.forEach((day) => {
      day.stops.forEach((s) => {
        if (!s.anchorKind || s.removedState) return;
        const existing = groups.find((g) => areCloseCoords(g, s.place, 45));
        const roleEntry = {
          dayNumber: day.dayNumber,
          kind: s.anchorKind,
          arrivalTime: s.arrivalTime,
          departureTime: s.departureTime,
          durationMinutes: s.durationMinutes,
        };
        if (existing) {
          existing.roles.push(roleEntry);
          const distinctKinds = new Set(existing.roles.map((r) => r.kind));
          if (distinctKinds.size > 1) {
            existing.primaryKind = 'base';
          }
        } else {
          // Link anchor back to the underlying saved place (e.g. a Hotel list item) when coordinates match
          const nearbyCandidates = allPlaces.filter(
            (p) => !p.needsGeocoding && areCloseCoords(p, s.place, 45)
          );
          const matchedSavedPlace =
            nearbyCandidates.find((p) => p.role === 'lodging') ||
            nearbyCandidates.find(
              (p) => p.title.trim().toLowerCase() === (s.place.title || '').trim().toLowerCase()
            ) ||
            nearbyCandidates[0];
          groups.push({
            id: `anchor-pin-${s.place.lat.toFixed(5)}-${s.place.lng.toFixed(5)}-${groups.length}`,
            lat: s.place.lat,
            lng: s.place.lng,
            title: s.place.title,
            address: s.place.address,
            googleMapsUrl: s.place.googleMapsUrl || matchedSavedPlace?.googleMapsUrl,
            matchedSavedPlace,
            roles: [roleEntry],
            primaryKind: s.anchorKind,
          });
        }
      });
    });

    return groups;
  }, [itineraries, activeDayFilter, onlyUnvisitedSavedMode, allPlaces]);

  const selectedPlace = useMemo(() => {
    if (!selectedPlaceId) return null;
    return (
      allPlaces.find((p) => p.id === selectedPlaceId) ||
      itineraryOverlayStops.find((st) => st.place.id === selectedPlaceId)?.place ||
      null
    );
  }, [allPlaces, itineraryOverlayStops, selectedPlaceId]);

  const pinsInCurrentViewport = useMemo(() => {
    if (!viewportBounds) return areaPlaces.length;
    return visibleMapPlaces.filter(
      (p) =>
        p.lat <= viewportBounds.north &&
        p.lat >= viewportBounds.south &&
        p.lng <= viewportBounds.east &&
        p.lng >= viewportBounds.west
    ).length;
  }, [visibleMapPlaces, viewportBounds, areaPlaces.length]);

  // Handle voting directly inside the Map Place InfoWindow (triggers inline 2-step Must-see flow)
  const handleMapInfoWindowVote = useCallback(
    (placeId: string, memberId: string, vote: 'yes' | 'no' | 'neutral') => {
      if (vote === 'yes') {
        onVote(placeId, memberId, 'yes', { suppressGlobalPrompt: true });
        setInlineMustSeeState({ placeId, step: 'ask_optimize' });
      } else {
        setInlineMustSeeState(null);
        onVote(placeId, memberId, vote, { suppressGlobalPrompt: vote === 'neutral' });
      }
    },
    [onVote]
  );

  const handleConfirmInlineMustSeeOptimize = useCallback(
    (placeId: string) => {
      const outcome = onOptimizeForMustSee(placeId);
      setInlineMustSeeState({
        placeId,
        step: 'result',
        placed: outcome.placed,
        warningReason: outcome.warningReason,
      });
    },
    [onOptimizeForMustSee]
  );

  const highlightLegByKey = useCallback(
    (legKey: string, fallbackPoints?: Array<{ lat: number; lng: number }>) => {
      const matched = visibleRouteSegments.filter((s) => getSegmentLegId(s) === legKey);
      const pts: Array<{ lat: number; lng: number }> = [];
      matched.forEach((s) => {
        s.path.forEach((pt) => pts.push(pt));
      });
      if (fallbackPoints && fallbackPoints.length > 0) {
        fallbackPoints.forEach((pt) => pts.push(pt));
      }

      setHighlightedLegKey(legKey);
      setHighlightedPinId(null);
      setHighlightedPoiPoint(null);
      setSelectedSegmentState(null);
      setSelectedAnchorPin(null);
      setDraftNewPlace(null);
      onSelectPlace(null);

      if (pts.length > 0) {
        setFocusPathRequest({ points: pts, nonce: Date.now() });
      }
    },
    [visibleRouteSegments, onSelectPlace]
  );

  const highlightIncomingLegForStop = useCallback(
    (dayNumber: number, placeId: string, placeLat: number, placeLng: number) => {
      const day = itineraries.find((d) => d.dayNumber === dayNumber);
      if (day) {
        const activeStops = day.stops.filter((s) => isStopIncludedInRoute(s));
        const idx = activeStops.findIndex(
          (s) => !s.anchorKind && s.place.id === placeId
        );
        if (idx > 0) {
          const from = activeStops[idx - 1];
          const to = activeStops[idx];
          const exactKey = buildLegCacheKey(from, to, day);
          const hasExact = visibleRouteSegments.some((s) => getSegmentLegId(s) === exactKey);
          const fallbackMatch = !hasExact
            ? visibleRouteSegments.find(
                (s) =>
                  s.dayNumber === dayNumber &&
                  s.fromTitle === from.place.title &&
                  s.toTitle === to.place.title
              )
            : null;
          const resolvedKey = fallbackMatch ? getSegmentLegId(fallbackMatch) : exactKey;
          highlightLegByKey(resolvedKey, [
            { lat: from.place.lat, lng: from.place.lng },
            { lat: to.place.lat, lng: to.place.lng },
          ]);
          return;
        }
      }

      // First stop with no incoming leg: highlight stop pin & center camera
      setHighlightedLegKey(null);
      setHighlightedPoiPoint(null);
      setHighlightedPinId(placeId);
      setSelectedSegmentState(null);
      setSelectedAnchorPin(null);
      setDraftNewPlace(null);
      onSelectPlace(null);
      setFocusPathRequest({ points: [{ lat: placeLat, lng: placeLng }], nonce: Date.now() });
    },
    [itineraries, visibleRouteSegments, highlightLegByKey, onSelectPlace]
  );

  const highlightIncomingLegForAnchor = useCallback(
    (pin: GroupedAnchorPin) => {
      const candidateRoles = pin.roles.filter(
        (r) =>
          (r.kind === 'evening_return' || r.kind === 'midday_break') &&
          (activeDayFilter === 'all' || r.dayNumber === activeDayFilter)
      );
      for (const role of candidateRoles) {
        const day = itineraries.find((d) => d.dayNumber === role.dayNumber);
        if (!day) continue;
        const activeStops = day.stops.filter((s) => isStopIncludedInRoute(s));
        const idx = activeStops.findIndex(
          (s) => s.anchorKind === role.kind && areCloseCoords(s.place, pin, 45)
        );
        if (idx > 0) {
          const from = activeStops[idx - 1];
          const to = activeStops[idx];
          const exactKey = buildLegCacheKey(from, to, day);
          const hasExact = visibleRouteSegments.some((s) => getSegmentLegId(s) === exactKey);
          const fallbackMatch = !hasExact
            ? visibleRouteSegments.find(
                (s) =>
                  s.dayNumber === day.dayNumber &&
                  s.fromTitle === from.place.title &&
                  s.toTitle === to.place.title
              )
            : null;
          const resolvedKey = fallbackMatch ? getSegmentLegId(fallbackMatch) : exactKey;
          highlightLegByKey(resolvedKey, [
            { lat: from.place.lat, lng: from.place.lng },
            { lat: to.place.lat, lng: to.place.lng },
          ]);
          return;
        }
      }

      setHighlightedLegKey(null);
      setHighlightedPoiPoint(null);
      setHighlightedPinId(pin.id);
      setSelectedSegmentState(null);
      setSelectedAnchorPin(null);
      setDraftNewPlace(null);
      onSelectPlace(null);
      setFocusPathRequest({ points: [{ lat: pin.lat, lng: pin.lng }], nonce: Date.now() });
    },
    [itineraries, activeDayFilter, visibleRouteSegments, highlightLegByKey, onSelectPlace]
  );

  const highlightSavedPin = useCallback(
    (place: SavedPlace) => {
      setHighlightedLegKey(null);
      setHighlightedPoiPoint(null);
      setHighlightedPinId(place.id);
      setSelectedSegmentState(null);
      setSelectedAnchorPin(null);
      setDraftNewPlace(null);
      onSelectPlace(null);
      setFocusPathRequest({ points: [{ lat: place.lat, lng: place.lng }], nonce: Date.now() });
    },
    [onSelectPlace]
  );

  return (
    <div className="w-full h-[calc(100vh-148px)] min-h-[560px] flex flex-col bg-slate-100 overflow-hidden">
      {/* Main Full-Width Google Map Container */}
      <div
        className="relative flex-1 w-full min-h-0"
        onContextMenu={(e) => e.preventDefault()}
      >
        <MapTopToolbar
          areaPlacesCount={areaPlaces.length}
          pinsInCurrentViewport={pinsInCurrentViewport}
          viewportBounds={viewportBounds}
          viewportCenter={viewportCenter}
          lassoMode={lassoMode}
          setLassoMode={setLassoMode}
          showMapsPois={showMapsPois}
          setShowMapsPois={setShowMapsPois}
          showNonItinerarySaved={showNonItinerarySaved}
          setShowNonItinerarySaved={setShowNonItinerarySaved}
          onlyUnvisitedSavedMode={onlyUnvisitedSavedMode}
          setOnlyUnvisitedSavedMode={setOnlyUnvisitedSavedMode}
          unvisitedSavedCount={unvisitedSavedCount}
          itineraries={itineraries}
          activeDayFilter={activeDayFilter}
          onSelectDayFilter={onSelectDayFilter}
          hasUncachedAllDayLegs={hasUncachedAllDayLegs}
          isComputingRoutes={isComputingRoutes}
          onComputeAllDays={() => setComputeAllDaysNonce((n) => n + 1)}
          onSelectPlace={onSelectPlace}
          onClearSelectedSegment={() => setSelectedSegmentState(null)}
          onPlanFromVisibleArea={onPlanFromVisibleArea}
          anchorPickRequest={anchorPickRequest}
          pickedAnchorDraft={pickedAnchorDraft}
          setPickedAnchorDraft={setPickedAnchorDraft}
          onCompleteAnchorPick={onCompleteAnchorPick}
          onCancelAnchorPick={onCancelAnchorPick}
          draftVertexCount={draftVertexCount}
          onFinishPolygon={() => setFinishPolygonNonce((n) => n + 1)}
          customPolygon={customPolygon}
          onClearCustomPolygon={onClearCustomPolygon}
        />

        <GoogleMap
          mapId={(import.meta.env.VITE_GOOGLE_MAPS_MAP_ID as string | undefined)?.trim() || 'DEMO_MAP_ID'}
          renderingType={RenderingType.RASTER}
          defaultCenter={initialMapCenter}
          defaultZoom={initialMapZoom}
          gestureHandling="greedy"
          disableDefaultUI={false}
          streetViewControl={false}
          mapTypeControl={false}
          fullscreenControl={true}
          style={{ width: '100%', height: '100%' }}
        >
          <MapPoiStyleController showMapsPois={showMapsPois} />
          <MapCameraController
            center={center}
            bounds={bounds}
            savedCamera={savedCamera}
            selectedPlace={selectedPlace}
            focusPlaceRequest={focusPlaceRequest}
            focusPathRequest={focusPathRequest}
            onCameraUpdate={handleCameraUpdate}
          />
          <MapZoomActions onZoomToCluster={registerZoomHandler} />
          <MapAnchorPickController
            active={Boolean(anchorPickRequest)}
            onPickPoint={(pt) => void handleMapClickForAnchor(pt)}
            onCancel={() => {
              setPickedAnchorDraft(null);
              onCancelAnchorPick?.();
            }}
          />
          <MapPoiAndAddPlaceController
            showMapsPois={showMapsPois}
            blockedByOtherTool={Boolean(anchorPickRequest) || lassoMode !== 'off'}
            shouldIgnoreRightClick={shouldIgnoreMapRightClick}
            onPickPlaceFromMap={(payload) => void handlePickNewPlaceFromMap(payload)}
            onHighlightPoiPoint={(pt) => {
              setHighlightedLegKey(null);
              setHighlightedPinId(null);
              setHighlightedPoiPoint(pt);
              setSelectedSegmentState(null);
              setSelectedAnchorPin(null);
              setDraftNewPlace(null);
              onSelectPlace(null);
              setFocusPathRequest({ points: [pt], nonce: Date.now() });
            }}
            onLeftClickEmptyMap={() => {
              clearHighlights();
              setSelectedSegmentState(null);
              setSelectedAnchorPin(null);
              setDraftNewPlace(null);
              onSelectPlace(null);
            }}
          />
          <MapLassoController
            drawMode={anchorPickRequest ? 'off' : lassoMode}
            activePolygon={customPolygon}
            onVertexCountChange={setDraftVertexCount}
            onCompletePolygon={(poly) => {
              setLassoMode('off');
              onApplyCustomPolygon(poly);
            }}
            onCancelDrawing={() => setLassoMode('off')}
            finishRequestNonce={finishPolygonNonce}
          />
          <RealRoutePolylinesOverlay
            segments={visibleRouteSegments}
            highlightedLegKey={highlightedLegKey}
            disableClicks={lassoMode !== 'off' || Boolean(anchorPickRequest)}
            onHighlightSegmentLeg={(seg) => {
              highlightLegByKey(getSegmentLegId(seg), seg.path);
            }}
            onOpenSegmentPopup={(seg, clickPos) => {
              markItemRightClick();
              onSelectPlace(null);
              setSelectedAnchorPin(null);
              setDraftNewPlace(null);
              setSelectedSegmentState({ segment: seg, position: clickPos });
            }}
          />

          {/* Live preview pin while picking an anchor on the map */}
          {pickedAnchorDraft && (
            <AdvancedMarker
              position={{ lat: pickedAnchorDraft.lat, lng: pickedAnchorDraft.lng }}
              zIndex={95}
            >
              <div className="px-2.5 h-8 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center gap-1.5 shadow-lg border-2 border-white">
                <Home className="w-3.5 h-3.5" />
                <span className="max-w-36 truncate">{pickedAnchorDraft.label}</span>
              </div>
            </AdvancedMarker>
          )}

          {/* Live preview pin for Draft New Saved Place */}
          {draftNewPlace && !draftNewPlace.existingPlaceId && (
            <AdvancedMarker
              position={{ lat: draftNewPlace.lat, lng: draftNewPlace.lng }}
              zIndex={92}
            >
              <div className="w-8 h-8 rounded-full bg-emerald-600 text-white flex items-center justify-center shadow-lg border-2 border-white">
                <MapPinPlus className="w-4 h-4" />
              </div>
            </AdvancedMarker>
          )}

          {/* Subtle visual highlight ring when user left-clicks a native Google Maps POI */}
          {highlightedPoiPoint && !draftNewPlace && (
            <AdvancedMarker position={highlightedPoiPoint} zIndex={82}>
              <div
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (lassoMode !== 'off' || anchorPickRequest) return;
                  markItemRightClick();
                  void handlePickNewPlaceFromMap(highlightedPoiPoint);
                }}
                className="w-9 h-9 rounded-full border-[3px] border-blue-600 bg-blue-500/20 shadow-[0_0_0_4px_rgba(37,99,235,0.25)] flex items-center justify-center cursor-pointer"
                title={tx(
                  'POI evidenziato · Tasto destro per aprire le opzioni',
                  'Highlighted POI · Right-click to open options'
                )}
              >
                <span className="w-2.5 h-2.5 rounded-full bg-blue-600 border border-white" />
              </div>
            </AdvancedMarker>
          )}

          {/* Icon-Free Compact Transport Mode Letters (M, B, T, X, A, V) + Line Code Badges (Walk keeps Footprints icon) */}
          {visibleRouteSegments.map((seg) => {
            if (seg.visualMode === 'walk' && seg.distanceMeters > 0 && seg.distanceMeters < 90) {
              return null;
            }
            const meta = getRouteModeBadgeMeta(seg.visualMode, lang);
            const isTransitSeg =
              seg.visualMode === 'metro' ||
              seg.visualMode === 'bus' ||
              seg.visualMode === 'tram' ||
              seg.visualMode === 'train';

            const vehicleLabels = isTransitSeg
              ? resolveTransitVehicleLabels({
                  vehicleType: seg.vehicleType,
                  vehicleName: seg.vehicleName,
                  lineName: seg.lineName,
                  lineShortName: seg.lineShortName,
                  visualMode: seg.visualMode,
                  lang,
                })
              : null;

            const shortCode = isTransitSeg
              ? resolveCompactLineCode(
                  seg.lineShortName,
                  seg.lineName,
                  vehicleLabels?.displayLabel,
                  seg.tripShortText
                )
              : undefined;

            const segLegKey = getSegmentLegId(seg);
            const isSegHighlighted = Boolean(highlightedLegKey && highlightedLegKey === segLegKey);
            const isSegDimmed = Boolean(highlightedLegKey && !isSegHighlighted);

            const tooltipLabel = `${vehicleLabels?.displayLabel || meta.label}${
              shortCode ? ` · ${tx('Linea', 'Line')} ${shortCode}` : ''
            } · ${seg.durationMinutes} min${
              seg.departureTime && seg.arrivalTime
                ? ` (${seg.departureTime}→${seg.arrivalTime})`
                : ''
            }${seg.departureStop && seg.arrivalStop ? ` · ${seg.departureStop} → ${seg.arrivalStop}` : ''} · ${tx(
              'Clic sx: evidenzia tratta · Clic dx: dettagli',
              'Left-click: highlight leg · Right-click: details'
            )}`;

            return (
              <AdvancedMarker
                key={`badge-${seg.id}`}
                position={seg.midpoint}
                zIndex={
                  isSegHighlighted
                    ? 74
                    : seg.visualMode === 'walk'
                    ? 36
                    : shortCode
                    ? 48
                    : 40
                }
                onClick={() => {
                  if (lassoMode !== 'off' || anchorPickRequest) return;
                  highlightLegByKey(segLegKey, seg.path);
                }}
              >
                <div
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (lassoMode !== 'off' || anchorPickRequest) return;
                    markItemRightClick();
                    onSelectPlace(null);
                    setSelectedAnchorPin(null);
                    setDraftNewPlace(null);
                    setSelectedSegmentState({ segment: seg, position: seg.midpoint });
                  }}
                  className={`transition-all ${
                    isSegHighlighted
                      ? 'scale-115 ring-2 ring-blue-600 ring-offset-1 rounded-full'
                      : isSegDimmed
                      ? 'opacity-40'
                      : ''
                  }`}
                >
                  <TransitModeBadge
                    visualMode={seg.visualMode}
                    lineCode={shortCode}
                    badgeLineColor={seg.badgeLineColor}
                    badgeTextColor={seg.badgeTextColor}
                    size="map"
                    title={tooltipLabel}
                    className="cursor-pointer hover:scale-110 transition-transform"
                  />
                </div>
              </AdvancedMarker>
            );
          })}

          {/* Clustered or Individual Saved Places Markers */}
          {clusteredMarkers.map((item) => {
            if (item.isCluster) {
              const size =
                item.count >= 500
                  ? 'w-12 h-12 text-xs'
                  : item.count >= 100
                  ? 'w-10 h-10 text-xs'
                  : 'w-8 h-8 text-[11px]';
              return (
                <AdvancedMarker
                  key={item.id}
                  position={{ lat: item.lat, lng: item.lng }}
                  onClick={() => zoomToClusterRef.current(item)}
                  zIndex={10}
                >
                  <div
                    className={`${size} rounded-full text-white font-mono font-bold flex items-center justify-center shadow-md border-2 border-white cursor-pointer hover:scale-110 transition-transform tabular-nums`}
                    style={{ backgroundColor: item.dominantColor }}
                    title={tx(
                      `${item.count} luoghi salvati — clicca per zoomare`,
                      `${item.count} saved places — click to zoom`
                    )}
                  >
                    {item.count >= 1000 ? `${(item.count / 1000).toFixed(1)}k` : item.count}
                  </div>
                </AdvancedMarker>
              );
            }

            const p = item.place!;
            // Skip if rendered as numbered itinerary stop overlay
            if (!onlyUnvisitedSavedMode && itineraryStopDict[p.id]) return null;

            const style = getPlaceMarkerStyle(p);
            const isMultiList = (p.listIds?.length || 1) > 1;
            const voteStatus = getPlaceVoteStatus(p, members);
            const isPinHighlighted = selectedPlaceId === p.id || highlightedPinId === p.id;
            const voteRingClass =
              isPinHighlighted
                ? 'ring-[3.5px] ring-blue-600 ring-offset-2 ring-offset-white'
                : voteStatus === 'must_see'
                ? 'ring-[3.5px] ring-emerald-500 ring-offset-2 ring-offset-white'
                : voteStatus === 'skip'
                ? 'ring-[3.5px] ring-rose-500 ring-offset-2 ring-offset-white opacity-75'
                : showMapsPois
                ? 'ring-[1.5px] ring-slate-900/80 ring-offset-[1px] ring-offset-white'
                : '';

            return (
              <AdvancedMarker
                key={p.id}
                position={{ lat: p.lat, lng: p.lng }}
                onClick={() => {
                  if (lassoMode !== 'off' || anchorPickRequest) return;
                  highlightSavedPin(p);
                }}
                zIndex={
                  (isPinHighlighted
                    ? 64
                    : voteStatus === 'must_see'
                    ? 38
                    : p.role === 'lodging'
                    ? 32
                    : isMultiList
                    ? 25
                    : 15) + (showMapsPois ? 12 : 0)
                }
              >
                <div
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (lassoMode !== 'off' || anchorPickRequest) return;
                    markItemRightClick();
                    setSelectedSegmentState(null);
                    setSelectedAnchorPin(null);
                    setDraftNewPlace(null);
                    onSelectPlace(p);
                  }}
                  className={`${
                    showMapsPois
                      ? 'w-8 h-8 border-[2.5px] shadow-[0_3px_10px_rgba(15,23,42,0.48)]'
                      : 'w-7 h-7 border-2 shadow-sm'
                  } rounded-full flex items-center justify-center cursor-pointer transition-all hover:scale-110 ${
                    isPinHighlighted
                      ? 'border-slate-900 scale-125'
                      : isMultiList
                      ? 'border-amber-300'
                      : 'border-white'
                  } ${voteRingClass}`}
                  style={{ backgroundColor: style.bg }}
                  title={`${p.title}${
                    voteStatus === 'must_see'
                      ? ' [MUST-SEE]'
                      : voteStatus === 'skip'
                      ? tx(' [SALTA]', ' [SKIP]')
                      : ''
                  } (${(p.listNames || []).join(', ')}) · ${tx(
                    'Clic sx: evidenzia · Clic dx: azioni',
                    'Left-click: highlight · Right-click: actions'
                  )}`}
                >
                  {style.icon}
                </div>
              </AdvancedMarker>
            );
          })}

          {/* Dedicated Anchor Pins (Base/Hotel, Morning Start, Midday Break, Evening Return) */}
          {groupedAnchorPins.map((pin) => {
            const isLodgingBase =
              pin.primaryKind === 'base' && pin.matchedSavedPlace?.role === 'lodging';
            const isAnchorHighlighted =
              highlightedPinId === pin.id || selectedAnchorPin?.id === pin.id;
            const style =
              pin.primaryKind === 'morning_start'
                ? {
                    bg: '#047857',
                    label: tx('Partenza', 'Start'),
                    icon: <Sunrise className="w-3.5 h-3.5 text-white" />,
                  }
                : pin.primaryKind === 'midday_break'
                ? {
                    bg: '#4338CA',
                    label: tx('Sosta', 'Break'),
                    icon: <Home className="w-3.5 h-3.5 text-white" />,
                  }
                : pin.primaryKind === 'evening_return'
                ? {
                    bg: '#0F172A',
                    label: tx('Rientro', 'Return'),
                    icon: <Flag className="w-3.5 h-3.5 text-white" />,
                  }
                : { bg: '#0F172A', label: 'Base', icon: <Home className="w-3.5 h-3.5 text-white" /> };

            return (
              <AdvancedMarker
                key={pin.id}
                position={{ lat: pin.lat, lng: pin.lng }}
                zIndex={isAnchorHighlighted ? 72 : 65}
                onClick={() => {
                  if (lassoMode !== 'off' || anchorPickRequest) return;
                  highlightIncomingLegForAnchor(pin);
                }}
              >
                <div
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (lassoMode !== 'off' || anchorPickRequest) return;
                    markItemRightClick();
                    onSelectPlace(null);
                    setSelectedSegmentState(null);
                    setDraftNewPlace(null);
                    setSelectedAnchorPin(pin);
                  }}
                  className={`px-2.5 h-8 rounded-xl text-white text-[11px] font-bold flex items-center gap-1.5 shadow-md border-2 cursor-pointer hover:scale-105 transition-transform whitespace-nowrap ${
                    isAnchorHighlighted
                      ? 'border-blue-300 ring-[3px] ring-blue-600 ring-offset-1 scale-105'
                      : isLodgingBase
                      ? 'border-cyan-300 ring-2 ring-cyan-500/40'
                      : 'border-white'
                  }`}
                  style={{ backgroundColor: style.bg }}
                  title={`${style.label}: ${pin.title}${
                    pin.matchedSavedPlace?.listNames?.length
                      ? ` (${pin.matchedSavedPlace.listNames.join(', ')})`
                      : ''
                  } · ${tx(
                    'Clic sx: evidenzia tratta · Clic dx: dettagli',
                    'Left-click: highlight leg · Right-click: details'
                  )}`}
                >
                  {isLodgingBase ? (
                    <span className="w-4 h-4 rounded-full bg-cyan-600 inline-flex items-center justify-center shrink-0">
                      <Bed className="w-2.5 h-2.5 text-white" />
                    </span>
                  ) : (
                    style.icon
                  )}
                  <span>{style.label}</span>
                </div>
              </AdvancedMarker>
            );
          })}

          {/* Large Numbered Itinerary Stop Markers (strictly synced 1:1 with TripPlannerView) */}
          {itineraryOverlayStops.map((st, idx) => {
            const isSelected = selectedPlaceId === st.place.id;
            const isHighlightedPin = highlightedPinId === st.place.id;
            const voteStatus = getPlaceVoteStatus(st.place, members);
            const voteRingClass =
              isHighlightedPin
                ? 'ring-[3.5px] ring-blue-600 ring-offset-2 ring-offset-white'
                : voteStatus === 'must_see'
                ? 'ring-[3.5px] ring-emerald-500 ring-offset-2 ring-offset-white'
                : voteStatus === 'skip'
                ? 'ring-[3.5px] ring-rose-500 ring-offset-2 ring-offset-white'
                : isSelected
                ? 'ring-[3px] ring-slate-900 ring-offset-2 ring-offset-white'
                : showMapsPois
                ? 'ring-2 ring-slate-900/65 shadow-[0_4px_12px_rgba(15,23,42,0.5)]'
                : '';
            const isSingleDayView = activeDayFilter !== 'all';

            if (st.isHypothesis) {
              return (
                <AdvancedMarker
                  key={`hyp-${st.dayNumber}-${idx}-${st.place.id}`}
                  position={{ lat: st.place.lat, lng: st.place.lng }}
                  onClick={() => {
                    if (lassoMode !== 'off' || anchorPickRequest) return;
                    highlightIncomingLegForStop(
                      st.dayNumber,
                      st.place.id,
                      st.place.lat,
                      st.place.lng
                    );
                  }}
                  zIndex={isSelected || isHighlightedPin ? 85 : 50}
                >
                  <div
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (lassoMode !== 'off' || anchorPickRequest) return;
                      markItemRightClick();
                      setSelectedAnchorPin(null);
                      setSelectedSegmentState(null);
                      setDraftNewPlace(null);
                      onSelectPlace(st.place);
                    }}
                    className={`w-9 h-9 rounded-full bg-amber-600 text-white flex items-center justify-center shadow-lg border-[2.5px] border-white cursor-pointer transition-transform duration-150 ${
                      isSelected || isHighlightedPin ? 'scale-115' : 'hover:scale-110'
                    } ${voteRingClass}`}
                    title={tx(
                      `Giorno ${st.dayNumber} · Ipotesi (${st.arrivalTime}–${st.departureTime}): ${st.place.title} · Clic sx: evidenzia tratta · Clic dx: azioni`,
                      `Day ${st.dayNumber} · Option (${st.arrivalTime}–${st.departureTime}): ${st.place.title} · Left-click: highlight leg · Right-click: actions`
                    )}
                  >
                    <Layers className="w-4 h-4 text-white" />
                  </div>
                </AdvancedMarker>
              );
            }

            return (
              <AdvancedMarker
                key={`stop-${st.dayNumber}-${st.stopIndex}-${st.place.id}`}
                position={{ lat: st.place.lat, lng: st.place.lng }}
                onClick={() => {
                  if (lassoMode !== 'off' || anchorPickRequest) return;
                  highlightIncomingLegForStop(
                    st.dayNumber,
                    st.place.id,
                    st.place.lat,
                    st.place.lng
                  );
                }}
                zIndex={isSelected || isHighlightedPin ? 88 : voteStatus === 'must_see' ? 60 : 52}
              >
                <div
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (lassoMode !== 'off' || anchorPickRequest) return;
                    markItemRightClick();
                    setSelectedAnchorPin(null);
                    setSelectedSegmentState(null);
                    setDraftNewPlace(null);
                    onSelectPlace(st.place);
                  }}
                  className={`${
                    isSingleDayView
                      ? 'w-9 h-9 text-sm'
                      : 'h-9 px-2.5 text-xs'
                  } rounded-full text-white font-mono font-extrabold tabular-nums flex items-center justify-center shadow-lg border-[2.5px] border-white cursor-pointer transition-transform duration-150 ${
                    isSelected || isHighlightedPin ? 'scale-115' : 'hover:scale-110'
                  } ${voteRingClass}`}
                  style={{ backgroundColor: st.color }}
                  title={`${tx(
                    `Giorno ${st.dayNumber} · Tappa #${st.stopIndex}`,
                    `Day ${st.dayNumber} · Stop #${st.stopIndex}`
                  )} (${st.arrivalTime}–${st.departureTime}): ${st.place.title}${
                    voteStatus === 'must_see' ? ' [MUST-SEE]' : ''
                  } · ${tx(
                    'Clic sx: evidenzia tratta in ingresso · Clic dx: azioni',
                    'Left-click: highlight incoming leg · Right-click: actions'
                  )}`}
                >
                  {isSingleDayView
                    ? st.stopIndex
                    : tx(`G${st.dayNumber}·${st.stopIndex}`, `D${st.dayNumber}·${st.stopIndex}`)}
                </div>
              </AdvancedMarker>
            );
          })}

          <MapInfoWindows
            selectedSegment={selectedSegmentState?.segment || null}
            selectedSegmentPosition={selectedSegmentState?.position || null}
            isRetryingSegment={Boolean(
              selectedSegmentState?.segment.legCacheKey &&
                retryingLegKey === selectedSegmentState.segment.legCacheKey
            )}
            onRetrySegment={(seg) => void handleRetrySegmentLeg(seg)}
            onCloseSegment={() => setSelectedSegmentState(null)}
            selectedAnchorPin={selectedAnchorPin}
            onCloseAnchorPin={() => setSelectedAnchorPin(null)}
            selectedPlace={selectedPlace}
            onClosePlace={() => {
              setInlineMustSeeState(null);
              onSelectPlace(null);
            }}
            itineraryStopDict={itineraryStopDict}
            allDaysItineraryDict={allDaysItineraryDict}
            itineraries={itineraries}
            activeDayFilter={activeDayFilter}
            lockedDayDates={lockedDayDates}
            lists={lists}
            members={members}
            onChangePlaceRole={onChangePlaceRole}
            onVote={handleMapInfoWindowVote}
            onJumpToItineraryStop={onJumpToItineraryStop}
            fixedStops={fixedStops}
            onOpenFixedStopModal={onOpenFixedStopModal}
            onAddOrMovePlaceToDay={onAddOrMovePlaceToDay}
            globalBaseLocation={globalBaseLocation}
            onSetPlaceAsGlobalBase={onSetPlaceAsGlobalBase}
            inlineMustSeeState={inlineMustSeeState}
            onConfirmInlineMustSeeOptimize={handleConfirmInlineMustSeeOptimize}
            onDismissInlineMustSee={() => setInlineMustSeeState(null)}
            draftNewPlace={draftNewPlace}
            onCloseDraftNewPlace={() => setDraftNewPlace(null)}
            onConfirmAddDraftPlace={handleConfirmAddDraftPlace}
            onOpenExistingPlace={(placeId) => {
              const found = allPlaces.find((p) => p.id === placeId) || null;
              setDraftNewPlace(null);
              setSelectedAnchorPin(null);
              if (found) onSelectPlace(found);
            }}
          />
        </GoogleMap>
      </div>

      {/* Fixed Full-Width Extended Bottom Route Legend (with high-separation mode colors) */}
      {itineraries.length > 0 && (
        <div className="shrink-0 w-full bg-white border-t border-slate-200 px-5 py-3 text-xs text-slate-700">
          <div className="w-full flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
            {/* Left: Legend Title + Live Route Loader */}
            <div className="flex items-center gap-2 shrink-0">
              <RouteIcon className="w-4 h-4 text-blue-600 shrink-0" />
              <span className="text-xs sm:text-[13px] font-bold text-slate-900 whitespace-nowrap">
                {onlyUnvisitedSavedMode
                  ? tx('Solo Saved Places non visitati', 'Unvisited Saved Places only')
                  : activeDayFilter === 'all'
                  ? tx('Percorsi reali Maps (tutti)', 'Real Maps routes (all)')
                  : tx(
                      `Percorso reale Maps · G${activeDayFilter}`,
                      `Real Maps route · D${activeDayFilter}`
                    )}
              </span>
              {isComputingRoutes && !onlyUnvisitedSavedMode && (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600 shrink-0" />
              )}
            </div>

            <div className="h-4 w-px bg-slate-200 hidden xl:block shrink-0" />

            {/* Center: Distinct Transport Mode Lines */}
            {!onlyUnvisitedSavedMode && (
              <div className="flex items-center flex-wrap gap-x-4 gap-y-1.5 text-xs font-semibold text-slate-700">
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span
                    className="w-6 border-t-[3px] border-dashed inline-block"
                    style={{ borderColor: ROUTE_LEGEND_COLORS.walk }}
                  />
                  <Footprints className="w-3.5 h-3.5 shrink-0" style={{ color: ROUTE_LEGEND_COLORS.walk }} />
                  <span>{tx('A piedi', 'Walk')}</span>
                </span>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span
                    className="w-6 border-t-[3.5px] border-solid inline-block rounded-full"
                    style={{ borderColor: ROUTE_LEGEND_COLORS.metro }}
                  />
                  <span className="inline-flex items-center justify-center w-4 h-4 rounded bg-slate-900 text-white text-[10px] font-extrabold">
                    M
                  </span>
                  <span>Metro</span>
                </span>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span
                    className="w-6 border-t-[3.5px] border-solid inline-block rounded-full"
                    style={{ borderColor: ROUTE_LEGEND_COLORS.bus }}
                  />
                  <span className="inline-flex items-center justify-center w-4 h-4 rounded bg-slate-900 text-white text-[10px] font-extrabold">
                    B
                  </span>
                  <span>Bus</span>
                </span>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span
                    className="w-6 border-t-[3.5px] border-solid inline-block rounded-full"
                    style={{ borderColor: ROUTE_LEGEND_COLORS.tram }}
                  />
                  <span className="inline-flex items-center justify-center w-4 h-4 rounded bg-slate-900 text-white text-[10px] font-extrabold">
                    T
                  </span>
                  <span>Tram</span>
                </span>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span
                    className="w-6 border-t-[3.5px] border-solid inline-block rounded-full"
                    style={{ borderColor: ROUTE_LEGEND_COLORS.train }}
                  />
                  <span className="inline-flex items-center justify-center w-4 h-4 rounded bg-slate-900 text-white text-[10px] font-extrabold">
                    T
                  </span>
                  <span>{tx('Treno / RER', 'Train / RER')}</span>
                </span>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span
                    className="w-6 border-t-[3.5px] border-solid inline-block rounded-full"
                    style={{ borderColor: ROUTE_LEGEND_COLORS.taxi }}
                  />
                  <span className="inline-flex items-center justify-center w-4 h-4 rounded bg-slate-900 text-white text-[10px] font-extrabold">
                    X
                  </span>
                  <span>Taxi</span>
                </span>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span
                    className="w-6 border-t-[3.5px] border-solid inline-block rounded-full"
                    style={{ borderColor: ROUTE_LEGEND_COLORS.car }}
                  />
                  <span className="inline-flex items-center justify-center w-4 h-4 rounded bg-slate-900 text-white text-[10px] font-extrabold">
                    A
                  </span>
                  <span>{tx('Auto', 'Car')}</span>
                </span>
                {visibleRouteSegments.some((s) => s.visualMode === 'airplane') && (
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    <span
                      className="w-6 border-t-[3px] border-dashed inline-block"
                      style={{ borderColor: ROUTE_LEGEND_COLORS.airplane }}
                    />
                    <span className="inline-flex items-center justify-center w-4 h-4 rounded bg-slate-900 text-white text-[10px] font-extrabold">
                      V
                    </span>
                    <span>{tx('Aereo', 'Flight')}</span>
                  </span>
                )}
              </div>
            )}

            <div className="h-4 w-px bg-slate-200 hidden xl:block shrink-0" />

            {/* Right: Base / Rientri + Must-see + Salta */}
            <div className="flex items-center flex-wrap gap-x-4 gap-y-1.5 text-xs font-semibold text-slate-700">
              {groupedAnchorPins.length > 0 && (
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span className="w-5 h-5 rounded-md bg-slate-900 text-white inline-flex items-center justify-center shrink-0">
                    <Home className="w-3 h-3" />
                  </span>
                  <span>{tx('Base / Rientri', 'Base / Returns')}</span>
                </span>
              )}
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-3 h-3 rounded-full bg-slate-400 ring-2 ring-emerald-500 ring-offset-2 inline-block shrink-0" />
                <span>Must-see</span>
              </span>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-3 h-3 rounded-full bg-slate-400 ring-2 ring-rose-500 ring-offset-2 inline-block shrink-0" />
                <span>{tx('Salta', 'Skip')}</span>
              </span>
            </div>
          </div>

          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 leading-snug">
            <p>
              {tx(
                'Clic sinistro su tratta o numero tappa: evidenzia e centra l’intera tratta · Clic destro ovunque: apri il popup azioni (Esc o clic a vuoto per azzerare).',
                'Left-click a route or stop number: highlight and center the full leg · Right-click anywhere: open the actions popup (Esc or empty click to clear).'
              )}
              {hasWalkingSegments && !onlyUnvisitedSavedMode
                ? ` ${tx(
                    'Percorsi pedonali in beta: verifica marciapiedi e attraversamenti in loco.',
                    'Walking directions are in beta: verify sidewalks and crossings on site.'
                  )}`
                : ''}
            </p>
            {(highlightedLegKey || highlightedPinId || highlightedPoiPoint) && (
              <button
                type="button"
                onClick={clearHighlights}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-blue-300 bg-blue-50 text-blue-800 font-semibold hover:bg-blue-100 transition-colors cursor-pointer shrink-0"
              >
                <X className="w-3 h-3" />
                {highlightedLegKey
                  ? tx('Azzera tratta evidenziata', 'Clear highlighted leg')
                  : tx('Azzera evidenziazione', 'Clear highlight')}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

