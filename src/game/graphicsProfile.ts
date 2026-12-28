import { StageDef } from './types';

export interface StageLightingProfile {
  /** Normalized sun/key-light X position on screen [0..1] */
  sunX: number;
  /** Normalized sun/key-light Y position on screen [0..1] */
  sunY: number;
  /** Horizontal cast-shadow direction (-1 casts left, +1 casts right) */
  sunDirX: number;
  /** Key light RGB [0..1] */
  keyColor: [number, number, number];
  /** Ambient/sky fill RGB [0..1] */
  fillColor: [number, number, number];
  /** Subsurface scattering warm backlight RGB [0..1] */
  sssColor: [number, number, number];
  /** Volumetric fog tint RGB [0..1] */
  fogColor: [number, number, number];
  /** Volumetric fog strength [0..1] */
  fogDensity: number;
  /** Normalized Y where the fighting ground / water plane begins [0..1] */
  waterLevel: number;
  /** How strongly water caustics & ripple planar reflections appear [0..1] */
  waterStrength: number;
  /** Base floor glossiness for planar reflections [0..1] */
  glossBase: number;
  /** Cavity & ground ambient occlusion strength [0..1] */
  aoStrength: number;
  /** Dynamic normal-mapping relight strength [0..1] */
  normalStrength: number;
  /** Water caustics intensity [0..1] */
  causticsStrength: number;
  /** Water caustics RGB [0..1] */
  causticsColor: [number, number, number];
  /** Emissive bloom intensity [0..1.5] */
  bloomStrength: number;
  /** HDR luminance threshold before bloom extraction [0.5..1.0] */
  bloomThreshold: number;
  /** ACES filmic exposure multiplier */
  exposure: number;
  /** Contrast/saturation boost applied gently after ACES */
  saturation: number;
  /** Bright daylight / anime stage flag */
  isDaylight: boolean;
}

export interface PointLight2D {
  x: number; // normalized [0..1]
  y: number; // normalized [0..1]
  color: [number, number, number];
  radius: number; // normalized screen units
  intensity: number;
}

export function hexToRgb01(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [1, 0.9, 0.7];
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return [1, 0.9, 0.7];
  return [r / 255, g / 255, b / 255];
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Deterministic 2D hash returning [0..1] for repeatable procedural noise across platforms.
 */
export function hash2D(ix: number, iy: number, seed = 1337): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

/**
 * Smooth tileable 2D value noise (periodPx defines exact seamless wrap period).
 */
export function tileableValueNoise2D(
  x: number,
  y: number,
  periodX: number,
  periodY: number,
  seed = 1337
): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = smoothstep(x - x0);
  const fy = smoothstep(y - y0);

  const wx0 = ((x0 % periodX) + periodX) % periodX;
  const wx1 = (wx0 + 1) % periodX;
  const wy0 = ((y0 % periodY) + periodY) % periodY;
  const wy1 = (wy0 + 1) % periodY;

  const n00 = hash2D(wx0, wy0, seed);
  const n10 = hash2D(wx1, wy0, seed);
  const n01 = hash2D(wx0, wy1, seed);
  const n11 = hash2D(wx1, wy1, seed);

  const nx0 = n00 + (n10 - n00) * fx;
  const nx1 = n01 + (n11 - n01) * fx;
  return nx0 + (nx1 - nx0) * fy;
}

/**
 * Seamless multi-octave Fractional Brownian Motion (fBM) noise in [0..1].
 */
export function tileableFbm2D(
  u: number,
  v: number,
  baseFreq = 4,
  octaves = 4,
  seed = 1337
): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = baseFreq;

  for (let i = 0; i < octaves; i++) {
    sum += tileableValueNoise2D(u * freq, v * freq, freq, freq, seed + i * 97) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return norm > 0 ? sum / norm : 0.5;
}

/**
 * Narkowicz ACES Filmic Tone Mapping curve (single channel, linear HDR -> [0..1]).
 */
export function acesFilmicToneMap(x: number): number {
  const v = Math.max(0, x);
  const a = 2.51;
  const b = 0.03;
  const c = 2.43;
  const d = 0.59;
  const e = 0.14;
  return clamp01((v * (a * v + b)) / (v * (c * v + d) + e));
}

export function linearToSrgb(c: number): number {
  const v = clamp01(c);
  return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}

/**
 * Schlick approximation for Fresnel grazing-angle rim reflection intensity.
 */
export function schlickFresnel(cosTheta: number, f0 = 0.04, power = 4.2): number {
  const c = clamp01(cosTheta);
  return clamp01(f0 + (1 - f0) * Math.pow(1 - c, power));
}

/**
 * Computes soft directional shadow skew & penumbra parameters from fighter altitude and sun vector.
 */
export function computeDirectionalShadow(
  altitudePx: number,
  sunDirX: number,
  baseWidth = 1
): { skewX: number; scaleY: number; opacity: number; blurLayers: number; spreadX: number } {
  const h = Math.max(0, altitudePx);
  const heightFade = Math.max(0.28, 1 - h / 380);
  return {
    skewX: sunDirX * (0.42 + Math.min(0.45, h / 460)),
    scaleY: 0.28 + Math.min(0.14, h / 900),
    opacity: clamp01(0.58 * heightFade),
    blurLayers: h > 40 ? 3 : 2,
    spreadX: baseWidth * (1 + h / 340),
  };
}

/**
 * Computes Sobel tangent-space normal map (RGB bytes), roughness map (grayscale), and local cavity AO
 * from a linear height/luminance buffer + color cues.
 */
export function synthesizePbrSurfaceBuffers(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  profile: StageLightingProfile
): {
  normalRgba: Uint8ClampedArray;
  roughnessRgba: Uint8ClampedArray;
  aoRgba: Uint8ClampedArray;
} {
  const total = width * height;
  const lum = new Float32Array(total);
  const heights = new Float32Array(total);

  for (let y = 0; y < height; y++) {
    const v = y / Math.max(1, height - 1);
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const o = i * 4;
      const r = rgba[o] / 255;
      const g = rgba[o + 1] / 255;
      const b = rgba[o + 2] / 255;
      const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      lum[i] = l;
      // Add subtle procedural micro-relief fBM so even smooth painted flats carry tactile depth
      const micro = tileableFbm2D(x / width, v, 8, 3, 701) * 0.14;
      heights[i] = l * 0.86 + micro;
    }
  }

  const normalRgba = new Uint8ClampedArray(total * 4);
  const roughnessRgba = new Uint8ClampedArray(total * 4);
  const aoRgba = new Uint8ClampedArray(total * 4);
  const strength = 2.6 + profile.normalStrength * 1.4;

  const sampleH = (x: number, y: number): number => {
    const cx = x < 0 ? 0 : x >= width ? width - 1 : x;
    const cy = y < 0 ? 0 : y >= height ? height - 1 : y;
    return heights[cy * width + cx];
  };

  for (let y = 0; y < height; y++) {
    const v = y / Math.max(1, height - 1);
    const isFloorBand = v >= profile.waterLevel - 0.06;
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const o = i * 4;

      // 3x3 Sobel normal gradient
      const tl = sampleH(x - 1, y - 1);
      const t = sampleH(x, y - 1);
      const tr = sampleH(x + 1, y - 1);
      const ml = sampleH(x - 1, y);
      const mr = sampleH(x + 1, y);
      const bl = sampleH(x - 1, y + 1);
      const b = sampleH(x, y + 1);
      const br = sampleH(x + 1, y + 1);

      const dx = (tr + 2 * mr + br - (tl + 2 * ml + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const nx = -dx * invLen;
      const ny = -dy * invLen;
      const nz = invLen;

      normalRgba[o] = Math.round((nx * 0.5 + 0.5) * 255);
      normalRgba[o + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      normalRgba[o + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      normalRgba[o + 3] = 255;

      // Roughness estimation: blue/turquoise water & glossy floor tiles are smooth (low roughness);
      // warm ochre sand/stone/foliage are rougher (high roughness).
      const rC = rgba[o] / 255;
      const gC = rgba[o + 1] / 255;
      const bC = rgba[o + 2] / 255;
      const blueness = clamp01((bC - rC * 0.72) * 2.2);
      const l = lum[i];
      const noiseRough = (tileableFbm2D(x / width, v, 6, 3, 211) - 0.5) * 0.18;

      let rough = 0.72 + noiseRough - l * 0.12;
      if (isFloorBand) {
        const floorFactor = clamp01((v - (profile.waterLevel - 0.06)) / 0.12);
        const waterSmooth = profile.waterStrength * (0.55 + blueness * 0.45);
        const targetFloorRough = 0.62 - profile.glossBase * 0.34 - waterSmooth * 0.28;
        rough = rough * (1 - floorFactor) + (targetFloorRough + noiseRough * 0.6) * floorFactor;
      }
      if (blueness > 0.38 && v > 0.45) {
        rough *= 0.62;
      }
      const roughByte = Math.round(clamp01(rough) * 255);
      roughnessRgba[o] = roughByte;
      roughnessRgba[o + 1] = roughByte;
      roughnessRgba[o + 2] = roughByte;
      roughnessRgba[o + 3] = 255;

      // Local multi-radius cavity AO (darkens recessed cracks and lower contact horizon subtly)
      const avgWide =
        (sampleH(x - 3, y) +
          sampleH(x + 3, y) +
          sampleH(x, y - 3) +
          sampleH(x, y + 3) +
          sampleH(x - 2, y - 2) +
          sampleH(x + 2, y - 2) +
          sampleH(x - 2, y + 2) +
          sampleH(x + 2, y + 2)) /
        8;
      const cavity = clamp01(1 - Math.max(0, avgWide - heights[i]) * 2.4);
      const horizonCrease = Math.exp(-Math.pow((v - profile.waterLevel) / 0.09, 2)) * 0.14;
      const ao = clamp01((0.78 + cavity * 0.22) * (1 - horizonCrease));
      const aoByte = Math.round(ao * 255);
      aoRgba[o] = aoByte;
      aoRgba[o + 1] = aoByte;
      aoRgba[o + 2] = aoByte;
      aoRgba[o + 3] = 255;
    }
  }

  return { normalRgba, roughnessRgba, aoRgba };
}

/**
 * Returns a tailored cinematic lighting, water, fog, bloom, and ACES profile for every stage.
 */
export function getStageLightingProfile(stage: StageDef): StageLightingProfile {
  const accent = hexToRgb01(stage.accentColor);
  const ambient = hexToRgb01(stage.ambientColor);

  switch (stage.theme) {
    case 'planet_green':
      return {
        sunX: 0.358,
        sunY: 0.224,
        sunDirX: 0.72,
        keyColor: [1.0, 0.98, 0.78],
        fillColor: [0.36, 0.88, 0.56],
        sssColor: [1.0, 0.9, 0.58],
        fogColor: [0.54, 0.96, 0.52],
        fogDensity: 0.22,
        waterLevel: 0.66,
        waterStrength: 0.86,
        glossBase: 0.76,
        aoStrength: 0.28,
        normalStrength: 0.72,
        causticsStrength: 0.56,
        causticsColor: [0.65, 0.96, 1.0],
        bloomStrength: 0.42,
        bloomThreshold: 0.84,
        exposure: 0.98,
        saturation: 1.08,
        isDaylight: true,
      };
    case 'dakhla':
      return {
        sunX: 0.68,
        sunY: 0.22,
        sunDirX: -0.58,
        keyColor: [1.0, 0.94, 0.78],
        fillColor: [0.28, 0.78, 0.96],
        sssColor: [1.0, 0.82, 0.56],
        fogColor: [0.64, 0.9, 0.98],
        fogDensity: 0.24,
        waterLevel: 0.64,
        waterStrength: 0.95,
        glossBase: 0.82,
        aoStrength: 0.3,
        normalStrength: 0.68,
        causticsStrength: 0.66,
        causticsColor: [0.6, 0.98, 1.0],
        bloomStrength: 0.38,
        bloomThreshold: 0.85,
        exposure: 0.97,
        saturation: 1.06,
        isDaylight: true,
      };
    case 'waterfall_shrine':
      return {
        sunX: 0.52,
        sunY: 0.18,
        sunDirX: -0.25,
        keyColor: [0.92, 0.98, 0.94],
        fillColor: [0.24, 0.8, 0.76],
        sssColor: [0.68, 1.0, 0.86],
        fogColor: [0.58, 0.92, 0.9],
        fogDensity: 0.36,
        waterLevel: 0.68,
        waterStrength: 0.92,
        glossBase: 0.84,
        aoStrength: 0.34,
        normalStrength: 0.78,
        causticsStrength: 0.72,
        causticsColor: [0.55, 1.0, 0.95],
        bloomStrength: 0.4,
        bloomThreshold: 0.82,
        exposure: 0.96,
        saturation: 1.06,
        isDaylight: true,
      };
    case 'casablanca_mosque':
    case 'tangier':
    case 'essaouira':
      return {
        sunX: stage.theme === 'tangier' ? 0.62 : 0.28,
        sunY: 0.3,
        sunDirX: stage.theme === 'tangier' ? -0.62 : 0.62,
        keyColor: [1.0, 0.86, 0.64],
        fillColor: [0.26, 0.62, 0.92],
        sssColor: [1.0, 0.72, 0.45],
        fogColor: [0.68, 0.8, 0.92],
        fogDensity: 0.3,
        waterLevel: 0.68,
        waterStrength: 0.74,
        glossBase: 0.74,
        aoStrength: 0.34,
        normalStrength: 0.76,
        causticsStrength: 0.44,
        causticsColor: [0.62, 0.9, 1.0],
        bloomStrength: 0.42,
        bloomThreshold: 0.82,
        exposure: 0.97,
        saturation: 1.06,
        isDaylight: false,
      };
    case 'chefchaouen':
    case 'snow_temple':
      return {
        sunX: 0.7,
        sunY: 0.2,
        sunDirX: -0.55,
        keyColor: [0.96, 0.97, 1.0],
        fillColor: [0.42, 0.72, 1.0],
        sssColor: [0.85, 0.92, 1.0],
        fogColor: [0.68, 0.84, 0.98],
        fogDensity: 0.26,
        waterLevel: 0.7,
        waterStrength: stage.theme === 'chefchaouen' ? 0.34 : 0.22,
        glossBase: 0.62,
        aoStrength: 0.32,
        normalStrength: 0.76,
        causticsStrength: stage.theme === 'chefchaouen' ? 0.22 : 0.14,
        causticsColor: [0.72, 0.92, 1.0],
        bloomStrength: 0.36,
        bloomThreshold: 0.86,
        exposure: 0.96,
        saturation: 1.06,
        isDaylight: true,
      };
    default:
      // Warm Moroccan imperial sunset/desert arenas (Marrakech, Fes, Rabat, Meknes, Oujda, Merzouga, Ouarzazate, Agadir, Laayoune)
      return {
        sunX: 0.48,
        sunY: 0.28,
        sunDirX: 0.48,
        keyColor: [1.0, 0.82, 0.54],
        fillColor: [
          accent[0] * 0.55 + ambient[0] * 0.45,
          accent[1] * 0.55 + ambient[1] * 0.45,
          accent[2] * 0.55 + ambient[2] * 0.45,
        ],
        sssColor: [1.0, 0.66, 0.34],
        fogColor: [0.94, 0.66, 0.38],
        fogDensity: 0.28,
        waterLevel: 0.71,
        waterStrength: 0.18,
        glossBase: 0.56,
        aoStrength: 0.38,
        normalStrength: 0.82,
        causticsStrength: 0.12,
        causticsColor: [1.0, 0.88, 0.58],
        bloomStrength: 0.4,
        bloomThreshold: 0.84,
        exposure: 0.95,
        saturation: 1.08,
        isDaylight: false,
      };
  }
}
