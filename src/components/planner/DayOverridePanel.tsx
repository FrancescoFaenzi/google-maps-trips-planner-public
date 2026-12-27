import React from 'react';
import { Lock, Minus, Plus, RotateCcw, Sliders, Sparkles, Unlock } from 'lucide-react';
import { DailyPaceConfig, DayItinerary, DayOverrideConfig, TripConfig } from '../../types/trip';
import {
  PACE_PRESETS,
  ResolvedDayConfig,
  deriveTravelModeFromOptions,
} from '../../utils/tripOptimizer';
import { TimeWindowControl } from '../TimeWindowControl';
import { FlexibleRoutingSelector } from './FlexibleRoutingSelector';
import { AnchorSlotTarget, DailyAnchorsPanel } from '../DailyAnchorsPanel';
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
              'Modifica ritmo, categorie, fascia oraria, mezzi o pasti solo per questo giorno senza alterare gli altri.',
              'Adjust pace, categories, time window, transport, or meals for this day only without changing other days.'
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <button
            type="button"
            disabled={isDayLocked}
            onClick={onOptimizeActiveDay}
            className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg shadow-2xs transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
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

      {/* Per-Day Pace Preset Chips */}
      <div className="mt-3.5 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[11px] font-semibold text-slate-500">
            {tx(
              `Preset ritmo Giorno ${activeDay.dayNumber}:`,
              `Day ${activeDay.dayNumber} pace preset:`
            )}
          </span>
          {PACE_PRESETS.map((preset) => {
            const isSelectedPreset = dayPresetId === preset.id;
            const locPreset = localizePresetLabel(preset, lang);
            return (
              <button
                key={`day-preset-${preset.id}`}
                type="button"
                onClick={() => onApplyPresetToActiveDay(preset)}
                className={`px-2.5 py-1 text-xs font-semibold rounded-lg cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                  isSelectedPreset
                    ? 'bg-blue-600 text-white shadow-2xs'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                }`}
              >
                {locPreset.name}
              </button>
            );
          })}
        </div>
      </div>

      {/* Per-Day Flexible Routing Mode */}
      <div className="mt-3.5 pt-3.5 border-t border-slate-100">
        <FlexibleRoutingSelector
          label={tx(
            `Modalità Spostamento Giorno ${activeDay.dayNumber}`,
            `Day ${activeDay.dayNumber} Routing Mode`
          )}
          selectedOptions={dayEffective.allowedTransitOptions}
          compact
          onChange={(nextOptions) =>
            onUpdateDayOverride(activeDay.dateIso, {
              allowedTransitOptions: nextOptions,
              travelMode: deriveTravelModeFromOptions(nextOptions),
            })
          }
        />
      </div>

      {/* Per-Day Anchors */}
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

      {/* 7 Category Steppers Grid for Active Day */}
      <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
        {[
          {
            key: 'museumsPerDay' as const,
            emoji: '🏛️',
            label: tx('Musei', 'Museums'),
            sub: tx('Arte & Collezioni', 'Art & Collections'),
            dur: '~2h',
            color: 'text-purple-900',
            max: 4,
          },
          {
            key: 'monumentsPerDay' as const,
            emoji: '📸',
            label: tx('Monumenti', 'Monuments'),
            sub: tx('Luoghi storici', 'Historic Landmarks'),
            dur: '~1h',
            color: 'text-blue-900',
            max: 5,
          },
          {
            key: 'restaurantsPerDay' as const,
            emoji: '🍽️',
            label: tx('Ristoranti', 'Restaurants'),
            sub: tx('Pranzo & Cena', 'Lunch & Dinner'),
            dur: '~75m',
            color: 'text-emerald-900',
            max: 4,
          },
          {
            key: 'cafesPerDay' as const,
            emoji: '☕',
            label: tx('Caffè', 'Cafes'),
            sub: tx('Caffè & Pasticceria', 'Coffee & Pastries'),
            dur: '~35m',
            color: 'text-amber-900',
            max: 3,
          },
          {
            key: 'barsPerDay' as const,
            emoji: '🍷',
            label: tx('Bar & Vino', 'Drinks & Bars'),
            sub: tx('Vino & Aperitivo', 'Wine & Aperitivo'),
            dur: '~55m',
            color: 'text-rose-900',
            max: 3,
          },
          {
            key: 'shopsPerDay' as const,
            emoji: '🛍️',
            label: tx('Negozi', 'Shops'),
            sub: tx('Boutique & Mercati', 'Boutiques & Markets'),
            dur: '~60m',
            color: 'text-indigo-900',
            max: 3,
          },
          {
            key: 'naturePerDay' as const,
            emoji: '🌳',
            label: tx('Parchi', 'Parks'),
            sub: tx('Giardini & Panorami', 'Gardens & Overlooks'),
            dur: '~60m',
            color: 'text-teal-900',
            max: 3,
          },
        ].map((cat) => {
          const val = dayEffective.dailyPaceConfig[cat.key];
          return (
            <div
              key={cat.key}
              className="p-3 bg-white border border-slate-200 rounded-xl flex flex-col justify-between"
            >
              <div className="flex items-center justify-between text-xs text-slate-600 mb-1">
                <div className={`flex items-center gap-1 font-bold ${cat.color}`}>
                  <span>{cat.emoji}</span>
                  <span>{cat.label}</span>
                </div>
                <span className="text-[10px] text-slate-400">{cat.dur}</span>
              </div>
              <span className="text-[11px] text-slate-500 line-clamp-1 mb-2">{cat.sub}</span>
              <div className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-lg p-1">
                <button
                  type="button"
                  onClick={() => onUpdateDayPaceCategory(cat.key, -1, cat.max)}
                  disabled={val <= 0}
                  className="w-6 h-6 rounded flex items-center justify-center text-slate-600 hover:bg-white disabled:opacity-30 cursor-pointer"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <span className="font-mono font-bold text-sm text-slate-900 tabular-nums">
                  {val}
                </span>
                <button
                  type="button"
                  onClick={() => onUpdateDayPaceCategory(cat.key, 1, cat.max)}
                  disabled={val >= cat.max}
                  className="w-6 h-6 rounded flex items-center justify-center text-slate-600 hover:bg-white disabled:opacity-30 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Per-Day Scheduled Meal Windows */}
      <div className="mt-3.5 pt-3 border-t border-slate-200/70 flex flex-wrap items-center gap-3.5 text-xs font-semibold text-slate-700">
        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
          {tx('Fasce Pasti', 'Scheduled Meal Windows')} ({tx('G', 'D')}
          {activeDay.dayNumber}):
        </span>
        {(
          [
            {
              key: 'breakfast' as const,
              overrideField: 'includeBreakfastWindow' as const,
              checked: dayEffective.includeBreakfastWindow,
              available: dayEffective.mealAvailability.breakfast,
              label: tx('🥐 Colazione & Caffè (~08:30)', '🥐 Breakfast & Coffee (~08:30)'),
            },
            {
              key: 'lunch' as const,
              overrideField: 'includeLunchWindow' as const,
              checked: dayEffective.includeLunchWindow,
              available: dayEffective.mealAvailability.lunch,
              label: tx('🍽️ Pranzo (~12:30)', '🍽️ Midday Lunch (~12:30)'),
            },
            {
              key: 'aperitivo' as const,
              overrideField: 'includeAperitivoWindow' as const,
              checked: dayEffective.includeAperitivoWindow,
              available: dayEffective.mealAvailability.aperitivo,
              label: tx('🍷 Aperitivo & Drink (~17:45)', '🍷 Aperitivo & Drinks (~17:45)'),
            },
            {
              key: 'dinner' as const,
              overrideField: 'includeDinnerWindow' as const,
              checked: dayEffective.includeDinnerWindow,
              available: dayEffective.mealAvailability.dinner,
              label: tx('🍽️ Cena (~19:30)', '🍽️ Course Dinner (~19:30)'),
            },
          ] as const
        ).map((meal) => (
          <label
            key={meal.key}
            className={`flex items-center gap-1.5 ${
              meal.available
                ? 'cursor-pointer hover:text-slate-900'
                : 'opacity-55 cursor-not-allowed text-slate-400'
            }`}
            title={
              meal.available
                ? undefined
                : tx(
                    `Escluso automaticamente dalla fascia ${dayEffective.startTime}–${dayEffective.endTime}: si riattiverà se allarghi la fascia oraria.`,
                    `Automatically excluded by window ${dayEffective.startTime}–${dayEffective.endTime}: re-enables if you widen the time window.`
                  )
            }
          >
            <input
              type="checkbox"
              checked={meal.available ? meal.checked : false}
              disabled={!meal.available}
              onChange={(e) =>
                onUpdateDayOverride(activeDay.dateIso, {
                  [meal.overrideField]: e.target.checked,
                })
              }
              className="w-3.5 h-3.5 text-blue-600 rounded border-slate-300 cursor-pointer disabled:cursor-not-allowed"
            />
            <span>{meal.label}</span>
            {!meal.available && (
              <span className="text-[11px] font-normal text-slate-400">
                · {tx('Fuori fascia', 'Outside window')}
              </span>
            )}
          </label>
        ))}
      </div>
      </div>
    </div>
  );
};
