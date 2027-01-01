/**
 * @module godsEye/sensorWarp
 * Extracted and typed from https://github.com/bilawalsidhu/gods-eye-view
 * File: src/styles/sensorWarp.js (MIT License, Copyright (c) 2026 Bilawal Sidhu)
 *
 * The optics the sensor styles draw through, in one place: the barrel
 * distortion of each style's lens and the circular aperture of the
 * night-vision and thermal tubes.
 */

export type GodEyeSensorStyle =
  | 'optical'
  | 'thermal'
  | 'surveillance'
  | 'noir'
  | 'retro'
  | 'anime';

export type WarpStyle = 'surveillance' | 'retro' | 'thermal';

export interface SensorLensSpec {
  readonly k1: number;
  readonly k2: number;
  readonly param: string | null;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface LensCoefficients {
  k1: number;
  k2: number;
}

export interface SensorOpticsState {
  style: WarpStyle | null;
  k1: number;
  k2: number;
  warp: boolean;
  tube: boolean;
}

/** The celestial keyhole's outer radius, in half-heights of the screen. */
export const KEYHOLE_OUTER_RADIUS = 1.05;
/** Where the tube's edge vignette starts darkening, in half-heights. */
export const TUBE_VIGNETTE_INNER_RADIUS = 1.0;
/** Where the tube's edge vignette reaches black, in half-heights. */
export const TUBE_VIGNETTE_OUTER_RADIUS = 1.45;
/** Visible tube radius inside which overlay anchors are admitted. */
export const TUBE_ANCHOR_CULL_RADIUS = 1.17;
/** Visible tube radius used to clip overlay canvases and callout corners. */
export const TUBE_OVERLAY_CLIP_RADIUS = 1.31;
/** Below this a style draws nothing. */
export const SENSOR_INTENSITY_OFF = 0.001;

/**
 * Barrel coefficients per style at full intensity.
 * `param` names the style's uniform that scales them as well (CRT's Distortion slider);
 * NVG's lens is fixed. FLIR's germanium optics are drawn without distortion.
 */
export const SENSOR_LENSES: Readonly<Record<WarpStyle, SensorLensSpec>> = Object.freeze({
  surveillance: Object.freeze({ k1: 0.25, k2: 0.075, param: null }),
  retro: Object.freeze({ k1: 0.4, k2: 0, param: 'distortion' }),
  thermal: Object.freeze({ k1: 0, k2: 0, param: null }),
});

/** Styles whose picture is a round tube, black outside the aperture. */
export const TUBE_STYLES: readonly WarpStyle[] = Object.freeze(['surveillance', 'thermal']);
/** Styles whose lens may warp the picture. */
export const WARP_STYLES: readonly WarpStyle[] = Object.freeze(
  Object.keys(SENSOR_LENSES) as WarpStyle[]
);

const NEWTON_STEPS = 6;
const NEWTON_TOLERANCE = 1e-10;

/** A style's barrel coefficients for its uniforms as they stand. */
export function lensCoefficients(
  style: string,
  uniforms: Record<string, number> | null | undefined,
  out: LensCoefficients = { k1: 0, k2: 0 }
): LensCoefficients {
  const lens = (SENSOR_LENSES as Record<string, SensorLensSpec | undefined>)[style];
  const intensity = Number(uniforms?.intensity) || 0;
  let scale = lens ? Math.max(0, Math.min(1, intensity)) : 0;
  if (lens?.param) {
    scale *= Math.max(0, Number(uniforms?.[lens.param]) || 0);
  }
  out.k1 = lens ? lens.k1 * scale : 0;
  out.k2 = lens ? lens.k2 * scale : 0;
  return out;
}

/** The lens's radial gain at squared centred radius `r2`. */
export function barrelGain(r2: number, k1: number, k2: number): number {
  return 1 + k1 * r2 + k2 * r2 * r2;
}

/** Screen to scene, in centred units: where the shader samples the scene for `(x, y)`. */
export function screenToScene(
  x: number,
  y: number,
  k1: number,
  k2: number,
  out: Point2D = { x: 0, y: 0 }
): Point2D {
  const gain = barrelGain(x * x + y * y, k1, k2);
  out.x = x * gain;
  out.y = y * gain;
  return out;
}

/**
 * Scene to screen, in centred units: where the scene point `(x, y)` shows on
 * the warped picture via Newton-Raphson inversion.
 */
export function sceneToScreen(
  x: number,
  y: number,
  k1: number,
  k2: number,
  out: Point2D = { x: 0, y: 0 }
): Point2D {
  const target = Math.sqrt(x * x + y * y);
  if (!(target > 0) || (k1 === 0 && k2 === 0)) {
    out.x = x;
    out.y = y;
    return out;
  }
  let r = target;
  for (let i = 0; i < NEWTON_STEPS; i++) {
    const r2 = r * r;
    const f = r * barrelGain(r2, k1, k2) - target;
    const df = 1 + 3 * k1 * r2 + 5 * k2 * r2 * r2;
    const step = f / df;
    r -= step;
    if (Math.abs(step) < NEWTON_TOLERANCE) break;
  }
  const scale = r / target;
  out.x = x * scale;
  out.y = y * scale;
  return out;
}

/** A projected scene point, in CSS pixels, moved to where the lens draws it. */
export function warpScenePixel(
  point: Point2D,
  width: number,
  height: number,
  k1: number,
  k2: number
): Point2D {
  if ((k1 === 0 && k2 === 0) || !(width > 0) || !(height > 0)) return point;
  const cx = (point.x / width) * 2 - 1;
  const cy = (point.y / height) * 2 - 1;
  const r2 = cx * cx + cy * cy;
  if (!(r2 > 0)) return point;
  const target = Math.sqrt(r2);
  let r = target;
  for (let i = 0; i < NEWTON_STEPS; i++) {
    const rr = r * r;
    const step =
      (r * barrelGain(rr, k1, k2) - target) / (1 + 3 * k1 * rr + 5 * k2 * rr * rr);
    r -= step;
    if (Math.abs(step) < NEWTON_TOLERANCE) break;
  }
  const scale = r / target;
  point.x = ((cx * scale + 1) / 2) * width;
  point.y = ((cy * scale + 1) / 2) * height;
  return point;
}

/** A screen point, in CSS pixels, moved to the scene point the lens shows there. */
export function unwarpScreenPixel(
  point: Point2D,
  width: number,
  height: number,
  k1: number,
  k2: number
): Point2D {
  if ((k1 === 0 && k2 === 0) || !(width > 0) || !(height > 0)) return point;
  const cx = (point.x / width) * 2 - 1;
  const cy = (point.y / height) * 2 - 1;
  const gain = barrelGain(cx * cx + cy * cy, k1, k2);
  point.x = ((cx * gain + 1) / 2) * width;
  point.y = ((cy * gain + 1) / 2) * height;
  return point;
}

/** The aperture radius of a screen point, in half-heights from the centre. */
export function apertureRadius(x: number, y: number, width: number, height: number): number {
  if (!(width > 0) || !(height > 0)) return Number.POSITIVE_INFINITY;
  const dx = (x - width * 0.5) / (height * 0.5);
  const dy = (y - height * 0.5) / (height * 0.5);
  return Math.sqrt(dx * dx + dy * dy);
}

/** Whether a screen point lies inside the tube's aperture. */
export function insideAperture(
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number = KEYHOLE_OUTER_RADIUS
): boolean {
  return (
    Number.isFinite(x) &&
    Number.isFinite(y) &&
    apertureRadius(x, y, width, height) < radius
  );
}

/** The aperture circle in CSS pixels, for a canvas clip. */
export function apertureCircle(
  width: number,
  height: number,
  radius: number = KEYHOLE_OUTER_RADIUS
): { x: number; y: number; r: number } {
  return { x: width * 0.5, y: height * 0.5, r: height * 0.5 * radius };
}

/** Optics with nothing drawn through them. */
export function createSensorOptics(): SensorOpticsState {
  return { style: null, k1: 0, k2: 0, warp: false, tube: false };
}

/** Read current optics state from style stage descriptors. */
export function readSensorOptics(
  stages: Record<string, { enabled: boolean; uniforms: Record<string, number> }> | null,
  out: SensorOpticsState = createSensorOptics()
): SensorOpticsState {
  out.style = null;
  out.k1 = 0;
  out.k2 = 0;
  out.warp = false;
  out.tube = false;
  if (!stages) return out;
  let strongest = SENSOR_INTENSITY_OFF;
  for (let i = 0; i < WARP_STYLES.length; i++) {
    const style = WARP_STYLES[i];
    const stage = stages[style];
    if (!stage?.enabled) continue;
    const intensity = Number(stage.uniforms?.intensity) || 0;
    if (!(intensity > SENSOR_INTENSITY_OFF)) continue;
    if (TUBE_STYLES.includes(style)) out.tube = true;
    if (intensity > strongest) {
      strongest = intensity;
      out.style = style;
      lensCoefficients(style, stage.uniforms, out);
    }
  }
  out.warp = out.k1 !== 0 || out.k2 !== 0;
  return out;
}

const glslFloat = (value: number): string => {
  const text = String(value);
  return /[.eE]/.test(text) ? text : `${text}.0`;
};

/**
 * Shared GLSL helpers extracted verbatim from gods-eye-view/src/styles/sensorWarp.js.
 */
export const SENSOR_WARP_GLSL = /* glsl */ `
const float SENSOR_KEYHOLE_OUTER_RADIUS = ${glslFloat(KEYHOLE_OUTER_RADIUS)};
const float SENSOR_TUBE_INNER_RADIUS = ${glslFloat(TUBE_VIGNETTE_INNER_RADIUS)};
const float SENSOR_TUBE_OUTER_RADIUS = ${glslFloat(TUBE_VIGNETTE_OUTER_RADIUS)};
const float SENSOR_NVG_K1 = ${glslFloat(SENSOR_LENSES.surveillance.k1)};
const float SENSOR_NVG_K2 = ${glslFloat(SENSOR_LENSES.surveillance.k2)};
const float SENSOR_CRT_K1 = ${glslFloat(SENSOR_LENSES.retro.k1)};
const float SENSOR_CRT_K2 = ${glslFloat(SENSOR_LENSES.retro.k2)};
const float SENSOR_FLIR_K1 = ${glslFloat(SENSOR_LENSES.thermal.k1)};
const float SENSOR_FLIR_K2 = ${glslFloat(SENSOR_LENSES.thermal.k2)};

vec2 sensorBarrel(vec2 uv, float k1, float k2) {
  vec2 c = uv * 2.0 - 1.0;
  float r2 = dot(c, c);
  c *= 1.0 + k1 * r2 + k2 * r2 * r2;
  return c * 0.5 + 0.5;
}

float sensorApertureRadius(vec2 uv, vec2 dims) {
  vec2 c = uv * 2.0 - 1.0;
  c.x *= dims.x / max(dims.y, 1.0);
  return length(c);
}

float sensorTubeMask(float radius) {
  return pow(1.0 - smoothstep(SENSOR_TUBE_INNER_RADIUS, SENSOR_TUBE_OUTER_RADIUS, radius), 0.7);
}
`;
