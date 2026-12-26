import React from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRightLeft,
  Bookmark,
  Check,
  Clock,
  ExternalLink,
  Loader2,
  MapPin,
  Search,
  Star,
  XCircle,
} from 'lucide-react';
import {
  ItineraryStop,
  MapListSource,
  OpeningPeriod,
  PlaceCategory,
  SavedPlace,
  TripConfig,
} from '../../../types/trip';
import { formatDistance } from '../../../utils/tripOptimizer';
import { PLACE_CATEGORY_OPTIONS, getCategoryMeta } from '../../../utils/stopAlternatives';
import {
  localizeCategoryLabel,
  localizeOpeningSummary,
  useLanguage,
} from '../../../i18n/LanguageContext';

export interface PendingMapsPlace {
  googlePlaceId?: string;
  title: string;
  address: string;
  lat: number;
  lng: number;
  googleMapsUrl?: string;
  websiteUrl?: string;
  rating?: number;
  userRatingsTotal?: number;
  priceLevel?: number;
  servesVegetarianFood?: boolean;
  isReservable?: boolean;
  businessStatus?: string;
  primaryPlaceType?: string;
  googlePlaceTypes?: string[];
  openingHoursText?: string[];
  openingPeriods?: OpeningPeriod[];
  isOpen24Hours?: boolean;
  existingMatch: SavedPlace | null;
}

interface PendingOpeningEval {
  status: 'open' | 'closed' | 'unknown';
  summary?: string;
}

interface GoogleMapsSearchTabProps {
  config: TripConfig;
  stop: ItineraryStop;
  lists: MapListSource[];
  mapsQuery: string;
  setMapsQuery: (val: string) => void;
  suggestions: google.maps.places.AutocompleteSuggestion[];
  isLoadingSuggestions: boolean;
  isResolvingPlace: boolean;
  resolveError: string | null;
  pendingMapsPlace: PendingMapsPlace | null;
  setPendingMapsPlace: (place: PendingMapsPlace | null) => void;
  pendingDistanceFromCurrent: number;
  pendingDistanceFromCenter: number;
  pendingOpeningEval: PendingOpeningEval | null;
  selectedCategory: PlaceCategory;
  setSelectedCategory: (cat: PlaceCategory) => void;
  selectedListIds: string[];
  onToggleListSelection: (listId: string) => void;
  customNote: string;
  setCustomNote: (val: string) => void;
  onSelectMapsSuggestion: (suggestion: google.maps.places.AutocompleteSuggestion) => void;
  onConfirmSaveAndReplace: () => void;
}

export const GoogleMapsSearchTab: React.FC<GoogleMapsSearchTabProps> = ({
  config,
  stop,
  lists,
  mapsQuery,
  setMapsQuery,
  suggestions,
  isLoadingSuggestions,
  isResolvingPlace,
  resolveError,
  pendingMapsPlace,
  setPendingMapsPlace,
  pendingDistanceFromCurrent,
  pendingDistanceFromCenter,
  pendingOpeningEval,
  selectedCategory,
  setSelectedCategory,
  selectedListIds,
  onToggleListSelection,
  customNote,
  setCustomNote,
  onSelectMapsSuggestion,
  onConfirmSaveAndReplace,
}) => {
  const { lang, tx } = useLanguage();

  if (!pendingMapsPlace) {
    return (
      <div>
        <label className="block text-xs font-semibold text-slate-700 mb-1.5">
          {tx(
            `Cerca un nuovo luogo su Google Maps vicino a ${config.destination}`,
            `Search for a new place on Google Maps near ${config.destination}`
          )}
        </label>
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            autoFocus
            value={mapsQuery}
            onChange={(e) => setMapsQuery(e.target.value)}
            placeholder={tx(
              `Es. Museo, ristorante, caffè o piazza a ${config.destination}...`,
              `e.g. Museum, restaurant, cafe or square in ${config.destination}...`
            )}
            className="w-full pl-9 pr-9 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
          />
          {(isLoadingSuggestions || isResolvingPlace) && (
            <Loader2 className="w-4 h-4 text-blue-600 animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
          )}
        </div>

        <p className="text-[11px] text-slate-500 mt-1.5">
          {tx(
            'Il luogo scelto verrà salvato nei tuoi Luoghi Salvati dopo aver scelto categoria e lista, e sostituirà subito questa tappa.',
            'The chosen place will be saved to your Saved Places after picking a category and list, and will immediately replace this stop.'
          )}
        </p>

        {resolveError && (
          <div className="mt-3 px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800">
            {resolveError}
          </div>
        )}

        <div className="mt-3 space-y-1.5">
          {mapsQuery.trim().length < 2 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              {tx(
                'Digita almeno 2 caratteri per cercare su Google Maps (Places API New).',
                'Type at least 2 characters to search Google Maps (Places API New).'
              )}
            </p>
          ) : suggestions.length === 0 && !isLoadingSuggestions ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              {tx(
                `Nessun risultato trovato per «${mapsQuery}». Prova ad aggiungere il nome della città.`,
                `No results found for "${mapsQuery}". Try adding the city name.`
              )}
            </p>
          ) : (
            suggestions.map((sug, idx) => {
              const pred = sug.placePrediction;
              if (!pred) return null;
              const primary = pred.mainText?.text || pred.text?.text || '';
              const secondary = pred.secondaryText?.text || '';
              return (
                <button
                  key={pred.placeId || idx}
                  type="button"
                  disabled={isResolvingPlace}
                  onClick={() => onSelectMapsSuggestion(sug)}
                  className="w-full text-left px-3.5 py-2.5 rounded-xl border border-slate-200 hover:border-blue-400 hover:bg-blue-50/40 transition-colors flex items-start gap-2.5 cursor-pointer disabled:opacity-50"
                >
                  <MapPin className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 truncate">{primary}</div>
                    {secondary && (
                      <div className="text-xs text-slate-500 truncate mt-0.5">{secondary}</div>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={() => setPendingMapsPlace(null)}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        <span>{tx('Torna alla ricerca Google Maps', 'Back to Google Maps search')}</span>
      </button>

      {/* Selected Google Maps Place Summary */}
      <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h4 className="text-base font-bold text-slate-900">{pendingMapsPlace.title}</h4>
            <p className="text-xs text-slate-600 mt-0.5">{pendingMapsPlace.address}</p>
            <div className="flex items-center gap-2 text-xs text-slate-500 flex-wrap mt-2">
              <span className="font-mono tabular-nums font-semibold text-slate-700">
                {tx(
                  `a ${formatDistance(pendingDistanceFromCurrent)} dalla tappa attuale`,
                  `${formatDistance(pendingDistanceFromCurrent)} from current stop`
                )}
              </span>
              {pendingMapsPlace.rating && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-0.5 font-mono font-semibold text-amber-700 tabular-nums">
                    <Star className="w-3 h-3 fill-amber-400 text-amber-500" />
                    {pendingMapsPlace.rating.toFixed(1)}
                    {pendingMapsPlace.userRatingsTotal
                      ? ` (${pendingMapsPlace.userRatingsTotal})`
                      : ''}
                  </span>
                </>
              )}
              {pendingOpeningEval && (
                <>
                  <span aria-hidden="true">·</span>
                  {pendingOpeningEval.status === 'open' ? (
                    <span className="text-emerald-700 font-semibold">
                      {pendingOpeningEval.summary
                        ? localizeOpeningSummary(pendingOpeningEval.summary, lang)
                        : tx('Aperto nello slot', 'Open during this slot')}
                    </span>
                  ) : pendingOpeningEval.status === 'closed' ? (
                    <span className="text-rose-700 font-semibold">
                      {pendingOpeningEval.summary
                        ? localizeOpeningSummary(pendingOpeningEval.summary, lang)
                        : tx('Chiuso in questo orario', 'Closed at this time')}
                    </span>
                  ) : (
                    <span className="text-amber-700">
                      {pendingOpeningEval.summary
                        ? localizeOpeningSummary(pendingOpeningEval.summary, lang)
                        : tx('Orari non disponibili', 'Hours unavailable')}
                    </span>
                  )}
                </>
              )}
            </div>
          </div>
          {pendingMapsPlace.googleMapsUrl && (
            <a
              href={pendingMapsPlace.googleMapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="p-1.5 text-slate-400 hover:text-blue-600 shrink-0"
              title={tx('Apri su Google Maps', 'Open in Google Maps')}
            >
              <ExternalLink className="w-4 h-4" />
            </a>
          )}
        </div>

        {pendingDistanceFromCenter > 35000 && (
          <div className="mt-2.5 flex items-center gap-1.5 text-xs font-medium text-amber-800">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span>
              {tx(
                `Nota: questo luogo dista ${formatDistance(pendingDistanceFromCenter)} dal centro dell'area di viaggio.`,
                `Note: this place is ${formatDistance(pendingDistanceFromCenter)} from the center of the trip area.`
              )}
            </span>
          </div>
        )}
        {pendingOpeningEval?.status === 'closed' && (
          <div className="mt-2.5 p-2.5 rounded-lg bg-rose-50 border border-rose-200 flex items-start gap-2 text-xs font-semibold text-rose-800">
            <XCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span>
              {tx(
                `Questo luogo risulta chiuso nello slot ${stop.arrivalTime}–${stop.departureTime} (${pendingOpeningEval.summary}). Per garantire zero tappe fuori orario non può sostituire questa fascia.`,
                `This place is closed during ${stop.arrivalTime}–${stop.departureTime} (${localizeOpeningSummary(pendingOpeningEval.summary, lang)}). To guarantee zero out-of-hours stops, it cannot replace this slot.`
              )}
            </span>
          </div>
        )}
      </div>

      {pendingMapsPlace.existingMatch ? (
        <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200 space-y-3">
          <div className="text-xs text-blue-950">
            <p className="font-bold">
              {tx(
                'Questo luogo è già presente nei tuoi Luoghi Salvati',
                'This place is already in your Saved Places'
              )}
            </p>
            <p className="text-blue-800 mt-0.5">
              {tx('Salvato come', 'Saved as')} «{pendingMapsPlace.existingMatch.title}» ·{' '}
              {localizeCategoryLabel(pendingMapsPlace.existingMatch.category, lang)}
              {pendingMapsPlace.existingMatch.listNames.length > 0
                ? ` · ${tx('Liste', 'Lists')}: ${pendingMapsPlace.existingMatch.listNames.join(', ')}`
                : ''}
            </p>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setPendingMapsPlace(null)}
              className="px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              {tx('Scegli un altro', 'Choose another')}
            </button>
            <button
              type="button"
              disabled={pendingOpeningEval?.status === 'closed'}
              onClick={onConfirmSaveAndReplace}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-45 disabled:cursor-not-allowed rounded-lg cursor-pointer"
            >
              <ArrowRightLeft className="w-3.5 h-3.5" />
              <span>
                {tx('Usa luogo salvato e sostituisci tappa', 'Use saved place & replace stop')}
              </span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* 1. Category Selector */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-bold text-slate-800">
                {tx(
                  '1. Scegli la categoria per Saved Places',
                  '1. Choose category for Saved Places'
                )}
              </label>
              <span className="text-[11px] text-slate-500 inline-flex items-center gap-1">
                <Clock className="w-3 h-3" />
                <span>
                  {tx('Sosta stimata:', 'Estimated visit:')}{' '}
                  <strong className="font-mono tabular-nums text-slate-800">
                    {getCategoryMeta(selectedCategory).defaultDurationMinutes} min
                  </strong>
                </span>
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {PLACE_CATEGORY_OPTIONS.map((opt) => {
                const active = selectedCategory === opt.category;
                return (
                  <button
                    key={opt.category}
                    type="button"
                    onClick={() => setSelectedCategory(opt.category)}
                    className={`px-3 py-2 rounded-lg border text-left text-xs font-semibold transition-colors cursor-pointer flex items-center justify-between gap-1.5 ${
                      active
                        ? 'bg-blue-50 border-blue-500 text-blue-900'
                        : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <span className="truncate">
                      {lang === 'en' ? localizeCategoryLabel(opt.category, lang) : opt.shortLabel}
                    </span>
                    {active && <Check className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Existing Lists Multi-Select */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-bold text-slate-800">
                {tx(
                  '2. Assegna a una o più liste esistenti',
                  '2. Assign to one or more existing lists'
                )}
              </label>
              <span className="text-[11px] text-slate-500">
                {selectedListIds.length === 0
                  ? tx('Solo in Luoghi Salvati', 'Saved Places only')
                  : tx(
                      `${selectedListIds.length} ${selectedListIds.length === 1 ? 'lista selezionata' : 'liste selezionate'}`,
                      `${selectedListIds.length} ${selectedListIds.length === 1 ? 'list selected' : 'lists selected'}`
                    )}
              </span>
            </div>

            {lists.length === 0 ? (
              <p className="text-xs text-slate-500">
                {tx(
                  'Nessuna lista presente: verrà salvato direttamente nei tuoi Luoghi Salvati.',
                  'No lists available: it will be saved directly to your Saved Places.'
                )}
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto pr-1">
                {lists.map((list) => {
                  const checked = selectedListIds.includes(list.id);
                  return (
                    <label
                      key={list.id}
                      className={`flex items-center justify-between px-3 py-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                        checked
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => onToggleListSelection(list.id)}
                          className="w-3.5 h-3.5 rounded border-slate-300 text-blue-600 cursor-pointer shrink-0"
                        />
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: list.color }}
                        />
                        <span className="font-semibold truncate">{list.label}</span>
                      </div>
                      <span
                        className={`font-mono text-[11px] tabular-nums ml-2 shrink-0 ${
                          checked ? 'text-slate-300' : 'text-slate-400'
                        }`}
                      >
                        {list.itemCount}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {/* Optional Note */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {tx('Nota personale (opzionale)', 'Personal note (optional)')}
            </label>
            <input
              type="text"
              value={customNote}
              onChange={(e) => setCustomNote(e.target.value)}
              placeholder={tx(
                'Es. Consigliato per il tramonto, prenotare...',
                'e.g. Great at sunset, book ahead...'
              )}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-blue-500"
            />
          </div>

          {/* Confirm Footer */}
          <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setPendingMapsPlace(null)}
              className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              {tx('Annulla', 'Cancel')}
            </button>
            <button
              type="button"
              disabled={pendingOpeningEval?.status === 'closed'}
              onClick={onConfirmSaveAndReplace}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-45 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer"
            >
              <Bookmark className="w-3.5 h-3.5" />
              <span>
                {tx(
                  'Salva nei Salvati e sostituisci tappa',
                  'Save to Saved Places & replace stop'
                )}
              </span>
            </button>
          </div>
        </>
      )}
    </div>
  );
};
