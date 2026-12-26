export type TransitousVisualMode = 'walk' | 'metro' | 'bus' | 'tram' | 'train';

export interface LatLngLiteral {
  lat: number;
  lng: number;
}

export interface ParsedTransitousSegment {
  visualMode: TransitousVisualMode;
  vehicleType: string;
  vehicleName?: string;
  lineShortName?: string;
  lineName?: string;
  badgeLineColor?: string;
  badgeTextColor?: string;
  departureStop?: string;
  arrivalStop?: string;
  stopCount?: number;
  distanceMeters: number;
  durationMinutes: number;
  path: LatLngLiteral[];
}

export interface ParsedTransitousRoute {
  distanceMeters: number;
  durationMinutes: number;
  segments: ParsedTransitousSegment[];
  hasTransitLeg: boolean;
}

/**
 * Decodes a Google-style encoded polyline string at arbitrary coordinate precision
 * (MOTIS v1 uses precision=7, MOTIS v5 uses precision=6, Google uses precision=5).
 */
export function decodeEncodedPolyline(
  encoded: string,
  precision: number = 7
): LatLngLiteral[] {
  if (!encoded || typeof encoded !== 'string') return [];
  const factor = Math.pow(10, Number.isFinite(precision) && precision >= 4 && precision <= 8 ? precision : 7);
  const points: LatLngLiteral[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte = 0;
    do {
      if (index >= encoded.length) return points;
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    const deltaLat = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lat += deltaLat;

    shift = 0;
    result = 0;
    do {
      if (index >= encoded.length) return points;
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    const deltaLng = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lng += deltaLng;

    const decodedLat = lat / factor;
    const decodedLng = lng / factor;
    if (
      Number.isFinite(decodedLat) &&
      Number.isFinite(decodedLng) &&
      Math.abs(decodedLat) <= 90 &&
      Math.abs(decodedLng) <= 180
    ) {
      points.push({ lat: decodedLat, lng: decodedLng });
    }
  }

  return points;
}

function haversineMeters(a: LatLngLiteral, b: LatLngLiteral): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function computePolylineDistanceMeters(path: LatLngLiteral[]): number {
  if (path.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    total += haversineMeters(path[i - 1], path[i]);
  }
  return Math.round(total);
}

export function normalizeHexWithHash(raw?: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(cleaned) || /^[0-9a-fA-F]{3}$/.test(cleaned)) {
    return `#${cleaned}`;
  }
  return undefined;
}

export function mapTransitousMode(rawMode?: unknown): {
  visualMode: TransitousVisualMode;
  vehicleType: string;
} {
  const m = String(rawMode || '').toUpperCase().trim();
  if (m === 'WALK' || m === 'FOOT' || m === 'BIKE' || m === 'BICYCLE') {
    return { visualMode: 'walk', vehicleType: 'WALK' };
  }
  if (m === 'BUS' || m === 'COACH' || m === 'TROLLEYBUS' || m === 'FLEX' || m === 'ODM') {
    return { visualMode: 'bus', vehicleType: 'BUS' };
  }
  if (
    m === 'TRAM' ||
    m === 'CABLE_CAR' ||
    m === 'FUNICULAR' ||
    m === 'AERIAL_LIFT' ||
    m === 'GONDOLA'
  ) {
    return { visualMode: 'tram', vehicleType: m === 'FUNICULAR' ? 'FUNICULAR' : 'TRAM' };
  }
  if (m === 'FERRY') {
    return { visualMode: 'train', vehicleType: 'FERRY' };
  }
  if (
    m === 'RAIL' ||
    m === 'REGIONAL_RAIL' ||
    m === 'REGIONAL_FAST_RAIL' ||
    m === 'SUBURBAN' ||
    m === 'LONG_DISTANCE' ||
    m === 'HIGHSPEED_RAIL' ||
    m === 'NIGHT_RAIL' ||
    m === 'METRO_RAIL'
  ) {
    return {
      visualMode: 'train',
      vehicleType: m === 'SUBURBAN' ? 'COMMUTER_TRAIN' : 'HEAVY_RAIL',
    };
  }
  // SUBWAY, METRO, LIGHT_RAIL, etc.
  return { visualMode: 'metro', vehicleType: 'SUBWAY' };
}

function cleanStopName(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const upper = trimmed.toUpperCase();
  if (upper === 'START' || upper === 'END' || upper === 'ORIGIN' || upper === 'DESTINATION') {
    return undefined;
  }
  return trimmed;
}

function extractPoint(obj: unknown): LatLngLiteral | null {
  if (!obj || typeof obj !== 'object') return null;
  const rec = obj as Record<string, unknown>;
  const lat = typeof rec.lat === 'number' ? rec.lat : NaN;
  const lng =
    typeof rec.lon === 'number'
      ? rec.lon
      : typeof rec.lng === 'number'
      ? rec.lng
      : NaN;
  if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
    return { lat, lng };
  }
  return null;
}

function decodeLegPathWithBoundsCheck(
  leg: Record<string, unknown>,
  fallbackStart: LatLngLiteral,
  fallbackEnd: LatLngLiteral
): LatLngLiteral[] {
  const geom = leg.legGeometry as Record<string, unknown> | undefined;
  const encoded = typeof geom?.points === 'string' ? geom.points : '';
  const declaredPrecision =
    typeof geom?.precision === 'number' && Number.isFinite(geom.precision)
      ? geom.precision
      : undefined;

  if (encoded) {
    const candidates = declaredPrecision ? [declaredPrecision] : [7, 6, 5];
    for (const prec of candidates) {
      const decoded = decodeEncodedPolyline(encoded, prec);
      if (decoded.length >= 2) {
        // Sanity check: first decoded point should be within ~50km of leg start
        const firstDist = haversineMeters(decoded[0], fallbackStart);
        if (firstDist < 50_000) {
          return decoded;
        }
      }
    }
  }

  return [fallbackStart, fallbackEnd];
}

function parseSingleItinerary(
  itinerary: Record<string, unknown>,
  origin: LatLngLiteral,
  destination: LatLngLiteral
): ParsedTransitousRoute | null {
  const rawLegs = Array.isArray(itinerary.legs) ? itinerary.legs : [];
  if (rawLegs.length === 0) return null;

  const segments: ParsedTransitousSegment[] = [];

  for (const rawLeg of rawLegs) {
    if (!rawLeg || typeof rawLeg !== 'object') continue;
    const leg = rawLeg as Record<string, unknown>;
    const { visualMode, vehicleType } = mapTransitousMode(leg.mode);
    const fromPt = extractPoint(leg.from) || origin;
    const toPt = extractPoint(leg.to) || destination;
    const path = decodeLegPathWithBoundsCheck(leg, fromPt, toPt);

    const rawDurationSec = typeof leg.duration === 'number' && Number.isFinite(leg.duration) ? leg.duration : 0;
    const durationMinutes = Math.max(1, Math.round(rawDurationSec / 60));

    const rawDistance = typeof leg.distance === 'number' && Number.isFinite(leg.distance) && leg.distance > 0
      ? Math.round(leg.distance)
      : computePolylineDistanceMeters(path);

    if (visualMode === 'walk') {
      // Skip tiny 0-meter indoor transfer stubs under 15m and 30s
      if (rawDistance < 15 && rawDurationSec < 30 && rawLegs.length > 1) {
        continue;
      }
      const prev = segments[segments.length - 1];
      if (prev && prev.visualMode === 'walk') {
        prev.path = [...prev.path, ...path.slice(1)];
        prev.distanceMeters += rawDistance;
        prev.durationMinutes += durationMinutes;
      } else {
        segments.push({
          visualMode: 'walk',
          vehicleType: 'WALK',
          distanceMeters: rawDistance,
          durationMinutes,
          path,
        });
      }
      continue;
    }

    const routeShortName =
      (typeof leg.routeShortName === 'string' && leg.routeShortName.trim()) ||
      (typeof leg.displayName === 'string' && leg.displayName.trim()) ||
      undefined;
    const routeLongName =
      (typeof leg.routeLongName === 'string' && leg.routeLongName.trim()) ||
      (typeof leg.headsign === 'string' && leg.headsign.trim()) ||
      undefined;
    const agencyName =
      typeof leg.agencyName === 'string' && leg.agencyName.trim()
        ? leg.agencyName.trim()
        : undefined;
    const modeRawStr = typeof leg.mode === 'string' ? leg.mode.trim() : undefined;
    const vehicleName =
      routeShortName && /\bRER\b/i.test(`${routeShortName} ${routeLongName || ''}`)
        ? 'RER'
        : agencyName && /\bRER\b/i.test(agencyName)
        ? 'RER'
        : modeRawStr;

    const depStop = cleanStopName((leg.from as Record<string, unknown> | undefined)?.name);
    const arrStop = cleanStopName((leg.to as Record<string, unknown> | undefined)?.name);
    const intermediateStops = Array.isArray(leg.intermediateStops)
      ? leg.intermediateStops.length
      : undefined;
    const stopCount =
      typeof intermediateStops === 'number' ? intermediateStops + 1 : undefined;

    const badgeLineColor = normalizeHexWithHash(leg.routeColor);
    const badgeTextColor = normalizeHexWithHash(leg.routeTextColor);

    segments.push({
      visualMode,
      vehicleType,
      vehicleName,
      lineShortName: routeShortName,
      lineName: routeLongName,
      badgeLineColor,
      badgeTextColor,
      departureStop: depStop,
      arrivalStop: arrStop,
      stopCount,
      distanceMeters: rawDistance,
      durationMinutes,
      path,
    });
  }

  if (segments.length === 0) return null;

  const totalDistanceMeters = segments.reduce((sum, s) => sum + s.distanceMeters, 0);
  const itineraryDurationSec =
    typeof itinerary.duration === 'number' && Number.isFinite(itinerary.duration)
      ? itinerary.duration
      : 0;
  const totalDurationMinutes =
    itineraryDurationSec > 0
      ? Math.max(1, Math.round(itineraryDurationSec / 60))
      : segments.reduce((sum, s) => sum + s.durationMinutes, 0);

  return {
    distanceMeters: totalDistanceMeters,
    durationMinutes: totalDurationMinutes,
    segments,
    hasTransitLeg: segments.some((s) => s.visualMode !== 'walk'),
  };
}

/**
 * Parses a Transitous / MOTIS `/api/v1/plan` response into normalized route segments.
 * When `preferTransit` is true, picks the fastest itinerary containing at least one transit leg;
 * when false (walking mode), prefers the direct walking path.
 */
export function parseTransitousPlanResponse(
  rawData: unknown,
  origin: LatLngLiteral,
  destination: LatLngLiteral,
  preferTransit: boolean = true
): ParsedTransitousRoute | null {
  if (!rawData || typeof rawData !== 'object') return null;
  const data = rawData as Record<string, unknown>;

  const rawItineraries = Array.isArray(data.itineraries) ? data.itineraries : [];
  const rawDirect = Array.isArray(data.direct) ? data.direct : [];

  const parsedItins = rawItineraries
    .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
    .map((it) => parseSingleItinerary(it, origin, destination))
    .filter((r): r is ParsedTransitousRoute => r !== null);

  const parsedDirect = rawDirect
    .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
    .map((it) => parseSingleItinerary(it, origin, destination))
    .filter((r): r is ParsedTransitousRoute => r !== null);

  if (!preferTransit) {
    const walkOnly = [...parsedDirect, ...parsedItins].find((r) => !r.hasTransitLeg);
    return walkOnly || parsedDirect[0] || parsedItins[0] || null;
  }

  const transitItins = parsedItins.filter((r) => r.hasTransitLeg);
  if (transitItins.length > 0) {
    // Prefer fastest itinerary that includes a real line code
    transitItins.sort((a, b) => {
      const aHasLine = a.segments.some((s) => s.visualMode !== 'walk' && Boolean(s.lineShortName));
      const bHasLine = b.segments.some((s) => s.visualMode !== 'walk' && Boolean(s.lineShortName));
      if (aHasLine !== bHasLine) return aHasLine ? -1 : 1;
      return a.durationMinutes - b.durationMinutes;
    });
    return transitItins[0];
  }

  return parsedItins[0] || parsedDirect[0] || null;
}
