/**
 * Structured error codes shared between backend routes, local parsers, and UI
 * so every error message renders cleanly in both Italian and English.
 */

export type AppErrorCode =
  | 'MAPS_URL_MISSING'
  | 'MAPS_URL_INVALID'
  | 'MAPS_LIST_HTTP_ERROR'
  | 'MAPS_LIST_DATA_NOT_FOUND'
  | 'MAPS_LIST_FETCH_ERROR'
  | 'MAPS_LIST_UNRECOGNIZED_FORMAT'
  | 'MAPS_LIST_TIMEOUT'
  | 'MAPS_SYNC_EMPTY_LISTS'
  | 'MAPS_SYNC_UNEXPECTED'
  | 'BOOKING_TITLE_MISSING'
  | 'BOOKING_VERIFY_FAILED'
  | 'BACKUP_INVALID_PLACES'
  | 'IMPORT_FILE_TOO_LARGE'
  | 'IMPORT_JSON_INVALID'
  | 'IMPORT_STRUCTURE_INVALID'
  | 'IMPORT_TRIP_NO_DAYS'
  | 'IMPORT_TRIP_INVALID_STOPS'
  | 'IMPORT_DAY_INVALID_STOPS'
  | 'IMPORT_ITINERARY_UNSUPPORTED'
  | 'IMPORT_GROUP_INVALID'
  | 'IMPORT_GROUP_NO_MEMBERS'
  | 'IMPORT_GROUP_NO_VALID_MEMBERS'
  | 'TAKEOUT_UNSUPPORTED_ARCHIVE'
  | 'TAKEOUT_NO_PLACES_FOUND'
  | 'TAKEOUT_PARSE_FAILED'
  | 'SYNC_FAILED'
  | 'LIST_SYNC_FAILED'
  | 'INVALID_BACKUP_FORMAT';

export class CodedAppError extends Error {
  readonly code: AppErrorCode;
  readonly detail?: string;

  constructor(code: AppErrorCode, fallbackItMessage: string, detail?: string) {
    super(fallbackItMessage);
    this.name = 'CodedAppError';
    this.code = code;
    this.detail = detail;
  }
}

const ERROR_MESSAGES: Record<AppErrorCode, { it: string; en: string }> = {
  MAPS_URL_MISSING: {
    it: 'URL mancante.',
    en: 'URL is missing.',
  },
  MAPS_URL_INVALID: {
    it: 'URL non valido. Inserisci un link condiviso di Google Maps (es. https://maps.app.goo.gl/...).',
    en: 'Invalid URL. Enter a shared Google Maps link (e.g. https://maps.app.goo.gl/...).',
  },
  MAPS_LIST_HTTP_ERROR: {
    it: 'Impossibile aprire la lista. Verifica che sia condivisa tramite link.',
    en: 'Could not open the list. Check that it is shared via link.',
  },
  MAPS_LIST_DATA_NOT_FOUND: {
    it: 'Impossibile trovare i dati della lista condivisa. Verifica che il link sia una lista di Google Maps condivisa pubblicamente o tramite link.',
    en: 'Could not find shared list data. Make sure the link points to a publicly or link-shared Google Maps list.',
  },
  MAPS_LIST_FETCH_ERROR: {
    it: 'Errore nel recupero dei luoghi della lista.',
    en: 'Error fetching places from the list.',
  },
  MAPS_LIST_UNRECOGNIZED_FORMAT: {
    it: 'Formato della risposta Google Maps non riconosciuto.',
    en: 'Unrecognized Google Maps response format.',
  },
  MAPS_LIST_TIMEOUT: {
    it: 'Timeout durante il caricamento della lista Google Maps. Riprova tra poco.',
    en: 'Timed out while loading the Google Maps list. Please try again shortly.',
  },
  MAPS_SYNC_EMPTY_LISTS: {
    it: 'Nessuna lista da sincronizzare.',
    en: 'No lists to synchronize.',
  },
  MAPS_SYNC_UNEXPECTED: {
    it: 'Errore imprevisto durante la sincronizzazione.',
    en: 'Unexpected error during synchronization.',
  },
  BOOKING_TITLE_MISSING: {
    it: 'Titolo luogo mancante.',
    en: 'Place title is missing.',
  },
  BOOKING_VERIFY_FAILED: {
    it: 'Impossibile completare la verifica sul sito ufficiale.',
    en: 'Could not complete official website verification.',
  },
  BACKUP_INVALID_PLACES: {
    it: 'File di backup non valido: manca l’elenco dei luoghi salvati.',
    en: 'Invalid backup file: saved places list is missing.',
  },
  IMPORT_FILE_TOO_LARGE: {
    it: 'File troppo grande o vuoto.',
    en: 'File is too large or empty.',
  },
  IMPORT_JSON_INVALID: {
    it: 'Il file non contiene un JSON valido.',
    en: 'The file does not contain valid JSON.',
  },
  IMPORT_STRUCTURE_INVALID: {
    it: 'Struttura JSON non riconosciuta.',
    en: 'Unrecognized JSON structure.',
  },
  IMPORT_TRIP_NO_DAYS: {
    it: 'L’itinerario completo importato non contiene giornate.',
    en: 'The imported full itinerary contains no days.',
  },
  IMPORT_TRIP_INVALID_STOPS: {
    it: 'Una o più giornate nell’itinerario importato hanno tappe non valide.',
    en: 'One or more days in the imported itinerary have invalid stops.',
  },
  IMPORT_DAY_INVALID_STOPS: {
    it: 'La singola giornata importata non contiene tappe valide.',
    en: 'The imported single day contains no valid stops.',
  },
  IMPORT_ITINERARY_UNSUPPORTED: {
    it: 'Formato JSON non compatibile. Seleziona un file esportato da "Itinerari Salvati" (viaggio completo o giornata singola).',
    en: 'Incompatible JSON format. Select a file exported from "Saved Itineraries" (full trip or single day).',
  },
  IMPORT_GROUP_INVALID: {
    it: 'Struttura JSON del gruppo non valida.',
    en: 'Invalid travel group JSON structure.',
  },
  IMPORT_GROUP_NO_MEMBERS: {
    it: 'Il gruppo importato non contiene alcun partecipante.',
    en: 'The imported group contains no travelers.',
  },
  IMPORT_GROUP_NO_VALID_MEMBERS: {
    it: 'Nessun partecipante valido trovato nel file JSON.',
    en: 'No valid travelers found in the JSON file.',
  },
  TAKEOUT_UNSUPPORTED_ARCHIVE: {
    it: 'Archivio o file Takeout non riconosciuto.',
    en: 'Unrecognized Takeout archive or file.',
  },
  TAKEOUT_NO_PLACES_FOUND: {
    it: 'Nessun luogo salvato trovato nei file selezionati.',
    en: 'No saved places found in the selected files.',
  },
  TAKEOUT_PARSE_FAILED: {
    it: 'Impossibile leggere o importare i file Google Takeout selezionati.',
    en: 'Unable to read or import the selected Google Takeout files.',
  },
  SYNC_FAILED: {
    it: 'Errore durante la sincronizzazione delle liste Google Maps.',
    en: 'Error while syncing Google Maps lists.',
  },
  LIST_SYNC_FAILED: {
    it: 'Errore durante la sincronizzazione o il ripristino della lista.',
    en: 'Error while syncing or restoring the list.',
  },
  INVALID_BACKUP_FORMAT: {
    it: 'File JSON non valido o formato non compatibile.',
    en: 'Invalid JSON file or incompatible format.',
  },
};

export function localizeErrorCode(
  code: AppErrorCode | string | undefined,
  lang: 'it' | 'en',
  fallback?: string,
  detail?: string
): string {
  if (code && code in ERROR_MESSAGES) {
    const base = ERROR_MESSAGES[code as AppErrorCode][lang];
    return detail ? `${base} (${detail})` : base;
  }
  return fallback || ERROR_MESSAGES.MAPS_SYNC_UNEXPECTED[lang];
}

export function localizeUnknownError(
  err: unknown,
  lang: 'it' | 'en',
  fallbackItOrCode: AppErrorCode | string,
  fallbackEn?: string
): string {
  if (err instanceof CodedAppError) {
    return localizeErrorCode(err.code, lang, err.message, err.detail);
  }
  if (err && typeof err === 'object' && 'code' in err && typeof (err as { code: unknown }).code === 'string') {
    const rec = err as { code: string; message?: string; detail?: string };
    if (rec.code in ERROR_MESSAGES) {
      return localizeErrorCode(rec.code, lang, rec.message, rec.detail);
    }
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  if (fallbackItOrCode in ERROR_MESSAGES) {
    return ERROR_MESSAGES[fallbackItOrCode as AppErrorCode][lang];
  }
  return lang === 'en' ? fallbackEn || fallbackItOrCode : fallbackItOrCode;
}
