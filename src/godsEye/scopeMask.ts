/**
 * @module godsEye/scopeMask
 * Extracted constants and circular viewport mask renderer from
 * https://github.com/bilawalsidhu/gods-eye-view (src/scopeMask.js & src/orbit.js)
 * MIT License, Copyright (c) 2026 Bilawal Sidhu
 */

import { apertureCircle, KEYHOLE_OUTER_RADIUS } from './sensorWarp';

export const SCOPE_OUTSIDE_COLOR = Object.freeze({ r: 5, g: 5, b: 8 });
export const SCOPE_FEATHER_RATIO_DEFAULT = 1;
export const SCOPE_OUTSIDE_ALPHA = 0.94;
export const SCOPE_TERMINUS_MIN_PCT = Math.round(SCOPE_OUTSIDE_ALPHA * 100);
export const SCOPE_TERMINUS_MAX_PCT = 100;
export const SCOPE_TERMINUS_ALPHA_NEAR = 1;
export const SCOPE_TERMINUS_FAR_M = 10_000_000;
export const SCOPE_TERMINUS_NEAR_M = 7_000_000;

export const DEFAULT_ORBIT_SPEED_DEG_PER_SEC = 6;

/** Compute quantized outside terminus opacity based on camera altitude in meters. */
export function computeScopeTerminusAlpha(altitudeMeters: number): number {
  if (!Number.isFinite(altitudeMeters) || altitudeMeters >= SCOPE_TERMINUS_FAR_M) {
    return SCOPE_OUTSIDE_ALPHA;
  }
  if (altitudeMeters <= SCOPE_TERMINUS_NEAR_M) {
    return SCOPE_TERMINUS_ALPHA_NEAR;
  }
  const t =
    (SCOPE_TERMINUS_FAR_M - altitudeMeters) /
    (SCOPE_TERMINUS_FAR_M - SCOPE_TERMINUS_NEAR_M);
  const alpha = SCOPE_OUTSIDE_ALPHA + t * (SCOPE_TERMINUS_ALPHA_NEAR - SCOPE_OUTSIDE_ALPHA);
  return Math.round(alpha * 20) / 20;
}

/** Paint the circular keyhole scope aperture onto a 2D overlay canvas. */
export function drawScopeMaskCanvas(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  enabled: boolean,
  altitudeMeters: number,
  featherRatio: number = SCOPE_FEATHER_RATIO_DEFAULT
): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const targetW = Math.max(1, Math.round(width * dpr));
  const targetH = Math.max(1, Math.round(height * dpr));
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  if (!enabled || width <= 0 || height <= 0) return;

  const { x, y, r } = apertureCircle(width, height, KEYHOLE_OUTER_RADIUS * 0.94);
  const maxDim = Math.hypot(width * 0.5, height * 0.5);
  const innerR = Math.max(10, r * (1 - Math.max(0.05, Math.min(1, featherRatio)) * 0.28));
  const outerR = Math.max(innerR + 40, r * 1.18);
  const alpha = computeScopeTerminusAlpha(altitudeMeters);

  const grad = ctx.createRadialGradient(x, y, innerR, x, y, Math.max(outerR, maxDim * 0.92));
  const { r: cr, g: cg, b: cb } = SCOPE_OUTSIDE_COLOR;
  grad.addColorStop(0, `rgba(${cr}, ${cg}, ${cb}, 0)`);
  grad.addColorStop(0.55, `rgba(${cr}, ${cg}, ${cb}, ${(alpha * 0.42).toFixed(3)})`);
  grad.addColorStop(0.85, `rgba(${cr}, ${cg}, ${cb}, ${(alpha * 0.88).toFixed(3)})`);
  grad.addColorStop(1, `rgba(${cr}, ${cg}, ${cb}, ${alpha.toFixed(3)})`);

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Crisp subtle keyhole tick ring
  ctx.strokeStyle = 'rgba(79, 227, 255, 0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(x, y, r * 0.93, 0, Math.PI * 2);
  ctx.stroke();

  // Cardinal crosshair hairlines along aperture rim
  ctx.strokeStyle = 'rgba(79, 227, 255, 0.45)';
  ctx.lineWidth = 1.2;
  const ringR = r * 0.93;
  for (let deg = 0; deg < 360; deg += 30) {
    const rad = (deg * Math.PI) / 180;
    const len = deg % 90 === 0 ? 10 : 5;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(rad) * (ringR - len), y + Math.sin(rad) * (ringR - len));
    ctx.lineTo(x + Math.cos(rad) * (ringR + 1), y + Math.sin(rad) * (ringR + 1));
    ctx.stroke();
  }
}

/** Advance smooth orbit angle in radians for frame-rate-independent rotation. */
export function stepOrbitHeading(
  currentRad: number,
  dtSeconds: number,
  speedDegPerSec: number = DEFAULT_ORBIT_SPEED_DEG_PER_SEC
): number {
  const delta = ((speedDegPerSec * Math.PI) / 180) * Math.max(0, Math.min(dtSeconds, 0.25));
  return currentRad + delta;
}
