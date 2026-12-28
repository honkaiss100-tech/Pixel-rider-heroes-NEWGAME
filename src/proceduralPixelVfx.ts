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
  | 'ember_burst';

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
};

/** Hard global particle budget across the entire engine (per single effect call). */
export const PROCEDURAL_VFX_MAX_PARTICLES_PER_EFFECT = 88;

export interface ProceduralVfxDrawOptions {
  /** Normalized timeline progress in [0..1]. */
  readonly progress: number;
  /** Optional tone override for aura/charge ('gold' | 'crimson'). */
  readonly tone?: 'gold' | 'crimson';
  /** Optional intensity scalar [0.1..1.5] (e.g. fading embers vs full surge). */
  readonly intensity?: number;
  /** Deterministic seed so multiple instances don't look identical. */
  readonly seed?: number;
  /** Mirror horizontally for left-facing characters. */
  readonly mirrorX?: boolean;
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

function easeOutCubic(t: number): number {
  const inv = 1 - clamp01(t);
  return 1 - inv * inv * inv;
}

function easeInOutQuad(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

const PALETTE_GOLD = ['#ffffff', '#fff6cc', '#ffd166', '#f59e0b', '#b45309', '#78350f'] as const;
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
  intensity: number
): number {
  const cx = w * 0.5;
  const cy = h * 0.5;
  let emitted = 0;

  // Brief crystalline hot core (0.0 → 0.32)
  if (t < 0.38) {
    const coreP = t / 0.38;
    const r = (1 - coreP) * 9 * intensity + 2;
    pxDisc(ctx, cx, cy, r * 1.25, PALETTE_GOLD[2], (1 - coreP) * 0.78);
    pxDisc(ctx, cx, cy, r * 0.75, PALETTE_GOLD[1], (1 - coreP) * 0.95);
    pxDisc(ctx, cx, cy, Math.max(1.5, r * 0.38), PALETTE_GOLD[0], 1 - coreP * 0.7);
    // Asymmetric stepped cross flare ticks (kinetic impact pop)
    const flare = Math.round((1 - coreP * 0.55) * 18 * intensity);
    pxRect(ctx, cx - flare, cy - 1, flare * 2, 2, PALETTE_GOLD[0], (1 - coreP) * 0.9);
    pxRect(ctx, cx - 1, cy - flare * 0.78, 2, flare * 1.56, PALETTE_GOLD[1], (1 - coreP) * 0.85);
  }

  // Stepped expanding shock ring (pixel dashed perimeter, never smooth circle)
  if (t > 0.04 && t < 0.68) {
    const rp = (t - 0.04) / 0.64;
    const ringR = 5 + easeOutCubic(rp) * 29 * intensity;
    const ringAlpha = (1 - rp) * 0.72;
    const dots = 20;
    for (let i = 0; i < dots; i++) {
      if (i % 3 === 1 && rp > 0.35) continue; // crisp broken kinetic arc
      const a = (i / dots) * Math.PI * 2 + hash01(i, seed) * 0.16;
      const sx = cx + Math.cos(a) * ringR;
      const sy = cy + Math.sin(a) * ringR;
      px(ctx, sx, sy, rp < 0.4 ? 2 : 1, rp < 0.35 ? PALETTE_GOLD[1] : PALETTE_GOLD[3], ringAlpha);
    }
  }

  // 24 directional pixel sparks with streak tails + gravity drop
  const count = 24;
  const maxLife = 0.95;
  for (let i = 0; i < count; i++) {
    emitted++;
    const delay = hash01(i, seed + 11) * 0.12;
    const localT = (t - delay) / (maxLife - delay);
    if (localT <= 0 || localT >= 1) continue;

    const baseAngle = (i / count) * Math.PI * 2 + (hash01(i, seed + 3) - 0.5) * 0.42;
    const speed = (18 + hash01(i, seed + 7) * 24) * intensity;
    const drag = easeOutCubic(localT);
    const grav = localT * localT * 11;
    const x = cx + Math.cos(baseAngle) * speed * drag;
    const y = cy + Math.sin(baseAngle) * speed * drag + grav;
    const tailLen = (1 - localT) * (5 + hash01(i, seed + 19) * 7);
    const dx = Math.cos(baseAngle) * tailLen;
    const dy = Math.sin(baseAngle) * tailLen;
    const headColor =
      localT < 0.25 ? PALETTE_GOLD[0] : localT < 0.55 ? PALETTE_GOLD[2] : PALETTE_CRIMSON_FIRE[3];
    const tailColor = localT < 0.5 ? PALETTE_GOLD[3] : PALETTE_CRIMSON_FIRE[4];
    const alpha = (1 - localT * localT) * 0.95;

    pxStreak(ctx, x, y, dx, dy, localT < 0.4 ? 4 : 3, localT < 0.3 ? 2 : 1, headColor, tailColor, alpha);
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
 * 3. Mighty Assault Organic Fist Flame
 * Attached tightly at the fist (front center-right), billowing backward with
 * layered turbulence, bright core, jagged pixel tongues & shed embers.
 */
function drawFlamePunch(
  ctx: PixelCanvasContextLike,
  w: number,
  h: number,
  t: number,
  seed: number,
  intensity: number
): number {
  const noseX = w * 0.62;
  const noseY = h * 0.5;
  const flick = 0.88 + noise1D(t * 6.5, seed) * 0.24;
  let emitted = 0;

  // Compact incandescent core hugging the knuckles
  pxDisc(ctx, noseX, noseY, 10 * intensity * flick, PALETTE_CRIMSON_FIRE[4], 0.65);
  pxDisc(ctx, noseX + 1, noseY, 6.5 * intensity * flick, PALETTE_CRIMSON_FIRE[2], 0.85);
  pxDisc(ctx, noseX + 2, noseY, 3.8 * intensity, PALETTE_CRIMSON_FIRE[0], 0.95);

  // 26 organic turbulent flame packets streaming backward from fist
  for (let i = 0; i < 26; i++) {
    emitted++;
    const u = (t * 1.4 + hash01(i, seed + 17)) % 1; // 0 = fist nose, 1 = tail dissipation
    const lane = (hash01(i, seed + 29) - 0.5) * 2;
    const spread = 5 + u * 16;
    const turb = (noise1D(u * 5 + t * 4 + i, seed + 41) - 0.5) * 9 * u;
    const x = noseX - u * 46 * intensity + (hash01(i, seed) - 0.5) * 4;
    const y = noseY + lane * spread * (1 - u * 0.35) + turb - u * 4;
    const radius = Math.max(1, (1 - u * 0.72) * (5 + hash01(i, seed + 7) * 4) * intensity);

    const col =
      u < 0.2
        ? PALETTE_CRIMSON_FIRE[1]
        : u < 0.44
          ? PALETTE_CRIMSON_FIRE[2]
          : u < 0.68
            ? PALETTE_CRIMSON_FIRE[3]
            : u < 0.86
              ? PALETTE_CRIMSON_FIRE[4]
              : PALETTE_CRIMSON_FIRE[5];

    pxDisc(ctx, x, y, radius, col, (1 - u * 0.82) * 0.92, 0.84);
  }

  // 14 crisp trailing hot pixel embers detaching from outer edge
  for (let i = 0; i < 14; i++) {
    emitted++;
    const u = (t * 1.8 + hash01(i, seed + 53)) % 1;
    const x = noseX + 6 - u * 58 * intensity;
    const y = noseY + (hash01(i, seed + 61) - 0.5) * 28 - u * 9 + Math.sin(u * 9 + i) * 3;
    const col = u < 0.35 ? PALETTE_GOLD[1] : u < 0.7 ? PALETTE_CRIMSON_FIRE[3] : PALETTE_CRIMSON_FIRE[4];
    px(ctx, x, y, u < 0.45 ? 2 : 1, col, (1 - u) * 0.9);
  }

  return emitted;
}

/**
 * 4. Mighty Kick Diagonal Airborne Flame Trail
 * Strictly linear diagonal spear aligned to the diving trajectory — zero
 * crescent arcs! Anchored so the tip locks straight onto Kuuga's kicking sole.
 */
function drawFlameTrail(
  ctx: PixelCanvasContextLike,
  w: number,
  h: number,
  t: number,
  seed: number,
  intensity: number
): number {
  // Tip (kicking foot) at lower-right (84%, 76%), trail streams up-left to (14%, 14%)
  const tipX = w * 0.84;
  const tipY = h * 0.76;
  const tailX = w * 0.14;
  const tailY = h * 0.14;
  const dx = tailX - tipX;
  const dy = tailY - tipY;
  const len = Math.hypot(dx, dy);
  const nx = -dy / len; // perpendicular normal
  const ny = dx / len;
  let emitted = 0;

  // Concentrated white-gold spear core right behind the kicking sole
  pxDisc(ctx, tipX, tipY, 7 * intensity, PALETTE_CRIMSON_FIRE[3], 0.72);
  pxDisc(ctx, tipX, tipY, 4.5 * intensity, PALETTE_GOLD[2], 0.92);
  pxDisc(ctx, tipX, tipY, 2.5 * intensity, PALETTE_GOLD[0], 1);

  // Layered diagonal flame ribbon cells
  for (let i = 0; i < 32; i++) {
    emitted++;
    const baseU = i / 32;
    const u = (baseU + t * 0.85) % 1;
    const sway = (noise1D(u * 6 + t * 5 + i * 0.7, seed + 13) - 0.5) * 11 * u;
    const lateral = (hash01(i, seed + 37) - 0.5) * (4 + u * 16);
    const x = tipX + dx * u + nx * (lateral + sway);
    const y = tipY + dy * u + ny * (lateral + sway);
    const r = Math.max(1, (1 - u * 0.68) * (4.2 + hash01(i, seed + 5) * 2.5) * intensity);

    const col =
      u < 0.16
        ? PALETTE_GOLD[0]
        : u < 0.34
          ? PALETTE_GOLD[2]
          : u < 0.56
            ? PALETTE_CRIMSON_FIRE[3]
            : u < 0.8
              ? PALETTE_CRIMSON_FIRE[4]
              : PALETTE_CRIMSON_FIRE[5];

    pxDisc(ctx, x, y, r, col, (1 - u * 0.8) * 0.94);
  }

  // 16 sharp diagonal hot spark streaks ripping past the diving foot
  for (let i = 0; i < 16; i++) {
    emitted++;
    const u = (t * 1.9 + hash01(i, seed + 71)) % 1;
    const side = (hash01(i, seed + 79) - 0.5) * 26;
    const sx = tipX + dx * u + nx * side;
    const sy = tipY + dy * u + ny * side;
    const col = u < 0.4 ? PALETTE_GOLD[1] : PALETTE_CRIMSON_FIRE[3];
    pxStreak(
      ctx,
      sx,
      sy,
      (dx / len) * (4 + (1 - u) * 5),
      (dy / len) * (4 + (1 - u) * 5),
      3,
      u < 0.4 ? 2 : 1,
      col,
      PALETTE_CRIMSON_FIRE[4],
      (1 - u) * 0.9
    );
  }

  return emitted;
}

/**
 * 5. Mighty Kick Layered Pixel Fire Explosion
 * 4 physical phases across progress [0..1]:
 *   0.00–0.18: Blinding white-gold detonation core + kinetic flare
 *   0.12–0.58: Billowing asymmetric crimson-orange plasma lobes + shrapnel sparks
 *   0.40–0.85: Rising dark-rimmed smoke-crowned fire plumes
 *   0.68–1.00: Natural dissipation into dark soot wisps & cooling embers
 */
function drawFireExplosion(
  ctx: PixelCanvasContextLike,
  w: number,
  h: number,
  t: number,
  seed: number,
  intensity: number
): number {
  const cx = w * 0.5;
  const cy = h * 0.52;
  let emitted = 0;

  // Phase 1 & 2: Outer soot smoke lobes emerging as fireball expands
  if (t > 0.22) {
    const sp = (t - 0.22) / 0.78;
    const smokeFade = sp < 0.55 ? 0.65 + sp * 0.25 : Math.max(0, 1 - (sp - 0.55) / 0.45) * 0.85;
    for (let i = 0; i < 18; i++) {
      emitted++;
      const a = (i / 18) * Math.PI * 2 + hash01(i, seed + 19) * 0.4;
      const dist = (10 + easeOutCubic(sp) * 34) * (0.75 + hash01(i, seed + 23) * 0.45) * intensity;
      const sx = cx + Math.cos(a) * dist;
      const sy = cy + Math.sin(a) * dist * 0.84 - sp * 16;
      const sr = (7 + hash01(i, seed + 29) * 7) * (0.7 + sp * 0.45) * (1 - sp * 0.35);
      const col = sp < 0.38 ? PALETTE_SMOKE[0] : sp < 0.68 ? PALETTE_SMOKE[1] : PALETTE_SMOKE[2];
      pxDisc(ctx, sx, sy, sr, col, smokeFade * 0.88);
    }
  }

  // Phase 2: Main billowing crimson → orange → yellow → white plasma lobes
  if (t < 0.84) {
    const fp = t / 0.84;
    const fireScale = fp < 0.22 ? 0.35 + easeOutCubic(fp / 0.22) * 0.85 : 1.2 - (fp - 0.22) * 0.48;
    for (let i = 0; i < 24; i++) {
      emitted++;
      const a = (i / 24) * Math.PI * 2 + hash01(i, seed + 3) * 0.38;
      const tier = i % 3; // 0 = outer crimson, 1 = mid orange, 2 = inner gold
      const spread = (tier === 0 ? 22 : tier === 1 ? 14 : 7) * fireScale * (0.7 + hash01(i, seed + 7) * 0.55);
      const lx = cx + Math.cos(a) * spread * intensity;
      const ly = cy + Math.sin(a) * spread * 0.86 * intensity - fp * (tier === 0 ? 10 : 6);
      const lr = Math.max(1.2, (tier === 0 ? 13 : tier === 1 ? 10 : 7.5) * fireScale * (1 - fp * 0.42));
      const col =
        tier === 0
          ? fp < 0.45
            ? PALETTE_CRIMSON_FIRE[4]
            : PALETTE_CRIMSON_FIRE[5]
          : tier === 1
            ? fp < 0.38
              ? PALETTE_CRIMSON_FIRE[3]
              : PALETTE_CRIMSON_FIRE[4]
            : fp < 0.28
              ? PALETTE_CRIMSON_FIRE[0]
              : PALETTE_CRIMSON_FIRE[2];
      const alpha = (1 - fp * fp) * (tier === 0 ? 0.9 : 0.96);
      pxDisc(ctx, lx, ly, lr, col, alpha);
    }
  }

  // Phase 1: Blinding detonation flash core
  if (t < 0.32) {
    const cp = t / 0.32;
    const coreR = (1 - cp * 0.55) * 18 * intensity;
    pxDisc(ctx, cx, cy, coreR, PALETTE_GOLD[1], (1 - cp) * 0.95);
    pxDisc(ctx, cx, cy, coreR * 0.58, PALETTE_GOLD[0], 1 - cp * 0.65);
    const arm = Math.round((1 - cp * 0.4) * 34 * intensity);
    pxRect(ctx, cx - arm, cy - 1, arm * 2, 2, PALETTE_GOLD[0], (1 - cp) * 0.88);
    pxRect(ctx, cx - 1, cy - arm * 0.85, 2, arm * 1.7, PALETTE_GOLD[1], (1 - cp) * 0.82);
  }

  // Crisp expanding blast ring (broken dashed pixel arc)
  if (t > 0.04 && t < 0.72) {
    const rp = (t - 0.04) / 0.68;
    const ringR = 10 + easeOutCubic(rp) * 52 * intensity;
    const dots = 28;
    for (let i = 0; i < dots; i++) {
      if (i % 4 === 2 && rp > 0.4) continue;
      const a = (i / dots) * Math.PI * 2;
      px(
        ctx,
        cx + Math.cos(a) * ringR,
        cy + Math.sin(a) * ringR * 0.86,
        rp < 0.35 ? 3 : 2,
        rp < 0.3 ? PALETTE_GOLD[1] : PALETTE_CRIMSON_FIRE[3],
        (1 - rp) * 0.85
      );
    }
  }

  // 26 radial hot pixel sparks & 20 rising embers
  for (let i = 0; i < 26; i++) {
    emitted++;
    const a = (i / 26) * Math.PI * 2 + (hash01(i, seed + 41) - 0.5) * 0.35;
    const spd = (24 + hash01(i, seed + 43) * 38) * intensity;
    const p = easeOutCubic(t);
    const x = cx + Math.cos(a) * spd * p;
    const y = cy + Math.sin(a) * spd * 0.86 * p + t * t * 14;
    const col = t < 0.35 ? PALETTE_GOLD[0] : t < 0.65 ? PALETTE_GOLD[2] : PALETTE_CRIMSON_FIRE[3];
    pxStreak(
      ctx,
      x,
      y,
      Math.cos(a) * (1 - t) * 9,
      Math.sin(a) * (1 - t) * 8,
      3,
      t < 0.4 ? 2 : 1,
      col,
      PALETTE_CRIMSON_FIRE[4],
      (1 - t * 0.92) * 0.95
    );
  }

  for (let i = 0; i < 20; i++) {
    emitted++;
    const delay = hash01(i, seed + 59) * 0.25;
    const u = (t - delay) / (1 - delay);
    if (u <= 0 || u >= 1) continue;
    const ex = cx + (hash01(i, seed + 61) - 0.5) * 68 * intensity + Math.sin(u * 7 + i) * 4;
    const ey = cy + 12 - u * 54 * intensity;
    const col = u < 0.4 ? PALETTE_GOLD[2] : u < 0.75 ? PALETTE_CRIMSON_FIRE[3] : PALETTE_CRIMSON_FIRE[5];
    px(ctx, ex, ey, u < 0.45 ? 2 : 1, col, (1 - u) * 0.88);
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
  intensity: number
): number {
  const cx = w * 0.5;
  const baseY = h * 0.84;
  let emitted = 0;

  for (let i = 0; i < 28; i++) {
    emitted++;
    const u = (t * 1.15 + hash01(i, seed + 29)) % 1;
    const spreadX = (hash01(i, seed + 31) - 0.5) * w * 0.78;
    const x = cx + spreadX + Math.sin(u * 6 + i * 1.7) * 5;
    const y = baseY - easeOutCubic(u) * h * 0.74;
    const alpha = Math.sin(u * Math.PI) * 0.9 * intensity;
    const col =
      u < 0.25
        ? PALETTE_GOLD[0]
        : u < 0.55
          ? PALETTE_GOLD[2]
          : u < 0.8
            ? PALETTE_CRIMSON_FIRE[3]
            : PALETTE_CRIMSON_FIRE[5];
    px(ctx, x, y, i % 4 === 0 && u < 0.5 ? 2 : 1, col, alpha);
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
  switch (kind) {
    case 'impact_sparks':
      emitted = drawImpactSparks(ctx, w, h, t, seed, intensity);
      break;
    case 'belt_charge':
      emitted = drawBeltCharge(ctx, w, h, t, seed, intensity);
      break;
    case 'flame_punch':
      emitted = drawFlamePunch(ctx, w, h, t, seed, intensity);
      break;
    case 'flame_trail':
      emitted = drawFlameTrail(ctx, w, h, t, seed, intensity);
      break;
    case 'fire_explosion':
      emitted = drawFireExplosion(ctx, w, h, t, seed, intensity);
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
      emitted = drawEmberBurst(ctx, w, h, t, seed, intensity);
      break;
  }

  if (shouldMirror) {
    ctx.restore!();
  }
  ctx.globalAlpha = 1;
  return emitted;
}
