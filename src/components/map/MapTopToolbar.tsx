import React from 'react';
import {
  Check,
  Crosshair,
  Eye,
  EyeOff,
  Filter,
  Lasso,
  Loader2,
  MapPinOff,
  Pentagon,
  Route as RouteIcon,
  X,
} from 'lucide-react';
import { AnchorLocation, BoundingBox, DayItinerary, LatLngPoint, SavedPlace } from '../../types/trip';
import { AnchorPickRequest } from '../TripPlannerView';
import { LassoDrawMode } from './MapControllers';
import { useLanguage } from '../../i18n/LanguageContext';

export interface PickedAnchorDraft {
  lat: number;
  lng: number;
  label: string;
  address: string;
  googlePlaceId?: string;
  googleMapsUrl?: string;
  isLookingUp: boolean;
}

interface MapTopToolbarProps {
  areaPlacesCount: number;
  pinsInCurrentViewport: number;
  viewportBounds: BoundingBox | null;
  viewportCenter: { lat: number; lng: number };
  lassoMode: LassoDrawMode;
  setLassoMode: React.Dispatch<React.SetStateAction<LassoDrawMode>>;
  showMapsPois: boolean;
  setShowMapsPois: React.Dispatch<React.SetStateAction<boolean>>;
  showNonItinerarySaved: boolean;
  setShowNonItinerarySaved: React.Dispatch<React.SetStateAction<boolean>>;
  onlyUnvisitedSavedMode: boolean;
  setOnlyUnvisitedSavedMode: React.Dispatch<React.SetStateAction<boolean>>;
  unvisitedSavedCount: number;
  itineraries: DayItinerary[];
  activeDayFilter: number | 'all';
  onSelectDayFilter: (filter: number | 'all') => void;
  hasUncachedAllDayLegs: boolean;
  isComputingRoutes: boolean;
  onComputeAllDays: () => void;
  onSelectPlace: (place: SavedPlace | null) => void;
  onClearSelectedSegment: () => void;
  onPlanFromVisibleArea: (bounds: BoundingBox, center: { lat: number; lng: number }) => void;
  anchorPickRequest?: AnchorPickRequest | null;
  pickedAnchorDraft: PickedAnchorDraft | null;
  setPickedAnchorDraft: React.Dispatch<React.SetStateAction<PickedAnchorDraft | null>>;
  onCompleteAnchorPick?: (loc: AnchorLocation) => void;
  onCancelAnchorPick?: () => void;
  draftVertexCount: number;
  onFinishPolygon: () => void;
  customPolygon?: LatLngPoint[];
  onClearCustomPolygon: () => void;
}

export const MapTopToolbar: React.FC<MapTopToolbarProps> = ({
  areaPlacesCount,
  pinsInCurrentViewport,
  viewportBounds,
  viewportCenter,
  lassoMode,
  setLassoMode,
  showMapsPois,
  setShowMapsPois,
  showNonItinerarySaved,
  setShowNonItinerarySaved,
  onlyUnvisitedSavedMode,
  setOnlyUnvisitedSavedMode,
  unvisitedSavedCount,
  itineraries,
  activeDayFilter,
  onSelectDayFilter,
  hasUncachedAllDayLegs,
  isComputingRoutes,
  onComputeAllDays,
  onSelectPlace,
  onClearSelectedSegment,
  onPlanFromVisibleArea,
  anchorPickRequest,
  pickedAnchorDraft,
  setPickedAnchorDraft,
  onCompleteAnchorPick,
  onCancelAnchorPick,
  draftVertexCount,
  onFinishPolygon,
  customPolygon,
  onClearCustomPolygon,
}) => {
  const { tx } = useLanguage();

  return (
    <div className="absolute top-3 left-3 right-3 z-10 flex flex-col gap-2 pointer-events-none">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 pointer-events-auto flex-wrap">
          <button
            type="button"
            onClick={() => {
              setLassoMode('off');
              if (viewportBounds) {
                onPlanFromVisibleArea(viewportBounds, viewportCenter);
              }
            }}
            className="h-9 px-3.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold shadow-sm flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
          >
            <Crosshair className="w-3.5 h-3.5" />
            <span>{tx('Pianifica da area visibile', 'Plan from visible area')}</span>
            <span className="font-mono text-[11px] bg-blue-500/80 px-1.5 py-0.5 rounded tabular-nums">
              {pinsInCurrentViewport}
            </span>
          </button>

          {/* Graphical Lasso & Click-Polygon Sub-Area Tools */}
          <div className="flex items-center bg-white/95 backdrop-blur-xs border border-slate-200 rounded-lg p-0.5 shadow-xs">
            <button
              type="button"
              onClick={() => {
                onSelectPlace(null);
                onClearSelectedSegment();
                setLassoMode((m) => (m === 'freehand' ? 'off' : 'freehand'));
              }}
              className={`h-8 px-2.5 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                lassoMode === 'freehand'
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
              title={tx(
                'Trascina a mano libera sulla mappa per delimitare la sottoarea di programmazione',
                'Drag freehand on the map to define a planning sub-area'
              )}
            >
              <Lasso className="w-3.5 h-3.5" />
              <span>{tx('Lazo', 'Lasso')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onSelectPlace(null);
                onClearSelectedSegment();
                setLassoMode((m) => (m === 'polygon' ? 'off' : 'polygon'));
              }}
              className={`h-8 px-2.5 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                lassoMode === 'polygon'
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
              title={tx(
                'Clicca i vertici sulla mappa per disegnare un poligono di programmazione',
                'Click vertices on the map to draw a planning polygon'
              )}
            >
              <Pentagon className="w-3.5 h-3.5" />
              <span>{tx('Poligono', 'Polygon')}</span>
            </button>
          </div>

          {/* Google Maps Native POI Visibility Toggle */}
          <button
            type="button"
            onClick={() => setShowMapsPois((prev) => !prev)}
            aria-pressed={showMapsPois}
            className={`h-9 px-3 rounded-lg text-xs font-semibold shadow-xs border flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap backdrop-blur-xs ${
              showMapsPois
                ? 'bg-slate-900 text-white border-slate-900 hover:bg-slate-800'
                : 'bg-white/95 text-slate-700 border-slate-200 hover:bg-white'
            }`}
            title={tx(
              'Mostra o nascondi i POI nativi di Google Maps. Quando sono visibili puoi cliccare qualsiasi POI per aggiungerlo ai tuoi luoghi salvati.',
              'Show or hide native Google Maps POIs. When visible, click any POI to add it to your Saved Places.'
            )}
          >
            {showMapsPois ? (
              <Eye className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            ) : (
              <EyeOff className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            )}
            <span>
              {showMapsPois
                ? tx('POI Maps: Visibili', 'Maps POIs: Visible')
                : tx('POI Maps: Nascosti', 'Maps POIs: Hidden')}
            </span>
          </button>

          {/* Toggle 1: Hide/Show Saved Places NOT in the selected itinerary day */}
          {itineraries.length > 0 && (
            <button
              type="button"
              onClick={() => {
                if (onlyUnvisitedSavedMode) {
                  setOnlyUnvisitedSavedMode(false);
                  setShowNonItinerarySaved(true);
                } else {
                  setShowNonItinerarySaved((prev) => !prev);
                }
              }}
              aria-pressed={!onlyUnvisitedSavedMode && showNonItinerarySaved}
              className={`h-9 px-3 rounded-lg text-xs font-semibold shadow-xs border flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap backdrop-blur-xs ${
                !onlyUnvisitedSavedMode && !showNonItinerarySaved
                  ? 'bg-slate-900 text-white border-slate-900 hover:bg-slate-800'
                  : onlyUnvisitedSavedMode
                  ? 'bg-white/80 text-slate-400 border-slate-200 hover:bg-white hover:text-slate-700'
                  : 'bg-white/95 text-slate-700 border-slate-200 hover:bg-white'
              }`}
              title={tx(
                'Mostra o nascondi i tuoi Saved Places non toccati dal giorno di itinerario selezionato',
                'Show or hide your Saved Places not visited on the selected itinerary day'
              )}
            >
              {!onlyUnvisitedSavedMode && !showNonItinerarySaved ? (
                <MapPinOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              ) : (
                <Eye className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              )}
              <span>
                {!onlyUnvisitedSavedMode && !showNonItinerarySaved
                  ? tx('Altri salvati: Nascosti', 'Other saved: Hidden')
                  : tx('Altri salvati: Visibili', 'Other saved: Visible')}
              </span>
            </button>
          )}

          {/* Toggle 2: Hide itinerary & visited places, show ONLY Saved Places untouched in ANY day */}
          {itineraries.length > 0 && (
            <button
              type="button"
              onClick={() => {
                onClearSelectedSegment();
                setOnlyUnvisitedSavedMode((prev) => !prev);
              }}
              aria-pressed={onlyUnvisitedSavedMode}
              className={`h-9 px-3 rounded-lg text-xs font-semibold shadow-xs border flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap backdrop-blur-xs ${
                onlyUnvisitedSavedMode
                  ? 'bg-amber-600 text-white border-amber-600 hover:bg-amber-700'
                  : 'bg-white/95 text-slate-700 border-slate-200 hover:bg-white'
              }`}
              title={tx(
                "Nasconde l'itinerario e i luoghi già inclusi, mostrando solo i tuoi Saved Places che non vengono toccati in nessun giorno",
                'Hides the itinerary and visited stops, showing only Saved Places not included in any trip day'
              )}
            >
              <Filter
                className={`w-3.5 h-3.5 shrink-0 ${
                  onlyUnvisitedSavedMode ? 'text-white' : 'text-amber-600'
                }`}
              />
              <span>{tx('Solo non visitati', 'Unvisited only')}</span>
              <span
                className={`font-mono text-[11px] px-1.5 py-0.5 rounded tabular-nums ${
                  onlyUnvisitedSavedMode
                    ? 'bg-amber-500/80 text-white'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                {unvisitedSavedCount}
              </span>
            </button>
          )}
        </div>

        {/* Compact Floating Day Route Switcher */}
        {itineraries.length > 0 && (
          <div className="flex items-center gap-1.5 pointer-events-auto bg-white/95 backdrop-blur-xs border border-slate-200 rounded-lg p-1 shadow-xs max-w-full overflow-x-auto mr-12">
            <button
              type="button"
              onClick={() => {
                onClearSelectedSegment();
                setOnlyUnvisitedSavedMode(false);
                onSelectDayFilter('all');
              }}
              className={`h-7 px-2.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                !onlyUnvisitedSavedMode && activeDayFilter === 'all'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {tx(`Tutti (${itineraries.length}g)`, `All (${itineraries.length}d)`)}
            </button>
            {itineraries.map((day) => {
              const active = !onlyUnvisitedSavedMode && activeDayFilter === day.dayNumber;
              return (
                <button
                  key={day.dayNumber}
                  type="button"
                  onClick={() => {
                    onClearSelectedSegment();
                    setOnlyUnvisitedSavedMode(false);
                    onSelectDayFilter(day.dayNumber);
                  }}
                  className={`h-7 px-2.5 rounded-md text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: day.color }}
                  />
                  <span>{tx(`G${day.dayNumber}`, `D${day.dayNumber}`)}</span>
                </button>
              );
            })}
            {!onlyUnvisitedSavedMode && activeDayFilter === 'all' && hasUncachedAllDayLegs && (
              <button
                type="button"
                disabled={isComputingRoutes}
                onClick={onComputeAllDays}
                className="h-7 px-2.5 rounded-md text-[11px] font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 flex items-center gap-1 cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                {isComputingRoutes ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <RouteIcon className="w-3 h-3" />
                )}
                <span>
                  {isComputingRoutes
                    ? tx('Calcolo...', 'Computing...')
                    : tx('Calcola tutti', 'Compute all')}
                </span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Click-on-Map Anchor Selection Guidance & Confirmation Bar */}
      {anchorPickRequest && (
        <div className="pointer-events-auto self-start bg-slate-900 text-white px-4 py-3 rounded-xl shadow-lg border border-slate-700 max-w-xl w-full space-y-2.5 text-xs">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2 min-w-0">
              <Crosshair className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="font-bold text-white">
                  {tx('Seleziona su mappa:', 'Select on map:')} {anchorPickRequest.slotLabel}
                </div>
                <p className="text-[11px] text-slate-300 mt-0.5">
                  {pickedAnchorDraft
                    ? tx(
                        'Punto acquisito. Puoi personalizzare il nome prima di confermare (oppure clicca un altro punto).',
                        'Point captured. You can customize the label before confirming (or click another point).'
                      )
                    : tx(
                        'Clicca direttamente sulla mappa nel punto esatto del tuo hotel, casa o punto di incontro.',
                        'Click directly on the map at the exact location of your hotel, accommodation, or meeting point.'
                      )}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setPickedAnchorDraft(null);
                onCancelAnchorPick?.();
              }}
              className="px-2 py-1 rounded-md bg-white/15 hover:bg-white/25 text-white font-semibold flex items-center gap-1 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
              <span>{tx('Annulla', 'Cancel')}</span>
            </button>
          </div>

          {pickedAnchorDraft && (
            <div className="pt-2 border-t border-slate-700 flex flex-col sm:flex-row sm:items-center gap-2">
              <div className="flex-1 min-w-0">
                <input
                  type="text"
                  value={pickedAnchorDraft.label}
                  onChange={(e) =>
                    setPickedAnchorDraft((prev) =>
                      prev ? { ...prev, label: e.target.value } : null
                    )
                  }
                  placeholder={tx(
                    'Nome del punto (es. Hotel Centrale / Casa)...',
                    'Point name (e.g. Central Hotel / Home)...'
                  )}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-slate-800 border border-slate-600 text-white text-xs font-semibold focus:outline-none focus:border-emerald-400"
                />
                <div className="text-[10px] text-slate-400 mt-1 flex items-center gap-1.5 truncate">
                  {pickedAnchorDraft.isLookingUp && (
                    <Loader2 className="w-3 h-3 animate-spin text-emerald-400 shrink-0" />
                  )}
                  <span className="truncate">{pickedAnchorDraft.address}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!pickedAnchorDraft) return;
                  const cleanLabel =
                    pickedAnchorDraft.label.trim() ||
                    tx('Base selezionata su mappa', 'Base selected on map');
                  onCompleteAnchorPick?.({
                    label: cleanLabel,
                    address: pickedAnchorDraft.address,
                    lat: pickedAnchorDraft.lat,
                    lng: pickedAnchorDraft.lng,
                    googlePlaceId: pickedAnchorDraft.googlePlaceId,
                    googleMapsUrl: pickedAnchorDraft.googleMapsUrl,
                    source: 'map_click',
                  });
                  setPickedAnchorDraft(null);
                }}
                className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition-colors"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{tx('Conferma punto', 'Confirm point')}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Active Drawing Guidance Bar */}
      {lassoMode !== 'off' && !anchorPickRequest && (
        <div className="pointer-events-auto self-start bg-indigo-950/95 text-white px-3.5 py-2 rounded-xl shadow-md border border-indigo-700 flex items-center gap-3 text-xs">
          <span className="font-semibold">
            {lassoMode === 'freehand'
              ? tx(
                  'Modalità Lazo: tieni premuto e trascina col mouse per disegnare la sottoarea (rilascia per confermare).',
                  'Lasso mode: click and drag to draw the sub-area (release to confirm).'
                )
              : tx(
                  `Modalità Poligono: clicca i vertici sulla mappa (${draftVertexCount} punti). Clicca il punto verde iniziale, doppio clic o Invio per chiudere.`,
                  `Polygon mode: click vertices on the map (${draftVertexCount} points). Click the green start point, double-click, or press Enter to close.`
                )}
          </span>
          {lassoMode === 'polygon' && draftVertexCount >= 3 && (
            <button
              type="button"
              onClick={onFinishPolygon}
              className="px-2.5 py-1 rounded-md bg-emerald-500 hover:bg-emerald-600 text-white font-bold flex items-center gap-1 cursor-pointer shrink-0"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{tx('Chiudi area', 'Close area')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setLassoMode('off')}
            className="px-2 py-1 rounded-md bg-white/15 hover:bg-white/25 text-white font-semibold flex items-center gap-1 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
            <span>{tx('Annulla', 'Cancel')}</span>
          </button>
        </div>
      )}

      {/* Active Custom Lasso Perimeter Banner */}
      {lassoMode === 'off' && !anchorPickRequest && customPolygon && customPolygon.length >= 3 && (
        <div className="pointer-events-auto self-start bg-white/95 backdrop-blur-xs px-3 py-1.5 rounded-xl shadow-sm border border-indigo-300 flex items-center gap-2.5 text-xs">
          <span className="w-2.5 h-2.5 rounded-full bg-indigo-600 shrink-0" />
          <span className="font-bold text-indigo-950">
            {tx(
              `Sottoarea Lazo attiva (${areaPlacesCount} luoghi nel perimetro)`,
              `Active Lasso sub-area (${areaPlacesCount} places inside)`
            )}
          </span>
          <button
            type="button"
            onClick={() => setLassoMode('freehand')}
            className="text-[11px] font-semibold text-indigo-700 hover:text-indigo-900 underline cursor-pointer"
          >
            {tx('Ridisegna', 'Redraw')}
          </button>
          <button
            type="button"
            onClick={onClearCustomPolygon}
            className="px-2 py-0.5 rounded-md bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
          >
            <X className="w-3 h-3" />
            <span>{tx('Rimuovi sottoarea', 'Remove sub-area')}</span>
          </button>
        </div>
      )}
    </div>
  );
};

