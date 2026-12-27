import {
  BookingVerification,
  DayItinerary,
  DayOverrideConfig,
  GroupMember,
  MapListSource,
  SavedDaySnapshot,
  SavedGroupSnapshot,
  SavedPlace,
  SavedTripSnapshot,
  TripConfig,
} from '../types/trip';
import { CodedAppError } from '../shared/errorCodes';

const DB_NAME = 'gmaps_trips_planner_v1';
const DB_VERSION = 2;
const STORE_KV = 'kv_store';
const STORE_PLACES = 'places_by_id';

export interface LocalWorkspaceBackup {
  version: number;
  exportedAt: string;
  lists: MapListSource[];
  places: SavedPlace[];
  members: GroupMember[];
  tripConfig?: TripConfig;
  itineraries?: DayItinerary[];
  savedTrips?: SavedTripSnapshot[];
  savedDays?: SavedDaySnapshot[];
  savedGroups?: SavedGroupSnapshot[];
  bookingCache?: Record<string, BookingVerification>;
}

let cachedDbPromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (cachedDbPromise) {
    return cachedDbPromise;
  }

  cachedDbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      cachedDbPromise = null;
      reject(new Error('IndexedDB non disponibile in questo browser.'));
      return;
    }

    let settled = false;
    const finishReject = (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cachedDbPromise = null;
      reject(err);
    };
    const timer = setTimeout(() => {
      finishReject(new Error('Timeout apertura IndexedDB'));
    }, 4000);

    let req: IDBOpenDBRequest;
    try {
      req = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (err) {
      finishReject(err instanceof Error ? err : new Error('Errore apertura IndexedDB'));
      return;
    }

    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_KV)) {
        db.createObjectStore(STORE_KV);
      }
      if (!db.objectStoreNames.contains(STORE_PLACES)) {
        db.createObjectStore(STORE_PLACES, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      if (settled) {
        db.close();
        return;
      }
      settled = true;
      clearTimeout(timer);
      db.onversionchange = () => {
        db.close();
        cachedDbPromise = null;
      };
      db.onclose = () => {
        cachedDbPromise = null;
      };
      resolve(db);
    };
    req.onblocked = () => {
      finishReject(new Error('IndexedDB bloccato da un altra scheda aperta.'));
    };
    req.onerror = () => {
      finishReject(req.error || new Error('Errore apertura IndexedDB'));
    };
  });

  return cachedDbPromise;
}

export interface StorageWriteErrorEvent {
  operation: 'kv_write' | 'place_write' | 'places_batch' | 'clear';
  isQuotaExceeded: boolean;
  message: string;
}

type StorageErrorListener = (event: StorageWriteErrorEvent) => void;
const storageErrorListeners = new Set<StorageErrorListener>();

export function subscribeStorageErrors(listener: StorageErrorListener): () => void {
  storageErrorListeners.add(listener);
  return () => {
    storageErrorListeners.delete(listener);
  };
}

function notifyStorageError(
  operation: StorageWriteErrorEvent['operation'],
  err: unknown
): void {
  const errName = (err as { name?: string } | null)?.name || '';
  const errMsg = err instanceof Error ? err.message : String(err || 'Unknown IndexedDB error');
  const isQuotaExceeded =
    errName === 'QuotaExceededError' || /quota/i.test(errMsg);
  const event: StorageWriteErrorEvent = {
    operation,
    isQuotaExceeded,
    message: errMsg,
  };
  for (const listener of storageErrorListeners) {
    try {
      listener(event);
    } catch {
      // ignore subscriber failure
    }
  }
}

export async function dbGet<T>(key: string): Promise<T | null> {
  try {
    const db = await openDatabase();
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(STORE_KV, 'readonly');
      const store = tx.objectStore(STORE_KV);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn('IndexedDB read fallback:', err);
    return null;
  }
}

export async function dbSet<T>(key: string, value: T): Promise<boolean> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_KV, 'readwrite');
      const store = tx.objectStore(STORE_KV);
      store.put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
    });
    return true;
  } catch (err) {
    console.warn('IndexedDB write failed:', err);
    notifyStorageError('kv_write', err);
    return false;
  }
}

export async function dbDeleteKey(key: string): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_KV, 'readwrite');
      tx.objectStore(STORE_KV).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn('IndexedDB key delete failed:', err);
  }
}

/**
 * Loads all SavedPlaces from the per-record `places_by_id` object store.
 * On first launch after upgrading from DB v1, transparently migrates existing
 * `kv_store['saved_places']` records and deletes the legacy copy so disk usage
 * is never doubled and cleared catalogs can never resurrect stale data.
 */
export async function dbGetAllPlaces(): Promise<SavedPlace[] | null> {
  try {
    const db = await openDatabase();
    if (db.objectStoreNames.contains(STORE_PLACES)) {
      const storedPlaces = await new Promise<SavedPlace[]>((resolve, reject) => {
        const tx = db.transaction(STORE_PLACES, 'readonly');
        const store = tx.objectStore(STORE_PLACES);
        const req = store.getAll();
        req.onsuccess = () => resolve((req.result as SavedPlace[]) || []);
        req.onerror = () => reject(req.error);
      });

      if (storedPlaces.length > 0) {
        // Ensure any leftover legacy kv_store['saved_places'] from earlier versions is cleaned up
        const migrated = await dbGet<boolean>(DB_KEYS.PLACES_MIGRATED);
        if (!migrated) {
          await dbDeleteKey(DB_KEYS.PLACES);
          await dbSet(DB_KEYS.PLACES_MIGRATED, true);
        }
        return storedPlaces;
      }

      // If migration already completed previously, an empty places_by_id store is authoritative
      const alreadyMigrated = await dbGet<boolean>(DB_KEYS.PLACES_MIGRATED);
      if (alreadyMigrated) {
        return [];
      }
    }

    // One-time transparent migration from legacy kv_store['saved_places']
    const legacyPlaces = await dbGet<SavedPlace[]>(DB_KEYS.PLACES);
    if (Array.isArray(legacyPlaces) && legacyPlaces.length > 0) {
      const ok = await dbPutPlacesBatch(legacyPlaces, true);
      if (ok) {
        await dbDeleteKey(DB_KEYS.PLACES);
        await dbSet(DB_KEYS.PLACES_MIGRATED, true);
      }
      return legacyPlaces;
    }
    return null;
  } catch (err) {
    console.warn('IndexedDB places read fallback:', err);
    return await dbGet<SavedPlace[]>(DB_KEYS.PLACES);
  }
}

/**
 * O(1) incremental single-record update in IndexedDB (`places_by_id`),
 * avoiding full-array serialization of large catalogs on every vote, edit, or enrichment.
 */
export async function dbPutPlace(place: SavedPlace): Promise<boolean> {
  try {
    const db = await openDatabase();
    if (!db.objectStoreNames.contains(STORE_PLACES)) return false;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PLACES, 'readwrite');
      const store = tx.objectStore(STORE_PLACES);
      store.put(place);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
    });
    return true;
  } catch (err) {
    console.warn('IndexedDB single place write failed:', err);
    notifyStorageError('place_write', err);
    return false;
  }
}

/**
 * Batch upsert (or full replace when `replaceAll = true`) inside a single IDB transaction.
 * When `replaceAll = true`, also cleans up legacy `kv_store['saved_places']` atomically.
 */
export async function dbPutPlacesBatch(
  places: SavedPlace[],
  replaceAll: boolean = false
): Promise<boolean> {
  try {
    const db = await openDatabase();
    if (!db.objectStoreNames.contains(STORE_PLACES)) {
      return await dbSet(DB_KEYS.PLACES, places);
    }
    const storeNames = replaceAll ? [STORE_PLACES, STORE_KV] : [STORE_PLACES];
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeNames, 'readwrite');
      const store = tx.objectStore(STORE_PLACES);
      if (replaceAll) {
        store.clear();
        const kv = tx.objectStore(STORE_KV);
        kv.delete(DB_KEYS.PLACES);
        kv.put(true, DB_KEYS.PLACES_MIGRATED);
      }
      for (const place of places) {
        store.put(place);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
    });
    return true;
  } catch (err) {
    console.warn('IndexedDB batch places write failed:', err);
    notifyStorageError('places_batch', err);
    return false;
  }
}

export async function dbClearAll(): Promise<boolean> {
  try {
    const db = await openDatabase();
    const storeNames = [STORE_KV, ...(db.objectStoreNames.contains(STORE_PLACES) ? [STORE_PLACES] : [])];
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeNames, 'readwrite');
      for (const name of storeNames) {
        tx.objectStore(name).clear();
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
    });
    return true;
  } catch (err) {
    console.warn('IndexedDB clear failed:', err);
    notifyStorageError('clear', err);
    return false;
  }
}

export const DB_KEYS = {
  LISTS: 'map_lists',
  PLACES: 'saved_places',
  PLACES_MIGRATED: 'places_by_id_migrated_v2',
  MEMBERS: 'group_members',
  TRIP_CONFIG: 'active_trip_config',
  ITINERARIES: 'active_itineraries',
  LAST_SYNC_AT: 'last_full_sync_at',
  SAVED_TRIPS: 'saved_trips_library_v1',
  SAVED_DAYS: 'saved_days_library_v1',
  SAVED_GROUPS: 'saved_groups_library_v1',
  BOOKING_CACHE: 'booking_verification_cache_v2',
  TABLE_VISIBLE_COLUMNS: 'itinerary_table_visible_columns_v1',
} as const;

export function buildWorkspaceBackup(
  payload: Omit<LocalWorkspaceBackup, 'version' | 'exportedAt'>
): string {
  const backup: LocalWorkspaceBackup = {
    version: 3,
    exportedAt: new Date().toISOString(),
    ...payload,
  };
  return JSON.stringify(backup, null, 2);
}

export function parseWorkspaceBackup(rawText: string): LocalWorkspaceBackup {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new CodedAppError('IMPORT_JSON_INVALID', 'Il file non contiene un JSON valido.');
  }

  const obj = parsed as Record<string, unknown> | null;
  if (!obj || typeof obj !== 'object' || !Array.isArray(obj.places)) {
    throw new CodedAppError(
      'BACKUP_INVALID_PLACES',
      'File di backup non valido: manca l’elenco dei luoghi salvati.'
    );
  }

  return {
    version: Number(obj.version) || 2,
    exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
    lists: Array.isArray(obj.lists) ? (obj.lists as MapListSource[]) : [],
    places: obj.places as SavedPlace[],
    members: Array.isArray(obj.members) ? (obj.members as GroupMember[]) : [],
    tripConfig: obj.tripConfig as TripConfig | undefined,
    itineraries: Array.isArray(obj.itineraries) ? (obj.itineraries as DayItinerary[]) : [],
    savedTrips: Array.isArray(obj.savedTrips) ? (obj.savedTrips as SavedTripSnapshot[]) : undefined,
    savedDays: Array.isArray(obj.savedDays) ? (obj.savedDays as SavedDaySnapshot[]) : undefined,
    savedGroups: Array.isArray(obj.savedGroups)
      ? (obj.savedGroups as SavedGroupSnapshot[])
      : undefined,
    bookingCache:
      obj.bookingCache && typeof obj.bookingCache === 'object' && !Array.isArray(obj.bookingCache)
        ? (obj.bookingCache as Record<string, BookingVerification>)
        : undefined,
  };
}

export interface ImportedItineraryJsonResult {
  kind: 'trip' | 'day';
  trip?: SavedTripSnapshot;
  day?: SavedDaySnapshot;
}

function isValidStopArray(stops: unknown): boolean {
  if (!Array.isArray(stops)) return false;
  return stops.every((s) => {
    if (!s || typeof s !== 'object') return false;
    const stop = s as Record<string, unknown>;
    const place = stop.place as Record<string, unknown> | undefined;
    return (
      typeof stop.placeId === 'string' &&
      Boolean(place) &&
      typeof place?.title === 'string' &&
      typeof place?.lat === 'number' &&
      Number.isFinite(place.lat) &&
      typeof place?.lng === 'number' &&
      Number.isFinite(place.lng)
    );
  });
}

export function serializeSavedTripJson(snapshot: SavedTripSnapshot): string {
  return JSON.stringify(
    {
      schema: 'gmtp-trip-v1',
      exportedAt: new Date().toISOString(),
      snapshot,
    },
    null,
    2
  );
}

export function serializeSavedDayJson(snapshot: SavedDaySnapshot): string {
  return JSON.stringify(
    {
      schema: 'gmtp-day-v1',
      exportedAt: new Date().toISOString(),
      snapshot,
    },
    null,
    2
  );
}

export function parseImportedItineraryJson(rawText: string): ImportedItineraryJsonResult {
  if (!rawText || rawText.length > 10 * 1024 * 1024) {
    throw new CodedAppError('IMPORT_FILE_TOO_LARGE', 'File troppo grande o vuoto (limite 10 MB).');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new CodedAppError('IMPORT_JSON_INVALID', 'Il file non contiene un JSON valido.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new CodedAppError('IMPORT_STRUCTURE_INVALID', 'Struttura JSON non riconosciuta.');
  }

  const obj = parsed as Record<string, unknown>;

  // Wrapped format from our export helpers
  const candidate =
    obj.snapshot && typeof obj.snapshot === 'object'
      ? (obj.snapshot as Record<string, unknown>)
      : obj;

  const schema = typeof obj.schema === 'string' ? obj.schema : '';

  // Detect SavedTripSnapshot (gmtp-trip-v1 or structural match)
  if (
    schema === 'gmtp-trip-v1' ||
    (Array.isArray(candidate.itineraries) && candidate.tripConfig && typeof candidate.tripConfig === 'object')
  ) {
    const itineraries = candidate.itineraries as Array<Record<string, unknown>>;
    if (!Array.isArray(itineraries) || itineraries.length === 0) {
      throw new CodedAppError(
        'IMPORT_TRIP_NO_DAYS',
        'L’itinerario completo importato non contiene giornate.'
      );
    }
    if (!itineraries.every((d) => d && typeof d === 'object' && isValidStopArray(d.stops))) {
      throw new CodedAppError(
        'IMPORT_TRIP_INVALID_STOPS',
        'Una o più giornate nell’itinerario importato hanno tappe non valide.'
      );
    }
    const tripCfg = candidate.tripConfig as TripConfig;
    const now = new Date().toISOString();
    const snapshot: SavedTripSnapshot = {
      id: `trip-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name:
        typeof candidate.name === 'string' && candidate.name.trim()
          ? candidate.name.trim().slice(0, 120)
          : `${tripCfg.destination || 'Viaggio'} (importato)`,
      savedAt: typeof candidate.savedAt === 'string' ? candidate.savedAt : now,
      note: typeof candidate.note === 'string' ? candidate.note.slice(0, 400) : undefined,
      destination:
        typeof candidate.destination === 'string' && candidate.destination.trim()
          ? candidate.destination.trim()
          : tripCfg.destination || 'Destinazione',
      startDate:
        typeof candidate.startDate === 'string' ? candidate.startDate : tripCfg.startDate || '',
      endDate: typeof candidate.endDate === 'string' ? candidate.endDate : tripCfg.endDate || '',
      daysCount: itineraries.length,
      tripConfig: tripCfg,
      itineraries: itineraries as unknown as DayItinerary[],
    };
    return { kind: 'trip', trip: snapshot };
  }

  // Detect SavedDaySnapshot (gmtp-day-v1 or structural match)
  if (
    schema === 'gmtp-day-v1' ||
    (candidate.day && typeof candidate.day === 'object')
  ) {
    const dayObj = candidate.day as Record<string, unknown>;
    if (!dayObj || !isValidStopArray(dayObj.stops)) {
      throw new CodedAppError(
        'IMPORT_DAY_INVALID_STOPS',
        'La singola giornata importata non contiene tappe valide.'
      );
    }
    const now = new Date().toISOString();
    const day = dayObj as unknown as DayItinerary;
    const snapshot: SavedDaySnapshot = {
      id: `day-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name:
        typeof candidate.name === 'string' && candidate.name.trim()
          ? candidate.name.trim().slice(0, 120)
          : `${String(candidate.destination || 'Giornata')} · ${day.title || `Giorno ${day.dayNumber}`}`,
      savedAt: typeof candidate.savedAt === 'string' ? candidate.savedAt : now,
      note: typeof candidate.note === 'string' ? candidate.note.slice(0, 400) : undefined,
      destination:
        typeof candidate.destination === 'string' && candidate.destination.trim()
          ? candidate.destination.trim()
          : 'Destinazione',
      sourceDateIso:
        typeof candidate.sourceDateIso === 'string' ? candidate.sourceDateIso : day.dateIso || '',
      originalDayNumber:
        typeof candidate.originalDayNumber === 'number'
          ? candidate.originalDayNumber
          : day.dayNumber || 1,
      day,
      dayOverride: candidate.dayOverride as DayOverrideConfig | undefined,
    };
    return { kind: 'day', day: snapshot };
  }

  throw new CodedAppError(
    'IMPORT_ITINERARY_UNSUPPORTED',
    'Formato JSON non compatibile. Seleziona un file esportato da "Itinerari Salvati" (viaggio completo o giornata singola).'
  );
}

export function serializeSavedGroupJson(snapshot: SavedGroupSnapshot): string {
  return JSON.stringify(
    {
      schema: 'gmtp-group-v1',
      exportedAt: new Date().toISOString(),
      snapshot,
    },
    null,
    2
  );
}

export function parseImportedGroupJson(rawText: string): SavedGroupSnapshot {
  if (!rawText || rawText.length > 2 * 1024 * 1024) {
    throw new CodedAppError('IMPORT_FILE_TOO_LARGE', 'File troppo grande o vuoto (limite 2 MB).');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new CodedAppError('IMPORT_JSON_INVALID', 'Il file non contiene un JSON valido.');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new CodedAppError('IMPORT_GROUP_INVALID', 'Struttura JSON del gruppo non valida.');
  }
  const obj = parsed as Record<string, unknown>;
  const candidate =
    obj.snapshot && typeof obj.snapshot === 'object'
      ? (obj.snapshot as Record<string, unknown>)
      : obj;

  const rawMembers = Array.isArray(candidate.members) ? candidate.members : [];
  if (rawMembers.length === 0) {
    throw new CodedAppError(
      'IMPORT_GROUP_NO_MEMBERS',
      'Il gruppo importato non contiene alcun partecipante.'
    );
  }

  const validPaces = new Set(['relaxed', 'moderate', 'packed']);
  const validBudgets = new Set(['$', '$$', '$$$']);
  const cleanedMembers: GroupMember[] = rawMembers
    .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
    .map((m, idx) => ({
      id: `m-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      name:
        typeof m.name === 'string' && m.name.trim()
          ? m.name.trim().slice(0, 60)
          : `Partecipante ${idx + 1}`,
      avatarColor: typeof m.avatarColor === 'string' && m.avatarColor ? m.avatarColor : '#2563EB',
      role: m.role === 'Leader' ? 'Leader' : 'Traveler',
      pace: validPaces.has(String(m.pace)) ? (m.pace as GroupMember['pace']) : 'moderate',
      budget: validBudgets.has(String(m.budget)) ? (m.budget as GroupMember['budget']) : '$$',
      dietary: Array.isArray(m.dietary)
        ? m.dietary.filter((d): d is string => typeof d === 'string' && d.trim().length > 0)
        : [],
      interests: Array.isArray(m.interests)
        ? (m.interests.filter((i): i is string => typeof i === 'string') as GroupMember['interests'])
        : ['Sightseeing', 'Food & Drink'],
      mustSeePlaceIds: [],
    }));

  if (cleanedMembers.length === 0) {
    throw new CodedAppError(
      'IMPORT_GROUP_NO_VALID_MEMBERS',
      'Nessun partecipante valido trovato nel file JSON.'
    );
  }

  return {
    id: `grp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name:
      typeof candidate.name === 'string' && candidate.name.trim()
        ? candidate.name.trim().slice(0, 100)
        : 'Gruppo importato',
    savedAt:
      typeof candidate.savedAt === 'string' ? candidate.savedAt : new Date().toISOString(),
    note: typeof candidate.note === 'string' ? candidate.note.slice(0, 300) : undefined,
    members: cleanedMembers,
  };
}
