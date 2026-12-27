import React from 'react';
import {
  Compass,
  Gauge,
  LayoutGrid,
  Lock,
  RotateCcw,
  Sliders,
  Sparkles,
  Unlock,
} from 'lucide-react';
import { DailyPaceConfig, DayItinerary, DayOverrideConfig, TripConfig } from '../../types/trip';
import {
  PACE_PRESETS,
  ResolvedDayConfig,
  deriveTravelModeFromOptions,
} from '../../utils/tripOptimizer';
import { TimeWindowControl } from '../TimeWindowControl';
import { FlexibleRoutingSelector, summarizeRoutingOptions } from './FlexibleRoutingSelector';
import { AnchorSlotTarget, DailyAnchorsPanel } from '../DailyAnchorsPanel';
import { CollapsibleCriteriaSection } from './CollapsibleCriteriaSection';
import {
  CategoryCountersAndMealsGrid,
  formatCategoriesAndMealsSummary,
} from './CategoryCountersAndMealsGrid';
import { countTotalStops, estimateDwellHours, localizePresetLabel } from './plannerHelpers';
import { formatLocalizedDayLabel, useLanguage } from '../../i18n/LanguageContext';

interface DayOverridePanelProps {
  activeDay: DayItinerary;
  dayEffective: ResolvedDayConfig;
  config: TripConfig;
  isDayTimeWindowCustomized: boolean;
  dayPresetId: string;
  dayFeedback: string | null;
  fixedStopsCountForDay?: number;
  isDayLocked?: boolean;
  onToggleLockDay?: (dateIso: string) => void;
  onResetDayOverride: (dateIso: string) => void;
  onOptimizeActiveDay: () => void;
  onUpdateDayOverride: (dateIso: string, patch: Partial<DayOverrideConfig>) => void;
  onApplyPresetToActiveDay: (preset: (typeof PACE_PRESETS)[number]) => void;
  onUpdateDayPaceCategory: (key: keyof DailyPaceConfig, delta: number, maxVal: number) => void;
  onOpenDayAnchorPicker: (slot: AnchorSlotTarget) => void;
}

export const DayOverridePanel: React.FC<DayOverridePanelProps> = ({
  activeDay,
  dayEffective,
  config,
  isDayTimeWindowCustomized,
  dayPresetId,
  dayFeedback,
  fixedStopsCountForDay = 0,
  isDayLocked = false,
  onToggleLockDay,
  onResetDayOverride,
  onOptimizeActiveDay,
  onUpdateDayOverride,
  onApplyPresetToActiveDay,
  onUpdateDayPaceCategory,
  onOpenDayAnchorPicker,
}) => {
  const { lang, tx } = useLanguage();
  const rawOverride = config.dayOverrides?.[activeDay.dateIso];

  const isPacePresetCustomized = Boolean(
    rawOverride?.groupPace !== undefined || rawOverride?.dailyPaceConfig !== undefined
  );
  const isRoutingCustomized = Boolean(
    rawOverride?.allowedTransitOptions !== undefined || rawOverride?.travelMode !== undefined
  );
  const isCategoriesOrMealsCustomized = Boolean(
    rawOverride?.dailyPaceConfig !== undefined ||
      rawOverride?.includeBreakfastWindow !== undefined ||
      rawOverride?.includeLunchWindow !== undefined ||
      rawOverride?.includeAperitivoWindow !== undefined ||
      rawOverride?.includeDinnerWindow !== undefined
  );

  const activePresetObj = PACE_PRESETS.find((p) => p.id === dayPresetId);
  const activePresetSummary = activePresetObj
    ? `${localizePresetLabel(activePresetObj, lang).name} (${countTotalStops(dayEffective.dailyPaceConfig)} ${tx('tappe', 'stops')})`
    : `${tx('Personalizzato', 'Custom')} (${countTotalStops(dayEffective.dailyPaceConfig)} ${tx('tappe', 'stops')})`;

  const dayMealsFlags = {
    includeBreakfastWindow: dayEffective.includeBreakfastWindow,
    includeLunchWindow: dayEffective.includeLunchWindow,
    includeAperitivoWindow: dayEffective.includeAperitivoWindow,
    includeDinnerWindow: dayEffective.includeDinnerWindow,
  };

  return (
    <div
      className={`rounded-2xl p-5 shadow-2xs mb-6 border transition-colors ${
        dayEffective.isCustomized
          ? 'bg-amber-50/25 border-amber-300/80'
          : 'bg-white border-slate-200'
      }`}
    >
      {/* Per-Day Header + Single-Day Optimize & Reset buttons */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-slate-200/70">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <Sliders className="w-4 h-4 text-blue-600" />
            <h3 className="text-sm font-bold text-slate-900">
              {tx(
                `Ritmo Giornaliero & Criteri — Giorno ${activeDay.dayNumber} (${formatLocalizedDayLabel(activeDay.dateIso, lang, activeDay.date)})`,
                `Daily Pace & Criteria — Day ${activeDay.dayNumber} (${formatLocalizedDayLabel(activeDay.dateIso, lang, activeDay.date)})`
              )}
            </h3>
            <span className="text-[11px] font-mono font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200 tabular-nums">
              {countTotalStops(dayEffective.dailyPaceConfig)} {tx('tappe', 'stops')} · ~
              {estimateDwellHours(dayEffective.dailyPaceConfig)}h {tx('visite', 'visits')}
            </span>
            {dayEffective.isCustomized ? (
              <>
                <span className="text-[11px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-md border border-amber-300">
                  {tx('Personalizzato', 'Customized')}
                </span>
                <button
                  type="button"
                  disabled={isDayLocked}
                  onClick={() => onResetDayOverride(activeDay.dateIso)}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-md transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  title={
                    fixedStopsCountForDay > 0
                      ? tx(
                          'Annulla personalizzazioni di questo giorno e torna alle scelte globali. Le tappe prenotate/fissate di questo giorno resteranno bloccate.',
                          'Discard overrides for this day and inherit global settings. Booked/fixed stops on this day will remain locked.'
                        )
                      : tx(
                          'Annulla personalizzazioni di questo giorno e torna alle scelte globali',
                          'Discard overrides for this day and inherit global settings'
                        )
                  }
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>{tx('Ripristina da Globale', 'Reset to Global')}</span>
                </button>
              </>
            ) : (
              <span className="text-[11px] font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-md border border-slate-200">
                {tx('Eredita da Globale', 'Inherits Global')}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {tx(
              'Le sezioni qui sotto ereditano le scelte globali: premi + su una sezione per personalizzarla solo per questo giorno.',
              'Sections below inherit your global settings: press + on any section to customize it for this day only.'
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <button
            type="button"
            disabled={isDayLocked}
            onClick={onOptimizeActiveDay}
            className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg shadow-2xs transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
            title={
              isDayLocked
                ? tx(
                    'Giornata bloccata: sbloccala prima di ri-ottimizzare',
                    'Day is locked: unlock it before re-optimizing'
                  )
                : tx(
                    'Ottimizza o genera una nuova variante SOLO per questo giorno mantenendo invariati tutti gli altri',
                    'Optimize or generate a new variant ONLY for this day while keeping all other days unchanged'
                  )
            }
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-300" />
            <span>
              {tx(
                `Ottimizza solo Giorno ${activeDay.dayNumber}`,
                `Optimize Day ${activeDay.dayNumber} only`
              )}
            </span>
          </button>
        </div>
      </div>

      {isDayLocked && (
        <div className="mt-3 px-3.5 py-2.5 rounded-xl bg-slate-900 text-white text-xs flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <Lock className="w-4 h-4 text-amber-300 shrink-0" />
            <span className="leading-snug">
              {tx(
                'Giornata bloccata: tutte le ottimizzazioni (globali e giornaliere) e le modifiche manuali sono disattivate finché non la sblocchi.',
                'Day locked: all optimizations (global and daily) and manual edits are disabled until you unlock it.'
              )}
            </span>
          </div>
          {onToggleLockDay && (
            <button
              type="button"
              onClick={() => onToggleLockDay(activeDay.dateIso)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white text-slate-900 hover:bg-slate-100 font-bold text-xs transition-colors cursor-pointer shrink-0"
            >
              <Unlock className="w-3.5 h-3.5" />
              <span>{tx('Sblocca giornata', 'Unlock day')}</span>
            </button>
          )}
        </div>
      )}

      {fixedStopsCountForDay > 0 && (
        <div className="mt-3 px-3 py-2 rounded-lg bg-indigo-50/70 border border-indigo-200 text-xs text-indigo-950 flex items-start gap-2">
          <Lock className="w-3.5 h-3.5 text-indigo-600 shrink-0 mt-0.5" />
          <span>
            {tx(
              `Questo giorno ha ${fixedStopsCountForDay} ${
                fixedStopsCountForDay === 1
                  ? 'tappa prenotata/fissata'
                  : 'tappe prenotate/fissate'
              }: resterà invariata anche usando «Ottimizza» o «Ripristina da Globale». Solo la modifica manuale o «Ripristina tutto ai predefiniti» la rimuove.`,
              `This day has ${fixedStopsCountForDay} booked/fixed ${
                fixedStopsCountForDay === 1 ? 'stop' : 'stops'
              }: it stays locked even after "Optimize" or "Reset to Global". Only manual edits or "Reset all to defaults" remove it.`
            )}
          </span>
        </div>
      )}

      {dayFeedback && (
        <div className="mt-3 px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800">
          {dayFeedback}
        </div>
      )}

      <div
        className={isDayLocked ? 'pointer-events-none opacity-55 select-none' : undefined}
        aria-disabled={isDayLocked || undefined}
      >
        {/* Per-Day Time Window */}
        <div className="mt-4">
          <TimeWindowControl
            scope="day"
            dayNumber={activeDay.dayNumber}
            startTime={dayEffective.startTime}
            endTime={dayEffective.endTime}
            isCustomizedForDay={isDayTimeWindowCustomized}
            activeMiddayBreakTime={
              dayEffective.anchors.middayBreak.enabled
                ? dayEffective.anchors.middayBreak.targetTime
                : null
            }
            hasEveningReturn={
              dayEffective.anchors.endEnabled && Boolean(dayEffective.anchors.endLocation)
            }
            onChange={(nextStart, nextEnd) =>
              onUpdateDayOverride(activeDay.dateIso, {
                startTime: nextStart,
                endTime: nextEnd,
              })
            }
            onResetToGlobal={() =>
              onUpdateDayOverride(activeDay.dateIso, {
                startTime: undefined,
                endTime: undefined,
              })
            }
          />
        </div>

        {/* 1. Per-Day Pace Preset (Collapsed by default, shows active inherited preset) */}
        <CollapsibleCriteriaSection
          title={tx(
            `Preset Ritmo — Giorno ${activeDay.dayNumber}`,
            `Pace Preset — Day ${activeDay.dayNumber}`
          )}
          icon={<Gauge className="w-3.5 h-3.5 text-blue-600" />}
          inheritanceState={isPacePresetCustomized ? 'customized' : 'inherited'}
          summary={activePresetSummary}
          defaultExpanded={false}
          headerActions={
            isPacePresetCustomized ? (
              <button
                type="button"
                onClick={() =>
                  onUpdateDayOverride(activeDay.dateIso, {
                    groupPace: undefined,
                    dailyPaceConfig: undefined,
                  })
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-600 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3 h-3" />
                <span>{tx('Eredita globale', 'Inherit global')}</span>
              </button>
            ) : undefined
          }
        >
          <div className="flex items-center gap-2 flex-wrap">
            {PACE_PRESETS.map((preset) => {
              const isSelectedPreset = dayPresetId === preset.id;
              const locPreset = localizePresetLabel(preset, lang);
              return (
                <button
                  key={`day-preset-${preset.id}`}
                  type="button"
                  aria-pressed={isSelectedPreset}
                  onClick={() => onApplyPresetToActiveDay(preset)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                    isSelectedPreset
                      ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                      : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
                  }`}
                >
                  {locPreset.name} ({locPreset.badge})
                </button>
              );
            })}
          </div>
        </CollapsibleCriteriaSection>

        {/* 2. Per-Day Flexible Routing Mode (Collapsed by default, shows inherited active modes) */}
        <CollapsibleCriteriaSection
          title={tx(
            `Modalità Spostamento — Giorno ${activeDay.dayNumber}`,
            `Routing Mode — Day ${activeDay.dayNumber}`
          )}
          icon={<Compass className="w-3.5 h-3.5 text-blue-600" />}
          inheritanceState={isRoutingCustomized ? 'customized' : 'inherited'}
          summary={summarizeRoutingOptions(dayEffective.allowedTransitOptions, lang)}
          defaultExpanded={false}
          headerActions={
            isRoutingCustomized ? (
              <button
                type="button"
                onClick={() =>
                  onUpdateDayOverride(activeDay.dateIso, {
                    allowedTransitOptions: undefined,
                    travelMode: undefined,
                  })
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-600 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3 h-3" />
                <span>{tx('Eredita globale', 'Inherit global')}</span>
              </button>
            ) : undefined
          }
        >
          <FlexibleRoutingSelector
            selectedOptions={dayEffective.allowedTransitOptions}
            compact
            hideHeader
            onChange={(nextOptions) =>
              onUpdateDayOverride(activeDay.dateIso, {
                allowedTransitOptions: nextOptions,
                travelMode: deriveTravelModeFromOptions(nextOptions),
              })
            }
          />
        </CollapsibleCriteriaSection>

        {/* 3. Per-Day Anchors (Collapsed by default, prominent +/-) */}
        <DailyAnchorsPanel
          scope="day"
          dayNumber={activeDay.dayNumber}
          resolved={dayEffective.anchors}
          rawConfig={config.dayOverrides?.[activeDay.dateIso]?.dailyAnchors}
          onChangeAnchors={(nextAnchors) =>
            onUpdateDayOverride(activeDay.dateIso, {
              dailyAnchors: nextAnchors,
            })
          }
          onOpenLocationPicker={onOpenDayAnchorPicker}
          onResetDayAnchors={() =>
            onUpdateDayOverride(activeDay.dateIso, {
              dailyAnchors: undefined,
            })
          }
        />

        {/* 4. Per-Day 7 Category Counters & Scheduled Meal Windows (Collapsed by default) */}
        <CollapsibleCriteriaSection
          title={tx(
            `Categorie di Visita & Fasce Pasti — Giorno ${activeDay.dayNumber}`,
            `Visit Categories & Meal Windows — Day ${activeDay.dayNumber}`
          )}
          icon={<LayoutGrid className="w-3.5 h-3.5 text-blue-600" />}
          inheritanceState={isCategoriesOrMealsCustomized ? 'customized' : 'inherited'}
          summary={formatCategoriesAndMealsSummary(
            dayEffective.dailyPaceConfig,
            dayMealsFlags,
            dayEffective.mealAvailability,
            lang
          )}
          defaultExpanded={false}
          headerActions={
            isCategoriesOrMealsCustomized ? (
              <button
                type="button"
                onClick={() =>
                  onUpdateDayOverride(activeDay.dateIso, {
                    dailyPaceConfig: undefined,
                    includeBreakfastWindow: undefined,
                    includeLunchWindow: undefined,
                    includeAperitivoWindow: undefined,
                    includeDinnerWindow: undefined,
                  })
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-600 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3 h-3" />
                <span>{tx('Eredita globale', 'Inherit global')}</span>
              </button>
            ) : undefined
          }
        >
          <CategoryCountersAndMealsGrid
            scopeLabel={`${tx('G', 'D')}${activeDay.dayNumber}`}
            paceConfig={dayEffective.dailyPaceConfig}
            meals={dayMealsFlags}
            mealAvailability={dayEffective.mealAvailability}
            startTime={dayEffective.startTime}
            endTime={dayEffective.endTime}
            onChangeCategory={onUpdateDayPaceCategory}
            onToggleMeal={(field, checked) =>
              onUpdateDayOverride(activeDay.dateIso, {
                [field]: checked,
              })
            }
          />
        </CollapsibleCriteriaSection>
      </div>
    </div>
  );
};
