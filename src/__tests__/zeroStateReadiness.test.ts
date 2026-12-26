import { describe, expect, it } from 'vitest';
import { resolveAutoFocusTripConfigForNewPlaces } from '../hooks/useCatalogActions';
import { createInitialTripConfig } from '../utils/tripConfigHelpers';
import { SavedPlace } from '../types/trip';

function makePlace(overrides: Partial<SavedPlace>): SavedPlace {
  return {
    id: overrides.id || 'p-1',
    title: overrides.title || 'Sample Place',
    address: overrides.address || 'Tokyo, Japan',
    lat: overrides.lat ?? 35.6762,
    lng: overrides.lng ?? 139.6503,
    listIds: overrides.listIds || ['list-1'],
    listNames: overrides.listNames || ['My List'],
    listType: overrides.listType || 'custom',
    role: overrides.role || 'attraction',
    category: overrides.category || 'Sightseeing',
    tags: overrides.tags || [],
    suggestedDurationMinutes: overrides.suggestedDurationMinutes ?? 60,
    votes: overrides.votes || {},
    ...overrides,
  };
}

describe('Public zero-state readiness & first-link auto-focus', () => {
  it('auto-focuses destination onto the main cluster when adding a first shared list outside default city', () => {
    const initial = createInitialTripConfig(); // Defaults to Parigi
    const tokyoPlaces: SavedPlace[] = [
      makePlace({ id: 'tk-1', title: 'Senso-ji', lat: 35.7148, lng: 139.7967, address: 'Taito, Tokyo, Japan' }),
      makePlace({ id: 'tk-2', title: 'Meiji Jingu', lat: 35.6764, lng: 139.6993, address: 'Shibuya, Tokyo, Japan' }),
      makePlace({ id: 'tk-3', title: 'Shinjuku Gyoen', lat: 35.6852, lng: 139.7101, address: 'Shinjuku, Tokyo, Japan' }),
      makePlace({ id: 'tk-4', title: 'Tsukiji Market', lat: 35.6655, lng: 139.7707, address: 'Chuo, Tokyo, Japan' }),
    ];

    const res = resolveAutoFocusTripConfigForNewPlaces({
      currentConfig: initial,
      allPlaces: tokyoPlaces,
      enabledListIds: ['list-1'],
      lang: 'en',
      forceDetect: true,
    });

    expect(res.changedDestination).toBe(true);
    expect(res.nextConfig.destination.toLowerCase()).toContain('tokyo');
    expect(res.nextConfig.title).toContain('Trip to');
    expect(res.nextConfig.enabledListIds).toEqual(['list-1']);
    expect(res.areaPlaces.length).toBeGreaterThanOrEqual(4);
  });

  it('keeps empty area cleanly without throwing when imported list has only ungeocoded places', () => {
    const initial = createInitialTripConfig();
    const pendingOnly: SavedPlace[] = [
      makePlace({ id: 'csv-1', lat: 0, lng: 0, needsGeocoding: true }),
    ];

    const res = resolveAutoFocusTripConfigForNewPlaces({
      currentConfig: initial,
      allPlaces: pendingOnly,
      enabledListIds: ['list-csv'],
      lang: 'it',
      forceDetect: true,
    });

    expect(res.changedDestination).toBe(false);
    expect(res.areaPlaces).toEqual([]);
    expect(res.nextConfig.enabledListIds).toEqual(['list-csv']);
  });
});
