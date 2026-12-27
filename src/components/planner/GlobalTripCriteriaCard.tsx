import React from 'react';
import {
  Clock,
  Sparkles,
  RotateCcw,
  Loader2,
  RefreshCw,
  Bookmark,
  Ticket,
  Users,
  Lasso,
  X,
  Download,
  Printer,
  Sliders,
} from 'lucide-react';
import {
  DailyAnchorsConfig,
  DailyPaceConfig,
  DayItinerary,
  GroupMember,
  HybridTransportOption,
  MapListSource,
  SavedPlace,
  TripConfig,
} from '../../types/trip';
import { ResolvedDailyAnchors } from '../../utils/anchors';
import {
  DEFAULT_DAILY_PACE_CONFIG,
  GroupDerivedProfile,
  PACE_PRESETS,
  deriveTravelModeFromOptions,
} from '../../utils/tripOptimizer';
import { getMealWindowAvailability } from '../../utils/timeWindow';
import { downloadFile, generateICSFile } from '../../utils/calendarExport';
import { TimeWindowControl } from '../TimeWindowControl';
import { FlexibleRoutingSelector } from './FlexibleRoutingSelector';
import { AnchorSlotTarget, DailyAnchorsPanel } from '../DailyAnchorsPanel';
import { CollapsibleCriteriaSection } from './CollapsibleCriteriaSection';
import {
  CategoryCountersAndMealsGrid,
  formatCategoriesAndMealsSummary,
} from './CategoryCountersAndMealsGrid';
import { localizePresetLabel } from './plannerHelpers';
import { localizeGroupSummaryText, useLanguage } from '../../i18n/LanguageContext';
import type {
  BookingVerificationProgress,
  OpeningHoursVerificationStatus,
} from '../TripPlannerView';

interface GlobalTripCriteriaCardProps {
  config: TripConfig;
  itineraries: DayItinerary[];
  savedPlaces: SavedPlace[];
  lists: MapListSource[];
  members: GroupMember[];
  groupProfile: GroupDerivedProfile;
  globalResolvedAnchors: ResolvedDailyAnchors;
  globalAllowedOptions: HybridTransportOption[];
  globalPresetId: string;
  globalTotalStops: number;
  inclusiveDays: number;
  maxEndDate: string;
  openingCoverage: { total: number; verified: number };
  openingHoursStatus: OpeningHoursVerificationStatus;
  bookingProgress: BookingVerificationProgress;
  savedLibraryCount: number;
  confirmGlobalReset: boolean;
  optimizeFeedback: string | null;
  onStartDateChange: (val: string) => void;
  onEndDateChange: (val: string) => void;
  onUpdateConfig: (next: TripConfig) => void;
  onRegenerateGlobal: () => void;
  onRequestSaveTrip: () => void;
  onOpenSavedLibrary: () => void;
  onSetConfirmGlobalReset: (next: boolean) => void;
  onResetGlobalDefaults: () => void;
  onSwitchToMap: () => void;
  onClearCustomPolygon?: () => void;
  onOpenGlobalAnchorPicker: (slot: AnchorSlotTarget) => void;
  onToggleListEnabled: (listId: string) => void;
  onVerifyOpeningHours: () => void;
  onVerifyBookingPlaces: (places: SavedPlace[], forceRefresh?: boolean) => void;
}

export const GlobalTripCriteriaCard: React.FC<GlobalTripCriteriaCardProps> = ({
  config,
  itineraries,
  savedPlaces,
  lists,
  members,
  groupProfile,
  globalResolvedAnchors,
  globalAllowedOptions,
  globalPresetId,
  globalTotalStops,
  inclusiveDays,
  maxEndDate,
  openingCoverage,
  openingHoursStatus,
  bookingProgress,
  savedLibraryCount,
  confirmGlobalReset,
  optimizeFeedback,
  onStartDateChange,
  onEndDateChange,
  onUpdateConfig,
  onRegenerateGlobal,
  onRequestSaveTrip,
  onOpenSavedLibrary,
  onSetConfirmGlobalReset,
  onResetGlobalDefaults,
  onSwitchToMap,
  onClearCustomPolygon,
  onOpenGlobalAnchorPicker,
  onToggleListEnabled,
  onVerifyOpeningHours,
  onVerifyBookingPlaces,
}) => {
  const { lang, tx } = useLanguage();
  const globalPaceConfig: DailyPaceConfig = config.dailyPaceConfig || DEFAULT_DAILY_PACE_CONFIG;
  const globalMealAvailability = getMealWindowAvailability(config.startTime, config.endTime);
  const globalMeals = {
    includeBreakfastWindow: config.includeBreakfastWindow !== false,
    includeLunchWindow: config.includeLunchWindow !== false,
    includeAperitivoWindow: config.includeAperitivoWindow !== false,
    includeDinnerWindow: config.includeDinnerWindow !== false,
  };

  const handleChangeGlobalCategory = (
    key: keyof DailyPaceConfig,
    delta: number,
    maxVal: number
  ) => {
    const nextVal = Math.max(0, Math.min(maxVal, globalPaceConfig[key] + delta));
    onUpdateConfig({
      ...config,
      dailyPaceConfig: {
        ...globalPaceConfig,
        [key]: nextVal,
      },
    });
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs mb-6">
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 flex-1">
          {/* Start Date */}
          <div>
            <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1">
              {tx('Data inizio', 'Start Date')}
            </label>
            <input
              type="date"
              value={config.startDate}
              onChange={(e) => onStartDateChange(e.target.value)}
              className="w-full text-sm font-mono font-semibold px-3 py-2 border border-slate-200 rounded-lg bg-slate-50/50 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          {/* End Date */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                {tx('Data fine', 'End Date')}
              </label>
              <span className="font-mono text-[10px] font-bold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded border border-blue-200 tabular-nums">
                {inclusiveDays}{' '}
                {inclusiveDays === 1 ? tx('giorno', 'day') : tx('giorni', 'days')}
              </span>
            </div>
            <input
              type="date"
              value={config.endDate}
              min={config.startDate}
              max={maxEndDate}
              onChange={(e) => onEndDateChange(e.target.value)}
              className="w-full text-sm font-mono font-semibold px-3 py-2 border border-slate-200 rounded-lg bg-slate-50/50 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          {/* Global Daily Pace Preset */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                {tx('Ritmo giornaliero', 'Daily Pace Preset')}
              </label>
              <span className="font-mono text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 tabular-nums">
                {globalTotalStops} {tx('tappe/g', 'stops/d')}
              </span>
            </div>
            <select
              value={globalPresetId}
              onChange={(e) => {
                const preset = PACE_PRESETS.find((p) => p.id === e.target.value);
                if (preset) {
                  onUpdateConfig({
                    ...config,
                    groupPace: preset.groupPace,
                    dailyPaceConfig: { ...preset.config },
                  });
                }
              }}
              className="w-full text-sm font-semibold px-3 py-2 border border-slate-200 rounded-lg bg-slate-50/50 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-blue-500/20 cursor-pointer"
            >
              {PACE_PRESETS.map((preset) => {
                const locPreset = localizePresetLabel(preset, lang);
                return (
                  <option key={preset.id} value={preset.id}>
                    {locPreset.name} ({locPreset.badge})
                  </option>
                );
              })}
              {globalPresetId === 'custom' && (
                <option value="custom">
                  {tx('Personalizzato', 'Custom')} ({globalTotalStops} {tx('tappe/g', 'stops/d')})
                </option>
              )}
            </select>
          </div>
        </div>

        {/* Global Optimize & Save Actions */}
        <div className="shrink-0 flex flex-col items-stretch xl:items-end gap-1.5">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={onRegenerateGlobal}
              className="flex-1 xl:flex-none flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-sm transition-all hover:shadow-md cursor-pointer whitespace-nowrap"
              title={tx(
                "Ottimizza l'intero viaggio da Start Date a End Date rispettando orari di apertura, fascia oraria e personalizzazioni giornaliere",
                'Optimize the entire trip from Start Date to End Date respecting opening hours, time window, and per-day overrides'
              )}
            >
              <Sparkles className="w-4 h-4" />
              <span>{tx('Ottimizza tutto il viaggio', 'Optimize full trip')}</span>
            </button>

            {itineraries.length > 0 && (
              <button
                type="button"
                onClick={onRequestSaveTrip}
                className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs font-bold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                title={tx(
                  'Salva questo itinerario completo nella libreria locale per ricaricarlo in futuro',
                  'Save this full itinerary to your local library to reload anytime'
                )}
              >
                <Bookmark className="w-3.5 h-3.5 text-blue-600" />
                <span>{tx('Salva viaggio', 'Save trip')}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenSavedLibrary}
              className="flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs font-bold text-slate-800 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
              title={tx(
                'Apri la libreria degli itinerari completi e delle singole giornate salvate',
                'Open your library of saved full trips and single days'
              )}
            >
              <Bookmark className="w-3.5 h-3.5 text-blue-600" />
              <span>{tx('Itinerari salvati', 'Saved itineraries')}</span>
              {savedLibraryCount > 0 && (
                <span className="font-mono text-[11px] font-bold text-blue-700 bg-blue-50 border border-blue-200 px-1.5 py-0.2 rounded tabular-nums">
                  {savedLibraryCount}
                </span>
              )}
            </button>

            {!confirmGlobalReset ? (
              <button
                type="button"
                onClick={() => onSetConfirmGlobalReset(true)}
                className="flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold text-slate-600 hover:text-rose-700 bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-200 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                title={
                  (config.fixedStops || []).length > 0 ||
                  (config.lockedDayDates || []).length > 0 ||
                  Object.keys(config.lockedStopDurations || {}).length > 0
                    ? tx(
                        'Ripristina opzioni globali/giornaliere, rimuove blocchi giornata, tappe fissate, durate bloccate e colonne tabella (mantiene solo meta e date)',
                        'Reset all global/daily options, clear locked days, fixed stops, locked durations, and table columns (keeps destination and dates)'
                      )
                    : tx(
                        'Ripristina tutte le opzioni globali, giornaliere e colonne tabella ai valori predefiniti (mantiene solo meta e date)',
                        'Reset all global/daily options and table columns to defaults (keeps destination and dates)'
                      )
                }
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{tx('Ripristina tutto ai predefiniti', 'Reset all to defaults')}</span>
              </button>
            ) : (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-rose-50 border border-rose-200 text-xs flex-wrap">
                <span className="font-semibold text-rose-900">
                  {(config.fixedStops || []).length > 0 ||
                  (config.lockedDayDates || []).length > 0 ||
                  Object.keys(config.lockedStopDurations || {}).length > 0
                    ? tx(
                        'Reset globale (rimuove anche blocchi giornata, tappe fissate, durate bloccate e colonne tabella)?',
                        'Global reset (also clears locked days, fixed stops, locked durations & table columns)?'
                      )
                    : tx(
                        'Reset globale (ripristina anche colonne tabella; tieni meta e date)?',
                        'Global reset (also resets table columns; keep destination & dates)?'
                      )}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onSetConfirmGlobalReset(false);
                    onResetGlobalDefaults();
                  }}
                  className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer whitespace-nowrap"
                >
                  {tx('Conferma', 'Confirm')}
                </button>
                <button
                  type="button"
                  onClick={() => onSetConfirmGlobalReset(false)}
                  className="px-2 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 font-semibold cursor-pointer whitespace-nowrap"
                >
                  {tx('Annulla', 'Cancel')}
                </button>
              </div>
            )}
          </div>

          {optimizeFeedback && (
            <span className="text-[11px] font-semibold text-emerald-700">{optimizeFeedback}</span>
          )}
        </div>
      </div>

      {/* Global Time Window (Da / A + Duration + Quick Presets) */}
      <div className="mt-4">
        <TimeWindowControl
          scope="global"
          startTime={config.startTime}
          endTime={config.endTime}
          activeMiddayBreakTime={
            globalResolvedAnchors.middayBreak.enabled
              ? globalResolvedAnchors.middayBreak.targetTime
              : null
          }
          hasEveningReturn={
            globalResolvedAnchors.endEnabled && Boolean(globalResolvedAnchors.endLocation)
          }
          onChange={(nextStart, nextEnd) =>
            onUpdateConfig({
              ...config,
              startTime: nextStart,
              endTime: nextEnd,
            })
          }
        />
      </div>

      {/* Active Group Profile & Active Lasso Sub-Area Context Strip */}
      <div className="mt-3.5 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2 text-xs">
        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-slate-700">
          <Users className="w-3.5 h-3.5 text-blue-600 shrink-0" />
          <span className="font-bold text-slate-900">
            {tx('Gruppo', 'Group')} ({members.length}):
          </span>
          <span className="text-slate-600">
            {localizeGroupSummaryText(groupProfile.summaryText, lang)}
          </span>
        </div>

        {config.customPolygon && config.customPolygon.length >= 3 && (
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-900">
            <Lasso className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
            <span className="font-bold">
              {tx(
                `Perimetro Lazo attivo (${savedPlaces.length} luoghi)`,
                `Active Lasso area (${savedPlaces.length} places)`
              )}
            </span>
            <button
              type="button"
              onClick={onSwitchToMap}
              className="underline font-semibold text-indigo-700 hover:text-indigo-950 cursor-pointer"
            >
              {tx('Modifica', 'Edit')}
            </button>
            {onClearCustomPolygon && (
              <button
                type="button"
                onClick={onClearCustomPolygon}
                className="p-0.5 rounded hover:bg-indigo-100 text-indigo-600 hover:text-indigo-900 cursor-pointer"
                title={tx(
                  "Rimuovi sottoarea Lazo e torna all'area completa",
                  'Remove Lasso sub-area and return to full destination area'
                )}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Global Flexible Routing Mode (Standalone or Combined Toggles) */}
      <div className="mt-4 pt-4 border-t border-slate-100">
        <FlexibleRoutingSelector
          label={tx(
            'Modalità Spostamento Globale (standalone o combinabile · ereditata dai giorni)',
            'Global Routing Mode (standalone or combined · inherited by days)'
          )}
          selectedOptions={globalAllowedOptions}
          onChange={(nextOptions) =>
            onUpdateConfig({
              ...config,
              allowedTransitOptions: nextOptions,
              travelMode: deriveTravelModeFromOptions(nextOptions),
            })
          }
        />
      </div>

      {/* Global Category Counters & Meal Windows (Open by default, inherited by every day) */}
      <CollapsibleCriteriaSection
        title={tx(
          'Categorie di Visita & Fasce Pasti (Globale · ereditato dai giorni)',
          'Visit Categories & Meal Windows (Global · inherited by days)'
        )}
        icon={<Sliders className="w-3.5 h-3.5 text-blue-600" />}
        summary={formatCategoriesAndMealsSummary(
          globalPaceConfig,
          globalMeals,
          globalMealAvailability,
          lang
        )}
        defaultExpanded={true}
      >
        <CategoryCountersAndMealsGrid
          scopeLabel={tx('Globale', 'Global')}
          paceConfig={globalPaceConfig}
          meals={globalMeals}
          mealAvailability={globalMealAvailability}
          startTime={config.startTime}
          endTime={config.endTime}
          onChangeCategory={handleChangeGlobalCategory}
          onToggleMeal={(field, checked) =>
            onUpdateConfig({
              ...config,
              [field]: checked,
            })
          }
        />
      </CollapsibleCriteriaSection>

      {/* Global Base / Start / Midday Break / Evening Return Anchors */}
      <DailyAnchorsPanel
        scope="global"
        resolved={globalResolvedAnchors}
        rawConfig={config.dailyAnchors}
        onChangeAnchors={(nextAnchors: DailyAnchorsConfig) =>
          onUpdateConfig({
            ...config,
            dailyAnchors: nextAnchors,
          })
        }
        onOpenLocationPicker={onOpenGlobalAnchorPicker}
      />

      {/* Included Lists Filter */}
      <div className="mt-4 pt-4 border-t border-slate-100 flex items-center gap-2 flex-wrap">
        <span className="text-xs font-bold text-slate-700 mr-1">
          {tx('Liste incluse:', 'Included lists:')}
        </span>
        {lists.map((l) => (
          <button
            key={l.id}
            type="button"
            onClick={() => onToggleListEnabled(l.id)}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              l.enabled
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-400 border-slate-200 hover:text-slate-600'
            }`}
          >
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: l.color }}
            />
            <span>{l.label}</span>
          </button>
        ))}
      </div>

      {/* Opening Hours & Non-AI Booking Verification Status Strip */}
      <div className="mt-4 pt-3.5 border-t border-slate-100 flex flex-col gap-2.5 text-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-slate-600">
            {openingHoursStatus.isVerifying ? (
              <>
                <Loader2 className="w-3.5 h-3.5 text-blue-600 animate-spin shrink-0" />
                <span className="font-semibold text-blue-800">
                  {tx(
                    `Verifica automatica orari e giorni di chiusura (${openingHoursStatus.done}/${openingHoursStatus.total})`,
                    `Verifying opening hours & closing days (${openingHoursStatus.done}/${openingHoursStatus.total})`
                  )}
                  {openingHoursStatus.currentPlaceTitle
                    ? ` · ${openingHoursStatus.currentPlaceTitle.slice(0, 28)}`
                    : '...'}
                </span>
              </>
            ) : (
              <>
                <Clock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>
                  {tx(
                    'Orari ufficiali verificati (cache locale 14g):',
                    'Official opening hours verified (14-day local cache):'
                  )}{' '}
                  <strong className="font-mono text-slate-900 tabular-nums">
                    {openingCoverage.verified}/{openingCoverage.total}
                  </strong>{' '}
                  {tx(
                    'luoghi · I luoghi chiusi vengono spostati automaticamente in un giorno aperto.',
                    'places · Closed places are automatically moved to an open day.'
                  )}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap self-start sm:self-auto shrink-0">
            <button
              type="button"
              disabled={openingHoursStatus.isVerifying || openingCoverage.total === 0}
              onClick={onVerifyOpeningHours}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-semibold text-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${openingHoursStatus.isVerifying ? 'animate-spin' : ''}`}
              />
              <span>
                {openingHoursStatus.isVerifying
                  ? tx('Verifica in corso...', 'Verifying...')
                  : tx('Verifica orari mancanti', 'Verify missing hours')}
              </span>
            </button>

            {itineraries.length > 0 && (
              <button
                type="button"
                disabled={bookingProgress.isVerifying}
                onClick={() => {
                  const allTripPlaces = itineraries.flatMap((d) =>
                    d.stops.filter((s) => !s.anchorKind && !s.removedState).map((s) => s.place)
                  );
                  onVerifyBookingPlaces(allTripPlaces, false);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 font-semibold text-xs transition-colors cursor-pointer disabled:opacity-50"
                title={tx(
                  'Controlla tramite Google Places e siti ufficiali quali tappe del viaggio richiedono prenotazione anticipata (cache 14g)',
                  'Check via Google Places and official websites which trip stops require advance booking (14-day cache)'
                )}
              >
                {bookingProgress.isVerifying ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
                ) : (
                  <Ticket className="w-3.5 h-3.5 text-blue-600" />
                )}
                <span>
                  {bookingProgress.isVerifying
                    ? tx(
                        `Verifica prenotazioni (${bookingProgress.done}/${bookingProgress.total})...`,
                        `Checking bookings (${bookingProgress.done}/${bookingProgress.total})...`
                      )
                    : tx('Verifica prenotazioni viaggio', 'Check trip bookings')}
                </span>
              </button>
            )}

            {itineraries.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const icsContent = generateICSFile(itineraries, config.title, lang);
                    downloadFile(
                      icsContent,
                      `${config.title.replace(/\s+/g, '_')}_${tx('Itinerario', 'Itinerary')}.ics`,
                      'text/calendar;charset=utf-8'
                    );
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs transition-colors cursor-pointer"
                  title={tx(
                    "Scarica il calendario .ics dell'itinerario (compatibile con Google Calendar e Apple Calendar)",
                    'Download the .ics calendar file for this itinerary (compatible with Google Calendar and Apple Calendar)'
                  )}
                >
                  <Download className="w-3.5 h-3.5 text-blue-600" />
                  <span>{tx('Calendario .ics', 'Calendar .ics')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs transition-colors cursor-pointer"
                  title={tx(
                    "Stampa o salva in PDF il riepilogo dell'itinerario",
                    'Print or save a PDF summary of this itinerary'
                  )}
                >
                  <Printer className="w-3.5 h-3.5 text-slate-600" />
                  <span>{tx('Stampa / PDF', 'Print / PDF')}</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* 4-Color Booking Traffic-Light Legend */}
        <div className="flex items-center gap-3 flex-wrap text-[11px] text-slate-600 bg-slate-50/80 border border-slate-200/70 rounded-lg px-3 py-1.5">
          <span className="font-bold text-slate-700 uppercase tracking-wider text-[10px]">
            {tx(
              'Semaforo prenotazioni (Places + sito ufficiale + modifica manuale):',
              'Booking status (Places + official website + manual edit):'
            )}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
            <span>{tx('Non serve', 'No booking needed')}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-400 inline-block" />
            <span>{tx('Meglio prenotare', 'Recommended')}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-600 inline-block" />
            <span>{tx('Obbligo prenotare', 'Booking required')}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-slate-400 inline-block" />
            <span>{tx('No info su prenotazione', 'No booking info')}</span>
          </span>
        </div>
      </div>

      {bookingProgress.error && (
        <div className="mt-2.5 px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800">
          {bookingProgress.error}
        </div>
      )}
    </div>
  );
};
