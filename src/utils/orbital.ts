/**
 * Pure-TypeScript Keplerian orbital propagator for live NASA/NORAD TLE elements.
 * Computes sub-satellite latitude, longitude, altitude, velocity, heading, and
 * forward ground-track waypoints with zero native dependencies.
 */

export interface TleRecord {
  satelliteId: number;
  name: string;
  agency?: string;
  category?: string;
  line1: string;
  line2: string;
}

export interface OrbitalState {
  lat: number;
  lng: number;
  altitudeKm: number;
  speedKmS: number;
  headingDeg: number;
}

const MU_EARTH_KM3_S2 = 398600.4418;
const EARTH_RADIUS_KM = 6371.0;
const SIDEREAL_DAY_SEC = 86164.0905;
const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

function normalizeDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

function normalizeLng(deg: number): number {
  return ((((deg + 180) % 360) + 360) % 360) - 180;
}

function parseTleEpochUnix(line1: string): number {
  const yrStr = line1.slice(18, 20).trim();
  const dayStr = line1.slice(20, 32).trim();
  const yy = Number.parseInt(yrStr, 10);
  const fullYear = yy >= 57 ? 1900 + yy : 2000 + yy;
  const dayOfYear = Number.parseFloat(dayStr);
  if (!Number.isFinite(fullYear) || !Number.isFinite(dayOfYear)) {
    return Date.now() / 1000;
  }
  const jan1Ms = Date.UTC(fullYear, 0, 1, 0, 0, 0);
  return jan1Ms / 1000 + (dayOfYear - 1) * 86400;
}

/**
 * Greenwich Mean Sidereal Time (GMST) in radians for a Unix timestamp.
 */
function gmstRadians(unixSec: number): number {
  const jd = unixSec / 86400 + 2440587.5;
  const d = jd - 2451545.0;
  const gmstDeg = normalizeDeg(280.46061837 + 360.98564736629 * d);
  return gmstDeg * DEG2RAD;
}

function solveKepler(M: number, e: number): number {
  let E = M;
  for (let i = 0; i < 6; i++) {
    const f = E - e * Math.sin(E) - M;
    const fp = 1 - e * Math.cos(E);
    E -= f / fp;
  }
  return E;
}

export function propagateTle(
  line1: string,
  line2: string,
  targetUnixSec: number
): Omit<OrbitalState, 'headingDeg'> | null {
  try {
    if (!line1 || !line2 || line1.length < 60 || line2.length < 68) return null;
    const epochSec = parseTleEpochUnix(line1);
    const incDeg = Number.parseFloat(line2.slice(8, 16).trim());
    const raanDeg = Number.parseFloat(line2.slice(17, 25).trim());
    const ecc = Number.parseFloat(`0.${line2.slice(26, 33).trim()}`);
    const argPerDeg = Number.parseFloat(line2.slice(34, 42).trim());
    const meanAnomDeg = Number.parseFloat(line2.slice(43, 51).trim());
    const meanMotionRevDay = Number.parseFloat(line2.slice(52, 63).trim());

    if (
      ![incDeg, raanDeg, ecc, argPerDeg, meanAnomDeg, meanMotionRevDay].every(Number.isFinite) ||
      meanMotionRevDay <= 0
    ) {
      return null;
    }

    const nRadSec = (meanMotionRevDay * 2 * Math.PI) / 86400;
    const aKm = Math.pow(MU_EARTH_KM3_S2 / (nRadSec * nRadSec), 1 / 3);
    const dt = targetUnixSec - epochSec;

    // J2 secular nodal & apsidal precession approximation
    const j2 = 1.08262668e-3;
    const inc = incDeg * DEG2RAD;
    const p = aKm * (1 - ecc * ecc);
    const factor = -1.5 * j2 * Math.pow(EARTH_RADIUS_KM / p, 2) * nRadSec;
    const raanDot = factor * Math.cos(inc);
    const argPerDot = -0.5 * factor * (5 * Math.cos(inc) * Math.cos(inc) - 1);

    const raan = raanDeg * DEG2RAD + raanDot * dt;
    const argPer = argPerDeg * DEG2RAD + argPerDot * dt;
    const M = ((meanAnomDeg * DEG2RAD + nRadSec * dt) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
    const E = solveKepler(M, ecc);

    const sinE = Math.sin(E);
    const cosE = Math.cos(E);
    const trueAnom = Math.atan2(Math.sqrt(1 - ecc * ecc) * sinE, cosE - ecc);
    const rKm = aKm * (1 - ecc * cosE);
    const speedKmS = Math.sqrt(MU_EARTH_KM3_S2 * (2 / rKm - 1 / aKm));

    // Argument of latitude
    const u = argPer + trueAnom;
    const cosO = Math.cos(raan);
    const sinO = Math.sin(raan);
    const cosU = Math.cos(u);
    const sinU = Math.sin(u);
    const cosI = Math.cos(inc);
    const sinI = Math.sin(inc);

    // ECI coordinates
    const xEci = rKm * (cosO * cosU - sinO * sinU * cosI);
    const yEci = rKm * (sinO * cosU + cosO * sinU * cosI);
    const zEci = rKm * (sinU * sinI);

    // Rotate ECI -> ECEF using GMST
    const gmst = gmstRadians(targetUnixSec);
    const xEcef = xEci * Math.cos(gmst) + yEci * Math.sin(gmst);
    const yEcef = -xEci * Math.sin(gmst) + yEci * Math.cos(gmst);
    const zEcef = zEci;

    const lat = Math.asin(Math.max(-1, Math.min(1, zEcef / rKm))) * RAD2DEG;
    const lng = normalizeLng(Math.atan2(yEcef, xEcef) * RAD2DEG);
    const altitudeKm = Math.max(120, rKm - EARTH_RADIUS_KM);

    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isFinite(altitudeKm)) {
      return null;
    }

    return {
      lat: Number(lat.toFixed(4)),
      lng: Number(lng.toFixed(4)),
      altitudeKm: Number(altitudeKm.toFixed(1)),
      speedKmS: Number(speedKmS.toFixed(2)),
    };
  } catch {
    return null;
  }
}

export function computeOrbitalTrack(
  tle: TleRecord,
  nowUnixSec: number,
  stepSec = 300,
  points = 11
): { state: OrbitalState; path: Array<{ lat: number; lng: number; timestamp: string; label: string }> } | null {
  const cur = propagateTle(tle.line1, tle.line2, nowUnixSec);
  const ahead = propagateTle(tle.line1, tle.line2, nowUnixSec + 60);
  if (!cur || !ahead) return null;

  // Bearing from current to +60s
  const lat1 = cur.lat * DEG2RAD;
  const lat2 = ahead.lat * DEG2RAD;
  const dLng = (ahead.lng - cur.lng) * DEG2RAD;
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  const headingDeg = Math.round(normalizeDeg(Math.atan2(y, x) * RAD2DEG));

  const path: Array<{ lat: number; lng: number; timestamp: string; label: string }> = [];
  for (let i = 0; i < points; i++) {
    const t = nowUnixSec + i * stepSec;
    const p = propagateTle(tle.line1, tle.line2, t);
    if (!p) continue;
    path.push({
      lat: p.lat,
      lng: p.lng,
      timestamp: new Date(t * 1000).toISOString(),
      label: i === 0 ? 'Live Fix' : `+${Math.round((i * stepSec) / 60)}m`,
    });
  }

  return {
    state: { ...cur, headingDeg },
    path,
  };
}

// Re-exported for tests/reference
export { SIDEREAL_DAY_SEC };
