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
import type { EquipmentSetId } from './progression/equipmentDatabase';
import type { TeamFormationSlot } from './skillDatabase';
import { DEFAULT_MAX_SKILL_RESERVATIONS } from './skillDatabase';
import type {
  CombatPosition,
  CombatStats,
  EnemyEncounterDefinition,
  BossPhaseDefinition,
} from './combatState';
import {
  MONSTER_SKILL_IDS,
  UNIVERSAL_MONSTER_SCALE_RATIO,
  computeMonsterBaseStats,
} from './monsterDatabase';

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

export type CampaignEquipmentRarityTier = 'R' | 'SR' | 'SSR' | 'UR';

export interface BattleStageEquipmentDropRule {
  /** Probability (0..1) of rolling an equipment drop on repeat clear. */
  readonly dropChance: number;
  /** Number of guaranteed equipment drops on first clear (0 or 1). */
  readonly firstClearGuaranteedCount: number;
  /** Maximum equipment pieces that can drop on a single victory. */
  readonly maxDrops: number;
  /** Allowed equipment set IDs (uses only approved sets with physical icons). */
  readonly setPool: readonly EquipmentSetId[];
  /** Relative rarity weights (R/SR/SSR/UR — never guarantees UR/SECRET every clear). */
  readonly rarityWeights: Readonly<Partial<Record<CampaignEquipmentRarityTier, number>>>;
  /** Minimum rarity enforced when a first-clear guaranteed drop rolls. */
  readonly firstClearMinRarity?: Exclude<CampaignEquipmentRarityTier, 'UR'>;
}

export interface BattleStageRewardTable {
  readonly stageId: string;
  readonly rewardsConfigured: boolean;
  readonly unconfiguredReason: string | null;
  readonly goldReward: number;
  /** Total Gold paid on first clear (replaces `goldReward`; NOT stacked on top of repeat payout). */
  readonly firstClearGoldReward?: number;
  readonly characterExpReward: number;
  readonly items: readonly BattleStageRewardItemEntry[];
  /** One-time bonus items granted ONLY on first clear (never repeated on farm clears). */
  readonly firstClearItems?: readonly BattleStageRewardItemEntry[];
  /** Optional authoritative Campaign equipment drop table. */
  readonly equipmentDrop?: BattleStageEquipmentDropRule;
  readonly firstClearUnlocksResourceDungeonsEasy: boolean;
  readonly defeatRewardsAllowed: boolean;
  readonly drawRewardsAllowed: boolean;
  readonly nextDestination: BattleStageNextDestination | null;
}

// =============================================================================
// CHAPTER 01 BALANCE V1.0 (PHASE 05.9-E) — STAGE SCALING & REWARD ECONOMY
// =============================================================================

export const CHAPTER_01_STAGE_STAT_MULTIPLIERS: Readonly<Record<string, number>> = Object.freeze({
  [BURNING_CHURCH_STAGE.stageId]: 1.0,
  stage_ch01_02: 1.06,
  stage_ch01_03: 1.12,
  stage_ch01_04: 1.18,
  stage_ch01_05: 1.24,
  stage_ch01_06: 1.28,
  stage_ch01_07: 1.34,
  stage_ch01_08: 1.4,
  stage_ch01_09: 1.46,
  stage_ch01_10: 1.52,
});

export const CHAPTER_01_REPEAT_REWARD_BASE_GOLD = 100 as const;

export const CHAPTER_01_STAGE_REWARD_MULTIPLIERS: Readonly<Record<string, number>> = Object.freeze({
  [BURNING_CHURCH_STAGE.stageId]: 1.0,
  stage_ch01_02: 1.12,
  stage_ch01_03: 1.24,
  stage_ch01_04: 1.36,
  stage_ch01_05: 1.55,
  stage_ch01_06: 1.65,
  stage_ch01_07: 1.78,
  stage_ch01_08: 1.91,
  stage_ch01_09: 2.05,
  stage_ch01_10: 2.25,
});

export const CHAPTER_01_FIRST_CLEAR_TOTAL_MULTIPLIERS: Readonly<Record<string, number>> = Object.freeze({
  [BURNING_CHURCH_STAGE.stageId]: 2.0,
  stage_ch01_02: 2.0,
  stage_ch01_03: 2.0,
  stage_ch01_04: 2.0,
  stage_ch01_05: 2.5,
  stage_ch01_06: 2.0,
  stage_ch01_07: 2.0,
  stage_ch01_08: 2.0,
  stage_ch01_09: 2.0,
  stage_ch01_10: 3.0,
});

function makeChapter01GoldRewards(stageId: string): {
  readonly goldReward: number;
  readonly firstClearGoldReward: number;
} {
  const repeatMult = CHAPTER_01_STAGE_REWARD_MULTIPLIERS[stageId] ?? 1.0;
  const firstMult = CHAPTER_01_FIRST_CLEAR_TOTAL_MULTIPLIERS[stageId] ?? 2.0;
  const goldReward = Math.round(CHAPTER_01_REPEAT_REWARD_BASE_GOLD * repeatMult);
  const firstClearGoldReward = Math.round(goldReward * firstMult);
  return { goldReward, firstClearGoldReward };
}

const CH01_ALL_APPROVED_SETS: readonly EquipmentSetId[] = Object.freeze([
  'assault',
  'vitality',
  'guardian',
  'precision',
  'focus',
  'resistance',
  'fortress',
  'recovery',
  'velocity',
  'destruction',
  'penetration',
  'immortal',
]);

export const STAGE_REWARD_TABLES: Readonly<Record<string, BattleStageRewardTable>> = Object.freeze({
  [BURNING_CHURCH_STAGE.stageId]: Object.freeze({
    stageId: BURNING_CHURCH_STAGE.stageId,
    rewardsConfigured: true,
    unconfiguredReason: null,
    ...makeChapter01GoldRewards(BURNING_CHURCH_STAGE.stageId),
    characterExpReward: 0,
    items: Object.freeze([
      Object.freeze({ itemId: 'enhancement_stone_basic', quantity: 2 }),
    ] as readonly BattleStageRewardItemEntry[]),
    firstClearItems: Object.freeze([
      Object.freeze({ itemId: 'summon_ticket_standard', quantity: 1 }),
    ] as readonly BattleStageRewardItemEntry[]),
    equipmentDrop: Object.freeze({
      dropChance: 0.35,
      firstClearGuaranteedCount: 1,
      maxDrops: 1,
      setPool: Object.freeze(['assault', 'vitality', 'guardian'] as readonly EquipmentSetId[]),
      rarityWeights: Object.freeze({ R: 75, SR: 25 }),
      firstClearMinRarity: 'R',
    }),
    firstClearUnlocksResourceDungeonsEasy: true,
    defeatRewardsAllowed: false,
    drawRewardsAllowed: false,
    nextDestination: Object.freeze({
      kind: 'stage' as const,
      stageId: 'stage_ch01_02',
      label: 'STAGE 1-2',
      description: 'Proceed to Stage 1-2: Broken Corridor.',
    }),
  }),
  stage_ch01_02: Object.freeze({
    stageId: 'stage_ch01_02',
    rewardsConfigured: true,
    unconfiguredReason: null,
    ...makeChapter01GoldRewards('stage_ch01_02'),
    characterExpReward: 0,
    items: Object.freeze([
      Object.freeze({ itemId: 'enhancement_stone_basic', quantity: 2 }),
    ] as readonly BattleStageRewardItemEntry[]),
    equipmentDrop: Object.freeze({
      dropChance: 0.35,
      firstClearGuaranteedCount: 1,
      maxDrops: 1,
      setPool: Object.freeze(['assault', 'precision', 'vitality'] as readonly EquipmentSetId[]),
      rarityWeights: Object.freeze({ R: 70, SR: 30 }),
      firstClearMinRarity: 'R',
    }),
    firstClearUnlocksResourceDungeonsEasy: false,
    defeatRewardsAllowed: false,
    drawRewardsAllowed: false,
    nextDestination: Object.freeze({
      kind: 'stage' as const,
      stageId: 'stage_ch01_03',
      label: 'STAGE 1-3',
      description: 'Proceed to Stage 1-3: Ancient Hall.',
    }),
  }),
  stage_ch01_03: Object.freeze({
    stageId: 'stage_ch01_03',
    rewardsConfigured: true,
    unconfiguredReason: null,
    ...makeChapter01GoldRewards('stage_ch01_03'),
    characterExpReward: 0,
    items: Object.freeze([
      Object.freeze({ itemId: 'enhancement_stone_basic', quantity: 2 }),
    ] as readonly BattleStageRewardItemEntry[]),
    firstClearItems: Object.freeze([
      Object.freeze({ itemId: 'summon_ticket_standard', quantity: 1 }),
    ] as readonly BattleStageRewardItemEntry[]),
    equipmentDrop: Object.freeze({
      dropChance: 0.4,
      firstClearGuaranteedCount: 1,
      maxDrops: 1,
      setPool: Object.freeze(['guardian', 'fortress', 'resistance'] as readonly EquipmentSetId[]),
      rarityWeights: Object.freeze({ R: 65, SR: 35 }),
      firstClearMinRarity: 'R',
    }),
    firstClearUnlocksResourceDungeonsEasy: false,
    defeatRewardsAllowed: false,
    drawRewardsAllowed: false,
    nextDestination: Object.freeze({
      kind: 'stage' as const,
      stageId: 'stage_ch01_04',
      label: 'STAGE 1-4',
      description: 'Proceed to Stage 1-4: Forgotten Altar.',
    }),
  }),
  stage_ch01_04: Object.freeze({
    stageId: 'stage_ch01_04',
    rewardsConfigured: true,
    unconfiguredReason: null,
    ...makeChapter01GoldRewards('stage_ch01_04'),
    characterExpReward: 0,
    items: Object.freeze([
      Object.freeze({ itemId: 'enhancement_stone_basic', quantity: 3 }),
    ] as readonly BattleStageRewardItemEntry[]),
    equipmentDrop: Object.freeze({
      dropChance: 0.45,
      firstClearGuaranteedCount: 1,
      maxDrops: 1,
      setPool: Object.freeze(['focus', 'recovery', 'precision'] as readonly EquipmentSetId[]),
      rarityWeights: Object.freeze({ R: 55, SR: 40, SSR: 5 }),
      firstClearMinRarity: 'SR',
    }),
    firstClearUnlocksResourceDungeonsEasy: false,
    defeatRewardsAllowed: false,
    drawRewardsAllowed: false,
    nextDestination: Object.freeze({
      kind: 'stage' as const,
      stageId: 'stage_ch01_05',
      label: 'STAGE 1-5',
      description: 'Proceed to Stage 1-5: Wings of Darkness (Mini Boss).',
    }),
  }),
  stage_ch01_05: Object.freeze({
    stageId: 'stage_ch01_05',
    rewardsConfigured: true,
    unconfiguredReason: null,
    ...makeChapter01GoldRewards('stage_ch01_05'),
    characterExpReward: 0,
    items: Object.freeze([
      Object.freeze({ itemId: 'enhancement_stone_basic', quantity: 3 }),
      Object.freeze({ itemId: 'enhancement_stone_advanced', quantity: 1 }),
    ] as readonly BattleStageRewardItemEntry[]),
    firstClearItems: Object.freeze([
      Object.freeze({ itemId: 'summon_ticket_standard', quantity: 2 }),
    ] as readonly BattleStageRewardItemEntry[]),
    equipmentDrop: Object.freeze({
      dropChance: 0.75,
      firstClearGuaranteedCount: 1,
      maxDrops: 2,
      setPool: Object.freeze(['velocity', 'assault', 'vitality', 'guardian'] as readonly EquipmentSetId[]),
      rarityWeights: Object.freeze({ R: 35, SR: 50, SSR: 15 }),
      firstClearMinRarity: 'SR',
    }),
    firstClearUnlocksResourceDungeonsEasy: false,
    defeatRewardsAllowed: false,
    drawRewardsAllowed: false,
    nextDestination: Object.freeze({
      kind: 'stage' as const,
      stageId: 'stage_ch01_06',
      label: 'STAGE 1-6',
      description: 'Proceed to Stage 1-6: Shadow Corridor.',
    }),
  }),
  stage_ch01_06: Object.freeze({
    stageId: 'stage_ch01_06',
    rewardsConfigured: true,
    unconfiguredReason: null,
    ...makeChapter01GoldRewards('stage_ch01_06'),
    characterExpReward: 0,
    items: Object.freeze([
      Object.freeze({ itemId: 'enhancement_stone_basic', quantity: 3 }),
    ] as readonly BattleStageRewardItemEntry[]),
    equipmentDrop: Object.freeze({
      dropChance: 0.5,
      firstClearGuaranteedCount: 1,
      maxDrops: 1,
      setPool: Object.freeze(['velocity', 'destruction', 'focus'] as readonly EquipmentSetId[]),
      rarityWeights: Object.freeze({ R: 45, SR: 45, SSR: 10 }),
      firstClearMinRarity: 'SR',
    }),
    firstClearUnlocksResourceDungeonsEasy: false,
    defeatRewardsAllowed: false,
    drawRewardsAllowed: false,
    nextDestination: Object.freeze({
      kind: 'stage' as const,
      stageId: 'stage_ch01_07',
      label: 'STAGE 1-7',
      description: 'Proceed to Stage 1-7: Cursed Sanctuary.',
    }),
  }),
  stage_ch01_07: Object.freeze({
    stageId: 'stage_ch01_07',
    rewardsConfigured: true,
    unconfiguredReason: null,
    ...makeChapter01GoldRewards('stage_ch01_07'),
    characterExpReward: 0,
    items: Object.freeze([
      Object.freeze({ itemId: 'enhancement_stone_basic', quantity: 3 }),
    ] as readonly BattleStageRewardItemEntry[]),
    equipmentDrop: Object.freeze({
      dropChance: 0.55,
      firstClearGuaranteedCount: 1,
      maxDrops: 1,
      setPool: Object.freeze(['resistance', 'fortress', 'recovery'] as readonly EquipmentSetId[]),
      rarityWeights: Object.freeze({ R: 40, SR: 48, SSR: 12 }),
      firstClearMinRarity: 'SR',
    }),
    firstClearUnlocksResourceDungeonsEasy: false,
    defeatRewardsAllowed: false,
    drawRewardsAllowed: false,
    nextDestination: Object.freeze({
      kind: 'stage' as const,
      stageId: 'stage_ch01_08',
      label: 'STAGE 1-8',
      description: 'Proceed to Stage 1-8: Ancient Catacombs.',
    }),
  }),
  stage_ch01_08: Object.freeze({
    stageId: 'stage_ch01_08',
    rewardsConfigured: true,
    unconfiguredReason: null,
    ...makeChapter01GoldRewards('stage_ch01_08'),
    characterExpReward: 0,
    items: Object.freeze([
      Object.freeze({ itemId: 'enhancement_stone_basic', quantity: 3 }),
      Object.freeze({ itemId: 'enhancement_stone_advanced', quantity: 1 }),
    ] as readonly BattleStageRewardItemEntry[]),
    firstClearItems: Object.freeze([
      Object.freeze({ itemId: 'summon_ticket_standard', quantity: 2 }),
    ] as readonly BattleStageRewardItemEntry[]),
    equipmentDrop: Object.freeze({
      dropChance: 0.6,
      firstClearGuaranteedCount: 1,
      maxDrops: 1,
      setPool: Object.freeze(['destruction', 'penetration', 'immortal'] as readonly EquipmentSetId[]),
      rarityWeights: Object.freeze({ R: 35, SR: 50, SSR: 15 }),
      firstClearMinRarity: 'SR',
    }),
    firstClearUnlocksResourceDungeonsEasy: false,
    defeatRewardsAllowed: false,
    drawRewardsAllowed: false,
    nextDestination: Object.freeze({
      kind: 'stage' as const,
      stageId: 'stage_ch01_09',
      label: 'STAGE 1-9',
      description: "Proceed to Stage 1-9: Spider's Nest.",
    }),
  }),
  stage_ch01_09: Object.freeze({
    stageId: 'stage_ch01_09',
    rewardsConfigured: true,
    unconfiguredReason: null,
    ...makeChapter01GoldRewards('stage_ch01_09'),
    characterExpReward: 0,
    items: Object.freeze([
      Object.freeze({ itemId: 'enhancement_stone_basic', quantity: 4 }),
      Object.freeze({ itemId: 'enhancement_stone_advanced', quantity: 1 }),
    ] as readonly BattleStageRewardItemEntry[]),
    equipmentDrop: Object.freeze({
      dropChance: 0.65,
      firstClearGuaranteedCount: 1,
      maxDrops: 1,
      setPool: Object.freeze(['assault', 'velocity', 'penetration', 'immortal'] as readonly EquipmentSetId[]),
      rarityWeights: Object.freeze({ R: 30, SR: 52, SSR: 18 }),
      firstClearMinRarity: 'SR',
    }),
    firstClearUnlocksResourceDungeonsEasy: false,
    defeatRewardsAllowed: false,
    drawRewardsAllowed: false,
    nextDestination: Object.freeze({
      kind: 'stage' as const,
      stageId: 'stage_ch01_10',
      label: 'STAGE 1-10',
      description: 'Proceed to Stage 1-10: Burning Church (Chapter Boss).',
    }),
  }),
  stage_ch01_10: Object.freeze({
    stageId: 'stage_ch01_10',
    rewardsConfigured: true,
    unconfiguredReason: null,
    ...makeChapter01GoldRewards('stage_ch01_10'),
    characterExpReward: 0,
    items: Object.freeze([
      Object.freeze({ itemId: 'enhancement_stone_basic', quantity: 4 }),
      Object.freeze({ itemId: 'enhancement_stone_advanced', quantity: 2 }),
    ] as readonly BattleStageRewardItemEntry[]),
    firstClearItems: Object.freeze([
      Object.freeze({ itemId: 'summon_ticket_standard', quantity: 4 }),
      Object.freeze({ itemId: 'summon_ticket_featured', quantity: 1 }),
    ] as readonly BattleStageRewardItemEntry[]),
    equipmentDrop: Object.freeze({
      dropChance: 1.0,
      firstClearGuaranteedCount: 1,
      maxDrops: 2,
      setPool: CH01_ALL_APPROVED_SETS,
      rarityWeights: Object.freeze({ SR: 60, SSR: 35, UR: 5 }),
      firstClearMinRarity: 'SSR',
    }),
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
  ch01_02_w2_shield: '49% 16%',
  ch01_03_boss_sanctum_warden: '50% 18%',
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

export type CampaignEncounterType =
  | 'NORMAL'
  | 'ELITE'
  | 'MINI_BOSS'
  | 'PRE_BOSS'
  | 'CHAPTER_BOSS';

export type ChapterMonsterArchetypeId =
  | 'ancient_grunt'
  | 'mantis_stalker'
  | 'beetle_guardian'
  | 'moth_shaman'
  | 'bat_monster'
  | 'spider_boss';

export type MonsterAssetStatus = 'approved' | 'temporary_placeholder';

export interface MonsterArchetypeDefinition {
  readonly archetypeId: ChapterMonsterArchetypeId;
  readonly canonicalEnemyId?: string;
  readonly displayName: string;
  readonly displayNameTh: string;
  readonly roleLabel: 'Fighter' | 'Assassin' | 'Tank' | 'Support' | 'Mini Boss' | 'Chapter Boss';
  readonly classId: RiderClassId;
  readonly aiPersonality: NonNullable<EnemyEncounterDefinition['aiPersonality']>;
  readonly assetStatus: MonsterAssetStatus;
  readonly targetHeightRatio: number;
  readonly battleSpriteAsset: string | null;
  readonly portraitAsset: string | null;
  readonly silhouetteVariant: 'front' | 'upper' | 'lower';
  readonly accentColor: string;
  readonly baseStats: CombatStats;
  readonly skillIds: EnemyEncounterDefinition['skillIds'];
  readonly isBossArchetype: boolean;
  readonly bossTitle?: string;
}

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
  readonly encounterType?: CampaignEncounterType;
  readonly difficultyTarget?: number;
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

function makePlaceholderEnemy(params: {
  enemyId: string;
  displayName: string;
  slotId: Extract<BattleSlotId, 'E1' | 'E2' | 'E3'>;
  position: CombatPosition;
  level: number;
  classId: RiderClassId;
  stats: CombatStats;
  skillIds?: EnemyEncounterDefinition['skillIds'];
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
    skillIds: params.skillIds ?? {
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

/**
 * Authoritative Chapter 01 monster roster (6 original archetypes).
 * All six archetypes reference their approved 1024×1024 RGBA 4×4 master sprite
 * sheets (plus portraits for Bat Monster and Spider Boss) verbatim.
 */
export const CHAPTER_01_MONSTER_ROSTER: Readonly<
  Record<ChapterMonsterArchetypeId, MonsterArchetypeDefinition>
> = Object.freeze({
  ancient_grunt: Object.freeze({
    archetypeId: 'ancient_grunt',
    displayName: 'Ancient Grunt',
    displayNameTh: 'พลทหารโบราณ',
    roleLabel: 'Fighter',
    classId: 'DPS',
    aiPersonality: 'BALANCED',
    assetStatus: 'approved',
    targetHeightRatio: UNIVERSAL_MONSTER_SCALE_RATIO,
    battleSpriteAsset: '/assets/aistudio/1F58C159-D244-4E8A-B631-BFC8B63EE858_9376067b.png',
    portraitAsset: null,
    silhouetteVariant: 'front',
    accentColor: '#C43B3B',
    baseStats: computeMonsterBaseStats('ancient_grunt'),
    skillIds: MONSTER_SKILL_IDS.ancient_grunt,
    isBossArchetype: false,
  }),
  mantis_stalker: Object.freeze({
    archetypeId: 'mantis_stalker',
    displayName: 'Mantis Stalker',
    displayNameTh: 'ตั๊กแตนนักล่า',
    roleLabel: 'Assassin',
    classId: 'DPS',
    aiPersonality: 'AGGRESSIVE',
    assetStatus: 'approved',
    targetHeightRatio: UNIVERSAL_MONSTER_SCALE_RATIO,
    battleSpriteAsset: '/assets/aistudio/D8665D94-3E9E-403A-AF29-9C342B0B4413_d1f979ab.png',
    portraitAsset: null,
    silhouetteVariant: 'upper',
    accentColor: '#B83636',
    baseStats: computeMonsterBaseStats('mantis_stalker'),
    skillIds: MONSTER_SKILL_IDS.mantis_stalker,
    isBossArchetype: false,
  }),
  beetle_guardian: Object.freeze({
    archetypeId: 'beetle_guardian',
    displayName: 'Beetle Guardian',
    displayNameTh: 'ด้วงผู้พิทักษ์',
    roleLabel: 'Tank',
    classId: 'TANK',
    aiPersonality: 'DEFENSIVE',
    assetStatus: 'approved',
    targetHeightRatio: UNIVERSAL_MONSTER_SCALE_RATIO,
    battleSpriteAsset: '/assets/aistudio/1D32A616-15C4-4456-A6AA-E55A7D8ADEE0_6cf6aa44.png',
    portraitAsset: null,
    silhouetteVariant: 'front',
    accentColor: '#8B5CF6',
    baseStats: computeMonsterBaseStats('beetle_guardian'),
    skillIds: MONSTER_SKILL_IDS.beetle_guardian,
    isBossArchetype: false,
  }),
  moth_shaman: Object.freeze({
    archetypeId: 'moth_shaman',
    displayName: 'Moth Shaman',
    displayNameTh: 'มอธจอมเวท',
    roleLabel: 'Support',
    classId: 'SUPPORT',
    aiPersonality: 'SUPPORT',
    assetStatus: 'approved',
    targetHeightRatio: UNIVERSAL_MONSTER_SCALE_RATIO,
    battleSpriteAsset: '/assets/aistudio/8A4DD3BA-701A-4711-92CB-8DDA87817161_bf9d8f78.png',
    portraitAsset: null,
    silhouetteVariant: 'lower',
    accentColor: '#14B8A6',
    baseStats: computeMonsterBaseStats('moth_shaman'),
    skillIds: MONSTER_SKILL_IDS.moth_shaman,
    isBossArchetype: false,
  }),
  bat_monster: Object.freeze({
    archetypeId: 'bat_monster',
    canonicalEnemyId: 'ch01_02_w2_shield',
    displayName: 'Bat Monster',
    displayNameTh: 'ปีศาจค้างคาว',
    roleLabel: 'Mini Boss',
    classId: 'DPS',
    aiPersonality: 'BOSS',
    assetStatus: 'approved',
    targetHeightRatio: UNIVERSAL_MONSTER_SCALE_RATIO,
    battleSpriteAsset: '/assets/aistudio/A8550BAA-024E-4B40-8FE4-2A524769EB84_01e24f49.png',
    portraitAsset: '/assets/aistudio/21CF5E22-0C8D-475C-A015-D1037004DC14_637f7abe.png',
    silhouetteVariant: 'front',
    accentColor: '#7C3AED',
    baseStats: computeMonsterBaseStats('bat_monster'),
    skillIds: MONSTER_SKILL_IDS.bat_monster,
    isBossArchetype: true,
    bossTitle: 'Winged Terror of the Belfry',
  }),
  spider_boss: Object.freeze({
    archetypeId: 'spider_boss',
    canonicalEnemyId: 'ch01_03_boss_sanctum_warden',
    displayName: 'Spider Boss',
    displayNameTh: 'บอสแมงมุม',
    roleLabel: 'Chapter Boss',
    classId: 'TANK',
    aiPersonality: 'BOSS',
    assetStatus: 'approved',
    targetHeightRatio: UNIVERSAL_MONSTER_SCALE_RATIO,
    battleSpriteAsset: '/assets/aistudio/8B47A5CA-D7A0-4F3B-B26E-5003FEB4A5B4_bb5c1ba6.png',
    portraitAsset: '/assets/aistudio/050B7477-EF0A-400C-9637-910C6000501D_90c39a43.png',
    silhouetteVariant: 'front',
    accentColor: '#F59E0B',
    baseStats: computeMonsterBaseStats('spider_boss'),
    skillIds: MONSTER_SKILL_IDS.spider_boss,
    isBossArchetype: true,
    bossTitle: 'Keeper of the Burning Church',
  }),
});

export function getMonsterArchetypeById(
  archetypeId: ChapterMonsterArchetypeId
): MonsterArchetypeDefinition {
  return CHAPTER_01_MONSTER_ROSTER[archetypeId];
}

function resolveStageIdFromEnemyId(enemyId: string): string | null {
  const m = /^ch01_(\d{2})_/.exec(enemyId);
  if (!m) return null;
  const num = Number(m[1]);
  if (num === 1) return BURNING_CHURCH_STAGE.stageId;
  if (num >= 2 && num <= 10) return `stage_ch01_${String(num).padStart(2, '0')}`;
  return null;
}

/**
 * Applies the authoritative Phase 05.9-E stage difficulty multiplier ONCE to
 * HP, ATK, and DEF only. SPD remains purely role-based (no stage scaling).
 */
function scaleArchetypeStatsForStage(base: CombatStats, stageId: string | null): CombatStats {
  const mult = (stageId && CHAPTER_01_STAGE_STAT_MULTIPLIERS[stageId]) || 1.0;
  return {
    hp: Math.round(base.hp * mult),
    attack: Math.round(base.attack * mult),
    defense: Math.round(base.defense * mult),
    speed: base.speed,
    criticalRate: base.criticalRate,
    criticalDamage: base.criticalDamage,
    effectHitRate: base.effectHitRate,
    effectResistance: base.effectResistance,
    blockRate: base.blockRate,
    healingBonus: base.healingBonus,
  };
}

function spawnMonsterFromArchetype(params: {
  archetypeId: ChapterMonsterArchetypeId;
  enemyId: string;
  slotId: Extract<BattleSlotId, 'E1' | 'E2' | 'E3'>;
  position: CombatPosition;
  level: number;
  stageId?: string;
  overrideStats?: CombatStats;
  displayNameOverride?: string;
}): EnemyEncounterDefinition {
  const archetype = CHAPTER_01_MONSTER_ROSTER[params.archetypeId];
  const resolvedStageId = params.stageId ?? resolveStageIdFromEnemyId(params.enemyId);
  return makePlaceholderEnemy({
    enemyId: params.enemyId,
    displayName: params.displayNameOverride ?? archetype.displayName,
    slotId: params.slotId,
    position: params.position,
    level: params.level,
    classId: archetype.classId,
    stats: params.overrideStats ?? scaleArchetypeStatsForStage(archetype.baseStats, resolvedStageId),
    skillIds: archetype.skillIds,
    silhouetteVariant: archetype.silhouetteVariant,
    accentColor: archetype.accentColor,
    aiPersonality: archetype.aiPersonality,
    isBoss: archetype.isBossArchetype ? true : undefined,
    bossTitle: archetype.bossTitle,
    bossPhases: archetype.isBossArchetype
      ? Object.freeze([] as readonly BossPhaseDefinition[])
      : undefined,
    battleSpriteAsset: archetype.battleSpriteAsset,
    portraitAsset: archetype.portraitAsset,
  });
}

// =============================================================================
// CHAPTER 01: BURNING CHURCH — 10 STAGES / 23 WAVES (PHASE 05.9-A)
// =============================================================================

const STAGE_1_1_WAVES: readonly CampaignWaveDefinition[] = Object.freeze([
  Object.freeze({
    waveNumber: 1,
    label: 'Church Entrance',
    isBossWave: false,
    enemies: Object.freeze([
      spawnMonsterFromArchetype({
        archetypeId: 'ancient_grunt',
        enemyId: 'ch01_01_w1_ancient_grunt_e1',
        slotId: 'E1',
        position: 'front',
        level: 1,
      }),
      spawnMonsterFromArchetype({
        archetypeId: 'ancient_grunt',
        enemyId: 'ch01_01_w1_ancient_grunt_e2',
        slotId: 'E2',
        position: 'rearUpper',
        level: 1,
      }),
    ]),
  }),
]);

const STAGE_1_2_WAVES: readonly CampaignWaveDefinition[] = Object.freeze([
  Object.freeze({
    waveNumber: 1,
    label: 'Outer Patrol',
    isBossWave: false,
    enemies: Object.freeze([
      spawnMonsterFromArchetype({
        archetypeId: 'ancient_grunt',
        enemyId: 'ch01_02_w1_ancient_grunt_e1',
        slotId: 'E1',
        position: 'front',
        level: 2,
      }),
      spawnMonsterFromArchetype({
        archetypeId: 'ancient_grunt',
        enemyId: 'ch01_02_w1_ancient_grunt_e2',
        slotId: 'E2',
        position: 'rearUpper',
        level: 2,
      }),
    ]),
  }),
  Object.freeze({
    waveNumber: 2,
    label: 'Corridor Ambush',
    isBossWave: false,
    enemies: Object.freeze([
      spawnMonsterFromArchetype({
        archetypeId: 'ancient_grunt',
        enemyId: 'ch01_02_w2_ancient_grunt_e1',
        slotId: 'E1',
        position: 'front',
        level: 2,
      }),
      spawnMonsterFromArchetype({
        archetypeId: 'mantis_stalker',
        enemyId: 'ch01_02_w2_mantis_stalker_e2',
        slotId: 'E2',
        position: 'rearUpper',
        level: 2,
      }),
    ]),
  }),
]);

const STAGE_1_3_WAVES: readonly CampaignWaveDefinition[] = Object.freeze([
  Object.freeze({
    waveNumber: 1,
    label: 'Stalker Prowl',
    isBossWave: false,
    enemies: Object.freeze([
      spawnMonsterFromArchetype({
        archetypeId: 'mantis_stalker',
        enemyId: 'ch01_03_w1_mantis_stalker_e1',
        slotId: 'E1',
        position: 'front',
        level: 3,
      }),
      spawnMonsterFromArchetype({
        archetypeId: 'mantis_stalker',
        enemyId: 'ch01_03_w1_mantis_stalker_e2',
        slotId: 'E2',
        position: 'rearUpper',
        level: 3,
      }),
    ]),
  }),
  Object.freeze({
    waveNumber: 2,
    label: 'Hall Sentinels',
    isBossWave: false,
    enemies: Object.freeze([
      spawnMonsterFromArchetype({
        archetypeId: 'beetle_guardian',
        enemyId: 'ch01_03_w2_beetle_guardian_e1',
        slotId: 'E1',
        position: 'front',
        level: 3,
      }),
      spawnMonsterFromArchetype({
        archetypeId: 'ancient_grunt',
        enemyId: 'ch01_03_w2_ancient_grunt_e3',
        slotId: 'E3',
        position: 'rearLower',
        level: 3,
      }),
    ]),
  }),
]);

const STAGE_1_4_WAVES: readonly CampaignWaveDefinition[] = Object.freeze([
  Object.freeze({
    waveNumber: 1,
    label: 'Altar Vanguard',
    isBossWave: false,
    enemies: Object.freeze([
      spawnMonsterFromArchetype({
        archetypeId: 'ancient_grunt',
        enemyId: 'ch01_04_w1_ancient_grunt_e1',
        slotId: 'E1',
        position: 'front',
        level: 4,
      }),
      spawnMonsterFromArchetype({
        archetypeId: 'mantis_stalker',
        enemyId: 'ch01_04_w1_mantis_stalker_e2',
        slotId: 'E2',
        position: 'rearUpper',
        level: 4,
      }),
    ]),
  }),
  Object.freeze({
    waveNumber: 2,
    label: 'Ritual Keepers',
    isBossWave: false,
    enemies: Object.freeze([
      spawnMonsterFromArchetype({
        archetypeId: 'beetle_guardian',
        enemyId: 'ch01_04_w2_beetle_guardian_e1',
        slotId: 'E1',
        position: 'front',
        level: 4,
      }),
      spawnMonsterFromArchetype({
        archetypeId: 'moth_shaman',
        enemyId: 'ch01_04_w2_moth_shaman_e3',
        slotId: 'E3',
        position: 'rearLower',
        level: 4,
      }),
    ]),
  }),
]);

const STAGE_1_5_WAVES: readonly CampaignWaveDefinition[] = Object.freeze([
  Object.freeze({
    waveNumber: 1,
    label: 'Belfry Watch',
    isBossWave: false,
    enemies: Object.freeze([
      spawnMonsterFromArchetype({
        archetypeId: 'mantis_stalker',
        enemyId: 'ch01_05_w1_mantis_stalker_e2',
        slotId: 'E2',
        position: 'rearUpper',
        level: 5,
      }),
      spawnMonsterFromArchetype({
        archetypeId: 'beetle_guardian',
        enemyId: 'ch01_05_w1_beetle_guardian_e1',
        slotId: 'E1',
        position: 'front',
        level: 5,
      }),
    ]),
  }),
  Object.freeze({
    waveNumber: 2,
    label: 'Bat Monster',
    isBossWave: true,
    enemies: Object.freeze([
      spawnMonsterFromArchetype({
        archetypeId: 'bat_monster',
        enemyId: CHAPTER_01_MONSTER_ROSTER.bat_monster.canonicalEnemyId ?? 'ch01_02_w2_shield',
        slotId: 'E1',
        position: 'front',
        level: 5,
        stageId: 'stage_ch01_05',
      }),
    ]),
  }),
]);

const STAGE_1_6_WAVES: readonly CampaignWaveDefinition[] = Object.freeze([
  Object.freeze({
    waveNumber: 1,
    label: 'Grunt Swarm',
    isBossWave: false,
    enemies: Object.freeze([
      spawnMonsterFromArchetype({
        archetypeId: 'ancient_grunt',
        enemyId: 'ch01_06_w1_ancient_grunt_e1',
        slotId: 'E1',
        position: 'front',
        level: 5,
      }),
      spawnMonsterFromArchetype({
        archetypeId: 'ancient_grunt',
        enemyId: 'ch01_06_w1_ancient_grunt_e2',
        slotId: 'E2',
        position: 'rearUpper',
        level: 5,
      }),
      spawnMonsterFromArchetype({
        archetypeId: 'ancient_grunt',
        enemyId: 'ch01_06_w1_ancient_grunt_e3',
        slotId: 'E3',
        position: 'rearLower',
        level: 5,
      }),
    ]),
  }),
  Object.freeze({
    waveNumber: 2,
    label: 'Shadow Ritual',
    isBossWave: false,
    enemies: Object.freeze([
      spawnMonsterFromArchetype({
        archetypeId: 'mantis_stalker',
        enemyId: 'ch01_06_w2_mantis_stalker_e1',
        slotId: 'E1',
        position: 'front',
        level: 5,
      }),
      spawnMonsterFromArchetype({
        archetypeId: 'moth_shaman',
        enemyId: 'ch01_06_w2_moth_shaman_e2',
        slotId: 'E2',
        position: 'rearUpper',
        level: 5,
      }),
    ]),
  }),
]);

const STAGE_1_7_WAVES: readonly CampaignWaveDefinition[] = Object.freeze([
  Object.freeze({
    waveNumber: 1,
    label: 'Sanctuary Gate',
    isBossWave: false,
    enemies: Object.freeze([
      spawnMonsterFromArchetype({
        archetypeId: 'ancient_grunt',
        enemyId: 'ch01_07_w1_ancient_grunt_e3',
        slotId: 'E3',
        position: 'rearLower',
        level: 6,
      }),
      spawnMonsterFromArchetype({
        archetypeId: 'beetle_guardian',
        enemyId: 'ch01_07_w1_beetle_guardian_e1',
        slotId: 'E1',
        position: 'front',
        level: 6,
      }),
    ]),
  }),
  Object.freeze({
    waveNumber: 2,
    label: 'Twin Blades',
    isBossWave: false,
    enemies: Object.freeze([
      spawnMonsterFromArchetype({
        archetypeId: 'mantis_stalker',
        enemyId: 'ch01_07_w2_mantis_stalker_e1',
        slotId: 'E1',
        position: 'front',
        level: 6,
      }),
      spawnMonsterFromArchetype({
        archetypeId: 'mantis_stalker',
        enemyId: 'ch01_07_w2_mantis_stalker_e2',
        slotId: 'E2',
        position: 'rearUpper',
        level: 6,
      }),
    ]),
  }),
  Object.freeze({
    waveNumber: 3,
    label: 'Cursed Choir',
    isBossWave: false,
    enemies: Object.freeze([
      spawnMonsterFromArchetype({
        archetypeId: 'beetle_guardian',
        enemyId: 'ch01_07_w3_beetle_guardian_e1',
        slotId: 'E1',
        position: 'front',
        level: 6,
      }),
      spawnMonsterFromArchetype({
        archetypeId: 'moth_shaman',
        enemyId: 'ch01_07_w3_moth_shaman_e2',
        slotId: 'E2',
        position: 'rearUpper',
        level: 6,
      }),
      spawnMonsterFromArchetype({
        archetypeId: 'ancient_grunt',
        enemyId: 'ch01_07_w3_ancient_grunt_e3',
        slotId: 'E3',
        position: 'rearLower',
        level: 6,
      }),
    ]),
  }),
]);

const STAGE_1_8_WAVES: readonly CampaignWaveDefinition[] = Object.freeze([
  Object.freeze({
    waveNumber: 1,
    label: 'Crypt Walkers',
    isBossWave: false,
    enemies: Object.freeze([
      spawnMonsterFromArchetype({
        archetypeId: 'mantis_stalker',
        enemyId: 'ch01_08_w1_mantis_stalker_e1',
        slotId: 'E1',
        position: 'front',
        level: 7,
      }),
      spawnMonsterFromArchetype({
        archetypeId: 'moth_shaman',
        enemyId: 'ch01_08_w1_moth_shaman_e2',
        slotId: 'E2',
        position: 'rearUpper',
        level: 7,
      }),
    ]),
  }),
  Object.freeze({
    waveNumber: 2,
    label: 'Shell Wall',
    isBossWave: false,
    enemies: Object.freeze([
      spawnMonsterFromArchetype({
        archetypeId: 'beetle_guardian',
        enemyId: 'ch01_08_w2_beetle_guardian_e1',
        slotId: 'E1',
        position: 'front',
        level: 7,
      }),
      spawnMonsterFromArchetype({
        archetypeId: 'beetle_guardian',
        enemyId: 'ch01_08_w2_beetle_guardian_e2',
        slotId: 'E2',
        position: 'rearUpper',
        level: 7,
      }),
    ]),
  }),
  Object.freeze({
    waveNumber: 3,
    label: 'Catacomb Trio',
    isBossWave: false,
    enemies: Object.freeze([
      spawnMonsterFromArchetype({
        archetypeId: 'ancient_grunt',
        enemyId: 'ch01_08_w3_ancient_grunt_e1',
        slotId: 'E1',
        position: 'front',
        level: 7,
      }),
      spawnMonsterFromArchetype({
        archetypeId: 'mantis_stalker',
        enemyId: 'ch01_08_w3_mantis_stalker_e2',
        slotId: 'E2',
        position: 'rearUpper',
        level: 7,
      }),
      spawnMonsterFromArchetype({
        archetypeId: 'moth_shaman',
        enemyId: 'ch01_08_w3_moth_shaman_e3',
        slotId: 'E3',
        position: 'rearLower',
        level: 7,
      }),
    ]),
  }),
]);

const STAGE_1_9_WAVES: readonly CampaignWaveDefinition[] = Object.freeze([
  Object.freeze({
    waveNumber: 1,
    label: 'Webbed Thralls',
    isBossWave: false,
    enemies: Object.freeze([
      spawnMonsterFromArchetype({
        archetypeId: 'ancient_grunt',
        enemyId: 'ch01_09_w1_ancient_grunt_e1',
        slotId: 'E1',
        position: 'front',
        level: 8,
      }),
      spawnMonsterFromArchetype({
        archetypeId: 'ancient_grunt',
        enemyId: 'ch01_09_w1_ancient_grunt_e2',
        slotId: 'E2',
        position: 'rearUpper',
        level: 8,
      }),
      spawnMonsterFromArchetype({
        archetypeId: 'ancient_grunt',
        enemyId: 'ch01_09_w1_ancient_grunt_e3',
        slotId: 'E3',
        position: 'rearLower',
        level: 8,
      }),
    ]),
  }),
  Object.freeze({
    waveNumber: 2,
    label: 'Nest Guard',
    isBossWave: false,
    enemies: Object.freeze([
      spawnMonsterFromArchetype({
        archetypeId: 'mantis_stalker',
        enemyId: 'ch01_09_w2_mantis_stalker_e3',
        slotId: 'E3',
        position: 'rearLower',
        level: 8,
      }),
      spawnMonsterFromArchetype({
        archetypeId: 'beetle_guardian',
        enemyId: 'ch01_09_w2_beetle_guardian_e1',
        slotId: 'E1',
        position: 'front',
        level: 8,
      }),
    ]),
  }),
  Object.freeze({
    waveNumber: 3,
    label: 'Royal Brood',
    isBossWave: false,
    enemies: Object.freeze([
      spawnMonsterFromArchetype({
        archetypeId: 'beetle_guardian',
        enemyId: 'ch01_09_w3_beetle_guardian_e1',
        slotId: 'E1',
        position: 'front',
        level: 8,
      }),
      spawnMonsterFromArchetype({
        archetypeId: 'moth_shaman',
        enemyId: 'ch01_09_w3_moth_shaman_e2',
        slotId: 'E2',
        position: 'rearUpper',
        level: 8,
      }),
      spawnMonsterFromArchetype({
        archetypeId: 'mantis_stalker',
        enemyId: 'ch01_09_w3_mantis_stalker_e3',
        slotId: 'E3',
        position: 'rearLower',
        level: 8,
      }),
    ]),
  }),
]);

const STAGE_1_10_WAVES: readonly CampaignWaveDefinition[] = Object.freeze([
  Object.freeze({
    waveNumber: 1,
    label: 'Burning Nave',
    isBossWave: false,
    enemies: Object.freeze([
      spawnMonsterFromArchetype({
        archetypeId: 'ancient_grunt',
        enemyId: 'ch01_10_w1_ancient_grunt_e1',
        slotId: 'E1',
        position: 'front',
        level: 9,
      }),
      spawnMonsterFromArchetype({
        archetypeId: 'mantis_stalker',
        enemyId: 'ch01_10_w1_mantis_stalker_e2',
        slotId: 'E2',
        position: 'rearUpper',
        level: 9,
      }),
    ]),
  }),
  Object.freeze({
    waveNumber: 2,
    label: 'Altar Keepers',
    isBossWave: false,
    enemies: Object.freeze([
      spawnMonsterFromArchetype({
        archetypeId: 'beetle_guardian',
        enemyId: 'ch01_10_w2_beetle_guardian_e1',
        slotId: 'E1',
        position: 'front',
        level: 9,
      }),
      spawnMonsterFromArchetype({
        archetypeId: 'moth_shaman',
        enemyId: 'ch01_10_w2_moth_shaman_e3',
        slotId: 'E3',
        position: 'rearLower',
        level: 9,
      }),
    ]),
  }),
  Object.freeze({
    waveNumber: 3,
    label: 'Spider Boss',
    isBossWave: true,
    enemies: Object.freeze([
      spawnMonsterFromArchetype({
        archetypeId: 'spider_boss',
        enemyId:
          CHAPTER_01_MONSTER_ROSTER.spider_boss.canonicalEnemyId ??
          'ch01_03_boss_sanctum_warden',
        slotId: 'E1',
        position: 'front',
        level: 10,
        stageId: 'stage_ch01_10',
      }),
    ]),
  }),
]);

const CHAPTER_01_STAGE_IDS: readonly string[] = Object.freeze([
  BURNING_CHURCH_STAGE.stageId,
  'stage_ch01_02',
  'stage_ch01_03',
  'stage_ch01_04',
  'stage_ch01_05',
  'stage_ch01_06',
  'stage_ch01_07',
  'stage_ch01_08',
  'stage_ch01_09',
  'stage_ch01_10',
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
  stageIds: CHAPTER_01_STAGE_IDS,
  unlockPrerequisiteStageIds: Object.freeze([]),
  completionRequiredStageIds: CHAPTER_01_STAGE_IDS,
});

export const CAMPAIGN_CHAPTERS: readonly CampaignChapterDefinition[] = Object.freeze([
  CHAPTER_01_BURNING_CHURCH,
]);

/**
 * Developer-only test encounter (NOT part of CAMPAIGN_STAGES).
 * Grants zero rewards and never modifies save data or progression.
 * Reuses the exact canonical Bat Monster (ch01_02_w2_shield) and
 * Spider Boss (ch01_03_boss_sanctum_warden) enemy definitions on Wave 1.
 */
export const DEV_MONSTER_TEST_STAGE: CampaignStageDefinition = Object.freeze({
  stageId: 'dev_monster_test_ch01',
  chapterId: CHAPTER_01_BURNING_CHURCH.chapterId,
  stageCode: 'DEV TEST',
  stageName: 'Monster Asset Test (Bat + Spider)',
  stageNameTh: 'ทดสอบมอนสเตอร์ (ค้างคาว + แมงมุม)',
  description: 'Developer-only encounter displaying Bat Monster and Spider Boss immediately (no rewards).',
  descriptionTh: 'ด่านทดสอบสำหรับผู้พัฒนา แสดง Bat Monster และ Spider Boss ทันที (ไม่ได้รับรางวัล)',
  order: 999,
  available: false,
  backgroundAsset: BURNING_CHURCH_STAGE.backgroundAsset,
  backgroundNativeWidth: BURNING_CHURCH_STAGE.backgroundNativeWidth,
  backgroundNativeHeight: BURNING_CHURCH_STAGE.backgroundNativeHeight,
  floorRegion: BURNING_CHURCH_STAGE.floorRegion,
  supportedTeamSize: Object.freeze({ min: 1, max: 3 }),
  difficultyId: 'NORMAL',
  prerequisiteStageIds: Object.freeze([]),
  rewardTableId: 'dev_monster_test_none',
  hasBossEncounter: true,
  waves: Object.freeze([
    Object.freeze({
      waveNumber: 1,
      label: 'Monster Asset Verification',
      isBossWave: true,
      enemies: Object.freeze([
        {
          ...STAGE_1_5_WAVES[1].enemies[0],
          slotId: 'E1' as const,
          position: 'front' as const,
        },
        {
          ...STAGE_1_10_WAVES[2].enemies[0],
          slotId: 'E2' as const,
          position: 'rearUpper' as const,
        },
      ]),
    }),
  ]),
});

export const CAMPAIGN_STAGES: readonly CampaignStageDefinition[] = Object.freeze([
  Object.freeze({
    stageId: BURNING_CHURCH_STAGE.stageId,
    chapterId: CHAPTER_01_BURNING_CHURCH.chapterId,
    stageCode: 'STAGE 1-1',
    stageName: 'Church Entrance',
    stageNameTh: 'ทางเข้าโบสถ์',
    description: 'Clear the pair of Ancient Grunts guarding the entrance.',
    descriptionTh: 'กำจัดพลทหารโบราณ 2 ตนที่เฝ้าทางเข้าโบสถ์',
    order: 1,
    available: true,
    backgroundAsset: BURNING_CHURCH_STAGE.backgroundAsset,
    backgroundNativeWidth: BURNING_CHURCH_STAGE.backgroundNativeWidth,
    backgroundNativeHeight: BURNING_CHURCH_STAGE.backgroundNativeHeight,
    floorRegion: BURNING_CHURCH_STAGE.floorRegion,
    supportedTeamSize: Object.freeze({ min: 1, max: 3 }),
    difficultyId: 'NORMAL',
    encounterType: 'NORMAL',
    difficultyTarget: 10,
    prerequisiteStageIds: Object.freeze([]),
    rewardTableId: BURNING_CHURCH_STAGE.stageId,
    hasBossEncounter: false,
    waves: STAGE_1_1_WAVES,
  }),
  Object.freeze({
    stageId: 'stage_ch01_02',
    chapterId: CHAPTER_01_BURNING_CHURCH.chapterId,
    stageCode: 'STAGE 1-2',
    stageName: 'Broken Corridor',
    stageNameTh: 'โถงทางเดินพังทลาย',
    description: 'Advance through two waves and fend off the Mantis Stalker.',
    descriptionTh: 'ฝ่าศัตรู 2 ระลอกและรับมือตั๊กแตนนักล่าที่ซุ่มโจมตี',
    order: 2,
    available: true,
    backgroundAsset: BURNING_CHURCH_STAGE.backgroundAsset,
    backgroundNativeWidth: BURNING_CHURCH_STAGE.backgroundNativeWidth,
    backgroundNativeHeight: BURNING_CHURCH_STAGE.backgroundNativeHeight,
    floorRegion: BURNING_CHURCH_STAGE.floorRegion,
    supportedTeamSize: Object.freeze({ min: 1, max: 3 }),
    difficultyId: 'NORMAL',
    encounterType: 'NORMAL',
    difficultyTarget: 15,
    prerequisiteStageIds: Object.freeze([BURNING_CHURCH_STAGE.stageId]),
    rewardTableId: 'stage_ch01_02',
    hasBossEncounter: false,
    waves: STAGE_1_2_WAVES,
  }),
  Object.freeze({
    stageId: 'stage_ch01_03',
    chapterId: CHAPTER_01_BURNING_CHURCH.chapterId,
    stageCode: 'STAGE 1-3',
    stageName: 'Ancient Hall',
    stageNameTh: 'โถงโบราณ',
    description: 'Break past hunting Mantis Stalkers and a Beetle Guardian.',
    descriptionTh: 'ฝ่าตั๊กแตนนักล่าและด้วงผู้พิทักษ์ภายในโถงโบราณ',
    order: 3,
    available: true,
    backgroundAsset: BURNING_CHURCH_STAGE.backgroundAsset,
    backgroundNativeWidth: BURNING_CHURCH_STAGE.backgroundNativeWidth,
    backgroundNativeHeight: BURNING_CHURCH_STAGE.backgroundNativeHeight,
    floorRegion: BURNING_CHURCH_STAGE.floorRegion,
    supportedTeamSize: Object.freeze({ min: 1, max: 3 }),
    difficultyId: 'NORMAL',
    encounterType: 'NORMAL',
    difficultyTarget: 20,
    prerequisiteStageIds: Object.freeze(['stage_ch01_02']),
    rewardTableId: 'stage_ch01_03',
    hasBossEncounter: false,
    waves: STAGE_1_3_WAVES,
  }),
  Object.freeze({
    stageId: 'stage_ch01_04',
    chapterId: CHAPTER_01_BURNING_CHURCH.chapterId,
    stageCode: 'STAGE 1-4',
    stageName: 'Forgotten Altar',
    stageNameTh: 'แท่นบูชาที่ถูกลืม',
    description: 'Disrupt an elite patrol backed by a Moth Shaman.',
    descriptionTh: 'ทำลายกองลาดตระเวนชั้นยอดที่มีมอธจอมเวทสนับสนุน',
    order: 4,
    available: true,
    backgroundAsset: BURNING_CHURCH_STAGE.backgroundAsset,
    backgroundNativeWidth: BURNING_CHURCH_STAGE.backgroundNativeWidth,
    backgroundNativeHeight: BURNING_CHURCH_STAGE.backgroundNativeHeight,
    floorRegion: BURNING_CHURCH_STAGE.floorRegion,
    supportedTeamSize: Object.freeze({ min: 1, max: 3 }),
    difficultyId: 'NORMAL',
    encounterType: 'ELITE',
    difficultyTarget: 28,
    prerequisiteStageIds: Object.freeze(['stage_ch01_03']),
    rewardTableId: 'stage_ch01_04',
    hasBossEncounter: false,
    waves: STAGE_1_4_WAVES,
  }),
  Object.freeze({
    stageId: 'stage_ch01_05',
    chapterId: CHAPTER_01_BURNING_CHURCH.chapterId,
    stageCode: 'STAGE 1-5',
    stageName: 'Wings of Darkness',
    stageNameTh: 'ปีกแห่งความมืด',
    description: 'Defeat the outer watch and confront the Bat Monster Mini Boss.',
    descriptionTh: 'ฝ่ากองเฝ้ายามและเผชิญหน้ามินิบอสปีศาจค้างคาว',
    order: 5,
    available: true,
    backgroundAsset: BURNING_CHURCH_STAGE.backgroundAsset,
    backgroundNativeWidth: BURNING_CHURCH_STAGE.backgroundNativeWidth,
    backgroundNativeHeight: BURNING_CHURCH_STAGE.backgroundNativeHeight,
    floorRegion: BURNING_CHURCH_STAGE.floorRegion,
    supportedTeamSize: Object.freeze({ min: 1, max: 3 }),
    difficultyId: 'NORMAL',
    encounterType: 'MINI_BOSS',
    difficultyTarget: 42,
    prerequisiteStageIds: Object.freeze(['stage_ch01_04']),
    rewardTableId: 'stage_ch01_05',
    hasBossEncounter: true,
    bossDisplayName: 'Bat Monster',
    waves: STAGE_1_5_WAVES,
  }),
  Object.freeze({
    stageId: 'stage_ch01_06',
    chapterId: CHAPTER_01_BURNING_CHURCH.chapterId,
    stageCode: 'STAGE 1-6',
    stageName: 'Shadow Corridor',
    stageNameTh: 'ทางเดินเงามืด',
    description: 'Cut through a full grunt line and shadowed support duo.',
    descriptionTh: 'ฝ่าแนวพลทหารโบราณทั้งสามและคู่ศัตรูในเงามืด',
    order: 6,
    available: true,
    backgroundAsset: BURNING_CHURCH_STAGE.backgroundAsset,
    backgroundNativeWidth: BURNING_CHURCH_STAGE.backgroundNativeWidth,
    backgroundNativeHeight: BURNING_CHURCH_STAGE.backgroundNativeHeight,
    floorRegion: BURNING_CHURCH_STAGE.floorRegion,
    supportedTeamSize: Object.freeze({ min: 1, max: 3 }),
    difficultyId: 'NORMAL',
    encounterType: 'NORMAL',
    difficultyTarget: 34,
    prerequisiteStageIds: Object.freeze(['stage_ch01_05']),
    rewardTableId: 'stage_ch01_06',
    hasBossEncounter: false,
    waves: STAGE_1_6_WAVES,
  }),
  Object.freeze({
    stageId: 'stage_ch01_07',
    chapterId: CHAPTER_01_BURNING_CHURCH.chapterId,
    stageCode: 'STAGE 1-7',
    stageName: 'Cursed Sanctuary',
    stageNameTh: 'วิหารต้องคำสาป',
    description: 'Survive three relentless waves culminating in a full elite trio.',
    descriptionTh: 'ยืนหยัดผ่าน 3 ระลอกและโค่นสามศัตรูชั้นยอดของวิหาร',
    order: 7,
    available: true,
    backgroundAsset: BURNING_CHURCH_STAGE.backgroundAsset,
    backgroundNativeWidth: BURNING_CHURCH_STAGE.backgroundNativeWidth,
    backgroundNativeHeight: BURNING_CHURCH_STAGE.backgroundNativeHeight,
    floorRegion: BURNING_CHURCH_STAGE.floorRegion,
    supportedTeamSize: Object.freeze({ min: 1, max: 3 }),
    difficultyId: 'NORMAL',
    encounterType: 'ELITE',
    difficultyTarget: 45,
    prerequisiteStageIds: Object.freeze(['stage_ch01_06']),
    rewardTableId: 'stage_ch01_07',
    hasBossEncounter: false,
    waves: STAGE_1_7_WAVES,
  }),
  Object.freeze({
    stageId: 'stage_ch01_08',
    chapterId: CHAPTER_01_BURNING_CHURCH.chapterId,
    stageCode: 'STAGE 1-8',
    stageName: 'Ancient Catacombs',
    stageNameTh: 'สุสานใต้ดินโบราณ',
    description: 'Break double Beetle Guardians and coordinated catacomb raiders.',
    descriptionTh: 'ทะลวงด้วงผู้พิทักษ์คู่และกองกำลังสุสาน 3 ระลอก',
    order: 8,
    available: true,
    backgroundAsset: BURNING_CHURCH_STAGE.backgroundAsset,
    backgroundNativeWidth: BURNING_CHURCH_STAGE.backgroundNativeWidth,
    backgroundNativeHeight: BURNING_CHURCH_STAGE.backgroundNativeHeight,
    floorRegion: BURNING_CHURCH_STAGE.floorRegion,
    supportedTeamSize: Object.freeze({ min: 1, max: 3 }),
    difficultyId: 'NORMAL',
    encounterType: 'ELITE',
    difficultyTarget: 55,
    prerequisiteStageIds: Object.freeze(['stage_ch01_07']),
    rewardTableId: 'stage_ch01_08',
    hasBossEncounter: false,
    waves: STAGE_1_8_WAVES,
  }),
  Object.freeze({
    stageId: 'stage_ch01_09',
    chapterId: CHAPTER_01_BURNING_CHURCH.chapterId,
    stageCode: 'STAGE 1-9',
    stageName: "Spider’s Nest",
    stageNameTh: 'รังแมงมุม',
    description: 'Clear the final stronghold before confronting the chapter boss.',
    descriptionTh: 'กวาดล้างปราการสุดท้ายก่อนเข้าสู่ห้องบอสประจำบท',
    order: 9,
    available: true,
    backgroundAsset: BURNING_CHURCH_STAGE.backgroundAsset,
    backgroundNativeWidth: BURNING_CHURCH_STAGE.backgroundNativeWidth,
    backgroundNativeHeight: BURNING_CHURCH_STAGE.backgroundNativeHeight,
    floorRegion: BURNING_CHURCH_STAGE.floorRegion,
    supportedTeamSize: Object.freeze({ min: 1, max: 3 }),
    difficultyId: 'NORMAL',
    encounterType: 'PRE_BOSS',
    difficultyTarget: 65,
    prerequisiteStageIds: Object.freeze(['stage_ch01_08']),
    rewardTableId: 'stage_ch01_09',
    hasBossEncounter: false,
    waves: STAGE_1_9_WAVES,
  }),
  Object.freeze({
    stageId: 'stage_ch01_10',
    chapterId: CHAPTER_01_BURNING_CHURCH.chapterId,
    stageCode: 'STAGE 1-10',
    stageName: 'Burning Church',
    stageNameTh: 'โบสถ์เพลิงผลาญ',
    description: 'Endure three waves and vanquish the Spider Chapter Boss.',
    descriptionTh: 'ฝ่าด่าน 3 ระลอกและโค่นบอสแมงมุมประจำบทที่ 01',
    order: 10,
    available: true,
    backgroundAsset: BURNING_CHURCH_STAGE.backgroundAsset,
    backgroundNativeWidth: BURNING_CHURCH_STAGE.backgroundNativeWidth,
    backgroundNativeHeight: BURNING_CHURCH_STAGE.backgroundNativeHeight,
    floorRegion: BURNING_CHURCH_STAGE.floorRegion,
    supportedTeamSize: Object.freeze({ min: 1, max: 3 }),
    difficultyId: 'NORMAL',
    encounterType: 'CHAPTER_BOSS',
    difficultyTarget: 85,
    prerequisiteStageIds: Object.freeze(['stage_ch01_09']),
    rewardTableId: 'stage_ch01_10',
    hasBossEncounter: true,
    bossDisplayName: 'Spider Boss',
    waves: STAGE_1_10_WAVES,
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
      if (wave.enemies.length > ENEMY_SLOT_ORDER.length) {
        issues.push({
          severity: 'error',
          code: 'WAVE_TOO_MANY_ENEMIES',
          targetId: `${stage.stageId}:wave${wave.waveNumber}`,
          message: `Stage "${stage.stageId}" Wave ${wave.waveNumber} has ${wave.enemies.length} enemies (max ${ENEMY_SLOT_ORDER.length}).`,
        });
      }
      const seenSlots = new Set<string>();
      const seenEnemyIds = new Set<string>();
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
        if (seenEnemyIds.has(enemy.enemyId)) {
          issues.push({
            severity: 'error',
            code: 'DUPLICATE_ENEMY_ID_IN_WAVE',
            targetId: `${stage.stageId}:wave${wave.waveNumber}:${enemy.enemyId}`,
            message: `Duplicate enemyId "${enemy.enemyId}" in Wave ${wave.waveNumber}.`,
          });
        }
        seenEnemyIds.add(enemy.enemyId);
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
