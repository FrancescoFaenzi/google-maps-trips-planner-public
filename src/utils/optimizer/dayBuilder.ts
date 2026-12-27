import { DayItinerary, FixedStopBooking, SavedPlace } from '../../types/trip';
import { anchorLocationToSavedPlace } from '../anchors';
import {
  getFixedStopEndMinutes,
  getFixedStopStartMinutes,
  hydrateFixedStopPlace,
  inferFixedMealSlot,
  snapDurationMinutes,
} from '../fixedStops';
import { extractNeighborhoodKey } from '../neighborhood';
import {
  estimateDaylightWindow,
  getPreferredOutdoorSlot,
  scoreOutdoorTimeSlot,
} from '../solarDaylight';
import { DEFAULT_START_TIME, normalizeTimeWindow } from '../timeWindow';
import {
  TimeSlotKind,
  checkPlaceSlotAvailability,
  formatItalianDayLabel,
  getDayOpenIntervals,
  getWeekdayFromIso,
  isPlaceOpenAnyTimeOnWeekday,
  isPlacePermanentlyOrTempClosed,
} from '../openingHours';
import { formatMinutesClock, parseHHMMToMinutes } from '../timeUtils';
import {
  ResolvedDayConfig,
  calculateDistanceMeters,
  estimateTransitDurationMinutes,
} from './transitAndConfig';
import {
  CategoryPools,
  adjustBlockForClosingTimes,
  classifyPlaceType,
  getCategoryDwellTimeMinutes,
  getRoutingProfile,
  optimizeBlockRoute,
  seededJitter,
} from './dwellAndScoring';
import { PlannedItem, trimAndRepairDayTimeline } from './timelineSimulator';

const DAY_COLORS = [
  '#2563EB', '#059669', '#D97706', '#7C3AED', '#DB2777', '#0891B2', '#EA580C',
  '#4F46E5', '#16A34A', '#CA8A04', '#9333EA', '#E11D48', '#0284C7', '#C2410C',
  '#3B82F6', '#10B981', '#F59E0B', '#8B5CF6', '#EC4899', '#06B6D4', '#F97316',
  '#6366F1', '#22C55E', '#EAB308', '#A855F7', '#F43F5E', '#38BDF8', '#FB923C',
  '#1D4ED8', '#047857',
];

function timeToMinutes(timeStr: string): number {
  return parseHHMMToMinutes(timeStr, 510);
}

function minutesToTime(totalMins: number): string {
  return formatMinutesClock(totalMins);
}

function getMealTargetRange(
  slot: 'breakfast' | 'lunch' | 'aperitivo' | 'dinner'
): [number, number] {
  switch (slot) {
    case 'breakfast':
      return [420, 645];
    case 'lunch':
      return [705, 900];
    case 'aperitivo':
      return [1005, 1140];
    case 'dinner':
      return [1140, 1365];
  }
}

export function buildSingleDayItinerary(params: {
  dayIdx: number;
  dateIso: string;
  anchor: { lat: number; lng: number; zoneHint: string };
  eff: ResolvedDayConfig;
  pools: CategoryPools;
  scoreMap: Map<string, number>;
  usageCount: Map<string, number>;
  guaranteedMustSees?: SavedPlace[];
  fixedStops?: FixedStopBooking[];
  placesById?: Map<string, SavedPlace>;
  lockedStopDurations?: Record<string, number>;
  hardReservedIds?: Set<string>;
}): DayItinerary {
  const {
    dayIdx,
    dateIso,
    anchor,
    eff,
    pools,
    scoreMap,
    usageCount,
    guaranteedMustSees = [],
    fixedStops = [],
    placesById,
    lockedStopDurations,
    hardReservedIds,
  } = params;
  const weekday = getWeekdayFromIso(dateIso);
  const pace = eff.dailyPaceConfig;
  const variationSeed = eff.variationSeed;
  const routingProfile = getRoutingProfile(eff.travelMode, eff.allowedTransitOptions);
  const isWalkingOnly = routingProfile.preferDenseWalkablePockets;
  const todayChosenIds = new Set<string>();

  // Determine the day's home neighborhood key from fixed stops, must-sees, or closest pool place to anchor
  const resolveAnchorNeighborhoodKey = (): string | null => {
    if (fixedStops.length > 0) {
      const k = extractNeighborhoodKey(hydrateFixedStopPlace(fixedStops[0], placesById));
      if (k) return k;
    }
    if (guaranteedMustSees.length > 0) {
      const k = extractNeighborhoodKey(guaranteedMustSees[0]);
      if (k) return k;
    }
    let bestPlace: SavedPlace | null = null;
    let bestD = Infinity;
    for (const p of pools.poolSource) {
      const d = calculateDistanceMeters(anchor.lat, anchor.lng, p.lat, p.lng);
      if (d < bestD) {
        bestD = d;
        bestPlace = p;
      }
    }
    return bestPlace ? extractNeighborhoodKey(bestPlace) : null;
  };
  let activeNeighborhoodKey: string | null = resolveAnchorNeighborhoodKey();

  const daylightWindow = estimateDaylightWindow(anchor.lat, dateIso);
  const slotToApproxMinutes = (slot?: TimeSlotKind): number => {
    switch (slot) {
      case 'breakfast':
        return 540; // 09:00
      case 'morning':
        return 615; // 10:15
      case 'lunch':
        return 780; // 13:00
      case 'afternoon':
        return daylightWindow.season === 'winter'
          ? 855 // 14:15 (bright before early sunset)
          : daylightWindow.season === 'summer'
          ? 990 // 16:30 (cooler golden light)
          : 930; // 15:30
      case 'aperitivo':
        return 1080; // 18:00
      case 'dinner':
        return 1200; // 20:00
      case 'evening':
        return 1275; // 21:15
      default:
        return 660;
    }
  };

  // Resolve and sort today's locked/booked stops chronologically
  const sortedFixedEntries = [...fixedStops]
    .sort((a, b) => getFixedStopStartMinutes(a) - getFixedStopStartMinutes(b))
    .map((booking) => {
      const place = hydrateFixedStopPlace(booking, placesById);
      const mealSlot = inferFixedMealSlot(place, booking.startTime);
      const cls = classifyPlaceType(place);
      return { booking, place, mealSlot, cls };
    });

  // Reserve all fixed stops for today so they are never picked as free stops
  let fixedMuseumsCount = 0;
  let fixedMonumentsCount = 0;
  let fixedNatureCount = 0;
  let fixedShopsCount = 0;
  let fixedCafesCount = 0;
  let fixedRestaurantsCount = 0;
  let fixedBarsCount = 0;
  let hasFixedBreakfast = false;
  let hasFixedLunch = false;
  let hasFixedAperitivo = false;
  let hasFixedDinner = false;

  for (const entry of sortedFixedEntries) {
    todayChosenIds.add(entry.place.id);
    if (entry.mealSlot === 'breakfast') hasFixedBreakfast = true;
    if (entry.mealSlot === 'lunch') hasFixedLunch = true;
    if (entry.mealSlot === 'aperitivo') hasFixedAperitivo = true;
    if (entry.mealSlot === 'dinner') hasFixedDinner = true;
    if (entry.cls.isCafe) fixedCafesCount++;
    else if (entry.cls.isRestaurant) fixedRestaurantsCount++;
    else if (entry.cls.isBar) fixedBarsCount++;
    else if (entry.cls.isMuseum) fixedMuseumsCount++;
    else if (entry.cls.isNature) fixedNatureCount++;
    else if (entry.cls.isShop) fixedShopsCount++;
    else if (entry.cls.isMonument) fixedMonumentsCount++;
  }

  const pickFromPool = (
    pool: SavedPlace[],
    count: number,
    refLat: number,
    refLng: number,
    slot?: TimeSlotKind,
    strictRadiusMultiplier: number = 1,
    refNeighborhoodKey?: string | null,
    allowCrossDayRepeat: boolean = false
  ): SavedPlace[] => {
    if (count <= 0 || pool.length === 0) return [];

    const openOrUnknown = pool.filter((p) => {
      if (todayChosenIds.has(p.id)) return false;
      if (hardReservedIds?.has(p.id)) return false;
      if (!allowCrossDayRepeat && (usageCount.get(p.id) || 0) > 0) return false;
      if (isPlacePermanentlyOrTempClosed(p)) return false;
      if (slot) {
        const status = checkPlaceSlotAvailability(p, weekday, slot);
        if (status === 'closed') return false;
      }
      return true;
    });

    if (openOrUnknown.length === 0) return [];

    const verifiedOpen = slot
      ? openOrUnknown.filter((p) => checkPlaceSlotAvailability(p, weekday, slot) === 'open')
      : openOrUnknown.filter(
          (p) => p.isOpen24Hours || (p.openingPeriods && p.openingPeriods.length > 0)
        );
    const verifiedUnused = verifiedOpen.filter((p) => (usageCount.get(p.id) || 0) === 0);

    let candidateList: SavedPlace[];
    if (verifiedUnused.length >= count) {
      candidateList = verifiedUnused;
    } else if (verifiedOpen.length >= count) {
      candidateList = verifiedOpen;
    } else {
      const unused = openOrUnknown.filter((p) => (usageCount.get(p.id) || 0) === 0);
      candidateList = unused.length > 0 ? unused : openOrUnknown;
    }

    const maxPreferred = routingProfile.targetRadiusMeters * strictRadiusMultiplier;
    const hardLimit = routingProfile.hardPenaltyRadiusMeters * strictRadiusMultiplier;
    const scoreWeightMeters = Math.max(550, Math.min(2500, maxPreferred * 0.22));
    const jitterAmplitude = variationSeed > 0 ? Math.max(900, maxPreferred * 0.35) : 0;
    const targetHood = refNeighborhoodKey !== undefined ? refNeighborhoodKey : activeNeighborhoodKey;
    const approxSlotStart = slotToApproxMinutes(slot);
    const sameHoodDiscountMeters = isWalkingOnly ? 1650 : 600;
    const tightPocketDiscountMeters = isWalkingOnly ? 550 : 0;
    const distMultiplier = isWalkingOnly ? 1.45 : 1;
    const outdoorWeightMeters = isWalkingOnly ? 26 : 38;

    const scored = candidateList.map((p) => {
      const timesUsed = usageCount.get(p.id) || 0;
      const dist = calculateDistanceMeters(refLat, refLng, p.lat, p.lng);
      const prefScore = scoreMap.get(p.id) || 0;
      const overRadiusPenalty =
        dist > hardLimit
          ? (dist - hardLimit) * 8 + 45000
          : dist > maxPreferred
          ? (dist - maxPreferred) * 2.5
          : 0;

      const openBonus =
        slot && checkPlaceSlotAvailability(p, weekday, slot) === 'open'
          ? scoreWeightMeters * 8
          : 0;

      const candHood = extractNeighborhoodKey(p);
      const neighborhoodBonus =
        targetHood && candHood && targetHood === candHood
          ? sameHoodDiscountMeters
          : dist <= 650
          ? tightPocketDiscountMeters
          : 0;

      const lockedDur = lockedStopDurations?.[p.id];
      const estDwell =
        typeof lockedDur === 'number'
          ? snapDurationMinutes(lockedDur)
          : getCategoryDwellTimeMinutes(p, eff.groupPace).durationMinutes;
      const outdoorScore = scoreOutdoorTimeSlot(p, dateIso, approxSlotStart, estDwell);
      const outdoorBonus = outdoorScore * outdoorWeightMeters;

      const jitter = seededJitter(p.id, variationSeed + dayIdx * 17) * jitterAmplitude;
      const cost =
        timesUsed * 500000 +
        dist * distMultiplier +
        overRadiusPenalty -
        prefScore * scoreWeightMeters -
        openBonus -
        neighborhoodBonus -
        outdoorBonus +
        jitter;
      return { place: p, cost };
    });

    scored.sort((a, b) => a.cost - b.cost);

    const chosen: SavedPlace[] = [];
    for (let i = 0; i < Math.min(count, scored.length); i++) {
      const p = scored[i].place;
      chosen.push(p);
      todayChosenIds.add(p.id);
      usageCount.set(p.id, (usageCount.get(p.id) || 0) + 1);
      if (!activeNeighborhoodKey) {
        const pickedKey = extractNeighborhoodKey(p);
        if (pickedKey) activeNeighborhoodKey = pickedKey;
      }
    }
    return chosen;
  };

  // 0. Pre-place guaranteed Must-see places assigned to this day (STRICTLY only if not closed in the target slot!)
  let breakfastCafe: SavedPlace | null = null;
  const afternoonCafes: SavedPlace[] = [];
  const morningActivities: Array<{ place: SavedPlace; customLabel?: string }> = [];
  const afternoonActivities: Array<{ place: SavedPlace; customLabel?: string }> = [];
  let mustSeeLunch: SavedPlace | null = null;
  let mustSeeDinner: SavedPlace | null = null;
  let mustSeeAperitivo: SavedPlace | null = null;
  const mustSeeExtraDining: SavedPlace[] = [];
  const mustSeeEveningBars: SavedPlace[] = [];

  for (const ms of guaranteedMustSees) {
    if (todayChosenIds.has(ms.id)) continue;
    if (isPlacePermanentlyOrTempClosed(ms)) continue;
    if (isPlaceOpenAnyTimeOnWeekday(ms, weekday) === 'closed') continue;

    const cls = classifyPlaceType(ms);
    let placed = false;

    if (cls.isCafe) {
      if (
        !breakfastCafe &&
        !hasFixedBreakfast &&
        checkPlaceSlotAvailability(ms, weekday, 'breakfast') !== 'closed'
      ) {
        breakfastCafe = ms;
        placed = true;
      } else if (checkPlaceSlotAvailability(ms, weekday, 'afternoon') !== 'closed') {
        afternoonCafes.push(ms);
        placed = true;
      }
    } else if (cls.isRestaurant) {
      if (
        !mustSeeLunch &&
        !hasFixedLunch &&
        checkPlaceSlotAvailability(ms, weekday, 'lunch') !== 'closed'
      ) {
        mustSeeLunch = ms;
        placed = true;
      } else if (
        !mustSeeDinner &&
        !hasFixedDinner &&
        checkPlaceSlotAvailability(ms, weekday, 'dinner') !== 'closed'
      ) {
        mustSeeDinner = ms;
        placed = true;
      } else if (
        checkPlaceSlotAvailability(ms, weekday, 'lunch') !== 'closed' ||
        checkPlaceSlotAvailability(ms, weekday, 'dinner') !== 'closed'
      ) {
        mustSeeExtraDining.push(ms);
        placed = true;
      }
    } else if (cls.isBar) {
      if (
        !mustSeeAperitivo &&
        !hasFixedAperitivo &&
        checkPlaceSlotAvailability(ms, weekday, 'aperitivo') !== 'closed'
      ) {
        mustSeeAperitivo = ms;
        placed = true;
      } else if (checkPlaceSlotAvailability(ms, weekday, 'evening') !== 'closed') {
        mustSeeEveningBars.push(ms);
        placed = true;
      }
    }

    if (!placed) {
      const label = cls.isMuseum
        ? '🏛️ Museo & Cultura (Must-see)'
        : cls.isNature
        ? '🌳 Natura & Panorama (Must-see)'
        : cls.isShop
        ? '🛍️ Negozi & Botteghe (Must-see)'
        : '⭐ Must-see';
      const openMorning = checkPlaceSlotAvailability(ms, weekday, 'morning') !== 'closed';
      const openAfternoon = checkPlaceSlotAvailability(ms, weekday, 'afternoon') !== 'closed';
      const outdoorPref = getPreferredOutdoorSlot(ms, dateIso);
      const preferMorning =
        outdoorPref === 'morning'
          ? true
          : outdoorPref === 'afternoon'
          ? false
          : morningActivities.length <= afternoonActivities.length;
      if (openMorning && (!openAfternoon || preferMorning)) {
        morningActivities.push({ place: ms, customLabel: label });
        placed = true;
      } else if (openAfternoon) {
        afternoonActivities.push({ place: ms, customLabel: label });
        placed = true;
      }
    }

    if (placed) {
      todayChosenIds.add(ms.id);
      usageCount.set(ms.id, (usageCount.get(ms.id) || 0) + 1);
    }
  }

  // 1. Breakfast & Cafes
  const usedCafesCount = (breakfastCafe ? 1 : 0) + afternoonCafes.length + fixedCafesCount;
  const remCafesTotal = Math.max(0, pace.cafesPerDay - usedCafesCount);
  if (remCafesTotal > 0) {
    if (eff.includeBreakfastWindow && !breakfastCafe && !hasFixedBreakfast) {
      const bPicked = pickFromPool(pools.cafePool, 1, anchor.lat, anchor.lng, 'breakfast', 1, undefined, true);
      if (bPicked[0]) breakfastCafe = bPicked[0];
      const remAfterBreakfast = remCafesTotal - (bPicked[0] ? 1 : 0);
      if (remAfterBreakfast > 0) {
        afternoonCafes.push(
          ...pickFromPool(pools.cafePool, remAfterBreakfast, anchor.lat, anchor.lng, 'afternoon', 1, undefined, true)
        );
      }
    } else {
      afternoonCafes.push(
        ...pickFromPool(pools.cafePool, remCafesTotal, anchor.lat, anchor.lng, 'afternoon', 1, undefined, true)
      );
    }
  }

  const msMuseumsCount =
    [...morningActivities, ...afternoonActivities].filter((x) => classifyPlaceType(x.place).isMuseum)
      .length + fixedMuseumsCount;
  const msMonumentsCount =
    [...morningActivities, ...afternoonActivities].filter(
      (x) => classifyPlaceType(x.place).isMonument
    ).length + fixedMonumentsCount;
  const msNatureCount =
    [...morningActivities, ...afternoonActivities].filter((x) => classifyPlaceType(x.place).isNature)
      .length + fixedNatureCount;
  const msShopsCount =
    [...morningActivities, ...afternoonActivities].filter((x) => classifyPlaceType(x.place).isShop)
      .length + fixedShopsCount;

  // 2. Sightseeing stops split slot-first into Morning vs Afternoon
  const needMuseums = Math.max(0, pace.museumsPerDay - msMuseumsCount);
  const morningMuseumsTarget = Math.ceil(needMuseums / 2);
  const afternoonMuseumsTarget = needMuseums - morningMuseumsTarget;
  const mMuseums = pickFromPool(pools.museumPool, morningMuseumsTarget, anchor.lat, anchor.lng, 'morning');
  mMuseums.forEach((p) => morningActivities.push({ place: p, customLabel: '🏛️ Museo & Cultura' }));
  let remMuseums = afternoonMuseumsTarget + (morningMuseumsTarget - mMuseums.length);
  if (remMuseums > 0) {
    const aMuseums = pickFromPool(pools.museumPool, remMuseums, anchor.lat, anchor.lng, 'afternoon');
    aMuseums.forEach((p) => afternoonActivities.push({ place: p, customLabel: '🏛️ Museo & Cultura' }));
    remMuseums -= aMuseums.length;
    if (remMuseums > 0) {
      const extraM = pickFromPool(pools.museumPool, remMuseums, anchor.lat, anchor.lng, 'morning');
      extraM.forEach((p) => morningActivities.push({ place: p, customLabel: '🏛️ Museo & Cultura' }));
    }
  }

  const needMonuments = Math.max(0, pace.monumentsPerDay - msMonumentsCount);
  const morningMonTarget = Math.ceil(needMonuments / 2);
  const afternoonMonTarget = needMonuments - morningMonTarget;
  const mMons = pickFromPool(pools.monumentPool, morningMonTarget, anchor.lat, anchor.lng, 'morning');
  mMons.forEach((p) => morningActivities.push({ place: p, customLabel: '📸 Monumento / Tappa' }));
  let remMons = afternoonMonTarget + (morningMonTarget - mMons.length);
  if (remMons > 0) {
    const aMons = pickFromPool(pools.monumentPool, remMons, anchor.lat, anchor.lng, 'afternoon');
    aMons.forEach((p) => afternoonActivities.push({ place: p, customLabel: '📸 Monumento / Tappa' }));
    remMons -= aMons.length;
    if (remMons > 0) {
      const extraM = pickFromPool(pools.monumentPool, remMons, anchor.lat, anchor.lng, 'morning');
      extraM.forEach((p) => morningActivities.push({ place: p, customLabel: '📸 Monumento / Tappa' }));
    }
  }

  const needNature = Math.max(0, pace.naturePerDay - msNatureCount);
  if (needNature > 0) {
    // In winter or summer peak heat, prefer morning bright/cool daylight for parks & gardens first
    const favorMorningNature =
      daylightWindow.season === 'winter' || daylightWindow.season === 'summer';
    if (favorMorningNature) {
      const morningNatTarget = needNature === 1 ? 1 : Math.ceil(needNature / 2);
      const afternoonNatTarget = needNature - morningNatTarget;
      const mNat = pickFromPool(pools.naturePool, morningNatTarget, anchor.lat, anchor.lng, 'morning');
      mNat.forEach((p) => morningActivities.push({ place: p, customLabel: '🌳 Natura & Panorama' }));
      const remNat = afternoonNatTarget + (morningNatTarget - mNat.length);
      if (remNat > 0) {
        const aNat = pickFromPool(pools.naturePool, remNat, anchor.lat, anchor.lng, 'afternoon');
        aNat.forEach((p) => afternoonActivities.push({ place: p, customLabel: '🌳 Natura & Panorama' }));
      }
    } else {
      const afternoonNatTarget = needNature === 1 ? 1 : Math.ceil(needNature / 2);
      const morningNatTarget = needNature - afternoonNatTarget;
      const aNat = pickFromPool(pools.naturePool, afternoonNatTarget, anchor.lat, anchor.lng, 'afternoon');
      aNat.forEach((p) => afternoonActivities.push({ place: p, customLabel: '🌳 Natura & Panorama' }));
      const remNat = morningNatTarget + (afternoonNatTarget - aNat.length);
      if (remNat > 0) {
        const mNat = pickFromPool(pools.naturePool, remNat, anchor.lat, anchor.lng, 'morning');
        mNat.forEach((p) => morningActivities.push({ place: p, customLabel: '🌳 Natura & Panorama' }));
      }
    }
  }

  const needShops = Math.max(0, pace.shopsPerDay - msShopsCount);
  if (needShops > 0) {
    const aShops = pickFromPool(pools.shopPool, needShops, anchor.lat, anchor.lng, 'afternoon');
    aShops.forEach((p) => afternoonActivities.push({ place: p, customLabel: '🛍️ Negozi & Botteghe' }));
    const remShops = needShops - aShops.length;
    if (remShops > 0) {
      const mShops = pickFromPool(pools.shopPool, remShops, anchor.lat, anchor.lng, 'morning');
      mShops.forEach((p) => morningActivities.push({ place: p, customLabel: '🛍️ Mercato / Bottega' }));
    }
  }

  afternoonCafes.forEach((p) => {
    afternoonActivities.push({ place: p, customLabel: '☕ Pausa Caffè & Pasticceria' });
  });

  // Active daily logistical anchors
  const startAnchorLoc = eff.anchors.startEnabled ? eff.anchors.startLocation : null;
  const activeMiddayBreak =
    eff.anchors.middayBreak.enabled && eff.anchors.middayBreak.location
      ? eff.anchors.middayBreak
      : null;
  const endAnchorLoc = eff.anchors.endEnabled ? eff.anchors.endLocation : null;
  const { startMins, endMins } = normalizeTimeWindow(eff.startTime, eff.endTime);
  const rawBreakTargetMins = activeMiddayBreak ? timeToMinutes(activeMiddayBreak.targetTime) : null;
  const breakTargetMins =
    rawBreakTargetMins !== null && activeMiddayBreak
      ? Math.max(
          startMins + 30,
          Math.min(
            rawBreakTargetMins,
            Math.max(startMins + 30, endMins - activeMiddayBreak.durationMinutes - 15)
          )
        )
      : null;

  // 3. Optimize Morning Block geographically (with neighborhood cohesion)
  const morningStartRef = breakfastCafe
    ? {
        lat: breakfastCafe.lat,
        lng: breakfastCafe.lng,
        neighborhoodKey: extractNeighborhoodKey(breakfastCafe),
      }
    : startAnchorLoc
    ? { lat: startAnchorLoc.lat, lng: startAnchorLoc.lng, neighborhoodKey: activeNeighborhoodKey }
    : { lat: anchor.lat, lng: anchor.lng, neighborhoodKey: activeNeighborhoodKey };
  const morningEndRef =
    activeMiddayBreak?.location && breakTargetMins !== null && breakTargetMins <= 870
      ? { lat: activeMiddayBreak.location.lat, lng: activeMiddayBreak.location.lng }
      : undefined;
  const optimizedMorning = optimizeBlockRoute(morningActivities, morningStartRef, morningEndRef, {
    preferNeighborhoodCohesion: isWalkingOnly,
  });

  // 4. Pick Lunch Restaurant
  const lunchAnchor =
    optimizedMorning.length > 0
      ? optimizedMorning[optimizedMorning.length - 1].place
      : breakfastCafe || startAnchorLoc || anchor;
  const lunchAnchorHood =
    'address' in lunchAnchor ? extractNeighborhoodKey(lunchAnchor as SavedPlace) : activeNeighborhoodKey;

  let lunchPlace: SavedPlace | null = mustSeeLunch;
  let dinnerPlace: SavedPlace | null = mustSeeDinner;
  const extraDiningPlaces: SavedPlace[] = [...mustSeeExtraDining];

  const prePlacedRestaurants =
    (lunchPlace ? 1 : 0) +
    (dinnerPlace ? 1 : 0) +
    extraDiningPlaces.length +
    fixedRestaurantsCount;
  let remainingRestaurants = Math.max(0, pace.restaurantsPerDay - prePlacedRestaurants);
  if (!lunchPlace && !hasFixedLunch && remainingRestaurants > 0 && eff.includeLunchWindow) {
    const picked = pickFromPool(
      pools.restaurantPool,
      1,
      lunchAnchor.lat,
      lunchAnchor.lng,
      'lunch',
      0.85,
      lunchAnchorHood,
      true
    );
    if (picked[0]) {
      lunchPlace = picked[0];
      remainingRestaurants--;
    }
  }

  // 5. Optimize Afternoon Block
  const afternoonStartRef =
    activeMiddayBreak?.location && breakTargetMins !== null && breakTargetMins <= 930
      ? {
          lat: activeMiddayBreak.location.lat,
          lng: activeMiddayBreak.location.lng,
          neighborhoodKey: lunchAnchorHood,
        }
      : lunchPlace
      ? {
          lat: lunchPlace.lat,
          lng: lunchPlace.lng,
          neighborhoodKey: extractNeighborhoodKey(lunchPlace),
        }
      : { lat: lunchAnchor.lat, lng: lunchAnchor.lng, neighborhoodKey: lunchAnchorHood };
  const afternoonEndRef = endAnchorLoc ? { lat: endAnchorLoc.lat, lng: endAnchorLoc.lng } : undefined;
  const geoAfternoon = optimizeBlockRoute(afternoonActivities, afternoonStartRef, afternoonEndRef, {
    preferNeighborhoodCohesion: isWalkingOnly,
  });
  const optimizedAfternoon = adjustBlockForClosingTimes(geoAfternoon, weekday, dateIso);

  // 6. Pick Aperitivo / Wine Bar
  const lateAfternoonAnchor =
    optimizedAfternoon.length > 0
      ? optimizedAfternoon[optimizedAfternoon.length - 1].place
      : lunchPlace || lunchAnchor;

  let aperitivoPlace: SavedPlace | null = mustSeeAperitivo;
  const eveningBars: SavedPlace[] = [...mustSeeEveningBars];
  const prePlacedBars = (aperitivoPlace ? 1 : 0) + eveningBars.length + fixedBarsCount;
  const remBarsNeeded = Math.max(0, pace.barsPerDay - prePlacedBars);
  if (remBarsNeeded > 0) {
    if (eff.includeAperitivoWindow && !aperitivoPlace && !hasFixedAperitivo) {
      const pickedApe = pickFromPool(
        pools.barPool,
        1,
        lateAfternoonAnchor.lat,
        lateAfternoonAnchor.lng,
        'aperitivo',
        0.9,
        undefined,
        true
      );
      if (pickedApe[0]) aperitivoPlace = pickedApe[0];
      const remBars = remBarsNeeded - (pickedApe[0] ? 1 : 0);
      if (remBars > 0) {
        const pickedEv = pickFromPool(
          pools.barPool,
          remBars,
          (aperitivoPlace || lateAfternoonAnchor).lat,
          (aperitivoPlace || lateAfternoonAnchor).lng,
          'evening',
          0.9,
          undefined,
          true
        );
        eveningBars.push(...pickedEv);
      }
    } else {
      const pickedEv = pickFromPool(
        pools.barPool,
        remBarsNeeded,
        lateAfternoonAnchor.lat,
        lateAfternoonAnchor.lng,
        'evening',
        0.9,
        undefined,
        true
      );
      eveningBars.push(...pickedEv);
    }
  }

  // 7. Pick Dinner Restaurant
  const dinnerAnchorBase = aperitivoPlace || lateAfternoonAnchor;
  const dinnerSearchLat = endAnchorLoc
    ? dinnerAnchorBase.lat * 0.72 + endAnchorLoc.lat * 0.28
    : dinnerAnchorBase.lat;
  const dinnerSearchLng = endAnchorLoc
    ? dinnerAnchorBase.lng * 0.72 + endAnchorLoc.lng * 0.28
    : dinnerAnchorBase.lng;
  if (!dinnerPlace && !hasFixedDinner && remainingRestaurants > 0 && eff.includeDinnerWindow) {
    const picked = pickFromPool(
      pools.restaurantPool,
      1,
      dinnerSearchLat,
      dinnerSearchLng,
      'dinner',
      0.9,
      undefined,
      true
    );
    if (picked[0]) {
      dinnerPlace = picked[0];
      remainingRestaurants--;
    }
  }

  if (remainingRestaurants > 0 && (eff.includeLunchWindow || eff.includeDinnerWindow)) {
    const extras = pickFromPool(
      pools.restaurantPool,
      remainingRestaurants,
      lateAfternoonAnchor.lat,
      lateAfternoonAnchor.lng,
      'afternoon',
      1,
      undefined,
      true
    );
    extraDiningPlaces.push(...extras);
  }

  // 8. Assemble chronological sequence
  const estimateItemDwell = (item: PlannedItem): number => {
    if (item.fixedBooking) return item.fixedBooking.durationMinutes;
    const lockedDur = lockedStopDurations?.[item.place.id];
    if (!item.anchorKind && typeof lockedDur === 'number' && Number.isFinite(lockedDur)) {
      return snapDurationMinutes(lockedDur);
    }
    if (typeof item.customDurationMinutes === 'number') return item.customDurationMinutes;
    if (item.explicitSlot === 'breakfast') {
      return eff.groupPace === 'relaxed' ? 45 : eff.groupPace === 'packed' ? 30 : 45;
    }
    if (item.explicitSlot === 'lunch') {
      return eff.groupPace === 'relaxed' ? 90 : eff.groupPace === 'packed' ? 60 : 75;
    }
    if (item.explicitSlot === 'aperitivo') {
      return eff.groupPace === 'relaxed' ? 75 : eff.groupPace === 'packed' ? 45 : 60;
    }
    if (item.explicitSlot === 'dinner') {
      return eff.groupPace === 'relaxed' ? 105 : eff.groupPace === 'packed' ? 75 : 90;
    }
    return getCategoryDwellTimeMinutes(item.place, eff.groupPace).durationMinutes;
  };

  const baseSightseeingSequence: PlannedItem[] = [];
  if (breakfastCafe) {
    baseSightseeingSequence.push({
      place: breakfastCafe,
      explicitSlot: 'breakfast',
      customLabel: '🥐 Colazione & Caffè',
    });
  }
  optimizedMorning.forEach((item) => baseSightseeingSequence.push(item));
  if (lunchPlace) {
    baseSightseeingSequence.push({
      place: lunchPlace,
      explicitSlot: 'lunch',
      customLabel: '🍽️ Pranzo',
    });
  }
  optimizedAfternoon.forEach((item) => baseSightseeingSequence.push(item));
  extraDiningPlaces.forEach((p) => {
    baseSightseeingSequence.push({
      place: p,
      customLabel: '🍴 Degustazione / Gastronomia',
    });
  });
  if (aperitivoPlace) {
    baseSightseeingSequence.push({
      place: aperitivoPlace,
      explicitSlot: 'aperitivo',
      customLabel: '🍷 Aperitivo & Vino',
    });
  }
  if (dinnerPlace) {
    baseSightseeingSequence.push({
      place: dinnerPlace,
      explicitSlot: 'dinner',
      customLabel: '🍽️ Cena',
    });
  }
  eveningBars.forEach((p) => {
    baseSightseeingSequence.push({
      place: p,
      customLabel: '🍸 Dopocena & Wine Bar',
    });
  });

  if (baseSightseeingSequence.length === 0 && sortedFixedEntries.length === 0) {
    const totalRequested =
      pace.museumsPerDay +
      pace.monumentsPerDay +
      pace.restaurantsPerDay +
      pace.cafesPerDay +
      pace.barsPerDay +
      pace.shopsPerDay +
      pace.naturePerDay;
    if (totalRequested > 0) {
      const fallback = pickFromPool(
        pools.poolSource,
        Math.min(3, totalRequested),
        anchor.lat,
        anchor.lng,
        'morning',
        1,
        undefined,
        true
      );
      const optFallback = optimizeBlockRoute(
        fallback.map((p) => ({ place: p })),
        startAnchorLoc || anchor,
        endAnchorLoc || undefined
      );
      optFallback.forEach((item) => baseSightseeingSequence.push(item));
    }
  }

  // Build final sequence including Morning Start, Fixed Stops, optional Midday Break, and Evening Return
  const plannedSequence: PlannedItem[] = [];
  if (startAnchorLoc) {
    plannedSequence.push({
      place: anchorLocationToSavedPlace(startAnchorLoc, 'morning_start'),
      anchorKind: 'morning_start',
      customDurationMinutes: 0,
      customLabel: 'Partenza mattutina',
    });
  }

  if (sortedFixedEntries.length > 0) {
    // Time-slotted window placement around hard-locked fixed stops
    interface FreeWindow {
      startMins: number;
      endMins: number;
      startCoord: { lat: number; lng: number };
      endCoord?: { lat: number; lng: number };
      items: PlannedItem[];
      usedMins: number;
    }

    const fixedPlannedItems: PlannedItem[] = sortedFixedEntries.map((entry) => ({
      place: entry.place,
      explicitSlot: entry.mealSlot,
      fixedBooking: entry.booking,
      customDurationMinutes: entry.booking.durationMinutes,
      customLabel: `Prenotazione fissa (${entry.booking.durationMinutes}m)`,
    }));

    const windows: FreeWindow[] = [];
    let cursorStart = startMins;
    let cursorCoord: { lat: number; lng: number } = startAnchorLoc
      ? { lat: startAnchorLoc.lat, lng: startAnchorLoc.lng }
      : { lat: anchor.lat, lng: anchor.lng };

    for (let i = 0; i < sortedFixedEntries.length; i++) {
      const entry = sortedFixedEntries[i];
      const fStart = getFixedStopStartMinutes(entry.booking);
      const fEnd = getFixedStopEndMinutes(entry.booking);
      windows.push({
        startMins: cursorStart,
        endMins: fStart,
        startCoord: cursorCoord,
        endCoord: { lat: entry.place.lat, lng: entry.place.lng },
        items: [],
        usedMins: 0,
      });
      cursorStart = Math.max(cursorStart, fEnd);
      cursorCoord = { lat: entry.place.lat, lng: entry.place.lng };
    }
    windows.push({
      startMins: cursorStart,
      endMins,
      startCoord: cursorCoord,
      endCoord: endAnchorLoc ? { lat: endAnchorLoc.lat, lng: endAnchorLoc.lng } : undefined,
      items: [],
      usedMins: 0,
    });

    // Optional midday break: insert into a window only if its target slot doesn't overlap a fixed stop
    if (activeMiddayBreak && activeMiddayBreak.location && breakTargetMins !== null) {
      const breakEndMins = breakTargetMins + activeMiddayBreak.durationMinutes;
      const overlapsFixed = sortedFixedEntries.some((entry) => {
        const fs = getFixedStopStartMinutes(entry.booking);
        const fe = getFixedStopEndMinutes(entry.booking);
        return breakTargetMins < fe && fs < breakEndMins;
      });
      if (!overlapsFixed) {
        let bestBreakWinIdx = -1;
        let bestBreakDelta = Infinity;
        windows.forEach((w, idx) => {
          const capacity = w.endMins - w.startMins;
          if (capacity < activeMiddayBreak.durationMinutes + 15) return;
          const mid = (w.startMins + w.endMins) / 2;
          const delta = Math.abs(mid - breakTargetMins);
          if (delta < bestBreakDelta) {
            bestBreakDelta = delta;
            bestBreakWinIdx = idx;
          }
        });
        if (bestBreakWinIdx >= 0) {
          windows[bestBreakWinIdx].items.push({
            place: anchorLocationToSavedPlace(activeMiddayBreak.location, 'midday_break'),
            anchorKind: 'midday_break',
            customDurationMinutes: activeMiddayBreak.durationMinutes,
            customLabel: `Sosta intermedia (${activeMiddayBreak.durationMinutes}m · target ${activeMiddayBreak.targetTime})`,
          });
          windows[bestBreakWinIdx].usedMins += activeMiddayBreak.durationMinutes + 15;
        }
      }
    }

    const freeItemsOrdered = [...baseSightseeingSequence];

    for (const item of freeItemsOrdered) {
      const dwell = estimateItemDwell(item);
      const itemCost = dwell + 16; // dwell + conservative transit buffer
      const openIntervals = getDayOpenIntervals(item.place, weekday);

      let bestWinIdx = -1;
      let bestWinScore = -Infinity;

      for (let wIdx = 0; wIdx < windows.length; wIdx++) {
        const w = windows[wIdx];
        const remaining = w.endMins - w.startMins - w.usedMins;
        // Require enough room (leaving buffer for transit to the next fixed stop)
        const transitBuffer = w.endCoord ? 15 : 0;
        if (remaining < dwell + transitBuffer) continue;

        let score = 0;

        // Meal slot temporal affinity
        if (item.explicitSlot) {
          const [mStart, mEnd] = getMealTargetRange(item.explicitSlot);
          const overlap = Math.min(w.endMins, mEnd) - Math.max(w.startMins, mStart);
          if (overlap < Math.min(35, dwell * 0.5)) continue;
          score += overlap * 3;
        } else {
          // Verify opening hours compatibility with this window when published
          if (openIntervals && openIntervals.length > 0) {
            const fitsOpen = openIntervals.some(
              ([o, c]) => Math.max(o, w.startMins) + Math.min(dwell, 45) <= Math.min(c, w.endMins)
            );
            if (!fitsOpen) continue;
            score += 40;
          }
          // Balance remaining headroom across windows
          score += Math.min(180, remaining) * 0.25;
        }

        // Geographic affinity to window start/end anchors
        const distFromStart = calculateDistanceMeters(
          w.startCoord.lat,
          w.startCoord.lng,
          item.place.lat,
          item.place.lng
        );
        const distToEnd = w.endCoord
          ? calculateDistanceMeters(item.place.lat, item.place.lng, w.endCoord.lat, w.endCoord.lng)
          : distFromStart;
        score -= (distFromStart + distToEnd) / 220;

        if (score > bestWinScore) {
          bestWinScore = score;
          bestWinIdx = wIdx;
        }
      }

      if (bestWinIdx >= 0) {
        windows[bestWinIdx].items.push(item);
        windows[bestWinIdx].usedMins += itemCost;
      } else {
        // Free item couldn't fit any window around today's bookings -> release usageCount for other days
        const prevCount = usageCount.get(item.place.id) || 0;
        if (prevCount > 0) {
          usageCount.set(item.place.id, prevCount - 1);
        }
      }
    }

    // Route each window geographically and interleave with fixed stops
    for (let wIdx = 0; wIdx < windows.length; wIdx++) {
      const w = windows[wIdx];
      if (w.items.length > 0) {
        const breakfasts = w.items.filter((it) => it.explicitSlot === 'breakfast');
        const lunches = w.items.filter((it) => it.explicitSlot === 'lunch');
        const middayBreaks = w.items.filter((it) => it.anchorKind === 'midday_break');
        const aperitivos = w.items.filter((it) => it.explicitSlot === 'aperitivo');
        const dinners = w.items.filter((it) => it.explicitSlot === 'dinner');
        const lateBars = w.items.filter(
          (it) => !it.explicitSlot && !it.anchorKind && it.customLabel?.includes('Dopocena')
        );
        const regularSights = w.items.filter(
          (it) =>
            !it.explicitSlot && !it.anchorKind && !it.customLabel?.includes('Dopocena')
        );

        const routedSights = adjustBlockForClosingTimes(
          optimizeBlockRoute(regularSights, w.startCoord, w.endCoord, {
            preferNeighborhoodCohesion: isWalkingOnly,
          }),
          weekday,
          dateIso
        );

        // Keep natural chronological order inside each window
        const orderedWindowItems: PlannedItem[] = [
          ...breakfasts,
          ...(w.startMins < 780 ? routedSights : []),
          ...lunches,
          ...middayBreaks,
          ...(w.startMins >= 780 ? routedSights : []),
          ...aperitivos,
          ...dinners,
          ...lateBars,
        ];

        plannedSequence.push(...orderedWindowItems);
      }

      if (wIdx < fixedPlannedItems.length) {
        plannedSequence.push(fixedPlannedItems[wIdx]);
      }
    }
  } else if (activeMiddayBreak && activeMiddayBreak.location && breakTargetMins !== null) {
    const breakLoc = activeMiddayBreak.location;
    const breakResumeMins = breakTargetMins + activeMiddayBreak.durationMinutes;

    const preBreakfast: PlannedItem[] = [];
    const preLunch: PlannedItem[] = [];
    const postLunch: PlannedItem[] = [];
    const eveningFixed: PlannedItem[] = [];
    const mustPreSights: PlannedItem[] = [];
    const mustPostSights: PlannedItem[] = [];
    const flexSights: PlannedItem[] = [];

    for (const item of baseSightseeingSequence) {
      if (item.explicitSlot === 'breakfast') {
        preBreakfast.push(item);
        continue;
      }
      if (item.explicitSlot === 'lunch') {
        if (breakTargetMins >= 765) preLunch.push(item);
        else postLunch.push(item);
        continue;
      }
      if (
        item.explicitSlot === 'aperitivo' ||
        item.explicitSlot === 'dinner' ||
        item.customLabel?.includes('Dopocena')
      ) {
        eveningFixed.push(item);
        continue;
      }

      const intervals = getDayOpenIntervals(item.place, weekday);
      if (intervals && intervals.length > 0) {
        const dwell = estimateItemDwell(item);
        const canFitBefore = intervals.some(
          ([o, c]) =>
            Math.max(o, startMins) + Math.min(dwell, 45) <= Math.min(c, breakTargetMins + 15)
        );
        const canFitAfter = intervals.some(
          ([o, c]) => Math.max(o, breakResumeMins) + Math.min(dwell, 45) <= c
        );
        if (canFitBefore && !canFitAfter) {
          mustPreSights.push(item);
          continue;
        }
        if (canFitAfter && !canFitBefore) {
          mustPostSights.push(item);
          continue;
        }
      }
      flexSights.push(item);
    }

    const preSights: PlannedItem[] = [...mustPreSights];
    const postSights: PlannedItem[] = [...mustPostSights];

    let simMins = startMins;
    let simCoord: { lat: number; lng: number } = startAnchorLoc
      ? { lat: startAnchorLoc.lat, lng: startAnchorLoc.lng }
      : preBreakfast[0]?.place || preSights[0]?.place || anchor;

    const advanceSim = (target: PlannedItem) => {
      const dist = calculateDistanceMeters(
        simCoord.lat,
        simCoord.lng,
        target.place.lat,
        target.place.lng
      );
      const legMins = estimateTransitDurationMinutes(
        dist,
        eff.travelMode,
        eff.allowedTransitOptions
      );
      simMins += legMins + estimateItemDwell(target);
      simCoord = { lat: target.place.lat, lng: target.place.lng };
    };

    preBreakfast.forEach(advanceSim);
    preSights.forEach(advanceSim);
    const reservedLunchMins = preLunch.reduce((sum, it) => sum + estimateItemDwell(it) + 12, 0);

    for (const item of flexSights) {
      const toItemDist = calculateDistanceMeters(
        simCoord.lat,
        simCoord.lng,
        item.place.lat,
        item.place.lng
      );
      const toItemMins = estimateTransitDurationMinutes(
        toItemDist,
        eff.travelMode,
        eff.allowedTransitOptions
      );
      const itemDwell = estimateItemDwell(item);
      const returnDist = calculateDistanceMeters(
        item.place.lat,
        item.place.lng,
        breakLoc.lat,
        breakLoc.lng
      );
      const returnMins = estimateTransitDurationMinutes(
        returnDist,
        eff.travelMode,
        eff.allowedTransitOptions
      );
      const projectedArrivalAtBreak =
        simMins + toItemMins + itemDwell + reservedLunchMins + returnMins;

      if (projectedArrivalAtBreak <= breakTargetMins + 20) {
        preSights.push(item);
        simMins += toItemMins + itemDwell;
        simCoord = { lat: item.place.lat, lng: item.place.lng };
      } else {
        postSights.push(item);
      }
    }

    const preStartRef = preBreakfast[0]
      ? { lat: preBreakfast[0].place.lat, lng: preBreakfast[0].place.lng }
      : startAnchorLoc
      ? { lat: startAnchorLoc.lat, lng: startAnchorLoc.lng }
      : anchor;
    const preEndRef = preLunch[0]
      ? { lat: preLunch[0].place.lat, lng: preLunch[0].place.lng }
      : { lat: breakLoc.lat, lng: breakLoc.lng };
    const orderedPreSights = optimizeBlockRoute(preSights, preStartRef, preEndRef);

    const postStartRef = postLunch[0]
      ? { lat: postLunch[0].place.lat, lng: postLunch[0].place.lng }
      : { lat: breakLoc.lat, lng: breakLoc.lng };
    const postEndRef = eveningFixed[0]
      ? { lat: eveningFixed[0].place.lat, lng: eveningFixed[0].place.lng }
      : endAnchorLoc
      ? { lat: endAnchorLoc.lat, lng: endAnchorLoc.lng }
      : undefined;
    const orderedPostSights = adjustBlockForClosingTimes(
      optimizeBlockRoute(postSights, postStartRef, postEndRef, {
        preferNeighborhoodCohesion: isWalkingOnly,
      }),
      weekday,
      dateIso
    );

    plannedSequence.push(...preBreakfast, ...orderedPreSights, ...preLunch);
    plannedSequence.push({
      place: anchorLocationToSavedPlace(breakLoc, 'midday_break'),
      anchorKind: 'midday_break',
      customDurationMinutes: activeMiddayBreak.durationMinutes,
      customLabel: `Sosta intermedia (${activeMiddayBreak.durationMinutes}m · target ${activeMiddayBreak.targetTime})`,
    });
    plannedSequence.push(...postLunch, ...orderedPostSights, ...eveningFixed);
  } else {
    plannedSequence.push(...baseSightseeingSequence);
  }

  if (endAnchorLoc) {
    plannedSequence.push({
      place: anchorLocationToSavedPlace(endAnchorLoc, 'evening_return'),
      anchorKind: 'evening_return',
      customDurationMinutes: 0,
      customLabel: 'Rientro serale',
    });
  }

  // 9. Simulate, trim to fit fixed barriers & endTime, and enforce strict zero out-of-hours guarantee
  const mustSeeIdSet = new Set(guaranteedMustSees.map((p) => p.id));
  const { workingSeq, sim, trimmedStopsCount } = trimAndRepairDayTimeline({
    plannedSequence,
    startMins,
    endMins,
    weekday,
    eff,
    pools,
    scoreMap,
    usageCount,
    todayChosenIds,
    mustSeeIdSet,
    lockedStopDurations,
  });

  const { stops, totalDist, totalTransitMins, finalMins } = sim;
  const dayColor = DAY_COLORS[dayIdx % DAY_COLORS.length];
  const mainSight =
    workingSeq.find((s) => Boolean(s.fixedBooking))?.place ||
    workingSeq.find((s) => !s.explicitSlot && !s.anchorKind)?.place ||
    stops.find((s) => !s.anchorKind)?.place ||
    stops[0]?.place;
  const zoneLabel = routingProfile.useProgressiveSweep
    ? anchor.zoneHint
    : mainSight
    ? mainSight.title.split('(')[0].trim()
    : `Giorno ${dayIdx + 1}`;
  const dayTitle = `Giorno ${dayIdx + 1}: ${zoneLabel}`;

  return {
    dayNumber: dayIdx + 1,
    date: formatItalianDayLabel(dateIso),
    dateIso,
    weekday,
    title: dayTitle,
    color: dayColor,
    stops,
    totalDistanceMeters: totalDist,
    totalDurationMinutes: totalTransitMins,
    startTime: stops[0]?.arrivalTime || eff.startTime || DEFAULT_START_TIME,
    endTime: minutesToTime(finalMins),
    targetStartTime: eff.startTime,
    targetEndTime: eff.endTime,
    trimmedStopsCount,
    isCustomized: eff.isCustomized,
    effectiveTravelMode: eff.travelMode,
  };
}
