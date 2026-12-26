/**
 * Shared deterministic rules for classifying inherently open public spaces
 * that do not require advance reservations. Imported by BOTH frontend and server
 * to guarantee zero classification drift.
 */

export const OPEN_PUBLIC_PLACE_TYPES = new Set([
  'park',
  'national_park',
  'state_park',
  'plaza',
  'town_square',
  'garden',
  'botanical_garden',
  'beach',
  'hiking_area',
  'scenic_spot',
  'bridge',
  'market',
  'flea_market',
  'cemetery',
]);

const TICKETED_PLACE_TYPES = new Set([
  'museum',
  'art_gallery',
  'amusement_park',
  'zoo',
  'aquarium',
  'performing_arts_theater',
]);

export interface OpenPublicSpaceCandidate {
  title: string;
  category: string;
  primaryPlaceType?: string;
  googlePlaceTypes?: string[];
}

export function isInherentlyOpenPublicPlace(input: OpenPublicSpaceCandidate): boolean {
  if (input.primaryPlaceType && OPEN_PUBLIC_PLACE_TYPES.has(input.primaryPlaceType)) {
    return true;
  }

  if (
    Array.isArray(input.googlePlaceTypes) &&
    input.googlePlaceTypes.some((t) => OPEN_PUBLIC_PLACE_TYPES.has(t))
  ) {
    const hasTicketedType = input.googlePlaceTypes.some((t) => TICKETED_PLACE_TYPES.has(t));
    if (!hasTicketedType) return true;
  }

  const titleLower = (input.title || '').toLowerCase();
  if (
    input.category === 'Nature & Outdoors' ||
    input.category === 'Viewpoint' ||
    /\b(piazza|place\s+de|square|parc|parco|giardino|jardin|pont|ponte|bridge|lungomare|promenade|belvedere|viewpoint|spiaggia|beach)\b/i.test(
      titleLower
    )
  ) {
    if (
      !/\b(museo|museum|musée|palazzo|palace|château|castello|torre|tower|galleria|gallery)\b/i.test(
        titleLower
      )
    ) {
      return true;
    }
  }

  return false;
}
