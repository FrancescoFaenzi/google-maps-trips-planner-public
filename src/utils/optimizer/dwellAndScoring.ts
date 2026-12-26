import {
  GroupMember,
  HybridTransportOption,
  SavedPlace,
  TravelDiscoveryMode,
  TravelMode,
  TravelPace,
  TripConfig,
} from '../../types/trip';
import {
  getDayOpenIntervals,
  isEnrichmentFresh,
  isPlacePermanentlyOrTempClosed,
} from '../openingHours';
import {
  computeGroupScore,
  deriveGroupProfile,
  getPlaceVoteStatus,
  isPlaceInFavorites,
  isPlaceInWantToGo,
} from './groupScoring';
import {
  calculateDistanceMeters,
  formatDuration,
  normalizeAllowedTransitOptions,
  resolveTripDateRange,
} from './transitAndConfig';

export interface RoutingProfile {
  targetRadiusMeters: number;
  hardPenaltyRadiusMeters: number;
  preferDenseWalkablePockets: boolean;
  useProgressiveSweep: boolean;
}

export interface CategoryPools {
  poolSource: SavedPlace[];
  museumPool: SavedPlace[];
  monumentPool: SavedPlace[];
  restaurantPool: SavedPlace[];
  cafePool: SavedPlace[];
  barPool: SavedPlace[];
  shopPool: SavedPlace[];
  naturePool: SavedPlace[];
}

export function getCategoryDwellTimeMinutes(
  place: SavedPlace,
  pace: TravelPace = 'moderate'
): {
  durationMinutes: number;
  categoryLabel: string;
  rationale: string;
} {
  let baseMinutes = place.suggestedDurationMinutes;

  if (!baseMinutes) {
    switch (place.category) {
      case 'Culture & Museum':
        baseMinutes = 110;
        break;
      case 'Sightseeing':
        baseMinutes = 60;
        break;
      case 'Food & Drink':
        baseMinutes = 75;
        break;
      case 'Cafe & Bakery':
        baseMinutes = 35;
        break;
      case 'Viewpoint':
        baseMinutes = 35;
        break;
      case 'Nature & Outdoors':
        baseMinutes = 80;
        break;
      case 'Shopping & Nightlife':
        baseMinutes = 55;
        break;
      default:
        baseMinutes = 45;
    }
  }

  let finalMins = baseMinutes;
  if (pace === 'relaxed') finalMins = Math.round(baseMinutes * 1.25);
  else if (pace === 'packed') finalMins = Math.round(baseMinutes * 0.8);

  finalMins = Math.max(15, Math.round(finalMins / 5) * 5);

  const paceNote =
    pace === 'relaxed'
      ? 'ritmo rilassato'
      : pace === 'packed'
      ? 'ritmo intenso'
      : 'ritmo bilanciato';

  let rationale = `${finalMins}m per ${place.category.toLowerCase()} (${paceNote})`;
  if (place.category === 'Culture & Museum') {
    rationale = `Visita museo / mostra (${formatDuration(finalMins)}, ${paceNote})`;
  } else if (place.category === 'Food & Drink') {
    rationale = `Pasto / degustazione (${formatDuration(finalMins)}, ${paceNote})`;
  } else if (place.category === 'Cafe & Bakery') {
    rationale = `Pausa caffè / pasticceria (${finalMins}m)`;
  } else if (place.category === 'Viewpoint') {
    rationale = `Punto panoramico e foto (${finalMins}m)`;
  } else if (place.category === 'Nature & Outdoors') {
    rationale = `Natura, parco o spiaggia (${formatDuration(finalMins)}, ${paceNote})`;
  } else if (place.category === 'Sightseeing') {
    rationale = `Esplorazione monumento / borgo (${formatDuration(finalMins)}, ${paceNote})`;
  }

  return { durationMinutes: finalMins, categoryLabel: place.category, rationale };
}

export function classifyPlaceType(place: SavedPlace): {
  isMuseum: boolean;
  isMonument: boolean;
  isRestaurant: boolean;
  isCafe: boolean;
  isBar: boolean;
  isShop: boolean;
  isNature: boolean;
} {
  const cat = place.category;
  const listLabels = (place.listNames || []).join(' ').toLowerCase();
  const tags = (place.tags || []).join(' ').toLowerCase();
  const title = place.title.toLowerCase();
  const note = (place.note || '').toLowerCase();
  const text = `${title} ${note} ${tags}`;

  const isMuseum =
    cat === 'Culture & Museum' ||
    place.customIcon === 'museum' ||
    /\b(museo|museum|mus[eé]e|galleria|gallery|pinacoteca|fondazione|catacomb)\b/i.test(text);

  const isNature =
    cat === 'Nature & Outdoors' ||
    cat === 'Viewpoint' ||
    /\b(parco|park|giardino|garden|jardin|spiaggia|beach|plage|cala|grotta|cave|monte|lago|belvedere|viewpoint|panoram|scogliera|flysch|sentiero|riserva)\b/i.test(
      text
    );

  const isCafe =
    cat === 'Cafe & Bakery' ||
    place.customIcon === 'croissant' ||
    place.customIcon === 'coffee' ||
    listLabels.includes('colazion') ||
    /\b(colazione|bakery|boulangerie|pasticceria|p[aâ]tisserie|caff[eè]|cafe|caf[eé]|coffee|brunch|gelateria|forno)\b/i.test(
      text
    );

  const isBar =
    place.customIcon === 'wine' ||
    listLabels.includes('vino') ||
    /\b(enoteca|wine\s*bar|bar\s*[àa]\s*vin|cantina|winery|cocktail|pub|birreria|aperitivo|vermuteria|bodega)\b/i.test(
      text
    );

  const isShop =
    cat === 'Shopping & Nightlife' ||
    place.customIcon === 'bag' ||
    listLabels.includes('negoz') ||
    /\b(negozio|boutique|shop|store|mercato|market|march[eé]|libreria|bookstore|vintage|artigianato)\b/i.test(
      text
    );

  const isRestaurant =
    ((cat === 'Food & Drink' ||
      place.role === 'food' ||
      listLabels.includes('ristorant') ||
      listLabels.includes('gastro')) &&
      !isBar &&
      !isCafe) ||
    place.customIcon === 'meat' ||
    place.customIcon === 'burger' ||
    /\b(ristorante|restaurant|trattoria|osteria|bistro|bistrot|brasserie|pizzeria|taverna|sushi|ramen|tapas|gastronomia|steak|burger|seafood|ostriche|huitri)\b/i.test(
      text
    );

  const isMonument =
    cat === 'Sightseeing' ||
    (!isMuseum &&
      !isNature &&
      !isCafe &&
      !isBar &&
      !isShop &&
      !isRestaurant &&
      place.role === 'attraction');

  return { isMuseum, isMonument, isRestaurant, isCafe, isBar, isShop, isNature };
}

/**
 * Selects a balanced set of candidate places in the active destination that need
 * opening-hours verification via Google Places API (New), capped smartly to protect free tier.
 */
export function selectOpeningHoursCandidates(
  places: SavedPlace[],
  members: GroupMember[],
  config: TripConfig
): SavedPlace[] {
  const enabledListSet =
    config.enabledListIds && config.enabledListIds.length > 0
      ? new Set(config.enabledListIds)
      : null;

  const dateIsos = resolveTripDateRange(config);
  const maxCandidates = Math.min(65, Math.max(20, dateIsos.length * 12));
  const discoveryMode = config.discoveryMode || 'balanced';

  const unverifiedEligible = places.filter((p) => {
    if (p.needsGeocoding) return false;
    if (p.role === 'utility' || p.role === 'logistics' || p.role === 'lodging') return false;
    if (enabledListSet && p.listIds && p.listIds.length > 0) {
      if (!p.listIds.some((id) => enabledListSet.has(id))) return false;
    }
    if (isEnrichmentFresh(p)) return false;
    return true;
  });

  if (unverifiedEligible.length <= maxCandidates) {
    return unverifiedEligible;
  }

  const groupProfile = deriveGroupProfile(members);
  const scored = unverifiedEligible
    .map((p) => ({
      place: p,
      score: computeGroupScore(p, members, discoveryMode, groupProfile),
      cls: classifyPlaceType(p),
    }))
    .sort((a, b) => b.score - a.score);

  const buckets: Array<typeof scored> = [
    scored.filter((s) => s.cls.isMuseum),
    scored.filter((s) => s.cls.isMonument),
    scored.filter((s) => s.cls.isRestaurant),
    scored.filter((s) => s.cls.isCafe),
    scored.filter((s) => s.cls.isBar),
    scored.filter((s) => s.cls.isShop),
    scored.filter((s) => s.cls.isNature),
  ];

  // Round-robin across categories so museums, dining, cafes, bars, shops, and sights all get checked
  const selected: SavedPlace[] = [];
  const seen = new Set<string>();
  const cursors = buckets.map(() => 0);

  let progressed = true;
  while (selected.length < maxCandidates && progressed) {
    progressed = false;
    for (let b = 0; b < buckets.length && selected.length < maxCandidates; b++) {
      while (cursors[b] < buckets[b].length) {
        const cand = buckets[b][cursors[b]++].place;
        if (!seen.has(cand.id)) {
          seen.add(cand.id);
          selected.push(cand);
          progressed = true;
          break;
        }
      }
    }
  }

  // Fill any remaining slots by top score
  for (const item of scored) {
    if (selected.length >= maxCandidates) break;
    if (!seen.has(item.place.id)) {
      seen.add(item.place.id);
      selected.push(item.place);
    }
  }

  return selected;
}

export function seededJitter(id: string, seed: number): number {
  if (!seed) return 0;
  let h = seed * 2654435761;
  for (let i = 0; i < id.length; i++) {
    h = Math.imul(h ^ id.charCodeAt(i), 16777619) >>> 0;
  }
  return (h % 1000) / 1000 - 0.5;
}

export function getRoutingProfile(
  mode: TravelMode,
  allowedOptions?: HybridTransportOption[]
): RoutingProfile {
  const opts = normalizeAllowedTransitOptions(mode, allowedOptions);

  const hasCarOrFlight =
    opts.includes('rent_car') || opts.includes('private_car') || opts.includes('airplane');
  const hasTrain = opts.includes('train');
  const hasUrbanTransit = opts.includes('metro') || opts.includes('taxi');

  if (hasCarOrFlight) {
    return {
      targetRadiusMeters: 42000,
      hardPenaltyRadiusMeters: 100000,
      preferDenseWalkablePockets: false,
      useProgressiveSweep: true,
    };
  }
  if (hasTrain) {
    return {
      targetRadiusMeters: 22000,
      hardPenaltyRadiusMeters: 55000,
      preferDenseWalkablePockets: false,
      useProgressiveSweep: true,
    };
  }
  if (hasUrbanTransit) {
    return {
      targetRadiusMeters: 7000,
      hardPenaltyRadiusMeters: 14000,
      preferDenseWalkablePockets: false,
      useProgressiveSweep: false,
    };
  }
  return {
    targetRadiusMeters: 1800,
    hardPenaltyRadiusMeters: 2600,
    preferDenseWalkablePockets: true,
    useProgressiveSweep: false,
  };
}

export function optimizeBlockRoute<T extends { place: SavedPlace; customLabel?: string }>(
  items: T[],
  startRef?: { lat: number; lng: number },
  endRef?: { lat: number; lng: number }
): T[] {
  if (items.length <= 1) return items;

  const routeDistance = (seq: T[]): number => {
    let total = 0;
    if (startRef) {
      total += calculateDistanceMeters(
        startRef.lat,
        startRef.lng,
        seq[0].place.lat,
        seq[0].place.lng
      );
    }
    for (let i = 0; i < seq.length - 1; i++) {
      total += calculateDistanceMeters(
        seq[i].place.lat,
        seq[i].place.lng,
        seq[i + 1].place.lat,
        seq[i + 1].place.lng
      );
    }
    if (endRef) {
      const last = seq[seq.length - 1].place;
      total += calculateDistanceMeters(last.lat, last.lng, endRef.lat, endRef.lng);
    }
    return total;
  };

  if (items.length === 2) {
    const reversed: T[] = [items[1], items[0]];
    return routeDistance(reversed) + 15 < routeDistance(items) ? reversed : [...items];
  }

  const remaining = [...items];
  const route: T[] = [];
  let curLat = startRef ? startRef.lat : remaining[0].place.lat;
  let curLng = startRef ? startRef.lng : remaining[0].place.lng;

  if (!startRef) {
    const first = remaining.shift()!;
    route.push(first);
    curLat = first.place.lat;
    curLng = first.place.lng;
  }

  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestScore = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const d = calculateDistanceMeters(
        curLat,
        curLng,
        remaining[i].place.lat,
        remaining[i].place.lng
      );
      // Slight directional pull away from endRef early so stops naturally progress toward endRef
      const endPull =
        endRef && remaining.length > 1
          ? -calculateDistanceMeters(
              remaining[i].place.lat,
              remaining[i].place.lng,
              endRef.lat,
              endRef.lng
            ) * 0.15
          : 0;
      const score = d + endPull;
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    const next = remaining.splice(bestIdx, 1)[0];
    route.push(next);
    curLat = next.place.lat;
    curLng = next.place.lng;
  }

  if (route.length >= 3) {
    let improved = true;
    let passes = 0;
    while (improved && passes < 10) {
      improved = false;
      passes++;
      let bestDist = routeDistance(route);
      for (let i = 0; i < route.length - 1; i++) {
        for (let k = i + 1; k < route.length; k++) {
          const candidate = [
            ...route.slice(0, i),
            ...route.slice(i, k + 1).reverse(),
            ...route.slice(k + 1),
          ];
          const candDist = routeDistance(candidate);
          if (candDist + 20 < bestDist) {
            route.splice(0, route.length, ...candidate);
            bestDist = candDist;
            improved = true;
          }
        }
      }
    }
  }

  return route;
}

export function buildDayAnchors(
  places: SavedPlace[],
  daysCount: number,
  scoreMap: Map<string, number>,
  routingProfile: RoutingProfile,
  discoveryMode: TravelDiscoveryMode,
  variationSeed: number
): Array<{ lat: number; lng: number; zoneHint: string }> {
  let seedPool = places;
  if (discoveryMode === 'discover_new') {
    const wantPlaces = places.filter(isPlaceInWantToGo);
    if (wantPlaces.length >= Math.max(4, daysCount)) seedPool = wantPlaces;
  } else if (discoveryMode === 'favorites_first') {
    const favPlaces = places.filter(isPlaceInFavorites);
    if (favPlaces.length >= Math.max(4, daysCount)) seedPool = favPlaces;
  }

  const extractZoneHint = (lat: number, lng: number): string => {
    let closest = places[0];
    let bestD = Infinity;
    for (const p of places) {
      const d = calculateDistanceMeters(lat, lng, p.lat, p.lng);
      if (d < bestD) {
        bestD = d;
        closest = p;
      }
    }
    const addrParts = (closest.address || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return addrParts.length >= 2
      ? addrParts[addrParts.length - 2].replace(/\b\d{4,6}\b/g, '').trim() || closest.title
      : closest.title;
  };

  if (routingProfile.preferDenseWalkablePockets) {
    const sample = seedPool.length > 220 ? seedPool.slice(0, 220) : seedPool;
    const pocketScores = sample.map((p) => {
      let densityScore = (scoreMap.get(p.id) || 0) * 1.5;
      for (const other of places) {
        const d = calculateDistanceMeters(p.lat, p.lng, other.lat, other.lng);
        if (d <= 1800) {
          densityScore += 4 + Math.max(0, (scoreMap.get(other.id) || 0) * 0.15);
        }
      }
      densityScore += seededJitter(p.id, variationSeed) * 35;
      return { place: p, densityScore };
    });

    pocketScores.sort((a, b) => b.densityScore - a.densityScore);

    const chosen: Array<{ lat: number; lng: number }> = [];
    const minSep = 2000;
    for (const item of pocketScores) {
      if (chosen.length >= daysCount) break;
      const tooClose = chosen.some(
        (c) => calculateDistanceMeters(c.lat, c.lng, item.place.lat, item.place.lng) < minSep
      );
      if (!tooClose) {
        chosen.push({ lat: item.place.lat, lng: item.place.lng });
      }
    }
    let idx = 0;
    while (chosen.length < daysCount && pocketScores.length > 0) {
      const fallback = pocketScores[(idx + variationSeed) % pocketScores.length].place;
      chosen.push({ lat: fallback.lat, lng: fallback.lng });
      idx++;
    }

    return chosen.map((c) => ({ ...c, zoneHint: extractZoneHint(c.lat, c.lng) }));
  }

  let north = -90,
    south = 90,
    east = -180,
    west = 180;
  for (const p of seedPool) {
    if (p.lat > north) north = p.lat;
    if (p.lat < south) south = p.lat;
    if (p.lng > east) east = p.lng;
    if (p.lng < west) west = p.lng;
  }

  const latSpan = north - south;
  const lngSpan = (east - west) * Math.cos((((north + south) / 2) * Math.PI) / 180);
  const sortByLng = lngSpan >= latSpan;

  const ordered = [...seedPool].sort((a, b) => (sortByLng ? a.lng - b.lng : a.lat - b.lat));

  const reverseSweep = variationSeed % 2 === 1;
  const shiftFraction = ((variationSeed * 0.23) % 0.6) - 0.3;

  const centroids: Array<{ lat: number; lng: number }> = [];
  for (let i = 0; i < daysCount; i++) {
    const rawRatio = (i + 0.5 + shiftFraction * 0.45) / daysCount;
    const clampedRatio = Math.max(0.02, Math.min(0.98, rawRatio));
    const idx = Math.min(ordered.length - 1, Math.floor(clampedRatio * ordered.length));
    centroids.push({ lat: ordered[idx].lat, lng: ordered[idx].lng });
  }

  for (let iter = 0; iter < 4; iter++) {
    const buckets: Array<SavedPlace[]> = Array.from({ length: daysCount }, () => []);
    for (const p of seedPool) {
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let c = 0; c < centroids.length; c++) {
        const d =
          (p.lat - centroids[c].lat) * (p.lat - centroids[c].lat) +
          (p.lng - centroids[c].lng) * (p.lng - centroids[c].lng);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = c;
        }
      }
      buckets[bestIdx].push(p);
    }

    for (let c = 0; c < daysCount; c++) {
      if (buckets[c].length > 0) {
        let sLat = 0;
        let sLng = 0;
        let wSum = 0;
        for (const p of buckets[c]) {
          const w = Math.max(1, 20 + (scoreMap.get(p.id) || 0));
          sLat += p.lat * w;
          sLng += p.lng * w;
          wSum += w;
        }
        centroids[c] = { lat: sLat / wSum, lng: sLng / wSum };
      }
    }
  }

  centroids.sort((a, b) => {
    const diff = sortByLng ? a.lng - b.lng : a.lat - b.lat;
    return reverseSweep ? -diff : diff;
  });

  return centroids.map((c) => ({ ...c, zoneHint: extractZoneHint(c.lat, c.lng) }));
}

export function buildEligiblePools(
  places: SavedPlace[],
  config: TripConfig,
  members: GroupMember[]
): CategoryPools {
  const enabledListSet =
    config.enabledListIds && config.enabledListIds.length > 0
      ? new Set(config.enabledListIds)
      : null;
  const excludedSet =
    config.excludedPlaceIds && config.excludedPlaceIds.length > 0
      ? new Set(config.excludedPlaceIds)
      : null;
  const globalBaseSavedPlaceId = config.dailyAnchors?.baseLocation?.savedPlaceId || null;

  const poolSource = places.filter((p) => {
    if (p.needsGeocoding) return false;
    if (p.role === 'utility' || p.role === 'logistics' || p.role === 'lodging') return false;
    if (globalBaseSavedPlaceId && p.id === globalBaseSavedPlaceId) return false;
    if (isPlacePermanentlyOrTempClosed(p)) return false;
    if (excludedSet && excludedSet.has(p.id)) return false;
    // HARD EXCLUSION: any place marked "Salta" is NEVER eligible for scheduling
    if (getPlaceVoteStatus(p, members) === 'skip') return false;
    if (enabledListSet && p.listIds && p.listIds.length > 0) {
      const matchesEnabled = p.listIds.some((id) => enabledListSet.has(id));
      // Keep Must-see places even if their source list was unchecked
      if (!matchesEnabled && getPlaceVoteStatus(p, members) !== 'must_see') return false;
    }
    return true;
  });

  const museumPool: SavedPlace[] = [];
  const monumentPool: SavedPlace[] = [];
  const restaurantPool: SavedPlace[] = [];
  const cafePool: SavedPlace[] = [];
  const barPool: SavedPlace[] = [];
  const shopPool: SavedPlace[] = [];
  const naturePool: SavedPlace[] = [];

  for (const p of poolSource) {
    const c = classifyPlaceType(p);
    if (c.isMuseum) museumPool.push(p);
    if (c.isMonument) monumentPool.push(p);
    if (c.isRestaurant) restaurantPool.push(p);
    if (c.isCafe) cafePool.push(p);
    if (c.isBar) barPool.push(p);
    if (c.isShop) shopPool.push(p);
    if (c.isNature) naturePool.push(p);
  }

  return {
    poolSource,
    museumPool,
    monumentPool,
    restaurantPool,
    cafePool,
    barPool,
    shopPool,
    naturePool,
  };
}

/**
 * Reorders an afternoon sightseeing block if placing earlier-closing places first avoids closing-time overflows.
 */
export function adjustBlockForClosingTimes(
  items: Array<{ place: SavedPlace; customLabel?: string }>,
  weekday: number
): Array<{ place: SavedPlace; customLabel?: string }> {
  if (items.length <= 1) return items;

  const getEarliestAfternoonClose = (p: SavedPlace): number => {
    const intervals = getDayOpenIntervals(p, weekday);
    if (!intervals || intervals.length === 0) return 9999;
    const afternoonIntervals = intervals.filter(([, end]) => end > 840);
    if (afternoonIntervals.length === 0) return 9999;
    return Math.min(...afternoonIntervals.map(([, end]) => end));
  };

  // Only prioritize items that close strictly before 18:15 (1095 mins)
  const earlyClosers: typeof items = [];
  const normalItems: typeof items = [];
  for (const it of items) {
    const closeMin = getEarliestAfternoonClose(it.place);
    if (closeMin <= 1095) earlyClosers.push(it);
    else normalItems.push(it);
  }

  if (earlyClosers.length === 0 || normalItems.length === 0) return items;

  earlyClosers.sort(
    (a, b) => getEarliestAfternoonClose(a.place) - getEarliestAfternoonClose(b.place)
  );
  return [...earlyClosers, ...normalItems];
}
