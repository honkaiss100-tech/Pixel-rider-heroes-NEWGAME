/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { getRiderById } from './riderDatabase';
import type { BattleSpeedMode } from './battleData';
import { BattleSprite } from './BattleSprite';
import {
  DEFAULT_READY_ASSET_VALIDATION,
  KUUGA_FRAME_ANCHORS,
  KUUGA_SKILL_ANIMATION_CONFIG,
  buildSpriteSheetFrameOverride,
  clampCameraPanToBounds,
  resolveSpritePointToCanvasPercent,
  sampleSkillAnimation,
} from './skillAnimation';
import type {
  ActiveSkillCutsceneState,
  SkillImpactVfxKind,
  SkillPreviewAssetValidation,
} from './skillAnimation';
import {
  PROCEDURAL_VFX_SPECS,
  renderProceduralPixelVfx,
} from './proceduralPixelVfx';
import type { ProceduralPixelVfxKind } from './proceduralPixelVfx';

// =============================================================================
// LOCALIZED CONTROL LABELS (THAI & ENGLISH)
// =============================================================================

export interface SkillCutsceneLabels {
  readonly replay?: string;
  readonly pause?: string;
  readonly resume?: string;
  readonly close?: string;
  readonly skip?: string;
  readonly ultimateKicker?: string;
  readonly passiveKicker?: string;
  readonly stackLabel?: string;
  readonly fallbackNotice?: string;
  readonly previewTag?: string;
}

// =============================================================================
// 1. UNIVERSAL ULTIMATE FULL ART CUT-IN (REUSABLE FOR ALL RIDERS)
// =============================================================================

export interface UltimateCutInProps {
  /** Rider ID resolved against RIDER_DATABASE to reuse existing Full Art assets. */
  riderId: string;
  /** Optional subtitle displayed beneath the skill name (defaults to Rider base form). */
  subtitle?: string;
  /** Bold metallic display title of the Ultimate Skill (e.g. "MIGHTY KICK"). */
  skillName: string;
  /** Optional localized kicker text (default "ULTIMATE FINISH"). */
  kickerLabel?: string;
  /** Optional localized skip button label (default "SKIP"). */
  skipLabel?: string;
  /** Set false when validation reports Full Art is missing to render clean fallback. */
  allowFullArt?: boolean;
  /** Primary slash/accent hex color. */
  accentColor?: string;
  /** Secondary highlight hex color. */
  secondaryColor?: string;
  /** Whether the cut-in overlay is currently active. */
  visible: boolean;
  /** Normalized progress [0..1] for deterministic timeline / scrubber sync. */
  progress?: number;
  /** Pause flag freezes CSS animations cleanly. */
  isPaused?: boolean;
  /** Speed multiplier (x1/x2). */
  speed?: BattleSpeedMode;
  /** Optional cancel/skip handler. */
  onCancel?: () => void;
}

/**
 * Reusable Cinematic Ultimate Full Art Cut-In Overlay (Phase 04.9-P0.5).
 * Dual animated diagonal slash panels, crimson-gold rim lighting, layered parallax
 * speed lines, crisp Rider Full Art portrait with safe fallback, and beveled metallic typography.
 */
export const UltimateCutIn = memo(function UltimateCutIn({
  riderId,
  subtitle,
  skillName,
  kickerLabel = 'ULTIMATE FINISH',
  skipLabel = 'SKIP',
  allowFullArt = true,
  accentColor = '#EF4444',
  secondaryColor = '#FFC857',
  visible,
  progress,
  isPaused = false,
  speed = 1,
  onCancel,
}: UltimateCutInProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const rider = getRiderById(riderId);
  const fullArtSrc = allowFullArt && !imgFailed ? rider?.assets.fullArt ?? null : null;

  useEffect(() => {
    setImgFailed(false);
  }, [riderId, allowFullArt]);

  if (!visible) return null;

  const resolvedSubtitle = subtitle ?? rider?.baseForm.toUpperCase() ?? '';

  const p =
    typeof progress === 'number' && Number.isFinite(progress)
      ? Math.max(0, Math.min(1, progress))
      : null;

  let overlayOpacity = 1;
  let slashTopX = 0;
  let slashBotX = 0;
  let portraitX = 0;
  let portraitScale = 1;
  let portraitOpacity = 1;
  let bannerX = 0;
  let bannerOpacity = 1;
  let sweepX = -120;

  if (p !== null) {
    if (p < 0.22) {
      const t = p / 0.22;
      const e = 1 - Math.pow(1 - t, 3);
      overlayOpacity = e;
      slashTopX = (1 - e) * -32;
      slashBotX = (1 - e) * 32;
      portraitX = (1 - e) * -48;
      portraitScale = 1.08 - 0.08 * e;
      portraitOpacity = e;
      bannerX = (1 - e) * 56;
      bannerOpacity = e;
      sweepX = -120 + t * 80;
    } else if (p > 0.8) {
      const t = (p - 0.8) / 0.2;
      const e = t * t;
      overlayOpacity = 1 - e;
      slashTopX = e * 24;
      slashBotX = e * -24;
      portraitX = e * 28;
      portraitScale = 1 + e * 0.06;
      portraitOpacity = 1 - e;
      bannerX = e * -36;
      bannerOpacity = 1 - e;
      sweepX = 120;
    } else {
      const holdT = (p - 0.22) / 0.58;
      overlayOpacity = 1;
      slashTopX = holdT * 2.5;
      slashBotX = holdT * -2.5;
      portraitX = holdT * 4;
      portraitScale = 1 + holdT * 0.028;
      portraitOpacity = 1;
      bannerX = holdT * -2.5;
      bannerOpacity = 1;
      sweepX = -40 + holdT * 170;
    }
  }

  return (
    <div
      className={`ultimate-cutin-overlay ${isPaused ? 'battle-anim-paused' : ''}`}
      data-rider-id={riderId}
      data-skill-name={skillName}
      data-speed={speed}
      role="presentation"
      aria-label={`Ultimate cut-in: ${skillName}`}
      style={{
        ['--cutin-accent' as string]: accentColor,
        ['--cutin-secondary' as string]: secondaryColor,
        opacity: p !== null ? overlayOpacity : undefined,
      }}
    >
      <div className="ultimate-cutin-vignette" aria-hidden="true" />
      <div
        className="ultimate-cutin-panel-back"
        style={p !== null ? { transform: `translate3d(${slashTopX}%, -50%, 0) skewY(-4.5deg)` } : undefined}
        aria-hidden="true"
      />
      <div
        className="ultimate-cutin-band"
        style={p !== null ? { transform: `translate3d(${slashBotX}%, -50%, 0) skewY(-3.2deg)` } : undefined}
        aria-hidden="true"
      >
        <div
          className="ultimate-cutin-streaks"
          style={{ animationDuration: `${Math.round(280 / speed)}ms` }}
        />
        <div
          className="ultimate-cutin-streaks-fast"
          style={{ animationDuration: `${Math.round(170 / speed)}ms` }}
        />
        <div className="ultimate-cutin-edge-top" />
        <div className="ultimate-cutin-edge-bottom" />
        <div className="ultimate-cutin-rim-light" />
      </div>

      <div
        className="ultimate-cutin-portrait-wrap"
        style={
          p !== null
            ? {
                transform: `translate3d(${portraitX}%, 0, 0) scale(${portraitScale})`,
                opacity: portraitOpacity,
              }
            : undefined
        }
        aria-hidden="true"
      >
        <div className="ultimate-cutin-portrait-backlight" />
        {fullArtSrc ? (
          <img
            src={fullArtSrc}
            alt={rider ? `${rider.fullName} Full Art` : riderId}
            draggable={false}
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="pixel-art ultimate-cutin-portrait"
          />
        ) : (
          <div className="ultimate-cutin-portrait-fallback font-pixel">
            <span>{rider?.name?.toUpperCase() ?? 'HERO'}</span>
          </div>
        )}
      </div>

      <div
        className="ultimate-cutin-banner"
        style={
          p !== null
            ? {
                transform: `translate3d(${bannerX}%, 0, 0)`,
                opacity: bannerOpacity,
              }
            : undefined
        }
      >
        <div className="ultimate-cutin-kicker">
          <span className="ultimate-cutin-kicker-dot" />
          {kickerLabel}
        </div>
        <div className="ultimate-cutin-title-wrap">
          <div className="ultimate-cutin-title font-pixel">{skillName}</div>
          <div
            className="ultimate-cutin-title-sheen"
            style={p !== null ? { transform: `translate3d(${sweepX}%, 0, 0) skewX(-22deg)` } : undefined}
            aria-hidden="true"
          />
        </div>
        {resolvedSubtitle && (
          <div className="ultimate-cutin-subtitle">{resolvedSubtitle}</div>
        )}
        <div className="ultimate-cutin-bar">
          <div
            className="ultimate-cutin-bar-fill"
            style={p !== null ? { transform: `scaleX(${Math.min(1, p / 0.85)})` } : undefined}
          />
        </div>
      </div>

      {onCancel && (
        <button
          type="button"
          onClick={onCancel}
          className="ultimate-cutin-skip"
          aria-label={skipLabel}
        >
          {skipLabel}
        </button>
      )}
    </div>
  );
});

// =============================================================================
// 2. PROCEDURAL HD PIXEL VFX CANVAS RENDERER (PHASE 04.9-P0.7)
// =============================================================================

export interface PixelVfxCanvasProps {
  /** Which procedural HD pixel-art effect to render. */
  kind: ProceduralPixelVfxKind;
  /**
   * Normalized timeline progress [0..1] for deterministic single-timeline sync.
   * When omitted (e.g., live BattleArena ambient aura), runs one lightweight
   * self-cleaning requestAnimationFrame loop that halts on pause or unmount.
   */
  progress?: number;
  /** Cycle duration (ms) when running in live ambient mode (progress omitted). */
  durationMs?: number;
  /** Loop live playback? Defaults to true. */
  loop?: boolean;
  /** Pause live playback cleanly. */
  paused?: boolean;
  /** Tone override for aura effects ('gold' | 'crimson'). */
  tone?: 'gold' | 'crimson';
  /** Intensity multiplier [0.1..1.5]. */
  intensity?: number;
  /** Deterministic seed for visual variation across instances. */
  seed?: number;
  /** Mirror horizontally (for left-facing characters). */
  mirrorX?: boolean;
  /** Optional rotation angle (degrees). */
  rotateDeg?: number;
  /** Extra classes for positioning and sizing. */
  className?: string;
  /** Extra inline styles. */
  style?: CSSProperties;
}

/**
 * Renders a crisp, real-time procedural HD pixel-art effect onto an integer
 * pixel Canvas 2D surface (`imageSmoothingEnabled = false`, CSS pixelated).
 * Zero image sheets, zero blur, zero lingering particles on cancel/unmount.
 */
export const PixelVfxCanvas = memo(function PixelVfxCanvas({
  kind,
  progress,
  durationMs = 420,
  loop = true,
  paused = false,
  tone = 'gold',
  intensity = 1,
  seed = 101,
  mirrorX = false,
  rotateDeg = 0,
  className = '',
  style,
}: PixelVfxCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const spec = PROCEDURAL_VFX_SPECS[kind];
  const isDeterministic = typeof progress === 'number' && Number.isFinite(progress);

  // Deterministic mode: draw synchronously whenever any timeline input changes (zero rAF loop)
  useEffect(() => {
    if (!isDeterministic) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    renderProceduralPixelVfx(ctx, kind, {
      progress: progress!,
      tone,
      intensity,
      seed,
      mirrorX,
    });
  }, [isDeterministic, kind, progress, tone, intensity, seed, mirrorX]);

  // Live ambient mode (BattleArena idle/charge aura when progress is omitted)
  useEffect(() => {
    if (isDeterministic) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let disposed = false;
    let startTs = performance.now();
    const safeDur = Math.max(80, durationMs);

    const drawAt = (now: number) => {
      const elapsed = Math.max(0, now - startTs);
      const raw = elapsed / safeDur;
      const p = loop ? raw % 1 : Math.min(1, raw);
      renderProceduralPixelVfx(ctx, kind, {
        progress: p,
        tone,
        intensity,
        seed,
        mirrorX,
      });
      if (!disposed && !paused && (loop || raw < 1)) {
        rafId = requestAnimationFrame(drawAt);
      }
    };

    if (paused) {
      drawAt(startTs);
    } else {
      rafId = requestAnimationFrame(drawAt);
    }

    return () => {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      ctx.clearRect(0, 0, spec.width, spec.height);
    };
  }, [isDeterministic, kind, durationMs, loop, paused, tone, intensity, seed, mirrorX, spec.width, spec.height]);

  const transformStyle = rotateDeg !== 0 ? `rotate(${rotateDeg}deg)` : undefined;
  const mergedStyle: CSSProperties = transformStyle
    ? { transform: transformStyle, ...style }
    : style ?? {};

  return (
    <canvas
      ref={canvasRef}
      width={spec.width}
      height={spec.height}
      className={`pixel-vfx-canvas ${className}`}
      data-vfx-kind={kind}
      data-vfx-mode="procedural"
      aria-hidden="true"
      style={mergedStyle}
    />
  );
});

// =============================================================================
// 3. COMPOSITE PIXEL VFX PRIMITIVES (SHARED: BATTLE ARENA + LAB + CUTSCENE)
// =============================================================================

export const CinematicSpeedLines = memo(function CinematicSpeedLines({
  mode,
  facing = 'right',
  shiftPx,
}: {
  mode: 'dash' | 'dive';
  facing?: 'left' | 'right';
  /** Optional deterministic scroll offset driven strictly by elapsedMs (exact ×1/×2 sync). */
  shiftPx?: number;
}) {
  const isDeterministic = typeof shiftPx === 'number' && Number.isFinite(shiftPx);
  const rotateDeg = mode === 'dive' ? 24 : -6;
  const mirrorPrefix = facing === 'left' ? 'scaleX(-1) ' : '';
  return (
    <div
      className={`cinematic-speed-lines ${mode === 'dive' ? 'is-dive' : 'is-dash'} ${
        facing === 'left' ? 'is-mirrored' : ''
      } ${isDeterministic ? 'is-deterministic' : ''}`}
      style={
        isDeterministic
          ? { transform: `${mirrorPrefix}rotate(${rotateDeg}deg) translate3d(${-shiftPx!}px, 0, 0)` }
          : undefined
      }
      aria-hidden="true"
    />
  );
});

export const CinematicGroundRing = memo(function CinematicGroundRing({
  kind,
  progress,
  paused = false,
}: {
  kind: 'charge' | 'blast';
  progress?: number;
  paused?: boolean;
}) {
  if (kind === 'charge') {
    return (
      <div className="vfx-ground-shockwave is-charge" aria-hidden="true">
        <PixelVfxCanvas
          kind="ground_charge"
          progress={progress !== undefined ? (progress * 1.4) % 1 : undefined}
          durationMs={520}
          loop={true}
          paused={paused}
          className="h-full w-full"
        />
      </div>
    );
  }
  return (
    <div className="vfx-ground-shockwave is-blast" aria-hidden="true">
      <PixelVfxCanvas
        kind="ground_shockwave"
        progress={progress}
        durationMs={420}
        loop={false}
        paused={paused}
        className="h-full w-full"
      />
    </div>
  );
});

export const CinematicEmberBurst = memo(function CinematicEmberBurst({
  intensity,
  progress,
  paused = false,
}: {
  intensity: 'low' | 'high' | 'fade';
  progress?: number;
  paused?: boolean;
}) {
  const level = intensity === 'high' ? 1.1 : intensity === 'fade' ? 0.55 : 0.78;
  return (
    <div className="vfx-ambient-aura" aria-hidden="true">
      <PixelVfxCanvas
        kind="ember_burst"
        progress={progress !== undefined ? (progress * 1.6) % 1 : undefined}
        durationMs={intensity === 'fade' ? 620 : 420}
        loop={true}
        paused={paused}
        intensity={level}
        className="h-full w-full"
      />
    </div>
  );
});

export const CinematicCharacterFocusFx = memo(function CinematicCharacterFocusFx({
  beltGlow,
  fistFlame,
  kickLegTrail,
  facing = 'right',
  frameIndex = 1,
  progress,
  paused = false,
}: {
  beltGlow: boolean;
  fistFlame: boolean;
  kickLegTrail: boolean;
  facing?: 'left' | 'right';
  frameIndex?: number;
  progress?: number;
  paused?: boolean;
}) {
  const isLeft = facing === 'left';
  const anchors = KUUGA_FRAME_ANCHORS[frameIndex] ?? KUUGA_FRAME_ANCHORS[1];
  const beltPos = resolveSpritePointToCanvasPercent(
    KUUGA_SKILL_ANIMATION_CONFIG.sheet,
    frameIndex,
    anchors.belt,
    facing
  );
  const fistPos = resolveSpritePointToCanvasPercent(
    KUUGA_SKILL_ANIMATION_CONFIG.sheet,
    frameIndex,
    anchors.fist,
    facing
  );
  const footPos = resolveSpritePointToCanvasPercent(
    KUUGA_SKILL_ANIMATION_CONFIG.sheet,
    frameIndex,
    anchors.kickFoot,
    facing
  );
  // Subtle organic flicker synced strictly to single elapsedMs timeline
  const flamePulse = progress !== undefined ? 0.94 + Math.sin(progress * Math.PI * 2) * 0.08 : 1;

  return (
    <>
      {beltGlow && (
        <div
          className="vfx-belt-spark"
          style={{ left: `${beltPos.leftPct.toFixed(2)}%`, top: `${beltPos.topPct.toFixed(2)}%` }}
          aria-hidden="true"
        >
          <PixelVfxCanvas
            kind="belt_charge"
            progress={progress !== undefined ? (progress * 1.5) % 1 : undefined}
            durationMs={300}
            loop={true}
            paused={paused}
            className="h-full w-full"
          />
        </div>
      )}
      {fistFlame && (
        <div
          className="vfx-fist-flame"
          style={{
            left: `${(fistPos.leftPct + (isLeft ? 8 : -8)).toFixed(2)}%`,
            top: `${fistPos.topPct.toFixed(2)}%`,
          }}
          aria-hidden="true"
        >
          <PixelVfxCanvas
            kind="flame_punch"
            progress={progress !== undefined ? (progress * 1.5) % 1 : undefined}
            durationMs={320}
            loop={true}
            paused={paused}
            mirrorX={isLeft}
            intensity={flamePulse}
            className="h-full w-full"
          />
        </div>
      )}
      {kickLegTrail && (
        <div
          className="vfx-kick-flame-trail"
          style={{
            left: `${(footPos.leftPct + (isLeft ? 20 : -20)).toFixed(2)}%`,
            top: `${(footPos.topPct - 18).toFixed(2)}%`,
          }}
          aria-hidden="true"
        >
          <PixelVfxCanvas
            kind="flame_trail"
            progress={progress !== undefined ? (progress * 1.6) % 1 : undefined}
            durationMs={280}
            loop={true}
            paused={paused}
            mirrorX={isLeft}
            intensity={flamePulse}
            className="h-full w-full"
          />
        </div>
      )}
    </>
  );
});

export const CinematicImpactBurst = memo(function CinematicImpactBurst({
  kind,
  facing = 'right',
  frameIndex,
  progress,
  paused = false,
}: {
  kind: Exclude<SkillImpactVfxKind, 'none'>;
  facing?: 'left' | 'right';
  frameIndex?: number;
  progress?: number;
  paused?: boolean;
}) {
  const isLeft = facing === 'left';
  let anchorStyle: CSSProperties = isLeft ? { left: '12%' } : {};
  if (frameIndex !== undefined) {
    const anchors = KUUGA_FRAME_ANCHORS[frameIndex] ?? KUUGA_FRAME_ANCHORS[6];
    const point = kind === 'kick_explosion' ? anchors.kickFoot : anchors.fist;
    const pos = resolveSpritePointToCanvasPercent(
      KUUGA_SKILL_ANIMATION_CONFIG.sheet,
      frameIndex,
      point,
      facing
    );
    anchorStyle = {
      left: `${pos.leftPct.toFixed(2)}%`,
      top: `${pos.topPct.toFixed(2)}%`,
    };
  }

  if (kind === 'punch_flash') {
    return (
      <div
        className="vfx-impact-wrap is-punch-flash"
        style={anchorStyle}
        aria-hidden="true"
      >
        <PixelVfxCanvas
          kind="impact_sparks"
          progress={progress}
          durationMs={240}
          loop={false}
          paused={paused}
          className="h-full w-full"
        />
      </div>
    );
  }

  if (kind === 'fiery_punch') {
    return (
      <div
        className="vfx-impact-wrap is-fiery-punch"
        style={anchorStyle}
        aria-hidden="true"
      >
        <PixelVfxCanvas
          kind="flame_punch"
          progress={progress}
          durationMs={340}
          loop={false}
          paused={paused}
          mirrorX={isLeft}
          intensity={1.15}
          className="absolute inset-0 h-full w-full"
        />
        <PixelVfxCanvas
          kind="impact_sparks"
          progress={progress}
          durationMs={260}
          loop={false}
          paused={paused}
          intensity={1.1}
          seed={303}
          className="absolute inset-[8%] h-[84%] w-[84%]"
        />
      </div>
    );
  }

  return (
    <div
      className="vfx-impact-wrap is-kick-explosion"
      style={anchorStyle}
      aria-hidden="true"
    >
      <PixelVfxCanvas
        kind="fire_explosion"
        progress={progress}
        durationMs={500}
        loop={false}
        paused={paused}
        intensity={1.08}
        className="absolute inset-0 h-full w-full"
      />
      <PixelVfxCanvas
        kind="impact_sparks"
        progress={progress !== undefined ? Math.min(1, progress * 1.35) : undefined}
        durationMs={320}
        loop={false}
        paused={paused}
        intensity={1.25}
        seed={509}
        className="absolute inset-[4%] h-[92%] w-[92%]"
      />
    </div>
  );
});

export const AncientWarriorAura = memo(function AncientWarriorAura({
  progress,
  mode = 'aura',
  paused = false,
}: {
  progress?: number;
  mode?: 'aura' | 'absorption';
  paused?: boolean;
}) {
  return (
    <div className="vfx-ancient-warrior-aura" aria-hidden="true">
      <PixelVfxCanvas
        kind={mode === 'absorption' ? 'ancient_absorption' : 'golden_aura'}
        progress={progress}
        durationMs={mode === 'absorption' ? 920 : 520}
        loop={mode !== 'absorption'}
        paused={paused}
        tone="gold"
        className="h-full w-full"
      />
    </div>
  );
});

// =============================================================================
// 4. REUSABLE IMMERSIVE SKILL CUTSCENE STAGE (NO DEBUG OVERLAYS)
// =============================================================================

function CutsceneEnemyTarget({
  accentColor,
  variant,
  canvasPx,
  recoilFactor,
  recoilStrength,
  showBurn,
}: {
  accentColor: string;
  variant: 'front' | 'upper' | 'lower';
  canvasPx: number;
  recoilFactor: number;
  recoilStrength: 'none' | 'light' | 'medium' | 'heavy';
  showBurn: boolean;
}) {
  const hornHeight = variant === 'front' ? 15 : variant === 'upper' ? 11 : 9;
  const maxShift = recoilStrength === 'heavy' ? 24 : recoilStrength === 'medium' ? 16 : 9;
  const maxRot = recoilStrength === 'heavy' ? 6 : recoilStrength === 'medium' ? 4 : 2;
  const tx = (recoilFactor * maxShift).toFixed(2);
  const ty = (-recoilFactor * (recoilStrength === 'heavy' ? 6 : 2)).toFixed(2);
  const rot = (recoilFactor * maxRot).toFixed(2);
  const brightness = (1 + recoilFactor * (recoilStrength === 'heavy' ? 1.15 : 0.75)).toFixed(2);

  return (
    <div
      className="relative flex flex-col items-center justify-end"
      style={{ width: `${canvasPx}px`, height: `${canvasPx}px` }}
      aria-hidden="true"
    >
      {showBurn && (
        <div className="absolute -top-3 z-20 whitespace-nowrap border border-[#F97316] bg-[#1C0F08]/95 px-2 py-0.5 font-pixel text-[8px] text-[#FDBA74]">
          BURN
        </div>
      )}
      <div
        className="h-full w-full"
        style={{
          transformOrigin: '50% 90%',
          transform: recoilFactor > 0 ? `translate3d(${tx}px, ${ty}px, 0) rotate(${rot}deg)` : undefined,
          filter: recoilFactor > 0.05 ? `brightness(${brightness})` : undefined,
          willChange: 'transform',
        }}
      >
        <div className="h-full w-full" style={{ transform: 'scaleX(-1)' }}>
          <svg viewBox="0 0 128 128" className="block h-full w-full">
            <g shapeRendering="geometricPrecision">
              <path d="M48 48 L30 62 L35 66 L44 58 L38 72 L46 68 L52 54 Z" fill="#17141C" stroke="#08090D" strokeWidth="1.5" />
              <path d={`M54 ${26 - hornHeight + 9} L47 ${26 - hornHeight} L51 30 Z`} fill="#232833" stroke="#08090D" strokeWidth="1.5" />
              <path d={`M70 ${26 - hornHeight + 10} L79 ${26 - hornHeight - 1} L74 31 Z`} fill="#2B303D" stroke="#08090D" strokeWidth="1.5" />
              <path d="M48 80 L41 99 L35 111 L33 116 L51 116 L52 108 L57 93 L59 80 Z" fill="#14171F" stroke="#08090D" strokeWidth="1.8" />
              <path d="M68 80 L76 99 L81 111 L85 116 L66 116 L64 109 L62 94 L61 80 Z" fill="#191D26" stroke="#08090D" strokeWidth="1.8" />
              <path d="M49 52 L79 52 L76 78 L52 78 Z" fill="#181C24" stroke="#08090D" strokeWidth="1.8" />
              <path d="M50 53 L64 56 L78 53 L75 68 L64 70 L53 68 Z" fill="#242936" stroke="#08090D" strokeWidth="1.4" />
              <rect x="50" y="74" width="28" height="7" fill="#232833" stroke="#08090D" strokeWidth="1.4" />
              <rect x="61" y="75" width="7" height="5" fill={accentColor} opacity="0.82" />
              <path d="M46 34 C46 21 55 15 65 15 C76 15 84 22 84 35 C84 46 76 53 64 53 C53 53 46 46 46 34 Z" fill="#191D26" stroke="#08090D" strokeWidth="2" />
              <path d="M52 33 Q57 29 63 34 Q61 42 54 41 Q51 39 52 33 Z" fill={accentColor} opacity="0.72" stroke="#08090D" strokeWidth="1.2" />
              <path d="M68 33 Q76 28 82 32 Q82 40 74 42 Q69 41 68 33 Z" fill={accentColor} opacity="0.88" stroke="#08090D" strokeWidth="1.2" />
              <path d="M54 43 L66 44 L76 42 L74 51 L65 53 L56 50 Z" fill="#232833" stroke="#08090D" strokeWidth="1.4" />
            </g>
          </svg>
        </div>
      </div>
    </div>
  );
}

export interface SkillCutsceneStageProps {
  cutscene: ActiveSkillCutsceneState;
  /** Optional Burning Church (or stage) background asset path. */
  backgroundAsset?: string | null;
  /** Base sprite canvas size (px). */
  canvasPx?: number;
  /** External pause override (e.g. BattleScreen pause menu). */
  externalPaused?: boolean;
  /** Facing direction (default right). */
  facing?: 'left' | 'right';
  /** Force fullscreen overlay presentation even for inline skills (used by Character Details Skill Preview). */
  forceFullscreen?: boolean;
  /** Keep end-frame visible without auto-fading out (used by Character Details Skill Preview so Replay is effortless). */
  holdFinalFrame?: boolean;
  /** Show conditional Burn badge (strictly when Burn actually applies). */
  showBurnApplied?: boolean;
  /** Show minimal corner speed/pause/skip controls (no debug overlays!). */
  showMinimalControls?: boolean;
  /** Position mode: fixed fullscreen overlay for Battle Test / Details, or contained stage for Sprite Lab. */
  layout?: 'overlay' | 'contained';
  /** Optional validated asset state for graceful fallbacks. */
  assetValidation?: SkillPreviewAssetValidation;
  /** Optional localized button/kicker labels (Thai & English). */
  labels?: SkillCutsceneLabels;
  onReplay?: () => void;
  onTogglePause?: () => void;
  onToggleSpeed?: () => void;
  onCancel?: () => void;
}

/**
 * Shared Immersive Skill Cutscene Stage (Phase 04.9-P0.5).
 *
 * Used identically for authorized Battle Test cutscenes, Sprite Lab previews,
 * and Character Details full-screen Skill Previews. Zero debug overlays,
 * camera pan clamped safely against stage edges, crisp HD Pixel VFX Sprite Sheet
 * layers, isolated Ancient Warrior golden passive demo, and safe asset fallbacks.
 */
export const SkillCutsceneStage = memo(function SkillCutsceneStage({
  cutscene,
  backgroundAsset = null,
  canvasPx = 240,
  externalPaused = false,
  facing = 'right',
  forceFullscreen = false,
  holdFinalFrame = false,
  showBurnApplied = false,
  showMinimalControls = true,
  layout = 'overlay',
  assetValidation = DEFAULT_READY_ASSET_VALIDATION,
  labels,
  onReplay,
  onTogglePause,
  onToggleSpeed,
  onCancel,
}: SkillCutsceneStageProps) {
  const { sequence, elapsedMs, isPaused, isPlaying, speed } = cutscene;
  const [bgFailed, setBgFailed] = useState(false);

  useEffect(() => {
    setBgFailed(false);
  }, [backgroundAsset]);

  const paused = isPaused || externalPaused;
  const isComplete = !isPlaying && elapsedMs >= sequence.previewDurationMs;
  const isFullscreen = forceFullscreen || sequence.cutsceneMode === 'fullscreen';
  const isPassive = Boolean(sequence.isPassivePreview);
  const dirSign = facing === 'left' ? -1 : 1;

  const canUseSkillSheet = assetValidation.hasSkillSheet;
  const canUseFullArt = assetValidation.hasFullArt;
  const resolvedBg = assetValidation.hasBackground && !bgFailed ? backgroundAsset : null;

  const replayLabel = labels?.replay ?? 'REPLAY';
  const pauseLabel = labels?.pause ?? 'PAUSE';
  const resumeLabel = labels?.resume ?? 'RESUME';
  const closeLabel = labels?.close ?? 'CLOSE';
  const skipLabel = labels?.skip ?? 'SKIP';
  const stackLabel = labels?.stackLabel ?? 'STACK';

  const sampled = useMemo(
    () => sampleSkillAnimation(sequence, elapsedMs),
    [sequence, elapsedMs]
  );

  const kuugaOverride = useMemo(
    () =>
      canUseSkillSheet
        ? buildSpriteSheetFrameOverride(KUUGA_SKILL_ANIMATION_CONFIG.sheet, sampled.frameIndex)
        : undefined,
    [canUseSkillSheet, sampled.frameIndex]
  );

  // Camera zoom + clamped pan so stage edges never clip or reveal blank gaps
  const safeZoom = Math.max(1.02, sampled.camera.zoom);
  const rawPanX = isPassive ? 0 : -sampled.camera.panXRatio * 0.42 * dirSign;
  const rawPanY = sampled.camera.panYRatio * 0.36;
  const clampedPan = clampCameraPanToBounds(safeZoom, rawPanX, rawPanY);

  const kuugaTx = Math.round(sampled.dxRatio * canvasPx * dirSign);
  const kuugaTy = Math.round(sampled.dyRatio * canvasPx);

  // Passive demo stack count escalates cleanly during absorption & awakening
  const passiveMaxStacks = sequence.passiveMaxStacks ?? 5;
  const passiveDemoStacks = useMemo(() => {
    if (!isPassive) return 0;
    if (elapsedMs < 450) return 0;
    if (elapsedMs < 920) return 1;
    if (elapsedMs < 1150) return 2;
    if (elapsedMs < 1350) return 3;
    return passiveMaxStacks;
  }, [isPassive, elapsedMs, passiveMaxStacks]);

  // Smooth fade-out on final 140ms for seamless return to battle (disabled when holding final frame in Details Preview)
  const remainingMs = Math.max(0, sequence.previewDurationMs - elapsedMs);
  const exitOpacity = !holdFinalFrame && remainingMs < 140 ? remainingMs / 140 : 1;

  // Dynamic ground reflection glow during charge/impact (pure CSS radial lighting, zero geometric shapes)
  const hasWarmLighting =
    sampled.beltGlow ||
    sampled.fistFlame ||
    sampled.kickLegTrail ||
    sampled.impact !== 'none' ||
    sampled.aura !== 'none';

  const wrapperClass =
    layout === 'overlay'
      ? `skill-cutscene-overlay ${isFullscreen ? 'is-fullscreen' : 'is-mini'} ${isPassive ? 'is-passive-mode' : ''}`
      : `skill-cutscene-contained ${isPassive ? 'is-passive-mode' : ''}`;

  return (
    <section
      className={`${wrapperClass} ${paused ? 'battle-anim-paused' : ''}`}
      data-cutscene-id={sequence.id}
      data-cutscene-mode={isFullscreen ? 'fullscreen' : sequence.cutsceneMode}
      data-speed={speed}
      data-asset-status={assetValidation.status}
      aria-label={`${sequence.skillName} preview`}
      style={{
        opacity: exitOpacity,
        transform:
          sampled.shakeOffsetX !== 0 || sampled.shakeOffsetY !== 0
            ? `translate3d(${sampled.shakeOffsetX.toFixed(2)}px, ${sampled.shakeOffsetY.toFixed(2)}px, 0)`
            : undefined,
      }}
    >
      {/* Clamped camera-tracked stage backdrop + participating actors ONLY */}
      <div
        className="skill-cutscene-camera"
        style={{
          transform: `scale(${safeZoom.toFixed(4)}) translate3d(${(clampedPan.x * 100).toFixed(2)}%, ${(clampedPan.y * 100).toFixed(2)}%, 0)`,
          transformOrigin: isPassive ? '50% 62%' : '50% 58%',
        }}
      >
        {resolvedBg ? (
          <img
            src={resolvedBg}
            alt=""
            draggable={false}
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setBgFailed(true)}
            className="pixel-art skill-cutscene-bg"
          />
        ) : (
          <div className="skill-cutscene-bg-fallback" />
        )}

        {/* Atmospheric lighting scrim (crimson-gold for attacks, warm golden temple for Ancient Warrior) */}
        <div
          className={`skill-cutscene-dim ${isPassive ? 'is-passive' : isFullscreen ? 'is-crimson-gold' : ''}`}
          style={{
            opacity: isFullscreen
              ? Math.max(isPassive ? 0.26 : 0.3, sampled.camera.dimOpacity)
              : sampled.camera.dimOpacity,
          }}
          aria-hidden="true"
        />

        {/* Dynamic ambient rim light reflection */}
        {hasWarmLighting && (
          <div
            className={`skill-cutscene-lighting-bloom ${
              sampled.impact === 'kick_explosion'
                ? 'is-explosion'
                : isPassive
                  ? 'is-gold'
                  : 'is-crimson'
            }`}
            aria-hidden="true"
          />
        )}

        {/* High-speed diagonal action lines driven strictly from single elapsedMs timeline */}
        {!isPassive && sampled.speedLines !== 'none' && (
          <CinematicSpeedLines
            mode={sampled.speedLines}
            facing={facing}
            shiftPx={sampled.speedLineShiftPx}
          />
        )}

        {/* Participating units stage */}
        <div className={`skill-cutscene-stage-row ${isPassive ? 'is-centered' : ''}`}>
          {/* Participating Hero (Kuuga Mighty Form) */}
          <div
            className="relative flex flex-col items-center"
            style={{ width: `${canvasPx}px`, height: `${canvasPx}px` }}
          >
            {/* Origin launch shockwave & dust when leaping upward */}
            {sampled.launchBurst && (
              <div
                key={`launch_${sequence.id}_${sampled.stepIndex}`}
                className="vfx-ground-shockwave is-blast"
                aria-hidden="true"
              >
                <PixelVfxCanvas
                  kind="ground_shockwave"
                  progress={sampled.localProgress}
                  className="h-full w-full"
                />
              </div>
            )}

            {/* Motion afterimages */}
            {!isPassive &&
              sampled.afterimages.map((ghost, gi) => (
                <div
                  key={`ghost_${sequence.id}_${gi}`}
                  className="pointer-events-none absolute top-0 left-0 z-0"
                  style={{
                    transform: `translate3d(${Math.round(ghost.dxRatio * canvasPx * dirSign)}px, ${Math.round(ghost.dyRatio * canvasPx)}px, 0)`,
                    opacity: ghost.opacity,
                    filter: `drop-shadow(0 0 6px ${ghost.tint}) saturate(1.25) brightness(1.12)`,
                  }}
                  aria-hidden="true"
                >
                  <BattleSprite
                    riderId={sequence.riderId}
                    formId={sequence.formId}
                    animationState="idle"
                    facing={facing}
                    baseSize={canvasPx}
                    scale={1}
                    spriteSheetOverride={
                      canUseSkillSheet
                        ? buildSpriteSheetFrameOverride(
                            KUUGA_SKILL_ANIMATION_CONFIG.sheet,
                            ghost.frameIndex
                          )
                        : undefined
                    }
                  />
                </div>
              ))}

            {/* Animated Kuuga Sprite + attached HD Pixel VFX layers */}
            <div
              className="relative z-10"
              style={{
                width: `${canvasPx}px`,
                height: `${canvasPx}px`,
                transform: `translate3d(${kuugaTx}px, ${kuugaTy}px, 0)`,
                willChange: 'transform',
              }}
            >
              {/* Ground shadow */}
              <div
                className="skill-cutscene-shadow"
                style={{
                  opacity: Math.max(0.18, 0.72 + sampled.dyRatio * 0.7),
                  transform: `translate(-50%, ${Math.round(-sampled.dyRatio * canvasPx)}px) scale(${Math.max(0.45, 1 + sampled.dyRatio * 0.5)})`,
                }}
                aria-hidden="true"
              />

              {/* Charging Aura / Ancient Warrior Energy Absorption driven from single elapsedMs timeline */}
              {sampled.aura !== 'none' && (
                <div
                  className={`vfx-ancient-warrior-aura ${isPassive ? 'is-passive-surge' : ''}`}
                  aria-hidden="true"
                >
                  {isPassive ? (
                    <PixelVfxCanvas
                      kind="ancient_absorption"
                      progress={sampled.progress}
                      intensity={sampled.embers === 'fade' ? 0.65 : 1.05}
                      className="h-full w-full"
                    />
                  ) : (
                    <PixelVfxCanvas
                      kind="golden_aura"
                      progress={sampled.vfxLoopProgress}
                      tone={sampled.aura === 'red_gold_charge' ? 'crimson' : 'gold'}
                      intensity={sampled.embers === 'fade' ? 0.55 : 0.96}
                      className="h-full w-full"
                    />
                  )}
                </div>
              )}

              {/* Ground Shockwave / Charge Ring / Crater */}
              {sampled.groundRing !== 'none' && (
                <CinematicGroundRing
                  kind={sampled.groundRing}
                  progress={sampled.localProgress}
                  paused={paused}
                />
              )}

              <BattleSprite
                riderId={sequence.riderId}
                formId={sequence.formId}
                animationState="idle"
                facing={facing}
                baseSize={canvasPx}
                scale={1}
                spriteSheetOverride={kuugaOverride}
              />

              {/* Belt spark, Fist flame, Diagonal Kick trail locked to measured pixels */}
              {(sampled.beltGlow || sampled.fistFlame || sampled.kickLegTrail) && (
                <CinematicCharacterFocusFx
                  beltGlow={sampled.beltGlow}
                  fistFlame={sampled.fistFlame}
                  kickLegTrail={sampled.kickLegTrail}
                  facing={facing}
                  frameIndex={sampled.frameIndex}
                  progress={sampled.vfxLoopProgress}
                  paused={paused}
                />
              )}

              {/* Rising/fading ambient embers for aftermath & charge polish */}
              {sampled.embers !== 'none' && !isPassive && (
                <CinematicEmberBurst
                  intensity={sampled.embers}
                  progress={sampled.vfxLoopProgress}
                  paused={paused}
                />
              )}

              {/* Landing dust shockwave */}
              {sampled.landingDust && sampled.groundRing !== 'blast' && (
                <CinematicGroundRing
                  kind="blast"
                  progress={sampled.localProgress}
                  paused={paused}
                />
              )}

              {/* Finishing Impact VFX anchored directly to exact contact pixel */}
              {sampled.impact !== 'none' && (
                <CinematicImpactBurst
                  kind={sampled.impact}
                  facing={facing}
                  frameIndex={sampled.frameIndex}
                  progress={sampled.impactLocalProgress}
                  paused={paused}
                />
              )}

              {/* Ancient Warrior Passive Stack Activation Emblem (Preview Demo) */}
              {isPassive && passiveDemoStacks > 0 && (
                <div
                  key={`passive_stack_${passiveDemoStacks}`}
                  className="kuuga-passive-preview-emblem"
                  style={{ animationDuration: `${Math.round(260 / speed)}ms` }}
                  aria-hidden="true"
                >
                  <div className="kuuga-passive-preview-emblem-title font-pixel">
                    {stackLabel} {passiveDemoStacks}/{passiveMaxStacks}
                  </div>
                  <div className="kuuga-passive-preview-emblem-bonus">
                    {sequence.passiveStackBonusLabel ?? 'ATK +5%'}
                    {passiveDemoStacks > 1 ? ` ×${passiveDemoStacks}` : ''}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Participating Locked Target Enemy Silhouette (omitted in isolated Ancient Warrior passive demo) */}
          {!isPassive && (
            <CutsceneEnemyTarget
              accentColor={cutscene.targetAccentColor}
              variant={cutscene.targetVariant}
              canvasPx={canvasPx}
              recoilFactor={sampled.recoilFactor}
              recoilStrength={sampled.enemyRecoil}
              showBurn={showBurnApplied && sampled.impact === 'fiery_punch'}
            />
          )}
        </div>
      </div>

      {/* Subtle cinematic letterbox bars & localized title tag during fullscreen sequences */}
      {isFullscreen && (
        <>
          <div className="skill-cutscene-letterbox is-top" aria-hidden="true" />
          <div className="skill-cutscene-letterbox is-bottom" aria-hidden="true" />
          <div className="skill-cutscene-title-tag font-pixel" aria-hidden="true">
            {isPassive && labels?.passiveKicker ? `${labels.passiveKicker} · ` : ''}
            {sequence.skillName.toUpperCase()}
          </div>
          {assetValidation.status === 'degraded' && labels?.fallbackNotice && (
            <div className="skill-cutscene-fallback-tag font-pixel" aria-hidden="true">
              {labels.fallbackNotice}
            </div>
          )}
        </>
      )}

      {/* Controlled impact flash driven directly from elapsedMs timeline */}
      {sampled.flashOpacity > 0.01 && (
        <div
          className={`cinematic-impact-flash is-deterministic ${isPassive ? 'is-gold-soft' : ''}`}
          style={{ opacity: Number(sampled.flashOpacity.toFixed(3)) }}
          aria-hidden="true"
        />
      )}

      {/* Full Art Ultimate Cut-In (0.0–0.7s of Mighty Kick) */}
      {sequence.cutIn && sampled.cutInActive && (
        <UltimateCutIn
          riderId={sequence.riderId}
          skillName={sequence.cutIn.skillName}
          subtitle={sequence.cutIn.subtitle}
          kickerLabel={labels?.ultimateKicker}
          skipLabel={onReplay ? closeLabel : skipLabel}
          allowFullArt={canUseFullArt}
          accentColor={sequence.cutIn.accentColor}
          secondaryColor={sequence.cutIn.secondaryColor}
          visible={true}
          progress={sampled.cutInProgress}
          isPaused={paused}
          speed={speed}
          onCancel={onCancel}
        />
      )}

      {/* Minimal non-debug playback controls (Replay / Pause / ×1-×2 / Close or Skip) */}
      {showMinimalControls && !sampled.cutInActive && (
        <div className="skill-cutscene-controls" aria-label="Cutscene controls">
          {onReplay && (
            <button
              type="button"
              onClick={onReplay}
              className={`skill-cutscene-ctrl-btn ${isComplete ? 'is-highlight' : ''}`}
              aria-label={replayLabel}
            >
              ↻ {replayLabel}
            </button>
          )}
          {onToggleSpeed && (
            <button
              type="button"
              onClick={onToggleSpeed}
              className="skill-cutscene-ctrl-btn"
              aria-label={`Speed ${speed}x`}
            >
              ×{speed}
            </button>
          )}
          {onTogglePause && !isComplete && (
            <button
              type="button"
              onClick={onTogglePause}
              className="skill-cutscene-ctrl-btn"
              aria-label={paused ? resumeLabel : pauseLabel}
            >
              {paused ? resumeLabel : pauseLabel}
            </button>
          )}
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="skill-cutscene-ctrl-btn is-skip"
              aria-label={onReplay ? closeLabel : skipLabel}
            >
              {onReplay ? closeLabel : skipLabel}
            </button>
          )}
        </div>
      )}
    </section>
  );
});

export default UltimateCutIn;
