import React, { useEffect, useState } from 'react';
import { InfoWindow } from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  CalendarPlus,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  Globe,
  Home,
  Loader2,
  Lock,
  MapPinPlus,
  RefreshCw,
  Sparkles,
  Star,
} from 'lucide-react';
import {
  AnchorLocation,
  DayItinerary,
  FixedStopBooking,
  GroupMember,
  MapListSource,
  OpeningPeriod,
  PlaceRole,
  SavedPlace,
} from '../../types/trip';
import {
  findFixedStopByPlaceId,
  getFixedStopEndTime,
  isDayDateLocked,
} from '../../utils/fixedStops';
import {
  RouteVisualSegment,
  getFallbackReasonLabel,
  getVisualModeLabel,
  resolveCompactLineCode,
  resolveTransitVehicleLabels,
} from '../../utils/mapRoutes';
import { TransitModeBadge } from '../shared/TransitModeBadge';
import { ItineraryPlaceLocation } from '../../utils/mapAndItineraryHelpers';
import { getAnchorKindLabel, isPlaceMatchingAnchor } from '../../utils/anchors';
import { getPlaceVoteStatus } from '../../utils/tripOptimizer';
import {
  localizeAnchorKind,
  localizeCategoryLabel,
  localizeMustSeeWarningReason,
  localizeRoleLabel,
  useLanguage,
} from '../../i18n/LanguageContext';
import { GroupedAnchorPin, getRouteModeBadgeMeta } from './MapControllers';

export interface ItineraryStopMeta {
  dayNumber: number;
  stopIndex: number;
  color: string;
  arrivalTime: string;
  departureTime: string;
  isHypothesis: boolean;
}

export interface DraftNewMapPlace {
  lat: number;
  lng: number;
  title: string;
  address: string;
  googlePlaceId?: string;
  googleMapsUrl?: string;
  rating?: number;
  userRatingsTotal?: number;
  priceLevel?: number;
  servesVegetarianFood?: boolean;
  primaryPlaceType?: string;
  googlePlaceTypes?: string[];
  openingHoursText?: string[];
  openingPeriods?: OpeningPeriod[];
  isOpen24Hours?: boolean;
  businessStatus?: string;
  websiteUrl?: string;
  isReservable?: boolean;
  isLoading: boolean;
  existingPlaceId?: string;
}

export interface InlineMustSeeState {
  placeId: string;
  step: 'ask_optimize' | 'result';
  placed?: ItineraryPlaceLocation | null;
  warningReason?: string;
}

function inferRoleFromGoogleTypes(primaryType?: string, allTypes?: string[]): PlaceRole {
  const joined = [primaryType || '', ...(allTypes || [])].join(' ').toLowerCase();
  if (
    joined.includes('lodging') ||
    joined.includes('hotel') ||
    joined.includes('hostel') ||
    joined.includes('guest_house') ||
    joined.includes('bed_and_breakfast')
  ) {
    return 'lodging';
  }
  if (
    joined.includes('restaurant') ||
    joined.includes('cafe') ||
    joined.includes('bakery') ||
    joined.includes('bar') ||
    joined.includes('bistro') ||
    joined.includes('food') ||
    joined.includes('ice_cream') ||
    joined.includes('pizzeria')
  ) {
    return 'food';
  }
  return 'attraction';
}

interface MapInfoWindowsProps {
  selectedSegment: RouteVisualSegment | null;
  selectedSegmentPosition?: { lat: number; lng: number } | null;
  isRetryingSegment?: boolean;
  onRetrySegment?: (seg: RouteVisualSegment) => void;
  onCloseSegment: () => void;
  selectedAnchorPin: GroupedAnchorPin | null;
  onCloseAnchorPin: () => void;
  selectedPlace: SavedPlace | null;
  onClosePlace: () => void;
  itineraryStopDict: Record<string, ItineraryStopMeta>;
  allDaysItineraryDict: Record<string, ItineraryStopMeta>;
  itineraries?: DayItinerary[];
  activeDayFilter?: number | 'all';
  lockedDayDates?: string[];
  lists: MapListSource[];
  members: GroupMember[];
  onChangePlaceRole: (placeId: string, newRole: PlaceRole) => void;
  onVote: (placeId: string, memberId: string, vote: 'yes' | 'no' | 'neutral') => void;
  onJumpToItineraryStop: (dayNumber: number, placeId: string) => void;
  fixedStops?: FixedStopBooking[];
  onOpenFixedStopModal?: (place: SavedPlace) => void;
  onAddOrMovePlaceToDay?: (place: SavedPlace, targetDayNumber: number) => boolean;
  globalBaseLocation?: AnchorLocation | null;
  onSetPlaceAsGlobalBase?: (place: SavedPlace) => void;
  inlineMustSeeState: InlineMustSeeState | null;
  onConfirmInlineMustSeeOptimize: (placeId: string) => void;
  onDismissInlineMustSee: () => void;
  draftNewPlace: DraftNewMapPlace | null;
  onCloseDraftNewPlace: () => void;
  onConfirmAddDraftPlace: (payload: {
    title: string;
    listId: string;
    role: PlaceRole;
    addToDayNumber?: number;
  }) => void;
  onOpenExistingPlace: (placeId: string) => void;
}

export const MapInfoWindows: React.FC<MapInfoWindowsProps> = ({
  selectedSegment,
  selectedSegmentPosition,
  isRetryingSegment = false,
  onRetrySegment,
  onCloseSegment,
  selectedAnchorPin,
  onCloseAnchorPin,
  selectedPlace,
  onClosePlace,
  itineraryStopDict,
  allDaysItineraryDict,
  itineraries = [],
  activeDayFilter = 'all',
  lockedDayDates = [],
  lists,
  members,
  onChangePlaceRole,
  onVote,
  onJumpToItineraryStop,
  fixedStops = [],
  onOpenFixedStopModal,
  onAddOrMovePlaceToDay,
  globalBaseLocation,
  onSetPlaceAsGlobalBase,
  inlineMustSeeState,
  onConfirmInlineMustSeeOptimize,
  onDismissInlineMustSee,
  draftNewPlace,
  onCloseDraftNewPlace,
  onConfirmAddDraftPlace,
  onOpenExistingPlace,
}) => {
  const { lang, tx } = useLanguage();

  const defaultListId =
    lists.find((l) => l.enabled)?.id || lists[0]?.id || 'list-manual-map';

  const [draftTitle, setDraftTitle] = useState<string>('');
  const [draftListId, setDraftListId] = useState<string>(defaultListId);
  const [draftRole, setDraftRole] = useState<PlaceRole>('attraction');
  const [showDraftLockNotice, setShowDraftLockNotice] = useState<boolean>(false);
  const [selectedTargetDayNum, setSelectedTargetDayNum] = useState<number>(
    typeof activeDayFilter === 'number' ? activeDayFilter : itineraries[0]?.dayNumber ?? 1
  );
  const [pendingMoveConfirm, setPendingMoveConfirm] = useState<{
    placeId: string;
    fromDayNumber: number;
    toDayNumber: number;
  } | null>(null);

  useEffect(() => {
    if (typeof activeDayFilter === 'number') {
      setSelectedTargetDayNum(activeDayFilter);
    } else if (
      itineraries.length > 0 &&
      !itineraries.some((d) => d.dayNumber === selectedTargetDayNum)
    ) {
      setSelectedTargetDayNum(itineraries[0].dayNumber);
    }
  }, [activeDayFilter, itineraries, selectedTargetDayNum]);

  useEffect(() => {
    setPendingMoveConfirm(null);
  }, [selectedPlace?.id, selectedTargetDayNum, activeDayFilter]);

  useEffect(() => {
    setShowDraftLockNotice(false);
    if (!draftNewPlace) return;
    setDraftTitle(draftNewPlace.title || '');
    setDraftRole(
      inferRoleFromGoogleTypes(
        draftNewPlace.primaryPlaceType,
        draftNewPlace.googlePlaceTypes
      )
    );
    if (!lists.some((l) => l.id === draftListId)) {
      setDraftListId(defaultListId);
    }
  }, [
    draftNewPlace?.lat,
    draftNewPlace?.lng,
    draftNewPlace?.googlePlaceId,
    draftNewPlace?.title,
    draftNewPlace?.primaryPlaceType,
    draftNewPlace?.isLoading,
    defaultListId,
    lists,
  ]);

  const activePlaceItineraryMeta = selectedPlace
    ? itineraryStopDict[selectedPlace.id] || allDaysItineraryDict[selectedPlace.id] || null
    : null;

  return (
    <>
      {/* Interactive Segment Detail InfoWindow (opens at exact clicked point along route polyline or badge) */}
      {selectedSegment && (
        <InfoWindow
          position={selectedSegmentPosition || selectedSegment.midpoint}
          onCloseClick={onCloseSegment}
          pixelOffset={[0, -10]}
        >
          <div className="w-72 p-1 text-slate-900 font-sans text-xs">
            {(() => {
              const isTransitSeg =
                selectedSegment.visualMode === 'metro' ||
                selectedSegment.visualMode === 'bus' ||
                selectedSegment.visualMode === 'tram' ||
                selectedSegment.visualMode === 'train';
              const vehicleLabels = isTransitSeg
                ? resolveTransitVehicleLabels({
                    vehicleType: selectedSegment.vehicleType,
                    vehicleName: selectedSegment.vehicleName,
                    lineName: selectedSegment.lineName,
                    lineShortName: selectedSegment.lineShortName,
                    visualMode: selectedSegment.visualMode,
                    lang,
                  })
                : null;
              const modeLabel =
                vehicleLabels?.displayLabel ||
                getVisualModeLabel(selectedSegment.visualMode, lang) ||
                getRouteModeBadgeMeta(selectedSegment.visualMode, lang).label;
              const lineCode = isTransitSeg
                ? resolveCompactLineCode(
                    selectedSegment.lineShortName,
                    selectedSegment.lineName,
                    modeLabel,
                    selectedSegment.tripShortText
                  )
                : undefined;
              const showLineLabel = Boolean(
                lineCode && lineCode.trim().toUpperCase() !== modeLabel.trim().toUpperCase()
              );
              const hasTransitStops = Boolean(
                selectedSegment.departureStop || selectedSegment.arrivalStop
              );
              // Suppress redundant lineName subtitle when it merely repeats mode + lineCode (e.g. "Métro 4", "Ligne 4", "RER C")
              const normalizedLineName = (selectedSegment.lineName || '').trim();
              const isRedundantLineName =
                !normalizedLineName ||
                normalizedLineName.toUpperCase() === modeLabel.toUpperCase() ||
                normalizedLineName.toUpperCase() === (lineCode || '').toUpperCase() ||
                (Boolean(lineCode) &&
                  normalizedLineName.length <= (lineCode!.length + 10) &&
                  normalizedLineName.toUpperCase().includes(lineCode!.toUpperCase()));

              return (
                <>
                  <div className="flex items-center gap-2 font-bold mb-1.5 flex-wrap">
                    <TransitModeBadge
                      visualMode={selectedSegment.visualMode}
                      lineCode={lineCode}
                      badgeLineColor={selectedSegment.badgeLineColor}
                      badgeTextColor={selectedSegment.badgeTextColor}
                      size="sm"
                    />
                    <span className="text-slate-900">
                      {modeLabel}
                      {showLineLabel ? ` · ${tx('Linea', 'Line')} ${lineCode}` : ''}
                    </span>
                  </div>

                  {!isRedundantLineName && (
                    <p className="text-[11px] text-slate-500 mb-1.5 leading-snug">
                      {normalizedLineName}
                    </p>
                  )}

                  {/* Boarding -> Alighting stops WITH integrated times for public transit */}
                  {isTransitSeg && hasTransitStops ? (
                    <div className="text-[11px] text-slate-700 mb-1.5 bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5 space-y-1">
                      <div className="flex items-baseline gap-1.5 flex-wrap">
                        <span className="text-slate-500">{tx('Salita', 'Board')}</span>
                        {selectedSegment.departureTime && (
                          <span className="font-mono font-bold text-blue-700 tabular-nums">
                            {selectedSegment.departureTime}
                          </span>
                        )}
                        <strong className="font-semibold text-slate-900">
                          {selectedSegment.departureStop || tx('Fermata partenza', 'Departure stop')}
                        </strong>
                      </div>
                      <div className="flex items-baseline gap-1.5 flex-wrap">
                        <span className="text-slate-500">{tx('Discesa', 'Alight')}</span>
                        {selectedSegment.arrivalTime && (
                          <span className="font-mono font-bold text-blue-700 tabular-nums">
                            {selectedSegment.arrivalTime}
                          </span>
                        )}
                        <strong className="font-semibold text-slate-900">
                          {selectedSegment.arrivalStop || tx('Fermata arrivo', 'Arrival stop')}
                        </strong>
                        {selectedSegment.stopCount ? (
                          <span className="text-slate-500">
                            {tx(
                              `(${selectedSegment.stopCount} fermate)`,
                              `(${selectedSegment.stopCount} stops)`
                            )}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  ) : (
                    selectedSegment.departureTime &&
                    selectedSegment.arrivalTime && (
                      <div className="flex items-center gap-1.5 mb-1.5 px-2 py-1 rounded-md bg-blue-50/80 border border-blue-200/80 text-blue-950 font-mono text-[11px] font-bold tabular-nums">
                        <Clock className="w-3 h-3 text-blue-600 shrink-0" />
                        <span>
                          {tx('Partenza', 'Depart')} {selectedSegment.departureTime}
                        </span>
                        <ArrowRight className="w-3 h-3 text-blue-400 shrink-0" />
                        <span>
                          {tx('Arrivo', 'Arrive')} {selectedSegment.arrivalTime}
                        </span>
                      </div>
                    )
                  )}

                  {selectedSegment.isFallback && (
                    <div className="mb-1.5 px-2 py-1.5 rounded-md bg-amber-50 border border-amber-200 flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-amber-900">
                        {getFallbackReasonLabel(selectedSegment.fallbackReason, lang)}
                      </span>
                      {onRetrySegment && (
                        <button
                          type="button"
                          disabled={isRetryingSegment}
                          onClick={() => onRetrySegment(selectedSegment)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white hover:bg-blue-50 text-blue-700 border border-amber-300 hover:border-blue-300 font-bold cursor-pointer disabled:opacity-60 transition-colors shrink-0"
                        >
                          {isRetryingSegment ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <RefreshCw className="w-3 h-3" />
                          )}
                          <span>
                            {isRetryingSegment
                              ? tx('Riprovo...', 'Retrying...')
                              : tx('Riprova', 'Retry')}
                          </span>
                        </button>
                      )}
                    </div>
                  )}

                  <p className="text-[11px] text-slate-600 font-medium leading-snug">
                    {selectedSegment.fromTitle} → {selectedSegment.toTitle}
                  </p>

                  <div className="mt-1.5 pt-1.5 border-t border-slate-100 flex items-center gap-2 font-mono text-[11px] text-slate-700 tabular-nums flex-wrap">
                    <span className="font-bold text-slate-900">
                      {selectedSegment.durationMinutes} min
                    </span>
                    <span className="text-slate-300">·</span>
                    <span>
                      {selectedSegment.distanceMeters >= 1000
                        ? `${(selectedSegment.distanceMeters / 1000).toFixed(1)} km`
                        : `${selectedSegment.distanceMeters} m`}
                    </span>
                    <span className="text-slate-300">·</span>
                    <span className="font-sans font-semibold text-slate-500">
                      {tx(`G${selectedSegment.dayNumber}`, `D${selectedSegment.dayNumber}`)}
                    </span>
                    {selectedSegment.routeSource === 'transitous' && (
                      <a
                        href="https://transitous.org/sources/"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="ml-auto font-sans text-[10px] text-slate-400 hover:text-blue-700 underline decoration-slate-300 underline-offset-2 transition-colors"
                        title={tx(
                          'Orari e linee open-data forniti da Transitous (GTFS / OpenStreetMap)',
                          'Open-data transit schedules provided by Transitous (GTFS / OpenStreetMap)'
                        )}
                      >
                        Transitous · OSM
                      </a>
                    )}
                  </div>
                </>
              );
            })()}
          </div>
        </InfoWindow>
      )}

      {/* Dedicated Anchor Pin InfoWindow */}
      {selectedAnchorPin && (
        <InfoWindow
          position={{ lat: selectedAnchorPin.lat, lng: selectedAnchorPin.lng }}
          onCloseClick={onCloseAnchorPin}
          pixelOffset={[0, -18]}
        >
          <div className="w-68 p-1 text-slate-900 font-sans text-xs">
            <div className="flex items-center gap-1.5 font-bold text-slate-900">
              <Home className="w-3.5 h-3.5 text-slate-700 shrink-0" />
              <span className="truncate">{selectedAnchorPin.title}</span>
            </div>
            {selectedAnchorPin.address && (
              <p className="text-[11px] text-slate-500 mt-1 leading-snug">
                {selectedAnchorPin.address}
              </p>
            )}
            {selectedAnchorPin.matchedSavedPlace && (
              <div className="mt-1.5 flex items-center gap-1 flex-wrap">
                {(selectedAnchorPin.matchedSavedPlace.listNames || []).map((ln) => (
                  <span
                    key={ln}
                    className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-semibold"
                  >
                    {ln}
                  </span>
                ))}
                <span className="px-1.5 py-0.5 rounded bg-cyan-50 text-cyan-800 border border-cyan-200 text-[10px] font-semibold">
                  {localizeRoleLabel(selectedAnchorPin.matchedSavedPlace.role, lang)}
                </span>
              </div>
            )}
            <div className="mt-2 space-y-1 border-t border-slate-100 pt-2">
              {selectedAnchorPin.roles.map((r, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-2 text-[11px] text-slate-700"
                >
                  <span className="font-semibold">
                    {tx(`G${r.dayNumber}`, `D${r.dayNumber}`)} ·{' '}
                    {lang === 'en' ? localizeAnchorKind(r.kind, lang) : getAnchorKindLabel(r.kind)}
                  </span>
                  <span className="font-mono font-bold text-slate-900 tabular-nums">
                    {r.kind === 'midday_break'
                      ? `${r.arrivalTime}–${r.departureTime}`
                      : r.arrivalTime}
                  </span>
                </div>
              ))}
            </div>
            {(selectedAnchorPin.matchedSavedPlace || selectedAnchorPin.googleMapsUrl) && (
              <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                {selectedAnchorPin.matchedSavedPlace ? (
                  <button
                    type="button"
                    onClick={() => onOpenExistingPlace(selectedAnchorPin.matchedSavedPlace!.id)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 hover:text-slate-950 cursor-pointer"
                  >
                    <span>{tx('Scheda luogo', 'Place details')}</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                ) : (
                  <span />
                )}
                {selectedAnchorPin.googleMapsUrl && (
                  <a
                    href={selectedAnchorPin.googleMapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-800"
                  >
                    <span>{tx('Apri Maps', 'Open Maps')}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            )}
          </div>
        </InfoWindow>
      )}

      {/* Draft New Saved Place InfoWindow (from clicking a Google Maps POI or Add-Place mode) */}
      {draftNewPlace && (
        <InfoWindow
          position={{ lat: draftNewPlace.lat, lng: draftNewPlace.lng }}
          onCloseClick={onCloseDraftNewPlace}
          pixelOffset={[0, -14]}
        >
          <div className="w-72 p-1 text-slate-900 font-sans text-xs">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-800 mb-1.5">
              <MapPinPlus className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>{tx('Aggiungi ai tuoi Saved Places', 'Add to your Saved Places')}</span>
              {draftNewPlace.isLoading && (
                <Loader2 className="w-3 h-3 animate-spin text-emerald-600 ml-auto shrink-0" />
              )}
            </div>

            {draftNewPlace.existingPlaceId ? (
              <div className="space-y-2">
                <p className="text-xs font-bold text-slate-900 leading-snug">
                  {draftNewPlace.title}
                </p>
                {draftNewPlace.address && (
                  <p className="text-[11px] text-slate-500 leading-snug">
                    {draftNewPlace.address}
                  </p>
                )}
                <div className="rounded-lg bg-blue-50 border border-blue-200 px-2.5 py-2 text-[11px] text-blue-900 font-medium">
                  {tx(
                    'Questo luogo è già presente nei tuoi luoghi salvati.',
                    'This place is already in your Saved Places.'
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onOpenExistingPlace(draftNewPlace.existingPlaceId!)}
                  className="w-full py-1.5 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <span>{tx('Apri scheda luogo', 'Open place details')}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                    {tx('Nome luogo', 'Place name')}
                  </label>
                  <input
                    type="text"
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    placeholder={tx('Es. Café de Flore', 'e.g. Café de Flore')}
                    className="w-full px-2 py-1.5 rounded-md border border-slate-300 text-xs font-semibold text-slate-900 focus:outline-none focus:border-emerald-500"
                  />
                </div>

                {draftNewPlace.address && (
                  <p className="text-[11px] text-slate-500 leading-snug flex items-center justify-between gap-2">
                    <span className="truncate">{draftNewPlace.address}</span>
                    {draftNewPlace.rating && (
                      <span className="font-mono font-bold text-amber-600 shrink-0 tabular-nums">
                        {draftNewPlace.rating.toFixed(1)}★
                      </span>
                    )}
                  </p>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                      {tx('Categoria / Lista', 'Category / List')}
                    </label>
                    <select
                      value={draftListId}
                      onChange={(e) => setDraftListId(e.target.value)}
                      className="w-full px-1.5 py-1 rounded-md border border-slate-200 bg-white text-[11px] font-semibold text-slate-800"
                    >
                      {lists.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.label}
                        </option>
                      ))}
                      {lists.length === 0 && (
                        <option value="list-manual-map">
                          {tx('Salvati da Mappa', 'Saved from Map')}
                        </option>
                      )}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">
                      {tx('Ruolo', 'Role')}
                    </label>
                    <select
                      value={draftRole}
                      onChange={(e) => setDraftRole(e.target.value as PlaceRole)}
                      className="w-full px-1.5 py-1 rounded-md border border-slate-200 bg-white text-[11px] font-semibold text-slate-800"
                    >
                      <option value="attraction">{localizeRoleLabel('attraction', lang)}</option>
                      <option value="food">{localizeRoleLabel('food', lang)}</option>
                      <option value="lodging">{localizeRoleLabel('lodging', lang)}</option>
                      <option value="logistics">{localizeRoleLabel('logistics', lang)}</option>
                      <option value="utility">{localizeRoleLabel('utility', lang)}</option>
                    </select>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={draftNewPlace.isLoading && !draftTitle.trim()}
                    onClick={() => {
                      setShowDraftLockNotice(false);
                      onConfirmAddDraftPlace({
                        title:
                          draftTitle.trim() ||
                          draftNewPlace.title ||
                          tx('Luogo salvato su mappa', 'Place saved on map'),
                        listId: draftListId,
                        role: draftRole,
                      });
                    }}
                    className="flex-1 py-1.5 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                  >
                    <Check className="w-3.5 h-3.5 shrink-0" />
                    <span>{tx('Salva nei miei luoghi', 'Save to my places')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowDraftLockNotice(true)}
                    className="py-1.5 px-2.5 rounded-lg bg-white hover:bg-indigo-50 text-slate-800 hover:text-indigo-900 border border-slate-300 hover:border-indigo-400 font-semibold flex items-center justify-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0"
                    title={tx(
                      'Per fissare questo luogo salvalo prima in una lista',
                      'Save this place to a list first to lock it'
                    )}
                  >
                    <Lock className="w-3 h-3 shrink-0 text-indigo-600" />
                    <span>{tx('Fissa', 'Lock')}</span>
                  </button>
                </div>

                {/* Save & immediately add to itinerary day (auto-saves into selected list + optimizes day) */}
                {itineraries.length > 0 && onAddOrMovePlaceToDay && (() => {
                  const targetDayObj =
                    (typeof activeDayFilter === 'number'
                      ? itineraries.find((d) => d.dayNumber === activeDayFilter)
                      : itineraries.find((d) => d.dayNumber === selectedTargetDayNum)) ||
                    itineraries[0];
                  if (!targetDayObj) return null;
                  const targetLocked = isDayDateLocked(lockedDayDates, targetDayObj.dateIso);
                  return (
                    <div className="space-y-1">
                      <div className="flex items-center gap-1.5">
                        {activeDayFilter === 'all' && itineraries.length > 1 && (
                          <select
                            value={targetDayObj.dayNumber}
                            onChange={(e) => setSelectedTargetDayNum(Number(e.target.value))}
                            aria-label={tx('Giorno destinazione', 'Target day')}
                            className="px-1.5 py-1.5 rounded-lg border border-blue-200 bg-white text-[11px] font-bold text-slate-800 shrink-0"
                          >
                            {itineraries.map((d) => {
                              const locked = isDayDateLocked(lockedDayDates, d.dateIso);
                              return (
                                <option key={d.dayNumber} value={d.dayNumber}>
                                  {tx(`G${d.dayNumber}`, `D${d.dayNumber}`)}
                                  {locked ? ' 🔒' : ''}
                                </option>
                              );
                            })}
                          </select>
                        )}
                        <button
                          type="button"
                          disabled={targetLocked || (draftNewPlace.isLoading && !draftTitle.trim())}
                          onClick={() => {
                            setShowDraftLockNotice(false);
                            onConfirmAddDraftPlace({
                              title:
                                draftTitle.trim() ||
                                draftNewPlace.title ||
                                tx('Luogo salvato su mappa', 'Place saved on map'),
                              listId: draftListId,
                              role: draftRole,
                              addToDayNumber: targetDayObj.dayNumber,
                            });
                          }}
                          className="flex-1 py-1.5 px-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                          title={
                            targetLocked
                              ? tx(
                                  `Giorno ${targetDayObj.dayNumber} bloccato in Itinerario`,
                                  `Day ${targetDayObj.dayNumber} is locked in Itinerary`
                                )
                              : tx(
                                  `Salva nella lista scelta e inserisci nel Giorno ${targetDayObj.dayNumber} ottimizzando il percorso`,
                                  `Save to the selected list and add to Day ${targetDayObj.dayNumber} with route optimization`
                                )
                          }
                        >
                          <CalendarPlus className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {tx(
                              `Salva e aggiungi al G${targetDayObj.dayNumber}`,
                              `Save & add to D${targetDayObj.dayNumber}`
                            )}
                          </span>
                        </button>
                      </div>
                      {targetLocked && (
                        <p className="text-[10px] text-amber-800 font-semibold">
                          {tx(
                            `G${targetDayObj.dayNumber} bloccato: sbloccalo in Itinerario per aggiungere tappe.`,
                            `D${targetDayObj.dayNumber} is locked: unlock it in Itinerary to add stops.`
                          )}
                        </p>
                      )}
                    </div>
                  );
                })()}

                {showDraftLockNotice && (
                  <div
                    role="alert"
                    className="rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-2 text-[11px] text-amber-950 flex items-start gap-1.5 leading-snug"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      {tx(
                        'Per fissare giorno e ora devi prima salvare questo luogo in una delle tue liste salvate, poi potrai procedere.',
                        'To lock a day and time, save this place to one of your saved lists first, then proceed.'
                      )}
                    </span>
                  </div>
                )}

                <div className="pt-1.5 border-t border-slate-100 flex flex-col gap-1">
                  <a
                    href={
                      draftNewPlace.googleMapsUrl ||
                      `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                        draftTitle.trim()
                          ? `${draftTitle.trim()} ${draftNewPlace.address || ''}`.trim()
                          : `${draftNewPlace.lat},${draftNewPlace.lng}`
                      )}`
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-800"
                  >
                    <span>
                      {tx(
                        'Apri su Google Maps per salvare anche lì',
                        'Open on Google Maps to save there too'
                      )}
                    </span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                </div>
              </div>
            )}
          </div>
        </InfoWindow>
      )}

      {/* Rich Place InfoWindow */}
      {selectedPlace && (
        <InfoWindow
          position={{ lat: selectedPlace.lat, lng: selectedPlace.lng }}
          onCloseClick={onClosePlace}
          pixelOffset={[0, -22]}
        >
          <div className="w-76 p-1 text-slate-900 font-sans">
            {activePlaceItineraryMeta && (
              <div className="mb-2 flex items-center justify-between gap-2 flex-wrap bg-slate-50 border border-slate-200 rounded-lg px-2 py-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{
                      backgroundColor: activePlaceItineraryMeta.isHypothesis
                        ? '#d97706'
                        : activePlaceItineraryMeta.color,
                    }}
                  />
                  <span>
                    {tx(
                      `G${activePlaceItineraryMeta.dayNumber}`,
                      `D${activePlaceItineraryMeta.dayNumber}`
                    )}
                  </span>
                  <span className="text-slate-300">·</span>
                  <span>
                    {activePlaceItineraryMeta.isHypothesis
                      ? tx('Ipotesi', 'Option')
                      : tx(
                          `#${activePlaceItineraryMeta.stopIndex}`,
                          `#${activePlaceItineraryMeta.stopIndex}`
                        )}
                  </span>
                  <span className="text-slate-300">·</span>
                  <span className="font-mono tabular-nums text-slate-600">
                    {activePlaceItineraryMeta.arrivalTime}–
                    {activePlaceItineraryMeta.departureTime}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onJumpToItineraryStop(
                      activePlaceItineraryMeta.dayNumber,
                      selectedPlace.id
                    )
                  }
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold cursor-pointer transition-colors shrink-0"
                >
                  <span>{tx('In Itinerario', 'In Itinerary')}</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>
            )}

            <div className="flex items-start justify-between gap-2">
              <h4 className="text-sm font-bold leading-snug">{selectedPlace.title}</h4>
              {selectedPlace.rating && (
                <span className="font-mono text-xs font-bold text-amber-600 shrink-0 tabular-nums">
                  {selectedPlace.rating.toFixed(1)}★
                </span>
              )}
            </div>

            {selectedPlace.address && (
              <p className="text-[11px] text-slate-500 mt-1 leading-snug">
                {selectedPlace.address}
              </p>
            )}

            <div className="mt-2 flex flex-wrap gap-1">
              {(selectedPlace.listNames || []).map((ln) => (
                <span
                  key={ln}
                  className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200"
                >
                  {ln}
                </span>
              ))}
              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                {lang === 'en'
                  ? localizeCategoryLabel(selectedPlace.category, lang)
                  : selectedPlace.category}
              </span>
            </div>

            {selectedPlace.note && (
              <p className="mt-2 text-[11px] text-slate-700 bg-amber-50/70 border border-amber-200/80 rounded p-1.5">
                {tx('Nota:', 'Note:')} {selectedPlace.note}
              </p>
            )}

            {selectedPlace.openingHoursText && selectedPlace.openingHoursText.length > 0 && (
              <div className="mt-2 text-[10px] text-slate-600 bg-slate-50 rounded p-1.5 border border-slate-200">
                <div className="font-semibold text-slate-800 flex items-center gap-1 mb-0.5">
                  <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                  <span>{tx('Orari verificati', 'Verified hours')}</span>
                </div>
                <p className="line-clamp-2">
                  {selectedPlace.openingHoursText.slice(0, 2).join(' · ')}
                </p>
              </div>
            )}

            {/* Role quick-override */}
            <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
              <label className="text-[10px] font-semibold text-slate-500 uppercase">
                {tx('Ruolo:', 'Role:')}
              </label>
              <select
                value={selectedPlace.role}
                onChange={(e) => onChangePlaceRole(selectedPlace.id, e.target.value as PlaceRole)}
                className="text-[11px] font-semibold border border-slate-200 rounded px-1.5 py-0.5 bg-white"
              >
                <option value="attraction">{localizeRoleLabel('attraction', lang)}</option>
                <option value="food">{localizeRoleLabel('food', lang)}</option>
                <option value="lodging">{localizeRoleLabel('lodging', lang)}</option>
                <option value="logistics">{localizeRoleLabel('logistics', lang)}</option>
                <option value="utility">{localizeRoleLabel('utility', lang)}</option>
              </select>
            </div>

            {/* Group vote shortcut synchronized with Itinerary & Saved Places */}
            {members[0] &&
              (() => {
                const currentVoteStatus = getPlaceVoteStatus(selectedPlace, members);
                const isMustSee = currentVoteStatus === 'must_see';
                const isSkip = currentVoteStatus === 'skip';
                return (
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold text-slate-500">
                      {tx('Priorità:', 'Priority:')}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          onVote(selectedPlace.id, members[0].id, isMustSee ? 'neutral' : 'yes')
                        }
                        className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded border cursor-pointer transition-colors ${
                          isMustSee
                            ? 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-300 hover:text-emerald-700'
                        }`}
                      >
                        <Star className={`w-3 h-3 ${isMustSee ? 'fill-current' : ''}`} />
                        <span>Must-see</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onVote(selectedPlace.id, members[0].id, isSkip ? 'neutral' : 'no')
                        }
                        className={`px-2 py-0.5 text-[11px] font-semibold rounded border cursor-pointer transition-colors ${
                          isSkip
                            ? 'bg-rose-600 text-white border-rose-600 hover:bg-rose-700'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-rose-300 hover:text-rose-700'
                        }`}
                      >
                        {tx('Salta', 'Skip')}
                      </button>
                    </div>
                  </div>
                );
              })()}

            {/* Fixed / Booked stop lock action */}
            {onOpenFixedStopModal && !selectedPlace.needsGeocoding && (() => {
              const existingFixed = findFixedStopByPlaceId(fixedStops, selectedPlace.id);
              const fixedEnd = existingFixed ? getFixedStopEndTime(existingFixed) : null;
              return (
                <div className="mt-2 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold text-slate-500">
                      {tx('Orario fisso:', 'Fixed slot:')}
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenFixedStopModal(selectedPlace)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded-md border cursor-pointer transition-colors ${
                        existingFixed
                          ? 'bg-indigo-600 text-white border-indigo-600 hover:bg-indigo-700'
                          : 'bg-white text-slate-800 border-slate-300 hover:border-indigo-400 hover:bg-indigo-50/70 hover:text-indigo-900'
                      }`}
                    >
                      <Lock className="w-3 h-3 shrink-0" />
                      <span>
                        {existingFixed ? tx('Fissata', 'Locked') : tx('Fissa', 'Lock')}
                      </span>
                    </button>
                  </div>
                  {existingFixed && fixedEnd && (
                    <div className="rounded-md bg-indigo-50/80 border border-indigo-200 px-2 py-1 text-[10px] text-indigo-950 font-mono tabular-nums">
                      <span>
                        {existingFixed.dateIso} · {existingFixed.startTime}–{fixedEnd} ({existingFixed.durationMinutes}m)
                      </span>
                      {existingFixed.bookingNote && (
                        <div className="font-sans text-indigo-800 truncate mt-0.5">
                          {existingFixed.bookingNote}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Quick Add to displayed day (or Move from another day with confirmation) */}
            {itineraries.length > 0 &&
              onAddOrMovePlaceToDay &&
              !selectedPlace.needsGeocoding &&
              (() => {
                const targetDayObj =
                  (typeof activeDayFilter === 'number'
                    ? itineraries.find((d) => d.dayNumber === activeDayFilter)
                    : itineraries.find((d) => d.dayNumber === selectedTargetDayNum)) ||
                  itineraries[0];
                if (!targetDayObj) return null;

                const currentScheduledMeta = allDaysItineraryDict[selectedPlace.id];
                const currentScheduledDay = currentScheduledMeta?.dayNumber ?? null;
                if (currentScheduledDay === targetDayObj.dayNumber) return null;

                const sourceDayObj =
                  currentScheduledDay !== null
                    ? itineraries.find((d) => d.dayNumber === currentScheduledDay) || null
                    : null;
                const targetLocked = isDayDateLocked(lockedDayDates, targetDayObj.dateIso);
                const sourceLocked = sourceDayObj
                  ? isDayDateLocked(lockedDayDates, sourceDayObj.dateIso)
                  : false;
                const existingFixed = findFixedStopByPlaceId(fixedStops, selectedPlace.id);
                const isMovingAcrossDays = currentScheduledDay !== null;
                const blockedByFixed = Boolean(isMovingAcrossDays && existingFixed);
                const blockedByLock = targetLocked || sourceLocked;
                const isConfirmOpen =
                  pendingMoveConfirm &&
                  pendingMoveConfirm.placeId === selectedPlace.id &&
                  pendingMoveConfirm.toDayNumber === targetDayObj.dayNumber;

                return (
                  <div className="mt-2 pt-2 border-t border-slate-100 space-y-1.5">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-[10px] font-semibold text-slate-500">
                        {tx('Itinerario:', 'Itinerary:')}
                      </span>
                      <div className="flex items-center gap-1">
                        {activeDayFilter === 'all' && itineraries.length > 1 && (
                          <select
                            value={targetDayObj.dayNumber}
                            onChange={(e) => setSelectedTargetDayNum(Number(e.target.value))}
                            aria-label={tx('Giorno destinazione', 'Target day')}
                            className="px-1.5 py-1 rounded-md border border-slate-300 bg-white text-[11px] font-bold text-slate-800"
                          >
                            {itineraries.map((d) => {
                              const locked = isDayDateLocked(lockedDayDates, d.dateIso);
                              return (
                                <option key={d.dayNumber} value={d.dayNumber}>
                                  {tx(`G${d.dayNumber}`, `D${d.dayNumber}`)}
                                  {locked ? ' 🔒' : ''}
                                </option>
                              );
                            })}
                          </select>
                        )}
                        <button
                          type="button"
                          disabled={blockedByFixed || blockedByLock}
                          onClick={() => {
                            if (isMovingAcrossDays && currentScheduledDay !== null) {
                              setPendingMoveConfirm({
                                placeId: selectedPlace.id,
                                fromDayNumber: currentScheduledDay,
                                toDayNumber: targetDayObj.dayNumber,
                              });
                            } else {
                              onAddOrMovePlaceToDay(selectedPlace, targetDayObj.dayNumber);
                            }
                          }}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-md border transition-colors ${
                            blockedByFixed || blockedByLock
                              ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                              : isMovingAcrossDays
                              ? 'bg-amber-600 text-white border-amber-600 hover:bg-amber-700 cursor-pointer'
                              : 'bg-blue-600 text-white border-blue-600 hover:bg-blue-700 cursor-pointer'
                          }`}
                        >
                          {isMovingAcrossDays ? (
                            <ArrowLeftRight className="w-3 h-3 shrink-0" />
                          ) : (
                            <CalendarPlus className="w-3 h-3 shrink-0" />
                          )}
                          <span>
                            {isMovingAcrossDays
                              ? tx(
                                  `Sposta in G${targetDayObj.dayNumber}`,
                                  `Move to D${targetDayObj.dayNumber}`
                                )
                              : tx(
                                  `Aggiungi al G${targetDayObj.dayNumber}`,
                                  `Add to D${targetDayObj.dayNumber}`
                                )}
                          </span>
                        </button>
                      </div>
                    </div>

                    {blockedByFixed && (
                      <p className="text-[10px] text-indigo-800 bg-indigo-50 border border-indigo-200 rounded px-2 py-1 leading-snug">
                        {tx(
                          `Tappa fissata nel G${currentScheduledDay}: usa il tasto Fissa sopra per cambiare giorno.`,
                          `Stop is locked on D${currentScheduledDay}: use Lock above to move it.`
                        )}
                      </p>
                    )}

                    {!blockedByFixed && blockedByLock && (
                      <p className="text-[10px] text-amber-900 bg-amber-50 border border-amber-200 rounded px-2 py-1 leading-snug">
                        {targetLocked && sourceLocked
                          ? tx(
                              `Sia G${currentScheduledDay} che G${targetDayObj.dayNumber} sono bloccati.`,
                              `Both D${currentScheduledDay} and D${targetDayObj.dayNumber} are locked.`
                            )
                          : targetLocked
                          ? tx(
                              `G${targetDayObj.dayNumber} è bloccato: sbloccalo in Itinerario per aggiungere tappe.`,
                              `D${targetDayObj.dayNumber} is locked: unlock it in Itinerary to add stops.`
                            )
                          : tx(
                              `G${currentScheduledDay} è bloccato: sbloccalo in Itinerario per spostare questa tappa.`,
                              `D${currentScheduledDay} is locked: unlock it in Itinerary to move this stop.`
                            )}
                      </p>
                    )}

                    {isConfirmOpen && pendingMoveConfirm && (
                      <div className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-[11px] text-amber-950 space-y-2">
                        <div className="flex items-start gap-1.5 leading-snug">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                          <span>
                            {tx(
                              `Questo luogo è già nel G${pendingMoveConfirm.fromDayNumber}. Vuoi spostarlo nel G${pendingMoveConfirm.toDayNumber} ottimizzando automaticamente entrambi i giorni?`,
                              `This place is already on D${pendingMoveConfirm.fromDayNumber}. Move it to D${pendingMoveConfirm.toDayNumber} and auto-optimize both days?`
                            )}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              onAddOrMovePlaceToDay(
                                selectedPlace,
                                pendingMoveConfirm.toDayNumber
                              );
                              setPendingMoveConfirm(null);
                            }}
                            className="flex-1 py-1 px-2 rounded-md bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer transition-colors"
                          >
                            {tx('Conferma e ottimizza', 'Confirm & optimize')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingMoveConfirm(null)}
                            className="py-1 px-2 rounded-md bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 font-semibold cursor-pointer transition-colors"
                          >
                            {tx('Annulla', 'Cancel')}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

            {/* Set as Global Stay Base shortcut (updates Itinerary global base & preserves per-day overrides) */}
            {onSetPlaceAsGlobalBase && !selectedPlace.needsGeocoding && (() => {
              const isCurrentBase = isPlaceMatchingAnchor(selectedPlace, globalBaseLocation);
              return (
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold text-slate-500">
                    {tx('Soggiorno:', 'Stay base:')}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onClosePlace();
                      onSetPlaceAsGlobalBase(selectedPlace);
                    }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded-md border cursor-pointer transition-colors ${
                      isCurrentBase
                        ? 'bg-slate-900 text-white border-slate-900 hover:bg-slate-800'
                        : 'bg-white text-slate-800 border-slate-300 hover:border-cyan-500 hover:bg-cyan-50/70 hover:text-cyan-900'
                    }`}
                    title={
                      isCurrentBase
                        ? tx(
                            'È già la Base globale del soggiorno — clicca per aprire Itinerario',
                            'Already the global Stay Base — click to open Itinerary'
                          )
                        : tx(
                            'Imposta come Base del soggiorno globale in Itinerario (mantiene le eccezioni dei singoli giorni)',
                            'Set as global Stay Base in Itinerary (keeps per-day overrides)'
                          )
                    }
                  >
                    <Home className="w-3 h-3 shrink-0" />
                    <span>
                      {isCurrentBase
                        ? tx('Base globale attiva', 'Active global base')
                        : tx('Imposta come Base', 'Set as Stay Base')}
                    </span>
                  </button>
                </div>
              );
            })()}

            {/* Inline 2-step Must-see Optimize & Jump-to-Itinerary Panel (same popup, zero clutter) */}
            {inlineMustSeeState && inlineMustSeeState.placeId === selectedPlace.id && (
              <div className="mt-2.5 rounded-lg border border-emerald-200 bg-emerald-50/90 p-2 text-[11px] text-emerald-950 space-y-2">
                {inlineMustSeeState.step === 'ask_optimize' ? (
                  <>
                    <div className="flex items-start gap-1.5 font-semibold leading-snug">
                      <Sparkles className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      <span>
                        {tx(
                          "Segnato come Must-see. Vuoi ottimizzare l'itinerario subito?",
                          'Marked as Must-see. Do you want to optimize the itinerary now?'
                        )}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onConfirmInlineMustSeeOptimize(selectedPlace.id)}
                        className="flex-1 py-1 px-2 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer transition-colors"
                      >
                        {tx('Ottimizza subito', 'Optimize now')}
                      </button>
                      <button
                        type="button"
                        onClick={onDismissInlineMustSee}
                        className="py-1 px-2 rounded-md bg-white hover:bg-emerald-100/60 text-emerald-900 border border-emerald-200 font-semibold cursor-pointer transition-colors"
                      >
                        {tx('Più tardi', 'Later')}
                      </button>
                    </div>
                  </>
                ) : inlineMustSeeState.placed ? (
                  <>
                    <div className="flex items-start gap-1.5 leading-snug">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold text-emerald-950">
                          {tx(
                            `Inserito nel Giorno ${inlineMustSeeState.placed.dayNumber} · Tappa #${inlineMustSeeState.placed.displaySightNumber}`,
                            `Placed in Day ${inlineMustSeeState.placed.dayNumber} · Stop #${inlineMustSeeState.placed.displaySightNumber}`
                          )}{' '}
                          <span className="font-mono tabular-nums font-semibold">
                            ({inlineMustSeeState.placed.arrivalTime}–
                            {inlineMustSeeState.placed.departureTime})
                          </span>
                        </p>
                        <p className="text-[10px] text-emerald-800 mt-0.5">
                          {tx(
                            "Vuoi vederlo subito nella pagina Itinerario?",
                            'Jump directly to this stop in the Itinerary?'
                          )}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const targetDay = inlineMustSeeState.placed!.dayNumber;
                          onDismissInlineMustSee();
                          onJumpToItineraryStop(targetDay, selectedPlace.id);
                        }}
                        className="flex-1 py-1 px-2 rounded-md bg-blue-600 hover:bg-blue-700 text-white font-bold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                      >
                        <span>{tx('Vai alla tappa', 'Go to stop')}</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={onDismissInlineMustSee}
                        className="py-1 px-2 rounded-md bg-white hover:bg-emerald-100/60 text-emerald-900 border border-emerald-200 font-semibold cursor-pointer transition-colors"
                      >
                        {tx('Resta qui', 'Stay here')}
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="space-y-1.5 text-amber-950">
                    <div className="flex items-start gap-1.5 leading-snug">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                      <span>
                        {tx(
                          "Itinerario ricalcolato, ma questo luogo non è stato inserito:",
                          'Itinerary recalculated, but this place could not be scheduled:'
                        )}{' '}
                        <strong>
                          {inlineMustSeeState.warningReason
                            ? localizeMustSeeWarningReason(inlineMustSeeState.warningReason, lang)
                            : tx(
                                'fuori area attiva o chiuso nelle date del viaggio.',
                                'outside active area or closed on trip dates.'
                              )}
                        </strong>
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={onDismissInlineMustSee}
                      className="py-1 px-2.5 rounded-md bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 font-semibold cursor-pointer"
                    >
                      {tx('Ho capito', 'Got it')}
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between gap-2 flex-wrap">
              {selectedPlace.websiteUrl && (
                <a
                  href={selectedPlace.websiteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-900"
                >
                  <Globe className="w-3 h-3" />
                  <span>{tx('Sito ufficiale', 'Official website')}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
              {selectedPlace.googleMapsUrl && (
                <a
                  href={selectedPlace.googleMapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-800 ml-auto"
                >
                  <span>{tx('Apri Maps', 'Open Maps')}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

