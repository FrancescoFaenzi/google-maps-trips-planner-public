import { DayItinerary, ItineraryStop, SpecificTransitMode, TravelMode } from '../types/trip';
import { getWeekdayFromIso } from './openingHours';
import { parseHHMMToMinutes } from './timeUtils';

export type RouteVisualMode =
  | 'walk'
  | 'metro'
  | 'train'
  | 'bus'
  | 'tram'
  | 'taxi'
  | 'car'
  | 'airplane';

export const ROUTE_LEGEND_COLORS: Record<RouteVisualMode, string> = {
  walk: '#10B981',
  metro: '#2563EB',
  bus: '#2563EB',
  tram: '#2563EB',
  train: '#4F46E5',
  taxi: '#D97706',
  car: '#475569',
  airplane: '#0284C7',
};

export interface RouteVisualSegment {
  id: string;
  dayNumber: number;
  fromTitle: string;
  toTitle: string;
  path: Array<{ lat: number; lng: number }>;
  midpoint: { lat: number; lng: number };
  visualMode: RouteVisualMode;
  isDashed: boolean;
  isGeodesic: boolean;
  color: string;
  badgeLineColor?: string;
  lineShortName?: string;
  lineName?: string;
  departureStop?: string;
  arrivalStop?: string;
  stopCount?: number;
  distanceMeters: number;
  durationMinutes: number;
  isFallback?: boolean;
}

export interface ComputedLegRoute {
  cacheKey: string;
  dayNumber: number;
  fromStopIndex: number;
  toStopIndex: number;
  distanceMeters: number;
  durationMinutes: number;
  segments: RouteVisualSegment[];
  hasWalking: boolean;
  usedFallback: boolean;
}

// Strictly in-memory bounded LRU session cache (compliant with Google Maps Platform ToS: no permanent storage of Routes geometry)
export const MAX_SESSION_LEG_CACHE = 500;
const sessionLegCache = new Map<string, ComputedLegRoute>();
const inFlightLegRequests = new Map<string, Promise<ComputedLegRoute>>();

export function getCachedLegRoute(key: string): ComputedLegRoute | undefined {
  const existing = sessionLegCache.get(key);
  if (!existing) return undefined;
  // Touch entry for LRU freshness
  sessionLegCache.delete(key);
  sessionLegCache.set(key, existing);
  return existing;
}

export function setCachedLegRoute(key: string, value: ComputedLegRoute): void {
  if (sessionLegCache.has(key)) {
    sessionLegCache.delete(key);
  } else if (sessionLegCache.size >= MAX_SESSION_LEG_CACHE) {
    const oldestKey = sessionLegCache.keys().next().value;
    if (oldestKey !== undefined) {
      sessionLegCache.delete(oldestKey);
    }
  }
  sessionLegCache.set(key, value);
}

export function clearSessionLegCache(): void {
  sessionLegCache.clear();
}

export function getSessionLegCacheSize(): number {
  return sessionLegCache.size;
}

function mapPlannedToApiMode(
  plannedMode: SpecificTransitMode | undefined,
  dayTravelMode: TravelMode | undefined
): {
  apiMode: google.maps.TravelModeString | 'AIRPLANE';
  preferredDriveVisual: 'taxi' | 'car';
} {
  if (plannedMode === 'AIRPLANE') {
    return { apiMode: 'AIRPLANE', preferredDriveVisual: 'car' };
  }
  if (plannedMode === 'WALK') {
    return { apiMode: 'WALKING', preferredDriveVisual: 'car' };
  }
  if (plannedMode === 'TAXI') {
    return { apiMode: 'DRIVING', preferredDriveVisual: 'taxi' };
  }
  if (plannedMode === 'RENT_CAR' || plannedMode === 'PRIVATE_CAR' || plannedMode === 'DRIVE') {
    return { apiMode: 'DRIVING', preferredDriveVisual: 'car' };
  }
  if (plannedMode === 'METRO' || plannedMode === 'TRAIN' || plannedMode === 'TRANSIT') {
    return { apiMode: 'TRANSIT', preferredDriveVisual: 'car' };
  }

  // Fallback to day's effective travelMode
  if (dayTravelMode === 'WALK') return { apiMode: 'WALKING', preferredDriveVisual: 'car' };
  if (dayTravelMode === 'DRIVE') return { apiMode: 'DRIVING', preferredDriveVisual: 'car' };
  if (dayTravelMode === 'TRANSIT') return { apiMode: 'TRANSIT', preferredDriveVisual: 'car' };
  return { apiMode: 'WALKING', preferredDriveVisual: 'car' };
}

/**
 * Google Routes API supports TRANSIT departureTime up to 100 days ahead (and 7 days back).
 * Computes the departure instant in the destination's approximate local timezone (from destLng)
 * so planning a trip from Europe to Asia/Americas queries realistic local daytime transit schedules.
 */
export function computeSafeTransitDepartureDate(
  dateIso: string | undefined,
  hhmm: string | undefined,
  destLng?: number
): Date {
  const parsedMins = parseHHMMToMinutes(hhmm, 10 * 60);
  const hours = Math.floor(parsedMins / 60);
  const mins = parsedMins % 60;

  // Estimate destination UTC offset in hours from longitude (clamped -12..+14)
  const approxOffsetHours =
    typeof destLng === 'number' && Number.isFinite(destLng)
      ? Math.max(-12, Math.min(14, Math.round(destLng / 15)))
      : -Math.round(new Date().getTimezoneOffset() / 60);

  const now = new Date();
  const minTs = now.getTime() + 5 * 60 * 1000;
  const maxTs = now.getTime() + 90 * 24 * 60 * 60 * 1000;

  if (dateIso) {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateIso);
    if (match) {
      const candidateUtcMs = Date.UTC(
        Number(match[1]),
        Number(match[2]) - 1,
        Number(match[3]),
        hours - approxOffsetHours,
        mins,
        0
      );
      if (candidateUtcMs >= minTs && candidateUtcMs <= maxTs) {
        return new Date(candidateUtcMs);
      }
    }
  }

  const targetWeekday = dateIso ? getWeekdayFromIso(dateIso) : now.getUTCDay();
  // Build today in destination's approximate local calendar
  const destNow = new Date(now.getTime() + approxOffsetHours * 3600 * 1000);
  let deltaDays = (targetWeekday - destNow.getUTCDay() + 7) % 7;
  let candidateUtcMs = Date.UTC(
    destNow.getUTCFullYear(),
    destNow.getUTCMonth(),
    destNow.getUTCDate() + deltaDays,
    hours - approxOffsetHours,
    mins,
    0
  );
  if (candidateUtcMs <= minTs) {
    candidateUtcMs += 7 * 24 * 3600 * 1000;
  }
  return new Date(candidateUtcMs);
}

export function buildLegCacheKey(
  fromStop: ItineraryStop,
  toStop: ItineraryStop,
  day: DayItinerary
): string {
  const { apiMode, preferredDriveVisual } = mapPlannedToApiMode(
    toStop.transitFromPrevious?.mode,
    day.effectiveTravelMode
  );
  const weekday = typeof day.weekday === 'number' ? day.weekday : getWeekdayFromIso(day.dateIso);
  const hourBucket = (fromStop.departureTime || '10:00').split(':')[0] || '10';
  return [
    'v2',
    fromStop.place.lat.toFixed(5),
    fromStop.place.lng.toFixed(5),
    toStop.place.lat.toFixed(5),
    toStop.place.lng.toFixed(5),
    apiMode,
    preferredDriveVisual,
    apiMode === 'TRANSIT' ? `w${weekday}h${hourBucket}` : 'any',
  ].join('|');
}

function getPathMidpoint(path: Array<{ lat: number; lng: number }>): { lat: number; lng: number } {
  if (path.length === 0) return { lat: 0, lng: 0 };
  if (path.length === 1) return path[0];

  // Compute cumulative distance along polyline and pick the true 50% length point
  const dists: number[] = [0];
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    const dLat = path[i].lat - path[i - 1].lat;
    const dLng = path[i].lng - path[i - 1].lng;
    total += Math.hypot(dLat, dLng);
    dists.push(total);
  }
  if (total === 0) return path[Math.floor(path.length / 2)];

  const half = total / 2;
  for (let i = 1; i < path.length; i++) {
    if (dists[i] >= half) {
      const segLen = dists[i] - dists[i - 1];
      const t = segLen > 0 ? (half - dists[i - 1]) / segLen : 0;
      return {
        lat: path[i - 1].lat + (path[i].lat - path[i - 1].lat) * t,
        lng: path[i - 1].lng + (path[i].lng - path[i - 1].lng) * t,
      };
    }
  }
  return path[Math.floor(path.length / 2)];
}

function classifyTransitVehicle(vehicleType?: string | null): {
  visualMode: RouteVisualMode;
  defaultColor: string;
} {
  const vt = (vehicleType || '').toUpperCase();
  if (vt === 'BUS' || vt === 'INTERCITY_BUS' || vt === 'TROLLEYBUS' || vt === 'SHARE_TAXI') {
    return { visualMode: 'bus', defaultColor: ROUTE_LEGEND_COLORS.bus };
  }
  if (vt === 'TRAM' || vt === 'CABLE_CAR' || vt === 'FUNICULAR' || vt === 'GONDOLA_LIFT') {
    return { visualMode: 'tram', defaultColor: ROUTE_LEGEND_COLORS.tram };
  }
  if (
    vt === 'HEAVY_RAIL' ||
    vt === 'COMMUTER_TRAIN' ||
    vt === 'HIGH_SPEED_TRAIN' ||
    vt === 'LONG_DISTANCE_TRAIN' ||
    vt === 'RAIL' ||
    vt === 'MONORAIL'
  ) {
    return { visualMode: 'train', defaultColor: ROUTE_LEGEND_COLORS.train };
  }
  // SUBWAY, METRO_RAIL, LIGHT_RAIL, or default transit
  return { visualMode: 'metro', defaultColor: ROUTE_LEGEND_COLORS.metro };
}

function normalizeHexColor(color?: string | null, fallback: string = '#2563EB'): string {
  if (!color || typeof color !== 'string') return fallback;
  const trimmed = color.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed) || /^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    // Avoid near-white line colors that become invisible on light maps
    if (trimmed.toLowerCase() === '#ffffff' || trimmed.toLowerCase() === '#fff') {
      return fallback;
    }
    return trimmed;
  }
  return fallback;
}

function extractLatLngPoint(raw: unknown): { lat: number; lng: number } | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj.latLng && typeof obj.latLng === 'object') {
    return extractLatLngPoint(obj.latLng);
  }
  const lat =
    typeof obj.lat === 'function'
      ? Number((obj.lat as () => number)())
      : typeof obj.lat === 'number'
      ? obj.lat
      : typeof obj.latitude === 'number'
      ? obj.latitude
      : NaN;
  const lng =
    typeof obj.lng === 'function'
      ? Number((obj.lng as () => number)())
      : typeof obj.lng === 'number'
      ? obj.lng
      : typeof obj.longitude === 'number'
      ? obj.longitude
      : NaN;
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    return { lat, lng };
  }
  return null;
}

function extractPointsFromLatLngList(
  pts?: ReadonlyArray<unknown> | null
): Array<{ lat: number; lng: number }> {
  if (!pts || pts.length === 0) return [];
  const out: Array<{ lat: number; lng: number }> = [];
  for (const pt of pts) {
    const parsed = extractLatLngPoint(pt);
    if (parsed) out.push(parsed);
  }
  return out;
}

function buildFallbackLeg(
  cacheKey: string,
  day: DayItinerary,
  fromStop: ItineraryStop,
  toStop: ItineraryStop,
  visualMode: RouteVisualMode,
  isGeodesic: boolean
): ComputedLegRoute {
  const path = [
    { lat: fromStop.place.lat, lng: fromStop.place.lng },
    { lat: toStop.place.lat, lng: toStop.place.lng },
  ];
  const color = ROUTE_LEGEND_COLORS[visualMode];
  const dist = toStop.transitFromPrevious?.distanceMeters || 0;
  const mins = toStop.transitFromPrevious?.durationMinutes || 5;
  return {
    cacheKey,
    dayNumber: day.dayNumber,
    fromStopIndex: fromStop.stopIndex,
    toStopIndex: toStop.stopIndex,
    distanceMeters: dist,
    durationMinutes: mins,
    hasWalking: visualMode === 'walk',
    usedFallback: visualMode !== 'airplane',
    segments: [
      {
        id: `${cacheKey}-seg-0`,
        dayNumber: day.dayNumber,
        fromTitle: fromStop.place.title,
        toTitle: toStop.place.title,
        path,
        midpoint: getPathMidpoint(path),
        visualMode,
        isDashed: visualMode === 'walk' || visualMode === 'airplane',
        isGeodesic,
        color,
        distanceMeters: dist,
        durationMinutes: mins,
        isFallback: visualMode !== 'airplane',
      },
    ],
  };
}

/**
 * Computes a single real step-by-step route leg using Google Maps Platform Routes API
 * (`routesLib.Route.computeRoutes`), with in-memory session caching and in-flight deduplication.
 */
export async function computeRealLegRoute(
  routesLib: google.maps.RoutesLibrary,
  day: DayItinerary,
  fromStop: ItineraryStop,
  toStop: ItineraryStop
): Promise<ComputedLegRoute> {
  const cacheKey = buildLegCacheKey(fromStop, toStop, day);
  const cachedLeg = getCachedLegRoute(cacheKey);
  if (cachedLeg) {
    return cachedLeg;
  }
  const existingPromise = inFlightLegRequests.get(cacheKey);
  if (existingPromise) {
    return existingPromise;
  }

  const { apiMode, preferredDriveVisual } = mapPlannedToApiMode(
    toStop.transitFromPrevious?.mode,
    day.effectiveTravelMode
  );

  // Airplane leg -> dashed geodesic arc
  if (apiMode === 'AIRPLANE') {
    const airLeg = buildFallbackLeg(cacheKey, day, fromStop, toStop, 'airplane', true);
    setCachedLegRoute(cacheKey, airLeg);
    return airLeg;
  }

  const runPromise = (async (): Promise<ComputedLegRoute> => {
    const runCompute = async (
      mode: google.maps.TravelModeString
    ): Promise<google.maps.routes.Route | null> => {
      const request: google.maps.routes.ComputeRoutesRequest = {
        origin: { lat: fromStop.place.lat, lng: fromStop.place.lng },
        destination: { lat: toStop.place.lat, lng: toStop.place.lng },
        travelMode: mode,
        language: 'it',
        fields: ['path', 'legs', 'distanceMeters', 'durationMillis'],
        internalUsageAttributionIds: ['gmp_mcp_codeassist_v1_aistudio'],
        ...(mode === 'TRANSIT'
          ? {
              departureTime: computeSafeTransitDepartureDate(
                day.dateIso,
                fromStop.departureTime,
                fromStop.place.lng
              ),
            }
          : {}),
      };
      const { routes } = await routesLib.Route.computeRoutes(request);
      return routes && routes.length > 0 ? routes[0] : null;
    };

    let primaryRoute: google.maps.routes.Route | null = null;
    let effectiveApiMode: google.maps.TravelModeString = apiMode;

    try {
      primaryRoute = await runCompute(apiMode);
    } catch (err) {
      console.warn('Routes API failed for mode', apiMode, err);
    }

    // Graceful fallback if TRANSIT has no schedule in this area or stops are very close
    if (!primaryRoute && apiMode === 'TRANSIT') {
      const estDist = toStop.transitFromPrevious?.distanceMeters || 0;
      const fallbackApiMode: google.maps.TravelModeString =
        estDist > 0 && estDist <= 2800 ? 'WALKING' : 'DRIVING';
      try {
        primaryRoute = await runCompute(fallbackApiMode);
        if (primaryRoute) effectiveApiMode = fallbackApiMode;
      } catch (err) {
        console.warn('Fallback Routes API also failed:', err);
      }
    }

    if (!primaryRoute) {
      const fallbackVisual: RouteVisualMode =
        apiMode === 'WALKING'
          ? 'walk'
          : apiMode === 'DRIVING'
          ? preferredDriveVisual
          : 'metro';
      const fb = buildFallbackLeg(cacheKey, day, fromStop, toStop, fallbackVisual, false);
      setCachedLegRoute(cacheKey, fb);
      return fb;
    }

    const leg = primaryRoute.legs?.[0];
    const rawSteps = leg?.steps || [];
    const segments: RouteVisualSegment[] = [];
    const fallbackOriginPt = { lat: fromStop.place.lat, lng: fromStop.place.lng };
    const fallbackDestPt = { lat: toStop.place.lat, lng: toStop.place.lng };

    // Merge contiguous steps of the same non-transit mode (e.g. multiple WALKING turn-by-turn steps)
    // while keeping EVERY distinct TRANSIT line ride separate with its own color, shortName, and stops!
    for (const step of rawSteps) {
      const stepAny = step as unknown as Record<string, unknown>;
      const td = stepAny.transitDetails as Record<string, unknown> | undefined;
      const stepMode = String(step.travelMode || effectiveApiMode).toUpperCase();
      const isTransitStep = Boolean(td) || stepMode === 'TRANSIT';

      let stepPts = extractPointsFromLatLngList(step.path);

      if (isTransitStep && td) {
        const stopDetails = td.stopDetails as Record<string, unknown> | undefined;
        const depStopObj = (td.departureStop || stopDetails?.departureStop) as
          | Record<string, unknown>
          | undefined;
        const arrStopObj = (td.arrivalStop || stopDetails?.arrivalStop) as
          | Record<string, unknown>
          | undefined;
        const line = td.transitLine as Record<string, unknown> | undefined;
        const vehicle = line?.vehicle as Record<string, unknown> | undefined;

        // Guarantee TRANSIT steps are NEVER dropped even if step.path is omitted by the SDK
        if (stepPts.length < 2) {
          const pStart =
            extractLatLngPoint(depStopObj?.location) ||
            extractLatLngPoint(stepAny.startLocation) ||
            fallbackOriginPt;
          const pEnd =
            extractLatLngPoint(arrStopObj?.location) ||
            extractLatLngPoint(stepAny.endLocation) ||
            fallbackDestPt;
          stepPts = [pStart, pEnd];
        }

        const vehicleType = String(vehicle?.vehicleType || vehicle?.type || '');
        const vehicleInfo = classifyTransitVehicle(vehicleType);
        const badgeLineColor = normalizeHexColor(
          typeof line?.color === 'string' ? line.color : undefined,
          vehicleInfo.defaultColor
        );

        const rawShort =
          (typeof line?.shortName === 'string' && line.shortName.trim()) ||
          (typeof line?.nameShort === 'string' && line.nameShort.trim()) ||
          undefined;
        const rawFullName =
          (typeof line?.name === 'string' && line.name.trim()) || undefined;
        const depName =
          (typeof depStopObj?.name === 'string' && depStopObj.name.trim()) || undefined;
        const arrName =
          (typeof arrStopObj?.name === 'string' && arrStopObj.name.trim()) || undefined;
        const rawStopCount = typeof td.stopCount === 'number' && td.stopCount > 0 ? td.stopCount : undefined;

        const stepDist = step.distanceMeters || 0;
        const stepMins = Math.max(1, Math.round((step.staticDurationMillis || 0) / 60000));

        segments.push({
          id: `${cacheKey}-seg-${segments.length}`,
          dayNumber: day.dayNumber,
          fromTitle: fromStop.place.title,
          toTitle: toStop.place.title,
          path: stepPts,
          midpoint: getPathMidpoint(stepPts),
          visualMode: vehicleInfo.visualMode,
          isDashed: false,
          isGeodesic: false,
          color: ROUTE_LEGEND_COLORS[vehicleInfo.visualMode],
          badgeLineColor,
          lineShortName: rawShort,
          lineName: rawFullName,
          departureStop: depName,
          arrivalStop: arrName,
          stopCount: rawStopCount,
          distanceMeters: stepDist,
          durationMinutes: stepMins,
        });
      } else {
        if (stepPts.length < 2) continue;

        const stepDist = step.distanceMeters || 0;
        const stepMins = Math.max(1, Math.round((step.staticDurationMillis || 0) / 60000));
        const visualMode: RouteVisualMode =
          stepMode === 'WALKING' || stepMode === 'WALK' ? 'walk' : preferredDriveVisual;
        const isDashed = visualMode === 'walk';
        const color = ROUTE_LEGEND_COLORS[visualMode];

        const prevSeg = segments[segments.length - 1];
        if (prevSeg && prevSeg.visualMode === visualMode && !prevSeg.lineShortName) {
          // Merge contiguous walking or driving steps into one smooth visual segment
          const mergedPath = [...prevSeg.path, ...stepPts.slice(1)];
          prevSeg.path = mergedPath;
          prevSeg.midpoint = getPathMidpoint(mergedPath);
          prevSeg.distanceMeters += stepDist;
          prevSeg.durationMinutes += stepMins;
        } else {
          segments.push({
            id: `${cacheKey}-seg-${segments.length}`,
            dayNumber: day.dayNumber,
            fromTitle: fromStop.place.title,
            toTitle: toStop.place.title,
            path: stepPts,
            midpoint: getPathMidpoint(stepPts),
            visualMode,
            isDashed,
            isGeodesic: false,
            color,
            distanceMeters: stepDist,
            durationMinutes: stepMins,
          });
        }
      }
    }

    // If steps were empty (rare), fall back to overall route.path
    if (segments.length === 0) {
      const overallPts = extractPointsFromLatLngList(primaryRoute.path || leg?.path);
      if (overallPts.length >= 2) {
        const visualMode: RouteVisualMode =
          effectiveApiMode === 'WALKING'
            ? 'walk'
            : effectiveApiMode === 'DRIVING'
            ? preferredDriveVisual
            : 'metro';
        const dist = primaryRoute.distanceMeters || leg?.distanceMeters || 0;
        const mins = Math.max(
          1,
          Math.round((primaryRoute.durationMillis || leg?.durationMillis || 0) / 60000)
        );
        segments.push({
          id: `${cacheKey}-seg-0`,
          dayNumber: day.dayNumber,
          fromTitle: fromStop.place.title,
          toTitle: toStop.place.title,
          path: overallPts,
          midpoint: getPathMidpoint(overallPts),
          visualMode,
          isDashed: visualMode === 'walk',
          isGeodesic: false,
          color: ROUTE_LEGEND_COLORS[visualMode],
          distanceMeters: dist,
          durationMinutes: mins,
        });
      }
    }

    const totalDist =
      primaryRoute.distanceMeters ||
      leg?.distanceMeters ||
      segments.reduce((s, seg) => s + seg.distanceMeters, 0);
    const totalMins = Math.max(
      1,
      Math.round((primaryRoute.durationMillis || leg?.durationMillis || 0) / 60000) ||
        segments.reduce((s, seg) => s + seg.durationMinutes, 0)
    );

    const computed: ComputedLegRoute = {
      cacheKey,
      dayNumber: day.dayNumber,
      fromStopIndex: fromStop.stopIndex,
      toStopIndex: toStop.stopIndex,
      distanceMeters: totalDist,
      durationMinutes: totalMins,
      segments,
      hasWalking: segments.some((s) => s.visualMode === 'walk'),
      usedFallback: false,
    };

    setCachedLegRoute(cacheKey, computed);
    return computed;
  })();

  inFlightLegRequests.set(cacheKey, runPromise);
  try {
    return await runPromise;
  } finally {
    inFlightLegRequests.delete(cacheKey);
  }
}
