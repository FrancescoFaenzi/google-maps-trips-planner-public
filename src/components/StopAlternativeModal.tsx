import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Compass,
  Globe,
  X,
} from 'lucide-react';
import {
  DayItinerary,
  GroupMember,
  ItineraryStop,
  MapListSource,
  PlaceCategory,
  SavedPlace,
  TripConfig,
} from '../types/trip';
import { useAutocompleteSuggestions } from '../hooks/useAutocompleteSuggestions';
import { calculateDistanceMeters } from '../utils/tripOptimizer';
import {
  evaluatePlaceOpening,
  getWeekdayFromIso,
  timeStrToMinutes,
} from '../utils/openingHours';
import {
  PLACES_ENRICHMENT_FIELDS,
  extractGooglePlaceMetadata,
} from '../utils/placesEnrichment';
import {
  AlternativeCategoryFilter,
  findMatchingSavedPlace,
  getCategoryMeta,
  inferCategoryAndRoleFromGooglePlace,
  rankStopAlternatives,
} from '../utils/stopAlternatives';
import { createAsyncRequestGuard } from '../utils/asyncRequestGuard';
import {
  formatLocalizedDayLabel,
  localizeCategoryLabel,
  useLanguage,
} from '../i18n/LanguageContext';
import { ProposalsTab } from './planner/alternatives/ProposalsTab';
import { SavedSearchTab } from './planner/alternatives/SavedSearchTab';
import {
  GoogleMapsSearchTab,
  PendingMapsPlace,
} from './planner/alternatives/GoogleMapsSearchTab';

export interface StopAlternativeModalProps {
  isOpen: boolean;
  day: DayItinerary | null;
  stop: ItineraryStop | null;
  prevActiveStop: ItineraryStop | null;
  nextActiveStop: ItineraryStop | null;
  areaPlaces: SavedPlace[];
  allPlaces: SavedPlace[];
  lists: MapListSource[];
  itineraries: DayItinerary[];
  members: GroupMember[];
  config: TripConfig;
  onReplaceWithSavedPlace: (place: SavedPlace) => void;
  onSaveNewMapsPlaceAndReplace: (newPlace: SavedPlace) => void;
  onClose: () => void;
}

type ModalTab = 'proposals' | 'saved' | 'maps';

function suggestInitialListIds(lists: MapListSource[], category: PlaceCategory): string[] {
  if (lists.length === 0) return [];
  const enabledLists = lists.filter((l) => l.enabled);
  const pool = enabledLists.length > 0 ? enabledLists : lists;

  const exactCat = pool.find((l) => l.defaultCategory === category);
  if (exactCat) return [exactCat.id];

  const wantToGo = pool.find((l) => l.listType === 'want_to_go');
  if (wantToGo) return [wantToGo.id];

  const fav = pool.find((l) => l.listType === 'favorite');
  if (fav) return [fav.id];

  return [pool[0].id];
}

export const StopAlternativeModal: React.FC<StopAlternativeModalProps> = ({
  isOpen,
  day,
  stop,
  prevActiveStop,
  nextActiveStop,
  areaPlaces,
  allPlaces,
  lists,
  itineraries,
  members,
  config,
  onReplaceWithSavedPlace,
  onSaveNewMapsPlaceAndReplace,
  onClose,
}) => {
  const { lang, tx } = useLanguage();
  const [activeTab, setActiveTab] = useState<ModalTab>('proposals');
  const [proposalFilter, setProposalFilter] = useState<AlternativeCategoryFilter>('same_category');
  const [savedSearch, setSavedSearch] = useState<string>('');
  const [savedCategoryFilter, setSavedCategoryFilter] = useState<'all' | PlaceCategory>('all');
  const [showOtherDayPlaces, setShowOtherDayPlaces] = useState<boolean>(true);

  const [mapsQuery, setMapsQuery] = useState<string>('');
  const [isResolvingPlace, setIsResolvingPlace] = useState<boolean>(false);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [pendingMapsPlace, setPendingMapsPlace] = useState<PendingMapsPlace | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<PlaceCategory>('Sightseeing');
  const [selectedListIds, setSelectedListIds] = useState<string[]>([]);
  const [customNote, setCustomNote] = useState<string>('');
  const mapsLookupGuardRef = useRef(createAsyncRequestGuard());
  const isOpenRef = useRef<boolean>(isOpen);

  useEffect(() => {
    const guard = createAsyncRequestGuard();
    mapsLookupGuardRef.current = guard;
    return () => {
      guard.dispose();
    };
  }, []);

  useEffect(() => {
    isOpenRef.current = isOpen;
    mapsLookupGuardRef.current.invalidate();
    if (!isOpen) return;
    setActiveTab('proposals');
    setProposalFilter('same_category');
    setSavedSearch('');
    setSavedCategoryFilter('all');
    setShowOtherDayPlaces(true);
    setMapsQuery('');
    setResolveError(null);
    setIsResolvingPlace(false);
    setPendingMapsPlace(null);
    setCustomNote('');
  }, [isOpen, stop?.placeId, day?.dateIso]);

  const locationBias = useMemo(() => {
    if (config.destinationBounds) {
      return {
        north: Math.min(85, config.destinationBounds.north + 0.08),
        south: Math.max(-85, config.destinationBounds.south - 0.08),
        east: config.destinationBounds.east + 0.08,
        west: config.destinationBounds.west - 0.08,
      };
    }
    return {
      north: Math.min(85, config.destinationCenter.lat + 0.3),
      south: Math.max(-85, config.destinationCenter.lat - 0.3),
      east: config.destinationCenter.lng + 0.35,
      west: config.destinationCenter.lng - 0.35,
    };
  }, [config.destinationBounds, config.destinationCenter.lat, config.destinationCenter.lng]);

  const { suggestions, isLoading: isLoadingSuggestions, resetSession } = useAutocompleteSuggestions(
    isOpen && activeTab === 'maps' && !pendingMapsPlace ? mapsQuery : '',
    { locationBias }
  );

  // Automatic ranked proposals
  const rankedProposals = useMemo(() => {
    if (!isOpen || !day || !stop) return [];
    return rankStopAlternatives({
      day,
      stop,
      prevActiveStop,
      nextActiveStop,
      areaPlaces,
      itineraries,
      members,
      config,
      categoryFilter: proposalFilter,
      includeScheduledInOtherDays: false,
      limit: 25,
    });
  }, [
    isOpen,
    day,
    stop,
    prevActiveStop,
    nextActiveStop,
    areaPlaces,
    itineraries,
    members,
    config,
    proposalFilter,
  ]);

  const verifiedProposals = useMemo(
    () => rankedProposals.filter((item) => item.openingStatus === 'open'),
    [rankedProposals]
  );

  const hypothesisProposals = useMemo(
    () => rankedProposals.filter((item) => item.openingStatus !== 'open'),
    [rankedProposals]
  );

  // Manual browse list from Saved Places within the trip perimeter
  const manualSavedCandidates = useMemo(() => {
    if (!isOpen || !day || !stop) return [];
    const weekday = typeof day.weekday === 'number' ? day.weekday : getWeekdayFromIso(day.dateIso);
    const arrivalMins = timeStrToMinutes(stop.arrivalTime || day.startTime || '10:00');
    const q = savedSearch.trim().toLowerCase();

    const activeInThisDay = new Set<string>();
    const otherDayByPlaceId = new Map<string, number>();
    for (const d of itineraries) {
      for (const st of d.stops) {
        if (st.removedState || st.anchorKind) continue;
        if (d.dayNumber === day.dayNumber) {
          activeInThisDay.add(st.placeId);
        } else if (!otherDayByPlaceId.has(st.placeId)) {
          otherDayByPlaceId.set(st.placeId, d.dayNumber);
        }
      }
    }

    return areaPlaces
      .filter((p) => {
        if (p.needsGeocoding) return false;
        if (p.id === stop.placeId || activeInThisDay.has(p.id)) return false;
        if (p.businessStatus === 'CLOSED_PERMANENTLY') return false;
        if (p.role === 'utility' || p.role === 'logistics' || p.role === 'lodging') return false;
        if (savedCategoryFilter !== 'all' && p.category !== savedCategoryFilter) return false;
        if (!showOtherDayPlaces && otherDayByPlaceId.has(p.id)) return false;
        if (q) {
          const hay = `${p.title} ${p.address} ${p.note || ''} ${(p.listNames || []).join(' ')}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .map((p) => {
        const dist = calculateDistanceMeters(stop.place.lat, stop.place.lng, p.lat, p.lng);
        const openEval = evaluatePlaceOpening(
          p,
          weekday,
          arrivalMins,
          p.suggestedDurationMinutes || stop.durationMinutes || 60
        );
        return {
          place: p,
          distanceMeters: dist,
          openingStatus: openEval.status,
          openingSummary: openEval.summary,
          otherDayNumber: otherDayByPlaceId.get(p.id),
        };
      })
      .sort((a, b) => {
        // Put places not used in other days slightly ahead, then sort by distance
        const aUsed = a.otherDayNumber ? 1 : 0;
        const bUsed = b.otherDayNumber ? 1 : 0;
        if (aUsed !== bUsed) return aUsed - bUsed;
        return a.distanceMeters - b.distanceMeters;
      })
      .slice(0, 60);
  }, [
    isOpen,
    day,
    stop,
    areaPlaces,
    itineraries,
    savedSearch,
    savedCategoryFilter,
    showOtherDayPlaces,
  ]);

  if (!isOpen || !day || !stop) return null;

  const weekday = typeof day.weekday === 'number' ? day.weekday : getWeekdayFromIso(day.dateIso);
  const arrivalMins = timeStrToMinutes(stop.arrivalTime || day.startTime || '10:00');

  const handleSelectMapsSuggestion = async (
    suggestion: google.maps.places.AutocompleteSuggestion
  ) => {
    const prediction = suggestion.placePrediction;
    if (!prediction) return;

    const guard = mapsLookupGuardRef.current;
    const reqToken = guard.next();
    setIsResolvingPlace(true);
    setResolveError(null);
    try {
      const place = prediction.toPlace();
      await place.fetchFields({
        fields: [...PLACES_ENRICHMENT_FIELDS],
      });
      if (!guard.isCurrent(reqToken) || !isOpenRef.current) return;

      const meta = extractGooglePlaceMetadata(place);
      if (meta.lat === undefined || meta.lng === undefined) {
        throw new Error(
          tx('Coordinate non disponibili per questo luogo.', 'Coordinates are unavailable for this place.')
        );
      }

      const lat = meta.lat;
      const lng = meta.lng;
      const title =
        meta.displayName ||
        prediction.mainText?.text ||
        prediction.text?.text ||
        tx('Luogo selezionato', 'Selected place');
      const address =
        meta.formattedAddress ||
        prediction.secondaryText?.text ||
        `${lat.toFixed(5)}, ${lng.toFixed(5)}`;

      const existingMatch = findMatchingSavedPlace(allPlaces, meta.googlePlaceId, title, lat, lng);
      const inferred = inferCategoryAndRoleFromGooglePlace(
        meta.primaryPlaceType,
        meta.googlePlaceTypes,
        title
      );

      resetSession();
      setSelectedCategory(inferred.category);
      setSelectedListIds(suggestInitialListIds(lists, inferred.category));
      setCustomNote('');
      setPendingMapsPlace({
        googlePlaceId: meta.googlePlaceId,
        title,
        address,
        lat,
        lng,
        googleMapsUrl: meta.googleMapsUrl,
        websiteUrl: meta.websiteUrl,
        rating: meta.rating,
        userRatingsTotal: meta.userRatingsTotal,
        priceLevel: meta.priceLevel,
        servesVegetarianFood: meta.servesVegetarianFood,
        isReservable: meta.isReservable,
        businessStatus: meta.businessStatus,
        primaryPlaceType: meta.primaryPlaceType,
        googlePlaceTypes: meta.googlePlaceTypes,
        openingHoursText: meta.openingHoursText,
        openingPeriods: meta.openingPeriods ?? [],
        isOpen24Hours: meta.isOpen24Hours,
        existingMatch,
      });
    } catch (err) {
      if (!guard.isCurrent(reqToken) || !isOpenRef.current) return;
      setResolveError(
        err instanceof Error
          ? err.message
          : tx(
              'Impossibile recuperare i dettagli da Google Maps. Riprova.',
              'Could not fetch details from Google Maps. Please try again.'
            )
      );
    } finally {
      if (guard.isCurrent(reqToken) && isOpenRef.current) {
        setIsResolvingPlace(false);
      }
    }
  };

  const toggleListSelection = (listId: string) => {
    setSelectedListIds((prev) =>
      prev.includes(listId) ? prev.filter((id) => id !== listId) : [...prev, listId]
    );
  };

  const handleConfirmSaveAndReplace = () => {
    if (!pendingMapsPlace) return;

    if (pendingMapsPlace.existingMatch) {
      onReplaceWithSavedPlace(pendingMapsPlace.existingMatch);
      onClose();
      return;
    }

    const catMeta = getCategoryMeta(selectedCategory);
    const chosenLists = lists.filter((l) => selectedListIds.includes(l.id));
    const nowIso = new Date().toISOString();
    const idSeed = pendingMapsPlace.googlePlaceId
      ? `gmaps-${pendingMapsPlace.googlePlaceId}`
      : `gmaps-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    const newSavedPlace: SavedPlace = {
      id: idSeed,
      title: pendingMapsPlace.title,
      address: pendingMapsPlace.address,
      lat: pendingMapsPlace.lat,
      lng: pendingMapsPlace.lng,
      category: selectedCategory,
      role: catMeta.defaultRole,
      rating: pendingMapsPlace.rating,
      userRatingsTotal: pendingMapsPlace.userRatingsTotal,
      priceLevel: pendingMapsPlace.priceLevel,
      servesVegetarianFood: pendingMapsPlace.servesVegetarianFood,
      primaryPlaceType: pendingMapsPlace.primaryPlaceType,
      googlePlaceTypes: pendingMapsPlace.googlePlaceTypes,
      googleMapsUrl:
        pendingMapsPlace.googleMapsUrl ||
        `https://www.google.com/maps/search/?api=1&query=${pendingMapsPlace.lat},${pendingMapsPlace.lng}`,
      websiteUrl: pendingMapsPlace.websiteUrl,
      isReservable: pendingMapsPlace.isReservable,
      note: customNote.trim() || undefined,
      suggestedDurationMinutes: catMeta.defaultDurationMinutes,
      votes: {},
      isCustomAdded: true,
      listType: chosenLists[0]?.listType || 'custom',
      customIcon: catMeta.defaultIcon,
      listIds: chosenLists.map((l) => l.id),
      listNames: chosenLists.map((l) => l.label),
      savedAt: nowIso,
      googlePlaceId: pendingMapsPlace.googlePlaceId,
      openingHoursText: pendingMapsPlace.openingHoursText,
      openingPeriods: pendingMapsPlace.openingPeriods,
      isOpen24Hours: pendingMapsPlace.isOpen24Hours,
      businessStatus: pendingMapsPlace.businessStatus,
      isEnriched: true,
      enrichedAt: nowIso,
    };

    onSaveNewMapsPlaceAndReplace(newSavedPlace);
    onClose();
  };

  const pendingDistanceFromCurrent = pendingMapsPlace
    ? calculateDistanceMeters(
        stop.place.lat,
        stop.place.lng,
        pendingMapsPlace.lat,
        pendingMapsPlace.lng
      )
    : 0;

  const pendingDistanceFromCenter = pendingMapsPlace
    ? calculateDistanceMeters(
        config.destinationCenter.lat,
        config.destinationCenter.lng,
        pendingMapsPlace.lat,
        pendingMapsPlace.lng
      )
    : 0;

  const pendingOpeningEval = pendingMapsPlace
    ? evaluatePlaceOpening(
        {
          id: 'preview',
          title: pendingMapsPlace.title,
          address: pendingMapsPlace.address,
          lat: pendingMapsPlace.lat,
          lng: pendingMapsPlace.lng,
          category: selectedCategory,
          role: getCategoryMeta(selectedCategory).defaultRole,
          votes: {},
          listIds: [],
          listNames: [],
          openingPeriods: pendingMapsPlace.openingPeriods,
          isOpen24Hours: pendingMapsPlace.isOpen24Hours,
          businessStatus: pendingMapsPlace.businessStatus,
          isEnriched: true,
        },
        weekday,
        arrivalMins,
        getCategoryMeta(selectedCategory).defaultDurationMinutes
      )
    : null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden flex flex-col max-h-[88vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500 flex-wrap">
              <span className="font-semibold text-slate-800">
                {tx('Giorno', 'Day')} {day.dayNumber} ({formatLocalizedDayLabel(day.dateIso, lang, day.date)})
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-slate-700">
                {stop.arrivalTime} – {stop.departureTime}
              </span>
              <span aria-hidden="true">·</span>
              <span>{localizeCategoryLabel(stop.place.category, lang)}</span>
            </div>
            <h3 className="text-base font-bold text-slate-900 truncate mt-0.5">
              {tx(`Sostituisci «${stop.place.title}»`, `Replace "${stop.place.title}"`)}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {tx(
                'Sostituisce nello stesso slot e ricalcola orari e spostamenti · reversibile in 1 clic.',
                'Replaces in the same slot and recalculates times & transit · 1-click undo.'
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
            aria-label={tx('Chiudi', 'Close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 3-Tab Navigation Bar */}
        <div className="px-5 pt-2.5 border-b border-slate-200 flex items-center gap-1 bg-slate-50/70 overflow-x-auto">
          <button
            type="button"
            onClick={() => {
              setActiveTab('proposals');
              setPendingMapsPlace(null);
            }}
            className={`px-3 py-2 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'proposals'
                ? 'border-blue-600 text-blue-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            <span>{tx('Proposte alternative', 'Alternative proposals')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('saved');
              setPendingMapsPlace(null);
            }}
            className={`px-3 py-2 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'saved'
                ? 'border-blue-600 text-blue-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Bookmark className="w-3.5 h-3.5" />
            <span>
              {tx('Luoghi salvati', 'Saved places')} ({areaPlaces.length})
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('maps')}
            className={`px-3 py-2 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'maps'
                ? 'border-blue-600 text-blue-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{tx('Cerca su Google Maps', 'Search Google Maps')}</span>
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1">
          {activeTab === 'proposals' && (
            <ProposalsTab
              stop={stop}
              proposalFilter={proposalFilter}
              setProposalFilter={setProposalFilter}
              rankedProposals={rankedProposals}
              verifiedProposals={verifiedProposals}
              hypothesisProposals={hypothesisProposals}
              onSwitchToMaps={() => setActiveTab('maps')}
              onReplaceWithSavedPlace={onReplaceWithSavedPlace}
              onClose={onClose}
            />
          )}

          {activeTab === 'saved' && (
            <SavedSearchTab
              savedSearch={savedSearch}
              setSavedSearch={setSavedSearch}
              savedCategoryFilter={savedCategoryFilter}
              setSavedCategoryFilter={setSavedCategoryFilter}
              showOtherDayPlaces={showOtherDayPlaces}
              setShowOtherDayPlaces={setShowOtherDayPlaces}
              manualSavedCandidates={manualSavedCandidates}
              onSwitchToMapsWithQuery={(query) => {
                setMapsQuery(query);
                setActiveTab('maps');
              }}
              onReplaceWithSavedPlace={onReplaceWithSavedPlace}
              onClose={onClose}
            />
          )}

          {activeTab === 'maps' && (
            <GoogleMapsSearchTab
              config={config}
              stop={stop}
              lists={lists}
              mapsQuery={mapsQuery}
              setMapsQuery={setMapsQuery}
              suggestions={suggestions}
              isLoadingSuggestions={isLoadingSuggestions}
              isResolvingPlace={isResolvingPlace}
              resolveError={resolveError}
              pendingMapsPlace={pendingMapsPlace}
              setPendingMapsPlace={setPendingMapsPlace}
              pendingDistanceFromCurrent={pendingDistanceFromCurrent}
              pendingDistanceFromCenter={pendingDistanceFromCenter}
              pendingOpeningEval={pendingOpeningEval}
              selectedCategory={selectedCategory}
              setSelectedCategory={setSelectedCategory}
              selectedListIds={selectedListIds}
              onToggleListSelection={toggleListSelection}
              customNote={customNote}
              setCustomNote={setCustomNote}
              onSelectMapsSuggestion={(sug) => void handleSelectMapsSuggestion(sug)}
              onConfirmSaveAndReplace={handleConfirmSaveAndReplace}
            />
          )}
        </div>
      </div>
    </div>
  );
};
