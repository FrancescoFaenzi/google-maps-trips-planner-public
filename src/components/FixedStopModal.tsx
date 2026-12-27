import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  Clock,
  Lock,
  Minus,
  Plus,
  Sparkles,
  Ticket,
  Unlock,
  X,
} from 'lucide-react';
import { FixedStopBooking, SavedPlace } from '../types/trip';
import {
  FixedStopOptimizeScope,
  clampFixedDuration,
  detectFixedStopOverlap,
  getFixedStopEndTime,
  isDayDateLocked,
  isValidDateIso,
  isValidHHMM,
} from '../utils/fixedStops';
import { formatLocalizedDayLabel, useLanguage } from '../i18n/LanguageContext';

export interface FixedStopTripDayOption {
  dateIso: string;
  dayNumber: number;
  label: string;
}

export interface FixedStopCurrentSlotInfo {
  dayNumber: number;
  dateIso: string;
  arrivalTime: string;
  departureTime: string;
}

interface FixedStopModalProps {
  isOpen: boolean;
  place: SavedPlace | null;
  existingBooking?: FixedStopBooking;
  currentScheduledSlot?: FixedStopCurrentSlotInfo | null;
  initialDateIso?: string;
  initialStartTime?: string;
  initialDurationMinutes?: number;
  tripDates: FixedStopTripDayOption[];
  tripStartDate: string;
  tripEndDate: string;
  allFixedStops: FixedStopBooking[];
  lockedDayDates?: string[];
  isDurationLocked?: boolean;
  onToggleLockDuration?: (placeId: string, durationMinutes: number) => void;
  onSave: (booking: FixedStopBooking, optimizeScope: FixedStopOptimizeScope) => void;
  onUnlock?: (placeId: string) => void;
  onClose: () => void;
}

const DURATION_PRESETS = [15, 30, 45, 60, 90, 120, 150, 180];

export const FixedStopModal: React.FC<FixedStopModalProps> = ({
  isOpen,
  place,
  existingBooking,
  currentScheduledSlot,
  initialDateIso,
  initialStartTime,
  initialDurationMinutes,
  tripDates,
  tripStartDate,
  tripEndDate,
  allFixedStops,
  lockedDayDates = [],
  isDurationLocked = false,
  onToggleLockDuration,
  onSave,
  onUnlock,
  onClose,
}) => {
  const { lang, tx } = useLanguage();

  const defaultDate =
    existingBooking?.dateIso ||
    (initialDateIso && isValidDateIso(initialDateIso) ? initialDateIso : undefined) ||
    currentScheduledSlot?.dateIso ||
    tripDates[0]?.dateIso ||
    tripStartDate;

  const defaultStartTime =
    existingBooking?.startTime ||
    (initialStartTime && isValidHHMM(initialStartTime) ? initialStartTime : undefined) ||
    (currentScheduledSlot && isValidHHMM(currentScheduledSlot.arrivalTime)
      ? currentScheduledSlot.arrivalTime
      : '10:00');

  const defaultDuration = clampFixedDuration(
    existingBooking?.durationMinutes ?? initialDurationMinutes ?? 60
  );

  const [dateIso, setDateIso] = useState<string>(defaultDate);
  const [startTime, setStartTime] = useState<string>(defaultStartTime);
  const [durationMinutes, setDurationMinutes] = useState<number>(defaultDuration);
  const [bookingNote, setBookingNote] = useState<string>(existingBooking?.bookingNote || '');
  const [optimizeScope, setOptimizeScope] = useState<FixedStopOptimizeScope>('target_only');

  const selectedTripDay = useMemo(
    () => tripDates.find((d) => d.dateIso === dateIso) || null,
    [tripDates, dateIso]
  );

  const isMovingAcrossDays = Boolean(
    currentScheduledSlot && isValidDateIso(dateIso) && currentScheduledSlot.dateIso !== dateIso
  );

  useEffect(() => {
    if (!isOpen || !place) return;
    setDateIso(defaultDate);
    setStartTime(defaultStartTime);
    setDurationMinutes(defaultDuration);
    setBookingNote(existingBooking?.bookingNote || '');
  }, [
    isOpen,
    place?.id,
    defaultDate,
    defaultStartTime,
    defaultDuration,
    existingBooking?.bookingNote,
  ]);

  // Keep default optimization choice aligned with single-day vs cross-day context
  useEffect(() => {
    if (!isOpen) return;
    if (isMovingAcrossDays && selectedTripDay) {
      setOptimizeScope('both');
    } else if (isMovingAcrossDays && !selectedTripDay) {
      setOptimizeScope('source_only');
    } else if (selectedTripDay) {
      setOptimizeScope('target_only');
    } else {
      setOptimizeScope('none');
    }
  }, [isOpen, isMovingAcrossDays, Boolean(selectedTripDay)]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const endTime = useMemo(
    () => (isValidHHMM(startTime) ? getFixedStopEndTime({ startTime, durationMinutes }) : '--:--'),
    [startTime, durationMinutes]
  );

  const isDateOutsideTrip = useMemo(() => {
    if (!isValidDateIso(dateIso) || !isValidDateIso(tripStartDate) || !isValidDateIso(tripEndDate)) {
      return false;
    }
    return dateIso < tripStartDate || dateIso > tripEndDate;
  }, [dateIso, tripStartDate, tripEndDate]);

  const conflict = useMemo(() => {
    if (!place || !isValidDateIso(dateIso) || !isValidHHMM(startTime)) return null;
    return detectFixedStopOverlap(allFixedStops, {
      placeId: place.id,
      dateIso,
      startTime,
      durationMinutes,
    });
  }, [allFixedStops, place, dateIso, startTime, durationMinutes]);

  const isTargetDayLocked = isDayDateLocked(lockedDayDates, dateIso);
  const isSourceDayLocked = Boolean(
    isMovingAcrossDays &&
      currentScheduledSlot &&
      isDayDateLocked(lockedDayDates, currentScheduledSlot.dateIso)
  );

  const canSubmit =
    Boolean(place) &&
    isValidDateIso(dateIso) &&
    isValidHHMM(startTime) &&
    !conflict &&
    !isTargetDayLocked &&
    !isSourceDayLocked;

  const optimizationOptions = useMemo(() => {
    const srcNum = currentScheduledSlot?.dayNumber;
    const dstNum = selectedTripDay?.dayNumber;

    if (isMovingAcrossDays && srcNum && dstNum) {
      return [
        {
          value: 'both' as FixedStopOptimizeScope,
          label: tx(
            `Ottimizza entrambi i giorni (G${srcNum} e G${dstNum})`,
            `Optimize both days (D${srcNum} and D${dstNum})`
          ),
          hint: tx(
            'Ricalcola il percorso migliore sia sul giorno lasciato sia sul nuovo giorno',
            'Re-optimizes routes on both the previous day and the new day'
          ),
        },
        {
          value: 'target_only' as FixedStopOptimizeScope,
          label: tx(
            `Ottimizza solo il giorno di destinazione (G${dstNum})`,
            `Optimize destination day only (D${dstNum})`
          ),
          hint: tx(
            `Mantiene l'ordine attuale in G${srcNum} e ottimizza G${dstNum} attorno a questa tappa`,
            `Keeps current order on D${srcNum} and optimizes D${dstNum} around this stop`
          ),
        },
        {
          value: 'source_only' as FixedStopOptimizeScope,
          label: tx(
            `Ottimizza solo il giorno di origine (G${srcNum})`,
            `Optimize source day only (D${srcNum})`
          ),
          hint: tx(
            `Ottimizza G${srcNum} dopo la rimozione e inserisce la tappa in G${dstNum} senza riordinare le altre`,
            `Optimizes D${srcNum} after removal and inserts into D${dstNum} without reordering other stops`
          ),
        },
        {
          value: 'none' as FixedStopOptimizeScope,
          label: tx(
            'Non ottimizzare nessun giorno (sposta e fissa soltanto)',
            'Do not optimize either day (move and lock only)'
          ),
          hint: tx(
            'Sposta la tappa al giorno e ora scelti lasciando invariato l’ordine delle altre tappe',
            'Moves the stop to the chosen day/time while keeping all other stops in their current order'
          ),
        },
      ];
    }

    if (isMovingAcrossDays && srcNum && !dstNum) {
      return [
        {
          value: 'source_only' as FixedStopOptimizeScope,
          label: tx(
            `Ottimizza il giorno di origine (G${srcNum})`,
            `Optimize source day (D${srcNum})`
          ),
          hint: tx(
            'Riottimizza il giorno da cui la tappa viene spostata',
            'Re-optimizes the day this stop is moving away from'
          ),
        },
        {
          value: 'none' as FixedStopOptimizeScope,
          label: tx(
            `Non ottimizzare il giorno di origine (G${srcNum})`,
            `Do not optimize source day (D${srcNum})`
          ),
          hint: tx(
            'Rimuove la tappa lasciando invariato l’ordine delle altre tappe',
            'Removes the stop while keeping the remaining stops in their current order'
          ),
        },
      ];
    }

    if (dstNum) {
      return [
        {
          value: 'target_only' as FixedStopOptimizeScope,
          label: tx(
            `Ottimizza il resto del Giorno ${dstNum}`,
            `Optimize the rest of Day ${dstNum}`
          ),
          hint: tx(
            'Adatta il resto della giornata attorno a questo orario fisso',
            'Adapts the rest of the day around this locked time slot'
          ),
        },
        {
          value: 'none' as FixedStopOptimizeScope,
          label: tx(
            `Non ottimizzare il resto del Giorno ${dstNum}`,
            `Do not optimize the rest of Day ${dstNum}`
          ),
          hint: tx(
            'Fissa l’orario mantenendo l’ordine attuale delle altre tappe',
            'Locks this time while keeping the current order of other stops'
          ),
        },
      ];
    }

    return [];
  }, [currentScheduledSlot?.dayNumber, selectedTripDay?.dayNumber, isMovingAcrossDays, tx]);

  if (!isOpen || !place) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    const trimmedNote = bookingNote.trim().slice(0, 140);
    const nextBooking: FixedStopBooking = {
      placeId: place.id,
      dateIso,
      startTime,
      durationMinutes: clampFixedDuration(durationMinutes),
      bookingNote: trimmedNote || undefined,
      lockedAt: existingBooking?.lockedAt || new Date().toISOString(),
      placeSnapshot: { ...place },
    };
    onSave(nextBooking, optimizeScope);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="fixed-stop-modal-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden my-auto">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-700 mb-0.5">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>
                {existingBooking
                  ? tx('Modifica tappa fissata', 'Edit locked stop')
                  : tx('Fissa tappa', 'Lock stop')}
              </span>
            </div>
            <h3
              id="fixed-stop-modal-title"
              className="text-base font-bold text-slate-900 truncate"
            >
              {place.title}
            </h3>
            <div className="flex items-center gap-2 text-xs text-slate-500 mt-0.5 flex-wrap">
              {place.address && <span className="truncate max-w-[260px]">{place.address}</span>}
              {currentScheduledSlot && (
                <>
                  {place.address && <span aria-hidden="true">·</span>}
                  <span className="font-mono font-semibold text-slate-700 tabular-nums whitespace-nowrap">
                    {tx(
                      `Attualmente in G${currentScheduledSlot.dayNumber} (${currentScheduledSlot.arrivalTime})`,
                      `Currently on D${currentScheduledSlot.dayNumber} (${currentScheduledSlot.arrivalTime})`
                    )}
                  </span>
                </>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
            aria-label={tx('Chiudi', 'Close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
          {/* Calendar Date Selection */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label
                htmlFor="fixed-stop-date"
                className="text-xs font-bold text-slate-700 flex items-center gap-1.5"
              >
                <CalendarDays className="w-3.5 h-3.5 text-slate-500" />
                <span>{tx('Giorno e data reale', 'Day & real calendar date')}</span>
              </label>
              <span className="text-[11px] text-slate-500">
                {tx(
                  'Resta ancorata a questa data anche se sposti il viaggio',
                  'Stays anchored to this date even if trip dates shift'
                )}
              </span>
            </div>

            {tripDates.length > 0 && (
              <div className="flex items-center gap-1.5 flex-wrap">
                {tripDates.map((d) => {
                  const selected = dateIso === d.dateIso;
                  const isCurrentDay = currentScheduledSlot?.dateIso === d.dateIso;
                  const isLockedDay = isDayDateLocked(lockedDayDates, d.dateIso);
                  return (
                    <button
                      key={d.dateIso}
                      type="button"
                      onClick={() => setDateIso(d.dateIso)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                        selected
                          ? isLockedDay
                            ? 'bg-rose-700 text-white border-rose-700'
                            : 'bg-slate-900 text-white border-slate-900'
                          : isLockedDay
                          ? 'bg-slate-100 text-slate-500 border-slate-200 hover:border-slate-300'
                          : isCurrentDay
                          ? 'bg-indigo-50 text-indigo-900 border-indigo-200 hover:border-indigo-300'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50 hover:border-slate-300'
                      }`}
                    >
                      {isLockedDay && <Lock className="w-3 h-3 shrink-0" />}
                      <span className="font-bold">
                        {tx(`G${d.dayNumber}`, `D${d.dayNumber}`)}
                      </span>
                      <span className="opacity-60">·</span>
                      <span>{formatLocalizedDayLabel(d.dateIso, lang, d.label)}</span>
                    </button>
                  );
                })}
              </div>
            )}

            <input
              id="fixed-stop-date"
              type="date"
              required
              value={dateIso}
              onChange={(e) => setDateIso(e.target.value)}
              className="w-full h-9 px-3 text-sm font-mono font-semibold text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
            />

            {isDateOutsideTrip && (
              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 leading-snug">
                {tx(
                  `Questa data è fuori dall'intervallo attuale del viaggio (${tripStartDate} – ${tripEndDate}): la tappa fissata verrà salvata e comparirà nell'avviso in Itinerario.`,
                  `This date is outside the current trip range (${tripStartDate} – ${tripEndDate}): the locked stop will be saved and shown in the Itinerary notice.`
                )}
              </p>
            )}
          </div>

          {/* Start Time & Duration */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1.5">
              <label
                htmlFor="fixed-stop-start-time"
                className="text-xs font-bold text-slate-700 flex items-center gap-1.5"
              >
                <Clock className="w-3.5 h-3.5 text-slate-500" />
                <span>{tx('Ora di inizio', 'Start time')}</span>
              </label>
              <input
                id="fixed-stop-start-time"
                type="time"
                required
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full h-9 px-3 text-sm font-mono font-bold text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 tabular-nums"
              />
              <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                {tx('Fascia bloccata:', 'Locked slot:')}{' '}
                <strong className="text-slate-900">
                  {isValidHHMM(startTime) ? `${startTime} – ${endTime}` : '--:--'}
                </strong>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700">
                  {tx('Durata della visita', 'Visit duration')}
                </span>
                {!existingBooking && onToggleLockDuration && (
                  <button
                    type="button"
                    onClick={() => onToggleLockDuration(place.id, durationMinutes)}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold border transition-colors cursor-pointer ${
                      isDurationLocked
                        ? 'bg-amber-100 text-amber-900 border-amber-300 hover:bg-amber-200'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                    title={
                      isDurationLocked
                        ? tx(
                            'Durata bloccata in autonomia (l’ottimizzatore può spostare giorno/orario ma mantiene questa durata). Clicca per sbloccare.',
                            'Duration locked independently (optimizer may move day/time but preserves this duration). Click to unlock.'
                          )
                        : tx(
                            'Blocca solo questa durata (senza fissare giorno/orario)',
                            'Lock only this duration (without fixing day/time)'
                          )
                    }
                  >
                    {isDurationLocked ? (
                      <Lock className="w-2.5 h-2.5 shrink-0" />
                    ) : (
                      <Unlock className="w-2.5 h-2.5 shrink-0" />
                    )}
                    <span>
                      {isDurationLocked
                        ? tx('Durata bloccata', 'Duration locked')
                        : tx('Blocca solo durata', 'Lock duration only')}
                    </span>
                  </button>
                )}
              </div>
              <div className="flex items-center justify-between h-9 px-2 bg-slate-50 border border-slate-200 rounded-lg">
                <button
                  type="button"
                  onClick={() => setDurationMinutes((d) => clampFixedDuration(d - 15))}
                  disabled={durationMinutes <= 15}
                  className="w-7 h-7 rounded-md flex items-center justify-center text-slate-600 hover:bg-white hover:text-slate-900 disabled:opacity-35 cursor-pointer"
                  title={tx('Riduci di 15 minuti', 'Decrease by 15 minutes')}
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                  {durationMinutes} min
                </span>
                <button
                  type="button"
                  onClick={() => setDurationMinutes((d) => clampFixedDuration(d + 15))}
                  disabled={durationMinutes >= 480}
                  className="w-7 h-7 rounded-md flex items-center justify-center text-slate-600 hover:bg-white hover:text-slate-900 disabled:opacity-35 cursor-pointer"
                  title={tx('Aumenta di 15 minuti', 'Increase by 15 minutes')}
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex items-center gap-1 flex-wrap">
                {DURATION_PRESETS.map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => setDurationMinutes(mins)}
                    className={`px-1.5 py-0.5 rounded text-[11px] font-mono font-semibold border cursor-pointer transition-colors tabular-nums ${
                      durationMinutes === mins
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {mins}m
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Selective Day Optimization Choice */}
          {optimizationOptions.length > 0 && (
            <fieldset className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <legend className="px-1 text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                <span>
                  {isMovingAcrossDays && currentScheduledSlot && selectedTripDay
                    ? tx(
                        `Spostamento da G${currentScheduledSlot.dayNumber} a G${selectedTripDay.dayNumber} · Ottimizzazione`,
                        `Moving from D${currentScheduledSlot.dayNumber} to D${selectedTripDay.dayNumber} · Optimization`
                      )
                    : tx('Ottimizzazione del resto della giornata', 'Rest-of-day optimization')}
                </span>
              </legend>

              <div className="space-y-1.5">
                {optimizationOptions.map((opt) => {
                  const checked = optimizeScope === opt.value;
                  return (
                    <label
                      key={opt.value}
                      className={`flex items-start gap-2.5 rounded-lg border px-2.5 py-2 cursor-pointer transition-colors ${
                        checked
                          ? 'bg-white border-indigo-400 text-slate-900 shadow-2xs'
                          : 'bg-white/60 border-slate-200/80 text-slate-700 hover:bg-white hover:border-slate-300'
                      }`}
                    >
                      <input
                        type="radio"
                        name="fixed-stop-optimize-scope"
                        value={opt.value}
                        checked={checked}
                        onChange={() => setOptimizeScope(opt.value)}
                        className="mt-0.5 accent-indigo-600 cursor-pointer shrink-0"
                      />
                      <span className="min-w-0">
                        <span className="block text-xs font-semibold leading-snug">
                          {opt.label}
                        </span>
                        <span className="block text-[11px] text-slate-500 leading-snug mt-0.5">
                          {opt.hint}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          )}

          {/* Optional Booking Note / Ticket Code */}
          <div className="space-y-1.5">
            <label
              htmlFor="fixed-stop-note"
              className="text-xs font-bold text-slate-700 flex items-center gap-1.5"
            >
              <Ticket className="w-3.5 h-3.5 text-slate-500" />
              <span>
                {tx(
                  'Nota / codice biglietto o prenotazione (opzionale)',
                  'Note / ticket or booking code (optional)'
                )}
              </span>
            </label>
            <input
              id="fixed-stop-note"
              type="text"
              maxLength={140}
              value={bookingNote}
              onChange={(e) => setBookingNote(e.target.value)}
              placeholder={tx(
                'Es. Biglietto #A482 · ingresso prioritario, tavolo a nome...',
                'E.g. Ticket #A482 · timed entry, table under...'
              )}
              className="w-full h-9 px-3 text-xs text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 placeholder:text-slate-400"
            />
          </div>

          {/* Locked Day Warning */}
          {(isTargetDayLocked || isSourceDayLocked) && (
            <div
              role="alert"
              className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-rose-950"
            >
              <Lock className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold">
                  {tx('Giornata bloccata', 'Day is locked')}
                </div>
                <p className="text-rose-800 mt-0.5">
                  {isTargetDayLocked
                    ? tx(
                        'La giornata selezionata è bloccata: sbloccala in Itinerario prima di fissare tappe su questa data.',
                        'The selected day is locked: unlock it in the Itinerary tab before locking stops on this date.'
                      )
                    : tx(
                        `Il Giorno ${currentScheduledSlot?.dayNumber} in cui si trova attualmente la tappa è bloccato: sbloccalo prima di spostarla.`,
                        `Day ${currentScheduledSlot?.dayNumber} where this stop currently lives is locked: unlock it before moving this stop.`
                      )}
                </p>
              </div>
            </div>
          )}

          {/* Conflict Warning */}
          {conflict && (
            <div
              role="alert"
              className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-rose-950"
            >
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold">
                  {tx(
                    'Sovrapposizione con un’altra tappa fissata',
                    'Overlaps with another fixed stop'
                  )}
                </div>
                <p className="text-rose-800 mt-0.5">
                  {tx(
                    `«${conflict.placeSnapshot.title}» è già fissata il ${conflict.dateIso} dalle ${conflict.startTime} alle ${getFixedStopEndTime(conflict)}. Scegli un orario o un giorno diverso.`,
                    `"${conflict.placeSnapshot.title}" is already locked on ${conflict.dateIso} from ${conflict.startTime} to ${getFixedStopEndTime(conflict)}. Choose a different time or day.`
                  )}
                </p>
              </div>
            </div>
          )}

          {/* Protection Info Line */}
          <p className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200/80 rounded-lg px-3 py-2 leading-relaxed">
            {tx(
              'Le tappe fissate segnano lo stato «Già prenotata» e restano bloccate anche dopo ottimizzazioni globali, giornaliere o «Ripristina da Globale». Solo la modifica manuale o «Ripristina tutto ai predefiniti» le rimuove.',
              'Locked stops are marked as "Already booked" and stay pinned through global/daily optimizations and "Reset to Global". Only manual edits or "Reset all to defaults" remove them.'
            )}
          </p>

          {/* Footer Actions */}
          <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 flex-wrap">
            {existingBooking && onUnlock ? (
              <button
                type="button"
                onClick={() => {
                  onUnlock(place.id);
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-rose-700 bg-white hover:bg-rose-50 border border-rose-200 transition-colors cursor-pointer"
              >
                <Unlock className="w-3.5 h-3.5" />
                <span>{tx('Sblocca', 'Unlock')}</span>
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 rounded-lg text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 transition-colors cursor-pointer"
              >
                {tx('Annulla', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={!canSubmit}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer shadow-2xs"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>
                  {existingBooking ? tx('Salva modifiche', 'Save changes') : tx('Fissa', 'Lock')}
                </span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
