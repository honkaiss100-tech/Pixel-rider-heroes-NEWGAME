/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.1.1 Battle Scene Configuration
 *
 * Data-driven dedicated Burning Church stage, playable floor region,
 * measured ground anchors, perspective scaling, triangular 3v3 formation,
 * and temporary read-only demo lineup. Zero combat simulation.
 */

import type { BattleFacingDirection } from './riderDatabase';
import type { TeamFormationSlot } from './skillDatabase';
import { DEFAULT_MAX_SKILL_RESERVATIONS } from './skillDatabase';

export type BattleCameraMode =
  | 'DEFAULT'
  | 'BASIC_ATTACK'
  | 'ACTIVE_SKILL'
  | 'ULTIMATE'
  | 'BOSS';

export type BattleSlotId = 'P1' | 'P2' | 'P3' | 'E1' | 'E2' | 'E3';

export type BattleSide = 'PLAYER' | 'ENEMY';

export type BattleFormationRole = 'FRONT' | 'REAR_UPPER' | 'REAR_LOWER';

export type BattleSpeedMode = 1 | 2;

export type BattleSkillVisualState =
  | 'ready'
  | 'cooldown'
  | 'reserved'
  | 'waiting'
  | 'executing'
  | 'disabled'
  | 'unavailable'
  | 'available'
  | 'selected';

/**
 * Rendered background image rect in viewport pixels so every floor anchor
 * stays pixel-locked to the exact Burning Church stone tiles across aspect ratios.
 */
export interface BattleBackgroundRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface BattleFloorRegion {
  /** Normalized Y where the horizontal stone floor begins in front of the pillars */
  readonly topY: number;
  /** Normalized Y safe lower bound inside the visible floor */
  readonly bottomY: number;
  /** Normalized horizontal playable edges */
  readonly leftX: number;
  readonly rightX: number;
}

export interface BattleUnitPlacement {
  readonly slotId: BattleSlotId;
  readonly side: BattleSide;
  readonly role: BattleFormationRole;
  /** Normalized foot-contact coordinate X (0..1) inside the battle background image */
  readonly x: number;
  /** Normalized foot-contact coordinate Y (0..1) inside the battle background image */
  readonly y: number;
  /** Explicit depth sort value (lower on floor = higher render depth) */
  readonly renderDepth: number;
  /** Standardized facing direction (player right, enemy left) */
  readonly facing: BattleFacingDirection;
  /** Purely visual perspective scale (Rear Upper 90%, Front 100%, Rear Lower 105%) */
  readonly perspectiveScale: number;
  /** Visual-only demo HP percentage (0..100) showcasing Healthy/Warning/Critical states */
  readonly demoHpPercent: number;
}

/**
 * Pixel-verified ground anchor & visible geometry metadata per Battle Chibi asset.
 * Values measured directly from the 512x512 lossless RGBA PNGs in public/assets/riders/.
 */
export interface BattleSpriteGroundAnchor {
  /** Foot-stance horizontal midpoint normalized (0..1) when facing right */
  readonly anchorX: number;
  /** Lowest foot contact baseline normalized (0..1) */
  readonly anchorY: number;
  /** Visible character height (head top to foot bottom) normalized (0..1) */
  readonly visibleBodyHeight: number;
  /** Topmost non-transparent pixel (helmet/horn peak) normalized (0..1) */
  readonly headTopY: number;
  /** Foot-stance width normalized (0..1) for proportional contact shadow sizing */
  readonly stanceWidth: number;
  /** Core body width normalized (0..1) excluding extended weapons */
  readonly bodyWidth: number;
}

export interface BattleStageConfig {
  readonly stageId: string;
  readonly stageCode: string;
  readonly stageName: string;
  readonly waveCurrent: number;
  readonly waveTotal: number;
  /** Dedicated combat-ready Burning Church HD pixel-art backdrop (separate from Home art) */
  readonly backgroundAsset: string;
  readonly backgroundNativeWidth: number;
  readonly backgroundNativeHeight: number;
  /** Valid unobstructed stone battlefield floor region inside the 1376x768 image */
  readonly floorRegion: BattleFloorRegion;
  readonly activeCameraMode: BattleCameraMode;
  readonly maxReservations: number;
}

export interface BattleEnemyPlaceholder {
  readonly slotId: Extract<BattleSlotId, 'E1' | 'E2' | 'E3'>;
  readonly tempId: string;
  readonly displayLabel: string;
  readonly accentColor: string;
  readonly silhouetteVariant: 'front' | 'upper' | 'lower';
  readonly demoHpPercent: number;
}

/**
 * Active prototype stage configuration:
 * Dedicated Burning Church Battle Stage (1376x768 realistic HD pixel art)
 * Top ~50%: Gothic arches, stained glass, pillars, distant flames
 * Transition curb: ~50%..55.5%
 * Open unobstructed stone battlefield floor: 55.5%..100%
 */
export const BURNING_CHURCH_STAGE: BattleStageConfig = {
  stageId: 'stage_prototype_burning_church',
  stageCode: 'STAGE 1-1',
  stageName: 'Burning Church',
  waveCurrent: 1,
  waveTotal: 1,
  backgroundAsset: '/src/assets/images/burning_church_battle_bg_1798158504692.jpg',
  backgroundNativeWidth: 1376,
  backgroundNativeHeight: 768,
  floorRegion: {
    topY: 0.56,
    bottomY: 0.9,
    leftX: 0.08,
    rightX: 0.92,
  },
  activeCameraMode: 'DEFAULT',
  maxReservations: DEFAULT_MAX_SKILL_RESERVATIONS,
};

/**
 * Authoritative Adventure stage reward & progression rules (Phase 04.8-B / 04.8-C).
 * Explicitly distinguishes configured drop tables from stages that currently only
 * grant structural unlocks — never invents Gold, EXP, items, or currencies.
 */
export interface BattleStageRewardItemEntry {
  readonly itemId: string;
  readonly quantity: number;
}

export interface BattleStageNextDestination {
  readonly kind: 'dungeons';
  readonly label: string;
  readonly description: string;
}

export interface BattleStageRewardTable {
  readonly stageId: string;
  readonly rewardsConfigured: boolean;
  readonly unconfiguredReason: string | null;
  readonly goldReward: number;
  readonly characterExpReward: number;
  readonly items: readonly BattleStageRewardItemEntry[];
  readonly firstClearUnlocksResourceDungeonsEasy: boolean;
  readonly defeatRewardsAllowed: boolean;
  readonly drawRewardsAllowed: boolean;
  readonly nextDestination: BattleStageNextDestination | null;
}

export const STAGE_REWARD_TABLES: Readonly<Record<string, BattleStageRewardTable>> = Object.freeze({
  [BURNING_CHURCH_STAGE.stageId]: Object.freeze({
    stageId: BURNING_CHURCH_STAGE.stageId,
    rewardsConfigured: false,
    unconfiguredReason: 'Stage 1-1 Gold/EXP drop table not yet configured.',
    goldReward: 0,
    characterExpReward: 0,
    items: Object.freeze([] as readonly BattleStageRewardItemEntry[]),
    firstClearUnlocksResourceDungeonsEasy: true,
    defeatRewardsAllowed: false,
    drawRewardsAllowed: false,
    nextDestination: Object.freeze({
      kind: 'dungeons' as const,
      label: 'RESOURCE DUNGEONS',
      description: 'EASY Resource Dungeons unlocked by clearing Stage 1-1.',
    }),
  }),
});

export function getStageRewardTable(stageId: string): BattleStageRewardTable | null {
  if (!stageId) return null;
  return STAGE_REWARD_TABLES[stageId] ?? null;
}

export function resolveNextStageDestination(
  stageId: string,
  unlockedDungeonEasyCount: number
): BattleStageNextDestination | null {
  const table = getStageRewardTable(stageId);
  if (!table?.nextDestination) return null;
  if (table.nextDestination.kind === 'dungeons') {
    return unlockedDungeonEasyCount > 0 ? table.nextDestination : null;
  }
  return null;
}

/**
 * Medium Battle Sprite standard:
 * Visible character body height targets ~30–33% of usable viewport height
 * at Front (100%) reference depth.
 */
export const BATTLE_CHARACTER_SCALE_POLICY = {
  targetVisibleBodyRatio: 0.305,
  referenceVisibleCanvasRatio: 0.79,
  minBaseCanvasPx: 132,
  maxBaseCanvasPx: 430,
  rearUpperScale: 0.9,
  frontScale: 1.0,
  rearLowerScale: 1.05,
} as const;

/**
 * Pixel-verified ground anchors for all five Heisei Batch 01 Battle Chibi sprites.
 * Used for exact foot-contact placement, proportional shadows, and HP bar clearance.
 */
export const BATTLE_SPRITE_GROUND_ANCHORS: Readonly<Record<string, BattleSpriteGroundAnchor>> = {
  heisei_01_kuuga: {
    anchorX: 0.5078,
    anchorY: 0.90625,
    visibleBodyHeight: 0.7871,
    headTopY: 0.1211,
    stanceWidth: 0.4609,
    bodyWidth: 0.39,
  },
  heisei_02_agito: {
    anchorX: 0.5029,
    anchorY: 0.90625,
    visibleBodyHeight: 0.8359,
    headTopY: 0.0723,
    stanceWidth: 0.502,
    bodyWidth: 0.41,
  },
  heisei_03_ryuki: {
    anchorX: 0.5049,
    anchorY: 0.90625,
    visibleBodyHeight: 0.7715,
    headTopY: 0.1367,
    stanceWidth: 0.4316,
    bodyWidth: 0.38,
  },
  heisei_04_faiz: {
    anchorX: 0.4951,
    anchorY: 0.90625,
    visibleBodyHeight: 0.7793,
    headTopY: 0.1289,
    stanceWidth: 0.4629,
    bodyWidth: 0.39,
  },
  heisei_05_blade: {
    anchorX: 0.5068,
    anchorY: 0.90625,
    visibleBodyHeight: 0.7969,
    headTopY: 0.1113,
    stanceWidth: 0.4902,
    bodyWidth: 0.4,
  },
  heisei_06_hibiki: {
    anchorX: 0.499,
    anchorY: 0.90625,
    visibleBodyHeight: 0.7871,
    headTopY: 0.1211,
    stanceWidth: 0.4766,
    bodyWidth: 0.36,
  },
  heisei_07_kabuto: {
    anchorX: 0.5,
    anchorY: 0.90625,
    visibleBodyHeight: 0.8164,
    headTopY: 0.0918,
    stanceWidth: 0.1816,
    bodyWidth: 0.25,
  },
  heisei_08_den_o: {
    anchorX: 0.5,
    anchorY: 0.90625,
    visibleBodyHeight: 0.8066,
    headTopY: 0.1016,
    stanceWidth: 0.4785,
    bodyWidth: 0.46,
  },
  heisei_09_kiva: {
    anchorX: 0.5,
    anchorY: 0.90625,
    visibleBodyHeight: 0.7871,
    headTopY: 0.1211,
    stanceWidth: 0.4785,
    bodyWidth: 0.4,
  },
  heisei_10_decade: {
    anchorX: 0.499,
    anchorY: 0.90625,
    visibleBodyHeight: 0.7969,
    headTopY: 0.1113,
    stanceWidth: 0.4805,
    bodyWidth: 0.46,
  },
};

export const DEFAULT_GROUND_ANCHOR: BattleSpriteGroundAnchor = {
  anchorX: 0.5,
  anchorY: 0.90625,
  visibleBodyHeight: 0.79,
  headTopY: 0.11,
  stanceWidth: 0.46,
  bodyWidth: 0.39,
};

export function resolveGroundAnchor(
  riderId: string | null | undefined,
  facing: BattleFacingDirection
): BattleSpriteGroundAnchor {
  const base = (riderId && BATTLE_SPRITE_GROUND_ANCHORS[riderId]) || DEFAULT_GROUND_ANCHOR;
  if (facing === 'left') {
    return {
      ...base,
      anchorX: 1 - base.anchorX,
    };
  }
  return base;
}

/**
 * Computes the exact rendered rect of the cover-fitted background image
 * so floor-normalized anchors remain locked to the stone tiles on every viewport.
 */
export function computeBattleBackgroundRect(
  viewportWidth: number,
  viewportHeight: number,
  stage: BattleStageConfig = BURNING_CHURCH_STAGE
): BattleBackgroundRect {
  if (viewportWidth <= 0 || viewportHeight <= 0) {
    return {
      left: 0,
      top: 0,
      width: stage.backgroundNativeWidth,
      height: stage.backgroundNativeHeight,
    };
  }

  const nativeRatio = stage.backgroundNativeWidth / stage.backgroundNativeHeight;
  const viewRatio = viewportWidth / viewportHeight;

  if (viewRatio >= nativeRatio) {
    // Wider viewport (e.g. 844x390 phone): bias vertical crop downward so full battle floor stays visible
    const width = viewportWidth;
    const height = width / nativeRatio;
    const overflowY = Math.max(0, height - viewportHeight);
    const cropBiasY = viewRatio > 1.95 ? 0.88 : 0.62;
    return {
      left: 0,
      top: -overflowY * cropBiasY,
      width,
      height,
    };
  }

  // Narrower viewport (e.g. 1180x820 tablet): match height, center symmetrically
  const height = viewportHeight;
  const width = height * nativeRatio;
  return {
    left: (viewportWidth - width) / 2,
    top: 0,
    width,
    height,
  };
}

/**
 * Maps a normalized background floor coordinate to viewport pixel coordinates.
 */
export function projectFloorPoint(
  normX: number,
  normY: number,
  bgRect: BattleBackgroundRect
): { x: number; y: number } {
  return {
    x: bgRect.left + normX * bgRect.width,
    y: bgRect.top + normY * bgRect.height,
  };
}

/**
 * Configurable triangular 3v3 formation mapped onto the Burning Church stone floor:
 *
 *        P2                      E2        (rear upper  · 0.90x · y = 0.625)
 *              P1          E1              (front       · 1.00x · y = 0.715)
 *    P3                              E3    (rear lower  · 1.05x · y = 0.790)
 *
 * P3/E3 are staggered slightly outward horizontally so their Medium-scale
 * overhead HP bars never overlap P2/E2 bodies or the center combat lane.
 * Demonstration HP values showcase Healthy (88%), Warning (46%), Critical (22%).
 */
export const DEFAULT_FORMATION_SLOTS: Readonly<Record<BattleSlotId, BattleUnitPlacement>> = {
  P2: {
    slotId: 'P2',
    side: 'PLAYER',
    role: 'REAR_UPPER',
    x: 0.27,
    y: 0.625,
    renderDepth: 625,
    facing: 'right',
    perspectiveScale: BATTLE_CHARACTER_SCALE_POLICY.rearUpperScale,
    demoHpPercent: 46, // Yellow warning demo state
  },
  P1: {
    slotId: 'P1',
    side: 'PLAYER',
    role: 'FRONT',
    x: 0.385,
    y: 0.715,
    renderDepth: 715,
    facing: 'right',
    perspectiveScale: BATTLE_CHARACTER_SCALE_POLICY.frontScale,
    demoHpPercent: 88, // Green healthy demo state
  },
  P3: {
    slotId: 'P3',
    side: 'PLAYER',
    role: 'REAR_LOWER',
    x: 0.195,
    y: 0.79,
    renderDepth: 790,
    facing: 'right',
    perspectiveScale: BATTLE_CHARACTER_SCALE_POLICY.rearLowerScale,
    demoHpPercent: 22, // Red critical demo state
  },
  E2: {
    slotId: 'E2',
    side: 'ENEMY',
    role: 'REAR_UPPER',
    x: 0.73,
    y: 0.625,
    renderDepth: 625,
    facing: 'left',
    perspectiveScale: BATTLE_CHARACTER_SCALE_POLICY.rearUpperScale,
    demoHpPercent: 100,
  },
  E1: {
    slotId: 'E1',
    side: 'ENEMY',
    role: 'FRONT',
    x: 0.615,
    y: 0.715,
    renderDepth: 715,
    facing: 'left',
    perspectiveScale: BATTLE_CHARACTER_SCALE_POLICY.frontScale,
    demoHpPercent: 76,
  },
  E3: {
    slotId: 'E3',
    side: 'ENEMY',
    role: 'REAR_LOWER',
    x: 0.805,
    y: 0.79,
    renderDepth: 790,
    facing: 'left',
    perspectiveScale: BATTLE_CHARACTER_SCALE_POLICY.rearLowerScale,
    demoHpPercent: 54,
  },
};

export const PLAYER_SLOT_ORDER: readonly Extract<BattleSlotId, 'P1' | 'P2' | 'P3'>[] = [
  'P2',
  'P1',
  'P3',
];

export const ENEMY_SLOT_ORDER: readonly Extract<BattleSlotId, 'E1' | 'E2' | 'E3'>[] = [
  'E2',
  'E1',
  'E3',
];

/**
 * Temporary prototype player lineup (READ-ONLY demo selection).
 * Does NOT modify player ownership, saved roster, or localStorage data.
 */
export const PROTOTYPE_PLAYER_TEAM: readonly TeamFormationSlot[] = [
  {
    teamSlotId: 'P1',
    riderId: 'heisei_01_kuuga',
    formId: 'form_heisei_01_kuuga_base',
  },
  {
    teamSlotId: 'P2',
    riderId: 'heisei_02_agito',
    formId: 'form_heisei_02_agito_base',
  },
  {
    teamSlotId: 'P3',
    riderId: 'heisei_03_ryuki',
    formId: 'form_heisei_03_ryuki_base',
  },
];

/**
 * Temporary neutral enemy Rider silhouettes for layout preview.
 * Strictly NOT registered in RIDER_DATABASE; no invented element icons.
 */
export const PROTOTYPE_ENEMY_PLACEHOLDERS: readonly BattleEnemyPlaceholder[] = [
  {
    slotId: 'E1',
    tempId: 'temp_enemy_01',
    displayLabel: 'Enemy 01',
    accentColor: '#D74444',
    silhouetteVariant: 'front',
    demoHpPercent: 76,
  },
  {
    slotId: 'E2',
    tempId: 'temp_enemy_02',
    displayLabel: 'Enemy 02',
    accentColor: '#B83636',
    silhouetteVariant: 'upper',
    demoHpPercent: 100,
  },
  {
    slotId: 'E3',
    tempId: 'temp_enemy_03',
    displayLabel: 'Enemy 03',
    accentColor: '#9E2D2D',
    silhouetteVariant: 'lower',
    demoHpPercent: 54,
  },
];

/**
 * Logical Battle Layer stack order separating architecture, floor, shadows,
 * depth-sorted characters, overhead HUD, and floating Battle Control.
 */
export const BATTLE_LAYER_Z_INDEX = {
  backgroundArchitecture: 1,
  battlefieldFloor: 3,
  contactShadows: 6,
  characterSprites: 10,
  overheadHud: 20,
  floatingHud: 30,
  debugOverlay: 40,
  overlayModal: 50,
} as const;

/**
 * Head-to-chest portrait framing coordinates (non-destructive CSS object-position)
 * tailored to the transparent Full Art PNGs in public/assets/.
 */
export const FULL_ART_PORTRAIT_FOCUS: Readonly<Record<string, string>> = {
  heisei_01_kuuga: '50% 6%',
  heisei_02_agito: '50% 5%',
  heisei_03_ryuki: '50% 5%',
  heisei_04_faiz: '50% 5%',
  heisei_05_blade: '50% 4%',
  heisei_06_hibiki: '68% 8%',
  heisei_07_kabuto: '54% 8%',
  heisei_08_den_o: '52% 10%',
  heisei_09_kiva: '40% 8%',
  heisei_10_decade: '45% 8%',
};

/** Compact battle status-effect icon contract (Phase 04.4-D). */
export interface OverheadStatusSlotData {
  readonly statusId: string;
  readonly category: 'BUFF' | 'DEBUFF' | 'SHIELD' | 'CONTROL';
  readonly instanceId?: string;
  readonly displayName?: string;
  readonly description?: string;
  readonly stacks?: number;
  readonly magnitude?: number;
  readonly durationMode?: 'SECONDS' | 'ACTIONS' | 'BATTLE_LONG';
  readonly remainingDurationSeconds?: number | null;
  readonly remainingActions?: number | null;
  readonly removable?: boolean;
  readonly shieldAmount?: number;
}
