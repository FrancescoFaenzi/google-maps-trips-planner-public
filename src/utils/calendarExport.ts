import { DayItinerary, TravelMode } from '../types/trip';
import { localizeOpeningSummary } from '../i18n/LanguageContext';
import {
  MINUTES_PER_DAY,
  formatMinutesClock,
  parseHHMMToMinutes,
  resolveMonotonicMinutes,
  shiftIsoDateDays,
} from './timeUtils';

export function generateGoogleMapsDirectionsUrl(
  stops: DayItinerary['stops'],
  travelMode: TravelMode
): string {
  const activeStops = stops.filter((s) => !s.removedState);
  if (activeStops.length < 2) {
    if (activeStops.length === 1) {
      const p = activeStops[0].place;
      return p.googleMapsUrl || `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;
    }
    return 'https://www.google.com/maps';
  }

  const origin = `${activeStops[0].place.lat},${activeStops[0].place.lng}`;
  const destination = `${activeStops[activeStops.length - 1].place.lat},${activeStops[activeStops.length - 1].place.lng}`;
  const waypoints = activeStops.slice(1, -1).map((s) => `${s.place.lat},${s.place.lng}`);

  let modeParam = 'walking';
  if (travelMode === 'DRIVE') modeParam = 'driving';
  if (travelMode === 'TRANSIT') modeParam = 'transit';

  let url = `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(origin)}&destination=${encodeURIComponent(destination)}&travelmode=${modeParam}`;
  if (waypoints.length > 0) {
    url += `&waypoints=${encodeURIComponent(waypoints.join('|'))}`;
  }

  return url;
}

/**
 * Escapes text per RFC 5545 Section 3.3.11 (backslash, semicolon, comma, CRLF/LF).
 */
export function escapeIcsText(raw: string): string {
  return (raw || '')
    .replace(/\\/g, '\\\\')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/**
 * Folds a single ICS content line to <= 75 UTF-8 octets per RFC 5545 Section 3.1.
 */
export function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;

  const chunks: string[] = [];
  let current = '';
  let currentBytes = 0;
  let limit = 75;

  for (const ch of line) {
    const chBytes = encoder.encode(ch).length;
    if (currentBytes + chBytes > limit && current.length > 0) {
      chunks.push(current);
      current = ' ' + ch;
      currentBytes = 1 + chBytes;
      limit = 75;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }
  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks.join('\r\n');
}

function formatIcsLocalDateTime(baseDateIso: string, unwrappedMins: number): string {
  const dayOffset = Math.floor(unwrappedMins / MINUTES_PER_DAY);
  const shiftedIso = dayOffset === 0 ? baseDateIso : shiftIsoDateDays(baseDateIso, dayOffset);
  const dateClean = shiftedIso.replace(/-/g, '');
  const timeClean = formatMinutesClock(unwrappedMins).replace(':', '') + '00';
  return `${dateClean}T${timeClean}`;
}

export function generateICSFile(
  itineraries: DayItinerary[],
  tripTitle: string,
  lang: 'it' | 'en' = 'it'
): string {
  const isEn = lang === 'en';
  const events: string[] = [];
  const stampDate = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const dayPrefix = isEn ? 'D' : 'G';

  itineraries.forEach((day) => {
    const baseDateIso = day.dateIso || new Date().toISOString().slice(0, 10);
    const dayDateClean = baseDateIso.replace(/-/g, '');

    let sightseeingCounter = 0;
    let monotonicCursorMins = parseHHMMToMinutes(day.startTime || '08:30', 510);

    day.stops.forEach((stop) => {
      if (stop.removedState) return;
      const p = stop.place;

      // Resolve arrival monotonically so late-night stops past 00:00 advance to baseDateIso + 1
      const isParallelHypothesis = Boolean(stop.isHypothesis && stop.overlapsWithStopTitle);
      const startMins = isParallelHypothesis
        ? parseHHMMToMinutes(stop.arrivalTime, monotonicCursorMins % MINUTES_PER_DAY)
        : resolveMonotonicMinutes(stop.arrivalTime, monotonicCursorMins);

      let endMins: number;
      if (stop.durationMinutes > 0) {
        // Prefer exact duration when departureTime would otherwise wrap below arrivalTime
        const rawEnd = resolveMonotonicMinutes(stop.departureTime, startMins);
        endMins = rawEnd > startMins ? rawEnd : startMins + stop.durationMinutes;
      } else {
        endMins = startMins + 10;
      }

      if (!isParallelHypothesis) {
        monotonicCursorMins = Math.max(monotonicCursorMins, endMins);
      }

      const dtStart = formatIcsLocalDateTime(baseDateIso, startMins);
      const dtEnd = formatIcsLocalDateTime(baseDateIso, endMins);

      const uid = `gmtp-${dayDateClean}-${day.dayNumber}-${stop.stopIndex}@googlemapstripsplanner.app`;
      const hoursLine =
        !stop.anchorKind && stop.openingSummary
          ? `\n${isEn ? 'Hours' : 'Orari'}: ${localizeOpeningSummary(stop.openingSummary, lang)}`
          : '';

      let summaryPrefix = '';
      let roleLine = '';
      if (stop.anchorKind === 'morning_start') {
        summaryPrefix = `${dayPrefix}${day.dayNumber} · ${isEn ? 'Start' : 'Partenza'}`;
        roleLine = isEn ? 'Morning start' : 'Partenza mattutina';
      } else if (stop.anchorKind === 'midday_break') {
        summaryPrefix = `${dayPrefix}${day.dayNumber} · ${isEn ? 'Midday break' : 'Sosta intermedia'}`;
        roleLine = isEn
          ? `Midday break (${stop.durationMinutes} min)`
          : `Sosta intermedia (${stop.durationMinutes} min)`;
      } else if (stop.anchorKind === 'evening_return') {
        summaryPrefix = `${dayPrefix}${day.dayNumber} · ${isEn ? 'Evening return' : 'Rientro serale'}`;
        roleLine = isEn ? 'Evening return' : 'Rientro definitivo serale';
      } else {
        sightseeingCounter++;
        summaryPrefix = `${dayPrefix}${day.dayNumber} · #${sightseeingCounter}`;
        roleLine = isEn
          ? `Stop #${sightseeingCounter} (Duration: ${stop.durationMinutes} min)`
          : `Tappa #${sightseeingCounter} (Durata: ${stop.durationMinutes} min)`;
      }

      const rawDescription = isEn
        ? `Trip: ${tripTitle}\nDay ${day.dayNumber} (${day.dateIso || day.date}): ${roleLine}${hoursLine}\nAddress: ${p.address || '-'}\nNotes: ${p.note || '-'}\nGoogle Maps: ${p.googleMapsUrl || ''}`
        : `Viaggio: ${tripTitle}\nGiorno ${day.dayNumber} (${day.date}): ${roleLine}${hoursLine}\nIndirizzo: ${p.address || '-'}\nNote: ${p.note || '-'}\nGoogle Maps: ${p.googleMapsUrl || ''}`;

      const eventLines = [
        'BEGIN:VEVENT',
        `UID:${uid}`,
        `DTSTAMP:${stampDate}T120000Z`,
        `DTSTART:${dtStart}`,
        `DTEND:${dtEnd}`,
        `SUMMARY:${escapeIcsText(`${summaryPrefix}: ${p.title}`)}`,
        `LOCATION:${escapeIcsText(p.address || '')}`,
        `GEO:${p.lat};${p.lng}`,
        `DESCRIPTION:${escapeIcsText(rawDescription)}`,
        'STATUS:CONFIRMED',
        'END:VEVENT',
      ].map(foldIcsLine);

      events.push(eventLines.join('\r\n'));
    });
  });

  const headerLines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:-//Google Maps Trips Planner//Itinerary Export//${isEn ? 'EN' : 'IT'}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    foldIcsLine(`X-WR-CALNAME:${escapeIcsText(`${tripTitle} ${isEn ? 'Itinerary' : 'Itinerario'}`)}`),
  ];

  return [...headerLines, ...events, 'END:VCALENDAR'].join('\r\n');
}

export function downloadFile(content: string, fileName: string, contentType: string) {
  const blob = new Blob([content], { type: contentType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
