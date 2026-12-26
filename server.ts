import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import dns from 'dns/promises';
import net from 'net';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { isInherentlyOpenPublicPlace } from './src/shared/bookingRules.ts';
import { CodedAppError, type AppErrorCode } from './src/shared/errorCodes.ts';
import {
  parseTransitousPlanResponse,
  type LatLngLiteral,
  type ParsedTransitousRoute,
} from './src/shared/transitousParser.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const DIST_DIR = path.resolve(__dirname, 'dist');
const HAS_DIST_BUILD = fs.existsSync(path.join(DIST_DIR, 'index.html'));
const IS_EXPLICIT_DEV =
  process.env.NODE_ENV === 'development' || process.env.npm_lifecycle_event === 'dev';
const IS_PROD =
  process.env.NODE_ENV === 'production' ||
  process.env.npm_lifecycle_event === 'start' ||
  (!IS_EXPLICIT_DEV && HAS_DIST_BUILD);

type BookingStatusLevel = 'mandatory' | 'recommended' | 'not_needed' | 'unknown';

interface VerifyBookingResponseItem {
  status: BookingStatusLevel;
  reason: string;
  bookingUrl?: string;
  sourceDomain?: string;
  source: 'website_check' | 'places_api';
}

function sanitizeHttpUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return undefined;
    return parsed.toString();
  } catch {
    return undefined;
  }
}

function extractHostname(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return undefined;
  }
}

function isPrivateOrReservedIp(ip: string): boolean {
  const cleanIp = ip.replace(/^::ffff:/i, '');
  if (net.isIPv4(cleanIp)) {
    const parts = cleanIp.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // Link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // Multicast & reserved
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (
      lower === '::1' ||
      lower === '::' ||
      lower.startsWith('fe80:') ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('ff')
    ) {
      return true;
    }
    return false;
  }
  return true;
}

async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Protocollo URL non consentito.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Credenziali nell’URL non consentite.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    throw new Error('Host locale non consentito.');
  }
  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('Indirizzo IP privato non consentito.');
    }
    return parsed;
  }
  const resolved = await dns.lookup(host, { all: true, verbatim: false });
  if (!resolved || resolved.length === 0) {
    throw new Error('Host non risolvibile.');
  }
  for (const entry of resolved) {
    if (isPrivateOrReservedIp(entry.address)) {
      throw new Error('Indirizzo di destinazione non pubblico.');
    }
  }
  return parsed;
}

async function fetchPublicHtmlSafely(
  startUrl: string,
  maxBytes = 320 * 1024,
  timeoutMs = 5500,
  preValidatedUrl?: URL
): Promise<{ finalUrl: string; html: string } | null> {
  let currentUrl = preValidatedUrl ? preValidatedUrl.toString() : startUrl;
  const maxRedirects = 3;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const safeUrl =
      hop === 0 && preValidatedUrl ? preValidatedUrl : await assertSafePublicUrl(currentUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const resp = await fetch(safeUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (compatible; GoogleMapsTripsPlanner/1.0)',
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5',
          'Accept-Language': 'it-IT,it;q=0.9,en;q=0.8,fr;q=0.7',
        },
      });

      if (resp.status >= 300 && resp.status < 400) {
        const location = resp.headers.get('location');
        if (!location) return null;
        currentUrl = new URL(location, safeUrl).toString();
        continue;
      }

      if (!resp.ok) return null;

      const contentType = (resp.headers.get('content-type') || '').toLowerCase();
      if (!contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
        return null;
      }

      const reader = resp.body?.getReader();
      if (!reader) {
        const txt = await resp.text();
        return { finalUrl: safeUrl.toString(), html: txt.slice(0, maxBytes) };
      }

      const chunks: Uint8Array[] = [];
      let received = 0;
      while (received < maxBytes) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          const remaining = maxBytes - received;
          chunks.push(value.length > remaining ? value.subarray(0, remaining) : value);
          received += Math.min(value.length, remaining);
        }
      }
      try {
        await reader.cancel();
      } catch {
        // ignore cancel error
      }
      const decoder = new TextDecoder('utf-8', { fatal: false });
      const html = chunks.map((c) => decoder.decode(c, { stream: true })).join('') + decoder.decode();
      return { finalUrl: safeUrl.toString(), html };
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

const KNOWN_BOOKING_HOSTS = [
  'thefork.',
  'lafourchette.',
  'sevenrooms.',
  'resy.com',
  'zenchef.',
  'opentable.',
  'quandoo.',
  'covermanager.',
  'dish.co',
  'tablecheck.',
  'exploretock.',
  'bookatable.',
  'coopculture.',
  'vivaticket.',
  'ticketone.',
  'tiqets.',
  'museiitaliani.',
  'b-ticket.',
  'ticketmaster.',
  'feverup.',
  'getyourguide.',
  'headout.',
  'billetterie.',
  'ticketing.',
  'tickets.',
];

const BOOKING_PATH_OR_TEXT_RE =
  /\b(ticket|tickets|bigliett[io]?|billetterie|prenota|prenotazion[ei]|reservation|reservations|réserv|reserve|book[\s-]?now|booking|timed[\s-]?entry|entradas|eintritt|acquista)\b/i;

const MANDATORY_BOOKING_RE =
  /(prenotazione\s+(?:è\s+)?obbligatoria|obbligo\s+di\s+prenotazione|prenotazione\s+richiesta|ingresso\s+solo\s+su\s+prenotazione|solo\s+su\s+prenotazione|su\s+appuntamento|reservation[s]?\s+(?:is\s+|are\s+)?(?:required|mandatory|essential)|advance\s+(?:booking|reservation|ticket)[s]?\s+(?:is\s+|are\s+)?(?:required|mandatory)|mandatory\s+(?:booking|reservation)|timed[\s-]?entry\s+(?:ticket[s]?\s+)?(?:required|mandatory)|by\s+appointment\s+only|r[ée]servation\s+obligatoire|billets?\s+horodat[ée]s?\s+obligatoire|reserva\s+obligatoria|reservierung\s+erforderlich|voranmeldung\s+erforderlich)/i;

const NO_BOOKING_RE =
  /(nessuna\s+prenotazione\s+(?:richiesta|necessaria)|non\s+serve\s+prenotare|non\s+si\s+accettano\s+prenotazioni|ingresso\s+libero\s+senza\s+prenotazione|no\s+(?:booking|reservation)s?\s+(?:required|needed|necessary|accepted)|walk[\s-]?ins?\s+only|we\s+do\s+not\s+take\s+reservations|sans\s+r[ée]servation|entr[ée]e\s+libre\s+sans\s+r[ée]servation)/i;

const RECOMMENDED_BOOKING_RE =
  /(prenotazione\s+consigliata|si\s+consiglia\s+la\s+prenotazione|prenota\s+(?:un\s+tavolo|online|il\s+tuo\s+biglietto|la\s+visita)|acquista\s+(?:i\s+)?biglietti\s+online|reservation[s]?\s+(?:strongly\s+)?(?:recommended|advised|encouraged)|booking\s+(?:strongly\s+)?recommended|book\s+(?:your\s+)?(?:tickets?|table|visit)\s+(?:online|in\s+advance)|reserve\s+a\s+table|r[ée]servation\s+conseill[ée]e|r[ée]server\s+une\s+table|billetterie\s+en\s+ligne)/i;

// isInherentlyOpenPublicPlace is imported from ./src/shared/bookingRules.ts (single source of truth)

function extractBookingLinkFromHtml(html: string, baseUrl: string): {
  bookingUrl?: string;
  isExternalBookingPlatform: boolean;
} {
  const anchorRegex = /<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let bestExternal: string | undefined;
  let bestInternal: string | undefined;

  let match: RegExpExecArray | null;
  let count = 0;
  while ((match = anchorRegex.exec(html)) !== null && count < 400) {
    count++;
    const rawHref = match[1].trim();
    if (!rawHref || /^(mailto:|tel:|javascript:|data:)/i.test(rawHref)) continue;
    const labelText = match[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

    let resolved: string;
    try {
      const u = new URL(rawHref, baseUrl);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') continue;
      resolved = u.toString();
    } catch {
      continue;
    }

    const host = extractHostname(resolved)?.toLowerCase() || '';
    const isKnownPlatform = KNOWN_BOOKING_HOSTS.some((h) => host.includes(h));
    if (isKnownPlatform) {
      bestExternal = resolved;
      break;
    }

    const combined = `${resolved} ${labelText}`;
    if (!bestInternal && BOOKING_PATH_OR_TEXT_RE.test(combined)) {
      // Avoid social/login/privacy links accidentally matching
      if (!/(facebook\.com|instagram\.com|twitter\.com|x\.com|youtube\.com|linkedin\.com|privacy|cookie)/i.test(resolved)) {
        bestInternal = resolved;
      }
    }
  }

  if (bestExternal) {
    return { bookingUrl: bestExternal, isExternalBookingPlatform: true };
  }
  return { bookingUrl: bestInternal, isExternalBookingPlatform: false };
}

function stripHtmlToPlainText(html: string): string {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

async function verifyPlaceBookingDeterministically(input: {
  title: string;
  address: string;
  destination: string;
  category: string;
  websiteUrl?: string;
  isReservable?: boolean;
  primaryPlaceType?: string;
  googlePlaceTypes?: string[];
}): Promise<VerifyBookingResponseItem> {
  const candidateWebsiteUrl = sanitizeHttpUrl(input.websiteUrl);
  let safeWebsiteUrl: string | undefined;
  const isFood =
    input.category === 'Food & Drink' ||
    input.category === 'Cafe & Bakery' ||
    ['restaurant', 'bar', 'cafe', 'bistro', 'bakery', 'wine_bar'].includes(
      input.primaryPlaceType || ''
    );
  const isCulture =
    input.category === 'Culture & Museum' ||
    ['museum', 'art_gallery', 'historical_landmark', 'cultural_landmark'].includes(
      input.primaryPlaceType || ''
    );

  // 1) Inspect official website deterministically (zero AI) when websiteUrl is present.
  //    DNS/SSRF validation stays INSIDE try/catch so expired/NXDOMAIN restaurant websites
  //    degrade gracefully to Google Places signals instead of throwing HTTP 500.
  if (candidateWebsiteUrl) {
    try {
      const validatedWebsite = await assertSafePublicUrl(candidateWebsiteUrl);
      safeWebsiteUrl = validatedWebsite.toString();
      const fetched = await fetchPublicHtmlSafely(safeWebsiteUrl, 320 * 1024, 5500, validatedWebsite);
      if (fetched && fetched.html.length > 150) {
        const plainText = stripHtmlToPlainText(fetched.html);
        const { bookingUrl, isExternalBookingPlatform } = extractBookingLinkFromHtml(
          fetched.html,
          fetched.finalUrl
        );
        const resolvedUrl = bookingUrl || fetched.finalUrl;

        // Strongest signal: explicit mandatory booking wording on official website
        if (MANDATORY_BOOKING_RE.test(plainText)) {
          return {
            status: 'mandatory',
            reason: isCulture
              ? 'Il sito ufficiale indica prenotazione obbligatoria o ingresso a fascia oraria.'
              : 'Il sito ufficiale segnala prenotazione anticipata obbligatoria.',
            bookingUrl: resolvedUrl,
            sourceDomain: extractHostname(resolvedUrl),
            source: 'website_check',
          };
        }

        // Explicit no-booking / walk-in only statement on official website
        if (NO_BOOKING_RE.test(plainText)) {
          return {
            status: 'not_needed',
            reason: 'Il sito ufficiale indica accesso libero senza prenotazione.',
            bookingUrl: fetched.finalUrl,
            sourceDomain: extractHostname(fetched.finalUrl),
            source: 'website_check',
          };
        }

        // Direct booking platform or ticketing link or explicit recommendation found
        if (isExternalBookingPlatform || bookingUrl || RECOMMENDED_BOOKING_RE.test(plainText)) {
          return {
            status: 'recommended',
            reason: isCulture
              ? 'Biglietteria/prenotazione trovata sul sito ufficiale; consigliata in anticipo.'
              : isFood
              ? 'Link di prenotazione tavolo rilevato sul sito ufficiale.'
              : 'Prenotazione o acquisto biglietti disponibile sul sito ufficiale.',
            bookingUrl: resolvedUrl,
            sourceDomain: extractHostname(resolvedUrl),
            source: 'website_check',
          };
        }
      }
    } catch {
      // Fall through cleanly to Google Places API signals without crashing
    }
  }

  // 2) Reliable Google Places API structured signals
  if (input.isReservable === true) {
    return {
      status: 'recommended',
      reason: isFood
        ? 'Google Places segnala prenotazione tavolo attiva; consigliata.'
        : 'Google Places segnala possibilità di prenotazione anticipata.',
      bookingUrl: safeWebsiteUrl,
      sourceDomain: extractHostname(safeWebsiteUrl),
      source: 'places_api',
    };
  }

  if (input.isReservable === false && isFood) {
    return {
      status: 'not_needed',
      reason: 'Google Places indica accesso diretto senza prenotazione.',
      bookingUrl: safeWebsiteUrl,
      sourceDomain: extractHostname(safeWebsiteUrl),
      source: 'places_api',
    };
  }

  // 3) Inherently open public outdoor spaces (parks, squares, bridges, viewpoints)
  if (isInherentlyOpenPublicPlace(input)) {
    return {
      status: 'not_needed',
      reason: 'Spazio pubblico aperto, nessuna prenotazione richiesta.',
      bookingUrl: safeWebsiteUrl,
      sourceDomain: extractHostname(safeWebsiteUrl),
      source: 'places_api',
    };
  }

  // 4) Honest "unknown" (Gray) when neither website nor Places API gives a definitive answer
  return {
    status: 'unknown',
    reason: safeWebsiteUrl
      ? 'Sito non leggibile automaticamente o senza indicazioni esplicite: verifica dal link.'
      : 'Nessun dato certo su Google Places: verifica disponibilità dal link.',
    bookingUrl: safeWebsiteUrl,
    sourceDomain: extractHostname(safeWebsiteUrl),
    source: 'places_api',
  };
}

const BROWSER_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
  'Accept-Language': 'it-IT,it;q=0.9,en-US;q=0.8,en;q=0.7',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
};

interface RawSharedListItem {
  title: string;
  address: string;
  lat: number;
  lng: number;
  note?: string;
  kgId?: string;
  googleMapsUrl: string;
  savedAt?: string;
}

interface ParsedSharedListResult {
  listName: string;
  reportedTotal: number;
  count: number;
  items: RawSharedListItem[];
}

function isAllowedGoogleMapsUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    return (
      host === 'maps.app.goo.gl' ||
      host === 'goo.gl' ||
      host === 'www.google.com' ||
      host === 'google.com' ||
      host === 'maps.google.com' ||
      host.endsWith('.google.com')
    );
  } catch {
    return false;
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 15000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new CodedAppError(
        'MAPS_LIST_TIMEOUT',
        'Timeout durante il caricamento della lista Google Maps. Riprova tra poco.'
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Defensively locates the list items array inside Google Maps entitylist payload:
 * checks standard index `root[8]` first, then searches sibling top-level arrays
 * for entries containing coordinate sub-tuples so minor Google payload shifts don't silently return 0 items.
 */
function extractRawItemsDefensively(root: unknown[]): unknown[] {
  const looksLikePlaceEntry = (entry: unknown): boolean => {
    if (!Array.isArray(entry)) return false;
    const placeInfo = Array.isArray(entry[1]) ? entry[1] : null;
    const coords = placeInfo && Array.isArray(placeInfo[5]) ? placeInfo[5] : null;
    return Boolean(coords && typeof coords[2] === 'number' && typeof coords[3] === 'number');
  };

  if (Array.isArray(root[8]) && (root[8].length === 0 || root[8].some(looksLikePlaceEntry))) {
    return root[8];
  }

  for (let i = 0; i < root.length; i++) {
    const candidate = root[i];
    if (Array.isArray(candidate) && candidate.length > 0 && candidate.some(looksLikePlaceEntry)) {
      return candidate;
    }
  }
  return Array.isArray(root[8]) ? root[8] : [];
}

async function fetchGoogleMapsSharedList(rawUrl: string): Promise<ParsedSharedListResult> {
  const trimmed = rawUrl.trim();
  if (!isAllowedGoogleMapsUrl(trimmed)) {
    throw new CodedAppError(
      'MAPS_URL_INVALID',
      'URL non valido. Inserisci un link condiviso di Google Maps (es. https://maps.app.goo.gl/...).'
    );
  }

  const pageResp = await fetchWithTimeout(
    trimmed,
    {
      redirect: 'follow',
      headers: BROWSER_HEADERS,
    },
    15000
  );

  if (!pageResp.ok) {
    throw new CodedAppError(
      'MAPS_LIST_HTTP_ERROR',
      `Impossibile aprire la lista (HTTP ${pageResp.status}). Verifica che la lista sia condivisa.`,
      `HTTP ${pageResp.status}`
    );
  }

  const html = await pageResp.text();

  const match = html.match(/\/maps\/preview\/entitylist\/getlist\?[^"'<>\s]+/);
  if (!match) {
    throw new CodedAppError(
      'MAPS_LIST_DATA_NOT_FOUND',
      'Impossibile trovare i dati della lista condivisa. Verifica che il link sia una lista di Google Maps condivisa pubblicamente o tramite link.'
    );
  }

  let getlistPath = match[0]
    .replace(/&amp;/g, '&')
    .replace(/\\u0026/g, '&')
    .replace(/\\u003d/g, '=');

  // Raise default 500-item cap so large shared lists (thousands of places) are fetched completely
  if (/%214i\d+/.test(getlistPath)) {
    getlistPath = getlistPath.replace(/%214i\d+/g, '%214i10000');
  } else if (/!4i\d+/.test(getlistPath)) {
    getlistPath = getlistPath.replace(/!4i\d+/g, '!4i10000');
  }

  const apiUrl = `https://www.google.com${getlistPath}`;
  const dataResp = await fetchWithTimeout(
    apiUrl,
    {
      headers: {
        ...BROWSER_HEADERS,
        Accept: '*/*',
        Referer: 'https://www.google.com/maps/',
      },
    },
    15000
  );

  if (!dataResp.ok) {
    throw new CodedAppError(
      'MAPS_LIST_FETCH_ERROR',
      `Errore nel recupero dei luoghi della lista (HTTP ${dataResp.status}).`,
      `HTTP ${dataResp.status}`
    );
  }

  let rawText = await dataResp.text();
  if (rawText.startsWith(")]}'")) {
    rawText = rawText.replace(/^\)\]\}'\s*/, '');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new CodedAppError(
      'MAPS_LIST_UNRECOGNIZED_FORMAT',
      'Formato della risposta Google Maps non riconosciuto.'
    );
  }

  const root = Array.isArray(parsed) ? parsed[0] : null;
  if (!Array.isArray(root)) {
    throw new CodedAppError(
      'MAPS_LIST_UNRECOGNIZED_FORMAT',
      'Formato della risposta Google Maps non riconosciuto.'
    );
  }

  const listName = typeof root[4] === 'string' && root[4].trim() ? root[4].trim() : 'Google Maps List';
  const reportedTotal = typeof root[12] === 'number' ? root[12] : 0;
  const rawItems = extractRawItemsDefensively(root);

  const items: RawSharedListItem[] = [];

  for (const it of rawItems) {
    if (!Array.isArray(it)) continue;
    const placeInfo = Array.isArray(it[1]) ? it[1] : [];
    const coords = Array.isArray(placeInfo[5]) ? placeInfo[5] : [];
    const lat = typeof coords[2] === 'number' ? coords[2] : NaN;
    const lng = typeof coords[3] === 'number' ? coords[3] : NaN;

    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
      continue;
    }
    if (lat < -85 || lat > 85 || lng < -180 || lng > 180) {
      continue;
    }

    const title =
      (typeof it[2] === 'string' && it[2].trim()) ||
      (typeof placeInfo[2] === 'string' && placeInfo[2].trim()) ||
      'Luogo salvato';

    const address =
      (typeof placeInfo[4] === 'string' && placeInfo[4].trim()) ||
      (typeof placeInfo[2] === 'string' && placeInfo[2].trim()) ||
      '';

    const note = typeof it[3] === 'string' && it[3].trim() ? it[3].trim() : undefined;
    const kgId = typeof placeInfo[7] === 'string' && placeInfo[7].trim() ? placeInfo[7].trim() : undefined;

    const tsSeconds = Array.isArray(it[9]) && typeof it[9][0] === 'number' ? it[9][0] : undefined;
    const savedAt = tsSeconds ? new Date(tsSeconds * 1000).toISOString() : undefined;

    const queryText = address ? `${title}, ${address}` : `${lat.toFixed(6)},${lng.toFixed(6)}`;
    const googleMapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(queryText)}`;

    items.push({
      title,
      address,
      lat,
      lng,
      note,
      kgId,
      googleMapsUrl,
      savedAt,
    });
  }

  return {
    listName,
    reportedTotal: reportedTotal || items.length,
    count: items.length,
    items,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  app.post('/api/import-maps-list', async (req, res) => {
    try {
      const url = typeof req.body?.url === 'string' ? req.body.url : '';
      if (!url.trim()) {
        res.status(400).json({ ok: false, errorCode: 'MAPS_URL_MISSING' as AppErrorCode, error: 'URL mancante.' });
        return;
      }

      const result = await fetchGoogleMapsSharedList(url);
      res.json({ ok: true, ...result });
    } catch (err) {
      const errorCode: AppErrorCode =
        err instanceof CodedAppError ? err.code : 'MAPS_SYNC_UNEXPECTED';
      const detail = err instanceof CodedAppError ? err.detail : undefined;
      const message = err instanceof Error ? err.message : 'Errore imprevisto durante la sincronizzazione.';
      res.status(422).json({ ok: false, errorCode, detail, error: message });
    }
  });

  app.post('/api/sync-maps-lists', async (req, res) => {
    try {
      const lists = Array.isArray(req.body?.lists) ? req.body.lists : [];
      if (lists.length === 0) {
        res.status(400).json({
          ok: false,
          errorCode: 'MAPS_SYNC_EMPTY_LISTS' as AppErrorCode,
          error: 'Nessuna lista da sincronizzare.',
        });
        return;
      }

      const results: Array<{
        id: string;
        label: string;
        url: string;
        ok: boolean;
        listName?: string;
        reportedTotal?: number;
        count?: number;
        items?: RawSharedListItem[];
        error?: string;
        errorCode?: AppErrorCode;
        detail?: string;
      }> = new Array(lists.length);

      // Polite concurrency of 4
      const concurrency = 4;
      let cursor = 0;

      const worker = async () => {
        while (cursor < lists.length) {
          const idx = cursor++;
          const entry = lists[idx];
          const id = String(entry?.id || `list-${idx}`);
          const label = String(entry?.label || 'Lista');
          const url = String(entry?.url || '');

          try {
            const parsed = await fetchGoogleMapsSharedList(url);
            results[idx] = {
              id,
              label,
              url,
              ok: true,
              listName: parsed.listName,
              reportedTotal: parsed.reportedTotal,
              count: parsed.count,
              items: parsed.items,
            };
          } catch (err) {
            results[idx] = {
              id,
              label,
              url,
              ok: false,
              errorCode: err instanceof CodedAppError ? err.code : 'MAPS_SYNC_UNEXPECTED',
              detail: err instanceof CodedAppError ? err.detail : undefined,
              error: err instanceof Error ? err.message : 'Sincronizzazione fallita',
            };
          }
        }
      };

      await Promise.all(Array.from({ length: Math.min(concurrency, lists.length) }, () => worker()));

      res.json({
        ok: true,
        syncedAt: new Date().toISOString(),
        results,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Errore imprevisto nella sincronizzazione batch.';
      res.status(500).json({ ok: false, errorCode: 'MAPS_SYNC_UNEXPECTED' as AppErrorCode, error: message });
    }
  });

  app.post('/api/verify-booking', async (req, res) => {
    try {
      const rawTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      if (!rawTitle || rawTitle.length > 200) {
        res.status(400).json({
          ok: false,
          errorCode: 'BOOKING_TITLE_MISSING' as AppErrorCode,
          error: 'Nome luogo mancante o non valido.',
        });
        return;
      }

      const address =
        typeof req.body?.address === 'string' ? req.body.address.trim().slice(0, 300) : '';
      const destination =
        typeof req.body?.destination === 'string' ? req.body.destination.trim().slice(0, 120) : '';
      const category =
        typeof req.body?.category === 'string' ? req.body.category.trim().slice(0, 80) : '';
      const websiteUrl = sanitizeHttpUrl(req.body?.websiteUrl);
      const isReservable =
        typeof req.body?.isReservable === 'boolean' ? req.body.isReservable : undefined;
      const primaryPlaceType =
        typeof req.body?.primaryPlaceType === 'string'
          ? req.body.primaryPlaceType.trim().slice(0, 64)
          : undefined;
      const googlePlaceTypes = Array.isArray(req.body?.googlePlaceTypes)
        ? req.body.googlePlaceTypes
            .filter((t: unknown): t is string => typeof t === 'string')
            .slice(0, 20)
        : undefined;

      const result = await verifyPlaceBookingDeterministically({
        title: rawTitle,
        address,
        destination,
        category,
        websiteUrl,
        isReservable,
        primaryPlaceType,
        googlePlaceTypes,
      });

      res.json({
        ok: true,
        verification: {
          ...result,
          verifiedAt: new Date().toISOString(),
        },
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Errore durante la verifica prenotazione.';
      res.status(500).json({ ok: false, errorCode: 'BOOKING_VERIFY_FAILED' as AppErrorCode, error: message });
    }
  });

  // Open-data GTFS/OSM transit & walking fallback proxy (Transitous / MOTIS v1).
  // Bounded in-memory TTL cache + in-flight dedup per Transitous fair-use policy (never caches Google data).
  const TRANSITOUS_ENDPOINT = 'https://api.transitous.org/api/v1/plan';
  const TRANSITOUS_USER_AGENT =
    process.env.TRANSITOUS_USER_AGENT?.trim() || 'GoogleMapsTripsPlanner/1.0';
  const MAX_TRANSITOUS_CACHE = 600;
  const TRANSITOUS_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
  const transitousCache = new Map<string, { route: ParsedTransitousRoute; expiresAt: number }>();
  const inFlightTransitous = new Map<string, Promise<ParsedTransitousRoute | null>>();

  const getTransitousCached = (key: string): ParsedTransitousRoute | undefined => {
    const entry = transitousCache.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      transitousCache.delete(key);
      return undefined;
    }
    // Touch LRU
    transitousCache.delete(key);
    transitousCache.set(key, entry);
    return entry.route;
  };

  const setTransitousCached = (key: string, route: ParsedTransitousRoute): void => {
    if (transitousCache.has(key)) {
      transitousCache.delete(key);
    } else if (transitousCache.size >= MAX_TRANSITOUS_CACHE) {
      const oldest = transitousCache.keys().next().value;
      if (oldest !== undefined) transitousCache.delete(oldest);
    }
    transitousCache.set(key, { route, expiresAt: Date.now() + TRANSITOUS_CACHE_TTL_MS });
  };

  const parseValidCoord = (raw: unknown): LatLngLiteral | null => {
    if (!raw || typeof raw !== 'object') return null;
    const obj = raw as Record<string, unknown>;
    const lat = typeof obj.lat === 'number' ? obj.lat : Number(obj.lat);
    const lng = typeof obj.lng === 'number' ? obj.lng : Number(obj.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    if (lat < -85 || lat > 85 || lng < -180 || lng > 180) return null;
    if (lat === 0 && lng === 0) return null;
    return { lat, lng };
  };

  const fetchTransitousOnce = async (
    origin: LatLngLiteral,
    destination: LatLngLiteral,
    mode: 'TRANSIT' | 'WALKING',
    departureIso?: string
  ): Promise<{ route: ParsedTransitousRoute | null; timetableWindowError: boolean }> => {
    const params = new URLSearchParams({
      fromPlace: `${origin.lat.toFixed(6)},${origin.lng.toFixed(6)}`,
      toPlace: `${destination.lat.toFixed(6)},${destination.lng.toFixed(6)}`,
      numItineraries: mode === 'WALKING' ? '1' : '3',
    });
    if (mode === 'WALKING') {
      params.set('maxDirectTime', '3600');
      params.set('directModes', 'WALK');
    } else if (departureIso) {
      params.set('time', departureIso);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7500);
    try {
      const resp = await fetch(`${TRANSITOUS_ENDPOINT}?${params.toString()}`, {
        method: 'GET',
        signal: controller.signal,
        headers: {
          'User-Agent': TRANSITOUS_USER_AGENT,
          Accept: 'application/json',
        },
      });
      const text = await resp.text();
      let json: unknown = null;
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }

      const errorText =
        json && typeof json === 'object' && typeof (json as { error?: unknown }).error === 'string'
          ? (json as { error: string }).error
          : text;
      const isWindowErr = /timetable\s+window|outside\s+of\s+loaded/i.test(errorText);

      if (!resp.ok || !json) {
        return { route: null, timetableWindowError: isWindowErr };
      }

      const parsed = parseTransitousPlanResponse(
        json,
        origin,
        destination,
        mode === 'TRANSIT'
      );
      return { route: parsed, timetableWindowError: isWindowErr };
    } catch {
      return { route: null, timetableWindowError: false };
    } finally {
      clearTimeout(timer);
    }
  };

  app.post('/api/transit-route', async (req, res) => {
    try {
      const origin = parseValidCoord(req.body?.origin);
      const destination = parseValidCoord(req.body?.destination);
      if (!origin || !destination) {
        res.status(400).json({ ok: false, error: 'Coordinate di partenza o arrivo non valide.' });
        return;
      }

      const rawMode = typeof req.body?.mode === 'string' ? req.body.mode.toUpperCase() : 'TRANSIT';
      const mode: 'TRANSIT' | 'WALKING' = rawMode === 'WALKING' || rawMode === 'WALK' ? 'WALKING' : 'TRANSIT';

      let departureIso: string | undefined;
      if (mode === 'TRANSIT' && typeof req.body?.departureIso === 'string' && req.body.departureIso.trim()) {
        const parsedDate = new Date(req.body.departureIso.trim());
        if (!Number.isNaN(parsedDate.getTime())) {
          departureIso = parsedDate.toISOString();
        }
      }

      const hourBucket = departureIso ? departureIso.slice(0, 13) : 'live';
      const cacheKey = [
        mode,
        origin.lat.toFixed(4),
        origin.lng.toFixed(4),
        destination.lat.toFixed(4),
        destination.lng.toFixed(4),
        mode === 'TRANSIT' ? hourBucket : 'walk',
      ].join('|');

      const cached = getTransitousCached(cacheKey);
      if (cached) {
        res.json({ ok: true, provider: 'transitous', cached: true, route: cached });
        return;
      }

      let pending = inFlightTransitous.get(cacheKey);
      if (!pending) {
        pending = (async (): Promise<ParsedTransitousRoute | null> => {
          const first = await fetchTransitousOnce(origin, destination, mode, departureIso);
          if (first.route && (mode === 'WALKING' || first.route.hasTransitLeg)) {
            setTransitousCached(cacheKey, first.route);
            return first.route;
          }

          // Retry once without explicit time when departure falls outside Transitous's loaded GTFS window
          // or returned no transit itineraries (e.g. off-hours / far-future date).
          if (mode === 'TRANSIT' && (first.timetableWindowError || departureIso)) {
            const fallbackDate = new Date(Date.now() + 24 * 3600 * 1000);
            fallbackDate.setUTCHours(10, 0, 0, 0);
            const second = await fetchTransitousOnce(
              origin,
              destination,
              'TRANSIT',
              first.timetableWindowError ? undefined : fallbackDate.toISOString()
            );
            if (second.route) {
              setTransitousCached(cacheKey, second.route);
              return second.route;
            }
          }

          if (first.route) {
            setTransitousCached(cacheKey, first.route);
            return first.route;
          }
          return null;
        })();

        inFlightTransitous.set(cacheKey, pending);
        pending.finally(() => inFlightTransitous.delete(cacheKey));
      }

      const route = await pending;
      if (!route) {
        res.status(422).json({ ok: false, error: 'Nessun percorso open-data trovato.' });
        return;
      }

      res.json({ ok: true, provider: 'transitous', route });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Errore imprevisto nel routing open-data.';
      res.status(502).json({ ok: false, error: message });
    }
  });

  const httpServer = http.createServer(app);

  if (!IS_PROD) {
    const disableHmr = process.env.DISABLE_HMR === 'true' || Boolean(process.env.APP_URL);
    if (disableHmr) {
      process.env.DISABLE_HMR = 'true';
    }
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: disableHmr ? false : undefined,
        hmr: disableHmr ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    if (disableHmr) {
      app.get('/@vite/client', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  if (typeof document === 'undefined') return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay extends HTMLElement {}
`);
      });
    }
    app.use(vite.middlewares);
  } else {
    app.use(express.static(DIST_DIR));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(DIST_DIR, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Google Maps Trips Planner server running on http://0.0.0.0:${PORT} (${IS_PROD ? 'production/dist' : 'development/vite'})`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
