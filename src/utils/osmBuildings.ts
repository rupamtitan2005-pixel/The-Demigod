import { GLOBE_RADIUS, latLngToVec3 } from './gothamGlobeMath';

export interface OsmBuildingFootprint {
  id: number;
  name?: string;
  heightM: number;
  levels?: number;
  ring: Array<{ lat: number; lng: number }>;
}

interface OverpassGeomNode {
  lat?: unknown;
  lon?: unknown;
}

interface OverpassElement {
  type?: unknown;
  id?: unknown;
  tags?: Record<string, unknown>;
  geometry?: OverpassGeomNode[];
}

function parseBuildingHeightMeters(tags?: Record<string, unknown>): {
  heightM: number;
  levels?: number;
} {
  if (!tags) return { heightM: 9.6 };

  const rawHeight = typeof tags.height === 'string' || typeof tags.height === 'number'
    ? String(tags.height)
    : '';
  const heightMatch = rawHeight.match(/(\d+(?:\.\d+)?)/);
  if (heightMatch) {
    const parsed = Number(heightMatch[1]);
    if (Number.isFinite(parsed) && parsed > 0) {
      return {
        heightM: Math.max(3.5, Math.min(260, parsed)),
      };
    }
  }

  const rawLevels = tags['building:levels'];
  const parsedLevels =
    typeof rawLevels === 'number'
      ? rawLevels
      : typeof rawLevels === 'string'
      ? Number(rawLevels)
      : NaN;
  if (Number.isFinite(parsedLevels) && parsedLevels >= 1) {
    const clampedLevels = Math.max(1, Math.min(80, Math.round(parsedLevels)));
    return {
      heightM: Math.max(4, Math.min(260, clampedLevels * 3.2)),
      levels: clampedLevels,
    };
  }

  return { heightM: 9.6 };
}

/**
 * Parses real surveyed building polygons from an OpenStreetMap Overpass API JSON response.
 * Returns [] cleanly when no real footprints exist (never fabricates synthetic buildings).
 */
export function parseOsmOverpassBuildings(
  rawJson: unknown,
  maxBuildings = 350
): OsmBuildingFootprint[] {
  if (!rawJson || typeof rawJson !== 'object') return [];
  const elements = (rawJson as { elements?: unknown }).elements;
  if (!Array.isArray(elements)) return [];

  const out: OsmBuildingFootprint[] = [];
  for (const rawEl of elements) {
    if (out.length >= maxBuildings) break;
    if (!rawEl || typeof rawEl !== 'object') continue;
    const el = rawEl as OverpassElement;
    if (el.type !== 'way' || !Array.isArray(el.geometry)) continue;

    const ring: Array<{ lat: number; lng: number }> = [];
    for (const pt of el.geometry) {
      if (!pt || typeof pt !== 'object') continue;
      const lat = Number(pt.lat);
      const lng = Number(pt.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      ring.push({ lat, lng });
    }

    if (ring.length >= 4) {
      const first = ring[0];
      const last = ring[ring.length - 1];
      if (
        Math.abs(first.lat - last.lat) < 1e-7 &&
        Math.abs(first.lng - last.lng) < 1e-7
      ) {
        ring.pop();
      }
    }

    if (ring.length < 3 || ring.length > 64) continue;

    const { heightM, levels } = parseBuildingHeightMeters(el.tags);
    const id = typeof el.id === 'number' && Number.isFinite(el.id) ? el.id : out.length + 1;
    const name =
      el.tags && typeof el.tags.name === 'string' && el.tags.name.trim()
        ? el.tags.name.trim()
        : undefined;

    out.push({
      id,
      name,
      heightM,
      levels,
      ring,
    });
  }

  return out;
}

function signedRingAreaLngLat(ring: Array<{ lat: number; lng: number }>): number {
  let area = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    area += a.lng * b.lat - b.lng * a.lat;
  }
  return area * 0.5;
}

function pushTriangle(
  positions: number[],
  normals: number[],
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number,
  nx: number,
  ny: number,
  nz: number
) {
  positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
  normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
}

/**
 * Packs extruded curved-globe 3D building geometry (walls + roof caps) into single-draw-call
 * Float32Array buffers using true planetary scale around R=100.
 */
export function buildOsmBuildingsGeometryBuffers(
  buildings: OsmBuildingFootprint[],
  getSurfaceRadius: (lat: number, lng: number) => number = () => GLOBE_RADIUS + 0.08,
  metersToSceneScale = 0.000042
): { positions: Float32Array; normals: Float32Array; triangleCount: number } {
  if (!buildings.length) {
    return {
      positions: new Float32Array(0),
      normals: new Float32Array(0),
      triangleCount: 0,
    };
  }

  const positions: number[] = [];
  const normals: number[] = [];

  for (const b of buildings) {
    if (!b.ring || b.ring.length < 3) continue;
    const orientedRing = signedRingAreaLngLat(b.ring) >= 0 ? b.ring : [...b.ring].reverse();
    const nPts = orientedRing.length;

    let cLat = 0;
    let cLng = 0;
    for (const p of orientedRing) {
      cLat += p.lat;
      cLng += p.lng;
    }
    cLat /= nPts;
    cLng /= nPts;

    const baseR = getSurfaceRadius(cLat, cLng);
    const lift = Math.max(0.00025, Math.min(0.025, b.heightM * metersToSceneScale));
    const topR = baseR + lift;

    const baseVerts = orientedRing.map((p) => latLngToVec3(p.lat, p.lng, baseR));
    const topVerts = orientedRing.map((p) => latLngToVec3(p.lat, p.lng, topR));
    const topCenter = latLngToVec3(cLat, cLng, topR);

    const roofNormalLen = Math.hypot(topCenter.x, topCenter.y, topCenter.z) || 1;
    const rnx = topCenter.x / roofNormalLen;
    const rny = topCenter.y / roofNormalLen;
    const rnz = topCenter.z / roofNormalLen;

    for (let i = 0; i < nPts; i++) {
      const next = (i + 1) % nPts;
      const b0 = baseVerts[i];
      const b1 = baseVerts[next];
      const t0 = topVerts[i];
      const t1 = topVerts[next];

      // Wall outward normal = normalize((b1 - b0) x radialUp)
      const ex = b1.x - b0.x;
      const ey = b1.y - b0.y;
      const ez = b1.z - b0.z;
      let wnx = ey * rnz - ez * rny;
      let wny = ez * rnx - ex * rnz;
      let wnz = ex * rny - ey * rnx;
      const wLen = Math.hypot(wnx, wny, wnz) || 1;
      wnx /= wLen;
      wny /= wLen;
      wnz /= wLen;

      // Wall quad (2 CCW triangles facing outward)
      pushTriangle(
        positions,
        normals,
        b0.x,
        b0.y,
        b0.z,
        b1.x,
        b1.y,
        b1.z,
        t1.x,
        t1.y,
        t1.z,
        wnx,
        wny,
        wnz
      );
      pushTriangle(
        positions,
        normals,
        b0.x,
        b0.y,
        b0.z,
        t1.x,
        t1.y,
        t1.z,
        t0.x,
        t0.y,
        t0.z,
        wnx,
        wny,
        wnz
      );

      // Roof cap triangle (CCW around topCenter facing radial upward)
      pushTriangle(
        positions,
        normals,
        topCenter.x,
        topCenter.y,
        topCenter.z,
        t0.x,
        t0.y,
        t0.z,
        t1.x,
        t1.y,
        t1.z,
        rnx,
        rny,
        rnz
      );
    }
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    triangleCount: Math.floor(positions.length / 9),
  };
}
