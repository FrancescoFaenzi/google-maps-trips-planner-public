import React, { useState, useRef, useEffect } from 'react';
import {
  Search,
  MapPin,
  Calendar,
  X,
  Loader2,
  Navigation,
  ChevronRight,
} from 'lucide-react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { BoundingBox } from '../types/trip';
import { useAutocompleteSuggestions } from '../hooks/useAutocompleteSuggestions';
import { createAsyncRequestGuard } from '../utils/asyncRequestGuard';
import { formatLocalizedDateRange, useLanguage } from '../i18n/LanguageContext';

interface DestinationSelectorProps {
  activeDestination: string;
  activeAreaType: 'city' | 'region' | 'country';
  startDate: string;
  endDate: string;
  activeAreaPlacesCount: number;
  onSelectCustomPlace: (payload: {
    name: string;
    center: { lat: number; lng: number };
    bounds?: BoundingBox;
    areaType: 'city' | 'region' | 'country';
  }) => void;
  onOpenPlannerDates?: () => void;
}

export const DestinationSelector: React.FC<DestinationSelectorProps> = ({
  activeDestination,
  activeAreaType,
  startDate,
  endDate,
  activeAreaPlacesCount,
  onSelectCustomPlace,
  onOpenPlannerDates,
}) => {
  const placesLib = useMapsLibrary('places');
  const { lang, tx, locale } = useLanguage();
  const [searchInput, setSearchInput] = useState('');
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [resolvingPlace, setResolvingPlace] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const selectGuardRef = useRef(createAsyncRequestGuard());

  useEffect(() => {
    const guard = createAsyncRequestGuard();
    selectGuardRef.current = guard;
    return () => {
      guard.dispose();
    };
  }, []);

  const { suggestions, isLoading, resetSession } = useAutocompleteSuggestions(searchInput);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const handleSuggestionSelect = async (
    suggestion: google.maps.places.AutocompleteSuggestion
  ) => {
    if (!placesLib || !suggestion.placePrediction) return;
    const guard = selectGuardRef.current;
    const reqToken = guard.next();
    setResolvingPlace(true);
    try {
      const place = suggestion.placePrediction.toPlace();
      await place.fetchFields({
        fields: ['displayName', 'formattedAddress', 'location', 'viewport', 'types'],
      });
      if (!guard.isCurrent(reqToken)) return;

      const loc = place.location;
      if (loc) {
        const center = { lat: loc.lat(), lng: loc.lng() };
        let bounds: BoundingBox | undefined;
        let areaType: 'city' | 'region' | 'country' = 'city';

        if (place.viewport) {
          const ne = place.viewport.getNorthEast();
          const sw = place.viewport.getSouthWest();
          const latSpan = Math.max(0.06, ne.lat() - sw.lat());
          const lngSpan = Math.max(0.08, ne.lng() - sw.lng());
          bounds = {
            north: ne.lat() + latSpan * 0.1,
            south: sw.lat() - latSpan * 0.1,
            east: ne.lng() + lngSpan * 0.1,
            west: sw.lng() - lngSpan * 0.1,
          };

          const maxSpan = Math.max(latSpan, lngSpan);
          if (maxSpan > 4.0) areaType = 'country';
          else if (maxSpan > 0.6) areaType = 'region';
          else areaType = 'city';
        }

        const types = place.types || [];
        if (types.includes('country')) areaType = 'country';
        else if (types.includes('administrative_area_level_1') || types.includes('natural_feature')) {
          areaType = 'region';
        }

        onSelectCustomPlace({
          name: place.displayName || suggestion.placePrediction.text.text,
          center,
          bounds,
          areaType,
        });
      }

      setSearchInput('');
      setIsDropdownOpen(false);
      resetSession();
    } catch (err) {
      if (!guard.isCurrent(reqToken)) return;
      console.error('Place fetchFields error:', err);
    } finally {
      if (guard.isCurrent(reqToken)) {
        setResolvingPlace(false);
      }
    }
  };

  const formattedRange = formatLocalizedDateRange(startDate, endDate, lang);

  return (
    <div className="bg-white border-b border-slate-200 print:hidden">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3">
        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
          {/* Global Google Maps Places API (New) Autocomplete Search */}
          <div ref={containerRef} className="relative flex-1 min-w-0">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchInput}
                onFocus={() => setIsDropdownOpen(true)}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  setIsDropdownOpen(true);
                }}
                placeholder={tx(
                  'Cerca qualsiasi città, isola, regione o paese (es. Normandia, Maiorca, Kyoto, Parigi)...',
                  'Search any city, island, region or country (e.g. Normandy, Mallorca, Kyoto, Paris)...'
                )}
                className="w-full h-10 pl-9 pr-9 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 transition-colors"
              />
              {(isLoading || resolvingPlace) && (
                <Loader2 className="w-4 h-4 text-blue-600 animate-spin absolute right-3 top-1/2 -translate-y-1/2" />
              )}
              {!isLoading && !resolvingPlace && searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    resetSession();
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {isDropdownOpen && suggestions.length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-1.5 bg-white border border-slate-200 rounded-xl shadow-lg z-50 overflow-hidden max-h-96 overflow-y-auto">
                <div className="p-2">
                  <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    {tx('Cerca destinazione (Google Maps)', 'Search destination (Google Maps)')}
                  </div>
                  {suggestions.map((sug, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleSuggestionSelect(sug)}
                      className="w-full flex items-center justify-between px-2.5 py-2 text-left rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <MapPin className="w-4 h-4 text-slate-400 shrink-0" />
                        <span className="text-xs font-medium text-slate-800 truncate">
                          {sug.placePrediction?.text.text}
                        </span>
                      </div>
                      <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right Controls: Active Destination + Read-only Date Range */}
          <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap shrink-0">
            <div className="flex items-center gap-2 h-10 px-3 bg-slate-50 border border-slate-200 rounded-lg text-xs">
              <Navigation className="w-3.5 h-3.5 text-blue-600 shrink-0" />
              <span className="font-semibold text-slate-900 max-w-[180px] truncate">
                {activeDestination}
              </span>
              <span className="text-slate-300">|</span>
              <span className="font-mono text-slate-600 tabular-nums whitespace-nowrap">
                {activeAreaPlacesCount.toLocaleString(locale)} {tx('pin', 'pins')}
              </span>
              <span className="hidden sm:inline text-[11px] font-medium text-slate-500">
                · {activeAreaType === 'city' ? 'City Break' : 'Road Trip'}
              </span>
            </div>

            <button
              type="button"
              onClick={onOpenPlannerDates}
              className="flex items-center gap-1.5 h-10 px-3 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 transition-colors cursor-pointer whitespace-nowrap"
              title={tx(
                'Modifica Start Date e End Date nella scheda Itinerario',
                'Edit Start Date and End Date in the Itinerary tab'
              )}
            >
              <Calendar className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span className="tabular-nums">{formattedRange}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
