import { GLOBE_RADIUS, geodesicKm, latLngToVec3 } from './gothamGlobeMath';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const EARTH_MU_KM3_S2 = 398600.4418;
const EARTH_RADIUS_KM = 6371;
const MIN_MERCATOR_LAT = -85.05112878;
const MAX_MERCATOR_LAT = 85.05112878;

export interface CelesTrakGpRecord {
  OBJECT_NAME?: string;
  NORAD_CAT_ID?: number | string;
  EPOCH?: string;
  MEAN_MOTION?: number;
  ECCENTRICITY?: number;
  INCLINATION?: number;
  RA_OF_ASC_NODE?: number;
  ARG_OF_PERICENTER?: number;
  MEAN_ANOMALY?: number;
}

export interface OrbitalStatePoint {
  lat: number;
  lng: number;
  altitudeKm: number;
  velocityKms: number;
  inclinationDeg: number;
}

/**
 * Decodes standard Mapzen/AWS Terrarium RGB elevation into meters above sea level.
 * Spec: elevation = (R * 256 + G + B / 256) - 32768
 */
export function decodeTerrariumElevationMeters(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768;
}

/**
 * Converts latitude (-85.05..+85.05°) to normalized Web Mercator Y in [0, 1] (0=North Pole, 1=South Pole).
 */
export function latToMercatorNormY(lat: number): number {
  const clamped = Math.max(MIN_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
  const sinLat = Math.sin(clamped * DEG2RAD);
  const y = 0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI);
  return Math.max(0, Math.min(1, y));
}

/**
 * Exact inverse of latToMercatorNormY: normalized Web Mercator Y in [0, 1] -> latitude in degrees.
 */
export function mercatorNormYToLat(normY: number): number {
  const clamped = Math.max(0, Math.min(1, normY));
  const n = Math.PI - 2 * Math.PI * clamped;
  return RAD2DEG * Math.atan(Math.sinh(n));
}

/**
 * Converts (lat, lng) to Web Mercator slippy tile coordinates (z, x, y).
 */
export function latLngToMercatorTile(
  lat: number,
  lng: number,
  z: number
): { z: number; x: number; y: number } {
  const n = 1 << z;
  const wrappedLng = ((((lng + 180) % 360) + 360) % 360) - 180;
  const x = Math.min(n - 1, Math.max(0, Math.floor(((wrappedLng + 180) / 360) * n)));
  const y = Math.min(n - 1, Math.max(0, Math.floor(latToMercatorNormY(lat) * n)));
  return { z, x, y };
}

/**
 * Returns geographic bounds { west, east, north, south } for a Web Mercator slippy tile (z, x, y).
 */
export function mercatorTileBounds(
  z: number,
  x: number,
  y: number
): { west: number; east: number; north: number; south: number } {
  const n = 1 << z;
  const west = (x / n) * 360 - 180;
  const east = ((x + 1) / n) * 360 - 180;
  const north = mercatorNormYToLat(y / n);
  const south = mercatorNormYToLat((y + 1) / n);
  return { west, east, north, south };
}

/**
 * Bilinearly samples an equirectangular Float32Array elevation grid (width x height, +90° at row 0, -180° at col 0).
 */
export function sampleEquirectangularHeight(
  elevGrid: Float32Array,
  width: number,
  height: number,
  lat: number,
  lng: number
): number {
  if (!elevGrid.length || width < 2 || height < 2) return 0;
  const u = ((((lng + 180) / 360) % 1) + 1) % 1;
  const v = Math.max(0, Math.min(1, (90 - lat) / 180));

  const gx = u * (width - 1);
  const gy = v * (height - 1);
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const fx = gx - x0;
  const fy = gy - y0;

  const h00 = elevGrid[y0 * width + x0] || 0;
  const h10 = elevGrid[y0 * width + x1] || 0;
  const h01 = elevGrid[y1 * width + x0] || 0;
  const h11 = elevGrid[y1 * width + x1] || 0;

  const top = h00 + (h10 - h00) * fx;
  const bot = h01 + (h11 - h01) * fx;
  return top + (bot - top) * fy;
}

/**
 * Maps real meters (-11,000 m ocean trenches to +8,848 m Everest) to visually legible Three.js radial offset.
 */
export function elevationToSceneRadialOffset(elevMeters: number, exaggeration = 4): number {
  const clamped = Math.max(-11000, Math.min(9000, elevMeters));
  if (clamped >= 0) {
    return (clamped / 8850) * 0.65 * exaggeration;
  }
  return (clamped / 11000) * 0.25 * exaggeration;
}

/**
 * Builds curved 3D mesh buffers (positions, uvs, indices) for a regional Web Mercator tile (z, x, y),
 * displaced radially by sampled Terrarium DEM heights so mountain valleys & ridges pop in true 3D.
 */
export function buildCurvedMercatorTilePatch(
  z: number,
  x: number,
  y: number,
  elevSamples: Float32Array | null,
  sampleRes: number,
  meshSegments = 32,
  exaggeration = 4,
  baseRadius = GLOBE_RADIUS + 0.14
): { positions: Float32Array; uvs: Float32Array; indices: Uint16Array | Uint32Array } {
  const n = 1 << z;
  const cols = meshSegments + 1;
  const rows = meshSegments + 1;
  const positions = new Float32Array(cols * rows * 3);
  const uvs = new Float32Array(cols * rows * 2);

  for (let row = 0; row < rows; row++) {
    const ty = row / meshSegments;
    const mercY = (y + ty) / n;
    const lat = mercatorNormYToLat(mercY);
    const vCoord = 1 - ty;

    for (let col = 0; col < cols; col++) {
      const tx = col / meshSegments;
      const lng = ((x + tx) / n) * 360 - 180;

      let elevM = 0;
      if (elevSamples && sampleRes >= 2) {
        const fx = Math.max(0, Math.min(1, tx)) * (sampleRes - 1);
        const fy = Math.max(0, Math.min(1, ty)) * (sampleRes - 1);
        const x0 = Math.floor(fx);
        const y0 = Math.floor(fy);
        const x1 = Math.min(sampleRes - 1, x0 + 1);
        const y1 = Math.min(sampleRes - 1, y0 + 1);
        const ux = fx - x0;
        const uy = fy - y0;
        const h00 = elevSamples[y0 * sampleRes + x0] || 0;
        const h10 = elevSamples[y0 * sampleRes + x1] || 0;
        const h01 = elevSamples[y1 * sampleRes + x0] || 0;
        const h11 = elevSamples[y1 * sampleRes + x1] || 0;
        const top = h00 + (h10 - h00) * ux;
        const bot = h01 + (h11 - h01) * ux;
        elevM = top + (bot - top) * uy;
      }

      const r = baseRadius + elevationToSceneRadialOffset(elevM, exaggeration);
      const p = latLngToVec3(lat, lng, r);
      const idx = row * cols + col;
      positions[idx * 3] = p.x;
      positions[idx * 3 + 1] = p.y;
      positions[idx * 3 + 2] = p.z;
      uvs[idx * 2] = tx;
      uvs[idx * 2 + 1] = vCoord;
    }
  }

  const indexCount = meshSegments * meshSegments * 6;
  const indices = cols * rows > 65535 ? new Uint32Array(indexCount) : new Uint16Array(indexCount);
  let ptr = 0;
  for (let row = 0; row < meshSegments; row++) {
    for (let col = 0; col < meshSegments; col++) {
      const a = row * cols + col;
      const b = a + 1;
      const c = (row + 1) * cols + col;
      const d = c + 1;
      indices[ptr++] = a;
      indices[ptr++] = c;
      indices[ptr++] = b;
      indices[ptr++] = b;
      indices[ptr++] = c;
      indices[ptr++] = d;
    }
  }

  return { positions, uvs, indices };
}

function solveKeplerEccentricAnomaly(meanAnomRad: number, e: number): number {
  let E = meanAnomRad;
  const ecc = Math.max(0, Math.min(0.85, e));
  for (let i = 0; i < 6; i++) {
    E = E - (E - ecc * Math.sin(E) - meanAnomRad) / (1 - ecc * Math.cos(E));
  }
  return E;
}

function computeGreenwichSiderealRad(date: Date): number {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const d = jd - 2451545.0;
  const gmstDeg = (280.46061837 + 360.98564736629 * d) % 360;
  return (gmstDeg * DEG2RAD + 2 * Math.PI) % (2 * Math.PI);
}

/**
 * Propagates a CelesTrak OMM GP JSON record using analytical two-body Keplerian motion + Earth GMST rotation.
 */
export function propagateOrbitalPosition(rec: CelesTrakGpRecord, atDate = new Date()): OrbitalStatePoint | null {
  const meanMotionRevDay = Number(rec.MEAN_MOTION);
  if (!Number.isFinite(meanMotionRevDay) || meanMotionRevDay <= 0) return null;

  const epochMs = rec.EPOCH ? Date.parse(rec.EPOCH.endsWith('Z') ? rec.EPOCH : `${rec.EPOCH}Z`) : NaN;
  if (!Number.isFinite(epochMs)) return null;

  const e = Number(rec.ECCENTRICITY) || 0.0005;
  const inc = (Number(rec.INCLINATION) || 51.6) * DEG2RAD;
  const raan = (Number(rec.RA_OF_ASC_NODE) || 0) * DEG2RAD;
  const argp = (Number(rec.ARG_OF_PERICENTER) || 0) * DEG2RAD;
  const m0 = (Number(rec.MEAN_ANOMALY) || 0) * DEG2RAD;

  const nRadSec = (meanMotionRevDay * 2 * Math.PI) / 86400;
  const dtSec = (atDate.getTime() - epochMs) / 1000;
  const M = ((m0 + nRadSec * dtSec) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
  const E = solveKeplerEccentricAnomaly(M, e);

  const sinV = (Math.sqrt(Math.max(0, 1 - e * e)) * Math.sin(E)) / (1 - e * Math.cos(E));
  const cosV = (Math.cos(E) - e) / (1 - e * Math.cos(E));
  const nu = Math.atan2(sinV, cosV);

  const aKm = Math.cbrt(EARTH_MU_KM3_S2 / (nRadSec * nRadSec));
  const rKm = aKm * (1 - e * Math.cos(E));
  const u = argp + nu;

  // ECI unit position scaled by rKm
  const cosO = Math.cos(raan);
  const sinO = Math.sin(raan);
  const cosU = Math.cos(u);
  const sinU = Math.sin(u);
  const cosI = Math.cos(inc);
  const sinI = Math.sin(inc);

  const xEci = rKm * (cosO * cosU - sinO * sinU * cosI);
  const yEci = rKm * (sinO * cosU + cosO * sinU * cosI);
  const zEci = rKm * (sinU * sinI);

  const gmst = computeGreenwichSiderealRad(atDate);
  const xEcef = xEci * Math.cos(gmst) + yEci * Math.sin(gmst);
  const yEcef = -xEci * Math.sin(gmst) + yEci * Math.cos(gmst);
  const zEcef = zEci;

  const lat = Math.atan2(zEcef, Math.hypot(xEcef, yEcef)) * RAD2DEG;
  let lng = Math.atan2(yEcef, xEcef) * RAD2DEG;
  if (lng > 180) lng -= 360;
  if (lng < -180) lng += 360;

  const altitudeKm = Math.max(120, Math.round(rKm - EARTH_RADIUS_KM));
  const velocityKms = Number(Math.sqrt(Math.max(0, EARTH_MU_KM3_S2 * (2 / rKm - 1 / aKm))).toFixed(2));

  return {
    lat: Number(lat.toFixed(4)),
    lng: Number(lng.toFixed(4)),
    altitudeKm,
    velocityKms,
    inclinationDeg: Number(((inc * RAD2DEG) || 0).toFixed(2)),
  };
}

/**
 * Generates an orbital ground-track arc across one orbital period around atDate.
 */
export function buildOrbitalGroundTrack(
  rec: CelesTrakGpRecord,
  atDate = new Date(),
  steps = 36
): Array<{ lat: number; lng: number }> {
  const meanMotion = Number(rec.MEAN_MOTION);
  if (!Number.isFinite(meanMotion) || meanMotion <= 0) return [];
  const periodMs = (86400 / meanMotion) * 1000;
  const pts: Array<{ lat: number; lng: number }> = [];
  for (let i = 0; i <= steps; i++) {
    const frac = i / steps - 0.5;
    const t = new Date(atDate.getTime() + frac * periodMs * 0.9);
    const pos = propagateOrbitalPosition(rec, t);
    if (pos) pts.push({ lat: pos.lat, lng: pos.lng });
  }
  return pts;
}

/**
 * Builds packed 3D LineSegments pairs for a geodesic distance ring around (centerLat, centerLng).
 */
export function computeGeodesicCircleSegments(
  centerLat: number,
  centerLng: number,
  radiusKm: number,
  earthRadiusScene = GLOBE_RADIUS + 0.35,
  segments = 64,
  getRadiusAt?: (lat: number, lng: number) => number
): Float32Array {
  const angDist = radiusKm / EARTH_RADIUS_KM;
  const lat1 = centerLat * DEG2RAD;
  const lon1 = centerLng * DEG2RAD;
  const sinLat1 = Math.sin(lat1);
  const cosLat1 = Math.cos(lat1);
  const sinD = Math.sin(angDist);
  const cosD = Math.cos(angDist);

  const ringPts: Array<{ x: number; y: number; z: number }> = [];
  for (let i = 0; i <= segments; i++) {
    const brng = (i / segments) * 2 * Math.PI;
    const lat2 = Math.asin(sinLat1 * cosD + cosLat1 * sinD * Math.cos(brng));
    const lon2 =
      lon1 + Math.atan2(Math.sin(brng) * sinD * cosLat1, cosD - sinLat1 * Math.sin(lat2));
    const degLat = lat2 * RAD2DEG;
    let degLng = lon2 * RAD2DEG;
    if (degLng > 180) degLng -= 360;
    if (degLng < -180) degLng += 360;
    const r = getRadiusAt ? getRadiusAt(degLat, degLng) : earthRadiusScene;
    ringPts.push(latLngToVec3(degLat, degLng, r));
  }

  const out = new Float32Array(segments * 6);
  let ptr = 0;
  for (let i = 0; i < segments; i++) {
    const a = ringPts[i];
    const b = ringPts[i + 1];
    out[ptr++] = a.x;
    out[ptr++] = a.y;
    out[ptr++] = a.z;
    out[ptr++] = b.x;
    out[ptr++] = b.y;
    out[ptr++] = b.z;
  }
  return out;
}

/**
 * Computes real-time UTC sub-solar latitude/longitude for day/night terminator directional lighting.
 */
export function computeSubSolarPoint(date = new Date()): { lat: number; lng: number } {
  const startOfYear = Date.UTC(date.getUTCFullYear(), 0, 1);
  const dayOfYear = (date.getTime() - startOfYear) / 86400000 + 1;
  const gamma = ((2 * Math.PI) / 365) * (dayOfYear - 1 + (date.getUTCHours() - 12) / 24);
  const declRad =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma);
  const lat = declRad * RAD2DEG;

  const utcHours =
    date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
  let lng = (12 - utcHours) * 15;
  if (lng > 180) lng -= 360;
  if (lng < -180) lng += 360;
  return { lat: Number(lat.toFixed(2)), lng: Number(lng.toFixed(2)) };
}

/**
 * Initial great-circle bearing (0..360° clockwise from North) between two points.
 */
export function computeAzimuthDeg(lat1: number, lng1: number, lat2: number, lng2: number): number {
  if (geodesicKm(lat1, lng1, lat2, lng2) < 0.01) return 0;
  const phi1 = lat1 * DEG2RAD;
  const phi2 = lat2 * DEG2RAD;
  const dLam = (lng2 - lng1) * DEG2RAD;
  const y = Math.sin(dLam) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLam);
  return ((Math.atan2(y, x) * RAD2DEG) % 360 + 360) % 360;
}

export function formatElevationMeters(elevM: number): string {
  const rounded = Math.round(elevM);
  if (rounded >= 0) return `+${rounded.toLocaleString()} m`;
  return `${rounded.toLocaleString()} m`;
}
