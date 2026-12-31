import * as THREE from 'three';
import {
  buildCurvedMercatorTilePatch,
  decodeTerrariumElevationMeters,
  latLngToMercatorTile,
  latToMercatorNormY,
  mercatorTileBounds,
} from './gaiaTerrainMath';
import { GLOBE_RADIUS } from './gothamGlobeMath';

export type GaiaBasemapLayer = 'satellite' | 'topo' | 'dark';

export interface GlobalDemDataset {
  width: number;
  height: number;
  elevMeters: Float32Array;
}

export interface RegionalPatchMeshData {
  key: string;
  z: number;
  bounds: { west: number; east: number; north: number; south: number };
  geometry: THREE.BufferGeometry;
  texture: THREE.CanvasTexture;
  elevSamples: Float32Array | null;
  sampleRes: number;
  centerElevM?: number;
  isOuterFeather?: boolean;
}

const imagePromiseCache = new Map<string, Promise<HTMLImageElement | null>>();

function loadTileImage(url: string): Promise<HTMLImageElement | null> {
  const existing = imagePromiseCache.get(url);
  if (existing) return existing;

  const p = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
  imagePromiseCache.set(url, p);
  return p;
}

function drawTileToRgba(img: HTMLImageElement): Uint8ClampedArray | null {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, 256, 256);
  return ctx.getImageData(0, 0, 256, 256).data;
}

/**
 * Fetches 4x4 free AWS Open Data Terrarium DEM tiles (z=2) and decodes + reprojects
 * them from Web Mercator to an Equirectangular Float32Array elevation grid (512 x 256).
 */
export async function loadGlobalTerrariumDem(): Promise<GlobalDemDataset | null> {
  const z = 2;
  const n = 1 << z; // 4x4 = 16 tiles
  const tasks: Array<Promise<{ x: number; y: number; rgba: Uint8ClampedArray | null }>> = [];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      tasks.push(
        loadTileImage(`/api/geoint/gaia-tiles/terrarium/${z}/${x}/${y}.png`).then((img) => ({
          x,
          y,
          rgba: img ? drawTileToRgba(img) : null,
        }))
      );
    }
  }
  const tiles = await Promise.all(tasks);
  if (!tiles.some((t) => t.rgba !== null)) return null;

  const mercSize = n * 256; // 1024
  const mercElev = new Float32Array(mercSize * mercSize);

  for (const t of tiles) {
    if (!t.rgba) continue;
    const baseX = t.x * 256;
    const baseY = t.y * 256;
    for (let py = 0; py < 256; py++) {
      for (let px = 0; px < 256; px++) {
        const i = (py * 256 + px) * 4;
        mercElev[(baseY + py) * mercSize + (baseX + px)] = decodeTerrariumElevationMeters(
          t.rgba[i],
          t.rgba[i + 1],
          t.rgba[i + 2]
        );
      }
    }
  }

  // Reproject Web Mercator mosaic -> Equirectangular 512 x 256 grid
  const outW = 512;
  const outH = 256;
  const elevMeters = new Float32Array(outW * outH);
  for (let row = 0; row < outH; row++) {
    const lat = 90 - ((row + 0.5) / outH) * 180;
    const ny = latToMercatorNormY(lat);
    const my = Math.min(mercSize - 1, Math.max(0, Math.round(ny * (mercSize - 1))));
    for (let col = 0; col < outW; col++) {
      const mx = Math.min(mercSize - 1, Math.round(((col + 0.5) / outW) * (mercSize - 1)));
      elevMeters[row * outW + col] = mercElev[my * mercSize + mx];
    }
  }

  return { width: outW, height: outH, elevMeters };
}

/**
 * Fetches z=2 global raster tiles (ESRI World Imagery / CARTO Dark Matter / OpenTopoMap)
 * and reprojects scanline-by-scanline from Web Mercator to an Equirectangular 2048x1024 canvas
 * so every continent aligns accurately with 3D lat/lng borders, pins, aircraft & DEM heights.
 */
export async function loadReprojectedGlobalBasemapCanvas(
  layer: GaiaBasemapLayer
): Promise<HTMLCanvasElement | null> {
  const z = 2;
  const n = 1 << z;
  const tasks: Array<Promise<{ x: number; y: number; img: HTMLImageElement | null }>> = [];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      tasks.push(
        loadTileImage(`/api/geoint/gaia-tiles/${layer}/${z}/${x}/${y}.png`).then((img) => ({
          x,
          y,
          img,
        }))
      );
    }
  }
  const tiles = await Promise.all(tasks);
  if (!tiles.some((t) => t.img !== null)) return null;

  const mercCanvas = document.createElement('canvas');
  mercCanvas.width = n * 256;
  mercCanvas.height = n * 256;
  const mCtx = mercCanvas.getContext('2d');
  if (!mCtx) return null;

  for (const t of tiles) {
    if (t.img) {
      mCtx.drawImage(t.img, t.x * 256, t.y * 256, 256, 256);
    }
  }

  const outCanvas = document.createElement('canvas');
  outCanvas.width = 2048;
  outCanvas.height = 1024;
  const oCtx = outCanvas.getContext('2d');
  if (!oCtx) return null;

  oCtx.fillStyle = layer === 'topo' ? '#1E3A5F' : layer === 'satellite' ? '#071B33' : '#061121';
  oCtx.fillRect(0, 0, outCanvas.width, outCanvas.height);

  for (let row = 0; row < outCanvas.height; row++) {
    const lat = 90 - ((row + 0.5) / outCanvas.height) * 180;
    if (lat > 85.05 || lat < -85.05) {
      if (lat > 85.05 && layer === 'satellite') {
        oCtx.fillStyle = '#091F38';
        oCtx.fillRect(0, row, outCanvas.width, 1);
      } else if (lat < -85.05 && layer === 'satellite') {
        oCtx.fillStyle = '#DCE6F2';
        oCtx.fillRect(0, row, outCanvas.width, 1);
      }
      continue;
    }
    const ny = latToMercatorNormY(lat);
    const srcY = Math.min(mercCanvas.height - 1, Math.max(0, ny * mercCanvas.height));
    oCtx.drawImage(mercCanvas, 0, srcY, mercCanvas.width, 1, 0, row, outCanvas.width, 1);
  }
  return outCanvas;
}

/**
 * Loads a (2*gridRadius+1)x(2*gridRadius+1) ring of high-resolution regional Terrarium elevation + imagery tiles
 * centered at (lat, lng) at Mercator zoom z, producing curved 3D terrain patches flush with the Earth sphere.
 */
export async function buildRegionalHdTerrainPatches(
  lat: number,
  lng: number,
  z: number,
  imageryLayer: GaiaBasemapLayer,
  exaggeration: number,
  maxAnisotropy: number,
  meshSegments = 40,
  baseRadius = GLOBE_RADIUS + 0.04,
  gridRadius = 1,
  featherOuterRing = false
): Promise<RegionalPatchMeshData[]> {
  const centerTile = latLngToMercatorTile(lat, lng, z);
  const n = 1 << z;
  const tileCoords: Array<{ x: number; y: number; dx: number; dy: number }> = [];

  for (let dy = -gridRadius; dy <= gridRadius; dy++) {
    const ty = centerTile.y + dy;
    if (ty < 0 || ty >= n) continue;
    for (let dx = -gridRadius; dx <= gridRadius; dx++) {
      const tx = ((centerTile.x + dx) % n + n) % n;
      tileCoords.push({ x: tx, y: ty, dx, dy });
    }
  }

  const smoothstep = (t: number) => {
    const c = Math.max(0, Math.min(1, t));
    return c * c * (3 - 2 * c);
  };

  const patches = await Promise.all(
    tileCoords.map(async ({ x, y, dx, dy }) => {
      const [demImg, colorImg] = await Promise.all([
        loadTileImage(`/api/geoint/gaia-tiles/terrarium/${z}/${x}/${y}.png`),
        loadTileImage(`/api/geoint/gaia-tiles/${imageryLayer}/${z}/${x}/${y}.png`),
      ]);
      if (!colorImg) return null;

      let elevSamples: Float32Array | null = null;
      const sampleRes = 65;
      if (demImg) {
        const rgba = drawTileToRgba(demImg);
        if (rgba) {
          elevSamples = new Float32Array(sampleRes * sampleRes);
          for (let sy = 0; sy < sampleRes; sy++) {
            const py = Math.min(255, Math.round((sy / (sampleRes - 1)) * 255));
            for (let sx = 0; sx < sampleRes; sx++) {
              const px = Math.min(255, Math.round((sx / (sampleRes - 1)) * 255));
              const idx = (py * 256 + px) * 4;
              elevSamples[sy * sampleRes + sx] = decodeTerrariumElevationMeters(
                rgba[idx],
                rgba[idx + 1],
                rgba[idx + 2]
              );
            }
          }
        }
      }

      const { positions, uvs, indices } = buildCurvedMercatorTilePatch(
        z,
        x,
        y,
        elevSamples,
        sampleRes,
        meshSegments,
        exaggeration,
        baseRadius
      );

      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      geometry.setIndex(new THREE.BufferAttribute(indices, 1));
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();

      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 256;
      const ctx = canvas.getContext('2d');
      const isOuter =
        featherOuterRing &&
        gridRadius >= 1 &&
        (Math.abs(dx) === gridRadius || Math.abs(dy) === gridRadius);
      if (ctx) {
        ctx.drawImage(colorImg, 0, 0, 256, 256);
        if (isOuter) {
          const imgData = ctx.getImageData(0, 0, 256, 256);
          const d = imgData.data;
          for (let py = 0; py < 256; py++) {
            const v = py / 255;
            const wy =
              dy === -gridRadius
                ? smoothstep(v)
                : dy === gridRadius
                ? smoothstep(1 - v)
                : 1;
            for (let px = 0; px < 256; px++) {
              const u = px / 255;
              const wx =
                dx === -gridRadius
                  ? smoothstep(u)
                  : dx === gridRadius
                  ? smoothstep(1 - u)
                  : 1;
              const idx = (py * 256 + px) * 4 + 3;
              d[idx] = Math.round(d[idx] * wx * wy);
            }
          }
          ctx.putImageData(imgData, 0, 0);
        }
      }
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = Math.min(8, maxAnisotropy || 1);
      texture.wrapS = THREE.ClampToEdgeWrapping;
      texture.wrapT = THREE.ClampToEdgeWrapping;
      texture.needsUpdate = true;

      const isCenter = x === centerTile.x && y === centerTile.y;
      const centerElevM =
        isCenter && elevSamples && elevSamples.length > 0
          ? elevSamples[Math.floor(elevSamples.length / 2)]
          : undefined;

      const bounds = mercatorTileBounds(z, x, y);
      return {
        key: `${imageryLayer}-${z}-${x}-${y}`,
        z,
        bounds,
        geometry,
        texture,
        elevSamples,
        sampleRes,
        centerElevM,
        isOuterFeather: isOuter,
      } as RegionalPatchMeshData;
    })
  );

  return patches.filter((p): p is RegionalPatchMeshData => p !== null);
}

/**
 * Samples real Terrarium DEM height (meters) bilinearly from the highest-zoom loaded tile covering (lat, lng).
 */
export function sampleElevationFromPatches(
  patches: Array<Pick<RegionalPatchMeshData, 'z' | 'bounds' | 'elevSamples' | 'sampleRes'>>,
  lat: number,
  lng: number,
  fallbackMeters = 0
): number {
  if (!patches.length) return fallbackMeters;
  // Prefer highest zoom tile containing (lat, lng)
  const sorted = [...patches].sort((a, b) => b.z - a.z);
  for (const p of sorted) {
    if (!p.elevSamples || p.sampleRes < 2) continue;
    const { west, east, north, south } = p.bounds;
    if (lat <= north && lat >= south && lng >= west && lng <= east) {
      const tx = Math.max(0, Math.min(1, (lng - west) / (east - west || 1)));
      const ny = latToMercatorNormY(lat);
      const nyNorth = latToMercatorNormY(north);
      const nySouth = latToMercatorNormY(south);
      const ty = Math.max(0, Math.min(1, (ny - nyNorth) / (nySouth - nyNorth || 1)));

      const fx = tx * (p.sampleRes - 1);
      const fy = ty * (p.sampleRes - 1);
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const x1 = Math.min(p.sampleRes - 1, x0 + 1);
      const y1 = Math.min(p.sampleRes - 1, y0 + 1);
      const ux = fx - x0;
      const uy = fy - y0;
      const h00 = p.elevSamples[y0 * p.sampleRes + x0] || 0;
      const h10 = p.elevSamples[y0 * p.sampleRes + x1] || 0;
      const h01 = p.elevSamples[y1 * p.sampleRes + x0] || 0;
      const h11 = p.elevSamples[y1 * p.sampleRes + x1] || 0;
      const top = h00 + (h10 - h00) * ux;
      const bot = h01 + (h11 - h01) * ux;
      return top + (bot - top) * uy;
    }
  }
  return fallbackMeters;
}
