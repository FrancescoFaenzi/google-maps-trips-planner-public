import { DayItinerary, ItineraryStop, SpecificTransitMode, TravelMode } from '../types/trip';
import { getWeekdayFromIso } from './openingHours';
import { formatMinutesClock, parseHHMMToMinutes } from './timeUtils';
import type { ParsedTransitousRoute } from '../shared/transitousParser';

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
  bus: '#EA580C',
  tram: '#0D9488',
  train: '#7C3AED',
  taxi: '#D97706',
  car: '#334155',
  airplane: '#0284C7',
};

/**
 * Single-letter map badge code per transport mode (icon-free on Map for zero clutter).
 * Walk returns null because walking badges keep the green footprints icon.
 */
export function getMapCompactModeLetter(mode: RouteVisualMode): string | null {
  switch (mode) {
    case 'metro':
      return 'M';
    case 'bus':
      return 'B';
    case 'train':
    case 'tram':
      return 'T';
    case 'taxi':
      return 'X';
    case 'car':
      return 'A';
    case 'airplane':
      return 'V';
    case 'walk':
      return null;
  }
}

/**
 * Maps a planned itinerary transport mode to our visual mode taxonomy.
 */
export function plannedModeToVisualMode(
  plannedMode?: SpecificTransitMode | string,
  dayTravelMode?: TravelMode
): RouteVisualMode {
  switch (plannedMode) {
    case 'WALK':
      return 'walk';
    case 'METRO':
    case 'TRANSIT':
      return 'metro';
    case 'BUS':
      return 'bus';
    case 'TRAM':
      return 'tram';
    case 'TRAIN':
      return 'train';
    case 'TAXI':
      return 'taxi';
    case 'RENT_CAR':
    case 'PRIVATE_CAR':
    case 'DRIVE':
      return 'car';
    case 'AIRPLANE':
      return 'airplane';
    default:
      if (dayTravelMode === 'WALK') return 'walk';
      if (dayTravelMode === 'DRIVE') return 'car';
      if (dayTravelMode === 'TRANSIT') return 'metro';
      return 'walk';
  }
}

/**
 * Returns a localized, human-readable transport mode label for Itinerary rows and Map tooltips.
 */
export function getVisualModeLabel(mode: RouteVisualMode, lang: 'it' | 'en' = 'it'): string {
  switch (mode) {
    case 'walk':
      return lang === 'en' ? 'Walk' : 'A piedi';
    case 'metro':
      return 'METRO';
    case 'bus':
      return 'BUS';
    case 'tram':
      return 'TRAM';
    case 'train':
      return lang === 'en' ? 'TRAIN' : 'TRENO';
    case 'taxi':
      return 'TAXI';
    case 'car':
      return lang === 'en' ? 'CAR' : 'AUTO';
    case 'airplane':
      return lang === 'en' ? 'FLIGHT' : 'VOLO';
  }
}

export type RouteFallbackReason = 'quota' | 'billing' | 'no_route' | 'error';

export function getFallbackReasonLabel(
  reason: RouteFallbackReason | undefined,
  lang: 'it' | 'en' = 'it'
): string {
  switch (reason) {
    case 'quota':
      return lang === 'en' ? 'Google Routes quota reached' : 'Quota Google Routes esaurita';
    case 'billing':
      return lang === 'en' ? 'Google Routes API unauthorized' : 'Google Routes non autorizzata';
    case 'no_route':
      return lang === 'en' ? 'No line found · estimated' : 'Nessuna linea trovata · stimato';
    default:
      return lang === 'en' ? 'Estimated route' : 'Percorso stimato';
  }
}

export function classifyRouteError(err: unknown): RouteFallbackReason {
  const raw =
    err instanceof Error
      ? `${err.name} ${err.message}`
      : typeof err === 'object' && err !== null
      ? JSON.stringify(err)
      : String(err ?? '');
  if (/RESOURCE_EXHAUSTED|OVER_QUERY_LIMIT|QUOTA|429/i.test(raw)) {
    return 'quota';
  }
  if (/BILLING|PERMISSION_DENIED|REQUEST_DENIED|API_KEY|UNAUTHORIZED|403/i.test(raw)) {
    return 'billing';
  }
  return 'error';
}

const GENERIC_TRANSIT_WORDS = new Set([
  'LINE',
  'LINEA',
  'LIGNE',
  'METRO',
  'MÉTRO',
  'SUBWAY',
  'UNDERGROUND',
  'TUBE',
  'BUS',
  'AUTOBUS',
  'TRAM',
  'TRAMWAY',
  'TRAIN',
  'TRENO',
  'RAIL',
  'RER',
  'TER',
  'TGV',
  'TRANSIT',
  'SHUTTLE',
  'NAVETTA',
  'FERRY',
  'TRAGHETTO',
]);

/**
 * Extracts a compact line identifier (e.g. "4", "C", "96", "M2", "T3a", "Jubilee") from `lineShortName`,
 * falling back to intelligent parsing of `lineName` and `tripShortText` when Google omits `shortName`.
 */
export function resolveCompactLineCode(
  lineShortName?: string | null,
  lineName?: string | null,
  displayLabel?: string | null,
  tripShortText?: string | null
): string | undefined {
  const shortClean = typeof lineShortName === 'string' ? lineShortName.trim() : '';
  if (shortClean) return shortClean;

  const normalizedDisplay = (displayLabel || '').trim().toUpperCase();
  const fullClean = typeof lineName === 'string' ? lineName.trim() : '';

  if (fullClean) {
    // 1. Look for explicit mode/line keyword followed by an alphanumeric code anywhere in the name
    // e.g. "Paris Metro Line 4" -> "4", "RER Line C" -> "C", "Ligne 14" -> "14", "Tram T3a" -> "T3a"
    const keywordCodeRe =
      /(?:l[iì]nea|ligne|line|m[eé]tro|subway|bus|autobus|tramway|tram|rer|train|treno|s-?bahn|u-?bahn|transilien|ter)\s*[:\-–]?\s*([A-Za-z]?\d{1,4}[A-Za-z]{0,3}|[A-Za-z]{1,2}\d{0,3})(?:\b|\s|$|[-–/(])/gi;
    let kwMatch: RegExpExecArray | null;
    while ((kwMatch = keywordCodeRe.exec(fullClean)) !== null) {
      const candidate = kwMatch[1]?.trim();
      if (
        candidate &&
        candidate.length <= 8 &&
        !GENERIC_TRANSIT_WORDS.has(candidate.toUpperCase()) &&
        candidate.toUpperCase() !== normalizedDisplay
      ) {
        return candidate;
      }
    }

    // 2. Strip repeated leading agency/mode prefixes: "Ligne 4", "Métro 14", "RER C", "Bus 96", "Jubilee Line"
    let stripped = fullClean
      .replace(
        /^(?:(?:l[iì]nea|ligne|line|m[eé]tro|subway|bus|autobus|tramway|tram|rer|train|treno|s-?bahn|u-?bahn|transilien|ter)\s*[:\-–]?\s*)+/i,
        ''
      )
      .replace(/\s+(?:l[iì]nea|ligne|line)$/i, '')
      .trim();

    if (stripped) {
      const tokenMatch =
        /^([A-Za-z]?\d{1,4}[A-Za-z]{0,3}|[A-Za-z]{1,2}\d{0,3})(?:\b|\s|$|[-–/(])/.exec(stripped);
      if (tokenMatch && tokenMatch[1]) {
        const candidate = tokenMatch[1].trim();
        if (
          candidate.length <= 8 &&
          !GENERIC_TRANSIT_WORDS.has(candidate.toUpperCase()) &&
          candidate.toUpperCase() !== normalizedDisplay
        ) {
          return candidate;
        }
      }
      // Named urban lines like "Jubilee", "Piccadilly", "Circle", "Yamanote"
      if (
        stripped.length <= 14 &&
        !/[<>()\/]/.test(stripped) &&
        !GENERIC_TRANSIT_WORDS.has(stripped.toUpperCase()) &&
        stripped.toUpperCase() !== normalizedDisplay
      ) {
        return stripped;
      }
    }

    if (
      fullClean.length <= 10 &&
      !GENERIC_TRANSIT_WORDS.has(fullClean.toUpperCase()) &&
      fullClean.toUpperCase() !== normalizedDisplay
    ) {
      return fullClean;
    }
  }

  const tripClean = typeof tripShortText === 'string' ? tripShortText.trim() : '';
  if (
    tripClean &&
    tripClean.length <= 10 &&
    !GENERIC_TRANSIT_WORDS.has(tripClean.toUpperCase()) &&
    tripClean.toUpperCase() !== normalizedDisplay
  ) {
    return tripClean;
  }

  return undefined;
}

export interface RouteVisualSegment {
  id: string;
  legCacheKey?: string;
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
  badgeTextColor?: string;
  vehicleType?: string;
  vehicleName?: string;
  lineShortName?: string;
  lineName?: string;
  tripShortText?: string;
  departureStop?: string;
  arrivalStop?: string;
  departureTime?: string;
  arrivalTime?: string;
  stopCount?: number;
  distanceMeters: number;
  durationMinutes: number;
  isFallback?: boolean;
  fallbackReason?: RouteFallbackReason;
  routeSource?: 'routes' | 'transitous' | 'estimated';
}

/**
 * Attaches/re-anchors segment departure and arrival HH:MM clocks from the leg's
 * planned departure time and each segment's duration so both Itinerary steps and Map tooltips
 * always show consistent sequential start/end times even after manual timeline edits.
 */
export function attachSegmentScheduleTimes(
  segments: RouteVisualSegment[],
  legDepartureHHMM?: string,
  legArrivalHHMM?: string
): RouteVisualSegment[] {
  if (segments.length === 0) return segments;
  const startTotal = parseHHMMToMinutes(legDepartureHHMM, 9 * 60);
  const targetArrival = legArrivalHHMM ? parseHHMMToMinutes(legArrivalHHMM, startTotal) : null;
  let cursor = startTotal;

  return segments.map((seg, idx) => {
    const segStartMins = cursor;
    const startClock = formatMinutesClock(segStartMins);
    const dur = Math.max(1, seg.durationMinutes || 1);
    cursor += dur;
    const isLast = idx === segments.length - 1;

    let endClock = formatMinutesClock(cursor);
    if (isLast && legArrivalHHMM && targetArrival !== null && targetArrival >= segStartMins) {
      // Keep the final step aligned with the stop's live arrival clock when difference is minor or single-step
      if (segments.length === 1 || Math.abs(targetArrival - cursor) <= 4) {
        endClock = legArrivalHHMM;
      }
    }

    return {
      ...seg,
      color: ROUTE_LEGEND_COLORS[seg.visualMode] || seg.color,
      departureTime: startClock,
      arrivalTime: endClock,
    };
  });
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
  routeSource?: 'routes' | 'transitous' | 'estimated';
  fallbackReason?: RouteFallbackReason;
}

// Strictly in-memory bounded LRU session cache (compliant with Google Maps Platform ToS: no permanent storage of Routes geometry)
export const MAX_SESSION_LEG_CACHE = 500;
const sessionLegCache = new Map<string, ComputedLegRoute>();
const inFlightLegRequests = new Map<string, Promise<ComputedLegRoute>>();

export function getCachedLegRoute(key: string): ComputedLegRoute | undefined {
  const existing = sessionLegCache.get(key);
  if (!existing) return undefined;
  // Never serve stale failed fallbacks from cache
  if (existing.usedFallback) {
    sessionLegCache.delete(key);
    return undefined;
  }
  // Touch entry for LRU freshness
  sessionLegCache.delete(key);
  sessionLegCache.set(key, existing);
  return existing;
}

export function setCachedLegRoute(key: string, value: ComputedLegRoute): void {
  // CRITICAL: Never cache failed straight-line fallback legs so transient errors can always recover
  if (value.usedFallback) {
    sessionLegCache.delete(key);
    return;
  }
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

export function deleteCachedLegRoute(key: string): void {
  sessionLegCache.delete(key);
}

export function clearSessionLegCache(): void {
  sessionLegCache.clear();
  routesApiCircuitBreaker = null;
  loggedRouteErrorReasons.clear();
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
  if (
    plannedMode === 'METRO' ||
    plannedMode === 'TRAIN' ||
    plannedMode === 'TRANSIT' ||
    plannedMode === 'BUS' ||
    plannedMode === 'TRAM'
  ) {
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
  // Most transit agencies publish GTFS timetables 14-30 days ahead; capping at 14 days
  // maps far-future trips onto the exact same weekday within the next 7 days so real lines resolve.
  const maxTs = now.getTime() + 14 * 24 * 60 * 60 * 1000;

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
  const deltaDays = (targetWeekday - destNow.getUTCDay() + 7) % 7;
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

/**
 * Language-independent session cache key for a route leg: transit line codes, stop names,
 * geometry, distance, and duration are shared across IT/EN switches to halve Routes API quota usage.
 */
export function buildLegCacheKey(
  fromStop: ItineraryStop,
  toStop: ItineraryStop,
  day: DayItinerary,
  _lang?: 'it' | 'en'
): string {
  const { apiMode, preferredDriveVisual } = mapPlannedToApiMode(
    toStop.transitFromPrevious?.mode,
    day.effectiveTravelMode
  );
  const weekday = typeof day.weekday === 'number' ? day.weekday : getWeekdayFromIso(day.dateIso);
  const hourBucket = (fromStop.departureTime || '10:00').split(':')[0] || '10';
  return [
    'v5',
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

function parseHexToRgb(hex?: string | null): [number, number, number] | null {
  if (!hex || typeof hex !== 'string') return null;
  const cleaned = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    return [
      parseInt(cleaned[0] + cleaned[0], 16),
      parseInt(cleaned[1] + cleaned[1], 16),
      parseInt(cleaned[2] + cleaned[2], 16),
    ];
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return [
      parseInt(cleaned.slice(0, 2), 16),
      parseInt(cleaned.slice(2, 4), 16),
      parseInt(cleaned.slice(4, 6), 16),
    ];
  }
  return null;
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const toLinear = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function contrastRatio(lumA: number, lumB: number): number {
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Returns a WCAG AA compliant foreground text color (#0F172A or #FFFFFF, or `preferredHex`
 * when it already satisfies >= 4.5:1 contrast) for any transit line badge background hex.
 */
export function computeReadableTextColor(
  bgHex?: string | null,
  preferredHex?: string | null
): string {
  const bgRgb = parseHexToRgb(bgHex);
  if (!bgRgb) return '#FFFFFF';
  const bgLum = relativeLuminance(bgRgb);

  const prefRgb = parseHexToRgb(preferredHex);
  if (prefRgb) {
    const prefLum = relativeLuminance(prefRgb);
    if (contrastRatio(bgLum, prefLum) >= 4.5) {
      const cleaned = preferredHex!.trim();
      return cleaned.startsWith('#') ? cleaned : `#${cleaned}`;
    }
  }

  const darkLum = relativeLuminance([15, 23, 42]); // #0F172A
  const whiteLum = 1; // #FFFFFF
  return contrastRatio(bgLum, darkLum) >= contrastRatio(bgLum, whiteLum)
    ? '#0F172A'
    : '#FFFFFF';
}

export interface TransitVehicleLabelInfo {
  displayLabel: string;
  compactCode: string;
}

/**
 * Resolves an explicit, concise transit vehicle label (e.g. METRO, RER, BUS, TRAM, TRENO/TRAIN,
 * S-BAHN, FERRY) from Google Routes/Directions vehicle/line metadata so users never have to hover a badge
 * to know which transport system a line belongs to.
 */
export function resolveTransitVehicleLabels(input: {
  vehicleType?: string | null;
  vehicleName?: string | null;
  lineName?: string | null;
  lineShortName?: string | null;
  visualMode?: RouteVisualMode;
  lang?: 'it' | 'en';
}): TransitVehicleLabelInfo {
  const lang = input.lang || 'it';
  const vt = (input.vehicleType || '').toUpperCase();
  const combinedText = [input.vehicleName, input.lineName, input.lineShortName]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .join(' ');
  const upperText = combinedText.toUpperCase();

  // Well-known distinct urban/regional transit network labels
  if (/\bRER\b/.test(upperText)) return { displayLabel: 'RER', compactCode: 'RER' };
  if (/\bS-?BAHN\b/.test(upperText)) return { displayLabel: 'S-BAHN', compactCode: 'S' };
  if (/\bU-?BAHN\b/.test(upperText)) return { displayLabel: 'U-BAHN', compactCode: 'U' };
  if (/\bTRANSILIEN\b/.test(upperText)) return { displayLabel: 'TRANSILIEN', compactCode: 'TR' };
  if (/\bOVERGROUND\b/.test(upperText)) return { displayLabel: 'OVERGROUND', compactCode: 'OG' };
  if (/\bDLR\b/.test(upperText)) return { displayLabel: 'DLR', compactCode: 'DLR' };
  if (/\bTGV\b/.test(upperText)) return { displayLabel: 'TGV', compactCode: 'TGV' };
  if (/\bTER\b/.test(upperText)) return { displayLabel: 'TER', compactCode: 'TER' };
  if (/\bBART\b/.test(upperText)) return { displayLabel: 'BART', compactCode: 'BART' };
  if (/\bVAPORETTO\b/.test(upperText)) return { displayLabel: 'VAPORETTO', compactCode: 'VAP' };

  if (
    vt === 'FERRY' ||
    /\b(FERRY|TRAGHETTO|BATOBUS|WATER\s*TAXI|BOAT)\b/.test(upperText)
  ) {
    return {
      displayLabel: lang === 'en' ? 'FERRY' : 'TRAGHETTO',
      compactCode: lang === 'en' ? 'FERRY' : 'TRAG',
    };
  }

  if (vt === 'FUNICULAR' || vt === 'CABLE_CAR' || vt === 'GONDOLA_LIFT') {
    return {
      displayLabel: lang === 'en' ? 'CABLE' : 'FUNICOLARE',
      compactCode: 'FUN',
    };
  }

  if (
    vt === 'TRAM' ||
    input.visualMode === 'tram' ||
    /\b(TRAM|TRAMWAY|STREETCAR)\b/.test(upperText)
  ) {
    return { displayLabel: 'TRAM', compactCode: 'T' };
  }

  if (
    vt === 'BUS' ||
    vt === 'INTERCITY_BUS' ||
    vt === 'TROLLEYBUS' ||
    vt === 'SHARE_TAXI' ||
    input.visualMode === 'bus' ||
    /\b(BUS|AUTOBUS|SHUTTLE|NAVETTA)\b/.test(upperText)
  ) {
    return { displayLabel: 'BUS', compactCode: 'BUS' };
  }

  if (
    vt === 'SUBWAY' ||
    vt === 'METRO_RAIL' ||
    /\b(M[EÉ]TRO|SUBWAY|UNDERGROUND|TUBE)\b/.test(upperText)
  ) {
    return { displayLabel: 'METRO', compactCode: 'M' };
  }

  if (
    vt === 'HEAVY_RAIL' ||
    vt === 'COMMUTER_TRAIN' ||
    vt === 'HIGH_SPEED_TRAIN' ||
    vt === 'LONG_DISTANCE_TRAIN' ||
    vt === 'RAIL' ||
    vt === 'MONORAIL' ||
    input.visualMode === 'train' ||
    /\b(TRAIN|TRENO|RAIL|REGIONAL|SUBURBAN|COMMUTER)\b/.test(upperText)
  ) {
    return {
      displayLabel: lang === 'en' ? 'TRAIN' : 'TRENO',
      compactCode: 'TR',
    };
  }

  return { displayLabel: 'METRO', compactCode: 'M' };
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
  isGeodesic: boolean,
  fallbackReason?: RouteFallbackReason
): ComputedLegRoute {
  const path = [
    { lat: fromStop.place.lat, lng: fromStop.place.lng },
    { lat: toStop.place.lat, lng: toStop.place.lng },
  ];
  const color = ROUTE_LEGEND_COLORS[visualMode];
  const dist = toStop.transitFromPrevious?.distanceMeters || 0;
  const mins = toStop.transitFromPrevious?.durationMinutes || 5;
  const isEstimated = visualMode !== 'airplane';
  return {
    cacheKey,
    dayNumber: day.dayNumber,
    fromStopIndex: fromStop.stopIndex,
    toStopIndex: toStop.stopIndex,
    distanceMeters: dist,
    durationMinutes: mins,
    hasWalking: visualMode === 'walk',
    usedFallback: isEstimated,
    routeSource: isEstimated ? 'estimated' : 'routes',
    fallbackReason: isEstimated ? fallbackReason || 'error' : undefined,
    segments: [
      {
        id: `${cacheKey}-seg-0`,
        legCacheKey: cacheKey,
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
        departureTime: fromStop.departureTime,
        arrivalTime: toStop.arrivalTime,
        isFallback: isEstimated,
        fallbackReason: isEstimated ? fallbackReason || 'error' : undefined,
        routeSource: isEstimated ? 'estimated' : 'routes',
      },
    ],
  };
}

/**
 * Queries the backend Transitous (MOTIS open-data GTFS/OSM) proxy for real transit line numbers,
 * boarding/alighting stops, and street-level walking paths when conserving Google Routes quota
 * or when Google Routes is unavailable / quota-exhausted.
 */
async function fetchTransitousLegRoute(
  cacheKey: string,
  day: DayItinerary,
  fromStop: ItineraryStop,
  toStop: ItineraryStop,
  mode: 'TRANSIT' | 'WALKING'
): Promise<ComputedLegRoute | null> {
  if (typeof fetch !== 'function') return null;

  try {
    const departureIso =
      mode === 'TRANSIT'
        ? computeSafeTransitDepartureDate(
            day.dateIso,
            fromStop.departureTime,
            fromStop.place.lng
          ).toISOString()
        : undefined;

    const resp = await fetch('/api/transit-route', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        origin: { lat: fromStop.place.lat, lng: fromStop.place.lng },
        destination: { lat: toStop.place.lat, lng: toStop.place.lng },
        mode,
        departureIso,
      }),
    });
    if (!resp.ok) return null;

    const payload = (await resp.json()) as {
      ok?: boolean;
      route?: ParsedTransitousRoute;
    };
    if (!payload?.ok || !payload.route || !Array.isArray(payload.route.segments) || payload.route.segments.length === 0) {
      return null;
    }

    const parsed = payload.route;
    const segments: RouteVisualSegment[] = parsed.segments.map((seg, idx) => {
      const defaultColor = ROUTE_LEGEND_COLORS[seg.visualMode];
      const badgeLineColor =
        seg.visualMode !== 'walk'
          ? normalizeHexColor(seg.badgeLineColor, defaultColor)
          : undefined;
      const badgeTextColor =
        badgeLineColor
          ? computeReadableTextColor(badgeLineColor, seg.badgeTextColor)
          : undefined;
      const lineShortName =
        seg.visualMode !== 'walk'
          ? resolveCompactLineCode(seg.lineShortName, seg.lineName)
          : undefined;

      return {
        id: `${cacheKey}-seg-${idx}`,
        legCacheKey: cacheKey,
        dayNumber: day.dayNumber,
        fromTitle: fromStop.place.title,
        toTitle: toStop.place.title,
        path: seg.path,
        midpoint: getPathMidpoint(seg.path),
        visualMode: seg.visualMode,
        isDashed: seg.visualMode === 'walk',
        isGeodesic: false,
        color: defaultColor,
        badgeLineColor,
        badgeTextColor,
        vehicleType: seg.vehicleType,
        vehicleName: seg.vehicleName,
        lineShortName,
        lineName: seg.lineName,
        departureStop: seg.departureStop,
        arrivalStop: seg.arrivalStop,
        stopCount: seg.stopCount,
        distanceMeters: seg.distanceMeters,
        durationMinutes: Math.max(1, seg.durationMinutes),
        routeSource: 'transitous',
      };
    });

    const timedSegments = attachSegmentScheduleTimes(
      segments,
      fromStop.departureTime,
      toStop.arrivalTime
    );

    const totalDist =
      parsed.distanceMeters || timedSegments.reduce((sum, s) => sum + s.distanceMeters, 0);
    const totalMins = Math.max(
      1,
      parsed.durationMinutes || timedSegments.reduce((sum, s) => sum + s.durationMinutes, 0)
    );

    return {
      cacheKey,
      dayNumber: day.dayNumber,
      fromStopIndex: fromStop.stopIndex,
      toStopIndex: toStop.stopIndex,
      distanceMeters: totalDist,
      durationMinutes: totalMins,
      segments: timedSegments,
      hasWalking: timedSegments.some((s) => s.visualMode === 'walk'),
      usedFallback: false,
      routeSource: 'transitous',
    };
  } catch {
    return null;
  }
}

export interface ComputeRealLegOptions {
  lang?: 'it' | 'en';
  forceRefresh?: boolean;
}

const loggedRouteErrorReasons = new Set<RouteFallbackReason>();
let routesApiCircuitBreaker: 'quota' | 'billing' | null = null;
let routesApiErrorNotified = false;

export function getRoutesApiCircuitBreaker(): 'quota' | 'billing' | null {
  return routesApiCircuitBreaker;
}

export function resetRoutesApiCircuitBreaker(): void {
  routesApiCircuitBreaker = null;
  routesApiErrorNotified = false;
  loggedRouteErrorReasons.clear();
}

function recordRoutesApiError(reason: RouteFallbackReason, err: unknown): void {
  if (reason === 'quota' || reason === 'billing') {
    routesApiCircuitBreaker = reason;
  }
  if (!loggedRouteErrorReasons.has(reason)) {
    loggedRouteErrorReasons.add(reason);
    console.warn(`[Google Routes API] ${reason}:`, err instanceof Error ? err.message : err);
  }
}

function dispatchRoutesApiErrorBanner(reason: RouteFallbackReason, err: unknown): void {
  if (
    typeof window !== 'undefined' &&
    typeof window.dispatchEvent === 'function' &&
    (reason === 'quota' || reason === 'billing')
  ) {
    routesApiErrorNotified = true;
    try {
      window.dispatchEvent(
        new CustomEvent('gmp-routes-error', {
          detail: {
            reason,
            message: err instanceof Error ? err.message : String(err ?? ''),
          },
        })
      );
    } catch {
      // Ignore event dispatch issues in non-DOM test environments
    }
  }
}

function notifyRoutesApiRecovered(): void {
  routesApiCircuitBreaker = null;
  if (routesApiErrorNotified) {
    routesApiErrorNotified = false;
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      try {
        window.dispatchEvent(new CustomEvent('gmp-routes-recovered'));
      } catch {
        // Ignore in non-DOM environments
      }
    }
  }
}

/**
 * Computes a single real step-by-step route leg using Google Maps Platform Routes API
 * (`routesLib.Route.computeRoutes` — https://developers.google.com/maps/documentation/javascript/routes),
 * with in-memory session caching (real routes only — failed fallbacks are NEVER cached),
 * session-level quota/auth circuit breaker, and in-flight request deduplication.
 */
export async function computeRealLegRoute(
  routesLib: google.maps.RoutesLibrary | null,
  day: DayItinerary,
  fromStop: ItineraryStop,
  toStop: ItineraryStop,
  options?: ComputeRealLegOptions
): Promise<ComputedLegRoute> {
  const lang = options?.lang || 'it';
  const cacheKey = buildLegCacheKey(fromStop, toStop, day);

  if (options?.forceRefresh) {
    // Explicit user click on "Riprova / Retry" temporarily clears the circuit breaker to test recovery
    routesApiCircuitBreaker = null;
    deleteCachedLegRoute(cacheKey);
  } else {
    const cachedLeg = getCachedLegRoute(cacheKey);
    if (cachedLeg) {
      return cachedLeg;
    }
  }

  const existingPromise = !options?.forceRefresh ? inFlightLegRequests.get(cacheKey) : undefined;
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

  // Session circuit breaker: if Google Routes already returned 429 quota or 403 billing/auth error,
  // avoid extra Google Routes calls and serve real open-data Transitous routes for TRANSIT / WALKING.
  if (!options?.forceRefresh && routesApiCircuitBreaker) {
    const breakerPromise = (async (): Promise<ComputedLegRoute> => {
      if (apiMode === 'TRANSIT' || apiMode === 'WALKING') {
        const transitousRoute = await fetchTransitousLegRoute(
          cacheKey,
          day,
          fromStop,
          toStop,
          apiMode === 'WALKING' ? 'WALKING' : 'TRANSIT'
        );
        if (transitousRoute) {
          setCachedLegRoute(cacheKey, transitousRoute);
          return transitousRoute;
        }
      }
      const fallbackVisual: RouteVisualMode =
        apiMode === 'WALKING'
          ? 'walk'
          : apiMode === 'DRIVING'
          ? preferredDriveVisual
          : plannedModeToVisualMode(toStop.transitFromPrevious?.mode, day.effectiveTravelMode);
      return buildFallbackLeg(
        cacheKey,
        day,
        fromStop,
        toStop,
        fallbackVisual,
        false,
        routesApiCircuitBreaker || 'quota'
      );
    })();
    inFlightLegRequests.set(cacheKey, breakerPromise);
    try {
      return await breakerPromise;
    } finally {
      inFlightLegRequests.delete(cacheKey);
    }
  }

  const runPromise = (async (): Promise<ComputedLegRoute> => {
    // Quota conservation: route WALKING legs via open-data OSM/Transitous first so Google Routes
    // daily quota is preserved for public transit & driving legs.
    if (apiMode === 'WALKING' && !options?.forceRefresh) {
      const openWalkRoute = await fetchTransitousLegRoute(
        cacheKey,
        day,
        fromStop,
        toStop,
        'WALKING'
      );
      if (openWalkRoute) {
        setCachedLegRoute(cacheKey, openWalkRoute);
        return openWalkRoute;
      }
    }

    const runCompute = async (
      mode: google.maps.TravelModeString,
      opts?: {
        customDepartureTime?: Date;
        omitDepartureTime?: boolean;
        includeLanguage?: boolean;
      }
    ): Promise<google.maps.routes.Route | null> => {
      if (!routesLib?.Route?.computeRoutes) return null;
      const includeLanguage = opts?.includeLanguage !== false;
      const request: google.maps.routes.ComputeRoutesRequest = {
        origin: { lat: fromStop.place.lat, lng: fromStop.place.lng },
        destination: { lat: toStop.place.lat, lng: toStop.place.lng },
        travelMode: mode,
        ...(includeLanguage ? { language: lang } : {}),
        fields: ['path', 'legs', 'distanceMeters', 'durationMillis'],
        ...(mode === 'TRANSIT' && !opts?.omitDepartureTime
          ? {
              departureTime:
                opts?.customDepartureTime ||
                computeSafeTransitDepartureDate(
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
    let terminalErrorReason: RouteFallbackReason | null = null;
    let terminalErrorObj: unknown = null;
    let encounteredNonTerminalError = false;

    try {
      primaryRoute = await runCompute(apiMode);
    } catch (err) {
      const reason = classifyRouteError(err);
      recordRoutesApiError(reason, err);
      if (reason === 'quota' || reason === 'billing') {
        terminalErrorReason = reason;
        terminalErrorObj = err;
      } else {
        encounteredNonTerminalError = true;
      }
    }

    // 0) If the primary call threw a non-quota/non-billing error (e.g. parameter validation on departureTime/language),
    // retry once with the minimal clean request (no departureTime, no explicit language override).
    if (!primaryRoute && !terminalErrorReason && encounteredNonTerminalError) {
      try {
        primaryRoute = await runCompute(apiMode, {
          omitDepartureTime: true,
          includeLanguage: false,
        });
      } catch (err) {
        const reason = classifyRouteError(err);
        recordRoutesApiError(reason, err);
        if (reason === 'quota' || reason === 'billing') {
          terminalErrorReason = reason;
          terminalErrorObj = err;
        }
      }
    }

    // 1) If TRANSIT returned 0 routes (e.g. night/off-hours schedule) without an API quota/auth error,
    // retry modern Route.computeRoutes once with a safe midday departure window.
    if (!primaryRoute && !terminalErrorReason && apiMode === 'TRANSIT') {
      try {
        const middayDeparture = computeSafeTransitDepartureDate(
          day.dateIso,
          '11:00',
          fromStop.place.lng
        );
        primaryRoute = await runCompute('TRANSIT', { customDepartureTime: middayDeparture });
      } catch (err) {
        const reason = classifyRouteError(err);
        recordRoutesApiError(reason, err);
        if (reason === 'quota' || reason === 'billing') {
          terminalErrorReason = reason;
          terminalErrorObj = err;
        }
      }
    }

    // 1b) If midday TRANSIT still returned 0 routes without an API error, try once without departureTime (live schedule)
    if (!primaryRoute && !terminalErrorReason && !encounteredNonTerminalError && apiMode === 'TRANSIT') {
      try {
        primaryRoute = await runCompute('TRANSIT', { omitDepartureTime: true });
      } catch (err) {
        const reason = classifyRouteError(err);
        recordRoutesApiError(reason, err);
        if (reason === 'quota' || reason === 'billing') {
          terminalErrorReason = reason;
          terminalErrorObj = err;
        }
      }
    }

    // 1c) Open-data Transitous fallback: if Google Routes failed (quota/billing/no-route/unavailable)
    // on a TRANSIT or WALKING leg, seamlessly fetch real line numbers, stops, and paths via Transitous!
    if (!primaryRoute && (apiMode === 'TRANSIT' || apiMode === 'WALKING')) {
      const transitousRoute = await fetchTransitousLegRoute(
        cacheKey,
        day,
        fromStop,
        toStop,
        apiMode === 'WALKING' ? 'WALKING' : 'TRANSIT'
      );
      if (transitousRoute) {
        setCachedLegRoute(cacheKey, transitousRoute);
        return transitousRoute;
      }
    }

    // 2) Graceful mode fallback via modern Route.computeRoutes if TRANSIT has no schedule in this area
    if (!primaryRoute && !terminalErrorReason && apiMode === 'TRANSIT') {
      const estDist = toStop.transitFromPrevious?.distanceMeters || 0;
      const fallbackApiMode: google.maps.TravelModeString =
        estDist > 0 && estDist <= 2800 ? 'WALKING' : 'DRIVING';
      try {
        primaryRoute = await runCompute(fallbackApiMode);
        if (primaryRoute) effectiveApiMode = fallbackApiMode;
      } catch (err) {
        const reason = classifyRouteError(err);
        recordRoutesApiError(reason, err);
        if (reason === 'quota' || reason === 'billing') {
          terminalErrorReason = reason;
          terminalErrorObj = err;
        }
      }
    }

    if (!primaryRoute) {
      // Only show the global quota/billing warning banner if BOTH Google Routes and Transitous failed
      if (terminalErrorReason === 'quota' || terminalErrorReason === 'billing') {
        dispatchRoutesApiErrorBanner(terminalErrorReason, terminalErrorObj);
      }
      const fallbackVisual: RouteVisualMode =
        apiMode === 'WALKING'
          ? 'walk'
          : apiMode === 'DRIVING'
          ? preferredDriveVisual
          : plannedModeToVisualMode(toStop.transitFromPrevious?.mode, day.effectiveTravelMode);
      const finalReason: RouteFallbackReason =
        terminalErrorReason || (encounteredNonTerminalError ? 'error' : 'no_route');
      // Do NOT cache failed fallback legs so manual Retry or subsequent visits can recover
      return buildFallbackLeg(cacheKey, day, fromStop, toStop, fallbackVisual, false, finalReason);
    }

    notifyRoutesApiRecovered();

    const leg = primaryRoute.legs?.[0];
    const rawSteps = leg?.steps || [];
    const segments: RouteVisualSegment[] = [];
    const fallbackOriginPt = { lat: fromStop.place.lat, lng: fromStop.place.lng };
    const fallbackDestPt = { lat: toStop.place.lat, lng: toStop.place.lng };

    // Merge contiguous steps of the same non-transit mode (e.g. multiple WALKING turn-by-turn steps)
    // while keeping EVERY distinct TRANSIT line ride separate with its own color, shortName, and stops!
    for (const step of rawSteps) {
      const stepAny = step as unknown as Record<string, unknown>;
      const td = (stepAny.transitDetails || stepAny.transit) as
        | Record<string, unknown>
        | undefined;
      const stepMode = String(step.travelMode || effectiveApiMode).toUpperCase();
      const isTransitStep = Boolean(td) || stepMode === 'TRANSIT';

      let stepPts = extractPointsFromLatLngList(step.path);

      if (isTransitStep && td) {
        const stopDetails = td.stopDetails as Record<string, unknown> | undefined;
        const depStopObj = (td.departureStop ||
          td.departure_stop ||
          stopDetails?.departureStop) as Record<string, unknown> | undefined;
        const arrStopObj = (td.arrivalStop ||
          td.arrival_stop ||
          stopDetails?.arrivalStop) as Record<string, unknown> | undefined;
        const line = (td.transitLine || td.line) as Record<string, unknown> | undefined;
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
        const rawVehicleNameObj = vehicle?.name as unknown;
        const vehicleName =
          typeof rawVehicleNameObj === 'string'
            ? rawVehicleNameObj.trim()
            : rawVehicleNameObj &&
              typeof rawVehicleNameObj === 'object' &&
              'text' in rawVehicleNameObj &&
              typeof (rawVehicleNameObj as { text?: unknown }).text === 'string'
            ? (rawVehicleNameObj as { text: string }).text.trim()
            : undefined;
        const vehicleInfo = classifyTransitVehicle(vehicleType);
        const badgeLineColor = normalizeHexColor(
          typeof line?.color === 'string' ? line.color : undefined,
          vehicleInfo.defaultColor
        );
        const rawTextColor =
          typeof line?.textColor === 'string'
            ? line.textColor
            : typeof line?.colorText === 'string'
            ? line.colorText
            : typeof line?.text_color === 'string'
            ? line.text_color
            : undefined;
        const badgeTextColor = computeReadableTextColor(badgeLineColor, rawTextColor);

        const rawFullName =
          (typeof line?.name === 'string' && line.name.trim()) || undefined;
        const rawTripShortText =
          (typeof td.tripShortText === 'string' && td.tripShortText.trim()) || undefined;
        const rawShort = resolveCompactLineCode(
          (typeof line?.shortName === 'string' && line.shortName.trim()) ||
            (typeof line?.nameShort === 'string' && line.nameShort.trim()) ||
            (typeof line?.short_name === 'string' && line.short_name.trim()) ||
            undefined,
          rawFullName,
          undefined,
          rawTripShortText
        );
        const depName =
          (typeof depStopObj?.name === 'string' && depStopObj.name.trim()) || undefined;
        const arrName =
          (typeof arrStopObj?.name === 'string' && arrStopObj.name.trim()) || undefined;
        const rawStopCount =
          typeof td.stopCount === 'number' && td.stopCount > 0
            ? td.stopCount
            : typeof td.num_stops === 'number' && td.num_stops > 0
            ? td.num_stops
            : undefined;

        const stepDist = step.distanceMeters || 0;
        const stepMins = Math.max(1, Math.round((step.staticDurationMillis || 0) / 60000));

        segments.push({
          id: `${cacheKey}-seg-${segments.length}`,
          legCacheKey: cacheKey,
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
          badgeTextColor,
          vehicleType: vehicleType || undefined,
          vehicleName: vehicleName || undefined,
          lineShortName: rawShort,
          lineName: rawFullName,
          tripShortText: rawTripShortText,
          departureStop: depName,
          arrivalStop: arrName,
          stopCount: rawStopCount,
          distanceMeters: stepDist,
          durationMinutes: stepMins,
          routeSource: 'routes',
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
            legCacheKey: cacheKey,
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
            routeSource: 'routes',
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
          legCacheKey: cacheKey,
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
          routeSource: 'routes',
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

    const timedSegments = attachSegmentScheduleTimes(
      segments,
      fromStop.departureTime,
      toStop.arrivalTime
    );

    const computed: ComputedLegRoute = {
      cacheKey,
      dayNumber: day.dayNumber,
      fromStopIndex: fromStop.stopIndex,
      toStopIndex: toStop.stopIndex,
      distanceMeters: totalDist,
      durationMinutes: totalMins,
      segments: timedSegments,
      hasWalking: timedSegments.some((s) => s.visualMode === 'walk'),
      usedFallback: false,
      routeSource: 'routes',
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
