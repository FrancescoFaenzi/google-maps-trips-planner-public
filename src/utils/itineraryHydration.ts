import { DayItinerary, ItineraryStop, SavedPlace } from '../types/trip';

/**
 * Checks whether two SavedPlace snapshots have identical hydrated live metadata.
 */
function hasSameLiveFields(a: SavedPlace, b: SavedPlace): boolean {
  return (
    a.votes === b.votes &&
    a.role === b.role &&
    a.userRoleOverride === b.userRoleOverride &&
    a.rating === b.rating &&
    a.userRatingsTotal === b.userRatingsTotal &&
    a.googlePlaceId === b.googlePlaceId &&
    a.openingPeriods === b.openingPeriods &&
    a.openingHoursText === b.openingHoursText &&
    a.isOpen24Hours === b.isOpen24Hours &&
    a.businessStatus === b.businessStatus &&
    a.websiteUrl === b.websiteUrl &&
    a.googleMapsUrl === b.googleMapsUrl &&
    a.isReservable === b.isReservable &&
    a.priceLevel === b.priceLevel &&
    a.servesVegetarianFood === b.servesVegetarianFood &&
    a.primaryPlaceType === b.primaryPlaceType &&
    a.googlePlaceTypes === b.googlePlaceTypes &&
    a.bookingVerification === b.bookingVerification &&
    a.isEnriched === b.isEnriched &&
    a.enrichedAt === b.enrichedAt
  );
}

function buildHydratedPlace(base: SavedPlace, live: SavedPlace): SavedPlace {
  const next: SavedPlace = {
    ...base,
    votes: live.votes,
    role: live.role,
    userRoleOverride: live.userRoleOverride,
    rating: live.rating ?? base.rating,
    userRatingsTotal: live.userRatingsTotal ?? base.userRatingsTotal,
    googlePlaceId: live.googlePlaceId ?? base.googlePlaceId,
    openingPeriods: live.openingPeriods ?? base.openingPeriods,
    openingHoursText: live.openingHoursText ?? base.openingHoursText,
    isOpen24Hours: live.isOpen24Hours ?? base.isOpen24Hours,
    businessStatus: live.businessStatus ?? base.businessStatus,
    websiteUrl: live.websiteUrl ?? base.websiteUrl,
    googleMapsUrl: live.googleMapsUrl ?? base.googleMapsUrl,
    isReservable: live.isReservable ?? base.isReservable,
    priceLevel: live.priceLevel ?? base.priceLevel,
    servesVegetarianFood: live.servesVegetarianFood ?? base.servesVegetarianFood,
    primaryPlaceType: live.primaryPlaceType ?? base.primaryPlaceType,
    googlePlaceTypes: live.googlePlaceTypes ?? base.googlePlaceTypes,
    bookingVerification: live.bookingVerification ?? base.bookingVerification,
    isEnriched: live.isEnriched ?? base.isEnriched,
    enrichedAt: live.enrichedAt ?? base.enrichedAt,
  };
  return hasSameLiveFields(base, next) ? base : next;
}

/**
 * Hydrates a single DayItinerary snapshot (e.g. loaded from SavedTrips/SavedDays)
 * against the canonical live `placesById` catalog map (R3-ARC-1).
 */
export function hydrateDayWithCatalog(
  day: DayItinerary,
  placesById: Map<string, SavedPlace>
): DayItinerary {
  if (placesById.size === 0) return day;
  return {
    ...day,
    stops: day.stops.map((stop) => {
      if (stop.anchorKind) return stop;
      const live = placesById.get(stop.placeId);
      if (!live) return stop;
      const merged = buildHydratedPlace(stop.place, live);
      return merged === stop.place ? stop : { ...stop, place: merged };
    }),
  };
}

/**
 * Hydrates an array of DayItinerary snapshots against a pre-built `placesById` map.
 */
export function hydrateDaysWithCatalog(
  days: DayItinerary[],
  placesById: Map<string, SavedPlace>
): DayItinerary[] {
  if (days.length === 0 || placesById.size === 0) return days;
  return days.map((day) => hydrateDayWithCatalog(day, placesById));
}

/**
 * Reference-stable itinerary hydration (NEW-PRF-1 & ARC-3):
 * Hydrates itinerary stops from the single-source-of-truth `placesById` map while
 * preserving exact object/array identity (`===`) whenever no place actually referenced
 * in the itinerary changed. This eliminates cascading re-renders & route recalculations
 * in MapView and TripPlannerView when voting on or enriching unassigned places.
 */
export function hydrateItinerariesStable(
  itineraries: DayItinerary[],
  placesById: Map<string, SavedPlace>,
  prevHydrated?: DayItinerary[] | null
): DayItinerary[] {
  if (itineraries.length === 0 || placesById.size === 0) return itineraries;

  const prevCanReuse =
    Array.isArray(prevHydrated) && prevHydrated.length === itineraries.length;

  let anyDayChanged = !prevCanReuse;

  const nextDays = itineraries.map((day, dIdx) => {
    const prevDay = prevCanReuse ? prevHydrated[dIdx] : undefined;
    const prevDaySameSkeleton =
      Boolean(prevDay) &&
      prevDay!.dayNumber === day.dayNumber &&
      prevDay!.dateIso === day.dateIso &&
      prevDay!.startTime === day.startTime &&
      prevDay!.endTime === day.endTime &&
      prevDay!.title === day.title &&
      prevDay!.totalDistanceMeters === day.totalDistanceMeters &&
      prevDay!.totalDurationMinutes === day.totalDurationMinutes &&
      prevDay!.stops.length === day.stops.length;

    let anyStopChanged = !prevDaySameSkeleton;

    const nextStops: ItineraryStop[] = day.stops.map((stop, sIdx) => {
      const prevStop = prevDaySameSkeleton ? prevDay!.stops[sIdx] : undefined;

      if (stop.anchorKind) {
        if (prevStop === stop) return prevStop;
        anyStopChanged = true;
        return stop;
      }

      const live = placesById.get(stop.placeId);
      if (!live) {
        if (prevStop === stop) return prevStop;
        anyStopChanged = true;
        return stop;
      }

      const mergedPlace = buildHydratedPlace(stop.place, live);

      // Reuse previous hydrated stop reference if the stop skeleton and hydrated place fields are identical
      if (
        prevStop &&
        prevStop.placeId === stop.placeId &&
        prevStop.arrivalTime === stop.arrivalTime &&
        prevStop.departureTime === stop.departureTime &&
        prevStop.durationMinutes === stop.durationMinutes &&
        prevStop.removedState === stop.removedState &&
        prevStop.replacedOriginal === stop.replacedOriginal &&
        prevStop.transitFromPrevious === stop.transitFromPrevious &&
        prevStop.openingStatus === stop.openingStatus &&
        prevStop.openingSummary === stop.openingSummary &&
        hasSameLiveFields(prevStop.place, mergedPlace)
      ) {
        return prevStop;
      }

      anyStopChanged = true;
      return mergedPlace === stop.place ? stop : { ...stop, place: mergedPlace };
    });

    if (!anyStopChanged && prevDay) {
      return prevDay;
    }

    anyDayChanged = true;
    return { ...day, stops: nextStops };
  });

  if (!anyDayChanged && prevHydrated) {
    return prevHydrated;
  }

  return nextDays;
}
