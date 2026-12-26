import {
  DayItinerary,
  GroupMember,
  ItineraryStop,
  OpeningStatus,
  PlaceCategory,
  PlaceIconType,
  PlaceRole,
  SavedPlace,
  TripConfig,
} from '../types/trip';
import {
  calculateDistanceMeters,
  formatDistance,
  getPlaceVoteStatus,
} from './tripOptimizer';
import {
  evaluatePlaceOpening,
  getWeekdayFromIso,
  timeStrToMinutes,
} from './openingHours';

export interface PlaceCategoryOption {
  category: PlaceCategory;
  label: string;
  shortLabel: string;
  defaultRole: PlaceRole;
  defaultIcon: PlaceIconType;
  defaultDurationMinutes: number;
}

export const PLACE_CATEGORY_OPTIONS: PlaceCategoryOption[] = [
  {
    category: 'Sightseeing',
    label: 'Monumento & Attrazione',
    shortLabel: 'Attrazione',
    defaultRole: 'attraction',
    defaultIcon: 'camera',
    defaultDurationMinutes: 60,
  },
  {
    category: 'Culture & Museum',
    label: 'Museo & Cultura',
    shortLabel: 'Museo & Cultura',
    defaultRole: 'attraction',
    defaultIcon: 'museum',
    defaultDurationMinutes: 105,
  },
  {
    category: 'Food & Drink',
    label: 'Ristorante & Cucina',
    shortLabel: 'Ristorante',
    defaultRole: 'food',
    defaultIcon: 'burger',
    defaultDurationMinutes: 75,
  },
  {
    category: 'Cafe & Bakery',
    label: 'Caffè, Bar & Pasticceria',
    shortLabel: 'Caffè & Bar',
    defaultRole: 'food',
    defaultIcon: 'croissant',
    defaultDurationMinutes: 40,
  },
  {
    category: 'Nature & Outdoors',
    label: 'Natura & Parchi',
    shortLabel: 'Natura & Parchi',
    defaultRole: 'attraction',
    defaultIcon: 'flag',
    defaultDurationMinutes: 60,
  },
  {
    category: 'Viewpoint',
    label: 'Belvedere & Panorama',
    shortLabel: 'Panorama',
    defaultRole: 'attraction',
    defaultIcon: 'camera',
    defaultDurationMinutes: 45,
  },
  {
    category: 'Shopping & Nightlife',
    label: 'Negozi, Mercati & Locali',
    shortLabel: 'Negozi & Locali',
    defaultRole: 'attraction',
    defaultIcon: 'bag',
    defaultDurationMinutes: 60,
  },
  {
    category: 'Other',
    label: 'Altro luogo',
    shortLabel: 'Altro',
    defaultRole: 'attraction',
    defaultIcon: 'bookmark',
    defaultDurationMinutes: 60,
  },
];

export function getCategoryMeta(category: PlaceCategory): PlaceCategoryOption {
  return (
    PLACE_CATEGORY_OPTIONS.find((opt) => opt.category === category) ||
    PLACE_CATEGORY_OPTIONS[0]
  );
}

export function getCategoryItalianLabel(category: PlaceCategory): string {
  return getCategoryMeta(category).label;
}

/**
 * Infers the best default PlaceCategory, PlaceRole, icon, and dwell duration from Google Places API (New) types.
 */
export function inferCategoryAndRoleFromGooglePlace(
  primaryType?: string | null,
  types?: string[] | null,
  title?: string
): PlaceCategoryOption {
  const allTypes = [
    (primaryType || '').toLowerCase(),
    ...(Array.isArray(types) ? types.map((t) => String(t).toLowerCase()) : []),
  ].filter(Boolean);
  const joined = `${allTypes.join(' ')} ${(title || '').toLowerCase()}`;

  if (
    allTypes.some((t) =>
      ['museum', 'art_gallery', 'cultural_center', 'historical_place', 'performing_arts_theater', 'library'].includes(t)
    ) ||
    /\b(museo|mus[eé]e|museum|galleria|galerie|gallery|fondazione|fondation)\b/i.test(joined)
  ) {
    return getCategoryMeta('Culture & Museum');
  }

  if (
    allTypes.some((t) =>
      ['cafe', 'coffee_shop', 'bakery', 'pastry_shop', 'tea_house', 'ice_cream_shop', 'dessert_shop'].includes(t)
    ) ||
    /\b(caf[eé]|caff[eè]|bakery|boulangerie|p[aâ]tisserie|pasticceria|gelateria)\b/i.test(joined)
  ) {
    return getCategoryMeta('Cafe & Bakery');
  }

  if (
    allTypes.some((t) =>
      [
        'restaurant',
        'bistro',
        'trattoria',
        'pizzeria',
        'steak_house',
        'seafood_restaurant',
        'italian_restaurant',
        'french_restaurant',
        'japanese_restaurant',
        'fine_dining_restaurant',
        'brunch_restaurant',
        'wine_bar',
        'bar',
        'pub',
        'cocktail_bar',
      ].includes(t)
    ) ||
    allTypes.some((t) => t.endsWith('_restaurant')) ||
    /\b(ristorante|trattoria|osteria|bistrot?|brasserie|pizzeria|enoteca|wine bar)\b/i.test(joined)
  ) {
    return getCategoryMeta('Food & Drink');
  }

  if (
    allTypes.some((t) =>
      ['observation_deck', 'scenic_spot', 'viewpoint'].includes(t)
    ) ||
    /\b(belvedere|belv[eé]d[eè]re|viewpoint|panorama|terrazza panoramica)\b/i.test(joined)
  ) {
    return getCategoryMeta('Viewpoint');
  }

  if (
    allTypes.some((t) =>
      ['park', 'national_park', 'botanical_garden', 'garden', 'hiking_area', 'beach', 'natural_feature', 'zoo'].includes(t)
    ) ||
    /\b(parco|parc|park|giardino|jardin|garden|bosco|villa )\b/i.test(joined)
  ) {
    return getCategoryMeta('Nature & Outdoors');
  }

  if (
    allTypes.some((t) =>
      [
        'shopping_mall',
        'department_store',
        'market',
        'book_store',
        'clothing_store',
        'boutique',
        'night_club',
        'gift_shop',
        'store',
      ].includes(t)
    ) ||
    /\b(mercato|march[eé]|market|boutique|libreria|librairie|galleries? lafayette)\b/i.test(joined)
  ) {
    return getCategoryMeta('Shopping & Nightlife');
  }

  return getCategoryMeta('Sightseeing');
}

function normalizeTitleKey(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Checks whether a Google Maps place already exists in the user's Saved Places (by googlePlaceId or <35m + similar title).
 */
export function findMatchingSavedPlace(
  allPlaces: SavedPlace[],
  googlePlaceId?: string,
  title?: string,
  lat?: number,
  lng?: number
): SavedPlace | null {
  if (googlePlaceId) {
    const byGid = allPlaces.find((p) => p.googlePlaceId && p.googlePlaceId === googlePlaceId);
    if (byGid) return byGid;
  }

  const normTarget = title ? normalizeTitleKey(title) : '';
  if (typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng)) {
    for (const p of allPlaces) {
      if (p.needsGeocoding) continue;
      const dist = calculateDistanceMeters(lat, lng, p.lat, p.lng);
      if (dist <= 35 && normTarget) {
        const normP = normalizeTitleKey(p.title);
        if (normP === normTarget || normP.includes(normTarget) || normTarget.includes(normP)) {
          return p;
        }
      }
      if (dist <= 12 && normTarget && normTarget.split(' ')[0] === normalizeTitleKey(p.title).split(' ')[0]) {
        return p;
      }
    }
  }

  return null;
}

export interface RankedStopAlternative {
  place: SavedPlace;
  distanceFromCurrentMeters: number;
  detourMeters: number;
  openingStatus: OpeningStatus;
  openingSummary: string;
  scheduledInOtherDayNumber?: number;
  sameCategory: boolean;
  reasonText: string;
  score: number;
}

export type AlternativeCategoryFilter = 'same_category' | 'all' | PlaceCategory;

export interface RankStopAlternativesParams {
  day: DayItinerary;
  stop: ItineraryStop;
  prevActiveStop: ItineraryStop | null;
  nextActiveStop: ItineraryStop | null;
  areaPlaces: SavedPlace[];
  itineraries: DayItinerary[];
  members: GroupMember[];
  config: TripConfig;
  categoryFilter: AlternativeCategoryFilter;
  includeScheduledInOtherDays?: boolean;
  limit?: number;
}

function getEffectiveAlternativeCategory(stop: ItineraryStop): PlaceCategory {
  if (stop.mealSlot === 'breakfast') return 'Cafe & Bakery';
  if (stop.mealSlot === 'lunch' || stop.mealSlot === 'dinner') return 'Food & Drink';
  return stop.place.category;
}

function matchesCategoryGroup(candidate: SavedPlace, targetCat: PlaceCategory, mealSlot?: ItineraryStop['mealSlot']): boolean {
  if (candidate.category === targetCat) return true;
  if (mealSlot === 'aperitivo') {
    return candidate.category === 'Food & Drink' || candidate.category === 'Cafe & Bakery' || candidate.role === 'food';
  }
  if (mealSlot === 'breakfast') {
    return candidate.category === 'Cafe & Bakery';
  }
  if (mealSlot === 'lunch' || mealSlot === 'dinner') {
    return candidate.category === 'Food & Drink';
  }
  if (targetCat === 'Sightseeing' || targetCat === 'Viewpoint') {
    return candidate.category === 'Sightseeing' || candidate.category === 'Viewpoint';
  }
  return false;
}

/**
 * Deterministically ranks alternative Saved Places inside the active trip perimeter for replacing a specific stop.
 * Prioritizes: same category (default), open status at that day & arrival time, low geographic detour,
 * not already scheduled in the trip, and group preference alignment.
 */
export function rankStopAlternatives(params: RankStopAlternativesParams): RankedStopAlternative[] {
  const {
    day,
    stop,
    prevActiveStop,
    nextActiveStop,
    areaPlaces,
    itineraries,
    members,
    config,
    categoryFilter,
    includeScheduledInOtherDays = false,
    limit = 24,
  } = params;

  const weekday = typeof day.weekday === 'number' ? day.weekday : getWeekdayFromIso(day.dateIso);
  const arrivalMins = timeStrToMinutes(stop.arrivalTime || day.startTime || '10:00');
  const targetCat = getEffectiveAlternativeCategory(stop);
  const excludedSet = new Set(config.excludedPlaceIds || []);
  const enabledListSet =
    config.enabledListIds && config.enabledListIds.length > 0
      ? new Set(config.enabledListIds)
      : null;

  // Map active placeIds across current day & other days
  const activeInThisDay = new Set<string>();
  const scheduledOtherDayByPlaceId = new Map<string, number>();

  for (const d of itineraries) {
    for (const st of d.stops) {
      if (st.removedState || st.anchorKind) continue;
      if (d.dayNumber === day.dayNumber) {
        activeInThisDay.add(st.placeId);
      } else if (!scheduledOtherDayByPlaceId.has(st.placeId)) {
        scheduledOtherDayByPlaceId.set(st.placeId, d.dayNumber);
      }
    }
  }

  // Group preference sets (canonical must-see status is derived from place.votes via getPlaceVoteStatus)
  const preferredCats = new Set<PlaceCategory>();
  for (const m of members) {
    (m.interests || []).forEach((c) => preferredCats.add(c));
  }

  // Direct distance between prev & next to measure true detour
  const basePrevNextDist =
    prevActiveStop && nextActiveStop
      ? calculateDistanceMeters(
          prevActiveStop.place.lat,
          prevActiveStop.place.lng,
          nextActiveStop.place.lat,
          nextActiveStop.place.lng
        )
      : 0;

  const results: RankedStopAlternative[] = [];

  for (const cand of areaPlaces) {
    if (cand.needsGeocoding) continue;
    if (cand.id === stop.placeId) continue;
    if (activeInThisDay.has(cand.id)) continue;
    if (excludedSet.has(cand.id)) continue;
    if (cand.businessStatus === 'CLOSED_PERMANENTLY' || cand.businessStatus === 'CLOSED_TEMPORARILY') {
      continue;
    }
    if (cand.role === 'utility' || cand.role === 'logistics' || cand.role === 'lodging') {
      continue;
    }
    if (
      enabledListSet &&
      !cand.isCustomAdded &&
      cand.listIds &&
      cand.listIds.length > 0 &&
      !cand.listIds.some((id) => enabledListSet.has(id))
    ) {
      continue;
    }

    const otherDayNum = scheduledOtherDayByPlaceId.get(cand.id);
    if (otherDayNum !== undefined && !includeScheduledInOtherDays) {
      continue;
    }

    const sameCategory = matchesCategoryGroup(cand, targetCat, stop.mealSlot);

    if (categoryFilter === 'same_category' && !sameCategory) continue;
    if (
      categoryFilter !== 'same_category' &&
      categoryFilter !== 'all' &&
      cand.category !== categoryFilter
    ) {
      continue;
    }

    const candDuration = cand.suggestedDurationMinutes || stop.durationMinutes || 60;
    const openEval = evaluatePlaceOpening(cand, weekday, arrivalMins, candDuration);

    // Exclude places confirmed CLOSED at this exact weekday & slot time in automatic recommendations
    if (openEval.status === 'closed') {
      continue;
    }

    const distFromCurrent = calculateDistanceMeters(
      stop.place.lat,
      stop.place.lng,
      cand.lat,
      cand.lng
    );

    let detourMeters = distFromCurrent;
    if (prevActiveStop && nextActiveStop) {
      const via =
        calculateDistanceMeters(prevActiveStop.place.lat, prevActiveStop.place.lng, cand.lat, cand.lng) +
        calculateDistanceMeters(cand.lat, cand.lng, nextActiveStop.place.lat, nextActiveStop.place.lng);
      detourMeters = Math.max(0, via - basePrevNextDist);
    } else if (prevActiveStop) {
      detourMeters = calculateDistanceMeters(
        prevActiveStop.place.lat,
        prevActiveStop.place.lng,
        cand.lat,
        cand.lng
      );
    } else if (nextActiveStop) {
      detourMeters = calculateDistanceMeters(
        cand.lat,
        cand.lng,
        nextActiveStop.place.lat,
        nextActiveStop.place.lng
      );
    }

    // Group votes
    let voteBonus = 0;
    const votes = cand.votes || {};
    for (const v of Object.values(votes)) {
      if (v === 'yes') voteBonus += 8;
      if (v === 'no') voteBonus -= 18;
    }

    const isMustSee = getPlaceVoteStatus(cand, members) === 'must_see';

    let score = 0;
    score += sameCategory ? 36 : 0;
    score += openEval.status === 'open' ? 28 : 6; // verified open beats unknown
    score += Math.max(-45, 42 - distFromCurrent / 95);
    score += Math.max(-35, 30 - detourMeters / 130);
    score += (cand.rating ? (cand.rating - 3.8) * 10 : 0);
    score += isMustSee ? 20 : 0;
    score += preferredCats.has(cand.category) ? 6 : 0;
    score += Math.min(12, Math.max(0, ((cand.listIds?.length || 1) - 1) * 6));
    score += voteBonus;
    if (otherDayNum !== undefined) {
      score -= 40;
    }

    const parts: string[] = [];
    if (sameCategory) parts.push('Stessa categoria');
    parts.push(`a ${formatDistance(distFromCurrent)}`);
    if (openEval.status === 'open') {
      parts.push('Aperto');
    } else {
      parts.push('Orari non verificati');
    }
    if (isMustSee) {
      parts.push('Must-see');
    }

    results.push({
      place: cand,
      distanceFromCurrentMeters: distFromCurrent,
      detourMeters,
      openingStatus: openEval.status,
      openingSummary: openEval.summary,
      scheduledInOtherDayNumber: otherDayNum,
      sameCategory,
      reasonText: parts.join(' · '),
      score,
    });
  }

  results.sort((a, b) => b.score - a.score);
  return results.slice(0, limit);
}

export interface DayHypothesisCandidate {
  place: SavedPlace;
  distanceFromDayCenterMeters: number;
  scheduledInOtherDayNumber?: number;
  reasonText: string;
  score: number;
}

/**
 * Deterministically lists Saved Places within the active trip area that lack official Google Maps
 * opening hours ("Orari non verificati"), ranked by proximity to the day's itinerary centroid & preferences.
 * Never returns closed places, utility/logistics/lodging, or stops already active in this day.
 */
export function getDayUnverifiedHypotheses(params: {
  day: DayItinerary;
  areaPlaces: SavedPlace[];
  itineraries: DayItinerary[];
  members: GroupMember[];
  config: TripConfig;
  limit?: number;
}): DayHypothesisCandidate[] {
  const { day, areaPlaces, itineraries, members, config, limit = 18 } = params;

  const excludedSet = new Set(config.excludedPlaceIds || []);
  const enabledListSet =
    config.enabledListIds && config.enabledListIds.length > 0
      ? new Set(config.enabledListIds)
      : null;

  const activeInThisDay = new Set<string>();
  const scheduledOtherDay = new Map<string, number>();

  for (const d of itineraries) {
    for (const st of d.stops) {
      if (st.removedState || st.anchorKind) continue;
      if (d.dayNumber === day.dayNumber) {
        activeInThisDay.add(st.placeId);
      } else if (!scheduledOtherDay.has(st.placeId)) {
        scheduledOtherDay.set(st.placeId, d.dayNumber);
      }
    }
  }

  // Compute day's active stops centroid (fallback to destinationCenter)
  const activeDayStops = day.stops.filter((s) => !s.removedState);
  let refLat = config.destinationCenter.lat;
  let refLng = config.destinationCenter.lng;
  if (activeDayStops.length > 0) {
    refLat = activeDayStops.reduce((acc, s) => acc + s.place.lat, 0) / activeDayStops.length;
    refLng = activeDayStops.reduce((acc, s) => acc + s.place.lng, 0) / activeDayStops.length;
  }

  const preferredCats = new Set<PlaceCategory>();
  for (const m of members) {
    (m.interests || []).forEach((c) => preferredCats.add(c));
  }

  const out: DayHypothesisCandidate[] = [];

  for (const p of areaPlaces) {
    if (p.needsGeocoding) continue;
    if (activeInThisDay.has(p.id)) continue;
    if (excludedSet.has(p.id)) continue;
    if (p.businessStatus === 'CLOSED_PERMANENTLY' || p.businessStatus === 'CLOSED_TEMPORARILY') {
      continue;
    }
    if (p.role === 'utility' || p.role === 'logistics' || p.role === 'lodging') continue;
    if (p.isOpen24Hours) continue;
    if (p.openingPeriods && p.openingPeriods.length > 0) continue; // Has official Google Maps hours

    if (
      enabledListSet &&
      !p.isCustomAdded &&
      p.listIds &&
      p.listIds.length > 0 &&
      !p.listIds.some((id) => enabledListSet.has(id))
    ) {
      continue;
    }

    const dist = calculateDistanceMeters(refLat, refLng, p.lat, p.lng);
    const otherDayNum = scheduledOtherDay.get(p.id);

    const isMustSee = getPlaceVoteStatus(p, members) === 'must_see';

    let score = Math.max(-40, 45 - dist / 140);
    if (isMustSee) score += 28;
    if (preferredCats.has(p.category)) score += 8;
    if (p.rating) score += (p.rating - 3.8) * 8;
    if (otherDayNum !== undefined) score -= 30;

    const parts: string[] = [getCategoryMeta(p.category).shortLabel, `a ${formatDistance(dist)}`];
    if (isMustSee) parts.push('Must-see');

    out.push({
      place: p,
      distanceFromDayCenterMeters: dist,
      scheduledInOtherDayNumber: otherDayNum,
      reasonText: parts.join(' · '),
      score,
    });
  }

  out.sort((a, b) => b.score - a.score);
  return out.slice(0, limit);
}
