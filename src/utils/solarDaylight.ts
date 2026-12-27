import { SavedPlace } from '../types/trip';

export type SeasonKind = 'spring' | 'summer' | 'autumn' | 'winter';

export type OutdoorScenicKind =
  | 'garden_park'
  | 'viewpoint_scenic'
  | 'outdoor_monument'
  | 'none';

export interface DaylightWindow {
  sunriseMins: number;
  sunsetMins: number;
  solarNoonMins: number;
  morningGoldenEndMins: number;
  eveningGoldenStartMins: number;
  daylightLengthMins: number;
  season: SeasonKind;
}

function getDayOfYear(dateIso: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateIso);
  if (!match) return 172; // fallback mid-June
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const start = Date.UTC(year, 0, 1);
  const current = Date.UTC(year, month - 1, day);
  return Math.max(1, Math.min(366, Math.floor((current - start) / 86400000) + 1));
}

/**
 * Returns meteorological season for a calendar date and latitude (handles Northern & Southern hemispheres).
 */
export function getSeasonForDateAndLat(dateIso: string, lat: number): SeasonKind {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateIso);
  const month = match ? Number(match[2]) : 6;
  const isSouthern = Number.isFinite(lat) && lat < -10;

  let northSeason: SeasonKind;
  if (month >= 3 && month <= 5) northSeason = 'spring';
  else if (month >= 6 && month <= 8) northSeason = 'summer';
  else if (month >= 9 && month <= 11) northSeason = 'autumn';
  else northSeason = 'winter';

  if (!isSouthern) return northSeason;
  switch (northSeason) {
    case 'spring':
      return 'autumn';
    case 'summer':
      return 'winter';
    case 'autumn':
      return 'spring';
    case 'winter':
      return 'summer';
  }
}

/**
 * Deterministic astronomical approximation of local sunrise, sunset, golden hours, and season
 * from latitude and calendar date (YYYY-MM-DD). Zero external APIs required.
 */
export function estimateDaylightWindow(lat: number, dateIso: string): DaylightWindow {
  const safeLat = Number.isFinite(lat) ? Math.max(-66, Math.min(66, lat)) : 45;
  const doy = getDayOfYear(dateIso);
  const season = getSeasonForDateAndLat(dateIso, safeLat);

  // Solar declination angle in radians
  const declRad = (23.44 * Math.PI) / 180 * Math.sin(((2 * Math.PI) / 365) * (doy - 81));
  const latRad = (safeLat * Math.PI) / 180;

  // Standard sunrise/sunset solar zenith = 90.833 deg (accounts for refraction + solar disc)
  const zenithRad = (90.833 * Math.PI) / 180;
  const rawCosH =
    (Math.cos(zenithRad) - Math.sin(latRad) * Math.sin(declRad)) /
    (Math.cos(latRad) * Math.cos(declRad));
  const clampedCosH = Math.max(-0.985, Math.min(0.985, rawCosH));
  const halfDayHours = (Math.acos(clampedCosH) * 180) / Math.PI / 15;
  const halfDayMins = Math.round(halfDayHours * 60);

  // Approximate civil solar noon (includes DST shift in warm months for temperate zones)
  const isTemperate = Math.abs(safeLat) >= 23;
  const dstOffsetMins = isTemperate && (season === 'summer' || season === 'spring') ? 60 : 15;
  const solarNoonMins = 720 + dstOffsetMins;

  const sunriseMins = Math.max(240, Math.min(630, solarNoonMins - halfDayMins));
  const sunsetMins = Math.max(930, Math.min(1380, solarNoonMins + halfDayMins));

  return {
    sunriseMins,
    sunsetMins,
    solarNoonMins,
    morningGoldenEndMins: Math.min(sunsetMins - 60, sunriseMins + 105),
    eveningGoldenStartMins: Math.max(sunriseMins + 60, sunsetMins - 95),
    daylightLengthMins: Math.max(240, sunsetMins - sunriseMins),
    season,
  };
}

const INDOOR_MUSEUM_OR_FOOD_REGEX =
  /\b(museo|museum|mus[eé]e|galleria|gallery|pinacoteca|ristorante|restaurant|trattoria|osteria|bistro|bistrot|brasserie|bar|pub|enoteca|caff[eè]|cafe|caf[eé]|bakery|pasticceria|boulangerie|negozio|boutique|shop|store|mall|teatro|theater|theatre|opera|cinema|catacomb)\b/i;

const GARDEN_PARK_REGEX =
  /\b(parco|park|parc|giardino|giardini|garden|gardens|jardin|jardins|botanic|orto\s+botanico|arboretum|bosco|foresta|forest|bois|villa\s+borghese|villa\s+pamphili|tuileries|luxembourg|buttes-chaumont|monceau|retiro|hyde\s+park|central\s+park|spiaggia|beach|plage|cala|lago|lake|lac|sentiero|trail|riserva|nature|natura|oasi|cascata|waterfall|promenade\s+plant[eé]e|coul[eé]e\s+verte)\b/i;

const VIEWPOINT_SCENIC_REGEX =
  /\b(belvedere|viewpoint|panoram|terrazza|terrace|rooftop|osservatorio|observatory|ponte|bridge|pont|lungofiume|lungomare|waterfront|quai|seine|trocad[eé]ro|montmartre|sacr[eé]-c[oœ]ur|gianicolo|pincio|piazzale\s+michelangelo|mirador|scogliera|cliff|faro|lighthouse|torre\s+eiffel|eiffel\s+tower|arc\s+de\s+triomphe)\b/i;

const OUTDOOR_MONUMENT_REGEX =
  /\b(piazza|place|plaza|square|foro|forum|colosseo|colosseum|anfiteatro|amphitheatre|acropoli|acropolis|rovine|ruins|archeolog|castello|castle|ch[aâ]teau|fortezza|fortress|bastion|mura|walls|borgo|quartiere|district|fontana|fountain|arco|arch|statua|monumento|monument|cimitero\s+monumentale|p[eè]re-lachaise|campidoglio|pantheon)\b/i;

/**
 * Classifies whether a place is an outdoor/scenic experience whose enjoyment depends
 * significantly on natural daylight and season.
 */
export function classifyOutdoorScenicPlace(place: SavedPlace): OutdoorScenicKind {
  const typesText = [place.primaryPlaceType || '', ...(place.googlePlaceTypes || [])]
    .join(' ')
    .toLowerCase();
  const text = `${place.title} ${place.note || ''} ${(place.tags || []).join(' ')} ${typesText}`;

  if (
    place.category === 'Nature & Outdoors' ||
    /\b(park|national_park|botanical_garden|garden|beach|hiking_area|campground|marina|zoo)\b/.test(
      typesText
    ) ||
    GARDEN_PARK_REGEX.test(text)
  ) {
    return 'garden_park';
  }

  if (
    place.category === 'Viewpoint' ||
    /\b(observation_deck|scenic_spot|bridge|pier|lighthouse)\b/.test(typesText) ||
    VIEWPOINT_SCENIC_REGEX.test(text)
  ) {
    return 'viewpoint_scenic';
  }

  // Indoor venues (museums, restaurants, cafes, shops) do not get outdoor daylight bias
  if (
    place.category === 'Culture & Museum' ||
    place.category === 'Food & Drink' ||
    place.category === 'Cafe & Bakery' ||
    place.category === 'Shopping & Nightlife' ||
    INDOOR_MUSEUM_OR_FOOD_REGEX.test(text)
  ) {
    return 'none';
  }

  if (
    /\b(historical_landmark|monument|plaza|archaeological_site|castle|fortress|cemetery|fountain)\b/.test(
      typesText
    ) ||
    OUTDOOR_MONUMENT_REGEX.test(text)
  ) {
    return 'outdoor_monument';
  }

  return 'none';
}

/**
 * Scores how suitable a given time slot `[slotStartMins, slotStartMins + durationMins]` is
 * for an outdoor/scenic place on `dateIso`, maximizing daylight and seasonal natural beauty.
 * Returns a score roughly in `[-120, +90]` (0 for non-outdoor places).
 */
export function scoreOutdoorTimeSlot(
  place: SavedPlace,
  dateIso: string,
  slotStartMins: number,
  durationMins: number = 60
): number {
  const kind = classifyOutdoorScenicPlace(place);
  if (kind === 'none') return 0;

  const daylight = estimateDaylightWindow(place.lat, dateIso);
  const slotEndMins = slotStartMins + Math.max(15, durationMins);
  const slotMidMins = (slotStartMins + slotEndMins) / 2;

  const overlapDaylight = Math.max(
    0,
    Math.min(slotEndMins, daylight.sunsetMins) - Math.max(slotStartMins, daylight.sunriseMins)
  );
  const daylightRatio = overlapDaylight / Math.max(15, slotEndMins - slotStartMins);

  // Completely dark / after sunset
  if (daylightRatio <= 0.1) {
    if (kind === 'garden_park') return -115;
    if (kind === 'viewpoint_scenic') return -90;
    return -65;
  }

  // Mostly dark
  if (daylightRatio < 0.55) {
    if (kind === 'garden_park') return -70;
    if (kind === 'viewpoint_scenic') return -45;
    return -35;
  }

  // Full / strong daylight — score by outdoor type and season
  const overlapEveningGolden = Math.max(
    0,
    Math.min(slotEndMins, daylight.sunsetMins) -
      Math.max(slotStartMins, daylight.eveningGoldenStartMins)
  );
  const overlapMorningGolden = Math.max(
    0,
    Math.min(slotEndMins, daylight.morningGoldenEndMins) -
      Math.max(slotStartMins, daylight.sunriseMins)
  );
  const inSummerPeakHeat =
    daylight.season === 'summer' && slotMidMins >= 750 && slotMidMins <= 930; // 12:30 - 15:30

  if (kind === 'garden_park') {
    let score = 42;
    if (daylight.season === 'summer') {
      if (inSummerPeakHeat) {
        score -= 48; // Avoid harsh midday heat in summer parks/gardens
      } else if (slotMidMins < 705) {
        score += 28; // Fresh morning light in summer
      } else if (slotStartMins >= 960 && slotEndMins <= daylight.sunsetMins) {
        score += 32; // Pleasant late afternoon / golden hour
      }
    } else if (daylight.season === 'winter') {
      // In winter, maximize brightest warmest hours (10:30 - 14:45) well before early sunset
      if (slotMidMins >= 630 && slotEndMins <= daylight.sunsetMins - 25) {
        score += 30;
      } else if (slotEndMins > daylight.sunsetMins - 20) {
        score -= 25;
      }
    } else {
      // Spring / Autumn: lovely throughout daylight, extra bonus for soft light
      score += 18;
      if (overlapEveningGolden >= 20 || overlapMorningGolden >= 20) {
        score += 14;
      }
    }
    return score;
  }

  if (kind === 'viewpoint_scenic') {
    let score = 34;
    if (overlapEveningGolden >= 20 && slotEndMins <= daylight.sunsetMins + 15) {
      score += 52; // Peak golden-hour panorama beauty
    } else if (overlapMorningGolden >= 20 || (slotMidMins >= 540 && slotMidMins <= 690)) {
      score += 26; // Crisp clear morning visibility
    } else if (inSummerPeakHeat) {
      score -= 18; // Harsh glare/haze in summer midday
    } else if (daylight.season === 'winter' && slotEndMins <= daylight.sunsetMins - 15) {
      score += 24;
    }
    return score;
  }

  // outdoor_monument
  let score = 24;
  if (overlapEveningGolden >= 20) score += 24;
  else if (overlapMorningGolden >= 20) score += 16;
  if (inSummerPeakHeat) score -= 18;
  return score;
}

/**
 * Returns whether an outdoor/scenic place is better scheduled in morning or afternoon
 * on a given date (e.g., viewpoints in golden hour afternoon, winter gardens early while bright).
 */
export function getPreferredOutdoorSlot(
  place: SavedPlace,
  dateIso: string
): 'morning' | 'afternoon' | 'either' {
  const kind = classifyOutdoorScenicPlace(place);
  if (kind === 'none') return 'either';
  const daylight = estimateDaylightWindow(place.lat, dateIso);

  const morningScore = scoreOutdoorTimeSlot(place, dateIso, 600, 75); // ~10:00
  // In winter, afternoon slot shifts earlier (~14:15) while still light; in summer ~16:30
  const afternoonRef = daylight.season === 'winter' ? 855 : daylight.season === 'summer' ? 990 : 930;
  const afternoonScore = scoreOutdoorTimeSlot(place, dateIso, afternoonRef, 75);

  if (morningScore - afternoonScore >= 14) return 'morning';
  if (afternoonScore - morningScore >= 14) return 'afternoon';
  return 'either';
}
