import { DayItinerary, GroupMember, TripConfig } from '../types/trip';
import { AppLanguage, localizeCategoryLabel, localizeOpeningSummary, localizeRoleLabel } from '../i18n/LanguageContext';
import { extractNeighborhoodLabel } from './neighborhood';
import { findFixedStopByPlaceId, isDayDateLocked } from './fixedStops';
import { getPlaceVoteStatus } from './tripOptimizer';
import { computeDayStopDisplayNumbers } from './anchors';

export type TableColumnId =
  | 'day'
  | 'date'
  | 'stopNumber'
  | 'timeSlot'
  | 'duration'
  | 'durationLocked'
  | 'title'
  | 'category'
  | 'role'
  | 'neighborhood'
  | 'address'
  | 'transit'
  | 'openingStatus'
  | 'fixedBooking'
  | 'mustSee'
  | 'note'
  | 'mapsUrl';

export interface ItineraryTableColumnDef {
  id: TableColumnId;
  labelIt: string;
  labelEn: string;
  defaultVisible: boolean;
  mono?: boolean;
}

export const ITINERARY_TABLE_COLUMNS: ItineraryTableColumnDef[] = [
  { id: 'day', labelIt: 'Giorno', labelEn: 'Day', defaultVisible: true, mono: true },
  { id: 'date', labelIt: 'Data', labelEn: 'Date', defaultVisible: true },
  { id: 'stopNumber', labelIt: '#', labelEn: '#', defaultVisible: true, mono: true },
  { id: 'timeSlot', labelIt: 'Orario', labelEn: 'Time', defaultVisible: true, mono: true },
  { id: 'duration', labelIt: 'Durata', labelEn: 'Duration', defaultVisible: true, mono: true },
  { id: 'durationLocked', labelIt: 'Durata fissa', labelEn: 'Duration lock', defaultVisible: false },
  { id: 'title', labelIt: 'Tappa', labelEn: 'Stop', defaultVisible: true },
  { id: 'category', labelIt: 'Categoria', labelEn: 'Category', defaultVisible: true },
  { id: 'role', labelIt: 'Ruolo', labelEn: 'Role', defaultVisible: false },
  { id: 'neighborhood', labelIt: 'Quartiere / Zona', labelEn: 'Neighborhood / Area', defaultVisible: true },
  { id: 'address', labelIt: 'Indirizzo', labelEn: 'Address', defaultVisible: false },
  { id: 'transit', labelIt: 'Trasferimento', labelEn: 'Transit', defaultVisible: true, mono: true },
  { id: 'openingStatus', labelIt: 'Orari apertura', labelEn: 'Opening hours', defaultVisible: true },
  { id: 'fixedBooking', labelIt: 'Fissa / Prenotazione', labelEn: 'Locked / Booking', defaultVisible: true },
  { id: 'mustSee', labelIt: 'Must-see', labelEn: 'Must-see', defaultVisible: false },
  { id: 'note', labelIt: 'Note / Codice', labelEn: 'Notes / Code', defaultVisible: false },
  { id: 'mapsUrl', labelIt: 'Link Google Maps', labelEn: 'Google Maps URL', defaultVisible: false },
];

export const DEFAULT_VISIBLE_TABLE_COLUMNS: TableColumnId[] = ITINERARY_TABLE_COLUMNS
  .filter((c) => c.defaultVisible)
  .map((c) => c.id);

const VALID_COLUMN_ID_SET = new Set<string>(ITINERARY_TABLE_COLUMNS.map((c) => c.id));

export function normalizeVisibleTableColumns(raw: unknown): TableColumnId[] {
  if (!Array.isArray(raw)) return [...DEFAULT_VISIBLE_TABLE_COLUMNS];
  const seen = new Set<TableColumnId>();
  const cleaned: TableColumnId[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && VALID_COLUMN_ID_SET.has(item)) {
      const colId = item as TableColumnId;
      if (!seen.has(colId)) {
        seen.add(colId);
        cleaned.push(colId);
      }
    }
  }
  return cleaned.length > 0 ? cleaned : [...DEFAULT_VISIBLE_TABLE_COLUMNS];
}

export interface ItineraryTableRow {
  rowKey: string;
  dayNumber: number;
  dateIso: string;
  dayLocked: boolean;
  placeId: string;
  isAnchor: boolean;
  isHypothesis: boolean;
  isFixed: boolean;
  isDurationLocked: boolean;
  isMustSee: boolean;
  mapsUrlRaw: string;
  cells: Record<TableColumnId, string>;
}

function formatDurationCompact(mins: number): string {
  if (!Number.isFinite(mins) || mins <= 0) return '—';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

function localizeModeShort(mode: string | undefined, lang: AppLanguage): string {
  if (mode === 'WALK') return lang === 'en' ? 'Walk' : 'A piedi';
  if (mode === 'DRIVE' || mode === 'RENT_CAR' || mode === 'PRIVATE_CAR') {
    return lang === 'en' ? 'Car' : 'Auto';
  }
  if (mode === 'METRO') return 'Metro';
  if (mode === 'TRAIN') return lang === 'en' ? 'Train' : 'Treno';
  if (mode === 'TAXI') return 'Taxi';
  if (mode === 'AIRPLANE') return lang === 'en' ? 'Flight' : 'Volo';
  if (mode === 'TRANSIT') return lang === 'en' ? 'Transit' : 'Mezzi';
  return '';
}

export function buildItineraryTableRows(
  itineraries: DayItinerary[],
  config: TripConfig,
  members: GroupMember[],
  lang: AppLanguage
): ItineraryTableRow[] {
  const isEn = lang === 'en';
  const rows: ItineraryTableRow[] = [];

  for (const day of itineraries) {
    const dayLocked = isDayDateLocked(config.lockedDayDates, day.dateIso);
    const displayNumbers = computeDayStopDisplayNumbers(day.stops);

    day.stops.forEach((stop, idx) => {
      if (stop.removedState) return;
      const p = stop.place;
      const isAnchor = Boolean(stop.anchorKind);
      const isHypothesis = Boolean(stop.isHypothesis);
      const fixedBooking = !isAnchor
        ? stop.fixedBooking || findFixedStopByPlaceId(config.fixedStops, p.id)
        : undefined;
      const isFixed = Boolean(fixedBooking);
      const isDurationLocked =
        !isAnchor &&
        (config.lockedStopDurations?.[p.id] !== undefined || isFixed);
      const isMustSee = !isAnchor && getPlaceVoteStatus(p, members) === 'must_see';

      let stopLabel = '—';
      if (stop.anchorKind === 'morning_start') {
        stopLabel = isEn ? 'Start' : 'Partenza';
      } else if (stop.anchorKind === 'midday_break') {
        stopLabel = isEn ? 'Break' : 'Sosta';
      } else if (stop.anchorKind === 'evening_return') {
        stopLabel = isEn ? 'Return' : 'Rientro';
      } else if (isHypothesis) {
        stopLabel = isEn ? 'Option' : 'Ipotesi';
      } else {
        const displayNum = displayNumbers[idx];
        stopLabel = displayNum && displayNum > 0 ? `#${displayNum}` : `#${stop.stopIndex}`;
      }

      const timeSlot =
        stop.arrivalTime && stop.departureTime && stop.arrivalTime !== stop.departureTime
          ? `${stop.arrivalTime}–${stop.departureTime}`
          : stop.arrivalTime || '—';

      const transit = stop.transitFromPrevious;
      const transitLabel =
        transit && transit.durationMinutes > 0
          ? `${transit.durationMinutes} min${
              transit.distanceMeters > 0
                ? ` · ${(transit.distanceMeters / 1000).toFixed(1)} km`
                : ''
            }${
              transit.mode
                ? ` (${localizeModeShort(transit.mode, lang) || transit.modeLabel})`
                : ''
            }`
          : '—';

      let openingStatusLabel = '—';
      if (!isAnchor) {
        if (stop.openingSummary) {
          openingStatusLabel = localizeOpeningSummary(stop.openingSummary, lang);
        } else if (stop.openingStatus === 'open') {
          openingStatusLabel = isEn ? 'Open' : 'Aperto';
        } else if (stop.openingStatus === 'closed') {
          openingStatusLabel = isEn ? 'Closed' : 'Chiuso';
        } else if (stop.openingStatus === 'unknown') {
          openingStatusLabel = isEn ? 'Unverified' : 'Non verificato';
        }
      }

      let fixedBookingLabel = '—';
      if (isFixed) {
        if (fixedBooking?.bookingNote) {
          fixedBookingLabel = isEn ? 'Locked · Booked' : 'Fissa · Prenotata';
        } else {
          fixedBookingLabel = isEn ? 'Locked' : 'Fissa';
        }
      } else if (dayLocked) {
        fixedBookingLabel = isEn ? 'Day locked' : 'Giornata bloccata';
      }

      const noteParts: string[] = [];
      const bookingCode = fixedBooking?.bookingNote;
      if (bookingCode) {
        noteParts.push(
          isEn ? `Booking: ${bookingCode}` : `Prenotazione: ${bookingCode}`
        );
      }
      if (stop.userCustomNote && stop.userCustomNote.trim()) {
        noteParts.push(stop.userCustomNote.trim());
      }
      if (p.note && p.note.trim()) {
        noteParts.push(p.note.trim());
      }

      const mapsUrlRaw =
        p.googleMapsUrl ||
        `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;

      rows.push({
        rowKey: `${day.dateIso}-${day.dayNumber}-${idx}-${p.id}`,
        dayNumber: day.dayNumber,
        dateIso: day.dateIso,
        dayLocked,
        placeId: p.id,
        isAnchor,
        isHypothesis,
        isFixed,
        isDurationLocked,
        isMustSee,
        mapsUrlRaw,
        cells: {
          day: `${isEn ? 'D' : 'G'}${day.dayNumber}`,
          date: day.date || day.dateIso,
          stopNumber: stopLabel,
          timeSlot,
          duration: formatDurationCompact(stop.durationMinutes),
          durationLocked: isAnchor
            ? '—'
            : isDurationLocked
            ? isEn
              ? 'Yes'
              : 'Sì'
            : isEn
            ? 'No'
            : 'No',
          title: p.title,
          category: isAnchor
            ? isEn
              ? 'Base / Logistics'
              : 'Base / Logistica'
            : isEn
            ? localizeCategoryLabel(p.category, lang)
            : p.category,
          role: localizeRoleLabel(p.role, lang),
          neighborhood: extractNeighborhoodLabel(p) || '—',
          address: p.address || '—',
          transit: transitLabel,
          openingStatus: openingStatusLabel,
          fixedBooking: fixedBookingLabel,
          mustSee: isMustSee ? (isEn ? 'Yes' : 'Sì') : '—',
          note: noteParts.join(' · ') || '—',
          mapsUrl: mapsUrlRaw,
        },
      });
    });
  }

  return rows;
}

/**
 * Escapes a single CSV value per RFC-4180.
 */
export function escapeCsvCell(raw: string): string {
  const s = raw ?? '';
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Generates a UTF-8 BOM RFC-4180 CSV of the complete itinerary.
 * ALWAYS exports ALL complete columns (regardless of which columns are hidden in the table UI).
 */
export function generateItineraryCsv(
  itineraries: DayItinerary[],
  config: TripConfig,
  members: GroupMember[],
  lang: AppLanguage = 'it'
): string {
  const rows = buildItineraryTableRows(itineraries, config, members, lang);
  const headers = ITINERARY_TABLE_COLUMNS.map((col) =>
    escapeCsvCell(lang === 'en' ? col.labelEn : col.labelIt)
  );
  const lines: string[] = [headers.join(',')];

  for (const row of rows) {
    const values = ITINERARY_TABLE_COLUMNS.map((col) =>
      escapeCsvCell(row.cells[col.id] === '—' ? '' : row.cells[col.id])
    );
    lines.push(values.join(','));
  }

  return `\uFEFF${lines.join('\r\n')}`;
}
