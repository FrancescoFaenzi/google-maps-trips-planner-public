import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import {
  AnchorStopKind,
  BookingStatusLevel,
  PlaceCategory,
  PlaceRole,
} from '../types/trip';

export type AppLanguage = 'it' | 'en';

const STORAGE_KEY = 'gmtp_app_language';

interface LanguageContextValue {
  lang: AppLanguage;
  isEn: boolean;
  locale: string;
  setLang: (next: AppLanguage) => void;
  toggleLang: () => void;
  tx: (it: string, en: string) => string;
}

const LanguageContext = createContext<LanguageContextValue>({
  lang: 'it',
  isEn: false,
  locale: 'it-IT',
  setLang: () => {},
  toggleLang: () => {},
  tx: (it) => it,
});

export function getStoredLanguage(): AppLanguage {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'it') return saved;
  } catch {
    // Ignore storage errors
  }
  return 'it';
}

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<AppLanguage>(() => getStoredLanguage());

  const setLang = (next: AppLanguage) => {
    setLangState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage errors
    }
  };

  const toggleLang = () => setLang(lang === 'it' ? 'en' : 'it');

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const value = useMemo<LanguageContextValue>(
    () => ({
      lang,
      isEn: lang === 'en',
      locale: lang === 'en' ? 'en-GB' : 'it-IT',
      setLang,
      toggleLang,
      tx: (it: string, en: string) => (lang === 'en' ? en : it),
    }),
    [lang]
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
};

export function useLanguage(): LanguageContextValue {
  return useContext(LanguageContext);
}

// ============================================================================
// Crisp Cross-Platform SVG Flag Icons (consistent on Windows, macOS, Linux)
// ============================================================================

export const FlagIT: React.FC<{ className?: string }> = ({ className = 'w-4 h-3' }) => (
  <svg
    viewBox="0 0 24 16"
    className={`${className} rounded-[2px] ring-1 ring-black/10 shrink-0`}
    aria-hidden="true"
  >
    <rect x="0" y="0" width="8" height="16" fill="#009246" />
    <rect x="8" y="0" width="8" height="16" fill="#FFFFFF" />
    <rect x="16" y="0" width="8" height="16" fill="#CE2B37" />
  </svg>
);

export const FlagEN: React.FC<{ className?: string }> = ({ className = 'w-4 h-3' }) => (
  <svg
    viewBox="0 0 24 16"
    className={`${className} rounded-[2px] ring-1 ring-black/10 shrink-0`}
    aria-hidden="true"
  >
    <rect width="24" height="16" fill="#012169" />
    <path d="M0 0 L24 16 M24 0 L0 16" stroke="#FFFFFF" strokeWidth="3.2" />
    <path d="M0 0 L24 16 M24 0 L0 16" stroke="#C8102E" strokeWidth="1.6" />
    <path d="M12 0 V16 M0 8 H24" stroke="#FFFFFF" strokeWidth="5.2" />
    <path d="M12 0 V16 M0 8 H24" stroke="#C8102E" strokeWidth="3" />
  </svg>
);

// ============================================================================
// Pure Display Localization Helpers (IT returned untouched; EN translates ONLY
// app-generated strings — NEVER touches Google Maps or user list contents!)
// ============================================================================

const EN_SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const EN_SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const IT_SHORT_DAYS = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'];
const IT_SHORT_MONTHS = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];

function parseIsoDateSafe(iso: string): Date | null {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatLocalizedDayLabel(dateIso: string, lang: AppLanguage, fallback?: string): string {
  const d = parseIsoDateSafe(dateIso);
  if (!d) return fallback || dateIso;
  if (lang === 'it') {
    return `${IT_SHORT_DAYS[d.getDay()]} ${d.getDate()} ${IT_SHORT_MONTHS[d.getMonth()]}`;
  }
  return `${EN_SHORT_DAYS[d.getDay()]} ${d.getDate()} ${EN_SHORT_MONTHS[d.getMonth()]}`;
}

export function formatLocalizedDateRange(startIso: string, endIso: string, lang: AppLanguage): string {
  const s = parseIsoDateSafe(startIso);
  const e = parseIsoDateSafe(endIso);
  if (!s || !e) return `${startIso} → ${endIso}`;
  const months = lang === 'en' ? EN_SHORT_MONTHS : IT_SHORT_MONTHS;
  if (s.getTime() === e.getTime()) {
    return `${s.getDate()} ${months[s.getMonth()]} ${s.getFullYear()}`;
  }
  if (s.getFullYear() === e.getFullYear() && s.getMonth() === e.getMonth()) {
    return `${s.getDate()} – ${e.getDate()} ${months[e.getMonth()]} ${e.getFullYear()}`;
  }
  if (s.getFullYear() === e.getFullYear()) {
    return `${s.getDate()} ${months[s.getMonth()]} – ${e.getDate()} ${months[e.getMonth()]} ${e.getFullYear()}`;
  }
  return `${s.getDate()} ${months[s.getMonth()]} ${s.getFullYear()} – ${e.getDate()} ${months[e.getMonth()]} ${e.getFullYear()}`;
}

export function localizeRoleLabel(role: PlaceRole, lang: AppLanguage): string {
  if (lang === 'it') {
    const itMap: Record<PlaceRole, string> = {
      attraction: 'Attrazione / Visita',
      food: 'Food / Vino / Caffè',
      lodging: 'Alloggio / Hotel',
      logistics: 'Logistica / Parking',
      utility: 'Utility (escluso)',
    };
    return itMap[role];
  }
  const enMap: Record<PlaceRole, string> = {
    attraction: 'Attraction / Sightseeing',
    food: 'Food / Wine / Cafe',
    lodging: 'Lodging / Hotel',
    logistics: 'Logistics / Parking',
    utility: 'Utility (excluded)',
  };
  return enMap[role];
}

export function localizeCategoryLabel(cat: PlaceCategory, lang: AppLanguage): string {
  if (lang === 'it') {
    const itMap: Record<PlaceCategory, string> = {
      Sightseeing: 'Monumento & Attrazione',
      'Culture & Museum': 'Museo & Cultura',
      'Food & Drink': 'Ristorante & Cucina',
      'Cafe & Bakery': 'Caffè, Bar & Pasticceria',
      'Nature & Outdoors': 'Natura & Parchi',
      Viewpoint: 'Belvedere & Panorama',
      'Shopping & Nightlife': 'Negozi, Mercati & Locali',
      Other: 'Altro luogo',
    };
    return itMap[cat] || cat;
  }
  const enMap: Record<PlaceCategory, string> = {
    Sightseeing: 'Monuments & Sights',
    'Culture & Museum': 'Museums & Culture',
    'Food & Drink': 'Restaurants & Dining',
    'Cafe & Bakery': 'Cafes & Bakeries',
    'Nature & Outdoors': 'Nature & Parks',
    Viewpoint: 'Viewpoints & Scenery',
    'Shopping & Nightlife': 'Shops, Markets & Nightlife',
    Other: 'Other place',
  };
  return enMap[cat] || cat;
}

export function localizeAnchorKind(kind: AnchorStopKind | 'base', lang: AppLanguage): string {
  if (lang === 'it') {
    switch (kind) {
      case 'morning_start':
        return 'Partenza mattutina';
      case 'midday_break':
        return 'Sosta intermedia';
      case 'evening_return':
        return 'Rientro definitivo';
      default:
        return 'Base / Alloggio';
    }
  }
  switch (kind) {
    case 'morning_start':
      return 'Morning start';
    case 'midday_break':
      return 'Midday break';
    case 'evening_return':
      return 'Evening return';
    default:
      return 'Base / Hotel';
  }
}

export function localizeBookingLabel(status: BookingStatusLevel, lang: AppLanguage): string {
  if (lang === 'it') {
    switch (status) {
      case 'mandatory':
        return 'Obbligo prenotare';
      case 'recommended':
        return 'Meglio prenotare';
      case 'not_needed':
        return 'Non serve prenotare';
      default:
        return 'No info su prenotazione';
    }
  }
  switch (status) {
    case 'mandatory':
      return 'Booking required';
    case 'recommended':
      return 'Booking recommended';
    case 'not_needed':
      return 'No booking needed';
    default:
      return 'No booking info';
  }
}

export function localizePrimaryLinkLabel(label: string, lang: AppLanguage): string {
  if (lang === 'it') return label;
  switch (label) {
    case 'Sito prenotazione':
      return 'Booking site';
    case 'Sito ufficiale':
      return 'Official website';
    case 'Sito luogo':
      return 'Venue website';
    case 'Scheda Google Maps':
      return 'Google Maps listing';
    default:
      return label;
  }
}

export function localizeBookingReason(reason: string, lang: AppLanguage): string {
  if (lang === 'it' || !reason) return reason;
  const exactMap: Record<string, string> = {
    // Official website checks (server.ts)
    'Il sito ufficiale indica prenotazione obbligatoria o ingresso a fascia oraria.':
      'The official website indicates mandatory booking or timed entry.',
    'Il sito ufficiale segnala prenotazione anticipata obbligatoria.':
      'The official website indicates advance booking is required.',
    'Il sito ufficiale indica accesso libero senza prenotazione.':
      'The official website indicates free walk-in access with no booking needed.',
    'Biglietteria/prenotazione trovata sul sito ufficiale; consigliata in anticipo.':
      'Ticketing/booking found on the official website; advance booking is recommended.',
    'Link di prenotazione tavolo rilevato sul sito ufficiale.':
      'Table reservation link detected on the official website.',
    'Prenotazione o acquisto biglietti disponibile sul sito ufficiale.':
      'Reservation or ticket purchase available on the official website.',
    'Sito non leggibile automaticamente o senza indicazioni esplicite: verifica dal link.':
      'Website could not be read automatically or has no explicit info: check via link.',
    'Nessun dato certo su Google Places: verifica disponibilità dal link.':
      'No definitive data on Google Places: check availability via link.',

    // Google Places signals (server.ts + bookingVerification.ts)
    'Google Places segnala prenotazione tavolo attiva; consigliata.':
      'Google Places indicates active table reservations; booking recommended.',
    'Google Places segnala prenotazione tavolo disponibile; consigliata.':
      'Google Places indicates table reservations are available; booking recommended.',
    'Prenotabile secondo Google Places; verifica fasce orarie dal sito.':
      'Bookable according to Google Places; check time slots on the website.',
    'Google Places segnala possibilità di prenotazione anticipata.':
      'Google Places indicates advance booking is available.',
    'Google Places indica accesso diretto senza prenotazione.':
      'Google Places indicates walk-in entry with no booking needed.',
    'Google Places indica accesso libero senza prenotazione.':
      'Google Places indicates free entry with no booking needed.',
    'Spazio pubblico aperto, nessuna prenotazione richiesta.':
      'Open public space, no advance booking required.',
    'Prenotazione non confermata da Google Places: avvia verifica sito ufficiale.':
      'Booking not confirmed by Google Places: check the official website.',
    'Nessun dato certo su prenotazione: controlla dal link luogo.':
      'No definitive booking data: check via the venue link.',
    'Nessun sito ufficiale disponibile su Google Places per verificare la prenotazione.':
      'No official website available on Google Places to verify booking.',
    'Google Places indica che questo locale accetta prenotazioni.':
      'Google Places indicates this venue accepts reservations.',
    'Attrazione culturale o museo ad alta affluenza: verifica biglietti online.':
      'High-demand cultural venue or museum: check tickets online.',
    'Ristorante/enoteca: prenotazione consigliata soprattutto a cena o nei weekend.':
      'Restaurant/wine bar: booking recommended, especially for dinner or weekends.',

    // Manual overrides (bookingVerification.ts)
    'Impostato manualmente: prenotazione obbligatoria.':
      'Manually set: booking required.',
    'Impostato manualmente: consigliato prenotare.':
      'Manually set: booking recommended.',
    'Impostato manualmente: nessuna prenotazione necessaria.':
      'Manually set: no booking needed.',
    'Impostato manualmente: da verificare.':
      'Manually set: to be verified.',
    'Impostato manualmente dall’utente.': 'Manually set by user.',
    "Impostato manualmente dall'utente.": 'Manually set by user.',
  };
  if (exactMap[reason]) return exactMap[reason];

  return reason
    .replace(/^Sito ufficiale:/i, 'Official website:')
    .replace(/biglietti obbligatori|prenotazione obbligatoria/gi, 'advance booking required')
    .replace(/prenotazione consigliata/gi, 'booking recommended')
    .replace(/accesso libero|nessuna prenotazione/gi, 'no booking needed')
    .replace(/Impostato manualmente/gi, 'Manually set');
}

export function localizeOpeningSummary(summary: string | undefined, lang: AppLanguage): string {
  if (!summary || lang === 'it') return summary || '';
  if (summary === 'Chiuso definitivamente') return 'Permanently closed';
  if (summary === 'Chiuso temporaneamente') return 'Temporarily closed';
  if (summary === 'Aperto 24h') return 'Open 24h';
  if (summary === 'Orari non verificati') return 'Hours not verified';

  const dayMap: Record<string, string> = {
    domenica: 'Sunday',
    lunedì: 'Monday',
    martedì: 'Tuesday',
    mercoledì: 'Wednesday',
    giovedì: 'Thursday',
    venerdì: 'Friday',
    sabato: 'Saturday',
    'questo giorno': 'this day',
  };

  if (summary.startsWith('Chiuso ')) {
    const rest = summary.slice(7).trim();
    const mapped = dayMap[rest.toLowerCase()] || rest;
    return `Closed ${mapped}`;
  }
  if (summary.startsWith('Aperto ')) {
    return `Open ${summary.slice(7)}`;
  }
  if (summary.startsWith('Apre alle ')) {
    return `Opens at ${summary.slice(10)}`;
  }
  if (summary.startsWith('Chiude alle ')) {
    return `Closes at ${summary.slice(12)}`;
  }
  return summary;
}

export function localizeDwellRationale(text: string | undefined, lang: AppLanguage): string | undefined {
  if (!text || lang === 'it') return text;

  const exact: Record<string, string> = {
    'Partenza mattutina dalla base': 'Morning departure from base',
    'Rientro definitivo serale': 'Evening return to base',
  };
  if (exact[text]) return exact[text];

  return text
    .replace(/^Sosta intermedia\b/, 'Midday break')
    .replace(/^Colazione e caffè\b/, 'Breakfast & coffee')
    .replace(/^Pranzo\b/, 'Lunch')
    .replace(/^Aperitivo \/ Wine Bar\b/, 'Aperitivo / Wine Bar')
    .replace(/^Cena\b/, 'Dinner')
    .replace(/^Visita museo \/ mostra\b/, 'Museum / exhibition visit')
    .replace(/^Pasto \/ degustazione\b/, 'Meal / tasting')
    .replace(/^Pausa caffè \/ pasticceria\b/, 'Coffee / bakery break')
    .replace(/^Punto panoramico e foto\b/, 'Viewpoint & photos')
    .replace(/^Natura, parco o spiaggia\b/, 'Nature, park or beach')
    .replace(/^Esplorazione monumento \/ borgo\b/, 'Monument / neighborhood exploration')
    .replace(/ritmo rilassato/gi, 'relaxed pace')
    .replace(/ritmo bilanciato/gi, 'balanced pace')
    .replace(/ritmo moderato/gi, 'moderate pace')
    .replace(/ritmo intenso/gi, 'packed pace')
    .replace(/\bper\b/, 'for');
}

export function localizeMustSeeWarningReason(reason: string, lang: AppLanguage): string {
  if (lang === 'it') return reason;
  const map: Record<string, string> = {
    'Risulta chiuso definitivamente su Google Places.':
      'Marked as permanently closed on Google Places.',
    'Risulta chiuso temporaneamente su Google Places.':
      'Marked as temporarily closed on Google Places.',
    'Chiuso in tutte le date selezionate del viaggio.':
      'Closed on all selected trip dates.',
    'Non inserito per vincoli di orario o perimetro attivo.':
      'Not scheduled due to time window or active area constraints.',
  };
  return map[reason] || reason;
}

export function localizeDefaultMemberName(name: string, lang: AppLanguage): string {
  if (lang === 'en' && name === 'Io (Organizzatore)') {
    return 'Me (Organizer)';
  }
  return name;
}

export function localizeTripTitle(title: string, lang: AppLanguage): string {
  if (!title) return title;
  if (lang === 'it') {
    return title
      .replace(/^Trip to\s+/i, 'Viaggio a ')
      .replace(/^Map area\b/i, 'Area mappa')
      .replace(/\(Lasso\)/gi, '(Lazo)')
      .replace(/\bSub-area\b/gi, 'Sottoarea');
  }
  return title
    .replace(/^Viaggio a\s+/i, 'Trip to ')
    .replace(/^Area mappa\b/i, 'Map area')
    .replace(/\(Lazo\)/gi, '(Lasso)')
    .replace(/\bSottoarea\b/gi, 'Sub-area');
}

export function localizeDayTitle(title: string, lang: AppLanguage): string {
  if (lang === 'it') return title;
  return title
    .replace(/^Esplorazione\s+/i, 'Exploring ')
    .replace(/^Giornata a\s+/i, 'Day in ')
    .replace(/^Giorno\s+(\d+)/i, 'Day $1');
}

export function localizeHybridOptionLabel(id: string, fallback: string, lang: AppLanguage): string {
  if (lang === 'it') return fallback;
  const map: Record<string, string> = {
    walk: 'Walk',
    metro: 'Metro / Bus',
    taxi: 'Taxi / Uber',
    train: 'Train',
    rent_car: 'Rental Car',
    private_car: 'Private Car',
    airplane: 'Flight',
    WALK: 'Walk',
    METRO: 'Metro / Bus',
    TAXI: 'Taxi / Uber',
    TRAIN: 'Train',
    RENT_CAR: 'Rental Car',
    PRIVATE_CAR: 'Private Car',
    AIRPLANE: 'Flight',
  };
  return map[id] || fallback;
}

export function localizeHybridOptionDesc(id: string, fallback: string, lang: AppLanguage): string {
  if (lang === 'it') return fallback;
  const map: Record<string, string> = {
    walk: 'Short walks (< 1.3 km)',
    metro: 'Urban public transit',
    taxi: 'Direct ride on demand',
    train: 'Regional & high-speed rail',
    rent_car: 'Self-drive / road trip',
    private_car: 'Private car or driver',
    airplane: 'Long-haul routes (> 400 km)',
  };
  return map[id] || fallback;
}

export function localizeTransitModeLabel(modeLabel: string, lang: AppLanguage): string {
  if (lang === 'it') return modeLabel;
  const map: Record<string, string> = {
    'A piedi': 'Walk',
    'A piedi (breve)': 'Short walk',
    Metro: 'Metro',
    Bus: 'Bus',
    Tram: 'Tram',
    'Metro / Bus': 'Metro / Bus',
    'Bus / Suburbana': 'Bus / Suburban',
    'Taxi / Uber': 'Taxi / Uber',
    'Taxi / Transfer': 'Taxi / Transfer',
    Treno: 'Train',
    'Treno / RER': 'Train / RER',
    'Treno Regionale': 'Regional Train',
    'Treno Alta Velocità': 'High-Speed Train',
    'Treno Espresso': 'Express Train',
    Auto: 'Car',
    'Auto Noleggio': 'Rental Car',
    'Rental Car': 'Rental Car',
    'Auto Privata': 'Private Car',
    Aereo: 'Flight',
    Volo: 'Flight',
    'Volo diretto': 'Direct Flight',
    Transfer: 'Transfer',
  };
  return map[modeLabel] || modeLabel;
}

export function localizeTransitDetails(details: string | undefined, lang: AppLanguage): string | undefined {
  if (!details || lang === 'it') return details;
  const map: Record<string, string> = {
    'Solo a piedi': 'Walking only',
    'Distanza ravvicinata': 'Short distance',
    'Trasporto pubblico': 'Public transit',
    'Corsa diretta': 'Direct ride',
    'Collegamento ferroviario': 'Rail connection',
    'Percorso in auto': 'Driving route',
    'Auto / driver privato': 'Private car / driver',
    'Tratta aerea': 'Flight segment',
    'Passeggiata di quartiere': 'Neighborhood walk',
    'Corsa breve': 'Short ride',
    '1-2 fermate': '1–2 stops',
    'Trasferimento serale diretto': 'Direct evening transfer',
    'Corsa urbana veloce': 'Fast urban ride',
    'Trasferimento privato': 'Private transfer',
    'Breve tragitto in auto': 'Short drive',
    'Camminata lunga': 'Long walk',
    'Tratta stradale regionale': 'Regional drive',
    'Linea ferroviaria': 'Rail line',
    'Tratta inter-urbana': 'Inter-urban route',
    'Transfer fuori città': 'Out-of-town transfer',
    'Trasporto extraurbano': 'Suburban transit',
    'Solo piedi abilitato': 'Walking-only mode',
    'Tratta intercity': 'Intercity route',
    'Tappa Road Trip': 'Road trip leg',
    'Trasferimento lungo': 'Long transfer',
    'Volo regionale': 'Regional flight',
    'Volo interno / regionale': 'Domestic / regional flight',
    'Volo interno / lungo raggio': 'Domestic / long-haul flight',
    'Ferrovia lunga percorrenza': 'Long-distance rail',
    'Tappa autostradale': 'Highway leg',
    'Trasferimento lungo raggio': 'Long-range transfer',
  };
  return map[details] || details;
}

export function localizeDietaryOption(opt: string, lang: AppLanguage): string {
  if (lang === 'en') return opt;
  const map: Record<string, string> = {
    None: 'Nessuna',
    Vegetarian: 'Vegetariana',
    Vegan: 'Vegana',
    'Gluten-Free': 'Senza Glutine',
    Halal: 'Halal',
    Kosher: 'Kosher',
    Pescatarian: 'Pescetariana',
    'Dairy-Free': 'Senza Lattosio',
  };
  return map[opt] || opt;
}

export function localizeGroupSummaryText(summaryText: string, lang: AppLanguage): string {
  if (lang === 'it') return summaryText;
  return summaryText
    .replace(/\bRitmo Rilassato\b/g, 'Relaxed pace')
    .replace(/\bRitmo Bilanciato\b/g, 'Balanced pace')
    .replace(/\bRitmo Intenso\b/g, 'Packed pace')
    .replace(/\bDieta:/g, 'Dietary:')
    .replace(/\bInteressi:/g, 'Interests:');
}


