import React from 'react';
import {
  AlertTriangle,
  Bookmark,
  Calendar,
  Loader2,
  Lock,
  Navigation,
  Ticket,
  Unlock,
} from 'lucide-react';
import { DayItinerary, SavedPlace, TripConfig } from '../../types/trip';
import { BookingVerificationProgress } from '../TripPlannerView';
import { generateGoogleMapsDirectionsUrl } from '../../utils/calendarExport';
import { countSightseeingStops } from '../../utils/anchors';
import {
  formatLocalizedDayLabel,
  localizeDayTitle,
  useLanguage,
} from '../../i18n/LanguageContext';

interface DayTimelineHeaderProps {
  activeDay: DayItinerary;
  config: TripConfig;
  effectiveDisplayDistanceMeters: number;
  effectiveDisplayTransitMins: number;
  effectiveDisplayStartTime: string;
  effectiveDisplayEndTime: string;
  hasRealRoutesApplied: boolean;
  activeDayOverflowMins: number;
  activeDayTargetStart: string;
  activeDayTargetEnd: string;
  bookingProgress: BookingVerificationProgress;
  isDayLocked: boolean;
  onToggleLockDay: (dateIso: string) => void;
  onRequestSaveDay: (day: DayItinerary) => void;
  onVerifyBookingPlaces: (places: SavedPlace[], forceRefresh?: boolean) => void;
}

export const DayTimelineHeader: React.FC<DayTimelineHeaderProps> = ({
  activeDay,
  config,
  effectiveDisplayDistanceMeters,
  effectiveDisplayTransitMins,
  effectiveDisplayStartTime,
  effectiveDisplayEndTime,
  hasRealRoutesApplied,
  activeDayOverflowMins,
  activeDayTargetStart,
  activeDayTargetEnd,
  bookingProgress,
  isDayLocked,
  onToggleLockDay,
  onRequestSaveDay,
  onVerifyBookingPlaces,
}) => {
  const { lang, tx } = useLanguage();

  return (
    <div
      className={`rounded-2xl p-5 shadow-2xs mb-5 border transition-colors ${
        isDayLocked
          ? 'bg-slate-50 border-slate-400/90'
          : 'bg-white border-slate-200'
      }`}
    >
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-blue-600 uppercase tracking-wider mb-1 flex-wrap">
            <Calendar className="w-3.5 h-3.5" />
            <span>
              {tx('Giorno', 'Day')} {activeDay.dayNumber}
            </span>
            <span>·</span>
            <span>{formatLocalizedDayLabel(activeDay.dateIso, lang, activeDay.date)}</span>
            {activeDay.isCustomized && (
              <span className="text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded normal-case">
                {tx('Personalizzato', 'Customized')}
              </span>
            )}
            {isDayLocked && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-900 bg-slate-200/90 border border-slate-300 px-1.5 py-0.5 rounded normal-case">
                <Lock className="w-2.5 h-2.5" />
                <span>{tx('Giornata bloccata', 'Day locked')}</span>
              </span>
            )}
          </div>
          <h2 className="text-xl font-bold text-slate-900">
            {localizeDayTitle(activeDay.title, lang)}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-4 text-xs font-mono text-slate-600">
            <div>
              <span className="text-slate-400 block text-[10px] uppercase font-sans">
                {tx('Distanza', 'Distance')}
              </span>
              <span className="font-bold text-slate-900 tabular-nums">
                {(effectiveDisplayDistanceMeters / 1000).toFixed(1)} km
              </span>
            </div>

            <div className="h-6 w-px bg-slate-200" />

            <div>
              <span className="text-slate-400 block text-[10px] uppercase font-sans">
                {tx('Spostamenti', 'Transit')}
              </span>
              <span className="font-bold text-slate-900 tabular-nums">
                {effectiveDisplayTransitMins} min
              </span>
            </div>

            <div className="h-6 w-px bg-slate-200" />

            <div>
              <span className="text-slate-400 block text-[10px] uppercase font-sans">
                {tx('Fascia Oraria Effettiva', 'Actual Time Window')}
              </span>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-bold text-slate-900 tabular-nums">
                  {effectiveDisplayStartTime} – {effectiveDisplayEndTime}
                </span>
                {hasRealRoutesApplied && (
                  <span className="text-[11px] font-sans text-blue-700 font-medium">
                    · {tx('tempi reali mezzi', 'live transit times')}
                  </span>
                )}
                {activeDayOverflowMins > 0 ? (
                  <span
                    className="inline-flex items-center gap-1 text-[11px] font-sans font-semibold text-amber-700"
                    title={tx(
                      "La durata complessiva (pasti attivi, soste o modifiche manuali) supera l'orario di fine impostato. Puoi estendere la fine fascia o ridurre i pasti/durate.",
                      'Total duration (active meals, breaks, or manual edits) exceeds the target end time. Extend the window or shorten visits/meals.'
                    )}
                  >
                    <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                    <span>
                      +{activeDayOverflowMins}m {tx('oltre le', 'past')}{' '}
                      <span className="font-mono tabular-nums">{activeDayTargetEnd}</span>
                    </span>
                  </span>
                ) : (
                  <span className="text-[11px] font-sans text-slate-500">
                    · {tx('entro', 'by')}{' '}
                    <span className="font-mono tabular-nums font-semibold text-emerald-700">
                      {activeDayTargetEnd}
                    </span>
                    {(activeDay.trimmedStopsCount ?? 0) > 0 && (
                      <span>
                        {' '}
                        · {activeDay.trimmedStopsCount}{' '}
                        {activeDay.trimmedStopsCount === 1
                          ? tx('tappa tagliata', 'stop trimmed')
                          : tx('tappe tagliate', 'stops trimmed')}{' '}
                        {tx('per fascia', 'for window')}{' '}
                        <span className="font-mono tabular-nums">
                          {activeDayTargetStart}–{activeDayTargetEnd}
                        </span>
                      </span>
                    )}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => onToggleLockDay(activeDay.dateIso)}
              className={`flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                isDayLocked
                  ? 'bg-slate-900 hover:bg-slate-800 text-white border-slate-900 shadow-2xs'
                  : 'bg-white hover:bg-slate-100 text-slate-800 border-slate-300'
              }`}
              title={
                isDayLocked
                  ? tx(
                      'Sblocca questa giornata per tornare a modificarla o ottimizzarla',
                      'Unlock this day to allow edits and optimizations again'
                    )
                  : tx(
                      'Blocca interamente questa giornata: nessuna ottimizzazione né modifica manuale finché non la sblocchi',
                      'Lock this entire day: immune to all optimizations and manual edits until unlocked'
                    )
              }
            >
              {isDayLocked ? (
                <Unlock className="w-3.5 h-3.5 text-amber-300" />
              ) : (
                <Lock className="w-3.5 h-3.5 text-slate-600" />
              )}
              <span>
                {isDayLocked
                  ? tx('Sblocca giornata', 'Unlock day')
                  : tx('Blocca giornata', 'Lock day')}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onRequestSaveDay(activeDay)}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              title={tx(
                'Salva solo questa giornata per poterla ricaricare autonomamente o inserire in un altro viaggio',
                'Save just this day to reload it standalone or insert it into another trip'
              )}
            >
              <Bookmark className="w-3.5 h-3.5 text-emerald-600" />
              <span>
                {tx(`Salva solo G${activeDay.dayNumber}`, `Save Day ${activeDay.dayNumber}`)}
              </span>
            </button>

            <button
              type="button"
              disabled={
                bookingProgress.isVerifying || countSightseeingStops(activeDay.stops) === 0
              }
              onClick={() =>
                onVerifyBookingPlaces(
                  activeDay.stops
                    .filter((s) => !s.anchorKind && !s.removedState)
                    .map((s) => s.place),
                  false
                )
              }
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-blue-800 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
              title={tx(
                'Controlla tramite Google Places e siti ufficiali quali tappe di questa giornata richiedono prenotazione anticipata',
                'Check via Google Places and official websites which stops on this day require advance booking'
              )}
            >
              {bookingProgress.isVerifying ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
              ) : (
                <Ticket className="w-3.5 h-3.5 text-blue-600" />
              )}
              <span>
                {tx(
                  `Verifica prenotazioni G${activeDay.dayNumber}`,
                  `Check D${activeDay.dayNumber} bookings`
                )}
              </span>
            </button>

            <a
              href={generateGoogleMapsDirectionsUrl(
                activeDay.stops,
                activeDay.effectiveTravelMode || config.travelMode
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-2xs transition-colors whitespace-nowrap"
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>{tx('Naviga in Google Maps', 'Navigate in Google Maps')}</span>
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
