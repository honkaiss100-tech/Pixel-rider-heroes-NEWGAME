/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.9-P0.3 Premium Cinematic Combat Animation Core
 *
 * Centralized, reusable data-driven sprite-sheet animation, camera choreography,
 * afterimage sampling, visual hit-stop, and layered VFX timeline engine.
 *
 * STRICT SCOPE:
 *  - Visual presentation ONLY — zero combat formulas, damage, targeting, or saves
 *  - Authoritative 600ms combat timing (200/100/300ms) is NEVER modified
 *  - Enabled strictly for Kuuga Mighty Form ('heisei_01_kuuga') in this prototype
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { BattleSpeedMode } from './battleData';
import type { SkillSlotKey } from './skillDatabase';
import { BATCH_01_SKILL_IDS } from './skillDatabase';
import { COMBAT_TIMING_CONFIG } from './combatState';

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
}

export interface SkillCutInConfig {
  /** Duration of the Full Art cut-in before movement starts (ms, at 1x speed). */
  readonly durationMs: number;
  readonly skillName: string;
  readonly subtitle: string;
  readonly accentColor: string;
  readonly secondaryColor: string;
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
  /** Total preview duration in ms at 1x speed (includes cut-in if configured). */
  readonly previewDurationMs: number;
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
  readonly isComplete: boolean;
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
  13: { belt: { x: 0.471, y: 0.569 }, fist: { x: 0.760, y: 0.440 }, kickFoot: { x: 0.871, y: 0.768 } },
  14: { belt: { x: 0.462, y: 0.565 }, fist: { x: 0.750, y: 0.435 }, kickFoot: { x: 0.879, y: 0.736 } },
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
  previewDurationMs: 800,
  frameOrder: [1, 2, 3, 5, 6, 7, 8, 1],
  cutIn: null,
  impactStepIndex: 4, // Frame 6 (peak horizontal punch reach!)
  fitsAuthoritativeCombatWindow: 800 <= AUTHORITATIVE_ACTION_MS,
  timingCompatibilityNote:
    '0.80s preview exceeds the authoritative 0.60s Basic Attack window (200/100/300ms). Full eased preview runs independently; live Battle Test synchronizes windup/hit/recovery directly to authoritative 0.60s phases without altering combat timing.',
  steps: [
    {
      frame: 1,
      startMs: 0,
      endMs: 65,
      dxStart: 0.0,
      dxEnd: -0.05,
      dyStart: 0,
      dyEnd: 0,
      easing: 'easeOutCubic',
      phaseLabel: 'COIL',
      camZoomStart: 1.0,
      camZoomEnd: 1.03,
      camPanXStart: 0,
      camPanXEnd: -0.015,
    },
    {
      frame: 2,
      startMs: 65,
      endMs: 165,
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
      camZoomStart: 1.03,
      camZoomEnd: 1.05,
      camPanXStart: -0.015,
      camPanXEnd: 0.05,
    },
    {
      frame: 3,
      startMs: 165,
      endMs: 265,
      dxStart: 0.34,
      dxEnd: 0.68,
      dyStart: -0.02,
      dyEnd: 0,
      easing: 'easeOutCubic',
      phaseLabel: 'STRIDE',
      speedLines: 'dash',
      afterimageCount: 2,
      afterimageTint: '#FFC857',
      camZoomStart: 1.05,
      camZoomEnd: 1.06,
      camPanXStart: 0.05,
      camPanXEnd: 0.11,
    },
    {
      frame: 5,
      startMs: 265,
      endMs: 350,
      dxStart: 0.68,
      dxEnd: 0.72,
      dyStart: 0,
      dyEnd: 0,
      easing: 'easeInQuad',
      phaseLabel: 'WINDUP',
      camZoomStart: 1.06,
      camZoomEnd: 1.07,
      camPanXStart: 0.11,
      camPanXEnd: 0.13,
    },
    {
      frame: 6,
      startMs: 350,
      endMs: 495,
      dxStart: 0.72,
      dxEnd: 0.88,
      dyStart: 0,
      dyEnd: 0,
      easing: 'easeOutExpo',
      phaseLabel: 'IMPACT',
      impact: 'punch_flash',
      hitStopMs: 44,
      cameraShake: 'micro',
      enemyRecoil: 'light',
      afterimageCount: 1,
      afterimageTint: '#FFF7D6',
      camZoomStart: 1.07,
      camZoomEnd: 1.08,
      camPanXStart: 0.13,
      camPanXEnd: 0.15,
    },
    {
      frame: 7,
      startMs: 495,
      endMs: 585,
      dxStart: 0.88,
      dxEnd: 0.90,
      dyStart: 0,
      dyEnd: 0,
      easing: 'easeOutCubic',
      phaseLabel: 'FOLLOW',
      camZoomStart: 1.08,
      camZoomEnd: 1.06,
      camPanXStart: 0.15,
      camPanXEnd: 0.14,
    },
    {
      frame: 8,
      startMs: 585,
      endMs: 705,
      dxStart: 0.90,
      dxEnd: 0.24,
      dyStart: 0,
      dyEnd: 0,
      arcLiftY: -0.04,
      easing: 'easeInOutQuart',
      phaseLabel: 'RETURN',
      afterimageCount: 1,
      afterimageTint: '#E5E7EB',
      camZoomStart: 1.06,
      camZoomEnd: 1.01,
      camPanXStart: 0.14,
      camPanXEnd: 0.02,
    },
    {
      frame: 1,
      startMs: 705,
      endMs: 800,
      dxStart: 0.24,
      dxEnd: 0.0,
      dyStart: 0,
      dyEnd: 0,
      easing: 'easeOutCubic',
      phaseLabel: 'READY',
      camZoomStart: 1.01,
      camZoomEnd: 1.0,
      camPanXStart: 0.02,
      camPanXEnd: 0,
    },
  ],
};

/**
 * Mighty Assault — Active (1.5s)
 * Frames: 9 → 2 → 3 → 5 → 6 → 7 → 4 → 8 → 1
 * Synchronized charging pose (belt + F09 fist flame), running strides (F02/F03),
 * windup flame pulled behind shoulder (F05), peak-reach flaming punch impact (F06),
 * follow-through (F07), braking plant (F04), smooth recovery (F08 → F01).
 */
const KUUGA_MIGHTY_ASSAULT_SEQUENCE: SkillAnimationSequence = {
  id: 'kuuga_mighty_assault',
  riderId: 'heisei_01_kuuga',
  formId: 'form_heisei_01_kuuga_base',
  skillId: BATCH_01_SKILL_IDS.kuuga.activeSkill,
  skillSlot: 'activeSkill',
  skillName: 'Mighty Assault',
  cutsceneMode: 'mini',
  previewDurationMs: 1500,
  frameOrder: [9, 2, 3, 5, 6, 7, 4, 8, 1],
  cutIn: null,
  impactStepIndex: 4, // Frame 6 (peak horizontal reach contact!)
  fitsAuthoritativeCombatWindow: 1500 <= AUTHORITATIVE_ACTION_MS,
  timingCompatibilityNote:
    '1.50s preview exceeds the authoritative 0.60s action window (200/100/300ms). Full camera-zoom & flaming punch sequence runs independently; live Battle Test syncs cleanly without altering combat timing.',
  steps: [
    {
      frame: 9,
      startMs: 0,
      endMs: 320,
      dxStart: 0.0,
      dxEnd: -0.07,
      dyStart: 0,
      dyEnd: 0,
      easing: 'easeOutCubic',
      phaseLabel: 'CHARGE',
      aura: 'energy_charge',
      fistFlame: true,
      beltGlow: true,
      groundRing: 'charge',
      embers: 'low',
      camZoomStart: 1.0,
      camZoomEnd: 1.11,
      camPanXStart: 0,
      camPanXEnd: -0.025,
      dimStart: 0,
      dimEnd: 0.24,
    },
    {
      frame: 2,
      startMs: 320,
      endMs: 455,
      dxStart: -0.07,
      dxEnd: 0.32,
      dyStart: 0,
      dyEnd: -0.025,
      arcLiftY: -0.035,
      easing: 'easeInQuad',
      phaseLabel: 'IGNITE DASH',
      aura: 'energy_charge',
      fistFlame: true,
      launchBurst: true,
      speedLines: 'dash',
      afterimageCount: 2,
      afterimageTint: '#F97316',
      embers: 'high',
      camZoomStart: 1.11,
      camZoomEnd: 1.12,
      camPanXStart: -0.025,
      camPanXEnd: 0.05,
      dimStart: 0.24,
      dimEnd: 0.28,
    },
    {
      frame: 3,
      startMs: 455,
      endMs: 585,
      dxStart: 0.32,
      dxEnd: 0.68,
      dyStart: -0.025,
      dyEnd: 0,
      easing: 'easeOutCubic',
      phaseLabel: 'BLAZE RUN',
      aura: 'energy_charge',
      fistFlame: true,
      speedLines: 'dash',
      afterimageCount: 2,
      afterimageTint: '#EF4444',
      embers: 'high',
      camZoomStart: 1.12,
      camZoomEnd: 1.13,
      camPanXStart: 0.05,
      camPanXEnd: 0.11,
      dimStart: 0.28,
      dimEnd: 0.3,
    },
    {
      frame: 5,
      startMs: 585,
      endMs: 695,
      dxStart: 0.68,
      dxEnd: 0.72,
      dyStart: 0,
      dyEnd: 0,
      easing: 'easeInQuad',
      phaseLabel: 'WINDUP',
      aura: 'energy_charge',
      fistFlame: true,
      embers: 'high',
      camZoomStart: 1.13,
      camZoomEnd: 1.14,
      camPanXStart: 0.11,
      camPanXEnd: 0.13,
      dimStart: 0.3,
      dimEnd: 0.34,
    },
    {
      frame: 6,
      startMs: 695,
      endMs: 965,
      dxStart: 0.72,
      dxEnd: 0.89,
      dyStart: 0,
      dyEnd: 0,
      easing: 'easeOutExpo',
      phaseLabel: 'BLAZE IMPACT',
      impact: 'fiery_punch',
      hitStopMs: 68,
      impactFlash: true,
      groundRing: 'blast',
      landingDust: true,
      embers: 'high',
      cameraShake: 'light',
      enemyRecoil: 'medium',
      camZoomStart: 1.14,
      camZoomEnd: 1.16,
      camPanXStart: 0.13,
      camPanXEnd: 0.15,
      dimStart: 0.34,
      dimEnd: 0.36,
    },
    {
      frame: 7,
      startMs: 965,
      endMs: 1110,
      dxStart: 0.89,
      dxEnd: 0.90,
      dyStart: 0,
      dyEnd: 0,
      easing: 'easeOutCubic',
      phaseLabel: 'FOLLOW',
      embers: 'fade',
      camZoomStart: 1.16,
      camZoomEnd: 1.1,
      camPanXStart: 0.15,
      camPanXEnd: 0.12,
      dimStart: 0.36,
      dimEnd: 0.24,
    },
    {
      frame: 4,
      startMs: 1110,
      endMs: 1245,
      dxStart: 0.90,
      dxEnd: 0.60,
      dyStart: 0,
      dyEnd: 0,
      easing: 'easeOutCubic',
      phaseLabel: 'BRAKE',
      landingDust: true,
      embers: 'fade',
      camZoomStart: 1.1,
      camZoomEnd: 1.06,
      camPanXStart: 0.12,
      camPanXEnd: 0.06,
      dimStart: 0.24,
      dimEnd: 0.14,
    },
    {
      frame: 8,
      startMs: 1245,
      endMs: 1385,
      dxStart: 0.60,
      dxEnd: 0.22,
      dyStart: 0,
      dyEnd: 0,
      arcLiftY: -0.05,
      easing: 'easeInOutQuart',
      phaseLabel: 'RETURN',
      embers: 'fade',
      camZoomStart: 1.06,
      camZoomEnd: 1.02,
      camPanXStart: 0.06,
      camPanXEnd: 0.02,
      dimStart: 0.14,
      dimEnd: 0.04,
    },
    {
      frame: 1,
      startMs: 1385,
      endMs: 1500,
      dxStart: 0.22,
      dxEnd: 0.0,
      dyStart: 0,
      dyEnd: 0,
      easing: 'easeOutCubic',
      phaseLabel: 'READY',
      camZoomStart: 1.02,
      camZoomEnd: 1.0,
      camPanXStart: 0.02,
      camPanXEnd: 0,
      dimStart: 0.04,
      dimEnd: 0,
    },
  ],
};

/**
 * Mighty Kick — Ultimate (3.5s)
 *  0.0–0.7s: Premium Full Art Cut-In (diagonal panels, red-gold lighting, metallic MIGHTY KICK)
 *  0.7–1.2s: Dim battlefield, illuminate belt & kicking leg, expanding ground energy ring (F9)
 *  1.2–1.8s: Explosive leap (F10→F11→F12), dynamic camera tracking, rising particles
 *  1.8–2.2s: Diagonal airborne flying kick (F13→F14), flaming trail, afterimages, speed lines
 *  2.2–2.8s: Finishing impact (F14), visual hit-stop, multi-layer fire explosion, shockwave, dust, debris, shake
 *  2.8–3.5s: Heroic landing (F15), fading embers, smooth camera reset, return to F16
 */
const KUUGA_MIGHTY_KICK_SEQUENCE: SkillAnimationSequence = {
  id: 'kuuga_mighty_kick',
  riderId: 'heisei_01_kuuga',
  formId: 'form_heisei_01_kuuga_base',
  skillId: BATCH_01_SKILL_IDS.kuuga.ultimateSkill,
  skillSlot: 'ultimateSkill',
  skillName: 'Mighty Kick',
  cutsceneMode: 'fullscreen',
  previewDurationMs: 3500,
  frameOrder: [9, 10, 11, 12, 13, 14, 15, 16],
  cutIn: {
    durationMs: 700,
    skillName: 'MIGHTY KICK',
    subtitle: 'KUUGA MIGHTY FORM',
    accentColor: '#EF4444',
    secondaryColor: '#FFC857',
  },
  impactStepIndex: 6, // Finishing impact step (Frame 14 at 2.2–2.8s)
  fitsAuthoritativeCombatWindow: 3500 <= AUTHORITATIVE_ACTION_MS,
  timingCompatibilityNote:
    '3.50s Ultimate cinematic (0.70s cut-in + 2.80s action & impact) exceeds the authoritative 0.60s action window (~5.8x longer). Full cinematic plays cleanly via Sprite Lab / Dev Ultimate Preview without altering combat timing or creating duplicate damage.',
  steps: [
    // 0.7–1.2s: Dim battlefield, illuminate Arcle belt & kicking leg, expanding ground energy ring
    {
      frame: 9,
      startMs: 700,
      endMs: 1200,
      dxStart: 0.0,
      dxEnd: -0.06,
      dyStart: 0,
      dyEnd: 0,
      easing: 'easeOutCubic',
      phaseLabel: 'AWAKEN CHARGE',
      aura: 'red_gold_charge',
      beltGlow: true,
      kickLegTrail: false,
      groundRing: 'charge',
      embers: 'high',
      camZoomStart: 1.04,
      camZoomEnd: 1.16,
      camPanXStart: -0.02,
      camPanXEnd: -0.04,
      camPanYStart: 0.02,
      camPanYEnd: 0.03,
      dimStart: 0.24,
      dimEnd: 0.54,
    },
    // 1.2–1.40s: Deep crouch coil (F10) — zero premature flying trail
    {
      frame: 10,
      startMs: 1200,
      endMs: 1400,
      dxStart: -0.06,
      dxEnd: -0.04,
      dyStart: 0,
      dyEnd: 0.01,
      easing: 'easeInQuad',
      phaseLabel: 'COIL',
      aura: 'red_gold_charge',
      beltGlow: true,
      kickLegTrail: false,
      groundRing: 'charge',
      embers: 'high',
      camZoomStart: 1.16,
      camZoomEnd: 1.14,
      camPanXStart: -0.04,
      camPanXEnd: -0.02,
      dimStart: 0.54,
      dimEnd: 0.56,
    },
    // 1.40–1.60s: Explosive takeoff leap upward (F11)
    {
      frame: 11,
      startMs: 1400,
      endMs: 1600,
      dxStart: -0.04,
      dxEnd: 0.20,
      dyStart: 0.01,
      dyEnd: -0.52,
      arcLiftY: -0.08,
      easing: 'easeOutExpo',
      phaseLabel: 'TAKEOFF',
      launchBurst: true,
      aura: 'red_gold_charge',
      kickLegTrail: false,
      speedLines: 'dash',
      afterimageCount: 2,
      afterimageTint: '#FFC857',
      embers: 'high',
      camZoomStart: 1.14,
      camZoomEnd: 1.14,
      camPanXStart: -0.02,
      camPanXEnd: 0.04,
      camPanYStart: 0,
      camPanYEnd: 0.12,
      dimStart: 0.56,
      dimEnd: 0.52,
    },
    // 1.60–1.80s: Airborne apex tuck (F12)
    {
      frame: 12,
      startMs: 1600,
      endMs: 1800,
      dxStart: 0.20,
      dxEnd: 0.34,
      dyStart: -0.52,
      dyEnd: -0.66,
      easing: 'easeOutCubic',
      phaseLabel: 'APEX',
      aura: 'red_gold_charge',
      beltGlow: true,
      kickLegTrail: false,
      afterimageCount: 1,
      afterimageTint: '#EF4444',
      embers: 'high',
      camZoomStart: 1.14,
      camZoomEnd: 1.16,
      camPanXStart: 0.04,
      camPanXEnd: 0.07,
      camPanYStart: 0.12,
      camPanYEnd: 0.15,
      dimStart: 0.52,
      dimEnd: 0.56,
    },
    // 1.80–2.02s: Diagonal airborne flying kick entry (F13) — trail locked strictly to kicking foot!
    {
      frame: 13,
      startMs: 1800,
      endMs: 2020,
      dxStart: 0.34,
      dxEnd: 0.62,
      dyStart: -0.66,
      dyEnd: -0.38,
      easing: 'easeInQuad',
      phaseLabel: 'FLYING KICK',
      aura: 'red_gold_charge',
      kickLegTrail: true,
      speedLines: 'dive',
      afterimageCount: 2,
      afterimageTint: '#F97316',
      embers: 'high',
      camZoomStart: 1.16,
      camZoomEnd: 1.18,
      camPanXStart: 0.07,
      camPanXEnd: 0.12,
      camPanYStart: 0.15,
      camPanYEnd: 0.09,
      dimStart: 0.56,
      dimEnd: 0.58,
    },
    // 2.02–2.20s: Full-extension diving kick approach (F14)
    {
      frame: 14,
      startMs: 2020,
      endMs: 2200,
      dxStart: 0.62,
      dxEnd: 0.86,
      dyStart: -0.38,
      dyEnd: -0.05,
      easing: 'easeInQuad',
      phaseLabel: 'MIGHTY DIVE',
      aura: 'red_gold_charge',
      kickLegTrail: true,
      speedLines: 'dive',
      afterimageCount: 2,
      afterimageTint: '#EF4444',
      embers: 'high',
      camZoomStart: 1.18,
      camZoomEnd: 1.2,
      camPanXStart: 0.12,
      camPanXEnd: 0.16,
      camPanYStart: 0.09,
      camPanYEnd: 0.02,
      dimStart: 0.58,
      dimEnd: 0.6,
    },
    // 2.20–2.80s: Finishing impact (F14) with 110ms hit-stop, pixel explosion, shockwave, controlled shake
    {
      frame: 14,
      startMs: 2200,
      endMs: 2800,
      dxStart: 0.86,
      dxEnd: 0.90,
      dyStart: -0.05,
      dyEnd: 0,
      easing: 'easeOutCubic',
      phaseLabel: 'MIGHTY IMPACT',
      impact: 'kick_explosion',
      hitStopMs: 110,
      impactFlash: true,
      groundRing: 'blast',
      landingDust: true,
      embers: 'high',
      cameraShake: 'heavy',
      enemyRecoil: 'heavy',
      camZoomStart: 1.2,
      camZoomEnd: 1.13,
      camPanXStart: 0.16,
      camPanXEnd: 0.13,
      camPanYStart: 0.02,
      camPanYEnd: 0,
      dimStart: 0.6,
      dimEnd: 0.34,
    },
    // 2.80–3.24s: Heroic 3-point landing (F15) with fading embers & smooth camera reset
    {
      frame: 15,
      startMs: 2800,
      endMs: 3240,
      dxStart: 0.90,
      dxEnd: 0.28,
      dyStart: 0,
      dyEnd: 0,
      arcLiftY: -0.06,
      easing: 'easeOutCubic',
      phaseLabel: 'HEROIC LAND',
      landingDust: true,
      embers: 'fade',
      camZoomStart: 1.13,
      camZoomEnd: 1.02,
      camPanXStart: 0.13,
      camPanXEnd: 0.02,
      camPanYStart: 0,
      camPanYEnd: 0,
      dimStart: 0.34,
      dimEnd: 0.05,
    },
    // 3.24–3.50s: Rise back to ready stance (F16)
    {
      frame: 16,
      startMs: 3240,
      endMs: 3500,
      dxStart: 0.28,
      dxEnd: 0.0,
      dyStart: 0,
      dyEnd: 0,
      easing: 'easeOutCubic',
      phaseLabel: 'READY',
      embers: 'fade',
      camZoomStart: 1.02,
      camZoomEnd: 1.0,
      camPanXStart: 0.02,
      camPanXEnd: 0,
      dimStart: 0.05,
      dimEnd: 0,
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
const KUUGA_ANCIENT_WARRIOR_PREVIEW_SEQUENCE: SkillAnimationSequence = {
  id: 'kuuga_ancient_warrior_preview',
  riderId: 'heisei_01_kuuga',
  formId: 'form_heisei_01_kuuga_base',
  skillId: BATCH_01_SKILL_IDS.kuuga.passiveSkill,
  skillSlot: 'passiveSkill',
  skillName: 'Ancient Warrior',
  cutsceneMode: 'fullscreen',
  previewDurationMs: 1800,
  frameOrder: [1, 9, 10, 9, 1],
  cutIn: null,
  impactStepIndex: 2,
  fitsAuthoritativeCombatWindow: false,
  timingCompatibilityNote:
    'Isolated read-only passive demonstration showcasing golden energy absorption and Stack activation (1–5). Does not modify combat state or trigger damage.',
  isPassivePreview: true,
  passiveMaxStacks: 5,
  passiveStackBonusLabel: 'ATK +5%',
  steps: [
    // 0.0–0.45s: Calm stance as golden light gathers at feet
    {
      frame: 1,
      startMs: 0,
      endMs: 450,
      dxStart: 0,
      dxEnd: 0,
      dyStart: 0,
      dyEnd: 0,
      easing: 'easeOutCubic',
      phaseLabel: 'GATHER',
      aura: 'ancient_warrior_gold',
      groundRing: 'charge',
      embers: 'low',
      camZoomStart: 1.0,
      camZoomEnd: 1.08,
      dimStart: 0.14,
      dimEnd: 0.38,
    },
    // 0.45–0.92s: Focus stance — belt ignites, Stack 1 absorbs
    {
      frame: 9,
      startMs: 450,
      endMs: 920,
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
      camZoomEnd: 1.16,
      dimStart: 0.38,
      dimEnd: 0.5,
    },
    // 0.92–1.35s: Low crouch power surge — Stack burst & shockwave
    {
      frame: 10,
      startMs: 920,
      endMs: 1350,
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
      camZoomStart: 1.16,
      camZoomEnd: 1.12,
      dimStart: 0.5,
      dimEnd: 0.42,
    },
    // 1.35–1.60s: Rise heroically with sustained golden aura
    {
      frame: 9,
      startMs: 1350,
      endMs: 1600,
      dxStart: 0,
      dxEnd: 0,
      dyStart: 0.015,
      dyEnd: 0,
      easing: 'easeOutCubic',
      phaseLabel: 'STACK READY',
      aura: 'ancient_warrior_gold',
      beltGlow: true,
      embers: 'fade',
      camZoomStart: 1.12,
      camZoomEnd: 1.04,
      dimStart: 0.42,
      dimEnd: 0.24,
    },
    // 1.60–1.80s: Return to poised ready stance
    {
      frame: 1,
      startMs: 1600,
      endMs: 1800,
      dxStart: 0,
      dxEnd: 0,
      dyStart: 0,
      dyEnd: 0,
      easing: 'easeOutCubic',
      phaseLabel: 'READY',
      aura: 'ancient_warrior_gold',
      embers: 'fade',
      camZoomStart: 1.04,
      camZoomEnd: 1.0,
      dimStart: 0.24,
      dimEnd: 0.08,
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
    anchorX: sheet.anchorX,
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

  if (cutInMs > 0 && clampedMs < cutInMs) {
    return {
      sequenceId: sequence.id,
      frameIndex: sequence.steps[0]?.frame ?? 1,
      stepIndex: 0,
      phaseLabel: 'CUT-IN',
      elapsedMs: clampedMs,
      totalDurationMs: totalMs,
      progress: clampedMs / totalMs,
      localProgress: clampedMs / cutInMs,
      dxRatio: 0,
      dyRatio: 0,
      isHitStopActive: false,
      camera: {
        zoom: 1.0,
        panXRatio: 0,
        panYRatio: 0,
        dimOpacity: 0.25,
        shake: 'none',
      },
      aura: 'red_gold_charge',
      impact: 'none',
      impactLocalProgress: 0,
      beltGlow: false,
      fistFlame: false,
      kickLegTrail: false,
      groundRing: 'none',
      speedLines: 'none',
      afterimages: [],
      landingDust: false,
      launchBurst: false,
      embers: 'low',
      enemyRecoil: 'none',
      impactFlash: false,
      flashOpacity: 0,
      recoilFactor: 0,
      shakeOffsetX: 0,
      shakeOffsetY: 0,
      speedLineShiftPx: (clampedMs * 0.85) % 120,
      vfxLoopProgress: (clampedMs % 360) / 360,
      cutInActive: true,
      cutInProgress: clampedMs / cutInMs,
      isComplete: false,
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
    isComplete: clampedMs >= totalMs,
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
  /** Start paused? Default false. */
  readonly startPaused?: boolean;
  /** Initial speed override (defaults to controller external speed). */
  readonly initialSpeed?: BattleSpeedMode;
  /** Optional callback fired once when cutscene completes naturally. */
  readonly onComplete?: () => void;
  /** Optional callback fired once when cutscene is cancelled/skipped. */
  readonly onCancel?: () => void;
}

export interface ActiveSkillCutsceneState {
  readonly sequence: SkillAnimationSequence;
  readonly actionId: string | null;
  readonly targetLabel: string;
  readonly targetAccentColor: string;
  readonly targetVariant: 'front' | 'upper' | 'lower';
  readonly elapsedMs: number;
  readonly isPlaying: boolean;
  readonly isPaused: boolean;
  readonly speed: BattleSpeedMode;
}

export interface UseSkillCutsceneControllerOptions {
  /** External pause flag (e.g. BattleScreen combatSession.isPaused). */
  readonly externalPaused?: boolean;
  /** External speed (e.g. BattleScreen combatSession.battleSpeed). */
  readonly externalSpeed?: BattleSpeedMode;
  /** Called once when ANY active cutscene completes naturally. */
  readonly onCutsceneComplete?: (state: ActiveSkillCutsceneState) => void;
  /** Called once when ANY active cutscene is cancelled or skipped. */
  readonly onCutsceneCancel?: (state: ActiveSkillCutsceneState) => void;
}

/**
 * Shared single-source-of-truth Cutscene Controller hook.
 * Handles monotonic requestAnimationFrame playback, ×1/×2 speed, pause, replay,
 * document visibility suspension, seek/scrubbing, stale-callback prevention
 * via monotonic session tokens, cancellation, and unmount cleanup.
 * Zero combat state mutations.
 */
export function useSkillCutsceneController(
  options: UseSkillCutsceneControllerOptions = {}
) {
  const {
    externalPaused = false,
    externalSpeed,
    onCutsceneComplete,
    onCutsceneCancel,
  } = options;

  const [active, setActive] = useState<ActiveSkillCutsceneState | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastTsRef = useRef<number | null>(null);
  const elapsedRef = useRef<number>(0);
  const completedRef = useRef<boolean>(false);
  const hiddenRef = useRef<boolean>(false);
  const sessionTokenRef = useRef<number>(0);
  const activeRef = useRef<ActiveSkillCutsceneState | null>(null);
  const lastRequestRef = useRef<SkillCutsceneRequest | null>(null);
  const requestCallbacksRef = useRef<{
    token: number;
    onComplete?: () => void;
    onCancel?: () => void;
  }>({ token: 0 });
  const globalCallbacksRef = useRef({
    onCutsceneComplete,
    onCutsceneCancel,
  });

  activeRef.current = active;
  globalCallbacksRef.current = { onCutsceneComplete, onCutsceneCancel };

  const stopRaf = useCallback(() => {
    if (rafRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    lastTsRef.current = null;
  }, []);

  // Keep external speed synced seamlessly when provided
  useEffect(() => {
    if (externalSpeed === undefined) return;
    setActive((prev) =>
      prev && prev.speed !== externalSpeed ? { ...prev, speed: externalSpeed } : prev
    );
  }, [externalSpeed]);

  // Visibility suspension so switching browser tabs pauses cleanly
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleVisibility = () => {
      hiddenRef.current = document.hidden;
      lastTsRef.current = null;
    };
    hiddenRef.current = document.hidden;
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  // Playback rAF loop (session token + elapsedRef prevent duplicate timers & stale callbacks)
  useEffect(() => {
    if (!active || !active.isPlaying || active.isPaused || externalPaused) {
      stopRaf();
      return;
    }

    const token = sessionTokenRef.current;
    const totalMs = active.sequence.previewDurationMs;

    const tick = (ts: number) => {
      if (token !== sessionTokenRef.current || completedRef.current) return;
      if (hiddenRef.current) {
        lastTsRef.current = null;
        rafRef.current = requestAnimationFrame(tick);
        return;
      }
      if (lastTsRef.current === null) {
        lastTsRef.current = ts;
      }
      const deltaMs = Math.min(80, Math.max(0, ts - lastTsRef.current));
      lastTsRef.current = ts;

      const cur = activeRef.current;
      if (!cur || !cur.isPlaying || cur.isPaused) {
        stopRaf();
        return;
      }

      const nextMs = elapsedRef.current + deltaMs * cur.speed;
      if (nextMs >= totalMs) {
        completedRef.current = true;
        elapsedRef.current = totalMs;
        stopRaf();
        const doneSnapshot: ActiveSkillCutsceneState = {
          ...cur,
          elapsedMs: totalMs,
          isPlaying: false,
          isPaused: false,
        };
        setActive(doneSnapshot);
        const cb = requestCallbacksRef.current;
        if (cb.token === token) {
          requestCallbacksRef.current = { token: -1 };
          cb.onComplete?.();
          globalCallbacksRef.current.onCutsceneComplete?.(doneSnapshot);
        }
        return;
      }

      elapsedRef.current = nextMs;
      setActive((prev) => (prev ? { ...prev, elapsedMs: nextMs } : prev));
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return stopRaf;
  }, [active?.isPlaying, active?.isPaused, active?.sequence.id, active?.actionId, externalPaused, stopRaf]);

  // Guaranteed cleanup on unmount
  useEffect(() => {
    return () => {
      sessionTokenRef.current += 1;
      stopRaf();
      requestCallbacksRef.current = { token: -1 };
    };
  }, [stopRaf]);

  const start = useCallback(
    (req: SkillCutsceneRequest) => {
      sessionTokenRef.current += 1;
      const token = sessionTokenRef.current;
      stopRaf();
      elapsedRef.current = 0;
      completedRef.current = false;
      lastRequestRef.current = req;
      requestCallbacksRef.current = {
        token,
        onComplete: req.onComplete,
        onCancel: req.onCancel,
      };
      const initialSpeed = req.initialSpeed ?? externalSpeed ?? 1;
      setActive({
        sequence: req.sequence,
        actionId: req.actionId ?? `preview_${token}`,
        targetLabel: req.targetLabel ?? 'Enemy',
        targetAccentColor: req.targetAccentColor ?? '#D74444',
        targetVariant: req.targetVariant ?? 'front',
        elapsedMs: 0,
        isPlaying: !req.startPaused,
        isPaused: Boolean(req.startPaused),
        speed: initialSpeed,
      });
    },
    [externalSpeed, stopRaf]
  );

  const replay = useCallback(() => {
    const req = lastRequestRef.current;
    const prev = activeRef.current;
    if (!req && !prev) return;
    sessionTokenRef.current += 1;
    const token = sessionTokenRef.current;
    stopRaf();
    elapsedRef.current = 0;
    completedRef.current = false;
    const currentSpeed = prev?.speed ?? req?.initialSpeed ?? externalSpeed ?? 1;
    const seq = prev?.sequence ?? req!.sequence;
    requestCallbacksRef.current = {
      token,
      onComplete: req?.onComplete,
      onCancel: req?.onCancel,
    };
    setActive({
      sequence: seq,
      actionId: `replay_${token}`,
      targetLabel: prev?.targetLabel ?? req?.targetLabel ?? 'Enemy',
      targetAccentColor: prev?.targetAccentColor ?? req?.targetAccentColor ?? '#D74444',
      targetVariant: prev?.targetVariant ?? req?.targetVariant ?? 'front',
      elapsedMs: 0,
      isPlaying: true,
      isPaused: false,
      speed: currentSpeed,
    });
  }, [externalSpeed, stopRaf]);

  const setPaused = useCallback((paused: boolean) => {
    lastTsRef.current = null;
    setActive((prev) => (prev ? { ...prev, isPaused: paused } : prev));
  }, []);

  const togglePause = useCallback(() => {
    lastTsRef.current = null;
    setActive((prev) => {
      if (!prev) return prev;
      // If already finished playing, pressing play/resume restarts cleanly
      if (!prev.isPlaying && prev.elapsedMs >= prev.sequence.previewDurationMs) {
        return prev;
      }
      return { ...prev, isPaused: !prev.isPaused };
    });
  }, []);

  const setSpeed = useCallback((speed: BattleSpeedMode) => {
    setActive((prev) => (prev ? { ...prev, speed } : prev));
  }, []);

  const seek = useCallback((ms: number) => {
    sessionTokenRef.current += 1;
    stopRaf();
    completedRef.current = false;
    setActive((prev) => {
      if (!prev) return prev;
      const clamped = Math.max(0, Math.min(prev.sequence.previewDurationMs, ms));
      elapsedRef.current = clamped;
      return { ...prev, elapsedMs: clamped, isPlaying: false };
    });
  }, [stopRaf]);

  const cancel = useCallback(() => {
    sessionTokenRef.current += 1;
    const prevToken = requestCallbacksRef.current.token;
    stopRaf();
    completedRef.current = true;
    const prev = activeRef.current;
    const reqCb = requestCallbacksRef.current.onCancel;
    requestCallbacksRef.current = { token: -1 };
    lastRequestRef.current = null;
    setActive(null);
    if (prev && prevToken >= 0) {
      reqCb?.();
      globalCallbacksRef.current.onCutsceneCancel?.(prev);
    }
  }, [stopRaf]);

  const clear = useCallback(() => {
    sessionTokenRef.current += 1;
    stopRaf();
    completedRef.current = false;
    elapsedRef.current = 0;
    requestCallbacksRef.current = { token: -1 };
    lastRequestRef.current = null;
    setActive(null);
  }, [stopRaf]);

  return {
    active,
    start,
    replay,
    setPaused,
    togglePause,
    setSpeed,
    seek,
    cancel,
    clear,
  };
}

