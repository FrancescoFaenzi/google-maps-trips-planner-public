import { SavedPlace } from '../types/trip';

/**
 * Extracts a normalized neighborhood / postal-district key from a place's address
 * (e.g. `75004`, `00186`, `sw1a`, `trastevere`, `le marais`) for district affinity scoring.
 * Returns `null` if no reliable neighborhood/district token can be parsed.
 */
export function extractNeighborhoodKey(place: Pick<SavedPlace, 'address' | 'title'>): string | null {
  const raw = (place.address || '').trim();
  if (!raw) return null;

  // 1. European / US 5-digit postal code (e.g., 75004 Paris, 00186 Roma, 10012 New York, 08002 Barcelona)
  const fiveDigitPostal = raw.match(/\b(\d{5})\b/);
  if (fiveDigitPostal) {
    return `zip:${fiveDigitPostal[1]}`;
  }

  // 2. UK / Canadian / Dutch alphanumeric district prefix (e.g., SW1A, EC2N, W1D, 1012 AB)
  const ukPostal = raw.match(/\b([A-Z]{1,2}\d[A-Z\d]?)\s*\d[A-Z]{2}\b/i);
  if (ukPostal) {
    return `uk:${ukPostal[1].toLowerCase()}`;
  }
  const nlPostal = raw.match(/\b(\d{4})\s?[A-Z]{2}\b/i);
  if (nlPostal) {
    return `nl:${nlPostal[1]}`;
  }

  // 3. Explicit district/ward suffix (e.g. "Shibuya-ku", "4e Arrondissement", "District 1")
  const namedDistrict = raw.match(
    /\b([A-Za-zÀ-ÿ'-]+(?:\s+[A-Za-zÀ-ÿ'-]+)?)\s*(?:arrondissement|district|quarter|quartiere|rione|sestiere|ward|-ku)\b/i
  );
  if (namedDistrict) {
    return `dist:${namedDistrict[1].toLowerCase().trim()}`;
  }

  // 4. Multi-part comma address: use the sub-locality segment between street and city/country
  const parts = raw
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 4) {
    const candidate = parts[1]
      .replace(/\b\d{4,6}\b/g, '')
      .trim()
      .toLowerCase();
    if (candidate.length >= 3 && !/^\d+$/.test(candidate)) {
      return `area:${candidate}`;
    }
  }

  return null;
}

/**
 * Extracts a clean human-readable neighborhood/district label for display in tables and exports.
 */
export function extractNeighborhoodLabel(place: Pick<SavedPlace, 'address' | 'title'>): string {
  const raw = (place.address || '').trim();
  if (!raw) return '';

  const parts = raw
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  // Paris arrondissement label helper: 75001..75020 -> "Paris 4e (75004)"
  const parisZip = raw.match(/\b750(0[1-9]|1\d|20)\b/);
  if (parisZip) {
    const arrNum = Number(parisZip[1]);
    return `${arrNum === 1 ? '1er' : `${arrNum}e`} (${parisZip[0]})`;
  }

  // UK postal district
  const ukPostal = raw.match(/\b([A-Z]{1,2}\d[A-Z\d]?)\s*\d[A-Z]{2}\b/i);
  if (ukPostal) {
    return ukPostal[1].toUpperCase();
  }

  // Generic 5-digit postal + city segment
  for (const part of parts) {
    if (/\b\d{5}\b/.test(part)) {
      return part;
    }
  }

  if (parts.length >= 3) {
    return parts[parts.length - 2];
  }
  return parts[0] || '';
}

/**
 * Checks whether two places share the same parsed neighborhood/district key.
 */
export function areInSameNeighborhood(
  a: Pick<SavedPlace, 'address' | 'title'>,
  b: Pick<SavedPlace, 'address' | 'title'>
): boolean {
  const keyA = extractNeighborhoodKey(a);
  const keyB = extractNeighborhoodKey(b);
  return Boolean(keyA && keyB && keyA === keyB);
}
