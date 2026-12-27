import React, { useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';

export interface CollapsibleCriteriaSectionProps {
  title: string;
  icon?: React.ReactNode;
  summary?: React.ReactNode;
  inheritanceState?: 'inherited' | 'customized';
  defaultExpanded?: boolean;
  expanded?: boolean;
  onExpandedChange?: (next: boolean) => void;
  headerActions?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

/**
 * Unified collapsible settings block with a prominent square "+" / "-" button
 * and an inline inherited-vs-customized summary so active values remain visible
 * even when collapsed.
 */
export const CollapsibleCriteriaSection: React.FC<CollapsibleCriteriaSectionProps> = ({
  title,
  icon,
  summary,
  inheritanceState,
  defaultExpanded = false,
  expanded: controlledExpanded,
  onExpandedChange,
  headerActions,
  className = '',
  children,
}) => {
  const { tx } = useLanguage();
  const [internalExpanded, setInternalExpanded] = useState<boolean>(defaultExpanded);
  const isExpanded = controlledExpanded !== undefined ? controlledExpanded : internalExpanded;

  const toggle = () => {
    const next = !isExpanded;
    if (controlledExpanded === undefined) {
      setInternalExpanded(next);
    }
    onExpandedChange?.(next);
  };

  return (
    <div className={`mt-3.5 pt-3.5 border-t border-slate-200/75 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={toggle}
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
              {icon && <span className="shrink-0">{icon}</span>}
              <span className="text-xs font-bold text-slate-800 group-hover:text-slate-950 transition-colors">
                {title}
              </span>
              {inheritanceState === 'customized' && (
                <span className="text-[11px] font-bold text-amber-800">
                  · {tx('Personalizzato', 'Customized')}
                </span>
              )}
              {inheritanceState === 'inherited' && (
                <span className="text-[11px] font-semibold text-blue-700">
                  · {tx('Ereditato dal Globale', 'Inherited from Global')}
                </span>
              )}
            </div>

            {summary && (
              <div className="mt-0.5 text-[11px] text-slate-600 leading-snug truncate">
                {summary}
              </div>
            )}
          </div>
        </button>

        {headerActions && (
          <div className="flex items-center gap-1.5 shrink-0">{headerActions}</div>
        )}
      </div>

      {isExpanded && <div className="mt-3">{children}</div>}
    </div>
  );
};
