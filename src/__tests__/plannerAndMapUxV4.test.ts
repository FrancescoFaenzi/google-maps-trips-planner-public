import { describe, expect, it } from 'vitest';
import { summarizeRoutingOptions } from '../components/planner/FlexibleRoutingSelector';
import { formatCategoriesAndMealsSummary } from '../components/planner/CategoryCountersAndMealsGrid';
import { getSegmentLegId } from '../components/map/MapControllers';
import {
  deriveTravelModeFromOptions,
  resolveEffectiveDayConfig,
} from '../utils/optimizer/transitAndConfig';
import { TripConfig } from '../types/trip';
import { RouteVisualSegment } from '../utils/mapRoutes';

describe('Planner & Map UX v4 helpers and global-to-day inheritance', () => {
  it('summarizes walk + metro directly from selected options without a dedicated mix preset', () => {
    expect(summarizeRoutingOptions(['walk', 'metro'], 'it')).toBe('Piedi + Metro / Bus');
    expect(summarizeRoutingOptions(['walk', 'metro'], 'en')).toBe('Walk + Metro / Bus');
    expect(summarizeRoutingOptions(['walk'], 'it')).toBe('Solo Piedi');
    expect(summarizeRoutingOptions(['walk'], 'en')).toBe('Walk only');
    expect(deriveTravelModeFromOptions(['walk', 'metro'])).toBe('HYBRID');
    expect(deriveTravelModeFromOptions(['walk'])).toBe('WALK');
    expect(deriveTravelModeFromOptions(['metro'])).toBe('TRANSIT');
  });

  it('formats category counters and active meal windows cleanly in IT and EN', () => {
    const pace = {
      museumsPerDay: 2,
      monumentsPerDay: 1,
      restaurantsPerDay: 1,
      cafesPerDay: 0,
      barsPerDay: 1,
      shopsPerDay: 0,
      naturePerDay: 1,
    };
    const itText = formatCategoriesAndMealsSummary(
      pace,
      {
        includeBreakfastWindow: true,
        includeLunchWindow: false,
        includeAperitivoWindow: true,
        includeDinnerWindow: true,
      },
      {
        breakfast: false,
        lunch: true,
        aperitivo: true,
        dinner: true,
      },
      'it'
    );

    expect(itText).toContain('Musei 2');
    expect(itText).toContain('Monumenti 1');
    expect(itText).toContain('Ristoranti 1');
    expect(itText).toContain('Bar 1');
    expect(itText).toContain('Parchi 1');
    // Breakfast is outside window so it must not appear; Aperitivo & Cena must appear
    expect(itText).not.toContain('Colazione');
    expect(itText).toContain('Aperitivo');
    expect(itText).toContain('Cena');

    const enText = formatCategoriesAndMealsSummary(
      pace,
      {
        includeBreakfastWindow: true,
        includeLunchWindow: true,
        includeAperitivoWindow: false,
        includeDinnerWindow: false,
      },
      {
        breakfast: true,
        lunch: true,
        aperitivo: true,
        dinner: true,
      },
      'en'
    );
    expect(enText).toContain('Museums 2');
    expect(enText).toContain('Breakfast');
    expect(enText).toContain('Lunch');
  });

  it('groups multi-step route segments by legCacheKey and falls back to day+stops key', () => {
    const baseSeg: RouteVisualSegment = {
      id: 'seg-1',
      dayNumber: 1,
      fromTitle: 'Louvre',
      toTitle: 'Orsay',
      visualMode: 'walk',
      color: '#2563EB',
      isDashed: true,
      isGeodesic: false,
      isFallback: false,
      path: [
        { lat: 48.8606, lng: 2.3376 },
        { lat: 48.86, lng: 2.3266 },
      ],
      midpoint: { lat: 48.8603, lng: 2.3321 },
      durationMinutes: 12,
      distanceMeters: 950,
      legCacheKey: 'd1|louvre->orsay|hybrid',
    };

    const step2: RouteVisualSegment = {
      ...baseSeg,
      id: 'seg-2',
      visualMode: 'metro',
      isDashed: false,
    };

    expect(getSegmentLegId(baseSeg)).toBe(getSegmentLegId(step2));

    const noCacheKeySeg: RouteVisualSegment = {
      ...baseSeg,
      legCacheKey: undefined,
    };
    expect(getSegmentLegId(noCacheKeySeg)).toBe('1|Louvre|Orsay');
  });

  it('inherits global category counters, routing modes, and meal windows into days and isolates per-day overrides', () => {
    const config: TripConfig = {
      title: 'Parigi Test',
      destination: 'Parigi',
      destinationCenter: { lat: 48.8566, lng: 2.3522 },
      startDate: '2026-06-01',
      endDate: '2026-06-02',
      daysCount: 2,
      startTime: '08:00',
      endTime: '22:00',
      groupPace: 'moderate',
      travelMode: 'HYBRID',
      allowedTransitOptions: ['walk', 'metro'],
      dailyPaceConfig: {
        museumsPerDay: 2,
        monumentsPerDay: 3,
        restaurantsPerDay: 1,
        cafesPerDay: 2,
        barsPerDay: 0,
        shopsPerDay: 1,
        naturePerDay: 2,
      },
      includeBreakfastWindow: false,
      includeLunchWindow: true,
      includeAperitivoWindow: false,
      includeDinnerWindow: true,
      dayOverrides: {
        '2026-06-02': {
          dailyPaceConfig: {
            museumsPerDay: 0,
            monumentsPerDay: 1,
            restaurantsPerDay: 2,
            cafesPerDay: 1,
            barsPerDay: 1,
            shopsPerDay: 0,
            naturePerDay: 1,
          },
          includeAperitivoWindow: true,
          allowedTransitOptions: ['walk'],
        },
      },
    };

    const day1 = resolveEffectiveDayConfig(config, '2026-06-01');
    expect(day1.isCustomized).toBe(false);
    expect(day1.dailyPaceConfig.museumsPerDay).toBe(2);
    expect(day1.dailyPaceConfig.monumentsPerDay).toBe(3);
    expect(day1.includeBreakfastWindow).toBe(false);
    expect(day1.includeLunchWindow).toBe(true);
    expect(day1.includeAperitivoWindow).toBe(false);
    expect(day1.includeDinnerWindow).toBe(true);
    expect(day1.allowedTransitOptions).toEqual(['walk', 'metro']);

    const day2 = resolveEffectiveDayConfig(config, '2026-06-02');
    expect(day2.isCustomized).toBe(true);
    expect(day2.dailyPaceConfig.museumsPerDay).toBe(0);
    expect(day2.includeAperitivoWindow).toBe(true);
    expect(day2.includeBreakfastWindow).toBe(false); // still inherited from global
    expect(day2.allowedTransitOptions).toEqual(['walk']);
    expect(day2.travelMode).toBe('WALK');
  });
});
