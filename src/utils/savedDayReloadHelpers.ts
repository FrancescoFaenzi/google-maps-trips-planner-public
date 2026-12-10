import { DayItinerary, SavedDaySnapshot, TripConfig } from '../types/trip';
import { recalculateDayTimes } from './optimizer/manualOperations';
import { computeStandaloneDayGeography, normalizeTripConfig } from './tripConfigHelpers';
import {
  addDaysIso,
  formatItalianDayLabel,
  getInclusiveDaysCount,
  getTodayIso,
  getWeekdayFromIso,
} from './openingHours';

export const MAX_TRIP_DAYS = 30;

export interface SavedDayReloadSuccess {
  ok: true;
  nextConfig: TripConfig;
  nextItineraries: DayItinerary[];
  targetDayNumber: number;
}

export interface SavedDayReloadBlocked {
  ok: false;
  reason: 'MAX_DAYS_EXCEEDED' | 'INVALID_TARGET_DAY';
  maxDays: number;
}

export type SavedDayReloadResult = SavedDayReloadSuccess | SavedDayReloadBlocked;

/**
 * Builds a clean standalone trip configuration & single-day itinerary from a saved day snapshot.
 * Explicitly clears previous trip state (`customPolygon`, `dailyAnchors`, `excludedPlaceIds`,
 * `variationSeed`) and computes fresh geographic bounds around the day's stops (R4-MAL-2).
 */
export function buildStandaloneSavedDayReload(
  daySnapshot: SavedDaySnapshot,
  hydratedDay: DayItinerary,
  currentTripConfig: TripConfig
): SavedDayReloadSuccess {
  const targetIso = hydratedDay.dateIso || daySnapshot.sourceDateIso || getTodayIso();
  const { center, bounds } = computeStandaloneDayGeography(
    hydratedDay,
    currentTripConfig.destinationCenter
  );

  const standaloneDay: DayItinerary = {
    ...hydratedDay,
    dayNumber: 1,
    dateIso: targetIso,
    date: formatItalianDayLabel(targetIso),
    weekday: getWeekdayFromIso(targetIso),
  };

  const nextConfig = normalizeTripConfig({
    ...currentTripConfig,
    title: daySnapshot.name,
    destination: daySnapshot.destination || currentTripConfig.destination,
    destinationCenter: center,
    destinationBounds: bounds,
    customPolygon: undefined,
    dailyAnchors: undefined,
    excludedPlaceIds: undefined,
    variationSeed: 0,
    areaType: 'city',
    startDate: targetIso,
    endDate: targetIso,
    daysCount: 1,
    dayOverrides: daySnapshot.dayOverride ? { [targetIso]: daySnapshot.dayOverride } : {},
  });

  return {
    ok: true,
    nextConfig,
    nextItineraries: [standaloneDay],
    targetDayNumber: 1,
  };
}

/**
 * Replaces an existing day in the active trip with a saved day snapshot.
 * Deletes any pre-existing per-day override on the target date when the snapshot has none (R4-MAL-2).
 */
export function buildReplaceSavedDayReload(
  daySnapshot: SavedDaySnapshot,
  hydratedDay: DayItinerary,
  currentTripConfig: TripConfig,
  currentItineraries: DayItinerary[],
  targetDayIndex: number
): SavedDayReloadResult {
  const targetIdx = Math.max(0, Math.min(currentItineraries.length - 1, targetDayIndex));
  const existingTarget = currentItineraries[targetIdx];
  if (!existingTarget) {
    return { ok: false, reason: 'INVALID_TARGET_DAY', maxDays: MAX_TRIP_DAYS };
  }

  const nextOverrides = { ...(currentTripConfig.dayOverrides || {}) };
  if (daySnapshot.dayOverride) {
    nextOverrides[existingTarget.dateIso] = daySnapshot.dayOverride;
  } else {
    delete nextOverrides[existingTarget.dateIso];
  }

  const nextConfig: TripConfig = {
    ...currentTripConfig,
    dayOverrides: nextOverrides,
  };

  const replacedDay: DayItinerary = {
    ...hydratedDay,
    dayNumber: existingTarget.dayNumber,
    dateIso: existingTarget.dateIso,
    date: existingTarget.date,
    weekday: existingTarget.weekday,
    color: existingTarget.color,
  };

  const nextItineraries = currentItineraries.map((d, idx) =>
    idx === targetIdx ? recalculateDayTimes(replacedDay, nextConfig) : d
  );

  return {
    ok: true,
    nextConfig,
    nextItineraries,
    targetDayNumber: existingTarget.dayNumber,
  };
}

/**
 * Appends a saved day snapshot to the end of the active trip.
 * Enforces the 30-day maximum trip span coherently across `tripConfig` and `itineraries` (R4-MAL-2).
 */
export function buildAppendSavedDayReload(
  daySnapshot: SavedDaySnapshot,
  hydratedDay: DayItinerary,
  currentTripConfig: TripConfig,
  currentItineraries: DayItinerary[]
): SavedDayReloadResult {
  if (currentItineraries.length >= MAX_TRIP_DAYS) {
    return { ok: false, reason: 'MAX_DAYS_EXCEEDED', maxDays: MAX_TRIP_DAYS };
  }

  const nextDateIso =
    currentItineraries.length > 0
      ? addDaysIso(
          currentItineraries[currentItineraries.length - 1].dateIso || currentTripConfig.endDate,
          1
        )
      : currentTripConfig.startDate || getTodayIso();

  const effectiveStartDate = currentTripConfig.startDate || nextDateIso;
  if (getInclusiveDaysCount(effectiveStartDate, nextDateIso) > MAX_TRIP_DAYS) {
    return { ok: false, reason: 'MAX_DAYS_EXCEEDED', maxDays: MAX_TRIP_DAYS };
  }

  const nextDayNum = currentItineraries.length + 1;
  const nextOverrides = { ...(currentTripConfig.dayOverrides || {}) };
  if (daySnapshot.dayOverride) {
    nextOverrides[nextDateIso] = daySnapshot.dayOverride;
  } else {
    delete nextOverrides[nextDateIso];
  }

  const nextConfig = normalizeTripConfig({
    ...currentTripConfig,
    startDate: effectiveStartDate,
    endDate: nextDateIso,
    daysCount: nextDayNum,
    dayOverrides: nextOverrides,
  });

  const appendedDay: DayItinerary = recalculateDayTimes(
    {
      ...hydratedDay,
      dayNumber: nextDayNum,
      dateIso: nextDateIso,
      date: formatItalianDayLabel(nextDateIso),
      weekday: getWeekdayFromIso(nextDateIso),
    },
    nextConfig
  );

  return {
    ok: true,
    nextConfig,
    nextItineraries: [...currentItineraries, appendedDay],
    targetDayNumber: nextDayNum,
  };
}
