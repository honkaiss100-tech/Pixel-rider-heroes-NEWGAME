/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// =============================================================================
// PROCEDURAL HD PIXEL VFX ENGINE (PHASE 04.9-P0.7)
//
// Pure, deterministic Canvas 2D HD pixel-art effect renderer replacing all
// static VFX sprite sheets. Every effect renders onto a low-resolution integer
// pixel grid with `imageSmoothingEnabled = false` so edges stay razor-sharp
// to match Kuuga's approved HD pixel-art sprites.
//
// Design guarantees:
//  - Strictly deterministic: output is a pure function of (kind, progress, seed).
//    Zero hidden state, zero lingering particles, exact ×1/×2 speed parity,
//    instant pause/resume/replay/seek/cancel.
//  - Bounded particle counts: fixed upper limits per effect type, zero DOM
//    node churn per frame, zero per-frame object-array leaks.
//  - Authentic Tokusatsu stepped pixel color ramps (bone-white → ancient gold
//    → flame orange → Kuuga crimson → charcoal ember smoke).
// =============================================================================

export type ProceduralPixelVfxKind =
  | 'impact_sparks'
  | 'belt_charge'
  | 'flame_punch'
  | 'flame_trail'
  | 'fire_explosion'
  | 'ground_shockwave'
  | 'ground_charge'
  | 'golden_aura'
  | 'ancient_absorption'
  | 'ember_burst'
  | 'signature_flash'
  | 'footstep_fire';

export interface ProceduralVfxGridSpec {
  readonly width: number;
  readonly height: number;
  readonly maxParticles: number;
}

/**
 * Virtual HD pixel grid resolutions & hard particle ceilings per effect kind.
 * Canvas scales cleanly via CSS `image-rendering: pixelated` with zero blur.
 */
export const PROCEDURAL_VFX_SPECS: Readonly<Record<ProceduralPixelVfxKind, ProceduralVfxGridSpec>> = {
  impact_sparks: { width: 88, height: 88, maxParticles: 36 },
  belt_charge: { width: 64, height: 64, maxParticles: 28 },
  flame_punch: { width: 96, height: 72, maxParticles: 44 },
  flame_trail: { width: 112, height: 88, maxParticles: 48 },
  fire_explosion: { width: 136, height: 136, maxParticles: 88 },
  ground_shockwave: { width: 144, height: 84, maxParticles: 72 },
  ground_charge: { width: 128, height: 72, maxParticles: 46 },
  golden_aura: { width: 96, height: 112, maxParticles: 44 },
  ancient_absorption: { width: 112, height: 112, maxParticles: 48 },
  ember_burst: { width: 108, height: 108, maxParticles: 32 },
  signature_flash: { width: 160, height: 64, maxParticles: 36 },
  footstep_fire: { width: 48, height: 36, maxParticles: 24 },
};

/** Hard global particle budget across the entire engine (per single effect call). */
export const PROCEDURAL_VFX_MAX_PARTICLES_PER_EFFECT = 88;

export type AdaptiveVfxQualityTier = 'full' | 'reduced';

export interface AdaptiveVfxQualitySnapshot {
  readonly tier: AdaptiveVfxQualityTier;
  /** Decorative ember/spark density scalar (1.0 in full, 0.6 in reduced). */
  readonly emberScale: number;
  /** Enable secondary ambient lighting bloom behind character/impact. */
  readonly secondaryGlow: boolean;
  /** Enable nonessential motion ghost afterimages behind fast dashes. */
  readonly allowAfterimages: boolean;
  /** Rolling average frame interval (ms) across the circular buffer. */
  readonly avgFrameMs: number;
  /** Effective FPS estimate derived from avgFrameMs. */
  readonly fps: number;
}

/**
 * Hysteresis-stabilized adaptive VFX quality monitor backed by a fixed
 * Float64Array circular buffer (zero per-frame heap allocations, zero extra rAF loops).
 * Degrades to 'reduced' only after sustained slow frames (>21.5ms avg) and
 * recovers to 'full' only after sustained fast frames (<15.8ms avg) to prevent
 * rapid quality switching.
 */
export class AdaptiveVfxQualityMonitor {
  private readonly buffer = new Float64Array(24);
  private index = 0;
  private count = 0;
  private sum = 0;
  private tier: AdaptiveVfxQualityTier = 'full';
  private lastSwitchMs = -Infinity;
  private cachedSnapshot: AdaptiveVfxQualitySnapshot = {
    tier: 'full',
    emberScale: 1,
    secondaryGlow: true,
    allowAfterimages: true,
    avgFrameMs: 16.67,
    fps: 60,
  };

  /** Records a raw frame delta (ms) and timestamp (ms) from the shared rAF clock. */
  recordFrame(deltaMs: number, nowMs: number): AdaptiveVfxQualitySnapshot {
    if (!Number.isFinite(deltaMs) || deltaMs <= 0 || deltaMs > 250) {
      return this.cachedSnapshot;
    }

    if (this.count === this.buffer.length) {
      this.sum -= this.buffer[this.index];
    } else {
      this.count += 1;
    }
    this.buffer[this.index] = deltaMs;
    this.sum += deltaMs;
    this.index = (this.index + 1) % this.buffer.length;

    const avg = this.sum / this.count;
    const fps = avg > 0 ? Math.min(240, 1000 / avg) : 60;
    const elapsedSinceSwitch = nowMs - this.lastSwitchMs;

    let nextTier: AdaptiveVfxQualityTier = this.tier;
    if (this.tier === 'full' && this.count >= 12 && avg > 21.5 && elapsedSinceSwitch >= 900) {
      nextTier = 'reduced';
      this.lastSwitchMs = nowMs;
    } else if (this.tier === 'reduced' && this.count >= 24 && avg < 15.8 && elapsedSinceSwitch >= 1800) {
      nextTier = 'full';
      this.lastSwitchMs = nowMs;
    }

    if (
      nextTier !== this.tier ||
      Math.abs(avg - this.cachedSnapshot.avgFrameMs) >= 0.4
    ) {
      this.tier = nextTier;
      this.cachedSnapshot =
        nextTier === 'reduced'
          ? {
              tier: 'reduced',
              emberScale: 0.6,
              secondaryGlow: false,
              allowAfterimages: false,
              avgFrameMs: avg,
              fps,
            }
          : {
              tier: 'full',
              emberScale: 1,
              secondaryGlow: true,
              allowAfterimages: true,
              avgFrameMs: avg,
              fps,
            };
    }

    return this.cachedSnapshot;
  }

  /** Returns the current immutable quality snapshot (zero allocation). */
  getSnapshot(): AdaptiveVfxQualitySnapshot {
    return this.cachedSnapshot;
  }

  /** Clears timing history on pause/tab-hide/replay without jarring tier reset. */
  resetClock(): void {
    this.buffer.fill(0);
    this.index = 0;
    this.count = 0;
    this.sum = 0;
  }

  /** Full deterministic reset (used by automated tests and cleanup). */
  reset(): void {
    this.resetClock();
    this.tier = 'full';
    this.lastSwitchMs = -Infinity;
    this.cachedSnapshot = {
      tier: 'full',
      emberScale: 1,
      secondaryGlow: true,
      allowAfterimages: true,
      avgFrameMs: 16.67,
      fps: 60,
    };
  }
}

/** Shared singleton monitor driven exclusively by the existing cutscene rAF loop. */
export const sharedAdaptiveVfxMonitor = new AdaptiveVfxQualityMonitor();

/** Reused scratch buffer to avoid allocating a 5-element alpha tuple per flame draw. */
const BAND_ALPHA_SCRATCH = new Float32Array(5);

export interface ProceduralVfxDrawOptions {
  /** Normalized timeline progress in [0..1]. */
  readonly progress: number;
  /** Optional tone override for aura/charge ('gold' | 'crimson'). */
  readonly tone?: 'gold' | 'crimson';
  /** Optional effect sub-mode ('gather' pulls inward embers during charge; 'trail' drives movement flames; 'impact' emphasizes burst). */
  readonly mode?: 'gather' | 'trail' | 'impact';
  /** Optional intensity scalar [0.1..1.5] (e.g. fading embers vs full surge). */
  readonly intensity?: number;
  /** Deterministic seed so multiple instances don't look identical. */
  readonly seed?: number;
  /** Mirror horizontally for left-facing characters. */
  readonly mirrorX?: boolean;
  /** Adaptive quality tier reducing decorative ember density to ~60% under sustained load. */
  readonly qualityTier?: AdaptiveVfxQualityTier;
}

/**
 * Minimal Canvas 2D surface subset used by the renderer (allows headless unit
 * tests to verify bounds, pixel alignment, and particle ceilings without DOM).
 */
export interface PixelCanvasContextLike {
  fillStyle: string | CanvasGradient | CanvasPattern;
  globalAlpha: number;
  imageSmoothingEnabled?: boolean;
  clearRect(x: number, y: number, w: number, h: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  save?(): void;
  restore?(): void;
  translate?(x: number, y: number): void;
  scale?(x: number, y: number): void;
}

// =============================================================================
// DETERMINISTIC HASH & COLOR RAMPS
// =============================================================================

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Fast deterministic hash returning [0..1) from an integer index + seed. */
function hash01(n: number, seed = 1337): number {
  let x = (Math.imul(n | 0, 374761393) + Math.imul(seed | 0, 668265263)) | 0;
  x = Math.imul(x ^ (x >>> 13), 1274126177) | 0;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

/** Smooth 1D value noise [0..1) for organic flickering flame motion. */
function noise1D(x: number, seed = 911): number {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return hash01(i, seed) * (1 - u) + hash01(i + 1, seed) * u;
}

/** Smooth 2D value noise [0..1) for temporally coherent organic pixel flame contours. */
function noise2D(x: number, y: number, seed = 911): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const h00 = hash01((Math.imul(xi, 374761) + Math.imul(yi, 668265)) | 0, seed);
  const h10 = hash01((Math.imul(xi + 1, 374761) + Math.imul(yi, 668265)) | 0, seed);
  const h01 = hash01((Math.imul(xi, 374761) + Math.imul(yi + 1, 668265)) | 0, seed);
  const h11 = hash01((Math.imul(xi + 1, 374761) + Math.imul(yi + 1, 668265)) | 0, seed);
  const nx0 = h00 + (h10 - h00) * u;
  const nx1 = h01 + (h11 - h01) * u;
  return nx0 + (nx1 - nx0) * v;
}

/** 2-octave FBM noise returning [0..1) with crisp organic variation & zero flicker. */
function fbm2D(x: number, y: number, seed = 911): number {
  return (
    noise2D(x, y, seed) * 0.66 +
    noise2D(x * 2.08 + 11.7, y * 2.08 + 5.3, seed + 19) * 0.34
  );
}

function easeOutCubic(t: number): number {
  const inv = 1 - clamp01(t);
  return 1 - inv * inv * inv;
}

function easeInOutQuad(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

/** Shared R5 Golden Fire Palette modeled on Ancient Warrior's approved energy look. */
export const R5_GOLDEN_FIRE_PALETTE = {
  hotCore: '#FFF4CE',
  brightEnergy: '#FFD66B',
  goldenFlame: '#EBA039',
  outerFlame: '#D95B20',
  darkEdge: '#8C271B',
} as const;

const PALETTE_GOLD = ['#ffffff', '#fff6cc', '#ffd166', '#f59e0b', '#b45309', '#78350f'] as const;
const PALETTE_GOLDEN_FIRE = [
  R5_GOLDEN_FIRE_PALETTE.hotCore,
  R5_GOLDEN_FIRE_PALETTE.brightEnergy,
  R5_GOLDEN_FIRE_PALETTE.goldenFlame,
  R5_GOLDEN_FIRE_PALETTE.outerFlame,
  R5_GOLDEN_FIRE_PALETTE.darkEdge,
] as const;
const PALETTE_CRIMSON_FIRE = [
  '#ffffff',
  '#fff3b0',
  '#ffba3b',
  '#ff6b1a',
  '#d92b2b',
  '#8c181d',
  '#3b0f14',
] as const;
const PALETTE_SMOKE = ['#4a2d28', '#3a2b29', '#2b2424', '#1d191a'] as const;
const PALETTE_DUST = ['#e9d3a8', '#c8b08a', '#9c8364', '#6d5843'] as const;
const PALETTE_ROCK = ['#59493f', '#3c302b', '#261e1b'] as const;
const PALETTE_SIGNATURE = {
  ivory: '#faf5e8',
  antiqueGold: '#d4b477',
  brightGold: '#f3d58d',
  crimson: '#b91c1c',
  deepCrimson: '#6b1419',
  charcoal: '#14171f',
} as const;

/** Crisp integer pixel plot helper (zero subpixel blur). */
function px(
  ctx: PixelCanvasContextLike,
  x: number,
  y: number,
  size: number,
  color: string,
  alpha = 1
): void {
  if (alpha <= 0.02 || size <= 0) return;
  ctx.fillStyle = color;
  ctx.globalAlpha = alpha > 1 ? 1 : alpha;
  ctx.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(size)), Math.max(1, Math.round(size)));
}

/** Crisp horizontal/vertical rectangle helper for sparks, floor cracks, and streaks. */
function pxRect(
  ctx: PixelCanvasContextLike,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  alpha = 1
): void {
  if (alpha <= 0.02 || w <= 0 || h <= 0) return;
  ctx.fillStyle = color;
  ctx.globalAlpha = alpha > 1 ? 1 : alpha;
  ctx.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
}

/** Plots a crisp pixel-stepped filled disc (for smoke/fire lobes, never smooth arc). */
function pxDisc(
  ctx: PixelCanvasContextLike,
  cx: number,
  cy: number,
  radius: number,
  color: string,
  alpha = 1,
  aspectY = 1
): void {
  if (alpha <= 0.02 || radius < 0.8) return;
  const r = Math.round(radius);
  const ry = Math.max(1, Math.round(radius * aspectY));
  const ix = Math.round(cx);
  const iy = Math.round(cy);
  ctx.fillStyle = color;
  ctx.globalAlpha = alpha > 1 ? 1 : alpha;
  for (let dy = -ry; dy <= ry; dy++) {
    const ny = dy / ry;
    const span = Math.floor(r * Math.sqrt(Math.max(0, 1 - ny * ny)));
    if (span <= 0) continue;
    ctx.fillRect(ix - span, iy + dy, span * 2 + 1, 1);
  }
}

/** Plots a stepped directional pixel streak (for sharp sparks & kinetic trails). */
function pxStreak(
  ctx: PixelCanvasContextLike,
  x0: number,
  y0: number,
  dx: number,
  dy: number,
  steps: number,
  headSize: number,
  headColor: string,
  tailColor: string,
  alpha: number
): void {
  if (alpha <= 0.02 || steps <= 0) return;
  for (let s = steps; s >= 0; s--) {
    const u = s / steps; // 0 = head, 1 = tail
    const sx = x0 - dx * u;
    const sy = y0 - dy * u;
    const sz = u < 0.35 ? headSize : Math.max(1, headSize - 1);
    const col = u < 0.3 ? headColor : tailColor;
    px(ctx, sx - sz * 0.5, sy - sz * 0.5, sz, col, alpha * (1 - u * 0.72));
  }
}

/**
 * Fast run-length row emitter for scalar-field organic pixel fire.
 * Groups consecutive integer pixels sharing the same color band into one crisp
 * `fillRect` call — zero checkerboard gaps, zero blurred edges, minimal draw calls.
 */
function emitFlameBandRow(
  ctx: PixelCanvasContextLike,
  y: number,
  xStart: number,
  xEnd: number,
  sampleBand: (x: number, y: number) => number,
  bandAlphas: Float32Array | readonly number[]
): void {
  let runStart = xStart;
  let runBand = -1;
  let lastBand = -1;
  for (let x = xStart; x <= xEnd; x++) {
    const band = x < xEnd ? sampleBand(x, y) : -1;
    if (band !== runBand) {
      if (runBand >= 0 && bandAlphas[runBand] > 0.02) {
        if (runBand !== lastBand) {
          ctx.fillStyle = PALETTE_GOLDEN_FIRE[runBand];
          const a = bandAlphas[runBand];
          ctx.globalAlpha = a > 1 ? 1 : a;
          lastBand = runBand;
        }
        ctx.fillRect(runStart, y, x - runStart, 1);
      }
      runStart = x;
      runBand = band;
    }
  }
}

// =============================================================================
// INDIVIDUAL PROCEDURAL HD PIXEL EFFECTS
// =============================================================================

/**
 * 1. Mighty Punch / Contact Impact Sparks
 * Razor-sharp gold-white flash cross with directional pixel spark bursts.
 * Zero generic star icons — asymmetric organic burst vectors + gravity decay.
 */
function drawImpactSparks(
  ctx: PixelCanvasContextLike,
  w: number,
  h: number,
  t: number,
  seed: number,
  intensity: number,
  emberScale = 1
): number {
  const cx = w * 0.5;
  const cy = h * 0.5;
  let emitted = 0;

  // Brief golden-white contact flash core (0.0 → 0.34, low controlled bloom)
  if (t < 0.34) {
    const coreP = t / 0.34;
    const r = (1 - coreP) * 7.5 * intensity + 1.8;
    pxDisc(ctx, cx, cy, r * 1.18, PALETTE_GOLDEN_FIRE[2], (1 - coreP) * 0.72);
    pxDisc(ctx, cx, cy, r * 0.76, PALETTE_GOLDEN_FIRE[1], (1 - coreP) * 0.92);
    pxDisc(ctx, cx, cy, Math.max(1.2, r * 0.38), PALETTE_GOLDEN_FIRE[0], 1 - coreP * 0.65);
    const flare = Math.round((1 - coreP * 0.52) * 16 * intensity);
    pxRect(ctx, cx - flare, cy - 1, flare * 2, 2, PALETTE_GOLDEN_FIRE[0], (1 - coreP) * 0.9);
    pxRect(ctx, cx - 1, cy - flare * 0.72, 2, flare * 1.44, PALETTE_GOLDEN_FIRE[1], (1 - coreP) * 0.82);
  }

  // Compact broken kinetic shock ring (clean golden pixel ticks)
  if (t > 0.04 && t < 0.6) {
    const rp = (t - 0.04) / 0.56;
    const ringR = 4 + easeOutCubic(rp) * 22 * intensity;
    const ringAlpha = (1 - rp) * 0.68;
    const dots = 16;
    for (let i = 0; i < dots; i++) {
      if (i % 3 === 1 && rp > 0.34) continue;
      const a = (i / dots) * Math.PI * 2 + hash01(i, seed) * 0.14;
      px(
        ctx,
        cx + Math.cos(a) * ringR,
        cy + Math.sin(a) * ringR,
        rp < 0.35 ? 2 : 1,
        rp < 0.3 ? PALETTE_GOLDEN_FIRE[1] : PALETTE_GOLDEN_FIRE[2],
        ringAlpha
      );
    }
  }

  // Varied compact directional pixel embers with short streak tails & gravity drop
  // (scales to ~60% in reduced adaptive quality while preserving core flash & ring)
  const count = emberScale < 1 ? Math.max(12, Math.round(24 * emberScale)) : 24;
  const maxLife = 0.9;
  for (let i = 0; i < count; i++) {
    emitted++;
    const delay = hash01(i, seed + 11) * 0.1;
    const localT = (t - delay) / (maxLife - delay);
    if (localT <= 0 || localT >= 1) continue;

    const baseAngle = (i / count) * Math.PI * 2 + (hash01(i, seed + 3) - 0.5) * 0.38;
    const speed = (13 + hash01(i, seed + 7) * 21) * intensity;
    const drag = easeOutCubic(localT);
    const grav = localT * localT * 9.5;
    const x = cx + Math.cos(baseAngle) * speed * drag;
    const y = cy + Math.sin(baseAngle) * speed * drag + grav;
    const tailLen = (1 - localT) * (3.5 + hash01(i, seed + 19) * 5.2);
    const dx = Math.cos(baseAngle) * tailLen;
    const dy = Math.sin(baseAngle) * tailLen;
    const headCol =
      localT < 0.25
        ? PALETTE_GOLDEN_FIRE[0]
        : localT < 0.52
          ? PALETTE_GOLDEN_FIRE[1]
          : localT < 0.78
            ? PALETTE_GOLDEN_FIRE[2]
            : PALETTE_GOLDEN_FIRE[3];
    const tailCol = localT < 0.5 ? PALETTE_GOLDEN_FIRE[2] : PALETTE_GOLDEN_FIRE[4];
    const headSz = i % 3 === 0 && localT < 0.38 ? 2 : 1;
    const alpha = (1 - localT * localT) * 0.92;

    pxStreak(ctx, x, y, dx, dy, localT < 0.38 ? 4 : 3, headSz, headCol, tailCol, alpha);
  }

  return emitted;
}

/**
 * 2. Arcle Belt Ignition Charge (tight crimson-gold crackles radiating from belt gem).
 */
function drawBeltCharge(
  ctx: PixelCanvasContextLike,
  w: number,
  h: number,
  t: number,
  seed: number,
  intensity: number
): number {
  const cx = w * 0.5;
  const cy = h * 0.5;
  const pulse = 0.78 + Math.sin(t * Math.PI * 2) * 0.22;
  const r = (6 + pulse * 4) * intensity;

  // Compact stepped diamond flare (ancient belt crest resonance)
  pxDisc(ctx, cx, cy, r * 1.1, PALETTE_CRIMSON_FIRE[4], 0.42 * pulse);
  pxDisc(ctx, cx, cy, r * 0.72, PALETTE_GOLD[2], 0.74 * pulse);
  pxDisc(ctx, cx, cy, r * 0.38, PALETTE_GOLD[0], 0.96);

  // Horizontal stepped gleam aligned with the belt band
  const wing = Math.round((10 + pulse * 7) * intensity);
  pxRect(ctx, cx - wing, cy - 1, wing * 2, 2, PALETTE_GOLD[1], 0.65 * pulse);
  pxRect(ctx, cx - 1, cy - wing * 0.55, 2, wing * 1.1, PALETTE_GOLD[0], 0.7 * pulse);

  // 16 crackling crimson-gold pixel sparks popping outward from the Arcle gem
  let emitted = 0;
  for (let i = 0; i < 16; i++) {
    emitted++;
    const phase = (t + hash01(i, seed + 5)) % 1;
    const angle = (i / 16) * Math.PI * 2 + hash01(i, seed + 23) * 0.35;
    const dist = 4 + easeOutCubic(phase) * 18 * intensity;
    const jitter = (noise1D(t * 8 + i * 3.1, seed) - 0.5) * 3;
    const x = cx + Math.cos(angle) * dist + jitter;
    const y = cy + Math.sin(angle) * dist - phase * 4;
    const col = phase < 0.3 ? PALETTE_GOLD[0] : phase < 0.65 ? PALETTE_GOLD[2] : PALETTE_CRIMSON_FIRE[4];
    px(ctx, x, y, phase < 0.4 ? 2 : 1, col, (1 - phase) * 0.92);
  }
  return emitted;
}

/**
 * 3. Mighty Assault Connected Organic Golden Fist Flame (R5)
 * Uses a fast run-length scalar-field FBM contour quantized into the exact 5-stop
 * Ancient Warrior golden fire ramp. Seamless periodic phase guarantees zero flicker.
 * Anchor locked strictly at knuckle core (w * 0.68, h * 0.50).
 */
function drawFlamePunch(
  ctx: PixelCanvasContextLike,
  w: number,
  h: number,
  t: number,
  seed: number,
  intensity: number,
  mode: 'gather' | 'trail' | 'impact' = 'trail',
  emberScale = 1
): number {
  const noseX = w * 0.68;
  const noseY = h * 0.5;
  const scale = Math.max(0.18, intensity);
  const phase = t * Math.PI * 2;
  const pCos = Math.cos(phase);
  const pSin = Math.sin(phase);
  const reachX = (mode === 'gather' ? 22 : 44) * scale;
  const halfH = (mode === 'gather' ? 14 : 18) * scale;

  const x0 = Math.max(0, Math.floor(noseX - reachX - 6));
  const x1 = Math.min(w, Math.ceil(noseX + 10 * scale));
  const y0 = Math.max(0, Math.floor(noseY - halfH - 6));
  const y1 = Math.min(h, Math.ceil(noseY + halfH + 3));

  const alphaMul = Math.min(1, 0.92 * Math.min(1.1, scale + 0.15));
  BAND_ALPHA_SCRATCH[0] = alphaMul;
  BAND_ALPHA_SCRATCH[1] = alphaMul * 0.96;
  BAND_ALPHA_SCRATCH[2] = alphaMul * 0.92;
  BAND_ALPHA_SCRATCH[3] = alphaMul * 0.86;
  BAND_ALPHA_SCRATCH[4] = alphaMul * 0.72;

  // Connected organic teardrop flame silhouette with seamless periodic FBM flicker
  const sampleBand = (x: number, y: number): number => {
    const dx = noseX + 1.5 - x; // 0 at knuckles, grows rearward
    if (dx < -7.5 * scale || dx > reachX) return -1;
    const u = Math.max(0, dx / reachX); // 0 = fist nose, 1 = tail tip
    // Slight upward curl + smooth teardrop taper
    const curlY = -u * u * 5.2 * scale;
    const dy = (y - (noseY + curlY));
    const width =
      dx < 0
        ? 8.5 * scale * Math.sqrt(Math.max(0, 1 - (dx / (7.5 * scale)) ** 2))
        : (10.5 * (1 - u * 0.82) + Math.sin(u * Math.PI) * 3.2) * scale;
    if (width <= 0.4) return -1;

    const baseEnv = 1 - Math.abs(dy) / width;
    if (baseEnv <= -0.35) return -1;

    const n = fbm2D(x * 0.11 + pCos * 0.85, y * 0.13 + pSin * 0.85, seed + 17);
    const tailFade = dx < 0 ? 1 - Math.abs(dx) / (8.5 * scale) : 1 - u * 0.82;
    const field = baseEnv * 0.85 + (n - 0.36) * (0.5 + u * 0.65) + tailFade * 0.36 - 0.18;

    if (field >= 0.92 && u < 0.28) return 0; // #FFF4CE hot core
    if (field >= 0.68 && u < 0.56) return 1; // #FFD66B bright energy
    if (field >= 0.46) return 2;             // #EBA039 golden flame
    if (field >= 0.27) return 3;             // #D95B20 outer flame
    if (field >= 0.16) return 4;             // #8C271B dark edge
    return -1;
  };

  for (let y = y0; y < y1; y++) {
    emitFlameBandRow(ctx, y, x0, x1, sampleBand, BAND_ALPHA_SCRATCH);
  }

  let emitted = 16; // connected flame contour budget credit

  if (mode === 'gather') {
    // Inward-moving golden energy embers converging onto the attacking fist during charge
    const gatherCount = emberScale < 1 ? Math.max(9, Math.round(18 * emberScale)) : 18;
    for (let i = 0; i < gatherCount; i++) {
      emitted++;
      const u = (t * 1.45 + hash01(i, seed + 41)) % 1;
      const inv = 1 - easeInOutQuad(u);
      const ang = (i / gatherCount) * Math.PI * 2 + hash01(i, seed + 47) * 0.4;
      const startR = (15 + hash01(i, seed + 53) * 18) * Math.max(0.75, scale);
      const r = inv * startR;
      const swirl = ang + u * (i % 2 === 0 ? 0.9 : -0.9);
      const ex = noseX + Math.cos(swirl) * r;
      const ey = noseY + Math.sin(swirl) * r * 0.82;
      const pdx = Math.cos(swirl) * 3.5;
      const pdy = Math.sin(swirl) * 2.9;
      const col = u > 0.62 ? PALETTE_GOLDEN_FIRE[0] : u > 0.32 ? PALETTE_GOLDEN_FIRE[1] : PALETTE_GOLDEN_FIRE[2];
      pxStreak(ctx, ex, ey, pdx, pdy, 2, u > 0.55 ? 2 : 1, col, PALETTE_GOLDEN_FIRE[3], Math.sin(u * Math.PI) * 0.92);
    }
    return emitted;
  }

  // Varied dynamic directional trailing embers shedding cleanly off the moving fist
  const trailCount = emberScale < 1 ? Math.max(9, Math.round(18 * emberScale)) : 18;
  for (let i = 0; i < trailCount; i++) {
    emitted++;
    const speedVar = 1.2 + hash01(i, seed + 59) * 0.85;
    const u = (t * speedVar + hash01(i, seed + 61)) % 1;
    const spreadY = (hash01(i, seed + 67) - 0.5) * 22 * scale;
    const ex = noseX + 2 - easeOutCubic(u) * (36 + hash01(i, seed + 71) * 18) * scale;
    const ey = noseY + spreadY - u * 8.5 * scale + Math.sin(u * 7 + i) * 2.2;
    const sz = i % 3 === 0 && u < 0.5 ? 2 : 1;
    const col =
      u < 0.24
        ? PALETTE_GOLDEN_FIRE[0]
        : u < 0.48
          ? PALETTE_GOLDEN_FIRE[1]
          : u < 0.72
            ? PALETTE_GOLDEN_FIRE[2]
            : u < 0.88
              ? PALETTE_GOLDEN_FIRE[3]
              : PALETTE_GOLDEN_FIRE[4];
    const alpha = Math.sin(u * Math.PI) * 0.94 * Math.min(1, scale + 0.15);
    if (i % 2 === 0 && u < 0.65) {
      pxStreak(ctx, ex, ey, -3.5 * (1 - u * 0.5), -0.6, 2, sz, col, PALETTE_GOLDEN_FIRE[3], alpha);
    } else {
      px(ctx, ex, ey, sz, col, alpha);
    }
  }

  return emitted;
}

/**
 * 4. Mighty Kick Connected Organic Golden Boot Flame & Gather Effect (R5)
 * Uses a fast run-length scalar-field FBM contour oriented strictly along the
 * kicking trajectory. Sole hot-core locked strictly at (w * 0.84, h * 0.76).
 *   mode='gather': inward-moving golden embers converging into the boot + gradual flame buildup.
 *   mode='trail' : dense golden dive flame + short directional spark streaks + shedding embers.
 */
function drawFlameTrail(
  ctx: PixelCanvasContextLike,
  w: number,
  h: number,
  t: number,
  seed: number,
  intensity: number,
  mode: 'gather' | 'trail' | 'impact' = 'trail',
  emberScale = 1
): number {
  // Exact ~28° boot-aligned vector matching Kuuga's measured extended leg (F13: 30.8°, F14: 24.9°)
  const tipX = w * 0.82;
  const tipY = h * 0.74;
  const tailX = w * 0.24;
  const tailY = h * 0.43;
  const dx = tailX - tipX;
  const dy = tailY - tipY;
  const len = Math.hypot(dx, dy);
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const scale = Math.max(0.24, intensity);
  const phase = t * Math.PI * 2;
  const pCos = Math.cos(phase);
  const pSin = Math.sin(phase);
  const maxSpan = len * (mode === 'gather' ? 0.56 : 0.96) * Math.min(1.06, scale);

  const alphaMul = Math.min(1, 0.95 * Math.min(1.06, scale + 0.16));
  BAND_ALPHA_SCRATCH[0] = alphaMul;
  BAND_ALPHA_SCRATCH[1] = alphaMul * 0.96;
  BAND_ALPHA_SCRATCH[2] = alphaMul * 0.9;
  BAND_ALPHA_SCRATCH[3] = alphaMul * 0.82;
  BAND_ALPHA_SCRATCH[4] = alphaMul * 0.68;

  const pad = Math.ceil(16 * scale + 6);
  const x0 = Math.max(0, Math.floor(Math.min(tipX, tipX + ux * maxSpan) - pad));
  const x1 = Math.min(w, Math.ceil(Math.max(tipX, tipX + ux * maxSpan) + pad));
  const y0 = Math.max(0, Math.floor(Math.min(tipY, tipY + uy * maxSpan) - pad));
  const y1 = Math.min(h, Math.ceil(Math.max(tipY, tipY + uy * maxSpan) + pad));

  const sampleBand = (x: number, y: number): number => {
    const rx = x - tipX;
    const ry = y - tipY;
    const along = rx * ux + ry * uy; // 0 at kicking sole, + toward lower shin/tail
    if (along < -11 * scale || along > maxSpan) return -1;
    const perp = rx * nx + ry * ny;
    const u = Math.max(0, along / Math.max(1, maxSpan));
    // Rounded fiery boot-sole wrap tapering organically into flickering leg-hugging tongues
    const halfW =
      along < 0
        ? 11.5 * scale * Math.sqrt(Math.max(0, 1 - (along / (11.5 * scale)) ** 2))
        : (12.8 * (1 - u * 0.64) + Math.sin(u * Math.PI * 1.4) * 3.4) * scale;
    if (halfW <= 0.4) return -1;

    // Slight upward curl only at the very tail tip for natural flame lick
    const lickOffset = u > 0.35 ? -Math.pow(u - 0.35, 1.6) * 6.5 * scale : 0;
    const baseEnv = 1 - Math.abs(perp - lickOffset) / halfW;
    if (baseEnv <= -0.35) return -1;

    const n = fbm2D(x * 0.11 + pCos * 0.92, y * 0.11 + pSin * 0.92, seed + 29);
    const lickNoise = fbm2D(x * 0.08 - pSin * 0.75, y * 0.14 + pCos * 0.8, seed + 53);
    const tailFade = along < 0 ? 1 - Math.abs(along) / (11.5 * scale) : 1 - u * 0.82;
    const field =
      baseEnv * 0.86 +
      (n - 0.36) * (0.46 + u * 0.64) +
      (lickNoise - 0.45) * u * 0.36 +
      tailFade * 0.4 -
      0.16;

    if (field >= 0.88 && u < 0.28) return 0; // #FFF4CE hot sole core
    if (field >= 0.66 && u < 0.56) return 1; // #FFD66B bright energy
    if (field >= 0.45) return 2;             // #EBA039 golden flame
    if (field >= 0.26) return 3;             // #D95B20 outer flame
    if (field >= 0.16) return 4;             // #8C271B dark edge
    return -1;
  };

  for (let y = y0; y < y1; y++) {
    emitFlameBandRow(ctx, y, x0, x1, sampleBand, BAND_ALPHA_SCRATCH);
  }

  let emitted = 16;

  if (mode === 'gather') {
    // Inward-moving golden embers gathering straight into Kuuga's kicking foot (SHOT 02)
    const gatherCount = emberScale < 1 ? Math.max(10, Math.round(20 * emberScale)) : 20;
    for (let i = 0; i < gatherCount; i++) {
      emitted++;
      const u = (t * 1.35 + hash01(i, seed + 83)) % 1;
      const inv = 1 - easeInOutQuad(u);
      const startAng = (i / gatherCount) * Math.PI * 2 + hash01(i, seed + 89) * 0.45;
      const swirl = startAng + u * (i % 2 === 0 ? 1.15 : -1.15);
      const r = inv * (16 + hash01(i, seed + 97) * 20) * Math.max(0.75, scale);
      const ex = tipX + Math.cos(swirl) * r;
      const ey = tipY + Math.sin(swirl) * r * 0.86;
      const col = u > 0.62 ? PALETTE_GOLDEN_FIRE[0] : u > 0.3 ? PALETTE_GOLDEN_FIRE[1] : PALETTE_GOLDEN_FIRE[2];
      pxStreak(ctx, ex, ey, Math.cos(swirl) * 3.8, Math.sin(swirl) * 3.2, 2, u > 0.55 ? 2 : 1, col, PALETTE_GOLDEN_FIRE[3], Math.sin(u * Math.PI) * 0.94);
    }
    return emitted;
  }

  // Short directional golden spark streaks & varied buoyant embers peeling off the diving boot
  const streakCount = emberScale < 1 ? Math.max(8, Math.round(16 * emberScale)) : 16;
  for (let i = 0; i < streakCount; i++) {
    emitted++;
    const speedVar = 1.4 + hash01(i, seed + 71) * 0.7;
    const u = (t * speedVar + hash01(i, seed + 73)) % 1;
    const side = (hash01(i, seed + 79) - 0.5) * 20 * scale;
    const sx = tipX + ux * (u * maxSpan) + nx * side;
    const sy = tipY + uy * (u * maxSpan) + ny * side;
    const col = u < 0.28 ? PALETTE_GOLDEN_FIRE[0] : u < 0.58 ? PALETTE_GOLDEN_FIRE[1] : PALETTE_GOLDEN_FIRE[2];
    pxStreak(
      ctx,
      sx,
      sy,
      ux * (4.2 + (1 - u) * 5) * scale,
      uy * (4.2 + (1 - u) * 5) * scale,
      3,
      u < 0.36 ? 2 : 1,
      col,
      PALETTE_GOLDEN_FIRE[3],
      Math.sin(u * Math.PI) * 0.92 * Math.min(1, scale + 0.1)
    );
  }

  const emberCount = emberScale < 1 ? Math.max(6, Math.round(12 * emberScale)) : 12;
  for (let i = 0; i < emberCount; i++) {
    emitted++;
    const u = (t * 1.55 + hash01(i, seed + 101)) % 1;
    const side = (hash01(i, seed + 103) - 0.5) * 26 * scale;
    const ex = tipX + ux * (u * maxSpan * 0.78) + nx * side;
    const ey = tipY + uy * (u * maxSpan * 0.78) + ny * side - u * 7 * scale;
    const col = u < 0.3 ? PALETTE_GOLDEN_FIRE[1] : u < 0.65 ? PALETTE_GOLDEN_FIRE[2] : PALETTE_GOLDEN_FIRE[4];
    px(ctx, ex, ey, u < 0.4 && i % 2 === 0 ? 2 : 1, col, Math.sin(u * Math.PI) * 0.9);
  }

  return emitted;
}

/**
 * 5. Mighty Kick Natural Delayed Pixel Fire Explosion (R5)
 * Connected multi-lobe FBM scalar-field burst — NO circles, NO rectangular pillars,
 * NO checkerboard grids, NO long spikes, NO excessive screen coverage.
 *   0.00–0.20: Brief golden-white ignition flash
 *   0.06–0.70: Expanding asymmetric connected golden-orange fire clusters
 *   0.26–0.90: Subtle organic pixel smoke crown dissolving upward
 *   0.05–0.92: Dynamic outward-moving varied-size embers
 *   0.95–1.00: Strictly empty (zero lingering pixels)
 */
function drawFireExplosion(
  ctx: PixelCanvasContextLike,
  w: number,
  h: number,
  t: number,
  seed: number,
  intensity: number,
  emberScale = 1
): number {
  const cx = w * 0.5;
  const baseY = h * 0.69;
  const scale = Math.max(0.2, intensity);
  let emitted = 0;

  // Phase 1: Subtle organic smoke wisps rising softly behind the cooling flame rim
  if (t > 0.28 && t < 0.94) {
    const sp = (t - 0.28) / 0.66;
    const smokeFade = sp < 0.38 ? (sp / 0.38) * 0.54 : Math.max(0, 1 - (sp - 0.38) / 0.62) * 0.54;
    if (smokeFade > 0.03) {
      const sx0 = Math.max(8, Math.floor(cx - 50 * scale));
      const sx1 = Math.min(w - 8, Math.ceil(cx + 50 * scale));
      const sy0 = Math.max(10, Math.floor(baseY - 78 * scale));
      const sy1 = Math.min(h - 6, Math.ceil(baseY - 6 * scale));
      const rise = easeOutCubic(sp) * 28 * scale;
      for (let y = sy0; y < sy1; y++) {
        let runStart = sx0;
        let inSmoke = false;
        for (let x = sx0; x <= sx1; x++) {
          let hit = false;
          if (x < sx1) {
            const dxL = (x - (cx - 18 * scale)) / (24 * (0.65 + sp * 0.45) * scale);
            const dyL = (y - (baseY - 26 * scale - rise)) / (18 * (0.65 + sp * 0.35) * scale);
            const dxR = (x - (cx + 15 * scale)) / (22 * (0.65 + sp * 0.48) * scale);
            const dyR = (y - (baseY - 30 * scale - rise * 1.1)) / (19 * (0.65 + sp * 0.38) * scale);
            const dxC = (x - (cx - 2 * scale)) / (20 * (0.7 + sp * 0.42) * scale);
            const dyC = (y - (baseY - 40 * scale - rise * 1.18)) / (18 * (0.7 + sp * 0.32) * scale);
            const lobe = Math.max(1 - (dxL * dxL + dyL * dyL), 1 - (dxR * dxR + dyR * dyR), 1 - (dxC * dxC + dyC * dyC));
            if (lobe > -0.22) {
              const n = fbm2D(x * 0.085, y * 0.095 + sp * 1.6, seed + 131);
              hit = lobe + (n - 0.46) * 0.72 > 0.28 + sp * 0.28;
            }
          }
          if (hit !== inSmoke) {
            if (inSmoke) {
              ctx.fillStyle = sp < 0.42 ? PALETTE_SMOKE[0] : sp < 0.74 ? PALETTE_SMOKE[1] : PALETTE_SMOKE[2];
              ctx.globalAlpha = smokeFade;
              ctx.fillRect(runStart, y, x - runStart, 1);
            }
            runStart = x;
            inSmoke = hit;
          }
        }
      }
      emitted += 12;
    }
  }

  // Phase 2: Asymmetric connected organic golden-orange fire clusters (max ~74px tall inside 136px grid)
  if (t < 0.86) {
    const fp = t / 0.86;
    const expand = fp < 0.22 ? 0.34 + easeOutCubic(fp / 0.22) * 0.72 : 1.06 + (fp - 0.22) * 0.1;
    const decay = fp < 0.48 ? 0 : (fp - 0.48) / 0.52;
    const fireAlpha = fp < 0.52 ? 1 : Math.max(0, 1 - decay * decay);

    if (fireAlpha > 0.03) {
      BAND_ALPHA_SCRATCH[0] = fireAlpha;
      BAND_ALPHA_SCRATCH[1] = fireAlpha * 0.96;
      BAND_ALPHA_SCRATCH[2] = fireAlpha * 0.94;
      BAND_ALPHA_SCRATCH[3] = fireAlpha * 0.88;
      BAND_ALPHA_SCRATCH[4] = fireAlpha * 0.76;
      const fx0 = Math.max(6, Math.floor(cx - 56 * scale));
      const fx1 = Math.min(w - 6, Math.ceil(cx + 56 * scale));
      const fy0 = Math.max(12, Math.floor(baseY - 78 * scale));
      const fy1 = Math.min(h - 6, Math.ceil(baseY + 14 * scale));

      // 3 asymmetric overlapping organic flame lobes (wide base + off-center crest — never a pillar or circle)
      const c1x = cx - 18 * expand * scale;
      const c1y = baseY - (14 + fp * 16) * scale;
      const c2x = cx + 17 * expand * scale;
      const c2y = baseY - (17 + fp * 18) * scale;
      const c3x = cx + 2 * expand * scale;
      const c3y = baseY - (25 + fp * 22) * scale;

      const sampleBand = (x: number, y: number): number => {
        const d1 = 1 - (((x - c1x) / (25 * expand * scale)) ** 2 + ((y - c1y) / (20 * expand * scale)) ** 2);
        const d2 = 1 - (((x - c2x) / (23 * expand * scale)) ** 2 + ((y - c2y) / (22 * expand * scale)) ** 2);
        const d3 = 1 - (((x - c3x) / (24 * expand * scale)) ** 2 + ((y - c3y) / (28 * expand * scale)) ** 2);
        const env = Math.max(d1, d2, d3);
        if (env <= -0.3) return -1;

        const n = fbm2D(x * 0.095 + fp * 0.5, y * 0.1 - fp * 2.1, seed + 23);
        const field = env * 0.92 + (n - 0.38) * 0.72 - decay * 0.78;
        if (field >= 0.84 && fp < 0.42) return 0; // #FFF4CE hot core
        if (field >= 0.64 && fp < 0.64) return 1; // #FFD66B bright energy
        if (field >= 0.43) return 2;              // #EBA039 golden flame
        if (field >= 0.25) return 3;              // #D95B20 outer flame
        if (field >= 0.14) return 4;              // #8C271B dark edge
        return -1;
      };

      for (let y = fy0; y < fy1; y++) {
        emitFlameBandRow(ctx, y, fx0, fx1, sampleBand, BAND_ALPHA_SCRATCH);
      }
      emitted += 24;
    }
  }

  // Phase 1: Brief crisp golden-white ignition cross (controlled bloom)
  if (t < 0.22) {
    const cp = t / 0.22;
    const arm = Math.round((1 - cp * 0.35) * 26 * scale);
    const core = Math.max(2, Math.round((1 - cp * 0.5) * 8 * scale));
    pxRect(ctx, cx - core, baseY - 18 * scale - core * 0.8, core * 2, core * 1.6, PALETTE_GOLDEN_FIRE[0], 1 - cp * 0.6);
    pxRect(ctx, cx - arm, baseY - 18 * scale - 1, arm * 2, 2, PALETTE_GOLDEN_FIRE[1], (1 - cp) * 0.82);
    pxRect(ctx, cx - 1, baseY - 18 * scale - arm * 0.6, 2, arm * 1.2, PALETTE_GOLDEN_FIRE[0], (1 - cp) * 0.74);
  }

  // Ground-hugging amber blast lip (subtle perspective rim)
  if (t > 0.04 && t < 0.68) {
    const rp = (t - 0.04) / 0.64;
    const rx = (12 + easeOutCubic(rp) * 42) * scale;
    const ry = rx * 0.2;
    const dots = 20;
    for (let i = 0; i < dots; i++) {
      if (i % 4 === 2 && rp > 0.4) continue;
      const a = (i / dots) * Math.PI * 2;
      px(
        ctx,
        cx + Math.cos(a) * rx,
        baseY + 7 + Math.sin(a) * ry,
        rp < 0.35 ? 2 : 1,
        rp < 0.3 ? PALETTE_GOLDEN_FIRE[1] : PALETTE_GOLDEN_FIRE[3],
        (1 - rp) * 0.76
      );
    }
  }

  // Dynamic outward-moving sparks & rising embers (all cleanly extinguish before t=0.95;
  // decorative ember count scales to ~60% under reduced adaptive quality while fire lobes stay intact)
  if (t < 0.92) {
    const sparkFade = 1 - t / 0.92;
    const sparkCount = emberScale < 1 ? Math.max(11, Math.round(22 * emberScale)) : 22;
    for (let i = 0; i < sparkCount; i++) {
      emitted++;
      const a = -Math.PI * 0.08 + (i / Math.max(1, sparkCount - 1)) * (-Math.PI * 0.84) + (hash01(i, seed + 41) - 0.5) * 0.28;
      const spd = (20 + hash01(i, seed + 43) * 32) * scale;
      const p = easeOutCubic(t);
      const x = cx + Math.cos(a) * spd * p;
      const y = baseY - 10 + Math.sin(a) * spd * 0.72 * p + t * t * 14;
      const col = t < 0.3 ? PALETTE_GOLDEN_FIRE[0] : t < 0.58 ? PALETTE_GOLDEN_FIRE[1] : PALETTE_GOLDEN_FIRE[3];
      pxStreak(
        ctx,
        x,
        y,
        Math.cos(a) * (1 - t) * 6.5,
        Math.sin(a) * (1 - t) * 5.5,
        3,
        t < 0.36 && i % 2 === 0 ? 2 : 1,
        col,
        PALETTE_GOLDEN_FIRE[4],
        sparkFade * 0.92
      );
    }
  }

  const risingCount = emberScale < 1 ? Math.max(10, Math.round(20 * emberScale)) : 20;
  for (let i = 0; i < risingCount; i++) {
    emitted++;
    const delay = hash01(i, seed + 59) * 0.2;
    const u = (t - delay) / (0.94 - delay);
    if (u <= 0 || u >= 1) continue;
    const ex = cx + (hash01(i, seed + 61) - 0.5) * 62 * scale + Math.sin(u * 6 + i) * 3.5;
    const ey = baseY + 2 - easeOutCubic(u) * 52 * scale;
    const col =
      u < 0.26
        ? PALETTE_GOLDEN_FIRE[0]
        : u < 0.5
          ? PALETTE_GOLDEN_FIRE[1]
          : u < 0.76
            ? PALETTE_GOLDEN_FIRE[2]
            : PALETTE_GOLDEN_FIRE[4];
    px(ctx, ex, ey, u < 0.4 && i % 3 === 0 ? 2 : 1, col, (1 - u) * 0.9);
  }

  return emitted;
}

/**
 * 6. Ground Shockwave / Crater / Debris / Dust Cloud (Launch, Blast & Landing)
 */
function drawGroundShockwave(
  ctx: PixelCanvasContextLike,
  w: number,
  h: number,
  t: number,
  seed: number,
  intensity: number
): number {
  const cx = w * 0.5;
  const floorY = h * 0.7;
  const p = easeOutCubic(t);
  const fade = t < 0.7 ? 1 : (1 - t) / 0.3;
  let emitted = 0;

  // Fractured dark crater lip & glowing amber fissure lines
  const crackW = Math.round((14 + p * 42) * intensity);
  pxDisc(ctx, cx, floorY, crackW * 0.6, PALETTE_ROCK[2], fade * 0.72, 0.24);
  pxDisc(ctx, cx, floorY, crackW * 0.34, PALETTE_CRIMSON_FIRE[3], fade * (1 - t * 0.75), 0.2);
  pxDisc(ctx, cx, floorY, crackW * 0.18, PALETTE_GOLD[1], fade * (1 - t * 0.85), 0.18);

  // Expanding perspective shockwave rim sweeping outward horizontally
  const waveRx = (12 + p * 54) * intensity;
  const waveRy = Math.max(2, waveRx * 0.22);
  const segs = 28;
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const wx = cx + Math.cos(a) * waveRx;
    const wy = floorY + Math.sin(a) * waveRy;
    px(
      ctx,
      wx,
      wy,
      t < 0.45 ? 2 : 1,
      t < 0.35 ? PALETTE_GOLD[1] : PALETTE_DUST[0],
      fade * (1 - t * 0.6) * 0.9
    );
  }

  // Secondary lifted air-ring rising off the stone floor
  if (t > 0.08 && t < 0.82) {
    const lp = (t - 0.08) / 0.74;
    const lrx = (10 + lp * 36) * intensity;
    const ly = floorY - lp * 32;
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      px(ctx, cx + Math.cos(a) * lrx, ly + Math.sin(a) * (lrx * 0.18), 1, PALETTE_DUST[0], (1 - lp) * 0.68);
    }
  }

  // 28 billowing pixel dust clouds spreading left & right along floor
  for (let i = 0; i < 28; i++) {
    emitted++;
    const side = i % 2 === 0 ? 1 : -1;
    const u = Math.min(1, t * (0.9 + hash01(i, seed + 13) * 0.35));
    const dx = side * (8 + easeOutCubic(u) * (20 + hash01(i, seed + 17) * 34)) * intensity;
    const dy = -easeOutCubic(u) * (6 + hash01(i, seed + 19) * 14);
    const dr = (4 + hash01(i, seed + 23) * 5.5) * (0.7 + u * 0.5) * (1 - u * 0.45);
    const col = u < 0.3 ? PALETTE_DUST[0] : u < 0.65 ? PALETTE_DUST[1] : PALETTE_DUST[2];
    pxDisc(ctx, cx + dx, floorY + dy, dr, col, (1 - u * 0.86) * 0.82, 0.68);
  }

  // 20 tumbling stone debris shards launched upward under gravity
  for (let i = 0; i < 20; i++) {
    emitted++;
    const side = i % 2 === 0 ? 1 : -1;
    const vx = side * (12 + hash01(i, seed + 31) * 36) * intensity;
    const vy = -(26 + hash01(i, seed + 37) * 32) * intensity;
    const g = 74;
    const x = cx + vx * t;
    const y = Math.min(floorY + 3, floorY + vy * t + 0.5 * g * t * t);
    const sz = hash01(i, seed + 41) > 0.5 ? 3 : 2;
    const col = hash01(i, seed + 43) > 0.5 ? PALETTE_ROCK[0] : PALETTE_ROCK[1];
    px(ctx, x, y, sz, col, fade * 0.96);
    if (sz === 3) {
      px(ctx, x + 1, y, 1, PALETTE_ROCK[2], fade * 0.9);
    }
  }

  return emitted;
}

/**
 * 7. Ground Energy Charge Ring (Kuuga pre-leap concentration on floor)
 */
function drawGroundCharge(
  ctx: PixelCanvasContextLike,
  w: number,
  h: number,
  t: number,
  seed: number,
  intensity: number
): number {
  const cx = w * 0.5;
  const floorY = h * 0.68;
  let emitted = 0;

  // Dual pulsing perspective energy rings
  for (let ring = 0; ring < 2; ring++) {
    const rp = (t + ring * 0.5) % 1;
    const rx = (14 + easeOutCubic(rp) * 42) * intensity;
    const ry = rx * 0.23;
    const segs = 26;
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2 + t * 1.4;
      const col = rp < 0.3 ? PALETTE_GOLD[0] : rp < 0.65 ? PALETTE_GOLD[2] : PALETTE_CRIMSON_FIRE[3];
      px(ctx, cx + Math.cos(a) * rx, floorY + Math.sin(a) * ry, rp < 0.45 ? 2 : 1, col, (1 - rp) * 0.86);
    }
  }

  // Rising gravel specks & ancient energy sparks lifting off the cracked floor
  for (let i = 0; i < 24; i++) {
    emitted++;
    const u = (t * 1.3 + hash01(i, seed + 11)) % 1;
    const a = (i / 24) * Math.PI * 2;
    const dist = (10 + hash01(i, seed + 17) * 34) * intensity;
    const x = cx + Math.cos(a) * dist;
    const y = floorY + Math.sin(a) * dist * 0.22 - easeOutCubic(u) * (18 + hash01(i, seed + 23) * 18);
    const col = i % 3 === 0 ? PALETTE_ROCK[0] : u < 0.4 ? PALETTE_GOLD[1] : PALETTE_CRIMSON_FIRE[3];
    px(ctx, x, y, i % 4 === 0 ? 2 : 1, col, (1 - u) * 0.9);
  }

  return emitted;
}

/**
 * 8. Golden / Crimson-Gold Rising Aura
 * Sinuous flickering flame tongues flanking Kuuga's silhouette (zero blob glow).
 */
function drawGoldenAura(
  ctx: PixelCanvasContextLike,
  w: number,
  h: number,
  t: number,
  seed: number,
  intensity: number,
  tone: 'gold' | 'crimson'
): number {
  const cx = w * 0.5;
  const baseY = h * 0.86;
  const ramp =
    tone === 'crimson'
      ? [PALETTE_GOLD[1], PALETTE_CRIMSON_FIRE[2], PALETTE_CRIMSON_FIRE[3], PALETTE_CRIMSON_FIRE[4]]
      : [PALETTE_GOLD[0], PALETTE_GOLD[1], PALETTE_GOLD[2], PALETTE_GOLD[3]];
  let emitted = 0;

  // 18 sinuous rising flame tongues wrapping around silhouette base
  for (let i = 0; i < 18; i++) {
    emitted++;
    const norm = i / 17 - 0.5; // -0.5..0.5 across width
    const edgeBias = Math.abs(norm) * 2; // higher tongues near flanks so character face stays readable
    const phase = (t + hash01(i, seed + 3)) % 1;
    const xBase = cx + norm * (48 + edgeBias * 14);
    const height = (26 + edgeBias * 28 + hash01(i, seed + 9) * 18) * intensity * (0.78 + Math.sin(phase * Math.PI) * 0.3);

    const segments = 5;
    for (let s = 0; s < segments; s++) {
      const su = s / (segments - 1);
      const sway = (noise1D(t * 5 + i * 1.4 + su * 2.2, seed + 17) - 0.5) * 9 * su;
      const sx = xBase + sway - norm * su * 6;
      const sy = baseY - su * height;
      const sr = Math.max(1, (1 - su * 0.72) * (3.8 + edgeBias * 1.6));
      const col = ramp[Math.min(ramp.length - 1, Math.floor(su * ramp.length))];
      pxDisc(ctx, sx, sy, sr, col, (1 - su * 0.76) * 0.62 * intensity);
    }
  }

  // 24 crisp floating golden energy motes drifting upward around aura
  for (let i = 0; i < 24; i++) {
    emitted++;
    const u = (t * 1.1 + hash01(i, seed + 41)) % 1;
    const x = cx + (hash01(i, seed + 47) - 0.5) * 66 + Math.sin(u * 8 + i) * 3;
    const y = baseY - u * (68 + hash01(i, seed + 53) * 24);
    const col = u < 0.35 ? ramp[0] : u < 0.7 ? ramp[2] : ramp[3];
    px(ctx, x, y, i % 3 === 0 ? 2 : 1, col, Math.sin(u * Math.PI) * 0.88 * intensity);
  }

  return emitted;
}

/**
 * 9. Ancient Warrior Golden Energy Absorption
 * Luminous stepped pixel energy streams & ancient golden motes flowing INWARD
 * toward Kuuga's Arcle belt/chest during Stack activation, then gently fading.
 */
function drawAncientAbsorption(
  ctx: PixelCanvasContextLike,
  w: number,
  h: number,
  t: number,
  seed: number,
  intensity: number
): number {
  const cx = w * 0.5;
  const cy = h * 0.52; // chest / Arcle belt focal point
  let emitted = 0;

  // Soft pulsing inward golden crest at core (peaks smoothly around t=0.55)
  const coreGain = Math.sin(t * Math.PI);
  if (coreGain > 0.08) {
    const r = (5 + coreGain * 9) * intensity;
    pxDisc(ctx, cx, cy, r * 1.35, PALETTE_GOLD[3], coreGain * 0.28);
    pxDisc(ctx, cx, cy, r * 0.85, PALETTE_GOLD[2], coreGain * 0.48);
    pxDisc(ctx, cx, cy, r * 0.42, PALETTE_GOLD[0], coreGain * 0.76);
  }

  // 36 spiraling energy particles pulled straight INTO Kuuga's Arcle belt
  for (let i = 0; i < 36; i++) {
    emitted++;
    const delay = hash01(i, seed + 7) * 0.38;
    const u = (t - delay) / (0.88 - delay * 0.4);
    if (u <= 0 || u >= 1) continue;

    const inv = 1 - easeInOutQuad(u); // 1 = outer rim, 0 = absorbed into belt
    const startAngle = (i / 36) * Math.PI * 2 + hash01(i, seed + 13) * 0.5;
    const swirl = u * (i % 2 === 0 ? 1.35 : -1.35);
    const startR = 30 + hash01(i, seed + 19) * 24;
    const r = inv * startR * intensity;
    const a = startAngle + swirl;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r * 0.92;
    const prevR = Math.min(startR, r + 6);
    const prevA = a - (i % 2 === 0 ? 0.14 : -0.14);
    const dx = x - (cx + Math.cos(prevA) * prevR);
    const dy = y - (cy + Math.sin(prevA) * prevR * 0.92);
    const alpha = Math.sin(u * Math.PI) * 0.94;
    const headCol = u > 0.65 ? PALETTE_GOLD[0] : u > 0.3 ? PALETTE_GOLD[1] : PALETTE_GOLD[2];

    pxStreak(ctx, x, y, dx, dy, 3, u > 0.55 ? 2 : 1, headCol, PALETTE_GOLD[3], alpha);
  }

  // 12 gentle outward fade-out motes released once energy settles
  if (t > 0.52) {
    const fp = (t - 0.52) / 0.48;
    for (let i = 0; i < 12; i++) {
      emitted++;
      const a = (i / 12) * Math.PI * 2 + seed * 0.1;
      const r = 8 + easeOutCubic(fp) * 32 * intensity;
      px(
        ctx,
        cx + Math.cos(a) * r,
        cy + Math.sin(a) * r - fp * 10,
        fp < 0.4 ? 2 : 1,
        fp < 0.5 ? PALETTE_GOLD[1] : PALETTE_GOLD[3],
        (1 - fp) * 0.85
      );
    }
  }

  return emitted;
}

/**
 * 10. Ambient Rising Ember Burst (heroic aftermath & glowing recovery fade)
 */
function drawEmberBurst(
  ctx: PixelCanvasContextLike,
  w: number,
  h: number,
  t: number,
  seed: number,
  intensity: number,
  emberScale = 1
): number {
  const cx = w * 0.5;
  const baseY = h * 0.84;
  let emitted = 0;
  const count = emberScale < 1 ? Math.max(14, Math.round(28 * emberScale)) : 28;

  for (let i = 0; i < count; i++) {
    emitted++;
    const speedVar = 0.88 + hash01(i, seed + 17) * 0.52;
    const u = (t * speedVar + hash01(i, seed + 29)) % 1;
    const spreadX = (hash01(i, seed + 31) - 0.5) * w * 0.78;
    const drift = Math.sin(u * 6 + i * 1.7) * (3 + hash01(i, seed + 37) * 4);
    const x = cx + spreadX + drift;
    const y = baseY - easeOutCubic(u) * h * (0.56 + hash01(i, seed + 41) * 0.24);
    const alpha = Math.sin(u * Math.PI) * 0.9 * intensity;
    const col =
      u < 0.22
        ? PALETTE_GOLDEN_FIRE[0]
        : u < 0.46
          ? PALETTE_GOLDEN_FIRE[1]
          : u < 0.7
            ? PALETTE_GOLDEN_FIRE[2]
            : u < 0.86
              ? PALETTE_GOLDEN_FIRE[3]
              : PALETTE_GOLDEN_FIRE[4];
    const sz = i % 4 === 0 && u < 0.5 ? 2 : 1;
    if (i % 5 === 0 && u < 0.65) {
      pxRect(ctx, Math.round(x), Math.round(y), sz, sz + 1, col, alpha);
    } else {
      px(ctx, x, y, sz, col, alpha);
    }
  }
  return emitted;
}

/**
 * 11. Signature Cut-in Glint & Crest Flash (R1)
 * Crisp ivory/antique-gold/crimson horizontal sweep, stepped diamond crest ticks,
 * and halftone pixel motes for the cut-in title lock and eye-focus beat.
 */
function drawSignatureFlash(
  ctx: PixelCanvasContextLike,
  w: number,
  h: number,
  t: number,
  seed: number,
  intensity: number
): number {
  const cy = h * 0.5;
  const sweepX = -16 + easeOutCubic(t) * (w + 32);
  const pulse = Math.sin(t * Math.PI);
  let emitted = 0;

  // Razor horizontal ivory-gold visor glint band
  const bandAlpha = Math.min(1, pulse * 0.95 * intensity);
  if (bandAlpha > 0.04) {
    const beamLen = Math.round((34 + (1 - Math.abs(t - 0.5) * 1.4) * 76) * intensity);
    pxRect(ctx, sweepX - beamLen * 0.65, cy - 2, beamLen * 1.3, 4, PALETTE_SIGNATURE.crimson, bandAlpha * 0.45);
    pxRect(ctx, sweepX - beamLen * 0.5, cy - 1, beamLen, 2, PALETTE_SIGNATURE.antiqueGold, bandAlpha * 0.85);
    pxRect(ctx, sweepX - beamLen * 0.34, cy - 1, beamLen * 0.68, 1, PALETTE_SIGNATURE.ivory, bandAlpha);
  }

  // Stepped diamond glint core traveling along sweep line
  const coreX = Math.max(8, Math.min(w - 8, sweepX));
  const coreR = (3 + pulse * 4) * intensity;
  if (pulse > 0.12) {
    pxDisc(ctx, coreX, cy, coreR * 1.35, PALETTE_SIGNATURE.antiqueGold, pulse * 0.45);
    pxDisc(ctx, coreX, cy, coreR * 0.72, PALETTE_SIGNATURE.ivory, pulse * 0.95);
    // Crisp stepped cross flare
    const armX = Math.round((10 + pulse * 18) * intensity);
    const armY = Math.round((5 + pulse * 10) * intensity);
    pxRect(ctx, coreX - armX, cy - 1, armX * 2, 2, PALETTE_SIGNATURE.ivory, pulse * 0.92);
    pxRect(ctx, coreX - 1, cy - armY, 2, armY * 2, PALETTE_SIGNATURE.brightGold, pulse * 0.88);
  }

  // 20 crisp directional antique-gold & crimson pixel sparks
  for (let i = 0; i < 20; i++) {
    emitted++;
    const spawnT = hash01(i, seed + 17) * 0.65;
    const u = (t - spawnT) / Math.max(0.18, 1 - spawnT);
    if (u <= 0 || u >= 1) continue;
    const dir = i % 2 === 0 ? 1 : -1;
    const baseX = (0.12 + hash01(i, seed + 3) * 0.76) * w;
    const baseY = cy + (hash01(i, seed + 9) - 0.5) * h * 0.56;
    const x = baseX + dir * easeOutCubic(u) * (10 + hash01(i, seed + 23) * 20);
    const y = baseY - easeOutCubic(u) * (hash01(i, seed + 29) - 0.5) * 14;
    const col =
      i % 4 === 0
        ? PALETTE_SIGNATURE.ivory
        : i % 3 === 0
          ? PALETTE_SIGNATURE.crimson
          : PALETTE_SIGNATURE.antiqueGold;
    pxStreak(
      ctx,
      x,
      y,
      dir * (1 - u) * 7,
      0,
      2,
      u < 0.35 ? 2 : 1,
      col,
      PALETTE_SIGNATURE.deepCrimson,
      Math.sin(u * Math.PI) * 0.9 * intensity
    );
  }

  // 16 subtle stepped halftone square diamonds at upper & lower panel edges
  for (let i = 0; i < 16; i++) {
    emitted++;
    const laneX = (i + 0.5) * (w / 16);
    const isTop = i % 2 === 0;
    const laneY = isTop ? 5 + (i % 3) * 3 : h - 7 - (i % 3) * 3;
    const dist = Math.abs(laneX - sweepX) / (w * 0.38);
    if (dist >= 1) continue;
    const a = (1 - dist) * pulse * 0.72 * intensity;
    const sz = dist < 0.45 ? 3 : 2;
    const col = i % 3 === 0 ? PALETTE_SIGNATURE.ivory : i % 2 === 0 ? PALETTE_SIGNATURE.antiqueGold : PALETTE_SIGNATURE.crimson;
    px(ctx, laneX, laneY, sz, col, a);
  }

  return emitted;
}

/**
 * 12. Procedural Grounded Footstep Fire (R8)
 * Compact, irregular golden pixel flame cluster anchored at stationary battlefield
 * foot-contact coordinates. Natural growth (0..0.22), flicker (0.22..0.55), and
 * fade (0.55..0.94); strictly empty at t >= 0.95. No ground rings or body trails.
 */
function drawFootstepFire(
  ctx: PixelCanvasContextLike,
  w: number,
  h: number,
  t: number,
  seed: number,
  intensity: number,
  emberScale = 1
): number {
  if (t >= 0.95) return 0;
  const cx = w * 0.5;
  const baseY = h * 0.8;
  const grow = t < 0.22 ? 0.35 + easeOutCubic(t / 0.22) * 0.65 : 1;
  const fade = t < 0.52 ? 1 : Math.max(0, 1 - ((t - 0.52) / 0.42) ** 1.4);
  const scale = Math.max(0.2, intensity) * grow;
  if (fade <= 0.03) return 0;

  BAND_ALPHA_SCRATCH[0] = fade;
  BAND_ALPHA_SCRATCH[1] = fade * 0.95;
  BAND_ALPHA_SCRATCH[2] = fade * 0.9;
  BAND_ALPHA_SCRATCH[3] = fade * 0.84;
  BAND_ALPHA_SCRATCH[4] = fade * 0.72;

  const fx0 = Math.max(4, Math.floor(cx - 16 * scale));
  const fx1 = Math.min(w - 4, Math.ceil(cx + 16 * scale));
  const fy0 = Math.max(3, Math.floor(baseY - 22 * scale));
  const fy1 = Math.min(h - 2, Math.ceil(baseY + 4));

  const sampleBand = (x: number, y: number): number => {
    const ry = baseY - y; // + upward from stone contact
    if (ry < -3 || ry > 21 * scale) return -1;
    const u = Math.max(0, ry / Math.max(1, 21 * scale));
    const sway = Math.sin(u * 4 + t * 9 + seed) * 2.2 * u;
    const halfW = (10.5 * (1 - u * 0.78) + Math.sin(u * Math.PI) * 2.2) * scale;
    if (halfW <= 0.3) return -1;
    const env = 1 - Math.abs(x - (cx + sway)) / halfW;
    if (env <= -0.3) return -1;
    const n = fbm2D(x * 0.2 + seed * 0.13, y * 0.2 - t * 3.8, seed + 61);
    const field = env * 0.92 + (n - 0.38) * (0.52 + u * 0.45) - u * 0.34;
    if (field >= 0.82 && u < 0.32 && t < 0.58) return 0; // #FFF4CE
    if (field >= 0.62 && u < 0.56) return 1;             // #FFD66B
    if (field >= 0.42) return 2;                         // #EBA039
    if (field >= 0.26) return 3;                         // #D95B20
    if (field >= 0.16) return 4;                         // #8C271B
    return -1;
  };

  for (let y = fy0; y < fy1; y++) {
    emitFlameBandRow(ctx, y, fx0, fx1, sampleBand, BAND_ALPHA_SCRATCH);
  }

  let emitted = 10;
  const emberCount = emberScale < 1 ? 4 : 6;
  for (let i = 0; i < emberCount; i++) {
    emitted++;
    const delay = hash01(i, seed + 13) * 0.22;
    const u = (t - delay) / (0.94 - delay);
    if (u <= 0 || u >= 1) continue;
    const ex = cx + (hash01(i, seed + 17) - 0.5) * 18 * scale + Math.sin(u * 5 + i) * 2;
    const ey = baseY - 2 - easeOutCubic(u) * (12 + hash01(i, seed + 23) * 12) * scale;
    const col = u < 0.3 ? PALETTE_GOLDEN_FIRE[0] : u < 0.65 ? PALETTE_GOLDEN_FIRE[1] : PALETTE_GOLDEN_FIRE[3];
    px(ctx, ex, ey, i % 3 === 0 && u < 0.4 ? 2 : 1, col, (1 - u) * fade * 0.9);
  }
  return emitted;
}

// =============================================================================
// PUBLIC RENDER ENTRY POINT
// =============================================================================

/**
 * Renders one deterministic HD pixel-art VFX frame into the given canvas context.
 * Returns the exact number of particles emitted (useful for automated budget checks).
 */
export function renderProceduralPixelVfx(
  ctx: PixelCanvasContextLike,
  kind: ProceduralPixelVfxKind,
  options: ProceduralVfxDrawOptions
): number {
  const spec = PROCEDURAL_VFX_SPECS[kind];
  const w = spec.width;
  const h = spec.height;
  const t = clamp01(options.progress);
  const seed = options.seed ?? 101;
  const intensity = Math.max(0.1, Math.min(1.5, options.intensity ?? 1));
  const tone = options.tone ?? 'gold';

  if (ctx.imageSmoothingEnabled !== undefined) {
    ctx.imageSmoothingEnabled = false;
  }

  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, w, h);

  const shouldMirror = Boolean(options.mirrorX) && typeof ctx.save === 'function' && typeof ctx.restore === 'function';
  if (shouldMirror) {
    ctx.save!();
    ctx.translate?.(w, 0);
    ctx.scale?.(-1, 1);
  }

  let emitted = 0;
  const mode = options.mode ?? 'trail';
  const emberScale = options.qualityTier === 'reduced' ? 0.6 : 1;
  switch (kind) {
    case 'impact_sparks':
      emitted = drawImpactSparks(ctx, w, h, t, seed, intensity, emberScale);
      break;
    case 'belt_charge':
      emitted = drawBeltCharge(ctx, w, h, t, seed, intensity);
      break;
    case 'flame_punch':
      emitted = drawFlamePunch(ctx, w, h, t, seed, intensity, mode, emberScale);
      break;
    case 'flame_trail':
      emitted = drawFlameTrail(ctx, w, h, t, seed, intensity, mode, emberScale);
      break;
    case 'fire_explosion':
      emitted = drawFireExplosion(ctx, w, h, t, seed, intensity, emberScale);
      break;
    case 'ground_shockwave':
      emitted = drawGroundShockwave(ctx, w, h, t, seed, intensity);
      break;
    case 'ground_charge':
      emitted = drawGroundCharge(ctx, w, h, t, seed, intensity);
      break;
    case 'golden_aura':
      emitted = drawGoldenAura(ctx, w, h, t, seed, intensity, tone);
      break;
    case 'ancient_absorption':
      emitted = drawAncientAbsorption(ctx, w, h, t, seed, intensity);
      break;
    case 'ember_burst':
      emitted = drawEmberBurst(ctx, w, h, t, seed, intensity, emberScale);
      break;
    case 'signature_flash':
      emitted = drawSignatureFlash(ctx, w, h, t, seed, intensity);
      break;
    case 'footstep_fire':
      emitted = drawFootstepFire(ctx, w, h, t, seed, intensity, emberScale);
      break;
  }

  if (shouldMirror) {
    ctx.restore!();
  }
  ctx.globalAlpha = 1;
  return emitted;
}
