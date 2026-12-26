import {
  AnchorLocation,
  AnchorStopKind,
  DailyAnchorsConfig,
  ItineraryStop,
  SavedPlace,
} from '../types/trip';

export interface ResolvedMiddayBreak {
  enabled: boolean;
  targetTime: string;
  durationMinutes: number;
  location: AnchorLocation | null;
  usesBase: boolean;
}

export interface ResolvedDailyAnchors {
  baseLocation: AnchorLocation | null;
  startEnabled: boolean;
  startLocation: AnchorLocation | null;
  startUsesBase: boolean;
  middayBreak: ResolvedMiddayBreak;
  endEnabled: boolean;
  endLocation: AnchorLocation | null;
  endUsesBase: boolean;
  hasAnyActiveAnchor: boolean;
  hasDayAnchorOverride: boolean;
}

export const DEFAULT_MIDDAY_BREAK_TIME = '15:00';
export const DEFAULT_MIDDAY_BREAK_DURATION = 60;

export function isAnchorStop(stop: Pick<ItineraryStop, 'anchorKind'>): boolean {
  return Boolean(stop.anchorKind);
}

export function getAnchorKindLabel(kind: AnchorStopKind): string {
  switch (kind) {
    case 'morning_start':
      return 'Partenza mattutina';
    case 'midday_break':
      return 'Sosta intermedia';
    case 'evening_return':
      return 'Rientro serale';
  }
}

export function hasCustomAnchorsOverride(ov?: DailyAnchorsConfig): boolean {
  if (!ov) return false;
  if (ov.baseLocation !== undefined) return true;
  if (ov.startEnabled !== undefined) return true;
  if (ov.startLocation !== undefined) return true;
  if (ov.endEnabled !== undefined) return true;
  if (ov.endLocation !== undefined) return true;
  if (ov.middayBreak) {
    if (
      ov.middayBreak.enabled !== undefined ||
      ov.middayBreak.targetTime !== undefined ||
      ov.middayBreak.durationMinutes !== undefined ||
      ov.middayBreak.location !== undefined
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Resolves the effective morning start, optional midday break, and evening return
 * by merging global defaults with optional per-day overrides.
 *
 * Inheritance rules:
 * - Setting a global baseLocation populates start, midday (when enabled), and end by default.
 * - Changing a day's baseLocation updates all slots of that day that don't have an explicit per-day slot location.
 * - Setting a slot location to `null` explicitly resets that slot back to the effective baseLocation.
 */
export function resolveEffectiveAnchors(
  globalAnchors?: DailyAnchorsConfig,
  dayAnchors?: DailyAnchorsConfig
): ResolvedDailyAnchors {
  const hasDayBaseOverride = dayAnchors?.baseLocation !== undefined;
  const effectiveBase: AnchorLocation | null = hasDayBaseOverride
    ? dayAnchors?.baseLocation ?? null
    : globalAnchors?.baseLocation ?? null;

  // --- Morning Start ---
  let startLocation: AnchorLocation | null = null;
  let startUsesBase = true;
  if (dayAnchors?.startLocation !== undefined) {
    if (dayAnchors.startLocation) {
      startLocation = dayAnchors.startLocation;
      startUsesBase = false;
    } else {
      startLocation = effectiveBase;
      startUsesBase = true;
    }
  } else if (hasDayBaseOverride) {
    startLocation = effectiveBase;
    startUsesBase = true;
  } else if (globalAnchors?.startLocation) {
    startLocation = globalAnchors.startLocation;
    startUsesBase = false;
  } else {
    startLocation = effectiveBase;
    startUsesBase = true;
  }

  const rawStartEnabled =
    dayAnchors?.startEnabled !== undefined
      ? dayAnchors.startEnabled
      : globalAnchors?.startEnabled !== undefined
      ? globalAnchors.startEnabled
      : Boolean(startLocation);
  const startEnabled = Boolean(rawStartEnabled && startLocation);

  // --- Midday Break ---
  const targetTime =
    dayAnchors?.middayBreak?.targetTime ||
    globalAnchors?.middayBreak?.targetTime ||
    DEFAULT_MIDDAY_BREAK_TIME;
  const durationMinutes = Math.max(
    15,
    Math.min(
      240,
      dayAnchors?.middayBreak?.durationMinutes ??
        globalAnchors?.middayBreak?.durationMinutes ??
        DEFAULT_MIDDAY_BREAK_DURATION
    )
  );

  let middayLocation: AnchorLocation | null = null;
  let middayUsesBase = true;
  if (dayAnchors?.middayBreak?.location !== undefined) {
    if (dayAnchors.middayBreak.location) {
      middayLocation = dayAnchors.middayBreak.location;
      middayUsesBase = false;
    } else {
      middayLocation = effectiveBase;
      middayUsesBase = true;
    }
  } else if (hasDayBaseOverride) {
    middayLocation = effectiveBase;
    middayUsesBase = true;
  } else if (globalAnchors?.middayBreak?.location) {
    middayLocation = globalAnchors.middayBreak.location;
    middayUsesBase = false;
  } else {
    middayLocation = effectiveBase;
    middayUsesBase = true;
  }

  const rawMiddayEnabled =
    dayAnchors?.middayBreak?.enabled !== undefined
      ? dayAnchors.middayBreak.enabled
      : globalAnchors?.middayBreak?.enabled ?? false;
  const middayEnabled = Boolean(rawMiddayEnabled && middayLocation);

  // --- Evening Return ---
  let endLocation: AnchorLocation | null = null;
  let endUsesBase = true;
  if (dayAnchors?.endLocation !== undefined) {
    if (dayAnchors.endLocation) {
      endLocation = dayAnchors.endLocation;
      endUsesBase = false;
    } else {
      endLocation = effectiveBase;
      endUsesBase = true;
    }
  } else if (hasDayBaseOverride) {
    endLocation = effectiveBase;
    endUsesBase = true;
  } else if (globalAnchors?.endLocation) {
    endLocation = globalAnchors.endLocation;
    endUsesBase = false;
  } else {
    endLocation = effectiveBase;
    endUsesBase = true;
  }

  const rawEndEnabled =
    dayAnchors?.endEnabled !== undefined
      ? dayAnchors.endEnabled
      : globalAnchors?.endEnabled !== undefined
      ? globalAnchors.endEnabled
      : Boolean(endLocation);
  const endEnabled = Boolean(rawEndEnabled && endLocation);

  return {
    baseLocation: effectiveBase,
    startEnabled,
    startLocation,
    startUsesBase,
    middayBreak: {
      enabled: middayEnabled,
      targetTime,
      durationMinutes,
      location: middayLocation,
      usesBase: middayUsesBase,
    },
    endEnabled,
    endLocation,
    endUsesBase,
    hasAnyActiveAnchor: startEnabled || middayEnabled || endEnabled,
    hasDayAnchorOverride: hasCustomAnchorsOverride(dayAnchors),
  };
}

export function anchorLocationToSavedPlace(
  anchor: AnchorLocation,
  kind: AnchorStopKind
): SavedPlace {
  const safeLat = Number.isFinite(anchor.lat) ? anchor.lat : 0;
  const safeLng = Number.isFinite(anchor.lng) ? anchor.lng : 0;
  const stableSuffix = anchor.savedPlaceId
    ? anchor.savedPlaceId
    : anchor.googlePlaceId
    ? anchor.googlePlaceId.slice(0, 18)
    : `${safeLat.toFixed(5)}_${safeLng.toFixed(5)}`;

  const mapsUrl =
    anchor.googleMapsUrl ||
    (anchor.googlePlaceId
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
          anchor.label
        )}&query_place_id=${encodeURIComponent(anchor.googlePlaceId)}`
      : `https://www.google.com/maps/search/?api=1&query=${safeLat},${safeLng}`);

  return {
    id: `anchor-${kind}-${stableSuffix}`,
    title: anchor.label,
    address: anchor.address || `${safeLat.toFixed(5)}, ${safeLng.toFixed(5)}`,
    lat: safeLat,
    lng: safeLng,
    category: 'Other',
    role: 'lodging',
    customIcon: 'hotel',
    googlePlaceId: anchor.googlePlaceId,
    googleMapsUrl: mapsUrl,
    votes: {},
    listIds: [],
    listNames: [],
    isCustomAdded: true,
  };
}

export function savedPlaceToAnchorLocation(place: SavedPlace): AnchorLocation {
  return {
    label: place.title,
    address: place.address || `${place.lat.toFixed(5)}, ${place.lng.toFixed(5)}`,
    lat: place.lat,
    lng: place.lng,
    googlePlaceId: place.googlePlaceId,
    savedPlaceId: place.id,
    googleMapsUrl: place.googleMapsUrl,
    source: 'saved',
  };
}

export function areCloseCoords(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
  thresholdMeters = 45
): boolean {
  const dLat = (b.lat - a.lat) * 111320;
  const dLng = (b.lng - a.lng) * 111320 * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
  return Math.hypot(dLat, dLng) <= thresholdMeters;
}

export function isPlaceMatchingAnchor(
  place: Pick<SavedPlace, 'id' | 'lat' | 'lng'>,
  anchor: AnchorLocation | null | undefined
): boolean {
  if (!anchor) return false;
  if (anchor.savedPlaceId && anchor.savedPlaceId === place.id) return true;
  if (
    Number.isFinite(place.lat) &&
    Number.isFinite(place.lng) &&
    Number.isFinite(anchor.lat) &&
    Number.isFinite(anchor.lng)
  ) {
    return areCloseCoords(place, anchor, 25);
  }
  return false;
}

export function isStopActive(stop: Pick<ItineraryStop, 'removedState'>): boolean {
  return !stop.removedState;
}

export function isNumberedSightseeingStop(
  stop: Pick<ItineraryStop, 'anchorKind' | 'removedState' | 'isHypothesis'>
): boolean {
  return !stop.anchorKind && !stop.removedState && !stop.isHypothesis;
}

export function isStopIncludedInRoute(
  stop: Pick<ItineraryStop, 'removedState' | 'isHypothesis' | 'overlapsWithStopTitle'>
): boolean {
  return !stop.removedState && !(stop.isHypothesis && stop.overlapsWithStopTitle);
}

export function computeDayStopDisplayNumbers(stops: ItineraryStop[]): number[] {
  let seq = 0;
  return stops.map((s) => (isNumberedSightseeingStop(s) ? ++seq : 0));
}

export function countSightseeingStops(stops: ItineraryStop[]): number {
  return stops.filter((s) => isNumberedSightseeingStop(s)).length;
}

export function formatAnchorsSummary(resolved: ResolvedDailyAnchors): string {
  if (!resolved.hasAnyActiveAnchor) {
    return 'Nessun punto base impostato';
  }
  const parts: string[] = [];
  if (resolved.startEnabled && resolved.startLocation) {
    parts.push(`Partenza: ${resolved.startLocation.label}`);
  }
  if (resolved.middayBreak.enabled && resolved.middayBreak.location) {
    parts.push(
      `Sosta ${resolved.middayBreak.targetTime} (${resolved.middayBreak.durationMinutes}m): ${resolved.middayBreak.location.label}`
    );
  }
  if (resolved.endEnabled && resolved.endLocation) {
    if (
      resolved.startEnabled &&
      resolved.startLocation &&
      areCloseCoords(resolved.startLocation, resolved.endLocation)
    ) {
      parts.push('Rientro: stessa base');
    } else {
      parts.push(`Rientro: ${resolved.endLocation.label}`);
    }
  }
  return parts.join(' · ');
}
