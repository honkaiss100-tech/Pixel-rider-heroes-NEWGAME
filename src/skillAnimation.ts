/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — R1 Signature Cut-in & Cinematic Animation Core
 *
 * Centralized, reusable data-driven sprite-sheet animation, shot-based camera
 * choreography, Normal/Quick single-timeline playback, afterimage sampling,
 * visual hit-stop, and layered procedural VFX engine.
 *
 * STRICT SCOPE:
 *  - Visual presentation ONLY — zero combat formulas, damage, targeting, or saves
 *  - Authoritative 600ms combat timing (200/100/300ms) is NEVER modified
 *  - Enabled strictly for Kuuga Mighty Form ('heisei_01_kuuga') in this phase
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { BattleSpeedMode } from './battleData';
import type { SkillDefinition, SkillSlotKey } from './skillDatabase';
import { BATCH_01_SKILL_IDS, SKILL_BY_ID } from './skillDatabase';
import { COMBAT_TIMING_CONFIG } from './combatState';
import { R5_GOLDEN_FIRE_PALETTE, sharedAdaptiveVfxMonitor } from './proceduralPixelVfx';

// =============================================================================
// REUSABLE TYPES
// =============================================================================

export interface SpriteSheetGridConfig {
  readonly assetPath: string;
  readonly sheetWidth: number;
  readonly sheetHeight: number;
  readonly columns: number;
  readonly rows: number;
  readonly frameWidth: number;
  readonly frameHeight: number;
  /** Measured lowest foot pixel inside reference Frame 01 (for exact ground lock). */
  readonly baselineY: number;
  /** Measured horizontal stance midpoint (0..1 inside a cell) of reference Frame 01. */
  readonly anchorX: number;
  /** Scale multiplier matching Frame 01 height pixel-for-pixel to existing 512x512 idle.png. */
  readonly renderScale: number;
  /** Standard BattleSprite ground baseline ratio (0.90625 = 464/512). */
  readonly targetAnchorY: number;
  /** Optional per-frame measured boot baseline Y (prevents 3-5px floating on grounded poses). */
  readonly frameBaselines?: Readonly<Record<number, number>>;
  /** Optional per-frame measured horizontal stance anchor X (0..1 inside a cell). */
  readonly frameAnchorsX?: Readonly<Record<number, number>>;
}

export interface SpriteSheetFrameOverride {
  readonly assetPath: string;
  /** 1-based frame index inside the grid (1..columns*rows). */
  readonly frameIndex: number;
  readonly columns: number;
  readonly rows: number;
  readonly frameWidth: number;
  readonly frameHeight: number;
  readonly baselineY: number;
  readonly anchorX: number;
  readonly renderScale: number;
  readonly targetAnchorY: number;
}

export type AnimationEasingName =
  | 'linear'
  | 'easeOutCubic'
  | 'easeInQuad'
  | 'easeInOutQuart'
  | 'easeOutExpo'
  | 'easeOutBack';

export type SkillImpactVfxKind =
  | 'none'
  | 'punch_flash'
  | 'fiery_punch'
  | 'kick_explosion';

export type SkillAuraVfxKind =
  | 'none'
  | 'energy_charge'
  | 'red_gold_charge'
  | 'ancient_warrior_gold';

export type CameraShakeStrength = 'none' | 'micro' | 'light' | 'heavy';

export type SkillCutsceneMode = 'inline' | 'mini' | 'fullscreen';

export type CinematicPlaybackMode = 'normal' | 'quick';

export type CinematicCameraShotType =
  | 'wide'
  | 'hero_closeup'
  | 'limb_focus'
  | 'dynamic_track'
  | 'impact_zoom'
  | 'wide_recovery';

export type CinematicCameraFocusTarget =
  | 'hero'
  | 'belt'
  | 'fist'
  | 'foot'
  | 'target'
  | 'stage';

export interface CinematicCameraShotSpec {
  readonly type: CinematicCameraShotType;
  readonly focusTarget: CinematicCameraFocusTarget;
  /** Optional explicit normalized stage focal anchor (0..1, default derived from focusTarget). */
  readonly focusX?: number;
  readonly focusY?: number;
  /** Optional camera easing curve for this shot (defaults to easeOutCubic). */
  readonly easing?: AnimationEasingName;
}

export interface ResolvedCinematicCameraState {
  readonly shotType: CinematicCameraShotType;
  readonly focusTarget: CinematicCameraFocusTarget;
  readonly scale: number;
  /** Safe translate offsets in percent of container dimensions (with transform-origin: 50% 50%). */
  readonly translateXPercent: number;
  readonly translateYPercent: number;
  /** Safe clamped shake offsets in px guaranteed not to exceed available zoom bleed margin. */
  readonly shakeX: number;
  readonly shakeY: number;
  /** Always centered for mathematically edge-safe scaling. */
  readonly originXPercent: 50;
  readonly originYPercent: 50;
  readonly dimOpacity: number;
}

export type CutInPhase =
  | 'none'
  | 'panel_enter'
  | 'art_reveal'
  | 'eye_focus'
  | 'title_reveal'
  | 'combined_reveal'
  | 'exit';

export interface CutInEyeFocusConfig {
  /** Normalized horizontal center of the character's eyes inside the Full Art image (0..1). */
  readonly centerX: number;
  /** Normalized vertical center of the character's eyes inside the Full Art image (0..1). */
  readonly centerY: number;
  /** Zoom factor for the brief eye-focus beat before transitioning into battle. */
  readonly zoom: number;
  /** Subtle horizontal framing bias inside the stepped eye aperture (%). */
  readonly framingBiasX?: number;
}

export interface CutInPaletteConfig {
  readonly crimson: string;
  readonly deepCrimson: string;
  readonly antiqueGold: string;
  readonly ivory: string;
  readonly charcoal: string;
}

export const DEFAULT_SIGNATURE_CUTIN_PALETTE: CutInPaletteConfig = {
  crimson: '#A81C20',
  deepCrimson: '#4E0E13',
  antiqueGold: '#D4B477',
  ivory: '#F5EFE0',
  charcoal: '#12151C',
};

/** Data-driven skill presentation tier reusable for future Riders. */
export type SkillPresentationTier =
  | 'none'
  | 'compact_title'
  | 'passive_notice'
  | 'signature_cutin';

export interface SkillPresentationConfig {
  readonly tier: SkillPresentationTier;
  readonly showBanner: boolean;
  /** Display duration in ms (canonical time) for compact title or passive notice banners. */
  readonly bannerDurationMs: number;
  readonly bannerStyle: 'none' | 'compact_title' | 'passive_notice' | 'cutin';
  readonly accentColor?: string;
  readonly secondaryColor?: string;
}

export const DEFAULT_SKILL_PRESENTATION_BY_SLOT: Readonly<
  Record<SkillSlotKey, SkillPresentationConfig>
> = {
  basicAttack: {
    tier: 'none',
    showBanner: false,
    bannerDurationMs: 0,
    bannerStyle: 'none',
  },
  activeSkill: {
    tier: 'compact_title',
    showBanner: true,
    bannerDurationMs: 920,
    bannerStyle: 'compact_title',
    accentColor: DEFAULT_SIGNATURE_CUTIN_PALETTE.crimson,
    secondaryColor: DEFAULT_SIGNATURE_CUTIN_PALETTE.antiqueGold,
  },
  passiveSkill: {
    tier: 'passive_notice',
    showBanner: true,
    bannerDurationMs: 1100,
    bannerStyle: 'passive_notice',
    accentColor: DEFAULT_SIGNATURE_CUTIN_PALETTE.antiqueGold,
    secondaryColor: DEFAULT_SIGNATURE_CUTIN_PALETTE.ivory,
  },
  ultimateSkill: {
    tier: 'signature_cutin',
    showBanner: true,
    bannerDurationMs: 900,
    bannerStyle: 'cutin',
    accentColor: DEFAULT_SIGNATURE_CUTIN_PALETTE.crimson,
    secondaryColor: DEFAULT_SIGNATURE_CUTIN_PALETTE.antiqueGold,
  },
};

export interface SkillAnimationStep {
  /** 1-based frame index in the sprite sheet (1..16). */
  readonly frame: number;
  /** Absolute start timestamp in ms (at 1x speed). */
  readonly startMs: number;
  /** Absolute end timestamp in ms (at 1x speed). */
  readonly endMs: number;
  /** Horizontal offset as fraction of attacker canvas width (toward target > 0). */
  readonly dxStart: number;
  readonly dxEnd: number;
  /** Vertical offset as fraction of attacker canvas height (upward < 0). */
  readonly dyStart: number;
  readonly dyEnd: number;
  /** Optional slight parabolic arc lift (negative lifts upward cleanly mid-step). */
  readonly arcLiftY?: number;
  /** Easing curve applied to motion across this step. */
  readonly easing?: AnimationEasingName;
  /** Short readable step label for developer inspection. */
  readonly phaseLabel: string;
  /** Camera zoom factor interpolated smoothly across the step. */
  readonly camZoomStart?: number;
  readonly camZoomEnd?: number;
  /** Camera pan offsets (px normalized relative to canvasPx). */
  readonly camPanXStart?: number;
  readonly camPanXEnd?: number;
  readonly camPanYStart?: number;
  readonly camPanYEnd?: number;
  /** Battlefield dim opacity [0..0.7]. */
  readonly dimStart?: number;
  readonly dimEnd?: number;
  /** Optional aura active during this step. */
  readonly aura?: SkillAuraVfxKind;
  /** Optional impact VFX triggered during this step. */
  readonly impact?: SkillImpactVfxKind;
  /** Visual hit-stop duration (ms) at start of step (preview presentation only). */
  readonly hitStopMs?: number;
  /** Focused Arcle belt glow pulse. */
  readonly beltGlow?: boolean;
  /** Red-orange energy flame pinned to right fist. */
  readonly fistFlame?: boolean;
  /** Golden-crimson energy trail pinned to kicking leg. */
  readonly kickLegTrail?: boolean;
  /** Expanding perspective energy ring on the battlefield floor. */
  readonly groundRing?: 'none' | 'charge' | 'blast';
  /** Diagonal angled speed-lines across viewport/stage. */
  readonly speedLines?: 'none' | 'dash' | 'dive';
  /** Afterimage ghost count emitted behind high-speed movement. */
  readonly afterimageCount?: number;
  /** Afterimage tint hex. */
  readonly afterimageTint?: string;
  /** Brief landing dust cloud & ground debris. */
  readonly landingDust?: boolean;
  /** Rising embers/sparks intensity. */
  readonly embers?: 'none' | 'low' | 'high' | 'fade';
  /** Controlled damped camera shake strength. */
  readonly cameraShake?: CameraShakeStrength;
  /** Trigger enemy target recoil. */
  readonly enemyRecoil?: 'none' | 'light' | 'medium' | 'heavy';
  /** Trigger subtle full-stage impact flash. */
  readonly impactFlash?: boolean;
  /** Launch-spot burst when leaping off the stone floor. */
  readonly launchBurst?: boolean;
  /** Optional reusable shot-based camera descriptor for the R1 cinematic camera system. */
  readonly cameraShot?: CinematicCameraShotSpec;
  /** Optional explicit shot identifier (e.g. 'SHOT 01'..'SHOT 07'). */
  readonly shotId?: string;
  /** Gathers golden embers & builds dense organic flame around the measured kicking boot. */
  readonly kickFootCharge?: boolean;
  /** Triggers the delayed cosmetic explosion on the target sprite (strictly visual, zero damage). */
  readonly delayedExplosion?: boolean;
  /** Optional explicit Quick Mode duration (ms) for exact multi-shot Quick rhythm. */
  readonly quickDurationMs?: number;
  /** Signature high-contrast impact frame displayed for ~1–2 frames at 60 FPS (R8). */
  readonly impactFrame?: ImpactFrameKind;
  /** Duration (ms) of the signature impact frame (default 32ms ≈ 2 frames @ 60 FPS). */
  readonly impactFrameDurationMs?: number;
  /** Fist energy gathering/ignition sub-mode for Mighty Assault (R8). */
  readonly fistChargeMode?: 'gather' | 'ignite' | 'trail';
  /** Marks grounded foot-contact frames in running shots (R8). */
  readonly footstepFire?: boolean;
  /** Optional full-screen cinematic splash artwork displayed right before the diving strike. */
  readonly splashAsset?: string;
}

export type ImpactFrameKind = 'none' | 'contact' | 'explosion';

export interface FootstepFireEvent {
  readonly id: string;
  /** Canonical timeline timestamp (ms) when Kuuga's grounded foot strikes the stone floor. */
  readonly spawnMs: number;
  /** Lifetime (ms) in canonical timeline time before flame fades completely. */
  readonly durationMs: number;
  /** Fixed battlefield world offset (ratio of canvasPx) where the flame remains planted. */
  readonly dxRatio: number;
  /** Deterministic seed for organic flame shape variation. */
  readonly seed: number;
}

export interface ActiveFootstepFire {
  readonly id: string;
  readonly dxRatio: number;
  readonly progress: number;
  readonly seed: number;
}

export interface SkillCutInConfig {
  /** Duration of the Full Art cut-in in Normal mode before movement starts (ms, at 1x speed). */
  readonly durationMs: number;
  /** Condensed cut-in duration in Quick mode (target 300–450ms at 1x speed). */
  readonly quickDurationMs?: number;
  /** Optional canonical start timestamp (ms) for mid-air cut-ins (defaults to 0). */
  readonly startMs?: number;
  /** Optional shot label owning this cut-in (defaults to 'SHOT 01'). */
  readonly shotId?: string;
  /** Optional supplied Attack Cut-in artwork path (defaults to Rider fullArt). */
  readonly artAsset?: string;
  readonly skillName: string;
  readonly subtitle: string;
  readonly accentColor: string;
  readonly secondaryColor: string;
  /** Optional original JRPG motion-graphic palette (defaults to Crimson/Gold/Ivory/Charcoal). */
  readonly palette?: CutInPaletteConfig;
  /** Optional eye-focus close-up coordinates inside the Rider's existing Full Art. */
  readonly eyeFocus?: CutInEyeFocusConfig;
}

export interface SkillAnimationSequence {
  readonly id: string;
  readonly riderId: string;
  readonly formId: string;
  readonly skillId: string;
  readonly skillSlot: SkillSlotKey;
  readonly skillName: string;
  /** Presentation mode: inline battlefield VFX, mini focused cutscene, or fullscreen cinematic. */
  readonly cutsceneMode: SkillCutsceneMode;
  /** Optional R2 data-driven presentation hierarchy override (defaults by skillSlot). */
  readonly presentation?: SkillPresentationConfig;
  /** Total preview duration in ms at 1x speed (includes cut-in if configured). */
  readonly previewDurationMs: number;
  /** Optional explicit Quick Mode total duration (ms) for sequences without cut-ins. */
  readonly quickDurationMs?: number;
  /** Exact ordered frame sequence requested for the prototype. */
  readonly frameOrder: readonly number[];
  /** Optional cinematic Full Art cut-in played before sprite movement begins. */
  readonly cutIn: SkillCutInConfig | null;
  /** Explicit millisecond-accurate step timeline. */
  readonly steps: readonly SkillAnimationStep[];
  /** Index inside `steps` corresponding to the authoritative `hit` impact frame. */
  readonly impactStepIndex: number;
  /** True only if previewDurationMs fits within the authoritative 600ms action window. */
  readonly fitsAuthoritativeCombatWindow: boolean;
  /** Plain-English timing compatibility note for developer reporting. */
  readonly timingCompatibilityNote: string;
  /** Isolated passive showcase mode (centered hero, no enemy target). */
  readonly isPassivePreview?: boolean;
  /** Optional max stacks displayed during passive preview demonstration. */
  readonly passiveMaxStacks?: number;
  /** Optional per-stack bonus label displayed during passive preview demonstration. */
  readonly passiveStackBonusLabel?: string;
  /** R8: Optional stationary world-anchored footstep fire spawn events (grounded frames only). */
  readonly footstepFireEvents?: readonly FootstepFireEvent[];
}

/** Resolves effective skill presentation hierarchy for any Rider skill sequence. */
export function resolveSkillPresentation(
  sequence: Pick<SkillAnimationSequence, 'skillSlot' | 'presentation' | 'cutIn'>
): SkillPresentationConfig {
  if (sequence.presentation) return sequence.presentation;
  const base = DEFAULT_SKILL_PRESENTATION_BY_SLOT[sequence.skillSlot];
  if (base.tier === 'signature_cutin' && !sequence.cutIn) {
    return DEFAULT_SKILL_PRESENTATION_BY_SLOT.activeSkill;
  }
  return base;
}

export interface PassiveAuraAnimationConfig {
  readonly id: string;
  readonly riderId: string;
  readonly formId: string;
  readonly skillId: string;
  readonly skillName: string;
  readonly previewDurationMs: number;
  readonly maxStacks: number;
  readonly auraColor: string;
  readonly secondaryColor: string;
  readonly stackBonusLabel: string;
}

export interface RiderSkillAnimationConfig {
  readonly riderId: string;
  readonly formId: string;
  readonly displayName: string;
  readonly sheet: SpriteSheetGridConfig;
  readonly sequences: {
    readonly basicAttack: SkillAnimationSequence;
    readonly activeSkill: SkillAnimationSequence;
    readonly ultimateSkill: SkillAnimationSequence;
  };
  readonly passive: PassiveAuraAnimationConfig;
}

export interface AfterimageSample {
  readonly frameIndex: number;
  readonly dxRatio: number;
  readonly dyRatio: number;
  readonly opacity: number;
  readonly tint: string;
}

export interface CameraTransformState {
  readonly zoom: number;
  readonly panXRatio: number;
  readonly panYRatio: number;
  readonly dimOpacity: number;
  readonly shake: CameraShakeStrength;
}

export interface SampledSkillAnimationState {
  readonly sequenceId: string;
  readonly frameIndex: number;
  readonly stepIndex: number;
  readonly phaseLabel: string;
  readonly elapsedMs: number;
  readonly totalDurationMs: number;
  readonly progress: number;
  readonly localProgress: number;
  readonly dxRatio: number;
  readonly dyRatio: number;
  readonly isHitStopActive: boolean;
  readonly camera: CameraTransformState;
  readonly aura: SkillAuraVfxKind;
  readonly impact: SkillImpactVfxKind;
  readonly impactLocalProgress: number;
  readonly beltGlow: boolean;
  readonly fistFlame: boolean;
  readonly kickLegTrail: boolean;
  readonly kickFootCharge: boolean;
  /** Smooth ramp [0..1] for golden boot flame buildup across gather → launch → dive. */
  readonly kickFootChargeIntensity: number;
  readonly delayedExplosion: boolean;
  /** Normalized progress [0..1] across the delayed cosmetic explosion beat. */
  readonly delayedExplosionProgress: number;
  readonly shotId: string | null;
  readonly groundRing: 'none' | 'charge' | 'blast';
  readonly speedLines: 'none' | 'dash' | 'dive';
  readonly afterimages: readonly AfterimageSample[];
  readonly landingDust: boolean;
  readonly launchBurst: boolean;
  readonly embers: 'none' | 'low' | 'high' | 'fade';
  readonly enemyRecoil: 'none' | 'light' | 'medium' | 'heavy';
  readonly impactFlash: boolean;
  /** Deterministic single-timeline [0..0.52] impact flash opacity (synced across ×1/×2/pause/seek). */
  readonly flashOpacity: number;
  /** Deterministic single-timeline [0..1] enemy recoil knockback factor (synced across ×1/×2/pause/seek). */
  readonly recoilFactor: number;
  /** Deterministic single-timeline damped camera shake offsets in px. */
  readonly shakeOffsetX: number;
  readonly shakeOffsetY: number;
  /** Deterministic single-timeline speed-line scroll offset in px. */
  readonly speedLineShiftPx: number;
  /** Deterministic single-timeline [0..1) ambient VFX loop phase derived strictly from elapsedMs. */
  readonly vfxLoopProgress: number;
  readonly cutInActive: boolean;
  readonly cutInProgress: number;
  /** R2 signature cut-in sub-phase ('panel_enter' | 'art_reveal' | 'eye_focus' | 'title_reveal' | 'combined_reveal' | 'exit' | 'none'). */
  readonly cutInPhase: CutInPhase;
  /** Normalized progress [0..1] within the active cut-in sub-phase. */
  readonly cutInPhaseProgress: number;
  /** Active camera shot descriptor for reusable tracking & debug inspection. */
  readonly cameraShot: CinematicCameraShotSpec;
  /** Playback mode used to sample this state ('normal' | 'quick'). */
  readonly playbackMode: CinematicPlaybackMode;
  /** Canonical timeline timestamp (0..sequence.previewDurationMs) backing this sample. */
  readonly canonicalElapsedMs: number;
  readonly isComplete: boolean;
  /** Active fist flame sub-mode ('gather' | 'ignite' | 'trail') and smooth ramp [0..1] (R8). */
  readonly fistChargeMode: 'gather' | 'ignite' | 'trail';
  readonly fistChargeIntensity: number;
  /** Signature high-contrast impact frame state (~1–2 frames @ 60 FPS) (R8). */
  readonly isImpactFrameActive: boolean;
  readonly impactFrameKind: ImpactFrameKind;
  readonly impactFrameProgress: number;
  /** Stationary world-anchored footstep fire clusters active at this timestamp (R8). */
  readonly activeFootstepFires: readonly ActiveFootstepFire[];
  /** Active full-screen pre-dive splash artwork path & normalized progress [0..1]. */
  readonly splashAsset: string | null;
  readonly splashProgress: number;
}

export interface PlaybackTimelineSegment {
  readonly kind: 'cutIn' | 'step';
  readonly stepIndex: number;
  readonly canonicalStartMs: number;
  readonly canonicalEndMs: number;
  readonly playbackStartMs: number;
  readonly playbackEndMs: number;
  readonly weight: number;
}

export interface PlaybackTimelineMapping {
  readonly mode: CinematicPlaybackMode;
  readonly canonicalDurationMs: number;
  readonly playbackDurationMs: number;
  readonly segments: readonly PlaybackTimelineSegment[];
}

// =============================================================================
// INDEPENDENT BATTLE SPEED (×1/×2) & QUICK ULTIMATE CINEMATIC MODE OVERRIDE
// =============================================================================

/**
 * Maximum acceleration ratio allowed for ordinary melee movement at ×2 relative to ×1.
 * Quick Mode NEVER modifies ordinary movement or playback speed.
 */
export const MOVEMENT_MAX_SPEED_ACCELERATION = 1.25 as const;
/** Preserved alias for backwards-compatible imports. */
export const QUICK_MODE_MAX_EFFECTIVE_SPEED = 1.25 as const;

/**
 * Distance-aware ordinary melee movement presentation timing (Smart Master Batch 01-H).
 *  - NORMAL ×1 and QUICK ×1: Approach 500–800 ms, Return 400–650 ms
 *  - NORMAL ×2 and QUICK ×2: Approach 400–640 ms, Return 320–520 ms (max 1.25× vs ×1)
 * Applied EXACTLY ONCE; Quick Mode NEVER alters these durations.
 */
export const MOVEMENT_PRESENTATION_TIMING = Object.freeze({
  speed1x: Object.freeze({
    approachMinMs: 500,
    approachMaxMs: 800,
    returnMinMs: 400,
    returnMaxMs: 650,
  }),
  speed2x: Object.freeze({
    approachMinMs: 400,
    approachMaxMs: 640,
    returnMinMs: 320,
    returnMaxMs: 520,
  }),
  anticipationMs1x: 150,
  anticipationMs2x: 120,
  hitImpactHoldMs1x: 120,
  hitImpactHoldMs2x: 96,
  referenceDistancePx: 320,
});

/**
 * Computes distance-aware approach/return movement duration in ms.
 * Zero-distance movement returns 0 (no artificial delay).
 * Independent of Quick Mode; battle speed acceleration capped strictly at 1.25×.
 */
export function resolveMovementDurationMs(params: {
  readonly phase: 'approach' | 'return';
  readonly distancePx: number;
  readonly battleSpeed: BattleSpeedMode;
}): number {
  if (!Number.isFinite(params.distancePx) || params.distancePx <= 0.5) {
    return 0;
  }
  const t = Math.max(0, Math.min(1, params.distancePx / MOVEMENT_PRESENTATION_TIMING.referenceDistancePx));
  const band = params.battleSpeed === 2
    ? MOVEMENT_PRESENTATION_TIMING.speed2x
    : MOVEMENT_PRESENTATION_TIMING.speed1x;
  const minMs = params.phase === 'approach' ? band.approachMinMs : band.returnMinMs;
  const maxMs = params.phase === 'approach' ? band.approachMaxMs : band.returnMaxMs;
  return Math.round(minMs + (maxMs - minMs) * t);
}

/** Returns true strictly for Ultimate fullscreen cinematics eligible for Quick Mode shot shortening. */
export function isUltimateCinematicSequence(sequence: SkillAnimationSequence): boolean {
  return sequence.cutsceneMode === 'fullscreen' && !sequence.isPassivePreview;
}

export interface AnimationPlaybackProfile {
  readonly mode: CinematicPlaybackMode;
  readonly requestedSpeed: BattleSpeedMode;
  readonly effectiveSpeed: number;
  readonly isSpeedLimited: boolean;
  readonly label: string;
  readonly limiterReason: string | null;
}

export const ANIMATION_PLAYBACK_PROFILES = {
  normal_1x: {
    mode: 'normal',
    requestedSpeed: 1,
    effectiveSpeed: 1.0,
    isSpeedLimited: false,
    label: 'Normal ×1',
    limiterReason: null,
  },
  normal_2x: {
    mode: 'normal',
    requestedSpeed: 2,
    effectiveSpeed: 2.0,
    isSpeedLimited: false,
    label: 'Normal ×2',
    limiterReason: null,
  },
  quick_1x: {
    mode: 'quick',
    requestedSpeed: 1,
    effectiveSpeed: 1.0,
    isSpeedLimited: false,
    label: 'Quick ×1',
    limiterReason: null,
  },
  quick_2x: {
    mode: 'quick',
    requestedSpeed: 2,
    effectiveSpeed: 2.0,
    isSpeedLimited: false,
    label: 'Quick ×2',
    limiterReason: null,
  },
} as const satisfies Record<string, AnimationPlaybackProfile>;

/** Minimum real-time visual display floors (ms) for protected cinematic beats (R9). */
export const PROTECTED_CINEMATIC_MIN_DISPLAY_MS = {
  fistGather: 120,
  footstepFire: 120,
  midAirCutIn: 240,
  footZoom: 180,
  impactFrame: 28,
  hitStop: 26,
  landingZoomOut: 120,
  delayedExplosion: 150,
} as const;

/**
 * Resolves effective animation speed multiplier strictly from Battle Speed (×1 / ×2).
 * Quick Mode NEVER acts as an animation speed multiplier.
 */
export function resolveEffectiveAnimationSpeed(
  _mode: CinematicPlaybackMode,
  requestedSpeed: BattleSpeedMode
): number {
  return requestedSpeed === 2 ? 2.0 : 1.0;
}

/** Resolves the independent playback profile combining Ultimate style (Normal/Quick) and Battle Speed (×1/×2). */
export function resolveAnimationPlaybackProfile(
  mode: CinematicPlaybackMode,
  requestedSpeed: BattleSpeedMode
): AnimationPlaybackProfile {
  if (mode === 'quick') {
    return requestedSpeed === 2
      ? ANIMATION_PLAYBACK_PROFILES.quick_2x
      : ANIMATION_PLAYBACK_PROFILES.quick_1x;
  }
  return requestedSpeed === 2
    ? ANIMATION_PLAYBACK_PROFILES.normal_2x
    : ANIMATION_PLAYBACK_PROFILES.normal_1x;
}

/** Expected real-world duration (ms) for a sequence under the given mode and requested speed. */
export function getSequenceEffectiveDurationMs(
  sequence: SkillAnimationSequence,
  mode: CinematicPlaybackMode,
  requestedSpeed: BattleSpeedMode
): number {
  const effectiveMode: CinematicPlaybackMode = isUltimateCinematicSequence(sequence) ? mode : 'normal';
  const baseMs = getSequencePlaybackDurationMs(sequence, effectiveMode);
  const effectiveSpeed = resolveEffectiveAnimationSpeed(effectiveMode, requestedSpeed);
  return Math.max(1, Math.round(baseMs / effectiveSpeed));
}

// =============================================================================
// EASING FUNCTIONS
// =============================================================================

export function applyEasing(name: AnimationEasingName, t: number): number {
  const x = Math.max(0, Math.min(1, t));
  switch (name) {
    case 'easeOutCubic': {
      const inv = 1 - x;
      return 1 - inv * inv * inv;
    }
    case 'easeInQuad':
      return x * x;
    case 'easeInOutQuart':
      return x < 0.5 ? 8 * x * x * x * x : 1 - Math.pow(-2 * x + 2, 4) / 2;
    case 'easeOutExpo':
      return x === 1 ? 1 : 1 - Math.pow(2, -10 * x);
    case 'easeOutBack': {
      const c1 = 1.70158;
      const c3 = c1 + 1;
      return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
    }
    case 'linear':
    default:
      return x;
  }
}

// =============================================================================
// KUUGA MIGHTY FORM — PHASE 04.9-P0.3 CINEMATIC REGISTRY
// Measured from approved transparent IMG_3598_fee62492.png (1024x1024, 4x4)
// vs existing idle.png (512x512, h=403/512=0.7871 vs F01 h=228/256=0.8906)
// =============================================================================

/**
 * Per-frame ground baselines measured directly from skill_sheet.png (1024x1024, 4x4).
 * Grounded stances lock to their exact boot sole pixel so Kuuga never floats 3-5px.
 * Airborne frames (F11/F12/F13/F14) keep reference baseline 244 to preserve drawn lift.
 */
export const KUUGA_FRAME_BASELINES: Readonly<Record<number, number>> = {
  1: 244,
  2: 244, // running mid-stride lift
  3: 241,
  4: 241,
  5: 242,
  6: 239,
  7: 239,
  8: 243,
  9: 242,
  10: 242,
  11: 244, // airborne takeoff
  12: 244, // airborne apex tuck
  13: 244, // airborne flying kick
  14: 244, // airborne full-extension kick
  15: 239, // grounded heroic 3-point landing
  16: 243,
};

export interface FrameAnchorPoint {
  readonly x: number;
  readonly y: number;
}

export interface FrameAnchorSet {
  readonly belt: FrameAnchorPoint;
  readonly fist: FrameAnchorPoint;
  readonly kickFoot: FrameAnchorPoint;
}

/**
 * Exact normalized pixel anchor coordinates inside each 256×256 Kuuga cell,
 * measured directly from transparent public/assets/riders/kuuga/mighty/battle/skill_sheet.png.
 */
export const KUUGA_FRAME_ANCHORS: Readonly<Record<number, FrameAnchorSet>> = {
  1:  { belt: { x: 0.454, y: 0.562 }, fist: { x: 0.781, y: 0.397 }, kickFoot: { x: 0.730, y: 0.895 } },
  2:  { belt: { x: 0.470, y: 0.545 }, fist: { x: 0.812, y: 0.478 }, kickFoot: { x: 0.620, y: 0.820 } },
  3:  { belt: { x: 0.480, y: 0.550 }, fist: { x: 0.832, y: 0.449 }, kickFoot: { x: 0.640, y: 0.900 } },
  4:  { belt: { x: 0.472, y: 0.565 }, fist: { x: 0.797, y: 0.540 }, kickFoot: { x: 0.797, y: 0.904 } },
  5:  { belt: { x: 0.469, y: 0.588 }, fist: { x: 0.252, y: 0.409 }, kickFoot: { x: 0.700, y: 0.890 } },
  6:  { belt: { x: 0.418, y: 0.601 }, fist: { x: 0.887, y: 0.417 }, kickFoot: { x: 0.720, y: 0.895 } },
  7:  { belt: { x: 0.453, y: 0.646 }, fist: { x: 0.848, y: 0.419 }, kickFoot: { x: 0.700, y: 0.895 } },
  8:  { belt: { x: 0.456, y: 0.562 }, fist: { x: 0.781, y: 0.398 }, kickFoot: { x: 0.730, y: 0.895 } },
  9:  { belt: { x: 0.471, y: 0.531 }, fist: { x: 0.652, y: 0.539 }, kickFoot: { x: 0.700, y: 0.895 } },
  10: { belt: { x: 0.503, y: 0.535 }, fist: { x: 0.730, y: 0.650 }, kickFoot: { x: 0.710, y: 0.895 } },
  11: { belt: { x: 0.517, y: 0.557 }, fist: { x: 0.793, y: 0.197 }, kickFoot: { x: 0.560, y: 0.720 } },
  12: { belt: { x: 0.523, y: 0.582 }, fist: { x: 0.773, y: 0.507 }, kickFoot: { x: 0.520, y: 0.790 } },
  13: { belt: { x: 0.471, y: 0.569 }, fist: { x: 0.760, y: 0.440 }, kickFoot: { x: 0.845, y: 0.768 } },
  14: { belt: { x: 0.462, y: 0.565 }, fist: { x: 0.750, y: 0.435 }, kickFoot: { x: 0.858, y: 0.732 } },
  15: { belt: { x: 0.490, y: 0.705 }, fist: { x: 0.560, y: 0.900 }, kickFoot: { x: 0.816, y: 0.907 } },
  16: { belt: { x: 0.454, y: 0.562 }, fist: { x: 0.781, y: 0.397 }, kickFoot: { x: 0.730, y: 0.895 } },
};

/**
 * Converts a normalized point inside a sprite sheet frame into exact CSS percentage
 * coordinates matching BattleSprite.tsx's anchor & renderScale projection.
 */
export function resolveSpritePointToCanvasPercent(
  sheet: SpriteSheetGridConfig,
  frameIndex: number,
  point: FrameAnchorPoint,
  facing: 'left' | 'right' = 'right',
  canvasAnchorX = 0.5
): { readonly leftPct: number; readonly topPct: number } {
  const clampedFrame = Math.max(1, Math.min(sheet.columns * sheet.rows, Math.round(frameIndex)));
  const baseline = sheet.frameBaselines?.[clampedFrame] ?? sheet.baselineY;
  const rawX = canvasAnchorX + (point.x - sheet.anchorX) * sheet.renderScale;
  const rawY = sheet.targetAnchorY + (point.y - baseline / sheet.frameHeight) * sheet.renderScale;
  const leftPct = (facing === 'left' ? 1 - rawX : rawX) * 100;
  return { leftPct, topPct: rawY * 100 };
}

export const KUUGA_SKILL_SHEET_CONFIG: SpriteSheetGridConfig = {
  assetPath: '/assets/riders/kuuga/mighty/battle/skill_sheet.png',
  sheetWidth: 1024,
  sheetHeight: 1024,
  columns: 4,
  rows: 4,
  frameWidth: 256,
  frameHeight: 256,
  baselineY: 244,
  anchorX: 128.5 / 256,
  renderScale: 0.8838,
  targetAnchorY: 0.90625,
  frameBaselines: KUUGA_FRAME_BASELINES,
};

/**
 * Clamps normalized camera pan offset inside the scaled viewport margin so
 * zoomed cinematic cameras never expose blank borders / clip stage edges.
 */
export function clampCameraPanToBounds(
  zoom: number,
  panRatioX: number,
  panRatioY: number
): { readonly x: number; readonly y: number } {
  const safeZoom = Math.max(1, zoom);
  const maxFraction = (safeZoom - 1) / (2 * safeZoom);
  return {
    x: Math.max(-maxFraction, Math.min(maxFraction, panRatioX)),
    y: Math.max(-maxFraction, Math.min(maxFraction, panRatioY)),
  };
}

/**
 * Resolves a cut-in normalized progress [0..1] into explicit R2 choreographed phases.
 *
 * NORMAL (900ms exact rhythm):
 *   0–120ms   : panel_enter  (dynamic stepped graphic panel entrance)
 *   120–300ms : art_reveal   (character Full Art reveal)
 *   300–500ms : eye_focus    (cinematic helmet & eye visor focus)
 *   500–750ms : title_reveal (bold skill title reveal + golden energy sweep)
 *   750–900ms : exit         (seamless transition into battle cinematic)
 *
 * QUICK (400ms bespoke rhythm — NOT accelerated Normal):
 *   0–80ms    : panel_enter     (rapid stepped graphic entrance)
 *   80–320ms  : combined_reveal (character + skill title reveal simultaneously)
 *   320–400ms : exit            (seamless transition into combat)
 */
export function resolveCutInPhase(
  progress: number,
  mode: CinematicPlaybackMode = 'normal'
): { readonly phase: CutInPhase; readonly phaseProgress: number } {
  const p = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
  if (mode === 'quick') {
    const enterEnd = 80 / 400; // 0.20
    const revealEnd = 320 / 400; // 0.80
    if (p < enterEnd) {
      return { phase: 'panel_enter', phaseProgress: p / enterEnd };
    }
    if (p < revealEnd) {
      return { phase: 'combined_reveal', phaseProgress: (p - enterEnd) / (revealEnd - enterEnd) };
    }
    return { phase: 'exit', phaseProgress: (p - revealEnd) / (1 - revealEnd) };
  }

  const enterEnd = 120 / 900; // 0.1333
  const artEnd = 300 / 900; // 0.3333
  const eyeEnd = 500 / 900; // 0.5556
  const titleEnd = 750 / 900; // 0.8333
  if (p < enterEnd) {
    return { phase: 'panel_enter', phaseProgress: p / enterEnd };
  }
  if (p < artEnd) {
    return { phase: 'art_reveal', phaseProgress: (p - enterEnd) / (artEnd - enterEnd) };
  }
  if (p < eyeEnd) {
    return { phase: 'eye_focus', phaseProgress: (p - artEnd) / (eyeEnd - artEnd) };
  }
  if (p < titleEnd) {
    return { phase: 'title_reveal', phaseProgress: (p - eyeEnd) / (titleEnd - eyeEnd) };
  }
  return { phase: 'exit', phaseProgress: (p - titleEnd) / (1 - titleEnd) };
}

/**
 * Mathematically edge-safe cinematic camera resolver.
 * Uses centered transform-origin (50% 50%) with `translate3d(tx%, ty%, 0) scale(s)`.
 * For ANY scale s >= 1, clamping |tx|, |ty| <= (s - 1) / 2 guarantees zero blank
 * black edges at every aspect ratio, zoom, pan, and damped impact shake.
 */
export function resolveCinematicCameraTransform(
  sampled: Pick<
    SampledSkillAnimationState,
    'camera' | 'cameraShot' | 'shakeOffsetX' | 'shakeOffsetY' | 'dxRatio' | 'dyRatio'
  > & { readonly frameIndex?: number },
  options: {
    readonly facing?: 'left' | 'right';
    readonly isPassive?: boolean;
    readonly minZoom?: number;
    readonly stageWidthPx?: number;
    readonly stageHeightPx?: number;
  } = {}
): ResolvedCinematicCameraState {
  const dirSign = options.facing === 'left' ? -1 : 1;
  const isPassive = Boolean(options.isPassive);
  const stageW = Math.max(320, options.stageWidthPx ?? 960);
  const stageH = Math.max(200, options.stageHeightPx ?? 540);
  const shot = sampled.cameraShot;

  // Exact neutral battlefield restoration when wide camera settles to 1.00x with zero shake/pan
  if (
    !isPassive &&
    sampled.camera.shake === 'none' &&
    sampled.camera.zoom <= 1.0005 &&
    Math.abs(sampled.camera.panXRatio) < 1e-4 &&
    Math.abs(sampled.camera.panYRatio) < 1e-4 &&
    (options.minZoom ?? 1.03) <= 1.0005 &&
    shot.type === 'wide_recovery'
  ) {
    return {
      shotType: shot.type,
      focusTarget: shot.focusTarget,
      scale: 1,
      translateXPercent: 0,
      translateYPercent: 0,
      shakeX: 0,
      shakeY: 0,
      originXPercent: 50,
      originYPercent: 50,
      dimOpacity: sampled.camera.dimOpacity,
    };
  }

  const shakeBleedMargin =
    sampled.camera.shake === 'heavy'
      ? 14
      : sampled.camera.shake === 'light'
        ? 8
        : sampled.camera.shake === 'micro'
          ? 5
          : 2;
  const minBleedZoom = 1 + (shakeBleedMargin * 2) / Math.min(stageW, stageH);
  const scale = Math.max(options.minZoom ?? 1.03, minBleedZoom, sampled.camera.zoom);

  // Base focal bias per shot type (normalized displacement from stage center)
  let baseFocusBiasX = 0;
  let baseFocusBiasY = 0;

  if (!isPassive) {
    if (typeof shot.focusX === 'number') {
      baseFocusBiasX = (0.5 - shot.focusX) * 0.48 * dirSign;
    } else {
      switch (shot.focusTarget) {
        case 'hero':
          baseFocusBiasX = 0.08 * dirSign;
          break;
        case 'belt':
          baseFocusBiasX = 0.07 * dirSign;
          baseFocusBiasY = -0.02;
          break;
        case 'fist':
          baseFocusBiasX = (0.06 - sampled.dxRatio * 0.08) * dirSign;
          baseFocusBiasY = 0.02;
          break;
        case 'foot': {
          // Track frame-specific measured boot anchor tightly so burning boot stays centered in close-up zoom
          const fIdx = sampled.frameIndex ?? 14;
          const anchor = (KUUGA_FRAME_ANCHORS[fIdx] ?? KUUGA_FRAME_ANCHORS[14]).kickFoot;
          const baseline = KUUGA_FRAME_BASELINES[fIdx] ?? KUUGA_SKILL_SHEET_CONFIG.baselineY;
          const footLocalX = (anchor.x - KUUGA_SKILL_SHEET_CONFIG.anchorX) * KUUGA_SKILL_SHEET_CONFIG.renderScale;
          const footLocalY = (anchor.y - baseline / KUUGA_SKILL_SHEET_CONFIG.frameHeight) * KUUGA_SKILL_SHEET_CONFIG.renderScale;
          baseFocusBiasX = (0.16 - (sampled.dxRatio + footLocalX * 0.9) * 0.28) * dirSign;
          baseFocusBiasY = -(0.09 + (sampled.dyRatio + footLocalY * 0.65) * 0.28);
          break;
        }
        case 'target':
          baseFocusBiasX = -0.1 * dirSign;
          break;
        case 'stage':
        default:
          baseFocusBiasX = 0;
          break;
      }
    }
    if (typeof shot.focusY === 'number') {
      baseFocusBiasY = (0.5 - shot.focusY) * 0.4;
    }
  }

  // Combine shot framing bias with timeline pan ratio (never inverted blindly)
  const rawTx = isPassive ? 0 : baseFocusBiasX + -sampled.camera.panXRatio * 0.42 * dirSign;
  const rawTy = isPassive ? 0 : baseFocusBiasY + sampled.camera.panYRatio * 0.36;

  // Strict edge-safe bounds under translate3d(tx%, ty%, 0) scale(s) around 50% 50%
  const maxSafeFraction = Math.max(0, (scale - 1) / 2);
  // Reserve pixel bleed room for shake so even peak shake stays strictly inside the artwork
  const reserveX = Math.min(maxSafeFraction * 0.35, Math.abs(sampled.shakeOffsetX) / stageW);
  const reserveY = Math.min(maxSafeFraction * 0.35, Math.abs(sampled.shakeOffsetY) / stageH);
  const panCapX = Math.max(0, maxSafeFraction - reserveX);
  const panCapY = Math.max(0, maxSafeFraction - reserveY);

  const clampedTx = Math.max(-panCapX, Math.min(panCapX, rawTx));
  const clampedTy = Math.max(-panCapY, Math.min(panCapY, rawTy));

  // Clamp shake strictly within remaining edge bleed margin (zero black edges ever)
  const availShakePxX = Math.max(0, (maxSafeFraction - Math.abs(clampedTx)) * stageW);
  const availShakePxY = Math.max(0, (maxSafeFraction - Math.abs(clampedTy)) * stageH);
  const shakeX = Math.max(-availShakePxX, Math.min(availShakePxX, sampled.shakeOffsetX));
  const shakeY = Math.max(-availShakePxY, Math.min(availShakePxY, sampled.shakeOffsetY));

  return {
    shotType: shot.type,
    focusTarget: shot.focusTarget,
    scale,
    translateXPercent: clampedTx * 100,
    translateYPercent: clampedTy * 100,
    shakeX,
    shakeY,
    originXPercent: 50,
    originYPercent: 50,
    dimOpacity: sampled.camera.dimOpacity,
  };
}

const AUTHORITATIVE_ACTION_MS = COMBAT_TIMING_CONFIG.basicAttackDurationMs; // 600ms

/**
 * Mighty Punch — Basic (0.8s)
 * Frames: 1 → 2 → 3 → 5 → 6 → 7 → 8 → 1
 * Rapid dash, snappy punch, gold-white impact burst, visual hit-stop, enemy recoil, smooth return.
 */
const KUUGA_MIGHTY_PUNCH_SEQUENCE: SkillAnimationSequence = {
  id: 'kuuga_mighty_punch',
  riderId: 'heisei_01_kuuga',
  formId: 'form_heisei_01_kuuga_base',
  skillId: BATCH_01_SKILL_IDS.kuuga.basicAttack,
  skillSlot: 'basicAttack',
  skillName: 'Mighty Punch',
  cutsceneMode: 'inline',
  presentation: DEFAULT_SKILL_PRESENTATION_BY_SLOT.basicAttack,
  previewDurationMs: 800,
  quickDurationMs: 500,
  frameOrder: [1, 2, 3, 5, 6, 7, 8, 1],
  cutIn: null,
  impactStepIndex: 4, // Frame 6 (peak horizontal punch reach!)
  fitsAuthoritativeCombatWindow: 800 <= AUTHORITATIVE_ACTION_MS,
  timingCompatibilityNote:
    '0.80s Normal / 0.50s Quick preview. Full eased anticipation, dash, impact (55ms hit-stop, 1.00–1.05x camera zoom), and recovery run independently without altering authoritative 0.60s combat timing.',
  steps: [
    {
      frame: 1,
      startMs: 0,
      endMs: 65,
      quickDurationMs: 40,
      dxStart: 0.0,
      dxEnd: -0.05,
      dyStart: 0,
      dyEnd: 0,
      easing: 'easeOutCubic',
      phaseLabel: 'COIL',
      camZoomStart: 1.0,
      camZoomEnd: 1.01,
      camPanXStart: 0,
      camPanXEnd: -0.01,
      cameraShot: { type: 'hero_closeup', focusTarget: 'hero' },
    },
    {
      frame: 2,
      startMs: 65,
      endMs: 165,
      quickDurationMs: 65,
      dxStart: -0.05,
      dxEnd: 0.34,
      dyStart: 0,
      dyEnd: -0.02,
      arcLiftY: -0.03,
      easing: 'easeInQuad',
      phaseLabel: 'DASH',
      speedLines: 'dash',
      afterimageCount: 1,
      afterimageTint: '#FDE68A',
      camZoomStart: 1.01,
      camZoomEnd: 1.02,
      camPanXStart: -0.01,
      camPanXEnd: 0.02,
      cameraShot: { type: 'dynamic_track', focusTarget: 'hero' },
    },
    {
      frame: 3,
      startMs: 165,
      endMs: 265,
      quickDurationMs: 65,
      dxStart: 0.34,
      dxEnd: 0.68,
      dyStart: -0.02,
      dyEnd: 0,
      easing: 'easeOutCubic',
      phaseLabel: 'STRIDE',
      speedLines: 'dash',
      afterimageCount: 2,
      afterimageTint: '#FFD166',
      camZoomStart: 1.02,
      camZoomEnd: 1.03,
      camPanXStart: 0.02,
      camPanXEnd: 0.03,
      cameraShot: { type: 'dynamic_track', focusTarget: 'hero' },
    },
    {
      frame: 5,
      startMs: 265,
      endMs: 350,
      quickDurationMs: 50,
      dxStart: 0.68,
      dxEnd: 0.72,
      dyStart: 0,
      dyEnd: 0,
      easing: 'easeInQuad',
      phaseLabel: 'WINDUP',
      camZoomStart: 1.03,
      camZoomEnd: 1.04,
      camPanXStart: 0.03,
      camPanXEnd: 0.035,
      cameraShot: { type: 'limb_focus', focusTarget: 'fist', easing: 'easeInQuad' },
    },
    {
      frame: 6,
      startMs: 350,
      endMs: 495,
      quickDurationMs: 105,
      dxStart: 0.72,
      dxEnd: 0.88,
      dyStart: 0,
      dyEnd: 0,
      easing: 'easeOutExpo',
      phaseLabel: 'IMPACT',
      impact: 'punch_flash',
      hitStopMs: 55,
      cameraShake: 'micro',
      enemyRecoil: 'light',
      afterimageCount: 1,
      afterimageTint: '#FFF6CC',
      camZoomStart: 1.04,
      camZoomEnd: 1.05,
      camPanXStart: 0.035,
      camPanXEnd: 0.045,
      cameraShot: { type: 'impact_zoom', focusTarget: 'target', easing: 'easeOutExpo' },
    },
    {
      frame: 7,
      startMs: 495,
      endMs: 585,
      quickDurationMs: 55,
      dxStart: 0.88,
      dxEnd: 0.90,
      dyStart: 0,
      dyEnd: 0,
      easing: 'easeOutCubic',
      phaseLabel: 'FOLLOW',
      camZoomStart: 1.05,
      camZoomEnd: 1.03,
      camPanXStart: 0.045,
      camPanXEnd: 0.025,
      cameraShot: { type: 'wide_recovery', focusTarget: 'stage' },
    },
    {
      frame: 8,
      startMs: 585,
      endMs: 705,
      quickDurationMs: 70,
      dxStart: 0.90,
      dxEnd: 0.24,
      dyStart: 0,
      dyEnd: 0,
      arcLiftY: -0.04,
      easing: 'easeInOutQuart',
      phaseLabel: 'RETURN',
      afterimageCount: 1,
      afterimageTint: '#E5E7EB',
      camZoomStart: 1.03,
      camZoomEnd: 1.01,
      camPanXStart: 0.025,
      camPanXEnd: 0.01,
      cameraShot: { type: 'wide_recovery', focusTarget: 'stage' },
    },
    {
      frame: 1,
      startMs: 705,
      endMs: 800,
      quickDurationMs: 50,
      dxStart: 0.24,
      dxEnd: 0.0,
      dyStart: 0,
      dyEnd: 0,
      easing: 'easeOutCubic',
      phaseLabel: 'READY',
      camZoomStart: 1.01,
      camZoomEnd: 1.0,
      camPanXStart: 0.01,
      camPanXEnd: 0,
      cameraShot: { type: 'wide_recovery', focusTarget: 'stage' },
    },
  ],
};

/**
 * Mighty Assault — Active (1.50s Normal / 0.90s Quick)
 * Frames: 9 → 2 → 3 → 5 → 6 → 7 → 4 → 8 → 1
 *   0–250ms   : Golden energy gathers around attacking fist + compact skill title (F09)
 *   250–550ms : Dynamic dash with smooth camera tracking (F02 → F03 → F05)
 *   550–850ms : Synchronized blazing punch impact + 85ms hit-stop (F06, <= 1.18x zoom)
 * Mighty Assault — R8 Delayed Energy Charge & Impact Frame Sequence
 * Normal: 2400ms | Quick: 1200ms (independent crafted Quick profile)
 *      0– 680ms (Q:   0– 300ms): Clean run toward target (no fire, aura, speed lines, or rings)
 *    680–1330ms (Q: 300– 620ms): Stop in front of target; gather embers → ignite golden fist flame
 *   1330–1520ms (Q: 620– 800ms): Punch impact + contact impact frame + 85ms hit-stop + light shake
 *   1520–1850ms (Q: 800– 980ms): Release golden embers from contact point
 *   1850–2400ms (Q: 980–1200ms): Restore character position and camera (1.00x)
 */
const KUUGA_MIGHTY_ASSAULT_SEQUENCE: SkillAnimationSequence = {
  id: 'kuuga_mighty_assault',
  riderId: 'heisei_01_kuuga',
  formId: 'form_heisei_01_kuuga_base',
  skillId: BATCH_01_SKILL_IDS.kuuga.activeSkill,
  skillSlot: 'activeSkill',
  skillName: 'Mighty Assault',
  cutsceneMode: 'mini',
  presentation: {
    tier: 'compact_title',
    showBanner: true,
    bannerDurationMs: 780,
    bannerStyle: 'compact_title',
    accentColor: '#A81C20',
    secondaryColor: '#D4B477',
  },
  previewDurationMs: 2400,
  quickDurationMs: 1200,
  frameOrder: [2, 3, 4, 5, 5, 6, 7, 8, 1],
  cutIn: null,
  impactStepIndex: 5, // Frame 6 (1330–1520ms peak punch contact)
  fitsAuthoritativeCombatWindow: 2400 <= AUTHORITATIVE_ACTION_MS,
  timingCompatibilityNote:
    '2.40s Normal / 1.20s Quick R8 sequence (0–680 clean run, 680–1330 delayed fist charge, 1330–1520 impact + 32ms impact frame + 85ms hit-stop, 1520–1850 embers, 1850–2400 restore to 1.00x) without altering authoritative 0.60s combat timing.',
  steps: [
    // 0–680ms (Q: 0–300ms): Clean run toward target — ZERO fire, aura, speedLines, or ground rings
    {
      frame: 2,
      startMs: 0,
      endMs: 220,
      quickDurationMs: 95,
      dxStart: 0.0,
      dxEnd: 0.24,
      dyStart: 0,
      dyEnd: 0,
      easing: 'linear',
      phaseLabel: 'RUN',
      embers: 'none',
      camZoomStart: 1.0,
      camZoomEnd: 1.0,
      camPanXStart: 0,
      camPanXEnd: 0.015,
      dimStart: 0,
      dimEnd: 0.04,
      cameraShot: { type: 'dynamic_track', focusTarget: 'hero' },
    },
    {
      frame: 3,
      startMs: 220,
      endMs: 450,
      quickDurationMs: 105,
      dxStart: 0.24,
      dxEnd: 0.50,
      dyStart: 0,
      dyEnd: 0,
      easing: 'linear',
      phaseLabel: 'RUN',
      embers: 'none',
      camZoomStart: 1.0,
      camZoomEnd: 1.0,
      camPanXStart: 0.015,
      camPanXEnd: 0.035,
      dimStart: 0.04,
      dimEnd: 0.08,
      cameraShot: { type: 'dynamic_track', focusTarget: 'hero' },
    },
    {
      frame: 4,
      startMs: 450,
      endMs: 680,
      quickDurationMs: 100,
      dxStart: 0.50,
      dxEnd: 0.72,
      dyStart: 0,
      dyEnd: 0,
      easing: 'easeOutCubic',
      phaseLabel: 'APPROACH',
      embers: 'none',
      camZoomStart: 1.0,
      camZoomEnd: 1.02,
      camPanXStart: 0.035,
      camPanXEnd: 0.055,
      dimStart: 0.08,
      dimEnd: 0.14,
      cameraShot: { type: 'dynamic_track', focusTarget: 'hero' },
    },
    // 680–1330ms (Q: 300–620ms): Stop in front of target, gather golden embers → form organic fist flame
    {
      frame: 5,
      startMs: 680,
      endMs: 1030,
      quickDurationMs: 170,
      dxStart: 0.72,
      dxEnd: 0.72,
      dyStart: 0,
      dyEnd: 0,
      easing: 'easeOutCubic',
      phaseLabel: 'GATHER',
      fistFlame: true,
      fistChargeMode: 'gather',
      embers: 'none',
      camZoomStart: 1.02,
      camZoomEnd: 1.08,
      camPanXStart: 0.055,
      camPanXEnd: 0.08,
      dimStart: 0.14,
      dimEnd: 0.24,
      cameraShot: { type: 'limb_focus', focusTarget: 'fist', easing: 'easeOutCubic' },
    },
    {
      frame: 5,
      startMs: 1030,
      endMs: 1330,
      quickDurationMs: 150,
      dxStart: 0.72,
      dxEnd: 0.72,
      dyStart: 0,
      dyEnd: 0,
      easing: 'easeInQuad',
      phaseLabel: 'IGNITE FIST',
      fistFlame: true,
      fistChargeMode: 'ignite',
      embers: 'none',
      camZoomStart: 1.08,
      camZoomEnd: 1.13,
      camPanXStart: 0.08,
      camPanXEnd: 0.095,
      dimStart: 0.24,
      dimEnd: 0.30,
      cameraShot: { type: 'limb_focus', focusTarget: 'fist', easing: 'easeInQuad' },
    },
    // 1330–1520ms (Q: 620–800ms): Synchronized punch + contact impact frame + 85ms hit-stop + controlled shake
    {
      frame: 6,
      startMs: 1330,
      endMs: 1520,
      quickDurationMs: 180,
      dxStart: 0.72,
      dxEnd: 0.89,
      dyStart: 0,
      dyEnd: 0,
      easing: 'easeOutExpo',
      phaseLabel: 'BLAZE IMPACT',
      impact: 'fiery_punch',
      hitStopMs: 85,
      impactFlash: true,
      embers: 'none',
      cameraShake: 'light',
      enemyRecoil: 'medium',
      camZoomStart: 1.13,
      camZoomEnd: 1.16,
      camPanXStart: 0.095,
      camPanXEnd: 0.11,
      dimStart: 0.30,
      dimEnd: 0.32,
      cameraShot: { type: 'impact_zoom', focusTarget: 'target', easing: 'easeOutExpo' },
    },
    // 1520–1850ms (Q: 800–980ms): Release golden embers from contact point
    {
      frame: 7,
      startMs: 1520,
      endMs: 1850,
      quickDurationMs: 180,
      dxStart: 0.89,
      dxEnd: 0.84,
      dyStart: 0,
      dyEnd: 0,
      easing: 'easeOutCubic',
      phaseLabel: 'EMBERS',
      embers: 'fade',
      camZoomStart: 1.16,
      camZoomEnd: 1.07,
      camPanXStart: 0.11,
      camPanXEnd: 0.06,
      dimStart: 0.32,
      dimEnd: 0.16,
      cameraShot: { type: 'wide_recovery', focusTarget: 'stage' },
    },
    // 1850–2400ms (Q: 980–1200ms): Restore character position and camera (1.00x)
    {
      frame: 8,
      startMs: 1850,
      endMs: 2160,
      quickDurationMs: 120,
      dxStart: 0.84,
      dxEnd: 0.24,
      dyStart: 0,
      dyEnd: 0,
      arcLiftY: -0.04,
      easing: 'easeInOutQuart',
      phaseLabel: 'RETURN',
      embers: 'none',
      camZoomStart: 1.07,
      camZoomEnd: 1.02,
      camPanXStart: 0.06,
      camPanXEnd: 0.015,
      dimStart: 0.16,
      dimEnd: 0.05,
      cameraShot: { type: 'wide_recovery', focusTarget: 'stage' },
    },
    {
      frame: 1,
      startMs: 2160,
      endMs: 2400,
      quickDurationMs: 100,
      dxStart: 0.24,
      dxEnd: 0.0,
      dyStart: 0,
      dyEnd: 0,
      easing: 'easeOutCubic',
      phaseLabel: 'READY',
      embers: 'none',
      camZoomStart: 1.02,
      camZoomEnd: 1.0,
      camPanXStart: 0.015,
      camPanXEnd: 0,
      dimStart: 0.05,
      dimEnd: 0,
      cameraShot: { type: 'wide_recovery', focusTarget: 'stage' },
    },
  ],
};

/**
 * Mighty Kick — 8-Shot Ultimate Multi-Shot Cinematic
 * Normal: 4800ms | Quick: 2200ms (independent crafted Quick profile)
 *   SHOT 01 |    0– 900ms (Q:   0– 400ms): Full-body Kuuga Full Art Cut-in (eye-focus visor beat)
 *   SHOT 02 |  900–1620ms (Q: 400– 690ms): Clean run + stationary procedural footstep fire
 *   SHOT 03 | 1620–2020ms (Q: 690– 870ms): Rising jump (F11 → F12 tucked apex, zero body flames)
 *   SHOT 04 | 2020–2660ms (Q: 870–1220ms): Pre-dive full-screen Kick Splash Cut (attached pixel art)
 *   SHOT 05 | 2660–3220ms (Q:1220–1500ms): Diving burning-boot focus zoom (1.24→1.62x, F13 → F14)
 *   SHOT 06 | 3220–3520ms (Q:1500–1680ms): Contact & pass-through + 110ms hit-stop (constant 1.62x)
 *   SHOT 07 | 3520–3960ms (Q:1680–1870ms): Landing pose + smooth zoom-out (1.62→1.04x)
 *   SHOT 08 | 3960–4800ms (Q:1870–2200ms): Delayed organic pixel explosion & exact 1.00x restore
 */
const KUUGA_MIGHTY_KICK_SEQUENCE: SkillAnimationSequence = {
  id: 'kuuga_mighty_kick',
  riderId: 'heisei_01_kuuga',
  formId: 'form_heisei_01_kuuga_base',
  skillId: BATCH_01_SKILL_IDS.kuuga.ultimateSkill,
  skillSlot: 'ultimateSkill',
  skillName: 'Mighty Kick',
  cutsceneMode: 'fullscreen',
  presentation: {
    tier: 'signature_cutin',
    showBanner: true,
    bannerDurationMs: 900,
    bannerStyle: 'cutin',
    accentColor: '#A81C20',
    secondaryColor: '#D4B477',
  },
  previewDurationMs: 4800,
  quickDurationMs: 2200,
  frameOrder: [2, 3, 4, 11, 12, 12, 13, 14, 14, 15, 15, 16],
  footstepFireEvents: [
    { id: 'step_1', spawnMs: 960, durationMs: 560, dxRatio: 0.04, seed: 311 },
    { id: 'step_2', spawnMs: 1140, durationMs: 560, dxRatio: 0.18, seed: 419 },
    { id: 'step_3', spawnMs: 1320, durationMs: 560, dxRatio: 0.32, seed: 523 },
    { id: 'step_4', spawnMs: 1500, durationMs: 560, dxRatio: 0.45, seed: 641 },
  ],
  cutIn: {
    startMs: 0,
    shotId: 'SHOT 01',
    durationMs: 900,
    quickDurationMs: 400,
    // Uses Kuuga's full-body Full Art (rider.assets.fullArt) with eye-focus visor animation
    skillName: 'MIGHTY KICK',
    subtitle: 'KUUGA MIGHTY FORM',
    accentColor: '#A81C20',
    secondaryColor: '#D4B477',
    palette: {
      crimson: '#A81C20',
      deepCrimson: '#4E0E13',
      antiqueGold: '#D4B477',
      ivory: '#F5EFE0',
      charcoal: '#12151C',
    },
    eyeFocus: {
      centerX: 0.36,
      centerY: 0.19,
      zoom: 2.35,
      framingBiasX: 4,
    },
  },
  impactStepIndex: 8, // SHOT 06 contact & pass-through step (Frame 14 at 3220–3520ms)
  fitsAuthoritativeCombatWindow: 4800 <= AUTHORITATIVE_ACTION_MS,
  timingCompatibilityNote:
    '4.80s Normal / 2.20s Quick 8-shot Ultimate cinematic (full-body Full Art cut-in, footstep fire run, jump, full-screen pre-dive kick splash art, burning-boot dive zoom 1.24–1.62x, 110ms hit-stop, zoom-out landing, delayed explosion, full 1.00x restore; zero impact frames) without altering authoritative 0.60s combat timing.',
  steps: [
    // SHOT 02 (900–1620ms | Q: 400–690ms): Clean run — stationary procedural footstep fire only
    {
      frame: 2,
      shotId: 'SHOT 02',
      startMs: 900,
      endMs: 1140,
      quickDurationMs: 95,
      dxStart: 0.0,
      dxEnd: 0.18,
      dyStart: 0,
      dyEnd: 0,
      easing: 'linear',
      phaseLabel: 'RUN',
      footstepFire: true,
      embers: 'none',
      camZoomStart: 1.0,
      camZoomEnd: 1.02,
      camPanXStart: 0,
      camPanXEnd: 0.015,
      dimStart: 0.12,
      dimEnd: 0.14,
      cameraShot: { type: 'dynamic_track', focusTarget: 'hero', easing: 'linear' },
    },
    {
      frame: 3,
      shotId: 'SHOT 02',
      startMs: 1140,
      endMs: 1380,
      quickDurationMs: 95,
      dxStart: 0.18,
      dxEnd: 0.36,
      dyStart: 0,
      dyEnd: 0,
      easing: 'linear',
      phaseLabel: 'RUN',
      footstepFire: true,
      embers: 'none',
      camZoomStart: 1.02,
      camZoomEnd: 1.04,
      camPanXStart: 0.015,
      camPanXEnd: 0.03,
      dimStart: 0.14,
      dimEnd: 0.18,
      cameraShot: { type: 'dynamic_track', focusTarget: 'hero', easing: 'linear' },
    },
    {
      frame: 4,
      shotId: 'SHOT 02',
      startMs: 1380,
      endMs: 1620,
      quickDurationMs: 100,
      dxStart: 0.36,
      dxEnd: 0.54,
      dyStart: 0,
      dyEnd: 0,
      easing: 'linear',
      phaseLabel: 'SPRINT',
      footstepFire: true,
      embers: 'none',
      camZoomStart: 1.04,
      camZoomEnd: 1.06,
      camPanXStart: 0.03,
      camPanXEnd: 0.04,
      dimStart: 0.18,
      dimEnd: 0.22,
      cameraShot: { type: 'dynamic_track', focusTarget: 'hero', easing: 'linear' },
    },
    // SHOT 03 (1620–2020ms | Q: 690–870ms): Rising jump (F11 takeoff -> F12 tucked apex, zero flame!)
    {
      frame: 11,
      shotId: 'SHOT 03',
      startMs: 1620,
      endMs: 1830,
      quickDurationMs: 110,
      dxStart: 0.54,
      dxEnd: 0.40,
      dyStart: 0,
      dyEnd: -0.36,
      arcLiftY: -0.05,
      easing: 'easeOutCubic',
      phaseLabel: 'JUMP',
      embers: 'none',
      camZoomStart: 1.06,
      camZoomEnd: 1.16,
      camPanXStart: 0.04,
      camPanXEnd: 0.02,
      dimStart: 0.22,
      dimEnd: 0.32,
      cameraShot: { type: 'dynamic_track', focusTarget: 'hero', easing: 'easeOutCubic' },
    },
    {
      frame: 12,
      shotId: 'SHOT 03',
      startMs: 1830,
      endMs: 2020,
      quickDurationMs: 70,
      dxStart: 0.40,
      dxEnd: 0.30,
      dyStart: -0.36,
      dyEnd: -0.60,
      easing: 'easeOutCubic',
      phaseLabel: 'APEX',
      embers: 'none',
      camZoomStart: 1.16,
      camZoomEnd: 1.26,
      camPanXStart: 0.02,
      camPanXEnd: 0.01,
      dimStart: 0.32,
      dimEnd: 0.44,
      cameraShot: { type: 'dynamic_track', focusTarget: 'hero', easing: 'easeOutCubic' },
    },
    // SHOT 04 (2020–2660ms | Q: 870–1220ms): Full-screen pre-dive Kick Splash Cut (attached pixel art!)
    {
      frame: 12,
      shotId: 'SHOT 04',
      startMs: 2020,
      endMs: 2660,
      quickDurationMs: 350,
      dxStart: 0.30,
      dxEnd: 0.30,
      dyStart: -0.60,
      dyEnd: -0.56,
      easing: 'easeOutCubic',
      phaseLabel: 'KICK SPLASH',
      splashAsset: '/assets/aistudio/6C50912B-D740-4362-BF58-F82DFA35A00D_2091073a.jpeg',
      embers: 'none',
      camZoomStart: 1.26,
      camZoomEnd: 1.24,
      camPanXStart: 0.01,
      camPanXEnd: 0.02,
      dimStart: 0.44,
      dimEnd: 0.46,
      cameraShot: { type: 'hero_closeup', focusTarget: 'hero', easing: 'easeOutCubic' },
    },
    // SHOT 05 (2660–3220ms | Q: 1220–1500ms): Dynamic burning-boot focus zoom 1.24→1.62x (F13 -> F14)
    {
      frame: 13,
      shotId: 'SHOT 05',
      startMs: 2660,
      endMs: 2920,
      quickDurationMs: 130,
      dxStart: 0.30,
      dxEnd: 0.62,
      dyStart: -0.56,
      dyEnd: -0.28,
      easing: 'easeInQuad',
      phaseLabel: 'FOOT FOCUS',
      kickLegTrail: true,
      embers: 'low',
      camZoomStart: 1.24,
      camZoomEnd: 1.44,
      camPanXStart: 0.02,
      camPanXEnd: 0.07,
      dimStart: 0.46,
      dimEnd: 0.50,
      cameraShot: { type: 'limb_focus', focusTarget: 'foot', easing: 'easeInQuad' },
    },
    {
      frame: 14,
      shotId: 'SHOT 05',
      startMs: 2920,
      endMs: 3220,
      quickDurationMs: 150,
      dxStart: 0.62,
      dxEnd: 0.86,
      dyStart: -0.28,
      dyEnd: -0.05,
      easing: 'easeInQuad',
      phaseLabel: 'MIGHTY DIVE',
      kickLegTrail: true,
      embers: 'low',
      camZoomStart: 1.44,
      camZoomEnd: 1.62,
      camPanXStart: 0.07,
      camPanXEnd: 0.12,
      dimStart: 0.50,
      dimEnd: 0.54,
      cameraShot: { type: 'limb_focus', focusTarget: 'foot', easing: 'easeInQuad' },
    },
    // SHOT 06 (3220–3520ms | Q: 1500–1680ms): Contact & pass-through + 110ms hit-stop (constant 1.62x, NO impact frame)
    {
      frame: 14,
      shotId: 'SHOT 06',
      startMs: 3220,
      endMs: 3520,
      quickDurationMs: 180,
      dxStart: 0.86,
      dxEnd: 1.06,
      dyStart: -0.05,
      dyEnd: 0,
      easing: 'easeOutCubic',
      phaseLabel: 'IMPACT PASS',
      impact: 'punch_flash',
      hitStopMs: 110,
      impactFlash: true,
      kickLegTrail: true,
      embers: 'low',
      cameraShake: 'light',
      enemyRecoil: 'medium',
      camZoomStart: 1.62,
      camZoomEnd: 1.62,
      camPanXStart: 0.12,
      camPanXEnd: 0.12,
      dimStart: 0.54,
      dimEnd: 0.40,
      cameraShot: { type: 'impact_zoom', focusTarget: 'foot', easing: 'easeOutExpo' },
    },
    // SHOT 07 (3520–3960ms | Q: 1680–1870ms): Landing pose + smooth zoom-out 1.62→1.04x
    {
      frame: 15,
      shotId: 'SHOT 07',
      startMs: 3520,
      endMs: 3960,
      quickDurationMs: 190,
      dxStart: 1.06,
      dxEnd: 0.14,
      dyStart: 0,
      dyEnd: 0,
      arcLiftY: -0.06,
      easing: 'easeOutCubic',
      phaseLabel: 'HEROIC LAND',
      embers: 'none',
      camZoomStart: 1.62,
      camZoomEnd: 1.04,
      camPanXStart: 0.12,
      camPanXEnd: 0.0,
      dimStart: 0.40,
      dimEnd: 0.22,
      cameraShot: { type: 'wide_recovery', focusTarget: 'stage', easing: 'easeOutCubic' },
    },
    // SHOT 08 (3960–4800ms | Q: 1870–2200ms): Delayed organic pixel explosion (NO impact frame) & exact 1.00x restore
    {
      frame: 15,
      shotId: 'SHOT 08',
      startMs: 3960,
      endMs: 4460,
      quickDurationMs: 220,
      dxStart: 0.14,
      dxEnd: 0.04,
      dyStart: 0,
      dyEnd: 0,
      easing: 'easeOutCubic',
      phaseLabel: 'DELAYED BLAST',
      delayedExplosion: true,
      impactFlash: true,
      embers: 'fade',
      cameraShake: 'light',
      enemyRecoil: 'heavy',
      camZoomStart: 1.04,
      camZoomEnd: 1.02,
      camPanXStart: 0,
      camPanXEnd: 0,
      dimStart: 0.22,
      dimEnd: 0.10,
      cameraShot: { type: 'wide', focusTarget: 'stage', easing: 'easeOutCubic' },
    },
    {
      frame: 16,
      shotId: 'SHOT 08',
      startMs: 4460,
      endMs: 4800,
      quickDurationMs: 110,
      dxStart: 0.04,
      dxEnd: 0.0,
      dyStart: 0,
      dyEnd: 0,
      easing: 'easeOutCubic',
      phaseLabel: 'RESTORE',
      embers: 'none',
      camZoomStart: 1.02,
      camZoomEnd: 1.0,
      camPanXStart: 0,
      camPanXEnd: 0,
      dimStart: 0.10,
      dimEnd: 0,
      cameraShot: { type: 'wide_recovery', focusTarget: 'stage', easing: 'easeOutCubic' },
    },
  ],
};

/**
 * Ancient Warrior — Passive golden aura + animated Stack indicator
 */
const KUUGA_ANCIENT_WARRIOR_PASSIVE: PassiveAuraAnimationConfig = {
  id: 'kuuga_ancient_warrior',
  riderId: 'heisei_01_kuuga',
  formId: 'form_heisei_01_kuuga_base',
  skillId: BATCH_01_SKILL_IDS.kuuga.passiveSkill,
  skillName: 'Ancient Warrior',
  previewDurationMs: 1200,
  maxStacks: 5,
  auraColor: '#FFC857',
  secondaryColor: '#F59E0B',
  stackBonusLabel: 'ATK +5%',
};

/**
 * Ancient Warrior — Isolated Passive Preview Sequence (1.8s)
 * Demonstrates golden energy absorption into the Arcle belt and escalating
 * Stack activation inside the read-only Skill Preview overlay.
 */
export const KUUGA_ANCIENT_WARRIOR_PREVIEW_SEQUENCE: SkillAnimationSequence = {
  id: 'kuuga_ancient_warrior_preview',
  riderId: 'heisei_01_kuuga',
  formId: 'form_heisei_01_kuuga_base',
  skillId: BATCH_01_SKILL_IDS.kuuga.passiveSkill,
  skillSlot: 'passiveSkill',
  skillName: 'Ancient Warrior',
  cutsceneMode: 'fullscreen',
  presentation: {
    tier: 'passive_notice',
    showBanner: true,
    bannerDurationMs: 1100,
    bannerStyle: 'passive_notice',
    accentColor: '#D4B477',
    secondaryColor: '#F5EFE0',
  },
  previewDurationMs: 1800,
  quickDurationMs: 800,
  frameOrder: [1, 9, 10, 9, 1],
  cutIn: null,
  impactStepIndex: 2,
  fitsAuthoritativeCombatWindow: false,
  timingCompatibilityNote:
    'Isolated read-only passive demonstration (1.80s Normal / 0.80s Quick) showcasing golden energy absorption and Stack activation (1–5). Does not modify combat state or trigger damage.',
  isPassivePreview: true,
  passiveMaxStacks: 5,
  passiveStackBonusLabel: 'ATK +5%',
  steps: [
    // 0.0–0.45s (Quick: 0.18s): Calm stance as golden light gathers at feet
    {
      frame: 1,
      startMs: 0,
      endMs: 450,
      quickDurationMs: 180,
      dxStart: 0,
      dxEnd: 0,
      dyStart: 0,
      dyEnd: 0,
      easing: 'easeOutCubic',
      phaseLabel: 'GATHER',
      aura: 'ancient_warrior_gold',
      groundRing: 'charge',
      embers: 'low',
      camZoomStart: 1.02,
      camZoomEnd: 1.08,
      dimStart: 0.14,
      dimEnd: 0.38,
      cameraShot: { type: 'wide', focusTarget: 'hero' },
    },
    // 0.45–0.92s (Quick: 0.22s): Focus stance — belt ignites, Stack 1 absorbs
    {
      frame: 9,
      startMs: 450,
      endMs: 920,
      quickDurationMs: 220,
      dxStart: 0,
      dxEnd: 0,
      dyStart: 0,
      dyEnd: 0,
      easing: 'easeOutCubic',
      phaseLabel: 'ABSORB',
      aura: 'ancient_warrior_gold',
      beltGlow: true,
      groundRing: 'charge',
      embers: 'high',
      camZoomStart: 1.08,
      camZoomEnd: 1.18,
      dimStart: 0.38,
      dimEnd: 0.5,
      cameraShot: { type: 'hero_closeup', focusTarget: 'belt' },
    },
    // 0.92–1.35s (Quick: 0.20s): Low crouch power surge — Stack burst & shockwave
    {
      frame: 10,
      startMs: 920,
      endMs: 1350,
      quickDurationMs: 200,
      dxStart: 0,
      dxEnd: 0,
      dyStart: 0,
      dyEnd: 0.015,
      easing: 'easeOutExpo',
      phaseLabel: 'AWAKEN',
      aura: 'red_gold_charge',
      beltGlow: true,
      groundRing: 'blast',
      landingDust: true,
      embers: 'high',
      cameraShake: 'micro',
      impactFlash: true,
      camZoomStart: 1.18,
      camZoomEnd: 1.14,
      dimStart: 0.5,
      dimEnd: 0.42,
      cameraShot: { type: 'impact_zoom', focusTarget: 'hero' },
    },
    // 1.35–1.60s (Quick: 0.12s): Rise heroically with sustained golden aura
    {
      frame: 9,
      startMs: 1350,
      endMs: 1600,
      quickDurationMs: 120,
      dxStart: 0,
      dxEnd: 0,
      dyStart: 0.015,
      dyEnd: 0,
      easing: 'easeOutCubic',
      phaseLabel: 'STACK READY',
      aura: 'ancient_warrior_gold',
      beltGlow: true,
      embers: 'fade',
      camZoomStart: 1.14,
      camZoomEnd: 1.06,
      dimStart: 0.42,
      dimEnd: 0.24,
      cameraShot: { type: 'wide_recovery', focusTarget: 'stage' },
    },
    // 1.60–1.80s (Quick: 0.08s): Return to poised ready stance
    {
      frame: 1,
      startMs: 1600,
      endMs: 1800,
      quickDurationMs: 80,
      dxStart: 0,
      dxEnd: 0,
      dyStart: 0,
      dyEnd: 0,
      easing: 'easeOutCubic',
      phaseLabel: 'READY',
      aura: 'ancient_warrior_gold',
      embers: 'fade',
      camZoomStart: 1.06,
      camZoomEnd: 1.03,
      dimStart: 0.24,
      dimEnd: 0.08,
      cameraShot: { type: 'wide_recovery', focusTarget: 'stage' },
    },
  ],
};

export const KUUGA_SKILL_ANIMATION_CONFIG: RiderSkillAnimationConfig = {
  riderId: 'heisei_01_kuuga',
  formId: 'form_heisei_01_kuuga_base',
  displayName: 'Kuuga Mighty Form',
  sheet: KUUGA_SKILL_SHEET_CONFIG,
  sequences: {
    basicAttack: KUUGA_MIGHTY_PUNCH_SEQUENCE,
    activeSkill: KUUGA_MIGHTY_ASSAULT_SEQUENCE,
    ultimateSkill: KUUGA_MIGHTY_KICK_SEQUENCE,
  },
  passive: KUUGA_ANCIENT_WARRIOR_PASSIVE,
};

export interface RiderVfxPaletteConfig {
  readonly hotCore: string;
  readonly brightEnergy: string;
  readonly goldenFlame: string;
  readonly outerFlame: string;
  readonly darkEdge: string;
}

/**
 * Universal data-driven Rider Animation Template (R7).
 * Standardizes character sprite sheets, per-frame anchors, cut-in themes,
 * procedural VFX palettes, camera sequences, and independent Normal/Quick
 * timing profiles so future Riders plug into the shared framework with zero
 * engine duplication. No additional Riders are implemented in R7.
 */
export interface RiderAnimationTemplate {
  readonly riderId: string;
  readonly formId: string;
  readonly displayName: string;
  readonly sheet: SpriteSheetGridConfig;
  readonly frameAnchors: Readonly<
    Record<
      number,
      {
        readonly belt: { readonly x: number; readonly y: number };
        readonly fist: { readonly x: number; readonly y: number };
        readonly kickFoot: { readonly x: number; readonly y: number };
      }
    >
  >;
  readonly cutInTheme: CutInPaletteConfig;
  readonly vfxPalette: RiderVfxPaletteConfig;
  readonly timingProfiles: {
    readonly basicAttack: { readonly normalMs: number; readonly quickMs: number };
    readonly activeSkill: { readonly normalMs: number; readonly quickMs: number };
    readonly ultimateSkill: { readonly normalMs: number; readonly quickMs: number };
    readonly passive: { readonly normalMs: number; readonly quickMs: number };
  };
  readonly sequences: RiderSkillAnimationConfig['sequences'];
  readonly passive: PassiveAuraAnimationConfig;
}

/** Builds a validated runtime profile bundle from a universal Rider template. */
export function createRiderAnimationProfileFromTemplate(template: RiderAnimationTemplate): {
  readonly config: RiderSkillAnimationConfig;
  readonly cutInTheme: CutInPaletteConfig;
  readonly vfxPalette: RiderVfxPaletteConfig;
  readonly frameAnchors: RiderAnimationTemplate['frameAnchors'];
} {
  return {
    config: {
      riderId: template.riderId,
      formId: template.formId,
      displayName: template.displayName,
      sheet: template.sheet,
      sequences: template.sequences,
      passive: template.passive,
    },
    cutInTheme: template.cutInTheme,
    vfxPalette: template.vfxPalette,
    frameAnchors: template.frameAnchors,
  };
}

/** Reference universal template derived directly from Kuuga Mighty Form's approved R1–R6 data. */
export const KUUGA_RIDER_ANIMATION_TEMPLATE: RiderAnimationTemplate = {
  riderId: KUUGA_SKILL_ANIMATION_CONFIG.riderId,
  formId: KUUGA_SKILL_ANIMATION_CONFIG.formId,
  displayName: KUUGA_SKILL_ANIMATION_CONFIG.displayName,
  sheet: KUUGA_SKILL_ANIMATION_CONFIG.sheet,
  frameAnchors: KUUGA_FRAME_ANCHORS,
  cutInTheme: DEFAULT_SIGNATURE_CUTIN_PALETTE,
  vfxPalette: R5_GOLDEN_FIRE_PALETTE,
  timingProfiles: {
    basicAttack: { normalMs: 800, quickMs: 500 },
    activeSkill: { normalMs: 2400, quickMs: 1200 },
    ultimateSkill: { normalMs: 4800, quickMs: 2200 },
    passive: { normalMs: 1800, quickMs: 800 },
  },
  sequences: KUUGA_SKILL_ANIMATION_CONFIG.sequences,
  passive: KUUGA_SKILL_ANIMATION_CONFIG.passive,
};

export const SKILL_ANIMATION_PROTOTYPE_REGISTRY: Readonly<Record<string, RiderSkillAnimationConfig>> = {
  heisei_01_kuuga: KUUGA_SKILL_ANIMATION_CONFIG,
};

export function getRiderSkillAnimationConfig(riderId: string | null | undefined): RiderSkillAnimationConfig | null {
  if (!riderId) return null;
  return SKILL_ANIMATION_PROTOTYPE_REGISTRY[riderId] ?? null;
}

export function getSkillAnimationSequenceBySkillId(
  riderId: string | null | undefined,
  skillId: string | null | undefined
): SkillAnimationSequence | null {
  const cfg = getRiderSkillAnimationConfig(riderId);
  if (!cfg || !skillId) return null;
  if (cfg.sequences.basicAttack.skillId === skillId) return cfg.sequences.basicAttack;
  if (cfg.sequences.activeSkill.skillId === skillId) return cfg.sequences.activeSkill;
  if (cfg.sequences.ultimateSkill.skillId === skillId) return cfg.sequences.ultimateSkill;
  return null;
}

/**
 * Returns the full read-only preview sequence for ANY of the 4 skill slots
 * (including Ancient Warrior passive preview). Strictly Kuuga-only.
 */
export function getSkillPreviewSequenceForSlot(
  riderId: string | null | undefined,
  slotKey: SkillSlotKey
): SkillAnimationSequence | null {
  const cfg = getRiderSkillAnimationConfig(riderId);
  if (!cfg) return null;
  switch (slotKey) {
    case 'basicAttack':
      return cfg.sequences.basicAttack;
    case 'activeSkill':
      return cfg.sequences.activeSkill;
    case 'ultimateSkill':
      return cfg.sequences.ultimateSkill;
    case 'passiveSkill':
      return riderId === 'heisei_01_kuuga' ? KUUGA_ANCIENT_WARRIOR_PREVIEW_SEQUENCE : null;
    default:
      return null;
  }
}

export function buildSpriteSheetFrameOverride(
  sheet: SpriteSheetGridConfig,
  frameIndex: number
): SpriteSheetFrameOverride {
  const maxFrames = sheet.columns * sheet.rows;
  const clamped = Math.max(1, Math.min(maxFrames, Math.round(frameIndex)));
  return {
    assetPath: sheet.assetPath,
    frameIndex: clamped,
    columns: sheet.columns,
    rows: sheet.rows,
    frameWidth: sheet.frameWidth,
    frameHeight: sheet.frameHeight,
    baselineY: sheet.frameBaselines?.[clamped] ?? sheet.baselineY,
    anchorX: sheet.frameAnchorsX?.[clamped] ?? sheet.anchorX,
    renderScale: sheet.renderScale,
    targetAnchorY: sheet.targetAnchorY,
  };
}

// =============================================================================
// SAMPLERS (PREVIEW TIMELINE & AUTHORITATIVE BATTLE PHASE SYNC)
// =============================================================================

function sampleStepPosition(step: SkillAnimationStep, rawT: number): { dx: number; dy: number } {
  const eased = applyEasing(step.easing ?? 'easeOutCubic', rawT);
  const dx = step.dxStart + (step.dxEnd - step.dxStart) * eased;
  const baseDy = step.dyStart + (step.dyEnd - step.dyStart) * eased;
  const arc = step.arcLiftY ? Math.sin(Math.PI * Math.max(0, Math.min(1, rawT))) * step.arcLiftY : 0;
  return { dx, dy: baseDy + arc };
}

function findStepAtMs(steps: readonly SkillAnimationStep[], ms: number): { step: SkillAnimationStep; index: number } {
  for (let i = 0; i < steps.length; i++) {
    if (ms >= steps[i].startMs && ms < steps[i].endMs) {
      return { step: steps[i], index: i };
    }
  }
  return { step: steps[steps.length - 1], index: steps.length - 1 };
}

/**
 * Samples a skill animation sequence at an arbitrary elapsed preview time (ms).
 * Includes smooth easing, camera tracking, visual hit-stop freeze, and afterimages.
 * Pure function — zero timers, zero side effects.
 */
export function sampleSkillAnimation(
  sequence: SkillAnimationSequence,
  elapsedMs: number
): SampledSkillAnimationState {
  const totalMs = Math.max(1, sequence.previewDurationMs);
  const clampedMs = Math.max(0, Math.min(totalMs, elapsedMs));
  const cutInMs = sequence.cutIn ? sequence.cutIn.durationMs : 0;
  const cutInStartMs = sequence.cutIn?.startMs ?? 0;
  const cutInEndMs = cutInStartMs + cutInMs;
  const fallbackShot: CinematicCameraShotSpec =
    sequence.steps[0]?.cameraShot ?? { type: 'wide', focusTarget: 'hero' };

  if (cutInMs > 0 && clampedMs >= cutInStartMs && clampedMs < cutInEndMs) {
    const cutInProgress = (clampedMs - cutInStartMs) / cutInMs;
    const resolvedPhase = resolveCutInPhase(cutInProgress, 'normal');
    return {
      sequenceId: sequence.id,
      frameIndex: sequence.steps[0]?.frame ?? 1,
      stepIndex: 0,
      phaseLabel: 'CUT-IN',
      elapsedMs: clampedMs,
      totalDurationMs: totalMs,
      progress: clampedMs / totalMs,
      localProgress: cutInProgress,
      dxRatio: 0,
      dyRatio: 0,
      isHitStopActive: false,
      camera: {
        zoom: 1.04,
        panXRatio: 0,
        panYRatio: 0,
        dimOpacity: 0.25,
        shake: 'none',
      },
      aura: 'none',
      impact: 'none',
      impactLocalProgress: 0,
      beltGlow: false,
      fistFlame: false,
      kickLegTrail: false,
      kickFootCharge: false,
      kickFootChargeIntensity: 0,
      delayedExplosion: false,
      delayedExplosionProgress: 0,
      shotId: sequence.cutIn?.shotId ?? 'SHOT 01',
      groundRing: 'none',
      speedLines: 'none',
      afterimages: [],
      landingDust: false,
      launchBurst: false,
      embers: 'none',
      enemyRecoil: 'none',
      impactFlash: false,
      flashOpacity: 0,
      recoilFactor: 0,
      shakeOffsetX: 0,
      shakeOffsetY: 0,
      speedLineShiftPx: 0,
      vfxLoopProgress: (clampedMs % 360) / 360,
      cutInActive: true,
      cutInProgress,
      cutInPhase: resolvedPhase.phase,
      cutInPhaseProgress: resolvedPhase.phaseProgress,
      cameraShot: fallbackShot,
      playbackMode: 'normal',
      canonicalElapsedMs: clampedMs,
      isComplete: false,
      fistChargeMode: 'trail',
      fistChargeIntensity: 0,
      isImpactFrameActive: false,
      impactFrameKind: 'none',
      impactFrameProgress: 0,
      activeFootstepFires: resolveActiveFootstepFires(sequence, clampedMs),
      splashAsset: null,
      splashProgress: 0,
    };
  }

  const { step, index: stepIndex } = findStepAtMs(sequence.steps, clampedMs);
  const stepDur = Math.max(1, step.endMs - step.startMs);
  const rawLocalT = Math.max(0, Math.min(1, (clampedMs - step.startMs) / stepDur));

  // Visual hit-stop freezes character positional interpolation briefly while VFX detonate
  const hitStopMs = step.hitStopMs ?? 0;
  const localElapsed = clampedMs - step.startMs;
  const isHitStopActive = hitStopMs > 0 && localElapsed < hitStopMs;
  const motionLocalT = isHitStopActive
    ? 0
    : hitStopMs > 0
      ? Math.max(0, Math.min(1, (localElapsed - hitStopMs) / Math.max(1, stepDur - hitStopMs)))
      : rawLocalT;

  const { dx: dxRatio, dy: dyRatio } = sampleStepPosition(step, motionLocalT);

  // Smooth camera tracking interpolation
  const camEase = applyEasing('easeOutCubic', rawLocalT);
  const zoom =
    (step.camZoomStart ?? 1.0) +
    ((step.camZoomEnd ?? step.camZoomStart ?? 1.0) - (step.camZoomStart ?? 1.0)) * camEase;
  const panXRatio =
    (step.camPanXStart ?? 0) +
    ((step.camPanXEnd ?? step.camPanXStart ?? 0) - (step.camPanXStart ?? 0)) * camEase;
  const panYRatio =
    (step.camPanYStart ?? 0) +
    ((step.camPanYEnd ?? step.camPanYStart ?? 0) - (step.camPanYStart ?? 0)) * camEase;
  const dimOpacity =
    (step.dimStart ?? 0) +
    ((step.dimEnd ?? step.dimStart ?? 0) - (step.dimStart ?? 0)) * camEase;

  // Deterministic motion afterimages sampled backward in time (subtle opacity preserves silhouette clarity)
  const afterimages: AfterimageSample[] = [];
  const count = Math.min(2, step.afterimageCount ?? 0);
  if (count > 0 && !isHitStopActive) {
    const tint = step.afterimageTint ?? '#FFC857';
    for (let g = 1; g <= count; g++) {
      const sampleMs = clampedMs - g * 32;
      if (sampleMs < cutInMs) continue;
      const past = findStepAtMs(sequence.steps, sampleMs);
      const pDur = Math.max(1, past.step.endMs - past.step.startMs);
      const pT = Math.max(0, Math.min(1, (sampleMs - past.step.startMs) / pDur));
      const pos = sampleStepPosition(past.step, pT);
      afterimages.push({
        frameIndex: past.step.frame,
        dxRatio: pos.dx,
        dyRatio: pos.dy,
        opacity: Math.max(0.14, 0.42 - g * 0.13),
        tint,
      });
    }
  }

  // Single-timeline deterministic secondary dynamics (100% locked at ×1, ×2, pause, resume, seek)
  const impactFlashWindowMs = 150;
  const flashOpacity =
    step.impactFlash && localElapsed < impactFlashWindowMs
      ? 0.48 * (1 - localElapsed / impactFlashWindowMs)
      : 0;

  const recoilType = step.enemyRecoil ?? 'none';
  const recoilDurMs = recoilType === 'heavy' ? 380 : recoilType === 'medium' ? 260 : 190;
  let recoilFactor = 0;
  if (recoilType !== 'none' && localElapsed < recoilDurMs) {
    const rt = localElapsed / recoilDurMs;
    recoilFactor = rt < 0.18 ? rt / 0.18 : Math.pow(1 - (rt - 0.18) / 0.82, 1.8);
  }

  const shakeType = step.cameraShake ?? 'none';
  let shakeOffsetX = 0;
  let shakeOffsetY = 0;
  if (shakeType !== 'none') {
    const shakeDurMs = shakeType === 'heavy' ? 340 : shakeType === 'light' ? 210 : 130;
    const amp = shakeType === 'heavy' ? 7 : shakeType === 'light' ? 4 : 2;
    if (localElapsed < shakeDurMs) {
      const decay = 1 - localElapsed / shakeDurMs;
      shakeOffsetX = Math.sin(localElapsed * 0.085) * amp * decay;
      shakeOffsetY = Math.cos(localElapsed * 0.11) * (amp * 0.6) * decay;
    }
  }

  return {
    sequenceId: sequence.id,
    frameIndex: step.frame,
    stepIndex,
    phaseLabel: step.phaseLabel,
    elapsedMs: clampedMs,
    totalDurationMs: totalMs,
    progress: clampedMs / totalMs,
    localProgress: rawLocalT,
    dxRatio,
    dyRatio,
    isHitStopActive,
    camera: {
      zoom,
      panXRatio,
      panYRatio,
      dimOpacity,
      shake: shakeType,
    },
    aura: step.aura ?? 'none',
    impact: step.impact ?? 'none',
    impactLocalProgress: step.impact ? rawLocalT : 0,
    beltGlow: Boolean(step.beltGlow),
    fistFlame: Boolean(step.fistFlame),
    kickLegTrail: Boolean(step.kickLegTrail),
    kickFootCharge: Boolean(step.kickFootCharge),
    kickFootChargeIntensity: step.kickFootCharge
      ? step.shotId === 'SHOT 02'
        ? Math.min(1, 0.36 + Math.max(0, (clampedMs - cutInMs) / 650) * 0.64)
        : 1
      : 0,
    delayedExplosion: Boolean(step.delayedExplosion),
    delayedExplosionProgress: step.delayedExplosion ? rawLocalT : 0,
    shotId: step.shotId ?? null,
    groundRing: step.groundRing ?? 'none',
    speedLines: step.speedLines ?? 'none',
    afterimages,
    landingDust: Boolean(step.landingDust),
    launchBurst: Boolean(step.launchBurst),
    embers: step.embers ?? 'none',
    enemyRecoil: recoilType,
    impactFlash: flashOpacity > 0.01,
    flashOpacity,
    recoilFactor,
    shakeOffsetX,
    shakeOffsetY,
    speedLineShiftPx: (clampedMs * 1.15) % 120,
    vfxLoopProgress: (clampedMs % 360) / 360,
    cutInActive: false,
    cutInProgress: cutInMs > 0 ? 1 : 0,
    cutInPhase: 'none',
    cutInPhaseProgress: 0,
    cameraShot: step.cameraShot ?? fallbackShot,
    playbackMode: 'normal',
    canonicalElapsedMs: clampedMs,
    isComplete: clampedMs >= totalMs,
    fistChargeMode: step.fistChargeMode ?? 'trail',
    fistChargeIntensity: step.fistFlame
      ? step.fistChargeMode === 'gather'
        ? 0.34 + rawLocalT * 0.38
        : step.fistChargeMode === 'ignite'
          ? 0.72 + rawLocalT * 0.28
          : 1
      : 0,
    ...(() => {
      const kind = step.impactFrame ?? 'none';
      if (kind === 'none') {
        return {
          isImpactFrameActive: false,
          impactFrameKind: 'none' as ImpactFrameKind,
          impactFrameProgress: 0,
        };
      }
      const frameDurMs = Math.max(16, step.impactFrameDurationMs ?? 32);
      const active = localElapsed < frameDurMs;
      return {
        isImpactFrameActive: active,
        impactFrameKind: kind,
        impactFrameProgress: active ? localElapsed / frameDurMs : 1,
      };
    })(),
    activeFootstepFires: resolveActiveFootstepFires(sequence, clampedMs),
    splashAsset: step.splashAsset ?? null,
    splashProgress: step.splashAsset ? rawLocalT : 0,
  };
}

/**
 * Pure helper returning all stationary world-anchored footstep flames alive at
 * canonicalElapsedMs. Zero timers, zero character-attached trails, automatically
 * stops emitting when airborne or cancelled.
 */
export function resolveActiveFootstepFires(
  sequence: SkillAnimationSequence,
  canonicalElapsedMs: number
): readonly ActiveFootstepFire[] {
  const events = sequence.footstepFireEvents;
  if (!events || events.length === 0) return [];
  const active: ActiveFootstepFire[] = [];
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (canonicalElapsedMs < ev.spawnMs) continue;
    const progress = (canonicalElapsedMs - ev.spawnMs) / Math.max(1, ev.durationMs);
    if (progress >= 0 && progress < 1) {
      active.push({
        id: ev.id,
        dxRatio: ev.dxRatio,
        progress,
        seed: ev.seed,
      });
    }
  }
  return active;
}

// =============================================================================
// SHARED NORMAL / QUICK SINGLE-TIMELINE MAPPING (R1)
// =============================================================================

const timelineMappingCache = new Map<string, PlaybackTimelineMapping>();

/**
 * Builds a monotonic piecewise-linear mapping between playback mode time
 * (`normal` or `quick`) and the sequence's canonical timeline.
 * Both modes traverse the EXACT same steps and combat event indices.
 */
export function buildPlaybackTimelineMapping(
  sequence: SkillAnimationSequence,
  mode: CinematicPlaybackMode
): PlaybackTimelineMapping {
  // Mandatory override: Quick Mode shortens Ultimate cinematics ONLY; non-Ultimate timelines stay identical to Normal.
  const effectiveMode: CinematicPlaybackMode =
    mode === 'quick' && !isUltimateCinematicSequence(sequence) ? 'normal' : mode;
  const cutInStartMs = sequence.cutIn?.startMs ?? 0;
  const cacheKey = `${sequence.id}:${effectiveMode}:${sequence.previewDurationMs}:${sequence.quickDurationMs ?? 0}:${sequence.cutIn?.durationMs ?? 0}:${sequence.cutIn?.quickDurationMs ?? 0}:${cutInStartMs}`;
  const cached = timelineMappingCache.get(cacheKey);
  if (cached) return cached;
  mode = effectiveMode;

  const segments: PlaybackTimelineSegment[] = [];
  let cursor = 0;

  const pushCutInSegment = () => {
    if (!sequence.cutIn || sequence.cutIn.durationMs <= 0) return;
    const canonDur = sequence.cutIn.durationMs;
    const playDur =
      mode === 'quick'
        ? Math.max(
            300,
            Math.min(450, Math.round(sequence.cutIn.quickDurationMs ?? 360))
          )
        : canonDur;
    segments.push({
      kind: 'cutIn',
      stepIndex: -1,
      canonicalStartMs: cutInStartMs,
      canonicalEndMs: cutInStartMs + canonDur,
      playbackStartMs: cursor,
      playbackEndMs: cursor + playDur,
      weight: playDur / canonDur,
    });
    cursor += playDur;
  };

  let cutInInserted = false;
  if (sequence.cutIn && sequence.cutIn.durationMs > 0 && cutInStartMs <= 0) {
    pushCutInSegment();
    cutInInserted = true;
  }

  const rawDurs: number[] = [];
  const hasExplicitQuickSteps =
    mode === 'quick' && sequence.steps.every((st) => typeof st.quickDurationMs === 'number' && st.quickDurationMs > 0);

  for (let i = 0; i < sequence.steps.length; i++) {
    const step = sequence.steps[i];
    const canonDur = Math.max(1, step.endMs - step.startMs);
    if (hasExplicitQuickSteps) {
      rawDurs.push(Math.round(step.quickDurationMs!));
      continue;
    }
    let weight = 1;
    if (mode === 'quick') {
      if (i === sequence.impactStepIndex) {
        weight = 0.7;
      } else if (i === sequence.impactStepIndex + 1) {
        weight = 0.48;
      } else if (step.cameraShot?.type === 'dynamic_track' || step.kickLegTrail) {
        weight = 0.42;
      } else if (step.cameraShot?.type === 'limb_focus') {
        weight = 0.4;
      } else {
        weight = 0.3;
      }
    }
    rawDurs.push(canonDur * weight);
  }

  const useExactQuickTotal =
    mode === 'quick' &&
    !hasExplicitQuickSteps &&
    (!sequence.cutIn || sequence.cutIn.durationMs <= 0) &&
    typeof sequence.quickDurationMs === 'number' &&
    sequence.quickDurationMs > 0;

  let finalDurs: number[];
  if (useExactQuickTotal) {
    const targetTotal = Math.max(sequence.steps.length, Math.round(sequence.quickDurationMs!));
    const rawSum = rawDurs.reduce((acc, v) => acc + v, 0) || 1;
    const scaleFactor = targetTotal / rawSum;
    finalDurs = rawDurs.map((d) => Math.max(1, Math.round(d * scaleFactor)));
    const diff = targetTotal - finalDurs.reduce((acc, v) => acc + v, 0);
    if (diff !== 0) {
      const adjustIdx = Math.max(0, Math.min(finalDurs.length - 1, sequence.impactStepIndex));
      finalDurs[adjustIdx] = Math.max(1, finalDurs[adjustIdx] + diff);
    }
  } else {
    finalDurs = rawDurs.map((d) => Math.max(1, Math.round(d)));
  }

  for (let i = 0; i < sequence.steps.length; i++) {
    const step = sequence.steps[i];
    if (!cutInInserted && sequence.cutIn && sequence.cutIn.durationMs > 0 && step.startMs >= cutInStartMs) {
      pushCutInSegment();
      cutInInserted = true;
    }
    const canonDur = Math.max(1, step.endMs - step.startMs);
    const playDur = finalDurs[i];
    segments.push({
      kind: 'step',
      stepIndex: i,
      canonicalStartMs: step.startMs,
      canonicalEndMs: step.endMs,
      playbackStartMs: cursor,
      playbackEndMs: cursor + playDur,
      weight: playDur / canonDur,
    });
    cursor += playDur;
  }

  if (!cutInInserted && sequence.cutIn && sequence.cutIn.durationMs > 0) {
    pushCutInSegment();
  }

  const mapping: PlaybackTimelineMapping = {
    mode,
    canonicalDurationMs: sequence.previewDurationMs,
    playbackDurationMs: Math.max(1, cursor),
    segments,
  };
  timelineMappingCache.set(cacheKey, mapping);
  return mapping;
}

export function getSequencePlaybackDurationMs(
  sequence: SkillAnimationSequence,
  mode: CinematicPlaybackMode = 'normal'
): number {
  if (mode === 'normal' || !isUltimateCinematicSequence(sequence)) {
    return Math.max(1, sequence.previewDurationMs);
  }
  return buildPlaybackTimelineMapping(sequence, mode).playbackDurationMs;
}

export function mapPlaybackMsToCanonicalMs(
  sequence: SkillAnimationSequence,
  playbackMs: number,
  mode: CinematicPlaybackMode
): number {
  if (mode === 'normal') {
    return Math.max(0, Math.min(sequence.previewDurationMs, playbackMs));
  }
  const mapping = buildPlaybackTimelineMapping(sequence, mode);
  const clamped = Math.max(0, Math.min(mapping.playbackDurationMs, playbackMs));
  for (let i = 0; i < mapping.segments.length; i++) {
    const seg = mapping.segments[i];
    if (clamped <= seg.playbackEndMs || i === mapping.segments.length - 1) {
      const span = Math.max(1, seg.playbackEndMs - seg.playbackStartMs);
      const t = Math.max(0, Math.min(1, (clamped - seg.playbackStartMs) / span));
      return seg.canonicalStartMs + (seg.canonicalEndMs - seg.canonicalStartMs) * t;
    }
  }
  return mapping.canonicalDurationMs;
}

export function mapCanonicalMsToPlaybackMs(
  sequence: SkillAnimationSequence,
  canonicalMs: number,
  mode: CinematicPlaybackMode
): number {
  if (mode === 'normal') {
    return Math.max(0, Math.min(sequence.previewDurationMs, canonicalMs));
  }
  const mapping = buildPlaybackTimelineMapping(sequence, mode);
  const clamped = Math.max(0, Math.min(mapping.canonicalDurationMs, canonicalMs));
  for (let i = 0; i < mapping.segments.length; i++) {
    const seg = mapping.segments[i];
    if (clamped <= seg.canonicalEndMs || i === mapping.segments.length - 1) {
      const span = Math.max(1, seg.canonicalEndMs - seg.canonicalStartMs);
      const t = Math.max(0, Math.min(1, (clamped - seg.canonicalStartMs) / span));
      return seg.playbackStartMs + (seg.playbackEndMs - seg.playbackStartMs) * t;
    }
  }
  return mapping.playbackDurationMs;
}

/**
 * Unified sampler for BOTH Normal and Quick playback modes.
 * Zero duplicate timelines — Quick mode maps playback elapsedMs onto the
 * canonical sequence before calling sampleSkillAnimation().
 */
export function sampleSkillAnimationForMode(
  sequence: SkillAnimationSequence,
  playbackElapsedMs: number,
  mode: CinematicPlaybackMode = 'normal'
): SampledSkillAnimationState {
  if (mode === 'normal') {
    return sampleSkillAnimation(sequence, playbackElapsedMs);
  }
  const totalPlaybackMs = getSequencePlaybackDurationMs(sequence, mode);
  const clampedPlaybackMs = Math.max(0, Math.min(totalPlaybackMs, playbackElapsedMs));
  const canonicalMs = mapPlaybackMsToCanonicalMs(sequence, clampedPlaybackMs, mode);
  const base = sampleSkillAnimation(sequence, canonicalMs);
  const resolvedPhase = base.cutInActive
    ? resolveCutInPhase(base.cutInProgress, mode)
    : { phase: 'none' as CutInPhase, phaseProgress: 0 };

  return {
    ...base,
    elapsedMs: clampedPlaybackMs,
    totalDurationMs: totalPlaybackMs,
    progress: clampedPlaybackMs / totalPlaybackMs,
    cutInPhase: resolvedPhase.phase,
    cutInPhaseProgress: resolvedPhase.phaseProgress,
    playbackMode: mode,
    canonicalElapsedMs: canonicalMs,
    isComplete: clampedPlaybackMs >= totalPlaybackMs,
  };
}

/**
 * Maps an authoritative CombatSession `activeAction.phase` ('windup' | 'hit' | 'recovery')
 * directly onto the sequence's exact frame order WITHOUT modifying combat timing.
 */
export function resolveBattleFrameForPhase(
  sequence: SkillAnimationSequence,
  phase: 'windup' | 'hit' | 'recovery'
): {
  readonly frameIndex: number;
  readonly aura: SkillAuraVfxKind;
  readonly impact: SkillImpactVfxKind;
  readonly fistFlame: boolean;
  readonly beltGlow: boolean;
  readonly kickLegTrail: boolean;
  readonly groundRing: 'none' | 'charge' | 'blast';
  readonly cameraShake: CameraShakeStrength;
  readonly landingDust: boolean;
  readonly impactFlash: boolean;
} {
  const impactIdx = Math.max(0, Math.min(sequence.steps.length - 1, sequence.impactStepIndex));

  if (phase === 'windup') {
    const step = sequence.steps[Math.max(0, Math.min(impactIdx - 1, 2))] ?? sequence.steps[0];
    return {
      frameIndex: step.frame,
      aura: step.aura ?? 'none',
      impact: 'none',
      fistFlame: Boolean(step.fistFlame),
      beltGlow: Boolean(step.beltGlow),
      kickLegTrail: Boolean(step.kickLegTrail),
      groundRing: step.groundRing ?? 'none',
      cameraShake: 'none',
      landingDust: false,
      impactFlash: false,
    };
  }

  if (phase === 'hit') {
    const step = sequence.steps[impactIdx];
    return {
      frameIndex: step.frame,
      aura: step.aura ?? 'none',
      impact: step.impact ?? 'punch_flash',
      fistFlame: Boolean(step.fistFlame),
      beltGlow: Boolean(step.beltGlow),
      kickLegTrail: Boolean(step.kickLegTrail),
      groundRing: step.groundRing ?? 'none',
      cameraShake: step.cameraShake ?? 'none',
      landingDust: Boolean(step.landingDust),
      impactFlash: Boolean(step.impactFlash),
    };
  }

  const step = sequence.steps[Math.min(sequence.steps.length - 1, impactIdx + 1)];
  return {
    frameIndex: step.frame,
    aura: 'none',
    impact: 'none',
    fistFlame: false,
    beltGlow: false,
    kickLegTrail: false,
    groundRing: 'none',
    cameraShake: 'none',
    landingDust: Boolean(step.landingDust),
    impactFlash: false,
  };
}

// =============================================================================
// ASSET VALIDATION & SAFE FALLBACKS (ZERO BROKEN FRAMES / HUNG PREVIEWS)
// =============================================================================

export interface SkillPreviewAssetValidation {
  readonly status: 'idle' | 'loading' | 'ready' | 'degraded';
  readonly hasSkillSheet: boolean;
  readonly hasFullArt: boolean;
  readonly hasBackground: boolean;
  readonly missingAssets: readonly string[];
}

export const DEFAULT_READY_ASSET_VALIDATION: SkillPreviewAssetValidation = {
  status: 'ready',
  hasSkillSheet: true,
  hasFullArt: true,
  hasBackground: true,
  missingAssets: [],
};

const assetLoadCache = new Map<string, Promise<boolean>>();

function probeImageAsset(src: string | null | undefined, timeoutMs = 3500): Promise<boolean> {
  if (!src) return Promise.resolve(false);
  if (typeof Image === 'undefined') return Promise.resolve(true);

  const cached = assetLoadCache.get(src);
  if (cached) return cached;

  const promise = new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (!ok) {
        // Do not cache transient failures permanently so retry/replay can re-probe
        assetLoadCache.delete(src);
      }
      resolve(ok);
    };

    const img = new Image();
    const timer = setTimeout(() => finish(false), timeoutMs);
    img.onload = () => finish(img.naturalWidth > 0);
    img.onerror = () => finish(false);
    img.src = src;
  });

  assetLoadCache.set(src, promise);
  return promise;
}

export async function validateSkillPreviewAssets(options: {
  skillSheetPath: string | null | undefined;
  fullArtPath: string | null | undefined;
  backgroundPath: string | null | undefined;
}): Promise<SkillPreviewAssetValidation> {
  const [hasSkillSheet, hasFullArt, hasBackground] = await Promise.all([
    probeImageAsset(options.skillSheetPath),
    probeImageAsset(options.fullArtPath),
    probeImageAsset(options.backgroundPath),
  ]);

  const missingAssets: string[] = [];
  if (!hasSkillSheet && options.skillSheetPath) missingAssets.push(options.skillSheetPath);
  if (!hasFullArt && options.fullArtPath) missingAssets.push(options.fullArtPath);
  if (!hasBackground && options.backgroundPath) missingAssets.push(options.backgroundPath);

  return {
    status: missingAssets.length === 0 ? 'ready' : 'degraded',
    hasSkillSheet,
    hasFullArt,
    hasBackground,
    missingAssets,
  };
}

export function useSkillPreviewAssetValidation(
  active: boolean,
  paths: {
    skillSheetPath?: string | null;
    fullArtPath?: string | null;
    backgroundPath?: string | null;
  }
): SkillPreviewAssetValidation {
  const [validation, setValidation] = useState<SkillPreviewAssetValidation>({
    status: 'idle',
    hasSkillSheet: true,
    hasFullArt: true,
    hasBackground: true,
    missingAssets: [],
  });

  const skillKey = paths.skillSheetPath ?? '';
  const artKey = paths.fullArtPath ?? '';
  const bgKey = paths.backgroundPath ?? '';

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    setValidation((prev) => ({ ...prev, status: 'loading' }));

    void validateSkillPreviewAssets({
      skillSheetPath: skillKey || null,
      fullArtPath: artKey || null,
      backgroundPath: bgKey || null,
    }).then((result) => {
      if (!cancelled) setValidation(result);
    });

    return () => {
      cancelled = true;
    };
  }, [active, skillKey, artKey, bgKey]);

  return validation;
}

// =============================================================================
// SHARED SKILL CUTSCENE CONTROLLER HOOK (BATTLE TEST + SPRITE LAB + DETAILS)
// =============================================================================

export type CutsceneCompletionReason =
  | 'NORMAL_COMPLETION'
  | 'PLAYER_SKIP'
  | 'PRESENTATION_ERROR'
  | 'TIMEOUT_FALLBACK'
  | 'SESSION_DISPOSAL';

export type AttackMovementProfile =
  | 'MELEE_APPROACH'
  | 'RANGED_STATIONARY'
  | 'SUPPORT_STATIONARY'
  | 'SIGNATURE_CINEMATIC';

export interface ClassifyAttackMovementOptions {
  /** True when the action routes to a dedicated S-Tier mini/fullscreen signature timeline. */
  readonly isSignatureCinematic?: boolean;
  /** True when the attacker's normal offensive attacks are ranged projectiles/spells (stays stationary). */
  readonly isRangedUnit?: boolean;
}

const SUPPORT_TARGET_TYPES = new Set<string>([
  'SELF',
  'ALL_ALLIES',
  'SINGLE_ALLY',
  'LOWEST_HP_ALLY',
  'HIGHEST_ATK_ALLY',
]);

/**
 * Classifies how an attacker unit should move on the live battlefield.
 * - SIGNATURE_CINEMATIC: Dedicated S-Tier mini/fullscreen sequence handles its own choreography.
 * - SUPPORT_STATIONARY: Buff/heal/shield/passive/non-damaging control skills stay anchored.
 * - RANGED_STATIONARY: Offensive AoE / full-field wave attacks cast in place without lunging.
 * - MELEE_APPROACH: Single/close-range offensive attacks smoothly approach their intended target.
 */
export function classifyAttackMovementProfile(
  skillDef: Pick<SkillDefinition, 'skillType' | 'targetType' | 'effects'> | null | undefined,
  options?: ClassifyAttackMovementOptions
): AttackMovementProfile {
  if (options?.isSignatureCinematic) {
    return 'SIGNATURE_CINEMATIC';
  }
  if (!skillDef) {
    return options?.isRangedUnit ? 'RANGED_STATIONARY' : 'MELEE_APPROACH';
  }
  if (skillDef.skillType === 'PASSIVE_SKILL') {
    return 'SUPPORT_STATIONARY';
  }
  if (SUPPORT_TARGET_TYPES.has(skillDef.targetType)) {
    return 'SUPPORT_STATIONARY';
  }
  const hasDamageEffect = skillDef.effects.some((e) => e.effectType === 'DAMAGE');
  if (!hasDamageEffect) {
    return 'SUPPORT_STATIONARY';
  }
  const isRangedAoE =
    skillDef.targetType === 'ALL_ENEMIES' ||
    skillDef.effects.some((e) => e.effectType === 'DAMAGE' && e.target === 'ALL_ENEMIES');
  if (isRangedAoE || options?.isRangedUnit) {
    return 'RANGED_STATIONARY';
  }
  return 'MELEE_APPROACH';
}

export function computeCutsceneWatchdogMs(
  remainingPlaybackMs: number,
  effectiveSpeed: number
): number {
  const safeSpeed = Math.max(0.25, Number.isFinite(effectiveSpeed) ? effectiveSpeed : 1);
  const safeRemaining = Math.max(0, Number.isFinite(remainingPlaybackMs) ? remainingPlaybackMs : 0);
  return Math.max(3000, Math.ceil(safeRemaining / safeSpeed) + 2500);
}

export interface SkillCutsceneRequest {
  readonly sequence: SkillAnimationSequence;
  /** Optional authoritative CombatAction ID (prevents duplicate triggers). */
  readonly actionId?: string;
  /** Optional display label for the target enemy. */
  readonly targetLabel?: string;
  /** Optional enemy visual accent color for silhouette rendering in cutscene stage. */
  readonly targetAccentColor?: string;
  /** Optional silhouette variant ('front' | 'upper' | 'lower'). */
  readonly targetVariant?: 'front' | 'upper' | 'lower';
  /** Authoritative battle instance ID of the live target (distinct from archetype/riderId). */
  readonly targetBattleUnitId?: string | null;
  /** Authoritative archetype/riderId of the live target unit (resolves approved 4×4 monster sheet). */
  readonly targetRiderId?: string | null;
  /** Approved sprite sheet path for the live target unit. */
  readonly targetSpriteAsset?: string | null;
  /** Approved portrait PNG path for fallback if the target sprite sheet fails to load. */
  readonly targetPortraitAsset?: string | null;
  /** True when the live target has already reached 0 HP / defeated state. */
  readonly targetIsDefeated?: boolean;
  /** Target facing direction inside the cutscene stage. */
  readonly targetFacing?: 'left' | 'right';
  /** True only for explicit developer previews (allows dummy silhouette when no live target exists). */
  readonly isDeveloperPreview?: boolean;
  /** Start paused? Default false. */
  readonly startPaused?: boolean;
  /** Initial speed override (defaults to controller external speed). */
  readonly initialSpeed?: BattleSpeedMode;
  /** Initial playback mode override (defaults to controller mode). */
  readonly initialMode?: CinematicPlaybackMode;
  /** Optional callback fired once when cutscene completes naturally. */
  readonly onComplete?: (reason?: CutsceneCompletionReason) => void;
  /** Optional callback fired once when cutscene is cancelled/skipped. */
  readonly onCancel?: (reason?: CutsceneCompletionReason) => void;
  /** Optional unified callback fired once for ANY completion reason. */
  readonly onFinalize?: (reason: CutsceneCompletionReason) => void;
}

export interface ActiveSkillCutsceneState {
  readonly sequence: SkillAnimationSequence;
  readonly actionId: string | null;
  readonly targetLabel: string;
  readonly targetAccentColor: string;
  readonly targetVariant: 'front' | 'upper' | 'lower';
  readonly targetBattleUnitId?: string | null;
  readonly targetRiderId?: string | null;
  readonly targetSpriteAsset?: string | null;
  readonly targetPortraitAsset?: string | null;
  readonly targetIsDefeated?: boolean;
  readonly targetFacing?: 'left' | 'right';
  readonly isDeveloperPreview?: boolean;
  /** Elapsed time in active playback mode ms (0 .. getSequencePlaybackDurationMs(sequence, mode)). */
  readonly elapsedMs: number;
  readonly isPlaying: boolean;
  readonly isPaused: boolean;
  /** Requested battle speed multiplier (×1 / ×2). */
  readonly speed: BattleSpeedMode;
  /** Active presentation style locked for the duration of this sequence ('normal' | 'quick'). */
  readonly mode: CinematicPlaybackMode;
  /** Effective speed derived strictly from Battle Speed (1.0 or 2.0; independent of Quick Mode). */
  readonly effectiveSpeed: number;
  /** Always false under Mandatory Design Override (Quick Mode does not cap battle speed). */
  readonly isSpeedLimited: boolean;
}

export interface UseSkillCutsceneControllerOptions {
  /** External pause flag (e.g. BattleScreen combatSession.isPaused). */
  readonly externalPaused?: boolean;
  /** External speed (e.g. BattleScreen combatSession.battleSpeed). */
  readonly externalSpeed?: BattleSpeedMode;
  /** External preferred playback mode ('normal' | 'quick'). Applies to next animation sequence. */
  readonly externalMode?: CinematicPlaybackMode;
  /**
   * When true (production combat), normal completion clears `active` to `null`
   * so overlays close and combat HUD resumes automatically without pressing SKIP.
   * When false (default, used by Sprite Lab / Details previews), holds final frame for Replay.
   */
  readonly autoCloseOnComplete?: boolean;
  /** Called once when ANY active cutscene completes naturally. */
  readonly onCutsceneComplete?: (
    state: ActiveSkillCutsceneState,
    reason?: CutsceneCompletionReason
  ) => void;
  /** Called once when ANY active cutscene is cancelled or skipped. */
  readonly onCutsceneCancel?: (
    state: ActiveSkillCutsceneState,
    reason?: CutsceneCompletionReason
  ) => void;
  /** Called once for ANY finalization reason (natural, skip, error, timeout, disposal). */
  readonly onCutsceneFinalize?: (
    state: ActiveSkillCutsceneState | null,
    reason: CutsceneCompletionReason
  ) => void;
  /** Optional observer invoked for every zero-skip critical timeline event crossed on the clock. */
  readonly onCriticalEvent?: (events: readonly CriticalTimelineEvent[], state: ActiveSkillCutsceneState) => void;
}

export type CriticalTimelineEventKind =
  | 'cut_in'
  | 'footstep_fire'
  | 'impact'
  | 'impact_frame'
  | 'impact_flash'
  | 'landing_dust'
  | 'delayed_explosion'
  | 'complete';

export interface CriticalTimelineEvent {
  readonly kind: CriticalTimelineEventKind;
  readonly playbackMs: number;
  readonly stepIndex: number;
}

/**
 * Pure zero-skip event detector across arbitrary frame intervals [prevMs, nextMs].
 * Guarantees critical cinematic milestones (cut-in, footstep fire, impact, impact frame,
 * flash, landing dust, delayed explosion, completion) are never dropped even under stalls.
 */
export function collectTriggeredTimelineEvents(
  sequence: SkillAnimationSequence,
  prevPlaybackMs: number,
  nextPlaybackMs: number,
  mode: CinematicPlaybackMode
): readonly CriticalTimelineEvent[] {
  if (nextPlaybackMs < prevPlaybackMs) return [];
  const mapping = buildPlaybackTimelineMapping(sequence, mode);
  const events: CriticalTimelineEvent[] = [];
  const isFirstTick = prevPlaybackMs <= 0 && nextPlaybackMs >= 0;

  for (let s = 0; s < mapping.segments.length; s++) {
    const seg = mapping.segments[s];
    const startMs = seg.playbackStartMs;
    const crossed = isFirstTick
      ? startMs === 0 || (startMs > 0 && startMs <= nextPlaybackMs)
      : startMs > prevPlaybackMs && startMs <= nextPlaybackMs;
    if (!crossed) continue;

    if (seg.kind === 'cutIn') {
      events.push({ kind: 'cut_in', playbackMs: startMs, stepIndex: -1 });
      continue;
    }

    const step = sequence.steps[seg.stepIndex];
    if (!step) continue;

    if (step.impact && step.impact !== 'none') {
      events.push({ kind: 'impact', playbackMs: startMs, stepIndex: seg.stepIndex });
    }
    if (step.impactFrame && step.impactFrame !== 'none') {
      events.push({ kind: 'impact_frame', playbackMs: startMs, stepIndex: seg.stepIndex });
    }
    if (step.impactFlash) {
      events.push({ kind: 'impact_flash', playbackMs: startMs, stepIndex: seg.stepIndex });
    }
    if (step.landingDust) {
      events.push({ kind: 'landing_dust', playbackMs: startMs, stepIndex: seg.stepIndex });
    }
    if (step.delayedExplosion) {
      events.push({ kind: 'delayed_explosion', playbackMs: startMs, stepIndex: seg.stepIndex });
    }
  }

  // Grounded footstep fire triggers checked directly against canonical timestamps
  if (sequence.footstepFireEvents && sequence.footstepFireEvents.length > 0) {
    for (let i = 0; i < sequence.footstepFireEvents.length; i++) {
      const f = sequence.footstepFireEvents[i];
      const fPlayMs = mapCanonicalMsToPlaybackMs(sequence, f.spawnMs, mode);
      const crossed = isFirstTick
        ? fPlayMs >= 0 && fPlayMs <= nextPlaybackMs
        : fPlayMs > prevPlaybackMs && fPlayMs <= nextPlaybackMs;
      if (crossed) {
        events.push({ kind: 'footstep_fire', playbackMs: fPlayMs, stepIndex: 0 });
      }
    }
  }

  const totalMs = mapping.playbackDurationMs;
  if ((prevPlaybackMs < totalMs || isFirstTick) && nextPlaybackMs >= totalMs) {
    events.push({ kind: 'complete', playbackMs: totalMs, stepIndex: sequence.steps.length - 1 });
  }

  return events;
}

/**
 * Prevents dropped frames from jumping entirely over protected cinematic beats
 * (cut-in, kick splash, impact, impact frame, delayed explosion) by landing inside
 * the first crossed critical segment on that tick without altering normal 60 FPS timing.
 */
export function clampNextMsForCriticalEvents(
  sequence: SkillAnimationSequence,
  prevPlaybackMs: number,
  proposedNextMs: number,
  mode: CinematicPlaybackMode
): number {
  if (proposedNextMs <= prevPlaybackMs) return proposedNextMs;
  const mapping = buildPlaybackTimelineMapping(sequence, mode);
  for (let i = 0; i < mapping.segments.length; i++) {
    const seg = mapping.segments[i];
    const isCritical =
      seg.kind === 'cutIn' ||
      Boolean(
        sequence.steps[seg.stepIndex] &&
          ((sequence.steps[seg.stepIndex].impact &&
            sequence.steps[seg.stepIndex].impact !== 'none') ||
            (sequence.steps[seg.stepIndex].impactFrame &&
              sequence.steps[seg.stepIndex].impactFrame !== 'none') ||
            sequence.steps[seg.stepIndex].delayedExplosion ||
            sequence.steps[seg.stepIndex].splashAsset)
      );
    if (!isCritical) continue;
    // If a single tick would leap strictly past an entire critical segment, stop at its entry.
    if (seg.playbackStartMs > prevPlaybackMs && seg.playbackEndMs <= proposedNextMs) {
      return Math.min(proposedNextMs, seg.playbackStartMs + 1);
    }
  }
  return proposedNextMs;
}

/**
 * Shared single-source-of-truth Cutscene Controller hook.
 * Handles monotonic requestAnimationFrame playback, independent Normal/Quick
 * presentation profiles, protected 1.25× Quick ×2 speed limiter applied once,
 * zero-skip critical event checks, pause, replay, document visibility suspension,
 * seek/scrubbing, stale-callback prevention via monotonic session tokens,
 * cancellation, and unmount cleanup. Zero combat state mutations.
 */
export function useSkillCutsceneController(
  options: UseSkillCutsceneControllerOptions = {}
) {
  const {
    externalPaused = false,
    externalSpeed,
    externalMode,
    autoCloseOnComplete = false,
    onCutsceneComplete,
    onCutsceneCancel,
    onCutsceneFinalize,
    onCriticalEvent,
  } = options;

  const [active, setActive] = useState<ActiveSkillCutsceneState | null>(null);
  const [pendingMode, setPendingMode] = useState<CinematicPlaybackMode>(
    externalMode ?? 'normal'
  );
  const pendingModeRef = useRef<CinematicPlaybackMode>(externalMode ?? 'normal');
  const rafRef = useRef<number | null>(null);
  const watchdogRef = useRef<number | null>(null);
  const lastTsRef = useRef<number | null>(null);
  const elapsedRef = useRef<number>(0);
  const completedRef = useRef<boolean>(false);
  const hiddenRef = useRef<boolean>(false);
  const externalPausedRef = useRef<boolean>(externalPaused);
  const autoCloseOnCompleteRef = useRef<boolean>(autoCloseOnComplete);
  const sessionTokenRef = useRef<number>(0);
  const finalizedTokenRef = useRef<number>(-1);
  const activeRef = useRef<ActiveSkillCutsceneState | null>(null);
  const lastRequestRef = useRef<SkillCutsceneRequest | null>(null);
  const requestCallbacksRef = useRef<{
    token: number;
    onComplete?: (reason?: CutsceneCompletionReason) => void;
    onCancel?: (reason?: CutsceneCompletionReason) => void;
    onFinalize?: (reason: CutsceneCompletionReason) => void;
  }>({ token: -1 });
  const globalCallbacksRef = useRef({
    onCutsceneComplete,
    onCutsceneCancel,
    onCutsceneFinalize,
    onCriticalEvent,
  });

  activeRef.current = active;
  externalPausedRef.current = externalPaused;
  autoCloseOnCompleteRef.current = autoCloseOnComplete;
  globalCallbacksRef.current = {
    onCutsceneComplete,
    onCutsceneCancel,
    onCutsceneFinalize,
    onCriticalEvent,
  };

  const stopRaf = useCallback(() => {
    if (rafRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    lastTsRef.current = null;
  }, []);

  const stopWatchdog = useCallback(() => {
    if (watchdogRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(watchdogRef.current);
      watchdogRef.current = null;
    }
  }, []);

  /**
   * Unified single finalization pathway for every completion reason.
   * Guarantees idempotent, exactly-once presentation cleanup and callbacks.
   */
  const finalizeCutscene = useCallback(
    (
      token: number,
      reason: CutsceneCompletionReason,
      options?: { silent?: boolean; skipStateUpdate?: boolean }
    ) => {
      if (token < 0 || finalizedTokenRef.current === token) {
        return;
      }
      finalizedTokenRef.current = token;
      completedRef.current = true;
      stopRaf();
      stopWatchdog();
      sharedAdaptiveVfxMonitor.resetClock();

      const cur = activeRef.current;
      const shouldClearActive =
        autoCloseOnCompleteRef.current || reason !== 'NORMAL_COMPLETION';

      let finalSnapshot: ActiveSkillCutsceneState | null = cur;
      if (cur && reason === 'NORMAL_COMPLETION') {
        const totalMs = getSequencePlaybackDurationMs(cur.sequence, cur.mode);
        const effectiveSpeed = resolveEffectiveAnimationSpeed(cur.mode, cur.speed);
        elapsedRef.current = totalMs;
        finalSnapshot = {
          ...cur,
          elapsedMs: totalMs,
          effectiveSpeed,
          isSpeedLimited: false,
          isPlaying: false,
          isPaused: false,
        };
      } else {
        elapsedRef.current = 0;
      }

      if (reason !== 'NORMAL_COMPLETION') {
        sessionTokenRef.current += 1;
        lastRequestRef.current = null;
      }

      const cb = requestCallbacksRef.current;
      const matchesToken = cb.token === token;
      if (matchesToken) {
        requestCallbacksRef.current = { token: -1 };
      }

      if (!options?.skipStateUpdate) {
        if (shouldClearActive) {
          activeRef.current = null;
          setActive(null);
        } else if (finalSnapshot) {
          activeRef.current = finalSnapshot;
          setActive(finalSnapshot);
        }
      }

      if (options?.silent || !matchesToken) {
        return;
      }

      if (reason === 'TIMEOUT_FALLBACK' && typeof console !== 'undefined') {
        console.warn('[CutsceneWatchdog] Safe fallback finalized stalled presentation', {
          actionId: finalSnapshot?.actionId ?? null,
          sequenceId: finalSnapshot?.sequence.id ?? null,
          mode: finalSnapshot?.mode ?? null,
          speed: finalSnapshot?.speed ?? null,
        });
      }

      if (reason === 'NORMAL_COMPLETION') {
        cb.onComplete?.(reason);
        cb.onFinalize?.(reason);
        if (finalSnapshot) {
          globalCallbacksRef.current.onCutsceneComplete?.(finalSnapshot, reason);
        }
        globalCallbacksRef.current.onCutsceneFinalize?.(finalSnapshot, reason);
      } else {
        cb.onCancel?.(reason);
        cb.onFinalize?.(reason);
        if (finalSnapshot) {
          globalCallbacksRef.current.onCutsceneCancel?.(finalSnapshot, reason);
        }
        globalCallbacksRef.current.onCutsceneFinalize?.(finalSnapshot, reason);
      }
    },
    [stopRaf, stopWatchdog]
  );

  // Keep external speed synced seamlessly WITHOUT restarting the animation
  useEffect(() => {
    if (externalSpeed === undefined) return;
    setActive((prev) => {
      if (!prev || prev.speed === externalSpeed) return prev;
      const profile = resolveAnimationPlaybackProfile(prev.mode, externalSpeed);
      return {
        ...prev,
        speed: externalSpeed,
        effectiveSpeed: profile.effectiveSpeed,
        isSpeedLimited: profile.isSpeedLimited,
      };
    });
  }, [externalSpeed]);

  // R9: Normal/Quick mode changes apply to the NEXT animation sequence (never interrupting mid-play)
  useEffect(() => {
    if (externalMode === undefined) return;
    pendingModeRef.current = externalMode;
    setPendingMode((prev) => (prev === externalMode ? prev : externalMode));
  }, [externalMode]);

  // Pause-aware, speed-aware fallback watchdog (excludes explicit player pause & hidden tab time).
  const scheduleWatchdog = useCallback(
    (token: number, candidate: ActiveSkillCutsceneState | null) => {
      stopWatchdog();
      if (typeof window === 'undefined') return;
      if (
        !candidate ||
        !candidate.isPlaying ||
        candidate.isPaused ||
        externalPausedRef.current ||
        hiddenRef.current ||
        completedRef.current ||
        finalizedTokenRef.current === token
      ) {
        return;
      }
      const totalMs = getSequencePlaybackDurationMs(candidate.sequence, candidate.mode);
      const remainingMs = Math.max(0, totalMs - elapsedRef.current);
      const effectiveSpeed = resolveEffectiveAnimationSpeed(candidate.mode, candidate.speed);
      const timeoutMs = computeCutsceneWatchdogMs(remainingMs, effectiveSpeed);

      watchdogRef.current = window.setTimeout(() => {
        watchdogRef.current = null;
        if (
          token !== sessionTokenRef.current ||
          finalizedTokenRef.current === token ||
          completedRef.current
        ) {
          return;
        }
        const cur = activeRef.current;
        if (!cur || !cur.isPlaying || cur.isPaused || externalPausedRef.current || hiddenRef.current) {
          return;
        }
        const curTotalMs = getSequencePlaybackDurationMs(cur.sequence, cur.mode);
        if (elapsedRef.current >= curTotalMs) {
          finalizeCutscene(token, 'NORMAL_COMPLETION');
          return;
        }
        finalizeCutscene(token, 'TIMEOUT_FALLBACK');
      }, timeoutMs);
    },
    [finalizeCutscene, stopWatchdog]
  );

  // Visibility suspension so switching browser tabs pauses cleanly (and suspends watchdog)
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleVisibility = () => {
      hiddenRef.current = document.hidden;
      lastTsRef.current = null;
      if (document.hidden) {
        stopWatchdog();
      } else {
        scheduleWatchdog(sessionTokenRef.current, activeRef.current);
      }
    };
    hiddenRef.current = document.hidden;
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [scheduleWatchdog, stopWatchdog]);

  // Shared Presentation Clock rAF loop (applies effectiveSpeed EXACTLY ONCE)
  useEffect(() => {
    if (!active || !active.isPlaying || active.isPaused || externalPaused) {
      stopRaf();
      stopWatchdog();
      return;
    }

    const token = sessionTokenRef.current;
    scheduleWatchdog(token, active);

    const tick = (ts: number) => {
      if (token !== sessionTokenRef.current || completedRef.current) return;
      try {
        if (hiddenRef.current) {
          lastTsRef.current = null;
          sharedAdaptiveVfxMonitor.resetClock();
          rafRef.current = requestAnimationFrame(tick);
          return;
        }
        if (lastTsRef.current === null) {
          lastTsRef.current = ts;
        }
        const rawDeltaMs = Math.max(0, ts - lastTsRef.current);
        if (rawDeltaMs > 0) {
          sharedAdaptiveVfxMonitor.recordFrame(rawDeltaMs, ts);
        }
        const deltaMs = Math.min(80, rawDeltaMs);
        lastTsRef.current = ts;

        const cur = activeRef.current;
        if (!cur || !cur.isPlaying || cur.isPaused) {
          stopRaf();
          stopWatchdog();
          return;
        }

        const prevMs = elapsedRef.current;
        const totalMs = getSequencePlaybackDurationMs(cur.sequence, cur.mode);
        const effectiveSpeed = resolveEffectiveAnimationSpeed(cur.mode, cur.speed);
        const proposedNextMs = prevMs + deltaMs * effectiveSpeed;
        const nextMs = clampNextMsForCriticalEvents(
          cur.sequence,
          prevMs,
          proposedNextMs,
          cur.mode
        );

        const triggered = collectTriggeredTimelineEvents(
          cur.sequence,
          prevMs,
          Math.min(totalMs, nextMs),
          cur.mode
        );
        if (triggered.length > 0) {
          globalCallbacksRef.current.onCriticalEvent?.(triggered, cur);
        }

        if (nextMs >= totalMs) {
          finalizeCutscene(token, 'NORMAL_COMPLETION');
          return;
        }

        elapsedRef.current = nextMs;
        setActive((prev) => (prev ? { ...prev, elapsedMs: nextMs } : prev));
        rafRef.current = requestAnimationFrame(tick);
      } catch (err) {
        if (typeof console !== 'undefined') {
          console.warn('[CutsceneController] Presentation error caught; finalizing safely.', err);
        }
        finalizeCutscene(token, 'PRESENTATION_ERROR');
      }
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      stopRaf();
      stopWatchdog();
    };
  }, [
    active?.isPlaying,
    active?.isPaused,
    active?.sequence.id,
    active?.actionId,
    active?.mode,
    active?.speed,
    externalPaused,
    finalizeCutscene,
    scheduleWatchdog,
    stopRaf,
    stopWatchdog,
  ]);

  // Guaranteed cleanup on unmount
  useEffect(() => {
    return () => {
      const token = requestCallbacksRef.current.token;
      if (token >= 0 && activeRef.current && finalizedTokenRef.current !== token) {
        finalizeCutscene(token, 'SESSION_DISPOSAL', { skipStateUpdate: true });
      } else {
        sessionTokenRef.current += 1;
        stopRaf();
        stopWatchdog();
        requestCallbacksRef.current = { token: -1 };
      }
    };
  }, [finalizeCutscene, stopRaf, stopWatchdog]);

  const start = useCallback(
    (req: SkillCutsceneRequest) => {
      sessionTokenRef.current += 1;
      const token = sessionTokenRef.current;
      stopRaf();
      stopWatchdog();
      sharedAdaptiveVfxMonitor.resetClock();
      elapsedRef.current = 0;
      completedRef.current = false;
      finalizedTokenRef.current = -1;
      lastRequestRef.current = req;
      requestCallbacksRef.current = {
        token,
        onComplete: req.onComplete,
        onCancel: req.onCancel,
        onFinalize: req.onFinalize,
      };
      const initialSpeed = req.initialSpeed ?? externalSpeed ?? 1;
      const initialMode = req.initialMode ?? pendingModeRef.current ?? externalMode ?? 'normal';
      pendingModeRef.current = initialMode;
      setPendingMode(initialMode);
      const profile = resolveAnimationPlaybackProfile(initialMode, initialSpeed);
      const nextState: ActiveSkillCutsceneState = {
        sequence: req.sequence,
        actionId: req.actionId ?? `preview_${token}`,
        targetLabel: req.targetLabel ?? 'Enemy',
        targetAccentColor: req.targetAccentColor ?? '#D74444',
        targetVariant: req.targetVariant ?? 'front',
        targetBattleUnitId: req.targetBattleUnitId ?? null,
        targetRiderId: req.targetRiderId ?? null,
        targetSpriteAsset: req.targetSpriteAsset ?? null,
        targetPortraitAsset: req.targetPortraitAsset ?? null,
        targetIsDefeated: Boolean(req.targetIsDefeated),
        targetFacing: req.targetFacing,
        isDeveloperPreview: req.isDeveloperPreview,
        elapsedMs: 0,
        isPlaying: !req.startPaused,
        isPaused: Boolean(req.startPaused),
        speed: initialSpeed,
        mode: initialMode,
        effectiveSpeed: profile.effectiveSpeed,
        isSpeedLimited: profile.isSpeedLimited,
      };
      activeRef.current = nextState;
      setActive(nextState);
    },
    [externalMode, externalSpeed, stopRaf, stopWatchdog]
  );

  const replay = useCallback(() => {
    const req = lastRequestRef.current;
    const prev = activeRef.current;
    if (!req && !prev) return;
    sessionTokenRef.current += 1;
    const token = sessionTokenRef.current;
    stopRaf();
    stopWatchdog();
    sharedAdaptiveVfxMonitor.resetClock();
    elapsedRef.current = 0;
    completedRef.current = false;
    finalizedTokenRef.current = -1;
    const currentSpeed = prev?.speed ?? req?.initialSpeed ?? externalSpeed ?? 1;
    // R9: Replay is a new animation sequence, so it adopts any pending Normal/Quick change
    const nextMode = pendingModeRef.current ?? prev?.mode ?? req?.initialMode ?? externalMode ?? 'normal';
    const profile = resolveAnimationPlaybackProfile(nextMode, currentSpeed);
    const seq = prev?.sequence ?? req!.sequence;
    requestCallbacksRef.current = {
      token,
      onComplete: req?.onComplete,
      onCancel: req?.onCancel,
      onFinalize: req?.onFinalize,
    };
    const nextState: ActiveSkillCutsceneState = {
      sequence: seq,
      actionId: `replay_${token}`,
      targetLabel: prev?.targetLabel ?? req?.targetLabel ?? 'Enemy',
      targetAccentColor: prev?.targetAccentColor ?? req?.targetAccentColor ?? '#D74444',
      targetVariant: prev?.targetVariant ?? req?.targetVariant ?? 'front',
      targetBattleUnitId: prev?.targetBattleUnitId ?? req?.targetBattleUnitId ?? null,
      targetRiderId: prev?.targetRiderId ?? req?.targetRiderId ?? null,
      targetSpriteAsset: prev?.targetSpriteAsset ?? req?.targetSpriteAsset ?? null,
      targetPortraitAsset: prev?.targetPortraitAsset ?? req?.targetPortraitAsset ?? null,
      targetIsDefeated: prev?.targetIsDefeated ?? Boolean(req?.targetIsDefeated),
      targetFacing: prev?.targetFacing ?? req?.targetFacing,
      isDeveloperPreview: prev?.isDeveloperPreview ?? req?.isDeveloperPreview,
      elapsedMs: 0,
      isPlaying: true,
      isPaused: false,
      speed: currentSpeed,
      mode: nextMode,
      effectiveSpeed: profile.effectiveSpeed,
      isSpeedLimited: profile.isSpeedLimited,
    };
    activeRef.current = nextState;
    setActive(nextState);
  }, [externalMode, externalSpeed, stopRaf, stopWatchdog]);

  const setPaused = useCallback(
    (paused: boolean) => {
      lastTsRef.current = null;
      if (paused) {
        sharedAdaptiveVfxMonitor.resetClock();
        stopWatchdog();
      }
      setActive((prev) => (prev ? { ...prev, isPaused: paused } : prev));
    },
    [stopWatchdog]
  );

  const togglePause = useCallback(() => {
    lastTsRef.current = null;
    sharedAdaptiveVfxMonitor.resetClock();
    setActive((prev) => {
      if (!prev) return prev;
      const totalMs = getSequencePlaybackDurationMs(prev.sequence, prev.mode);
      if (!prev.isPlaying && prev.elapsedMs >= totalMs) {
        return prev;
      }
      const nextPaused = !prev.isPaused;
      if (nextPaused) stopWatchdog();
      return { ...prev, isPaused: nextPaused };
    });
  }, [stopWatchdog]);

  // R9: Speed changes apply live without restarting the animation
  const setSpeed = useCallback((speed: BattleSpeedMode) => {
    setActive((prev) => {
      if (!prev) return prev;
      const profile = resolveAnimationPlaybackProfile(prev.mode, speed);
      return {
        ...prev,
        speed,
        effectiveSpeed: profile.effectiveSpeed,
        isSpeedLimited: profile.isSpeedLimited,
      };
    });
  }, []);

  // R9: Normal/Quick changes apply to the NEXT animation sequence (never interrupting mid-play)
  const setMode = useCallback((mode: CinematicPlaybackMode) => {
    pendingModeRef.current = mode;
    setPendingMode((prev) => (prev === mode ? prev : mode));
  }, []);

  const seek = useCallback(
    (ms: number) => {
      sessionTokenRef.current += 1;
      stopRaf();
      stopWatchdog();
      completedRef.current = false;
      finalizedTokenRef.current = -1;
      setActive((prev) => {
        if (!prev) return prev;
        const totalMs = getSequencePlaybackDurationMs(prev.sequence, prev.mode);
        const clamped = Math.max(0, Math.min(totalMs, ms));
        elapsedRef.current = clamped;
        return { ...prev, elapsedMs: clamped, isPlaying: false };
      });
    },
    [stopRaf, stopWatchdog]
  );

  const cancel = useCallback(
    (reason: CutsceneCompletionReason = 'PLAYER_SKIP') => {
      const token = requestCallbacksRef.current.token;
      if (token >= 0 && finalizedTokenRef.current !== token) {
        finalizeCutscene(token, reason);
        return;
      }
      sessionTokenRef.current += 1;
      stopRaf();
      stopWatchdog();
      sharedAdaptiveVfxMonitor.resetClock();
      completedRef.current = true;
      elapsedRef.current = 0;
      requestCallbacksRef.current = { token: -1 };
      lastRequestRef.current = null;
      activeRef.current = null;
      setActive(null);
    },
    [finalizeCutscene, stopRaf, stopWatchdog]
  );

  const clear = useCallback(() => {
    const token = requestCallbacksRef.current.token;
    if (token >= 0 && activeRef.current && finalizedTokenRef.current !== token) {
      finalizeCutscene(token, 'SESSION_DISPOSAL', { silent: true });
      return;
    }
    sessionTokenRef.current += 1;
    stopRaf();
    stopWatchdog();
    sharedAdaptiveVfxMonitor.resetClock();
    completedRef.current = false;
    finalizedTokenRef.current = -1;
    elapsedRef.current = 0;
    requestCallbacksRef.current = { token: -1 };
    lastRequestRef.current = null;
    activeRef.current = null;
    setActive(null);
  }, [finalizeCutscene, stopRaf, stopWatchdog]);

  return {
    active,
    pendingMode,
    start,
    replay,
    setPaused,
    togglePause,
    setSpeed,
    setMode,
    seek,
    cancel,
    clear,
  };
}

// =============================================================================
// PHASE 04.9-A / 04.9-D: AUTHORITATIVE CINEMATIC ROUTER & COVERAGE REPORT
// =============================================================================

export type CinematicTier = 'S_SIGNATURE' | 'A_TEMPLATE' | 'B_FALLBACK';

export type CinematicActionKind =
  | 'BASIC_ATTACK'
  | 'ACTIVE_SKILL'
  | 'ULTIMATE_SKILL'
  | 'PASSIVE_SKILL'
  | 'COUNTERATTACK';

export interface CinematicUnitContext {
  readonly riderId: string | null | undefined;
  readonly displayName: string;
  readonly attribute?: string | null;
  readonly accentColor?: string | null;
  readonly secondaryColor?: string | null;
  readonly fullArtAsset?: string | null;
  readonly portraitAsset?: string | null;
  readonly hasSkillSheet?: boolean;
}

export interface CinematicRouteRequest {
  readonly sessionId?: string;
  readonly actionId?: string;
  readonly battleUnitId?: string;
  readonly side: 'player' | 'enemy';
  readonly riderId: string | null | undefined;
  readonly formId?: string | null;
  readonly skillId: string;
  readonly skillName: string;
  readonly skillType: CinematicActionKind;
  readonly targetBattleUnitId?: string | null;
  readonly mode: CinematicPlaybackMode;
  readonly requestedSpeed: BattleSpeedMode;
  readonly unitContext?: CinematicUnitContext | null;
  /** Set true when optional artwork/assets failed to load at runtime. */
  readonly assetsMissing?: boolean;
}

export interface CinematicRouteDecision {
  readonly tier: CinematicTier;
  readonly routeId: string;
  readonly riderId: string | null;
  readonly formId: string | null;
  readonly skillId: string;
  readonly skillType: CinematicActionKind;
  readonly side: 'player' | 'enemy';
  readonly cutsceneMode: SkillCutsceneMode;
  readonly usesDedicatedSignature: boolean;
  readonly usesGoldenFlame: boolean;
  readonly hasFullArt: boolean;
  readonly hasSkillSheet: boolean;
  readonly profile: AnimationPlaybackProfile;
  readonly baseDurationMs: number;
  readonly effectiveDurationMs: number;
  readonly palette: CutInPaletteConfig;
  readonly sequence: SkillAnimationSequence | null;
  readonly fallbackReason: string | null;
}

/** Element-authentic cut-in palettes (never leaks Kuuga crimson/gold onto other Riders). */
const ELEMENT_CUTIN_PALETTES: Readonly<Record<string, CutInPaletteConfig>> = {
  FIRE: {
    crimson: '#B83333',
    deepCrimson: '#5B1418',
    antiqueGold: '#D4B477',
    ivory: '#F5EFE0',
    charcoal: '#12151C',
  },
  WATER: {
    crimson: '#2B6CB0',
    deepCrimson: '#12263A',
    antiqueGold: '#7CC4FA',
    ivory: '#EDF5FC',
    charcoal: '#0E141D',
  },
  WIND: {
    crimson: '#2F855A',
    deepCrimson: '#122F27',
    antiqueGold: '#7AE2B3',
    ivory: '#EEFAF4',
    charcoal: '#0E1714',
  },
  LIGHTNING: {
    crimson: '#B7791F',
    deepCrimson: '#2A2310',
    antiqueGold: '#F6E05E',
    ivory: '#FCF9EA',
    charcoal: '#141418',
  },
  EARTH: {
    crimson: '#8C6239',
    deepCrimson: '#2A2118',
    antiqueGold: '#D1A973',
    ivory: '#F5EEE4',
    charcoal: '#151312',
  },
  LIGHT: {
    crimson: '#B89D5A',
    deepCrimson: '#2B281B',
    antiqueGold: '#F3E3AE',
    ivory: '#FCF9F0',
    charcoal: '#16171C',
  },
  DARK: {
    crimson: '#6B46C1',
    deepCrimson: '#201530',
    antiqueGold: '#B794F4',
    ivory: '#F3EEFC',
    charcoal: '#100E16',
  },
  ICE: {
    crimson: '#3B82A6',
    deepCrimson: '#162A38',
    antiqueGold: '#A5E3FA',
    ivory: '#F0FAFE',
    charcoal: '#10161B',
  },
};

const NEUTRAL_TEMPLATE_PALETTE: CutInPaletteConfig = {
  crimson: '#4A5D7A',
  deepCrimson: '#1B2230',
  antiqueGold: '#C7D5E5',
  ivory: '#F2F4F8',
  charcoal: '#101319',
};

export function resolveRiderCutInPalette(
  riderId: string | null | undefined,
  attribute?: string | null,
  accentColor?: string | null
): CutInPaletteConfig {
  if (riderId === KUUGA_SKILL_ANIMATION_CONFIG.riderId) {
    return DEFAULT_SIGNATURE_CUTIN_PALETTE;
  }
  const key = (attribute ?? '').toUpperCase().trim();
  const base = ELEMENT_CUTIN_PALETTES[key] ?? NEUTRAL_TEMPLATE_PALETTE;
  if (accentColor && /^#[0-9a-fA-F]{6}$/.test(accentColor)) {
    return { ...base, crimson: accentColor };
  }
  return base;
}

/** Form-specific override registry slot (ready for alternate Rider forms without modifying base). */
const FORM_SIGNATURE_SEQUENCE_OVERRIDES: Readonly<Record<string, SkillAnimationSequence>> = {};

function findSignatureSequence(
  riderId: string | null | undefined,
  formId: string | null | undefined,
  skillId: string | null | undefined,
  skillType: CinematicActionKind
): SkillAnimationSequence | null {
  if (!riderId || !skillId) return null;
  if (formId) {
    const override = FORM_SIGNATURE_SEQUENCE_OVERRIDES[`${riderId}:${formId}:${skillId}`];
    if (override) return override;
  }
  if (
    skillType === 'PASSIVE_SKILL' &&
    riderId === KUUGA_SKILL_ANIMATION_CONFIG.riderId &&
    skillId === KUUGA_ANCIENT_WARRIOR_PREVIEW_SEQUENCE.skillId
  ) {
    return KUUGA_ANCIENT_WARRIOR_PREVIEW_SEQUENCE;
  }
  return getSkillAnimationSequenceBySkillId(riderId, skillId);
}

/**
 * Builds an isolated A-TIER template SkillAnimationSequence for non-signature Riders.
 * NEVER uses Kuuga's sprite sheet, Mighty Kick art, or golden flame effects.
 */
export function buildTemplateSkillAnimationSequence(
  req: CinematicRouteRequest,
  palette: CutInPaletteConfig,
  cutsceneMode: SkillCutsceneMode
): SkillAnimationSequence {
  const isUltimate = req.skillType === 'ULTIMATE_SKILL';
  const isActive = req.skillType === 'ACTIVE_SKILL';
  const normalMs = isUltimate ? 2400 : isActive ? 1600 : req.skillType === 'PASSIVE_SKILL' ? 900 : 600;
  const quickMs = isUltimate ? 1100 : isActive ? 800 : req.skillType === 'PASSIVE_SKILL' ? 500 : 350;
  const cutInNormalMs = cutsceneMode === 'fullscreen' ? 760 : cutsceneMode === 'mini' ? 520 : 0;
  const cutInQuickMs = cutsceneMode === 'fullscreen' ? 360 : cutsceneMode === 'mini' ? 280 : 0;
  const riderId = req.riderId ?? 'generic';
  const skillSlot: SkillSlotKey = isUltimate
    ? 'ultimateSkill'
    : isActive
      ? 'activeSkill'
      : req.skillType === 'PASSIVE_SKILL'
        ? 'passiveSkill'
        : 'basicAttack';
  const s1End = Math.round(normalMs * 0.48);
  const s2End = Math.round(normalMs * 0.72);
  const q1 = Math.round(quickMs * 0.46);
  const q2 = Math.round(quickMs * 0.28);
  const movementProfile = classifyAttackMovementProfile(SKILL_BY_ID[req.skillId]);
  const shouldMove = movementProfile === 'MELEE_APPROACH';
  const approachMid = shouldMove ? (isUltimate || isActive ? 0.14 : 0.08) : 0;
  const approachPeak = shouldMove ? (isUltimate || isActive ? 0.18 : 0.1) : 0;

  return {
    id: `tpl_${riderId}_${req.skillId}`,
    riderId,
    formId: req.formId ?? `form_${riderId}_base`,
    skillId: req.skillId,
    skillSlot,
    skillName: req.skillName,
    cutsceneMode,
    presentation: {
      tier: isUltimate ? 'signature_cutin' : isActive ? 'compact_title' : req.skillType === 'PASSIVE_SKILL' ? 'passive_notice' : 'none',
      showBanner: cutsceneMode !== 'inline',
      bannerDurationMs: cutInNormalMs,
      bannerStyle: isUltimate ? 'cutin' : isActive ? 'compact_title' : req.skillType === 'PASSIVE_SKILL' ? 'passive_notice' : 'none',
      accentColor: palette.antiqueGold,
      secondaryColor: palette.ivory,
    },
    previewDurationMs: normalMs,
    quickDurationMs: quickMs,
    frameOrder: [1],
    cutIn:
      cutsceneMode !== 'inline'
        ? {
            startMs: 0,
            durationMs: cutInNormalMs,
            quickDurationMs: cutInQuickMs,
            skillName: req.skillName,
            subtitle: req.unitContext?.displayName ?? req.riderId ?? '',
            accentColor: palette.crimson,
            secondaryColor: palette.antiqueGold,
            palette,
          }
        : null,
    impactStepIndex: 1,
    fitsAuthoritativeCombatWindow: cutsceneMode === 'inline',
    timingCompatibilityNote: `A-tier template presentation (${normalMs}ms Normal / ${quickMs}ms Quick). Combat damage remains authoritative in CombatSession.`,
    steps: [
      {
        frame: 1,
        startMs: 0,
        endMs: s1End,
        quickDurationMs: q1,
        dxStart: 0,
        dxEnd: approachMid,
        dyStart: 0,
        dyEnd: 0,
        easing: 'easeOutCubic',
        phaseLabel: shouldMove ? 'APPROACH' : 'CHANNEL',
        camZoomStart: 1.0,
        camZoomEnd: cutsceneMode === 'fullscreen' ? 1.18 : cutsceneMode === 'mini' ? 1.1 : 1.0,
        aura: 'none',
        impact: 'none',
      },
      {
        frame: 1,
        startMs: s1End,
        endMs: s2End,
        quickDurationMs: q2,
        dxStart: approachMid,
        dxEnd: approachPeak,
        dyStart: 0,
        dyEnd: 0,
        easing: 'easeOutExpo',
        phaseLabel: 'IMPACT',
        camZoomStart: cutsceneMode === 'fullscreen' ? 1.18 : cutsceneMode === 'mini' ? 1.1 : 1.0,
        camZoomEnd: cutsceneMode === 'fullscreen' ? 1.24 : cutsceneMode === 'mini' ? 1.14 : 1.0,
        aura: 'none',
        impact: isUltimate ? 'kick_explosion' : isActive ? 'punch_flash' : 'none',
        impactFlash: isUltimate || isActive,
        cameraShake: isUltimate ? 'heavy' : isActive ? 'light' : 'micro',
      },
      {
        frame: 1,
        startMs: s2End,
        endMs: normalMs,
        quickDurationMs: quickMs - q1 - q2,
        dxStart: approachPeak,
        dxEnd: 0,
        dyStart: 0,
        dyEnd: 0,
        easing: 'easeOutCubic',
        phaseLabel: 'RECOVERY',
        camZoomStart: cutsceneMode === 'fullscreen' ? 1.24 : cutsceneMode === 'mini' ? 1.14 : 1.0,
        camZoomEnd: 1.0,
        aura: 'none',
        impact: 'none',
      },
    ],
  };
}

/**
 * Pure, deterministic Phase 04.9-A Cinematic Router.
 *
 * Guarantees every supported combat action resolves to a safe presentation route:
 *  - S_SIGNATURE: Dedicated character-specific cinematic (e.g., Kuuga R1–R9).
 *  - A_TEMPLATE: Compatible Rider template with own palette/art (zero Kuuga leak).
 *  - B_FALLBACK: Safe generic inline presentation when assets/rider data are missing.
 */
export function resolveCinematicRoute(req: CinematicRouteRequest): CinematicRouteDecision {
  const profile = resolveAnimationPlaybackProfile(req.mode, req.requestedSpeed);
  const riderId = req.riderId ?? null;
  const formId = req.formId ?? null;
  const palette = resolveRiderCutInPalette(
    riderId,
    req.unitContext?.attribute,
    req.unitContext?.accentColor
  );

  // 1. S-TIER: Dedicated signature sequence (player side only unless enemy shares same signature)
  const signatureSeq = !req.assetsMissing
    ? findSignatureSequence(riderId, formId, req.skillId, req.skillType)
    : null;
  if (signatureSeq && req.side === 'player') {
    const baseDurationMs = getSequencePlaybackDurationMs(signatureSeq, req.mode);
    const effectiveDurationMs = getSequenceEffectiveDurationMs(
      signatureSeq,
      req.mode,
      req.requestedSpeed
    );
    const cutsceneMode: SkillCutsceneMode =
      req.skillType === 'BASIC_ATTACK' ? 'inline' : signatureSeq.cutsceneMode;
    return {
      tier: 'S_SIGNATURE',
      routeId: signatureSeq.id,
      riderId,
      formId: signatureSeq.formId ?? formId,
      skillId: req.skillId,
      skillType: req.skillType,
      side: req.side,
      cutsceneMode,
      usesDedicatedSignature: true,
      usesGoldenFlame: riderId === KUUGA_SKILL_ANIMATION_CONFIG.riderId,
      hasFullArt: true,
      hasSkillSheet: riderId === KUUGA_SKILL_ANIMATION_CONFIG.riderId,
      profile,
      baseDurationMs,
      effectiveDurationMs,
      palette: signatureSeq.cutIn?.palette ?? palette,
      sequence: signatureSeq,
      fallbackReason: null,
    };
  }

  // 2. A-TIER: Compatible Rider with existing artwork/palette (no Kuuga sheet or golden flame)
  const hasAnyArt =
    !req.assetsMissing &&
    Boolean(riderId) &&
    Boolean(req.unitContext?.fullArtAsset || req.unitContext?.portraitAsset);
  if (riderId && hasAnyArt) {
    // Keep Basic, Passive, Counterattack, and standard Enemy actions inline for crisp tempo.
    // Player Active -> mini cut-in; Player Ultimate -> fullscreen cut-in; Enemy Ultimate -> mini.
    let cutsceneMode: SkillCutsceneMode = 'inline';
    if (req.side === 'player') {
      if (req.skillType === 'ULTIMATE_SKILL') cutsceneMode = 'fullscreen';
      else if (req.skillType === 'ACTIVE_SKILL') cutsceneMode = 'mini';
    } else if (req.skillType === 'ULTIMATE_SKILL') {
      cutsceneMode = 'mini';
    }

    const templateSeq = buildTemplateSkillAnimationSequence(req, palette, cutsceneMode);
    const baseDurationMs = getSequencePlaybackDurationMs(templateSeq, req.mode);
    const effectiveDurationMs = getSequenceEffectiveDurationMs(
      templateSeq,
      req.mode,
      req.requestedSpeed
    );

    return {
      tier: 'A_TEMPLATE',
      routeId: templateSeq.id,
      riderId,
      formId,
      skillId: req.skillId,
      skillType: req.skillType,
      side: req.side,
      cutsceneMode,
      usesDedicatedSignature: false,
      usesGoldenFlame: false,
      hasFullArt: Boolean(req.unitContext?.fullArtAsset),
      hasSkillSheet: false,
      profile,
      baseDurationMs,
      effectiveDurationMs,
      palette,
      sequence: templateSeq,
      fallbackReason: null,
    };
  }

  // 3. B-TIER: Safe generic inline fallback (never stalls combat; never misclassified as signature)
  const fallbackNormalMs =
    req.skillType === 'ULTIMATE_SKILL' ? 900 : req.skillType === 'ACTIVE_SKILL' ? 600 : 500;
  const fallbackQuickMs =
    req.skillType === 'ULTIMATE_SKILL' ? 500 : req.skillType === 'ACTIVE_SKILL' ? 400 : 320;
  const baseDurationMs = req.mode === 'quick' ? fallbackQuickMs : fallbackNormalMs;
  const effectiveDurationMs = Math.max(1, Math.round(baseDurationMs / profile.effectiveSpeed));
  const fallbackReason = req.assetsMissing
    ? 'OPTIONAL_ASSETS_MISSING'
    : !riderId
      ? 'NO_RIDER_ID'
      : 'NO_DEDICATED_ANIMATION_OR_ART';

  return {
    tier: 'B_FALLBACK',
    routeId: `fallback_${req.skillType.toLowerCase()}`,
    riderId,
    formId,
    skillId: req.skillId,
    skillType: req.skillType,
    side: req.side,
    cutsceneMode: 'inline',
    usesDedicatedSignature: false,
    usesGoldenFlame: false,
    hasFullArt: false,
    hasSkillSheet: false,
    profile,
    baseDurationMs,
    effectiveDurationMs,
    palette,
    sequence: null,
    fallbackReason,
  };
}

export interface CinematicCoverageEntry {
  readonly riderId: string;
  readonly riderName: string;
  readonly formId: string | null;
  readonly skillId: string;
  readonly skillName: string;
  readonly skillType: CinematicActionKind;
  readonly tier: CinematicTier;
  readonly cutsceneMode: SkillCutsceneMode;
  readonly usesGoldenFlame: boolean;
  readonly normal1xMs: number;
  readonly normal2xMs: number;
  readonly quick1xMs: number;
  readonly quick2xMs: number;
  readonly quick2xEffectiveSpeed: number;
  readonly quick2xSpeedLimited: boolean;
  readonly fallbackReason: string | null;
}

export interface CinematicCoverageReport {
  readonly totalRiders: number;
  readonly totalSkills: number;
  readonly totalConfigurations: number;
  readonly signatureCount: number;
  readonly templateCount: number;
  readonly fallbackCount: number;
  readonly entries: readonly CinematicCoverageEntry[];
}

export function buildCinematicCoverageReport(
  riders: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly attribute?: string;
    readonly assets?: { readonly fullArt?: string; readonly portrait?: string };
  }>,
  skills: ReadonlyArray<{
    readonly skillId: string;
    readonly riderId: string;
    readonly formId?: string | null;
    readonly skillName: string;
    readonly skillType: CinematicActionKind;
  }>
): CinematicCoverageReport {
  const riderMap = new Map(riders.map((r) => [r.id, r]));
  let signatureCount = 0;
  let templateCount = 0;
  let fallbackCount = 0;

  const entries: CinematicCoverageEntry[] = skills.map((skill) => {
    const rider = riderMap.get(skill.riderId);
    const unitContext: CinematicUnitContext = {
      riderId: skill.riderId,
      displayName: rider?.name ?? skill.riderId,
      attribute: rider?.attribute ?? null,
      fullArtAsset: rider?.assets?.fullArt ?? null,
      portraitAsset: rider?.assets?.portrait ?? null,
      hasSkillSheet: skill.riderId === KUUGA_SKILL_ANIMATION_CONFIG.riderId,
    };
    const n1 = resolveCinematicRoute({
      side: 'player',
      riderId: skill.riderId,
      formId: skill.formId ?? null,
      skillId: skill.skillId,
      skillName: skill.skillName,
      skillType: skill.skillType,
      mode: 'normal',
      requestedSpeed: 1,
      unitContext,
    });
    const n2 = resolveCinematicRoute({
      side: 'player',
      riderId: skill.riderId,
      formId: skill.formId ?? null,
      skillId: skill.skillId,
      skillName: skill.skillName,
      skillType: skill.skillType,
      mode: 'normal',
      requestedSpeed: 2,
      unitContext,
    });
    const q1 = resolveCinematicRoute({
      side: 'player',
      riderId: skill.riderId,
      formId: skill.formId ?? null,
      skillId: skill.skillId,
      skillName: skill.skillName,
      skillType: skill.skillType,
      mode: 'quick',
      requestedSpeed: 1,
      unitContext,
    });
    const q2 = resolveCinematicRoute({
      side: 'player',
      riderId: skill.riderId,
      formId: skill.formId ?? null,
      skillId: skill.skillId,
      skillName: skill.skillName,
      skillType: skill.skillType,
      mode: 'quick',
      requestedSpeed: 2,
      unitContext,
    });

    if (n1.tier === 'S_SIGNATURE') signatureCount += 1;
    else if (n1.tier === 'A_TEMPLATE') templateCount += 1;
    else fallbackCount += 1;

    return {
      riderId: skill.riderId,
      riderName: rider?.name ?? skill.riderId,
      formId: skill.formId ?? null,
      skillId: skill.skillId,
      skillName: skill.skillName,
      skillType: skill.skillType,
      tier: n1.tier,
      cutsceneMode: n1.cutsceneMode,
      usesGoldenFlame: n1.usesGoldenFlame,
      normal1xMs: n1.effectiveDurationMs,
      normal2xMs: n2.effectiveDurationMs,
      quick1xMs: q1.effectiveDurationMs,
      quick2xMs: q2.effectiveDurationMs,
      quick2xEffectiveSpeed: q2.profile.effectiveSpeed,
      quick2xSpeedLimited: q2.profile.isSpeedLimited,
      fallbackReason: n1.fallbackReason,
    };
  });

  return {
    totalRiders: riders.length,
    totalSkills: skills.length,
    totalConfigurations: entries.length * 4,
    signatureCount,
    templateCount,
    fallbackCount,
    entries,
  };
}

// =============================================================================
// PHASE 05.8-F — AUTHORITATIVE MONSTER ASSET & ANIMATION REGISTRY
// =============================================================================

/** Universal 1-based 4×4 sprite sheet pose identifiers (row-major 01..16). */
export const MONSTER_POSE_FRAMES = Object.freeze({
  NEUTRAL_IDLE: 1,
  ALT_IDLE: 2,
  RUN_A: 3,
  RUN_B: 4,
  BASIC_ANTICIPATION: 5,
  BASIC_IMPACT: 6,
  BASIC_FOLLOW_THROUGH: 7,
  BASIC_RECOVERY: 8,
  ACTIVE_CHARGE: 9,
  ACTIVE_RELEASE: 10,
  ACTIVE_RECOVERY: 11,
  HIT_REACTION: 12,
  ULTIMATE_ANTICIPATION: 13,
  ULTIMATE_RELEASE: 14,
  ULTIMATE_RECOVERY: 15,
  DEFEAT: 16,
} as const);

export type MonsterThemeId = 'sonic' | 'web' | 'mystic' | 'armor' | 'none';

export interface MonsterAnimationConfig {
  readonly monsterId: string;
  readonly displayName: string;
  /** Role badge for campaign documentation (mini-boss / chapter boss / normal archetype). */
  readonly role: 'mini_boss' | 'chapter_boss' | 'enemy';
  /** Attack delivery style used for live battlefield movement classification. */
  readonly attackRange?: 'melee' | 'ranged';
  /** Target visual body height relative to Standard Rider (1.0 = 100%). */
  readonly targetHeightRatio: number;
  /** Approved 4×4 RGBA master sprite sheet config (reuses SpriteSheetGridConfig). */
  readonly sheet: SpriteSheetGridConfig;
  /** Optional static master portrait artwork (RGBA PNG). */
  readonly portraitAsset: string | null;
  /** Default enemy orientation ('left' for enemies). */
  readonly facing: 'left' | 'right';
  /** Natural idle toggle period in ms (independent of battle speed). */
  readonly idleFramePeriodMs: number;
  /** Separate VFX theme layered independently from the character sprite. */
  readonly vfxTheme: MonsterThemeId;
  /** True when pose 14 (Ultimate Release) features airborne elevation. */
  readonly airborneUltimate: boolean;
  /** Measured airborne vertical lift ratio relative to canvasPx during Ultimate Release. */
  readonly ultimateLiftRatio: number;
  /** Authoritative Chapter enemy IDs mapped to this monster sprite sheet. */
  readonly matchEnemyIds: readonly string[];
  /** Optional substring patterns matching spawned stage/wave enemy IDs for this archetype. */
  readonly matchEnemyIdTokens?: readonly string[];
}

export const MONSTER_ASSET_PATHS = Object.freeze({
  ancientGruntSheet: '/assets/aistudio/1F58C159-D244-4E8A-B631-BFC8B63EE858_9376067b.png',
  mantisStalkerSheet: '/assets/aistudio/D8665D94-3E9E-403A-AF29-9C342B0B4413_d1f979ab.png',
  beetleGuardianSheet: '/assets/aistudio/1D32A616-15C4-4456-A6AA-E55A7D8ADEE0_6cf6aa44.png',
  mothShamanSheet: '/assets/aistudio/8A4DD3BA-701A-4711-92CB-8DDA87817161_bf9d8f78.png',
  batSheet: '/assets/aistudio/A8550BAA-024E-4B40-8FE4-2A524769EB84_01e24f49.png',
  batPortrait: '/assets/aistudio/21CF5E22-0C8D-475C-A015-D1037004DC14_637f7abe.png',
  spiderSheet: '/assets/aistudio/8B47A5CA-D7A0-4F3B-B26E-5003FEB4A5B4_bb5c1ba6.png',
  spiderPortrait: '/assets/aistudio/050B7477-EF0A-400C-9637-910C6000501D_90c39a43.png',
} as const);

/** Universal Character Scale hard lock (Phase 05.9-B): all Riders, monsters, elites & bosses share 100% idle height. */
export const UNIVERSAL_CHARACTER_SCALE_RATIO = 1.0 as const;
/** Standard Rider visible body height fraction inside a 256×256 cell (Kuuga idle reference). */
export const STANDARD_RIDER_VISIBLE_BODY_RATIO = 0.7871 as const;

/**
 * Pixel-verified 4×4 master sprite sheet for Ancient Grunt (1024×1024 RGBA, 256×256 cells).
 * Frame #01 visible body height = 202/256 (0.7891). Universal 100% Rider idle height (0.7871):
 * renderScale = 0.7871 / 0.7891 ≈ 0.998.
 */
export const ANCIENT_GRUNT_SHEET_CONFIG: SpriteSheetGridConfig = Object.freeze({
  assetPath: MONSTER_ASSET_PATHS.ancientGruntSheet,
  sheetWidth: 1024,
  sheetHeight: 1024,
  columns: 4,
  rows: 4,
  frameWidth: 256,
  frameHeight: 256,
  baselineY: 246,
  anchorX: 0.509,
  renderScale: 0.998,
  targetAnchorY: 0.90625,
  frameBaselines: Object.freeze({
    1: 246,
    2: 246,
    3: 245,
    4: 245,
    5: 246,
    6: 244,
    7: 245,
    8: 247,
    9: 246,
    10: 242,
    11: 245,
    12: 246,
    13: 247,
    14: 245,
    15: 244,
    16: 248,
  }),
  frameAnchorsX: Object.freeze({
    1: 0.509,
    2: 0.51,
    3: 0.5,
    4: 0.503,
    5: 0.5,
    6: 0.469,
    7: 0.488,
    8: 0.508,
    9: 0.485,
    10: 0.468,
    11: 0.487,
    12: 0.491,
    13: 0.494,
    14: 0.435,
    15: 0.543,
    16: 0.534,
  }),
});

/**
 * Pixel-verified 4×4 master sprite sheet for Mantis Stalker (1024×1024 RGBA, 256×256 cells).
 * Dual curved forearm blades verified intact across all 16 poses; zero edge clipping.
 * Frame #01 visible body height = 211/256 (0.8242). Universal 100% Rider idle height (0.7871):
 * renderScale = 0.7871 / 0.8242 ≈ 0.955.
 */
export const MANTIS_STALKER_SHEET_CONFIG: SpriteSheetGridConfig = Object.freeze({
  assetPath: MONSTER_ASSET_PATHS.mantisStalkerSheet,
  sheetWidth: 1024,
  sheetHeight: 1024,
  columns: 4,
  rows: 4,
  frameWidth: 256,
  frameHeight: 256,
  baselineY: 245,
  anchorX: 0.492,
  renderScale: 0.955,
  targetAnchorY: 0.90625,
  frameBaselines: Object.freeze({
    1: 245,
    2: 245,
    3: 238,
    4: 236,
    5: 243,
    6: 243,
    7: 243,
    8: 243,
    9: 240,
    10: 240,
    11: 242,
    12: 244,
    13: 244,
    14: 235,
    15: 242,
    16: 243,
  }),
  frameAnchorsX: Object.freeze({
    1: 0.492,
    2: 0.504,
    3: 0.497,
    4: 0.49,
    5: 0.466,
    6: 0.54,
    7: 0.59,
    8: 0.491,
    9: 0.487,
    10: 0.502,
    11: 0.526,
    12: 0.53,
    13: 0.508,
    14: 0.532,
    15: 0.523,
    16: 0.444,
  }),
});

/**
 * Pixel-verified 4×4 master sprite sheet for Beetle Guardian (1024×1024 RGBA, 256×256 cells).
 * Frame #01 visible body height = 224/256 (0.8750). Universal 100% Rider idle height (0.7871):
 * renderScale = 0.7871 / 0.8750 ≈ 0.900.
 */
export const BEETLE_GUARDIAN_SHEET_CONFIG: SpriteSheetGridConfig = Object.freeze({
  assetPath: MONSTER_ASSET_PATHS.beetleGuardianSheet,
  sheetWidth: 1024,
  sheetHeight: 1024,
  columns: 4,
  rows: 4,
  frameWidth: 256,
  frameHeight: 256,
  baselineY: 246,
  anchorX: 0.495,
  renderScale: 0.9,
  targetAnchorY: 0.90625,
  frameBaselines: Object.freeze({
    1: 246,
    2: 246,
    3: 245,
    4: 245,
    5: 246,
    6: 244,
    7: 245,
    8: 246,
    9: 247,
    10: 240,
    11: 247,
    12: 247,
    13: 247,
    14: 244,
    15: 241,
    16: 247,
  }),
  frameAnchorsX: Object.freeze({
    1: 0.495,
    2: 0.51,
    3: 0.526,
    4: 0.522,
    5: 0.524,
    6: 0.531,
    7: 0.533,
    8: 0.499,
    9: 0.5,
    10: 0.484,
    11: 0.499,
    12: 0.54,
    13: 0.52,
    14: 0.492,
    15: 0.5,
    16: 0.448,
  }),
});

/**
 * Pixel-verified 4×4 master sprite sheet for Moth Shaman (1024×1024 RGBA, 256×256 cells).
 * Frame #01 visible body height = 214/256 (0.8359). Universal 100% Rider idle height (0.7871):
 * renderScale = 0.7871 / 0.8359 ≈ 0.942.
 */
export const MOTH_SHAMAN_SHEET_CONFIG: SpriteSheetGridConfig = Object.freeze({
  assetPath: MONSTER_ASSET_PATHS.mothShamanSheet,
  sheetWidth: 1024,
  sheetHeight: 1024,
  columns: 4,
  rows: 4,
  frameWidth: 256,
  frameHeight: 256,
  baselineY: 242,
  anchorX: 0.508,
  renderScale: 0.942,
  targetAnchorY: 0.90625,
  frameBaselines: Object.freeze({
    1: 242,
    2: 242,
    3: 240,
    4: 240,
    5: 241,
    6: 240,
    7: 239,
    8: 241,
    9: 239,
    10: 241,
    11: 241,
    12: 241,
    13: 241,
    14: 240,
    15: 240,
    16: 241,
  }),
  frameAnchorsX: Object.freeze({
    1: 0.508,
    2: 0.513,
    3: 0.518,
    4: 0.519,
    5: 0.499,
    6: 0.577,
    7: 0.59,
    8: 0.553,
    9: 0.52,
    10: 0.572,
    11: 0.541,
    12: 0.527,
    13: 0.534,
    14: 0.571,
    15: 0.487,
    16: 0.498,
  }),
});

/**
 * Pixel-verified 4×4 master sprite sheet for Bat Monster (1024×1024 RGBA, 256×256 cells).
 * Frame #01 visible body height = 227/256 (0.8867). Universal 100% Rider idle height (0.7871):
 * renderScale = 0.7871 / 0.8867 ≈ 0.888.
 */
export const BAT_MONSTER_SHEET_CONFIG: SpriteSheetGridConfig = Object.freeze({
  assetPath: MONSTER_ASSET_PATHS.batSheet,
  sheetWidth: 1024,
  sheetHeight: 1024,
  columns: 4,
  rows: 4,
  frameWidth: 256,
  frameHeight: 256,
  baselineY: 249,
  anchorX: 0.504,
  renderScale: 0.888,
  targetAnchorY: 0.90625,
  frameBaselines: Object.freeze({
    1: 249,
    2: 249,
    3: 239,
    4: 243,
    5: 247,
    6: 246,
    7: 247,
    8: 249,
    9: 247,
    10: 247,
    11: 247,
    12: 248,
    13: 245,
    14: 240,
    15: 244,
    16: 240,
  }),
  frameAnchorsX: Object.freeze({
    1: 0.504,
    2: 0.514,
    3: 0.518,
    4: 0.549,
    5: 0.52,
    6: 0.551,
    7: 0.588,
    8: 0.51,
    9: 0.516,
    10: 0.51,
    11: 0.514,
    12: 0.488,
    13: 0.531,
    14: 0.502,
    15: 0.521,
    16: 0.504,
  }),
});

/**
 * Pixel-verified 4×4 master sprite sheet for Spider Boss (1024×1024 RGBA, 256×256 cells).
 * Frame #01 visible body height = 230/256 (0.8984). Universal 100% Rider idle height (0.7871):
 * renderScale = 0.7871 / 0.8984 ≈ 0.876.
 */
export const SPIDER_BOSS_SHEET_CONFIG: SpriteSheetGridConfig = Object.freeze({
  assetPath: MONSTER_ASSET_PATHS.spiderSheet,
  sheetWidth: 1024,
  sheetHeight: 1024,
  columns: 4,
  rows: 4,
  frameWidth: 256,
  frameHeight: 256,
  baselineY: 249,
  anchorX: 0.508,
  renderScale: 0.876,
  targetAnchorY: 0.90625,
  frameBaselines: Object.freeze({
    1: 249,
    2: 249,
    3: 247,
    4: 246,
    5: 247,
    6: 246,
    7: 246,
    8: 248,
    9: 248,
    10: 247,
    11: 248,
    12: 249,
    13: 248,
    14: 245,
    15: 247,
    16: 246,
  }),
  frameAnchorsX: Object.freeze({
    1: 0.508,
    2: 0.5,
    3: 0.492,
    4: 0.529,
    5: 0.516,
    6: 0.602,
    7: 0.613,
    8: 0.506,
    9: 0.504,
    10: 0.561,
    11: 0.504,
    12: 0.512,
    13: 0.502,
    14: 0.613,
    15: 0.473,
    16: 0.555,
  }),
});

export const ANCIENT_GRUNT_ANIMATION_CONFIG: MonsterAnimationConfig = Object.freeze({
  monsterId: 'monster_ancient_grunt',
  displayName: 'Ancient Grunt',
  role: 'enemy',
  attackRange: 'melee',
  targetHeightRatio: UNIVERSAL_CHARACTER_SCALE_RATIO,
  sheet: ANCIENT_GRUNT_SHEET_CONFIG,
  portraitAsset: null,
  facing: 'left',
  idleFramePeriodMs: 800,
  vfxTheme: 'none',
  airborneUltimate: false,
  ultimateLiftRatio: 0,
  matchEnemyIds: Object.freeze([]),
  matchEnemyIdTokens: Object.freeze(['ancient_grunt']),
});

export const MANTIS_STALKER_ANIMATION_CONFIG: MonsterAnimationConfig = Object.freeze({
  monsterId: 'monster_mantis_stalker',
  displayName: 'Mantis Stalker',
  role: 'enemy',
  attackRange: 'melee',
  targetHeightRatio: UNIVERSAL_CHARACTER_SCALE_RATIO,
  sheet: MANTIS_STALKER_SHEET_CONFIG,
  portraitAsset: null,
  facing: 'left',
  idleFramePeriodMs: 560,
  vfxTheme: 'none',
  airborneUltimate: false,
  ultimateLiftRatio: 0,
  matchEnemyIds: Object.freeze([]),
  matchEnemyIdTokens: Object.freeze(['mantis_stalker']),
});

export const BEETLE_GUARDIAN_ANIMATION_CONFIG: MonsterAnimationConfig = Object.freeze({
  monsterId: 'monster_beetle_guardian',
  displayName: 'Beetle Guardian',
  role: 'enemy',
  attackRange: 'melee',
  targetHeightRatio: UNIVERSAL_CHARACTER_SCALE_RATIO,
  sheet: BEETLE_GUARDIAN_SHEET_CONFIG,
  portraitAsset: null,
  facing: 'left',
  idleFramePeriodMs: 900,
  vfxTheme: 'armor',
  airborneUltimate: false,
  ultimateLiftRatio: 0,
  matchEnemyIds: Object.freeze([]),
  matchEnemyIdTokens: Object.freeze(['beetle_guardian']),
});

export const MOTH_SHAMAN_ANIMATION_CONFIG: MonsterAnimationConfig = Object.freeze({
  monsterId: 'monster_moth_shaman',
  displayName: 'Moth Shaman',
  role: 'enemy',
  attackRange: 'ranged',
  targetHeightRatio: UNIVERSAL_CHARACTER_SCALE_RATIO,
  sheet: MOTH_SHAMAN_SHEET_CONFIG,
  portraitAsset: null,
  facing: 'left',
  idleFramePeriodMs: 620,
  vfxTheme: 'mystic',
  airborneUltimate: false,
  ultimateLiftRatio: 0,
  matchEnemyIds: Object.freeze([]),
  matchEnemyIdTokens: Object.freeze(['moth_shaman']),
});

export const BAT_MONSTER_ANIMATION_CONFIG: MonsterAnimationConfig = Object.freeze({
  monsterId: 'monster_bat_man',
  displayName: 'Bat Monster',
  role: 'mini_boss',
  attackRange: 'melee',
  targetHeightRatio: UNIVERSAL_CHARACTER_SCALE_RATIO,
  sheet: BAT_MONSTER_SHEET_CONFIG,
  portraitAsset: MONSTER_ASSET_PATHS.batPortrait,
  facing: 'left',
  idleFramePeriodMs: 650,
  vfxTheme: 'sonic',
  airborneUltimate: true,
  ultimateLiftRatio: 0.14,
  matchEnemyIds: Object.freeze(['ch01_02_w2_shield']),
});

export const SPIDER_BOSS_ANIMATION_CONFIG: MonsterAnimationConfig = Object.freeze({
  monsterId: 'monster_spider_boss',
  displayName: 'Spider Boss',
  role: 'chapter_boss',
  attackRange: 'melee',
  targetHeightRatio: UNIVERSAL_CHARACTER_SCALE_RATIO,
  sheet: SPIDER_BOSS_SHEET_CONFIG,
  portraitAsset: MONSTER_ASSET_PATHS.spiderPortrait,
  facing: 'left',
  idleFramePeriodMs: 850,
  vfxTheme: 'web',
  airborneUltimate: false,
  ultimateLiftRatio: 0,
  matchEnemyIds: Object.freeze(['ch01_03_boss_sanctum_warden']),
});

export const MONSTER_ANIMATION_REGISTRY: Readonly<Record<string, MonsterAnimationConfig>> =
  Object.freeze({
    [ANCIENT_GRUNT_ANIMATION_CONFIG.monsterId]: ANCIENT_GRUNT_ANIMATION_CONFIG,
    [MANTIS_STALKER_ANIMATION_CONFIG.monsterId]: MANTIS_STALKER_ANIMATION_CONFIG,
    [BEETLE_GUARDIAN_ANIMATION_CONFIG.monsterId]: BEETLE_GUARDIAN_ANIMATION_CONFIG,
    [MOTH_SHAMAN_ANIMATION_CONFIG.monsterId]: MOTH_SHAMAN_ANIMATION_CONFIG,
    [BAT_MONSTER_ANIMATION_CONFIG.monsterId]: BAT_MONSTER_ANIMATION_CONFIG,
    [SPIDER_BOSS_ANIMATION_CONFIG.monsterId]: SPIDER_BOSS_ANIMATION_CONFIG,
  });

export function getMonsterAnimationConfigByEnemyId(
  enemyId: string | null | undefined,
  spriteAsset?: string | null
): MonsterAnimationConfig | null {
  if (!enemyId && !spriteAsset) return null;
  for (const cfg of Object.values(MONSTER_ANIMATION_REGISTRY)) {
    if (enemyId && cfg.matchEnemyIds.includes(enemyId)) {
      return cfg;
    }
    if (spriteAsset && cfg.sheet.assetPath === spriteAsset) {
      return cfg;
    }
    if (enemyId && cfg.matchEnemyIdTokens?.some((token) => enemyId.includes(token))) {
      return cfg;
    }
  }
  return null;
}

export interface MonsterAnimationValidationResult {
  readonly valid: boolean;
  readonly errors: readonly string[];
}

export interface MonsterFrameSourceRect {
  readonly frameIndex: number;
  readonly col: number;
  readonly row: number;
  readonly srcX: number;
  readonly srcY: number;
  readonly srcWidth: number;
  readonly srcHeight: number;
  readonly baselineY: number;
  readonly anchorX: number;
}

/** Resolves exact 1-based frame source coordinates inside a 4x4 monster sprite sheet. */
export function getMonsterFrameSourceRect(
  cfg: MonsterAnimationConfig,
  frameIndex: number,
  naturalWidth?: number,
  naturalHeight?: number
): MonsterFrameSourceRect {
  const { sheet } = cfg;
  const totalCells = sheet.columns * sheet.rows;
  const safeFrame = Math.max(1, Math.min(totalCells, Math.round(frameIndex)));
  const zeroBased = safeFrame - 1;
  const col = zeroBased % sheet.columns;
  const row = Math.floor(zeroBased / sheet.columns);
  const w =
    naturalWidth && naturalWidth > 0 ? naturalWidth / sheet.columns : sheet.frameWidth;
  const h =
    naturalHeight && naturalHeight > 0 ? naturalHeight / sheet.rows : sheet.frameHeight;
  return {
    frameIndex: safeFrame,
    col,
    row,
    srcX: Math.round(col * w),
    srcY: Math.round(row * h),
    srcWidth: Math.round(w),
    srcHeight: Math.round(h),
    baselineY: sheet.frameBaselines?.[safeFrame] ?? sheet.baselineY,
    anchorX: sheet.frameAnchorsX?.[safeFrame] ?? sheet.anchorX,
  };
}

/** Validates decoded image dimensions against a 4x4 monster sheet (1024x1024 or 2048x2048). */
export function validateMonsterSpriteSheetDimensions(
  cfg: MonsterAnimationConfig,
  naturalWidth: number,
  naturalHeight: number
): MonsterAnimationValidationResult {
  const errors: string[] = [];
  const { sheet } = cfg;
  if (!Number.isFinite(naturalWidth) || !Number.isFinite(naturalHeight) || naturalWidth <= 0 || naturalHeight <= 0) {
    errors.push(`${cfg.monsterId}: invalid decoded dimensions ${naturalWidth}x${naturalHeight}`);
    return { valid: false, errors };
  }
  const isSupportedSquare =
    (naturalWidth === 1024 && naturalHeight === 1024) ||
    (naturalWidth === 2048 && naturalHeight === 2048);
  if (!isSupportedSquare) {
    errors.push(
      `${cfg.monsterId}: expected 1024x1024 or 2048x2048 sprite sheet, decoded ${naturalWidth}x${naturalHeight}`
    );
  }
  if (naturalWidth % sheet.columns !== 0 || naturalHeight % sheet.rows !== 0) {
    errors.push(
      `${cfg.monsterId}: decoded dimensions ${naturalWidth}x${naturalHeight} are not divisible by ${sheet.columns}x${sheet.rows}`
    );
  }
  return { valid: errors.length === 0, errors };
}

export function validateMonsterSpriteSheetConfig(
  cfg: MonsterAnimationConfig
): MonsterAnimationValidationResult {
  const errors: string[] = [];
  const { sheet } = cfg;
  if (!sheet.assetPath) errors.push(`${cfg.monsterId}: missing assetPath`);
  if (sheet.columns !== 4 || sheet.rows !== 4) {
    errors.push(`${cfg.monsterId}: expected 4x4 grid, got ${sheet.columns}x${sheet.rows}`);
  }
  if (
    (sheet.sheetWidth !== 1024 && sheet.sheetWidth !== 2048) ||
    sheet.sheetWidth !== sheet.sheetHeight
  ) {
    errors.push(
      `${cfg.monsterId}: unsupported sheet dimensions ${sheet.sheetWidth}x${sheet.sheetHeight}`
    );
  }
  if (
    sheet.frameWidth * sheet.columns !== sheet.sheetWidth ||
    sheet.frameHeight * sheet.rows !== sheet.sheetHeight
  ) {
    errors.push(`${cfg.monsterId}: unequal cell boundaries`);
  }
  for (let frame = 1; frame <= 16; frame += 1) {
    if (typeof sheet.frameBaselines?.[frame] !== 'number') {
      errors.push(`${cfg.monsterId}: missing baseline for frame ${frame}`);
    }
  }
  return { valid: errors.length === 0, errors };
}

export type MonsterVisualState =
  | 'IDLE'
  | 'RUN'
  | 'BASIC_ATTACK'
  | 'ACTIVE_SKILL'
  | 'ULTIMATE'
  | 'HIT'
  | 'DEFEAT';

export interface MonsterFrameSample {
  readonly state: MonsterVisualState;
  readonly frameIndex: number;
  readonly airborneOffsetRatio: number;
  readonly showVfx: boolean;
}

/**
 * Resolves the authoritative 1-based monster frame strictly from combat runtime
 * state without altering combat timers, damage, or outcomes.
 */
export function resolveMonsterAnimationFrame(
  cfg: MonsterAnimationConfig,
  params: {
    readonly lifeState: 'alive' | 'defeated';
    readonly isAttacker: boolean;
    readonly isTargetHit: boolean;
    readonly actionType?: 'basic' | 'active' | 'ultimate' | null;
    readonly actionPhase?: 'windup' | 'hit' | 'recovery' | null;
    /** Alternating 0/1 tick from natural idle clock (never scaled by battle speed). */
    readonly idleTick: number;
    /** Monotonic step counter (0, 1, 2, ...) reset per action phase for multi-frame beats. */
    readonly subTick: number;
  }
): MonsterFrameSample {
  // Defeated monsters ALWAYS lock on pose 16 and NEVER return to idle.
  if (params.lifeState === 'defeated') {
    return {
      state: 'DEFEAT',
      frameIndex: MONSTER_POSE_FRAMES.DEFEAT,
      airborneOffsetRatio: 0,
      showVfx: false,
    };
  }

  if (params.isTargetHit) {
    return {
      state: 'HIT',
      frameIndex: MONSTER_POSE_FRAMES.HIT_REACTION,
      airborneOffsetRatio: 0,
      showVfx: false,
    };
  }

  if (params.isAttacker && params.actionPhase) {
    const kind = params.actionType ?? 'basic';
    if (kind === 'ultimate') {
      if (params.actionPhase === 'windup') {
        return {
          state: 'ULTIMATE',
          frameIndex: MONSTER_POSE_FRAMES.ULTIMATE_ANTICIPATION,
          airborneOffsetRatio: 0,
          showVfx: true,
        };
      }
      if (params.actionPhase === 'hit') {
        return {
          state: 'ULTIMATE',
          frameIndex: MONSTER_POSE_FRAMES.ULTIMATE_RELEASE,
          airborneOffsetRatio: cfg.airborneUltimate ? cfg.ultimateLiftRatio : 0,
          showVfx: true,
        };
      }
      return {
        state: 'ULTIMATE',
        frameIndex: MONSTER_POSE_FRAMES.ULTIMATE_RECOVERY,
        airborneOffsetRatio: 0,
        showVfx: false,
      };
    }

    if (kind === 'active') {
      if (params.actionPhase === 'windup') {
        return {
          state: 'ACTIVE_SKILL',
          frameIndex: MONSTER_POSE_FRAMES.ACTIVE_CHARGE,
          airborneOffsetRatio: 0,
          showVfx: true,
        };
      }
      if (params.actionPhase === 'hit') {
        return {
          state: 'ACTIVE_SKILL',
          frameIndex: MONSTER_POSE_FRAMES.ACTIVE_RELEASE,
          airborneOffsetRatio: 0,
          showVfx: true,
        };
      }
      return {
        state: 'ACTIVE_SKILL',
        frameIndex: MONSTER_POSE_FRAMES.ACTIVE_RECOVERY,
        airborneOffsetRatio: 0,
        showVfx: false,
      };
    }

    // Basic Attack lifecycle:
    // - Melee: Run A (03) -> Run B (04) -> Anticipation (05) -> Impact (06) -> Follow-through (07) -> Recovery (08)
    // - Ranged: Stationary Anticipation (05) -> Impact (06) -> Follow-through (07) -> Recovery (08)
    if (params.actionPhase === 'windup') {
      const step = Math.max(0, Math.floor(params.subTick));
      if (cfg.attackRange !== 'ranged') {
        if (step === 0) {
          return {
            state: 'RUN',
            frameIndex: MONSTER_POSE_FRAMES.RUN_A,
            airborneOffsetRatio: 0,
            showVfx: false,
          };
        }
        if (step === 1) {
          return {
            state: 'RUN',
            frameIndex: MONSTER_POSE_FRAMES.RUN_B,
            airborneOffsetRatio: 0,
            showVfx: false,
          };
        }
      }
      return {
        state: 'BASIC_ATTACK',
        frameIndex: MONSTER_POSE_FRAMES.BASIC_ANTICIPATION,
        airborneOffsetRatio: 0,
        showVfx: cfg.attackRange === 'ranged',
      };
    }
    if (params.actionPhase === 'hit') {
      const step = Math.max(0, Math.floor(params.subTick));
      return {
        state: 'BASIC_ATTACK',
        frameIndex:
          step === 0
            ? MONSTER_POSE_FRAMES.BASIC_IMPACT
            : MONSTER_POSE_FRAMES.BASIC_FOLLOW_THROUGH,
        airborneOffsetRatio: 0,
        showVfx: false,
      };
    }
    return {
      state: 'BASIC_ATTACK',
      frameIndex: MONSTER_POSE_FRAMES.BASIC_RECOVERY,
      airborneOffsetRatio: 0,
      showVfx: false,
    };
  }

  return {
    state: 'IDLE',
    frameIndex:
      params.idleTick % 2 === 0
        ? MONSTER_POSE_FRAMES.NEUTRAL_IDLE
        : MONSTER_POSE_FRAMES.ALT_IDLE,
    airborneOffsetRatio: 0,
    showVfx: false,
  };
}

const preloadedMonsterAssetUrls = new Set<string>();

/** Deduplicated image preloader for stage monster sprite sheets and portraits. */
export function preloadMonsterAssets(paths: readonly (string | null | undefined)[]): void {
  if (typeof Image === 'undefined') return;
  for (const raw of paths) {
    if (!raw || preloadedMonsterAssetUrls.has(raw)) continue;
    preloadedMonsterAssetUrls.add(raw);
    const img = new Image();
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.src = raw;
  }
}

export function preloadAllChapter01MonsterAssets(): void {
  preloadMonsterAssets([
    MONSTER_ASSET_PATHS.ancientGruntSheet,
    MONSTER_ASSET_PATHS.mantisStalkerSheet,
    MONSTER_ASSET_PATHS.beetleGuardianSheet,
    MONSTER_ASSET_PATHS.mothShamanSheet,
    MONSTER_ASSET_PATHS.batSheet,
    MONSTER_ASSET_PATHS.batPortrait,
    MONSTER_ASSET_PATHS.spiderSheet,
    MONSTER_ASSET_PATHS.spiderPortrait,
  ]);
}



