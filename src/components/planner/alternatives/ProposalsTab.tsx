import React from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Compass,
  ExternalLink,
  Star,
} from 'lucide-react';
import { ItineraryStop, SavedPlace } from '../../../types/trip';
import { formatDistance } from '../../../utils/tripOptimizer';
import {
  AlternativeCategoryFilter,
  PLACE_CATEGORY_OPTIONS,
  getCategoryItalianLabel,
  rankStopAlternatives,
} from '../../../utils/stopAlternatives';
import {
  localizeCategoryLabel,
  localizeOpeningSummary,
  useLanguage,
} from '../../../i18n/LanguageContext';

export type RankedStopAlternative = ReturnType<typeof rankStopAlternatives>[number];

interface ProposalsTabProps {
  stop: ItineraryStop;
  proposalFilter: AlternativeCategoryFilter;
  setProposalFilter: (filter: AlternativeCategoryFilter) => void;
  rankedProposals: RankedStopAlternative[];
  verifiedProposals: RankedStopAlternative[];
  hypothesisProposals: RankedStopAlternative[];
  onSwitchToMaps: () => void;
  onReplaceWithSavedPlace: (place: SavedPlace) => void;
  onClose: () => void;
}

export const ProposalsTab: React.FC<ProposalsTabProps> = ({
  stop,
  proposalFilter,
  setProposalFilter,
  rankedProposals,
  verifiedProposals,
  hypothesisProposals,
  onSwitchToMaps,
  onReplaceWithSavedPlace,
  onClose,
}) => {
  const { lang, tx } = useLanguage();

  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3.5 mb-3.5 border-b border-slate-100">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setProposalFilter('same_category')}
            className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              proposalFilter === 'same_category'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tx('Stessa categoria', 'Same category')}
          </button>
          <button
            type="button"
            onClick={() => setProposalFilter('all')}
            className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              proposalFilter === 'all'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tx('Tutte le categorie', 'All categories')}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <label className="text-[11px] font-medium text-slate-500 whitespace-nowrap">
            {tx('Categoria:', 'Category:')}
          </label>
          <select
            value={proposalFilter}
            onChange={(e) => setProposalFilter(e.target.value as AlternativeCategoryFilter)}
            className="text-xs font-semibold text-slate-800 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 cursor-pointer focus:outline-none focus:border-blue-500"
          >
            <option value="same_category">
              {tx('Stessa', 'Same')} ({localizeCategoryLabel(stop.place.category, lang)})
            </option>
            <option value="all">{tx('Tutte le categorie', 'All categories')}</option>
            {PLACE_CATEGORY_OPTIONS.map((opt) => (
              <option key={opt.category} value={opt.category}>
                {localizeCategoryLabel(opt.category, lang)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {rankedProposals.length === 0 ? (
        <div className="py-10 text-center space-y-3">
          <Compass className="w-8 h-8 text-slate-300 mx-auto" />
          <div className="max-w-sm mx-auto">
            <p className="text-sm font-semibold text-slate-800">
              {tx(
                'Nessuna alternativa disponibile con questo filtro',
                'No alternatives available for this filter'
              )}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {proposalFilter === 'same_category'
                ? tx(
                    `Non ci sono altri luoghi salvati aperti nella categoria «${getCategoryItalianLabel(stop.place.category)}» non ancora usati nel perimetro.`,
                    `There are no other open saved places in "${localizeCategoryLabel(stop.place.category, lang)}" not yet used in this area.`
                  )
                : tx(
                    'Tutti i luoghi salvati compatibili nel perimetro sono già inseriti nell’itinerario.',
                    'All compatible saved places in this area are already scheduled in your itinerary.'
                  )}
            </p>
          </div>
          <div className="flex items-center justify-center gap-2 flex-wrap pt-1">
            {proposalFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setProposalFilter('all')}
                className="px-3 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer transition-colors"
              >
                {tx('Mostra tutte le categorie', 'Show all categories')}
              </button>
            )}
            <button
              type="button"
              onClick={onSwitchToMaps}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer transition-colors"
            >
              {tx('Cerca su Google Maps', 'Search Google Maps')}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Verified Open Alternatives */}
          {verifiedProposals.length > 0 && (
            <div>
              {hypothesisProposals.length > 0 && (
                <div className="flex items-center justify-between mb-1.5 px-0.5">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                    {tx(
                      `Aperti con orari verificati (${verifiedProposals.length})`,
                      `Open with verified hours (${verifiedProposals.length})`
                    )}
                  </span>
                </div>
              )}
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {verifiedProposals.map((item) => (
                  <div
                    key={item.place.id}
                    className="px-4 py-3 bg-white hover:bg-slate-50/80 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="text-sm font-bold text-slate-900 truncate">
                          {item.place.title}
                        </h4>
                        {item.place.rating && (
                          <span className="inline-flex items-center gap-0.5 text-xs font-mono font-semibold text-amber-700 tabular-nums shrink-0">
                            <Star className="w-3 h-3 fill-amber-400 text-amber-500" />
                            {item.place.rating.toFixed(1)}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 text-xs text-slate-500 flex-wrap mt-0.5">
                        <span className="font-medium text-slate-700">
                          {localizeCategoryLabel(item.place.category, lang)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-slate-700">
                          {formatDistance(item.distanceFromCurrentMeters)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                          <CheckCircle2 className="w-3 h-3 shrink-0" />
                          <span>
                            {item.openingSummary
                              ? localizeOpeningSummary(item.openingSummary, lang)
                              : tx('Aperto', 'Open')}
                          </span>
                        </span>
                        {item.place.listNames && item.place.listNames.length > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate max-w-[180px]">
                              {item.place.listNames.slice(0, 2).join(', ')}
                            </span>
                          </>
                        )}
                      </div>

                      {item.place.address && (
                        <p className="text-[11px] text-slate-400 truncate mt-0.5">
                          {item.place.address}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0 justify-end">
                      <a
                        href={
                          item.place.googleMapsUrl ||
                          `https://www.google.com/maps/search/?api=1&query=${item.place.lat},${item.place.lng}`
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-1.5 text-slate-400 hover:text-blue-600 transition-colors"
                        title={tx('Apri su Google Maps', 'Open in Google Maps')}
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          onReplaceWithSavedPlace(item.place);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-slate-900 hover:bg-blue-600 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <ArrowRightLeft className="w-3.5 h-3.5" />
                        <span>{tx('Sostituisci', 'Replace')}</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Unverified-Hours Hypotheses Subsection */}
          {hypothesisProposals.length > 0 && (
            <div>
              <div className="mb-1.5 px-0.5">
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-800">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span>
                    {tx(
                      `Ipotesi senza orari Google Maps pubblicati (${hypothesisProposals.length})`,
                      `Options without published Google Maps hours (${hypothesisProposals.length})`
                    )}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {tx(
                    'Questi luoghi non hanno orari ufficiali pubblicati su Google Maps: puoi sceglierli liberamente e tornare indietro in 1 clic con «Ripristina originale».',
                    'These places have no official hours published on Google Maps: you can pick them freely and revert in 1 click with "Restore original".'
                  )}
                </p>
              </div>
              <div className="divide-y divide-amber-100 border border-amber-200/90 rounded-xl overflow-hidden bg-amber-50/25">
                {hypothesisProposals.map((item) => (
                  <div
                    key={item.place.id}
                    className="px-4 py-3 hover:bg-amber-50/60 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="text-sm font-bold text-slate-900 truncate">
                          {item.place.title}
                        </h4>
                        {item.place.rating && (
                          <span className="inline-flex items-center gap-0.5 text-xs font-mono font-semibold text-amber-700 tabular-nums shrink-0">
                            <Star className="w-3 h-3 fill-amber-400 text-amber-500" />
                            {item.place.rating.toFixed(1)}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 text-xs text-slate-500 flex-wrap mt-0.5">
                        <span className="font-medium text-slate-700">
                          {localizeCategoryLabel(item.place.category, lang)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-slate-700">
                          {formatDistance(item.distanceFromCurrentMeters)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-amber-800 font-medium">
                          <AlertTriangle className="w-3 h-3 shrink-0" />
                          <span>
                            {item.openingSummary
                              ? localizeOpeningSummary(item.openingSummary, lang)
                              : tx('Orari non pubblicati', 'Hours not published')}
                          </span>
                        </span>
                      </div>

                      {item.place.address && (
                        <p className="text-[11px] text-slate-500 truncate mt-0.5">
                          {item.place.address}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0 justify-end">
                      <a
                        href={
                          item.place.googleMapsUrl ||
                          `https://www.google.com/maps/search/?api=1&query=${item.place.lat},${item.place.lng}`
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-1.5 text-slate-400 hover:text-blue-600 transition-colors"
                        title={tx('Apri su Google Maps', 'Open in Google Maps')}
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          onReplaceWithSavedPlace(item.place);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-amber-950 bg-amber-100 hover:bg-amber-200 border border-amber-300 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <ArrowRightLeft className="w-3.5 h-3.5" />
                        <span>{tx('Scegli ipotesi', 'Choose option')}</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
