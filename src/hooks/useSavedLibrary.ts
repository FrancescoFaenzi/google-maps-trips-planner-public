import { useCallback, useState } from 'react';
import {
  DayItinerary,
  SavedDaySnapshot,
  SavedPlace,
  SavedTripSnapshot,
  TripConfig,
} from '../types/trip';
import {
  DB_KEYS,
  dbSet,
  parseImportedItineraryJson,
  serializeSavedDayJson,
  serializeSavedTripJson,
} from '../utils/localDb';
import { hydrateDayWithCatalog, hydrateDaysWithCatalog } from '../utils/itineraryHydration';
import { normalizeTripConfig } from '../utils/tripConfigHelpers';
import {
  buildAppendSavedDayReload,
  buildReplaceSavedDayReload,
  buildStandaloneSavedDayReload,
} from '../utils/savedDayReloadHelpers';
import { countSightseeingStops } from '../utils/anchors';
import { downloadFile } from '../utils/calendarExport';
import { DayReloadChoice } from '../components/SavedItinerariesModal';
import { ActiveTab } from '../components/Navbar';
import {
  AppLanguage,
  formatLocalizedDateRange,
  formatLocalizedDayLabel,
  localizeDayTitle,
} from '../i18n/LanguageContext';

export type SaveDialogState =
  | { isOpen: false }
  | { isOpen: true; mode: 'trip'; defaultName: string; subtitle: string }
  | { isOpen: true; mode: 'day'; defaultName: string; subtitle: string; day: DayItinerary };

interface UseSavedLibraryParams {
  lang: AppLanguage;
  tx: (it: string, en: string) => string;
  tripConfig: TripConfig;
  tripConfigRef: React.MutableRefObject<TripConfig>;
  itineraries: DayItinerary[];
  hydratedItineraries: DayItinerary[];
  placesById: Map<string, SavedPlace>;
  onBeforeLoadSnapshot: () => void;
  setTripConfig: React.Dispatch<React.SetStateAction<TripConfig>>;
  setItineraries: React.Dispatch<React.SetStateAction<DayItinerary[]>>;
  setSelectedPlaceId: React.Dispatch<React.SetStateAction<string | null>>;
  setActiveTab: React.Dispatch<React.SetStateAction<ActiveTab>>;
  showQuickToast: (
    text: string,
    tone?: 'success' | 'error',
    options?: { showLibraryLink?: boolean }
  ) => void;
}

/**
 * Manages the Saved Trips & Saved Days library (save modal, reload standalone/replace/append,
 * rename/delete, JSON export/import) using canonical catalog hydration (R3-ARC-1, R3-MAL-1, R4-MAL-1, R4-MAL-2).
 */
export function useSavedLibrary({
  lang,
  tx,
  tripConfig,
  tripConfigRef,
  itineraries,
  hydratedItineraries,
  placesById,
  onBeforeLoadSnapshot,
  setTripConfig,
  setItineraries,
  setSelectedPlaceId,
  setActiveTab,
  showQuickToast,
}: UseSavedLibraryParams) {
  const [savedTrips, setSavedTrips] = useState<SavedTripSnapshot[]>([]);
  const [savedDays, setSavedDays] = useState<SavedDaySnapshot[]>([]);
  const [showSavedLibraryModal, setShowSavedLibraryModal] = useState<boolean>(false);
  const [saveDialogState, setSaveDialogState] = useState<SaveDialogState>({ isOpen: false });

  const persistSavedTrips = useCallback((next: SavedTripSnapshot[]) => {
    setSavedTrips(next);
    void dbSet(DB_KEYS.SAVED_TRIPS, next);
  }, []);

  const persistSavedDays = useCallback((next: SavedDaySnapshot[]) => {
    setSavedDays(next);
    void dbSet(DB_KEYS.SAVED_DAYS, next);
  }, []);

  const handleOpenSaveTripModal = useCallback(() => {
    if (itineraries.length === 0) return;
    const rangeStr = formatLocalizedDateRange(tripConfig.startDate, tripConfig.endDate, lang);
    const totalStops = itineraries.reduce((a, d) => a + countSightseeingStops(d.stops), 0);
    setSaveDialogState({
      isOpen: true,
      mode: 'trip',
      defaultName: `${tripConfig.destination} · ${rangeStr}`,
      subtitle: tx(
        `${itineraries.length} ${itineraries.length === 1 ? 'giorno' : 'giorni'} · ${totalStops} tappe totali`,
        `${itineraries.length} ${itineraries.length === 1 ? 'day' : 'days'} · ${totalStops} total stops`
      ),
    });
  }, [itineraries, tripConfig.startDate, tripConfig.endDate, tripConfig.destination, lang, tx]);

  const handleOpenSaveDayModal = useCallback(
    (day: DayItinerary) => {
      const dayDateLabel = formatLocalizedDayLabel(day.dateIso, lang) || day.date;
      const dayStops = countSightseeingStops(day.stops);
      setSaveDialogState({
        isOpen: true,
        mode: 'day',
        defaultName: `${tripConfig.destination} · ${tx('G', 'D')}${day.dayNumber} (${dayDateLabel})`,
        subtitle: `${localizeDayTitle(day.title, lang)} · ${dayStops} ${tx(
          'tappe',
          dayStops === 1 ? 'stop' : 'stops'
        )}`,
        day,
      });
    },
    [tripConfig.destination, lang, tx]
  );

  const handleConfirmSaveSnapshot = useCallback(
    (payload: { name: string; note?: string; alsoExportJson: boolean }) => {
      if (!saveDialogState.isOpen) return;

      if (saveDialogState.mode === 'trip') {
        const snapshot: SavedTripSnapshot = {
          id: `trip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: payload.name,
          savedAt: new Date().toISOString(),
          note: payload.note,
          destination: tripConfig.destination,
          startDate: tripConfig.startDate,
          endDate: tripConfig.endDate,
          daysCount: hydratedItineraries.length,
          tripConfig: structuredClone(tripConfig),
          itineraries: structuredClone(hydratedItineraries),
        };
        persistSavedTrips([snapshot, ...savedTrips]);
        if (payload.alsoExportJson) {
          const slug = payload.name.replace(/[^a-z0-9]+/gi, '_').slice(0, 48);
          downloadFile(
            serializeSavedTripJson(snapshot),
            `${slug}_${lang === 'en' ? 'trip' : 'viaggio'}.json`,
            'application/json'
          );
        }
        showQuickToast(
          tx(
            `Viaggio "${snapshot.name}" salvato nella libreria.`,
            `Trip "${snapshot.name}" saved to library.`
          ),
          'success',
          { showLibraryLink: true }
        );
      } else {
        const targetDay = saveDialogState.day;
        const dayOverride = tripConfig.dayOverrides?.[targetDay.dateIso];
        const snapshot: SavedDaySnapshot = {
          id: `day-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: payload.name,
          savedAt: new Date().toISOString(),
          note: payload.note,
          destination: tripConfig.destination,
          sourceDateIso: targetDay.dateIso,
          originalDayNumber: targetDay.dayNumber,
          day: structuredClone(targetDay),
          dayOverride: dayOverride ? structuredClone(dayOverride) : undefined,
        };
        persistSavedDays([snapshot, ...savedDays]);
        if (payload.alsoExportJson) {
          const slug = payload.name.replace(/[^a-z0-9]+/gi, '_').slice(0, 48);
          downloadFile(
            serializeSavedDayJson(snapshot),
            `${slug}_${lang === 'en' ? 'day' : 'giornata'}.json`,
            'application/json'
          );
        }
        showQuickToast(
          tx(
            `Giornata "${snapshot.name}" salvata nella libreria.`,
            `Day "${snapshot.name}" saved to library.`
          ),
          'success',
          { showLibraryLink: true }
        );
      }
    },
    [
      saveDialogState,
      tripConfig,
      hydratedItineraries,
      savedTrips,
      savedDays,
      persistSavedTrips,
      persistSavedDays,
      lang,
      tx,
      showQuickToast,
    ]
  );

  const handleLoadSavedTrip = useCallback(
    (trip: SavedTripSnapshot) => {
      onBeforeLoadSnapshot();
      setSelectedPlaceId(null);
      const normalizedCfg = normalizeTripConfig(trip.tripConfig);
      const hydratedDays = hydrateDaysWithCatalog(structuredClone(trip.itineraries), placesById);
      tripConfigRef.current = normalizedCfg;
      setTripConfig(normalizedCfg);
      setItineraries(hydratedDays);
      void dbSet(DB_KEYS.TRIP_CONFIG, normalizedCfg);
      void dbSet(DB_KEYS.ITINERARIES, hydratedDays);
      setActiveTab('planner');
      showQuickToast(
        tx(
          `Itinerario completo "${trip.name}" ricaricato.`,
          `Full itinerary "${trip.name}" reloaded.`
        )
      );
    },
    [
      onBeforeLoadSnapshot,
      placesById,
      tripConfigRef,
      setTripConfig,
      setItineraries,
      setSelectedPlaceId,
      setActiveTab,
      tx,
      showQuickToast,
    ]
  );

  const handleLoadSavedDay = useCallback(
    (daySnapshot: SavedDaySnapshot, choice: DayReloadChoice) => {
      const hydrated = hydrateDayWithCatalog(structuredClone(daySnapshot.day), placesById);

      if (choice.mode === 'standalone') {
        const res = buildStandaloneSavedDayReload(daySnapshot, hydrated, tripConfig);
        onBeforeLoadSnapshot();
        setSelectedPlaceId(null);
        tripConfigRef.current = res.nextConfig;
        setTripConfig(res.nextConfig);
        setItineraries(res.nextItineraries);
        void dbSet(DB_KEYS.TRIP_CONFIG, res.nextConfig);
        void dbSet(DB_KEYS.ITINERARIES, res.nextItineraries);
        setActiveTab('planner');
        showQuickToast(
          tx(
            `Giornata "${daySnapshot.name}" aperta in modalità autonoma.`,
            `Day "${daySnapshot.name}" opened in standalone mode.`
          )
        );
        return;
      }

      if (choice.mode === 'replace') {
        const res = buildReplaceSavedDayReload(
          daySnapshot,
          hydrated,
          tripConfig,
          itineraries,
          choice.targetDayIndex
        );
        if (!res.ok) return;

        onBeforeLoadSnapshot();
        setSelectedPlaceId(null);
        tripConfigRef.current = res.nextConfig;
        setTripConfig(res.nextConfig);
        setItineraries(res.nextItineraries);
        void dbSet(DB_KEYS.TRIP_CONFIG, res.nextConfig);
        void dbSet(DB_KEYS.ITINERARIES, res.nextItineraries);
        setActiveTab('planner');
        showQuickToast(
          tx(
            `Giornata "${daySnapshot.name}" inserita al posto del Giorno ${res.targetDayNumber}.`,
            `Day "${daySnapshot.name}" inserted in place of Day ${res.targetDayNumber}.`
          )
        );
        return;
      }

      // choice.mode === 'append'
      const res = buildAppendSavedDayReload(daySnapshot, hydrated, tripConfig, itineraries);
      if (!res.ok) {
        if (res.reason === 'MAX_DAYS_EXCEEDED') {
          showQuickToast(
            tx(
              `Impossibile aggiungere un altro giorno: la durata massima del viaggio è di ${res.maxDays} giorni.`,
              `Cannot append another day: maximum trip duration is ${res.maxDays} days.`
            ),
            'error'
          );
        }
        return;
      }

      onBeforeLoadSnapshot();
      setSelectedPlaceId(null);
      tripConfigRef.current = res.nextConfig;
      setTripConfig(res.nextConfig);
      setItineraries(res.nextItineraries);
      void dbSet(DB_KEYS.TRIP_CONFIG, res.nextConfig);
      void dbSet(DB_KEYS.ITINERARIES, res.nextItineraries);
      setActiveTab('planner');
      showQuickToast(
        tx(
          `Giornata "${daySnapshot.name}" aggiunta come Giorno ${res.targetDayNumber}.`,
          `Day "${daySnapshot.name}" appended as Day ${res.targetDayNumber}.`
        )
      );
    },
    [
      onBeforeLoadSnapshot,
      placesById,
      tripConfig,
      itineraries,
      tripConfigRef,
      setTripConfig,
      setItineraries,
      setSelectedPlaceId,
      setActiveTab,
      tx,
      showQuickToast,
    ]
  );

  const handleRenameSavedTrip = useCallback(
    (id: string, newName: string) => {
      persistSavedTrips(savedTrips.map((t) => (t.id === id ? { ...t, name: newName } : t)));
    },
    [savedTrips, persistSavedTrips]
  );

  const handleRenameSavedDay = useCallback(
    (id: string, newName: string) => {
      persistSavedDays(savedDays.map((d) => (d.id === id ? { ...d, name: newName } : d)));
    },
    [savedDays, persistSavedDays]
  );

  const handleDeleteSavedTrip = useCallback(
    (id: string) => {
      persistSavedTrips(savedTrips.filter((t) => t.id !== id));
    },
    [savedTrips, persistSavedTrips]
  );

  const handleDeleteSavedDay = useCallback(
    (id: string) => {
      persistSavedDays(savedDays.filter((d) => d.id !== id));
    },
    [savedDays, persistSavedDays]
  );

  const handleExportSavedTripJson = useCallback(
    (trip: SavedTripSnapshot) => {
      const slug = trip.name.replace(/[^a-z0-9]+/gi, '_').slice(0, 48);
      downloadFile(
        serializeSavedTripJson(trip),
        `${slug}_${lang === 'en' ? 'trip' : 'viaggio'}.json`,
        'application/json'
      );
    },
    [lang]
  );

  const handleExportSavedDayJson = useCallback(
    (day: SavedDaySnapshot) => {
      const slug = day.name.replace(/[^a-z0-9]+/gi, '_').slice(0, 48);
      downloadFile(
        serializeSavedDayJson(day),
        `${slug}_${lang === 'en' ? 'day' : 'giornata'}.json`,
        'application/json'
      );
    },
    [lang]
  );

  const handleImportSavedJsonFile = useCallback(
    async (file: File): Promise<{ kind: 'trip' | 'day'; name: string }> => {
      const text = await file.text();
      const result = parseImportedItineraryJson(text);
      if (result.kind === 'trip' && result.trip) {
        persistSavedTrips([result.trip, ...savedTrips]);
        return { kind: 'trip', name: result.trip.name };
      }
      if (result.kind === 'day' && result.day) {
        persistSavedDays([result.day, ...savedDays]);
        return { kind: 'day', name: result.day.name };
      }
      throw new Error(
        tx(
          'Impossibile importare il file JSON selezionato.',
          'Unable to import the selected JSON file.'
        )
      );
    },
    [savedTrips, savedDays, persistSavedTrips, persistSavedDays, tx]
  );

  return {
    savedTrips,
    savedDays,
    setSavedTrips,
    setSavedDays,
    showSavedLibraryModal,
    setShowSavedLibraryModal,
    saveDialogState,
    setSaveDialogState,
    handleOpenSaveTripModal,
    handleOpenSaveDayModal,
    handleConfirmSaveSnapshot,
    handleLoadSavedTrip,
    handleLoadSavedDay,
    handleRenameSavedTrip,
    handleRenameSavedDay,
    handleDeleteSavedTrip,
    handleDeleteSavedDay,
    handleExportSavedTripJson,
    handleExportSavedDayJson,
    handleImportSavedJsonFile,
  };
}
