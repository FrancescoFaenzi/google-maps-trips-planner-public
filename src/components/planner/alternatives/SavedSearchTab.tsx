import React from 'react';
import { ArrowRightLeft, Globe, Search, XCircle } from 'lucide-react';
import { PlaceCategory, SavedPlace } from '../../../types/trip';
import { formatDistance } from '../../../utils/tripOptimizer';
import { PLACE_CATEGORY_OPTIONS } from '../../../utils/stopAlternatives';
import {
  localizeCategoryLabel,
  localizeOpeningSummary,
  useLanguage,
} from '../../../i18n/LanguageContext';

export interface ManualSavedCandidate {
  place: SavedPlace;
  distanceMeters: number;
  openingStatus: 'open' | 'closed' | 'unknown';
  openingSummary?: string;
  otherDayNumber?: number;
}

interface SavedSearchTabProps {
  savedSearch: string;
  setSavedSearch: (val: string) => void;
  savedCategoryFilter: 'all' | PlaceCategory;
  setSavedCategoryFilter: (val: 'all' | PlaceCategory) => void;
  showOtherDayPlaces: boolean;
  setShowOtherDayPlaces: (val: boolean) => void;
  manualSavedCandidates: ManualSavedCandidate[];
  onSwitchToMapsWithQuery: (query: string) => void;
  onReplaceWithSavedPlace: (place: SavedPlace) => void;
  onClose: () => void;
}

export const SavedSearchTab: React.FC<SavedSearchTabProps> = ({
  savedSearch,
  setSavedSearch,
  savedCategoryFilter,
  setSavedCategoryFilter,
  showOtherDayPlaces,
  setShowOtherDayPlaces,
  manualSavedCandidates,
  onSwitchToMapsWithQuery,
  onReplaceWithSavedPlace,
  onClose,
}) => {
  const { lang, tx } = useLanguage();

  return (
    <div>
      <div className="flex flex-col sm:flex-row gap-2 mb-3">
        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            autoFocus
            value={savedSearch}
            onChange={(e) => setSavedSearch(e.target.value)}
            placeholder={tx(
              'Cerca nei luoghi salvati del perimetro...',
              'Search saved places in this area...'
            )}
            className="w-full pl-8 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-blue-500"
          />
        </div>
        <select
          value={savedCategoryFilter}
          onChange={(e) => setSavedCategoryFilter(e.target.value as 'all' | PlaceCategory)}
          className="text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg px-2.5 py-2 cursor-pointer focus:outline-none focus:border-blue-500"
        >
          <option value="all">{tx('Tutte le categorie', 'All categories')}</option>
          {PLACE_CATEGORY_OPTIONS.map((opt) => (
            <option key={opt.category} value={opt.category}>
              {localizeCategoryLabel(opt.category, lang)}
            </option>
          ))}
        </select>
      </div>

      <div className="flex items-center justify-between gap-2 mb-3 text-xs text-slate-600">
        <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={showOtherDayPlaces}
            onChange={(e) => setShowOtherDayPlaces(e.target.checked)}
            className="w-3.5 h-3.5 rounded border-slate-300 text-blue-600 cursor-pointer"
          />
          <span>
            {tx(
              'Mostra anche luoghi già presenti in altri giorni',
              'Also show places already scheduled on other days'
            )}
          </span>
        </label>
        <span className="font-mono text-[11px] text-slate-400 tabular-nums">
          {manualSavedCandidates.length} {tx('risultati', 'results')}
        </span>
      </div>

      {manualSavedCandidates.length === 0 ? (
        <div className="py-10 text-center space-y-2.5">
          <p className="text-sm font-semibold text-slate-700">
            {tx(
              'Nessun luogo salvato trovato con questi criteri',
              'No saved places found matching these criteria'
            )}
          </p>
          <p className="text-xs text-slate-500">
            {tx(
              'Se ti sei dimenticato di salvare un posto, puoi cercarlo direttamente su Google Maps e salvarlo subito.',
              'If you forgot to save a place, you can search it directly on Google Maps and save it right away.'
            )}
          </p>
          <button
            type="button"
            onClick={() => onSwitchToMapsWithQuery(savedSearch)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer transition-colors"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>
              {tx(
                `Cerca «${savedSearch || 'un posto'}» su Google Maps`,
                `Search "${savedSearch || 'a place'}" on Google Maps`
              )}
            </span>
          </button>
        </div>
      ) : (
        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
          {manualSavedCandidates.map((item) => (
            <div
              key={item.place.id}
              className="px-4 py-3 bg-white hover:bg-slate-50/80 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="text-sm font-bold text-slate-900 truncate">{item.place.title}</h4>
                  {item.otherDayNumber && (
                    <span className="text-[11px] font-semibold text-amber-700">
                      ·{' '}
                      {tx(
                        `Già nel Giorno ${item.otherDayNumber}`,
                        `Already on Day ${item.otherDayNumber}`
                      )}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 text-xs text-slate-500 flex-wrap mt-0.5">
                  <span>{localizeCategoryLabel(item.place.category, lang)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-slate-700">
                    {formatDistance(item.distanceMeters)}
                  </span>
                  <span aria-hidden="true">·</span>
                  {item.openingStatus === 'open' ? (
                    <span className="text-emerald-700 font-medium">
                      {item.openingSummary
                        ? localizeOpeningSummary(item.openingSummary, lang)
                        : tx('Aperto', 'Open')}
                    </span>
                  ) : item.openingStatus === 'closed' ? (
                    <span className="inline-flex items-center gap-1 text-rose-700 font-medium">
                      <XCircle className="w-3 h-3 shrink-0" />
                      <span>
                        {item.openingSummary
                          ? localizeOpeningSummary(item.openingSummary, lang)
                          : tx('Chiuso in questo orario', 'Closed at this time')}
                      </span>
                    </span>
                  ) : (
                    <span className="text-amber-700">
                      {item.openingSummary
                        ? localizeOpeningSummary(item.openingSummary, lang)
                        : tx('Orari non verificati', 'Hours not verified')}
                    </span>
                  )}
                </div>
                {item.place.address && (
                  <p className="text-[11px] text-slate-400 truncate mt-0.5">{item.place.address}</p>
                )}
              </div>

              {item.openingStatus === 'closed' ? (
                <span
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg shrink-0 self-end sm:self-center whitespace-nowrap"
                  title={tx(
                    'Chiuso in questo orario: non inseribile',
                    'Closed at this time: cannot be scheduled'
                  )}
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>{tx('Chiuso', 'Closed')}</span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    onReplaceWithSavedPlace(item.place);
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-slate-900 hover:bg-blue-600 rounded-lg transition-colors cursor-pointer shrink-0 self-end sm:self-center whitespace-nowrap"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  <span>
                    {item.openingStatus === 'unknown'
                      ? tx('Scegli ipotesi', 'Choose option')
                      : tx('Sostituisci', 'Replace')}
                  </span>
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
