import { OpeningPeriod, OpeningStatus, SavedPlace } from '../types/trip';
import { parseHHMMToMinutes } from './timeUtils';

export const OPENING_HOURS_TTL_DAYS = 14;
export const MAX_TRIP_DAYS = 30;

// --- Timezone-safe ISO date helpers (YYYY-MM-DD) ---

export function parseIsoDate(iso: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  if (!match) {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0);
  }
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0);
}

export function formatIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTodayIso(): string {
  return formatIsoDate(new Date());
}

export function addDaysIso(startIso: string, deltaDays: number): string {
  const d = parseIsoDate(startIso);
  d.setDate(d.getDate() + deltaDays);
  return formatIsoDate(d);
}

export function getInclusiveDaysCount(startIso: string, endIso: string): number {
  const s = parseIsoDate(startIso);
  const e = parseIsoDate(endIso);
  const diffDays = Math.round((e.getTime() - s.getTime()) / (24 * 60 * 60 * 1000));
  return Math.max(1, Math.min(MAX_TRIP_DAYS, diffDays + 1));
}

export function clampEndDate(startIso: string, endIso: string): string {
  const s = parseIsoDate(startIso);
  const e = parseIsoDate(endIso);
  const diffDays = Math.round((e.getTime() - s.getTime()) / (24 * 60 * 60 * 1000));
  if (diffDays < 0) return startIso;
  if (diffDays >= MAX_TRIP_DAYS) return addDaysIso(startIso, MAX_TRIP_DAYS - 1);
  return formatIsoDate(e);
}

export function getDateRangeIso(startIso: string, endIso: string): string[] {
  const count = getInclusiveDaysCount(startIso, endIso);
  return Array.from({ length: count }, (_, idx) => addDaysIso(startIso, idx));
}

export function getWeekdayFromIso(iso: string): number {
  return parseIsoDate(iso).getDay(); // 0 = Sun .. 6 = Sat
}

export function formatItalianDayLabel(iso: string): string {
  const d = parseIsoDate(iso);
  const str = d.toLocaleDateString('it-IT', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  return str.charAt(0).toUpperCase() + str.slice(1);
}

export function formatItalianDateRange(startIso: string, endIso: string): string {
  const s = parseIsoDate(startIso);
  const e = parseIsoDate(endIso);
  const days = getInclusiveDaysCount(startIso, endIso);
  const sMonth = s.toLocaleDateString('it-IT', { month: 'short' });
  const eMonth = e.toLocaleDateString('it-IT', { month: 'short' });
  if (startIso === endIso) {
    return `${s.getDate()} ${sMonth} (1g)`;
  }
  if (s.getMonth() === e.getMonth() && s.getFullYear() === e.getFullYear()) {
    return `${s.getDate()}–${e.getDate()} ${sMonth} (${days}g)`;
  }
  return `${s.getDate()} ${sMonth} – ${e.getDate()} ${eMonth} (${days}g)`;
}

const ITALIAN_WEEKDAYS = [
  'domenica',
  'lunedì',
  'martedì',
  'mercoledì',
  'giovedì',
  'venerdì',
  'sabato',
];

export function formatMinutesHHMM(mins: number): string {
  const norm = ((Math.round(mins) % 1440) + 1440) % 1440;
  const h = Math.floor(norm / 60);
  const m = norm % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

// --- Google Places API (New) OpeningHours extraction ---

export function extractOpeningPeriods(
  regularOpeningHours?: google.maps.places.OpeningHours | null
): {
  periods?: OpeningPeriod[];
  isOpen24Hours: boolean;
  weekdayDescriptions?: string[];
} {
  if (!regularOpeningHours) {
    return { isOpen24Hours: false };
  }

  const weekdayDescriptions = regularOpeningHours.weekdayDescriptions?.length
    ? [...regularOpeningHours.weekdayDescriptions]
    : undefined;

  const rawPeriods = regularOpeningHours.periods || [];
  if (rawPeriods.length === 0) {
    return { isOpen24Hours: false, weekdayDescriptions };
  }

  // Google Places represents 24/7 with a single period: open={day:0,hour:0,minute:0}, close=null
  if (
    rawPeriods.length === 1 &&
    rawPeriods[0].open?.day === 0 &&
    rawPeriods[0].open?.hour === 0 &&
    rawPeriods[0].open?.minute === 0 &&
    !rawPeriods[0].close
  ) {
    return { periods: [], isOpen24Hours: true, weekdayDescriptions };
  }

  const periods: OpeningPeriod[] = [];
  for (const p of rawPeriods) {
    if (!p.open || typeof p.open.day !== 'number') continue;
    const openMinutes = (p.open.hour || 0) * 60 + (p.open.minute || 0);
    if (p.close && typeof p.close.day === 'number') {
      const closeMinutes = (p.close.hour || 0) * 60 + (p.close.minute || 0);
      periods.push({
        openDay: p.open.day,
        openMinutes,
        closeDay: p.close.day,
        closeMinutes,
      });
    } else {
      periods.push({
        openDay: p.open.day,
        openMinutes,
        closeDay: p.open.day,
        closeMinutes: 1440,
      });
    }
  }

  return { periods, isOpen24Hours: false, weekdayDescriptions };
}

export function isEnrichmentFresh(
  place: SavedPlace,
  ttlDays: number = OPENING_HOURS_TTL_DAYS
): boolean {
  if (!place.isEnriched || !place.enrichedAt) return false;
  // Require structured periods (or explicit 24h / closed status) so legacy text-only caches refresh once
  const hasStructuredData =
    place.isOpen24Hours === true ||
    Array.isArray(place.openingPeriods) ||
    place.businessStatus === 'CLOSED_PERMANENTLY' ||
    place.businessStatus === 'CLOSED_TEMPORARILY';
  if (!hasStructuredData) return false;

  const ts = Date.parse(place.enrichedAt);
  if (!Number.isFinite(ts)) return false;
  const ageMs = Date.now() - ts;
  return ageMs >= 0 && ageMs <= ttlDays * 24 * 60 * 60 * 1000;
}

export function isPlacePermanentlyOrTempClosed(place: SavedPlace): boolean {
  return (
    place.businessStatus === 'CLOSED_PERMANENTLY' ||
    place.businessStatus === 'CLOSED_TEMPORARILY'
  );
}

/**
 * Returns sorted [startMin, endMin] intervals for a given weekday (0=Sun..6=Sat).
 * - Overnight shifts starting on `weekday` (e.g. 19:00 -> 01:30 next day) are represented as [1140, 1530].
 * - Overnight spillover from the PREVIOUS weekday (e.g. Saturday 22:00 -> Sunday 02:00)
 *   is also included on `weekday` (Sunday) as [0, 120] so early-morning visits match accurately.
 */
export function getDayOpenIntervals(
  place: SavedPlace,
  weekday: number
): Array<[number, number]> | null {
  if (place.isOpen24Hours) return [[0, 1440]];
  if (!place.openingPeriods || place.openingPeriods.length === 0) return null;

  const prevWeekday = ((weekday - 1) % 7 + 7) % 7;
  const intervals: Array<[number, number]> = [];

  for (const p of place.openingPeriods) {
    if (p.openDay === weekday) {
      const start = p.openMinutes;
      let end = p.closeMinutes ?? 1440;
      if (p.closeDay !== undefined && p.closeDay !== p.openDay) {
        // Crosses midnight into next day
        end = 1440 + end;
      } else if (end <= start) {
        end = 1440 + end;
      }
      intervals.push([start, end]);
    } else if (p.openDay === prevWeekday) {
      // Check if previous day's shift spills past midnight into `weekday`
      const closeMins = p.closeMinutes ?? 0;
      const crossesIntoToday =
        (p.closeDay !== undefined && p.closeDay === weekday && closeMins > 0) ||
        (p.closeDay === undefined && p.closeMinutes !== undefined && p.closeMinutes < p.openMinutes && closeMins > 0);
      if (crossesIntoToday) {
        intervals.push([0, closeMins]);
      }
    }
  }

  intervals.sort((a, b) => a[0] - b[0]);
  return intervals;
}

export function formatIntervalsLabel(intervals: Array<[number, number]>): string {
  return intervals
    .map(([s, e]) => `${formatMinutesHHMM(s)}–${formatMinutesHHMM(e)}`)
    .join(', ');
}

export function evaluatePlaceOpening(
  place: SavedPlace,
  weekday: number,
  arrivalMinutes: number,
  dwellMinutes: number
): {
  status: OpeningStatus;
  summary: string;
} {
  if (place.businessStatus === 'CLOSED_PERMANENTLY') {
    return { status: 'closed', summary: 'Chiuso definitivamente' };
  }
  if (place.businessStatus === 'CLOSED_TEMPORARILY') {
    return { status: 'closed', summary: 'Chiuso temporaneamente' };
  }
  if (place.isOpen24Hours) {
    return { status: 'open', summary: 'Aperto 24h' };
  }

  const intervals = getDayOpenIntervals(place, weekday);
  if (intervals === null) {
    return { status: 'unknown', summary: 'Orari non verificati' };
  }

  if (intervals.length === 0) {
    return {
      status: 'closed',
      summary: `Chiuso ${ITALIAN_WEEKDAYS[weekday] || 'questo giorno'}`,
    };
  }

  const label = formatIntervalsLabel(intervals);
  const effectiveDwell = Math.max(15, dwellMinutes);
  const visitEnd = arrivalMinutes + effectiveDwell;

  // Strict zero-tolerance rule: the entire visit must fit inside published opening hours
  // (Supports unwrapped post-midnight arrivalMinutes >= 1440 against overnight intervals [start, 1440+close])
  const isOpenNow = intervals.some(
    ([start, end]) => arrivalMinutes >= start && visitEnd <= end
  );

  if (isOpenNow) {
    return { status: 'open', summary: `Aperto ${label}` };
  }

  return {
    status: 'closed',
    summary: `Fuori orario (aperto ${label})`,
  };
}

/**
 * Returns true if a place has no published Google Maps opening hours (not 24h, no periods, not permanently/temp closed).
 */
export function hasUnverifiedOpeningHours(place: SavedPlace): boolean {
  if (isPlacePermanentlyOrTempClosed(place)) return false;
  if (place.isOpen24Hours) return false;
  return !place.openingPeriods || place.openingPeriods.length === 0;
}

export type TimeSlotKind =
  | 'breakfast'
  | 'morning'
  | 'lunch'
  | 'afternoon'
  | 'aperitivo'
  | 'dinner'
  | 'evening';

const SLOT_WINDOWS: Record<TimeSlotKind, [number, number, number]> = {
  // [windowStart, windowEnd, minOverlapMinutes]
  breakfast: [420, 690, 30], // 07:00 - 11:30
  morning: [540, 780, 45], // 09:00 - 13:00
  lunch: [720, 885, 45], // 12:00 - 14:45
  afternoon: [840, 1110, 45], // 14:00 - 18:30
  aperitivo: [1020, 1200, 40], // 17:00 - 20:00
  dinner: [1140, 1365, 55], // 19:00 - 22:45
  evening: [1260, 1440, 45], // 21:00 - 24:00
};

/**
 * Checks whether a place is open, closed, or unknown for a target weekday & time-of-day slot.
 */
export function checkPlaceSlotAvailability(
  place: SavedPlace,
  weekday: number,
  slot: TimeSlotKind
): OpeningStatus {
  if (isPlacePermanentlyOrTempClosed(place)) return 'closed';
  if (place.isOpen24Hours) return 'open';

  const intervals = getDayOpenIntervals(place, weekday);
  if (intervals === null) return 'unknown';
  if (intervals.length === 0) return 'closed';

  const [wStart, wEnd, minOverlap] = SLOT_WINDOWS[slot];
  for (const [start, end] of intervals) {
    const overlap = Math.min(end, wEnd) - Math.max(start, wStart);
    if (overlap >= minOverlap) {
      return 'open';
    }
  }
  return 'closed';
}

export function isPlaceOpenAnyTimeOnWeekday(
  place: SavedPlace,
  weekday: number
): OpeningStatus {
  if (isPlacePermanentlyOrTempClosed(place)) return 'closed';
  if (place.isOpen24Hours) return 'open';
  const intervals = getDayOpenIntervals(place, weekday);
  if (intervals === null) return 'unknown';
  return intervals.length > 0 ? 'open' : 'closed';
}

/**
 * Converts a string HH:MM to minutes from midnight.
 */
export function timeStrToMinutes(timeStr: string): number {
  return parseHHMMToMinutes(timeStr, 510);
}
