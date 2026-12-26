import {
  DailyPaceConfig,
  DayOverrideConfig,
  HybridTransportOption,
  SpecificTransitMode,
  TravelMode,
  TravelPace,
  TripConfig,
} from '../../types/trip';
import {
  ResolvedDailyAnchors,
  hasCustomAnchorsOverride,
  resolveEffectiveAnchors,
} from '../anchors';
import {
  DEFAULT_END_TIME,
  DEFAULT_START_TIME,
  MealWindowAvailability,
  getMealWindowAvailability,
  normalizeTimeWindow,
} from '../timeWindow';
import {
  addDaysIso,
  clampEndDate,
  getDateRangeIso,
  getTodayIso,
} from '../openingHours';
import { calculateDistanceMeters as canonicalDistanceMeters } from '../timeUtils';
import { DEFAULT_DAILY_PACE_CONFIG } from './groupScoring';

export const PACE_PRESETS: {
  id: string;
  name: string;
  tagline: string;
  badge: string;
  groupPace: TravelPace;
  config: DailyPaceConfig;
}[] = [
  {
    id: 'balanced',
    name: 'Balanced Explorer',
    tagline: '1 museum, 2 monuments, 2 dining, 1 cafe, 1 drinks, 1 shop, 1 park',
    badge: 'Popular',
    groupPace: 'moderate',
    config: {
      museumsPerDay: 1,
      monumentsPerDay: 2,
      restaurantsPerDay: 2,
      cafesPerDay: 1,
      barsPerDay: 1,
      shopsPerDay: 1,
      naturePerDay: 1,
    },
  },
  {
    id: 'culture_art',
    name: 'Culture & Art',
    tagline: '2 museums, 2 monuments, 1 dining, 1 cafe & 1 wine bar',
    badge: 'Art Lovers',
    groupPace: 'moderate',
    config: {
      museumsPerDay: 2,
      monumentsPerDay: 2,
      restaurantsPerDay: 1,
      cafesPerDay: 1,
      barsPerDay: 1,
      shopsPerDay: 0,
      naturePerDay: 0,
    },
  },
  {
    id: 'gastronomy_shopping',
    name: 'Food, Wine & Shops',
    tagline: '2 dining, 2 cafes/colazioni, 1 vino, 2 shops & 1 monument',
    badge: 'Food & Wine',
    groupPace: 'moderate',
    config: {
      museumsPerDay: 0,
      monumentsPerDay: 1,
      restaurantsPerDay: 2,
      cafesPerDay: 2,
      barsPerDay: 1,
      shopsPerDay: 2,
      naturePerDay: 1,
    },
  },
  {
    id: 'road_trip',
    name: 'Road Trip & Nature',
    tagline: '2 scenic sights, 2 nature/beaches, 2 dining, 1 aperitivo',
    badge: 'Road Trip',
    groupPace: 'packed',
    config: {
      museumsPerDay: 0,
      monumentsPerDay: 2,
      restaurantsPerDay: 2,
      cafesPerDay: 1,
      barsPerDay: 1,
      shopsPerDay: 0,
      naturePerDay: 2,
    },
  },
  {
    id: 'slow_travel',
    name: 'Relaxed / Slow',
    tagline: '1 museum, 1 sight, 1 sit-down meal, 1 cafe & 1 scenic park',
    badge: 'Easy Pace',
    groupPace: 'relaxed',
    config: {
      museumsPerDay: 1,
      monumentsPerDay: 1,
      restaurantsPerDay: 1,
      cafesPerDay: 1,
      barsPerDay: 0,
      shopsPerDay: 0,
      naturePerDay: 1,
    },
  },
];

export interface ResolvedDayConfig {
  dailyPaceConfig: DailyPaceConfig;
  groupPace: TravelPace;
  startTime: string;
  endTime: string;
  travelMode: TravelMode;
  allowedTransitOptions: HybridTransportOption[];
  includeBreakfastWindow: boolean;
  includeLunchWindow: boolean;
  includeAperitivoWindow: boolean;
  includeDinnerWindow: boolean;
  mealAvailability: MealWindowAvailability;
  anchors: ResolvedDailyAnchors;
  variationSeed: number;
  isCustomized: boolean;
}

export const ALL_HYBRID_OPTIONS: {
  id: HybridTransportOption;
  label: string;
  icon: string;
  desc: string;
}[] = [
  { id: 'walk', label: 'Piedi', icon: '🚶', desc: 'Passeggiate (< 1,3 km)' },
  { id: 'metro', label: 'Metro / Bus', icon: '🚇', desc: 'Trasporto pubblico urbano' },
  { id: 'taxi', label: 'Taxi / Uber', icon: '🚕', desc: 'Corsa diretta su richiesta' },
  { id: 'train', label: 'Treno', icon: '🚆', desc: 'Regionale e alta velocità' },
  { id: 'rent_car', label: 'Auto Noleggio', icon: '🚗', desc: 'Guida autonoma / road trip' },
  { id: 'private_car', label: 'Auto Privata', icon: '🚘', desc: 'Auto o driver privato' },
  { id: 'airplane', label: 'Aereo', icon: '✈️', desc: 'Tratte lunghe (> 400 km)' },
];

export const MIX_WALK_METRO_OPTIONS: HybridTransportOption[] = ['walk', 'metro'];

export const DEFAULT_HYBRID_OPTIONS: HybridTransportOption[] = ['walk', 'metro'];

export function hasCustomDayOverride(ov?: DayOverrideConfig): boolean {
  if (!ov) return false;
  return (
    ov.dailyPaceConfig !== undefined ||
    ov.groupPace !== undefined ||
    ov.startTime !== undefined ||
    ov.endTime !== undefined ||
    ov.travelMode !== undefined ||
    ov.allowedTransitOptions !== undefined ||
    ov.includeBreakfastWindow !== undefined ||
    ov.includeLunchWindow !== undefined ||
    ov.includeAperitivoWindow !== undefined ||
    ov.includeDinnerWindow !== undefined ||
    hasCustomAnchorsOverride(ov.dailyAnchors)
  );
}

export function normalizeAllowedTransitOptions(
  mode: TravelMode | undefined,
  options?: HybridTransportOption[]
): HybridTransportOption[] {
  if (options && options.length > 0) {
    return Array.from(new Set(options));
  }
  if (mode === 'WALK') return ['walk'];
  if (mode === 'TRANSIT') return ['metro', 'train'];
  if (mode === 'DRIVE') return ['rent_car'];
  return [...MIX_WALK_METRO_OPTIONS];
}

export function deriveTravelModeFromOptions(
  options?: HybridTransportOption[]
): TravelMode {
  const opts =
    options && options.length > 0 ? Array.from(new Set(options)) : MIX_WALK_METRO_OPTIONS;
  if (opts.length === 1) {
    if (opts[0] === 'walk') return 'WALK';
    if (opts[0] === 'metro' || opts[0] === 'train') return 'TRANSIT';
    if (opts[0] === 'rent_car' || opts[0] === 'private_car') return 'DRIVE';
  }
  return 'HYBRID';
}

export function resolveEffectiveDayConfig(
  config: TripConfig,
  dateIso: string
): ResolvedDayConfig {
  const ov = config.dayOverrides?.[dateIso];
  const basePace = config.dailyPaceConfig || DEFAULT_DAILY_PACE_CONFIG;
  const baseAllowed = normalizeAllowedTransitOptions(
    config.travelMode,
    config.allowedTransitOptions
  );
  const effectiveAllowed =
    ov?.allowedTransitOptions && ov.allowedTransitOptions.length > 0
      ? [...ov.allowedTransitOptions]
      : ov?.travelMode
      ? normalizeAllowedTransitOptions(ov.travelMode)
      : [...baseAllowed];
  const anchors = resolveEffectiveAnchors(config.dailyAnchors, ov?.dailyAnchors);
  const normWin = normalizeTimeWindow(
    ov?.startTime ?? config.startTime ?? DEFAULT_START_TIME,
    ov?.endTime ?? config.endTime ?? DEFAULT_END_TIME
  );
  const mealAvailability = getMealWindowAvailability(normWin.startTime, normWin.endTime);

  const rawBreakfast =
    ov?.includeBreakfastWindow !== undefined
      ? ov.includeBreakfastWindow
      : config.includeBreakfastWindow !== false;
  const rawLunch =
    ov?.includeLunchWindow !== undefined
      ? ov.includeLunchWindow
      : config.includeLunchWindow !== false;
  const rawAperitivo =
    ov?.includeAperitivoWindow !== undefined
      ? ov.includeAperitivoWindow
      : config.includeAperitivoWindow !== false;
  const rawDinner =
    ov?.includeDinnerWindow !== undefined
      ? ov.includeDinnerWindow
      : config.includeDinnerWindow !== false;

  return {
    dailyPaceConfig: ov?.dailyPaceConfig ? { ...ov.dailyPaceConfig } : { ...basePace },
    groupPace: ov?.groupPace ?? config.groupPace ?? 'moderate',
    startTime: normWin.startTime,
    endTime: normWin.endTime,
    travelMode: deriveTravelModeFromOptions(effectiveAllowed),
    allowedTransitOptions: effectiveAllowed,
    includeBreakfastWindow: mealAvailability.breakfast && rawBreakfast,
    includeLunchWindow: mealAvailability.lunch && rawLunch,
    includeAperitivoWindow: mealAvailability.aperitivo && rawAperitivo,
    includeDinnerWindow: mealAvailability.dinner && rawDinner,
    mealAvailability,
    anchors,
    variationSeed: ov?.variationSeed ?? config.variationSeed ?? 0,
    isCustomized: hasCustomDayOverride(ov),
  };
}

export function resolveTripDateRange(config: TripConfig): string[] {
  const startIso = config.startDate || getTodayIso();
  const fallbackEnd = addDaysIso(startIso, Math.max(1, config.daysCount || 4) - 1);
  const endIso = clampEndDate(startIso, config.endDate || fallbackEnd);
  return getDateRangeIso(startIso, endIso);
}

export function calculateDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  return Math.round(canonicalDistanceMeters(lat1, lon1, lat2, lon2));
}

export function resolveTransitLeg(
  distanceMeters: number,
  mode: TravelMode,
  allowedOptions?: HybridTransportOption[],
  preferComfortEvening: boolean = false
): {
  durationMinutes: number;
  resolvedMode: SpecificTransitMode;
  modeLabel: string;
  details?: string;
} {
  const options = normalizeAllowedTransitOptions(mode, allowedOptions);

  const hasWalk = options.includes('walk');
  const hasMetro = options.includes('metro');
  const hasTaxi = options.includes('taxi');
  const hasTrain = options.includes('train');
  const hasRentCar = options.includes('rent_car');
  const hasPrivateCar = options.includes('private_car');
  const hasAirplane = options.includes('airplane');

  if (options.length === 1) {
    const only = options[0];
    if (only === 'walk') {
      const dur = Math.max(2, Math.ceil(distanceMeters / 78));
      return { durationMinutes: dur, resolvedMode: 'WALK', modeLabel: 'A piedi', details: 'Solo a piedi' };
    }
    if (only === 'metro') {
      if (distanceMeters <= 420) {
        const dur = Math.max(2, Math.ceil(distanceMeters / 78));
        return { durationMinutes: dur, resolvedMode: 'WALK', modeLabel: 'A piedi (breve)', details: 'Distanza ravvicinata' };
      }
      const dur = Math.max(8, Math.ceil(distanceMeters / 380) + 6);
      return { durationMinutes: dur, resolvedMode: 'METRO', modeLabel: 'Metro / Bus', details: 'Trasporto pubblico' };
    }
    if (only === 'taxi') {
      const dur = Math.max(5, Math.ceil(distanceMeters / 560) + 4);
      return { durationMinutes: dur, resolvedMode: 'TAXI', modeLabel: 'Taxi / Uber', details: 'Corsa diretta' };
    }
    if (only === 'train') {
      const dur = Math.max(12, Math.ceil(distanceMeters / 2000) + 12);
      return { durationMinutes: dur, resolvedMode: 'TRAIN', modeLabel: 'Treno', details: 'Collegamento ferroviario' };
    }
    if (only === 'rent_car') {
      const speed = distanceMeters > 15000 ? 1200 : 620;
      const dur = Math.max(5, Math.ceil(distanceMeters / speed) + 5);
      return { durationMinutes: dur, resolvedMode: 'RENT_CAR', modeLabel: 'Auto Noleggio', details: 'Percorso in auto' };
    }
    if (only === 'private_car') {
      const speed = distanceMeters > 15000 ? 1250 : 650;
      const dur = Math.max(5, Math.ceil(distanceMeters / speed) + 4);
      return { durationMinutes: dur, resolvedMode: 'PRIVATE_CAR', modeLabel: 'Auto Privata', details: 'Auto / driver privato' };
    }
    if (only === 'airplane') {
      const dur = Math.max(75, Math.ceil(distanceMeters / 10000) + 70);
      return { durationMinutes: dur, resolvedMode: 'AIRPLANE', modeLabel: 'Aereo', details: 'Tratta aerea' };
    }
  }

  if (distanceMeters <= 1200) {
    if (hasWalk) {
      const dur = Math.max(2, Math.ceil(distanceMeters / 78));
      return { durationMinutes: dur, resolvedMode: 'WALK', modeLabel: 'A piedi', details: 'Passeggiata di quartiere' };
    }
    if (hasTaxi) {
      const dur = Math.max(5, Math.ceil(distanceMeters / 500) + 4);
      return { durationMinutes: dur, resolvedMode: 'TAXI', modeLabel: 'Taxi / Uber', details: 'Corsa breve' };
    }
    if (hasMetro) {
      const dur = Math.max(7, Math.ceil(distanceMeters / 380) + 5);
      return { durationMinutes: dur, resolvedMode: 'METRO', modeLabel: 'Metro / Bus', details: '1-2 fermate' };
    }
  }

  if (distanceMeters <= 10000) {
    if (hasTaxi && (!hasMetro || preferComfortEvening || distanceMeters > 5500)) {
      const dur = Math.max(7, Math.ceil(distanceMeters / 560) + 5);
      return {
        durationMinutes: dur,
        resolvedMode: 'TAXI',
        modeLabel: 'Taxi / Uber',
        details: preferComfortEvening ? 'Trasferimento serale diretto' : 'Corsa urbana veloce',
      };
    }
    if (hasMetro) {
      const dur = Math.max(9, Math.ceil(distanceMeters / 400) + 6);
      return { durationMinutes: dur, resolvedMode: 'METRO', modeLabel: 'Metro / Bus', details: 'Trasporto pubblico' };
    }
    if (hasPrivateCar) {
      const dur = Math.max(6, Math.ceil(distanceMeters / 680) + 3);
      return { durationMinutes: dur, resolvedMode: 'PRIVATE_CAR', modeLabel: 'Auto Privata', details: 'Trasferimento privato' };
    }
    if (hasRentCar) {
      const dur = Math.max(8, Math.ceil(distanceMeters / 620) + 5);
      return { durationMinutes: dur, resolvedMode: 'RENT_CAR', modeLabel: 'Auto Noleggio', details: 'Breve tragitto in auto' };
    }
    if (hasWalk) {
      const dur = Math.max(5, Math.ceil(distanceMeters / 78));
      return { durationMinutes: dur, resolvedMode: 'WALK', modeLabel: 'A piedi', details: 'Camminata lunga' };
    }
  }

  if (distanceMeters <= 110000) {
    if (hasRentCar) {
      const dur = Math.max(15, Math.ceil(distanceMeters / 1150) + 6);
      return { durationMinutes: dur, resolvedMode: 'RENT_CAR', modeLabel: 'Auto Noleggio', details: 'Tratta stradale regionale' };
    }
    if (hasTrain) {
      const dur = Math.max(20, Math.ceil(distanceMeters / 2000) + 14);
      return { durationMinutes: dur, resolvedMode: 'TRAIN', modeLabel: 'Treno Regionale', details: 'Linea ferroviaria' };
    }
    if (hasPrivateCar) {
      const dur = Math.max(14, Math.ceil(distanceMeters / 1200) + 4);
      return { durationMinutes: dur, resolvedMode: 'PRIVATE_CAR', modeLabel: 'Auto Privata', details: 'Tratta inter-urbana' };
    }
    if (hasTaxi) {
      const dur = Math.max(18, Math.ceil(distanceMeters / 950) + 8);
      return { durationMinutes: dur, resolvedMode: 'TAXI', modeLabel: 'Taxi / Transfer', details: 'Transfer fuori città' };
    }
    if (hasMetro) {
      const dur = Math.max(25, Math.ceil(distanceMeters / 450) + 10);
      return { durationMinutes: dur, resolvedMode: 'METRO', modeLabel: 'Bus / Suburbana', details: 'Trasporto extraurbano' };
    }
    if (hasWalk) {
      const dur = Math.max(15, Math.ceil(distanceMeters / 78));
      return { durationMinutes: dur, resolvedMode: 'WALK', modeLabel: 'A piedi', details: 'Solo piedi abilitato' };
    }
  }

  if (distanceMeters <= 420000) {
    if (hasTrain) {
      const dur = Math.max(35, Math.ceil(distanceMeters / 2800) + 20);
      return { durationMinutes: dur, resolvedMode: 'TRAIN', modeLabel: 'Treno Alta Velocità', details: 'Tratta intercity' };
    }
    if (hasRentCar) {
      const dur = Math.max(45, Math.ceil(distanceMeters / 1400) + 10);
      return { durationMinutes: dur, resolvedMode: 'RENT_CAR', modeLabel: 'Auto Noleggio', details: 'Tappa Road Trip' };
    }
    if (hasPrivateCar) {
      const dur = Math.max(40, Math.ceil(distanceMeters / 1500) + 5);
      return { durationMinutes: dur, resolvedMode: 'PRIVATE_CAR', modeLabel: 'Auto Privata', details: 'Trasferimento lungo' };
    }
    if (hasAirplane) {
      const dur = Math.max(85, Math.ceil(distanceMeters / 10000) + 75);
      return { durationMinutes: dur, resolvedMode: 'AIRPLANE', modeLabel: 'Volo', details: 'Volo regionale' };
    }
  }

  if (hasAirplane) {
    const dur = Math.max(90, Math.ceil(distanceMeters / 10500) + 80);
    return { durationMinutes: dur, resolvedMode: 'AIRPLANE', modeLabel: 'Volo', details: 'Volo interno / lungo raggio' };
  }
  if (hasTrain) {
    const dur = Math.max(60, Math.ceil(distanceMeters / 2800) + 25);
    return { durationMinutes: dur, resolvedMode: 'TRAIN', modeLabel: 'Treno Espresso', details: 'Ferrovia lunga percorrenza' };
  }
  if (hasRentCar) {
    const dur = Math.max(70, Math.ceil(distanceMeters / 1300) + 15);
    return { durationMinutes: dur, resolvedMode: 'RENT_CAR', modeLabel: 'Auto Noleggio', details: 'Tappa autostradale' };
  }
  if (hasWalk) {
    const dur = Math.max(30, Math.ceil(distanceMeters / 78));
    return { durationMinutes: dur, resolvedMode: 'WALK', modeLabel: 'A piedi', details: 'Solo piedi abilitato' };
  }
  return { durationMinutes: 90, resolvedMode: 'PRIVATE_CAR', modeLabel: 'Transfer', details: 'Trasferimento lungo raggio' };
}

export function estimateTransitDurationMinutes(
  distanceMeters: number,
  mode: TravelMode,
  allowedOptions?: HybridTransportOption[]
): number {
  return resolveTransitLeg(distanceMeters, mode, allowedOptions).durationMinutes;
}

export function formatDistance(distanceMeters: number): string {
  if (distanceMeters < 1000) return `${distanceMeters} m`;
  return `${(distanceMeters / 1000).toFixed(1)} km`;
}

export function formatDuration(durationMinutes: number): string {
  if (durationMinutes < 60) return `${durationMinutes}m`;
  const hours = Math.floor(durationMinutes / 60);
  const mins = durationMinutes % 60;
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
}
