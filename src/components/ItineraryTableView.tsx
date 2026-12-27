import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Columns3,
  Download,
  ExternalLink,
  Lock,
  Search,
  Star,
  Table2,
  X,
} from 'lucide-react';
import { DayItinerary, GroupMember, TripConfig } from '../types/trip';
import { useLanguage } from '../i18n/LanguageContext';
import { downloadFile } from '../utils/calendarExport';
import {
  DEFAULT_VISIBLE_TABLE_COLUMNS,
  ITINERARY_TABLE_COLUMNS,
  TableColumnId,
  buildItineraryTableRows,
  generateItineraryCsv,
} from '../utils/itineraryCsvExport';
import { isDayDateLocked } from '../utils/fixedStops';

interface ItineraryTableViewProps {
  itineraries: DayItinerary[];
  config: TripConfig;
  members: GroupMember[];
  visibleColumns: TableColumnId[];
  onChangeVisibleColumns: (cols: TableColumnId[]) => void;
  onJumpToItineraryStop: (dayNumber: number, placeId: string) => void;
}

export const ItineraryTableView: React.FC<ItineraryTableViewProps> = ({
  itineraries,
  config,
  members,
  visibleColumns,
  onChangeVisibleColumns,
  onJumpToItineraryStop,
}) => {
  const { lang, tx } = useLanguage();
  const [dayFilter, setDayFilter] = useState<'all' | number>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showColumnMenu, setShowColumnMenu] = useState<boolean>(false);
  const columnMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!showColumnMenu) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (columnMenuRef.current && !columnMenuRef.current.contains(e.target as Node)) {
        setShowColumnMenu(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowColumnMenu(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showColumnMenu]);

  useEffect(() => {
    if (
      dayFilter !== 'all' &&
      !itineraries.some((d) => d.dayNumber === dayFilter)
    ) {
      setDayFilter('all');
    }
  }, [dayFilter, itineraries]);

  const allRows = useMemo(
    () => buildItineraryTableRows(itineraries, config, members, lang),
    [itineraries, config, members, lang]
  );

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allRows.filter((row) => {
      if (dayFilter !== 'all' && row.dayNumber !== dayFilter) return false;
      if (!q) return true;
      return (
        row.cells.title.toLowerCase().includes(q) ||
        row.cells.neighborhood.toLowerCase().includes(q) ||
        row.cells.category.toLowerCase().includes(q) ||
        row.cells.address.toLowerCase().includes(q) ||
        row.cells.note.toLowerCase().includes(q) ||
        row.cells.date.toLowerCase().includes(q)
      );
    });
  }, [allRows, dayFilter, searchQuery]);

  const activeColumns = useMemo(() => {
    const visibleSet = new Set(visibleColumns);
    const ordered = ITINERARY_TABLE_COLUMNS.filter((c) => visibleSet.has(c.id));
    return ordered.length > 0
      ? ordered
      : ITINERARY_TABLE_COLUMNS.filter((c) => c.defaultVisible);
  }, [visibleColumns]);

  const summaryStats = useMemo(() => {
    let sightseeingStops = 0;
    let totalVisitMins = 0;
    let totalDistanceMeters = 0;
    let lockedDaysCount = 0;

    for (const day of itineraries) {
      if (isDayDateLocked(config.lockedDayDates, day.dateIso)) {
        lockedDaysCount++;
      }
      totalDistanceMeters += day.totalDistanceMeters || 0;
      for (const stop of day.stops) {
        if (stop.removedState || stop.anchorKind) continue;
        sightseeingStops++;
        totalVisitMins += stop.durationMinutes || 0;
      }
    }

    return {
      daysCount: itineraries.length,
      sightseeingStops,
      totalVisitHours: (totalVisitMins / 60).toFixed(1),
      totalDistanceKm: (totalDistanceMeters / 1000).toFixed(1),
      lockedDaysCount,
    };
  }, [itineraries, config.lockedDayDates]);

  const toggleColumn = (colId: TableColumnId) => {
    const isVisible = visibleColumns.includes(colId);
    if (isVisible) {
      if (visibleColumns.length <= 1) return; // Always keep at least 1 column visible
      onChangeVisibleColumns(visibleColumns.filter((id) => id !== colId));
    } else {
      const nextSet = new Set([...visibleColumns, colId]);
      const ordered = ITINERARY_TABLE_COLUMNS.filter((c) => nextSet.has(c.id)).map(
        (c) => c.id
      );
      onChangeVisibleColumns(ordered);
    }
  };

  const handleExportCsv = () => {
    const csv = generateItineraryCsv(itineraries, config, members, lang);
    const slug = (config.destination || 'itinerario')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40);
    const dateStamp = config.startDate || new Date().toISOString().slice(0, 10);
    downloadFile(
      csv,
      `itinerario-${slug || 'viaggio'}-${dateStamp}.csv`,
      'text/csv;charset=utf-8'
    );
  };

  return (
    <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-5 flex-1 flex flex-col gap-4">
      {/* Header + Compact Summary Strip */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
                <Table2 className="w-4.5 h-4.5" />
              </div>
              <div className="min-w-0">
                <h1 className="text-base sm:text-lg font-extrabold text-slate-900 tracking-tight truncate">
                  {tx('Tabella riepilogo itinerario', 'Itinerary Summary Table')}
                </h1>
                <p className="text-xs text-slate-500 truncate">
                  {config.destination} · {config.startDate} → {config.endDate}
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-xs">
            <div className="px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-slate-800 font-semibold tabular-nums">
              <span className="font-mono font-extrabold text-slate-950">
                {summaryStats.daysCount}
              </span>{' '}
              {tx('giorni', 'days')}
            </div>
            <div className="px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-slate-800 font-semibold tabular-nums">
              <span className="font-mono font-extrabold text-slate-950">
                {summaryStats.sightseeingStops}
              </span>{' '}
              {tx('tappe', 'stops')}
            </div>
            <div className="px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-slate-800 font-semibold tabular-nums">
              <span className="font-mono font-extrabold text-slate-950">
                {summaryStats.totalVisitHours}h
              </span>{' '}
              {tx('visite', 'visits')}
            </div>
            <div className="px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-slate-800 font-semibold tabular-nums">
              <span className="font-mono font-extrabold text-slate-950">
                {summaryStats.totalDistanceKm} km
              </span>
            </div>
            {summaryStats.lockedDaysCount > 0 && (
              <div className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 text-white font-semibold tabular-nums">
                <Lock className="w-3 h-3" />
                <span>
                  {summaryStats.lockedDaysCount}{' '}
                  {tx(
                    summaryStats.lockedDaysCount === 1 ? 'giorno bloccato' : 'giorni bloccati',
                    summaryStats.lockedDaysCount === 1 ? 'locked day' : 'locked days'
                  )}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Controls Bar: Day filter, Search, Column Picker, CSV Export */}
        <div className="mt-4 pt-4 border-t border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
            <select
              value={dayFilter === 'all' ? 'all' : String(dayFilter)}
              onChange={(e) =>
                setDayFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))
              }
              aria-label={tx('Filtra per giorno', 'Filter by day')}
              className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-800 focus:outline-none focus:border-blue-500"
            >
              <option value="all">
                {tx(
                  `Tutti i giorni (${itineraries.length})`,
                  `All days (${itineraries.length})`
                )}
              </option>
              {itineraries.map((day) => {
                const locked = isDayDateLocked(config.lockedDayDates, day.dateIso);
                return (
                  <option key={day.dayNumber} value={day.dayNumber}>
                    {tx(`G${day.dayNumber}`, `D${day.dayNumber}`)} · {day.date}
                    {locked ? (lang === 'en' ? ' (Locked)' : ' (Bloccata)') : ''}
                  </option>
                );
              })}
            </select>

            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={tx(
                  'Cerca tappa, quartiere, categoria, nota...',
                  'Search stop, neighborhood, category, note...'
                )}
                className="w-full pl-8 pr-7 py-2 rounded-xl border border-slate-300 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label={tx('Pulisci ricerca', 'Clear search')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {/* Persistent Column Selector */}
            <div className="relative" ref={columnMenuRef}>
              <button
                type="button"
                onClick={() => setShowColumnMenu((prev) => !prev)}
                aria-expanded={showColumnMenu}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-800 cursor-pointer transition-colors"
              >
                <Columns3 className="w-3.5 h-3.5 text-blue-600" />
                <span>
                  {tx(
                    `Colonne (${activeColumns.length}/${ITINERARY_TABLE_COLUMNS.length})`,
                    `Columns (${activeColumns.length}/${ITINERARY_TABLE_COLUMNS.length})`
                  )}
                </span>
              </button>

              {showColumnMenu && (
                <div className="absolute right-0 mt-1.5 w-64 rounded-xl bg-white border border-slate-200 shadow-xl z-30 p-3">
                  <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      {tx('Colonne visibili', 'Visible columns')}
                    </span>
                    <div className="flex items-center gap-1.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() =>
                          onChangeVisibleColumns(ITINERARY_TABLE_COLUMNS.map((c) => c.id))
                        }
                        className="font-semibold text-blue-600 hover:text-blue-800 cursor-pointer"
                      >
                        {tx('Tutte', 'All')}
                      </button>
                      <span className="text-slate-300">·</span>
                      <button
                        type="button"
                        onClick={() =>
                          onChangeVisibleColumns([...DEFAULT_VISIBLE_TABLE_COLUMNS])
                        }
                        className="font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                      >
                        {tx('Predefinite', 'Default')}
                      </button>
                    </div>
                  </div>
                  <div className="max-h-72 overflow-y-auto space-y-1 pr-1">
                    {ITINERARY_TABLE_COLUMNS.map((col) => {
                      const checked = visibleColumns.includes(col.id);
                      const isLastRemaining = checked && visibleColumns.length <= 1;
                      return (
                        <label
                          key={col.id}
                          className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-xs select-none ${
                            isLastRemaining
                              ? 'opacity-60 cursor-not-allowed'
                              : 'hover:bg-slate-50 cursor-pointer'
                          }`}
                        >
                          <span className="font-medium text-slate-800">
                            {lang === 'en' ? col.labelEn : col.labelIt}
                          </span>
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={isLastRemaining}
                            onChange={() => toggleColumn(col.id)}
                            className="sr-only"
                          />
                          <span
                            className={`w-4 h-4 rounded flex items-center justify-center border transition-colors ${
                              checked
                                ? 'bg-blue-600 border-blue-600 text-white'
                                : 'bg-white border-slate-300 text-transparent'
                            }`}
                          >
                            <Check className="w-3 h-3" />
                          </span>
                        </label>
                      );
                    })}
                  </div>
                  <p className="mt-2 pt-2 border-t border-slate-100 text-[10px] text-slate-500 leading-snug">
                    {tx(
                      'La scelta rimane salvata tra le schermate (si azzera solo con Ripristina tutto).',
                      'Column selection persists across tabs (resets only on global reset).'
                    )}
                  </p>
                </div>
              )}
            </div>

            {/* CSV Export ONLY — always exports all complete columns */}
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={allRows.length === 0}
              title={tx(
                'Esporta CSV completo con tutte le colonne (anche quelle nascoste a schermo)',
                'Export complete CSV with all columns (including columns hidden on screen)'
              )}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold cursor-pointer transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{tx('Esporta CSV', 'Export CSV')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Vertically Scrollable Summary Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden flex-1 flex flex-col">
        {filteredRows.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            {allRows.length === 0
              ? tx(
                  'Nessuna tappa pianificata nell’itinerario corrente.',
                  'No stops scheduled in the current itinerary.'
                )
              : tx(
                  'Nessuna tappa corrisponde ai filtri selezionati.',
                  'No stops match the selected filters.'
                )}
          </div>
        ) : (
          <div className="max-h-[calc(100vh-300px)] min-h-[380px] overflow-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 bg-slate-100/95 backdrop-blur-xs border-b border-slate-300 text-slate-700">
                <tr>
                  {activeColumns.map((col) => (
                    <th
                      key={col.id}
                      scope="col"
                      className="px-3.5 py-2.5 font-extrabold uppercase tracking-wider text-[11px] whitespace-nowrap"
                    >
                      {lang === 'en' ? col.labelEn : col.labelIt}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredRows.map((row, rowIdx) => {
                  const prevRow = rowIdx > 0 ? filteredRows[rowIdx - 1] : null;
                  const isNewDayBoundary =
                    prevRow !== null && prevRow.dayNumber !== row.dayNumber;
                  return (
                    <tr
                      key={row.rowKey}
                      className={`${
                        isNewDayBoundary ? 'border-t-2 border-slate-300' : ''
                      } ${
                        row.isAnchor
                          ? 'bg-slate-50/90 text-slate-600'
                          : rowIdx % 2 === 1
                          ? 'bg-slate-50/35 hover:bg-blue-50/40'
                          : 'bg-white hover:bg-blue-50/40'
                      } transition-colors`}
                    >
                      {activeColumns.map((col) => {
                        const value = row.cells[col.id];
                        if (col.id === 'day') {
                          return (
                            <td
                              key={col.id}
                              className="px-3.5 py-2.5 whitespace-nowrap font-mono font-extrabold text-slate-900 tabular-nums"
                            >
                              <span className="inline-flex items-center gap-1">
                                <span>{value}</span>
                                {row.dayLocked && (
                                  <Lock
                                    className="w-3 h-3 text-slate-700"
                                    aria-label={tx('Giornata bloccata', 'Locked day')}
                                  />
                                )}
                              </span>
                            </td>
                          );
                        }
                        if (col.id === 'title') {
                          return (
                            <td key={col.id} className="px-3.5 py-2.5 min-w-[190px] max-w-[300px]">
                              <div className="flex items-center gap-1.5">
                                {row.isAnchor ? (
                                  <span className="font-semibold text-slate-700 truncate">
                                    {value}
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onJumpToItineraryStop(row.dayNumber, row.placeId)
                                    }
                                    className="text-left font-bold text-slate-900 hover:text-blue-700 hover:underline cursor-pointer truncate"
                                    title={tx(
                                      'Apri questa tappa in Itinerario',
                                      'Open this stop in Itinerary'
                                    )}
                                  >
                                    {value}
                                  </button>
                                )}
                                {row.isMustSee && (
                                  <Star className="w-3 h-3 text-emerald-600 fill-emerald-600 shrink-0" />
                                )}
                              </div>
                            </td>
                          );
                        }
                        if (col.id === 'duration') {
                          return (
                            <td
                              key={col.id}
                              className="px-3.5 py-2.5 whitespace-nowrap font-mono font-semibold text-slate-800 tabular-nums"
                            >
                              <span className="inline-flex items-center gap-1">
                                <span>{value}</span>
                                {row.isDurationLocked && (
                                  <Lock
                                    className="w-3 h-3 text-indigo-600"
                                    aria-label={tx('Durata bloccata', 'Locked duration')}
                                  />
                                )}
                              </span>
                            </td>
                          );
                        }
                        if (col.id === 'fixedBooking') {
                          return (
                            <td key={col.id} className="px-3.5 py-2.5 whitespace-nowrap">
                              {row.isFixed ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-900 font-semibold text-[11px]">
                                  <Lock className="w-3 h-3" />
                                  <span>{value}</span>
                                </span>
                              ) : (
                                <span className="text-slate-500">{value}</span>
                              )}
                            </td>
                          );
                        }
                        if (col.id === 'mapsUrl') {
                          return (
                            <td key={col.id} className="px-3.5 py-2.5 whitespace-nowrap">
                              <a
                                href={row.mapsUrlRaw}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-blue-600 hover:text-blue-800 font-semibold"
                              >
                                <span>Maps</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            </td>
                          );
                        }
                        return (
                          <td
                            key={col.id}
                            className={`px-3.5 py-2.5 ${
                              col.mono
                                ? 'font-mono tabular-nums whitespace-nowrap text-slate-800'
                                : col.id === 'address' || col.id === 'note'
                                ? 'min-w-[160px] max-w-[260px] text-slate-600'
                                : 'whitespace-nowrap text-slate-700'
                            }`}
                          >
                            {value}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Footer note reminding CSV exports all columns */}
        <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
          <span className="tabular-nums">
            {tx(
              `Visualizzate ${filteredRows.length} righe su ${allRows.length} · ${activeColumns.length} colonne visibili`,
              `Showing ${filteredRows.length} of ${allRows.length} rows · ${activeColumns.length} visible columns`
            )}
          </span>
          <span>
            {tx(
              'L’esportazione CSV include sempre tutte le 17 colonne complete (compatibile con Excel e Google Sheets).',
              'CSV export always includes all 17 complete columns (ready for Excel and Google Sheets).'
            )}
          </span>
        </div>
      </div>
    </div>
  );
};
