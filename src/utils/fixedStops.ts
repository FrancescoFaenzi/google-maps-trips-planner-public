import { FixedStopBooking, SavedPlace } from '../types/trip';
import { getDateRangeIso } from './openingHours';
import { classifyPlaceType } from './optimizer/dwellAndScoring';
import { formatMinutesClock, parseHHMMToMinutes } from './timeUtils';

const HHMM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE_ISO_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export type FixedStopOptimizeScope = 'both' | 'target_only' | 'source_only' | 'none';

export const DURATION_STEP_MINUTES = 15;
export const MIN_FIXED_DURATION_MINUTES = 15;
export const MAX_FIXED_DURATION_MINUTES = 480;

export function isValidHHMM(value?: string): boolean {
  return Boolean(value && HHMM_REGEX.test(value.trim()));
}

export function isValidDateIso(value?: string): boolean {
  return Boolean(value && DATE_ISO_REGEX.test(value.trim()));
}

/**
 * Snaps any visit duration to a valid 15-minute multiple (minimum 15 minutes).
 */
export function snapDurationMinutes(
  minutes: number,
  maxMinutes: number = MAX_FIXED_DURATION_MINUTES
): number {
  if (!Number.isFinite(minutes)) return 60;
  const snapped = Math.round(minutes / DURATION_STEP_MINUTES) * DURATION_STEP_MINUTES;
  const safeMax = Math.max(
    MIN_FIXED_DURATION_MINUTES,
    Math.floor(maxMinutes / DURATION_STEP_MINUTES) * DURATION_STEP_MINUTES
  );
  return Math.max(MIN_FIXED_DURATION_MINUTES, Math.min(safeMax, snapped));
}

export function clampFixedDuration(minutes: number): number {
  return snapDurationMinutes(minutes, MAX_FIXED_DURATION_MINUTES);
}

export function normalizeLockedDayDates(raw?: string[]): string[] {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const unique = new Set<string>();
  for (const d of raw) {
    if (typeof d === 'string' && isValidDateIso(d)) {
      unique.add(d.trim());
    }
  }
  return Array.from(unique).sort();
}

export function isDayDateLocked(lockedDayDates: string[] | undefined, dateIso?: string): boolean {
  if (!dateIso || !Array.isArray(lockedDayDates) || lockedDayDates.length === 0) return false;
  return lockedDayDates.includes(dateIso);
}

export function normalizeLockedStopDurations(
  raw?: Record<string, number>
): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const cleaned: Record<string, number> = {};
  for (const [placeId, mins] of Object.entries(raw)) {
    if (typeof placeId !== 'string' || !placeId.trim()) continue;
    if (typeof mins !== 'number' || !Number.isFinite(mins)) continue;
    cleaned[placeId] = snapDurationMinutes(mins);
  }
  return cleaned;
}

export function getFixedStopStartMinutes(
  booking: Pick<FixedStopBooking, 'startTime'>
): number {
  return parseHHMMToMinutes(booking.startTime, 600);
}

export function getFixedStopEndMinutes(
  booking: Pick<FixedStopBooking, 'startTime' | 'durationMinutes'>
): number {
  return getFixedStopStartMinutes(booking) + clampFixedDuration(booking.durationMinutes);
}

export function getFixedStopEndTime(
  booking: Pick<FixedStopBooking, 'startTime' | 'durationMinutes'>
): string {
  return formatMinutesClock(getFixedStopEndMinutes(booking));
}

export function normalizeFixedStops(raw?: FixedStopBooking[]): FixedStopBooking[] {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const byPlaceId = new Map<string, FixedStopBooking>();

  for (const item of raw) {
    if (!item || typeof item.placeId !== 'string' || !item.placeId.trim()) continue;
    if (!isValidDateIso(item.dateIso) || !isValidHHMM(item.startTime)) continue;
    if (
      !item.placeSnapshot ||
      !Number.isFinite(item.placeSnapshot.lat) ||
      !Number.isFinite(item.placeSnapshot.lng)
    ) {
      continue;
    }

    const cleanedNote =
      typeof item.bookingNote === 'string' && item.bookingNote.trim()
        ? item.bookingNote.trim().slice(0, 140)
        : undefined;

    byPlaceId.set(item.placeId, {
      placeId: item.placeId,
      dateIso: item.dateIso.trim(),
      startTime: item.startTime.trim(),
      durationMinutes: clampFixedDuration(item.durationMinutes),
      bookingNote: cleanedNote,
      lockedAt:
        typeof item.lockedAt === 'string' && item.lockedAt
          ? item.lockedAt
          : new Date().toISOString(),
      placeSnapshot: item.placeSnapshot,
    });
  }

  return Array.from(byPlaceId.values()).sort((a, b) => {
    if (a.dateIso !== b.dateIso) return a.dateIso.localeCompare(b.dateIso);
    return getFixedStopStartMinutes(a) - getFixedStopStartMinutes(b);
  });
}

export function hydrateFixedStopPlace(
  booking: FixedStopBooking,
  placesById?: Map<string, SavedPlace>
): SavedPlace {
  const fresh = placesById?.get(booking.placeId);
  return fresh || booking.placeSnapshot;
}

export function findFixedStopByPlaceId(
  fixedStops: FixedStopBooking[] | undefined,
  placeId: string
): FixedStopBooking | undefined {
  if (!fixedStops || fixedStops.length === 0) return undefined;
  return fixedStops.find((fs) => fs.placeId === placeId);
}

export function getFixedStopsForDate(
  fixedStops: FixedStopBooking[] | undefined,
  dateIso: string
): FixedStopBooking[] {
  if (!fixedStops || fixedStops.length === 0) return [];
  return fixedStops
    .filter((fs) => fs.dateIso === dateIso)
    .sort((a, b) => getFixedStopStartMinutes(a) - getFixedStopStartMinutes(b));
}

/**
 * Checks whether `candidate` overlaps in time with any OTHER fixed stop on the same `dateIso`.
 * Adjacent back-to-back intervals (e.g. 10:00-11:00 and 11:00-12:00) do NOT overlap.
 */
export function detectFixedStopOverlap(
  fixedStops: FixedStopBooking[] | undefined,
  candidate: {
    placeId: string;
    dateIso: string;
    startTime: string;
    durationMinutes: number;
  }
): FixedStopBooking | null {
  if (!fixedStops || fixedStops.length === 0) return null;
  const candStart = getFixedStopStartMinutes(candidate);
  const candEnd = getFixedStopEndMinutes(candidate);

  for (const existing of fixedStops) {
    if (existing.placeId === candidate.placeId) continue;
    if (existing.dateIso !== candidate.dateIso) continue;
    const exStart = getFixedStopStartMinutes(existing);
    const exEnd = getFixedStopEndMinutes(existing);
    if (candStart < exEnd && exStart < candEnd) {
      return existing;
    }
  }
  return null;
}

export function upsertFixedStop(
  fixedStops: FixedStopBooking[] | undefined,
  nextBooking: FixedStopBooking
): FixedStopBooking[] {
  const existing = (fixedStops || []).filter((fs) => fs.placeId !== nextBooking.placeId);
  return normalizeFixedStops([...existing, nextBooking]);
}

export function removeFixedStop(
  fixedStops: FixedStopBooking[] | undefined,
  placeId: string
): FixedStopBooking[] {
  return (fixedStops || []).filter((fs) => fs.placeId !== placeId);
}

/**
 * Returns fixed stops anchored to a calendar date outside `[startDate, endDate]`.
 */
export function getOutOfRangeFixedStops(
  fixedStops: FixedStopBooking[] | undefined,
  startDate: string,
  endDate: string
): FixedStopBooking[] {
  if (!fixedStops || fixedStops.length === 0) return [];
  const validRange = new Set(getDateRangeIso(startDate, endDate));
  return fixedStops
    .filter((fs) => !validRange.has(fs.dateIso))
    .sort((a, b) => {
      if (a.dateIso !== b.dateIso) return a.dateIso.localeCompare(b.dateIso);
      return getFixedStopStartMinutes(a) - getFixedStopStartMinutes(b);
    });
}

/**
 * Infers which meal slot (if any) a fixed food/cafe/bar booking satisfies based on its locked start time,
 * so the day builder avoids scheduling a duplicate breakfast/lunch/aperitivo/dinner.
 */
export function inferFixedMealSlot(
  place: SavedPlace,
  startTime: string
): 'breakfast' | 'lunch' | 'aperitivo' | 'dinner' | undefined {
  const cls = classifyPlaceType(place);
  const startMins = parseHHMMToMinutes(startTime, 720);

  if (cls.isCafe) {
    if (startMins >= 390 && startMins <= 660) return 'breakfast';
    return undefined;
  }
  if (cls.isRestaurant) {
    if (startMins >= 690 && startMins <= 915) return 'lunch';
    if (startMins >= 1095 && startMins <= 1380) return 'dinner';
    if (startMins >= 420 && startMins < 690) return 'breakfast';
    return undefined;
  }
  if (cls.isBar) {
    if (startMins >= 990 && startMins <= 1185) return 'aperitivo';
    if (startMins >= 1186 && startMins <= 1380) return 'dinner';
    return undefined;
  }
  if (place.role === 'food') {
    if (startMins >= 420 && startMins <= 630) return 'breakfast';
    if (startMins >= 690 && startMins <= 915) return 'lunch';
    if (startMins >= 990 && startMins <= 1110) return 'aperitivo';
    if (startMins >= 1111 && startMins <= 1380) return 'dinner';
  }
  return undefined;
}
