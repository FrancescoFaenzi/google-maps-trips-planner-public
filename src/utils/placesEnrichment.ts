import { SavedPlace } from '../types/trip';
import { extractOpeningPeriods } from './openingHours';
import { sanitizeExternalUrl } from './bookingVerification';

export const PLACES_ENRICHMENT_FIELDS = [
  'id',
  'displayName',
  'formattedAddress',
  'location',
  'rating',
  'userRatingCount',
  'priceLevel',
  'regularOpeningHours',
  'businessStatus',
  'googleMapsURI',
  'websiteURI',
  'isReservable',
  'servesVegetarianFood',
  'primaryType',
  'types',
] as const;

/**
 * Normalizes Google Places API (New) `priceLevel` values (enum string or integer) to 0..4.
 */
export function parseGooglePriceLevel(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw;
  }
  const map: Record<string, number> = {
    FREE: 0,
    PRICE_LEVEL_FREE: 0,
    INEXPENSIVE: 1,
    PRICE_LEVEL_INEXPENSIVE: 1,
    MODERATE: 2,
    PRICE_LEVEL_MODERATE: 2,
    EXPENSIVE: 3,
    PRICE_LEVEL_EXPENSIVE: 3,
    VERY_EXPENSIVE: 4,
    PRICE_LEVEL_VERY_EXPENSIVE: 4,
  };
  return typeof raw === 'string' && raw in map ? map[raw] : undefined;
}

const inFlightEnrichments = new Map<string, Promise<SavedPlace | null>>();

export interface EnrichPlaceOptions {
  /** Optional fallback bias when geocoding a coordinate-less place */
  fallbackLocationBias?: { center: { lat: number; lng: number }; radius: number };
  /** Include location override for coordinate-less places (needsGeocoding) */
  resolveCoordinates?: boolean;
}

export interface ExtractedGooglePlaceMetadata {
  googlePlaceId?: string;
  displayName?: string;
  formattedAddress?: string;
  lat?: number;
  lng?: number;
  rating?: number;
  userRatingsTotal?: number;
  priceLevel?: number;
  openingHoursText?: string[];
  openingPeriods?: SavedPlace['openingPeriods'];
  isOpen24Hours: boolean;
  businessStatus?: string;
  googleMapsUrl?: string;
  websiteUrl?: string;
  isReservable?: boolean;
  servesVegetarianFood?: boolean;
  primaryPlaceType?: string;
  googlePlaceTypes?: string[];
}

/**
 * Single canonical mapper from Google Places API (New) Place object to normalized app metadata.
 */
export function extractGooglePlaceMetadata(rawPlace: unknown): ExtractedGooglePlaceMetadata {
  const match = (rawPlace || {}) as Record<string, unknown>;
  const loc = match.location as { lat?: (() => number) | number; lng?: (() => number) | number } | undefined;
  const lat =
    loc && typeof loc.lat === 'function'
      ? loc.lat()
      : typeof loc?.lat === 'number'
      ? loc.lat
      : undefined;
  const lng =
    loc && typeof loc.lng === 'function'
      ? loc.lng()
      : typeof loc?.lng === 'number'
      ? loc.lng
      : undefined;

  const parsedHours = extractOpeningPeriods(
    match.regularOpeningHours as google.maps.places.OpeningHours | null | undefined
  );

  return {
    googlePlaceId: typeof match.id === 'string' && match.id ? match.id : undefined,
    displayName: typeof match.displayName === 'string' && match.displayName ? match.displayName : undefined,
    formattedAddress:
      typeof match.formattedAddress === 'string' && match.formattedAddress
        ? match.formattedAddress
        : undefined,
    lat: typeof lat === 'number' && Number.isFinite(lat) ? lat : undefined,
    lng: typeof lng === 'number' && Number.isFinite(lng) ? lng : undefined,
    rating: typeof match.rating === 'number' ? match.rating : undefined,
    userRatingsTotal:
      typeof match.userRatingCount === 'number' ? match.userRatingCount : undefined,
    priceLevel: parseGooglePriceLevel(match.priceLevel),
    openingHoursText: parsedHours.weekdayDescriptions,
    openingPeriods: parsedHours.periods,
    isOpen24Hours: parsedHours.isOpen24Hours,
    businessStatus:
      typeof match.businessStatus === 'string' && match.businessStatus
        ? match.businessStatus
        : undefined,
    googleMapsUrl: sanitizeExternalUrl(
      typeof match.googleMapsURI === 'string' ? match.googleMapsURI : undefined
    ),
    websiteUrl: sanitizeExternalUrl(
      typeof match.websiteURI === 'string' ? match.websiteURI : undefined
    ),
    isReservable: typeof match.isReservable === 'boolean' ? match.isReservable : undefined,
    servesVegetarianFood:
      typeof match.servesVegetarianFood === 'boolean' ? match.servesVegetarianFood : undefined,
    primaryPlaceType:
      typeof match.primaryType === 'string' && match.primaryType ? match.primaryType : undefined,
    googlePlaceTypes: Array.isArray(match.types) ? match.types.map(String) : undefined,
  };
}

/**
 * Single centralized Google Places API (New) enrichment function with in-flight deduplication.
 * Prevents duplicate API billing when multiple UI flows try to enrich the same place concurrently.
 */
export async function enrichSavedPlaceWithGooglePlaces(
  placesLib: google.maps.PlacesLibrary,
  place: SavedPlace,
  options: EnrichPlaceOptions = {}
): Promise<SavedPlace | null> {
  const existing = inFlightEnrichments.get(place.id);
  if (existing) {
    return existing;
  }

  const run = (async (): Promise<SavedPlace | null> => {
    try {
      const hasCoords = !place.needsGeocoding && !(place.lat === 0 && place.lng === 0);
      const textQuery = options.resolveCoordinates
        ? place.rawQuery || `${place.title} ${place.address || ''}`.trim()
        : place.address
        ? `${place.title}, ${place.address}`
        : place.title;

      const request: google.maps.places.SearchByTextRequest = {
        textQuery,
        fields: [...PLACES_ENRICHMENT_FIELDS],
        maxResultCount: 1,
        ...(hasCoords
          ? {
              locationBias: {
                center: { lat: place.lat, lng: place.lng },
                radius: 250,
              },
            }
          : options.fallbackLocationBias
          ? { locationBias: options.fallbackLocationBias }
          : {}),
      };

      const { places: found } = await placesLib.Place.searchByText(request);
      if (!found || found.length === 0) {
        return null;
      }

      const meta = extractGooglePlaceMetadata(found[0]);
      if (options.resolveCoordinates && (meta.lat === undefined || meta.lng === undefined)) {
        return null;
      }

      return {
        ...place,
        lat: options.resolveCoordinates && meta.lat !== undefined ? meta.lat : place.lat,
        lng: options.resolveCoordinates && meta.lng !== undefined ? meta.lng : place.lng,
        needsGeocoding: options.resolveCoordinates ? false : place.needsGeocoding,
        address: meta.formattedAddress || place.address,
        googlePlaceId: meta.googlePlaceId || place.googlePlaceId,
        rating: meta.rating ?? place.rating,
        userRatingsTotal: meta.userRatingsTotal ?? place.userRatingsTotal,
        priceLevel: meta.priceLevel ?? place.priceLevel,
        openingHoursText: meta.openingHoursText || place.openingHoursText,
        openingPeriods: meta.openingPeriods !== undefined ? meta.openingPeriods : place.openingPeriods,
        isOpen24Hours: meta.isOpen24Hours,
        businessStatus: meta.businessStatus || place.businessStatus,
        googleMapsUrl: meta.googleMapsUrl || place.googleMapsUrl,
        websiteUrl: meta.websiteUrl || place.websiteUrl,
        isReservable: meta.isReservable ?? place.isReservable,
        servesVegetarianFood: meta.servesVegetarianFood ?? place.servesVegetarianFood,
        primaryPlaceType: meta.primaryPlaceType || place.primaryPlaceType,
        googlePlaceTypes: meta.googlePlaceTypes || place.googlePlaceTypes,
        isEnriched: true,
        enrichedAt: new Date().toISOString(),
      };
    } catch {
      return null;
    }
  })();

  inFlightEnrichments.set(place.id, run);
  try {
    return await run;
  } finally {
    inFlightEnrichments.delete(place.id);
  }
}

export interface EnrichmentPoolOptions extends EnrichPlaceOptions {
  concurrency?: number;
  shouldAbort?: () => boolean;
  onPlaceDone?: (updated: SavedPlace | null, completedCount: number, total: number) => void;
}

/**
 * Bounded-concurrency worker pool for enriching multiple SavedPlaces in parallel
 * (replaces slow serial loops while staying polite with Google Places API quotas).
 */
export async function enrichPlacesPoolWithConcurrency(
  placesLib: google.maps.PlacesLibrary,
  candidates: SavedPlace[],
  options: EnrichmentPoolOptions = {}
): Promise<SavedPlace[]> {
  const total = candidates.length;
  if (total === 0) return [];

  const concurrency = Math.max(1, Math.min(options.concurrency ?? 4, total));
  let cursor = 0;
  let completed = 0;
  const updatedList: SavedPlace[] = [];

  const worker = async () => {
    while (cursor < total) {
      if (options.shouldAbort?.()) return;
      const target = candidates[cursor++];
      const updated = await enrichSavedPlaceWithGooglePlaces(placesLib, target, options);
      if (options.shouldAbort?.()) return;
      completed++;
      if (updated) {
        updatedList.push(updated);
      }
      options.onPlaceDone?.(updated, completed, total);
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  return updatedList;
}
