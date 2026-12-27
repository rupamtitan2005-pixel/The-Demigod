export interface LatLngPoint {
  lat: number;
  lng: number;
}

export function isValidLatLng(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export function decimalToDMS(value: number, axis: 'lat' | 'lng'): string {
  const hemisphere =
    axis === 'lat' ? (value >= 0 ? 'N' : 'S') : value >= 0 ? 'E' : 'W';
  const abs = Math.abs(value);
  const degrees = Math.floor(abs);
  const minutesFloat = (abs - degrees) * 60;
  const minutes = Math.floor(minutesFloat);
  const seconds = (minutesFloat - minutes) * 60;
  return `${degrees}° ${String(minutes).padStart(2, '0')}' ${seconds
    .toFixed(2)
    .padStart(5, '0')}" ${hemisphere}`;
}

export function dmsToDecimal(
  degrees: number,
  minutes: number,
  seconds: number,
  hemisphere: 'N' | 'S' | 'E' | 'W'
): number {
  const sign = hemisphere === 'S' || hemisphere === 'W' ? -1 : 1;
  const result = sign * (Math.abs(degrees) + Math.abs(minutes) / 60 + Math.abs(seconds) / 3600);
  return Number(result.toFixed(6));
}

export function formatCoordPair(lat: number, lng: number): string {
  const latStr = `${Math.abs(lat).toFixed(4)}° ${lat >= 0 ? 'N' : 'S'}`;
  const lngStr = `${Math.abs(lng).toFixed(4)}° ${lng >= 0 ? 'E' : 'W'}`;
  return `${latStr}, ${lngStr}`;
}

/**
 * Generates a compact Maidenhead/grid reference for quick field notation.
 */
export function toGridLocator(lat: number, lng: number): string {
  const clampedLat = Math.max(-89.9999, Math.min(89.9999, lat));
  const normalizedLng = ((((lng + 180) % 360) + 360) % 360);
  const adjLat = clampedLat + 90;

  const upper = 'ABCDEFGHIJKLMNOPQRSTUVWX';
  const lower = 'abcdefghijklmnopqrstuvwx';

  const fieldLng = Math.floor(normalizedLng / 20);
  const fieldLat = Math.floor(adjLat / 10);
  const squareLng = Math.floor((normalizedLng % 20) / 2);
  const squareLat = Math.floor(adjLat % 10);
  const subLng = Math.floor(((normalizedLng % 2) / 2) * 24);
  const subLat = Math.floor((adjLat % 1) * 24);

  return `${upper[fieldLng]}${upper[fieldLat]}${squareLng}${squareLat}${lower[subLng]}${lower[subLat]}`;
}

export function haversineDistanceKm(a: LatLngPoint, b: LatLngPoint): number {
  const R = 6371.0088;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinHalfLat = Math.sin(dLat / 2);
  const sinHalfLng = Math.sin(dLng / 2);
  const h =
    sinHalfLat * sinHalfLat +
    Math.cos(lat1) * Math.cos(lat2) * sinHalfLng * sinHalfLng;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
  return Number((R * c).toFixed(2));
}

export function initialBearingDeg(a: LatLngPoint, b: LatLngPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const dLng = toRad(b.lng - a.lng);

  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  const brng = (toDeg(Math.atan2(y, x)) + 360) % 360;
  return Number(brng.toFixed(1));
}

export function compassDirection(degrees: number): string {
  const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const normalized = ((degrees % 360) + 360) % 360;
  const idx = Math.round(normalized / 22.5) % 16;
  return dirs[idx];
}

export function midpointLatLng(a: LatLngPoint, b: LatLngPoint): LatLngPoint {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const lat1 = toRad(a.lat);
  const lng1 = toRad(a.lng);
  const lat2 = toRad(b.lat);
  const dLng = toRad(b.lng - a.lng);

  const bx = Math.cos(lat2) * Math.cos(dLng);
  const by = Math.cos(lat2) * Math.sin(dLng);
  const lat3 = Math.atan2(
    Math.sin(lat1) + Math.sin(lat2),
    Math.sqrt((Math.cos(lat1) + bx) * (Math.cos(lat1) + bx) + by * by)
  );
  const lng3 = lng1 + Math.atan2(by, Math.cos(lat1) + bx);
  return {
    lat: Number(toDeg(lat3).toFixed(5)),
    lng: Number(toDeg(lng3).toFixed(5)),
  };
}

/**
 * Projects a destination point given start coordinates, bearing, and distance in km.
 */
export function projectPosition(
  start: LatLngPoint,
  bearingDeg: number,
  distanceKm: number
): LatLngPoint {
  const R = 6371.0088;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const distRatio = distanceKm / R;
  const brngRad = toRad(bearingDeg);
  const lat1 = toRad(start.lat);
  const lng1 = toRad(start.lng);

  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(distRatio) +
      Math.cos(lat1) * Math.sin(distRatio) * Math.cos(brngRad)
  );
  const lng2 =
    lng1 +
    Math.atan2(
      Math.sin(brngRad) * Math.sin(distRatio) * Math.cos(lat1),
      Math.cos(distRatio) - Math.sin(lat1) * Math.sin(lat2)
    );

  return {
    lat: Number(toDeg(lat2).toFixed(5)),
    lng: Number(((((toDeg(lng2) + 540) % 360) - 180)).toFixed(5)),
  };
}
