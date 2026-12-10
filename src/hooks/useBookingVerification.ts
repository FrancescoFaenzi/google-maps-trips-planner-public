import { useCallback, useEffect, useRef, useState } from 'react';
import { BookingStatusLevel, BookingVerification, SavedPlace, TripConfig } from '../types/trip';
import { DB_KEYS, dbSet } from '../utils/localDb';
import {
  buildBookingCacheKey,
  buildManualBookingOverride,
  isBookingVerificationFresh,
  requestDeterministicBookingCheck,
} from '../utils/bookingVerification';
import { BookingVerificationProgress } from '../components/TripPlannerView';
import { AppLanguage } from '../i18n/LanguageContext';
import { localizeUnknownError } from '../shared/errorCodes';

interface UseBookingVerificationParams {
  allPlacesRef: React.MutableRefObject<SavedPlace[]>;
  tripConfigRef: React.MutableRefObject<TripConfig>;
  langRef: React.MutableRefObject<AppLanguage>;
  onPersistPlacesBatch: (nextAllPlaces: SavedPlace[], changedPlaces: SavedPlace[]) => void;
  onPersistSinglePlace: (nextAllPlaces: SavedPlace[], updatedPlace: SavedPlace) => void;
  showQuickToast: (text: string, tone?: 'success' | 'error') => void;
}

/**
 * Merges newly fetched automatic booking verification results onto the latest cache snapshot
 * without clobbering concurrent manual overrides or unrelated cache entries (R3-MAL-5).
 */
export function mergeBookingVerificationDelta(
  latestCache: Record<string, BookingVerification>,
  batchResults: Record<string, BookingVerification>,
  batchStartedAtIso: string
): {
  mergedCache: Record<string, BookingVerification>;
  appliedKeys: Set<string>;
} {
  const mergedCache: Record<string, BookingVerification> = { ...latestCache };
  const appliedKeys = new Set<string>();

  for (const [key, result] of Object.entries(batchResults)) {
    const current = latestCache[key];
    // Never overwrite a manual override made while this async batch was in flight
    if (
      current &&
      current.source === 'manual' &&
      (current.verifiedAt || '') >= batchStartedAtIso
    ) {
      continue;
    }
    mergedCache[key] = result;
    appliedKeys.add(key);
  }

  return { mergedCache, appliedKeys };
}

export interface BookingBatchRunResult {
  results: Record<string, BookingVerification>;
  done: number;
  firstError: unknown;
  cancelled: boolean;
}

/**
 * Pure concurrency-bounded runner for deterministic booking checks with cooperative cancellation.
 * Stops dispatching new items and flags `cancelled: true` whenever `isCancelled()` becomes true (R4-MAL-5).
 */
export async function runCancellableBookingBatch(
  items: SavedPlace[],
  checkPlace: (place: SavedPlace) => Promise<BookingVerification>,
  options: {
    concurrency?: number;
    isCancelled: () => boolean;
    onItemDone?: (place: SavedPlace) => void;
  }
): Promise<BookingBatchRunResult> {
  const results: Record<string, BookingVerification> = {};
  let done = 0;
  let firstError: unknown = null;
  let cursor = 0;
  const concurrency = Math.max(1, options.concurrency ?? 2);

  const worker = async () => {
    while (cursor < items.length) {
      if (options.isCancelled()) return;
      const target = items[cursor++];
      const cacheKey = buildBookingCacheKey(target);
      try {
        const verification = await checkPlace(target);
        if (options.isCancelled()) return;
        results[cacheKey] = verification;
      } catch (err) {
        if (options.isCancelled()) return;
        if (!firstError) {
          firstError = err;
        }
      }
      done++;
      options.onItemDone?.(target);
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()));

  return {
    results,
    done,
    firstError,
    cancelled: options.isCancelled(),
  };
}

/**
 * Manages deterministic booking verification (Google Places + official website check),
 * manual 4-color traffic-light overrides, and 14-day IndexedDB caching.
 */
export function useBookingVerification({
  allPlacesRef,
  tripConfigRef,
  langRef,
  onPersistPlacesBatch,
  onPersistSinglePlace,
  showQuickToast,
}: UseBookingVerificationParams) {
  const [bookingCache, setBookingCache] = useState<Record<string, BookingVerification>>({});
  const bookingCacheRef = useRef<Record<string, BookingVerification>>(bookingCache);
  const inFlightKeysRef = useRef<Set<string>>(new Set());
  const generationRef = useRef<number>(0);

  useEffect(() => {
    bookingCacheRef.current = bookingCache;
  }, [bookingCache]);

  const [bookingProgress, setBookingProgress] = useState<BookingVerificationProgress>({
    isVerifying: false,
    done: 0,
    total: 0,
    activePlaceIds: [],
    error: null,
  });

  const cancelPendingBookingChecks = useCallback(() => {
    generationRef.current++;
    inFlightKeysRef.current.clear();
    setBookingProgress({
      isVerifying: false,
      done: 0,
      total: 0,
      activePlaceIds: [],
      error: null,
    });
  }, []);

  const hydrateBookingCache = useCallback((loaded: Record<string, BookingVerification>) => {
    bookingCacheRef.current = loaded;
    setBookingCache(loaded);
  }, []);

  const handleVerifyBookingPlaces = useCallback(
    async (placesToVerify: SavedPlace[], forceRefresh: boolean = false) => {
      const unique: SavedPlace[] = [];
      const seen = new Set<string>();
      for (const p of placesToVerify) {
        if (p.id.startsWith('anchor-')) continue;
        const key = buildBookingCacheKey(p);
        if (seen.has(key) || inFlightKeysRef.current.has(key)) continue;
        seen.add(key);
        const existing = bookingCacheRef.current[key] || p.bookingVerification;
        if (
          !forceRefresh &&
          existing &&
          (existing.source === 'manual' ||
            (existing.source === 'website_check' && isBookingVerificationFresh(existing)))
        ) {
          continue;
        }
        unique.push(p);
      }

      if (unique.length === 0) {
        showQuickToast(
          langRef.current === 'en'
            ? 'All selected stops already have an up-to-date booking status (14-day cache or manual).'
            : 'Tutte le tappe selezionate hanno già uno stato prenotazione aggiornato (cache 14g o manuale).'
        );
        return;
      }

      const batchGen = generationRef.current;
      const isCancelled = () => generationRef.current !== batchGen;
      const batchKeys = unique.map((p) => buildBookingCacheKey(p));
      batchKeys.forEach((k) => inFlightKeysRef.current.add(k));
      const batchStartedAtIso = new Date().toISOString();

      setBookingProgress((prev) => ({
        isVerifying: true,
        done: prev.isVerifying ? prev.done : 0,
        total: prev.isVerifying ? prev.total + unique.length : unique.length,
        currentPlaceTitle: unique[0]?.title,
        activePlaceIds: Array.from(new Set([...prev.activePlaceIds, ...unique.map((p) => p.id)])),
        error: null,
      }));

      let done = 0;
      let firstError: string | null = null;

      try {
        const destinationHint = tripConfigRef.current.destination;
        const batchRun = await runCancellableBookingBatch(
          unique,
          (target) => requestDeterministicBookingCheck(target, destinationHint),
          {
            concurrency: 2,
            isCancelled,
            onItemDone: (target) => {
              if (isCancelled()) return;
              setBookingProgress((prev) => ({
                ...prev,
                done: prev.done + 1,
                currentPlaceTitle: target.title,
                activePlaceIds: prev.activePlaceIds.filter((id) => id !== target.id),
              }));
            },
          }
        );

        if (batchRun.cancelled || isCancelled()) {
          return;
        }

        done = batchRun.done;
        if (batchRun.firstError) {
          firstError = localizeUnknownError(
            batchRun.firstError,
            langRef.current,
            'BOOKING_VERIFY_FAILED'
          );
        }

        // Delta merge against latest cache snapshot so concurrent manual overrides are never lost
        const { mergedCache, appliedKeys } = mergeBookingVerificationDelta(
          bookingCacheRef.current,
          batchRun.results,
          batchStartedAtIso
        );

        bookingCacheRef.current = mergedCache;
        setBookingCache(mergedCache);
        void dbSet(DB_KEYS.BOOKING_CACHE, mergedCache);

        if (appliedKeys.size > 0) {
          const changed: SavedPlace[] = [];
          const nextAll = allPlacesRef.current.map((p) => {
            const k = buildBookingCacheKey(p);
            if (!appliedKeys.has(k)) return p;
            const v = mergedCache[k];
            if (!v) return p;
            const updated = { ...p, bookingVerification: v };
            changed.push(updated);
            return updated;
          });
          if (changed.length > 0) {
            onPersistPlacesBatch(nextAll, changed);
          }
        }
      } finally {
        if (!isCancelled()) {
          batchKeys.forEach((k) => inFlightKeysRef.current.delete(k));
          const stillRunning = inFlightKeysRef.current.size > 0;
          setBookingProgress((prev) => ({
            isVerifying: stillRunning,
            done: stillRunning ? prev.done : done,
            total: stillRunning ? prev.total : unique.length,
            activePlaceIds: stillRunning ? prev.activePlaceIds : [],
            error: firstError,
          }));
        }
      }

      if (!isCancelled() && !firstError) {
        showQuickToast(
          langRef.current === 'en'
            ? `Booking check completed (Places + official website) for ${done} ${
                done === 1 ? 'stop' : 'stops'
              }.`
            : `Controllo prenotazioni completato (Places + sito ufficiale) per ${done} ${
                done === 1 ? 'tappa' : 'tappe'
              }.`
        );
      }
    },
    [allPlacesRef, tripConfigRef, langRef, onPersistPlacesBatch, showQuickToast]
  );

  const handleSetManualBookingStatus = useCallback(
    (place: SavedPlace, status: BookingStatusLevel, existingUrl?: string) => {
      const override = buildManualBookingOverride(place, status, existingUrl);
      const cacheKey = buildBookingCacheKey(place);
      const nextCache: Record<string, BookingVerification> = {
        ...bookingCacheRef.current,
        [cacheKey]: override,
      };
      bookingCacheRef.current = nextCache;
      setBookingCache(nextCache);
      void dbSet(DB_KEYS.BOOKING_CACHE, nextCache);

      const changed: SavedPlace[] = [];
      const nextAll = allPlacesRef.current.map((p) => {
        if (buildBookingCacheKey(p) !== cacheKey) return p;
        const nextP = { ...p, bookingVerification: override };
        changed.push(nextP);
        return nextP;
      });

      if (changed.length === 1) {
        onPersistSinglePlace(nextAll, changed[0]);
      } else if (changed.length > 1) {
        onPersistPlacesBatch(nextAll, changed);
      }
    },
    [allPlacesRef, onPersistSinglePlace, onPersistPlacesBatch]
  );

  return {
    bookingCache,
    bookingProgress,
    hydrateBookingCache,
    cancelPendingBookingChecks,
    handleVerifyBookingPlaces,
    handleSetManualBookingStatus,
  };
}
