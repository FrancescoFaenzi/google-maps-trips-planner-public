import React from 'react';
import { ChevronDown, ChevronUp, ExternalLink, Layers, Lock, Plus, Star } from 'lucide-react';
import { DayItinerary, ItineraryStop, SavedPlace } from '../../types/trip';
import { formatDistance } from '../../utils/tripOptimizer';
import { DayHypothesisCandidate } from '../../utils/stopAlternatives';
import {
  formatLocalizedDayLabel,
  localizeCategoryLabel,
  useLanguage,
} from '../../i18n/LanguageContext';

interface DayAdditionsPanelProps {
  activeDay: DayItinerary;
  isDayLocked?: boolean;
  showAddPickerForDay: number | null;
  addPickerSearch: string;
  unassignedPlaces: SavedPlace[];
  dayUnverifiedHypotheses: DayHypothesisCandidate[];
  showHypothesesBox: boolean;
  overlapTargetStops: ItineraryStop[];
  overlapTargetByPlaceId: Record<string, number>;
  onSetShowAddPickerForDay: (dayNum: number | null) => void;
  onSetAddPickerSearch: (q: string) => void;
  onAddStopToDay: (dayNumber: number, place: SavedPlace) => void;
  onToggleHypothesesBox: () => void;
  onSelectOverlapTarget: (placeId: string, stopIndex: number) => void;
  onAddHypothesisToDay: (
    dayNumber: number,
    place: SavedPlace,
    overlapWithStopIndex?: number
  ) => void;
}

export const DayAdditionsPanel: React.FC<DayAdditionsPanelProps> = ({
  activeDay,
  isDayLocked = false,
  showAddPickerForDay,
  addPickerSearch,
  unassignedPlaces,
  dayUnverifiedHypotheses,
  showHypothesesBox,
  overlapTargetStops,
  overlapTargetByPlaceId,
  onSetShowAddPickerForDay,
  onSetAddPickerSearch,
  onAddStopToDay,
  onToggleHypothesesBox,
  onSelectOverlapTarget,
  onAddHypothesisToDay,
}) => {
  const { lang, tx } = useLanguage();

  return (
    <>
      {/* Add Stop to Day (at bottom of timeline) */}
      <div className="pt-3">
        {isDayLocked ? (
          <div className="w-full py-2.5 px-4 border border-dashed border-slate-300 bg-slate-100/70 rounded-xl text-xs font-semibold text-slate-500 flex items-center justify-center gap-1.5">
            <Lock className="w-3.5 h-3.5" />
            <span>
              {tx(
                `Giorno ${activeDay.dayNumber} bloccato: sbloccalo per aggiungere tappe`,
                `Day ${activeDay.dayNumber} is locked: unlock it to add stops`
              )}
            </span>
          </div>
        ) : showAddPickerForDay === activeDay.dayNumber ? (
          <div className="bg-white border border-slate-300 rounded-xl p-4 shadow-xs">
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                {tx(
                  `Aggiungi in fondo al Giorno ${activeDay.dayNumber} (${formatLocalizedDayLabel(activeDay.dateIso, lang, activeDay.date)})`,
                  `Append a saved place to Day ${activeDay.dayNumber} (${formatLocalizedDayLabel(activeDay.dateIso, lang, activeDay.date)})`
                )}
              </h4>
              <button
                type="button"
                onClick={() => {
                  onSetShowAddPickerForDay(null);
                  onSetAddPickerSearch('');
                }}
                className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                {tx('Chiudi', 'Close')}
              </button>
            </div>
            <input
              type="text"
              value={addPickerSearch}
              onChange={(e) => onSetAddPickerSearch(e.target.value)}
              placeholder={tx('Filtra per nome o indirizzo...', 'Filter by name or address...')}
              className="w-full mb-3 px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500"
            />

            {unassignedPlaces.length === 0 ? (
              <p className="text-xs text-slate-500">
                {tx(
                  'Tutti i luoghi salvati di questa area sono già in questo giorno.',
                  'All saved places in this area are already scheduled on this day.'
                )}
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
                {unassignedPlaces.map((p) => (
                  <div
                    key={p.id}
                    onClick={() => {
                      onAddStopToDay(activeDay.dayNumber, p);
                      onSetShowAddPickerForDay(null);
                    }}
                    className="p-2.5 bg-white border border-slate-200 hover:border-blue-500 rounded-lg text-xs cursor-pointer flex items-center justify-between transition-colors"
                  >
                    <div className="min-w-0 pr-2">
                      <span className="font-semibold text-slate-900 block truncate">{p.title}</span>
                      <span className="text-slate-500">
                        {localizeCategoryLabel(p.category, lang)}
                      </span>
                    </div>
                    <Plus className="w-4 h-4 text-blue-600 shrink-0" />
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => onSetShowAddPickerForDay(activeDay.dayNumber)}
            className="w-full py-2.5 bg-white border border-dashed border-slate-300 hover:border-blue-500 hover:bg-blue-50/40 rounded-xl text-xs font-semibold text-slate-700 hover:text-blue-700 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>
              {tx(
                `Aggiungi in fondo al Giorno ${activeDay.dayNumber} (${formatLocalizedDayLabel(activeDay.dateIso, lang, activeDay.date)})`,
                `Add saved place at bottom of Day ${activeDay.dayNumber} (${formatLocalizedDayLabel(activeDay.dateIso, lang, activeDay.date)})`
              )}
            </span>
          </button>
        )}
      </div>

      {/* Dedicated Box for Unverified-Hours Places (Reversible Overlapping or Sequential Hypotheses) */}
      {dayUnverifiedHypotheses.length > 0 && (
        <div className="mt-4 bg-amber-50/50 border border-amber-200 rounded-2xl overflow-hidden">
          <button
            type="button"
            onClick={onToggleHypothesesBox}
            className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-amber-50/80 transition-colors cursor-pointer"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <Layers className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="text-xs font-bold text-amber-950">
                    {tx(
                      "Ipotesi nell'area (orari Google Maps non pubblicati)",
                      'Options in this area (Google Maps hours not published)'
                    )}
                  </h4>
                  <span className="font-mono text-[11px] font-bold text-amber-800 bg-amber-100 border border-amber-200 px-1.5 py-0.5 rounded tabular-nums">
                    {dayUnverifiedHypotheses.length}
                  </span>
                </div>
                <p className="text-[11px] text-amber-900/80 mt-0.5 leading-snug">
                  {tx(
                    'Luoghi salvati senza orari ufficiali (es. piazze, parchi o posti non verificati): puoi affiancarli in sovrapposizione a una tappa o aggiungerli al giorno, sempre rimovibili in 1 clic.',
                    'Saved places without official hours (e.g. squares, parks, or unverified venues): place them alongside an existing stop or add them to the day, always removable in 1 click.'
                  )}
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-900 shrink-0">
              <span>
                {showHypothesesBox
                  ? tx('Nascondi', 'Hide')
                  : tx('Mostra ipotesi', 'Show options')}
              </span>
              {showHypothesesBox ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </span>
          </button>

          {showHypothesesBox && (
            <div className="border-t border-amber-200/80 divide-y divide-amber-200/60 bg-white/80">
              {dayUnverifiedHypotheses.map((item) => {
                const defaultTargetIdx = overlapTargetStops[0]?.stopIndex;
                const chosenTargetIdx =
                  overlapTargetByPlaceId[item.place.id] ?? defaultTargetIdx;
                return (
                  <div
                    key={item.place.id}
                    className="px-4 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-amber-50/40 transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h5 className="text-sm font-bold text-slate-900 truncate">
                          {item.place.title}
                        </h5>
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
                          {formatDistance(item.distanceFromDayCenterMeters)}{' '}
                          {tx("dall'area del giorno", 'from day area')}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-800 font-medium">
                          {tx(
                            'Orari non pubblicati su Google Maps',
                            'Hours not published on Google Maps'
                          )}
                        </span>
                      </div>
                      {item.place.address && (
                        <p className="text-[11px] text-slate-400 truncate mt-0.5">
                          {item.place.address}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 flex-wrap justify-end shrink-0">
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

                      {overlapTargetStops.length > 0 && chosenTargetIdx !== undefined && (
                        <div className="inline-flex items-center gap-1.5">
                          <select
                            value={chosenTargetIdx}
                            onChange={(e) =>
                              onSelectOverlapTarget(item.place.id, Number(e.target.value))
                            }
                            className="text-[11px] font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg px-2 py-1.5 max-w-[190px] truncate cursor-pointer focus:outline-none focus:border-amber-500"
                            title={tx(
                              'Scegli la fascia oraria di una tappa a cui affiancare questa ipotesi',
                              'Choose a stop time slot to pair this option alongside'
                            )}
                          >
                            {overlapTargetStops.map((s) => (
                              <option key={s.stopIndex} value={s.stopIndex}>
                                {s.arrivalTime} · {s.place.title}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={isDayLocked}
                            onClick={() =>
                              onAddHypothesisToDay(
                                activeDay.dayNumber,
                                item.place,
                                chosenTargetIdx
                              )
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-amber-950 bg-amber-100 hover:bg-amber-200 border border-amber-300 rounded-lg transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                            title={tx(
                              'Inserisce come alternativa sovrapposta nella stessa fascia oraria senza spostare le altre tappe',
                              'Insert as a parallel option in the same time slot without shifting other stops'
                            )}
                          >
                            <Layers className="w-3.5 h-3.5" />
                            <span>{tx('Affianca in fascia', 'Pair in slot')}</span>
                          </button>
                        </div>
                      )}

                      <button
                        type="button"
                        disabled={isDayLocked}
                        onClick={() => onAddHypothesisToDay(activeDay.dayNumber, item.place)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                        title={tx(
                          'Aggiunge in coda al giorno (solo se non manda fuori orario altre tappe)',
                          'Append to the end of the day (only if no other stop goes out of hours)'
                        )}
                      >
                        <Plus className="w-3.5 h-3.5 text-blue-600" />
                        <span>{tx('Aggiungi', 'Add')}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </>
  );
};
