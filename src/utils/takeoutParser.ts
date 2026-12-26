import { unzipSync, strFromU8 } from 'fflate';
import { MapListSource, PlaceCategory, PlaceRole, SavedPlace } from '../types/trip';
import { classifyPlaceFromContext, RawImportedPlace } from './mapsListClassifier';
import { CodedAppError } from '../shared/errorCodes';

export interface TakeoutParseStats {
  totalFeatures: number;
  validCoordsCount: number;
  recoveredFromUrlCount: number;
  needsGeocodingCount: number;
  skippedCorruptCount: number;
}

export interface TakeoutParseResult {
  items: RawImportedPlace[];
  stats: TakeoutParseStats;
}

export interface ParsedTakeoutListBundle {
  list: MapListSource;
  items: RawImportedPlace[];
  validCount: number;
  needsGeocodingCount: number;
}

export interface TakeoutBundleParseResult {
  bundles: ParsedTakeoutListBundle[];
  totalValidPlaces: number;
  totalNeedsGeocoding: number;
  ignoredFilesCount: number;
}

const TAKEOUT_LIST_PALETTE = [
  '#2563EB',
  '#059669',
  '#EA580C',
  '#7C3AED',
  '#DB2777',
  '#0891B2',
  '#CA8A04',
  '#4F46E5',
];

/**
 * Checks whether coordinates are obviously corrupt (e.g. [0,0], or a French address placed in the Southern Indian Ocean).
 */
function isCorruptCoordinate(lat: number, lng: number, countryCode?: string): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return true;
  if (lat === 0 && lng === 0) return true;
  if (lat < -85 || lat > 85 || lng < -180 || lng > 180) return true;

  // Known Google Takeout anomaly: European country codes placed deep in Southern Ocean (lat < -40)
  const euroCodes = new Set(['FR', 'IT', 'ES', 'PT', 'DE', 'GB', 'CH', 'AT', 'GR', 'HR', 'AL', 'NL', 'BE']);
  if (countryCode && euroCodes.has(countryCode.toUpperCase()) && lat < 20) {
    return true;
  }
  return false;
}

function tryRecoverFromMapsUrl(url: string): {
  lat?: number;
  lng?: number;
  extractedTitle?: string;
  rawQuery?: string;
} {
  if (!url) return {};
  try {
    // Pattern: !3d45.4642!4d9.1900 (embedded place coordinates in Google Maps data URLs)
    const bangMatch = url.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
    let latFromUrl: number | undefined;
    let lngFromUrl: number | undefined;
    if (bangMatch) {
      const lat = parseFloat(bangMatch[1]);
      const lng = parseFloat(bangMatch[2]);
      if (Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0)) {
        latFromUrl = lat;
        lngFromUrl = lng;
      }
    }

    // Pattern: /@45.4642,9.1900,17z
    if (latFromUrl === undefined) {
      const atMatch = url.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
      if (atMatch) {
        const lat = parseFloat(atMatch[1]);
        const lng = parseFloat(atMatch[2]);
        if (Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0)) {
          latFromUrl = lat;
          lngFromUrl = lng;
        }
      }
    }

    const u = new URL(url);
    let extractedTitle: string | undefined;
    const placePathMatch = u.pathname.match(/\/maps\/place\/([^/]+)/i);
    if (placePathMatch && placePathMatch[1]) {
      try {
        extractedTitle = decodeURIComponent(placePathMatch[1]).replace(/\+/g, ' ').trim();
      } catch {
        extractedTitle = placePathMatch[1].replace(/\+/g, ' ').trim();
      }
    }

    const q = u.searchParams.get('q') || '';
    if (q) {
      // Pattern: ?q=45.4642,9.1900
      const coordMatch = q.trim().match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
      if (coordMatch) {
        const lat = parseFloat(coordMatch[1]);
        const lng = parseFloat(coordMatch[2]);
        if (Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0)) {
          return { lat, lng, extractedTitle, rawQuery: q };
        }
      }
      // Pattern: ?q=Via+Roma+1,+Milano
      const cleanName = decodeURIComponent(q).replace(/\+/g, ' ').trim();
      return {
        lat: latFromUrl,
        lng: lngFromUrl,
        extractedTitle: extractedTitle || cleanName,
        rawQuery: cleanName,
      };
    }

    const ll = u.searchParams.get('ll');
    if (ll) {
      const parts = ll.split(',');
      const lat = parseFloat(parts[0]);
      const lng = parseFloat(parts[1]);
      if (Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0)) {
        return { lat, lng, extractedTitle };
      }
    }

    if (latFromUrl !== undefined && lngFromUrl !== undefined) {
      return { lat: latFromUrl, lng: lngFromUrl, extractedTitle, rawQuery: extractedTitle };
    }
    if (extractedTitle) {
      return { extractedTitle, rawQuery: extractedTitle };
    }
  } catch {
    // Ignore malformed URLs
  }
  return {};
}

/**
 * Parses Google Takeout Saved Places GeoJSON (supports both new lowercase keys and legacy PascalCase keys).
 */
export function parseTakeoutGeoJSONToRaw(jsonString: string): TakeoutParseResult {
  const data = JSON.parse(jsonString);
  const features = Array.isArray(data?.features) ? data.features : [];

  const stats: TakeoutParseStats = {
    totalFeatures: features.length,
    validCoordsCount: 0,
    recoveredFromUrlCount: 0,
    needsGeocodingCount: 0,
    skippedCorruptCount: 0,
  };

  const items: RawImportedPlace[] = [];

  for (const feature of features) {
    const props = feature?.properties || {};
    const geom = feature?.geometry || {};
    const coords = Array.isArray(geom.coordinates) ? geom.coordinates : [0, 0];

    const loc = props.location || props.Location || {};
    const countryCode: string | undefined = loc.country_code || loc['Country Code'] || undefined;
    const googleMapsUrl: string = props.google_maps_url || props['Google Maps URL'] || '';
    const savedAt: string | undefined = props.date || props.Published || undefined;
    const note: string | undefined =
      props.Comment && !String(props.Comment).includes('No location information is available')
        ? String(props.Comment)
        : props.note || undefined;

    let lng = typeof coords[0] === 'number' ? coords[0] : 0;
    let lat = typeof coords[1] === 'number' ? coords[1] : 0;

    let title: string =
      loc.name ||
      loc['Business Name'] ||
      props.Title ||
      props.title ||
      '';

    let address: string = loc.address || loc.Address || '';
    let needsGeocoding = false;
    let rawQuery: string | undefined;

    if (lat === 0 && lng === 0) {
      const recovered = tryRecoverFromMapsUrl(googleMapsUrl);
      if (recovered.lat !== undefined && recovered.lng !== undefined) {
        lat = recovered.lat;
        lng = recovered.lng;
        stats.recoveredFromUrlCount++;
        if (!title) {
          title = recovered.extractedTitle || `Pin salvato (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
        }
      } else if (recovered.extractedTitle || title) {
        needsGeocoding = true;
        rawQuery = title || recovered.rawQuery;
        stats.needsGeocodingCount++;
        if (!title && recovered.extractedTitle) title = recovered.extractedTitle.split(',')[0].trim();
        if (!address && recovered.extractedTitle) address = recovered.extractedTitle;
      } else {
        stats.skippedCorruptCount++;
        continue;
      }
    } else if (isCorruptCoordinate(lat, lng, countryCode)) {
      stats.skippedCorruptCount++;
      continue;
    } else {
      stats.validCoordsCount++;
    }

    if (!title) {
      title = address ? address.split(',')[0].trim() : 'Luogo salvato (Takeout)';
    }

    items.push({
      title: title.trim(),
      address: address.trim(),
      lat,
      lng,
      note,
      googleMapsUrl,
      savedAt,
      countryCode,
      needsGeocoding,
      rawQuery,
    });
  }

  return { items, stats };
}

/**
 * Parses Google Takeout Saved CSV (from Takeout/Saved/*.csv).
 */
export function parseTakeoutCSVToRaw(csvText: string): RawImportedPlace[] {
  const cleanedText = csvText.replace(/^\uFEFF/, '');
  const lines = cleanedText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length < 2) return [];

  const splitRow = (row: string): string[] => {
    const out: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < row.length; i++) {
      const ch = row[i];
      if (ch === '"') {
        if (inQuotes && row[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    out.push(current.trim());
    return out;
  };

  const headers = splitRow(lines[0]).map((h) => h.toLowerCase());
  const titleIdx = headers.findIndex(
    (h) => h.includes('title') || h.includes('name') || h.includes('titolo') || h.includes('nome')
  );
  const noteIdx = headers.findIndex(
    (h) => h.includes('note') || h.includes('comment') || h.includes('nota')
  );
  const urlIdx = headers.findIndex((h) => h.includes('url') || h.includes('link'));

  // Reject unrelated CSVs that don't look like Google Takeout saved place lists
  if (titleIdx < 0 && urlIdx < 0) return [];

  const items: RawImportedPlace[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = splitRow(lines[i]);
    const title = (titleIdx >= 0 ? cols[titleIdx] : cols[0]) || '';
    const note = noteIdx >= 0 ? cols[noteIdx] : undefined;
    const url = urlIdx >= 0 ? cols[urlIdx] : '';

    if (!title && !url) continue;

    const recovered = tryRecoverFromMapsUrl(url);
    const hasCoords = recovered.lat !== undefined && recovered.lng !== undefined;

    items.push({
      title: title || recovered.extractedTitle || 'Luogo CSV',
      address: recovered.extractedTitle && recovered.extractedTitle !== title ? recovered.extractedTitle : '',
      lat: recovered.lat ?? 0,
      lng: recovered.lng ?? 0,
      note: note || undefined,
      googleMapsUrl: url || undefined,
      needsGeocoding: !hasCoords,
      rawQuery: [title, note && note.length <= 45 ? note : ''].filter(Boolean).join(' ').trim() || recovered.rawQuery,
    });
  }

  return items;
}

function inferTakeoutListMetadata(rawLabel: string, index: number): {
  label: string;
  listType: MapListSource['listType'];
  defaultRole: PlaceRole;
  defaultCategory: PlaceCategory;
  defaultIcon: MapListSource['defaultIcon'];
  color: string;
} {
  const cleanLabel = rawLabel.replace(/\.(json|geojson|csv)$/i, '').trim() || `Lista Takeout ${index + 1}`;
  const lower = cleanLabel.toLowerCase();

  if (lower.includes('saved places') || lower.includes('luoghi salvati') || lower.includes('starred') || lower.includes('speciali')) {
    return {
      label: cleanLabel === 'Saved Places' ? 'Luoghi Speciali (Takeout)' : cleanLabel,
      listType: 'starred',
      defaultRole: 'attraction',
      defaultCategory: 'Sightseeing',
      defaultIcon: 'star',
      color: '#CA8A04',
    };
  }
  if (lower.includes('favorit') || lower.includes('preferit')) {
    return {
      label: cleanLabel,
      listType: 'favorite',
      defaultRole: 'attraction',
      defaultCategory: 'Sightseeing',
      defaultIcon: 'heart',
      color: '#E11D48',
    };
  }
  if (lower.includes('want to go') || lower.includes('da visitare') || lower.includes('voglio andare')) {
    return {
      label: cleanLabel,
      listType: 'want_to_go',
      defaultRole: 'attraction',
      defaultCategory: 'Sightseeing',
      defaultIcon: 'flag',
      color: '#059669',
    };
  }
  if (
    lower.includes('ristorant') ||
    lower.includes('food') ||
    lower.includes('mangiare') ||
    lower.includes('bar') ||
    lower.includes('wine') ||
    lower.includes('vin') ||
    lower.includes('caff') ||
    lower.includes('gelat') ||
    lower.includes('pizz')
  ) {
    return {
      label: cleanLabel,
      listType: 'custom',
      defaultRole: 'food',
      defaultCategory: 'Food & Drink',
      defaultIcon: 'meat',
      color: '#EA580C',
    };
  }
  if (lower.includes('hotel') || lower.includes('allogg') || lower.includes('dormir') || lower.includes('bnb')) {
    return {
      label: cleanLabel,
      listType: 'custom',
      defaultRole: 'lodging',
      defaultCategory: 'Other',
      defaultIcon: 'hotel',
      color: '#475569',
    };
  }

  return {
    label: cleanLabel,
    listType: 'custom',
    defaultRole: 'attraction',
    defaultCategory: 'Sightseeing',
    defaultIcon: 'bookmark',
    color: TAKEOUT_LIST_PALETTE[index % TAKEOUT_LIST_PALETTE.length],
  };
}

function buildTakeoutListSource(
  baseName: string,
  sourceType: MapListSource['sourceType'],
  items: RawImportedPlace[],
  index: number,
  reportedTotal?: number
): ParsedTakeoutListBundle {
  const meta = inferTakeoutListMetadata(baseName, index);
  const validCount = items.filter((i) => !i.needsGeocoding).length;
  const needsGeocodingCount = items.filter((i) => i.needsGeocoding).length;
  const slug = meta.label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);

  const list: MapListSource = {
    id: `list-takeout-${slug || 'file'}-${Date.now()}-${index}`,
    label: meta.label,
    sourceType,
    listType: meta.listType,
    defaultRole: meta.defaultRole,
    defaultCategory: meta.defaultCategory,
    defaultIcon: meta.defaultIcon,
    color: meta.color,
    enabled: true,
    isDefault: false,
    itemCount: validCount,
    reportedTotal: reportedTotal ?? items.length,
    lastSyncedAt: new Date().toISOString(),
    syncStatus: 'synced',
  };

  return { list, items, validCount, needsGeocodingCount };
}

/**
 * Parses one or more uploaded files from Google Takeout:
 * - Full `.zip` Google Takeout archives (extracting `Saved Places.json`, `*.geojson`, and `Saved/*.csv`)
 * - Single or multiple `.csv`, `.json`, `.geojson` files
 */
export async function parseTakeoutBundleFiles(files: File[]): Promise<TakeoutBundleParseResult> {
  const bundles: ParsedTakeoutListBundle[] = [];
  let ignoredFilesCount = 0;

  const processTextEntry = (fileName: string, text: string) => {
    const baseName = fileName.split('/').pop() || fileName;
    const lower = baseName.toLowerCase();

    if (lower.endsWith('.csv')) {
      const items = parseTakeoutCSVToRaw(text);
      if (items.length === 0) {
        ignoredFilesCount++;
        return;
      }
      bundles.push(buildTakeoutListSource(baseName, 'takeout_json', items, bundles.length, items.length));
      return;
    }

    if (lower.endsWith('.json') || lower.endsWith('.geojson')) {
      try {
        const parsedObj = JSON.parse(text);
        if (!Array.isArray(parsedObj?.features)) {
          ignoredFilesCount++;
          return;
        }
        const parsed = parseTakeoutGeoJSONToRaw(text);
        if (parsed.items.length === 0) {
          ignoredFilesCount++;
          return;
        }
        bundles.push(
          buildTakeoutListSource(
            baseName,
            'takeout_json',
            parsed.items,
            bundles.length,
            parsed.stats.totalFeatures
          )
        );
      } catch {
        ignoredFilesCount++;
      }
      return;
    }

    ignoredFilesCount++;
  };

  for (const file of files) {
    const lowerName = file.name.toLowerCase();
    if (lowerName.endsWith('.zip')) {
      const buf = new Uint8Array(await file.arrayBuffer());
      const unzipped = unzipSync(buf);
      const entryNames = Object.keys(unzipped).sort();

      for (const entryPath of entryNames) {
        if (entryPath.endsWith('/') || entryPath.startsWith('__MACOSX/') || entryPath.includes('/.')) {
          continue;
        }
        const lowerPath = entryPath.toLowerCase();
        const isCandidateJson =
          (lowerPath.endsWith('.geojson') || lowerPath.endsWith('.json')) &&
          (lowerPath.includes('saved') ||
            lowerPath.includes('salvat') ||
            lowerPath.includes('places') ||
            lowerPath.includes('luoghi') ||
            lowerPath.includes('maps'));
        const isCandidateCsv = lowerPath.endsWith('.csv');

        if (!isCandidateJson && !isCandidateCsv) {
          continue;
        }

        const text = strFromU8(unzipped[entryPath]);
        processTextEntry(entryPath, text);
      }
    } else if (
      lowerName.endsWith('.csv') ||
      lowerName.endsWith('.json') ||
      lowerName.endsWith('.geojson')
    ) {
      const text = await file.text();
      processTextEntry(file.name, text);
    } else {
      ignoredFilesCount++;
    }
  }

  if (bundles.length === 0) {
    throw new CodedAppError(
      'TAKEOUT_NO_PLACES_FOUND',
      'Nessuna lista Google Maps valida trovata nei file caricati. Seleziona il file .zip di Google Takeout oppure uno o più file Saved Places.json / *.csv.'
    );
  }

  const totalValidPlaces = bundles.reduce((sum, b) => sum + b.validCount, 0);
  const totalNeedsGeocoding = bundles.reduce((sum, b) => sum + b.needsGeocodingCount, 0);

  return {
    bundles,
    totalValidPlaces,
    totalNeedsGeocoding,
    ignoredFilesCount,
  };
}

/**
 * Convenience helper to convert parsed Takeout GeoJSON directly into SavedPlace[] for a given list source.
 */
export function parseTakeoutJSON(jsonString: string, listSource?: MapListSource): SavedPlace[] {
  const { items } = parseTakeoutGeoJSONToRaw(jsonString);
  return items
    .filter((it) => !it.needsGeocoding)
    .map((it, idx) => {
      const classified = classifyPlaceFromContext(it, listSource);
      return {
        id: `takeout-${idx}-${Math.round(it.lat * 10000)}-${Math.round(it.lng * 10000)}`,
        title: it.title,
        address: it.address,
        lat: it.lat,
        lng: it.lng,
        category: classified.category,
        role: classified.role,
        customIcon: classified.customIcon,
        listType: classified.listType,
        googleMapsUrl: it.googleMapsUrl,
        note: it.note,
        savedAt: it.savedAt,
        countryCode: it.countryCode,
        listIds: listSource ? [listSource.id] : ['list-starred-takeout'],
        listNames: listSource ? [listSource.label] : ['Starred / Logistica (Takeout)'],
        tags: classified.tags,
        votes: {},
      };
    });
}
