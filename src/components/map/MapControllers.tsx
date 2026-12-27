import React, { useCallback, useEffect, useRef } from 'react';
import { useMap, useMapsLibrary } from '@vis.gl/react-google-maps';
import {
  Bed,
  Bus,
  Car,
  CarTaxiFront,
  Coffee,
  Flag,
  Footprints,
  Heart,
  Landmark,
  Plane,
  ShoppingBag,
  Star,
  TrainFront,
  TramFront,
  Utensils,
  Wine,
  Wrench,
} from 'lucide-react';
import { AnchorStopKind, BoundingBox, LatLngPoint, SavedPlace } from '../../types/trip';
import { MapClusterItem } from '../../utils/spatialClusters';
import { RouteVisualMode, RouteVisualSegment } from '../../utils/mapRoutes';
import { SavedMapCamera, computeMapAreaKey } from '../../utils/mapAndItineraryHelpers';
import { AppLanguage, useLanguage } from '../../i18n/LanguageContext';

export type LassoDrawMode = 'off' | 'freehand' | 'polygon';

export interface GroupedAnchorPin {
  id: string;
  lat: number;
  lng: number;
  title: string;
  address: string;
  googleMapsUrl?: string;
  matchedSavedPlace?: SavedPlace;
  roles: Array<{
    dayNumber: number;
    kind: AnchorStopKind;
    arrivalTime: string;
    departureTime: string;
    durationMinutes: number;
  }>;
  primaryKind: 'base' | AnchorStopKind;
}

/**
 * Shifts the camera center slightly north of a focused pin so the pin and its
 * upward-opening InfoWindow sit comfortably clear of the floating top MapTopToolbar.
 */
export function computeToolbarClearedFocusCenter(
  lat: number,
  lng: number,
  zoom: number,
  offsetPx = 64
): { lat: number; lng: number } {
  const safeZoom = Math.max(1, Math.min(21, zoom));
  const cosLat = Math.max(0.15, Math.cos((lat * Math.PI) / 180));
  const degPerPx = (360 * cosLat) / (256 * Math.pow(2, safeZoom));
  return {
    lat: Math.min(85, lat + offsetPx * degPerPx),
    lng,
  };
}

export function getRouteModeBadgeMeta(
  mode: RouteVisualMode,
  lang: AppLanguage
): {
  label: string;
  icon: React.ReactNode;
} {
  switch (mode) {
    case 'walk':
      return {
        label: lang === 'en' ? 'Walk' : 'A piedi',
        icon: <Footprints className="w-3 h-3 text-white shrink-0" />,
      };
    case 'metro':
      return { label: 'Metro', icon: <TrainFront className="w-3 h-3 text-white shrink-0" /> };
    case 'train':
      return {
        label: lang === 'en' ? 'Train' : 'Treno',
        icon: <TrainFront className="w-3 h-3 text-white shrink-0" />,
      };
    case 'bus':
      return { label: 'Bus', icon: <Bus className="w-3 h-3 text-white shrink-0" /> };
    case 'tram':
      return { label: 'Tram', icon: <TramFront className="w-3 h-3 text-white shrink-0" /> };
    case 'taxi':
      return { label: 'Taxi', icon: <CarTaxiFront className="w-3 h-3 text-white shrink-0" /> };
    case 'car':
      return {
        label: lang === 'en' ? 'Car' : 'Auto',
        icon: <Car className="w-3 h-3 text-white shrink-0" />,
      };
    case 'airplane':
      return {
        label: lang === 'en' ? 'Flight' : 'Volo',
        icon: <Plane className="w-3 h-3 text-white shrink-0" />,
      };
  }
}

export function getPlaceMarkerStyle(place: SavedPlace): { bg: string; icon: React.ReactNode } {
  if (place.role === 'lodging') {
    return { bg: '#0891B2', icon: <Bed className="w-3 h-3 text-white" /> };
  }
  if (place.role === 'utility' || place.role === 'logistics') {
    return { bg: '#64748B', icon: <Wrench className="w-3 h-3 text-white" /> };
  }
  if (place.customIcon === 'wine') {
    return { bg: '#9333EA', icon: <Wine className="w-3 h-3 text-white" /> };
  }
  if (place.customIcon === 'croissant' || place.customIcon === 'coffee' || place.category === 'Cafe & Bakery') {
    return { bg: '#CA8A04', icon: <Coffee className="w-3 h-3 text-white" /> };
  }
  if (place.role === 'food' || place.category === 'Food & Drink') {
    return { bg: '#D97706', icon: <Utensils className="w-3 h-3 text-white" /> };
  }
  if (place.category === 'Shopping & Nightlife' || place.customIcon === 'bag') {
    return { bg: '#2563EB', icon: <ShoppingBag className="w-3 h-3 text-white" /> };
  }
  if (place.category === 'Culture & Museum' || place.customIcon === 'museum') {
    return { bg: '#7C3AED', icon: <Landmark className="w-3 h-3 text-white" /> };
  }
  if (place.listType === 'favorite' || (place.listIds || []).includes('list-favoriti')) {
    return { bg: '#E11D48', icon: <Heart className="w-3 h-3 text-white fill-white" /> };
  }
  if (place.listType === 'starred') {
    return { bg: '#EAB308', icon: <Star className="w-3 h-3 text-white fill-white" /> };
  }
  return { bg: '#059669', icon: <Flag className="w-3 h-3 text-white" /> };
}

export function getSegmentLegId(seg: RouteVisualSegment): string {
  return seg.legCacheKey || `${seg.dayNumber}|${seg.fromTitle}|${seg.toTitle}`;
}

function buildDirectionalArrowIcons(
  seg: RouteVisualSegment,
  options?: { isHighlighted?: boolean; isDimmed?: boolean }
): google.maps.IconSequence[] {
  if (seg.distanceMeters > 0 && seg.distanceMeters < 35) {
    return [];
  }

  const isHighlighted = Boolean(options?.isHighlighted);
  const isDimmed = Boolean(options?.isDimmed);

  const arrowSymbol: google.maps.Symbol = {
    path: google.maps.SymbolPath.FORWARD_CLOSED_ARROW,
    scale: isHighlighted ? 4.4 : seg.visualMode === 'walk' ? 3.2 : 3.6,
    fillColor: seg.color,
    fillOpacity: isDimmed ? 0.25 : seg.isFallback ? 0.85 : 1,
    strokeColor: '#FFFFFF',
    strokeWeight: isHighlighted ? 2 : 1.6,
    strokeOpacity: isDimmed ? 0.35 : 1,
  };

  const offsets =
    seg.distanceMeters >= 2400
      ? ['18%', '36%', '64%', '82%']
      : seg.distanceMeters >= 450
      ? ['25%', '75%']
      : ['70%'];

  return offsets.map((offset) => ({
    icon: arrowSymbol,
    offset,
  }));
}

export const RealRoutePolylinesOverlay: React.FC<{
  segments: RouteVisualSegment[];
  highlightedLegKey?: string | null;
  onHighlightSegmentLeg?: (seg: RouteVisualSegment) => void;
  onOpenSegmentPopup?: (
    seg: RouteVisualSegment,
    clickPos: { lat: number; lng: number }
  ) => void;
  disableClicks?: boolean;
}> = ({
  segments,
  highlightedLegKey = null,
  onHighlightSegmentLeg,
  onOpenSegmentPopup,
  disableClicks = false,
}) => {
  const map = useMap();
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const onHighlightRef = useRef(onHighlightSegmentLeg);
  const onOpenPopupRef = useRef(onOpenSegmentPopup);
  useEffect(() => {
    onHighlightRef.current = onHighlightSegmentLeg;
    onOpenPopupRef.current = onOpenSegmentPopup;
  }, [onHighlightSegmentLeg, onOpenSegmentPopup]);

  useEffect(() => {
    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];

    if (!map || typeof google === 'undefined' || !google.maps || segments.length === 0) {
      return;
    }

    const created: google.maps.Polyline[] = [];
    const listeners: google.maps.MapsEventListener[] = [];

    const hasHighlight = Boolean(highlightedLegKey);

    for (const seg of segments) {
      if (seg.path.length < 2) continue;

      const segLegKey = getSegmentLegId(seg);
      const isHighlighted = hasHighlight && segLegKey === highlightedLegKey;
      const isDimmed = hasHighlight && !isHighlighted;
      const zBoost = isHighlighted ? 30 : isDimmed ? -8 : 0;

      const arrowIcons = buildDirectionalArrowIcons(seg, { isHighlighted, isDimmed });

      if (isHighlighted) {
        // Luminous outer emphasis glow behind the highlighted leg
        const glowLine = new google.maps.Polyline({
          path: seg.path,
          geodesic: seg.isGeodesic,
          strokeColor: '#1D4ED8',
          strokeOpacity: 0.28,
          strokeWeight: 14,
          clickable: false,
          zIndex: 17 + zBoost,
          map,
        });
        created.push(glowLine);
      }

      if (seg.isDashed) {
        const haloDash: google.maps.Symbol = {
          path: seg.visualMode === 'walk' ? 'M 0,-1.5 0,1.5' : 'M 0,-2 0,2',
          strokeOpacity: isDimmed ? 0.35 : 0.95,
          strokeWeight: isHighlighted
            ? seg.visualMode === 'walk'
              ? 8.5
              : 7
            : seg.visualMode === 'walk'
            ? 6.5
            : 5,
          strokeColor: '#FFFFFF',
          scale: isHighlighted ? 2.5 : 2.3,
        };
        const dashSymbol: google.maps.Symbol = {
          path: seg.visualMode === 'walk' ? 'M 0,-1.5 0,1.5' : 'M 0,-2 0,2',
          strokeOpacity: isDimmed ? 0.26 : seg.isFallback ? 0.78 : 1,
          strokeWeight: isHighlighted
            ? seg.visualMode === 'walk'
              ? 5.5
              : 4.8
            : seg.visualMode === 'walk'
            ? 4
            : 3.2,
          strokeColor: seg.color,
          scale: isHighlighted ? 2.5 : 2.3,
        };
        const repeatGap = seg.visualMode === 'walk' ? '16px' : '22px';
        const haloLine = new google.maps.Polyline({
          path: seg.path,
          geodesic: seg.isGeodesic,
          strokeOpacity: 0,
          icons: [{ icon: haloDash, offset: '0', repeat: repeatGap }],
          clickable: false,
          zIndex: 19 + zBoost,
          map,
        });
        const line = new google.maps.Polyline({
          path: seg.path,
          geodesic: seg.isGeodesic,
          strokeOpacity: 0,
          icons: [{ icon: dashSymbol, offset: '0', repeat: repeatGap }],
          clickable: false,
          zIndex: 20 + zBoost,
          map,
        });
        created.push(haloLine, line);

        if (arrowIcons.length > 0) {
          const arrowLine = new google.maps.Polyline({
            path: seg.path,
            geodesic: seg.isGeodesic,
            strokeOpacity: 0,
            icons: arrowIcons,
            clickable: false,
            zIndex: 23 + zBoost,
            map,
          });
          created.push(arrowLine);
        }
      } else {
        const halo = new google.maps.Polyline({
          path: seg.path,
          geodesic: seg.isGeodesic,
          strokeColor: '#FFFFFF',
          strokeOpacity: isDimmed ? 0.35 : 0.95,
          strokeWeight: isHighlighted ? 10 : 7.5,
          clickable: false,
          zIndex: 24 + zBoost,
          map,
        });
        const line = new google.maps.Polyline({
          path: seg.path,
          geodesic: seg.isGeodesic,
          strokeColor: seg.color,
          strokeOpacity: isDimmed ? 0.24 : seg.isFallback ? 0.76 : 0.98,
          strokeWeight: isHighlighted ? 6.5 : 4.5,
          clickable: false,
          zIndex: 25 + zBoost,
          map,
        });
        created.push(halo, line);

        if (arrowIcons.length > 0) {
          const arrowLine = new google.maps.Polyline({
            path: seg.path,
            geodesic: seg.isGeodesic,
            strokeOpacity: 0,
            icons: arrowIcons,
            clickable: false,
            zIndex: 27 + zBoost,
            map,
          });
          created.push(arrowLine);
        }
      }

      // Generous invisible 18px hit-area polyline:
      // Left-click highlights the entire leg & centers camera; Right-click opens segment popup
      if (!disableClicks) {
        const hitLine = new google.maps.Polyline({
          path: seg.path,
          geodesic: seg.isGeodesic,
          strokeColor: seg.color,
          strokeOpacity: 0.001,
          strokeWeight: 18,
          clickable: true,
          zIndex: isHighlighted ? 62 : 29,
          map,
        });
        const clickListener = hitLine.addListener('click', () => {
          onHighlightRef.current?.(seg);
        });
        const rightClickListener = hitLine.addListener(
          'rightclick',
          (e: google.maps.PolyMouseEvent) => {
            e.domEvent?.preventDefault?.();
            e.domEvent?.stopPropagation?.();
            const pos = e.latLng
              ? { lat: e.latLng.lat(), lng: e.latLng.lng() }
              : seg.midpoint;
            onOpenPopupRef.current?.(seg, pos);
          }
        );
        created.push(hitLine);
        listeners.push(clickListener, rightClickListener);
      }
    }

    polylinesRef.current = created;

    return () => {
      listeners.forEach((l) => google.maps.event.removeListener(l));
      created.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, [map, segments, highlightedLegKey, disableClicks]);

  return null;
};

function simplifyPolygonPoints(pts: LatLngPoint[], maxPts = 90): LatLngPoint[] {
  if (pts.length <= maxPts) return pts;
  const step = pts.length / maxPts;
  const out: LatLngPoint[] = [];
  for (let i = 0; i < maxPts; i++) {
    out.push(pts[Math.floor(i * step)]);
  }
  return out;
}

export const MapLassoController: React.FC<{
  drawMode: LassoDrawMode;
  activePolygon?: LatLngPoint[];
  onVertexCountChange: (count: number) => void;
  onCompletePolygon: (polygon: LatLngPoint[]) => void;
  onCancelDrawing: () => void;
  finishRequestNonce: number;
}> = ({
  drawMode,
  activePolygon,
  onVertexCountChange,
  onCompletePolygon,
  onCancelDrawing,
  finishRequestNonce,
}) => {
  const map = useMap();
  const markerLib = useMapsLibrary('marker');

  const savedPolygonRef = useRef<google.maps.Polygon | null>(null);
  const draftPolygonRef = useRef<google.maps.Polygon | null>(null);
  const firstVertexMarkerRef = useRef<google.maps.marker.AdvancedMarkerElement | null>(null);
  const pathRef = useRef<LatLngPoint[]>([]);
  const isFreehandDraggingRef = useRef<boolean>(false);

  const onCompleteRef = useRef(onCompletePolygon);
  const onCancelRef = useRef(onCancelDrawing);
  const onVertexCountRef = useRef(onVertexCountChange);
  useEffect(() => {
    onCompleteRef.current = onCompletePolygon;
    onCancelRef.current = onCancelDrawing;
    onVertexCountRef.current = onVertexCountChange;
  }, [onCompletePolygon, onCancelDrawing, onVertexCountChange]);

  useEffect(() => {
    if (savedPolygonRef.current) {
      savedPolygonRef.current.setMap(null);
      savedPolygonRef.current = null;
    }
    if (!map || typeof google === 'undefined' || !google.maps) return;
    if (!activePolygon || activePolygon.length < 3) return;

    const poly = new google.maps.Polygon({
      paths: activePolygon,
      strokeColor: '#2563EB',
      strokeOpacity: 0.95,
      strokeWeight: 2.5,
      fillColor: '#3B82F6',
      fillOpacity: 0.14,
      clickable: false,
      zIndex: 8,
      map,
    });
    savedPolygonRef.current = poly;

    return () => {
      poly.setMap(null);
      if (savedPolygonRef.current === poly) savedPolygonRef.current = null;
    };
  }, [map, activePolygon]);

  const clearDraft = useCallback(() => {
    if (draftPolygonRef.current) {
      draftPolygonRef.current.setMap(null);
      draftPolygonRef.current = null;
    }
    if (firstVertexMarkerRef.current) {
      firstVertexMarkerRef.current.map = null;
      firstVertexMarkerRef.current = null;
    }
    pathRef.current = [];
    isFreehandDraggingRef.current = false;
    onVertexCountRef.current(0);
  }, []);

  const finalizeCurrentDraft = useCallback(() => {
    const pts = pathRef.current;
    if (pts.length >= 3) {
      const clean = simplifyPolygonPoints(pts);
      clearDraft();
      onCompleteRef.current(clean);
    } else {
      clearDraft();
      onCancelRef.current();
    }
  }, [clearDraft]);

  const lastFinishNonceRef = useRef(finishRequestNonce);
  useEffect(() => {
    if (finishRequestNonce !== lastFinishNonceRef.current) {
      lastFinishNonceRef.current = finishRequestNonce;
      if (drawMode === 'polygon' && pathRef.current.length >= 3) {
        finalizeCurrentDraft();
      }
    }
  }, [finishRequestNonce, drawMode, finalizeCurrentDraft]);

  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps) return;

    if (drawMode === 'off') {
      clearDraft();
      map.setOptions({
        draggable: true,
        draggableCursor: null,
        disableDoubleClickZoom: false,
      });
      return;
    }

    clearDraft();
    map.setOptions({
      draggable: drawMode === 'polygon',
      draggableCursor: 'crosshair',
      disableDoubleClickZoom: true,
    });

    const ensureDraftPolygon = () => {
      if (!draftPolygonRef.current) {
        draftPolygonRef.current = new google.maps.Polygon({
          paths: [],
          strokeColor: '#4F46E5',
          strokeOpacity: 0.95,
          strokeWeight: 2.5,
          fillColor: '#6366F1',
          fillOpacity: 0.18,
          clickable: false,
          zIndex: 50,
          map,
        });
      }
      return draftPolygonRef.current;
    };

    const listeners: google.maps.MapsEventListener[] = [];

    if (drawMode === 'freehand') {
      const handleMouseDown = (e: google.maps.MapMouseEvent) => {
        if (!e.latLng) return;
        isFreehandDraggingRef.current = true;
        const pt = { lat: e.latLng.lat(), lng: e.latLng.lng() };
        pathRef.current = [pt];
        onVertexCountRef.current(1);
        ensureDraftPolygon().setPath(pathRef.current);
      };

      const handleMouseMove = (e: google.maps.MapMouseEvent) => {
        if (!isFreehandDraggingRef.current || !e.latLng) return;
        const pt = { lat: e.latLng.lat(), lng: e.latLng.lng() };
        const last = pathRef.current[pathRef.current.length - 1];
        if (!last || Math.hypot(pt.lat - last.lat, pt.lng - last.lng) > 0.00018) {
          pathRef.current = [...pathRef.current, pt];
          onVertexCountRef.current(pathRef.current.length);
          ensureDraftPolygon().setPath(pathRef.current);
        }
      };

      const handleMouseUp = () => {
        if (!isFreehandDraggingRef.current) return;
        isFreehandDraggingRef.current = false;
        finalizeCurrentDraft();
      };

      listeners.push(
        map.addListener('mousedown', handleMouseDown),
        map.addListener('mousemove', handleMouseMove),
        map.addListener('mouseup', handleMouseUp)
      );
      window.addEventListener('mouseup', handleMouseUp);

      const handleKeyDown = (ev: KeyboardEvent) => {
        if (ev.key === 'Escape') {
          clearDraft();
          onCancelRef.current();
        }
      };
      window.addEventListener('keydown', handleKeyDown);

      return () => {
        listeners.forEach((l) => google.maps.event.removeListener(l));
        window.removeEventListener('mouseup', handleMouseUp);
        window.removeEventListener('keydown', handleKeyDown);
        map.setOptions({
          draggable: true,
          draggableCursor: null,
          disableDoubleClickZoom: false,
        });
        clearDraft();
      };
    }

    const handleClick = (e: google.maps.MapMouseEvent) => {
      if (!e.latLng) return;
      const pt = { lat: e.latLng.lat(), lng: e.latLng.lng() };
      pathRef.current = [...pathRef.current, pt];
      onVertexCountRef.current(pathRef.current.length);
      ensureDraftPolygon().setPath(pathRef.current);

      if (pathRef.current.length === 1) {
        const AdvancedMarkerCtor =
          markerLib?.AdvancedMarkerElement ?? google.maps.marker?.AdvancedMarkerElement;
        if (AdvancedMarkerCtor) {
          const dot = document.createElement('div');
          dot.style.width = '14px';
          dot.style.height = '14px';
          dot.style.borderRadius = '9999px';
          dot.style.backgroundColor = '#10B981';
          dot.style.border = '2.5px solid #FFFFFF';
          dot.style.boxShadow = '0 1px 4px rgba(0,0,0,0.35)';
          dot.style.cursor = 'pointer';
          dot.title =
            document.documentElement.lang === 'en'
              ? 'Click to close area'
              : 'Clicca per chiudere l’area';
          const m = new AdvancedMarkerCtor({
            map,
            position: pt,
            gmpClickable: true,
            zIndex: 90,
            content: dot,
          });
          m.addListener('click', () => {
            if (pathRef.current.length >= 3) {
              finalizeCurrentDraft();
            }
          });
          firstVertexMarkerRef.current = m;
        }
      }
    };

    const handleMove = (e: google.maps.MapMouseEvent) => {
      if (!e.latLng || pathRef.current.length === 0) return;
      const preview = [...pathRef.current, { lat: e.latLng.lat(), lng: e.latLng.lng() }];
      ensureDraftPolygon().setPath(preview);
    };

    const handleDblClick = (e: google.maps.MapMouseEvent) => {
      e.domEvent?.preventDefault?.();
      e.domEvent?.stopPropagation?.();
      if (pathRef.current.length >= 3) {
        finalizeCurrentDraft();
      }
    };

    listeners.push(
      map.addListener('click', handleClick),
      map.addListener('mousemove', handleMove),
      map.addListener('dblclick', handleDblClick)
    );

    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        clearDraft();
        onCancelRef.current();
      } else if (ev.key === 'Enter' && pathRef.current.length >= 3) {
        finalizeCurrentDraft();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      listeners.forEach((l) => google.maps.event.removeListener(l));
      window.removeEventListener('keydown', handleKeyDown);
      map.setOptions({
        draggable: true,
        draggableCursor: null,
        disableDoubleClickZoom: false,
      });
      clearDraft();
    };
  }, [map, drawMode, markerLib, clearDraft, finalizeCurrentDraft]);

  return null;
};

export interface MapFocusPlaceRequest {
  placeId: string;
  lat: number;
  lng: number;
  nonce: number;
}

export interface MapFocusPathRequest {
  points: Array<{ lat: number; lng: number }>;
  nonce: number;
}

export const MapCameraController: React.FC<{
  center: { lat: number; lng: number };
  bounds?: BoundingBox;
  savedCamera?: SavedMapCamera | null;
  selectedPlace: SavedPlace | null;
  focusPlaceRequest?: MapFocusPlaceRequest | null;
  focusPathRequest?: MapFocusPathRequest | null;
  onCameraUpdate: (bounds: BoundingBox | null, zoom: number, center: { lat: number; lng: number }) => void;
}> = ({
  center,
  bounds,
  savedCamera,
  selectedPlace,
  focusPlaceRequest,
  focusPathRequest,
  onCameraUpdate,
}) => {
  const map = useMap();
  const initialAreaKey = computeMapAreaKey(center, bounds);
  const canRestoreInitialCamera = Boolean(
    savedCamera && savedCamera.areaKey === initialAreaKey
  );
  const lastCameraKeyRef = useRef<string>('');
  // Avoid auto-panning back to a previously selected place when restoring the user's saved camera
  const lastPannedPlaceIdRef = useRef<string | null>(
    canRestoreInitialCamera ? selectedPlace?.id ?? null : null
  );
  const lastFocusNonceRef = useRef<number>(0);
  const lastPathNonceRef = useRef<number>(0);
  const restoredOnceRef = useRef<boolean>(false);
  const selectedPlaceId = selectedPlace?.id ?? null;
  const selectedPlaceLat = selectedPlace?.lat;
  const selectedPlaceLng = selectedPlace?.lng;

  useEffect(() => {
    if (!map) return;

    const hasValidBounds =
      bounds &&
      Number.isFinite(bounds.north) &&
      Number.isFinite(bounds.south) &&
      Number.isFinite(bounds.east) &&
      Number.isFinite(bounds.west);
    const key = computeMapAreaKey(center, bounds);

    if (key === lastCameraKeyRef.current) return;
    lastCameraKeyRef.current = key;

    // If an explicit one-shot focus request is pending on mount, let it take priority over fitBounds/restore
    if (focusPlaceRequest && focusPlaceRequest.nonce !== lastFocusNonceRef.current) {
      return;
    }

    // Restore user's exact last zoom & center when returning to Map for the same destination/area
    if (!restoredOnceRef.current && savedCamera && savedCamera.areaKey === key) {
      restoredOnceRef.current = true;
      map.setCenter(savedCamera.center);
      map.setZoom(savedCamera.zoom);
      return;
    }
    restoredOnceRef.current = true;

    if (hasValidBounds && typeof google !== 'undefined' && google.maps) {
      const gBounds = new google.maps.LatLngBounds(
        { lat: bounds.south, lng: bounds.west },
        { lat: bounds.north, lng: bounds.east }
      );
      map.fitBounds(gBounds, 40);
    } else {
      map.setCenter(center);
      map.setZoom(12);
    }
  }, [map, center, bounds, savedCamera, focusPlaceRequest]);

  useEffect(() => {
    if (!map || !focusPlaceRequest) return;
    if (focusPlaceRequest.nonce === lastFocusNonceRef.current) return;
    if (!Number.isFinite(focusPlaceRequest.lat) || !Number.isFinite(focusPlaceRequest.lng)) return;

    lastFocusNonceRef.current = focusPlaceRequest.nonce;
    lastPannedPlaceIdRef.current = focusPlaceRequest.placeId;
    const targetZoom = Math.max(16, map.getZoom() || 12);
    const clearedCenter = computeToolbarClearedFocusCenter(
      focusPlaceRequest.lat,
      focusPlaceRequest.lng,
      targetZoom
    );
    // Use synchronous setCenter + setZoom so setZoom never cancels an animated panTo
    map.setCenter(clearedCenter);
    map.setZoom(targetZoom);
  }, [map, focusPlaceRequest]);

  // Smoothly fit & center camera onto a highlighted leg (or single highlighted point)
  useEffect(() => {
    if (!map || !focusPathRequest) return;
    if (focusPathRequest.nonce === lastPathNonceRef.current) return;
    const pts = focusPathRequest.points.filter(
      (p) => Number.isFinite(p.lat) && Number.isFinite(p.lng)
    );
    if (pts.length === 0 || typeof google === 'undefined' || !google.maps) return;
    lastPathNonceRef.current = focusPathRequest.nonce;

    if (pts.length === 1) {
      const targetZoom = Math.max(15, map.getZoom() || 14);
      map.setCenter(computeToolbarClearedFocusCenter(pts[0].lat, pts[0].lng, targetZoom));
      map.setZoom(targetZoom);
      return;
    }

    const gBounds = new google.maps.LatLngBounds();
    pts.forEach((p) => gBounds.extend(p));
    map.fitBounds(gBounds, { top: 100, right: 68, bottom: 72, left: 68 });
    google.maps.event.addListenerOnce(map, 'idle', () => {
      const z = map.getZoom();
      if (typeof z === 'number' && z > 17) {
        map.setZoom(17);
      }
    });
  }, [map, focusPathRequest]);

  useEffect(() => {
    if (!map) return;
    if (!selectedPlaceId) {
      lastPannedPlaceIdRef.current = null;
      return;
    }
    if (lastPannedPlaceIdRef.current === selectedPlaceId) return;
    if (typeof selectedPlaceLat !== 'number' || typeof selectedPlaceLng !== 'number') return;
    lastPannedPlaceIdRef.current = selectedPlaceId;
    const currentZoom = map.getZoom() || 12;
    if (currentZoom < 14) {
      const targetZoom = 15;
      map.setCenter(
        computeToolbarClearedFocusCenter(selectedPlaceLat, selectedPlaceLng, targetZoom)
      );
      map.setZoom(targetZoom);
    } else {
      map.panTo({ lat: selectedPlaceLat, lng: selectedPlaceLng });
    }
  }, [map, selectedPlaceId, selectedPlaceLat, selectedPlaceLng]);

  useEffect(() => {
    if (!map) return;
    const emitCamera = () => {
      const b = map.getBounds();
      const z = map.getZoom() || 12;
      const c = map.getCenter();
      if (b && c) {
        const ne = b.getNorthEast();
        const sw = b.getSouthWest();
        onCameraUpdate(
          { north: ne.lat(), south: sw.lat(), east: ne.lng(), west: sw.lng() },
          z,
          { lat: c.lat(), lng: c.lng() }
        );
      }
    };
    const listener = map.addListener('idle', emitCamera);
    if (!focusPlaceRequest || focusPlaceRequest.nonce === lastFocusNonceRef.current) {
      emitCamera();
    }
    return () => {
      google.maps.event.removeListener(listener);
    };
  }, [map, onCameraUpdate, focusPlaceRequest]);

  return null;
};

export const MapZoomActions: React.FC<{
  onZoomToCluster: (fn: (item: MapClusterItem) => void) => void;
}> = ({ onZoomToCluster }) => {
  const map = useMap();
  useEffect(() => {
    onZoomToCluster((item: MapClusterItem) => {
      if (!map) return;
      map.panTo({ lat: item.lat, lng: item.lng });
      const currentZoom = map.getZoom() || 6;
      map.setZoom(Math.min(16, currentZoom + 2));
    });
  }, [map, onZoomToCluster]);
  return null;
};

export const MapAnchorPickController: React.FC<{
  active: boolean;
  onPickPoint: (pt: { lat: number; lng: number }) => void;
  onCancel: () => void;
}> = ({ active, onPickPoint, onCancel }) => {
  const map = useMap();
  const onPickRef = useRef(onPickPoint);
  const onCancelRef = useRef(onCancel);
  useEffect(() => {
    onPickRef.current = onPickPoint;
    onCancelRef.current = onCancel;
  }, [onPickPoint, onCancel]);

  useEffect(() => {
    if (!map || !active || typeof google === 'undefined' || !google.maps) return;
    map.setOptions({ draggableCursor: 'crosshair' });
    const clickListener = map.addListener('click', (e: google.maps.MapMouseEvent) => {
      if (!e.latLng) return;
      onPickRef.current({ lat: e.latLng.lat(), lng: e.latLng.lng() });
    });
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onCancelRef.current();
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      google.maps.event.removeListener(clickListener);
      window.removeEventListener('keydown', handleKey);
      map.setOptions({ draggableCursor: null });
    };
  }, [map, active]);

  return null;
};

const HIDE_MAPS_POI_STYLES: google.maps.MapTypeStyle[] = [
  { featureType: 'poi.business', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi.attraction', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi.government', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi.medical', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi.place_of_worship', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi.school', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi.sports_complex', stylers: [{ visibility: 'off' }] },
  { featureType: 'transit.station', stylers: [{ visibility: 'on' }] },
];

const MUTED_MAPS_POI_STYLES: google.maps.MapTypeStyle[] = [
  {
    featureType: 'poi.business',
    elementType: 'labels.icon',
    stylers: [{ saturation: -38 }, { lightness: 16 }],
  },
  {
    featureType: 'poi.business',
    elementType: 'labels.text.fill',
    stylers: [{ color: '#64748b' }],
  },
  {
    featureType: 'poi.attraction',
    elementType: 'labels.icon',
    stylers: [{ saturation: -25 }, { lightness: 12 }],
  },
  { featureType: 'transit.station', stylers: [{ visibility: 'on' }] },
];

export const MapPoiStyleController: React.FC<{ showMapsPois: boolean }> = ({ showMapsPois }) => {
  const map = useMap();
  const { tx } = useLanguage();

  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps?.StyledMapType) return;

    map.mapTypes.set(
      'no_maps_poi',
      new google.maps.StyledMapType(HIDE_MAPS_POI_STYLES, {
        name: tx('Mappa pulita', 'Clean map'),
      })
    );
    map.mapTypes.set(
      'muted_maps_poi',
      new google.maps.StyledMapType(MUTED_MAPS_POI_STYLES, {
        name: tx('Con POI Maps', 'With Maps POIs'),
      })
    );

    map.setMapTypeId(showMapsPois ? 'muted_maps_poi' : 'no_maps_poi');
    map.setOptions({ clickableIcons: showMapsPois });
  }, [map, showMapsPois, tx]);

  return null;
};

/**
 * Handles right-clicking on the map / POIs to open our horizontal Add-to-Saved-Places popup,
 * and left-clicking on empty map or native POI icons to clear highlights / center without
 * opening popups or native Google Maps InfoWindows.
 */
export const MapPoiAndAddPlaceController: React.FC<{
  showMapsPois: boolean;
  blockedByOtherTool: boolean;
  shouldIgnoreRightClick?: () => boolean;
  onPickPlaceFromMap: (payload: { lat: number; lng: number; googlePlaceId?: string }) => void;
  onHighlightPoiPoint?: (pt: { lat: number; lng: number }) => void;
  onLeftClickEmptyMap?: () => void;
}> = ({
  showMapsPois,
  blockedByOtherTool,
  shouldIgnoreRightClick,
  onPickPlaceFromMap,
  onHighlightPoiPoint,
  onLeftClickEmptyMap,
}) => {
  const map = useMap();
  const onPickRef = useRef(onPickPlaceFromMap);
  const onHighlightPoiRef = useRef(onHighlightPoiPoint);
  const onLeftClickEmptyRef = useRef(onLeftClickEmptyMap);
  const shouldIgnoreRightClickRef = useRef(shouldIgnoreRightClick);
  useEffect(() => {
    onPickRef.current = onPickPlaceFromMap;
    onHighlightPoiRef.current = onHighlightPoiPoint;
    onLeftClickEmptyRef.current = onLeftClickEmptyMap;
    shouldIgnoreRightClickRef.current = shouldIgnoreRightClick;
  }, [onPickPlaceFromMap, onHighlightPoiPoint, onLeftClickEmptyMap, shouldIgnoreRightClick]);

  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps) return;
    if (blockedByOtherTool) return;

    const clickListener = map.addListener(
      'click',
      (e: google.maps.MapMouseEvent | google.maps.IconMouseEvent) => {
        const iconEvent = e as google.maps.IconMouseEvent;
        const poiPlaceId =
          typeof iconEvent.placeId === 'string' && iconEvent.placeId.trim()
            ? iconEvent.placeId.trim()
            : undefined;

        if (poiPlaceId) {
          // Suppress native Google Maps InfoWindow; left-click only highlights & centers
          if (typeof iconEvent.stop === 'function') {
            iconEvent.stop();
          }
          if (e.latLng) {
            onHighlightPoiRef.current?.({
              lat: e.latLng.lat(),
              lng: e.latLng.lng(),
            });
          }
          return;
        }

        onLeftClickEmptyRef.current?.();
      }
    );

    const rightClickListener = map.addListener(
      'rightclick',
      (e: google.maps.MapMouseEvent | google.maps.IconMouseEvent) => {
        if (shouldIgnoreRightClickRef.current?.()) return;
        e.domEvent?.preventDefault?.();
        const iconEvent = e as google.maps.IconMouseEvent;
        const poiPlaceId =
          typeof iconEvent.placeId === 'string' && iconEvent.placeId.trim()
            ? iconEvent.placeId.trim()
            : undefined;

        if (poiPlaceId && typeof iconEvent.stop === 'function') {
          iconEvent.stop();
        }
        if (e.latLng && (showMapsPois || poiPlaceId)) {
          onPickRef.current({
            lat: e.latLng.lat(),
            lng: e.latLng.lng(),
            googlePlaceId: poiPlaceId,
          });
        } else if (e.latLng) {
          onPickRef.current({
            lat: e.latLng.lat(),
            lng: e.latLng.lng(),
          });
        }
      }
    );

    return () => {
      google.maps.event.removeListener(clickListener);
      google.maps.event.removeListener(rightClickListener);
    };
  }, [map, showMapsPois, blockedByOtherTool]);

  return null;
};
