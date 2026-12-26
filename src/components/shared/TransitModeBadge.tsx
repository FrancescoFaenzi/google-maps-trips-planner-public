import React from 'react';
import { Footprints } from 'lucide-react';
import {
  ROUTE_LEGEND_COLORS,
  RouteVisualMode,
  computeReadableTextColor,
  getMapCompactModeLetter,
} from '../../utils/mapRoutes';

interface TransitModeBadgeProps {
  visualMode: RouteVisualMode;
  lineCode?: string | null;
  badgeLineColor?: string;
  badgeTextColor?: string;
  size?: 'sm' | 'map';
  title?: string;
  className?: string;
}

/**
 * Shared transport mode badge rendered identically across Map markers, Map route tooltips,
 * and Itinerary step rows:
 * - Walk: green circle with white Footprints icon
 * - Transit with line code: two-tone badge [M | 4], [B | 96], [T | C]
 * - Other modes (Taxi X, Car A, Flight V, or transit without line): single-letter mode badge
 */
export const TransitModeBadge: React.FC<TransitModeBadgeProps> = ({
  visualMode,
  lineCode,
  badgeLineColor,
  badgeTextColor,
  size = 'sm',
  title,
  className = '',
}) => {
  const modeColor = ROUTE_LEGEND_COLORS[visualMode] || '#2563EB';
  const compactLetter = getMapCompactModeLetter(visualMode);
  const cleanLine = typeof lineCode === 'string' ? lineCode.trim() : '';

  if (visualMode === 'walk' || !compactLetter) {
    if (size === 'map') {
      return (
        <span
          className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-white shadow-md border-2 border-white shrink-0 ${className}`}
          style={{ backgroundColor: modeColor }}
          title={title}
        >
          <Footprints className="w-3 h-3 text-white" />
        </span>
      );
    }
    return (
      <span
        className={`inline-flex items-center justify-center w-[22px] h-[22px] rounded-full text-white shrink-0 ${className}`}
        style={{ backgroundColor: modeColor }}
        title={title}
      >
        <Footprints className="w-3 h-3 text-white" />
      </span>
    );
  }

  if (cleanLine) {
    const lineBg = badgeLineColor || modeColor;
    const lineFg = computeReadableTextColor(lineBg, badgeTextColor);

    if (size === 'map') {
      return (
        <span
          className={`inline-flex items-stretch h-7 rounded-lg overflow-hidden border-2 border-white shadow-[0_2px_8px_rgba(15,23,42,0.38)] whitespace-nowrap shrink-0 ${className}`}
          title={title}
        >
          <span className="inline-flex items-center justify-center min-w-[22px] px-1.5 bg-slate-900 text-white font-sans text-xs font-extrabold leading-none">
            {compactLetter}
          </span>
          <span
            className="inline-flex items-center justify-center min-w-[26px] px-2 font-mono text-xs font-extrabold leading-none tracking-tight tabular-nums border-l border-white/25"
            style={{ backgroundColor: lineBg, color: lineFg }}
          >
            {cleanLine}
          </span>
        </span>
      );
    }

    return (
      <span
        className={`inline-flex items-stretch h-[22px] rounded-md overflow-hidden border border-slate-300/80 shadow-2xs whitespace-nowrap shrink-0 ${className}`}
        title={title}
      >
        <span className="inline-flex items-center justify-center min-w-[20px] px-1.5 bg-slate-900 text-white font-sans text-[11px] font-extrabold leading-none">
          {compactLetter}
        </span>
        <span
          className="inline-flex items-center justify-center min-w-[22px] px-1.5 font-mono text-[11px] font-extrabold leading-none tracking-tight tabular-nums"
          style={{ backgroundColor: lineBg, color: lineFg }}
        >
          {cleanLine}
        </span>
      </span>
    );
  }

  if (size === 'map') {
    return (
      <span
        className={`inline-flex items-center justify-center min-w-[26px] h-7 px-2 rounded-lg text-white font-sans text-xs font-extrabold leading-none shadow-[0_2px_8px_rgba(15,23,42,0.35)] border-2 border-white shrink-0 ${className}`}
        style={{ backgroundColor: modeColor }}
        title={title}
      >
        {compactLetter}
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center justify-center min-w-[22px] h-[22px] px-1.5 rounded-md text-white font-sans text-[11px] font-extrabold leading-none shrink-0 ${className}`}
      style={{ backgroundColor: modeColor }}
      title={title}
    >
      {compactLetter}
    </span>
  );
};
