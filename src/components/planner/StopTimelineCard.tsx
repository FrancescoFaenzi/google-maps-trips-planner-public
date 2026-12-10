import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowRightLeft,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Flag,
  Footprints,
  Globe,
  Home,
  Layers,
  Loader2,
  MapPin,
  RefreshCw,
  Star,
  Sunrise,
  Ticket,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import {
  BookingStatusLevel,
  BookingVerification,
  DayItinerary,
  GroupMember,
  ItineraryStop,
  SavedPlace,
} from '../../types/trip';
import { AnchorSlotTarget } from '../DailyAnchorsPanel';
import { BookingVerificationProgress } from '../TripPlannerView';
import { LiveDayScheduleEntry } from '../../hooks/useLiveDayTransit';
import { formatDistance, formatDuration, getPlaceVoteStatus } from '../../utils/tripOptimizer';
import {
  getBookingTrafficLightMeta,
  resolveEffectiveBookingInfo,
  resolvePlacePrimaryLink,
} from '../../utils/bookingVerification';
import { getOpeningStatusBadge, getStopCategoryBadge, getTransitIcon } from './StopBadges';
import {
  localizeBookingLabel,
  localizeBookingReason,
  localizeDwellRationale,
  localizePrimaryLinkLabel,
  localizeTransitDetails,
  localizeTransitModeLabel,
  useLanguage,
} from '../../i18n/LanguageContext';

function isPublicTransitMode(mode?: string): boolean {
  return (
    mode === 'METRO' ||
    mode === 'TRAIN' ||
    mode === 'TRANSIT' ||
    mode === 'BUS' ||
    mode === 'TRAM'
  );
}

interface StopTimelineCardProps {
  activeDay: DayItinerary;
  itineraries: DayItinerary[];
  stop: ItineraryStop;
  stopIdx: number;
  displaySightNumber: number;
  canMoveUp: boolean;
  canMoveDown: boolean;
  liveEntry?: LiveDayScheduleEntry;
  loadingTransitKeys: Record<string, boolean>;
  masterPlace: SavedPlace;
  members: GroupMember[];
  bookingCache: Record<string, BookingVerification>;
  bookingProgress: BookingVerificationProgress;
  openBookingMenuStopKey: string | null;
  setOpenBookingMenuStopKey: (key: string | null) => void;
  openRemoveMenuIdx: number | null;
  setOpenRemoveMenuIdx: React.Dispatch<React.SetStateAction<number | null>>;
  onSelectDayIndex: (idx: number) => void;
  onOpenDayAnchorPicker: (slot: AnchorSlotTarget) => void;
  onOpenAlternativeModal: (dayNumber: number, stopIdx: number) => void;
  onMoveStop: (dayNumber: number, stopIndex: number, direction: 'up' | 'down') => void;
  onRemoveStopFromTrip: (dayNumber: number, stopIndex: number) => void;
  onMoveStopToAnotherDay: (dayNumber: number, stopIndex: number) => void;
  onRestoreStop: (dayNumber: number, stopIndex: number) => void;
  onCancelMiddayBreakInDay: (dayNumber: number, stopIndex: number) => void;
  onRestoreReplacedStop: (dayNumber: number, stopIndex: number) => void;
  onRemoveHypothesisStop: (dayNumber: number, stopIndex: number) => void;
  onAdjustDuration: (dayNumber: number, stopIndex: number, deltaMinutes: number) => void;
  onVerifyBookingPlaces: (places: SavedPlace[], forceRefresh?: boolean) => void;
  onSetManualBookingStatus: (
    place: SavedPlace,
    status: BookingStatusLevel,
    existingUrl?: string
  ) => void;
  onVote: (placeId: string, memberId: string, vote: 'yes' | 'no' | 'neutral') => void;
  onSelectPlaceForMap: (place: SavedPlace) => void;
  onSwitchToMap: () => void;
}

export const StopTimelineCard: React.FC<StopTimelineCardProps> = ({
  activeDay,
  itineraries,
  stop,
  stopIdx,
  displaySightNumber,
  canMoveUp,
  canMoveDown,
  liveEntry,
  loadingTransitKeys,
  masterPlace,
  members,
  bookingCache,
  bookingProgress,
  openBookingMenuStopKey,
  setOpenBookingMenuStopKey,
  openRemoveMenuIdx,
  setOpenRemoveMenuIdx,
  onSelectDayIndex,
  onOpenDayAnchorPicker,
  onOpenAlternativeModal,
  onMoveStop,
  onRemoveStopFromTrip,
  onMoveStopToAnotherDay,
  onRestoreStop,
  onCancelMiddayBreakInDay,
  onRestoreReplacedStop,
  onRemoveHypothesisStop,
  onAdjustDuration,
  onVerifyBookingPlaces,
  onSetManualBookingStatus,
  onVote,
  onSelectPlaceForMap,
  onSwitchToMap,
}) => {
  const { lang, tx } = useLanguage();

  const displayArrival = liveEntry?.arrivalTime || stop.arrivalTime;
  const displayDeparture = liveEntry?.departureTime || stop.departureTime;
  const realRoute = liveEntry?.realRoute;
  const legCacheKey = liveEntry?.cacheKey;
  const isLoadingTransit = Boolean(legCacheKey && loadingTransitKeys[legCacheKey]);
  const isPublicTransitLeg = isPublicTransitMode(stop.transitFromPrevious?.mode);
  const liveLegDuration =
    liveEntry?.legDurationMinutes ?? stop.transitFromPrevious?.durationMinutes ?? 0;
  const liveLegDistance =
    liveEntry?.legDistanceMeters ?? stop.transitFromPrevious?.distanceMeters ?? 0;
  const transitRideSegments =
    realRoute && !realRoute.usedFallback
      ? realRoute.segments.filter(
          (seg) =>
            seg.visualMode !== 'walk' &&
            Boolean(
              seg.lineShortName || seg.lineName || seg.departureStop || seg.arrivalStop
            )
        )
      : [];
  const hasTransitStepDetails = transitRideSegments.length > 0;

  // Render in-line muted/dashed ghost card for removed, moved, or cancelled-break stops
  if (stop.removedState) {
    const reason = stop.removedState.reason;
    const originalDur = stop.removedState.originalDurationMinutes ?? stop.durationMinutes;
    const ghostMeta =
      reason === 'cancelled_break'
        ? {
            borderBg: 'border-dashed border-indigo-300 bg-indigo-50/30',
            iconBg: 'bg-indigo-100 text-indigo-700',
            icon: <Home className="w-4 h-4" />,
            statusLabel: tx(
              `Sosta intermedia annullata per il Giorno ${activeDay.dayNumber}`,
              `Midday break cancelled for Day ${activeDay.dayNumber}`
            ),
            statusColor: 'text-indigo-800',
            restoreLabel: tx('Ripristina sosta', 'Restore break'),
          }
        : reason === 'moved_to_day'
        ? {
            borderBg: 'border-dashed border-amber-300 bg-amber-50/35',
            iconBg: 'bg-amber-100 text-amber-800',
            icon: <ArrowRightLeft className="w-4 h-4" />,
            statusLabel: tx(
              `Spostata al Giorno ${stop.removedState.targetDayNumber ?? '?'}`,
              `Moved to Day ${stop.removedState.targetDayNumber ?? '?'}`
            ),
            statusColor: 'text-amber-900',
            restoreLabel: tx('Ripristina qui', 'Restore here'),
          }
        : {
            borderBg: 'border-dashed border-slate-300 bg-slate-100/75',
            iconBg: 'bg-slate-200 text-slate-600',
            icon: <Trash2 className="w-4 h-4" />,
            statusLabel: tx(
              'Cancellata dal giorno e dal viaggio',
              'Removed from this day and trip'
            ),
            statusColor: 'text-slate-700',
            restoreLabel: tx('Ripristina', 'Restore'),
          };

    const targetDayIdx =
      reason === 'moved_to_day' && stop.removedState.targetDayNumber
        ? itineraries.findIndex((d) => d.dayNumber === stop.removedState?.targetDayNumber)
        : -1;

    return (
      <div className="relative">
        <div
          className={`border rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 opacity-90 ${ghostMeta.borderBg}`}
        >
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${ghostMeta.iconBg}`}
            >
              {ghostMeta.icon}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs flex-wrap">
                <span className={`font-bold ${ghostMeta.statusColor}`}>
                  {ghostMeta.statusLabel}
                </span>
                <span className="text-slate-300">·</span>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {tx('era', 'was')} {stop.arrivalTime} – {stop.departureTime} ({originalDur}m)
                </span>
              </div>
              <h4 className="text-sm font-semibold text-slate-600 line-through truncate mt-0.5">
                {stop.place.title}
              </h4>
              {stop.place.address && (
                <p className="text-xs text-slate-500 truncate">{stop.place.address}</p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 justify-end">
            {targetDayIdx >= 0 && (
              <button
                type="button"
                onClick={() => onSelectDayIndex(targetDayIdx)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-amber-900 bg-white hover:bg-amber-50 border border-amber-300 rounded-lg transition-colors cursor-pointer"
              >
                <span>
                  {tx(
                    `Vai al G${stop.removedState.targetDayNumber}`,
                    `Go to D${stop.removedState.targetDayNumber}`
                  )}
                </span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onRestoreStop(activeDay.dayNumber, stop.stopIndex)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-900 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors cursor-pointer"
              title={
                reason === 'moved_to_day'
                  ? tx(
                      `Riporta «${stop.place.title}» nel Giorno ${activeDay.dayNumber} e rimuovila dal Giorno ${stop.removedState.targetDayNumber}`,
                      `Bring "${stop.place.title}" back to Day ${activeDay.dayNumber} and remove it from Day ${stop.removedState.targetDayNumber}`
                    )
                  : tx(
                      `Ripristina «${stop.place.title}» nel Giorno ${activeDay.dayNumber}`,
                      `Restore "${stop.place.title}" to Day ${activeDay.dayNumber}`
                    )
              }
            >
              <Undo2 className="w-3.5 h-3.5 text-blue-600" />
              <span>{ghostMeta.restoreLabel}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const anchorMeta =
    stop.anchorKind === 'morning_start'
      ? {
          label: tx('Partenza mattutina', 'Morning start'),
          slot: 'start' as AnchorSlotTarget,
          icon: <Sunrise className="w-4 h-4 text-white" />,
          iconBg: 'bg-emerald-700',
          cardBorder: 'border-emerald-200/90 bg-slate-50/70',
          timeText: displayArrival,
        }
      : stop.anchorKind === 'midday_break'
      ? {
          label: tx('Sosta intermedia', 'Midday break'),
          slot: 'midday' as AnchorSlotTarget,
          icon: <Home className="w-4 h-4 text-white" />,
          iconBg: 'bg-indigo-700',
          cardBorder: 'border-indigo-200/90 bg-indigo-50/30',
          timeText: `${displayArrival} – ${displayDeparture}`,
        }
      : stop.anchorKind === 'evening_return'
      ? {
          label: tx('Rientro serale', 'Evening return'),
          slot: 'end' as AnchorSlotTarget,
          icon: <Flag className="w-4 h-4 text-white" />,
          iconBg: 'bg-slate-900',
          cardBorder: 'border-slate-300 bg-slate-50/80',
          timeText: displayArrival,
        }
      : null;

  const stopVoteStatus = getPlaceVoteStatus(masterPlace, members);
  const isStopMustSee = stopVoteStatus === 'must_see';

  const bookingInfo = !anchorMeta ? resolveEffectiveBookingInfo(stop.place, bookingCache) : null;
  const v = bookingInfo?.verification;
  const light = v ? getBookingTrafficLightMeta(v.status) : null;
  const primaryLink = v ? resolvePlacePrimaryLink(stop.place, v) : null;
  const isCheckingThisStop = bookingProgress.activePlaceIds.includes(stop.place.id);
  const stopKey = `${activeDay.dateIso}-${stop.placeId}-${stopIdx}`;
  const isMenuOpen = openBookingMenuStopKey === stopKey;
  const sourceBadge = bookingInfo
    ? bookingInfo.isManual
      ? tx('Manuale', 'Manual')
      : bookingInfo.isWebsiteChecked
      ? tx('Sito ufficiale', 'Official site')
      : 'Google Places'
    : 'Google Places';

  const manualChoices: {
    status: BookingStatusLevel;
    label: string;
    dot: string;
  }[] = [
    { status: 'not_needed', label: tx('Non serve', 'No booking needed'), dot: 'bg-emerald-500' },
    { status: 'recommended', label: tx('Meglio prenotare', 'Recommended'), dot: 'bg-amber-400' },
    { status: 'mandatory', label: tx('Obbligo prenotare', 'Booking required'), dot: 'bg-rose-600' },
    { status: 'unknown', label: tx('No info su prenotazione', 'No booking info'), dot: 'bg-slate-400' },
  ];

  return (
    <div className="relative">
      {/* Transit segment connector (with automatic Google Routes API line & boarding/alighting stops for public transit) */}
      {stop.transitFromPrevious && (
        <div className="flex items-stretch gap-3 pl-6 py-2">
          <div className="w-0.5 min-h-7 bg-slate-200 ml-1.5 shrink-0" />
          <div className="flex flex-col gap-1.5 text-xs text-slate-700 bg-slate-100/90 px-3 py-2 rounded-lg border border-slate-200 max-w-full">
            <div className="flex items-center gap-1.5 font-mono flex-wrap">
              {getTransitIcon(stop.transitFromPrevious.mode)}
              <span className="font-bold text-slate-900 font-sans">
                {localizeTransitModeLabel(stop.transitFromPrevious.modeLabel, lang)}:
              </span>
              <span className="font-semibold text-slate-900 tabular-nums">
                {formatDuration(liveLegDuration)}
              </span>
              <span className="text-slate-300">·</span>
              <span className="tabular-nums">{formatDistance(liveLegDistance)}</span>
              {liveEntry?.usedRealDuration && (
                <span className="text-[11px] font-sans text-blue-700 font-medium">
                  · Google Routes
                </span>
              )}
              {isPublicTransitLeg && isLoadingTransit && (
                <span className="inline-flex items-center gap-1 text-[11px] font-sans text-blue-700">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  <span>{tx('Carico linea e fermate...', 'Loading line & stops...')}</span>
                </span>
              )}
              {!hasTransitStepDetails &&
                !isLoadingTransit &&
                stop.transitFromPrevious.details && (
                  <>
                    <span className="text-slate-300">·</span>
                    <span className="text-slate-500 font-sans text-[11px] italic">
                      {localizeTransitDetails(stop.transitFromPrevious.details, lang)}
                    </span>
                  </>
                )}
            </div>

            {hasTransitStepDetails && (
              <div className="space-y-1 pt-1 border-t border-slate-200/80 font-sans">
                {transitRideSegments.map((seg) => {
                  const vehicleLabel =
                    seg.visualMode === 'bus'
                      ? 'Bus'
                      : seg.visualMode === 'tram'
                      ? 'Tram'
                      : seg.visualMode === 'train'
                      ? tx('Treno', 'Train')
                      : 'Metro';
                  const badgeText = seg.lineShortName || seg.lineName || vehicleLabel;

                  return (
                    <div
                      key={seg.id}
                      className="flex items-center gap-1.5 text-[11px] text-slate-700 flex-wrap leading-snug"
                    >
                      <span
                        className="inline-flex items-center px-1.5 py-0.5 rounded font-mono text-[10px] font-bold text-white shrink-0"
                        style={{
                          backgroundColor: seg.badgeLineColor || seg.color,
                        }}
                        title={seg.lineName || `${vehicleLabel} ${badgeText}`}
                      >
                        {badgeText}
                      </span>
                      <span className="inline-flex items-center gap-1 flex-wrap text-slate-800">
                        <span className="text-slate-500">{tx('Salita:', 'Board:')}</span>
                        <strong className="font-semibold">
                          {seg.departureStop || tx('Fermata partenza', 'Departure stop')}
                        </strong>
                        <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                        <span className="text-slate-500">{tx('Discesa:', 'Alight:')}</span>
                        <strong className="font-semibold">
                          {seg.arrivalStop || tx('Fermata arrivo', 'Arrival stop')}
                        </strong>
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {!hasTransitStepDetails &&
              isPublicTransitLeg &&
              realRoute &&
              !realRoute.usedFallback &&
              realRoute.segments.length > 0 &&
              realRoute.segments.every((s) => s.visualMode === 'walk') && (
                <div className="flex items-center gap-1.5 text-[11px] text-emerald-700 font-sans pt-0.5">
                  <Footprints className="w-3 h-3 shrink-0" />
                  <span>
                    {tx(
                      `Percorso più rapido a piedi (${realRoute.durationMinutes} min · ${formatDistance(realRoute.distanceMeters)})`,
                      `Faster on foot (${realRoute.durationMinutes} min · ${formatDistance(realRoute.distanceMeters)})`
                    )}
                  </span>
                </div>
              )}
          </div>
        </div>
      )}

      {/* Dedicated Logistical Anchor Card (Start / Midday Break / Evening Return) */}
      {anchorMeta ? (
        <div
          className={`border rounded-xl px-4 py-3.5 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${anchorMeta.cardBorder}`}
        >
          <div className="flex items-start gap-3.5 min-w-0">
            <div
              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${anchorMeta.iconBg}`}
            >
              {anchorMeta.icon}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-slate-600 mb-0.5 flex-wrap">
                <span className="font-mono font-bold text-slate-900 tabular-nums">
                  {anchorMeta.timeText}
                </span>
                <span className="text-slate-300">·</span>
                <span className="font-bold text-slate-800">{anchorMeta.label}</span>
                {stop.anchorKind === 'midday_break' && (
                  <>
                    <span className="text-slate-300">·</span>
                    <span className="font-mono text-[11px] text-indigo-700 font-semibold tabular-nums">
                      {stop.durationMinutes} min
                    </span>
                  </>
                )}
              </div>
              <h4 className="text-sm font-bold text-slate-900 truncate">{stop.place.title}</h4>
              <p className="text-xs text-slate-500 truncate mt-0.5">{stop.place.address}</p>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-200/70 shrink-0 flex-wrap">
            {stop.anchorKind === 'midday_break' && (
              <>
                <div className="flex items-center gap-1.5 text-xs text-slate-600 bg-white border border-slate-200 px-2 py-1 rounded-lg">
                  <Clock className="w-3.5 h-3.5 text-slate-400" />
                  <span className="font-mono font-semibold tabular-nums">
                    {stop.durationMinutes}m
                  </span>
                  <button
                    type="button"
                    onClick={() => onAdjustDuration(activeDay.dayNumber, stop.stopIndex, -15)}
                    className="text-slate-400 hover:text-slate-800 px-1 font-bold cursor-pointer"
                    title={tx('Riduci pausa di 15m', 'Shorten break by 15m')}
                  >
                    -
                  </button>
                  <button
                    type="button"
                    onClick={() => onAdjustDuration(activeDay.dayNumber, stop.stopIndex, 15)}
                    className="text-slate-400 hover:text-slate-800 px-1 font-bold cursor-pointer"
                    title={tx('Aumenta pausa di 15m', 'Extend break by 15m')}
                  >
                    +
                  </button>
                </div>

                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    disabled={!canMoveUp}
                    onClick={() => onMoveStop(activeDay.dayNumber, stop.stopIndex, 'up')}
                    className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-20 cursor-pointer"
                    title={tx('Anticipa sosta', 'Move break earlier')}
                  >
                    <ChevronUp className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={!canMoveDown}
                    onClick={() => onMoveStop(activeDay.dayNumber, stop.stopIndex, 'down')}
                    className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-20 cursor-pointer"
                    title={tx('Posticipa sosta', 'Move break later')}
                  >
                    <ChevronDown className="w-4 h-4" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => onCancelMiddayBreakInDay(activeDay.dayNumber, stop.stopIndex)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-rose-700 bg-white hover:bg-rose-50 border border-rose-200 rounded-lg cursor-pointer transition-colors"
                  title={tx(
                    'Annulla la sosta intermedia solo per questo giorno (ripristinabile in qualsiasi momento)',
                    'Cancel the midday break for this day only (can be restored anytime)'
                  )}
                >
                  <X className="w-3.5 h-3.5" />
                  <span>{tx('Annulla sosta', 'Cancel break')}</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => onOpenDayAnchorPicker(anchorMeta.slot)}
              className="px-2.5 py-1 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg cursor-pointer transition-colors"
            >
              {tx(`Cambia per G${activeDay.dayNumber}`, `Change for D${activeDay.dayNumber}`)}
            </button>

            <a
              href={
                stop.place.googleMapsUrl ||
                `https://www.google.com/maps/search/?api=1&query=${stop.place.lat},${stop.place.lng}`
              }
              target="_blank"
              rel="noopener noreferrer"
              className="p-1.5 text-slate-400 hover:text-blue-600 transition-colors"
              title={tx('Apri su Google Maps', 'Open in Google Maps')}
            >
              <ExternalLink className="w-4 h-4" />
            </a>
          </div>
        </div>
      ) : (
        /* Sightseeing / Meal / Hypothesis Stop Card */
        <div
          className={`border rounded-xl p-4 shadow-2xs hover:shadow-sm transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
            stop.isHypothesis
              ? `border-dashed border-amber-300 bg-amber-50/35 ${
                  stop.overlapsWithStopTitle ? 'ml-4 sm:ml-8 mt-2' : ''
                }`
              : stop.openingStatus === 'closed'
              ? 'border-rose-300 bg-rose-50/20'
              : isStopMustSee
              ? 'bg-emerald-50/25 border-emerald-300'
              : 'bg-white border-slate-200/90'
          }`}
        >
          <div className="flex items-start gap-3.5">
            <div
              className={`w-8 h-8 rounded-full text-white font-bold flex items-center justify-center text-xs shrink-0 mt-0.5 shadow-2xs ${
                isStopMustSee
                  ? 'ring-[2.5px] ring-emerald-500 ring-offset-2 ring-offset-white'
                  : ''
              }`}
              style={{
                backgroundColor: stop.isHypothesis ? '#d97706' : activeDay.color,
              }}
              title={
                stop.isHypothesis
                  ? tx('Ipotesi senza orari pubblicati', 'Option without published hours')
                  : isStopMustSee
                  ? tx(
                      'Tappa Must-see (sincronizzata con Mappa e Liste)',
                      'Must-see stop (synced with Map & Lists)'
                    )
                  : undefined
              }
            >
              {stop.isHypothesis ? (
                <Layers className="w-4 h-4 text-white" />
              ) : (
                displaySightNumber
              )}
            </div>

            <div>
              {stop.isHypothesis && (
                <div className="mb-1.5 flex items-center gap-2 flex-wrap text-[11px]">
                  <span className="inline-flex items-center gap-1 font-bold text-amber-900">
                    <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                    <span>
                      {stop.overlapsWithStopTitle
                        ? tx(
                            `Ipotesi sovrapposta alla fascia di «${stop.overlapsWithStopTitle}»`,
                            `Option overlapping "${stop.overlapsWithStopTitle}" slot`
                          )
                        : tx(
                            'Ipotesi (orari Google Maps non pubblicati)',
                            'Option (Google Maps hours not published)'
                          )}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => onRemoveHypothesisStop(activeDay.dayNumber, stop.stopIndex)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold text-amber-950 bg-white hover:bg-amber-100 border border-amber-300 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Undo2 className="w-3 h-3 text-amber-700" />
                    <span>{tx('Rimuovi ipotesi', 'Remove option')}</span>
                  </button>
                </div>
              )}

              {/* Time, Category & Opening Hours Status */}
              <div className="flex items-center gap-2 text-xs text-slate-500 mb-1 flex-wrap">
                <span className="font-mono font-bold text-slate-800 tabular-nums">
                  {displayArrival} – {displayDeparture}
                </span>
                <span>·</span>
                {getStopCategoryBadge(stop, lang)}
                {getOpeningStatusBadge(stop, lang)}
              </div>

              <h4
                className="text-base font-bold text-slate-900 hover:text-blue-600 transition-colors cursor-pointer"
                onClick={() => {
                  onSelectPlaceForMap(stop.place);
                  onSwitchToMap();
                }}
              >
                {stop.place.title}
              </h4>
              <p className="text-xs text-slate-500 mt-0.5">{stop.place.address}</p>

              {stop.replacedOriginal && (
                <div className="mt-1.5 flex items-center gap-2 flex-wrap text-[11px] text-slate-600">
                  <span className="inline-flex items-center gap-1 text-blue-700 font-semibold">
                    <ArrowRightLeft className="w-3 h-3 shrink-0" />
                    <span>{tx('Sostituita da:', 'Replaced from:')}</span>
                  </span>
                  <span className="text-slate-500 line-through truncate max-w-[240px]">
                    {stop.replacedOriginal.place.title}
                  </span>
                  <button
                    type="button"
                    onClick={() => onRestoreReplacedStop(activeDay.dayNumber, stop.stopIndex)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                    title={tx(
                      `Annulla la sostituzione e ripristina «${stop.replacedOriginal.place.title}»`,
                      `Undo replacement and restore "${stop.replacedOriginal.place.title}"`
                    )}
                  >
                    <Undo2 className="w-3 h-3 text-blue-600" />
                    <span>{tx('Ripristina originale', 'Restore original')}</span>
                  </button>
                </div>
              )}

              {stop.place.listNames && stop.place.listNames.length > 0 && (
                <div className="flex items-center gap-1 flex-wrap mt-1.5">
                  {stop.place.listNames.map((ln) => (
                    <span
                      key={ln}
                      className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200"
                    >
                      {ln}
                    </span>
                  ))}
                  {stop.place.listNames.length >= 2 && (
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                      {tx('Multi-lista', 'Multi-list')}
                    </span>
                  )}
                </div>
              )}

              {stop.dwellRationale && (
                <div className="flex items-center gap-1.5 mt-2 text-xs text-slate-600 bg-slate-50 border border-slate-200/80 rounded-lg px-2.5 py-1.5">
                  <Clock className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                  <span className="font-semibold text-slate-800">
                    {stop.durationMinutes}m {tx('sosta:', 'visit:')}
                  </span>
                  <span className="text-slate-600">
                    {localizeDwellRationale(stop.dwellRationale, lang)}
                  </span>
                </div>
              )}

              {/* 4-Color Traffic-Light Booking Status + Official Website Check + Manual Override + Always-Present Clickable Link */}
              {bookingInfo && v && light && primaryLink && (
                <div className="mt-2.5 space-y-2">
                  {(v.status === 'mandatory' || v.status === 'recommended') && (
                    <div
                      className={`rounded-lg border px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                        v.status === 'mandatory'
                          ? 'bg-rose-50/85 border-rose-200 text-rose-950'
                          : 'bg-amber-50/85 border-amber-200 text-amber-950'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${light.dotClass}`} />
                          <span className="text-xs font-bold">
                            {v.status === 'mandatory'
                              ? tx(
                                  'Attenzione: prenotazione anticipata obbligatoria',
                                  'Heads up: advance booking required'
                                )
                              : tx(
                                  'Prenotazione anticipata consigliata',
                                  'Advance booking recommended'
                                )}
                          </span>
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white/80 border border-current/15 opacity-85">
                            {sourceBadge}
                          </span>
                        </div>
                        <p className="text-xs opacity-90 mt-0.5 leading-snug">
                          {localizeBookingReason(v.reason, lang)}
                        </p>
                      </div>

                      <a
                        href={bookingInfo.bookingLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-white shrink-0 transition-colors ${
                          v.status === 'mandatory'
                            ? 'bg-rose-600 hover:bg-rose-700'
                            : 'bg-amber-600 hover:bg-amber-700'
                        }`}
                        title={bookingInfo.bookingLink}
                      >
                        <Ticket className="w-3.5 h-3.5" />
                        <span>
                          {v.status === 'mandatory'
                            ? tx('Prenota ora', 'Book now')
                            : tx('Prenota / Sito', 'Book / Site')}
                        </span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  )}

                  {/* Traffic-Light Pill + Always-Present Clickable Link + Official Website Check */}
                  <div className="flex items-center gap-2 flex-wrap text-xs">
                    <button
                      type="button"
                      onClick={() => setOpenBookingMenuStopKey(isMenuOpen ? null : stopKey)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border font-bold text-[11px] transition-colors cursor-pointer ${light.badgeClass}`}
                      title={tx(
                        'Clicca per modificare manualmente lo stato prenotazione (Verde / Giallo / Rosso / Grigio)',
                        'Click to manually override booking status (Green / Yellow / Red / Grey)'
                      )}
                    >
                      <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${light.dotClass}`} />
                      <span>{localizeBookingLabel(v.status, lang)}</span>
                      <span className="text-[10px] font-medium opacity-75">· {sourceBadge}</span>
                    </button>

                    <a
                      href={primaryLink.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 hover:bg-blue-50 text-slate-800 hover:text-blue-700 border border-slate-200 hover:border-blue-300 font-semibold transition-colors"
                      title={primaryLink.href}
                    >
                      <Globe className="w-3 h-3 text-blue-600 shrink-0" />
                      <span>{localizePrimaryLinkLabel(primaryLink.label, lang)}</span>
                      {primaryLink.domain && (
                        <span className="text-[10px] text-slate-500 font-mono hidden sm:inline">
                          ({primaryLink.domain})
                        </span>
                      )}
                      <ExternalLink className="w-3 h-3 opacity-70 shrink-0" />
                    </a>

                    <button
                      type="button"
                      disabled={bookingProgress.isVerifying}
                      onClick={() => onVerifyBookingPlaces([stop.place], true)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold text-blue-700 hover:bg-blue-50 border border-transparent hover:border-blue-200 transition-colors cursor-pointer disabled:opacity-50"
                      title={tx(
                        'Analizza il sito ufficiale del luogo (senza AI) per verificare biglietti o prenotazione',
                        'Inspect the official venue website (no AI) to check tickets or reservations'
                      )}
                    >
                      {isCheckingThisStop ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3 h-3" />
                      )}
                      <span>
                        {isCheckingThisStop
                          ? tx('Controllo sito...', 'Checking site...')
                          : bookingInfo.isWebsiteChecked
                          ? tx('Ricontrolla sito', 'Re-check site')
                          : tx('Controlla sito ufficiale', 'Check official site')}
                      </span>
                    </button>
                  </div>

                  {(v.status === 'not_needed' || v.status === 'unknown') && (
                    <p className="text-[11px] text-slate-500 leading-snug">
                      {localizeBookingReason(v.reason, lang)}
                    </p>
                  )}

                  {/* Inline 4-Color Manual Override Selector */}
                  {isMenuOpen && (
                    <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mr-1">
                        {tx('Imposta stato:', 'Set status:')}
                      </span>
                      {manualChoices.map((choice) => (
                        <button
                          key={choice.status}
                          type="button"
                          onClick={() => {
                            onSetManualBookingStatus(
                              stop.place,
                              choice.status,
                              bookingInfo.bookingLink
                            );
                            setOpenBookingMenuStopKey(null);
                          }}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer ${
                            v.status === choice.status
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          <span className={`w-2 h-2 rounded-full ${choice.dot}`} />
                          <span>{choice.label}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {stop.place.note && (
                <p className="text-xs text-slate-600 italic mt-1.5">
                  &quot;{stop.place.note}&quot;
                </p>
              )}
            </div>
          </div>

          {/* Right Controls */}
          <div className="flex items-center justify-end gap-2.5 flex-wrap pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100 shrink-0">
            {members[0] && (
              <button
                type="button"
                onClick={() =>
                  onVote(masterPlace.id, members[0].id, isStopMustSee ? 'neutral' : 'yes')
                }
                aria-pressed={isStopMustSee}
                title={
                  isStopMustSee
                    ? tx(
                        'Rimuovi Must-see (sincronizzato con Mappa e Liste)',
                        'Remove Must-see (synced with Map & Lists)'
                      )
                    : tx(
                        'Segna come Must-see (sincronizzato con Mappa e Liste)',
                        'Mark as Must-see (synced with Map & Lists)'
                      )
                }
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                  isStopMustSee
                    ? 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700 shadow-2xs'
                    : 'bg-white text-slate-600 border-slate-200 hover:border-emerald-300 hover:text-emerald-700 hover:bg-emerald-50/70'
                }`}
              >
                <Star
                  className={`w-3.5 h-3.5 shrink-0 ${
                    isStopMustSee ? 'fill-current text-white' : 'text-slate-400'
                  }`}
                />
                <span>Must-see</span>
              </button>
            )}
            <div className="flex items-center gap-1.5 text-xs text-slate-600 bg-slate-50 border border-slate-200 px-2.5 py-1 rounded-lg">
              <Clock className="w-3.5 h-3.5 text-slate-400" />
              <span className="font-mono font-semibold tabular-nums">{stop.durationMinutes}m</span>
              <button
                type="button"
                onClick={() => onAdjustDuration(activeDay.dayNumber, stop.stopIndex, -15)}
                className="text-slate-400 hover:text-slate-800 px-1 font-bold cursor-pointer"
                title={tx('Riduci di 15m', 'Decrease by 15m')}
              >
                -
              </button>
              <button
                type="button"
                onClick={() => onAdjustDuration(activeDay.dayNumber, stop.stopIndex, 15)}
                className="text-slate-400 hover:text-slate-800 px-1 font-bold cursor-pointer"
                title={tx('Aumenta di 15m', 'Increase by 15m')}
              >
                +
              </button>
            </div>

            <div className="flex items-center gap-0.5">
              <button
                type="button"
                disabled={!canMoveUp}
                onClick={() => onMoveStop(activeDay.dayNumber, stop.stopIndex, 'up')}
                className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-20 cursor-pointer"
                title={tx('Anticipa tappa', 'Move stop earlier')}
              >
                <ChevronUp className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={!canMoveDown}
                onClick={() => onMoveStop(activeDay.dayNumber, stop.stopIndex, 'down')}
                className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-20 cursor-pointer"
                title={tx('Posticipa tappa', 'Move stop later')}
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setOpenRemoveMenuIdx(null);
                onOpenAlternativeModal(activeDay.dayNumber, stopIdx);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-700 bg-white hover:bg-blue-50 hover:text-blue-700 border border-slate-200 hover:border-blue-300 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              title={tx(
                'Chiedi una proposta alternativa o scegli un altro luogo da Salvati o Google Maps',
                'Get an alternative suggestion or pick another place from Saved Places or Google Maps'
              )}
            >
              <ArrowRightLeft className="w-3.5 h-3.5 text-blue-600" />
              <span>{tx('Cambia', 'Swap')}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onSelectPlaceForMap(stop.place);
                onSwitchToMap();
              }}
              className="flex items-center gap-1 px-2 py-1 text-xs font-semibold text-blue-600 hover:text-blue-800 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
              title={tx('Mostra su mappa', 'Show on map')}
            >
              <MapPin className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{tx('Mappa', 'Map')}</span>
            </button>

            <a
              href={
                stop.place.googleMapsUrl ||
                `https://www.google.com/maps/search/?api=1&query=${stop.place.lat},${stop.place.lng}`
              }
              target="_blank"
              rel="noopener noreferrer"
              className="p-1.5 text-slate-400 hover:text-blue-600 transition-colors"
              title={tx('Apri su Google Maps', 'Open in Google Maps')}
            >
              <ExternalLink className="w-4 h-4" />
            </a>

            <div className="relative">
              <button
                type="button"
                onClick={() =>
                  setOpenRemoveMenuIdx((prev) => (prev === stopIdx ? null : stopIdx))
                }
                aria-expanded={openRemoveMenuIdx === stopIdx}
                className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                  openRemoveMenuIdx === stopIdx
                    ? 'bg-rose-50 text-rose-600'
                    : 'text-slate-400 hover:text-rose-600 hover:bg-rose-50/70'
                }`}
                title={tx(
                  'Rimuovi o sposta automaticamente su un altro giorno',
                  'Remove or automatically move to another day'
                )}
              >
                <Trash2 className="w-4 h-4" />
              </button>

              {openRemoveMenuIdx === stopIdx && (
                <div className="absolute right-0 mt-1.5 w-72 bg-white border border-slate-200 rounded-xl shadow-lg p-1.5 z-30">
                  <div className="flex items-center justify-between px-2.5 py-1.5 border-b border-slate-100 mb-1">
                    <span className="text-[11px] font-bold text-slate-700">
                      {tx(
                        'Cosa fare con questa tappa?',
                        'What would you like to do with this stop?'
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => setOpenRemoveMenuIdx(null)}
                      className="text-slate-400 hover:text-slate-700 cursor-pointer"
                      aria-label={tx('Chiudi menu', 'Close menu')}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={itineraries.length < 2}
                    onClick={() => {
                      setOpenRemoveMenuIdx(null);
                      onMoveStopToAnotherDay(activeDay.dayNumber, stop.stopIndex);
                    }}
                    className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-blue-50 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer flex items-start gap-2.5"
                    title={
                      itineraries.length < 2
                        ? tx(
                            'Richiede un viaggio di almeno 2 giorni',
                            'Requires a trip of at least 2 days'
                          )
                        : tx(
                            'Trova automaticamente il giorno più compatibile e riottimizza il percorso',
                            'Automatically find the best matching day and re-optimize the route'
                          )
                    }
                  >
                    <ArrowRightLeft className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900">
                        {tx('Sposta su altro giorno (auto)', 'Move to another day (auto)')}
                      </div>
                      <div className="text-[11px] text-slate-500 leading-snug">
                        {itineraries.length < 2
                          ? tx(
                              'Disponibile solo con almeno 2 giorni',
                              'Only available for trips of 2+ days'
                            )
                          : tx(
                              'Inserisce nel giorno migliore e ottimizza il percorso · ripristinabile',
                              'Inserts into the best day and optimizes route · reversible'
                            )}
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setOpenRemoveMenuIdx(null);
                      onRemoveStopFromTrip(activeDay.dayNumber, stop.stopIndex);
                    }}
                    className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-rose-50 transition-colors cursor-pointer flex items-start gap-2.5 mt-0.5"
                  >
                    <Trash2 className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-rose-900">
                        {tx('Rimuovi dal giorno e dal viaggio', 'Remove from day & trip')}
                      </div>
                      <div className="text-[11px] text-slate-500 leading-snug">
                        {tx(
                          'Esclude dal viaggio ma resta visibile qui per il ripristino',
                          'Excludes from the trip while keeping a restore card here'
                        )}
                      </div>
                    </div>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
