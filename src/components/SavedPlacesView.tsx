import React, { useState, useMemo, useRef, useEffect } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import {
  Search,
  ExternalLink,
  MapPin,
  Layers,
  CheckCircle2,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Star,
  ThumbsDown,
  Sparkles,
  Loader2,
  Home,
  Lock,
} from 'lucide-react';
import {
  AnchorLocation,
  FixedStopBooking,
  GroupMember,
  MapListSource,
  OpeningPeriod,
  PlaceRole,
  SavedPlace,
} from '../types/trip';
import { DEFAULT_SHARED_LISTS } from '../data/defaultLists';
import { getPlaceVoteStatus } from '../utils/tripOptimizer';
import { isPlaceMatchingAnchor } from '../utils/anchors';
import { findFixedStopByPlaceId, getFixedStopEndTime } from '../utils/fixedStops';
import { enrichPlacesPoolWithConcurrency } from '../utils/placesEnrichment';
import { isEnrichmentFresh } from '../utils/openingHours';
import { createAsyncRequestGuard } from '../utils/asyncRequestGuard';
import { PlaceEnrichmentUpdate } from './MapView';
import { localizeUnknownError } from '../shared/errorCodes';
import {
  localizeCategoryLabel,
  localizeRoleLabel,
  useLanguage,
} from '../i18n/LanguageContext';
import {
  BackupRestoreSection,
  DataSourcesPanel,
} from './places/DataSourcesPanel';
import { ListsManagerPanel } from './places/ListsManagerPanel';

export interface GeocodedPlaceUpdate {
  id: string;
  lat: number;
  lng: number;
  address?: string;
  googlePlaceId?: string;
  googleMapsUrl?: string;
  rating?: number;
  userRatingsTotal?: number;
  priceLevel?: number;
  openingHoursText?: string[];
  openingPeriods?: OpeningPeriod[];
  isOpen24Hours?: boolean;
  businessStatus?: string;
  websiteUrl?: string;
  isReservable?: boolean;
  servesVegetarianFood?: boolean;
  primaryPlaceType?: string;
  googlePlaceTypes?: string[];
  isEnriched?: boolean;
  enrichedAt?: string;
}

export interface TakeoutUploadSummary {
  listCount: number;
  validPlacesCount: number;
  needsGeocodingCount: number;
}

interface SavedPlacesViewProps {
  allPlaces: SavedPlace[];
  areaPlaces: SavedPlace[];
  activeDestination: string;
  lists: MapListSource[];
  members: GroupMember[];
  isSyncing: boolean;
  lastSyncedAt: string | null;
  hasCustomTakeoutReplacement: boolean;
  hasBundledStarredAsset: boolean;
  onSyncAllLists: () => void;
  onAddSharedList: (label: string, url: string) => Promise<void>;
  onRemoveList: (listId: string) => void;
  onToggleListEnabled: (listId: string) => void;
  onLoadTakeoutStarredAsset: () => Promise<void>;
  onUploadTakeoutFiles: (files: File[]) => Promise<TakeoutUploadSummary>;
  onRestoreDefaultLists: () => Promise<void>;
  onApplyGeocodedPlaces: (updates: GeocodedPlaceUpdate[]) => void;
  onEnrichAreaPlaces: (updates: PlaceEnrichmentUpdate[]) => void;
  onExportBackup: () => void;
  onImportBackup: (file: File) => Promise<void>;
  onChangePlaceRole: (placeId: string, role: PlaceRole) => void;
  onVote: (placeId: string, memberId: string, vote: 'yes' | 'no' | 'neutral') => void;
  onLocateOnMap: (place: SavedPlace) => void;
  fixedStops?: FixedStopBooking[];
  onOpenFixedStopModal?: (place: SavedPlace) => void;
  globalBaseLocation?: AnchorLocation | null;
  onSetPlaceAsGlobalBase?: (place: SavedPlace) => void;
}

const PAGE_SIZE = 60;
const GEOCODE_BATCH_LIMIT = 30;

const ROLE_LABELS: Record<PlaceRole, string> = {
  attraction: 'Attrazione / Visita',
  food: 'Food / Vino / Caffè',
  lodging: 'Alloggio / Hotel',
  logistics: 'Logistica / Parking',
  utility: 'Utility (escluso)',
};

export const SavedPlacesView: React.FC<SavedPlacesViewProps> = ({
  allPlaces,
  areaPlaces,
  activeDestination,
  lists,
  members,
  isSyncing,
  lastSyncedAt,
  hasCustomTakeoutReplacement,
  hasBundledStarredAsset,
  onSyncAllLists,
  onAddSharedList,
  onRemoveList,
  onToggleListEnabled,
  onLoadTakeoutStarredAsset,
  onUploadTakeoutFiles,
  onRestoreDefaultLists,
  onApplyGeocodedPlaces,
  onEnrichAreaPlaces,
  onExportBackup,
  onImportBackup,
  onChangePlaceRole,
  onVote,
  onLocateOnMap,
  fixedStops = [],
  onOpenFixedStopModal,
  globalBaseLocation,
  onSetPlaceAsGlobalBase,
}) => {
  const { lang, locale, tx } = useLanguage();
  const placesLib = useMapsLibrary('places');

  const [scope, setScope] = useState<'area' | 'global'>('area');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedListId, setSelectedListId] = useState<string>('all');
  const [selectedRole, setSelectedRole] = useState<string>('all');
  const [onlyMultiList, setOnlyMultiList] = useState(false);
  const [onlyMustSee, setOnlyMustSee] = useState(false);
  const [page, setPage] = useState(1);

  const [addingList, setAddingList] = useState(false);
  const [loadingTakeout, setLoadingTakeout] = useState(false);
  const [uploadingTakeout, setUploadingTakeout] = useState(false);
  const [restoringDefaults, setRestoringDefaults] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Batch Places API (New) coordinate resolver for Takeout CSV places without coordinates
  const [isGeocoding, setIsGeocoding] = useState(false);
  const [geocodeProgress, setGeocodeProgress] = useState<string | null>(null);
  const cancelGeocodeRef = useRef(false);

  // On-demand Places API (New) enrichment for top 20 unverified places in active area
  const [isEnrichingArea, setIsEnrichingArea] = useState(false);
  const [enrichAreaProgress, setEnrichAreaProgress] = useState<string | null>(null);
  const areaEnrichGuardRef = useRef(createAsyncRequestGuard());

  // Abort any running geocoding or enrichment loop cleanly if user leaves the tab/view
  useEffect(() => {
    const enrichGuard = createAsyncRequestGuard();
    areaEnrichGuardRef.current = enrichGuard;
    return () => {
      cancelGeocodeRef.current = true;
      enrichGuard.dispose();
    };
  }, []);

  const defaultListsTotal = DEFAULT_SHARED_LISTS.length;

  const sharedUrlListsCount = useMemo(
    () => lists.filter((l) => l.sourceType === 'shared_url' && l.url).length,
    [lists]
  );

  const pendingGeocodePlaces = useMemo(
    () => allPlaces.filter((p) => p.needsGeocoding),
    [allPlaces]
  );

  const pendingByListId = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of pendingGeocodePlaces) {
      for (const lid of p.listIds || []) {
        counts[lid] = (counts[lid] || 0) + 1;
      }
    }
    return counts;
  }, [pendingGeocodePlaces]);

  const baseSource = scope === 'area' ? areaPlaces : allPlaces;

  const filteredPlaces = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return baseSource.filter((p) => {
      if (selectedListId !== 'all' && !(p.listIds || []).includes(selectedListId)) {
        return false;
      }
      if (selectedRole !== 'all' && p.role !== selectedRole) {
        return false;
      }
      if (onlyMultiList && (p.listIds?.length || 1) < 2) {
        return false;
      }
      if (onlyMustSee && getPlaceVoteStatus(p, members) !== 'must_see') {
        return false;
      }
      if (q) {
        const hay = `${p.title} ${p.address} ${p.note || ''} ${(p.listNames || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [baseSource, selectedListId, selectedRole, onlyMultiList, onlyMustSee, searchQuery, members]);

  const totalPages = Math.max(1, Math.ceil(filteredPlaces.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredPlaces.slice(start, start + PAGE_SIZE);
  }, [filteredPlaces, safePage]);

  const multiListTotal = useMemo(
    () => allPlaces.filter((p) => (p.listIds?.length || 1) >= 2).length,
    [allPlaces]
  );

  const mustSeeTotal = useMemo(
    () => allPlaces.filter((p) => getPlaceVoteStatus(p, members) === 'must_see').length,
    [allPlaces, members]
  );

  const handleAddListSubmit = async (label: string, url: string): Promise<boolean> => {
    setAddingList(true);
    setStatusMessage(null);
    try {
      await onAddSharedList(label, url);
      setStatusMessage({
        type: 'ok',
        text: tx(
          'Lista condivisa aggiunta e sincronizzata.',
          'Shared list added and synced.'
        ),
      });
      return true;
    } catch (err) {
      setStatusMessage({
        type: 'err',
        text: localizeUnknownError(err, lang, 'LIST_SYNC_FAILED'),
      });
      return false;
    } finally {
      setAddingList(false);
    }
  };

  const handleLoadTakeoutAsset = async () => {
    setLoadingTakeout(true);
    setStatusMessage(null);
    try {
      await onLoadTakeoutStarredAsset();
      setStatusMessage({
        type: 'ok',
        text: tx(
          'Takeout Starred Places caricato e unito alle liste attive.',
          'Takeout Starred Places loaded and merged into active lists.'
        ),
      });
    } catch (err) {
      setStatusMessage({
        type: 'err',
        text: localizeUnknownError(err, lang, 'TAKEOUT_PARSE_FAILED'),
      });
    } finally {
      setLoadingTakeout(false);
    }
  };

  const handleTakeoutFilesSelected = async (files: File[]) => {
    if (files.length === 0) return;

    setUploadingTakeout(true);
    setStatusMessage(null);
    try {
      const summary = await onUploadTakeoutFiles(files);
      const geoNote =
        summary.needsGeocodingCount > 0
          ? tx(
              ` (${summary.needsGeocodingCount} voci CSV richiedono la localizzazione GPS nello Step 2)`,
              ` (${summary.needsGeocodingCount} CSV entries need GPS resolution in Step 2)`
            )
          : '';
      setStatusMessage({
        type: 'ok',
        text: tx(
          `Takeout importato: ${summary.listCount} ${
            summary.listCount === 1 ? 'lista attiva' : 'liste attive'
          } e ${summary.validPlacesCount.toLocaleString(locale)} nuovi luoghi pronti su mappa${geoNote}. Le liste URL condivise già presenti sono state preservate.`,
          `Takeout imported: ${summary.listCount} ${
            summary.listCount === 1 ? 'active list' : 'active lists'
          } and ${summary.validPlacesCount.toLocaleString(locale)} new places ready on the map${geoNote}. Existing shared URL lists were preserved.`
        ),
      });
      setSelectedListId('all');
      setScope('global');
      setPage(1);
    } catch (err) {
      setStatusMessage({
        type: 'err',
        text: localizeUnknownError(err, lang, 'TAKEOUT_PARSE_FAILED'),
      });
    } finally {
      setUploadingTakeout(false);
    }
  };

  const handleImportBackupFile = async (file: File) => {
    try {
      await onImportBackup(file);
      setStatusMessage({
        type: 'ok',
        text: tx(
          'Backup dell’app ripristinato correttamente (liste, itinerari, gruppo e Must-see).',
          'App backup restored successfully (lists, itineraries, group, and Must-sees).'
        ),
      });
    } catch (err) {
      setStatusMessage({
        type: 'err',
        text: localizeUnknownError(err, lang, 'INVALID_BACKUP_FORMAT'),
      });
    }
  };

  const handleResolvePendingCoordinates = async () => {
    if (!placesLib || isGeocoding || pendingGeocodePlaces.length === 0) return;
    const batch = pendingGeocodePlaces.slice(0, GEOCODE_BATCH_LIMIT);
    cancelGeocodeRef.current = false;
    setIsGeocoding(true);
    setStatusMessage(null);
    setGeocodeProgress(
      tx(`Localizzazione 0/${batch.length}...`, `Locating 0/${batch.length}...`)
    );

    const enriched = await enrichPlacesPoolWithConcurrency(placesLib, batch, {
      resolveCoordinates: true,
      concurrency: 4,
      shouldAbort: () => cancelGeocodeRef.current,
      onPlaceDone: (updated, completedCount, total) => {
        const titleHint = updated?.title ? `: ${updated.title.slice(0, 28)}...` : '...';
        setGeocodeProgress(
          tx(
            `Localizzazione ${completedCount}/${total}${titleHint}`,
            `Locating ${completedCount}/${total}${titleHint}`
          )
        );
      },
    });

    const updates: GeocodedPlaceUpdate[] = enriched
      .filter((u) => Number.isFinite(u.lat) && Number.isFinite(u.lng) && !(u.lat === 0 && u.lng === 0))
      .map((u) => ({
        id: u.id,
        lat: u.lat,
        lng: u.lng,
        address: u.address,
        googlePlaceId: u.googlePlaceId,
        googleMapsUrl: u.googleMapsUrl,
        rating: u.rating,
        userRatingsTotal: u.userRatingsTotal,
        priceLevel: u.priceLevel,
        openingHoursText: u.openingHoursText,
        openingPeriods: u.openingPeriods,
        isOpen24Hours: u.isOpen24Hours,
        businessStatus: u.businessStatus,
        websiteUrl: u.websiteUrl,
        isReservable: u.isReservable,
        servesVegetarianFood: u.servesVegetarianFood,
        primaryPlaceType: u.primaryPlaceType,
        googlePlaceTypes: u.googlePlaceTypes,
        isEnriched: u.isEnriched ?? true,
        enrichedAt: u.enrichedAt ?? new Date().toISOString(),
      }));

    if (updates.length > 0) {
      onApplyGeocodedPlaces(updates);
    }

    if (cancelGeocodeRef.current) {
      return;
    }

    setIsGeocoding(false);
    setGeocodeProgress(null);
    setStatusMessage({
      type: updates.length > 0 ? 'ok' : 'err',
      text:
        updates.length > 0
          ? tx(
              `Localizzati ${updates.length} luoghi su ${batch.length} tramite Google Places: ora sono visibili su Mappa e Itinerario.`,
              `Located ${updates.length} of ${batch.length} places via Google Places: they are now visible on Map and Itinerary.`
            )
          : tx(
              'Nessuna coordinata trovata per questo blocco. Verifica i nomi nel CSV o riprova.',
              'No coordinates found for this batch. Check the names in the CSV or try again.'
            ),
    });
  };

  const handleEnrichActiveArea = async () => {
    if (!placesLib || isEnrichingArea) return;
    const candidates = areaPlaces
      .filter(
        (p) =>
          !isEnrichmentFresh(p) &&
          (p.role === 'attraction' || p.role === 'food') &&
          !p.needsGeocoding
      )
      .sort((a, b) => (b.listIds?.length || 1) - (a.listIds?.length || 1))
      .slice(0, 20);

    if (candidates.length === 0) {
      setStatusMessage({
        type: 'ok',
        text: tx(
          'Tutti i luoghi principali di questa area hanno già orari e dettagli aggiornati.',
          'All main places in this area already have up-to-date hours and details.'
        ),
      });
      return;
    }

    const guard = areaEnrichGuardRef.current;
    const reqToken = guard.next();
    setIsEnrichingArea(true);
    setStatusMessage(null);
    setEnrichAreaProgress(
      tx(`Arricchimento 0/${candidates.length}...`, `Enriching 0/${candidates.length}...`)
    );

    const enriched = await enrichPlacesPoolWithConcurrency(placesLib, candidates, {
      concurrency: 4,
      shouldAbort: () => !guard.isCurrent(reqToken),
      onPlaceDone: (updated, completed, total) => {
        if (!guard.isCurrent(reqToken)) return;
        const label = (
          updated?.title ||
          candidates[Math.min(completed, total - 1)]?.title ||
          ''
        ).slice(0, 22);
        setEnrichAreaProgress(
          tx(
            `Arricchimento ${completed}/${total}: ${label}...`,
            `Enriching ${completed}/${total}: ${label}...`
          )
        );
      },
    });

    if (!guard.isCurrent(reqToken)) return;

    const updates: PlaceEnrichmentUpdate[] = enriched.map((ep) => ({
      id: ep.id,
      googlePlaceId: ep.googlePlaceId,
      rating: ep.rating,
      userRatingsTotal: ep.userRatingsTotal,
      priceLevel: ep.priceLevel,
      servesVegetarianFood: ep.servesVegetarianFood,
      primaryPlaceType: ep.primaryPlaceType,
      googlePlaceTypes: ep.googlePlaceTypes,
      openingHoursText: ep.openingHoursText,
      openingPeriods: ep.openingPeriods,
      isOpen24Hours: ep.isOpen24Hours,
      businessStatus: ep.businessStatus,
      websiteUrl: ep.websiteUrl,
      googleMapsUrl: ep.googleMapsUrl,
      isReservable: ep.isReservable,
    }));

    if (updates.length > 0) {
      onEnrichAreaPlaces(updates);
    }

    setIsEnrichingArea(false);
    setEnrichAreaProgress(null);
    setStatusMessage({
      type: updates.length > 0 ? 'ok' : 'err',
      text:
        updates.length > 0
          ? tx(
              `Aggiornati orari, valutazioni e siti ufficiali per ${updates.length} luoghi nell'area attiva.`,
              `Updated opening hours, ratings, and official websites for ${updates.length} places in the active area.`
            )
          : tx(
              'Nessun nuovo dettaglio recuperato da Google Places per i luoghi selezionati.',
              'No new details could be fetched from Google Places for the selected places.'
            ),
    });
  };

  const handleConfirmRestoreDefaultLists = async () => {
    setRestoringDefaults(true);
    setStatusMessage(null);
    try {
      await onRestoreDefaultLists();
      setStatusMessage({
        type: 'ok',
        text: tx(
          `Le ${defaultListsTotal} liste predefinite sono state ripristinate e risincronizzate.`,
          `The ${defaultListsTotal} default lists have been restored and re-synced.`
        ),
      });
      setSelectedListId('all');
      setPage(1);
    } catch (err) {
      setStatusMessage({
        type: 'err',
        text: localizeUnknownError(err, lang, 'LIST_SYNC_FAILED'),
      });
    } finally {
      setRestoringDefaults(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Top KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            {tx('Luoghi Salvati Totali', 'Total Saved Places')}
          </div>
          <div className="mt-1 text-2xl font-bold font-mono text-slate-900 tabular-nums">
            {allPlaces.length.toLocaleString(locale)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {pendingGeocodePlaces.length > 0
              ? tx(
                  `${pendingGeocodePlaces.length} CSV in attesa di coordinate`,
                  `${pendingGeocodePlaces.length} CSV entries awaiting coordinates`
                )
              : tx('Archiviati in locale (IndexedDB)', 'Stored locally (IndexedDB)')}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            {tx(`Area Attiva (${activeDestination})`, `Active Area (${activeDestination})`)}
          </div>
          <div className="mt-1 text-2xl font-bold font-mono text-emerald-600 tabular-nums">
            {areaPlaces.length.toLocaleString(locale)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {tx('Pin nell’area selezionata', 'Pins in selected area')}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            {tx('Must-see · Multi-Lista', 'Must-see · Multi-List')}
          </div>
          <div className="mt-1 text-2xl font-bold font-mono text-blue-600 tabular-nums">
            {mustSeeTotal} <span className="text-slate-300 text-lg">/</span> {multiListTotal.toLocaleString(locale)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {tx('Must-see attivi · luoghi in 2+ liste', 'Active must-sees · places in 2+ lists')}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            {tx('Liste Attive', 'Active Lists')}
          </div>
          <div className="mt-1 text-2xl font-bold font-mono text-slate-900 tabular-nums">
            {lists.filter((l) => l.enabled).length} / {lists.length}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {lastSyncedAt
              ? `${tx('Aggiornato:', 'Updated:')} ${new Date(lastSyncedAt).toLocaleString(locale, {
                  day: '2-digit',
                  month: '2-digit',
                  hour: '2-digit',
                  minute: '2-digit',
                })}`
              : tx('Pronte all’uso', 'Ready to use')}
          </div>
        </div>
      </div>

      {/* Global Status Banner */}
      {statusMessage && (
        <div
          className={`px-4 py-3 rounded-xl text-xs font-medium flex items-center justify-between gap-3 border ${
            statusMessage.type === 'ok'
              ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
              : 'bg-rose-50 text-rose-900 border-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {statusMessage.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
            )}
            <span>{statusMessage.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="text-[11px] underline opacity-75 hover:opacity-100 cursor-pointer shrink-0"
          >
            {tx('Chiudi', 'Close')}
          </button>
        </div>
      )}

      <DataSourcesPanel
        uploadingTakeout={uploadingTakeout}
        loadingTakeout={loadingTakeout}
        isSyncing={isSyncing}
        sharedUrlListsCount={sharedUrlListsCount}
        hasCustomTakeoutReplacement={hasCustomTakeoutReplacement}
        hasBundledStarredAsset={hasBundledStarredAsset}
        defaultListsTotal={defaultListsTotal}
        onTakeoutFilesSelected={(files) => void handleTakeoutFilesSelected(files)}
        onSyncAllLists={onSyncAllLists}
        onLoadTakeoutAsset={() => void handleLoadTakeoutAsset()}
      />

      <ListsManagerPanel
        lists={lists}
        pendingGeocodePlacesCount={pendingGeocodePlaces.length}
        pendingByListId={pendingByListId}
        hasCustomTakeoutReplacement={hasCustomTakeoutReplacement}
        defaultListsTotal={defaultListsTotal}
        restoringDefaults={restoringDefaults}
        isGeocoding={isGeocoding}
        geocodeProgress={geocodeProgress}
        canGeocode={Boolean(placesLib)}
        geocodeBatchLimit={GEOCODE_BATCH_LIMIT}
        addingList={addingList}
        onToggleListEnabled={onToggleListEnabled}
        onRemoveList={onRemoveList}
        onRestoreDefaultLists={handleConfirmRestoreDefaultLists}
        onResolvePendingCoordinates={handleResolvePendingCoordinates}
        onStopGeocoding={() => {
          cancelGeocodeRef.current = true;
        }}
        onAddSharedListSubmit={handleAddListSubmit}
      />

      <BackupRestoreSection
        onExportBackup={onExportBackup}
        onImportBackupFile={handleImportBackupFile}
      />

      {/* ===================================================================== */}
      {/* PLACE EXPLORER WITH PAGINATION                                        */}
      {/* ===================================================================== */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Layers className="w-4 h-4 text-blue-600" />
            <span>
              {tx('Esplora e gestisci i luoghi salvati', 'Browse and manage saved places')}
            </span>
          </h3>
          <span className="text-xs text-slate-500">
            {lang === 'en' ? (
              <>
                <strong>Must-see</strong> votes stay synced across Map and Itinerary
              </>
            ) : (
              <>
                I voti <strong>Must-see</strong> sono sincronizzati con Mappa e Itinerario
              </>
            )}
          </span>
        </div>

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setScope('area');
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                scope === 'area'
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {tx(`Area attiva (${areaPlaces.length})`, `Active area (${areaPlaces.length})`)}
            </button>
            <button
              type="button"
              onClick={() => {
                setScope('global');
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                scope === 'global'
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {tx(
                `Libreria mondiale (${allPlaces.length.toLocaleString(locale)})`,
                `Global library (${allPlaces.length.toLocaleString(locale)})`
              )}
            </button>

            {areaPlaces.length > 0 && (
              <button
                type="button"
                onClick={() => void handleEnrichActiveArea()}
                disabled={isEnrichingArea || !placesLib}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 bg-white hover:bg-amber-50 hover:border-amber-300 text-slate-700 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-55 transition-colors whitespace-nowrap"
                title={tx(
                  "Scarica da Google Places API (New) orari di apertura, valutazione, sito ufficiale, fascia prezzo e stato prenotazione per i 20 luoghi principali non ancora verificati dell'area attiva",
                  'Fetch opening hours, rating, official website, price level, and booking signals via Google Places API (New) for the top 20 unverified places in the active area'
                )}
              >
                {isEnrichingArea ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600 shrink-0" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                )}
                <span>
                  {enrichAreaProgress ||
                    tx(
                      'Arricchisci orari e dettagli (top 20)',
                      'Enrich hours & details (top 20)'
                    )}
                </span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder={tx('Cerca nome, città, nota...', 'Search name, city, note...')}
                className="h-9 pl-8 pr-3 text-xs bg-slate-50 border border-slate-200 rounded-lg w-52 focus:outline-none focus:bg-white focus:border-blue-500"
              />
            </div>

            <select
              value={selectedListId}
              onChange={(e) => {
                setSelectedListId(e.target.value);
                setPage(1);
              }}
              className="h-9 px-2.5 text-xs bg-white border border-slate-200 rounded-lg font-medium text-slate-700"
            >
              <option value="all">{tx('Tutte le liste', 'All lists')}</option>
              {lists.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </select>

            <select
              value={selectedRole}
              onChange={(e) => {
                setSelectedRole(e.target.value);
                setPage(1);
              }}
              className="h-9 px-2.5 text-xs bg-white border border-slate-200 rounded-lg font-medium text-slate-700"
            >
              <option value="all">{tx('Tutti i ruoli', 'All roles')}</option>
              <option value="attraction">{tx('Attrazioni', 'Attractions')}</option>
              <option value="food">{tx('Food & Vino', 'Food & Wine')}</option>
              <option value="lodging">{tx('Alloggi', 'Lodging')}</option>
              <option value="logistics">{tx('Logistica', 'Logistics')}</option>
              <option value="utility">Utility</option>
            </select>

            <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 px-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyMustSee}
                onChange={(e) => {
                  setOnlyMustSee(e.target.checked);
                  setPage(1);
                }}
                className="w-3.5 h-3.5 rounded border-slate-300 text-emerald-600"
              />
              <span>{tx('Solo Must-see', 'Must-see only')}</span>
            </label>

            <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 px-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyMultiList}
                onChange={(e) => {
                  setOnlyMultiList(e.target.checked);
                  setPage(1);
                }}
                className="w-3.5 h-3.5 rounded border-slate-300 text-blue-600"
              />
              <span>{tx('Solo 2+ liste', '2+ lists only')}</span>
            </label>
          </div>
        </div>

        <div className="flex items-center justify-between text-xs text-slate-500 border-t border-slate-100 pt-3">
          <span className="tabular-nums">
            {lang === 'en' ? (
              <>
                Found <strong className="text-slate-900">{filteredPlaces.length.toLocaleString(locale)}</strong> places
              </>
            ) : (
              <>
                Trovati <strong className="text-slate-900">{filteredPlaces.length.toLocaleString(locale)}</strong> luoghi
              </>
            )}
          </span>

          {totalPages > 1 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="p-1.5 rounded border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="font-mono text-xs tabular-nums">
                {tx(`Pagina ${safePage} / ${totalPages}`, `Page ${safePage} / ${totalPages}`)}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="p-1.5 rounded border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Grid of Places */}
        {pageItems.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500">
            {tx('Nessun luogo corrisponde ai filtri attuali.', 'No places match the current filters.')}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {pageItems.map((place) => {
              const primaryMember = members[0];
              const voteStatus = getPlaceVoteStatus(place, members);
              const isMustSee = voteStatus === 'must_see';
              const isSkip = voteStatus === 'skip';
              const isCurrentBase = isPlaceMatchingAnchor(place, globalBaseLocation);
              const existingFixed = findFixedStopByPlaceId(fixedStops, place.id);
              const fixedEnd = existingFixed ? getFixedStopEndTime(existingFixed) : null;
              return (
                <div
                  key={place.id}
                  className={`p-3.5 rounded-xl border bg-white flex flex-col justify-between gap-2.5 transition-colors ${
                    existingFixed
                      ? 'border-indigo-300 bg-indigo-50/15'
                      : isCurrentBase
                      ? 'border-slate-900 ring-1 ring-slate-900/15 bg-slate-50/40'
                      : isMustSee
                      ? 'border-emerald-300 bg-emerald-50/20'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="text-sm font-bold text-slate-900 leading-snug line-clamp-1">
                        {place.title}
                      </h4>
                      {place.rating && (
                        <span className="font-mono text-xs font-bold text-amber-600 shrink-0">
                          {place.rating.toFixed(1)}★
                        </span>
                      )}
                    </div>

                    {place.address && (
                      <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">
                        {place.address}
                      </p>
                    )}

                    <div className="mt-2 flex flex-wrap gap-1">
                      {isCurrentBase && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-900 text-white">
                          <Home className="w-2.5 h-2.5" />
                          <span>{tx('Base soggiorno', 'Stay base')}</span>
                        </span>
                      )}
                      {place.listNames.map((ln) => (
                        <span
                          key={ln}
                          className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700"
                        >
                          {ln}
                        </span>
                      ))}
                      <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-blue-50 text-blue-700">
                        {lang === 'en' ? localizeCategoryLabel(place.category, lang) : place.category}
                      </span>
                      {place.needsGeocoding && (
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                          {tx('Da localizzare', 'Needs GPS')}
                        </span>
                      )}
                    </div>

                    {existingFixed && fixedEnd && (
                      <div className="mt-2 rounded-lg bg-indigo-50 border border-indigo-200 px-2.5 py-1.5 text-[11px] text-indigo-950">
                        <div className="flex items-center gap-1.5 font-semibold">
                          <Lock className="w-3 h-3 text-indigo-600 shrink-0" />
                          <span>{tx('Già prenotata', 'Already booked')}</span>
                          <span className="text-indigo-300">·</span>
                          <span className="font-mono tabular-nums">
                            {existingFixed.dateIso} {existingFixed.startTime}–{fixedEnd}
                          </span>
                        </div>
                        {existingFixed.bookingNote && (
                          <div className="text-[10px] text-indigo-800 truncate mt-0.5">
                            {existingFixed.bookingNote}
                          </div>
                        )}
                      </div>
                    )}

                    {place.note && (
                      <p className="mt-1.5 text-[11px] text-slate-600 italic line-clamp-2">
                        “{place.note}”
                      </p>
                    )}
                  </div>

                  <div className="pt-2 border-t border-slate-100 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <select
                        value={place.role}
                        onChange={(e) => onChangePlaceRole(place.id, e.target.value as PlaceRole)}
                        className="text-[11px] font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded px-1.5 py-1 min-w-0 max-w-[140px]"
                        aria-label={tx('Ruolo luogo', 'Place role')}
                      >
                        {(Object.keys(ROLE_LABELS) as PlaceRole[]).map((r) => (
                          <option key={r} value={r}>
                            {localizeRoleLabel(r, lang)}
                          </option>
                        ))}
                      </select>

                      <div className="flex items-center gap-1 shrink-0">
                        {primaryMember && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                onVote(place.id, primaryMember.id, isMustSee ? 'neutral' : 'yes')
                              }
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-semibold cursor-pointer transition-colors ${
                                isMustSee
                                  ? 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700'
                                  : 'bg-white text-slate-500 border-slate-200 hover:text-emerald-700 hover:border-emerald-300'
                              }`}
                              title={
                                isMustSee
                                  ? tx('Rimuovi Must-see', 'Remove Must-see')
                                  : tx('Segna come Must-see', 'Mark as Must-see')
                              }
                            >
                              <Star className={`w-3 h-3 ${isMustSee ? 'fill-current' : ''}`} />
                              <span>Must-see</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onVote(place.id, primaryMember.id, isSkip ? 'neutral' : 'no')
                              }
                              className={`p-1.5 rounded border cursor-pointer ${
                                isSkip
                                  ? 'bg-rose-600 text-white border-rose-600'
                                  : 'bg-white text-slate-400 border-slate-200 hover:text-rose-600'
                              }`}
                              title={tx('Escludi dal viaggio', 'Skip from trip')}
                            >
                              <ThumbsDown className="w-3 h-3" />
                            </button>
                          </>
                        )}

                        {!place.needsGeocoding && (
                          <button
                            type="button"
                            onClick={() => onLocateOnMap(place)}
                            className="p-1.5 rounded border border-slate-200 text-slate-500 hover:text-blue-600 hover:border-blue-300 cursor-pointer"
                            title={tx('Mostra sulla mappa', 'Show on map')}
                          >
                            <MapPin className="w-3 h-3" />
                          </button>
                        )}

                        {place.googleMapsUrl && (
                          <a
                            href={place.googleMapsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1.5 rounded border border-slate-200 text-slate-500 hover:text-blue-600 hover:border-blue-300"
                            title={tx('Apri in Google Maps', 'Open in Google Maps')}
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                    </div>

                    {!place.needsGeocoding && (onOpenFixedStopModal || onSetPlaceAsGlobalBase) && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {onOpenFixedStopModal && (
                          <button
                            type="button"
                            onClick={() => onOpenFixedStopModal(place)}
                            className={`w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                              existingFixed
                                ? 'bg-indigo-600 text-white border-indigo-600 hover:bg-indigo-700'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-indigo-50 hover:border-indigo-300 hover:text-indigo-900'
                            }`}
                          >
                            <Lock className="w-3 h-3 shrink-0" />
                            <span>
                              {existingFixed
                                ? tx('Modifica prenotazione', 'Edit booking')
                                : tx('Prenota / Fissa', 'Book / Lock')}
                            </span>
                          </button>
                        )}
                        {onSetPlaceAsGlobalBase && (
                          <button
                            type="button"
                            onClick={() => onSetPlaceAsGlobalBase(place)}
                            className={`w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                              isCurrentBase
                                ? 'bg-slate-900 text-white border-slate-900 hover:bg-slate-800'
                                : 'bg-slate-50/70 text-slate-700 border-slate-200 hover:bg-cyan-50 hover:border-cyan-300 hover:text-cyan-900'
                            }`}
                            title={
                              isCurrentBase
                                ? tx(
                                    'Base del soggiorno globale attiva — clicca per aprire Itinerario',
                                    'Active global Stay Base — click to open Itinerary'
                                  )
                                : tx(
                                    'Imposta come Base del soggiorno globale in Itinerario (mantiene le eccezioni giornaliere)',
                                    'Set as global Stay Base in Itinerary (preserves per-day overrides)'
                                  )
                            }
                          >
                            <Home className="w-3 h-3 shrink-0" />
                            <span>
                              {isCurrentBase
                                ? tx('Base attiva', 'Active base')
                                : tx('Base soggiorno', 'Stay Base')}
                            </span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
