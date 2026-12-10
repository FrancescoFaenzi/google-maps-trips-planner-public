import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Map as GoogleMap,
  AdvancedMarker,
  RenderingType,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  Flag,
  Loader2,
  Footprints,
  TrainFront,
  Car,
  CarTaxiFront,
  Plane,
  Route as RouteIcon,
  Home,
  Sunrise,
  Layers,
} from 'lucide-react';
import {
  AnchorLocation,
  BoundingBox,
  DayItinerary,
  GroupMember,
  LatLngPoint,
  MapListSource,
  OpeningPeriod,
  PlaceRole,
  SavedPlace,
} from '../types/trip';
import { buildViewportClusters, MapClusterItem } from '../utils/spatialClusters';
import { isEnrichmentFresh } from '../utils/openingHours';
import { sanitizeExternalUrl } from '../utils/bookingVerification';
import { getPlaceVoteStatus } from '../utils/tripOptimizer';
import {
  enrichPlacesPoolWithConcurrency,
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
  buildLegCacheKey,
  computeRealLegRoute,
  getCachedLegRoute,
} from '../utils/mapRoutes';
import { useLanguage } from '../i18n/LanguageContext';
import { useTransientMessage } from '../hooks/useTransientMessage';
import { createAsyncRequestGuard } from '../utils/asyncRequestGuard';
import {
  GroupedAnchorPin,
  LassoDrawMode,
  MapAnchorPickController,
  MapCameraController,
  MapFocusPlaceRequest,
  MapLassoController,
  MapPoiStyleController,
  MapZoomActions,
  RealRoutePolylinesOverlay,
  getPlaceMarkerStyle,
  getRouteModeBadgeMeta,
} from './map/MapControllers';
import { MapTopToolbar, PickedAnchorDraft } from './map/MapTopToolbar';
import { ItineraryStopMeta, MapInfoWindows } from './map/MapInfoWindows';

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

interface MapViewProps {
  allPlaces: SavedPlace[];
  areaPlaces: SavedPlace[];
  lists: MapListSource[];
  itineraries: DayItinerary[];
  members: GroupMember[];
  center: { lat: number; lng: number };
  bounds?: BoundingBox;
  customPolygon?: LatLngPoint[];
  selectedPlaceId: string | null;
  focusPlaceRequest?: MapFocusPlaceRequest | null;
  activeDayFilter: number | 'all';
  onSelectDayFilter: (filter: number | 'all') => void;
  anchorPickRequest?: AnchorPickRequest | null;
  onCompleteAnchorPick?: (loc: AnchorLocation) => void;
  onCancelAnchorPick?: () => void;
  onSelectPlace: (place: SavedPlace | null) => void;
  onVote: (placeId: string, memberId: string, vote: 'yes' | 'no' | 'neutral') => void;
  onChangePlaceRole: (placeId: string, newRole: PlaceRole) => void;
  onPlanFromVisibleArea: (bounds: BoundingBox, center: { lat: number; lng: number }) => void;
  onApplyCustomPolygon: (polygon: LatLngPoint[]) => void;
  onClearCustomPolygon: () => void;
  onEnrichAreaPlaces: (updates: PlaceEnrichmentUpdate[]) => void;
}



export const MapView: React.FC<MapViewProps> = ({
  allPlaces,
  areaPlaces,
  lists,
  itineraries,
  members,
  center,
  bounds,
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
  onEnrichAreaPlaces,
}) => {
  const { lang, tx } = useLanguage();
  const placesLib = useMapsLibrary('places');
  const routesLib = useMapsLibrary('routes');
  const [viewportBounds, setViewportBounds] = useState<BoundingBox | null>(bounds || null);
  const [viewportZoom, setViewportZoom] = useState<number>(12);
  const [viewportCenter, setViewportCenter] = useState<{ lat: number; lng: number }>(center);

  // Native Google Maps POI visibility (hidden by default; streets/squares/bridges & metro/train stations stay visible)
  const [showMapsPois, setShowMapsPois] = useState<boolean>(false);

  // Graphical Lasso / Polygon sub-area drawing state
  const [lassoMode, setLassoMode] = useState<LassoDrawMode>('off');
  const [draftVertexCount, setDraftVertexCount] = useState<number>(0);
  const [finishPolygonNonce, setFinishPolygonNonce] = useState<number>(0);

  // Click-on-Map Anchor Picker draft state
  const [pickedAnchorDraft, setPickedAnchorDraft] = useState<PickedAnchorDraft | null>(null);
  const [selectedAnchorPin, setSelectedAnchorPin] = useState<GroupedAnchorPin | null>(null);
  const anchorLookupGuardRef = useRef(createAsyncRequestGuard());
  const areaEnrichGuardRef = useRef(createAsyncRequestGuard());

  useEffect(() => {
    const anchorGuard = createAsyncRequestGuard();
    const enrichGuard = createAsyncRequestGuard();
    anchorLookupGuardRef.current = anchorGuard;
    areaEnrichGuardRef.current = enrichGuard;
    return () => {
      anchorGuard.dispose();
      enrichGuard.dispose();
    };
  }, []);

  useEffect(() => {
    anchorLookupGuardRef.current.invalidate();
    if (anchorPickRequest) {
      setLassoMode('off');
      setSelectedSegment(null);
      setSelectedAnchorPin(null);
      onSelectPlace(null);
    } else {
      setPickedAnchorDraft(null);
    }
  }, [anchorPickRequest, onSelectPlace]);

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

  const [computeAllDaysNonce, setComputeAllDaysNonce] = useState<number>(0);
  const [computedLegsByKey, setComputedLegsByKey] = useState<Record<string, ComputedLegRoute>>({});
  const [isComputingRoutes, setIsComputingRoutes] = useState<boolean>(false);
  const [selectedSegment, setSelectedSegment] = useState<RouteVisualSegment | null>(null);

  const [isEnriching, setIsEnriching] = useState<boolean>(false);
  const [enrichProgress, showEnrichProgress] = useTransientMessage<string>(null);

  const itinerariesRef = useRef<DayItinerary[]>(itineraries);
  useEffect(() => {
    itinerariesRef.current = itineraries;
  }, [itineraries]);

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
    if (!routesLib || !targetLegsSignature) {
      setIsComputingRoutes(false);
      return;
    }

    const currentItineraries = itinerariesRef.current;
    const daysToRender =
      activeDayFilter === 'all'
        ? currentItineraries
        : currentItineraries.filter((d) => d.dayNumber === activeDayFilter);

    // Collect legs to display & those missing from in-memory session cache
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

    // Hydrate any cached legs immediately
    const cachedSnapshot: Record<string, ComputedLegRoute> = {};
    const missingPairs: typeof pairs = [];
    for (const pair of pairs) {
      const hit = getCachedLegRoute(pair.key);
      if (hit) {
        cachedSnapshot[pair.key] = hit;
      } else {
        missingPairs.push(pair);
      }
    }

    if (Object.keys(cachedSnapshot).length > 0) {
      setComputedLegsByKey((prev) => ({ ...prev, ...cachedSnapshot }));
    }

    // In 'all' view, only auto-fetch missing legs if user explicitly clicked "Calcola percorsi di tutti i giorni"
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
      const CONCURRENCY = 3;
      let cursor = 0;

      const worker = async () => {
        while (cursor < missingPairs.length) {
          if (cancelled) return;
          const item = missingPairs[cursor++];
          try {
            const result = await computeRealLegRoute(
              routesLib,
              item.day,
              item.from,
              item.to
            );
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

  // Assemble visible visual route segments for the active day filter
  const { visibleRouteSegments, hasUncachedAllDayLegs, hasWalkingSegments } = useMemo(() => {
    if (itineraries.length === 0) {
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
        const computed = computedLegsByKey[key] || getCachedLegRoute(key);
        if (computed) {
          if (computed.hasWalking) walking = true;
          segs.push(...computed.segments);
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
  }, [itineraries, activeDayFilter, computedLegsByKey]);

  const zoomToClusterRef = useRef<(item: MapClusterItem) => void>(() => {});
  const registerZoomHandler = useCallback((fn: (item: MapClusterItem) => void) => {
    zoomToClusterRef.current = fn;
  }, []);

  const handleCameraUpdate = useCallback(
    (b: BoundingBox | null, z: number, c: { lat: number; lng: number }) => {
      setViewportBounds(b);
      setViewportZoom(z);
      setViewportCenter(c);
    },
    []
  );

  // Enabled list lookup dictionary (Record, avoiding global Map shadowing)
  const enabledListDict = useMemo(() => {
    const dict: Record<string, boolean> = {};
    lists.forEach((l) => {
      dict[l.id] = l.enabled;
    });
    return dict;
  }, [lists]);

  // Places eligible for map rendering (filtered by enabled lists, hiding utility/logistics clutter)
  const visibleMapPlaces = useMemo(() => {
    return allPlaces.filter((p) => {
      if (p.needsGeocoding) return false;
      if (p.role === 'utility' || p.role === 'logistics') {
        return false;
      }
      if (p.listIds && p.listIds.length > 0) {
        return p.listIds.some((id) => enabledListDict[id] !== false);
      }
      return true;
    });
  }, [allPlaces, enabledListDict]);

  // Memoized O(1) lookup dictionary scoped solely to `allPlaces` (avoids rebuilding ~7k map on day filter changes - PRF-3)
  const masterById = useMemo(() => {
    const dict: Record<string, SavedPlace> = {};
    for (const p of allPlaces) {
      dict[p.id] = p;
    }
    return dict;
  }, [allPlaces]);

  // Always show active itinerary sightseeing & hypothesis stops individually with 1:1 numbering parity with TripPlannerView
  const itineraryOverlayStops = useMemo(() => {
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
  }, [itineraries, activeDayFilter, masterById]);

  // Map Itinerary stop lookup (placeId -> sequence metadata) for deduplicating markers & enriching InfoWindow
  const itineraryStopDict = useMemo(() => {
    const dict: Record<string, ItineraryStopMeta> = {};
    for (const st of itineraryOverlayStops) {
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
    return dict;
  }, [itineraryOverlayStops]);

  // Compute viewport clusters at 60fps
  const clusteredMarkers = useMemo(() => {
    return buildViewportClusters(visibleMapPlaces, viewportBounds, viewportZoom, 140);
  }, [visibleMapPlaces, viewportBounds, viewportZoom]);

  // Dedicated anchor pins (collapsed into a single Base/Hotel pin when Start/Midday/Return share coordinates)
  const groupedAnchorPins = useMemo<GroupedAnchorPin[]>(() => {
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
          groups.push({
            id: `anchor-pin-${s.place.lat.toFixed(5)}-${s.place.lng.toFixed(5)}-${groups.length}`,
            lat: s.place.lat,
            lng: s.place.lng,
            title: s.place.title,
            address: s.place.address,
            googleMapsUrl: s.place.googleMapsUrl,
            roles: [roleEntry],
            primaryKind: s.anchorKind,
          });
        }
      });
    });

    return groups;
  }, [itineraries, activeDayFilter]);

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

  // On-demand Places API (New) parallel enrichment (concurrency 4) for top 20 unverified places in active area
  const handleVerifyActiveArea = async () => {
    if (!placesLib || isEnriching) return;
    const candidates = areaPlaces
      .filter((p) => !isEnrichmentFresh(p) && (p.role === 'attraction' || p.role === 'food') && !p.needsGeocoding)
      .sort((a, b) => (b.listIds?.length || 1) - (a.listIds?.length || 1))
      .slice(0, 20);

    if (candidates.length === 0) {
      showEnrichProgress(
        tx(
          'Tutti i luoghi principali di questa area sono già verificati.',
          'All main places in this area are already verified.'
        ),
        3500
      );
      return;
    }

    const guard = areaEnrichGuardRef.current;
    const reqToken = guard.next();
    setIsEnriching(true);
    showEnrichProgress(tx(`Verifica 0/${candidates.length}...`, `Checking 0/${candidates.length}...`));

    const enriched = await enrichPlacesPoolWithConcurrency(placesLib, candidates, {
      concurrency: 4,
      shouldAbort: () => !guard.isCurrent(reqToken),
      onPlaceDone: (updated, completed, total) => {
        if (!guard.isCurrent(reqToken)) return;
        const label = (updated?.title || candidates[Math.min(completed, total - 1)]?.title || '').slice(0, 24);
        showEnrichProgress(
          tx(
            `Verifica ${completed}/${total}: ${label}...`,
            `Checking ${completed}/${total}: ${label}...`
          )
        );
      },
    });

    if (!guard.isCurrent(reqToken)) return;

    const updates: PlaceEnrichmentUpdate[] = enriched.map((ep) => ({
      id: ep.id,
      googlePlaceId: ep.googlePlaceId,
      rating: ep.rating,
      userRatingsTotal: ep.userRatingsTotal,
      priceLevel: ep.priceLevel,
      servesVegetarianFood: ep.servesVegetarianFood,
      primaryPlaceType: ep.primaryPlaceType,
      googlePlaceTypes: ep.googlePlaceTypes,
      openingHoursText: ep.openingHoursText,
      openingPeriods: ep.openingPeriods,
      isOpen24Hours: ep.isOpen24Hours,
      businessStatus: ep.businessStatus,
      websiteUrl: ep.websiteUrl,
      googleMapsUrl: ep.googleMapsUrl,
      isReservable: ep.isReservable,
    }));

    if (updates.length > 0) {
      onEnrichAreaPlaces(updates);
    }
    setIsEnriching(false);
    showEnrichProgress(
      tx(
        `Verificati ${updates.length} luoghi nell'area.`,
        `Verified ${updates.length} places in this area.`
      ),
      4000
    );
  };

  return (
    <div className="w-full h-[calc(100vh-148px)] min-h-[560px] flex flex-col bg-slate-100 overflow-hidden">
      {/* Main Full-Width Google Map Container */}
      <div className="relative flex-1 w-full min-h-0">
        <MapTopToolbar
          areaPlacesCount={areaPlaces.length}
          pinsInCurrentViewport={pinsInCurrentViewport}
          viewportBounds={viewportBounds}
          viewportCenter={viewportCenter}
          lassoMode={lassoMode}
          setLassoMode={setLassoMode}
          showMapsPois={showMapsPois}
          setShowMapsPois={setShowMapsPois}
          isEnriching={isEnriching}
          enrichProgress={enrichProgress}
          onVerifyActiveArea={() => void handleVerifyActiveArea()}
          itineraries={itineraries}
          activeDayFilter={activeDayFilter}
          onSelectDayFilter={onSelectDayFilter}
          hasUncachedAllDayLegs={hasUncachedAllDayLegs}
          isComputingRoutes={isComputingRoutes}
          onComputeAllDays={() => setComputeAllDaysNonce((n) => n + 1)}
          onSelectPlace={onSelectPlace}
          onClearSelectedSegment={() => setSelectedSegment(null)}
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
          mapId="DEMO_MAP_ID"
          renderingType={RenderingType.RASTER}
          defaultCenter={center}
          defaultZoom={12}
          gestureHandling="greedy"
          disableDefaultUI={false}
          streetViewControl={false}
          mapTypeControl={false}
          fullscreenControl={true}
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          style={{ width: '100%', height: '100%' }}
        >
          <MapPoiStyleController showMapsPois={showMapsPois} />
          <MapCameraController
            center={center}
            bounds={bounds}
            selectedPlace={selectedPlace}
            focusPlaceRequest={focusPlaceRequest}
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
          <RealRoutePolylinesOverlay segments={visibleRouteSegments} />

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

          {/* Small Transport Mode Badges along each real route segment */}
          {visibleRouteSegments.map((seg) => {
            // Skip tiny transfer walks under 90m when surrounded by transit to avoid visual clutter
            if (seg.visualMode === 'walk' && seg.distanceMeters > 0 && seg.distanceMeters < 90) {
              return null;
            }
            const meta = getRouteModeBadgeMeta(seg.visualMode, lang);
            return (
              <AdvancedMarker
                key={`badge-${seg.id}`}
                position={seg.midpoint}
                zIndex={35}
                onClick={() => {
                  if (lassoMode !== 'off') return;
                  onSelectPlace(null);
                  setSelectedSegment(seg);
                }}
              >
                <div
                  className="flex items-center gap-1 px-1.5 h-5 rounded-full text-white text-[10px] font-bold shadow-sm border border-white cursor-pointer hover:scale-110 transition-transform whitespace-nowrap"
                  style={{ backgroundColor: seg.color }}
                  title={`${meta.label}${seg.lineShortName ? ` ${seg.lineShortName}` : ''} · ${seg.durationMinutes} min`}
                >
                  {meta.icon}
                  {seg.lineShortName && (
                    <span
                      className="font-mono leading-none tracking-tight px-1 py-0.5 rounded-full text-[9px] font-extrabold text-white border border-white/40"
                      style={{ backgroundColor: seg.badgeLineColor || seg.color }}
                    >
                      {seg.lineShortName}
                    </span>
                  )}
                </div>
              </AdvancedMarker>
            );
          })}

          {/* Segment, Anchor, and Place InfoWindow overlays rendered via MapInfoWindows below */}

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
            if (itineraryStopDict[p.id]) return null;

            const style = getPlaceMarkerStyle(p);
            const isMultiList = (p.listIds?.length || 1) > 1;
            const voteStatus = getPlaceVoteStatus(p, members);
            const voteRingClass =
              voteStatus === 'must_see'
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
                  if (lassoMode !== 'off') return;
                  onSelectPlace(p);
                }}
                zIndex={
                  (selectedPlaceId === p.id
                    ? 60
                    : voteStatus === 'must_see'
                    ? 38
                    : isMultiList
                    ? 25
                    : 15) + (showMapsPois ? 12 : 0)
                }
              >
                <div
                  className={`${
                    showMapsPois
                      ? 'w-8 h-8 border-[2.5px] shadow-[0_3px_10px_rgba(15,23,42,0.48)]'
                      : 'w-7 h-7 border-2 shadow-sm'
                  } rounded-full flex items-center justify-center cursor-pointer transition-all hover:scale-110 ${
                    selectedPlaceId === p.id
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
                  } (${(p.listNames || []).join(', ')})`}
                >
                  {style.icon}
                </div>
              </AdvancedMarker>
            );
          })}

          {/* Dedicated Anchor Pins (Base/Hotel, Morning Start, Midday Break, Evening Return) */}
          {groupedAnchorPins.map((pin) => {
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
                zIndex={65}
                onClick={() => {
                  if (lassoMode !== 'off' || anchorPickRequest) return;
                  onSelectPlace(null);
                  setSelectedSegment(null);
                  setSelectedAnchorPin(pin);
                }}
              >
                <div
                  className="px-2.5 h-8 rounded-xl text-white text-[11px] font-bold flex items-center gap-1.5 shadow-md border-2 border-white cursor-pointer hover:scale-105 transition-transform whitespace-nowrap"
                  style={{ backgroundColor: style.bg }}
                  title={`${style.label}: ${pin.title}`}
                >
                  {style.icon}
                  <span>{style.label}</span>
                </div>
              </AdvancedMarker>
            );
          })}



          {/* Large Numbered Itinerary Stop Markers (strictly synced 1:1 with TripPlannerView) */}
          {itineraryOverlayStops.map((st, idx) => {
            const isSelected = selectedPlaceId === st.place.id;
            const voteStatus = getPlaceVoteStatus(st.place, members);
            const voteRingClass =
              voteStatus === 'must_see'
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
                    setSelectedAnchorPin(null);
                    setSelectedSegment(null);
                    onSelectPlace(st.place);
                  }}
                  zIndex={isSelected ? 85 : 50}
                >
                  <div
                    className={`w-9 h-9 rounded-full bg-amber-600 text-white flex items-center justify-center shadow-lg border-[2.5px] border-white cursor-pointer transition-transform duration-150 ${
                      isSelected ? 'scale-115' : 'hover:scale-110'
                    } ${voteRingClass}`}
                    title={tx(
                      `Giorno ${st.dayNumber} · Ipotesi (${st.arrivalTime}–${st.departureTime}): ${st.place.title}`,
                      `Day ${st.dayNumber} · Option (${st.arrivalTime}–${st.departureTime}): ${st.place.title}`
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
                  setSelectedAnchorPin(null);
                  setSelectedSegment(null);
                  onSelectPlace(st.place);
                }}
                zIndex={isSelected ? 88 : voteStatus === 'must_see' ? 60 : 52}
              >
                <div
                  className={`${
                    isSingleDayView
                      ? 'w-9 h-9 text-sm'
                      : 'h-9 px-2.5 text-xs'
                  } rounded-full text-white font-mono font-extrabold tabular-nums flex items-center justify-center shadow-lg border-[2.5px] border-white cursor-pointer transition-transform duration-150 ${
                    isSelected ? 'scale-115' : 'hover:scale-110'
                  } ${voteRingClass}`}
                  style={{ backgroundColor: st.color }}
                  title={`${tx(
                    `Giorno ${st.dayNumber} · Tappa #${st.stopIndex}`,
                    `Day ${st.dayNumber} · Stop #${st.stopIndex}`
                  )} (${st.arrivalTime}–${st.departureTime}): ${st.place.title}${
                    voteStatus === 'must_see' ? ' [MUST-SEE]' : ''
                  }`}
                >
                  {isSingleDayView
                    ? st.stopIndex
                    : tx(`G${st.dayNumber}·${st.stopIndex}`, `D${st.dayNumber}·${st.stopIndex}`)}
                </div>
              </AdvancedMarker>
            );
          })}

          <MapInfoWindows
            selectedSegment={selectedSegment}
            onCloseSegment={() => setSelectedSegment(null)}
            selectedAnchorPin={selectedAnchorPin}
            onCloseAnchorPin={() => setSelectedAnchorPin(null)}
            selectedPlace={selectedPlace}
            onClosePlace={() => onSelectPlace(null)}
            itineraryStopDict={itineraryStopDict}
            members={members}
            onChangePlaceRole={onChangePlaceRole}
            onVote={onVote}
          />
        </GoogleMap>
      </div>

      {/* Fixed Full-Width Extended Bottom Route Legend (docked below map for full readability) */}
      {itineraries.length > 0 && (
        <div className="shrink-0 w-full bg-white border-t border-slate-200 px-5 py-3 text-xs text-slate-700">
          <div className="w-full flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
            {/* Left: Legend Title + Live Route Loader */}
            <div className="flex items-center gap-2 shrink-0">
              <RouteIcon className="w-4 h-4 text-blue-600 shrink-0" />
              <span className="text-xs sm:text-[13px] font-bold text-slate-900 whitespace-nowrap">
                {activeDayFilter === 'all'
                  ? tx('Percorsi reali Maps (tutti)', 'Real Maps routes (all)')
                  : tx(
                      `Percorso reale Maps · G${activeDayFilter}`,
                      `Real Maps route · D${activeDayFilter}`
                    )}
              </span>
              {isComputingRoutes && (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600 shrink-0" />
              )}
            </div>

            <div className="h-4 w-px bg-slate-200 hidden xl:block shrink-0" />

            {/* Center: Transport Mode Lines */}
            <div className="flex items-center flex-wrap gap-x-5 gap-y-1.5 text-xs font-semibold text-slate-700">
              <span className="inline-flex items-center gap-2 whitespace-nowrap">
                <span
                  className="w-7 border-t-[3px] border-dashed inline-block"
                  style={{ borderColor: ROUTE_LEGEND_COLORS.walk }}
                />
                <Footprints className="w-4 h-4 shrink-0" style={{ color: ROUTE_LEGEND_COLORS.walk }} />
                <span>{tx('A piedi', 'Walk')}</span>
              </span>
              <span className="inline-flex items-center gap-2 whitespace-nowrap">
                <span
                  className="w-7 border-t-[3px] border-solid inline-block"
                  style={{ borderColor: ROUTE_LEGEND_COLORS.metro }}
                />
                <TrainFront className="w-4 h-4 shrink-0" style={{ color: ROUTE_LEGEND_COLORS.metro }} />
                <span>Metro / Bus / Tram</span>
              </span>
              <span className="inline-flex items-center gap-2 whitespace-nowrap">
                <span
                  className="w-7 border-t-[3px] border-solid inline-block"
                  style={{ borderColor: ROUTE_LEGEND_COLORS.train }}
                />
                <TrainFront className="w-4 h-4 shrink-0" style={{ color: ROUTE_LEGEND_COLORS.train }} />
                <span>{tx('Treno', 'Train')}</span>
              </span>
              <span className="inline-flex items-center gap-2 whitespace-nowrap">
                <span
                  className="w-7 border-t-[3px] border-solid inline-block"
                  style={{ borderColor: ROUTE_LEGEND_COLORS.taxi }}
                />
                <CarTaxiFront className="w-4 h-4 shrink-0" style={{ color: ROUTE_LEGEND_COLORS.taxi }} />
                <span>Taxi / Uber</span>
              </span>
              <span className="inline-flex items-center gap-2 whitespace-nowrap">
                <span
                  className="w-7 border-t-[3px] border-solid inline-block"
                  style={{ borderColor: ROUTE_LEGEND_COLORS.car }}
                />
                <Car className="w-4 h-4 shrink-0" style={{ color: ROUTE_LEGEND_COLORS.car }} />
                <span>{tx('Auto', 'Car')}</span>
              </span>
              {visibleRouteSegments.some((s) => s.visualMode === 'airplane') && (
                <span className="inline-flex items-center gap-2 whitespace-nowrap">
                  <span
                    className="w-7 border-t-[3px] border-dashed inline-block"
                    style={{ borderColor: ROUTE_LEGEND_COLORS.airplane }}
                  />
                  <Plane className="w-4 h-4 shrink-0" style={{ color: ROUTE_LEGEND_COLORS.airplane }} />
                  <span>{tx('Aereo', 'Flight')}</span>
                </span>
              )}
            </div>

            <div className="h-4 w-px bg-slate-200 hidden xl:block shrink-0" />

            {/* Right: Base / Rientri + Must-see + Salta */}
            <div className="flex items-center flex-wrap gap-x-5 gap-y-1.5 text-xs font-semibold text-slate-700">
              {groupedAnchorPins.length > 0 && (
                <span className="inline-flex items-center gap-2 whitespace-nowrap">
                  <span className="w-5 h-5 rounded-md bg-slate-900 text-white inline-flex items-center justify-center shrink-0">
                    <Home className="w-3 h-3" />
                  </span>
                  <span>{tx('Base / Rientri', 'Base / Returns')}</span>
                </span>
              )}
              <span className="inline-flex items-center gap-2 whitespace-nowrap">
                <span className="w-3 h-3 rounded-full bg-slate-400 ring-2 ring-emerald-500 ring-offset-2 inline-block shrink-0" />
                <span>Must-see</span>
              </span>
              <span className="inline-flex items-center gap-2 whitespace-nowrap">
                <span className="w-3 h-3 rounded-full bg-slate-400 ring-2 ring-rose-500 ring-offset-2 inline-block shrink-0" />
                <span>{tx('Salta', 'Skip')}</span>
              </span>
            </div>
          </div>

          {hasWalkingSegments && (
            <p className="mt-1.5 text-[11px] text-slate-500 leading-snug">
              {tx(
                'Percorsi pedonali in beta: verifica marciapiedi e attraversamenti in loco.',
                'Walking directions are in beta: always verify sidewalks and crossings on site.'
              )}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
