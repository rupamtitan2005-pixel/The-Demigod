/**
 * @module godsEye/shaders
 * Extracted & adapted GLSL post-processing shaders from
 * https://github.com/bilawalsidhu/gods-eye-view
 * Files: src/styles/{thermal,surveillance,noir,retro,anime}.js
 * MIT License, Copyright (c) 2026 Bilawal Sidhu
 *
 * Adapted from Cesium PostProcessStage GLSL to WebGL1/Three.js ShaderMaterial
 * so all five iconic sensor modes run at 60fps over our 3D globe scene.
 */

import { SENSOR_WARP_GLSL, type GodEyeSensorStyle } from './sensorWarp';

export interface ShaderUniformDef {
  readonly key: string;
  readonly label: string;
  readonly default: number;
  readonly min: number;
  readonly max: number;
  readonly step?: number;
}

export interface GodEyeSensorPreset {
  readonly id: GodEyeSensorStyle;
  readonly label: string;
  readonly shortLabel: string;
  readonly hotkey: string;
  readonly description: string;
  readonly accent: string;
  readonly uniforms: readonly ShaderUniformDef[];
}

export const GOD_EYE_SENSOR_PRESETS: readonly GodEyeSensorPreset[] = Object.freeze([
  {
    id: 'optical',
    label: 'Optical EO',
    shortLabel: 'OPT',
    hotkey: '1',
    description: 'True-color electro-optical satellite imagery with subtle atmosphere contrast.',
    accent: '#4fe3ff',
    uniforms: [],
  },
  {
    id: 'thermal',
    label: 'FLIR Thermal',
    shortLabel: 'FLIR',
    hotkey: '2',
    description: 'Forward Looking Infrared with WHOT/BHOT, Ironbow ramp, haze, contour banding & scale bar.',
    accent: '#f97316',
    uniforms: [
      { key: 'sensitivity', label: 'Sensitivity', default: 0.78, min: 0, max: 1, step: 0.01 },
      { key: 'bloom', label: 'Hot-Spot Bloom', default: 0.25, min: 0, max: 1, step: 0.01 },
      { key: 'mode', label: 'WHOT / BHOT', default: 0, min: 0, max: 1, step: 1 },
      { key: 'palette', label: 'Ironbow Ramp', default: 0, min: 0, max: 1, step: 1 },
      { key: 'pixelation', label: 'Pixelation', default: 1.25, min: 1, max: 6, step: 0.25 },
    ],
  },
  {
    id: 'surveillance',
    label: 'NVG Gen-3',
    shortLabel: 'NVG',
    hotkey: '3',
    description: 'GaAs photocathode, P43 phosphor, hexagonal micro-channel plate, scintillation & barrel lens.',
    accent: '#4ade80',
    uniforms: [
      { key: 'gain', label: 'Tube Gain', default: 0.58, min: 0, max: 1, step: 0.01 },
      { key: 'bloom', label: 'Halation Bloom', default: 0.45, min: 0, max: 1, step: 0.01 },
      { key: 'scanlineStr', label: 'Raster Lines', default: 0.18, min: 0, max: 1, step: 0.01 },
      { key: 'pixelation', label: 'Pixelation', default: 1.0, min: 1, max: 6, step: 0.25 },
    ],
  },
  {
    id: 'noir',
    label: 'Noir Film',
    shortLabel: 'NOIR',
    hotkey: '4',
    description: 'Panchromatic B&W filmic S-curve, cool silver-halide clumped grain & lens vignette.',
    accent: '#e2e8f0',
    uniforms: [
      { key: 'contrastAmt', label: 'Contrast', default: 1.05, min: 0, max: 2, step: 0.05 },
      { key: 'grainAmt', label: 'Grain', default: 0.42, min: 0, max: 2, step: 0.02 },
      { key: 'vignetteAmt', label: 'Vignette', default: 0.52, min: 0, max: 1, step: 0.02 },
    ],
  },
  {
    id: 'retro',
    label: 'CRT Grille',
    shortLabel: 'CRT',
    hotkey: '5',
    description: 'RGB aperture-grille CRT with glass barrel distortion, chromatic fringe & analog RF grain.',
    accent: '#fbbf24',
    uniforms: [
      { key: 'pixelation', label: 'Pixelation', default: 1.8, min: 1, max: 8, step: 0.2 },
      { key: 'distortion', label: 'Glass Curve', default: 0.16, min: 0, max: 1, step: 0.02 },
      { key: 'instability', label: 'RF Instability', default: 0.55, min: 0, max: 1, step: 0.02 },
    ],
  },
  {
    id: 'anime',
    label: 'Cel Atlas',
    shortLabel: 'CEL',
    hotkey: '6',
    description: 'Luminance cel-quantization, HSV saturation boost, soft edge outlines & warm palette.',
    accent: '#38bdf8',
    uniforms: [
      { key: 'saturation', label: 'Saturation', default: 1.05, min: 0, max: 2, step: 0.05 },
      { key: 'edgeThick', label: 'Edge Thickness', default: 0.5, min: 0, max: 1, step: 0.02 },
    ],
  },
]);

export function createDefaultSensorParams(): Record<string, number> {
  return {
    sensitivity: 0.78,
    bloom: 0.3,
    mode: 0.0,
    palette: 0.0,
    pixelation: 1.25,
    gain: 0.58,
    scanlineStr: 0.18,
    contrastAmt: 1.05,
    grainAmt: 0.42,
    vignetteAmt: 0.52,
    distortion: 0.16,
    instability: 0.55,
    saturation: 1.05,
    edgeThick: 0.5,
  };
}

export const GOD_EYE_POST_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/**
 * Unified WebGL fragment shader containing all 6 visual modes directly ported
 * from bilawalsidhu/gods-eye-view/src/styles/{thermal,surveillance,noir,retro,anime}.js
 */
export const GOD_EYE_POST_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform sampler2D tDiffuse;
uniform vec2 uResolution;
uniform float uPixelRatio;
uniform float uTime;
uniform int uMode; // 0=optical, 1=thermal, 2=surveillance(NVG), 3=noir, 4=retro(CRT), 5=anime
uniform float uIntensity;

// Thermal uniforms
uniform float uSensitivity;
uniform float uBloom;
uniform float uThermalMode; // 0=WHOT, 1=BHOT
uniform float uPalette; // 0=mono, 1=ironbow
uniform float uPixelation;

// NVG uniforms
uniform float uGain;
uniform float uScanlineStr;

// Noir uniforms
uniform float uContrastAmt;
uniform float uGrainAmt;
uniform float uVignetteAmt;

// CRT uniforms
uniform float uDistortion;
uniform float uInstability;

// Anime uniforms
uniform float uSaturation;
uniform float uEdgeThick;

varying vec2 vUv;

${SENSOR_WARP_GLSL}

const vec3 LUMA_BT601 = vec3(0.299, 0.587, 0.114);
const vec3 LUMA_GAAS  = vec3(0.42, 0.45, 0.13);
const vec3 LUMA_PAN   = vec3(0.32, 0.57, 0.11);

float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  vec2 shift = vec2(100.0);
  for (int i = 0; i < 4; i++) {
    v += a * valueNoise(p);
    p = p * 2.0 + shift;
    a *= 0.5;
  }
  return v;
}

vec3 ironbow(float t) {
  t = clamp(t, 0.0, 1.0);
  const vec3 c0 = vec3(0.0, 0.0, 0.0);
  const vec3 c1 = vec3(0.13, 0.0, 0.30);
  const vec3 c2 = vec3(0.49, 0.0, 0.45);
  const vec3 c3 = vec3(0.86, 0.10, 0.18);
  const vec3 c4 = vec3(1.0, 0.55, 0.0);
  const vec3 c5 = vec3(1.0, 0.91, 0.32);
  const vec3 c6 = vec3(1.0, 1.0, 1.0);
  float s = t * 6.0;
  if (s < 1.0) return mix(c0, c1, s);
  if (s < 2.0) return mix(c1, c2, s - 1.0);
  if (s < 3.0) return mix(c2, c3, s - 2.0);
  if (s < 4.0) return mix(c3, c4, s - 3.0);
  if (s < 5.0) return mix(c4, c5, s - 4.0);
  return mix(c5, c6, s - 5.0);
}

float channelPlate(vec2 px) {
  vec2 r = vec2(1.0, 1.732);
  vec2 p = px / 3.0;
  vec2 a = mod(p, r) - r * 0.5;
  vec2 b = mod(p - r * 0.5, r) - r * 0.5;
  vec2 g = dot(a, a) < dot(b, b) ? a : b;
  return smoothstep(0.18, 0.32, dot(g, g));
}

float clumpedGrain(vec2 p) {
  vec2 cell = floor(p);
  vec2 f = fract(p);
  vec2 w = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(cell), hash(cell + vec2(1.0, 0.0)), w.x),
    mix(hash(cell + vec2(0.0, 1.0)), hash(cell + vec2(1.0, 1.0)), w.x),
    w.y
  );
}

float filmic(float x, float strength) {
  x = clamp(x, 0.0, 1.0);
  float a = 1.0 + strength * 0.85;
  float xa = pow(x, a);
  float ya = pow(1.0 - x, a);
  float s = xa / max(xa + ya, 1e-5);
  return mix(0.012, 0.975, s);
}

vec3 rgb2hsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  float e = 1.0e-10;
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
}

vec3 hsv2rgb(vec3 c) {
  vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
  vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
  return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}

float crosshairFlir(vec2 uv) {
  vec2 c = uv - 0.5;
  float h = smoothstep(0.0018, 0.0005, abs(c.y)) * step(0.015, abs(c.x)) * step(abs(c.x), 0.045);
  float v = smoothstep(0.0018, 0.0005, abs(c.x)) * step(0.015, abs(c.y)) * step(abs(c.y), 0.045);
  return clamp(h + v, 0.0, 1.0);
}

float scaleBar(vec2 uv) {
  return step(0.955, uv.x) * step(uv.x, 0.968) * step(0.22, uv.y) * step(uv.y, 0.78);
}

vec3 phosphorEmission(vec2 uv) {
  vec3 s = texture2D(tDiffuse, clamp(uv, 0.0, 1.0)).rgb;
  float peak = max(s.r, max(s.g, s.b));
  return s * smoothstep(0.45, 0.95, peak);
}

void main() {
  vec2 uv = vUv;
  vec2 dims = max(uResolution, vec2(1.0));
  vec2 texel = 1.0 / dims;
  vec4 orig = texture2D(tDiffuse, uv);

  // 0: Optical EO
  if (uMode == 0) {
    vec3 col = orig.rgb;
    col = clamp((col - 0.5) * 1.04 + 0.5, 0.0, 1.0);
    gl_FragColor = vec4(col, 1.0);
    return;
  }

  // 1: FLIR Thermal (extracted from thermal.js)
  if (uMode == 1) {
    float radius = sensorApertureRadius(uv, dims);
    float lensMask = sensorTubeMask(radius);
    float lensShading = max(1.0 - radius * radius * 0.14, 0.0);
    if (lensMask <= 0.0) {
      gl_FragColor = vec4(orig.rgb * (1.0 - uIntensity), 1.0);
      return;
    }

    float pixSize = mix(1.0, uPixelation, uIntensity);
    vec2 snappedUV = floor(uv * dims / pixSize) * pixSize / dims;
    vec2 sampleUV = mix(uv, snappedUV, uIntensity);

    vec3 blurred = vec3(0.0);
    float totalW = 0.0;
    for (int y = -2; y <= 2; y++) {
      for (int x = -2; x <= 2; x++) {
        float w = exp(-0.5 * float(x * x + y * y) / 2.0);
        blurred += texture2D(tDiffuse, clamp(sampleUV + vec2(float(x), float(y)) * texel * 1.5, 0.0, 1.0)).rgb * w;
        totalW += w;
      }
    }
    blurred /= totalW;

    vec3 src = mix(texture2D(tDiffuse, sampleUV).rgb, blurred, 0.32 * uIntensity);
    float luma = dot(src, LUMA_BT601);
    float sens = mix(0.25, 1.0, uSensitivity);
    float temp = clamp((luma - (0.5 - sens * 0.5)) / sens, 0.0, 1.0);

    // 12-band thermal contours
    float bandLine = abs(fract(temp * 12.0) - 0.5);
    float contour = smoothstep(0.04, 0.06, bandLine);
    temp *= mix(1.0, contour * 0.85 + 0.15, 0.28 * uIntensity);

    // Rising FBM thermal haze
    vec2 hp = vec2((sampleUV.x - 0.5) * dims.x / dims.y, sampleUV.y - 0.5) * 1.6;
    hp += vec2(0.018, -0.05) * uTime;
    hp += 0.6 * (fbm(hp * 0.7 + vec2(0.0, uTime * 0.03)) - 0.47);
    float haze = fbm(hp) - 0.47;
    float hotGuard = 1.0 - smoothstep(0.60, 0.88, temp);
    temp = clamp(temp + haze * 0.15 * hotGuard * uIntensity, 0.0, 1.0);

    float isBlackHot = step(0.5, uThermalMode);
    float thermalVal = mix(temp, 1.0 - temp, isBlackHot);

    // Soft hot-spot bloom
    float bloomAcc = 0.0;
    float bloomW = 0.0;
    for (int y = -2; y <= 2; y++) {
      for (int x = -2; x <= 2; x++) {
        float w = exp(-0.5 * float(x * x + y * y) / 3.0);
        float sL = dot(texture2D(tDiffuse, clamp(sampleUV + vec2(float(x), float(y)) * texel * 4.0, 0.0, 1.0)).rgb, LUMA_BT601);
        float sM = clamp((sL - (0.5 - sens * 0.5)) / sens, 0.0, 1.0);
        bloomAcc += smoothstep(0.62, 1.0, sM) * w;
        bloomW += w;
      }
    }
    float hotBloom = (bloomAcc / bloomW) * uBloom * 0.85;

    vec3 monoCol = vec3(thermalVal + hotBloom * mix(1.0, -0.45, isBlackHot));
    vec3 ironCol = ironbow(clamp(temp + hotBloom * 0.55, 0.0, 1.0));
    vec3 thermalColor = mix(monoCol, ironCol, step(0.5, uPalette));

    // Sensor noise
    float frame = mod(floor(uTime * 15.0), 251.0);
    thermalColor += (hash(floor(gl_FragCoord.xy) + frame * vec2(17.0, 31.0)) - 0.5) * 0.045 * uIntensity;

    // Crosshair + temperature scale bar
    float hud = crosshairFlir(uv) * 0.75;
    float bar = scaleBar(uv);
    if (bar > 0.0) {
      float barGrad = clamp((uv.y - 0.22) / 0.56, 0.0, 1.0);
      vec3 barCol = mix(vec3(mix(barGrad, 1.0 - barGrad, isBlackHot)), ironbow(barGrad), step(0.5, uPalette));
      thermalColor = mix(thermalColor, barCol, bar * 0.92);
    }
    thermalColor += hud * 0.65 * uIntensity;
    thermalColor *= lensShading * lensMask;
    gl_FragColor = vec4(mix(orig.rgb, clamp(thermalColor, 0.0, 1.0), uIntensity), 1.0);
    return;
  }

  // 2: NVG Gen-3 (extracted from surveillance.js)
  if (uMode == 2) {
    vec2 distUV = sensorBarrel(uv, SENSOR_NVG_K1 * uIntensity, SENSOR_NVG_K2 * uIntensity);
    float radius = sensorApertureRadius(uv, dims);
    float tubeMask = sensorTubeMask(radius);
    if (tubeMask <= 0.0 || distUV.x < 0.0 || distUV.x > 1.0 || distUV.y < 0.0 || distUV.y > 1.0) {
      gl_FragColor = vec4(orig.rgb * (1.0 - uIntensity), 1.0);
      return;
    }

    float pixSize = mix(1.0, uPixelation, uIntensity);
    vec2 snappedUV = floor(distUV * dims / pixSize) * pixSize / dims;
    vec2 sampleUV = mix(distUV, snappedUV, uIntensity);
    vec3 scene = texture2D(tDiffuse, sampleUV).rgb;

    float lum = dot(scene, LUMA_GAAS);
    float exposure = mix(0.65, 2.15, uGain);
    float response = pow(1.0 - exp(-1.25 * lum * exposure), 1.32);

    float lumN = dot(texture2D(tDiffuse, clamp(sampleUV + vec2(0.0, texel.y), 0.0, 1.0)).rgb, LUMA_GAAS);
    float lumS = dot(texture2D(tDiffuse, clamp(sampleUV - vec2(0.0, texel.y), 0.0, 1.0)).rgb, LUMA_GAAS);
    float lumE = dot(texture2D(tDiffuse, clamp(sampleUV + vec2(texel.x, 0.0), 0.0, 1.0)).rgb, LUMA_GAAS);
    float lumW = dot(texture2D(tDiffuse, clamp(sampleUV - vec2(texel.x, 0.0), 0.0, 1.0)).rgb, LUMA_GAAS);
    response = clamp(response + (lum - 0.25 * (lumN + lumS + lumE + lumW)) * exposure * 0.35, 0.0, 1.2);

    // Halation bloom
    float halo = 0.0;
    float haloW = 0.0;
    for (int y = -2; y <= 2; y++) {
      for (int x = -2; x <= 2; x++) {
        float w = exp(-float(x * x + y * y) / 6.0);
        float sL = dot(texture2D(tDiffuse, clamp(distUV + vec2(float(x), float(y)) * texel * 5.0, 0.0, 1.0)).rgb, LUMA_GAAS) * exposure;
        halo += smoothstep(0.55, 1.15, sL) * w;
        haloW += w;
      }
    }
    response += (halo / haloW) * uBloom * 1.1 * (1.0 - 0.45 * clamp(response, 0.0, 1.0));

    // Scintillation & rare sparkles at 15 Hz
    float frame = mod(floor(uTime * 15.0), 251.0);
    vec2 grainPx = floor(gl_FragCoord.xy);
    float grain = hash(grainPx + frame * vec2(37.0, 17.0)) + hash(grainPx * 1.618 + frame * vec2(11.0, 53.0)) - 1.0;
    float shadow = 1.0 - smoothstep(0.0, 0.85, response);
    response += grain * mix(0.055, 0.135, uGain) * (0.4 + 0.6 * shadow) * uIntensity;
    float sparkle = step(0.9988 - 0.0008 * uGain, hash(grainPx * 0.731 + frame * vec2(91.0, 7.0)));
    response += sparkle * shadow * 0.45 * uGain * uIntensity;
    response = max(response, 0.0);

    // Micro-channel plate + scanlines
    response *= 1.0 - channelPlate(gl_FragCoord.xy) * 0.045 * uIntensity;
    response *= 1.0 - mod(floor(gl_FragCoord.y), 2.0) * uScanlineStr * 0.22 * uIntensity;

    // P43 phosphor
    vec3 phosphor = vec3(0.24, 1.0, 0.30);
    vec3 phosphorHot = vec3(0.72, 1.0, 0.62);
    vec3 nvg = response * mix(phosphor, phosphorHot, smoothstep(0.76, 1.25, response));
    nvg = nvg / (1.0 + 0.18 * nvg) + vec3(0.004, 0.014, 0.007);
    nvg *= (1.0 - radius * radius * 0.12) * tubeMask;

    vec3 warpedOriginal = texture2D(tDiffuse, distUV).rgb;
    gl_FragColor = vec4(mix(warpedOriginal, clamp(nvg, 0.0, 1.0), uIntensity), 1.0);
    return;
  }

  // 3: Noir film (extracted from noir.js)
  if (uMode == 3) {
    float luma = dot(orig.rgb, LUMA_PAN);
    float tone = filmic(pow(max(luma, 0.0), 0.92), uContrastAmt * uIntensity);
    float frame = mod(floor(uTime * 15.0 + 0.5), 251.0);
    vec2 cssPx = gl_FragCoord.xy / max(1.0, uPixelRatio);
    float fine = hash(floor(cssPx * 1.15) + frame * vec2(23.0, 71.0));
    float clump = clumpedGrain(cssPx * 0.45 + frame * vec2(5.37, 13.61));
    float grain = mix(fine - 0.5, clamp((clump - 0.5) * 1.35, -0.5, 0.5), 0.58);
    float density = 4.0 * tone * (1.0 - tone) * (1.2 - 0.4 * tone);
    tone += grain * uGrainAmt * (0.20 + 0.035 * uGrainAmt) * density * uIntensity;
    vec2 c = uv * 2.0 - 1.0;
    c.x *= dims.x / dims.y;
    tone *= 1.0 - uVignetteAmt * 0.6 * smoothstep(0.45, 1.75, length(c)) * uIntensity;
    vec3 silver = clamp(tone * vec3(0.965, 0.995, 1.035), 0.0, 1.0);
    gl_FragColor = vec4(mix(orig.rgb, silver, uIntensity), 1.0);
    return;
  }

  // 4: Retro RGB aperture-grille CRT (extracted from retro.js)
  if (uMode == 4) {
    float curve = uDistortion * uIntensity;
    vec2 distUV = sensorBarrel(uv, SENSOR_CRT_K1 * curve, SENSOR_CRT_K2 * curve);
    float radius = min(dims.x, dims.y) * 0.04;
    vec2 corner = (abs(distUV - 0.5) - 0.5) * dims + radius;
    float edge = length(max(corner, 0.0)) + min(max(corner.x, corner.y), 0.0) - radius;
    float feather = min(dims.x, dims.y) * 0.012;
    float bezel = 1.0 - smoothstep(-feather, 0.0, edge);
    if (bezel <= 0.0) {
      gl_FragColor = vec4(orig.rgb * (1.0 - uIntensity), 1.0);
      return;
    }

    float stripeWidth = max(1.0, floor(2.0 * uPixelRatio + 0.5));
    float rowPitch = max(2.0, floor(4.0 * uPixelRatio + 0.5));
    vec2 pitchUV = vec2(3.0 * stripeWidth, rowPitch) / dims;
    float row = floor(gl_FragCoord.y / rowPitch);
    float samplePitch = max(1.0, uPixelation * uPixelRatio);
    vec2 pixUV = clamp((floor(distUV * dims / samplePitch) + 0.5) * samplePitch / dims, 0.0, 1.0);

    vec2 fromCentre = distUV * 2.0 - 1.0;
    float r2 = dot(fromCentre, fromCentre);
    vec2 fringe = fromCentre * r2 * (0.28 + 0.55 * uInstability * uIntensity) * stripeWidth / dims;
    vec3 sampled = texture2D(tDiffuse, pixUV).rgb;
    vec3 signal = vec3(
      texture2D(tDiffuse, clamp(pixUV + fringe, 0.0, 1.0)).r,
      sampled.g,
      texture2D(tDiffuse, clamp(pixUV - fringe, 0.0, 1.0)).b
    );
    signal += dot(sampled - signal, LUMA_BT601);
    vec3 warpedOriginal = texture2D(tDiffuse, clamp(distUV, 0.0, 1.0)).rgb;
    vec3 col = mix(warpedOriginal, signal, 0.72);

    vec2 cell = distUV / pitchUV - 0.5;
    vec2 centre = (floor(cell) + 0.5) * pitchUV;
    vec2 weight = smoothstep(0.0, 1.0, fract(cell));
    vec3 halo = mix(
      mix(phosphorEmission(centre), phosphorEmission(centre + vec2(pitchUV.x, 0.0)), weight.x),
      mix(phosphorEmission(centre + vec2(0.0, pitchUV.y)), phosphorEmission(centre + pitchUV), weight.x),
      weight.y
    );
    col += 0.22 * halo * (1.0 - col);

    float strip = floor(gl_FragCoord.x / stripeWidth);
    float channel = mod(strip, 3.0);
    vec3 grille = vec3(
      1.0 - step(0.5, abs(channel - 0.0)),
      1.0 - step(0.5, abs(channel - 1.0)),
      1.0 - step(0.5, abs(channel - 2.0))
    );
    col *= 0.88 + 0.36 * grille;
    float troughWidth = max(1.0, floor(rowPitch * 0.25 + 0.5));
    float trough = step(rowPitch - troughWidth, mod(gl_FragCoord.y, rowPitch));
    col *= (1.0 - 0.21 * trough) / (1.0 - 0.21 * troughWidth / rowPitch);

    float frame = mod(floor(uTime * 15.0 + 0.5), 251.0);
    float noise = hash(vec2(strip, row) + frame * vec2(5.0, 13.0)) - 0.5;
    col *= 1.0 + 0.09 * uInstability * noise;
    col *= vec3(1.01, 1.0, 0.98) * (1.0 - 0.12 * smoothstep(0.55, 2.0, r2));
    float sheen = smoothstep(0.50, 1.03, distUV.y - 0.18 * distUV.x);
    col += vec3(0.012, 0.016, 0.020) * sheen * (1.0 - clamp(dot(col, LUMA_BT601), 0.0, 1.0));
    col *= bezel;

    gl_FragColor = vec4(mix(warpedOriginal, clamp(col, 0.0, 1.0), uIntensity), 1.0);
    return;
  }

  // 5: Anime / Cel Atlas (extracted from anime.js)
  float luma = dot(orig.rgb, LUMA_BT601);
  float bands = mix(256.0, 4.0, uIntensity);
  float celLuma = floor(luma * bands + 0.5) / bands;
  vec3 celColor = orig.rgb * ((luma > 0.001) ? celLuma / luma : 1.0);
  vec3 hsv = rgb2hsv(celColor);
  hsv.y = min(hsv.y * (1.0 + 0.6 * uIntensity * uSaturation), 1.0);
  hsv.z = min(hsv.z * (1.0 + 0.1 * uIntensity), 1.0);
  vec3 saturated = hsv2rgb(hsv);
  vec3 left  = texture2D(tDiffuse, clamp(uv + vec2(-texel.x, 0.0), 0.0, 1.0)).rgb;
  vec3 right = texture2D(tDiffuse, clamp(uv + vec2( texel.x, 0.0), 0.0, 1.0)).rgb;
  vec3 up    = texture2D(tDiffuse, clamp(uv + vec2(0.0,  texel.y), 0.0, 1.0)).rgb;
  vec3 down  = texture2D(tDiffuse, clamp(uv + vec2(0.0, -texel.y), 0.0, 1.0)).rgb;
  float edge = sqrt(dot(right - left, right - left) + dot(up - down, up - down));
  float outline = 1.0 - smoothstep(0.05, mix(0.35, 0.1, uEdgeThick), edge) * 0.6 * uIntensity;
  vec3 result = saturated * vec3(1.02, 1.0, 0.95) * outline;
  gl_FragColor = vec4(mix(orig.rgb, clamp(result, 0.0, 1.0), uIntensity), 1.0);
}
`;
