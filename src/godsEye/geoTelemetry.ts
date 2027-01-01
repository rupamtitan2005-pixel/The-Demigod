/**
 * @module godsEye/geoTelemetry
 * Pure geospatial math powering the authentic Keyhole Intel HUD, keyless
 * coordinate/geo: search parser, Scene Director keyframe tour interpolation,
 * and shareable URL hash serialization — inspired by bilawalsidhu/gods-eye-view.
 */

import type { GodEyeSensorStyle } from './sensorWarp';

export type GodEyeHudStyle = 'dual-reg' | 'vault' | 'dual-bezel' | 'classic';
export type GodEyeHudVariant = 'tactical' | 'minimal' | 'clean';

export interface SceneShot {
  id: string;
  label: string;
  lat: number;
  lon: number;
  distance: number;
  sensorStyle: GodEyeSensorStyle;
  hudStyle: GodEyeHudStyle;
  holdSec: number;
}

export interface GodEyeShareState {
  lat: number;
  lon: number;
  distance: number;
  style: GodEyeSensorStyle;
  hudStyle: GodEyeHudStyle;
  hudVariant: GodEyeHudVariant;
  scope: boolean;
  sonar: boolean;
  det: boolean;
}

const UTM_LAT_BANDS = 'CDEFGHJKLMNPQRSTUVWX';
const COL_LETTERS = ['ABCDEFGH', 'JKLMNPQR', 'STUVWXYZ'];
const ROW_LETTERS = ['ABCDEFGHJKLMNPQRSTUV', 'FGHJKLMNPQRSTUVABCDE'];

/**
 * Convert WGS84 latitude/longitude into a genuine 10m-precision MGRS string
 * (matching the original IntelHudView readout format, e.g. `35T PK 3482 1294`).
 */
export function latLonToMgrs(latDeg: number, lonDeg: number, precisionDigits = 4): string {
  const lat = Math.max(-80, Math.min(84, latDeg));
  const lon = ((((lonDeg + 180) % 360) + 360) % 360) - 180;

  // UTM zone number (with Norway / Svalbard exceptions omitted only at extremes)
  let zone = Math.floor((lon + 180) / 6) + 1;
  if (lat >= 56 && lat < 64 && lon >= 3 && lon < 12) zone = 32;
  if (lat >= 72 && lat < 84) {
    if (lon >= 0 && lon < 9) zone = 31;
    else if (lon >= 9 && lon < 21) zone = 33;
    else if (lon >= 21 && lon < 33) zone = 35;
    else if (lon >= 33 && lon < 42) zone = 37;
  }

  const bandIdx = Math.max(0, Math.min(UTM_LAT_BANDS.length - 1, Math.floor((lat + 80) / 8)));
  const band = UTM_LAT_BANDS[bandIdx];

  // WGS84 Transverse Mercator projection
  const a = 6378137.0;
  const eccSq = 0.00669437999014;
  const k0 = 0.9996;
  const lonOrigin = (zone - 1) * 6 - 180 + 3;
  const latRad = (lat * Math.PI) / 180;
  const lonRad = ((lon - lonOrigin) * Math.PI) / 180;

  const eccPrimeSq = eccSq / (1 - eccSq);
  const sinLat = Math.sin(latRad);
  const cosLat = Math.cos(latRad);
  const tanLat = Math.tan(latRad);

  const N = a / Math.sqrt(1 - eccSq * sinLat * sinLat);
  const T = tanLat * tanLat;
  const C = eccPrimeSq * cosLat * cosLat;
  const A = cosLat * lonRad;

  const M =
    a *
    ((1 - eccSq / 4 - (3 * eccSq * eccSq) / 64 - (5 * eccSq * eccSq * eccSq) / 256) * latRad -
      ((3 * eccSq) / 8 + (3 * eccSq * eccSq) / 32 + (45 * eccSq * eccSq * eccSq) / 1024) *
        Math.sin(2 * latRad) +
      ((15 * eccSq * eccSq) / 256 + (45 * eccSq * eccSq * eccSq) / 1024) * Math.sin(4 * latRad) -
      ((35 * eccSq * eccSq * eccSq) / 3072) * Math.sin(6 * latRad));

  let easting =
    k0 *
      N *
      (A +
        ((1 - T + C) * A * A * A) / 6 +
        ((5 - 18 * T + T * T + 72 * C - 58 * eccPrimeSq) * Math.pow(A, 5)) / 120) +
    500000.0;
  let northing =
    k0 *
    (M +
      N *
        tanLat *
        ((A * A) / 2 +
          ((5 - T + 9 * C + 4 * C * C) * Math.pow(A, 4)) / 24 +
          ((61 - 58 * T + T * T + 600 * C - 330 * eccPrimeSq) * Math.pow(A, 6)) / 720));
  if (lat < 0) northing += 10000000.0;

  easting = Math.max(0, Math.min(999999, Math.floor(easting)));
  northing = Math.max(0, Math.min(9999999, Math.floor(northing)));

  const setNum = (zone - 1) % 6;
  const colIdx = Math.max(0, Math.min(7, Math.floor(easting / 100000) - 1));
  const col = COL_LETTERS[setNum % 3][colIdx] || 'A';
  const rowIdx = Math.floor(northing / 100000) % 20;
  const row = ROW_LETTERS[setNum % 2][rowIdx] || 'A';

  const eMod = String(easting % 100000).padStart(5, '0').slice(0, precisionDigits);
  const nMod = String(northing % 100000).padStart(5, '0').slice(0, precisionDigits);
  return `${String(zone).padStart(2, '0')}${band} ${col}${row} ${eMod} ${nMod}`;
}

/**
 * Estimate Ground Sample Distance (meters per pixel) from camera altitude,
 * vertical FOV (degrees), and viewport height.
 */
export function computeGsdLabel(altMeters: number, fovDeg = 42, viewportHeightPx = 900): string {
  const safeAlt = Math.max(50, altMeters);
  const groundSpanM = 2 * safeAlt * Math.tan(((fovDeg * Math.PI) / 180) * 0.5);
  const gsd = groundSpanM / Math.max(240, viewportHeightPx);
  if (gsd >= 1000) return `${(gsd / 1000).toFixed(2)} KM/PX`;
  if (gsd >= 10) return `${gsd.toFixed(0)} M/PX`;
  return `${gsd.toFixed(2)} M/PX`;
}

/** Convert pitch angle (-90 nadir to 0 horizon) into Off-Nadir Angle readout. */
export function computeOnaLabel(pitchDeg: number): string {
  const ona = Math.max(0, Math.min(89, Math.round(90 + pitchDeg)));
  return `${String(ona).padStart(2, '0')}.0°`;
}

/** Parse direct decimal coordinates or WGS84 `geo:` URI with zero network calls. */
export function parseDirectCoordinateQuery(
  raw: string
): { lat: number; lon: number; label: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // geo:39.7392,-104.9903
  const geoMatch = trimmed.match(/^geo:\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/i);
  if (geoMatch) {
    const lat = Number(geoMatch[1]);
    const lon = Number(geoMatch[2]);
    if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
      return { lat, lon, label: `GEO ${lat.toFixed(4)}°, ${lon.toFixed(4)}°` };
    }
  }

  // Decimal pair: "35.6762, 139.6503" or "35.6762 139.6503"
  const decMatch = trimmed.match(/^(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)$/);
  if (decMatch) {
    const lat = Number(decMatch[1]);
    const lon = Number(decMatch[2]);
    if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
      return { lat, lon, label: `${lat.toFixed(4)}°, ${lon.toFixed(4)}°` };
    }
  }
  return null;
}

/** Smooth cubic ease-in-out for Scene Director camera tour transitions. */
export function easeInOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

/** Haversine distance in km between two WGS84 points. */
export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Subdivide a WGS84 segment along its great-circle arc using spherical linear
 * interpolation (slerp) so long submarine cables hug the curved globe surface.
 * Returns `[]` for antimeridian-wrap jumps (`|dlon| > 180`).
 */
export function subdivideGreatCircle(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
  maxStepDeg = 4
): Array<[number, number]> {
  if (Math.abs(lon2 - lon1) > 180) return [];
  const toRad = Math.PI / 180;
  const toDeg = 180 / Math.PI;
  const p1 = lat1 * toRad;
  const l1 = lon1 * toRad;
  const p2 = lat2 * toRad;
  const l2 = lon2 * toRad;

  const x1 = Math.cos(p1) * Math.cos(l1);
  const y1 = Math.cos(p1) * Math.sin(l1);
  const z1 = Math.sin(p1);
  const x2 = Math.cos(p2) * Math.cos(l2);
  const y2 = Math.cos(p2) * Math.sin(l2);
  const z2 = Math.sin(p2);

  const dot = Math.max(-1, Math.min(1, x1 * x2 + y1 * y2 + z1 * z2));
  const omega = Math.acos(dot);
  const angDeg = omega * toDeg;
  if (angDeg <= maxStepDeg || omega < 1e-6) {
    return [
      [lat1, lon1],
      [lat2, lon2],
    ];
  }

  const steps = Math.min(24, Math.max(2, Math.ceil(angDeg / maxStepDeg)));
  const sinOmega = Math.sin(omega);
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const w1 = Math.sin((1 - t) * omega) / sinOmega;
    const w2 = Math.sin(t * omega) / sinOmega;
    const x = w1 * x1 + w2 * x2;
    const y = w1 * y1 + w2 * y2;
    const z = w1 * z1 + w2 * z2;
    const lat = Math.atan2(z, Math.hypot(x, y)) * toDeg;
    const lon = Math.atan2(y, x) * toDeg;
    pts.push([lat, lon]);
  }
  return pts;
}

/**
 * Compute an ideal camera distance from a unit globe (FOV 42 deg) so the full
 * Earth sphere fits cleanly inside both desktop widescreen and portrait mobile frames.
 */
export function computeIdealGlobeDistance(aspect: number, baseDistance = 3.05): number {
  const safeAspect = Math.max(0.35, Math.min(3.5, aspect || 1.6));
  // Vertical FOV is 42 deg -> sin(21 deg) ~= 0.3584 -> min fit ~2.79; for portrait
  // viewports, horizontal FOV narrows so solve the exact tangent distance + 6% margin.
  if (safeAspect < 1.0) {
    const tanHalfH = safeAspect * Math.tan((21 * Math.PI) / 180);
    const sinHalfH = tanHalfH / Math.hypot(1, tanHalfH);
    const fitH = (1 / sinHalfH) * 1.06;
    return Math.min(6.2, Math.max(baseDistance, fitH));
  }
  return baseDistance;
}

/** Estimate the visible ground inspection radius (km) for sector fusion counting. */
export function computeSectorRadiusKm(altKm: number): number {
  return Math.round(Math.max(150, Math.min(6000, altKm * 0.65)));
}

export interface SectorFusionCounts {
  radiusKm: number;
  military: number;
  flights: number;
  vessels: number;
  satellites: number;
  quakes: number;
  fires: number;
  airports: number;
  datacenters: number;
}

export function countEntitiesInSector(
  centerLat: number,
  centerLon: number,
  radiusKm: number,
  data: {
    tracks: Array<{ lat: number; lng: number; type: string; military?: boolean }>;
    quakes: Array<{ lat: number; lng: number }>;
    fires: Array<{ lat: number; lng: number }>;
    airports: Array<{ lat: number; lon: number }>;
    datacenters: Array<{ lat: number; lon: number }>;
  }
): SectorFusionCounts {
  const out: SectorFusionCounts = {
    radiusKm,
    military: 0,
    flights: 0,
    vessels: 0,
    satellites: 0,
    quakes: 0,
    fires: 0,
    airports: 0,
    datacenters: 0,
  };
  for (const t of data.tracks) {
    if (haversineKm(centerLat, centerLon, t.lat, t.lng) <= radiusKm) {
      if (t.type === 'flight') {
        if (t.military) out.military += 1;
        else out.flights += 1;
      } else if (t.type === 'vessel') {
        out.vessels += 1;
      } else if (t.type === 'satellite') {
        out.satellites += 1;
      }
    }
  }
  for (const q of data.quakes) {
    if (haversineKm(centerLat, centerLon, q.lat, q.lng) <= radiusKm) out.quakes += 1;
  }
  for (const f of data.fires) {
    if (haversineKm(centerLat, centerLon, f.lat, f.lng) <= radiusKm) out.fires += 1;
  }
  for (const a of data.airports) {
    if (haversineKm(centerLat, centerLon, a.lat, a.lon) <= radiusKm) out.airports += 1;
  }
  for (const d of data.datacenters) {
    if (haversineKm(centerLat, centerLon, d.lat, d.lon) <= radiusKm) out.datacenters += 1;
  }
  return out;
}

/** Serialize God's Eye camera + style + HUD state into a compact URL hash string. */
export function encodeGodEyeShareHash(state: GodEyeShareState): string {
  const params = new URLSearchParams();
  params.set('ge', '1');
  params.set('lat', state.lat.toFixed(4));
  params.set('lon', state.lon.toFixed(4));
  params.set('d', state.distance.toFixed(3));
  params.set('s', state.style);
  params.set('h', state.hudStyle);
  params.set('v', state.hudVariant);
  params.set('sc', state.scope ? '1' : '0');
  params.set('sn', state.sonar ? '1' : '0');
  params.set('dt', state.det ? '1' : '0');
  return `#${params.toString()}`;
}

/** Restore God's Eye state from a URL hash string if valid. */
export function decodeGodEyeShareHash(hash: string): Partial<GodEyeShareState> | null {
  const cleaned = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!cleaned) return null;
  const params = new URLSearchParams(cleaned);
  if (params.get('ge') !== '1') return null;

  const out: Partial<GodEyeShareState> = {};
  const lat = Number(params.get('lat'));
  const lon = Number(params.get('lon'));
  const dist = Number(params.get('d'));
  if (Number.isFinite(lat) && lat >= -82 && lat <= 82) out.lat = lat;
  if (Number.isFinite(lon) && lon >= -180 && lon <= 180) out.lon = lon;
  if (Number.isFinite(dist) && dist >= 1.2 && dist <= 4.6) out.distance = dist;

  const style = params.get('s');
  if (
    style === 'optical' ||
    style === 'thermal' ||
    style === 'surveillance' ||
    style === 'noir' ||
    style === 'retro' ||
    style === 'anime'
  ) {
    out.style = style;
  }
  const hud = params.get('h');
  if (hud === 'dual-reg' || hud === 'vault' || hud === 'dual-bezel' || hud === 'classic') {
    out.hudStyle = hud;
  }
  const variant = params.get('v');
  if (variant === 'tactical' || variant === 'minimal' || variant === 'clean') {
    out.hudVariant = variant;
  }
  if (params.get('sc') !== null) out.scope = params.get('sc') === '1';
  if (params.get('sn') !== null) out.sonar = params.get('sn') === '1';
  if (params.get('dt') !== null) out.det = params.get('dt') === '1';
  return out;
}

/** Authentic starter Scene Director tour showcasing real global intelligence hotspots. */
export const DEFAULT_SCENE_SHOTS: SceneShot[] = [
  {
    id: 'shot-global',
    label: 'Global Overwatch',
    lat: 20.5,
    lon: 24.0,
    distance: 3.05,
    sensorStyle: 'optical',
    hudStyle: 'dual-reg',
    holdSec: 3.5,
  },
  {
    id: 'shot-tokyo',
    label: 'Tokyo FLIR Scan',
    lat: 35.6762,
    lon: 139.6503,
    distance: 1.48,
    sensorStyle: 'thermal',
    hudStyle: 'vault',
    holdSec: 3.5,
  },
  {
    id: 'shot-europe',
    label: 'EU Airspace NVG',
    lat: 50.11,
    lon: 8.68,
    distance: 1.62,
    sensorStyle: 'surveillance',
    hudStyle: 'classic',
    holdSec: 3.5,
  },
  {
    id: 'shot-nyc',
    label: 'NYC Noir Sector',
    lat: 40.7128,
    lon: -74.006,
    distance: 1.5,
    sensorStyle: 'noir',
    hudStyle: 'dual-bezel',
    holdSec: 3.5,
  },
];
