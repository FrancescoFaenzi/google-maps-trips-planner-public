import React from 'react';
import { Check } from 'lucide-react';
import { HybridTransportOption } from '../../types/trip';
import { ALL_HYBRID_OPTIONS, MIX_WALK_METRO_OPTIONS } from '../../utils/tripOptimizer';
import {
  AppLanguage,
  localizeHybridOptionDesc,
  localizeHybridOptionLabel,
  useLanguage,
} from '../../i18n/LanguageContext';

function areSameOptionSets(a: HybridTransportOption[], b: HybridTransportOption[]): boolean {
  if (a.length !== b.length) return false;
  const setB = new Set(b);
  return a.every((x) => setB.has(x));
}

function summarizeRoutingOptions(options: HybridTransportOption[], lang: AppLanguage): string {
  const isEn = lang === 'en';
  if (areSameOptionSets(options, MIX_WALK_METRO_OPTIONS)) {
    return isEn ? 'Walk + Metro Mix' : 'Mix Piedi + Metro';
  }
  if (options.length === ALL_HYBRID_OPTIONS.length) {
    return isEn ? 'All modes' : 'Tutti i mezzi';
  }
  if (options.length === 1) {
    const found = ALL_HYBRID_OPTIONS.find((o) => o.id === options[0]);
    if (!found) return isEn ? '1 mode' : '1 mezzo';
    const lbl = localizeHybridOptionLabel(found.id, found.label, lang);
    return isEn ? `${lbl} only` : `Solo ${lbl}`;
  }
  return isEn ? `${options.length} active modes` : `${options.length} mezzi attivi`;
}

export interface FlexibleRoutingSelectorProps {
  label: string;
  selectedOptions: HybridTransportOption[];
  onChange: (nextOptions: HybridTransportOption[]) => void;
  compact?: boolean;
}

export const FlexibleRoutingSelector: React.FC<FlexibleRoutingSelectorProps> = ({
  label,
  selectedOptions,
  onChange,
  compact = false,
}) => {
  const { lang, tx } = useLanguage();
  const isMixWalkMetro = areSameOptionSets(selectedOptions, MIX_WALK_METRO_OPTIONS);
  const isAll = selectedOptions.length === ALL_HYBRID_OPTIONS.length;

  const toggleOption = (id: HybridTransportOption) => {
    const isChecked = selectedOptions.includes(id);
    const next = isChecked
      ? selectedOptions.filter((x) => x !== id)
      : [...selectedOptions, id];
    if (next.length > 0) {
      onChange(next);
    }
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
            {label}
          </span>
          <span className="text-[10px] font-bold text-blue-700 bg-blue-50 border border-blue-200 px-1.5 py-0.5 rounded">
            {summarizeRoutingOptions(selectedOptions, lang)}
          </span>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => onChange([...MIX_WALK_METRO_OPTIONS])}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
              isMixWalkMetro
                ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
            title={tx(
              'Preset consigliato urbano: passeggiate brevi a piedi e tratte più lunghe in Metro/Bus',
              'Recommended urban preset: short walks and longer legs by Metro/Bus'
            )}
          >
            🚶🚇 {tx('Mix Piedi + Metro', 'Walk + Metro Mix')}
          </button>
          <button
            type="button"
            onClick={() => onChange(ALL_HYBRID_OPTIONS.map((o) => o.id))}
            className={`px-2 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
              isAll
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
            title={tx(
              'Attiva tutte le opzioni di trasporto contemporaneamente',
              'Enable all transport options at once'
            )}
          >
            {tx('Tutti', 'All')}
          </button>
        </div>
      </div>

      <div
        className={
          compact
            ? 'flex items-center gap-1.5 flex-wrap'
            : 'grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2'
        }
      >
        {ALL_HYBRID_OPTIONS.map((opt) => {
          const isChecked = selectedOptions.includes(opt.id);
          const isLastActive = isChecked && selectedOptions.length === 1;
          const optLabel = localizeHybridOptionLabel(opt.id, opt.label, lang);
          const optDesc = localizeHybridOptionDesc(opt.id, opt.desc, lang);
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => toggleOption(opt.id)}
              title={
                isLastActive
                  ? tx(
                      `${optLabel} (almeno un mezzo deve restare attivo)`,
                      `${optLabel} (at least one transport mode must stay active)`
                    )
                  : tx(
                      `${optLabel}: ${optDesc} — clicca per attivare/disattivare (standalone o combinato)`,
                      `${optLabel}: ${optDesc} — click to toggle (standalone or combined)`
                    )
              }
              className={
                compact
                  ? `px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                      isChecked
                        ? 'bg-blue-50 border-blue-400 text-blue-900 shadow-2xs'
                        : 'bg-white border-slate-200 text-slate-400 hover:text-slate-600 hover:border-slate-300'
                    }`
                  : `p-2 rounded-xl border text-xs text-left cursor-pointer transition-all flex items-center justify-between gap-1.5 ${
                      isChecked
                        ? 'bg-blue-50/80 border-blue-400 text-blue-900 shadow-2xs'
                        : 'bg-white border-slate-200 text-slate-400 hover:border-slate-300 hover:text-slate-600'
                    }`
              }
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-sm leading-none">{opt.icon}</span>
                <span className="font-bold text-[11px] truncate">{optLabel}</span>
              </div>
              {!compact && (
                <span
                  className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                    isChecked
                      ? 'bg-blue-600 border-blue-600 text-white'
                      : 'bg-white border-slate-300 text-transparent'
                  }`}
                >
                  <Check className="w-3 h-3" />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};
