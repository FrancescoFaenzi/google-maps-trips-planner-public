import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bed,
  Crosshair,
  Loader2,
  MapPin,
  Search,
  Star,
  X,
} from 'lucide-react';
import { AnchorLocation, SavedPlace } from '../types/trip';
import { useAutocompleteSuggestions } from '../hooks/useAutocompleteSuggestions';
import { savedPlaceToAnchorLocation } from '../utils/anchors';
import { sanitizeExternalUrl } from '../utils/bookingVerification';
import { createAsyncRequestGuard } from '../utils/asyncRequestGuard';
import { useLanguage } from '../i18n/LanguageContext';

export interface AnchorLocationPickerModalProps {
  isOpen: boolean;
  title: string;
  subtitle?: string;
  currentLocation: AnchorLocation | null;
  savedPlaces: SavedPlace[];
  destinationCenter: { lat: number; lng: number };
  destinationName: string;
  onSelectLocation: (loc: AnchorLocation) => void;
  onRequestPickOnMap: () => void;
  onClose: () => void;
}

type PickerTab = 'places' | 'saved' | 'map';

export const AnchorLocationPickerModal: React.FC<AnchorLocationPickerModalProps> = ({
  isOpen,
  title,
  subtitle,
  currentLocation,
  savedPlaces,
  destinationCenter,
  destinationName,
  onSelectLocation,
  onRequestPickOnMap,
  onClose,
}) => {
  const { tx } = useLanguage();
  const [activeTab, setActiveTab] = useState<PickerTab>('places');
  const [placesQuery, setPlacesQuery] = useState<string>('');
  const [savedSearch, setSavedSearch] = useState<string>('');
  const [lodgingOnly, setLodgingOnly] = useState<boolean>(false);
  const [isResolvingPlace, setIsResolvingPlace] = useState<boolean>(false);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const lookupGuardRef = useRef(createAsyncRequestGuard());
  const isOpenRef = useRef<boolean>(isOpen);

  useEffect(() => {
    const guard = createAsyncRequestGuard();
    lookupGuardRef.current = guard;
    return () => {
      guard.dispose();
    };
  }, []);

  useEffect(() => {
    isOpenRef.current = isOpen;
    lookupGuardRef.current.invalidate();
    if (!isOpen) return;
    setPlacesQuery('');
    setSavedSearch('');
    setResolveError(null);
    setIsResolvingPlace(false);
    setActiveTab('places');
    setLodgingOnly(false);
  }, [isOpen]);

  const locationBias = useMemo(
    () => ({
      north: Math.min(85, destinationCenter.lat + 0.35),
      south: Math.max(-85, destinationCenter.lat - 0.35),
      east: destinationCenter.lng + 0.45,
      west: destinationCenter.lng - 0.45,
    }),
    [destinationCenter.lat, destinationCenter.lng]
  );

  const { suggestions, isLoading, resetSession } = useAutocompleteSuggestions(
    isOpen && activeTab === 'places' ? placesQuery : '',
    { locationBias }
  );

  const lodgingCount = useMemo(
    () => savedPlaces.filter((p) => !p.needsGeocoding && p.role === 'lodging').length,
    [savedPlaces]
  );

  const filteredSavedPlaces = useMemo(() => {
    const q = savedSearch.trim().toLowerCase();
    return savedPlaces
      .filter((p) => !p.needsGeocoding)
      .filter((p) => (!lodgingOnly ? true : p.role === 'lodging'))
      .filter((p) => {
        if (!q) return true;
        return `${p.title} ${p.address} ${p.note || ''}`.toLowerCase().includes(q);
      })
      .sort((a, b) => {
        const aLodge = a.role === 'lodging' ? 1 : 0;
        const bLodge = b.role === 'lodging' ? 1 : 0;
        if (aLodge !== bLodge) return bLodge - aLodge;
        return a.title.localeCompare(b.title);
      })
      .slice(0, 60);
  }, [savedPlaces, savedSearch, lodgingOnly]);

  if (!isOpen) return null;

  const handleSelectSuggestion = async (suggestion: google.maps.places.AutocompleteSuggestion) => {
    const prediction = suggestion.placePrediction;
    if (!prediction) return;

    const guard = lookupGuardRef.current;
    const reqToken = guard.next();
    setIsResolvingPlace(true);
    setResolveError(null);
    try {
      const place = prediction.toPlace();
      await place.fetchFields({
        fields: ['id', 'displayName', 'formattedAddress', 'location', 'googleMapsURI'],
      });
      if (!guard.isCurrent(reqToken) || !isOpenRef.current) return;

      const loc = place.location;
      if (!loc) {
        throw new Error(
          tx(
            'Coordinate non disponibili per il luogo selezionato.',
            'Coordinates not available for the selected place.'
          )
        );
      }

      const lat = typeof loc.lat === 'function' ? loc.lat() : Number(loc.lat);
      const lng = typeof loc.lng === 'function' ? loc.lng() : Number(loc.lng);
      const displayName =
        place.displayName ||
        prediction.mainText?.text ||
        prediction.text?.text ||
        tx('Base selezionata', 'Selected base');
      const formattedAddress =
        place.formattedAddress || prediction.secondaryText?.text || `${lat.toFixed(5)}, ${lng.toFixed(5)}`;

      resetSession();
      onSelectLocation({
        label: displayName,
        address: formattedAddress,
        lat,
        lng,
        googlePlaceId: place.id || undefined,
        googleMapsUrl: sanitizeExternalUrl(place.googleMapsURI),
        source: 'places',
      });
      onClose();
    } catch (err) {
      if (!guard.isCurrent(reqToken) || !isOpenRef.current) return;
      setResolveError(
        err instanceof Error
          ? err.message
          : tx(
              'Impossibile caricare i dettagli del luogo.',
              'Unable to load place details.'
            )
      );
    } finally {
      if (guard.isCurrent(reqToken) && isOpenRef.current) {
        setIsResolvingPlace(false);
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-slate-900 truncate">{title}</h3>
            {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
            {currentLocation && (
              <p className="text-[11px] text-slate-600 mt-1.5 truncate">
                {tx('Attuale:', 'Current:')}{' '}
                <strong className="text-slate-900">{currentLocation.label}</strong>
                {currentLocation.address ? ` · ${currentLocation.address}` : ''}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
            title={tx('Chiudi', 'Close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 3-Mode Tab Bar */}
        <div className="px-5 pt-3 border-b border-slate-200 flex items-center gap-1.5 bg-slate-50/70">
          <button
            type="button"
            onClick={() => setActiveTab('places')}
            className={`px-3 py-2 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'places'
                ? 'border-blue-600 text-blue-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Search className="w-3.5 h-3.5" />
            <span>{tx('Cerca Google Places', 'Search Google Places')}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('saved')}
            className={`px-3 py-2 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'saved'
                ? 'border-blue-600 text-blue-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Bed className="w-3.5 h-3.5" />
            <span>
              {tx("Luoghi dell'area", 'Area places')} ({savedPlaces.length}
              {lodgingCount > 0 ? ` · ${lodgingCount} hotel` : ''})
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('map')}
            className={`px-3 py-2 text-xs font-bold border-b-2 transition-colors flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'map'
                ? 'border-blue-600 text-blue-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Crosshair className="w-3.5 h-3.5" />
            <span>{tx('Clic su Mappa', 'Pick on Map')}</span>
          </button>
        </div>

        {/* Tab Body */}
        <div className="p-5 overflow-y-auto flex-1">
          {activeTab === 'places' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                {tx(
                  `Cerca hotel, indirizzo, appartamento, stazione o aeroporto vicino a ${destinationName}`,
                  `Search for a hotel, address, apartment, station, or airport near ${destinationName}`
                )}
              </label>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  autoFocus
                  value={placesQuery}
                  onChange={(e) => setPlacesQuery(e.target.value)}
                  placeholder={tx(
                    `Es. Hotel, Via / Rue, Stazione di ${destinationName}...`,
                    `e.g. Hotel, Street, ${destinationName} Station...`
                  )}
                  className="w-full pl-9 pr-9 py-2.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
                {(isLoading || isResolvingPlace) && (
                  <Loader2 className="w-4 h-4 text-blue-600 animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
                )}
              </div>

              {resolveError && (
                <div className="mt-2.5 px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800">
                  {resolveError}
                </div>
              )}

              <div className="mt-3 space-y-1.5">
                {placesQuery.trim().length < 2 ? (
                  <p className="text-xs text-slate-500 py-6 text-center">
                    {tx(
                      'Digita almeno 2 caratteri per cercare tramite Google Places API (New).',
                      'Type at least 2 characters to search via Google Places API (New).'
                    )}
                  </p>
                ) : suggestions.length === 0 && !isLoading ? (
                  <p className="text-xs text-slate-500 py-6 text-center">
                    {tx(
                      'Nessun risultato trovato. Prova con un indirizzo completo o usa "Clic su Mappa".',
                      'No results found. Try a full address or use "Pick on Map".'
                    )}
                  </p>
                ) : (
                  suggestions.map((sug, idx) => {
                    const pred = sug.placePrediction;
                    if (!pred) return null;
                    const primary = pred.mainText?.text || pred.text?.text || '';
                    const secondary = pred.secondaryText?.text || '';
                    return (
                      <button
                        key={pred.placeId || idx}
                        type="button"
                        disabled={isResolvingPlace}
                        onClick={() => void handleSelectSuggestion(sug)}
                        className="w-full text-left px-3.5 py-2.5 rounded-xl border border-slate-200 hover:border-blue-400 hover:bg-blue-50/40 transition-colors flex items-start gap-2.5 cursor-pointer disabled:opacity-50"
                      >
                        <MapPin className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 truncate">
                            {primary}
                          </div>
                          {secondary && (
                            <div className="text-xs text-slate-500 truncate mt-0.5">{secondary}</div>
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {activeTab === 'saved' && (
            <div>
              <div className="flex flex-col sm:flex-row sm:items-center gap-2 mb-3">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={savedSearch}
                    onChange={(e) => setSavedSearch(e.target.value)}
                    placeholder={tx(
                      "Filtra tra i luoghi salvati nell'area...",
                      'Filter saved places in this area...'
                    )}
                    className="w-full pl-8 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-blue-500"
                  />
                </div>
                {lodgingCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setLodgingOnly((v) => !v)}
                    className={`px-3 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                      lodgingOnly
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <Bed className="w-3.5 h-3.5" />
                    <span>{tx(`Solo alloggi (${lodgingCount})`, `Lodging only (${lodgingCount})`)}</span>
                  </button>
                )}
              </div>

              {filteredSavedPlaces.length === 0 ? (
                <p className="text-xs text-slate-500 py-8 text-center">
                  {tx(
                    'Nessun luogo salvato corrisponde al filtro. Usa "Cerca Google Places" o "Clic su Mappa".',
                    'No saved places match the filter. Use "Search Google Places" or "Pick on Map".'
                  )}
                </p>
              ) : (
                <div className="space-y-1.5 max-h-80 overflow-y-auto pr-1">
                  {filteredSavedPlaces.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        onSelectLocation(savedPlaceToAnchorLocation(p));
                        onClose();
                      }}
                      className="w-full text-left px-3 py-2.5 rounded-xl border border-slate-200 hover:border-blue-400 hover:bg-blue-50/40 transition-colors flex items-start justify-between gap-2.5 cursor-pointer"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span
                          className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                            p.role === 'lodging'
                              ? 'bg-cyan-50 text-cyan-700 border border-cyan-200'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {p.role === 'lodging' ? (
                            <Bed className="w-3.5 h-3.5" />
                          ) : (
                            <MapPin className="w-3.5 h-3.5" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 truncate">{p.title}</div>
                          <div className="text-[11px] text-slate-500 truncate mt-0.5">
                            {p.address || `${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}`}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0 text-[11px] text-slate-500">
                        {p.role === 'lodging' && (
                          <span className="font-semibold text-cyan-700">
                            {tx('Alloggio', 'Lodging')}
                          </span>
                        )}
                        {p.rating && (
                          <span className="inline-flex items-center gap-0.5 font-mono font-semibold text-amber-600">
                            <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                            {p.rating.toFixed(1)}
                          </span>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'map' && (
            <div className="py-5 text-center space-y-3">
              <div className="w-11 h-11 rounded-xl bg-slate-100 border border-slate-200 text-slate-700 flex items-center justify-center mx-auto">
                <Crosshair className="w-5 h-5" />
              </div>
              <div className="max-w-sm mx-auto">
                <h4 className="text-sm font-bold text-slate-900">
                  {tx('Seleziona direttamente sulla mappa', 'Pick directly on the map')}
                </h4>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  {tx(
                    'Passerai alla vista Mappa: clicca il punto esatto del tuo hotel, Airbnb o abitazione. Potrai personalizzare il nome prima di confermare.',
                    'You will switch to Map view: click the exact spot of your hotel, Airbnb, or home. You can customize the label before confirming.'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onRequestPickOnMap();
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer transition-colors"
              >
                <Crosshair className="w-3.5 h-3.5" />
                <span>{tx('Apri Mappa e clicca il punto', 'Open Map and click point')}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
