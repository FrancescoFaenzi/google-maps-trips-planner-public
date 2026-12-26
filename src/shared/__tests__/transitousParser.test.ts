import { describe, expect, it } from 'vitest';
import {
  computePolylineDistanceMeters,
  decodeEncodedPolyline,
  mapTransitousMode,
  normalizeHexWithHash,
  parseTransitousPlanResponse,
} from '../transitousParser';

function encodePolyline(points: Array<{ lat: number; lng: number }>, precision = 7): string {
  const factor = Math.pow(10, precision);
  let lastLat = 0;
  let lastLng = 0;
  let out = '';

  const encodeValue = (v: number) => {
    let s = v < 0 ? ~(v << 1) : v << 1;
    while (s >= 0x20) {
      out += String.fromCharCode((0x20 | (s & 0x1f)) + 63);
      s >>= 5;
    }
    out += String.fromCharCode(s + 63);
  };

  for (const pt of points) {
    const lat = Math.round(pt.lat * factor);
    const lng = Math.round(pt.lng * factor);
    encodeValue(lat - lastLat);
    encodeValue(lng - lastLng);
    lastLat = lat;
    lastLng = lng;
  }
  return out;
}

describe('transitousParser', () => {
  it('decodes precision 7, 6, and 5 polylines accurately', () => {
    const pts = [
      { lat: 48.8571234, lng: 2.3414567 },
      { lat: 48.8689123, lng: 2.3654321 },
      { lat: 48.8809012, lng: 2.3828901 },
    ];
    for (const prec of [7, 6, 5]) {
      const encoded = encodePolyline(pts, prec);
      const decoded = decodeEncodedPolyline(encoded, prec);
      expect(decoded).toHaveLength(3);
      const tol = Math.pow(10, -(prec - 1));
      expect(Math.abs(decoded[0].lat - pts[0].lat)).toBeLessThan(tol);
      expect(Math.abs(decoded[2].lng - pts[2].lng)).toBeLessThan(tol);
    }
  });

  it('computes polyline Haversine distance in meters', () => {
    const dist = computePolylineDistanceMeters([
      { lat: 48.8571, lng: 2.3414 },
      { lat: 48.8809, lng: 2.3828 },
    ]);
    expect(dist).toBeGreaterThan(3800);
    expect(dist).toBeLessThan(4300);
  });

  it('normalizes 6-char hex colors with leading #', () => {
    expect(normalizeHexWithHash('6e491e')).toBe('#6e491e');
    expect(normalizeHexWithHash('#FFCE00')).toBe('#FFCE00');
    expect(normalizeHexWithHash('invalid')).toBeUndefined();
  });

  it('maps Transitous modes accurately', () => {
    expect(mapTransitousMode('SUBWAY').visualMode).toBe('metro');
    expect(mapTransitousMode('BUS').visualMode).toBe('bus');
    expect(mapTransitousMode('TRAM').visualMode).toBe('tram');
    expect(mapTransitousMode('SUBURBAN').visualMode).toBe('train');
    expect(mapTransitousMode('WALK').visualMode).toBe('walk');
  });

  it('parses a real Paris Metro Line 11 itinerary with walk + subway + walk', () => {
    const walkStartPts = [
      { lat: 48.8571, lng: 2.3414 },
      { lat: 48.8584, lng: 2.347 },
    ];
    const metroPts = [
      { lat: 48.8584, lng: 2.347 },
      { lat: 48.8675, lng: 2.3638 },
      { lat: 48.8738, lng: 2.3852 },
    ];
    const walkEndPts = [
      { lat: 48.8738, lng: 2.3852 },
      { lat: 48.8809, lng: 2.3828 },
    ];

    const payload = {
      itineraries: [
        {
          duration: 1320,
          legs: [
            {
              mode: 'WALK',
              duration: 360,
              distance: 460,
              from: { name: 'START', lat: 48.8571, lon: 2.3414 },
              to: { name: 'Châtelet', lat: 48.8584, lon: 2.347 },
              legGeometry: { points: encodePolyline(walkStartPts, 7), precision: 7 },
            },
            {
              mode: 'SUBWAY',
              duration: 480,
              routeShortName: '11',
              displayName: '11',
              routeLongName: '',
              headsign: 'Rosny-Bois-Perrier',
              agencyName: 'RATP',
              routeColor: '6e491e',
              routeTextColor: 'ffffff',
              from: { name: 'Châtelet', lat: 48.8584, lon: 2.347 },
              to: { name: 'Pyrénées', lat: 48.8738, lon: 2.3852 },
              intermediateStops: [{}, {}, {}, {}, {}, {}],
              legGeometry: { points: encodePolyline(metroPts, 7), precision: 7 },
            },
            {
              mode: 'WALK',
              duration: 480,
              distance: 650,
              from: { name: 'Pyrénées', lat: 48.8738, lon: 2.3852 },
              to: { name: 'END', lat: 48.8809, lon: 2.3828 },
              legGeometry: { points: encodePolyline(walkEndPts, 7), precision: 7 },
            },
          ],
        },
      ],
    };

    const parsed = parseTransitousPlanResponse(
      payload,
      { lat: 48.8571, lng: 2.3414 },
      { lat: 48.8809, lng: 2.3828 },
      true
    );

    expect(parsed).not.toBeNull();
    expect(parsed!.hasTransitLeg).toBe(true);
    expect(parsed!.segments).toHaveLength(3);

    const metroSeg = parsed!.segments[1];
    expect(metroSeg.visualMode).toBe('metro');
    expect(metroSeg.lineShortName).toBe('11');
    expect(metroSeg.badgeLineColor).toBe('#6e491e');
    expect(metroSeg.badgeTextColor).toBe('#ffffff');
    expect(metroSeg.departureStop).toBe('Châtelet');
    expect(metroSeg.arrivalStop).toBe('Pyrénées');
    expect(metroSeg.stopCount).toBe(7);
    expect(metroSeg.distanceMeters).toBeGreaterThan(2500);
    expect(metroSeg.path).toHaveLength(3);
  });

  it('prefers direct walking paths when preferTransit is false', () => {
    const walkPts = [
      { lat: 48.8571, lng: 2.3414 },
      { lat: 48.8606, lng: 2.3376 },
    ];
    const payload = {
      direct: [
        {
          duration: 420,
          legs: [
            {
              mode: 'WALK',
              duration: 420,
              distance: 520,
              from: { name: 'START', lat: 48.8571, lon: 2.3414 },
              to: { name: 'END', lat: 48.8606, lon: 2.3376 },
              legGeometry: { points: encodePolyline(walkPts, 7), precision: 7 },
            },
          ],
        },
      ],
      itineraries: [],
    };

    const parsed = parseTransitousPlanResponse(
      payload,
      { lat: 48.8571, lng: 2.3414 },
      { lat: 48.8606, lng: 2.3376 },
      false
    );

    expect(parsed).not.toBeNull();
    expect(parsed!.hasTransitLeg).toBe(false);
    expect(parsed!.segments).toHaveLength(1);
    expect(parsed!.segments[0].visualMode).toBe('walk');
    expect(parsed!.segments[0].distanceMeters).toBe(520);
  });
});
