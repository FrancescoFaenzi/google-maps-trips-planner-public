/**
 * Single canonical time & date arithmetic utility across the entire app.
 * Supports unwrapped minute counters (>= 1440 for post-midnight stops)
 * so midnight crossings never silently wrap back to 00:xx of the same morning.
 */

export const MINUTES_PER_DAY = 1440;

/**
 * Parses an HH:MM string into minutes since 00:00 (0..1439).
 */
export function parseHHMMToMinutes(timeStr: string | undefined, fallbackMins = 510): number {
  if (!timeStr || typeof timeStr !== 'string') return fallbackMins;
  const parts = timeStr.trim().split(':');
  if (parts.length < 2) return fallbackMins;
  const h = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return fallbackMins;
  const clampedH = Math.max(0, Math.min(23, h));
  const clampedM = Math.max(0, Math.min(59, m));
  return clampedH * 60 + clampedM;
}

/**
 * Formats minutes (including unwrapped >= 1440 values) as HH:MM on a 24h clock.
 */
export function formatMinutesClock(totalMins: number): string {
  const norm = ((Math.round(totalMins) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const h = Math.floor(norm / 60);
  const m = norm % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Adds deltaMinutes to an HH:MM string and returns both the formatted 24h clock string
 * and the unwrapped total minutes (which can exceed 1440 when crossing midnight).
 */
export function addMinutesFromClock(
  baseHHMM: string,
  deltaMinutes: number
): { hhmm: string; unwrappedMinutes: number; dayOffset: number } {
  const start = parseHHMMToMinutes(baseHHMM, 510);
  const unwrapped = start + Math.round(deltaMinutes);
  const dayOffset = Math.floor(unwrapped / MINUTES_PER_DAY);
  return {
    hhmm: formatMinutesClock(unwrapped),
    unwrappedMinutes: unwrapped,
    dayOffset,
  };
}

/**
 * Resolves a sequential HH:MM timestamp relative to a monotonically increasing cursor
 * so stops crossing past 23:59 stay monotonic (e.g. 23:30 -> 00:30 becomes 1410 -> 1470).
 */
export function resolveMonotonicMinutes(timeStr: string, minCursorMins: number): number {
  const raw = parseHHMMToMinutes(timeStr, 0);
  let candidate = raw;
  // If raw wrapped past midnight relative to cursor (e.g. cursor=1380 [23:00], raw=30 [00:30])
  while (candidate < minCursorMins - 60) {
    candidate += MINUTES_PER_DAY;
  }
  return candidate;
}

/**
 * Adds a signed number of days to an ISO YYYY-MM-DD date string using pure UTC calendar math.
 */
export function shiftIsoDateDays(isoDate: string, daysDelta: number): string {
  const match = (isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return isoDate;
  const d = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  d.setUTCDate(d.getUTCDate() + daysDelta);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Canonical Haversine great-circle distance in meters between two WGS84 coordinates.
 */
export function calculateDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371e3;
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const dPhi = ((lat2 - lat1) * Math.PI) / 180;
  const dLambda = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dPhi / 2) * Math.sin(dPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) * Math.sin(dLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

