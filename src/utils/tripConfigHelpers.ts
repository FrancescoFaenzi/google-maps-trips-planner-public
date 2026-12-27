import { AnchorLocation, BoundingBox, DailyAnchorsConfig, DayItinerary, TripConfig } from '../types/trip';
import { DEFAULT_DAILY_PACE_CONFIG } from './optimizer/groupScoring';
import {
  DEFAULT_HYBRID_OPTIONS,
  deriveTravelModeFromOptions,
  normalizeAllowedTransitOptions,
} from './optimizer/transitAndConfig';
import {
  addDaysIso,
  clampEndDate,
  getInclusiveDaysCount,
  getTodayIso,
} from './openingHours';
import { normalizeTimeWindow } from './timeWindow';
import {
  normalizeFixedStops,
  normalizeLockedDayDates,
  normalizeLockedStopDurations,
} from './fixedStops';
import { AnchorSlotTarget } from '../components/DailyAnchorsPanel';
import { AppLanguage } from '../i18n/LanguageContext';

export function applyAnchorLocationPatch(
  current: DailyAnchorsConfig | undefined,
  slot: AnchorSlotTarget,
  location: AnchorLocation
): DailyAnchorsConfig {
  if (slot === 'base') {
    const hadBase = Boolean(current?.baseLocation);
    return {
      ...(current || {}),
      baseLocation: location,
      startEnabled: hadBase ? current?.startEnabled ?? true : true,
      endEnabled: hadBase ? current?.endEnabled ?? true : true,
    };
  }
  if (slot === 'start') {
    return {
      ...(current || {}),
      startLocation: location,
      startEnabled: true,
    };
  }
  if (slot === 'midday') {
    return {
      ...(current || {}),
      middayBreak: {
        ...(current?.middayBreak || {}),
        enabled: true,
        targetTime: current?.middayBreak?.targetTime || '15:00',
        durationMinutes: current?.middayBreak?.durationMinutes ?? 60,
        location,
      },
    };
  }
  return {
    ...(current || {}),
    endLocation: location,
    endEnabled: true,
  };
}

export function getAnchorSlotName(slot: AnchorSlotTarget, lang: AppLanguage): string {
  switch (slot) {
    case 'base':
      return lang === 'en' ? 'Trip base' : 'Base del soggiorno';
    case 'start':
      return lang === 'en' ? 'Morning departure' : 'Partenza al mattino';
    case 'midday':
      return lang === 'en' ? 'Midday break' : 'Sosta intermedia';
    case 'end':
      return lang === 'en' ? 'Evening return' : 'Rientro serale';
  }
}

export function createInitialTripConfig(): TripConfig {
  const startDate = getTodayIso();
  const endDate = addDaysIso(startDate, 3);
  return {
    title: 'Il mio Viaggio',
    destination: 'Parigi',
    destinationCenter: { lat: 48.8566, lng: 2.3522 },
    areaType: 'city',
    daysCount: 4,
    startDate,
    endDate,
    startTime: '08:30',
    endTime: '21:30',
    travelMode: 'HYBRID',
    allowedTransitOptions: [...DEFAULT_HYBRID_OPTIONS],
    groupPace: 'moderate',
    dailyPaceConfig: { ...DEFAULT_DAILY_PACE_CONFIG },
    discoveryMode: 'balanced',
    includeBreakfastWindow: true,
    includeLunchWindow: true,
    includeAperitivoWindow: true,
    includeDinnerWindow: true,
    fixedStops: [],
    lockedDayDates: [],
    lockedStopDurations: {},
    dayOverrides: {},
  };
}

export function normalizeTripConfig(raw: TripConfig): TripConfig {
  const startDate = raw.startDate || getTodayIso();
  const fallbackEnd = addDaysIso(startDate, Math.max(1, raw.daysCount || 4) - 1);
  const endDate = clampEndDate(startDate, raw.endDate || fallbackEnd);
  const daysCount = getInclusiveDaysCount(startDate, endDate);
  const normalizedOptions = normalizeAllowedTransitOptions(
    raw.travelMode,
    raw.allowedTransitOptions
  );
  const normWin = normalizeTimeWindow(raw.startTime, raw.endTime);
  const baseDefaults = createInitialTripConfig();
  const validCenter =
    raw.destinationCenter &&
    Number.isFinite(raw.destinationCenter.lat) &&
    Number.isFinite(raw.destinationCenter.lng)
      ? raw.destinationCenter
      : baseDefaults.destinationCenter;
  const validBounds =
    raw.destinationBounds &&
    Number.isFinite(raw.destinationBounds.north) &&
    Number.isFinite(raw.destinationBounds.south) &&
    Number.isFinite(raw.destinationBounds.east) &&
    Number.isFinite(raw.destinationBounds.west)
      ? raw.destinationBounds
      : undefined;
  return {
    ...baseDefaults,
    ...raw,
    destination: raw.destination || baseDefaults.destination,
    destinationCenter: validCenter,
    destinationBounds: validBounds,
    startDate,
    endDate,
    daysCount,
    startTime: normWin.startTime,
    endTime: normWin.endTime,
    allowedTransitOptions: normalizedOptions,
    travelMode: deriveTravelModeFromOptions(normalizedOptions),
    fixedStops: normalizeFixedStops(raw.fixedStops),
    lockedDayDates: normalizeLockedDayDates(raw.lockedDayDates),
    lockedStopDurations: normalizeLockedStopDurations(raw.lockedStopDurations),
    dayOverrides: raw.dayOverrides || {},
  };
}

/**
 * Computes a padded geographic bounding box & centroid from a saved day's stops
 * so standalone reloads never inherit the previous trip's bounds or lasso polygon (R3-MAL-1).
 */
export function computeStandaloneDayGeography(
  day: DayItinerary,
  fallbackCenter: { lat: number; lng: number }
): {
  center: { lat: number; lng: number };
  bounds: BoundingBox | undefined;
} {
  const validStops = day.stops
    .map((s) => s.place)
    .filter(
      (p) =>
        Boolean(p) &&
        Number.isFinite(p.lat) &&
        Number.isFinite(p.lng) &&
        !(p.lat === 0 && p.lng === 0)
    );

  if (validStops.length === 0) {
    return { center: fallbackCenter, bounds: undefined };
  }

  let north = -Infinity;
  let south = Infinity;
  let east = -Infinity;
  let west = Infinity;
  let sumLat = 0;
  let sumLng = 0;

  for (const p of validStops) {
    if (p.lat > north) north = p.lat;
    if (p.lat < south) south = p.lat;
    if (p.lng > east) east = p.lng;
    if (p.lng < west) west = p.lng;
    sumLat += p.lat;
    sumLng += p.lng;
  }

  // Pad around stops (minimum ~3.5 km radius) so nearby catalog places remain accessible
  const latPad = Math.max(0.03, (north - south) * 0.25);
  const lngPad = Math.max(0.04, (east - west) * 0.25);

  return {
    center: {
      lat: sumLat / validStops.length,
      lng: sumLng / validStops.length,
    },
    bounds: {
      north: Math.min(85, north + latPad),
      south: Math.max(-85, south - latPad),
      east: Math.min(180, east + lngPad),
      west: Math.max(-180, west - lngPad),
    },
  };
}
