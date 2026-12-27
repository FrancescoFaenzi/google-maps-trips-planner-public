import React from 'react';
import { ArrowRight, Loader2, Plus, RefreshCw } from 'lucide-react';
import { DayItinerary, ItineraryStop } from '../../types/trip';
import { LiveDayScheduleEntry } from '../../hooks/useLiveDayTransit';
import {
  RouteVisualSegment,
  attachSegmentScheduleTimes,
  getFallbackReasonLabel,
  getVisualModeLabel,
  plannedModeToVisualMode,
  resolveCompactLineCode,
  resolveTransitVehicleLabels,
} from '../../utils/mapRoutes';
import { formatDistance, formatDuration } from '../../utils/tripOptimizer';
import { formatMinutesClock, parseHHMMToMinutes } from '../../utils/timeUtils';
import { TransitModeBadge } from '../shared/TransitModeBadge';
import { localizeTransitModeLabel, useLanguage } from '../../i18n/LanguageContext';

interface ItineraryLegConnectorProps {
  activeDay: DayItinerary;
  stop: ItineraryStop;
  stopIdx: number;
  liveEntry?: LiveDayScheduleEntry;
  displayArrival: string;
  isLoadingTransit: boolean;
  isDayLocked?: boolean;
  onInsertStopHere?: () => void;
  onRetryTransitLeg?: (stopIdx: number) => void;
}

function isPublicTransitVisualMode(mode: RouteVisualSegment['visualMode']): boolean {
  return mode === 'metro' || mode === 'bus' || mode === 'tram' || mode === 'train';
}

function isPublicTransitPlannedMode(mode?: string): boolean {
  return (
    mode === 'METRO' ||
    mode === 'TRAIN' ||
    mode === 'TRANSIT' ||
    mode === 'BUS' ||
    mode === 'TRAM'
  );
}

/**
 * Clean, zero-clutter sequential step connector rendered between Itinerary stops.
 * Displays every step in order (walk + metro/bus + walk, or direct walk/taxi/car/train/flight)
 * using the exact same Map transport badge, explicit mode & line name, boarding/alighting stops
 * with HH:MM times, and right-aligned tabular duration & distance.
 */
export const ItineraryLegConnector: React.FC<ItineraryLegConnectorProps> = ({
  activeDay,
  stop,
  stopIdx,
  liveEntry,
  displayArrival,
  isLoadingTransit,
  isDayLocked = false,
  onInsertStopHere,
  onRetryTransitLeg,
}) => {
  const { lang, tx } = useLanguage();
  const transit = stop.transitFromPrevious;
  if (!transit) return null;

  const insertButton =
    onInsertStopHere && !isDayLocked ? (
      <button
        type="button"
        onClick={onInsertStopHere}
        className="print:hidden inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-semibold text-slate-700 hover:text-blue-700 bg-white hover:bg-blue-50 border border-dashed border-slate-300 hover:border-blue-400 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        title={tx(
          'Scegli uno dei tuoi luoghi salvati da inserire come tappa intermedia tra queste due tappe',
          'Pick one of your saved places to insert as an intermediate stop between these two stops'
        )}
      >
        <Plus className="w-3 h-3 shrink-0 text-blue-600" />
        <span>
          {tx('Inserisci una tappa tra queste due', 'Insert a stop between these two')}
        </span>
      </button>
    ) : null;

  const liveLegDuration = liveEntry?.legDurationMinutes ?? transit.durationMinutes ?? 0;
  const liveLegDistance = liveEntry?.legDistanceMeters ?? transit.distanceMeters ?? 0;
  const isPublicTransitPlanned = isPublicTransitPlannedMode(transit.mode);
  const realRoute = liveEntry?.realRoute;
  const hasRealSegments = Boolean(
    realRoute && !realRoute.usedFallback && realRoute.segments.length > 0
  );

  // Derive exact leg departure time so single-step and multi-step schedules always add up cleanly
  const arrivalMins = parseHHMMToMinutes(displayArrival, 9 * 60);
  const derivedPrevDeparture =
    liveEntry?.prevDepartureTime ||
    formatMinutesClock(Math.max(0, arrivalMins - Math.max(1, liveLegDuration)));

  const timedRealSteps: RouteVisualSegment[] = hasRealSegments
    ? attachSegmentScheduleTimes(realRoute!.segments, derivedPrevDeparture, displayArrival)
    : [];

  const showRetryControl = Boolean(
    isPublicTransitPlanned &&
      !hasRealSegments &&
      !isLoadingTransit &&
      liveEntry?.isEstimatedFallback &&
      onRetryTransitLeg
  );

  const isTransitousSource =
    liveEntry?.routeSource === 'transitous' || realRoute?.routeSource === 'transitous';
  const sourceLabel = liveEntry?.usedRealDuration
    ? isTransitousSource
      ? 'Transitous · OSM'
      : 'Google Routes'
    : null;

  // Render sequential steps when real route segments are available
  if (timedRealSteps.length > 0) {
    const isMultiStep = timedRealSteps.length > 1;

    return (
      <div className="flex items-stretch gap-3 pl-5 sm:pl-6 py-3">
        <div className="w-0.5 min-h-8 bg-slate-300 ml-2 shrink-0 rounded-full" />
        <div className="flex-1 min-w-0 max-w-full bg-slate-200/55 border border-slate-300/80 rounded-xl overflow-hidden">
          {isMultiStep && (
            <div className="px-3 py-1.5 bg-slate-200/70 border-b border-slate-300/70 flex items-center justify-between gap-2 text-[11px] text-slate-700 flex-wrap">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="font-semibold text-slate-700">
                  {tx(
                    `Spostamento (${timedRealSteps.length} tratte)`,
                    `Transfer (${timedRealSteps.length} steps)`
                  )}
                </span>
                {sourceLabel && (
                  <>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    {isTransitousSource ? (
                      <a
                        href="https://transitous.org/sources/"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-slate-500 hover:text-blue-700 underline decoration-slate-300 underline-offset-2 font-medium transition-colors"
                        title={tx(
                          'Orari e linee open-data forniti da Transitous (GTFS / OpenStreetMap)',
                          'Open-data transit schedules provided by Transitous (GTFS / OpenStreetMap)'
                        )}
                      >
                        {sourceLabel}
                      </a>
                    ) : (
                      <span className="text-blue-700 font-medium">{sourceLabel}</span>
                    )}
                  </>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0 ml-auto">
                <div className="font-mono font-semibold text-slate-800 tabular-nums whitespace-nowrap">
                  {formatDuration(liveLegDuration)}
                  <span className="text-slate-400 mx-1.5" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-slate-600 font-normal">
                    {formatDistance(liveLegDistance)}
                  </span>
                </div>
                {insertButton}
              </div>
            </div>
          )}

          <div className="divide-y divide-slate-200/70">
            {timedRealSteps.map((seg) => {
              const isTransit = isPublicTransitVisualMode(seg.visualMode);
              const vehicleLabels = isTransit
                ? resolveTransitVehicleLabels({
                    vehicleType: seg.vehicleType,
                    vehicleName: seg.vehicleName,
                    lineName: seg.lineName,
                    lineShortName: seg.lineShortName,
                    visualMode: seg.visualMode,
                    lang,
                  })
                : null;
              const modeLabel =
                vehicleLabels?.displayLabel || getVisualModeLabel(seg.visualMode, lang);
              const lineCode = isTransit
                ? resolveCompactLineCode(
                    seg.lineShortName,
                    seg.lineName,
                    modeLabel,
                    seg.tripShortText
                  )
                : undefined;
              const showLineLabel = Boolean(
                lineCode && lineCode.trim().toUpperCase() !== modeLabel.trim().toUpperCase()
              );
              const hasStops = Boolean(seg.departureStop || seg.arrivalStop);

              return (
                <div
                  key={seg.id}
                  className="px-3 py-2 flex flex-wrap xl:flex-nowrap items-center justify-between gap-x-3 gap-y-1 text-xs text-slate-700 leading-snug"
                >
                  <div className="flex items-center flex-wrap gap-x-2 gap-y-1 min-w-0">
                    <TransitModeBadge
                      visualMode={seg.visualMode}
                      lineCode={lineCode}
                      badgeLineColor={seg.badgeLineColor}
                      badgeTextColor={seg.badgeTextColor}
                      size="sm"
                      title={
                        showLineLabel ? `${modeLabel} · ${tx('Linea', 'Line')} ${lineCode}` : modeLabel
                      }
                    />

                    <span className="font-bold text-slate-900 whitespace-nowrap">
                      {modeLabel}
                    </span>

                    {showLineLabel && (
                      <>
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-semibold text-slate-800 whitespace-nowrap">
                          {tx('Linea', 'Line')} {lineCode}
                        </span>
                      </>
                    )}

                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>

                    {isTransit && hasStops ? (
                      <span className="inline-flex items-center flex-wrap gap-x-1.5 gap-y-0.5 text-slate-700 min-w-0">
                        <span className="inline-flex items-baseline gap-1">
                          <span className="text-slate-500">{tx('Salita', 'Board')}</span>
                          {seg.departureTime && (
                            <span className="font-mono font-semibold text-slate-900 tabular-nums">
                              {seg.departureTime}
                            </span>
                          )}
                          <strong className="font-semibold text-slate-900">
                            {seg.departureStop || tx('Fermata partenza', 'Departure stop')}
                          </strong>
                        </span>
                        <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                        <span className="inline-flex items-baseline gap-1">
                          <span className="text-slate-500">{tx('Discesa', 'Alight')}</span>
                          {seg.arrivalTime && (
                            <span className="font-mono font-semibold text-slate-900 tabular-nums">
                              {seg.arrivalTime}
                            </span>
                          )}
                          <strong className="font-semibold text-slate-900">
                            {seg.arrivalStop || tx('Fermata arrivo', 'Arrival stop')}
                          </strong>
                        </span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-slate-700 whitespace-nowrap">
                        <span className="text-slate-500">{tx('Partenza', 'Depart')}</span>
                        <span className="font-mono font-semibold text-slate-900 tabular-nums">
                          {seg.departureTime || derivedPrevDeparture}
                        </span>
                        <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                        <span className="text-slate-500">{tx('Arrivo', 'Arrive')}</span>
                        <span className="font-mono font-semibold text-slate-900 tabular-nums">
                          {seg.arrivalTime || displayArrival}
                        </span>
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums whitespace-nowrap shrink-0 ml-auto">
                    <span className="font-semibold text-slate-900">
                      {formatDuration(seg.durationMinutes)}
                    </span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-slate-600">{formatDistance(seg.distanceMeters)}</span>
                    {!isMultiStep && isTransitousSource && (
                      <>
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <a
                          href="https://transitous.org/sources/"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-sans text-[10px] text-slate-400 hover:text-blue-700 underline decoration-slate-300 underline-offset-2 transition-colors"
                          title={tx(
                            'Orari e linee open-data forniti da Transitous (GTFS / OpenStreetMap)',
                            'Open-data transit schedules provided by Transitous (GTFS / OpenStreetMap)'
                          )}
                        >
                          Transitous
                        </a>
                      </>
                    )}
                    {!isMultiStep && insertButton}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // Fallback / Direct Mode (Walk, Taxi, Car, Flight, Loading transit, or Estimated fallback with Retry)
  const visualMode = plannedModeToVisualMode(transit.mode, activeDay.effectiveTravelMode);
  const modeDisplayLabel =
    visualMode === 'walk'
      ? tx('A piedi', 'Walk')
      : visualMode === 'taxi'
      ? 'Taxi / Uber'
      : visualMode === 'car'
      ? localizeTransitModeLabel(transit.modeLabel, lang)
      : visualMode === 'airplane'
      ? tx('Volo', 'Flight')
      : localizeTransitModeLabel(transit.modeLabel, lang);

  return (
    <div className="flex items-stretch gap-3 pl-5 sm:pl-6 py-3">
      <div className="w-0.5 min-h-8 bg-slate-300 ml-2 shrink-0 rounded-full" />
      <div className="flex-1 min-w-0 max-w-full bg-slate-200/55 border border-slate-300/80 rounded-xl px-3 py-2 flex flex-wrap xl:flex-nowrap items-center justify-between gap-x-3 gap-y-1.5 text-xs text-slate-700 leading-snug">
        <div className="flex items-center flex-wrap gap-x-2 gap-y-1 min-w-0">
          <TransitModeBadge visualMode={visualMode} size="sm" title={modeDisplayLabel} />

          <span className="font-bold text-slate-900 whitespace-nowrap">{modeDisplayLabel}</span>

          <span className="text-slate-300" aria-hidden="true">
            ·
          </span>

          <span className="inline-flex items-center gap-1.5 text-slate-700 whitespace-nowrap">
            <span className="text-slate-500">{tx('Partenza', 'Depart')}</span>
            <span className="font-mono font-semibold text-slate-900 tabular-nums">
              {derivedPrevDeparture}
            </span>
            <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
            <span className="text-slate-500">{tx('Arrivo', 'Arrive')}</span>
            <span className="font-mono font-semibold text-slate-900 tabular-nums">
              {displayArrival}
            </span>
          </span>

          {isPublicTransitPlanned && isLoadingTransit && (
            <>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] text-blue-700 font-medium whitespace-nowrap">
                <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                <span>{tx('Carico linea e fermate...', 'Loading line & stops...')}</span>
              </span>
            </>
          )}

          {showRetryControl && (
            <>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <span className="text-[11px] text-amber-700 font-medium whitespace-nowrap">
                {getFallbackReasonLabel(liveEntry?.fallbackReason, lang)}
              </span>
              <button
                type="button"
                onClick={() => onRetryTransitLeg?.(stopIdx)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white hover:bg-blue-50 text-blue-700 border border-slate-200 hover:border-blue-300 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                title={tx(
                  'Ritenta il recupero della linea e delle fermate reali',
                  'Retry fetching live transit line and stops'
                )}
              >
                <RefreshCw className="w-3 h-3 shrink-0" />
                <span>{tx('Riprova', 'Retry')}</span>
              </button>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0 ml-auto">
          <div className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums whitespace-nowrap">
            <span className="font-semibold text-slate-900">{formatDuration(liveLegDuration)}</span>
            <span className="text-slate-400" aria-hidden="true">
              ·
            </span>
            <span className="text-slate-600">{formatDistance(liveLegDistance)}</span>
          </div>
          {insertButton}
        </div>
      </div>
    </div>
  );
};
