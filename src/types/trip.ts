export type PlaceCategory =
  | 'Sightseeing'
  | 'Food & Drink'
  | 'Culture & Museum'
  | 'Nature & Outdoors'
  | 'Shopping & Nightlife'
  | 'Cafe & Bakery'
  | 'Viewpoint'
  | 'Other';

export type GoogleListType = 'favorite' | 'want_to_go' | 'starred' | 'custom';

export type PlaceIconType =
  | 'heart'
  | 'flag'
  | 'star'
  | 'burger'
  | 'croissant'
  | 'wine'
  | 'meat'
  | 'coffee'
  | 'camera'
  | 'museum'
  | 'bookmark'
  | 'hotel'
  | 'barber'
  | 'pet'
  | 'gear'
  | 'bag';

export type PlaceRole =
  | 'attraction'
  | 'food'
  | 'lodging'
  | 'logistics'
  | 'utility';

export type TravelDiscoveryMode =
  | 'discover_new'
  | 'balanced'
  | 'favorites_first';

export type OpeningStatus = 'open' | 'closed' | 'unknown';

export interface OpeningPeriod {
  openDay: number; // 0 = Sunday .. 6 = Saturday
  openMinutes: number; // 0 .. 1439
  closeDay?: number;
  closeMinutes?: number;
}

export interface BoundingBox {
  north: number;
  south: number;
  east: number;
  west: number;
}

export interface MapListSource {
  id: string;
  label: string;
  url?: string;
  sourceType: 'shared_url' | 'takeout_json';
  listType: GoogleListType;
  defaultRole: PlaceRole;
  defaultCategory: PlaceCategory;
  defaultIcon: PlaceIconType;
  color: string;
  enabled: boolean;
  isDefault?: boolean;
  lastSyncedAt?: string;
  itemCount: number;
  reportedTotal?: number;
  remoteName?: string;
  syncStatus?: 'idle' | 'syncing' | 'synced' | 'error';
  syncError?: string;
}

export type BookingStatusLevel = 'mandatory' | 'recommended' | 'not_needed' | 'unknown';

export interface BookingVerification {
  status: BookingStatusLevel;
  reason: string;
  bookingUrl?: string;
  sourceDomain?: string;
  source: 'website_check' | 'places_api' | 'manual';
  verifiedAt: string;
}

export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface MustSeeWarning {
  placeId: string;
  title: string;
  reason: string;
}

export interface SavedPlace {
  id: string;
  title: string;
  address: string;
  lat: number;
  lng: number;
  category: PlaceCategory;
  role: PlaceRole;
  rating?: number;
  userRatingsTotal?: number;
  priceLevel?: number;
  servesVegetarianFood?: boolean;
  primaryPlaceType?: string;
  googlePlaceTypes?: string[];
  googleMapsUrl?: string;
  websiteUrl?: string;
  isReservable?: boolean;
  note?: string;
  photoUrl?: string;
  suggestedDurationMinutes?: number;
  votes: Record<string, 'yes' | 'no' | 'neutral'>;
  tags?: string[];
  isCustomAdded?: boolean;
  listType?: GoogleListType;
  customIcon?: PlaceIconType;
  // Real Google Maps multi-list metadata
  listIds: string[];
  listNames: string[];
  kgId?: string;
  savedAt?: string;
  countryCode?: string;
  // On-demand / automatic Places API (New) enrichment (with 14-day local cache TTL)
  googlePlaceId?: string;
  openingHoursText?: string[];
  openingPeriods?: OpeningPeriod[];
  isOpen24Hours?: boolean;
  businessStatus?: string;
  isEnriched?: boolean;
  enrichedAt?: string;
  // Verified advance booking metadata (cached 14 days)
  bookingVerification?: BookingVerification;
  // Takeout recovery metadata
  needsGeocoding?: boolean;
  rawQuery?: string;
  userRoleOverride?: boolean;
}

export interface DestinationCluster {
  id: string;
  name: string;
  countryHint: string;
  center: { lat: number; lng: number };
  bounds: BoundingBox;
  placeCount: number;
  touristCount: number;
  foodCount: number;
  wantToGoCount: number;
  favoriteCount: number;
  spreadKm: number;
  recommendedAreaType: 'city' | 'region' | 'country';
  recommendedDays: number;
  topListBreakdown: Record<string, number>;
}

export type TravelPace = 'relaxed' | 'moderate' | 'packed';
export type BudgetTier = '$' | '$$' | '$$$';
export type TravelMode = 'HYBRID' | 'WALK' | 'DRIVE' | 'TRANSIT';

export type HybridTransportOption =
  | 'walk'
  | 'metro'
  | 'taxi'
  | 'train'
  | 'rent_car'
  | 'private_car'
  | 'airplane';

export type SpecificTransitMode =
  | 'WALK'
  | 'METRO'
  | 'TAXI'
  | 'TRAIN'
  | 'RENT_CAR'
  | 'PRIVATE_CAR'
  | 'AIRPLANE'
  | 'DRIVE'
  | 'TRANSIT';

export interface GroupMember {
  id: string;
  name: string;
  avatarColor: string;
  role: 'Leader' | 'Traveler';
  pace: TravelPace;
  budget: BudgetTier;
  dietary: string[];
  interests: PlaceCategory[];
  mustSeePlaceIds: string[];
}

export interface DailyPaceConfig {
  museumsPerDay: number;
  monumentsPerDay: number;
  restaurantsPerDay: number;
  cafesPerDay: number;
  barsPerDay: number;
  shopsPerDay: number;
  naturePerDay: number;
}

export type AnchorSelectionSource = 'places' | 'saved' | 'map_click';

export type AnchorStopKind = 'morning_start' | 'midday_break' | 'evening_return';

export interface AnchorLocation {
  label: string;
  address: string;
  lat: number;
  lng: number;
  googlePlaceId?: string;
  savedPlaceId?: string;
  googleMapsUrl?: string;
  source: AnchorSelectionSource;
}

export interface MiddayBreakConfig {
  enabled?: boolean;
  targetTime?: string; // HH:MM, e.g. "15:00"
  durationMinutes?: number; // e.g. 60
  /** undefined = inherit base; null = clear custom override (use base); AnchorLocation = custom location */
  location?: AnchorLocation | null;
}

export interface DailyAnchorsConfig {
  /** Single default base (hotel/home). undefined = inherit global in day override; null = explicitly cleared */
  baseLocation?: AnchorLocation | null;
  /** Whether morning departure anchor is active (defaults true when base or start location exists) */
  startEnabled?: boolean;
  /** undefined = inherit; null = use base; AnchorLocation = custom morning start */
  startLocation?: AnchorLocation | null;
  /** Optional midday break / return to base */
  middayBreak?: MiddayBreakConfig;
  /** Whether evening return anchor is active (defaults true when base or end location exists) */
  endEnabled?: boolean;
  /** undefined = inherit; null = use base; AnchorLocation = custom evening return */
  endLocation?: AnchorLocation | null;
}

export interface DayOverrideConfig {
  dailyPaceConfig?: DailyPaceConfig;
  groupPace?: TravelPace;
  startTime?: string;
  endTime?: string;
  travelMode?: TravelMode;
  allowedTransitOptions?: HybridTransportOption[];
  includeBreakfastWindow?: boolean;
  includeLunchWindow?: boolean;
  includeAperitivoWindow?: boolean;
  includeDinnerWindow?: boolean;
  dailyAnchors?: DailyAnchorsConfig;
  variationSeed?: number;
}

export interface FixedStopBooking {
  placeId: string;
  /** Real calendar date anchor (YYYY-MM-DD) independent of relative day index */
  dateIso: string;
  /** Locked arrival/start clock time (HH:MM) */
  startTime: string;
  /** Locked stop duration in minutes (15..480) */
  durationMinutes: number;
  /** Optional booking confirmation code, ticket ref, or short note */
  bookingNote?: string;
  /** ISO timestamp when locked or last edited */
  lockedAt: string;
  /** Fallback place snapshot so fixed bookings survive list/area filters and reloads */
  placeSnapshot: SavedPlace;
}

export interface TripConfig {
  title: string;
  destination: string;
  destinationCenter: { lat: number; lng: number };
  destinationBounds?: BoundingBox;
  customPolygon?: LatLngPoint[];
  areaType?: 'city' | 'region' | 'country';
  daysCount: number;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  startTime: string;
  endTime: string;
  travelMode: TravelMode;
  allowedTransitOptions?: HybridTransportOption[];
  groupPace: TravelPace;
  dailyPaceConfig?: DailyPaceConfig;
  discoveryMode?: TravelDiscoveryMode;
  enabledListIds?: string[];
  variationSeed?: number;
  includeBreakfastWindow?: boolean;
  includeLunchWindow: boolean;
  includeAperitivoWindow?: boolean;
  includeDinnerWindow: boolean;
  dailyAnchors?: DailyAnchorsConfig;
  /** Place IDs reversibly removed from the whole trip via timeline actions */
  excludedPlaceIds?: string[];
  /** User-confirmed / booked stops locked to an exact calendar date, start time, and duration */
  fixedStops?: FixedStopBooking[];
  /** Real calendar dates (YYYY-MM-DD) whose entire itinerary day is locked against optimizations and manual edits */
  lockedDayDates?: string[];
  /** Per-place locked visit duration in minutes (multiples of 15, >= 15) preserved across optimizations */
  lockedStopDurations?: Record<string, number>;
  dayOverrides?: Record<string, DayOverrideConfig>; // keyed by dateIso (YYYY-MM-DD)
}

export interface TransitInfo {
  distanceMeters: number;
  durationMinutes: number;
  mode: SpecificTransitMode;
  modeLabel: string;
  formattedDistance: string;
  formattedDuration: string;
  details?: string;
}

export type StopRemovalReason = 'removed_from_trip' | 'moved_to_day' | 'cancelled_break';

export interface StopRemovedState {
  reason: StopRemovalReason;
  removedAt: string;
  targetDayNumber?: number;
  targetDayDateIso?: string;
  originalDurationMinutes?: number;
}

export interface StopReplacedOriginal {
  placeId: string;
  place: SavedPlace;
  durationMinutes: number;
  dwellRationale?: string;
  mealSlot?: 'breakfast' | 'lunch' | 'aperitivo' | 'dinner';
  replacedAt: string;
}

export interface ItineraryStop {
  stopIndex: number;
  placeId: string;
  place: SavedPlace;
  arrivalTime: string;
  departureTime: string;
  durationMinutes: number;
  dwellRationale?: string;
  mealSlot?: 'breakfast' | 'lunch' | 'aperitivo' | 'dinner';
  anchorKind?: AnchorStopKind;
  removedState?: StopRemovedState;
  replacedOriginal?: StopReplacedOriginal;
  transitFromPrevious?: TransitInfo;
  userCustomNote?: string;
  openingStatus?: OpeningStatus;
  openingSummary?: string;
  /** True when user explicitly picked this place from the "Ipotesi senza orari ufficiali" box */
  isHypothesis?: boolean;
  /** Optional title of the stop whose time slot this hypothesis overlaps with */
  overlapsWithStopTitle?: string;
  /** Present when this stop is locked/booked to a fixed calendar date, start time, and duration */
  fixedBooking?: FixedStopBooking;
  /** Positive minutes by which the preceding stop + transit overflows this fixed stop's startTime */
  fixedConflictMinutes?: number;
}

export interface DayItinerary {
  dayNumber: number;
  date: string;
  dateIso: string; // YYYY-MM-DD
  weekday: number; // 0 = Sun .. 6 = Sat
  title: string;
  color: string;
  stops: ItineraryStop[];
  totalDistanceMeters: number;
  totalDurationMinutes: number;
  startTime: string;
  endTime: string;
  targetStartTime?: string;
  targetEndTime?: string;
  trimmedStopsCount?: number;
  isCustomized?: boolean;
  effectiveTravelMode?: TravelMode;
}

export interface SavedTripSnapshot {
  id: string;
  name: string;
  savedAt: string;
  note?: string;
  destination: string;
  startDate: string;
  endDate: string;
  daysCount: number;
  tripConfig: TripConfig;
  itineraries: DayItinerary[];
}

export interface SavedDaySnapshot {
  id: string;
  name: string;
  savedAt: string;
  note?: string;
  destination: string;
  sourceDateIso: string;
  originalDayNumber: number;
  day: DayItinerary;
  dayOverride?: DayOverrideConfig;
}

export interface SavedGroupSnapshot {
  id: string;
  name: string;
  savedAt: string;
  note?: string;
  members: GroupMember[];
}
