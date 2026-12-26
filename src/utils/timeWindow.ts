import { formatMinutesClock, parseHHMMToMinutes } from './timeUtils';

export interface TimeWindowPreset {
  id: string;
  label: string;
  startTime: string;
  endTime: string;
  description: string;
}

export const DEFAULT_START_TIME = '08:30';
export const DEFAULT_END_TIME = '21:30';
export const MIN_WINDOW_MINUTES = 60;
export const MAX_DAY_MINUTES = 23 * 60 + 59; // 23:59

export const TIME_WINDOW_PRESETS: TimeWindowPreset[] = [
  {
    id: 'full_day',
    label: 'Giornata intera',
    startTime: '08:30',
    endTime: '21:30',
    description: 'Classica giornata completa da mattina a cena',
  },
  {
    id: 'relaxed',
    label: 'Relax',
    startTime: '09:30',
    endTime: '20:30',
    description: 'Partenza comoda e rientro prima di sera tardi',
  },
  {
    id: 'morning_only',
    label: 'Solo Mattina',
    startTime: '08:30',
    endTime: '14:00',
    description: 'Ideale per giorno di partenza o pomeriggio libero',
  },
  {
    id: 'afternoon_evening',
    label: 'Pomeriggio & Sera',
    startTime: '14:00',
    endTime: '22:30',
    description: 'Ideale per giorno di arrivo e check-in pomeridiano',
  },
  {
    id: 'late_evening',
    label: 'Sera Tardi',
    startTime: '10:00',
    endTime: '23:30',
    description: 'Giornata estesa con cena e dopocena',
  },
];

export function parseTimeToMinutes(timeStr: string | undefined, fallbackMins: number): number {
  return parseHHMMToMinutes(timeStr, fallbackMins);
}

export function formatMinutesToHHMM(totalMins: number): string {
  const clamped = Math.max(0, Math.min(MAX_DAY_MINUTES, Math.round(totalMins)));
  return formatMinutesClock(clamped);
}

export function normalizeTimeWindow(
  rawStart?: string,
  rawEnd?: string,
  changedField?: 'start' | 'end'
): { startTime: string; endTime: string; startMins: number; endMins: number; durationMinutes: number } {
  let startMins = parseTimeToMinutes(rawStart, parseTimeToMinutes(DEFAULT_START_TIME, 510));
  let endMins = parseTimeToMinutes(rawEnd, parseTimeToMinutes(DEFAULT_END_TIME, 1290));

  if (endMins - startMins < MIN_WINDOW_MINUTES) {
    if (changedField === 'start') {
      endMins = Math.min(MAX_DAY_MINUTES, startMins + MIN_WINDOW_MINUTES);
      if (endMins - startMins < MIN_WINDOW_MINUTES) {
        startMins = Math.max(0, endMins - MIN_WINDOW_MINUTES);
      }
    } else if (changedField === 'end') {
      startMins = Math.max(0, endMins - MIN_WINDOW_MINUTES);
      if (endMins - startMins < MIN_WINDOW_MINUTES) {
        endMins = Math.min(MAX_DAY_MINUTES, startMins + MIN_WINDOW_MINUTES);
      }
    } else {
      endMins = Math.min(MAX_DAY_MINUTES, startMins + MIN_WINDOW_MINUTES);
      if (endMins - startMins < MIN_WINDOW_MINUTES) {
        startMins = Math.max(0, endMins - MIN_WINDOW_MINUTES);
      }
    }
  }

  return {
    startTime: formatMinutesToHHMM(startMins),
    endTime: formatMinutesToHHMM(endMins),
    startMins,
    endMins,
    durationMinutes: endMins - startMins,
  };
}

export function formatWindowDuration(startTime: string, endTime: string): string {
  const { durationMinutes } = normalizeTimeWindow(startTime, endTime);
  const h = Math.floor(durationMinutes / 60);
  const m = durationMinutes % 60;
  if (m === 0) return `${h}h`;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

export function matchTimeWindowPresetId(startTime: string, endTime: string): string | null {
  const norm = normalizeTimeWindow(startTime, endTime);
  const found = TIME_WINDOW_PRESETS.find(
    (p) => p.startTime === norm.startTime && p.endTime === norm.endTime
  );
  return found ? found.id : null;
}

/**
 * Returns how many minutes actualEndTime exceeds targetEndTime (> 0 if overflowing, 0 otherwise).
 * Correctly detects wrap-past-midnight (e.g., start 10:00, actual end 00:20).
 */
export function computeWindowOverflowMinutes(
  actualEndTime: string,
  targetEndTime: string | undefined,
  actualStartTime?: string
): number {
  if (!targetEndTime) return 0;
  const startMins = parseTimeToMinutes(actualStartTime, 0);
  let actualEndMins = parseTimeToMinutes(actualEndTime, startMins);
  const targetEndMins = parseTimeToMinutes(targetEndTime, MAX_DAY_MINUTES);

  // If actual end wrapped past midnight (e.g., 00:15 after a 09:00 start), treat as > 24:00
  if (actualEndMins < startMins && startMins - actualEndMins > 60) {
    actualEndMins += 24 * 60;
  }

  return Math.max(0, actualEndMins - targetEndMins);
}

export function isTimeInsideWindow(timeStr: string, startTime: string, endTime: string): boolean {
  const t = parseTimeToMinutes(timeStr, -1);
  if (t < 0) return true;
  const { startMins, endMins } = normalizeTimeWindow(startTime, endTime);
  return t >= startMins && t <= endMins;
}

export interface MealWindowAvailability {
  breakfast: boolean;
  lunch: boolean;
  aperitivo: boolean;
  dinner: boolean;
}

/**
 * Determines which of the 4 scheduled meal windows overlap the configured daily time window.
 * - Breakfast (~07:00-10:30): valid when day starts <= 10:15 and ends >= 07:30
 * - Lunch (~11:45-14:45): valid when day starts <= 14:15 and ends >= 12:15
 * - Aperitivo (~17:00-19:30): valid when day starts <= 19:00 and ends >= 17:15
 * - Dinner (~19:00-22:30): valid when day starts <= 22:00 and ends >= 19:30
 */
export function getMealWindowAvailability(
  startTime: string | undefined,
  endTime: string | undefined
): MealWindowAvailability {
  const { startMins, endMins } = normalizeTimeWindow(startTime, endTime);
  return {
    breakfast: startMins <= 10 * 60 + 15 && endMins >= 7 * 60 + 30,
    lunch: startMins <= 14 * 60 + 15 && endMins >= 12 * 60 + 15,
    aperitivo: startMins <= 19 * 60 && endMins >= 17 * 60 + 15,
    dinner: startMins <= 22 * 60 && endMins >= 19 * 60 + 30,
  };
}

