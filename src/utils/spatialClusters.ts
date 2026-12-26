import { BoundingBox, DestinationCluster, LatLngPoint, SavedPlace } from '../types/trip';
import { calculateDistanceMeters } from './tripOptimizer';

interface ReferenceRegion {
  id: string;
  name: string;
  countryHint: string;
  lat: number;
  lng: number;
  radiusKm: number;
}

// Reference hubs used strictly to give human-readable names to auto-detected coordinate clusters
// (clustering itself is 100% driven by the user's real saved coordinates worldwide).
const NAMED_HUBS: ReferenceRegion[] = [
  { id: 'milano', name: 'Milano & Lombardia', countryHint: 'Italia', lat: 45.4642, lng: 9.19, radiusKm: 48 },
  { id: 'torino', name: 'Torino & Piemonte', countryHint: 'Italia', lat: 45.0703, lng: 7.6869, radiusKm: 55 },
  { id: 'langhe', name: 'Langhe & Monferrato', countryHint: 'Italia', lat: 44.69, lng: 8.03, radiusKm: 45 },
  { id: 'liguria', name: 'Genova & Riviera Ligure', countryHint: 'Italia', lat: 44.32, lng: 9.15, radiusKm: 65 },
  { id: 'venezia', name: 'Venezia & Veneto', countryHint: 'Italia', lat: 45.44, lng: 12.15, radiusKm: 65 },
  { id: 'verona-garda', name: 'Lago di Garda & Verona', countryHint: 'Italia', lat: 45.55, lng: 10.75, radiusKm: 45 },
  { id: 'dolomiti', name: 'Dolomiti & Alto Adige', countryHint: 'Italia', lat: 46.55, lng: 11.75, radiusKm: 75 },
  { id: 'bologna-emilia', name: 'Bologna & Emilia-Romagna', countryHint: 'Italia', lat: 44.5, lng: 11.35, radiusKm: 75 },
  { id: 'toscana', name: 'Firenze & Toscana', countryHint: 'Italia', lat: 43.55, lng: 11.25, radiusKm: 90 },
  { id: 'roma', name: 'Roma & Lazio', countryHint: 'Italia', lat: 41.9028, lng: 12.4964, radiusKm: 55 },
  { id: 'napoli-costiera', name: 'Napoli & Costiera Amalfitana', countryHint: 'Italia', lat: 40.75, lng: 14.35, radiusKm: 55 },
  { id: 'puglia', name: 'Puglia & Salento', countryHint: 'Italia', lat: 40.75, lng: 17.55, radiusKm: 130 },
  { id: 'sicilia', name: 'Sicilia', countryHint: 'Italia', lat: 37.6, lng: 14.1, radiusKm: 165 },
  { id: 'sardegna', name: 'Sardegna', countryHint: 'Italia', lat: 40.1, lng: 9.1, radiusKm: 150 },
  { id: 'parigi', name: 'Parigi', countryHint: 'Francia', lat: 48.8566, lng: 2.3522, radiusKm: 35 },
  { id: 'normandia', name: 'Normandia', countryHint: 'Francia', lat: 49.35, lng: -0.35, radiusKm: 110 },
  { id: 'bretagna', name: 'Bretagna', countryHint: 'Francia', lat: 48.2, lng: -2.8, radiusKm: 125 },
  { id: 'provenza', name: 'Provenza & Costa Azzurra', countryHint: 'Francia', lat: 43.7, lng: 5.9, radiusKm: 120 },
  { id: 'borgogna', name: 'Borgogna & Lione', countryHint: 'Francia', lat: 46.6, lng: 4.85, radiusKm: 110 },
  { id: 'barcellona', name: 'Barcellona & Catalogna', countryHint: 'Spagna', lat: 41.3874, lng: 2.1686, radiusKm: 65 },
  { id: 'madrid', name: 'Madrid', countryHint: 'Spagna', lat: 40.4168, lng: -3.7038, radiusKm: 55 },
  { id: 'maiorca', name: 'Maiorca & Baleari', countryHint: 'Spagna', lat: 39.65, lng: 3.0, radiusKm: 95 },
  { id: 'paesi-baschi', name: 'Paesi Baschi & San Sebastián', countryHint: 'Spagna', lat: 43.25, lng: -2.3, radiusKm: 95 },
  { id: 'andalusia', name: 'Andalusia', countryHint: 'Spagna', lat: 37.3, lng: -4.8, radiusKm: 150 },
  { id: 'lisbona', name: 'Lisbona & Sintra', countryHint: 'Portogallo', lat: 38.7223, lng: -9.1393, radiusKm: 55 },
  { id: 'porto', name: 'Porto & Douro', countryHint: 'Portogallo', lat: 41.1579, lng: -8.6291, radiusKm: 75 },
  { id: 'algarve', name: 'Algarve', countryHint: 'Portogallo', lat: 37.1, lng: -8.2, radiusKm: 95 },
  { id: 'londra', name: 'Londra', countryHint: 'Regno Unito', lat: 51.5074, lng: -0.1278, radiusKm: 45 },
  { id: 'amsterdam', name: 'Amsterdam & Olanda', countryHint: 'Paesi Bassi', lat: 52.3676, lng: 4.9041, radiusKm: 55 },
  { id: 'berlino', name: 'Berlino', countryHint: 'Germania', lat: 52.52, lng: 13.405, radiusKm: 45 },
  { id: 'monaco', name: 'Monaco & Baviera', countryHint: 'Germania', lat: 48.1351, lng: 11.582, radiusKm: 65 },
  { id: 'vienna', name: 'Vienna', countryHint: 'Austria', lat: 48.2082, lng: 16.3738, radiusKm: 45 },
  { id: 'zurigo-svizzera', name: 'Svizzera & Grigioni', countryHint: 'Svizzera', lat: 46.8, lng: 8.9, radiusKm: 95 },
  { id: 'albania', name: 'Albania', countryHint: 'Albania', lat: 40.7, lng: 19.8, radiusKm: 155 },
  { id: 'grecia-atene', name: 'Atene & Grecia', countryHint: 'Grecia', lat: 37.9838, lng: 23.7275, radiusKm: 90 },
  { id: 'cicladi', name: 'Isole Cicladi', countryHint: 'Grecia', lat: 37.1, lng: 25.2, radiusKm: 130 },
  { id: 'creta', name: 'Creta', countryHint: 'Grecia', lat: 35.24, lng: 24.9, radiusKm: 140 },
  { id: 'croazia', name: 'Croazia & Istria', countryHint: 'Croazia', lat: 44.3, lng: 15.1, radiusKm: 160 },
  { id: 'tokyo', name: 'Tokyo & Kanto', countryHint: 'Giappone', lat: 35.6762, lng: 139.6503, radiusKm: 85 },
  { id: 'kyoto-osaka', name: 'Kyoto, Osaka & Kansai', countryHint: 'Giappone', lat: 34.85, lng: 135.65, radiusKm: 85 },
  { id: 'new-york', name: 'New York', countryHint: 'USA', lat: 40.7128, lng: -74.006, radiusKm: 45 },
  { id: 'california', name: 'California', countryHint: 'USA', lat: 36.1, lng: -120.2, radiusKm: 280 },
  { id: 'buenos-aires', name: 'Buenos Aires', countryHint: 'Argentina', lat: -34.6037, lng: -58.3816, radiusKm: 55 },
  { id: 'marocco', name: 'Marrakech & Marocco', countryHint: 'Marocco', lat: 31.63, lng: -7.99, radiusKm: 140 },
  { id: 'istanbul', name: 'Istanbul', countryHint: 'Turchia', lat: 41.0082, lng: 28.9784, radiusKm: 50 },
  { id: 'copenaghen', name: 'Copenaghen', countryHint: 'Danimarca', lat: 55.6761, lng: 12.5683, radiusKm: 45 },
  { id: 'stoccolma', name: 'Stoccolma', countryHint: 'Svezia', lat: 59.3293, lng: 18.0686, radiusKm: 45 },
  { id: 'praga', name: 'Praga', countryHint: 'Repubblica Ceca', lat: 50.0755, lng: 14.4378, radiusKm: 45 },
  { id: 'budapest', name: 'Budapest', countryHint: 'Ungheria', lat: 47.4979, lng: 19.0402, radiusKm: 45 },
  { id: 'edimburgo-scozia', name: 'Scozia & Edimburgo', countryHint: 'Regno Unito', lat: 56.2, lng: -4.2, radiusKm: 140 },
  { id: 'dublino-irlanda', name: 'Irlanda & Dublino', countryHint: 'Irlanda', lat: 53.35, lng: -7.2, radiusKm: 130 },
  { id: 'islanda', name: 'Islanda', countryHint: 'Islanda', lat: 64.5, lng: -19.0, radiusKm: 250 },
];

function extractCityHintFromAddresses(places: SavedPlace[]): { name: string; countryHint: string } {
  const counts = new Map<string, number>();
  let lastCountry = '';

  for (const p of places.slice(0, 60)) {
    if (!p.address) continue;
    const parts = p.address
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length >= 2) {
      const country = parts[parts.length - 1];
      if (!/^\d/.test(country) && country.length > 2) {
        lastCountry = country;
      }
      // Pick the city segment (often second-to-last, stripping postal codes)
      const rawCity = parts[parts.length - 2].replace(/\b\d{4,6}\b/g, '').replace(/\b[A-Z]{2}\b$/g, '').trim();
      if (rawCity.length >= 3 && !/^\d+$/.test(rawCity)) {
        counts.set(rawCity, (counts.get(rawCity) || 0) + 1);
      }
    }
  }

  let bestCity = '';
  let bestCount = 0;
  counts.forEach((cnt, city) => {
    if (cnt > bestCount) {
      bestCount = cnt;
      bestCity = city;
    }
  });

  if (bestCity) {
    return { name: bestCity, countryHint: lastCountry || 'Area salvata' };
  }

  return {
    name: places[0]?.title?.slice(0, 26) || 'Destinazione',
    countryHint: lastCountry || 'Mondo',
  };
}

/**
 * Automatically discovers real destination clusters from large worldwide saved-place catalogs.
 */
export function detectDestinationClusters(places: SavedPlace[], minPlaces: number = 4): DestinationCluster[] {
  const valid = places.filter(
    (p) => !p.needsGeocoding && Number.isFinite(p.lat) && Number.isFinite(p.lng) && !(p.lat === 0 && p.lng === 0)
  );
  if (valid.length === 0) return [];

  // Phase 1: Coarse spatial grid cells (~0.65 deg ~ 65 km)
  const cellSize = 0.65;
  const grid = new Map<string, SavedPlace[]>();

  for (const p of valid) {
    const gx = Math.floor(p.lat / cellSize);
    const gy = Math.floor(p.lng / cellSize);
    const key = `${gx}_${gy}`;
    const arr = grid.get(key);
    if (arr) arr.push(p);
    else grid.set(key, [p]);
  }

  // Sort cells by density descending and merge adjacent cells within 85 km of cluster centroid
  const cells = Array.from(grid.values()).sort((a, b) => b.length - a.length);
  const rawGroups: Array<{ lat: number; lng: number; places: SavedPlace[] }> = [];

  for (const cellPlaces of cells) {
    let sumLat = 0;
    let sumLng = 0;
    for (const p of cellPlaces) {
      sumLat += p.lat;
      sumLng += p.lng;
    }
    const cLat = sumLat / cellPlaces.length;
    const cLng = sumLng / cellPlaces.length;

    let mergedInto: (typeof rawGroups)[number] | null = null;
    for (const grp of rawGroups) {
      const distKm = calculateDistanceMeters(cLat, cLng, grp.lat, grp.lng) / 1000;
      if (distKm <= 85) {
        mergedInto = grp;
        break;
      }
    }

    if (mergedInto) {
      const prevN = mergedInto.places.length;
      const nextN = prevN + cellPlaces.length;
      mergedInto.lat = (mergedInto.lat * prevN + cLat * cellPlaces.length) / nextN;
      mergedInto.lng = (mergedInto.lng * prevN + cLng * cellPlaces.length) / nextN;
      mergedInto.places.push(...cellPlaces);
    } else {
      rawGroups.push({ lat: cLat, lng: cLng, places: [...cellPlaces] });
    }
  }

  // Build DestinationCluster objects
  const usedNames = new Map<string, number>();
  const clusters: DestinationCluster[] = [];

  for (const grp of rawGroups) {
    if (grp.places.length < minPlaces) continue;

    let north = -90;
    let south = 90;
    let east = -180;
    let west = 180;
    let touristCount = 0;
    let foodCount = 0;
    let wantToGoCount = 0;
    let favoriteCount = 0;
    const listCounts: Record<string, number> = {};

    for (const p of grp.places) {
      if (p.lat > north) north = p.lat;
      if (p.lat < south) south = p.lat;
      if (p.lng > east) east = p.lng;
      if (p.lng < west) west = p.lng;
      if (p.role === 'attraction') touristCount++;
      if (p.role === 'food') foodCount++;
      if (p.listIds.includes('list-want-to-go') || p.listType === 'want_to_go') wantToGoCount++;
      if (p.listIds.includes('list-favoriti') || p.listType === 'favorite') favoriteCount++;
      for (const ln of p.listNames) {
        listCounts[ln] = (listCounts[ln] || 0) + 1;
      }
    }

    const spreadKm = calculateDistanceMeters(south, west, north, east) / 1000;

    // Match closest named hub
    let matchedHub: ReferenceRegion | null = null;
    let bestHubDist = Infinity;
    for (const hub of NAMED_HUBS) {
      const d = calculateDistanceMeters(grp.lat, grp.lng, hub.lat, hub.lng) / 1000;
      if (d <= hub.radiusKm && d < bestHubDist) {
        bestHubDist = d;
        matchedHub = hub;
      }
    }

    let name: string;
    let countryHint: string;
    if (matchedHub) {
      name = matchedHub.name;
      countryHint = matchedHub.countryHint;
    } else {
      const extracted = extractCityHintFromAddresses(grp.places);
      name = extracted.name;
      countryHint = extracted.countryHint;
    }

    // Deduplicate cluster labels if two nearby hubs resolve to the same name
    const seenCount = usedNames.get(name) || 0;
    usedNames.set(name, seenCount + 1);
    if (seenCount > 0) {
      const alt = extractCityHintFromAddresses(grp.places);
      name = alt.name !== name ? `${alt.name}` : `${name} (${seenCount + 1})`;
    }

    const recommendedAreaType: 'city' | 'region' | 'country' =
      spreadKm > 240 ? 'country' : spreadKm > 42 ? 'region' : 'city';

    const usableCount = touristCount + foodCount;
    const recommendedDays = Math.max(2, Math.min(14, Math.round(usableCount / 14) || 3));

    const padLat = Math.max(0.03, (north - south) * 0.1);
    const padLng = Math.max(0.03, (east - west) * 0.1);

    clusters.push({
      id: `cluster-${clusters.length}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      name,
      countryHint,
      center: { lat: grp.lat, lng: grp.lng },
      bounds: {
        north: north + padLat,
        south: south - padLat,
        east: east + padLng,
        west: west - padLng,
      },
      placeCount: grp.places.length,
      touristCount,
      foodCount,
      wantToGoCount,
      favoriteCount,
      spreadKm: Math.round(spreadKm),
      recommendedAreaType,
      recommendedDays,
      topListBreakdown: listCounts,
    });
  }

  return clusters.sort((a, b) => b.placeCount - a.placeCount);
}

/**
 * Ray-casting point-in-polygon check (works reliably offline and without waiting on Maps geometry lib).
 */
export function isPointInPolygon(
  lat: number,
  lng: number,
  polygon: LatLngPoint[]
): boolean {
  if (!polygon || polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].lng;
    const yi = polygon[i].lat;
    const xj = polygon[j].lng;
    const yj = polygon[j].lat;
    const intersect =
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function computePolygonBounds(polygon: LatLngPoint[]): BoundingBox | undefined {
  if (!polygon || polygon.length < 3) return undefined;
  let north = -90;
  let south = 90;
  let east = -180;
  let west = 180;
  for (const pt of polygon) {
    if (pt.lat > north) north = pt.lat;
    if (pt.lat < south) south = pt.lat;
    if (pt.lng > east) east = pt.lng;
    if (pt.lng < west) west = pt.lng;
  }
  return { north, south, east, west };
}

export function computePolygonCenter(polygon: LatLngPoint[]): LatLngPoint {
  if (!polygon || polygon.length === 0) return { lat: 0, lng: 0 };
  let sLat = 0;
  let sLng = 0;
  for (const pt of polygon) {
    sLat += pt.lat;
    sLng += pt.lng;
  }
  return { lat: sLat / polygon.length, lng: sLng / polygon.length };
}

/**
 * Pure coordinate-based filtering:
 * 1) Custom graphical lasso polygon when active
 * 2) Exact BoundingBox when available
 * 3) Fallback radius around destination center
 */
export function filterPlacesByArea(
  places: SavedPlace[],
  center: { lat: number; lng: number },
  bounds?: BoundingBox,
  areaType: 'city' | 'region' | 'country' = 'city',
  customPolygon?: LatLngPoint[]
): SavedPlace[] {
  const valid = places.filter(
    (p) => !p.needsGeocoding && Number.isFinite(p.lat) && Number.isFinite(p.lng) && !(p.lat === 0 && p.lng === 0)
  );

  if (customPolygon && customPolygon.length >= 3) {
    const polyBounds = computePolygonBounds(customPolygon);
    return valid.filter((p) => {
      if (
        polyBounds &&
        (p.lat > polyBounds.north ||
          p.lat < polyBounds.south ||
          p.lng > polyBounds.east ||
          p.lng < polyBounds.west)
      ) {
        return false;
      }
      return isPointInPolygon(p.lat, p.lng, customPolygon);
    });
  }

  if (bounds) {
    const inside = valid.filter(
      (p) =>
        p.lat <= bounds.north &&
        p.lat >= bounds.south &&
        p.lng <= bounds.east &&
        p.lng >= bounds.west
    );
    return inside;
  }

  const radiusKm = areaType === 'country' ? 350 : areaType === 'region' ? 120 : 35;
  const maxMeters = radiusKm * 1000;
  return valid.filter(
    (p) => calculateDistanceMeters(p.lat, p.lng, center.lat, center.lng) <= maxMeters
  );
}

export interface MapClusterItem {
  id: string;
  isCluster: boolean;
  lat: number;
  lng: number;
  count: number;
  places: SavedPlace[];
  place?: SavedPlace;
  dominantColor: string;
}

/**
 * Fast viewport culling + zoom-level grid clustering so thousands of pins render at 60fps in Google Maps.
 */
export function buildViewportClusters(
  places: SavedPlace[],
  bounds: BoundingBox | null,
  zoom: number,
  maxIndividualMarkers: number = 140
): MapClusterItem[] {
  const inView = bounds
    ? places.filter(
        (p) =>
          !p.needsGeocoding &&
          p.lat <= bounds.north + 0.08 &&
          p.lat >= bounds.south - 0.08 &&
          p.lng <= bounds.east + 0.08 &&
          p.lng >= bounds.west - 0.08
      )
    : places.filter((p) => !p.needsGeocoding);

  // If zoomed in enough and count is manageable, render individual markers
  if (zoom >= 13 && inView.length <= maxIndividualMarkers) {
    return inView.map((p) => ({
      id: p.id,
      isCluster: false,
      lat: p.lat,
      lng: p.lng,
      count: 1,
      places: [p],
      place: p,
      dominantColor: p.listType === 'favorite' ? '#E11D48' : p.role === 'food' ? '#D97706' : '#059669',
    }));
  }

  // Dynamic grid size in degrees based on zoom level
  const gridDeg =
    zoom <= 4
      ? 6.0
      : zoom <= 6
      ? 2.2
      : zoom <= 8
      ? 0.65
      : zoom <= 10
      ? 0.18
      : zoom <= 12
      ? 0.045
      : 0.012;

  const buckets = new Map<string, SavedPlace[]>();
  for (const p of inView) {
    const gx = Math.floor(p.lat / gridDeg);
    const gy = Math.floor(p.lng / gridDeg);
    const key = `${gx}_${gy}`;
    const arr = buckets.get(key);
    if (arr) arr.push(p);
    else buckets.set(key, [p]);
  }

  const output: MapClusterItem[] = [];
  buckets.forEach((group, key) => {
    if (group.length === 1) {
      const p = group[0];
      output.push({
        id: p.id,
        isCluster: false,
        lat: p.lat,
        lng: p.lng,
        count: 1,
        places: group,
        place: p,
        dominantColor: p.listType === 'favorite' ? '#E11D48' : p.role === 'food' ? '#D97706' : '#059669',
      });
    } else {
      let sumLat = 0;
      let sumLng = 0;
      let favs = 0;
      let food = 0;
      for (const p of group) {
        sumLat += p.lat;
        sumLng += p.lng;
        if (p.listType === 'favorite') favs++;
        if (p.role === 'food') food++;
      }
      const dominantColor =
        favs > group.length * 0.45
          ? '#E11D48'
          : food > group.length * 0.5
          ? '#D97706'
          : '#2563EB';
      output.push({
        id: `cl-${key}`,
        isCluster: true,
        lat: sumLat / group.length,
        lng: sumLng / group.length,
        count: group.length,
        places: group,
        dominantColor,
      });
    }
  });

  return output;
}
