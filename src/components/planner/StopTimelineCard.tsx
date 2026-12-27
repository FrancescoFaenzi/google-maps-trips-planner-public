import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowRightLeft,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Flag,
  Globe,
  GripVertical,
  Home,
  Layers,
  Loader2,
  Lock,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Star,
  Sunrise,
  Ticket,
  Trash2,
  Undo2,
  Unlock,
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
import { getPlaceVoteStatus } from '../../utils/tripOptimizer';
import { countSightseeingStops } from '../../utils/anchors';
import {
  getBookingTrafficLightMeta,
  resolveEffectiveBookingInfo,
  resolvePlacePrimaryLink,
} from '../../utils/bookingVerification';
import { getFixedStopEndTime, isDayDateLocked } from '../../utils/fixedStops';
import { getOpeningStatusBadge, getStopCategoryBadge } from './StopBadges';
import { ItineraryLegConnector } from './ItineraryLegConnector';
import {
  formatLocalizedDayLabel,
  localizeBookingReason,
  localizeDwellRationale,
  localizePrimaryLinkLabel,
  useLanguage,
} from '../../i18n/LanguageContext';

interface StopTimelineCardProps {
  activeDay: DayItinerary;
  itineraries: DayItinerary[];
  stop: ItineraryStop;
  stopIdx: number;
  displaySightNumber: number;
  canMoveUp: boolean;
  canMoveDown: boolean;
  isMovable: boolean;
  canMoveAcrossDays: boolean;
  isDayLocked: boolean;
  isDurationLocked: boolean;
  lockedDayDates?: string[];
  isDraggingThisCard: boolean;
  isHighlighted?: boolean;
  dropIndicator: 'before' | 'after' | null;
  liveEntry?: LiveDayScheduleEntry;
  loadingTransitKeys: Record<string, boolean>;
  masterPlace: SavedPlace;
  members: GroupMember[];
  bookingCache: Record<string, BookingVerification>;
  bookingProgress: BookingVerificationProgress;
  openRemoveMenuIdx: number | null;
  setOpenRemoveMenuIdx: React.Dispatch<React.SetStateAction<number | null>>;
  openMoveDayMenuIdx: number | null;
  setOpenMoveDayMenuIdx: React.Dispatch<React.SetStateAction<number | null>>;
  onSelectDayIndex: (idx: number) => void;
  onOpenDayAnchorPicker: (slot: AnchorSlotTarget) => void;
  onOpenAlternativeModal: (dayNumber: number, stopIdx: number) => void;
  onMoveStop: (dayNumber: number, stopIndex: number, direction: 'up' | 'down') => void;
  onMoveStopToDay: (sourceDayNumber: number, stopIndex: number, targetDayNumber: number) => void;
  onDragStartStop: (
    e: React.DragEvent,
    stopIdx: number,
    stopIndex: number,
    placeTitle: string,
    canMoveAcrossDays: boolean
  ) => void;
  onDragOverStop: (e: React.DragEvent, stopIdx: number) => void;
  onDragLeaveStop: (e: React.DragEvent, stopIdx: number) => void;
  onDropOnStop: (e: React.DragEvent, targetStopIdx: number) => void;
  onDragEndStop: () => void;
  onRemoveStopFromTrip: (dayNumber: number, stopIndex: number) => void;
  onMoveStopToAnotherDay: (dayNumber: number, stopIndex: number) => void;
  onRestoreStop: (dayNumber: number, stopIndex: number) => void;
  onCancelMiddayBreakInDay: (dayNumber: number, stopIndex: number) => void;
  onRestoreReplacedStop: (dayNumber: number, stopIndex: number) => void;
  onRemoveHypothesisStop: (dayNumber: number, stopIndex: number) => void;
  onAdjustDuration: (dayNumber: number, stopIndex: number, deltaMinutes: number) => void;
  onToggleLockDuration?: (placeId: string, durationMinutes: number) => void;
  onInsertStopBefore?: () => void;
  onQuickLockStop?: (dayDateIso: string, stop: ItineraryStop, displayedStartTime?: string) => void;
  onOpenFixedStopModal?: (
    place: SavedPlace,
    prefill?: { dateIso?: string; startTime?: string; durationMinutes?: number }
  ) => void;
  onUnlockFixedStop?: (placeId: string) => void;
  onVerifyBookingPlaces: (places: SavedPlace[], forceRefresh?: boolean) => void;
  onSetManualBookingStatus: (
    place: SavedPlace,
    status: BookingStatusLevel,
    existingUrl?: string
  ) => void;
  onVote: (placeId: string, memberId: string, vote: 'yes' | 'no' | 'neutral') => void;
  onSelectPlaceForMap: (place: SavedPlace) => void;
  onSwitchToMap: () => void;
  onRetryTransitLeg?: (stopIdx: number) => void;
}

export const StopTimelineCard: React.FC<StopTimelineCardProps> = ({
  activeDay,
  itineraries,
  stop,
  stopIdx,
  displaySightNumber,
  canMoveUp,
  canMoveDown,
  isMovable,
  canMoveAcrossDays,
  isDayLocked,
  isDurationLocked,
  lockedDayDates = [],
  isDraggingThisCard,
  isHighlighted = false,
  dropIndicator,
  liveEntry,
  loadingTransitKeys,
  masterPlace,
  members,
  bookingCache,
  bookingProgress,
  openRemoveMenuIdx,
  setOpenRemoveMenuIdx,
  openMoveDayMenuIdx,
  setOpenMoveDayMenuIdx,
  onSelectDayIndex,
  onOpenDayAnchorPicker,
  onOpenAlternativeModal,
  onMoveStop,
  onMoveStopToDay,
  onDragStartStop,
  onDragOverStop,
  onDragLeaveStop,
  onDropOnStop,
  onDragEndStop,
  onRemoveStopFromTrip,
  onMoveStopToAnotherDay,
  onRestoreStop,
  onCancelMiddayBreakInDay,
  onRestoreReplacedStop,
  onRemoveHypothesisStop,
  onAdjustDuration,
  onToggleLockDuration,
  onInsertStopBefore,
  onQuickLockStop,
  onOpenFixedStopModal,
  onUnlockFixedStop,
  onVerifyBookingPlaces,
  onSetManualBookingStatus,
  onVote,
  onSelectPlaceForMap,
  onSwitchToMap,
  onRetryTransitLeg,
}) => {
  const { lang, tx } = useLanguage();

  const displayArrival = liveEntry?.arrivalTime || stop.arrivalTime;
  const displayDeparture = liveEntry?.departureTime || stop.departureTime;
  const legCacheKey = liveEntry?.cacheKey;
  const isLoadingTransit = Boolean(legCacheKey && loadingTransitKeys[legCacheKey]);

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
              disabled={isDayLocked}
              onClick={() => onRestoreStop(activeDay.dayNumber, stop.stopIndex)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-slate-900 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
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
  const fixedBooking = !anchorMeta ? stop.fixedBooking : undefined;
  const isFixedStop = Boolean(fixedBooking);
  const effectiveFixedConflictMins = isFixedStop
    ? Math.max(liveEntry?.fixedConflictMinutes ?? 0, stop.fixedConflictMinutes ?? 0)
    : 0;
  const fixedEndTime = fixedBooking ? getFixedStopEndTime(fixedBooking) : null;

  const bookingInfo = !anchorMeta ? resolveEffectiveBookingInfo(stop.place, bookingCache) : null;
  const v = bookingInfo?.verification;
  const light = v ? getBookingTrafficLightMeta(v.status) : null;
  const primaryLink = v ? resolvePlacePrimaryLink(stop.place, v) : null;
  const isCheckingThisStop = bookingProgress.activePlaceIds.includes(stop.place.id);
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
      {/* Sequential Single-Line Transit Segment Connector (walk + metro/bus + walk, taxi, car, train, flight) */}
      {stop.transitFromPrevious ? (
        <ItineraryLegConnector
          activeDay={activeDay}
          stop={stop}
          stopIdx={stopIdx}
          liveEntry={liveEntry}
          displayArrival={displayArrival}
          isLoadingTransit={isLoadingTransit}
          isDayLocked={isDayLocked}
          onInsertStopHere={onInsertStopBefore}
          onRetryTransitLeg={onRetryTransitLeg}
        />
      ) : (
        onInsertStopBefore &&
        !isDayLocked &&
        stop.anchorKind !== 'morning_start' && (
          <div className="print:hidden flex items-center justify-center pb-2.5">
            <button
              type="button"
              onClick={onInsertStopBefore}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-slate-600 hover:text-blue-700 bg-white hover:bg-blue-50 border border-dashed border-slate-300 hover:border-blue-400 transition-colors cursor-pointer"
              title={tx(
                'Inserisci una nuova tappa prima di questa',
                'Insert a new stop before this stop'
              )}
            >
              <Plus className="w-3 h-3 shrink-0" />
              <span>{tx('Inserisci tappa prima', 'Insert stop before')}</span>
            </button>
          </div>
        )
      )}

      {dropIndicator === 'before' && (
        <div className="flex items-center gap-1.5 -mt-1 mb-2 pointer-events-none" aria-hidden="true">
          <span className="w-2.5 h-2.5 rounded-full bg-blue-600 shrink-0 shadow-2xs" />
          <div className="h-0.5 flex-1 bg-blue-600 rounded-full" />
        </div>
      )}

      {/* Dedicated Logistical Anchor Card (Start / Midday Break / Evening Return) */}
      {anchorMeta ? (
        <div
          data-stop-place-id={stop.place.id}
          draggable={isMovable}
          onDragStart={
            isMovable
              ? (e) =>
                  onDragStartStop(e, stopIdx, stop.stopIndex, stop.place.title, canMoveAcrossDays)
              : undefined
          }
          onDragOver={isMovable ? (e) => onDragOverStop(e, stopIdx) : undefined}
          onDragLeave={isMovable ? (e) => onDragLeaveStop(e, stopIdx) : undefined}
          onDrop={isMovable ? (e) => onDropOnStop(e, stopIdx) : undefined}
          onDragEnd={isMovable ? onDragEndStop : undefined}
          className={`border rounded-xl px-4 py-3.5 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${anchorMeta.cardBorder} ${
            isDraggingThisCard ? 'opacity-45 ring-2 ring-blue-300' : ''
          } ${isHighlighted ? 'ring-2 ring-blue-500 ring-offset-2 shadow-md' : ''}`}
        >
          <div className="flex items-start gap-2.5 min-w-0">
            {isMovable && (
              <div
                className="pt-2 text-slate-300 hover:text-slate-600 cursor-grab active:cursor-grabbing shrink-0 transition-colors"
                title={tx('Trascina per spostare la sosta', 'Drag to reorder break')}
              >
                <GripVertical className="w-4 h-4" />
              </div>
            )}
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
                    disabled={isDayLocked || stop.durationMinutes <= 15}
                    onClick={() => onAdjustDuration(activeDay.dayNumber, stop.stopIndex, -15)}
                    className="text-slate-400 hover:text-slate-800 px-1 font-bold cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                    title={tx('Riduci pausa di 15m', 'Shorten break by 15m')}
                  >
                    -
                  </button>
                  <button
                    type="button"
                    disabled={isDayLocked}
                    onClick={() => onAdjustDuration(activeDay.dayNumber, stop.stopIndex, 15)}
                    className="text-slate-400 hover:text-slate-800 px-1 font-bold cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                    title={tx('Aumenta pausa di 15m', 'Extend break by 15m')}
                  >
                    +
                  </button>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={isDayLocked || !canMoveUp}
                    onClick={() => onMoveStop(activeDay.dayNumber, stop.stopIndex, 'up')}
                    className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:bg-slate-100 hover:border-slate-300 disabled:opacity-25 disabled:cursor-not-allowed transition-colors cursor-pointer"
                    title={tx('Anticipa sosta', 'Move break earlier')}
                  >
                    <ChevronUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={isDayLocked || !canMoveDown}
                    onClick={() => onMoveStop(activeDay.dayNumber, stop.stopIndex, 'down')}
                    className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:bg-slate-100 hover:border-slate-300 disabled:opacity-25 disabled:cursor-not-allowed transition-colors cursor-pointer"
                    title={tx('Posticipa sosta', 'Move break later')}
                  >
                    <ChevronDown className="w-3.5 h-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  disabled={isDayLocked}
                  onClick={() => onCancelMiddayBreakInDay(activeDay.dayNumber, stop.stopIndex)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-rose-700 bg-white hover:bg-rose-50 border border-rose-200 rounded-lg cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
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
              disabled={isDayLocked}
              onClick={() => onOpenDayAnchorPicker(anchorMeta.slot)}
              className="px-2.5 py-1 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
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
          data-stop-place-id={stop.place.id}
          draggable={isMovable}
          onDragStart={
            isMovable
              ? (e) =>
                  onDragStartStop(e, stopIdx, stop.stopIndex, stop.place.title, canMoveAcrossDays)
              : undefined
          }
          onDragOver={isMovable ? (e) => onDragOverStop(e, stopIdx) : undefined}
          onDragLeave={isMovable ? (e) => onDragLeaveStop(e, stopIdx) : undefined}
          onDrop={isMovable ? (e) => onDropOnStop(e, stopIdx) : undefined}
          onDragEnd={isMovable ? onDragEndStop : undefined}
          className={`border rounded-2xl p-4 sm:p-5 shadow-xs hover:shadow-md transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
            stop.isHypothesis
              ? `border-dashed border-amber-400 bg-amber-50/50 ${
                  stop.overlapsWithStopTitle ? 'ml-4 sm:ml-8 mt-2' : ''
                }`
              : isFixedStop
              ? 'border-indigo-400/90 bg-white'
              : stop.openingStatus === 'closed'
              ? 'border-rose-400/90 bg-white'
              : isStopMustSee
              ? 'border-emerald-400/90 bg-white'
              : 'bg-white border-slate-300/95'
          } ${isDraggingThisCard ? 'opacity-45 ring-2 ring-blue-300' : ''} ${
            isHighlighted
              ? 'ring-2 ring-blue-500 ring-offset-2 shadow-md border-blue-400'
              : ''
          }`}
        >
          <div className="flex items-start gap-3">
            {isMovable && (
              <div
                className="pt-2.5 text-slate-300 hover:text-slate-600 cursor-grab active:cursor-grabbing shrink-0 transition-colors"
                title={
                  canMoveAcrossDays
                    ? tx(
                        'Trascina per riordinare o rilascia su un tab Giorno in alto',
                        'Drag to reorder or drop onto a Day tab above'
                      )
                    : tx('Trascina per riordinare', 'Drag to reorder')
                }
              >
                <GripVertical className="w-4 h-4" />
              </div>
            )}
            <div
              className={`w-9 h-9 rounded-full text-white font-extrabold flex items-center justify-center text-sm shrink-0 mt-0.5 shadow-sm tabular-nums ${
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
                    disabled={isDayLocked}
                    onClick={() => onRemoveHypothesisStop(activeDay.dayNumber, stop.stopIndex)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold text-amber-950 bg-white hover:bg-amber-100 border border-amber-300 rounded-md transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                  >
                    <Undo2 className="w-3 h-3 text-amber-700" />
                    <span>{tx('Rimuovi ipotesi', 'Remove option')}</span>
                  </button>
                </div>
              )}

              {isFixedStop && fixedBooking && fixedEndTime && (
                <div className="mb-1.5 flex items-center gap-2 flex-wrap text-[11px]">
                  <span className="inline-flex items-center gap-1 font-bold text-indigo-900">
                    <Lock className="w-3 h-3 text-indigo-600 shrink-0" />
                    <span>{tx('Già prenotata · Orario fisso', 'Already booked · Fixed slot')}</span>
                  </span>
                  <span className="text-slate-300">·</span>
                  <span className="font-mono font-semibold text-indigo-800 tabular-nums">
                    {fixedBooking.startTime}–{fixedEndTime} ({fixedBooking.durationMinutes}m)
                  </span>
                  {fixedBooking.bookingNote && (
                    <>
                      <span className="text-slate-300">·</span>
                      <span className="text-indigo-800 font-medium truncate max-w-[260px]">
                        {fixedBooking.bookingNote}
                      </span>
                    </>
                  )}
                </div>
              )}

              {isFixedStop && fixedBooking && effectiveFixedConflictMins > 0 && (
                <div
                  role="alert"
                  className="mb-2 rounded-lg bg-amber-50 border border-amber-300 px-2.5 py-1.5 text-[11px] text-amber-950 flex items-start gap-1.5"
                >
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    {tx(
                      `Attenzione: arrivo stimato in ritardo di +${effectiveFixedConflictMins} min rispetto all'orario fissato (${fixedBooking.startTime}). Riduci la durata o sposta una tappa precedente.`,
                      `Heads up: estimated arrival is +${effectiveFixedConflictMins} min late for the locked time (${fixedBooking.startTime}). Shorten or move an earlier stop.`
                    )}
                  </span>
                </div>
              )}

              {/* Time, Category & Opening Hours Status */}
              <div className="flex items-center gap-2 text-xs text-slate-500 mb-1.5 flex-wrap">
                <span className="font-mono text-sm font-extrabold text-slate-950 bg-slate-100 border border-slate-200/90 px-2 py-0.5 rounded-md tabular-nums">
                  {displayArrival} – {displayDeparture}
                </span>
                {getStopCategoryBadge(stop, lang)}
                {getOpeningStatusBadge(stop, lang)}
                {!isFixedStop && isDurationLocked && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-900 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                    <Lock className="w-2.5 h-2.5 shrink-0" />
                    <span>{tx('Durata fissa', 'Fixed duration')}</span>
                  </span>
                )}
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
                    disabled={isDayLocked}
                    onClick={() => onRestoreReplacedStop(activeDay.dayNumber, stop.stopIndex)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-md transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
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

              {/* 4-Color Traffic-Light Booking Status + Confirmed "Già prenotata" Lock State */}
              {bookingInfo && v && light && primaryLink && (
                <div className="mt-2.5 space-y-2">
                  {isFixedStop && fixedBooking && fixedEndTime ? (
                    <div className="rounded-lg bg-indigo-50/75 border border-indigo-200 px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-indigo-950">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <CheckCircle2 className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                          <span className="font-bold">
                            {tx('Già prenotata', 'Already booked')}
                          </span>
                          <span className="text-indigo-300">·</span>
                          <span className="font-mono font-semibold text-indigo-900 tabular-nums">
                            {fixedBooking.dateIso} · {fixedBooking.startTime}–{fixedEndTime}
                          </span>
                        </div>
                        {fixedBooking.bookingNote && (
                          <p className="text-[11px] text-indigo-900 leading-snug">
                            <span className="font-semibold">{tx('Nota / Rif.:', 'Note / Ref.:')}</span>{' '}
                            {fixedBooking.bookingNote}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                        <a
                          href={primaryLink.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white hover:bg-blue-50 text-slate-800 hover:text-blue-700 border border-slate-200 text-[11px] font-semibold transition-colors"
                          title={primaryLink.href}
                        >
                          <Globe className="w-3 h-3 text-blue-600 shrink-0" />
                          <span>{localizePrimaryLinkLabel(primaryLink.label, lang)}</span>
                          <ExternalLink className="w-3 h-3 opacity-70 shrink-0" />
                        </a>
                        {onOpenFixedStopModal && (
                          <button
                            type="button"
                            disabled={isDayLocked}
                            onClick={() =>
                              onOpenFixedStopModal(masterPlace, {
                                dateIso: fixedBooking.dateIso,
                                startTime: fixedBooking.startTime,
                                durationMinutes: fixedBooking.durationMinutes,
                              })
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white hover:bg-indigo-100/70 text-indigo-900 border border-indigo-300 text-[11px] font-semibold cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <Pencil className="w-3 h-3" />
                            <span>{tx('Modifica', 'Edit')}</span>
                          </button>
                        )}
                        {onUnlockFixedStop && (
                          <button
                            type="button"
                            disabled={isDayLocked}
                            onClick={() => onUnlockFixedStop(stop.place.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-semibold cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <Unlock className="w-3 h-3" />
                            <span>{tx('Sblocca', 'Unlock')}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <>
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

                      {/* Unified 1-Click Booking Status Box (4 states + Already Booked lock shortcut) */}
                      <div className="rounded-lg bg-slate-50/90 border border-slate-200 px-3 py-2 space-y-2">
                        <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
                          <div className="flex items-center gap-1.5 text-[11px] text-slate-600">
                            <span className="font-bold uppercase tracking-wider text-slate-500 text-[10px]">
                              {tx('Stato prenotazione', 'Booking status')}
                            </span>
                            <span className="text-slate-300" aria-hidden="true">
                              ·
                            </span>
                            <span className="font-medium text-slate-600">{sourceBadge}</span>
                          </div>

                          <div className="flex items-center gap-2 flex-wrap">
                            <a
                              href={primaryLink.href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-white hover:bg-blue-50 text-slate-800 hover:text-blue-700 border border-slate-200 hover:border-blue-300 text-[11px] font-semibold transition-colors"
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
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold text-blue-700 hover:bg-blue-50 border border-transparent hover:border-blue-200 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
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
                        </div>

                        <div
                          className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5"
                          role="group"
                          aria-label={tx('Imposta stato prenotazione', 'Set booking status')}
                        >
                          {manualChoices.map((choice) => {
                            const isActive = v.status === choice.status;
                            return (
                              <button
                                key={choice.status}
                                type="button"
                                aria-pressed={isActive}
                                onClick={() =>
                                  onSetManualBookingStatus(
                                    stop.place,
                                    choice.status,
                                    bookingInfo.bookingLink
                                  )
                                }
                                className={`inline-flex items-center justify-center sm:justify-start gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                                  isActive
                                    ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100 hover:border-slate-300'
                                }`}
                              >
                                <span className={`w-2 h-2 rounded-full shrink-0 ${choice.dot}`} />
                                <span>{choice.label}</span>
                              </button>
                            );
                          })}
                          {onOpenFixedStopModal && (
                            <button
                              type="button"
                              disabled={isDayLocked}
                              onClick={() =>
                                onOpenFixedStopModal(masterPlace, {
                                  dateIso: activeDay.dateIso,
                                  startTime: displayArrival,
                                  durationMinutes: stop.durationMinutes,
                                })
                              }
                              className="inline-flex items-center justify-center sm:justify-start gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold border bg-white text-indigo-700 border-indigo-200 hover:bg-indigo-50 hover:border-indigo-300 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                              title={tx(
                                'Segna come Già prenotata e blocca giorno, ora e durata con eventuale nota/codice',
                                'Mark as Already booked and lock date, time, and duration with an optional note/code'
                              )}
                            >
                              <Lock className="w-3 h-3 shrink-0" />
                              <span>{tx('Fissa', 'Lock')}</span>
                            </button>
                          )}
                        </div>

                        {(v.status === 'not_needed' || v.status === 'unknown') && (
                          <p className="text-[11px] text-slate-500 leading-snug">
                            {localizeBookingReason(v.reason, lang)}
                          </p>
                        )}
                      </div>
                    </>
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

          {/* Right Controls — Logically Grouped: [Schedule: Fissa · Giorno · Durata · Ordine] | [Place: Must-see · Cambia · Cestina] | [Map Links] */}
          <div className="flex items-center justify-end gap-2 flex-wrap pt-2.5 sm:pt-0 border-t sm:border-t-0 border-slate-100 shrink-0">
            {/* Group 1: Schedule & Timing (Fissa, Giorno, Durata, Reorder) */}
            <div
              role="group"
              aria-label={tx('Programmazione tappa', 'Stop schedule')}
              className="inline-flex items-center gap-1.5 flex-wrap bg-slate-50/80 border border-slate-200/80 rounded-xl p-1"
            >
              {isFixedStop && fixedBooking ? (
                <div className="inline-flex items-center gap-1">
                  {onOpenFixedStopModal && (
                    <button
                      type="button"
                      disabled={isDayLocked}
                      onClick={() =>
                        onOpenFixedStopModal(masterPlace, {
                          dateIso: fixedBooking.dateIso,
                          startTime: fixedBooking.startTime,
                          durationMinutes: fixedBooking.durationMinutes,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border bg-indigo-600 text-white border-indigo-600 hover:bg-indigo-700 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shadow-2xs"
                      title={tx(
                        'Modifica giorno, ora, durata o nota della tappa fissata',
                        'Edit locked day, time, duration, or note'
                      )}
                    >
                      <Lock className="w-3.5 h-3.5 shrink-0" />
                      <span>{tx('Fissata', 'Locked')}</span>
                    </button>
                  )}
                  {onUnlockFixedStop && (
                    <button
                      type="button"
                      disabled={isDayLocked}
                      onClick={() => onUnlockFixedStop(stop.place.id)}
                      className="p-1.5 rounded-lg border border-indigo-200 bg-white text-indigo-700 hover:text-rose-700 hover:border-rose-200 hover:bg-rose-50 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      title={tx('Sblocca tappa (rimuovi orario fisso)', 'Unlock stop (remove fixed time)')}
                    >
                      <Unlock className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ) : (
                (onOpenFixedStopModal || onQuickLockStop) && (
                  <button
                    type="button"
                    disabled={isDayLocked}
                    onClick={() => {
                      if (onOpenFixedStopModal) {
                        onOpenFixedStopModal(masterPlace, {
                          dateIso: activeDay.dateIso,
                          startTime: displayArrival,
                          durationMinutes: stop.durationMinutes,
                        });
                      } else if (onQuickLockStop) {
                        onQuickLockStop(activeDay.dateIso, stop, displayArrival);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border bg-white text-slate-700 border-slate-200 hover:border-indigo-300 hover:text-indigo-700 hover:bg-indigo-50/70 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                    title={tx(
                      `Fissa giorno, ora specifica (${displayArrival}) e durata per questa tappa`,
                      `Lock day, specific time (${displayArrival}), and duration for this stop`
                    )}
                  >
                    <Lock className="w-3.5 h-3.5 shrink-0 text-indigo-600" />
                    <span>{tx('Fissa', 'Lock')}</span>
                  </button>
                )
              )}

              {canMoveAcrossDays && (
                <div className="relative">
                  <button
                    type="button"
                    disabled={isDayLocked}
                    onClick={() => {
                      setOpenRemoveMenuIdx(null);
                      setOpenMoveDayMenuIdx((prev) => (prev === stopIdx ? null : stopIdx));
                    }}
                    aria-expanded={openMoveDayMenuIdx === stopIdx}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap ${
                      openMoveDayMenuIdx === stopIdx
                        ? 'bg-blue-50 text-blue-700 border-blue-300'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-300'
                    }`}
                    title={tx(
                      'Sposta questa tappa in un altro giorno del viaggio',
                      'Move this stop to another day of the trip'
                    )}
                  >
                    <CalendarDays className="w-3.5 h-3.5 text-blue-600" />
                    <span>{tx('Giorno', 'Day')}</span>
                  </button>

                  {openMoveDayMenuIdx === stopIdx && !isDayLocked && (
                    <div className="absolute right-0 mt-1.5 w-64 bg-white border border-slate-200 rounded-xl shadow-lg p-1.5 z-30">
                      <div className="flex items-center justify-between px-2.5 py-1.5 border-b border-slate-100 mb-1">
                        <span className="text-[11px] font-bold text-slate-700">
                          {tx('Sposta tappa al giorno...', 'Move stop to day...')}
                        </span>
                        <button
                          type="button"
                          onClick={() => setOpenMoveDayMenuIdx(null)}
                          className="text-slate-400 hover:text-slate-700 cursor-pointer"
                          aria-label={tx('Chiudi menu', 'Close menu')}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="max-h-56 overflow-y-auto space-y-0.5">
                        {itineraries
                          .filter((d) => d.dayNumber !== activeDay.dayNumber)
                          .map((targetDay) => {
                            const targetLocked = isDayDateLocked(lockedDayDates, targetDay.dateIso);
                            return (
                              <button
                                key={`move-day-${targetDay.dayNumber}`}
                                type="button"
                                disabled={targetLocked}
                                onClick={() => {
                                  setOpenMoveDayMenuIdx(null);
                                  onMoveStopToDay(
                                    activeDay.dayNumber,
                                    stop.stopIndex,
                                    targetDay.dayNumber
                                  );
                                }}
                                className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-blue-50 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer flex items-center justify-between gap-2 text-xs"
                                title={
                                  targetLocked
                                    ? tx('Giornata bloccata', 'Locked day')
                                    : undefined
                                }
                              >
                                <span className="flex items-center gap-2 min-w-0">
                                  <span
                                    className="w-2.5 h-2.5 rounded-full shrink-0"
                                    style={{ backgroundColor: targetDay.color }}
                                  />
                                  <span className="font-bold text-slate-900">
                                    {tx('G', 'D')}
                                    {targetDay.dayNumber}
                                  </span>
                                  <span className="text-slate-600 truncate">
                                    {formatLocalizedDayLabel(
                                      targetDay.dateIso,
                                      lang,
                                      targetDay.date
                                    )}
                                  </span>
                                </span>
                                <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
                                  {targetLocked && <Lock className="w-3 h-3 text-slate-500" />}
                                  <span>{countSightseeingStops(targetDay.stops)}</span>
                                </span>
                              </button>
                            );
                          })}
                      </div>

                      <div className="border-t border-slate-100 mt-1 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMoveDayMenuIdx(null);
                            onMoveStopToAnotherDay(activeDay.dayNumber, stop.stopIndex);
                          }}
                          className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer flex items-center gap-2 text-xs font-semibold text-blue-700"
                        >
                          <ArrowRightLeft className="w-3.5 h-3.5 shrink-0" />
                          <span>{tx('Miglior giorno (auto)', 'Best day (auto)')}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Duration Control (15m minimum & step + per-stop duration lock toggle) */}
              <div
                className={`flex items-center gap-1 text-xs border px-2 py-1 rounded-lg ${
                  isDurationLocked && !isFixedStop
                    ? 'bg-amber-50/90 border-amber-300 text-amber-950'
                    : 'bg-white border-slate-200 text-slate-600'
                }`}
                title={
                  isDurationLocked && !isFixedStop
                    ? tx(
                        'Durata bloccata (min 15m, step 15m). Sblocca per modificarla.',
                        'Duration locked (min 15m, 15m step). Unlock to edit.'
                      )
                    : tx('Durata della visita (min 15m, step 15m)', 'Visit duration (min 15m, 15m step)')
                }
              >
                <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <button
                  type="button"
                  disabled={
                    isDayLocked ||
                    (!isFixedStop && isDurationLocked) ||
                    stop.durationMinutes <= 15
                  }
                  onClick={() => onAdjustDuration(activeDay.dayNumber, stop.stopIndex, -15)}
                  className="text-slate-500 hover:text-slate-900 px-1 font-bold cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                  title={tx('Riduci di 15m', 'Decrease by 15m')}
                >
                  -
                </button>
                <span className="font-mono font-bold text-slate-900 tabular-nums">
                  {stop.durationMinutes}m
                </span>
                <button
                  type="button"
                  disabled={
                    isDayLocked ||
                    (!isFixedStop && isDurationLocked) ||
                    stop.durationMinutes >= 300
                  }
                  onClick={() => onAdjustDuration(activeDay.dayNumber, stop.stopIndex, 15)}
                  className="text-slate-500 hover:text-slate-900 px-1 font-bold cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                  title={tx('Aumenta di 15m', 'Increase by 15m')}
                >
                  +
                </button>
                {!isFixedStop && onToggleLockDuration && (
                  <button
                    type="button"
                    disabled={isDayLocked}
                    onClick={() => onToggleLockDuration(stop.placeId, stop.durationMinutes)}
                    aria-pressed={isDurationLocked}
                    className={`ml-0.5 p-0.5 rounded transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                      isDurationLocked
                        ? 'text-amber-700 hover:text-amber-900 bg-amber-100/80'
                        : 'text-slate-400 hover:text-slate-800 hover:bg-slate-100'
                    }`}
                    title={
                      isDurationLocked
                        ? tx(
                            'Durata bloccata: resta invariata nelle ottimizzazioni (giorno/orario possono cambiare). Clicca per sbloccare.',
                            'Duration locked: stays fixed across optimizations (day/time may move). Click to unlock.'
                          )
                        : tx(
                            'Blocca durata di questa tappa (l’ottimizzatore manterrà esattamente questa durata)',
                            'Lock this stop duration (optimizer will keep this exact duration)'
                          )
                    }
                  >
                    {isDurationLocked ? (
                      <Lock className="w-3 h-3" />
                    ) : (
                      <Unlock className="w-3 h-3" />
                    )}
                  </button>
                )}
              </div>

              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  disabled={isDayLocked || !canMoveUp}
                  onClick={() => onMoveStop(activeDay.dayNumber, stop.stopIndex, 'up')}
                  className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:bg-slate-100 hover:border-slate-300 disabled:opacity-25 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  title={tx('Sposta su (anticipa tappa)', 'Move up (earlier)')}
                >
                  <ChevronUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={isDayLocked || !canMoveDown}
                  onClick={() => onMoveStop(activeDay.dayNumber, stop.stopIndex, 'down')}
                  className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:bg-slate-100 hover:border-slate-300 disabled:opacity-25 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  title={tx('Sposta giù (posticipa tappa)', 'Move down (later)')}
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Group 2: Place Selection & Actions (Must-see, Cambia, Cestina) */}
            <div
              role="group"
              aria-label={tx('Azioni luogo', 'Place actions')}
              className="inline-flex items-center gap-1.5 flex-wrap bg-slate-50/80 border border-slate-200/80 rounded-xl p-1"
            >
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

              <button
                type="button"
                disabled={isDayLocked || isFixedStop}
                onClick={() => {
                  setOpenRemoveMenuIdx(null);
                  setOpenMoveDayMenuIdx(null);
                  onOpenAlternativeModal(activeDay.dayNumber, stopIdx);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-slate-700 bg-white hover:bg-blue-50 hover:text-blue-700 border border-slate-200 hover:border-blue-300 disabled:opacity-35 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                title={
                  isDayLocked
                    ? tx('Giornata bloccata: sbloccala prima per sostituire tappe', 'Day is locked: unlock it first to swap stops')
                    : isFixedStop
                    ? tx(
                        'Tappa fissata: sbloccala prima per sostituirla',
                        'Locked stop: unlock it first to swap it'
                      )
                    : tx(
                        'Chiedi una proposta alternativa o scegli un altro luogo da Salvati o Google Maps',
                        'Get an alternative suggestion or pick another place from Saved Places or Google Maps'
                      )
                }
              >
                <ArrowRightLeft className="w-3.5 h-3.5 text-blue-600" />
                <span>{tx('Cambia', 'Swap')}</span>
              </button>

              <div className="relative">
                <button
                  type="button"
                  disabled={isDayLocked || isFixedStop}
                  onClick={() => {
                    setOpenMoveDayMenuIdx(null);
                    setOpenRemoveMenuIdx((prev) => (prev === stopIdx ? null : stopIdx));
                  }}
                  aria-expanded={openRemoveMenuIdx === stopIdx}
                  className={`p-1.5 rounded-lg border transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed ${
                    openRemoveMenuIdx === stopIdx
                      ? 'bg-rose-50 text-rose-600 border-rose-200'
                      : 'bg-white text-slate-500 border-slate-200 hover:text-rose-600 hover:bg-rose-50/70 hover:border-rose-200'
                  }`}
                  title={
                    isDayLocked
                      ? tx('Giornata bloccata: sbloccala prima per rimuovere tappe', 'Day is locked: unlock it first to remove stops')
                      : isFixedStop
                      ? tx(
                          'Tappa fissata: sbloccala prima per rimuoverla',
                          'Locked stop: unlock it first to remove it'
                        )
                      : tx(
                          'Rimuovi o sposta automaticamente su un altro giorno',
                          'Remove or automatically move to another day'
                        )
                  }
                >
                  <Trash2 className="w-3.5 h-3.5" />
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

            {/* Quick Map Links */}
            <div className="inline-flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  onSelectPlaceForMap(stop.place);
                  onSwitchToMap();
                }}
                className="flex items-center gap-1 px-2 py-1 text-xs font-semibold text-blue-600 hover:text-blue-800 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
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
            </div>
          </div>
        </div>
      )}

      {dropIndicator === 'after' && (
        <div className="flex items-center gap-1.5 mt-2 -mb-1 pointer-events-none" aria-hidden="true">
          <span className="w-2.5 h-2.5 rounded-full bg-blue-600 shrink-0 shadow-2xs" />
          <div className="h-0.5 flex-1 bg-blue-600 rounded-full" />
        </div>
      )}
    </div>
  );
};
