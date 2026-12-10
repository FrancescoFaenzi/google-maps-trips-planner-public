import React from 'react';
import { Clock, RotateCcw, AlertTriangle } from 'lucide-react';
import {
  formatWindowDuration,
  isTimeInsideWindow,
  normalizeTimeWindow,
} from '../utils/timeWindow';
import { useLanguage } from '../i18n/LanguageContext';

interface TimeWindowControlProps {
  scope: 'global' | 'day';
  dayNumber?: number;
  startTime: string;
  endTime: string;
  /** True when scope === 'day' and this day overrides global startTime or endTime */
  isCustomizedForDay?: boolean;
  /** Optional midday break target time (HH:MM) to warn if it falls outside the window */
  activeMiddayBreakTime?: string | null;
  /** Whether evening return anchor is active (adds subtle clarifying copy) */
  hasEveningReturn?: boolean;
  onChange: (nextStart: string, nextEnd: string) => void;
  onResetToGlobal?: () => void;
}

export const TimeWindowControl: React.FC<TimeWindowControlProps> = ({
  scope,
  dayNumber,
  startTime,
  endTime,
  isCustomizedForDay = false,
  activeMiddayBreakTime,
  hasEveningReturn = false,
  onChange,
  onResetToGlobal,
}) => {
  const { lang, tx } = useLanguage();
  const normalized = normalizeTimeWindow(startTime, endTime);
  const durationLabel = formatWindowDuration(normalized.startTime, normalized.endTime);

  const middayOutsideWindow =
    Boolean(activeMiddayBreakTime) &&
    !isTimeInsideWindow(activeMiddayBreakTime!, normalized.startTime, normalized.endTime);

  const handleStartChange = (raw: string) => {
    if (!raw) return;
    const next = normalizeTimeWindow(raw, normalized.endTime, 'start');
    onChange(next.startTime, next.endTime);
  };

  const handleEndChange = (raw: string) => {
    if (!raw) return;
    const next = normalizeTimeWindow(normalized.startTime, raw, 'end');
    onChange(next.startTime, next.endTime);
  };

  const titleText =
    scope === 'global'
      ? tx('Fascia Oraria Globale', 'Global Time Window')
      : tx(`Fascia Oraria Giorno ${dayNumber ?? ''}`, `Day ${dayNumber ?? ''} Time Window`).trim();

  return (
    <div className="bg-slate-50/70 border border-slate-200 rounded-xl p-3.5">
      {/* Header Row: Title + Clean Unboxed Tabular Metadata + Optional Reset */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
            <Clock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <span>{titleText}</span>
          </span>
          <span className="text-slate-300" aria-hidden="true">
            ·
          </span>
          <span className="font-mono tabular-nums font-semibold text-slate-700">
            {durationLabel}
          </span>
          {scope === 'day' && (
            <>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <span
                className={
                  isCustomizedForDay
                    ? 'font-medium text-blue-700'
                    : 'text-slate-500'
                }
              >
                {isCustomizedForDay
                  ? tx('Personalizzata', 'Customized')
                  : tx('Ereditata da Globale', 'Inherited from Global')}
              </span>
            </>
          )}
          {hasEveningReturn && (
            <>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
                ·
              </span>
              <span className="text-slate-500 hidden sm:inline">
                {tx('Rientro serale incluso entro le', 'Evening return included by')}{' '}
                <span className="font-mono tabular-nums font-semibold text-slate-700">
                  {normalized.endTime}
                </span>
              </span>
            </>
          )}
        </div>

        {scope === 'day' && isCustomizedForDay && onResetToGlobal && (
          <button
            type="button"
            onClick={onResetToGlobal}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-blue-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            title={tx(
              'Riporta solo la fascia oraria di questo giorno ai valori globali',
              'Reset only this day’s time window to global settings'
            )}
          >
            <RotateCcw className="w-3 h-3" />
            <span>{tx('Usa fascia globale', 'Use global window')}</span>
          </button>
        )}
      </div>

      {/* Controls Row: Clean Da / A Time Inputs Only */}
      <div className="flex items-end gap-2.5 flex-wrap">
        <div className="w-32">
          <label
            htmlFor={`tw-start-${scope}-${dayNumber ?? 'global'}`}
            className="block text-xs font-medium text-slate-600 mb-1"
          >
            {tx('Da (inizio)', 'From (start)')}
          </label>
          <input
            id={`tw-start-${scope}-${dayNumber ?? 'global'}`}
            type="time"
            value={normalized.startTime}
            onChange={(e) => handleStartChange(e.target.value)}
            className="w-full h-9 text-sm font-mono tabular-nums font-semibold text-slate-900 px-2.5 border border-slate-200 rounded-lg bg-white hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-colors"
          />
        </div>

        <span className="pb-2 text-slate-400 font-mono text-sm select-none" aria-hidden="true">
          →
        </span>

        <div className="w-32">
          <label
            htmlFor={`tw-end-${scope}-${dayNumber ?? 'global'}`}
            className="block text-xs font-medium text-slate-600 mb-1"
          >
            {tx('A (fine)', 'To (end)')}
          </label>
          <input
            id={`tw-end-${scope}-${dayNumber ?? 'global'}`}
            type="time"
            value={normalized.endTime}
            onChange={(e) => handleEndChange(e.target.value)}
            className="w-full h-9 text-sm font-mono tabular-nums font-semibold text-slate-900 px-2.5 border border-slate-200 rounded-lg bg-white hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-colors"
          />
        </div>
      </div>

      {/* Inline Warning if Midday Break target falls outside the selected time window */}
      {middayOutsideWindow && activeMiddayBreakTime && (
        <div className="mt-2.5 flex items-center gap-1.5 text-xs text-amber-800">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
          <span>
            {lang === 'en' ? (
              <>
                Midday break set at{' '}
                <span className="font-mono tabular-nums font-semibold">{activeMiddayBreakTime}</span>{' '}
                falls outside the{' '}
                <span className="font-mono tabular-nums font-semibold">
                  {normalized.startTime}–{normalized.endTime}
                </span>{' '}
                window: it will be adjusted automatically inside the window.
              </>
            ) : (
              <>
                La sosta intermedia impostata alle{' '}
                <span className="font-mono tabular-nums font-semibold">{activeMiddayBreakTime}</span>{' '}
                cade fuori dalla fascia{' '}
                <span className="font-mono tabular-nums font-semibold">
                  {normalized.startTime}–{normalized.endTime}
                </span>
                : verrà adattata automaticamente all&apos;interno della finestra.
              </>
            )}
          </span>
        </div>
      )}
    </div>
  );
};
