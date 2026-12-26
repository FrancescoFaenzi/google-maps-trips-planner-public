import { describe, expect, it } from 'vitest';
import {
  computeReadableTextColor,
  resolveTransitVehicleLabels,
} from '../utils/mapRoutes';
import {
  computeDropTargetIndex,
  moveStopToSpecificDay,
  reorderStopInDayStops,
} from '../utils/optimizer/manualOperations';
import { DayItinerary, ItineraryStop, SavedPlace, TripConfig } from '../types/trip';

function makePlace(id: string, title: string, overrides: Partial<SavedPlace> = {}): SavedPlace {
  return {
    id,
    title,
    address: `${title}, Paris`,
    lat: 48.8566 + (id.charCodeAt(id.length - 1) % 10) * 0.002,
    lng: 2.3522 + (id.charCodeAt(id.length - 1) % 10) * 0.002,
    listIds: ['l1'],
    listNames: ['Paris'],
    category: 'Sightseeing',
    role: 'attraction',
    suggestedDurationMinutes: 60,
    votes: {},
    ...overrides,
  };
}

function makeStop(
  stopIndex: number,
  place: SavedPlace,
  overrides: Partial<ItineraryStop> = {}
): ItineraryStop {
  return {
    stopIndex,
    placeId: place.id,
    place,
    arrivalTime: '09:00',
    departureTime: '10:00',
    durationMinutes: 60,
    ...overrides,
  };
}

function makeTripConfig(): TripConfig {
  return {
    title: 'Paris Test Trip',
    destination: 'Paris',
    destinationCenter: { lat: 48.8566, lng: 2.3522 },
    daysCount: 2,
    startDate: '2026-06-08', // Monday
    endDate: '2026-06-09', // Tuesday
    startTime: '09:00',
    endTime: '19:00',
    travelMode: 'TRANSIT',
    groupPace: 'moderate',
    includeLunchWindow: true,
    includeDinnerWindow: true,
  };
}

describe('Transit badge contrast and vehicle label resolution', () => {
  it('picks dark ink on bright yellow/lime line colors and white ink on dark purple/blue', () => {
    // Paris Metro 9 lime-yellow & RER C yellow
    expect(computeReadableTextColor('#D5C900')).toBe('#0F172A');
    expect(computeReadableTextColor('#F3D03E')).toBe('#0F172A');
    // Overrides failing white preferredTextColor on bright yellow
    expect(computeReadableTextColor('#F3D03E', '#FFFFFF')).toBe('#0F172A');
    // Paris Metro 4 dark purple & Transit blue
    expect(computeReadableTextColor('#BC1E7A')).toBe('#FFFFFF');
    expect(computeReadableTextColor('#2563EB')).toBe('#FFFFFF');
    // Respects WCAG-passing preferred color
    expect(computeReadableTextColor('#1E293B', '#F8FAFC')).toBe('#F8FAFC');
  });

  it('resolves explicit mode labels and compact map codes across Metro, RER, Bus, Tram, Train, S-Bahn, and Ferry', () => {
    expect(
      resolveTransitVehicleLabels({
        vehicleType: 'SUBWAY',
        vehicleName: 'Métro',
        lineShortName: '4',
        visualMode: 'metro',
        lang: 'it',
      })
    ).toEqual({ displayLabel: 'METRO', compactCode: 'M' });

    expect(
      resolveTransitVehicleLabels({
        vehicleType: 'COMMUTER_TRAIN',
        vehicleName: 'RER',
        lineName: 'RER C',
        lineShortName: 'C',
        visualMode: 'train',
        lang: 'it',
      })
    ).toEqual({ displayLabel: 'RER', compactCode: 'RER' });

    expect(
      resolveTransitVehicleLabels({
        vehicleType: 'BUS',
        lineShortName: '72',
        visualMode: 'bus',
        lang: 'it',
      })
    ).toEqual({ displayLabel: 'BUS', compactCode: 'BUS' });

    expect(
      resolveTransitVehicleLabels({
        vehicleType: 'TRAM',
        lineShortName: 'T3a',
        visualMode: 'tram',
        lang: 'en',
      })
    ).toEqual({ displayLabel: 'TRAM', compactCode: 'T' });

    expect(
      resolveTransitVehicleLabels({
        vehicleType: 'HEAVY_RAIL',
        lineShortName: 'IC 501',
        visualMode: 'train',
        lang: 'it',
      })
    ).toEqual({ displayLabel: 'TRENO', compactCode: 'TR' });

    expect(
      resolveTransitVehicleLabels({
        vehicleType: 'HEAVY_RAIL',
        lineShortName: 'IC 501',
        visualMode: 'train',
        lang: 'en',
      })
    ).toEqual({ displayLabel: 'TRAIN', compactCode: 'TR' });

    expect(
      resolveTransitVehicleLabels({
        vehicleType: 'COMMUTER_TRAIN',
        lineName: 'S-Bahn S3',
        lineShortName: 'S3',
        visualMode: 'train',
        lang: 'it',
      })
    ).toEqual({ displayLabel: 'S-BAHN', compactCode: 'S' });

    expect(
      resolveTransitVehicleLabels({
        vehicleType: 'FERRY',
        lineShortName: 'F1',
        visualMode: 'train',
        lang: 'en',
      })
    ).toEqual({ displayLabel: 'FERRY', compactCode: 'FERRY' });
  });
});

describe('Manual intra-day drag-and-drop reorder helpers', () => {
  const startStop = makeStop(1, makePlace('start', 'Hotel'), {
    anchorKind: 'morning_start',
    durationMinutes: 0,
  });
  const stopA = makeStop(2, makePlace('p1', 'Louvre'));
  const stopB = makeStop(3, makePlace('p2', 'Sainte-Chapelle'));
  const stopC = makeStop(4, makePlace('p3', 'Orsay'));
  const endStop = makeStop(5, makePlace('end', 'Hotel'), {
    anchorKind: 'evening_return',
    durationMinutes: 0,
  });
  const dayStops = [startStop, stopA, stopB, stopC, endStop];

  it('computes accurate drop target indices before and after cards', () => {
    expect(computeDropTargetIndex(1, 3, 'after')).toBe(3);
    expect(computeDropTargetIndex(1, 3, 'before')).toBe(2);
    expect(computeDropTargetIndex(3, 1, 'before')).toBe(1);
    expect(computeDropTargetIndex(3, 1, 'after')).toBe(2);
    // Adjacent no-ops resolve to original index
    expect(computeDropTargetIndex(1, 2, 'before')).toBe(1);
    expect(computeDropTargetIndex(2, 1, 'after')).toBe(2);
  });

  it('reorders arbitrary stops while strictly pinning morning_start and evening_return anchors', () => {
    // Move Orsay (idx 3) to before Louvre (idx 1)
    const movedUp = reorderStopInDayStops(dayStops, 3, 1);
    expect(movedUp?.map((s) => s.placeId)).toEqual(['start', 'p3', 'p1', 'p2', 'end']);

    // Attempt to move Louvre (idx 1) above morning_start (idx 0) -> clamps to idx 1 (no-op)
    expect(reorderStopInDayStops(dayStops, 1, 0)).toBeNull();

    // Attempt to move Louvre (idx 1) past evening_return (idx 4) -> clamps to idx 3 (before end)
    const movedToEnd = reorderStopInDayStops(dayStops, 1, 4);
    expect(movedToEnd?.map((s) => s.placeId)).toEqual(['start', 'p2', 'p3', 'p1', 'end']);

    // Cannot drag pinned morning_start or evening_return
    expect(reorderStopInDayStops(dayStops, 0, 2)).toBeNull();
    expect(reorderStopInDayStops(dayStops, 4, 2)).toBeNull();
  });
});

describe('Cross-day stop move with out-of-hours conflict detection and 1-click force override', () => {
  const config = makeTripConfig();

  // Museum closed on Tuesday (day 2, weekday = 2), open Monday (weekday = 1) 09:00-18:00
  const tuesdayClosedMuseum = makePlace('mus1', 'Musée du Louvre', {
    openingPeriods: [
      {
        openDay: 1,
        openMinutes: 9 * 60,
        closeDay: 1,
        closeMinutes: 18 * 60,
      },
    ],
  });

  const alwaysOpenPark = makePlace('park1', 'Jardin du Luxembourg');
  const day2Cafe = makePlace('cafe1', 'Café de Flore');

  const day1: DayItinerary = {
    dayNumber: 1,
    title: 'Giorno 1',
    date: 'Lun 8 Giu',
    dateIso: '2026-06-08',
    weekday: 1,
    color: '#2563EB',
    stops: [
      makeStop(1, tuesdayClosedMuseum),
      makeStop(2, alwaysOpenPark),
    ],
    totalDistanceMeters: 1000,
    totalDurationMinutes: 15,
    startTime: '09:00',
    endTime: '11:15',
  };

  const day2: DayItinerary = {
    dayNumber: 2,
    title: 'Giorno 2',
    date: 'Mar 9 Giu',
    dateIso: '2026-06-09',
    weekday: 2,
    color: '#059669',
    stops: [makeStop(1, day2Cafe)],
    totalDistanceMeters: 0,
    totalDurationMinutes: 0,
    startTime: '09:00',
    endTime: '10:00',
  };

  it('moves an open stop cleanly to the chosen target day and leaves a reversible ghost card', () => {
    const res = moveStopToSpecificDay({
      itineraries: [day1, day2],
      sourceDayNumber: 1,
      stopIndex: 2, // alwaysOpenPark
      targetDayNumber: 2,
      config,
    });

    expect(res.status).toBe('moved');
    expect(res.nextItineraries).toBeDefined();
    const nextDay1 = res.nextItineraries![0];
    const nextDay2 = res.nextItineraries![1];
    expect(nextDay1.stops[1].removedState?.reason).toBe('moved_to_day');
    expect(nextDay1.stops[1].removedState?.targetDayNumber).toBe(2);
    expect(nextDay2.stops.some((s) => !s.removedState && s.placeId === 'park1')).toBe(true);
  });

  it('returns an out-of-hours conflict when forceOverride is false, and succeeds when confirmed with forceOverride: true', () => {
    const blocked = moveStopToSpecificDay({
      itineraries: [day1, day2],
      sourceDayNumber: 1,
      stopIndex: 1, // tuesdayClosedMuseum
      targetDayNumber: 2,
      config,
      forceOverride: false,
    });

    expect(blocked.status).toBe('conflict');
    expect(blocked.violation?.placeTitle).toBe('Musée du Louvre');
    expect(blocked.violationDayNumber).toBe(2);

    const forced = moveStopToSpecificDay({
      itineraries: [day1, day2],
      sourceDayNumber: 1,
      stopIndex: 1,
      targetDayNumber: 2,
      config,
      forceOverride: true,
    });

    expect(forced.status).toBe('moved');
    expect(forced.nextItineraries![0].stops[0].removedState?.reason).toBe('moved_to_day');
    const movedInDay2 = forced.nextItineraries![1].stops.find(
      (s) => !s.removedState && s.placeId === 'mus1'
    );
    expect(movedInDay2).toBeDefined();
    expect(movedInDay2?.openingStatus).toBe('closed');
  });

  it('reports already_present when moving a stop to a day that already contains it actively', () => {
    const day2WithPark: DayItinerary = {
      ...day2,
      stops: [...day2.stops, makeStop(2, alwaysOpenPark)],
    };

    const res = moveStopToSpecificDay({
      itineraries: [day1, day2WithPark],
      sourceDayNumber: 1,
      stopIndex: 2,
      targetDayNumber: 2,
      config,
    });

    expect(res.status).toBe('already_present');
  });
});
