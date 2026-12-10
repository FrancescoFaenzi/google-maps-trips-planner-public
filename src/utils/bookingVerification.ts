import { BookingStatusLevel, BookingVerification, SavedPlace } from '../types/trip';
import { isInherentlyOpenPublicPlace } from '../shared/bookingRules';
import { CodedAppError } from '../shared/errorCodes';

export const BOOKING_CACHE_TTL_DAYS = 14;

/**
 * Strictly validates an external URL to http:// or https:// only.
 */
export function sanitizeExternalUrl(raw?: string | null): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return undefined;
    return parsed.toString();
  } catch {
    return undefined;
  }
}

export function extractDomainLabel(url?: string): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return undefined;
  }
}

export function buildBookingCacheKey(place: SavedPlace): string {
  if (place.googlePlaceId) return `gpid:${place.googlePlaceId}`;
  const normTitle = (place.title || '').toLowerCase().trim().replace(/\s+/g, ' ');
  return `geo:${normTitle}|${place.lat.toFixed(3)},${place.lng.toFixed(3)}`;
}

export function isBookingVerificationFresh(
  verification?: BookingVerification | null,
  ttlDays: number = BOOKING_CACHE_TTL_DAYS
): boolean {
  if (!verification || !verification.verifiedAt) return false;
  // User manual overrides never expire automatically
  if (verification.source === 'manual') return true;
  const ts = Date.parse(verification.verifiedAt);
  if (!Number.isFinite(ts)) return false;
  const ageMs = Date.now() - ts;
  return ageMs >= 0 && ageMs <= ttlDays * 24 * 60 * 60 * 1000;
}

function isOpenPublicSpacePlace(place: SavedPlace): boolean {
  return isInherentlyOpenPublicPlace({
    title: place.title,
    category: place.category,
    primaryPlaceType: place.primaryPlaceType,
    googlePlaceTypes: place.googlePlaceTypes,
  });
}

/**
 * Returns the best clickable link for ANY place, even when no reservation is needed:
 * 1) Verified direct booking URL (if official website inspection found a ticketing/booking link)
 * 2) Official websiteUrl (from Google Places API New `websiteURI`)
 * 3) Official Google Maps URI (`googleMapsUrl`)
 * 4) Coordinate/title fallback on Google Maps
 */
export function resolvePlacePrimaryLink(
  place: SavedPlace,
  cachedVerification?: BookingVerification | null
): {
  href: string;
  label: string;
  domain?: string;
  isOfficialWebsite: boolean;
} {
  const officialWebsite = sanitizeExternalUrl(place.websiteUrl);
  const bookingUrl = sanitizeExternalUrl(cachedVerification?.bookingUrl);

  if (bookingUrl && bookingUrl !== officialWebsite) {
    return {
      href: bookingUrl,
      label: 'Sito prenotazione',
      domain: extractDomainLabel(bookingUrl),
      isOfficialWebsite: true,
    };
  }

  if (officialWebsite) {
    return {
      href: officialWebsite,
      label: 'Sito ufficiale',
      domain: extractDomainLabel(officialWebsite),
      isOfficialWebsite: true,
    };
  }

  if (bookingUrl) {
    return {
      href: bookingUrl,
      label: 'Sito luogo',
      domain: extractDomainLabel(bookingUrl),
      isOfficialWebsite: true,
    };
  }

  const mapsUrl =
    sanitizeExternalUrl(place.googleMapsUrl) ||
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
      place.address ? `${place.title}, ${place.address}` : `${place.lat},${place.lng}`
    )}`;

  return {
    href: mapsUrl,
    label: 'Scheda Google Maps',
    domain: 'google.com/maps',
    isOfficialWebsite: false,
  };
}

export interface TrafficLightMeta {
  status: BookingStatusLevel;
  shortLabel: string;
  dotClass: string;
  badgeClass: string;
  ringClass: string;
}

export function getBookingTrafficLightMeta(status: BookingStatusLevel): TrafficLightMeta {
  switch (status) {
    case 'mandatory':
      return {
        status: 'mandatory',
        shortLabel: 'Obbligo prenotare',
        dotClass: 'bg-rose-600',
        badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
        ringClass: 'ring-rose-500/30',
      };
    case 'recommended':
      return {
        status: 'recommended',
        shortLabel: 'Meglio prenotare',
        dotClass: 'bg-amber-400',
        badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
        ringClass: 'ring-amber-400/30',
      };
    case 'not_needed':
      return {
        status: 'not_needed',
        shortLabel: 'Non serve prenotare',
        dotClass: 'bg-emerald-500',
        badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
        ringClass: 'ring-emerald-500/30',
      };
    case 'unknown':
    default:
      return {
        status: 'unknown',
        shortLabel: 'No info su prenotazione',
        dotClass: 'bg-slate-400',
        badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
        ringClass: 'ring-slate-400/30',
      };
  }
}

/**
 * Resolves the effective booking status for EVERY stop with a guaranteed 4-color traffic light:
 * 1) Manual user override (`source === 'manual'`)
 * 2) Fresh deterministic official-website check (`source === 'website_check'`)
 * 3) Automatic Google Places API (New) signals (`isReservable`, open public place types)
 * 4) Honest 'unknown' (Gray) fallback so we never falsely say Green!
 */
export function resolveEffectiveBookingInfo(
  place: SavedPlace,
  bookingCache: Record<string, BookingVerification>
): {
  verification: BookingVerification;
  isWebsiteChecked: boolean;
  isManual: boolean;
  bookingLink: string;
  bookingDomain?: string;
} {
  const cacheKey = buildBookingCacheKey(place);
  const cached = bookingCache[cacheKey] || place.bookingVerification || null;
  const freshCached = cached && isBookingVerificationFresh(cached) ? cached : null;
  const primary = resolvePlacePrimaryLink(place, freshCached);

  if (freshCached && (freshCached.source === 'manual' || freshCached.source === 'website_check')) {
    const safeBookingUrl = sanitizeExternalUrl(freshCached.bookingUrl) || primary.href;
    return {
      verification: {
        ...freshCached,
        bookingUrl: safeBookingUrl,
        sourceDomain: freshCached.sourceDomain || extractDomainLabel(safeBookingUrl),
      },
      isWebsiteChecked: freshCached.source === 'website_check',
      isManual: freshCached.source === 'manual',
      bookingLink: safeBookingUrl,
      bookingDomain: freshCached.sourceDomain || extractDomainLabel(safeBookingUrl),
    };
  }

  // Automatic Google Places API signals
  const safeUrl = sanitizeExternalUrl(place.websiteUrl) || primary.href;
  const isFood =
    place.role === 'food' ||
    place.category === 'Food & Drink' ||
    place.category === 'Cafe & Bakery';
  const isMuseum = place.category === 'Culture & Museum';

  if (place.isReservable === true) {
    const reason = isFood
      ? 'Google Places segnala prenotazione tavolo disponibile; consigliata.'
      : isMuseum
      ? 'Prenotabile secondo Google Places; verifica fasce orarie dal sito.'
      : 'Google Places segnala possibilità di prenotazione anticipata.';
    return {
      verification: {
        status: 'recommended',
        reason,
        bookingUrl: safeUrl,
        sourceDomain: extractDomainLabel(safeUrl),
        source: 'places_api',
        verifiedAt: place.enrichedAt || new Date().toISOString(),
      },
      isWebsiteChecked: false,
      isManual: false,
      bookingLink: safeUrl,
      bookingDomain: extractDomainLabel(safeUrl),
    };
  }

  if (place.isReservable === false && isFood) {
    return {
      verification: {
        status: 'not_needed',
        reason: 'Google Places indica accesso libero senza prenotazione.',
        bookingUrl: safeUrl,
        sourceDomain: extractDomainLabel(safeUrl),
        source: 'places_api',
        verifiedAt: place.enrichedAt || new Date().toISOString(),
      },
      isWebsiteChecked: false,
      isManual: false,
      bookingLink: safeUrl,
      bookingDomain: extractDomainLabel(safeUrl),
    };
  }

  if (isOpenPublicSpacePlace(place)) {
    return {
      verification: {
        status: 'not_needed',
        reason: 'Spazio pubblico aperto, nessuna prenotazione richiesta.',
        bookingUrl: safeUrl,
        sourceDomain: extractDomainLabel(safeUrl),
        source: 'places_api',
        verifiedAt: place.enrichedAt || new Date().toISOString(),
      },
      isWebsiteChecked: false,
      isManual: false,
      bookingLink: safeUrl,
      bookingDomain: extractDomainLabel(safeUrl),
    };
  }

  return {
    verification: {
      status: 'unknown',
      reason: place.websiteUrl
        ? 'Prenotazione non confermata da Google Places: avvia verifica sito ufficiale.'
        : 'Nessun dato certo su prenotazione: controlla dal link luogo.',
      bookingUrl: safeUrl,
      sourceDomain: extractDomainLabel(safeUrl),
      source: 'places_api',
      verifiedAt: place.enrichedAt || new Date().toISOString(),
    },
    isWebsiteChecked: false,
    isManual: false,
    bookingLink: safeUrl,
    bookingDomain: extractDomainLabel(safeUrl),
  };
}

export function buildManualBookingOverride(
  place: SavedPlace,
  status: BookingStatusLevel,
  existingBookingUrl?: string
): BookingVerification {
  const safeUrl =
    sanitizeExternalUrl(existingBookingUrl) ||
    sanitizeExternalUrl(place.websiteUrl) ||
    sanitizeExternalUrl(place.googleMapsUrl);
  const reason =
    status === 'mandatory'
      ? 'Impostato manualmente: prenotazione obbligatoria.'
      : status === 'recommended'
      ? 'Impostato manualmente: consigliato prenotare.'
      : status === 'not_needed'
      ? 'Impostato manualmente: nessuna prenotazione necessaria.'
      : 'Impostato manualmente: da verificare.';
  return {
    status,
    reason,
    bookingUrl: safeUrl,
    sourceDomain: extractDomainLabel(safeUrl),
    source: 'manual',
    verifiedAt: new Date().toISOString(),
  };
}

/**
 * Calls our non-AI server endpoint to deterministically inspect the official websiteURI
 * (combined with Google Places metadata) for ticketing/reservation requirements.
 */
export async function requestDeterministicBookingCheck(
  place: SavedPlace,
  destination: string
): Promise<BookingVerification> {
  const resp = await fetch('/api/verify-booking', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: place.title,
      address: place.address || '',
      destination,
      category: place.category,
      websiteUrl: sanitizeExternalUrl(place.websiteUrl),
      isReservable: place.isReservable,
      primaryPlaceType: place.primaryPlaceType,
      googlePlaceTypes: place.googlePlaceTypes,
    }),
  });

  const payload = await resp.json();
  if (!resp.ok || !payload.ok || !payload.verification) {
    throw new CodedAppError(
      payload.errorCode || 'BOOKING_VERIFY_FAILED',
      payload.error || 'Impossibile completare la verifica sul sito ufficiale.'
    );
  }

  const v = payload.verification as BookingVerification;
  const safeUrl = sanitizeExternalUrl(v.bookingUrl) || sanitizeExternalUrl(place.websiteUrl);
  return {
    status: v.status,
    reason: v.reason,
    bookingUrl: safeUrl,
    sourceDomain: v.sourceDomain || extractDomainLabel(safeUrl),
    source: v.source === 'website_check' ? 'website_check' : 'places_api',
    verifiedAt: v.verifiedAt || new Date().toISOString(),
  };
}
