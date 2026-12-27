import React, { useState } from 'react';
import {
  Clock,
  Coffee,
  Flag,
  Home,
  MapPin,
  Minus,
  Plus,
  RotateCcw,
  Sunrise,
  X,
} from 'lucide-react';
import { AnchorLocation, DailyAnchorsConfig } from '../types/trip';
import {
  ResolvedDailyAnchors,
  formatAnchorsSummary,
} from '../utils/anchors';
import { useLanguage } from '../i18n/LanguageContext';

export type AnchorSlotTarget = 'base' | 'start' | 'midday' | 'end';

interface DailyAnchorsPanelProps {
  scope: 'global' | 'day';
  dayNumber?: number;
  resolved: ResolvedDailyAnchors;
  rawConfig?: DailyAnchorsConfig;
  onChangeAnchors: (next: DailyAnchorsConfig) => void;
  onOpenLocationPicker: (slot: AnchorSlotTarget) => void;
  onResetDayAnchors?: () => void;
}

const DURATION_PRESETS = [45, 60, 90, 120];

export const DailyAnchorsPanel: React.FC<DailyAnchorsPanelProps> = ({
  scope,
  dayNumber,
  resolved,
  rawConfig,
  onChangeAnchors,
  onOpenLocationPicker,
  onResetDayAnchors,
}) => {
  const { lang, tx } = useLanguage();
  const [isExpanded, setIsExpanded] = useState<boolean>(scope === 'global');

  const cur: DailyAnchorsConfig = rawConfig || {};

  const handleClearBase = () => {
    if (scope === 'global') {
      const next: DailyAnchorsConfig = {
        ...cur,
        baseLocation: null,
        startEnabled: cur.startLocation ? cur.startEnabled : false,
        endEnabled: cur.endLocation ? cur.endEnabled : false,
        middayBreak: cur.middayBreak
          ? {
              ...cur.middayBreak,
              enabled: cur.middayBreak.location ? cur.middayBreak.enabled : false,
            }
          : undefined,
      };
      onChangeAnchors(next);
    } else {
      onChangeAnchors({
        ...cur,
        baseLocation: null,
        startLocation: null,
        endLocation: null,
        startEnabled: false,
        endEnabled: false,
        middayBreak: {
          ...(cur.middayBreak || {}),
          enabled: false,
          location: null,
        },
      });
    }
  };

  const handleToggleStart = (enabled: boolean) => {
    if (enabled && !resolved.startLocation && !resolved.baseLocation) {
      onOpenLocationPicker('start');
      return;
    }
    onChangeAnchors({
      ...cur,
      startEnabled: enabled,
    });
  };

  const handleToggleEnd = (enabled: boolean) => {
    if (enabled && !resolved.endLocation && !resolved.baseLocation) {
      onOpenLocationPicker('end');
      return;
    }
    onChangeAnchors({
      ...cur,
      endEnabled: enabled,
    });
  };

  const handleToggleMidday = (enabled: boolean) => {
    if (enabled && !resolved.middayBreak.location && !resolved.baseLocation) {
      onOpenLocationPicker('midday');
      return;
    }
    onChangeAnchors({
      ...cur,
      middayBreak: {
        ...(cur.middayBreak || {}),
        enabled,
        targetTime: cur.middayBreak?.targetTime || resolved.middayBreak.targetTime,
        durationMinutes: cur.middayBreak?.durationMinutes ?? resolved.middayBreak.durationMinutes,
      },
    });
  };

  const handleMiddayTimeChange = (targetTime: string) => {
    if (!targetTime) return;
    onChangeAnchors({
      ...cur,
      middayBreak: {
        ...(cur.middayBreak || {}),
        enabled: true,
        targetTime,
        durationMinutes: cur.middayBreak?.durationMinutes ?? resolved.middayBreak.durationMinutes,
      },
    });
  };

  const handleMiddayDurationChange = (nextDuration: number) => {
    const clamped = Math.max(15, Math.min(240, nextDuration));
    onChangeAnchors({
      ...cur,
      middayBreak: {
        ...(cur.middayBreak || {}),
        enabled: true,
        targetTime: cur.middayBreak?.targetTime || resolved.middayBreak.targetTime,
        durationMinutes: clamped,
      },
    });
  };

  const handleUseBaseForSlot = (slot: 'start' | 'midday' | 'end') => {
    if (slot === 'start') {
      onChangeAnchors({ ...cur, startLocation: null });
    } else if (slot === 'end') {
      onChangeAnchors({ ...cur, endLocation: null });
    } else {
      onChangeAnchors({
        ...cur,
        middayBreak: {
          ...(cur.middayBreak || {}),
          location: null,
        },
      });
    }
  };

  const renderLocationLine = (loc: AnchorLocation | null, usesBase: boolean) => {
    if (!loc) {
      return (
        <span className="text-[11px] text-slate-400 italic">
          {tx('Nessun luogo selezionato', 'No location selected')}
        </span>
      );
    }
    return (
      <div className="min-w-0">
        <div className="text-xs font-bold text-slate-900 truncate" title={loc.label}>
          {loc.label}
        </div>
        <div className="text-[11px] text-slate-500 truncate" title={loc.address}>
          {usesBase && resolved.baseLocation ? tx('Usa base · ', 'Uses base · ') : ''}
          {loc.address}
        </div>
      </div>
    );
  };

  const summaryText =
    lang === 'it'
      ? formatAnchorsSummary(resolved)
      : (() => {
          const parts: string[] = [];
          if (resolved.startEnabled && resolved.startLocation) {
            parts.push(`Start: ${resolved.startLocation.label}`);
          }
          if (resolved.middayBreak.enabled && resolved.middayBreak.location) {
            parts.push(
              `Break ${resolved.middayBreak.targetTime} (${resolved.middayBreak.durationMinutes}m): ${resolved.middayBreak.location.label}`
            );
          }
          if (resolved.endEnabled && resolved.endLocation) {
            parts.push(`Return: ${resolved.endLocation.label}`);
          }
          if (parts.length === 0) return 'No base or return set';
          return parts.join(' · ');
        })();

  return (
    <div className="mt-3.5 pt-3.5 border-t border-slate-200/75">
      {/* Header Strip with Prominent +/- Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setIsExpanded((v) => !v)}
          aria-expanded={isExpanded}
          className="flex items-center gap-2.5 text-left cursor-pointer group min-w-0 flex-1"
        >
          <span
            aria-hidden="true"
            className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 transition-colors shadow-2xs ${
              isExpanded
                ? 'bg-slate-900 text-white border-slate-900 group-hover:bg-slate-800'
                : 'bg-white text-slate-800 border-slate-300 group-hover:border-blue-500 group-hover:text-blue-700 group-hover:bg-blue-50/70'
            }`}
            title={isExpanded ? tx('Chiudi sezione', 'Collapse section') : tx('Apri sezione', 'Expand section')}
          >
            {isExpanded ? (
              <Minus className="w-4 h-4 stroke-[2.5]" />
            ) : (
              <Plus className="w-4 h-4 stroke-[2.5]" />
            )}
          </span>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <Home className="w-3.5 h-3.5 text-slate-700 shrink-0" />
              <span className="text-xs font-bold text-slate-800 group-hover:text-slate-950 transition-colors">
                {scope === 'global'
                  ? tx(
                      'Base del Soggiorno, Sosta & Rientro (Globale · ereditato dai giorni)',
                      'Stay Base, Midday Break & Return (Global · inherited by days)'
                    )
                  : tx(
                      `Partenza, Sosta & Rientro — Giorno ${dayNumber}`,
                      `Start, Break & Return — Day ${dayNumber}`
                    )}
              </span>
              {scope === 'day' && (
                <span
                  className={`text-[11px] font-semibold ${
                    resolved.hasDayAnchorOverride ? 'text-amber-800 font-bold' : 'text-blue-700'
                  }`}
                >
                  ·{' '}
                  {resolved.hasDayAnchorOverride
                    ? tx('Personalizzato', 'Customized')
                    : tx('Ereditato dal Globale', 'Inherited from Global')}
                </span>
              )}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-600 leading-snug truncate">
              {summaryText}
            </div>
          </div>
        </button>

        {scope === 'day' && resolved.hasDayAnchorOverride && onResetDayAnchors && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onResetDayAnchors}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-600 cursor-pointer whitespace-nowrap"
              title={tx(
                'Ripristina solo i punti base di questo giorno ai valori globali',
                'Reset only this day’s base anchors to global settings'
              )}
            >
              <RotateCcw className="w-3 h-3" />
              <span>{tx('Eredita base globale', 'Inherit global base')}</span>
            </button>
          </div>
        )}
      </div>

      {isExpanded && (
        <div className="mt-3 space-y-3">
          {/* Primary Base Row */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
                <Home className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  {tx(
                    'Base unica predefinita (Hotel / Abitazione)',
                    'Default stay base (Hotel / Accommodation)'
                  )}
                </div>
                {resolved.baseLocation ? (
                  <div className="flex items-baseline gap-1.5 flex-wrap">
                    <span className="text-xs font-bold text-slate-900 truncate">
                      {resolved.baseLocation.label}
                    </span>
                    <span className="text-[11px] text-slate-500 truncate">
                      · {resolved.baseLocation.address}
                    </span>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">
                    {tx(
                      'Non impostata — seleziona hotel o casa per attivare automaticamente partenza e rientro.',
                      'Not set — select your hotel or home to automatically enable start and return.'
                    )}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => onOpenLocationPicker('base')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-xs font-semibold text-slate-800 cursor-pointer transition-colors"
              >
                <MapPin className="w-3.5 h-3.5 text-blue-600" />
                <span>
                  {resolved.baseLocation
                    ? tx('Cambia base', 'Change base')
                    : tx('Imposta base', 'Set base')}
                </span>
              </button>
              {resolved.baseLocation && (
                <button
                  type="button"
                  onClick={handleClearBase}
                  className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 hover:border-rose-200 text-slate-400 hover:text-rose-600 cursor-pointer transition-colors"
                  title={tx('Rimuovi base', 'Remove base')}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* 3 Independent Slot Controls (Morning Start, Midday Break, Evening Return) */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-2.5">
            {/* 1. Morning Start */}
            <div
              className={`rounded-xl border p-3 flex flex-col justify-between gap-2.5 transition-colors ${
                resolved.startEnabled
                  ? 'bg-white border-slate-200'
                  : 'bg-slate-50/40 border-slate-200/70'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={resolved.startEnabled}
                      onChange={(e) => handleToggleStart(e.target.checked)}
                      className="w-3.5 h-3.5 rounded border-slate-300 text-blue-600 cursor-pointer"
                    />
                    <Sunrise className="w-3.5 h-3.5 text-emerald-600" />
                    <span className="text-xs font-bold text-slate-800">
                      {tx('Partenza al mattino', 'Morning start')}
                    </span>
                  </label>
                </div>
                {renderLocationLine(resolved.startLocation, resolved.startUsesBase)}
              </div>

              <div className="flex items-center gap-2 pt-1.5 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => onOpenLocationPicker('start')}
                  className="text-[11px] font-semibold text-blue-700 hover:text-blue-900 hover:underline cursor-pointer"
                >
                  {resolved.startLocation
                    ? tx('Cambia luogo', 'Change location')
                    : tx('Scegli luogo', 'Choose location')}
                </button>
                {!resolved.startUsesBase && resolved.baseLocation && (
                  <button
                    type="button"
                    onClick={() => handleUseBaseForSlot('start')}
                    className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 ml-auto cursor-pointer"
                  >
                    {tx('Usa base', 'Use base')}
                  </button>
                )}
              </div>
            </div>

            {/* 2. Optional Midday Break */}
            <div
              className={`rounded-xl border p-3 flex flex-col justify-between gap-2.5 transition-colors ${
                resolved.middayBreak.enabled
                  ? 'bg-white border-blue-200'
                  : 'bg-slate-50/40 border-slate-200/70'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={resolved.middayBreak.enabled}
                      onChange={(e) => handleToggleMidday(e.target.checked)}
                      className="w-3.5 h-3.5 rounded border-slate-300 text-blue-600 cursor-pointer"
                    />
                    <Coffee className="w-3.5 h-3.5 text-indigo-600" />
                    <span className="text-xs font-bold text-slate-800">
                      {tx('Sosta intermedia', 'Midday break')}
                    </span>
                  </label>
                  <span className="text-[10px] font-semibold text-slate-400">
                    {tx('Opzionale', 'Optional')}
                  </span>
                </div>

                {renderLocationLine(resolved.middayBreak.location, resolved.middayBreak.usesBase)}

                {resolved.middayBreak.enabled && (
                  <div className="mt-2.5 pt-2 border-t border-slate-100 space-y-2">
                    <div className="flex items-center gap-2">
                      <div className="flex-1 min-w-0">
                        <label className="block text-[10px] font-bold uppercase text-slate-400 mb-0.5">
                          {tx('Orario target', 'Target time')}
                        </label>
                        <input
                          type="time"
                          value={resolved.middayBreak.targetTime}
                          onChange={(e) => handleMiddayTimeChange(e.target.value)}
                          className="w-full text-xs font-mono font-semibold tabular-nums px-2 py-1 border border-slate-200 rounded-lg bg-slate-50/60 focus:outline-none focus:border-blue-500"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-400 mb-0.5">
                          {tx('Durata', 'Duration')}
                        </label>
                        <div className="flex items-center gap-1 bg-slate-50 border border-slate-200 rounded-lg px-1 py-0.5">
                          <button
                            type="button"
                            onClick={() =>
                              handleMiddayDurationChange(resolved.middayBreak.durationMinutes - 15)
                            }
                            disabled={resolved.middayBreak.durationMinutes <= 15}
                            className="w-5 h-5 rounded flex items-center justify-center text-slate-600 hover:bg-white disabled:opacity-30 cursor-pointer"
                            title="-15 min"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="font-mono text-xs font-bold text-slate-900 tabular-nums px-1">
                            {resolved.middayBreak.durationMinutes}m
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              handleMiddayDurationChange(resolved.middayBreak.durationMinutes + 15)
                            }
                            disabled={resolved.middayBreak.durationMinutes >= 240}
                            className="w-5 h-5 rounded flex items-center justify-center text-slate-600 hover:bg-white disabled:opacity-30 cursor-pointer"
                            title="+15 min"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 flex-wrap">
                      <Clock className="w-3 h-3 text-slate-400 mr-0.5" />
                      {DURATION_PRESETS.map((mins) => (
                        <button
                          key={mins}
                          type="button"
                          onClick={() => handleMiddayDurationChange(mins)}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold border cursor-pointer transition-colors tabular-nums ${
                            resolved.middayBreak.durationMinutes === mins
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {mins}m
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 pt-1.5 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => onOpenLocationPicker('midday')}
                  className="text-[11px] font-semibold text-blue-700 hover:text-blue-900 hover:underline cursor-pointer"
                >
                  {resolved.middayBreak.location
                    ? tx('Cambia luogo', 'Change location')
                    : tx('Scegli luogo', 'Choose location')}
                </button>
                {!resolved.middayBreak.usesBase && resolved.baseLocation && (
                  <button
                    type="button"
                    onClick={() => handleUseBaseForSlot('midday')}
                    className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 ml-auto cursor-pointer"
                  >
                    {tx('Usa base', 'Use base')}
                  </button>
                )}
              </div>
            </div>

            {/* 3. Evening Return */}
            <div
              className={`rounded-xl border p-3 flex flex-col justify-between gap-2.5 transition-colors ${
                resolved.endEnabled
                  ? 'bg-white border-slate-200'
                  : 'bg-slate-50/40 border-slate-200/70'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={resolved.endEnabled}
                      onChange={(e) => handleToggleEnd(e.target.checked)}
                      className="w-3.5 h-3.5 rounded border-slate-300 text-blue-600 cursor-pointer"
                    />
                    <Flag className="w-3.5 h-3.5 text-slate-700" />
                    <span className="text-xs font-bold text-slate-800">
                      {tx('Rientro serale', 'Evening return')}
                    </span>
                  </label>
                </div>
                {renderLocationLine(resolved.endLocation, resolved.endUsesBase)}
              </div>

              <div className="flex items-center gap-2 pt-1.5 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => onOpenLocationPicker('end')}
                  className="text-[11px] font-semibold text-blue-700 hover:text-blue-900 hover:underline cursor-pointer"
                >
                  {resolved.endLocation
                    ? tx('Cambia luogo', 'Change location')
                    : tx('Scegli luogo', 'Choose location')}
                </button>
                {!resolved.endUsesBase && resolved.baseLocation && (
                  <button
                    type="button"
                    onClick={() => handleUseBaseForSlot('end')}
                    className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 ml-auto cursor-pointer"
                  >
                    {tx('Usa base', 'Use base')}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
