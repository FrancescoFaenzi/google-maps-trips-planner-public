import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  Clock,
  Lock,
  Minus,
  Plus,
  Ticket,
  Unlock,
  X,
} from 'lucide-react';
import { FixedStopBooking, SavedPlace } from '../types/trip';
import {
  clampFixedDuration,
  detectFixedStopOverlap,
  getFixedStopEndTime,
  isValidDateIso,
  isValidHHMM,
} from '../utils/fixedStops';
import { formatLocalizedDayLabel, useLanguage } from '../i18n/LanguageContext';

export interface FixedStopTripDayOption {
  dateIso: string;
  dayNumber: number;
  label: string;
}

interface FixedStopModalProps {
  isOpen: boolean;
  place: SavedPlace | null;
  existingBooking?: FixedStopBooking;
  initialDateIso?: string;
  initialStartTime?: string;
  initialDurationMinutes?: number;
  tripDates: FixedStopTripDayOption[];
  tripStartDate: string;
  tripEndDate: string;
  allFixedStops: FixedStopBooking[];
  onSave: (booking: FixedStopBooking) => void;
  onUnlock?: (placeId: string) => void;
  onClose: () => void;
}

const DURATION_PRESETS = [30, 45, 60, 90, 120, 150, 180];

export const FixedStopModal: React.FC<FixedStopModalProps> = ({
  isOpen,
  place,
  existingBooking,
  initialDateIso,
  initialStartTime,
  initialDurationMinutes,
  tripDates,
  tripStartDate,
  tripEndDate,
  allFixedStops,
  onSave,
  onUnlock,
  onClose,
}) => {
  const { lang, tx } = useLanguage();

  const defaultDate =
    existingBooking?.dateIso ||
    (initialDateIso && isValidDateIso(initialDateIso) ? initialDateIso : undefined) ||
    tripDates[0]?.dateIso ||
    tripStartDate;

  const defaultStartTime =
    existingBooking?.startTime ||
    (initialStartTime && isValidHHMM(initialStartTime) ? initialStartTime : '10:00');

  const defaultDuration = clampFixedDuration(
    existingBooking?.durationMinutes ?? initialDurationMinutes ?? 60
  );

  const [dateIso, setDateIso] = useState<string>(defaultDate);
  const [startTime, setStartTime] = useState<string>(defaultStartTime);
  const [durationMinutes, setDurationMinutes] = useState<number>(defaultDuration);
  const [bookingNote, setBookingNote] = useState<string>(existingBooking?.bookingNote || '');

  useEffect(() => {
    if (!isOpen || !place) return;
    setDateIso(defaultDate);
    setStartTime(defaultStartTime);
    setDurationMinutes(defaultDuration);
    setBookingNote(existingBooking?.bookingNote || '');
  }, [isOpen, place?.id, defaultDate, defaultStartTime, defaultDuration, existingBooking?.bookingNote]);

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

  const canSubmit =
    Boolean(place) && isValidDateIso(dateIso) && isValidHHMM(startTime) && !conflict;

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
    onSave(nextBooking);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="fixed-stop-modal-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-700 mb-0.5">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>
                {existingBooking
                  ? tx('Modifica tappa prenotata / fissata', 'Edit booked / fixed stop')
                  : tx('Fissa tappa prenotata in calendario', 'Lock booked stop on calendar')}
              </span>
            </div>
            <h3
              id="fixed-stop-modal-title"
              className="text-base font-bold text-slate-900 truncate"
            >
              {place.title}
            </h3>
            {place.address && (
              <p className="text-xs text-slate-500 truncate mt-0.5">{place.address}</p>
            )}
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

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {/* Calendar Date Selection */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="fixed-stop-date"
                className="text-xs font-bold text-slate-700 flex items-center gap-1.5"
              >
                <CalendarDays className="w-3.5 h-3.5 text-slate-500" />
                <span>{tx('Data di calendario reale', 'Real calendar date')}</span>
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
                  return (
                    <button
                      key={d.dateIso}
                      type="button"
                      onClick={() => setDateIso(d.dateIso)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                        selected
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50 hover:border-slate-300'
                      }`}
                    >
                      <span className="font-bold">
                        {tx(`G${d.dayNumber}`, `D${d.dayNumber}`)}
                      </span>
                      <span className="mx-1 opacity-60">·</span>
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
                  `Questa data è fuori dall'intervallo attuale del viaggio (${tripStartDate} – ${tripEndDate}): la prenotazione verrà salvata e comparirà nell'avviso in Itinerario.`,
                  `This date is outside the current trip range (${tripStartDate} – ${tripEndDate}): the booking will be saved and shown in the Itinerary notice.`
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
              <span className="text-xs font-bold text-slate-700 block">
                {tx('Durata della tappa', 'Stop duration')}
              </span>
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
                <span>{tx('Sblocca tappa', 'Unlock stop')}</span>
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
                  {existingBooking
                    ? tx('Aggiorna prenotazione', 'Update booking')
                    : tx('Salva e fissa tappa', 'Save & lock stop')}
                </span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
