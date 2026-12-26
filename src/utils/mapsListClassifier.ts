import {
  GoogleListType,
  MapListSource,
  PlaceCategory,
  PlaceIconType,
  PlaceRole,
  SavedPlace,
} from '../types/trip';
import { calculateDistanceMeters } from './timeUtils';

export interface RawImportedPlace {
  title: string;
  address: string;
  lat: number;
  lng: number;
  note?: string;
  kgId?: string;
  googleMapsUrl?: string;
  savedAt?: string;
  countryCode?: string;
  needsGeocoding?: boolean;
  rawQuery?: string;
}

const UTILITY_RE =
  /\b(carrefour|intermarch[eé]|conad|esselunga|lidl|aldi|coop\b|eurospin|pam\b|auchan|monoprix|franprix|picard|supermercato|supermarket|ipermercato|farmacia|pharmacy|pharmacie|ospedale|hospital|h[oô]pital|pronto soccorso|clinica|rsa\b|residenza sanitaria|banca\b|intesa sanpaolo|unicredit|bancomat|atm\b|posta|poste italiane|ufficio postale|dentista|medico|dott\.|ambulatorio|commercialista|notaio|avvocato|officina|gommista|autolavaggio|car wash|benzina|distributore|eni station|q8\b|tamoil|totalenergies|shell station|iper\b|leroy merlin|ikea\b|decathlon|mediaworld|unieuro|brico|tintoria|lavanderia|laundromat|parrucchiere|barber|barbiere|estetista|veterinario|toelettatura|palestra|gym\b|condominio|studio legale|s\.r\.l\.|s\.p\.a\.|srl\b|spa\b|amazon locker|inpost)\b/i;

const LOGISTICS_RE =
  /\b(parcheggio|parking|parkplatz|garage\b|autosilo|autorimessa|stazione|gare\b|station\b|aeroporto|airport|a[eé]roport|terminal\b|porto\b|ferry|traghetto|imbarco|rent a car|autonoleggio|hertz\b|avis\b|europcar|sixt\b|maggiore\b|area di servizio|autogrill|casello|telepass|bus stop|fermata)\b/i;

const LODGING_RE =
  /\b(hotel|h[oô]tel|b&b|bed and breakfast|airbnb|appartamento|apartment|residence\b|ostello|hostel|resort\b|agriturismo|relais\b|locanda|casa vacanze|villa\s+vacanze|camping|campeggio|chalet|ryokan|guesthouse|guest house|pensione|albergo|motel|lodge|glamping)\b/i;

const LODGING_LIST_LABEL_RE =
  /\b(hotel|hotels|h[oô]tel|h[oô]tels|allogg[io]?|airbnb|b&b|bed\s*&\s*breakfast|bed\s+and\s+breakfast|soggiorn[io]?|accommodat\w*|lodging|albergh[io]?|albergo|ostell[io]?|hostel|hostels|appartament[io]?|apartment|apartments|case\s+vacanz[ae]|casa\s+vacanz[ae]|residence|stays?|dormire)\b/i;

export function isLodgingListLabel(label: string): boolean {
  return LODGING_LIST_LABEL_RE.test((label || '').trim());
}

const MUSEUM_RE =
  /\b(museo|museum|mus[eé]e|galleria|gallery|galerie|pinacoteca|fondazione|fondation|foundation|palazzo\s+(reale|ducale|vecchio|pitti|strozzi|madama)|catacomb|exhibition|mostra|arte moderna|contemporary art|kunsthalle|kunstmuseum|louvre|orsay|pompidou|uffizi|prado|tate|guggenheim|moma|rijksmuseum|acropolis museum|archaeological|archeologico)\b/i;

const NATURE_VIEWPOINT_RE =
  /\b(parco|park\b|parc\b|giardino|giardini|garden|jardin|spiaggia|beach|plage|cala\b|caletta|baia|bay\b|grotta|grotte|cave|caves|cascata|waterfall|monte\b|mt\.|mount\b|vetta|peak\b|lago\b|lake\b|lac\b|fiume|river|sentiero|trail|trekking|belvedere|viewpoint|panoram|scogliera|cliff|falesia|riserva naturale|nature reserve|oasi|bosco|forest|foresta|flysch|canyon|gola\b|isola\b|island|penisola|capo\b|faro\b|lighthouse|terme\b|hot spring|onsen|botanic|orto botanico)\b/i;

const MONUMENT_RE =
  /\b(chiesa|church|[eé]glise|cattedrale|cathedral|cath[eé]drale|duomo|basilica|santuario|shrine|tempio|temple|abbazia|abbey|abbaye|monastero|monastery|castello|castle|ch[aâ]teau|fortezza|fortress|forte\b|torre\b|tower|tour\b|arco\b|arch\b|ponte\b|bridge|pont\b|piazza\b|place\b|plaza\b|monumento|monument|rocca\b|borgo\b|villaggio|village|anfiteatro|amphitheatre|teatro\b|theatre|theater|op[eé]ra|palais|palace|pantheon|panth[eé]on|fori|foro\b|rovine|ruins|sito archeologico|cimitero monumentale|memorial)\b/i;

const CAFE_BAKERY_RE =
  /\b(bar\s+pasticceria|pasticceria|p[aâ]tisserie|bakery|boulangerie|boulanger\w*|baguette|forno\b|panificio|panetteria|caff[eè]|cafe\b|caf[eé]|coffee|roastery|torrefazione|brunch|colazione|breakfast|cornetteria|croissant|gelateria|gelato|ice cream|creperia|cr[eê]perie|tea room|sala da t[eè]|matcha|churrer[ií]a|dolceria|biscottificio|brioche|viennoiserie)\b/i;

const WINE_BAR_RE =
  /\b(enoteca|wine\s*bar|bar\s*[àa]\s*vin|caviste|cantina|winery|vignoble|vigna|vineyard|champagne|cocktail|speakeasy|mixology|pub\b|birreria|brewery|birrificio|taproom|aperitivo|vermuteria|vermouth|gin\s*bar|lounge\s*bar|rooftop\s*bar|bodega|bar\s+a\s+vino|mescita)\b/i;

const FOOD_RE =
  /\b(ristorante|restaurant|trattoria|osteria|bistro|bistrot|brasserie|bouillon|pizzeria|pizza|locanda|taverna|taverne|sushi|ramen|izakaya|yakitori|tempura|omakase|tapas|marisquer[ií]a|asador|parrilla|steakhouse|steak|burger|hamburgeria|paninoteca|focacceria|piadineria|salumeria|gastronomia|alimentari|fromagerie|formaggeria|macelleria|pescheria|poissonnerie|huitri[eè]re|ostriche|oyster|seafood|frutti di mare|chiringuito|street food|mercato\s+centrale|food\s+hall|bottega\s+gastronomica|spaghetteria|pastificio|ravioli|dumpling|dim sum|thai|indiano|messicano|taqueria|kebap|falafel|poke|cucina|tavola calda|fiaschetteria|bacaro|cicchetteria|friggitoria|rosticceria)\b/i;

const SHOP_RE =
  /\b(negozio|shop\b|store\b|boutique|concept store|libreria|bookstore|bookshop|librairie|mercato\b|market\b|march[eé]|flea market|mercatino|vintage|antiquariato|antiques|abbigliamento|fashion|calzature|scarpe|profumeria|perfume|ceramiche|ceramics|artigianato|atelier|galleria commerciale|department store|outlet|souvenir|regali|design store|record store|dischi|vinili|gioielleria|jewelry|ottica)\b/i;

export function classifyPlaceFromContext(
  item: RawImportedPlace,
  primaryList?: MapListSource
): {
  role: PlaceRole;
  category: PlaceCategory;
  customIcon: PlaceIconType;
  listType: GoogleListType;
  tags: string[];
} {
  const title = item.title || '';
  const note = item.note || '';
  const text = `${title} ${note}`.trim();

  const listLabel = (primaryList?.label || '').toLowerCase();
  const isStarredList = primaryList?.listType === 'starred' || listLabel.includes('starred');
  const isRistorantiList = listLabel.includes('ristorant');
  const isGastroList = listLabel.includes('gastro');
  const isVinoList = listLabel.includes('vino') || listLabel.includes('wine');
  const isColazioniList = listLabel.includes('colazion') || listLabel.includes('breakfast');
  const isNegoziList = listLabel.includes('negoz') || listLabel.includes('shop');
  const isLodgingList =
    primaryList?.defaultRole === 'lodging' || isLodgingListLabel(primaryList?.label || '');

  const tags: string[] = [];
  if (primaryList?.label) tags.push(primaryList.label);

  // 1. Utility & Logistics check (especially important for Starred/Takeout, or clear utility items)
  if (UTILITY_RE.test(title) && !FOOD_RE.test(title) && !WINE_BAR_RE.test(title)) {
    return {
      role: 'utility',
      category: 'Other',
      customIcon: 'gear',
      listType: primaryList?.listType || 'starred',
      tags: [...tags, 'Utility'],
    };
  }

  if (LOGISTICS_RE.test(title) && !MUSEUM_RE.test(title) && !MONUMENT_RE.test(title) && !isLodgingList) {
    return {
      role: 'logistics',
      category: 'Other',
      customIcon: 'gear',
      listType: primaryList?.listType || 'starred',
      tags: [...tags, 'Logistica'],
    };
  }

  const isSpecializedNonLodgingList =
    isRistorantiList || isGastroList || isVinoList || isColazioniList || isNegoziList;
  const hasFoodOrDrinkTitle =
    FOOD_RE.test(title) || CAFE_BAKERY_RE.test(title) || WINE_BAR_RE.test(title);

  if (
    isLodgingList ||
    (LODGING_RE.test(title) && !isSpecializedNonLodgingList && !hasFoodOrDrinkTitle)
  ) {
    return {
      role: 'lodging',
      category: 'Other',
      customIcon: 'hotel',
      listType: primaryList?.listType || (isLodgingList ? 'custom' : 'starred'),
      tags: [...tags, 'Alloggio'],
    };
  }

  // 2. Anti-intruder override: clear landmarks/nature/museums mistakenly saved into food/shop lists
  if (MUSEUM_RE.test(title)) {
    return {
      role: 'attraction',
      category: 'Culture & Museum',
      customIcon: 'museum',
      listType: primaryList?.listType || 'custom',
      tags: [...tags, 'Museo'],
    };
  }

  if (NATURE_VIEWPOINT_RE.test(title) && !FOOD_RE.test(title) && !WINE_BAR_RE.test(title)) {
    const isViewpoint = /belvedere|viewpoint|panoram|overlook|faro|lighthouse/i.test(title);
    return {
      role: 'attraction',
      category: isViewpoint ? 'Viewpoint' : 'Nature & Outdoors',
      customIcon: 'camera',
      listType: primaryList?.listType || 'custom',
      tags: [...tags, isViewpoint ? 'Panorama' : 'Natura'],
    };
  }

  if (MONUMENT_RE.test(title) && !FOOD_RE.test(title) && !CAFE_BAKERY_RE.test(title) && !WINE_BAR_RE.test(title)) {
    return {
      role: 'attraction',
      category: 'Sightseeing',
      customIcon: primaryList?.listType === 'favorite' ? 'heart' : 'flag',
      listType: primaryList?.listType || 'custom',
      tags: [...tags, 'Monumento'],
    };
  }

  // 3. Explicit list-based classification (high precision for specialized lists)
  if (isColazioniList) {
    return {
      role: 'food',
      category: 'Cafe & Bakery',
      customIcon: 'croissant',
      listType: 'custom',
      tags: [...tags, 'Colazione'],
    };
  }

  if (isVinoList) {
    return {
      role: 'food',
      category: 'Food & Drink',
      customIcon: 'wine',
      listType: 'custom',
      tags: [...tags, 'Vino', 'Aperitivo'],
    };
  }

  if (isGastroList) {
    const isCafe = CAFE_BAKERY_RE.test(text);
    return {
      role: 'food',
      category: isCafe ? 'Cafe & Bakery' : 'Food & Drink',
      customIcon: isCafe ? 'croissant' : 'burger',
      listType: 'custom',
      tags: [...tags, 'Gastronomia'],
    };
  }

  if (isRistorantiList) {
    const isWine = WINE_BAR_RE.test(text) && !FOOD_RE.test(text);
    const isCafe = CAFE_BAKERY_RE.test(text) && !FOOD_RE.test(text);
    return {
      role: 'food',
      category: isCafe ? 'Cafe & Bakery' : 'Food & Drink',
      customIcon: isWine ? 'wine' : isCafe ? 'coffee' : 'meat',
      listType: 'custom',
      tags: [...tags, 'Ristorante'],
    };
  }

  if (isNegoziList) {
    return {
      role: 'attraction',
      category: 'Shopping & Nightlife',
      customIcon: 'bag',
      listType: 'custom',
      tags: [...tags, 'Shopping'],
    };
  }

  // 4. Keyword inference for general lists (Favoriti, Want to go, Starred, Custom)
  if (CAFE_BAKERY_RE.test(text)) {
    return {
      role: 'food',
      category: 'Cafe & Bakery',
      customIcon: 'croissant',
      listType: primaryList?.listType || 'want_to_go',
      tags: [...tags, 'Caffè & Bakery'],
    };
  }

  if (WINE_BAR_RE.test(text)) {
    return {
      role: 'food',
      category: 'Food & Drink',
      customIcon: 'wine',
      listType: primaryList?.listType || 'want_to_go',
      tags: [...tags, 'Wine Bar'],
    };
  }

  if (FOOD_RE.test(text)) {
    return {
      role: 'food',
      category: 'Food & Drink',
      customIcon: 'meat',
      listType: primaryList?.listType || 'want_to_go',
      tags: [...tags, 'Dining'],
    };
  }

  if (SHOP_RE.test(text)) {
    return {
      role: 'attraction',
      category: 'Shopping & Nightlife',
      customIcon: 'bag',
      listType: primaryList?.listType || 'want_to_go',
      tags: [...tags, 'Shopping'],
    };
  }

  // Default fallback by list
  if (isStarredList) {
    return {
      role: 'attraction',
      category: 'Sightseeing',
      customIcon: 'star',
      listType: 'starred',
      tags: [...tags, 'Starred'],
    };
  }

  return {
    role: primaryList?.defaultRole || 'attraction',
    category: primaryList?.defaultCategory || 'Sightseeing',
    customIcon: primaryList?.defaultIcon || (primaryList?.listType === 'favorite' ? 'heart' : 'flag'),
    listType: primaryList?.listType || 'want_to_go',
    tags,
  };
}

function normalizeTitleForDedup(title: string): string {
  return title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}


// List priority order for picking the most informative primary classification when a place is in multiple lists
function getListSpecificityScore(list: MapListSource): number {
  const label = list.label.toLowerCase();
  if (label.includes('colazion')) return 100;
  if (label.includes('vino')) return 95;
  if (list.defaultRole === 'lodging' || isLodgingListLabel(list.label)) return 92;
  if (label.includes('gastro')) return 90;
  if (label.includes('ristorant')) return 85;
  if (label.includes('negoz')) return 80;
  if (list.listType === 'favorite') return 60;
  if (list.listType === 'want_to_go') return 50;
  if (list.listType === 'starred') return 30;
  return 70;
}

export interface ListBatchInput {
  list: MapListSource;
  items: RawImportedPlace[];
}

/**
 * Merges and deduplicates places across multiple Google Maps lists while preserving
 * user votes, custom role overrides, enrichment metadata, and multi-list overlap counts.
 */
export function mergeMultiListPlaces(
  batches: ListBatchInput[],
  existingPlaces: SavedPlace[] = []
): SavedPlace[] {
  // Index existing user overrides / votes / enrichments
  const existingByKg = new Map<string, SavedPlace>();
  const existingById = new Map<string, SavedPlace>();
  const existingSpatialBuckets = new Map<string, SavedPlace[]>();
  const getBucketKey = (lat: number, lng: number) =>
    `${Math.round(lat * 1000)}_${Math.round(lng * 1000)}`;

  for (const ep of existingPlaces) {
    existingById.set(ep.id, ep);
    if (ep.kgId) existingByKg.set(ep.kgId, ep);
    if (Number.isFinite(ep.lat) && Number.isFinite(ep.lng) && !(ep.lat === 0 && ep.lng === 0)) {
      const ek = getBucketKey(ep.lat, ep.lng);
      const listArr = existingSpatialBuckets.get(ek) || [];
      listArr.push(ep);
      existingSpatialBuckets.set(ek, listArr);
    }
  }

  // Sort batches from most specific to most general so specialized lists classify first
  const sortedBatches = [...batches].sort(
    (a, b) => getListSpecificityScore(b.list) - getListSpecificityScore(a.list)
  );

  const merged: SavedPlace[] = [];
  const byKgId = new Map<string, SavedPlace>();
  // Spatial grid bucket (~0.001 deg ~ 110m) for fast O(1) coordinate + title deduplication
  const spatialBuckets = new Map<string, SavedPlace[]>();

  for (const batch of sortedBatches) {
    const { list, items } = batch;
    for (let i = 0; i < items.length; i++) {
      const raw = items[i];
      if (!raw || !raw.title) continue;

      const hasValidCoords =
        Number.isFinite(raw.lat) &&
        Number.isFinite(raw.lng) &&
        !(raw.lat === 0 && raw.lng === 0);

      if (!hasValidCoords && !raw.needsGeocoding) continue;

      const normTitle = normalizeTitleForDedup(raw.title);
      let existingMatch: SavedPlace | undefined;

      // 1. Exact Google Knowledge Graph ID match
      if (raw.kgId && byKgId.has(raw.kgId)) {
        existingMatch = byKgId.get(raw.kgId);
      }

      // 2. Spatial + title similarity match (< 45 meters)
      if (!existingMatch && hasValidCoords) {
        const key = getBucketKey(raw.lat, raw.lng);
        const candidates = spatialBuckets.get(key);
        if (candidates) {
          for (const cand of candidates) {
            const dist = calculateDistanceMeters(raw.lat, raw.lng, cand.lat, cand.lng);
            if (dist <= 45) {
              const candNorm = normalizeTitleForDedup(cand.title);
              if (
                candNorm === normTitle ||
                (normTitle.length > 5 && (candNorm.includes(normTitle) || normTitle.includes(candNorm)))
              ) {
                existingMatch = cand;
                break;
              }
            }
          }
        }
      }

      if (existingMatch) {
        if (!existingMatch.listIds.includes(list.id)) {
          existingMatch.listIds.push(list.id);
        }
        if (!existingMatch.listNames.includes(list.label)) {
          existingMatch.listNames.push(list.label);
        }
        if (raw.note && (!existingMatch.note || !existingMatch.note.includes(raw.note))) {
          existingMatch.note = existingMatch.note
            ? `${existingMatch.note} · ${raw.note}`
            : raw.note;
        }
        if (!existingMatch.address && raw.address) {
          existingMatch.address = raw.address;
        }
        if (!existingMatch.kgId && raw.kgId) {
          existingMatch.kgId = raw.kgId;
          byKgId.set(raw.kgId, existingMatch);
        }
        if (list.listType === 'favorite') {
          existingMatch.listType = 'favorite';
        }
        if (existingMatch.tags && !existingMatch.tags.includes(list.label)) {
          existingMatch.tags.push(list.label);
        }
        continue;
      }

      const classified = classifyPlaceFromContext(raw, list);
      const stableId = raw.kgId
        ? `kg-${raw.kgId.replace(/[^a-zA-Z0-9_-]/g, '')}`
        : hasValidCoords
        ? `gm-${Math.round(raw.lat * 100000)}-${Math.round(raw.lng * 100000)}-${normTitle.slice(0, 18).replace(/\s+/g, '-')}`
        : (() => {
            // Deterministic FNV-1a hash over full title + address + url + listId so coordinate-less CSV places never collide
            const sig = `${normTitle}|${normalizeTitleForDedup(raw.address || '')}|${(raw.googleMapsUrl || '').trim().toLowerCase()}|${list.id}`;
            let h = 0x811c9dc5;
            for (let ci = 0; ci < sig.length; ci++) {
              h ^= sig.charCodeAt(ci);
              h = Math.imul(h, 0x01000193);
            }
            const hashHex = (h >>> 0).toString(36);
            return `gm-nogeo-${normTitle.slice(0, 16).replace(/\s+/g, '-')}-${hashHex}`;
          })();

      let prevSaved =
        (raw.kgId ? existingByKg.get(raw.kgId) : undefined) || existingById.get(stableId);
      if (!prevSaved && hasValidCoords) {
        const prevCandidates = existingSpatialBuckets.get(getBucketKey(raw.lat, raw.lng));
        if (prevCandidates) {
          for (const cand of prevCandidates) {
            if (calculateDistanceMeters(raw.lat, raw.lng, cand.lat, cand.lng) <= 45) {
              const candNorm = normalizeTitleForDedup(cand.title);
              if (
                candNorm === normTitle ||
                (normTitle.length > 5 &&
                  (candNorm.includes(normTitle) || normTitle.includes(candNorm)))
              ) {
                prevSaved = cand;
                break;
              }
            }
          }
        }
      }

      const place: SavedPlace = {
        id: prevSaved?.id || stableId,
        title: raw.title.trim(),
        address: raw.address || prevSaved?.address || '',
        lat: hasValidCoords ? raw.lat : prevSaved?.lat ?? raw.lat,
        lng: hasValidCoords ? raw.lng : prevSaved?.lng ?? raw.lng,
        category: prevSaved?.userRoleOverride ? prevSaved.category : classified.category,
        role: prevSaved?.userRoleOverride ? prevSaved.role : classified.role,
        customIcon: prevSaved?.userRoleOverride ? prevSaved.customIcon : classified.customIcon,
        listType: classified.listType,
        googleMapsUrl:
          raw.googleMapsUrl ||
          prevSaved?.googleMapsUrl ||
          `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
            raw.address ? `${raw.title}, ${raw.address}` : `${raw.lat},${raw.lng}`
          )}`,
        note: raw.note || prevSaved?.note,
        kgId: raw.kgId || prevSaved?.kgId,
        savedAt: raw.savedAt || prevSaved?.savedAt,
        countryCode: raw.countryCode || prevSaved?.countryCode,
        listIds: [list.id],
        listNames: [list.label],
        tags: classified.tags,
        votes: prevSaved?.votes || {},
        rating: prevSaved?.rating,
        userRatingsTotal: prevSaved?.userRatingsTotal,
        priceLevel: prevSaved?.priceLevel,
        servesVegetarianFood: prevSaved?.servesVegetarianFood,
        primaryPlaceType: prevSaved?.primaryPlaceType,
        googlePlaceTypes: prevSaved?.googlePlaceTypes,
        googlePlaceId: prevSaved?.googlePlaceId,
        websiteUrl: prevSaved?.websiteUrl,
        isReservable: prevSaved?.isReservable,
        openingHoursText: prevSaved?.openingHoursText,
        openingPeriods: prevSaved?.openingPeriods,
        isOpen24Hours: prevSaved?.isOpen24Hours,
        businessStatus: prevSaved?.businessStatus,
        bookingVerification: prevSaved?.bookingVerification,
        suggestedDurationMinutes: prevSaved?.suggestedDurationMinutes,
        isEnriched: prevSaved?.isEnriched,
        enrichedAt: prevSaved?.enrichedAt,
        needsGeocoding: hasValidCoords ? false : prevSaved && !prevSaved.needsGeocoding ? false : raw.needsGeocoding,
        rawQuery: raw.rawQuery || prevSaved?.rawQuery,
        userRoleOverride: prevSaved?.userRoleOverride,
      };

      merged.push(place);
      if (place.kgId) {
        byKgId.set(place.kgId, place);
      }
      if (hasValidCoords) {
        const key = getBucketKey(place.lat, place.lng);
        const bucket = spatialBuckets.get(key);
        if (bucket) {
          bucket.push(place);
        } else {
          spatialBuckets.set(key, [place]);
        }
      }
    }
  }

  // Also preserve manually added custom places by the user
  for (const ep of existingPlaces) {
    if (ep.isCustomAdded && !merged.some((m) => m.id === ep.id)) {
      merged.push(ep);
    }
  }

  return merged;
}

const SPECIALIZED_NON_LODGING_LIST_RE =
  /\b(ristorant\w*|restaurant\w*|gastro\w*|vino|wine|colazion\w*|breakfast|negoz\w*|shop\w*)\b/i;

/**
 * Upgrades metadata of existing lodging-named lists (e.g. "Hotel", "Alloggi", "Airbnb")
 * so their defaults match lodging role/icon.
 */
export function reconcileLodgingListMetadata(lists: MapListSource[]): {
  lists: MapListSource[];
  changed: boolean;
} {
  let changed = false;
  const next = lists.map((l) => {
    if (!isLodgingListLabel(l.label)) return l;
    if (l.defaultRole === 'lodging' && l.defaultIcon === 'hotel' && l.defaultCategory === 'Other') {
      return l;
    }
    changed = true;
    return {
      ...l,
      defaultRole: 'lodging' as PlaceRole,
      defaultCategory: 'Other' as PlaceCategory,
      defaultIcon: 'hotel' as PlaceIconType,
    };
  });
  return { lists: changed ? next : lists, changed };
}

/**
 * Non-destructively reconciles lodging roles on already-imported places:
 * 1) Upgrades places belonging to a lodging-named list (e.g. a street-address stay inside a lodging list)
 *    to role 'lodging' + hotel icon (unless they also belong to a specialized food/shop list).
 * 2) Reverts false-positive 'lodging' places that are NOT in any lodging list and either belong
 *    to specialized food/shop lists (e.g. a bakery or dining entry whose title contains a lodging word)
 *    or clearly carry food/bakery/wine keywords in their title.
 * Strictly respects explicit `userRoleOverride`.
 */
export function reconcileLodgingListRoles(
  places: SavedPlace[],
  lists: MapListSource[]
): { places: SavedPlace[]; changedPlaces: SavedPlace[] } {
  const lodgingListIds = new Set<string>();
  const nonLodgingSpecializedIds = new Set<string>();
  const listById = new Map<string, MapListSource>();

  for (const l of lists) {
    listById.set(l.id, l);
    if (l.defaultRole === 'lodging' || isLodgingListLabel(l.label)) {
      lodgingListIds.add(l.id);
    } else if (SPECIALIZED_NON_LODGING_LIST_RE.test(l.label)) {
      nonLodgingSpecializedIds.add(l.id);
    }
  }

  const pickBestList = (place: SavedPlace): MapListSource | undefined => {
    const matched: MapListSource[] = [];
    for (const lid of place.listIds || []) {
      const found = listById.get(lid);
      if (found) matched.push(found);
    }
    if (matched.length > 0) {
      matched.sort((a, b) => getListSpecificityScore(b) - getListSpecificityScore(a));
      return matched[0];
    }
    const fallbackName = place.listNames?.[0];
    if (!fallbackName) return undefined;
    return {
      id: place.listIds?.[0] || 'list-fallback',
      label: fallbackName,
      sourceType: 'shared_url',
      listType: place.listType || 'custom',
      defaultRole: 'attraction',
      defaultCategory: 'Sightseeing',
      defaultIcon: 'flag',
      color: '#64748B',
      enabled: true,
      itemCount: 1,
    };
  };

  const changedPlaces: SavedPlace[] = [];
  const next = places.map((p) => {
    if (p.userRoleOverride) return p;

    const inLodgingList =
      (p.listIds || []).some((id) => lodgingListIds.has(id)) ||
      (p.listNames || []).some((name) => isLodgingListLabel(name));

    const alsoInSpecializedFoodOrShop =
      (p.listIds || []).some((id) => nonLodgingSpecializedIds.has(id)) ||
      (p.listNames || []).some((name) => SPECIALIZED_NON_LODGING_LIST_RE.test(name));

    // Case 1: Upgrade places inside a lodging-named list (unless also in food/shop list)
    if (inLodgingList && !alsoInSpecializedFoodOrShop) {
      if (p.role === 'lodging' && p.customIcon === 'hotel') return p;

      const cleanedTags = (p.tags || []).filter(
        (t) => t !== 'Monumento' && t !== 'Natura' && t !== 'Panorama' && t !== 'Museo'
      );
      if (!cleanedTags.includes('Alloggio')) {
        cleanedTags.push('Alloggio');
      }

      const updated: SavedPlace = {
        ...p,
        role: 'lodging',
        category: 'Other',
        customIcon: 'hotel',
        tags: cleanedTags,
      };
      changedPlaces.push(updated);
      return updated;
    }

    // Case 2: Revert false-positive lodging items (e.g. dining/bakery entries in food lists)
    if (p.role === 'lodging' && !inLodgingList) {
      const hasFoodTitle =
        FOOD_RE.test(p.title || '') ||
        CAFE_BAKERY_RE.test(p.title || '') ||
        WINE_BAR_RE.test(p.title || '');
      if (!alsoInSpecializedFoodOrShop && !hasFoodTitle) return p;

      const primaryList = pickBestList(p);
      const reclassified = classifyPlaceFromContext(
        {
          title: p.title,
          address: p.address,
          lat: p.lat,
          lng: p.lng,
          note: p.note,
        },
        primaryList
      );
      if (reclassified.role === 'lodging') return p;

      const baseTags = (p.tags || []).filter((t) => t !== 'Alloggio');
      for (const t of reclassified.tags) {
        if (!baseTags.includes(t)) baseTags.push(t);
      }

      const updated: SavedPlace = {
        ...p,
        role: reclassified.role,
        category: reclassified.category,
        customIcon: reclassified.customIcon,
        tags: baseTags,
      };
      changedPlaces.push(updated);
      return updated;
    }

    return p;
  });

  return { places: changedPlaces.length > 0 ? next : places, changedPlaces };
}
