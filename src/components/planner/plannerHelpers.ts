import { DailyPaceConfig } from '../../types/trip';
import { PACE_PRESETS } from '../../utils/tripOptimizer';
import { AppLanguage } from '../../i18n/LanguageContext';

export function localizePresetLabel(
  preset: (typeof PACE_PRESETS)[number],
  lang: AppLanguage
): { name: string; badge: string } {
  if (lang === 'en') {
    return { name: preset.name, badge: preset.badge };
  }
  const map: Record<string, { name: string; badge: string }> = {
    balanced: { name: 'Esploratore Bilanciato', badge: 'Popolare' },
    culture_art: { name: 'Cultura & Arte', badge: 'Amanti Arte' },
    gastronomy_shopping: { name: 'Food, Vino & Shopping', badge: 'Food & Vino' },
    road_trip: { name: 'Road Trip & Natura', badge: 'Road Trip' },
    slow_travel: { name: 'Rilassato / Slow', badge: 'Ritmo Calmo' },
  };
  return map[preset.id] || { name: preset.name, badge: preset.badge };
}

export function matchPresetId(pace: DailyPaceConfig): string {
  const match = PACE_PRESETS.find(
    (p) =>
      p.config.museumsPerDay === pace.museumsPerDay &&
      p.config.monumentsPerDay === pace.monumentsPerDay &&
      p.config.restaurantsPerDay === pace.restaurantsPerDay &&
      p.config.cafesPerDay === pace.cafesPerDay &&
      p.config.barsPerDay === pace.barsPerDay &&
      p.config.shopsPerDay === pace.shopsPerDay &&
      p.config.naturePerDay === pace.naturePerDay
  );
  return match ? match.id : 'custom';
}

export function countTotalStops(pace: DailyPaceConfig): number {
  return (
    pace.museumsPerDay +
    pace.monumentsPerDay +
    pace.restaurantsPerDay +
    pace.cafesPerDay +
    pace.barsPerDay +
    pace.shopsPerDay +
    pace.naturePerDay
  );
}

export function estimateDwellHours(pace: DailyPaceConfig): string {
  return (
    pace.museumsPerDay * 2.0 +
    pace.monumentsPerDay * 1.0 +
    pace.restaurantsPerDay * 1.25 +
    pace.cafesPerDay * 0.6 +
    pace.barsPerDay * 0.9 +
    pace.shopsPerDay * 1.0 +
    pace.naturePerDay * 1.0
  ).toFixed(1);
}
