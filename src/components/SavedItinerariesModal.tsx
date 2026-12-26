import React, { useState, useRef, useMemo } from 'react';
import {
  X,
  Bookmark,
  Calendar,
  Download,
  Upload,
  Trash2,
  Pencil,
  Check,
  Search,
  FolderOpen,
  ArrowRight,
  PlusCircle,
  AlertCircle,
  CheckCircle2,
  MapPin,
} from 'lucide-react';
import { DayItinerary, SavedDaySnapshot, SavedTripSnapshot } from '../types/trip';
import {
  formatLocalizedDateRange,
  formatLocalizedDayLabel,
  useLanguage,
} from '../i18n/LanguageContext';
import { localizeUnknownError } from '../shared/errorCodes';

export type DayReloadChoice =
  | { mode: 'standalone' }
  | { mode: 'replace'; targetDayIndex: number }
  | { mode: 'append' };

interface SavedItinerariesModalProps {
  isOpen: boolean;
  onClose: () => void;
  savedTrips: SavedTripSnapshot[];
  savedDays: SavedDaySnapshot[];
  currentItineraries: DayItinerary[];
  currentDestination: string;
  onLoadTrip: (trip: SavedTripSnapshot) => void;
  onLoadDay: (daySnapshot: SavedDaySnapshot, choice: DayReloadChoice) => void;
  onRenameTrip: (id: string, newName: string) => void;
  onRenameDay: (id: string, newName: string) => void;
  onDeleteTrip: (id: string) => void;
  onDeleteDay: (id: string) => void;
  onExportTripJson: (trip: SavedTripSnapshot) => void;
  onExportDayJson: (day: SavedDaySnapshot) => void;
  onImportJsonFile: (file: File) => Promise<{ kind: 'trip' | 'day'; name: string }>;
}

function formatSavedDate(iso: string, locale: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  return new Date(ts).toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const SavedItinerariesModal: React.FC<SavedItinerariesModalProps> = ({
  isOpen,
  onClose,
  savedTrips,
  savedDays,
  currentItineraries,
  currentDestination,
  onLoadTrip,
  onLoadDay,
  onRenameTrip,
  onRenameDay,
  onDeleteTrip,
  onDeleteDay,
  onExportTripJson,
  onExportDayJson,
  onImportJsonFile,
}) => {
  const { lang, locale, tx } = useLanguage();
  const [activeTab, setActiveTab] = useState<'trips' | 'days'>('trips');
  const [searchQuery, setSearchQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [pendingDayReload, setPendingDayReload] = useState<SavedDaySnapshot | null>(null);
  const [insertTarget, setInsertTarget] = useState<'append' | number>('append');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const filteredTrips = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return savedTrips;
    return savedTrips.filter((t) =>
      `${t.name} ${t.destination} ${t.note || ''}`.toLowerCase().includes(q)
    );
  }, [savedTrips, searchQuery]);

  const filteredDays = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return savedDays;
    return savedDays.filter((d) =>
      `${d.name} ${d.destination} ${d.day.title} ${d.note || ''}`.toLowerCase().includes(q)
    );
  }, [savedDays, searchQuery]);

  if (!isOpen) return null;

  const handleImportChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const res = await onImportJsonFile(file);
      setActiveTab(res.kind === 'trip' ? 'trips' : 'days');
      setFeedback({
        type: 'ok',
        text:
          res.kind === 'trip'
            ? tx(
                `Viaggio "${res.name}" importato nella libreria.`,
                `Trip "${res.name}" imported into library.`
              )
            : tx(
                `Giornata "${res.name}" importata nella libreria.`,
                `Day "${res.name}" imported into library.`
              ),
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: localizeUnknownError(err, lang, 'INVALID_BACKUP_FORMAT'),
      });
    }
  };

  const startRename = (id: string, currentName: string) => {
    setEditingId(id);
    setEditingName(currentName);
    setConfirmDeleteId(null);
  };

  const commitRename = (kind: 'trip' | 'day', id: string) => {
    const trimmed = editingName.trim();
    if (trimmed) {
      if (kind === 'trip') onRenameTrip(id, trimmed);
      else onRenameDay(id, trimmed);
    }
    setEditingId(null);
    setEditingName('');
  };

  const openDayReloadChoice = (daySnap: SavedDaySnapshot) => {
    setPendingDayReload(daySnap);
    setInsertTarget(currentItineraries.length > 0 ? 0 : 'append');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-3xl max-h-[86vh] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
              <Bookmark className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 truncate">
                {tx('Itinerari Salvati', 'Saved Itineraries')}
              </h2>
              <p className="text-xs text-slate-500 truncate">
                {tx(
                  'Archivio locale IndexedDB · Ricarica viaggi completi o singole giornate, oppure esporta/importa JSON.',
                  'Local IndexedDB archive · Reload full trips or single days, or export/import JSON.'
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={(e) => void handleImportChange(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{tx('Importa JSON', 'Import JSON')}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tabs & Search */}
        <div className="px-5 py-3 border-b border-slate-100 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-1 bg-slate-200/70 p-1 rounded-lg self-start">
            <button
              type="button"
              onClick={() => {
                setActiveTab('trips');
                setPendingDayReload(null);
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition-colors cursor-pointer ${
                activeTab === 'trips'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Bookmark className="w-3.5 h-3.5 text-blue-600" />
              <span>{tx('Viaggi Completi', 'Full Trips')}</span>
              <span className="font-mono text-[11px] tabular-nums text-slate-500">
                ({savedTrips.length})
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('days');
                setPendingDayReload(null);
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition-colors cursor-pointer ${
                activeTab === 'days'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Calendar className="w-3.5 h-3.5 text-emerald-600" />
              <span>{tx('Singole Giornate', 'Single Days')}</span>
              <span className="font-mono text-[11px] tabular-nums text-slate-500">
                ({savedDays.length})
              </span>
            </button>
          </div>

          <div className="relative flex-1 sm:max-w-xs">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={tx(
                'Cerca per titolo o destinazione...',
                'Search by title or destination...'
              )}
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        {/* Feedback Strip */}
        {feedback && (
          <div
            className={`px-5 py-2.5 text-xs font-semibold flex items-center justify-between gap-2 border-b shrink-0 ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-rose-50 text-rose-800 border-rose-200'
            }`}
          >
            <div className="flex items-center gap-2">
              {feedback.type === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-current opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Single Day Reload Mode Choice Panel */}
        {pendingDayReload ? (
          <div className="p-6 overflow-y-auto space-y-5">
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                  {tx(
                    'Come vuoi ricaricare questa giornata?',
                    'How would you like to reload this day?'
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => setPendingDayReload(null)}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  {tx('Torna alla lista', 'Back to list')}
                </button>
              </div>
              <h3 className="text-base font-bold text-slate-900">{pendingDayReload.name}</h3>
              <p className="text-xs text-slate-600 mt-0.5 tabular-nums">
                {pendingDayReload.destination} · {pendingDayReload.day.stops.length}{' '}
                {tx('tappe', 'stops')} ·{' '}
                {(pendingDayReload.day.totalDistanceMeters / 1000).toFixed(1)} km ·{' '}
                {pendingDayReload.day.startTime}–{pendingDayReload.day.endTime}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Option 1: Standalone 1-day view */}
              <div className="border border-slate-200 rounded-xl p-4 flex flex-col justify-between hover:border-blue-400 transition-colors">
                <div>
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-900 mb-1.5">
                    <FolderOpen className="w-4 h-4 text-blue-600" />
                    <span>{tx('Apri solo questa giornata', 'Open only this day')}</span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {tx(
                      'Carica esclusivamente questa singola giornata come itinerario autonomo di 1 giorno (mantenendo tutte le sue tappe, orari e criteri personalizzati).',
                      'Loads only this single day as a standalone 1-day itinerary (keeping all its stops, schedule, and custom preferences).'
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onLoadDay(pendingDayReload, { mode: 'standalone' });
                    setPendingDayReload(null);
                    onClose();
                  }}
                  className="mt-4 w-full flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
                >
                  <span>{tx('Apri giornata singola', 'Open single day')}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Option 2: Insert into current active trip */}
              <div
                className={`border rounded-xl p-4 flex flex-col justify-between transition-colors ${
                  currentItineraries.length > 0
                    ? 'border-slate-200 hover:border-emerald-400'
                    : 'border-slate-200 bg-slate-50/70 opacity-65'
                }`}
              >
                <div>
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-900 mb-1.5">
                    <PlusCircle className="w-4 h-4 text-emerald-600" />
                    <span>{tx('Inserisci nel viaggio corrente', 'Insert into current trip')}</span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed mb-3">
                    {currentItineraries.length > 0
                      ? tx(
                          `Inserisci questa giornata nel viaggio attivo (${currentDestination}, ${currentItineraries.length}g) sostituendo un giorno o aggiungendola in coda.`,
                          `Insert this day into the active trip (${currentDestination}, ${currentItineraries.length}d) by replacing a day or appending it at the end.`
                        )
                      : tx(
                          'Non c’è un viaggio attivo in cui inserire questa giornata.',
                          'There is no active trip to insert this day into.'
                        )}
                  </p>

                  {currentItineraries.length > 0 && (
                    <div className="space-y-1.5">
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        {tx('Posizione nel viaggio attivo', 'Position in active trip')}
                      </label>
                      <select
                        value={insertTarget === 'append' ? 'append' : String(insertTarget)}
                        onChange={(e) =>
                          setInsertTarget(
                            e.target.value === 'append' ? 'append' : Number(e.target.value)
                          )
                        }
                        className="w-full text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg px-2.5 py-2 focus:outline-none focus:border-emerald-500"
                      >
                        {currentItineraries.map((d, idx) => (
                          <option key={d.dateIso || d.dayNumber} value={idx}>
                            {tx(
                              `Sostituisci Giorno ${d.dayNumber} (${d.date} · ${d.stops.length} tappe)`,
                              `Replace Day ${d.dayNumber} (${formatLocalizedDayLabel(d.dateIso, lang, d.date)} · ${d.stops.length} stops)`
                            )}
                          </option>
                        ))}
                        <option value="append">
                          {tx(
                            `Aggiungi in coda come nuovo Giorno ${currentItineraries.length + 1}`,
                            `Append as new Day ${currentItineraries.length + 1}`
                          )}
                        </option>
                      </select>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={currentItineraries.length === 0}
                  onClick={() => {
                    onLoadDay(
                      pendingDayReload,
                      insertTarget === 'append'
                        ? { mode: 'append' }
                        : { mode: 'replace', targetDayIndex: insertTarget }
                    );
                    setPendingDayReload(null);
                    onClose();
                  }}
                  className="mt-4 w-full flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-40 cursor-pointer"
                >
                  <span>
                    {insertTarget === 'append'
                      ? tx(
                          `Aggiungi come Giorno ${currentItineraries.length + 1}`,
                          `Append as Day ${currentItineraries.length + 1}`
                        )
                      : tx(
                          `Inserisci nel Giorno ${Number(insertTarget) + 1}`,
                          `Insert into Day ${Number(insertTarget) + 1}`
                        )}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* List Content */
          <div className="flex-1 overflow-y-auto p-5">
            {activeTab === 'trips' ? (
              filteredTrips.length === 0 ? (
                <div className="text-center py-12 border border-dashed border-slate-200 rounded-xl bg-slate-50/50">
                  <Bookmark className="w-8 h-8 text-slate-300 mx-auto mb-2.5" />
                  <h3 className="text-sm font-bold text-slate-800">
                    {savedTrips.length === 0
                      ? tx('Nessun itinerario completo salvato', 'No saved full itineraries')
                      : tx('Nessun risultato per la ricerca', 'No search results')}
                  </h3>
                  <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1">
                    {savedTrips.length === 0
                      ? tx(
                          'Dalla scheda Itinerario clicca su "Salva viaggio" per conservare la pianificazione completa, oppure importa un file .JSON.',
                          'In the Itinerary tab click "Save trip" to store the complete plan, or import a .JSON file.'
                        )
                      : tx('Prova a cambiare i termini di ricerca.', 'Try changing your search terms.')}
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredTrips.map((trip) => {
                    const totalStops = trip.itineraries.reduce(
                      (acc, d) => acc + d.stops.length,
                      0
                    );
                    const isEditing = editingId === trip.id;
                    const isConfirmingDel = confirmDeleteId === trip.id;

                    return (
                      <div
                        key={trip.id}
                        className="border border-slate-200 rounded-xl p-4 hover:border-slate-300 bg-white transition-colors"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            {isEditing ? (
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  value={editingName}
                                  autoFocus
                                  maxLength={120}
                                  onChange={(e) => setEditingName(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') commitRename('trip', trip.id);
                                    if (e.key === 'Escape') setEditingId(null);
                                  }}
                                  className="flex-1 px-2.5 py-1 text-sm font-bold border border-blue-400 rounded-lg focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => commitRename('trip', trip.id)}
                                  className="p-1.5 bg-blue-600 text-white rounded-lg cursor-pointer"
                                  title={tx('Salva nome', 'Save name')}
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <h4 className="text-sm font-bold text-slate-900 truncate">
                                {trip.name}
                              </h4>
                            )}

                            <div className="flex items-center flex-wrap gap-2 mt-1 text-xs text-slate-600">
                              <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
                                <MapPin className="w-3 h-3 text-blue-600" />
                                {trip.destination}
                              </span>
                              <span className="text-slate-300">·</span>
                              <span className="font-mono tabular-nums">
                                {trip.startDate && trip.endDate
                                  ? formatLocalizedDateRange(trip.startDate, trip.endDate, lang)
                                  : tx(`${trip.daysCount}g`, `${trip.daysCount}d`)}
                              </span>
                              <span className="text-slate-300">·</span>
                              <span className="font-mono tabular-nums">
                                {totalStops} {tx('tappe', 'stops')}
                              </span>
                              <span className="text-slate-300">·</span>
                              <span className="text-[11px] text-slate-400">
                                {tx('Salvato', 'Saved')} {formatSavedDate(trip.savedAt, locale)}
                              </span>
                            </div>

                            {trip.note && (
                              <p className="text-xs text-slate-500 italic mt-1 line-clamp-2">
                                {trip.note}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                onLoadTrip(trip);
                                onClose();
                              }}
                              className="px-3 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
                            >
                              {tx('Ricarica', 'Load')}
                            </button>
                            <button
                              type="button"
                              onClick={() => onExportTripJson(trip)}
                              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg border border-slate-200 cursor-pointer"
                              title={tx('Esporta JSON', 'Export JSON')}
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => startRename(trip.id, trip.name)}
                              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg border border-slate-200 cursor-pointer"
                              title={tx('Rinomina', 'Rename')}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            {isConfirmingDel ? (
                              <button
                                type="button"
                                onClick={() => {
                                  onDeleteTrip(trip.id);
                                  setConfirmDeleteId(null);
                                }}
                                className="px-2.5 py-1.5 text-[11px] font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer"
                              >
                                {tx('Elimina?', 'Delete?')}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(trip.id)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg border border-slate-200 cursor-pointer"
                                title={tx('Elimina', 'Delete')}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            ) : filteredDays.length === 0 ? (
              <div className="text-center py-12 border border-dashed border-slate-200 rounded-xl bg-slate-50/50">
                <Calendar className="w-8 h-8 text-slate-300 mx-auto mb-2.5" />
                <h3 className="text-sm font-bold text-slate-800">
                  {savedDays.length === 0
                    ? tx('Nessuna singola giornata salvata', 'No saved single days')
                    : tx('Nessun risultato per la ricerca', 'No search results')}
                </h3>
                <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1">
                  {savedDays.length === 0
                    ? tx(
                        'Nell’intestazione di ogni giornata dell’itinerario clicca su "Salva Giorno" per salvarla singolarmente e ricaricarla quando vuoi.',
                        'In any day header of the itinerary, click "Save Day" to save it individually and reload it anytime.'
                      )
                    : tx('Prova a cambiare i termini di ricerca.', 'Try changing your search terms.')}
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredDays.map((daySnap) => {
                  const isEditing = editingId === daySnap.id;
                  const isConfirmingDel = confirmDeleteId === daySnap.id;

                  return (
                    <div
                      key={daySnap.id}
                      className="border border-slate-200 rounded-xl p-4 hover:border-slate-300 bg-white transition-colors"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          {isEditing ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={editingName}
                                autoFocus
                                maxLength={120}
                                onChange={(e) => setEditingName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') commitRename('day', daySnap.id);
                                  if (e.key === 'Escape') setEditingId(null);
                                }}
                                className="flex-1 px-2.5 py-1 text-sm font-bold border border-blue-400 rounded-lg focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => commitRename('day', daySnap.id)}
                                className="p-1.5 bg-blue-600 text-white rounded-lg cursor-pointer"
                                title={tx('Salva nome', 'Save name')}
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: daySnap.day.color || '#2563EB' }}
                              />
                              <h4 className="text-sm font-bold text-slate-900 truncate">
                                {daySnap.name}
                              </h4>
                            </div>
                          )}

                          <div className="flex items-center flex-wrap gap-2 mt-1 text-xs text-slate-600">
                            <span className="font-semibold text-slate-800">
                              {daySnap.destination}
                            </span>
                            <span className="text-slate-300">·</span>
                            <span className="font-mono tabular-nums">
                              {daySnap.day.stops.length} {tx('tappe', 'stops')}
                            </span>
                            <span className="text-slate-300">·</span>
                            <span className="font-mono tabular-nums">
                              {daySnap.day.startTime}–{daySnap.day.endTime}
                            </span>
                            <span className="text-slate-300">·</span>
                            <span className="text-[11px] text-slate-400">
                              {tx('Salvato', 'Saved')} {formatSavedDate(daySnap.savedAt, locale)}
                            </span>
                          </div>

                          {daySnap.day.stops.length > 0 && (
                            <p className="text-[11px] text-slate-500 mt-1 truncate">
                              {daySnap.day.stops.map((s) => s.place.title).join(' → ')}
                            </p>
                          )}

                          {daySnap.note && (
                            <p className="text-xs text-slate-500 italic mt-1 line-clamp-2">
                              {daySnap.note}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => openDayReloadChoice(daySnap)}
                            className="px-3 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer"
                          >
                            {tx('Ricarica', 'Load')}
                          </button>
                          <button
                            type="button"
                            onClick={() => onExportDayJson(daySnap)}
                            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg border border-slate-200 cursor-pointer"
                            title={tx('Esporta JSON', 'Export JSON')}
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => startRename(daySnap.id, daySnap.name)}
                            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg border border-slate-200 cursor-pointer"
                            title={tx('Rinomina', 'Rename')}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          {isConfirmingDel ? (
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteDay(daySnap.id);
                                setConfirmDeleteId(null);
                              }}
                              className="px-2.5 py-1.5 text-[11px] font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer"
                            >
                              {tx('Elimina?', 'Delete?')}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(daySnap.id)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg border border-slate-200 cursor-pointer"
                              title={tx('Elimina', 'Delete')}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
