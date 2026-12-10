import {
  DailyPaceConfig,
  GroupMember,
  PlaceCategory,
  SavedPlace,
  TravelDiscoveryMode,
  TravelPace,
  TripConfig,
} from '../../types/trip';

export const DEFAULT_DAILY_PACE_CONFIG: DailyPaceConfig = {
  museumsPerDay: 1,
  monumentsPerDay: 2,
  restaurantsPerDay: 2,
  cafesPerDay: 1,
  barsPerDay: 1,
  shopsPerDay: 1,
  naturePerDay: 1,
};

export function isPlaceInWantToGo(place: SavedPlace): boolean {
  return (
    place.listType === 'want_to_go' ||
    (place.listIds || []).includes('list-want-to-go') ||
    (place.listNames || []).some((n) => n.toLowerCase().includes('want to go'))
  );
}

export function isPlaceInFavorites(place: SavedPlace): boolean {
  return (
    place.listType === 'favorite' ||
    (place.listIds || []).includes('list-favoriti') ||
    (place.listNames || []).some((n) => n.toLowerCase().includes('favorit'))
  );
}

/**
 * Canonical vote status resolver: treats `place.votes` as the single source of truth
 * (falling back to legacy `member.mustSeePlaceIds` only for old saved backups).
 */
export function getPlaceVoteStatus(
  place: SavedPlace,
  members: GroupMember[]
): 'must_see' | 'skip' | 'neutral' {
  const votes = place.votes || {};
  const voteValues = Object.values(votes);
  if (voteValues.includes('no')) return 'skip';
  if (voteValues.includes('yes')) return 'must_see';
  if (members.some((m) => m.mustSeePlaceIds?.includes(place.id))) return 'must_see';
  return 'neutral';
}

export interface GroupDerivedProfile {
  consensusPace: TravelPace;
  targetBudgetLevel: number; // 1 = $, 2 = $$, 3 = $$$
  budgetLabel: '$' | '$$' | '$$$';
  dietaryTags: string[];
  hasVegetarian: boolean;
  hasVegan: boolean;
  hasGlutenFree: boolean;
  hasHalal: boolean;
  hasKosher: boolean;
  hasDairyFree: boolean;
  interestWeights: Record<PlaceCategory, number>;
  recommendedDailyPace: DailyPaceConfig;
  summaryText: string;
}

export function deriveGroupProfile(members: GroupMember[]): GroupDerivedProfile {
  const list = members.length > 0 ? members : [];
  const n = Math.max(1, list.length);

  // 1. Consensus Pace
  const paceScore =
    list.reduce((sum, m) => sum + (m.pace === 'relaxed' ? 0 : m.pace === 'packed' ? 2 : 1), 0) / n;
  const consensusPace: TravelPace =
    list.length === 0
      ? 'moderate'
      : paceScore < 0.65
      ? 'relaxed'
      : paceScore > 1.35
      ? 'packed'
      : 'moderate';

  // 2. Consensus Budget ($ = 1, $$ = 2, $$$ = 3)
  const budgetAvg =
    list.length === 0
      ? 2
      : list.reduce((sum, m) => sum + (m.budget === '$' ? 1 : m.budget === '$$$' ? 3 : 2), 0) / n;
  const targetBudgetLevel = Math.round(budgetAvg);
  const budgetLabel: '$' | '$$' | '$$$' =
    targetBudgetLevel <= 1 ? '$' : targetBudgetLevel >= 3 ? '$$$' : '$$';

  // 3. Dietary union (any restriction in the group matters for restaurant selection)
  const dietarySet = new Set<string>();
  list.forEach((m) => {
    (m.dietary || []).forEach((d) => {
      const cleaned = d?.trim();
      if (
        cleaned &&
        cleaned.toLowerCase() !== 'none' &&
        cleaned.toLowerCase() !== 'nessuna'
      ) {
        dietarySet.add(cleaned);
      }
    });
  });
  const dietaryTags = Array.from(dietarySet);
  const dietLower = dietaryTags.map((d) => d.toLowerCase());
  const hasVegan = dietLower.some((d) => d.includes('vegan'));
  const hasVegetarian = hasVegan || dietLower.some((d) => d.includes('vegetar'));
  const hasGlutenFree = dietLower.some((d) => d.includes('gluten') || d.includes('celiac'));
  const hasHalal = dietLower.some((d) => d.includes('halal'));
  const hasKosher = dietLower.some((d) => d.includes('kosher'));
  const hasDairyFree = dietLower.some((d) => d.includes('dairy') || d.includes('lattos'));

  // 4. Category interest weights (0..1 fraction of group interested)
  const allCats: PlaceCategory[] = [
    'Sightseeing',
    'Food & Drink',
    'Culture & Museum',
    'Nature & Outdoors',
    'Shopping & Nightlife',
    'Cafe & Bakery',
    'Viewpoint',
    'Other',
  ];
  const interestWeights = {} as Record<PlaceCategory, number>;
  for (const cat of allCats) {
    const count = list.filter((m) => m.interests?.includes(cat)).length;
    interestWeights[cat] = list.length > 0 ? count / list.length : 0;
  }

  // 5. Recommended DailyPaceConfig driven by pace + interests
  const baseByPace: DailyPaceConfig =
    consensusPace === 'relaxed'
      ? {
          museumsPerDay: 1,
          monumentsPerDay: 1,
          restaurantsPerDay: 1,
          cafesPerDay: 1,
          barsPerDay: 0,
          shopsPerDay: 0,
          naturePerDay: 1,
        }
      : consensusPace === 'packed'
      ? {
          museumsPerDay: 2,
          monumentsPerDay: 3,
          restaurantsPerDay: 2,
          cafesPerDay: 1,
          barsPerDay: 1,
          shopsPerDay: 1,
          naturePerDay: 1,
        }
      : { ...DEFAULT_DAILY_PACE_CONFIG };

  const recommendedDailyPace: DailyPaceConfig = { ...baseByPace };
  if (list.length > 0) {
    if (interestWeights['Culture & Museum'] >= 0.5) {
      recommendedDailyPace.museumsPerDay = Math.min(3, baseByPace.museumsPerDay + 1);
    } else if (interestWeights['Culture & Museum'] === 0 && baseByPace.museumsPerDay > 0) {
      recommendedDailyPace.museumsPerDay = Math.max(0, baseByPace.museumsPerDay - 1);
    }

    if (interestWeights['Nature & Outdoors'] >= 0.5 || interestWeights['Viewpoint'] >= 0.5) {
      recommendedDailyPace.naturePerDay = Math.min(2, baseByPace.naturePerDay + 1);
    }

    if (interestWeights['Shopping & Nightlife'] >= 0.5) {
      recommendedDailyPace.shopsPerDay = Math.min(2, Math.max(1, baseByPace.shopsPerDay));
      recommendedDailyPace.barsPerDay = Math.min(2, Math.max(1, baseByPace.barsPerDay));
    }

    if (interestWeights['Food & Drink'] >= 0.5) {
      recommendedDailyPace.restaurantsPerDay = Math.min(3, Math.max(2, baseByPace.restaurantsPerDay));
    }

    if (interestWeights['Cafe & Bakery'] >= 0.5) {
      recommendedDailyPace.cafesPerDay = Math.min(2, Math.max(1, baseByPace.cafesPerDay));
    }
  }

  const paceLabel =
    consensusPace === 'relaxed'
      ? 'Rilassato'
      : consensusPace === 'packed'
      ? 'Intenso'
      : 'Bilanciato';
  const topInterests = allCats
    .filter((c) => interestWeights[c] > 0)
    .sort((a, b) => interestWeights[b] - interestWeights[a])
    .slice(0, 3);
  const summaryParts = [
    `Ritmo ${paceLabel}`,
    `Budget ${budgetLabel}`,
    ...(dietaryTags.length > 0 ? [`Dieta: ${dietaryTags.join(', ')}`] : []),
    ...(topInterests.length > 0 ? [`Interessi: ${topInterests.join(', ')}`] : []),
  ];

  return {
    consensusPace,
    targetBudgetLevel,
    budgetLabel,
    dietaryTags,
    hasVegetarian,
    hasVegan,
    hasGlutenFree,
    hasHalal,
    hasKosher,
    hasDairyFree,
    interestWeights,
    recommendedDailyPace,
    summaryText: summaryParts.join(' · '),
  };
}

export function applyGroupPreferencesToConfig(
  config: TripConfig,
  members: GroupMember[]
): TripConfig {
  if (members.length === 0) return config;
  const profile = deriveGroupProfile(members);
  return {
    ...config,
    groupPace: profile.consensusPace,
    dailyPaceConfig: { ...profile.recommendedDailyPace },
  };
}

export function computeGroupScore(
  place: SavedPlace,
  members: GroupMember[],
  discoveryMode: TravelDiscoveryMode = 'balanced',
  precomputedProfile?: GroupDerivedProfile
): number {
  let score = 0;

  const overlapCount = place.listIds?.length || 1;
  const isWant = isPlaceInWantToGo(place);
  const isFav = isPlaceInFavorites(place);

  if (discoveryMode === 'discover_new') {
    if (isWant) score += 36;
    if (isFav && !isWant) score -= 22;
    if (overlapCount >= 2 && isWant) score += 12;
  } else if (discoveryMode === 'favorites_first') {
    if (isFav) score += 38;
    if (overlapCount >= 2) score += overlapCount * 8;
    if (isWant && !isFav) score -= 10;
  } else {
    if (overlapCount >= 2) score += overlapCount * 10;
    if (isFav) score += 10;
    if (isWant) score += 9;
  }

  if (place.note && place.note.trim().length > 2) {
    score += 5;
  }

  if (place.rating) {
    score += (place.rating - 4.0) * 6;
  }

  // Must-see & Salta votes (strongest signal)
  const voteStatus = getPlaceVoteStatus(place, members);
  if (voteStatus === 'must_see') score += 220;
  else if (voteStatus === 'skip') score -= 1000;

  if (members.length > 0) {
    const profile = precomputedProfile ?? deriveGroupProfile(members);

    // 1) Group Interests — strong meaningful weight (up to +34)
    const interestRatio = profile.interestWeights[place.category] || 0;
    score += Math.round(interestRatio * 34);

    // 2) Group Budget vs Google Places priceLevel (0..4)
    if (typeof place.priceLevel === 'number' && Number.isFinite(place.priceLevel)) {
      const diff = place.priceLevel - profile.targetBudgetLevel;
      if (diff <= 0) {
        score += 14;
      } else if (diff === 1) {
        score -= 18;
      } else {
        score -= 36;
      }
    }

    // 3) Group Dietary requirements for dining/food/cafe venues
    const isFoodVenue =
      place.role === 'food' ||
      place.category === 'Food & Drink' ||
      place.category === 'Cafe & Bakery';
    if (isFoodVenue && profile.dietaryTags.length > 0) {
      const venueText = `${place.title} ${place.note || ''} ${(place.tags || []).join(' ')} ${(
        place.googlePlaceTypes || []
      ).join(' ')}`.toLowerCase();

      if (profile.hasVegetarian || profile.hasVegan) {
        if (
          place.servesVegetarianFood === true ||
          /\b(vegan|vegetar|plant[\s-]?based|bio|organic|insalat|salad|falafel|hummus)\b/i.test(
            venueText
          )
        ) {
          score += 24;
        }
        if (
          place.servesVegetarianFood === false ||
          /\b(steakhouse|macelleria|braceria|churrasc|bbq|barbecue|meat\s*house|ostriche|huitr|seafood\s*only|fish\s*market)\b/i.test(
            venueText
          )
        ) {
          score -= 38;
        }
      }

      if (profile.hasGlutenFree) {
        if (/\b(gluten[\s-]?free|senza\s*glutine|celiac|sarrasin|buckwheat)\b/i.test(venueText)) {
          score += 22;
        }
      }
      if (profile.hasHalal && /\bhalal\b/i.test(venueText)) {
        score += 22;
      }
      if (profile.hasKosher && /\bkosher\b/i.test(venueText)) {
        score += 22;
      }
      if (profile.hasDairyFree && /\b(dairy[\s-]?free|senza\s*lattos|vegan)\b/i.test(venueText)) {
        score += 18;
      }
    }
  }

  return score;
}
