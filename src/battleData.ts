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

import type { RiderAttribute } from './attributeSystem';
import type { BattleFacingDirection, ElementId, RiderClassId } from './riderDatabase';
import type { TeamFormationSlot } from './skillDatabase';
import { DEFAULT_MAX_SKILL_RESERVATIONS } from './skillDatabase';
import type {
  CombatPosition,
  CombatStats,
  EnemyEncounterDefinition,
  BossPhaseDefinition,
} from './combatState';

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
  readonly kind: 'dungeons' | 'stage';
  readonly stageId?: string;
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
      kind: 'stage' as const,
      stageId: 'stage_ch01_02',
      label: 'STAGE 1-2',
      description: 'Proceed to Stage 1-2: Sanctum Corridor.',
    }),
  }),
  stage_ch01_02: Object.freeze({
    stageId: 'stage_ch01_02',
    rewardsConfigured: false,
    unconfiguredReason: 'Stage 1-2 Gold/EXP drop table not yet configured.',
    goldReward: 0,
    characterExpReward: 0,
    items: Object.freeze([] as readonly BattleStageRewardItemEntry[]),
    firstClearUnlocksResourceDungeonsEasy: false,
    defeatRewardsAllowed: false,
    drawRewardsAllowed: false,
    nextDestination: Object.freeze({
      kind: 'stage' as const,
      stageId: 'stage_ch01_03',
      label: 'STAGE 1-3',
      description: 'Proceed to Stage 1-3: Altar of Ash (Boss).',
    }),
  }),
  stage_ch01_03: Object.freeze({
    stageId: 'stage_ch01_03',
    rewardsConfigured: false,
    unconfiguredReason: 'Stage 1-3 Gold/EXP drop table not yet configured.',
    goldReward: 0,
    characterExpReward: 0,
    items: Object.freeze([] as readonly BattleStageRewardItemEntry[]),
    firstClearUnlocksResourceDungeonsEasy: false,
    defeatRewardsAllowed: false,
    drawRewardsAllowed: false,
    nextDestination: Object.freeze({
      kind: 'dungeons' as const,
      label: 'RESOURCE DUNGEONS',
      description: 'EASY Resource Dungeons unlocked from Chapter 1.',
    }),
  }),
});

export function getStageRewardTable(stageId: string): BattleStageRewardTable | null {
  if (!stageId) return null;
  return STAGE_REWARD_TABLES[stageId] ?? null;
}

export function resolveNextStageDestination(
  stageId: string,
  unlockedDungeonEasyCount: number,
  clearedStageIds?: readonly string[]
): BattleStageNextDestination | null {
  const table = getStageRewardTable(stageId);
  if (!table?.nextDestination) return null;
  if (table.nextDestination.kind === 'dungeons') {
    return unlockedDungeonEasyCount > 0 ? table.nextDestination : null;
  }
  if (table.nextDestination.kind === 'stage') {
    const nextStageId = table.nextDestination.stageId;
    if (!nextStageId) return null;
    const nextStage = getCampaignStageById(nextStageId);
    if (!nextStage || !nextStage.available) return null;
    if (clearedStageIds !== undefined && !isStageEnterable(nextStageId, clearedStageIds)) {
      return null;
    }
    return table.nextDestination;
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

// =============================================================================
// PHASE 05.1 / 05.4 / 05.5 — DATA-DRIVEN CAMPAIGN, CHAPTER & STAGE ARCHITECTURE
// =============================================================================

export type CampaignDifficultyId = 'NORMAL' | 'HARD' | 'HELL';

export interface CampaignDifficultyProfile {
  readonly difficultyId: CampaignDifficultyId;
  readonly label: string;
  readonly labelTh: string;
  readonly available: boolean;
  readonly unconfiguredReason: string | null;
  readonly enemyStatMultiplier: number;
  readonly rewardMultiplier: number;
}

export const CAMPAIGN_DIFFICULTY_PROFILES: Readonly<
  Record<CampaignDifficultyId, CampaignDifficultyProfile>
> = Object.freeze({
  NORMAL: Object.freeze({
    difficultyId: 'NORMAL',
    label: 'NORMAL',
    labelTh: 'ปกติ',
    available: true,
    unconfiguredReason: null,
    enemyStatMultiplier: 1,
    rewardMultiplier: 1,
  }),
  HARD: Object.freeze({
    difficultyId: 'HARD',
    label: 'HARD',
    labelTh: 'ยาก',
    available: false,
    unconfiguredReason: 'HARD difficulty balancing is not configured yet.',
    enemyStatMultiplier: 1,
    rewardMultiplier: 1,
  }),
  HELL: Object.freeze({
    difficultyId: 'HELL',
    label: 'HELL',
    labelTh: 'นรก',
    available: false,
    unconfiguredReason: 'HELL difficulty balancing is not configured yet.',
    enemyStatMultiplier: 1,
    rewardMultiplier: 1,
  }),
});

export type CampaignStageStatus = 'LOCKED' | 'UNLOCKED' | 'CLEARED' | 'UNAVAILABLE';

export interface CampaignWaveDefinition {
  readonly waveNumber: number;
  readonly label: string;
  readonly isBossWave?: boolean;
  readonly enemies: readonly EnemyEncounterDefinition[];
}

export interface CampaignStageDefinition {
  readonly stageId: string;
  readonly chapterId: string;
  readonly stageCode: string;
  readonly stageName: string;
  readonly stageNameTh: string;
  readonly description: string;
  readonly descriptionTh: string;
  readonly order: number;
  readonly available: boolean;
  readonly backgroundAsset: string;
  readonly backgroundNativeWidth: number;
  readonly backgroundNativeHeight: number;
  readonly floorRegion: BattleFloorRegion;
  readonly supportedTeamSize: Readonly<{ readonly min: number; readonly max: number }>;
  readonly difficultyId: CampaignDifficultyId;
  readonly prerequisiteStageIds: readonly string[];
  readonly rewardTableId: string;
  readonly hasBossEncounter: boolean;
  readonly bossDisplayName?: string;
  readonly waves: readonly CampaignWaveDefinition[];
}

export interface CampaignChapterDefinition {
  readonly chapterId: string;
  readonly chapterCode: string;
  readonly chapterName: string;
  readonly chapterNameTh: string;
  readonly themeLabel: string;
  readonly themeLabelTh: string;
  readonly order: number;
  readonly available: boolean;
  readonly backgroundAsset: string;
  readonly stageIds: readonly string[];
  readonly unlockPrerequisiteStageIds: readonly string[];
  readonly completionRequiredStageIds: readonly string[];
}

export interface CampaignValidationIssue {
  readonly severity: 'error' | 'warning';
  readonly code: string;
  readonly targetId: string;
  readonly message: string;
}

export interface ChapterProgressSummary {
  readonly chapterId: string;
  readonly status: CampaignStageStatus;
  readonly clearedCount: number;
  readonly totalStages: number;
  readonly completionPercent: number;
  readonly isCompleted: boolean;
  readonly nextUnlockedStageId: string | null;
}

function makeFixtureStats(
  hp: number,
  attack: number,
  defense: number,
  speed: number,
  criticalRate: number,
  effectHitRate: number,
  effectResistance: number,
  blockRate: number
): CombatStats {
  return {
    hp,
    attack,
    defense,
    speed,
    criticalRate,
    criticalDamage: 150,
    effectHitRate,
    effectResistance,
    blockRate,
    healingBonus: 0,
  };
}

function makePlaceholderEnemy(params: {
  enemyId: string;
  displayName: string;
  slotId: Extract<BattleSlotId, 'E1' | 'E2' | 'E3'>;
  position: CombatPosition;
  level: number;
  classId: RiderClassId;
  stats: CombatStats;
  silhouetteVariant: 'front' | 'upper' | 'lower';
  accentColor: string;
  aiPersonality?: EnemyEncounterDefinition['aiPersonality'];
  isBoss?: boolean;
  bossTitle?: string;
  bossPhases?: readonly BossPhaseDefinition[];
  attribute?: RiderAttribute | null;
  element?: ElementId | null;
  battleSpriteAsset?: string | null;
  portraitAsset?: string | null;
}): EnemyEncounterDefinition {
  return {
    enemyId: params.enemyId,
    displayName: params.displayName,
    slotId: params.slotId,
    position: params.position,
    level: params.level,
    attribute: params.attribute,
    element: params.element ?? null,
    classId: params.classId,
    baseStats: params.stats,
    skillIds: {
      basicAttack: null,
      activeSkill: null,
      ultimateSkill: null,
      passiveSkill: null,
    },
    battleSpriteAsset: params.battleSpriteAsset ?? null,
    portraitAsset: params.portraitAsset ?? null,
    silhouetteVariant: params.silhouetteVariant,
    accentColor: params.accentColor,
    aiPersonality: params.aiPersonality,
    isBoss: params.isBoss,
    bossTitle: params.bossTitle,
    bossPhases: params.bossPhases,
    isTemporaryFixture: true,
  };
}

const STAGE_1_1_WAVES: readonly CampaignWaveDefinition[] = Object.freeze([
  Object.freeze({
    waveNumber: 1,
    label: 'Wave 1',
    isBossWave: false,
    enemies: Object.freeze([
      makePlaceholderEnemy({
        enemyId: 'dev_fixture_villain_rider_01',
        displayName: PROTOTYPE_ENEMY_PLACEHOLDERS[0]?.displayLabel ?? 'Enemy 01',
        slotId: 'E1',
        position: 'front',
        level: 1,
        classId: 'TANK',
        stats: makeFixtureStats(1200, 95, 90, 75, 5, 0, 10, 10),
        silhouetteVariant: 'front',
        accentColor: '#D74444',
      }),
      makePlaceholderEnemy({
        enemyId: 'dev_fixture_villain_rider_02',
        displayName: PROTOTYPE_ENEMY_PLACEHOLDERS[1]?.displayLabel ?? 'Enemy 02',
        slotId: 'E2',
        position: 'rearUpper',
        level: 1,
        classId: 'DPS',
        stats: makeFixtureStats(950, 120, 65, 100, 10, 5, 0, 0),
        silhouetteVariant: 'upper',
        accentColor: '#B83636',
      }),
      makePlaceholderEnemy({
        enemyId: 'dev_fixture_villain_rider_03',
        displayName: PROTOTYPE_ENEMY_PLACEHOLDERS[2]?.displayLabel ?? 'Enemy 03',
        slotId: 'E3',
        position: 'rearLower',
        level: 1,
        classId: 'DPS',
        stats: makeFixtureStats(900, 115, 60, 110, 10, 5, 0, 0),
        silhouetteVariant: 'lower',
        accentColor: '#9E2D2D',
      }),
    ]),
  }),
]);

const STAGE_1_2_WAVES: readonly CampaignWaveDefinition[] = Object.freeze([
  Object.freeze({
    waveNumber: 1,
    label: 'Vanguard Patrol',
    isBossWave: false,
    enemies: Object.freeze([
      makePlaceholderEnemy({
        enemyId: 'ch01_02_w1_vanguard',
        displayName: 'Ashen Guard',
        slotId: 'E1',
        position: 'front',
        level: 2,
        classId: 'TANK',
        stats: makeFixtureStats(1250, 100, 92, 78, 6, 0, 10, 10),
        silhouetteVariant: 'front',
        accentColor: '#C43B3B',
        aiPersonality: 'DEFENSIVE',
      }),
      makePlaceholderEnemy({
        enemyId: 'ch01_02_w1_striker',
        displayName: 'Cinder Stalker',
        slotId: 'E2',
        position: 'rearUpper',
        level: 2,
        classId: 'DPS',
        stats: makeFixtureStats(980, 124, 68, 104, 10, 5, 5, 0),
        silhouetteVariant: 'upper',
        accentColor: '#A83232',
        aiPersonality: 'AGGRESSIVE',
      }),
    ]),
  }),
  Object.freeze({
    waveNumber: 2,
    label: 'Corridor Ambush',
    isBossWave: false,
    enemies: Object.freeze([
      makePlaceholderEnemy({
        enemyId: 'ch01_02_w2_shield',
        displayName: 'Bat Monster',
        slotId: 'E1',
        position: 'front',
        level: 2,
        classId: 'TANK',
        stats: makeFixtureStats(1380, 108, 98, 80, 6, 0, 12, 12),
        silhouetteVariant: 'front',
        accentColor: '#7C3AED',
        aiPersonality: 'DEFENSIVE',
        battleSpriteAsset: '/assets/aistudio/A8550BAA-024E-4B40-8FE4-2A524769EB84_01e24f49.png',
        portraitAsset: '/assets/aistudio/21CF5E22-0C8D-475C-A015-D1037004DC14_637f7abe.png',
      }),
      makePlaceholderEnemy({
        enemyId: 'ch01_02_w2_raider_a',
        displayName: 'Ember Striker',
        slotId: 'E2',
        position: 'rearUpper',
        level: 2,
        classId: 'DPS',
        stats: makeFixtureStats(1020, 130, 70, 108, 12, 5, 5, 0),
        silhouetteVariant: 'upper',
        accentColor: '#B83636',
        aiPersonality: 'AGGRESSIVE',
      }),
      makePlaceholderEnemy({
        enemyId: 'ch01_02_w2_raider_b',
        displayName: 'Night Skirmisher',
        slotId: 'E3',
        position: 'rearLower',
        level: 2,
        classId: 'DPS',
        stats: makeFixtureStats(980, 126, 65, 112, 10, 5, 5, 0),
        silhouetteVariant: 'lower',
        accentColor: '#9E2D2D',
        aiPersonality: 'BALANCED',
      }),
    ]),
  }),
]);

const STAGE_1_3_WAVES: readonly CampaignWaveDefinition[] = Object.freeze([
  Object.freeze({
    waveNumber: 1,
    label: 'Outer Nave',
    isBossWave: false,
    enemies: Object.freeze([
      makePlaceholderEnemy({
        enemyId: 'ch01_03_w1_guard',
        displayName: 'Nave Defender',
        slotId: 'E1',
        position: 'front',
        level: 3,
        classId: 'TANK',
        stats: makeFixtureStats(1320, 105, 95, 80, 6, 0, 10, 10),
        silhouetteVariant: 'front',
        accentColor: '#C43B3B',
        aiPersonality: 'DEFENSIVE',
      }),
      makePlaceholderEnemy({
        enemyId: 'ch01_03_w1_hound',
        displayName: 'Ash Stalker',
        slotId: 'E3',
        position: 'rearLower',
        level: 3,
        classId: 'DPS',
        stats: makeFixtureStats(1000, 128, 68, 106, 10, 5, 5, 0),
        silhouetteVariant: 'lower',
        accentColor: '#9E2D2D',
        aiPersonality: 'AGGRESSIVE',
      }),
    ]),
  }),
  Object.freeze({
    waveNumber: 2,
    label: 'Altar Guard',
    isBossWave: false,
    enemies: Object.freeze([
      makePlaceholderEnemy({
        enemyId: 'ch01_03_w2_warden',
        displayName: 'Altar Bulwark',
        slotId: 'E1',
        position: 'front',
        level: 3,
        classId: 'TANK',
        stats: makeFixtureStats(1420, 112, 100, 82, 6, 0, 12, 12),
        silhouetteVariant: 'front',
        accentColor: '#D74444',
        aiPersonality: 'DEFENSIVE',
      }),
      makePlaceholderEnemy({
        enemyId: 'ch01_03_w2_acolyte',
        displayName: 'Crimson Raider',
        slotId: 'E2',
        position: 'rearUpper',
        level: 3,
        classId: 'DPS',
        stats: makeFixtureStats(1040, 132, 72, 110, 12, 5, 5, 0),
        silhouetteVariant: 'upper',
        accentColor: '#B83636',
        aiPersonality: 'AGGRESSIVE',
      }),
    ]),
  }),
  Object.freeze({
    waveNumber: 3,
    label: 'Final Boss',
    isBossWave: true,
    enemies: Object.freeze([
      makePlaceholderEnemy({
        enemyId: 'ch01_03_boss_sanctum_warden',
        displayName: 'Spider Boss',
        slotId: 'E1',
        position: 'front',
        level: 4,
        classId: 'TANK',
        stats: makeFixtureStats(3200, 148, 112, 92, 12, 8, 20, 14),
        silhouetteVariant: 'front',
        accentColor: '#F59E0B',
        aiPersonality: 'BOSS',
        isBoss: true,
        bossTitle: 'Keeper of the Burning Church',
        bossPhases: Object.freeze([] as readonly BossPhaseDefinition[]),
        battleSpriteAsset: '/assets/aistudio/8B47A5CA-D7A0-4F3B-B26E-5003FEB4A5B4_bb5c1ba6.png',
        portraitAsset: '/assets/aistudio/050B7477-EF0A-400C-9637-910C6000501D_90c39a43.png',
      }),
      makePlaceholderEnemy({
        enemyId: 'ch01_03_w3_escort_a',
        displayName: 'Ashen Escort',
        slotId: 'E2',
        position: 'rearUpper',
        level: 3,
        classId: 'DPS',
        stats: makeFixtureStats(950, 118, 68, 102, 10, 5, 5, 0),
        silhouetteVariant: 'upper',
        accentColor: '#B83636',
        aiPersonality: 'AGGRESSIVE',
      }),
    ]),
  }),
]);

export const CHAPTER_01_BURNING_CHURCH: CampaignChapterDefinition = Object.freeze({
  chapterId: 'chapter_01_burning_church',
  chapterCode: 'CHAPTER 01',
  chapterName: 'Burning Church',
  chapterNameTh: 'โบสถ์เพลิงผลาญ',
  themeLabel: 'Gothic Ruins · Normal',
  themeLabelTh: 'ซากวิหารโกธิค · ปกติ',
  order: 1,
  available: true,
  backgroundAsset: BURNING_CHURCH_STAGE.backgroundAsset,
  stageIds: Object.freeze([
    BURNING_CHURCH_STAGE.stageId,
    'stage_ch01_02',
    'stage_ch01_03',
  ]),
  unlockPrerequisiteStageIds: Object.freeze([]),
  completionRequiredStageIds: Object.freeze([
    BURNING_CHURCH_STAGE.stageId,
    'stage_ch01_02',
    'stage_ch01_03',
  ]),
});

export const CAMPAIGN_CHAPTERS: readonly CampaignChapterDefinition[] = Object.freeze([
  CHAPTER_01_BURNING_CHURCH,
]);

export const CAMPAIGN_STAGES: readonly CampaignStageDefinition[] = Object.freeze([
  Object.freeze({
    stageId: BURNING_CHURCH_STAGE.stageId,
    chapterId: CHAPTER_01_BURNING_CHURCH.chapterId,
    stageCode: BURNING_CHURCH_STAGE.stageCode,
    stageName: BURNING_CHURCH_STAGE.stageName,
    stageNameTh: 'โบสถ์เพลิงผลาญ',
    description: 'Clear the vanguard at the entrance of the Burning Church.',
    descriptionTh: 'ปราบกองลาดตระเวนหน้าทางเข้าโบสถ์เพลิงผลาญ',
    order: 1,
    available: true,
    backgroundAsset: BURNING_CHURCH_STAGE.backgroundAsset,
    backgroundNativeWidth: BURNING_CHURCH_STAGE.backgroundNativeWidth,
    backgroundNativeHeight: BURNING_CHURCH_STAGE.backgroundNativeHeight,
    floorRegion: BURNING_CHURCH_STAGE.floorRegion,
    supportedTeamSize: Object.freeze({ min: 1, max: 3 }),
    difficultyId: 'NORMAL',
    prerequisiteStageIds: Object.freeze([]),
    rewardTableId: BURNING_CHURCH_STAGE.stageId,
    hasBossEncounter: false,
    waves: STAGE_1_1_WAVES,
  }),
  Object.freeze({
    stageId: 'stage_ch01_02',
    chapterId: CHAPTER_01_BURNING_CHURCH.chapterId,
    stageCode: 'STAGE 1-2',
    stageName: 'Sanctum Corridor',
    stageNameTh: 'โถงทางเดินศักดิ์สิทธิ์',
    description: 'Push through two consecutive ambush waves inside the sanctum.',
    descriptionTh: 'ฝ่าด่านซุ่มโจมตี 2 ระลอกภายในโถงทางเดินของวิหาร',
    order: 2,
    available: true,
    backgroundAsset: BURNING_CHURCH_STAGE.backgroundAsset,
    backgroundNativeWidth: BURNING_CHURCH_STAGE.backgroundNativeWidth,
    backgroundNativeHeight: BURNING_CHURCH_STAGE.backgroundNativeHeight,
    floorRegion: BURNING_CHURCH_STAGE.floorRegion,
    supportedTeamSize: Object.freeze({ min: 1, max: 3 }),
    difficultyId: 'NORMAL',
    prerequisiteStageIds: Object.freeze([BURNING_CHURCH_STAGE.stageId]),
    rewardTableId: 'stage_ch01_02',
    hasBossEncounter: false,
    waves: STAGE_1_2_WAVES,
  }),
  Object.freeze({
    stageId: 'stage_ch01_03',
    chapterId: CHAPTER_01_BURNING_CHURCH.chapterId,
    stageCode: 'STAGE 1-3',
    stageName: 'Altar of Ash',
    stageNameTh: 'แท่นบูชาเถ้าถ่าน',
    description: 'Endure three waves and defeat the Sanctum Warden at the altar.',
    descriptionTh: 'ฝ่าด่าน 3 ระลอกและโค่นผู้พิทักษ์แท่นบูชา',
    order: 3,
    available: true,
    backgroundAsset: BURNING_CHURCH_STAGE.backgroundAsset,
    backgroundNativeWidth: BURNING_CHURCH_STAGE.backgroundNativeWidth,
    backgroundNativeHeight: BURNING_CHURCH_STAGE.backgroundNativeHeight,
    floorRegion: BURNING_CHURCH_STAGE.floorRegion,
    supportedTeamSize: Object.freeze({ min: 1, max: 3 }),
    difficultyId: 'NORMAL',
    prerequisiteStageIds: Object.freeze(['stage_ch01_02']),
    rewardTableId: 'stage_ch01_03',
    hasBossEncounter: true,
    bossDisplayName: 'Spider Boss',
    waves: STAGE_1_3_WAVES,
  }),
]);

export function getCampaignChapterById(
  chapterId: string | null | undefined
): CampaignChapterDefinition | null {
  if (!chapterId) return null;
  return CAMPAIGN_CHAPTERS.find((c) => c.chapterId === chapterId) ?? null;
}

export function getCampaignStageById(
  stageId: string | null | undefined
): CampaignStageDefinition | null {
  if (!stageId) return null;
  return CAMPAIGN_STAGES.find((s) => s.stageId === stageId) ?? null;
}

export function getChapterStages(chapterId: string): readonly CampaignStageDefinition[] {
  const chapter = getCampaignChapterById(chapterId);
  if (!chapter) return [];
  const byId = new Map(CAMPAIGN_STAGES.map((s) => [s.stageId, s]));
  return chapter.stageIds
    .map((id) => byId.get(id))
    .filter((s): s is CampaignStageDefinition => Boolean(s));
}

export function evaluateStageStatus(
  stageId: string,
  clearedStageIds: readonly string[]
): CampaignStageStatus {
  const stage = getCampaignStageById(stageId);
  if (!stage || !stage.available) return 'UNAVAILABLE';
  const clearedSet = new Set(clearedStageIds);
  if (clearedSet.has(stage.stageId)) return 'CLEARED';
  const allPrereqsCleared = stage.prerequisiteStageIds.every((id) => clearedSet.has(id));
  return allPrereqsCleared ? 'UNLOCKED' : 'LOCKED';
}

export function isStageEnterable(
  stageId: string,
  clearedStageIds: readonly string[]
): boolean {
  const status = evaluateStageStatus(stageId, clearedStageIds);
  return status === 'UNLOCKED' || status === 'CLEARED';
}

export function evaluateChapterStatus(
  chapterId: string,
  clearedStageIds: readonly string[]
): CampaignStageStatus {
  const chapter = getCampaignChapterById(chapterId);
  if (!chapter || !chapter.available) return 'UNAVAILABLE';
  const clearedSet = new Set(clearedStageIds);
  const allPrereqsCleared = chapter.unlockPrerequisiteStageIds.every((id) =>
    clearedSet.has(id)
  );
  if (!allPrereqsCleared) return 'LOCKED';
  const isDone =
    chapter.completionRequiredStageIds.length > 0 &&
    chapter.completionRequiredStageIds.every((id) => clearedSet.has(id));
  return isDone ? 'CLEARED' : 'UNLOCKED';
}

export function getChapterProgressSummary(
  chapterId: string,
  clearedStageIds: readonly string[]
): ChapterProgressSummary {
  const stages = getChapterStages(chapterId);
  const status = evaluateChapterStatus(chapterId, clearedStageIds);
  const clearedSet = new Set(clearedStageIds);
  const clearedCount = stages.filter((s) => clearedSet.has(s.stageId)).length;
  const totalStages = stages.length;
  const completionPercent =
    totalStages > 0 ? Math.round((clearedCount / totalStages) * 100) : 0;
  const nextStage = stages.find(
    (s) => evaluateStageStatus(s.stageId, clearedStageIds) === 'UNLOCKED'
  );
  return {
    chapterId,
    status,
    clearedCount,
    totalStages,
    completionPercent,
    isCompleted: status === 'CLEARED',
    nextUnlockedStageId: nextStage?.stageId ?? null,
  };
}

export function toBattleStageConfig(stage: CampaignStageDefinition): BattleStageConfig {
  return {
    stageId: stage.stageId,
    stageCode: stage.stageCode,
    stageName: stage.stageName,
    waveCurrent: 1,
    waveTotal: Math.max(1, stage.waves.length),
    backgroundAsset: stage.backgroundAsset,
    backgroundNativeWidth: stage.backgroundNativeWidth,
    backgroundNativeHeight: stage.backgroundNativeHeight,
    floorRegion: stage.floorRegion,
    activeCameraMode: stage.hasBossEncounter ? 'BOSS' : 'DEFAULT',
    maxReservations: DEFAULT_MAX_SKILL_RESERVATIONS,
  };
}

/**
 * Validates Campaign Chapters & Stages for structural integrity and
 * prerequisite cycles. Pure & deterministic so it can run inside tests.
 */
export function validateCampaignData(
  chapters: readonly CampaignChapterDefinition[] = CAMPAIGN_CHAPTERS,
  stages: readonly CampaignStageDefinition[] = CAMPAIGN_STAGES
): readonly CampaignValidationIssue[] {
  const issues: CampaignValidationIssue[] = [];
  const chapterIds = new Set<string>();
  const stageIds = new Set<string>();
  const stageById = new Map<string, CampaignStageDefinition>();

  for (const chapter of chapters) {
    if (chapterIds.has(chapter.chapterId)) {
      issues.push({
        severity: 'error',
        code: 'DUPLICATE_CHAPTER_ID',
        targetId: chapter.chapterId,
        message: `Duplicate chapterId "${chapter.chapterId}".`,
      });
    }
    chapterIds.add(chapter.chapterId);
    if (!chapter.backgroundAsset) {
      issues.push({
        severity: 'error',
        code: 'MISSING_CHAPTER_BACKGROUND',
        targetId: chapter.chapterId,
        message: `Chapter "${chapter.chapterId}" is missing backgroundAsset.`,
      });
    }
    if (chapter.stageIds.length === 0) {
      issues.push({
        severity: 'error',
        code: 'EMPTY_CHAPTER',
        targetId: chapter.chapterId,
        message: `Chapter "${chapter.chapterId}" has no stages.`,
      });
    }
  }

  for (const stage of stages) {
    if (stageIds.has(stage.stageId)) {
      issues.push({
        severity: 'error',
        code: 'DUPLICATE_STAGE_ID',
        targetId: stage.stageId,
        message: `Duplicate stageId "${stage.stageId}".`,
      });
    }
    stageIds.add(stage.stageId);
    stageById.set(stage.stageId, stage);

    if (!chapterIds.has(stage.chapterId)) {
      issues.push({
        severity: 'error',
        code: 'INVALID_PARENT_CHAPTER',
        targetId: stage.stageId,
        message: `Stage "${stage.stageId}" references missing chapter "${stage.chapterId}".`,
      });
    }
    if (!stage.backgroundAsset) {
      issues.push({
        severity: 'error',
        code: 'MISSING_STAGE_BACKGROUND',
        targetId: stage.stageId,
        message: `Stage "${stage.stageId}" is missing backgroundAsset.`,
      });
    }
    if (
      stage.supportedTeamSize.min < 1 ||
      stage.supportedTeamSize.max > 3 ||
      stage.supportedTeamSize.min > stage.supportedTeamSize.max
    ) {
      issues.push({
        severity: 'error',
        code: 'INVALID_TEAM_SIZE',
        targetId: stage.stageId,
        message: `Stage "${stage.stageId}" has invalid supportedTeamSize (${stage.supportedTeamSize.min}..${stage.supportedTeamSize.max}).`,
      });
    }
    if (!getStageRewardTable(stage.rewardTableId)) {
      issues.push({
        severity: 'error',
        code: 'MISSING_REWARD_TABLE',
        targetId: stage.stageId,
        message: `Stage "${stage.stageId}" references missing reward table "${stage.rewardTableId}".`,
      });
    }
    if (stage.waves.length === 0) {
      issues.push({
        severity: 'error',
        code: 'EMPTY_STAGE_WAVES',
        targetId: stage.stageId,
        message: `Stage "${stage.stageId}" has no waves configured.`,
      });
    }

    const validSlots = new Set<string>(ENEMY_SLOT_ORDER);
    let foundBossUnit = false;
    for (const wave of stage.waves) {
      if (wave.enemies.length === 0) {
        issues.push({
          severity: 'error',
          code: 'EMPTY_WAVE',
          targetId: `${stage.stageId}:wave${wave.waveNumber}`,
          message: `Stage "${stage.stageId}" Wave ${wave.waveNumber} has no enemies.`,
        });
      }
      const seenSlots = new Set<string>();
      for (const enemy of wave.enemies) {
        if (!validSlots.has(enemy.slotId)) {
          issues.push({
            severity: 'error',
            code: 'INVALID_ENEMY_SLOT',
            targetId: `${stage.stageId}:wave${wave.waveNumber}:${enemy.enemyId}`,
            message: `Enemy "${enemy.enemyId}" uses invalid slot "${enemy.slotId}".`,
          });
        }
        if (seenSlots.has(enemy.slotId)) {
          issues.push({
            severity: 'error',
            code: 'DUPLICATE_ENEMY_SLOT',
            targetId: `${stage.stageId}:wave${wave.waveNumber}:${enemy.slotId}`,
            message: `Duplicate enemy slot "${enemy.slotId}" in Wave ${wave.waveNumber}.`,
          });
        }
        seenSlots.add(enemy.slotId);
        if (!Number.isFinite(enemy.baseStats.hp) || enemy.baseStats.hp <= 0) {
          issues.push({
            severity: 'error',
            code: 'INVALID_ENEMY_HP',
            targetId: enemy.enemyId,
            message: `Enemy "${enemy.enemyId}" has invalid HP (${enemy.baseStats.hp}).`,
          });
        }
        if (!Number.isFinite(enemy.baseStats.speed) || enemy.baseStats.speed <= 0) {
          issues.push({
            severity: 'error',
            code: 'INVALID_ENEMY_SPEED',
            targetId: enemy.enemyId,
            message: `Enemy "${enemy.enemyId}" has invalid SPD (${enemy.baseStats.speed}).`,
          });
        }
        if (enemy.isBoss) {
          foundBossUnit = true;
        }
      }
    }

    if (stage.hasBossEncounter && !foundBossUnit) {
      issues.push({
        severity: 'error',
        code: 'MISSING_BOSS_UNIT',
        targetId: stage.stageId,
        message: `Stage "${stage.stageId}" declares hasBossEncounter=true without any isBoss enemy unit.`,
      });
    }
  }

  for (const chapter of chapters) {
    for (const refStageId of chapter.stageIds) {
      if (!stageById.has(refStageId)) {
        issues.push({
          severity: 'error',
          code: 'MISSING_CHAPTER_STAGE_REF',
          targetId: `${chapter.chapterId}:${refStageId}`,
          message: `Chapter "${chapter.chapterId}" references missing stage "${refStageId}".`,
        });
      }
    }
  }

  // Prerequisite reference checks + DFS cycle detection
  const visitState = new Map<string, 1 | 2>();
  const detectCycle = (stageId: string): void => {
    const state = visitState.get(stageId);
    if (state === 2) return;
    if (state === 1) {
      issues.push({
        severity: 'error',
        code: 'PREREQUISITE_CYCLE',
        targetId: stageId,
        message: `Circular prerequisite detected involving stage "${stageId}".`,
      });
      return;
    }
    visitState.set(stageId, 1);
    const stage = stageById.get(stageId);
    if (stage) {
      for (const prereqId of stage.prerequisiteStageIds) {
        if (!stageById.has(prereqId)) {
          issues.push({
            severity: 'error',
            code: 'MISSING_PREREQUISITE_STAGE',
            targetId: `${stageId}:${prereqId}`,
            message: `Stage "${stageId}" references missing prerequisite "${prereqId}".`,
          });
        } else {
          detectCycle(prereqId);
        }
      }
    }
    visitState.set(stageId, 2);
  };

  for (const stage of stages) {
    detectCycle(stage.stageId);
  }

  return issues;
}
