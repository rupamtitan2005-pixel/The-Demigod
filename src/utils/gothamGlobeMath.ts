export const GLOBE_RADIUS = 100;

export interface Vec3Tuple {
  x: number;
  y: number;
  z: number;
}

export interface GothamCameraPreset {
  id: string;
  label: string;
  lat: number;
  lng: number;
  distance: number;
}

export const GOTHAM_CAMERA_PRESETS: GothamCameraPreset[] = [
  { id: 'global', label: 'Global', lat: 20, lng: 18, distance: 305 },
  { id: 'europe', label: 'Europe', lat: 49, lng: 12, distance: 175 },
  { id: 'indo_pacific', label: 'Indo-Pacific', lat: 20, lng: 98, distance: 205 },
  { id: 'middle_east', label: 'Middle East', lat: 26, lng: 48, distance: 175 },
  { id: 'americas', label: 'Americas', lat: 24, lng: -84, distance: 235 },
];

/**
 * Converts geographic latitude/longitude (degrees) to right-handed Three.js
 * Cartesian coordinates matching SphereGeometry's equirectangular UV mapping
 * (where u=0 at lng=-180, u=0.5 at lng=0, u=1 at lng=+180; v=1 at North Pole).
 */
export function latLngToVec3(lat: number, lng: number, radius = GLOBE_RADIUS): Vec3Tuple {
  const phi = ((90 - lat) * Math.PI) / 180;
  const theta = ((lng + 180) * Math.PI) / 180;
  const sinPhi = Math.sin(phi);
  return {
    x: -radius * sinPhi * Math.cos(theta),
    y: radius * Math.cos(phi),
    z: radius * sinPhi * Math.sin(theta),
  };
}

/**
 * Exact inverse of latLngToVec3, returning { lat, lng } in degrees.
 */
export function vec3ToLatLng(x: number, y: number, z: number): { lat: number; lng: number } {
  const r = Math.sqrt(x * x + y * y + z * z) || 1;
  const clampedY = Math.max(-1, Math.min(1, y / r));
  const phi = Math.acos(clampedY);
  const lat = 90 - (phi * 180) / Math.PI;
  const theta = Math.atan2(z, -x);
  let lng = (theta * 180) / Math.PI - 180;
  if (lng < -180) lng += 360;
  if (lng > 180) lng -= 360;
  return { lat, lng };
}

/**
 * Computes a great-circle distance in kilometers between two lat/lng points.
 */
export function geodesicKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Generates smooth slerp great-circle arc vertices lifted sinusoidally above
 * the globe surface for flights, link-analysis arcs, and cables.
 */
export function buildGreatCircleArcPoints(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
  baseRadius = GLOBE_RADIUS,
  maxLift = 12,
  segments = 32
): Float32Array {
  const a = latLngToVec3(lat1, lng1, 1);
  const b = latLngToVec3(lat2, lng2, 1);
  const dot = Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z));
  const omega = Math.acos(dot);
  const sinOmega = Math.sin(omega);

  const out = new Float32Array((segments + 1) * 3);
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    let nx: number;
    let ny: number;
    let nz: number;
    if (sinOmega < 1e-5) {
      nx = a.x + (b.x - a.x) * t;
      ny = a.y + (b.y - a.y) * t;
      nz = a.z + (b.z - a.z) * t;
      const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;
    } else {
      const k1 = Math.sin((1 - t) * omega) / sinOmega;
      const k2 = Math.sin(t * omega) / sinOmega;
      nx = a.x * k1 + b.x * k2;
      ny = a.y * k1 + b.y * k2;
      nz = a.z * k1 + b.z * k2;
    }
    const r = baseRadius + Math.sin(t * Math.PI) * maxLift;
    out[i * 3] = nx * r;
    out[i * 3 + 1] = ny * r;
    out[i * 3 + 2] = nz * r;
  }
  return out;
}

/**
 * Converts a polyline of {lat, lng} waypoints directly into a packed Float32Array
 * of 3D LineSegments pairs at the given sphere radius.
 */
export function buildSurfacePolylinePositions(
  path: Array<{ lat: number; lng: number }>,
  radius = GLOBE_RADIUS + 0.3
): Float32Array {
  if (path.length < 2) return new Float32Array(0);
  const out = new Float32Array((path.length - 1) * 6);
  let ptr = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const p1 = latLngToVec3(path[i].lat, path[i].lng, radius);
    const p2 = latLngToVec3(path[i + 1].lat, path[i + 1].lng, radius);
    out[ptr++] = p1.x;
    out[ptr++] = p1.y;
    out[ptr++] = p1.z;
    out[ptr++] = p2.x;
    out[ptr++] = p2.y;
    out[ptr++] = p2.z;
  }
  return out;
}

export interface WorldBorderGeoJson {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    id?: string;
    properties?: { name?: string };
    geometry?: {
      type: 'Polygon' | 'MultiPolygon';
      coordinates: number[][][] | number[][][][];
    } | null;
  }>;
}

/**
 * Flattens a GeoJSON world borders FeatureCollection into a single Float32Array
 * of 3D LineSegments vertices for single-draw-call rendering on the 3D globe.
 */
export function extractCountryBorderSegments(
  geoJson: WorldBorderGeoJson,
  radius = GLOBE_RADIUS + 0.28
): Float32Array {
  const coords: number[] = [];
  const pushRing = (ring: number[][]) => {
    for (let i = 0; i < ring.length - 1; i++) {
      const p1 = ring[i];
      const p2 = ring[i + 1];
      if (!p1 || !p2 || p1.length < 2 || p2.length < 2) continue;
      // Avoid anti-meridian horizontal wrap artifacts
      if (Math.abs(p1[0] - p2[0]) > 180) continue;
      const v1 = latLngToVec3(p1[1], p1[0], radius);
      const v2 = latLngToVec3(p2[1], p2[0], radius);
      coords.push(v1.x, v1.y, v1.z, v2.x, v2.y, v2.z);
    }
  };

  for (const feat of geoJson.features || []) {
    const geom = feat.geometry;
    if (!geom) continue;
    if (geom.type === 'Polygon') {
      const rings = geom.coordinates as number[][][];
      for (const r of rings) pushRing(r);
    } else if (geom.type === 'MultiPolygon') {
      const polys = geom.coordinates as number[][][][];
      for (const poly of polys) {
        for (const r of poly) pushRing(r);
      }
    }
  }
  return new Float32Array(coords);
}

/**
 * Visually compresses real altitudes for clear 3D tactical reading:
 * - Sea / Ground / Trains / Infrastructure sit flush on sphere surface
 * - Flights elevate modestly above clouds (1.2 - 3.6 units)
 * - Satellites sit in realistic orbital shells (11 - 29 units)
 */
export function computeScaledAltitudeRadius(
  domain: 'FLT' | 'MIL' | 'SEA' | 'SUB' | 'SAT' | 'TRN' | 'REF',
  altitudeLabel?: string
): number {
  if (domain === 'SAT') {
    const num = parseFloat((altitudeLabel || '').replace(/[^\d.]/g, ''));
    if (Number.isFinite(num) && num > 100) {
      // Compress 400 km (ISS) -> +11, 2000 km -> +18, 20000+ km (GPS/GEO) -> +28
      return GLOBE_RADIUS + Math.min(28, 8 + Math.log10(num) * 5.2);
    }
    return GLOBE_RADIUS + 13;
  }
  if (domain === 'FLT' || domain === 'MIL') {
    const ft = parseFloat((altitudeLabel || '').replace(/[^\d.]/g, ''));
    if (Number.isFinite(ft) && ft > 0) {
      return GLOBE_RADIUS + 1.0 + Math.min(3.2, (ft / 45000) * 3.0);
    }
    return GLOBE_RADIUS + 2.1;
  }
  if (domain === 'SUB') return GLOBE_RADIUS + 0.15;
  return GLOBE_RADIUS + 0.45;
}

export interface CameraDivePose {
  position: Vec3Tuple;
  lookAt: Vec3Tuple;
}

function buildLocalTangentFrame(lat: number, lng: number): {
  normal: Vec3Tuple;
  east: Vec3Tuple;
  north: Vec3Tuple;
} {
  const n = latLngToVec3(lat, lng, 1);
  // worldNorth = (0, 1, 0), east = normalize(worldNorth x n)
  let ex = -n.z;
  let ey = 0;
  let ez = n.x;
  const eLen = Math.hypot(ex, ey, ez);
  if (eLen < 1e-5) {
    ex = 1;
    ey = 0;
    ez = 0;
  } else {
    ex /= eLen;
    ey /= eLen;
    ez /= eLen;
  }
  // north = normalize(n x east)
  const nx = n.y * ez - n.z * ey;
  const ny = n.z * ex - n.x * ez;
  const nz = n.x * ey - n.y * ex;
  const nLen = Math.hypot(nx, ny, nz) || 1;
  return {
    normal: n,
    east: { x: ex, y: ey, z: ez },
    north: { x: nx / nLen, y: ny / nLen, z: nz / nLen },
  };
}

/**
 * Computes a dramatic low-altitude oblique "Space to Mud" grazing camera pose (~60-66 deg pitch)
 * looking across coastal/urban terrain toward the target spotlight.
 */
export function computeObliqueDiveCameraPose(
  lat: number,
  lng: number,
  surfaceRadius = GLOBE_RADIUS,
  standOffUnits = 6.2,
  radialLiftUnits = 3.6,
  approachAzimuthDeg = 205
): CameraDivePose {
  const lookAt = latLngToVec3(lat, lng, surfaceRadius);
  const { normal, east, north } = buildLocalTangentFrame(lat, lng);
  const az = (approachAzimuthDeg * Math.PI) / 180;
  const cosAz = Math.cos(az);
  const sinAz = Math.sin(az);
  const hx = north.x * cosAz + east.x * sinAz;
  const hy = north.y * cosAz + east.y * sinAz;
  const hz = north.z * cosAz + east.z * sinAz;

  return {
    lookAt,
    position: {
      x: lookAt.x + hx * standOffUnits + normal.x * radialLiftUnits,
      y: lookAt.y + hy * standOffUnits + normal.y * radialLiftUnits,
      z: lookAt.z + hz * standOffUnits + normal.z * radialLiftUnits,
    },
  };
}

/**
 * Computes an orbital horizon pose looking across the target toward Earth's atmospheric limb.
 */
export function computeHorizonLimbPose(
  lat: number,
  lng: number,
  surfaceRadius = GLOBE_RADIUS,
  standOffUnits = 88,
  radialLiftUnits = 34,
  approachAzimuthDeg = 195
): CameraDivePose {
  const base = latLngToVec3(lat, lng, surfaceRadius);
  const { normal, east, north } = buildLocalTangentFrame(lat, lng);
  const az = (approachAzimuthDeg * Math.PI) / 180;
  const cosAz = Math.cos(az);
  const sinAz = Math.sin(az);
  const hx = north.x * cosAz + east.x * sinAz;
  const hy = north.y * cosAz + east.y * sinAz;
  const hz = north.z * cosAz + east.z * sinAz;

  return {
    position: {
      x: base.x + hx * standOffUnits + normal.x * radialLiftUnits,
      y: base.y + hy * standOffUnits + normal.y * radialLiftUnits,
      z: base.z + hz * standOffUnits + normal.z * radialLiftUnits,
    },
    lookAt: {
      x: base.x - hx * 16 - normal.x * 4,
      y: base.y - hy * 16 - normal.y * 4,
      z: base.z - hz * 16 - normal.z * 4,
    },
  };
}

/**
 * Evaluates a single 3D point along a slerped great-circle arc (0 <= t <= 1) for trajectory tracers.
 */
export function sampleGreatCircleArcPoint(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
  t: number,
  baseRadius = GLOBE_RADIUS,
  maxLift = 12
): Vec3Tuple {
  const clampedT = Math.max(0, Math.min(1, t));
  const a = latLngToVec3(lat1, lng1, 1);
  const b = latLngToVec3(lat2, lng2, 1);
  const dot = Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z));
  const omega = Math.acos(dot);
  const sinOmega = Math.sin(omega);

  let nx: number;
  let ny: number;
  let nz: number;
  if (sinOmega < 1e-5) {
    nx = a.x + (b.x - a.x) * clampedT;
    ny = a.y + (b.y - a.y) * clampedT;
    nz = a.z + (b.z - a.z) * clampedT;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
  } else {
    const k1 = Math.sin((1 - clampedT) * omega) / sinOmega;
    const k2 = Math.sin(clampedT * omega) / sinOmega;
    nx = a.x * k1 + b.x * k2;
    ny = a.y * k1 + b.y * k2;
    nz = a.z * k1 + b.z * k2;
  }

  const r = baseRadius + Math.sin(clampedT * Math.PI) * maxLift;
  return { x: nx * r, y: ny * r, z: nz * r };
}

/**
 * Computes exact 3D cone/frustum orientation geometry between an active sensor platform
 * and a locked ground target spotlight.
 */
export function computeSensorFrustumBeam(
  fromLat: number,
  fromLng: number,
  fromRadius: number,
  toLat: number,
  toLng: number,
  toRadius: number
): { start: Vec3Tuple; end: Vec3Tuple; mid: Vec3Tuple; dir: Vec3Tuple; length: number } {
  const start = latLngToVec3(fromLat, fromLng, fromRadius);
  const end = latLngToVec3(toLat, toLng, toRadius);
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const dz = end.z - start.z;
  const length = Math.hypot(dx, dy, dz) || 1;
  return {
    start,
    end,
    mid: {
      x: (start.x + end.x) * 0.5,
      y: (start.y + end.y) * 0.5,
      z: (start.z + end.z) * 0.5,
    },
    dir: { x: dx / length, y: dy / length, z: dz / length },
    length,
  };
}

export interface GaiaDiveCurveSpec {
  startPos: Vec3Tuple;
  startTarget: Vec3Tuple;
  endPos: Vec3Tuple;
  endTarget: Vec3Tuple;
  surfaceRadius: number;
}

function normalizeVec3(v: Vec3Tuple): Vec3Tuple {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function slerpUnitVec3(a: Vec3Tuple, b: Vec3Tuple, t: number): Vec3Tuple {
  const dot = Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z));
  const omega = Math.acos(dot);
  const sinOmega = Math.sin(omega);
  if (sinOmega < 1e-5) {
    return normalizeVec3({
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      z: a.z + (b.z - a.z) * t,
    });
  }
  const k1 = Math.sin((1 - t) * omega) / sinOmega;
  const k2 = Math.sin(t * omega) / sinOmega;
  return {
    x: a.x * k1 + b.x * k2,
    y: a.y * k1 + b.y * k2,
    z: a.z * k1 + b.z * k2,
  };
}

/**
 * Evaluates a Gaia-style spherical geodesic S-curve camera pose for t in [0, 1].
 * Interpolates sub-orbital direction via great-circle slerp and altitude exponentially
 * so Space -> Mud dives glide smoothly around Earth's curvature without clipping underground.
 */
export function computeGaiaDiveFramePose(
  spec: GaiaDiveCurveSpec,
  t: number
): CameraDivePose {
  const u = Math.max(0, Math.min(1, t));
  if (u <= 0) {
    return { position: { ...spec.startPos }, lookAt: { ...spec.startTarget } };
  }
  if (u >= 1) {
    return { position: { ...spec.endPos }, lookAt: { ...spec.endTarget } };
  }

  // Quintic S-curve for effortless Palantir Gaia ease-in / ease-out
  const s = u * u * u * (u * (u * 6 - 15) + 10);

  const startR = Math.hypot(spec.startPos.x, spec.startPos.y, spec.startPos.z);
  const endR = Math.hypot(spec.endPos.x, spec.endPos.y, spec.endPos.z);
  const startDir = normalizeVec3(spec.startPos);
  const endDir = normalizeVec3(spec.endPos);

  const camDir = slerpUnitVec3(startDir, endDir, s);

  const altStart = Math.max(0.015, startR - spec.surfaceRadius);
  const altEnd = Math.max(0.015, endR - spec.surfaceRadius);
  const alt = Math.exp(Math.log(altStart) * (1 - s) + Math.log(altEnd) * s);
  const camR = spec.surfaceRadius + alt;

  // LookAt leads onto the target along the surface before final oblique pitch
  const lookBlend = Math.min(1, s * 1.15);
  const startTgtLen = Math.hypot(spec.startTarget.x, spec.startTarget.y, spec.startTarget.z);
  const endTgtLen = Math.hypot(spec.endTarget.x, spec.endTarget.y, spec.endTarget.z);
  const startTgtDir = startTgtLen > 1 ? normalizeVec3(spec.startTarget) : startDir;
  const endTgtDir = endTgtLen > 1 ? normalizeVec3(spec.endTarget) : endDir;
  const tgtDir = slerpUnitVec3(startTgtDir, endTgtDir, lookBlend);
  const tgtR = startTgtLen * (1 - s) + endTgtLen * s;

  return {
    position: {
      x: camDir.x * camR,
      y: camDir.y * camR,
      z: camDir.z * camR,
    },
    lookAt: {
      x: tgtDir.x * tgtR,
      y: tgtDir.y * tgtR,
      z: tgtDir.z * tgtR,
    },
  };
}


