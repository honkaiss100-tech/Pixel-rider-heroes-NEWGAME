/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 03.5.5-A
 * Equipment Core & Database (Equipment System Design V1.0).
 *
 * Strict foundational scope:
 *  - Centralized immutable registries for Slots, Rarities, Stat Modifiers,
 *    Main Stat Pools, Sub Stat Structure, Enhancement Milestones, and Set Metadata.
 *  - Compact Equipment Definition schema (empty production catalog in Phase 03.5.5-A).
 *  - Unique non-stackable Equipment Instance structure & Rider Equipment Loadout structure.
 *  - Hybrid & Independent Form compatible canonical owner resolution.
 *  - Side-effect-free validation, integrity auditing, and non-destructive migration helpers.
 *  - ZERO production equipment generation, enhancement transactions, set bonus application,
 *    Character Stat modification, Combat Engine changes, or Equipment UI.
 */

import {
  RIDER_BY_ID,
  RIDER_FORMS,
  STAT_METADATA,
  getRiderBaseForm,
  resolveCanonicalRiderId,
} from '../riderDatabase';
import type {
  PlayerRosterSaveData,
  RarityId,
  RiderFormDefinition,
  RiderStatKey,
} from '../riderDatabase';
import type { PlayerInventoryState } from './itemDatabase';

// =============================================================================
// 1. VERSION & APPROVED EQUIPMENT SYSTEM CONSTANTS
// =============================================================================

export const EQUIPMENT_RULES_VERSION = '1.0.0' as const;

export const EQUIPMENT_ENHANCEMENT_MIN_LEVEL = 0 as const;
export const EQUIPMENT_ENHANCEMENT_MAX_LEVEL = 15 as const;
export const EQUIPMENT_ENHANCEMENT_SUCCESS_RATE = 1 as const;
export const MAX_EQUIPMENT_SUB_STATS = 4 as const;

export const EQUIPMENT_ENHANCEMENT_MILESTONES: readonly number[] = Object.freeze([
  3, 6, 9, 12, 15,
]);

export type EquipmentImplementationStatus = 'ACTIVE' | 'RESERVED' | 'PLANNED';

export const EQUIPMENT_RULES = Object.freeze({
  rulesVersion: EQUIPMENT_RULES_VERSION,
  standardSlotCount: 4,
  exclusiveSlotCount: 0,
  exclusiveSlotRetired: true,
  maxSubStats: MAX_EQUIPMENT_SUB_STATS,
  enhancementMinLevel: EQUIPMENT_ENHANCEMENT_MIN_LEVEL,
  enhancementMaxLevel: EQUIPMENT_ENHANCEMENT_MAX_LEVEL,
  enhancementSuccessRate: EQUIPMENT_ENHANCEMENT_SUCCESS_RATE,
  enhancementMilestones: EQUIPMENT_ENHANCEMENT_MILESTONES,
  immutableRarity: true,
  allowRarityUpgrade: false,
  immutableMainStatType: true,
  allowMainStatReroll: false,
  immutableSetMembership: true,
  freeEquipUnequipTransfer: true,
  allowDestruction: false,
  allowEnhancementDowngrade: false,
  exclusiveContributesToSets: false,
  recalibrationReserved: true,
  visualChangesToRiders: false,
});

// =============================================================================
// 2. EQUIPMENT SLOT REGISTRY (4 STANDARD + 1 RESERVED EXCLUSIVE)
// =============================================================================

export type StandardEquipmentSlot = 'weapon' | 'armor' | 'accessory' | 'boots';
export type ExclusiveEquipmentSlot = 'exclusive';
export type EquipmentSlot = StandardEquipmentSlot | ExclusiveEquipmentSlot;

export const STANDARD_EQUIPMENT_SLOTS: readonly StandardEquipmentSlot[] = Object.freeze([
  'weapon',
  'armor',
  'accessory',
  'boots',
]);

export const EXCLUSIVE_EQUIPMENT_SLOT: ExclusiveEquipmentSlot = 'exclusive';

export const EQUIPMENT_SLOTS: readonly EquipmentSlot[] = Object.freeze([
  'weapon',
  'armor',
  'accessory',
  'boots',
  'exclusive',
]);

const EQUIPMENT_SLOT_SET: ReadonlySet<string> = new Set(EQUIPMENT_SLOTS);
const STANDARD_EQUIPMENT_SLOT_SET: ReadonlySet<string> = new Set(STANDARD_EQUIPMENT_SLOTS);

export interface EquipmentLocalizedText {
  readonly en: string;
  readonly th: string;
}

export interface EquipmentSlotDefinition {
  readonly slotId: EquipmentSlot;
  readonly isStandard: boolean;
  readonly isExclusive: boolean;
  readonly contributesToSets: boolean;
  readonly mainStatMode: 'FIXED' | 'POOL' | 'RESERVED';
  readonly localizedName: EquipmentLocalizedText;
  readonly localizedDescription: EquipmentLocalizedText;
  readonly implementationStatus: EquipmentImplementationStatus;
  readonly sortOrder: number;
}

export const EQUIPMENT_SLOT_REGISTRY: Readonly<Record<EquipmentSlot, EquipmentSlotDefinition>> =
  Object.freeze({
    weapon: Object.freeze({
      slotId: 'weapon',
      isStandard: true,
      isExclusive: false,
      contributesToSets: true,
      mainStatMode: 'FIXED',
      localizedName: Object.freeze({ en: 'Weapon', th: 'อาวุธ' }),
      localizedDescription: Object.freeze({
        en: 'Standard offensive equipment slot with a fixed Flat ATK main stat.',
        th: 'ช่องอุปกรณ์มาตรฐานสำหรับอาวุธ มีค่าสถานะหลักเป็น Flat ATK คงที่',
      }),
      implementationStatus: 'ACTIVE',
      sortOrder: 1,
    }),
    armor: Object.freeze({
      slotId: 'armor',
      isStandard: true,
      isExclusive: false,
      contributesToSets: true,
      mainStatMode: 'FIXED',
      localizedName: Object.freeze({ en: 'Armor', th: 'เกราะ' }),
      localizedDescription: Object.freeze({
        en: 'Standard defensive equipment slot with a fixed Flat DEF main stat.',
        th: 'ช่องอุปกรณ์มาตรฐานสำหรับเกราะ มีค่าสถานะหลักเป็น Flat DEF คงที่',
      }),
      implementationStatus: 'ACTIVE',
      sortOrder: 2,
    }),
    accessory: Object.freeze({
      slotId: 'accessory',
      isStandard: true,
      isExclusive: false,
      contributesToSets: true,
      mainStatMode: 'POOL',
      localizedName: Object.freeze({ en: 'Accessory', th: 'เครื่องประดับ' }),
      localizedDescription: Object.freeze({
        en: 'Standard accessory slot drawing its main stat from the Accessory pool.',
        th: 'ช่องอุปกรณ์มาตรฐานสำหรับเครื่องประดับ สุ่มค่าสถานะหลักจากพูลเครื่องประดับ',
      }),
      implementationStatus: 'ACTIVE',
      sortOrder: 3,
    }),
    boots: Object.freeze({
      slotId: 'boots',
      isStandard: true,
      isExclusive: false,
      contributesToSets: true,
      mainStatMode: 'POOL',
      localizedName: Object.freeze({ en: 'Boots', th: 'รองเท้า' }),
      localizedDescription: Object.freeze({
        en: 'Standard boots slot drawing its main stat from the Boots pool.',
        th: 'ช่องอุปกรณ์มาตรฐานสำหรับรองเท้า สุ่มค่าสถานะหลักจากพูลรองเท้า',
      }),
      implementationStatus: 'ACTIVE',
      sortOrder: 4,
    }),
    exclusive: Object.freeze({
      slotId: 'exclusive',
      isStandard: false,
      isExclusive: true,
      contributesToSets: false,
      mainStatMode: 'RESERVED',
      localizedName: Object.freeze({ en: 'Exclusive (Retired)', th: 'อุปกรณ์เฉพาะตัว (ยกเลิกแล้ว)' }),
      localizedDescription: Object.freeze({
        en: 'Retired legacy slot superseded by the independent Signature Card system (Batch 04-R1). Owned legacy records are archived safely.',
        th: 'ช่องอุปกรณ์รุ่นเดิมที่ถูกยกเลิกและแทนที่ด้วยระบบการ์ดประจำตัว (Batch 04-R1) ข้อมูลเดิมถูกเก็บถาวรอย่างปลอดภัย',
      }),
      implementationStatus: 'RESERVED',
      sortOrder: 5,
    }),
  });

export const RETIRED_EXCLUSIVE_EQUIPMENT_POLICY = 'ARCHIVE_AND_UNASSIGN' as const;

export interface RetiredExclusiveEquipmentRecord {
  readonly instanceId: string;
  readonly definitionId: string;
  readonly setId: EquipmentSetId | string;
  readonly rarity: EquipmentRarity;
  readonly enhancementLevel: number;
  readonly locked: boolean;
  readonly acquiredAt: number;
  readonly previousOwnerRiderId: string | null;
  readonly retiredAt: number;
  readonly policy: typeof RETIRED_EXCLUSIVE_EQUIPMENT_POLICY;
}

// =============================================================================
// 3. EQUIPMENT RARITY REGISTRY (REUSES RarityId — R < SR < SSR < UR < SECRET)
// =============================================================================

export type EquipmentRarity = RarityId;

/** Approved ascending Equipment Rarity ordering: R < SR < SSR < UR < SECRET. */
export const EQUIPMENT_RARITY_ORDER: readonly EquipmentRarity[] = Object.freeze([
  'R',
  'SR',
  'SSR',
  'UR',
  'SECRET',
]);

const EQUIPMENT_RARITY_SET: ReadonlySet<string> = new Set(EQUIPMENT_RARITY_ORDER);

export const EQUIPMENT_RARITY_RANK: Readonly<Record<EquipmentRarity, number>> = Object.freeze({
  R: 1,
  SR: 2,
  SSR: 3,
  UR: 4,
  SECRET: 5,
});

export interface EquipmentRarityMetadata {
  readonly rarity: EquipmentRarity;
  readonly rank: number;
  readonly initialSubStatCount: number;
  readonly maxSubStatCount: number;
  readonly immutable: true;
  readonly upgradeable: false;
  readonly allowNormalGeneration: boolean;
  readonly implementationStatus: EquipmentImplementationStatus;
}

export const EQUIPMENT_RARITY_REGISTRY: Readonly<
  Record<EquipmentRarity, EquipmentRarityMetadata>
> = Object.freeze({
  R: Object.freeze({
    rarity: 'R',
    rank: 1,
    initialSubStatCount: 1,
    maxSubStatCount: MAX_EQUIPMENT_SUB_STATS,
    immutable: true,
    upgradeable: false,
    allowNormalGeneration: true,
    implementationStatus: 'ACTIVE',
  }),
  SR: Object.freeze({
    rarity: 'SR',
    rank: 2,
    initialSubStatCount: 2,
    maxSubStatCount: MAX_EQUIPMENT_SUB_STATS,
    immutable: true,
    upgradeable: false,
    allowNormalGeneration: true,
    implementationStatus: 'ACTIVE',
  }),
  SSR: Object.freeze({
    rarity: 'SSR',
    rank: 3,
    initialSubStatCount: 3,
    maxSubStatCount: MAX_EQUIPMENT_SUB_STATS,
    immutable: true,
    upgradeable: false,
    allowNormalGeneration: true,
    implementationStatus: 'ACTIVE',
  }),
  UR: Object.freeze({
    rarity: 'UR',
    rank: 4,
    initialSubStatCount: 4,
    maxSubStatCount: MAX_EQUIPMENT_SUB_STATS,
    immutable: true,
    upgradeable: false,
    allowNormalGeneration: true,
    implementationStatus: 'ACTIVE',
  }),
  SECRET: Object.freeze({
    rarity: 'SECRET',
    rank: 5,
    initialSubStatCount: 4,
    maxSubStatCount: MAX_EQUIPMENT_SUB_STATS,
    immutable: true,
    upgradeable: false,
    allowNormalGeneration: false,
    implementationStatus: 'ACTIVE',
  }),
});

export function compareEquipmentRarity(a: EquipmentRarity, b: EquipmentRarity): number {
  return EQUIPMENT_RARITY_RANK[a] - EQUIPMENT_RARITY_RANK[b];
}

// =============================================================================
// 4. EQUIPMENT STAT REGISTRY (REUSES STAT_METADATA — 13 MODIFIER CATEGORIES)
// =============================================================================

export type EquipmentStatId =
  | 'hp_flat'
  | 'atk_flat'
  | 'def_flat'
  | 'hp_percent'
  | 'atk_percent'
  | 'def_percent'
  | 'spd_flat'
  | 'crit_rate'
  | 'crit_dmg'
  | 'effect_hit_rate'
  | 'effect_resistance'
  | 'block_rate'
  | 'healing_bonus';

export type EquipmentModifierKind = 'FLAT' | 'RELATIVE_PERCENT' | 'PERCENT_POINTS';

export interface EquipmentStatDefinition {
  readonly statId: EquipmentStatId;
  /** Authoritative Character Stat key from `STAT_METADATA` (no duplicate stat defs). */
  readonly baseStatKey: RiderStatKey;
  /**
   * Modifier semantics:
   *  - FLAT: additive raw numerical modifier (e.g. ATK +100 -> value = 100)
   *  - RELATIVE_PERCENT: relative % bonus to base/current stat (e.g. ATK +15% -> value = 15, NOT 0.15)
   *  - PERCENT_POINTS: additive percentage-point modifier (e.g. CRIT Rate +12 pp -> value = 12, NOT 0.12)
   */
  readonly modifierKind: EquipmentModifierKind;
  /** Matches existing internal Character Stat unit convention (never mixes fractions with points). */
  readonly internalUnit: 'FLAT' | 'PERCENT_POINTS';
  readonly localizedName: EquipmentLocalizedText;
  readonly shortLabel: string;
  readonly sortOrder: number;
}

const BASE_STAT_SHORT_LABEL: Readonly<Record<RiderStatKey, string>> = Object.freeze(
  Object.fromEntries(STAT_METADATA.map((entry) => [entry.key, entry.shortLabel])) as Record<
    RiderStatKey,
    string
  >
);

export const EQUIPMENT_STAT_ORDER: readonly EquipmentStatId[] = Object.freeze([
  'hp_flat',
  'atk_flat',
  'def_flat',
  'hp_percent',
  'atk_percent',
  'def_percent',
  'spd_flat',
  'crit_rate',
  'crit_dmg',
  'effect_hit_rate',
  'effect_resistance',
  'block_rate',
  'healing_bonus',
]);

const EQUIPMENT_STAT_SET: ReadonlySet<string> = new Set(EQUIPMENT_STAT_ORDER);

export const EQUIPMENT_STAT_REGISTRY: Readonly<
  Record<EquipmentStatId, EquipmentStatDefinition>
> = Object.freeze({
  hp_flat: Object.freeze({
    statId: 'hp_flat',
    baseStatKey: 'hp',
    modifierKind: 'FLAT',
    internalUnit: 'FLAT',
    localizedName: Object.freeze({ en: 'Flat HP', th: 'HP คงที่' }),
    shortLabel: BASE_STAT_SHORT_LABEL.hp,
    sortOrder: 1,
  }),
  atk_flat: Object.freeze({
    statId: 'atk_flat',
    baseStatKey: 'attack',
    modifierKind: 'FLAT',
    internalUnit: 'FLAT',
    localizedName: Object.freeze({ en: 'Flat ATK', th: 'ATK คงที่' }),
    shortLabel: BASE_STAT_SHORT_LABEL.attack,
    sortOrder: 2,
  }),
  def_flat: Object.freeze({
    statId: 'def_flat',
    baseStatKey: 'defense',
    modifierKind: 'FLAT',
    internalUnit: 'FLAT',
    localizedName: Object.freeze({ en: 'Flat DEF', th: 'DEF คงที่' }),
    shortLabel: BASE_STAT_SHORT_LABEL.defense,
    sortOrder: 3,
  }),
  hp_percent: Object.freeze({
    statId: 'hp_percent',
    baseStatKey: 'hp',
    modifierKind: 'RELATIVE_PERCENT',
    internalUnit: 'PERCENT_POINTS',
    localizedName: Object.freeze({ en: 'HP %', th: 'HP %' }),
    shortLabel: `${BASE_STAT_SHORT_LABEL.hp}%`,
    sortOrder: 4,
  }),
  atk_percent: Object.freeze({
    statId: 'atk_percent',
    baseStatKey: 'attack',
    modifierKind: 'RELATIVE_PERCENT',
    internalUnit: 'PERCENT_POINTS',
    localizedName: Object.freeze({ en: 'ATK %', th: 'ATK %' }),
    shortLabel: `${BASE_STAT_SHORT_LABEL.attack}%`,
    sortOrder: 5,
  }),
  def_percent: Object.freeze({
    statId: 'def_percent',
    baseStatKey: 'defense',
    modifierKind: 'RELATIVE_PERCENT',
    internalUnit: 'PERCENT_POINTS',
    localizedName: Object.freeze({ en: 'DEF %', th: 'DEF %' }),
    shortLabel: `${BASE_STAT_SHORT_LABEL.defense}%`,
    sortOrder: 6,
  }),
  spd_flat: Object.freeze({
    statId: 'spd_flat',
    baseStatKey: 'speed',
    modifierKind: 'FLAT',
    internalUnit: 'FLAT',
    localizedName: Object.freeze({ en: 'SPD', th: 'SPD' }),
    shortLabel: BASE_STAT_SHORT_LABEL.speed,
    sortOrder: 7,
  }),
  crit_rate: Object.freeze({
    statId: 'crit_rate',
    baseStatKey: 'criticalRate',
    modifierKind: 'PERCENT_POINTS',
    internalUnit: 'PERCENT_POINTS',
    localizedName: Object.freeze({ en: 'CRIT Rate', th: 'อัตราคริติคอล' }),
    shortLabel: BASE_STAT_SHORT_LABEL.criticalRate,
    sortOrder: 8,
  }),
  crit_dmg: Object.freeze({
    statId: 'crit_dmg',
    baseStatKey: 'criticalDamage',
    modifierKind: 'PERCENT_POINTS',
    internalUnit: 'PERCENT_POINTS',
    localizedName: Object.freeze({ en: 'CRIT DMG', th: 'ความแรงคริติคอล' }),
    shortLabel: BASE_STAT_SHORT_LABEL.criticalDamage,
    sortOrder: 9,
  }),
  effect_hit_rate: Object.freeze({
    statId: 'effect_hit_rate',
    baseStatKey: 'effectHitRate',
    modifierKind: 'PERCENT_POINTS',
    internalUnit: 'PERCENT_POINTS',
    localizedName: Object.freeze({ en: 'Effect Hit Rate', th: 'อัตราติดสถานะ' }),
    shortLabel: BASE_STAT_SHORT_LABEL.effectHitRate,
    sortOrder: 10,
  }),
  effect_resistance: Object.freeze({
    statId: 'effect_resistance',
    baseStatKey: 'effectResistance',
    modifierKind: 'PERCENT_POINTS',
    internalUnit: 'PERCENT_POINTS',
    localizedName: Object.freeze({ en: 'Effect Resistance', th: 'ต้านทานสถานะ' }),
    shortLabel: BASE_STAT_SHORT_LABEL.effectResistance,
    sortOrder: 11,
  }),
  block_rate: Object.freeze({
    statId: 'block_rate',
    baseStatKey: 'blockRate',
    modifierKind: 'PERCENT_POINTS',
    internalUnit: 'PERCENT_POINTS',
    localizedName: Object.freeze({ en: 'Block Rate', th: 'อัตราป้องกัน' }),
    shortLabel: BASE_STAT_SHORT_LABEL.blockRate,
    sortOrder: 12,
  }),
  healing_bonus: Object.freeze({
    statId: 'healing_bonus',
    baseStatKey: 'healingBonus',
    modifierKind: 'PERCENT_POINTS',
    internalUnit: 'PERCENT_POINTS',
    localizedName: Object.freeze({ en: 'Healing Bonus', th: 'โบนัสการฟื้นฟู' }),
    shortLabel: BASE_STAT_SHORT_LABEL.healingBonus,
    sortOrder: 13,
  }),
});

// =============================================================================
// 5. MAIN STAT & SUB STAT POOL METADATA (ELIGIBILITY ONLY — NO RNG / RANGES)
// =============================================================================

export type EquipmentMainStatPoolId =
  | 'main_weapon_fixed'
  | 'main_armor_fixed'
  | 'main_accessory_pool'
  | 'main_boots_pool'
  | 'main_exclusive_reserved';

export const EQUIPMENT_SUB_STAT_POOL_ID = 'sub_standard_all_13' as const;
export type EquipmentSubStatPoolId = typeof EQUIPMENT_SUB_STAT_POOL_ID;

export const EQUIPMENT_MAIN_STAT_POOLS: Readonly<
  Record<EquipmentMainStatPoolId, readonly EquipmentStatId[]>
> = Object.freeze({
  main_weapon_fixed: Object.freeze(['atk_flat'] as const),
  main_armor_fixed: Object.freeze(['def_flat'] as const),
  main_accessory_pool: Object.freeze([
    'hp_percent',
    'atk_percent',
    'def_percent',
    'crit_rate',
    'crit_dmg',
    'effect_hit_rate',
    'effect_resistance',
    'block_rate',
    'healing_bonus',
  ] as const),
  main_boots_pool: Object.freeze([
    'hp_percent',
    'atk_percent',
    'def_percent',
    'spd_flat',
    'effect_resistance',
  ] as const),
  main_exclusive_reserved: Object.freeze([] as const),
});

export const EQUIPMENT_MAIN_STAT_POOL_BY_SLOT: Readonly<
  Record<EquipmentSlot, EquipmentMainStatPoolId>
> = Object.freeze({
  weapon: 'main_weapon_fixed',
  armor: 'main_armor_fixed',
  accessory: 'main_accessory_pool',
  boots: 'main_boots_pool',
  exclusive: 'main_exclusive_reserved',
});

export const EQUIPMENT_SUB_STAT_POOL: readonly EquipmentStatId[] = EQUIPMENT_STAT_ORDER;

// =============================================================================
// 6. EQUIPMENT SET REGISTRY (7 TWO-PIECE + 5 FOUR-PIECE — METADATA ONLY)
// =============================================================================

export type TwoPieceEquipmentSetId =
  | 'vitality'
  | 'guardian'
  | 'precision'
  | 'focus'
  | 'resistance'
  | 'fortress'
  | 'recovery';

export type FourPieceEquipmentSetId =
  | 'assault'
  | 'velocity'
  | 'destruction'
  | 'penetration'
  | 'immortal';

export type EquipmentSetId = TwoPieceEquipmentSetId | FourPieceEquipmentSetId;

export const TWO_PIECE_EQUIPMENT_SET_IDS: readonly TwoPieceEquipmentSetId[] = Object.freeze([
  'vitality',
  'guardian',
  'precision',
  'focus',
  'resistance',
  'fortress',
  'recovery',
]);

export const FOUR_PIECE_EQUIPMENT_SET_IDS: readonly FourPieceEquipmentSetId[] = Object.freeze([
  'assault',
  'velocity',
  'destruction',
  'penetration',
  'immortal',
]);

export const EQUIPMENT_SET_ORDER: readonly EquipmentSetId[] = Object.freeze([
  ...TWO_PIECE_EQUIPMENT_SET_IDS,
  ...FOUR_PIECE_EQUIPMENT_SET_IDS,
]);

const EQUIPMENT_SET_ID_SET: ReadonlySet<string> = new Set(EQUIPMENT_SET_ORDER);

export const EQUIPMENT_SET_RULES_VERSION = '1.0.0' as const;

export type EquipmentSetBonusModifierType =
  | 'RELATIVE_PERCENT'
  | 'PERCENT_POINTS'
  | 'SPECIAL_EFFECT';

export type EquipmentSetSpecialEffectId = 'DEF_IGNORE' | 'LIFESTEAL';

export interface EquipmentSetStatBonusDefinition {
  readonly modifierType: 'RELATIVE_PERCENT' | 'PERCENT_POINTS';
  readonly statId:
    | 'hp_percent'
    | 'atk_percent'
    | 'def_percent'
    | 'spd_percent'
    | 'crit_rate'
    | 'crit_dmg'
    | 'effect_hit_rate'
    | 'effect_resistance'
    | 'block_rate'
    | 'healing_bonus';
  /** Decimal ratio for `RELATIVE_PERCENT` (e.g. `0.15` = 15%); pp for `PERCENT_POINTS` (e.g. `12` = 12 pp). */
  readonly value: number;
  /** Display value in `%` or `pp` units. */
  readonly displayValue: number;
  readonly displayUnit: '%' | 'pp';
  readonly note?: string;
}

export interface EquipmentSetPenetrationEffectMetadata {
  readonly effectId: 'DEF_IGNORE';
  readonly modifierType: 'SPECIAL_EFFECT';
  /** Decimal ratio (`0.15` = 15% DEF Ignore). */
  readonly value: number;
  readonly displayValue: number;
  readonly displayUnit: '%';
  readonly additiveWithSkillPenetration: true;
  readonly capMin: 0;
  readonly capMax: 1;
  readonly eligibleDamageTypes: readonly ['DIRECT_DAMAGE'];
  readonly excludesDoT: true;
  readonly excludesTrueDamage: true;
  readonly activeInCombat: false;
  readonly combatExecutionPhase: 'Phase 04.4';
}

export interface EquipmentSetLifestealEffectMetadata {
  readonly effectId: 'LIFESTEAL';
  readonly modifierType: 'SPECIAL_EFFECT';
  /** Decimal ratio (`0.10` = 10% Lifesteal). */
  readonly value: number;
  readonly displayValue: number;
  readonly displayUnit: '%';
  readonly basedOnActualEnemyHpDamageAfterMitigationAndShield: true;
  readonly excludesShieldDamage: true;
  readonly excludesOverkill: true;
  readonly excludesDoT: true;
  readonly excludesTrueDamage: true;
  readonly benefitsFromHealingBonus: false;
  readonly triggersHealingPassives: false;
  readonly canReviveDefeatedUnit: false;
  readonly canExceedMaxHp: false;
  readonly activeInCombat: false;
  readonly combatExecutionPhase: 'Phase 04.4';
}

export type EquipmentSetSpecialEffectMetadata =
  | EquipmentSetPenetrationEffectMetadata
  | EquipmentSetLifestealEffectMetadata;

export type EquipmentSetBonusDefinition =
  | EquipmentSetStatBonusDefinition
  | EquipmentSetSpecialEffectMetadata;

export interface EquipmentSetDefinition {
  readonly setId: EquipmentSetId;
  readonly localizedName: EquipmentLocalizedText;
  readonly localizedDescription: EquipmentLocalizedText;
  readonly requiredPieces: 2 | 4;
  /** Two-piece sets may activate up to twice with 4 matching standard pieces; 4-piece sets once. */
  readonly maxActivations: 1 | 2;
  readonly bonus: EquipmentSetBonusDefinition;
  readonly assetReference: string | null;
  readonly bonusConfigReference: string;
  readonly implementationStatus: EquipmentImplementationStatus;
}

function createSetDefinition(
  setId: EquipmentSetId,
  requiredPieces: 2 | 4,
  enName: string,
  thName: string,
  enDesc: string,
  thDesc: string,
  bonus: EquipmentSetBonusDefinition
): EquipmentSetDefinition {
  return Object.freeze({
    setId,
    localizedName: Object.freeze({ en: enName, th: thName }),
    localizedDescription: Object.freeze({ en: enDesc, th: thDesc }),
    requiredPieces,
    maxActivations: requiredPieces === 2 ? 2 : 1,
    bonus: Object.freeze(bonus),
    assetReference: null,
    bonusConfigReference: `set_bonus_${setId}_${requiredPieces}pc`,
    implementationStatus: 'ACTIVE',
  });
}

export const EQUIPMENT_SET_REGISTRY: Readonly<Record<EquipmentSetId, EquipmentSetDefinition>> =
  Object.freeze({
    // 7 Two-Piece Sets (Revised Balance V1.0)
    vitality: createSetDefinition(
      'vitality',
      2,
      'Vitality',
      'พลังชีวิต',
      '2-Piece Set: HP +15%. Can activate up to twice.',
      'เซ็ต 2 ชิ้น: HP +15% (ซ้อนได้สูงสุด 2 ครั้ง)',
      {
        modifierType: 'RELATIVE_PERCENT',
        statId: 'hp_percent',
        value: 0.15,
        displayValue: 15,
        displayUnit: '%',
      }
    ),
    guardian: createSetDefinition(
      'guardian',
      2,
      'Guardian',
      'ผู้พิทักษ์',
      '2-Piece Set: DEF +15%. Can activate up to twice.',
      'เซ็ต 2 ชิ้น: DEF +15% (ซ้อนได้สูงสุด 2 ครั้ง)',
      {
        modifierType: 'RELATIVE_PERCENT',
        statId: 'def_percent',
        value: 0.15,
        displayValue: 15,
        displayUnit: '%',
      }
    ),
    precision: createSetDefinition(
      'precision',
      2,
      'Precision',
      'แม่นยำ',
      '2-Piece Set: CRIT Rate +12 pp. Can activate up to twice.',
      'เซ็ต 2 ชิ้น: อัตราคริติคอล +12 pp (ซ้อนได้สูงสุด 2 ครั้ง)',
      {
        modifierType: 'PERCENT_POINTS',
        statId: 'crit_rate',
        value: 12,
        displayValue: 12,
        displayUnit: 'pp',
      }
    ),
    focus: createSetDefinition(
      'focus',
      2,
      'Focus',
      'สมาธิ',
      '2-Piece Set: Effect Hit Rate +20 pp. Can activate up to twice.',
      'เซ็ต 2 ชิ้น: อัตราติดเอฟเฟกต์ +20 pp (ซ้อนได้สูงสุด 2 ครั้ง)',
      {
        modifierType: 'PERCENT_POINTS',
        statId: 'effect_hit_rate',
        value: 20,
        displayValue: 20,
        displayUnit: 'pp',
      }
    ),
    resistance: createSetDefinition(
      'resistance',
      2,
      'Resistance',
      'ต้านทาน',
      '2-Piece Set: Effect Resistance +20 pp. Can activate up to twice.',
      'เซ็ต 2 ชิ้น: ต้านทานเอฟเฟกต์ +20 pp (ซ้อนได้สูงสุด 2 ครั้ง)',
      {
        modifierType: 'PERCENT_POINTS',
        statId: 'effect_resistance',
        value: 20,
        displayValue: 20,
        displayUnit: 'pp',
      }
    ),
    fortress: createSetDefinition(
      'fortress',
      2,
      'Fortress',
      'ป้อมปราการ',
      '2-Piece Set: Block Rate +12 pp. Can activate up to twice.',
      'เซ็ต 2 ชิ้น: อัตราบล็อก +12 pp (ซ้อนได้สูงสุด 2 ครั้ง)',
      {
        modifierType: 'PERCENT_POINTS',
        statId: 'block_rate',
        value: 12,
        displayValue: 12,
        displayUnit: 'pp',
      }
    ),
    recovery: createSetDefinition(
      'recovery',
      2,
      'Recovery',
      'ฟื้นฟู',
      '2-Piece Set: Healing Bonus +15 pp (does not increase Shield Strength). Can activate up to twice.',
      'เซ็ต 2 ชิ้น: โบนัสการรักษา +15 pp (ไม่เพิ่มความแรงโล่) ซ้อนได้สูงสุด 2 ครั้ง',
      {
        modifierType: 'PERCENT_POINTS',
        statId: 'healing_bonus',
        value: 15,
        displayValue: 15,
        displayUnit: 'pp',
        note: 'Increases Healing Bonus only, not Shield Strength.',
      }
    ),

    // 5 Four-Piece Sets (Revised Balance V1.0)
    assault: createSetDefinition(
      'assault',
      4,
      'Assault',
      'จู่โจม',
      '4-Piece Set: ATK +35%.',
      'เซ็ต 4 ชิ้น: ATK +35%',
      {
        modifierType: 'RELATIVE_PERCENT',
        statId: 'atk_percent',
        value: 0.35,
        displayValue: 35,
        displayUnit: '%',
      }
    ),
    velocity: createSetDefinition(
      'velocity',
      4,
      'Velocity',
      'ความเร็วแสง',
      '4-Piece Set: SPD +15% (does not directly reduce Skill Cooldown).',
      'เซ็ต 4 ชิ้น: SPD +15% (ไม่ลดคูลดาวน์สกิลโดยตรง)',
      {
        modifierType: 'RELATIVE_PERCENT',
        statId: 'spd_percent',
        value: 0.15,
        displayValue: 15,
        displayUnit: '%',
        note: 'Increases SPD only, not direct Skill Cooldown reduction.',
      }
    ),
    destruction: createSetDefinition(
      'destruction',
      4,
      'Destruction',
      'ทำลายล้าง',
      '4-Piece Set: CRIT DMG +40 pp.',
      'เซ็ต 4 ชิ้น: ความเสียหายคริติคอล +40 pp',
      {
        modifierType: 'PERCENT_POINTS',
        statId: 'crit_dmg',
        value: 40,
        displayValue: 40,
        displayUnit: 'pp',
      }
    ),
    penetration: createSetDefinition(
      'penetration',
      4,
      'Penetration',
      'เจาะเกราะ',
      '4-Piece Set: DEF Ignore +15% on eligible Direct Damage (excludes DoT and True Damage).',
      'เซ็ต 4 ชิ้น: เจาะเกราะ +15% สำหรับดาเมจตรง (ไม่รวม DoT และ True Damage)',
      {
        effectId: 'DEF_IGNORE',
        modifierType: 'SPECIAL_EFFECT',
        value: 0.15,
        displayValue: 15,
        displayUnit: '%',
        additiveWithSkillPenetration: true,
        capMin: 0,
        capMax: 1,
        eligibleDamageTypes: Object.freeze(['DIRECT_DAMAGE'] as const),
        excludesDoT: true,
        excludesTrueDamage: true,
        activeInCombat: false,
        combatExecutionPhase: 'Phase 04.4',
      }
    ),
    immortal: createSetDefinition(
      'immortal',
      4,
      'Immortal',
      'อมตะ',
      '4-Piece Set: Lifesteal +10% of actual enemy HP damage after mitigation and Shield absorption.',
      'เซ็ต 4 ชิ้น: ดูดเลือด +10% จากความเสียหาย HP จริงหลังหักป้องกันและโล่',
      {
        effectId: 'LIFESTEAL',
        modifierType: 'SPECIAL_EFFECT',
        value: 0.1,
        displayValue: 10,
        displayUnit: '%',
        basedOnActualEnemyHpDamageAfterMitigationAndShield: true,
        excludesShieldDamage: true,
        excludesOverkill: true,
        excludesDoT: true,
        excludesTrueDamage: true,
        benefitsFromHealingBonus: false,
        triggersHealingPassives: false,
        canReviveDefeatedUnit: false,
        canExceedMaxHp: false,
        activeInCombat: false,
        combatExecutionPhase: 'Phase 04.4',
      }
    ),
  });

// =============================================================================
// 7. EQUIPMENT DEFINITION ARCHITECTURE (COMPACT SHARED SCHEMA)
// =============================================================================

export interface EquipmentDefinition {
  readonly definitionId: string;
  readonly equipmentSlot: EquipmentSlot;
  readonly localizedName: EquipmentLocalizedText;
  readonly localizedDescription: EquipmentLocalizedText;
  readonly mainStatPoolReference: EquipmentMainStatPoolId;
  readonly subStatPoolReference: EquipmentSubStatPoolId;
  readonly assetReference: string | null;
  readonly implementationStatus: EquipmentImplementationStatus;
  /** Optional fixed rarity constraint (if omitted, constrained by `allowedRarities`). */
  readonly fixedRarity?: EquipmentRarity;
  readonly allowedRarities?: readonly EquipmentRarity[];
  /** Optional fixed set membership (if omitted, constrained by `allowedSetIds`). */
  readonly fixedSetId?: EquipmentSetId;
  readonly allowedSetIds?: readonly EquipmentSetId[];
  /** Reserved future acquisition source reference (no drop tables yet). */
  readonly acquisitionReference?: string | null;
}

/**
 * Centralized immutable Equipment Definition registry.
 * Intentionally empty in Phase 03.5.5-A — production catalogs are deferred.
 */
export const EQUIPMENT_DEFINITION_REGISTRY: Readonly<Record<string, EquipmentDefinition>> =
  Object.freeze({});

// =============================================================================
// 8. EQUIPMENT INSTANCE & LOADOUT STRUCTURES
// =============================================================================

export type SubStatRollQuality = 'minimum' | 'low' | 'standard' | 'high' | 'perfect';
export type EquipmentSubStatRollSource = 'initial' | 'milestone';

export interface EquipmentSubStatRoll {
  source: EquipmentSubStatRollSource;
  enhancementLevel: number;
  qualityId: SubStatRollQuality;
  value: number;
}

export interface EquipmentStatEntry {
  statId: EquipmentStatId;
  value: number;
}

/**
 * Equipment Sub Stat entry with optional compact persistent Roll History (Phase 03.5.5-B2).
 * `rolls` is optional for backward compatibility with legacy records lacking history;
 * newly generated Sub Stats always populate `rolls`.
 */
export interface EquipmentSubStatEntry extends EquipmentStatEntry {
  rolls?: EquipmentSubStatRoll[];
}

/**
 * Unique non-stackable Equipment Instance.
 * Intentionally omits `equippedRiderId` (derived from authoritative loadouts)
 * and omits redundant calculated Character Stat totals.
 */
export interface EquipmentInstance {
  instanceId: string;
  definitionId: string;
  slot: EquipmentSlot;
  rarity: EquipmentRarity;
  setId: EquipmentSetId;
  enhancementLevel: number;
  enhancementExp: number;
  mainStat: EquipmentStatEntry;
  subStats: EquipmentSubStatEntry[];
  locked: boolean;
  acquiredAt: number;
  /**
   * Optional actual accepted Equipment Enhancement EXP invested on this instance
   * (Phase 03.5.5-C3). Undefined on legacy items — never fabricated.
   */
  eligibleInvestedExp?: number;
}

export interface ExecutedSubStatMilestoneRoll {
  readonly milestone: number;
  readonly action: 'UNLOCK' | 'UPGRADE';
  readonly statId: EquipmentStatId;
  readonly qualityId: SubStatRollQuality;
  readonly value: number;
  readonly resultingSubStatValue: number;
  readonly rollCountForStat: number;
}

export interface CommittedEquipmentEnhancementTxRecord {
  readonly transactionId: string;
  readonly instanceId: string;
  readonly mode: 'MANUAL' | 'AUTO' | 'MAX';
  readonly targetLevel: number;
  readonly previousLevel: number;
  readonly projectedLevel: number;
  readonly previousStoredExp: number;
  readonly projectedStoredExp: number;
  readonly acceptedExp: number;
  readonly goldCost: number;
  readonly refundedCredit: number;
  readonly eligibleInvestmentDelta: number;
  readonly unverifiedLegacyInvestment: boolean;
  readonly executedMilestones: readonly ExecutedSubStatMilestoneRoll[];
  readonly committedAt: number;
}

/**
 * Authoritative per-collectible Equipment Loadout storing instance IDs only.
 * Empty slots are represented explicitly by `null`.
 */
export interface EquipmentLoadout {
  weapon: string | null;
  armor: string | null;
  accessory: string | null;
  boots: string | null;
  exclusive: string | null;
}

export function createEmptyEquipmentLoadout(): EquipmentLoadout {
  return {
    weapon: null,
    armor: null,
    accessory: null,
    boots: null,
    exclusive: null,
  };
}

// =============================================================================
// 9. PURE VALIDATION HELPERS (NO MUTATION, NO RNG)
// =============================================================================

export function isValidEquipmentSlot(value: unknown): value is EquipmentSlot {
  return typeof value === 'string' && EQUIPMENT_SLOT_SET.has(value);
}

export function isStandardEquipmentSlot(value: unknown): value is StandardEquipmentSlot {
  return typeof value === 'string' && STANDARD_EQUIPMENT_SLOT_SET.has(value);
}

export function isValidEquipmentRarity(value: unknown): value is EquipmentRarity {
  return typeof value === 'string' && EQUIPMENT_RARITY_SET.has(value);
}

export function isValidEquipmentStatId(value: unknown): value is EquipmentStatId {
  return typeof value === 'string' && EQUIPMENT_STAT_SET.has(value);
}

export function isValidEquipmentSetId(value: unknown): value is EquipmentSetId {
  return typeof value === 'string' && EQUIPMENT_SET_ID_SET.has(value);
}

export function isValidEquipmentEnhancementLevel(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value >= EQUIPMENT_ENHANCEMENT_MIN_LEVEL &&
    value <= EQUIPMENT_ENHANCEMENT_MAX_LEVEL
  );
}

export function isValidEquipmentEnhancementExp(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

export function isValidMainStatForSlot(
  slot: EquipmentSlot,
  statId: unknown
): statId is EquipmentStatId {
  if (!isValidEquipmentSlot(slot) || !isValidEquipmentStatId(statId)) {
    return false;
  }
  const poolId = EQUIPMENT_MAIN_STAT_POOL_BY_SLOT[slot];
  return EQUIPMENT_MAIN_STAT_POOLS[poolId].includes(statId);
}

export interface EquipmentValidationIssue {
  readonly code:
    | 'INVALID_INSTANCE'
    | 'MISSING_INSTANCE_ID'
    | 'INSTANCE_ID_MISMATCH'
    | 'MISSING_DEFINITION_ID'
    | 'UNKNOWN_DEFINITION'
    | 'INVALID_SLOT'
    | 'SLOT_MISMATCH'
    | 'INVALID_RARITY'
    | 'RARITY_CONSTRAINT_VIOLATION'
    | 'INVALID_SET'
    | 'SET_CONSTRAINT_VIOLATION'
    | 'INVALID_ENHANCEMENT_LEVEL'
    | 'INVALID_ENHANCEMENT_EXP'
    | 'INVALID_MAIN_STAT'
    | 'INVALID_MAIN_STAT_VALUE'
    | 'INELIGIBLE_MAIN_STAT_FOR_SLOT'
    | 'INVALID_SUB_STAT_ARRAY'
    | 'TOO_MANY_SUB_STATS'
    | 'INVALID_SUB_STAT'
    | 'INVALID_SUB_STAT_VALUE'
    | 'DUPLICATE_SUB_STAT'
    | 'SUB_STAT_MATCHES_MAIN_STAT'
    | 'INVALID_LOCKED_FLAG'
    | 'INVALID_ACQUIRED_AT'
    | 'INVALID_LOADOUT_SLOT'
    | 'MISSING_OWNED_INSTANCE'
    | 'UNOWNED_RIDER_LOADOUT'
    | 'DUPLICATE_INSTANCE_ASSIGNMENT'
    | 'EXCLUSIVE_SLOT_NOT_RESERVED'
    | 'INVALID_ROLL_HISTORY'
    | 'INVALID_ROLL_SOURCE'
    | 'INVALID_ROLL_QUALITY'
    | 'INVALID_ROLL_VALUE'
    | 'INVALID_ROLL_PRECISION'
    | 'ROLL_HISTORY_SUM_MISMATCH'
    | 'MISSING_ROLL_HISTORY'
    | 'INITIAL_SUB_STAT_COUNT_MISMATCH'
    | 'INVALID_INITIAL_ROLL'
    | 'ENHANCEMENT_EXP_NOT_SAFE_INTEGER'
    | 'STORED_EXP_EXCEEDS_LEVEL_REQUIREMENT'
    | 'STORED_EXP_AT_MAX_LEVEL';
  readonly message: string;
  readonly instanceId?: string;
  readonly riderId?: string;
  readonly slot?: string;
}

export interface EquipmentValidationResult {
  readonly valid: boolean;
  readonly issues: readonly EquipmentValidationIssue[];
}

export function validateEquipmentSubStats(
  subStats: unknown,
  mainStatId: EquipmentStatId | null
): EquipmentValidationResult {
  const issues: EquipmentValidationIssue[] = [];

  if (!Array.isArray(subStats)) {
    return {
      valid: false,
      issues: Object.freeze([
        Object.freeze({
          code: 'INVALID_SUB_STAT_ARRAY',
          message: 'Sub stats must be an array.',
        }),
      ]),
    };
  }

  if (subStats.length > MAX_EQUIPMENT_SUB_STATS) {
    issues.push({
      code: 'TOO_MANY_SUB_STATS',
      message: `Equipment cannot have more than ${MAX_EQUIPMENT_SUB_STATS} sub stats (found ${subStats.length}).`,
    });
  }

  const seen = new Set<string>();
  for (let i = 0; i < subStats.length; i += 1) {
    const entry = subStats[i] as Partial<EquipmentSubStatEntry> | null | undefined;
    if (!entry || typeof entry !== 'object' || !isValidEquipmentStatId(entry.statId)) {
      issues.push({
        code: 'INVALID_SUB_STAT',
        message: `Sub stat at index ${i} has an invalid statId.`,
      });
      continue;
    }

    if (typeof entry.value !== 'number' || !Number.isFinite(entry.value) || entry.value < 0) {
      issues.push({
        code: 'INVALID_SUB_STAT_VALUE',
        message: `Sub stat "${entry.statId}" has an invalid numeric value (${String(entry.value)}).`,
      });
    } else if (!hasValidSubStatPrecision(entry.statId, entry.value)) {
      issues.push({
        code: 'INVALID_ROLL_PRECISION',
        message: `Sub stat "${entry.statId}" value (${entry.value}) violates required precision.`,
      });
    }

    if (seen.has(entry.statId)) {
      issues.push({
        code: 'DUPLICATE_SUB_STAT',
        message: `Duplicate sub stat "${entry.statId}" is not allowed on the same instance.`,
      });
    } else {
      seen.add(entry.statId);
    }

    if (mainStatId !== null && entry.statId === mainStatId) {
      issues.push({
        code: 'SUB_STAT_MATCHES_MAIN_STAT',
        message: `Sub stat "${entry.statId}" must not match main stat "${mainStatId}".`,
      });
    }

    if (entry.rolls !== undefined) {
      const rollIssues = validateSubStatRollHistory(entry.statId, entry.value, entry.rolls);
      issues.push(...rollIssues);
    }
  }

  return {
    valid: issues.length === 0,
    issues: Object.freeze(issues),
  };
}

export function validateEquipmentInstance(
  instance: unknown,
  options?: {
    /** Optional registry override for isolated fixture tests. */
    readonly definitions?: Readonly<Record<string, EquipmentDefinition>>;
    /** When true, rejects unknown `definitionId` values against the supplied registry. */
    readonly requireKnownDefinition?: boolean;
    /** Optional record key to ensure index key === instance.instanceId. */
    readonly expectedInstanceId?: string;
  }
): EquipmentValidationResult {
  const issues: EquipmentValidationIssue[] = [];
  if (!instance || typeof instance !== 'object') {
    return {
      valid: false,
      issues: Object.freeze([
        Object.freeze({
          code: 'INVALID_INSTANCE',
          message: 'Equipment instance must be an object.',
        }),
      ]),
    };
  }

  const candidate = instance as Partial<EquipmentInstance>;
  const instanceId =
    typeof candidate.instanceId === 'string' && candidate.instanceId.trim().length > 0
      ? candidate.instanceId
      : null;

  if (!instanceId) {
    issues.push({
      code: 'MISSING_INSTANCE_ID',
      message: 'Equipment instance is missing a valid non-empty instanceId.',
    });
  } else if (
    options?.expectedInstanceId !== undefined &&
    options.expectedInstanceId !== instanceId
  ) {
    issues.push({
      code: 'INSTANCE_ID_MISMATCH',
      instanceId,
      message: `Indexed key "${options.expectedInstanceId}" does not match instanceId "${instanceId}".`,
    });
  }

  const definitionId =
    typeof candidate.definitionId === 'string' && candidate.definitionId.trim().length > 0
      ? candidate.definitionId
      : null;
  if (!definitionId) {
    issues.push({
      code: 'MISSING_DEFINITION_ID',
      instanceId: instanceId ?? undefined,
      message: 'Equipment instance is missing a valid non-empty definitionId.',
    });
  }

  const defs = options?.definitions ?? EQUIPMENT_DEFINITION_REGISTRY;
  const def = definitionId ? defs[definitionId] : undefined;
  if (options?.requireKnownDefinition && definitionId && !def) {
    issues.push({
      code: 'UNKNOWN_DEFINITION',
      instanceId: instanceId ?? undefined,
      message: `Unknown Equipment Definition "${definitionId}".`,
    });
  }

  const validSlot = isValidEquipmentSlot(candidate.slot) ? candidate.slot : null;
  if (!validSlot) {
    issues.push({
      code: 'INVALID_SLOT',
      instanceId: instanceId ?? undefined,
      slot: String(candidate.slot),
      message: `Invalid equipment slot "${String(candidate.slot)}".`,
    });
  } else if (def && def.equipmentSlot !== validSlot) {
    issues.push({
      code: 'SLOT_MISMATCH',
      instanceId: instanceId ?? undefined,
      slot: validSlot,
      message: `Instance slot "${validSlot}" does not match definition slot "${def.equipmentSlot}".`,
    });
  }

  const validRarity = isValidEquipmentRarity(candidate.rarity) ? candidate.rarity : null;
  if (!validRarity) {
    issues.push({
      code: 'INVALID_RARITY',
      instanceId: instanceId ?? undefined,
      message: `Invalid equipment rarity "${String(candidate.rarity)}".`,
    });
  } else if (def) {
    if (def.fixedRarity && def.fixedRarity !== validRarity) {
      issues.push({
        code: 'RARITY_CONSTRAINT_VIOLATION',
        instanceId: instanceId ?? undefined,
        message: `Instance rarity "${validRarity}" violates fixed definition rarity "${def.fixedRarity}".`,
      });
    }
    if (def.allowedRarities && !def.allowedRarities.includes(validRarity)) {
      issues.push({
        code: 'RARITY_CONSTRAINT_VIOLATION',
        instanceId: instanceId ?? undefined,
        message: `Instance rarity "${validRarity}" is not allowed by definition "${def.definitionId}".`,
      });
    }
  }

  const validSet = isValidEquipmentSetId(candidate.setId) ? candidate.setId : null;
  if (!validSet) {
    issues.push({
      code: 'INVALID_SET',
      instanceId: instanceId ?? undefined,
      message: `Invalid equipment set "${String(candidate.setId)}".`,
    });
  } else if (def) {
    if (def.fixedSetId && def.fixedSetId !== validSet) {
      issues.push({
        code: 'SET_CONSTRAINT_VIOLATION',
        instanceId: instanceId ?? undefined,
        message: `Instance set "${validSet}" violates fixed definition set "${def.fixedSetId}".`,
      });
    }
    if (def.allowedSetIds && !def.allowedSetIds.includes(validSet)) {
      issues.push({
        code: 'SET_CONSTRAINT_VIOLATION',
        instanceId: instanceId ?? undefined,
        message: `Instance set "${validSet}" is not allowed by definition "${def.definitionId}".`,
      });
    }
  }

  if (!isValidEquipmentEnhancementLevel(candidate.enhancementLevel)) {
    issues.push({
      code: 'INVALID_ENHANCEMENT_LEVEL',
      instanceId: instanceId ?? undefined,
      message: `Enhancement level must be an integer 0..15 (got ${String(candidate.enhancementLevel)}).`,
    });
  }

  if (!isValidEquipmentEnhancementExp(candidate.enhancementExp)) {
    issues.push({
      code: 'INVALID_ENHANCEMENT_EXP',
      instanceId: instanceId ?? undefined,
      message: `Enhancement EXP must be a finite non-negative number (got ${String(candidate.enhancementExp)}).`,
    });
  } else if (
    validRarity &&
    isValidEquipmentEnhancementLevel(candidate.enhancementLevel)
  ) {
    if (!Number.isSafeInteger(candidate.enhancementExp)) {
      issues.push({
        code: 'ENHANCEMENT_EXP_NOT_SAFE_INTEGER',
        instanceId: instanceId ?? undefined,
        message: `Enhancement EXP must be a non-negative safe integer (got ${String(candidate.enhancementExp)}).`,
      });
    } else if (candidate.enhancementLevel === EQUIPMENT_ENHANCEMENT_MAX_LEVEL) {
      if (candidate.enhancementExp !== 0) {
        issues.push({
          code: 'STORED_EXP_AT_MAX_LEVEL',
          instanceId: instanceId ?? undefined,
          message: `Enhancement EXP must be 0 at max level +${EQUIPMENT_ENHANCEMENT_MAX_LEVEL} (got ${candidate.enhancementExp}).`,
        });
      }
    } else {
      const req = computeRequiredExpForLevel(candidate.enhancementLevel, validRarity);
      if (candidate.enhancementExp >= req) {
        issues.push({
          code: 'STORED_EXP_EXCEEDS_LEVEL_REQUIREMENT',
          instanceId: instanceId ?? undefined,
          message: `Stored enhancement EXP (${candidate.enhancementExp}) must be below next-level requirement (${req}) at +${candidate.enhancementLevel}.`,
        });
      }
    }
  }

  let mainStatId: EquipmentStatId | null = null;
  if (
    !candidate.mainStat ||
    typeof candidate.mainStat !== 'object' ||
    !isValidEquipmentStatId(candidate.mainStat.statId)
  ) {
    issues.push({
      code: 'INVALID_MAIN_STAT',
      instanceId: instanceId ?? undefined,
      message: 'Equipment instance has an invalid or missing mainStat.',
    });
  } else {
    mainStatId = candidate.mainStat.statId;
    if (
      typeof candidate.mainStat.value !== 'number' ||
      !Number.isFinite(candidate.mainStat.value) ||
      candidate.mainStat.value < 0
    ) {
      issues.push({
        code: 'INVALID_MAIN_STAT_VALUE',
        instanceId: instanceId ?? undefined,
        message: `Main stat "${mainStatId}" has an invalid numeric value (${String(candidate.mainStat.value)}).`,
      });
    }
    if (validSlot && validSlot !== 'exclusive' && !isValidMainStatForSlot(validSlot, mainStatId)) {
      issues.push({
        code: 'INELIGIBLE_MAIN_STAT_FOR_SLOT',
        instanceId: instanceId ?? undefined,
        slot: validSlot,
        message: `Main stat "${mainStatId}" is not eligible for slot "${validSlot}".`,
      });
    }
  }

  const subRes = validateEquipmentSubStats(candidate.subStats, mainStatId);
  for (const subIssue of subRes.issues) {
    issues.push({
      ...subIssue,
      instanceId: instanceId ?? undefined,
      slot: validSlot ?? undefined,
    });
  }

  if (typeof candidate.locked !== 'boolean') {
    issues.push({
      code: 'INVALID_LOCKED_FLAG',
      instanceId: instanceId ?? undefined,
      message: 'Equipment locked flag must be a boolean.',
    });
  }

  if (
    typeof candidate.acquiredAt !== 'number' ||
    !Number.isFinite(candidate.acquiredAt) ||
    candidate.acquiredAt < 0
  ) {
    issues.push({
      code: 'INVALID_ACQUIRED_AT',
      instanceId: instanceId ?? undefined,
      message: `Equipment acquiredAt must be a finite non-negative timestamp (got ${String(candidate.acquiredAt)}).`,
    });
  }

  return {
    valid: issues.length === 0,
    issues: Object.freeze(issues),
  };
}

// =============================================================================
// 10. FORM-COMPATIBLE LOADOUT OWNERSHIP & READ-ONLY INTERFACES
// =============================================================================

export interface EquipmentLoadoutOwnerResolution {
  readonly inputRiderId: string;
  readonly collectibleId: string;
  readonly form: RiderFormDefinition | null;
  readonly isIndependentVariant: boolean;
  readonly inheritsFromParent: boolean;
}

/**
 * Resolves the authoritative collectible ID owning the Equipment Loadout.
 *  - BASE_FORM / UNLOCKABLE_FORM (Hybrid Forms): share parent collectible loadout.
 *  - INDEPENDENT_VARIANT: maintains its own `independentRiderId` loadout.
 */
export function resolveEquipmentLoadoutOwner(
  riderId: string,
  formId?: string | null
): EquipmentLoadoutOwnerResolution | null {
  if (!riderId) {
    return null;
  }
  const canonical = RIDER_BY_ID[riderId] ? riderId : resolveCanonicalRiderId(riderId);
  if (!canonical || !RIDER_BY_ID[canonical]) {
    return null;
  }
  const form = formId
    ? RIDER_FORMS.find((entry) => entry.formId === formId && entry.parentRiderId === canonical) ??
      null
    : getRiderBaseForm(canonical) ?? null;

  if (
    form?.formType === 'INDEPENDENT_VARIANT' &&
    form.independentRiderId &&
    RIDER_BY_ID[form.independentRiderId]
  ) {
    return {
      inputRiderId: riderId,
      collectibleId: form.independentRiderId,
      form,
      isIndependentVariant: true,
      inheritsFromParent: false,
    };
  }

  return {
    inputRiderId: riderId,
    collectibleId: canonical,
    form,
    isIndependentVariant: false,
    inheritsFromParent: form?.formType === 'UNLOCKABLE_FORM',
  };
}

export function getEquipmentDefinitionById(
  definitionId: string,
  registry: Readonly<Record<string, EquipmentDefinition>> = EQUIPMENT_DEFINITION_REGISTRY
): EquipmentDefinition | null {
  if (!definitionId) {
    return null;
  }
  return registry[definitionId] ?? null;
}

export function getOwnedEquipmentInstances(
  inventory: Pick<PlayerInventoryState, 'equipmentInstances'> | null | undefined
): Readonly<Record<string, EquipmentInstance>> {
  if (!inventory?.equipmentInstances || typeof inventory.equipmentInstances !== 'object') {
    return Object.freeze({});
  }
  return inventory.equipmentInstances;
}

export function getOwnedEquipmentInstance(
  inventory: Pick<PlayerInventoryState, 'equipmentInstances'> | null | undefined,
  instanceId: string | null | undefined
): EquipmentInstance | null {
  if (!instanceId || !inventory?.equipmentInstances) {
    return null;
  }
  return inventory.equipmentInstances[instanceId] ?? null;
}

/**
 * Safely resolves a Rider / Form's authoritative Equipment Loadout.
 * Missing or undefined loadouts resolve to an empty 5-slot loadout without mutation.
 */
export function getRiderEquipmentLoadout(
  roster: PlayerRosterSaveData,
  riderId: string,
  formId?: string | null
): EquipmentLoadout {
  const empty = createEmptyEquipmentLoadout();
  const owner = resolveEquipmentLoadoutOwner(riderId, formId);
  if (!owner) {
    return empty;
  }
  const record = roster.ownedRiders[owner.collectibleId];
  const raw = record?.equipmentReferences;
  if (!raw || typeof raw !== 'object') {
    return empty;
  }
  return {
    weapon: typeof raw.weapon === 'string' && raw.weapon.length > 0 ? raw.weapon : null,
    armor: typeof raw.armor === 'string' && raw.armor.length > 0 ? raw.armor : null,
    accessory:
      typeof raw.accessory === 'string' && raw.accessory.length > 0 ? raw.accessory : null,
    boots: typeof raw.boots === 'string' && raw.boots.length > 0 ? raw.boots : null,
    exclusive:
      typeof raw.exclusive === 'string' && raw.exclusive.length > 0 ? raw.exclusive : null,
  };
}

export interface EquipmentAssignmentEntry {
  readonly collectibleId: string;
  readonly slot: EquipmentSlot;
}

/**
 * Derives reverse lookup (instanceId -> owner assignments) from authoritative loadouts.
 * Never mutates save data and preserves duplicates as an array so conflicts are visible.
 */
export function resolveEquipmentAssignmentMap(
  roster: PlayerRosterSaveData
): Readonly<Record<string, readonly EquipmentAssignmentEntry[]>> {
  const map: Record<string, EquipmentAssignmentEntry[]> = {};
  for (const [riderId, record] of Object.entries(roster.ownedRiders)) {
    const raw = record?.equipmentReferences;
    if (!raw || typeof raw !== 'object') {
      continue;
    }
    for (const slot of EQUIPMENT_SLOTS) {
      const instanceId = raw[slot];
      if (typeof instanceId !== 'string' || instanceId.length === 0) {
        continue;
      }
      if (!map[instanceId]) {
        map[instanceId] = [];
      }
      map[instanceId].push({ collectibleId: riderId, slot });
    }
  }
  return map;
}

export function getEquipmentAssignedOwner(
  roster: PlayerRosterSaveData,
  instanceId: string
): EquipmentAssignmentEntry | null {
  if (!instanceId) {
    return null;
  }
  const map = resolveEquipmentAssignmentMap(roster);
  const matches = map[instanceId];
  return matches && matches.length > 0 ? matches[0] : null;
}

export interface ResolvedLoadoutInstances {
  readonly collectibleId: string | null;
  readonly loadout: EquipmentLoadout;
  readonly instances: Readonly<Record<EquipmentSlot, EquipmentInstance | null>>;
}

export function resolveEquippedLoadoutInstances(
  roster: PlayerRosterSaveData,
  inventory: Pick<PlayerInventoryState, 'equipmentInstances'> | null | undefined,
  riderId: string,
  formId?: string | null
): ResolvedLoadoutInstances {
  const owner = resolveEquipmentLoadoutOwner(riderId, formId);
  const loadout = getRiderEquipmentLoadout(roster, riderId, formId);
  return {
    collectibleId: owner?.collectibleId ?? null,
    loadout,
    instances: {
      weapon: getOwnedEquipmentInstance(inventory, loadout.weapon),
      armor: getOwnedEquipmentInstance(inventory, loadout.armor),
      accessory: getOwnedEquipmentInstance(inventory, loadout.accessory),
      boots: getOwnedEquipmentInstance(inventory, loadout.boots),
      exclusive: getOwnedEquipmentInstance(inventory, loadout.exclusive),
    },
  };
}

// =============================================================================
// 11. LOADOUT INTEGRITY & SAVE AUDIT (READ-ONLY — NEVER DELETES/REGENERATES)
// =============================================================================

export function validateEquipmentLoadoutIntegrity(
  roster: PlayerRosterSaveData,
  inventory: Pick<PlayerInventoryState, 'equipmentInstances'> | null | undefined
): EquipmentValidationResult {
  const issues: EquipmentValidationIssue[] = [];
  const owned = getOwnedEquipmentInstances(inventory);
  const seenAssignments = new Map<string, { riderId: string; slot: string }>();

  for (const [riderId, record] of Object.entries(roster.ownedRiders)) {
    const raw = record?.equipmentReferences;
    if (!raw || typeof raw !== 'object') {
      continue;
    }

    for (const [slotKey, rawRef] of Object.entries(raw)) {
      if (rawRef === null || rawRef === undefined) {
        continue;
      }

      if (!isValidEquipmentSlot(slotKey)) {
        issues.push({
          code: 'INVALID_LOADOUT_SLOT',
          riderId,
          slot: slotKey,
          instanceId: typeof rawRef === 'string' ? rawRef : undefined,
          message: `Rider "${riderId}" has invalid equipment slot key "${slotKey}".`,
        });
        continue;
      }

      if (typeof rawRef !== 'string' || rawRef.length === 0) {
        issues.push({
          code: 'MISSING_OWNED_INSTANCE',
          riderId,
          slot: slotKey,
          message: `Rider "${riderId}" slot "${slotKey}" has a malformed equipment reference.`,
        });
        continue;
      }

      if (record.ownershipStatus !== 'OWNED') {
        issues.push({
          code: 'UNOWNED_RIDER_LOADOUT',
          riderId,
          slot: slotKey,
          instanceId: rawRef,
          message: `Unowned Rider "${riderId}" cannot have equipment "${rawRef}" assigned in slot "${slotKey}".`,
        });
      }

      const instance = owned[rawRef];
      if (!instance) {
        issues.push({
          code: 'MISSING_OWNED_INSTANCE',
          riderId,
          slot: slotKey,
          instanceId: rawRef,
          message: `Rider "${riderId}" slot "${slotKey}" references missing Equipment Instance "${rawRef}".`,
        });
      } else if (instance.slot !== slotKey) {
        issues.push({
          code: 'SLOT_MISMATCH',
          riderId,
          slot: slotKey,
          instanceId: rawRef,
          message: `Equipment Instance "${rawRef}" (slot "${instance.slot}") cannot be equipped in slot "${slotKey}".`,
        });
      }

      const prior = seenAssignments.get(rawRef);
      if (prior) {
        issues.push({
          code: 'DUPLICATE_INSTANCE_ASSIGNMENT',
          riderId,
          slot: slotKey,
          instanceId: rawRef,
          message: `Equipment Instance "${rawRef}" is assigned to both "${prior.riderId}.${prior.slot}" and "${riderId}.${slotKey}".`,
        });
      } else {
        seenAssignments.set(rawRef, { riderId, slot: slotKey });
      }
    }
  }

  return {
    valid: issues.length === 0,
    issues: Object.freeze(issues),
  };
}

export interface EquipmentLoadoutReconciliationResult {
  readonly roster: PlayerRosterSaveData;
  readonly changed: boolean;
  readonly clearedOrphanCount: number;
  readonly clearedSlotMismatchCount: number;
  readonly clearedDuplicateCount: number;
}

/**
 * Non-destructive loadout reconciliation:
 * Clears only orphaned (missing instance), slot-mismatched, or duplicate
 * cross-Rider `equipmentReferences` pointers. Never deletes owned Equipment
 * Instances and returns the exact input `roster` reference when already clean.
 */
export function reconcileEquipmentLoadoutReferences(
  roster: PlayerRosterSaveData,
  inventory: Pick<PlayerInventoryState, 'equipmentInstances'> | null | undefined
): EquipmentLoadoutReconciliationResult {
  const owned = getOwnedEquipmentInstances(inventory);
  const seenAssignments = new Set<string>();
  let changed = false;
  let clearedOrphanCount = 0;
  let clearedSlotMismatchCount = 0;
  let clearedDuplicateCount = 0;
  let nextOwnedRiders: PlayerRosterSaveData['ownedRiders'] | null = null;

  for (const [riderId, record] of Object.entries(roster.ownedRiders)) {
    const raw = record?.equipmentReferences;
    if (!raw || typeof raw !== 'object') {
      continue;
    }
    let nextRefs: Record<string, string | null> | null = null;
    for (const slot of EQUIPMENT_SLOTS) {
      const refVal = raw[slot];
      if (typeof refVal !== 'string' || refVal.length === 0) {
        continue;
      }
      const instance = owned[refVal];
      if (!instance) {
        if (!nextRefs) nextRefs = { ...raw };
        nextRefs[slot] = null;
        clearedOrphanCount += 1;
        changed = true;
        continue;
      }
      if (instance.slot !== slot) {
        if (!nextRefs) nextRefs = { ...raw };
        nextRefs[slot] = null;
        clearedSlotMismatchCount += 1;
        changed = true;
        continue;
      }
      if (seenAssignments.has(refVal)) {
        if (!nextRefs) nextRefs = { ...raw };
        nextRefs[slot] = null;
        clearedDuplicateCount += 1;
        changed = true;
        continue;
      }
      seenAssignments.add(refVal);
    }
    if (nextRefs) {
      if (!nextOwnedRiders) nextOwnedRiders = { ...roster.ownedRiders };
      nextOwnedRiders[riderId] = {
        ...record,
        equipmentReferences: nextRefs as Readonly<Record<string, string | null>>,
      };
    }
  }

  return {
    roster: changed && nextOwnedRiders ? { ...roster, ownedRiders: nextOwnedRiders } : roster,
    changed,
    clearedOrphanCount,
    clearedSlotMismatchCount,
    clearedDuplicateCount,
  };
}

export function auditEquipmentSaveIntegrity(
  roster: PlayerRosterSaveData,
  inventory: Pick<PlayerInventoryState, 'equipmentInstances'> | null | undefined,
  options?: {
    readonly definitions?: Readonly<Record<string, EquipmentDefinition>>;
    readonly requireKnownDefinition?: boolean;
  }
): EquipmentValidationResult {
  const issues: EquipmentValidationIssue[] = [];
  const owned = getOwnedEquipmentInstances(inventory);

  for (const [key, instance] of Object.entries(owned)) {
    const res = validateEquipmentInstance(instance, {
      definitions: options?.definitions,
      requireKnownDefinition: options?.requireKnownDefinition,
      expectedInstanceId: key,
    });
    issues.push(...res.issues);
  }

  const loadoutRes = validateEquipmentLoadoutIntegrity(roster, inventory);
  issues.push(...loadoutRes.issues);

  return {
    valid: issues.length === 0,
    issues: Object.freeze(issues),
  };
}

/**
 * Non-destructive, idempotent Equipment Instance collection normalizer for save migration.
 * Preserves existing standard instances verbatim (never regenerates stats, never deletes valid items,
 * never grants starter equipment). Excludes retired `exclusive` slot items from active pool
 * (use `extractRetiredExclusiveEquipmentRecords` to archive them safely without loss).
 */
export function extractRetiredExclusiveEquipmentRecords(
  raw: unknown,
  options?: {
    readonly existingArchive?: readonly RetiredExclusiveEquipmentRecord[];
    readonly ownerByInstanceId?: Readonly<Record<string, string>>;
    readonly now?: number;
  }
): RetiredExclusiveEquipmentRecord[] {
  const byId = new Map<string, RetiredExclusiveEquipmentRecord>();
  if (Array.isArray(options?.existingArchive)) {
    for (const rec of options.existingArchive) {
      if (rec && typeof rec === 'object' && typeof rec.instanceId === 'string' && rec.instanceId.length > 0) {
        byId.set(rec.instanceId, rec);
      }
    }
  }
  const now = typeof options?.now === 'number' && Number.isFinite(options.now) ? options.now : Date.now();
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [key, entry] of Object.entries(raw as Record<string, unknown>)) {
      if (!key || !entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
      const inst = entry as Partial<EquipmentInstance>;
      if (inst.slot !== EXCLUSIVE_EQUIPMENT_SLOT) continue;
      const instanceId =
        typeof inst.instanceId === 'string' && inst.instanceId.length > 0 ? inst.instanceId : key;
      if (byId.has(instanceId)) continue;
      byId.set(instanceId, {
        instanceId,
        definitionId: typeof inst.definitionId === 'string' ? inst.definitionId : 'legacy_exclusive',
        setId: typeof inst.setId === 'string' ? inst.setId : 'assault',
        rarity: (inst.rarity ?? 'SR') as EquipmentRarity,
        enhancementLevel:
          typeof inst.enhancementLevel === 'number' && Number.isFinite(inst.enhancementLevel)
            ? Math.max(0, Math.floor(inst.enhancementLevel))
            : 0,
        locked: Boolean(inst.locked),
        acquiredAt:
          typeof inst.acquiredAt === 'number' && Number.isFinite(inst.acquiredAt)
            ? inst.acquiredAt
            : 0,
        previousOwnerRiderId: options?.ownerByInstanceId?.[instanceId] ?? null,
        retiredAt: now,
        policy: RETIRED_EXCLUSIVE_EQUIPMENT_POLICY,
      });
    }
  }
  return Array.from(byId.values());
}

export function normalizeEquipmentInstancesForMigration(
  raw: unknown
): Record<string, EquipmentInstance> {
  const result: Record<string, EquipmentInstance> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return result;
  }
  for (const [key, entry] of Object.entries(raw as Record<string, unknown>)) {
    if (!key || !entry || typeof entry !== 'object' || Array.isArray(entry)) {
      continue;
    }
    const inst = entry as EquipmentInstance;
    if (typeof inst.instanceId !== 'string' || inst.instanceId.length === 0) {
      continue;
    }
    // Batch 04-R1: Retired exclusive equipment never enters active equipment pool.
    if (inst.slot === EXCLUSIVE_EQUIPMENT_SLOT) {
      continue;
    }
    result[key] = {
      ...inst,
      enhancementExp: inst.enhancementExp === undefined ? 0 : inst.enhancementExp,
      ...(inst.eligibleInvestedExp !== undefined
        ? { eligibleInvestedExp: inst.eligibleInvestedExp }
        : {}),
      mainStat:
        inst.mainStat && typeof inst.mainStat === 'object'
          ? { statId: inst.mainStat.statId, value: inst.mainStat.value }
          : inst.mainStat,
      subStats: Array.isArray(inst.subStats)
        ? inst.subStats.map((s) => {
            if (!s || typeof s !== 'object') {
              return s;
            }
            const nextSub: EquipmentSubStatEntry = { statId: s.statId, value: s.value };
            if (Array.isArray(s.rolls)) {
              nextSub.rolls = s.rolls.map((roll) =>
                roll && typeof roll === 'object'
                  ? {
                      source: roll.source,
                      enhancementLevel: roll.enhancementLevel,
                      qualityId: roll.qualityId,
                      value: roll.value,
                    }
                  : roll
              );
            }
            return nextSub;
          })
        : inst.subStats,
    };
  }
  return result;
}

// =============================================================================
// 12. PHASE 03.5.5-B1 — MAIN STAT RARITY MULTIPLIERS & SSR+0 BASELINES
// =============================================================================

export const EQUIPMENT_MAIN_STAT_RULES_VERSION = '1.0.0' as const;

/**
 * Centralized Equipment Rarity Multipliers (SSR baseline = 1.00).
 * Applies strictly to Equipment Main Stat numerical values in Phase 03.5.5-B1.
 * Does NOT apply to Sub Stats or Rider Rarity bonuses.
 */
export const EQUIPMENT_RARITY_MAIN_STAT_MULTIPLIER: Readonly<Record<EquipmentRarity, number>> =
  Object.freeze({
    R: 0.55,
    SR: 0.75,
    SSR: 1.0,
    UR: 1.2,
    SECRET: 1.35,
  });

/**
 * Centralized SSR +0 baseline values for all 12 eligible standard Equipment Main Stats.
 * Note: `hp_flat` (Flat HP) is intentionally excluded — Sub Stat pool only.
 * Internal units follow Phase 03.5.5-A (`FLAT` integers, `PERCENT_POINTS` for % and pp,
 * e.g. `30` = `30%` / `30 pp`, never `0.30`).
 */
export const EQUIPMENT_MAIN_STAT_SSR_BASE_VALUES: Readonly<
  Partial<Record<EquipmentStatId, number>>
> = Object.freeze({
  atk_flat: 60,
  def_flat: 40,
  hp_percent: 6,
  atk_percent: 6,
  def_percent: 6,
  spd_flat: 5,
  crit_rate: 5,
  crit_dmg: 10,
  effect_hit_rate: 8,
  effect_resistance: 8,
  block_rate: 4,
  healing_bonus: 5,
});

/**
 * Deterministic linear growth factor for a valid Enhancement Level (0..15):
 *   GrowthMultiplier = 1 + (4 * L / 15)
 * Produces: +0 -> 1.0, +3 -> 1.8, +6 -> 2.6, +9 -> 3.4, +12 -> 4.2, +15 -> 5.0
 */
export function getEquipmentMainStatGrowthMultiplier(enhancementLevel: number): number {
  return (15 + 4 * enhancementLevel) / 15;
}

const ROUND_HALF_UP_EPSILON = 1e-10;

/**
 * Applies single-pass Round Half Up precision for non-negative Equipment Main Stat values:
 *  - FLAT (including SPD): nearest integer
 *  - RELATIVE_PERCENT / PERCENT_POINTS: two decimal places in % / pp units
 */
export function roundEquipmentMainStatValue(
  rawValue: number,
  modifierKind: EquipmentModifierKind
): number {
  if (modifierKind === 'FLAT') {
    return Math.floor(rawValue + 0.5 + ROUND_HALF_UP_EPSILON);
  }
  return Math.floor(rawValue * 100 + 0.5 + ROUND_HALF_UP_EPSILON) / 100;
}

function roundStatDifference(
  projected: number,
  current: number,
  modifierKind: EquipmentModifierKind
): number {
  const diff = projected - current;
  if (modifierKind === 'FLAT') {
    return Math.round(diff);
  }
  return Math.round(diff * 100) / 100;
}

// =============================================================================
// 13. MAIN STAT TYPE SELECTION UTILITY (INJECTABLE RNG, DECOUPLED FROM COMBAT)
// =============================================================================

export interface EquipmentRandomSource {
  next(): number;
}

export type EquipmentRngInput = EquipmentRandomSource | (() => number);

/**
 * Standalone deterministic Mulberry32 PRNG strictly for Equipment tests/tooling.
 * Never shares state with the active combat RNG stream.
 */
export function createEquipmentSeededRng(seed: number): EquipmentRandomSource {
  let state = (Math.floor(Number.isFinite(seed) ? seed : 1) >>> 0) || 1;
  return {
    next: () => {
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
  };
}

export type MainStatSelectionResult =
  | {
      readonly ok: true;
      readonly slot: StandardEquipmentSlot;
      readonly statId: EquipmentStatId;
      readonly selectionMode: 'FIXED' | 'UNIFORM_POOL';
      readonly poolSize: number;
      readonly usedRng: boolean;
    }
  | {
      readonly ok: false;
      readonly code: 'INVALID_SLOT' | 'EXCLUSIVE_SLOT_RESERVED' | 'INVALID_RNG_VALUE';
      readonly message: string;
    };

function drawUnitRandom(rng?: EquipmentRngInput): number {
  if (typeof rng === 'function') {
    return rng();
  }
  if (rng && typeof rng.next === 'function') {
    return rng.next();
  }
  return Math.random();
}

/**
 * Selects an eligible standard Equipment Main Stat type:
 *  - Weapon -> always `atk_flat` (100%, never invokes RNG)
 *  - Armor -> always `def_flat` (100%, never invokes RNG)
 *  - Accessory -> uniform 1/9 across its 9 approved types
 *  - Boots -> uniform 1/5 across its 5 approved types
 *  - Exclusive / invalid -> structured failure
 */
export function selectMainStatType(
  slot: EquipmentSlot | string,
  rng?: EquipmentRngInput
): MainStatSelectionResult {
  if (!isValidEquipmentSlot(slot)) {
    return {
      ok: false,
      code: 'INVALID_SLOT',
      message: `Unknown Equipment Slot "${String(slot)}".`,
    };
  }
  if (slot === EXCLUSIVE_EQUIPMENT_SLOT) {
    return {
      ok: false,
      code: 'EXCLUSIVE_SLOT_RESERVED',
      message: 'Exclusive Equipment slot is outside the standard Main Stat System (Phase 03.5.5-I).',
    };
  }

  const pool = EQUIPMENT_MAIN_STAT_POOLS[EQUIPMENT_MAIN_STAT_POOL_BY_SLOT[slot]];
  if (pool.length === 1) {
    return {
      ok: true,
      slot,
      statId: pool[0],
      selectionMode: 'FIXED',
      poolSize: 1,
      usedRng: false,
    };
  }

  const u = drawUnitRandom(rng);
  if (typeof u !== 'number' || !Number.isFinite(u) || u < 0 || u >= 1) {
    return {
      ok: false,
      code: 'INVALID_RNG_VALUE',
      message: `RNG source returned an out-of-range value (${String(u)}); expected finite number in [0, 1).`,
    };
  }

  const index = Math.floor(u * pool.length);
  return {
    ok: true,
    slot,
    statId: pool[index],
    selectionMode: 'UNIFORM_POOL',
    poolSize: pool.length,
    usedRng: true,
  };
}

// =============================================================================
// 14. CENTRALIZED MAIN STAT RESOLVER (DETERMINISTIC, PURE, SIDE-EFFECT-FREE)
// =============================================================================

export type MainStatResolutionErrorCode =
  | 'INVALID_SLOT'
  | 'EXCLUSIVE_SLOT_RESERVED'
  | 'INVALID_STAT_ID'
  | 'INELIGIBLE_MAIN_STAT_FOR_SLOT'
  | 'MISSING_BASE_VALUE'
  | 'INVALID_RARITY'
  | 'INVALID_ENHANCEMENT_LEVEL';

export interface ResolvedEquipmentMainStat {
  readonly ok: true;
  readonly slot: StandardEquipmentSlot;
  readonly statId: EquipmentStatId;
  readonly value: number;
  readonly modifierType: EquipmentModifierKind;
  readonly unit: 'FLAT' | 'PERCENT_POINTS';
  readonly enhancementLevel: number;
  readonly rarity: EquipmentRarity;
  readonly baseSsrValue: number;
  readonly rarityMultiplier: number;
  readonly growthMultiplier: number;
}

export interface FailedEquipmentMainStatResolution {
  readonly ok: false;
  readonly code: MainStatResolutionErrorCode;
  readonly message: string;
}

export type EquipmentMainStatResolution =
  | ResolvedEquipmentMainStat
  | FailedEquipmentMainStatResolution;

/**
 * Pure centralized Equipment Main Stat Resolver:
 *   M = round(B * R * (1 + 4L / 15))
 *
 * Strictly validates slot, Main Stat eligibility, rarity, and enhancement level (0..15).
 * Never substitutes defaults on invalid inputs, never invokes RNG, never mutates state.
 */
export function resolveEquipmentMainStat(
  slot: EquipmentSlot | string,
  statId: EquipmentStatId | string,
  rarity: EquipmentRarity | string,
  enhancementLevel: number
): EquipmentMainStatResolution {
  if (!isValidEquipmentSlot(slot)) {
    return {
      ok: false,
      code: 'INVALID_SLOT',
      message: `Unknown Equipment Slot "${String(slot)}".`,
    };
  }
  if (slot === EXCLUSIVE_EQUIPMENT_SLOT) {
    return {
      ok: false,
      code: 'EXCLUSIVE_SLOT_RESERVED',
      message: 'Exclusive Equipment slot is reserved outside standard Main Stat resolution.',
    };
  }
  if (!isValidEquipmentStatId(statId)) {
    return {
      ok: false,
      code: 'INVALID_STAT_ID',
      message: `Unknown Equipment Stat ID "${String(statId)}".`,
    };
  }
  if (!isValidMainStatForSlot(slot, statId)) {
    return {
      ok: false,
      code: 'INELIGIBLE_MAIN_STAT_FOR_SLOT',
      message: `Stat "${statId}" is not an eligible Main Stat for slot "${slot}".`,
    };
  }
  if (!isValidEquipmentRarity(rarity)) {
    return {
      ok: false,
      code: 'INVALID_RARITY',
      message: `Unknown Equipment Rarity "${String(rarity)}".`,
    };
  }
  if (!isValidEquipmentEnhancementLevel(enhancementLevel)) {
    return {
      ok: false,
      code: 'INVALID_ENHANCEMENT_LEVEL',
      message: `Enhancement Level must be an integer 0..15 (got ${String(enhancementLevel)}).`,
    };
  }

  const baseSsrValue = EQUIPMENT_MAIN_STAT_SSR_BASE_VALUES[statId];
  if (typeof baseSsrValue !== 'number' || !Number.isFinite(baseSsrValue)) {
    return {
      ok: false,
      code: 'MISSING_BASE_VALUE',
      message: `No SSR baseline Main Stat value defined for "${statId}".`,
    };
  }

  const statDef = EQUIPMENT_STAT_REGISTRY[statId];
  const rarityMultiplier = EQUIPMENT_RARITY_MAIN_STAT_MULTIPLIER[rarity];
  const numerator = baseSsrValue * rarityMultiplier * (15 + 4 * enhancementLevel);
  const rawValue = numerator / 15;
  const value = roundEquipmentMainStatValue(rawValue, statDef.modifierKind);
  const growthMultiplier = getEquipmentMainStatGrowthMultiplier(enhancementLevel);

  return {
    ok: true,
    slot,
    statId,
    value,
    modifierType: statDef.modifierKind,
    unit: statDef.internalUnit,
    enhancementLevel,
    rarity,
    baseSsrValue,
    rarityMultiplier,
    growthMultiplier,
  };
}

// =============================================================================
// 15. READ-ONLY MAIN STAT PREVIEW & LEGACY CONSISTENCY AUDIT
// =============================================================================

export type EquipmentMainStatPreviewResult =
  | {
      readonly ok: true;
      readonly slot: StandardEquipmentSlot;
      readonly statId: EquipmentStatId;
      readonly modifierType: EquipmentModifierKind;
      readonly unit: 'FLAT' | 'PERCENT_POINTS';
      readonly rarity: EquipmentRarity;
      readonly currentEnhancementLevel: number;
      readonly targetEnhancementLevel: number;
      readonly currentValue: number;
      readonly projectedValue: number;
      readonly valueDifference: number;
    }
  | {
      readonly ok: false;
      readonly code:
        | MainStatResolutionErrorCode
        | 'INVALID_INSTANCE'
        | 'TARGET_BELOW_CURRENT_LEVEL';
      readonly message: string;
    };

/**
 * Pure read-only Enhancement Main Stat Preview for future UI.
 * Reuses `resolveEquipmentMainStat` for both current and projected values.
 * Never mutates the instance, never consumes resources, never invokes RNG.
 */
export function previewEquipmentMainStat(
  instance: EquipmentInstance | null | undefined,
  targetEnhancementLevel: number
): EquipmentMainStatPreviewResult {
  if (!instance || typeof instance !== 'object' || !instance.mainStat) {
    return {
      ok: false,
      code: 'INVALID_INSTANCE',
      message: 'Equipment instance or mainStat is missing or invalid.',
    };
  }

  if (!isValidEquipmentEnhancementLevel(targetEnhancementLevel)) {
    return {
      ok: false,
      code: 'INVALID_ENHANCEMENT_LEVEL',
      message: `Target Enhancement Level must be an integer 0..15 (got ${String(targetEnhancementLevel)}).`,
    };
  }

  const current = resolveEquipmentMainStat(
    instance.slot,
    instance.mainStat.statId,
    instance.rarity,
    instance.enhancementLevel
  );
  if (!current.ok) {
    return current;
  }

  if (targetEnhancementLevel < instance.enhancementLevel) {
    return {
      ok: false,
      code: 'TARGET_BELOW_CURRENT_LEVEL',
      message: `Target Enhancement Level (+${targetEnhancementLevel}) cannot be below current level (+${instance.enhancementLevel}).`,
    };
  }

  const projected = resolveEquipmentMainStat(
    instance.slot,
    instance.mainStat.statId,
    instance.rarity,
    targetEnhancementLevel
  );
  if (!projected.ok) {
    return projected;
  }

  return {
    ok: true,
    slot: current.slot,
    statId: current.statId,
    modifierType: current.modifierType,
    unit: current.unit,
    rarity: current.rarity,
    currentEnhancementLevel: current.enhancementLevel,
    targetEnhancementLevel: projected.enhancementLevel,
    currentValue: current.value,
    projectedValue: projected.value,
    valueDifference: roundStatDifference(
      projected.value,
      current.value,
      current.modifierType
    ),
  };
}

export interface EquipmentMainStatConsistencyReport {
  readonly consistent: boolean;
  readonly instanceId: string;
  readonly storedValue: unknown;
  readonly resolvedValue: number | null;
  readonly errorCode?: MainStatResolutionErrorCode;
  readonly message?: string;
}

/**
 * Read-only consistency check comparing a stored `instance.mainStat.value` against the
 * authoritative resolved value. Never mutates or rewrites player-owned equipment.
 */
export function auditEquipmentMainStatConsistency(
  instance: EquipmentInstance
): EquipmentMainStatConsistencyReport {
  const resolved = resolveEquipmentMainStat(
    instance.slot,
    instance.mainStat.statId,
    instance.rarity,
    instance.enhancementLevel
  );
  if (!resolved.ok) {
    return {
      consistent: false,
      instanceId: instance.instanceId,
      storedValue: instance.mainStat.value,
      resolvedValue: null,
      errorCode: resolved.code,
      message: resolved.message,
    };
  }
  const matches =
    typeof instance.mainStat.value === 'number' &&
    Number.isFinite(instance.mainStat.value) &&
    Math.abs(instance.mainStat.value - resolved.value) < 1e-9;

  return {
    consistent: matches,
    instanceId: instance.instanceId,
    storedValue: instance.mainStat.value,
    resolvedValue: resolved.value,
    message: matches
      ? undefined
      : `Stored mainStat.value (${String(instance.mainStat.value)}) differs from authoritative resolved value (${resolved.value}).`,
  };
}

/**
 * Future Character Stat Integration Contract (INACTIVE in Phase 03.5.5-B1):
 *   P = round(G * (1 + RarityBonus + StarBonus))
 *   FinalStat = round(P * (1 + EquipmentPercentageBonus) + EquipmentFlatBonus)
 * Relative equipment percentage modifiers sum additively before flat modifiers apply.
 * Actual Character Stat application is deferred to later Equipment phases.
 */
export const EQUIPMENT_FUTURE_STAT_INTEGRATION_CONTRACT = Object.freeze({
  active: false,
  formulaReference: 'FinalStat = round(P * (1 + EquipmentPercentageBonus) + EquipmentFlatBonus)',
});

// =============================================================================
// 16. PHASE 03.5.5-B2 — RANDOM SUB STAT GENERATION (REVISED BALANCED V1.1)
// =============================================================================

export const EQUIPMENT_SUB_STAT_RULES_VERSION = '1.1.0' as const;

/**
 * Centralized SSR Standard Roll baseline values per individual roll (V1.1).
 * Intentionally separate from Main Stat baselines.
 * Internal units follow Phase 03.5.5-A (`FLAT` for integers/SPD, `PERCENT_POINTS` for % and pp).
 */
export const EQUIPMENT_SUB_STAT_SSR_BASE_VALUES: Readonly<Record<EquipmentStatId, number>> =
  Object.freeze({
    hp_flat: 150,
    atk_flat: 25,
    def_flat: 18,
    hp_percent: 3,
    atk_percent: 3,
    def_percent: 2.5,
    spd_flat: 1.25,
    crit_rate: 2,
    crit_dmg: 4,
    effect_hit_rate: 4,
    effect_resistance: 4,
    block_rate: 2,
    healing_bonus: 2.5,
  });

/**
 * Separate Sub Stat Rarity Multipliers (V1.1).
 * Intentionally narrower than Main Stat multipliers to prevent excessive rarity creep.
 */
export const EQUIPMENT_RARITY_SUB_STAT_MULTIPLIER: Readonly<Record<EquipmentRarity, number>> =
  Object.freeze({
    R: 0.7,
    SR: 0.85,
    SSR: 1.0,
    UR: 1.1,
    SECRET: 1.2,
  });

export interface SubStatRollQualityDefinition {
  readonly qualityId: SubStatRollQuality;
  readonly localizedName: EquipmentLocalizedText;
  readonly multiplier: number;
  readonly probability: number;
  readonly intervalStartInclusive: number;
  readonly intervalEndExclusive: number;
}

export const SUB_STAT_ROLL_QUALITY_ORDER: readonly SubStatRollQuality[] = Object.freeze([
  'minimum',
  'low',
  'standard',
  'high',
  'perfect',
]);

const SUB_STAT_ROLL_QUALITY_SET: ReadonlySet<string> = new Set(SUB_STAT_ROLL_QUALITY_ORDER);

/**
 * Five-tier Roll Quality System (expected unrounded multiplier = 1.00):
 *  - [0.00, 0.10): minimum  (0.90, 10%)
 *  - [0.10, 0.30): low      (0.95, 20%)
 *  - [0.30, 0.70): standard (1.00, 40%)
 *  - [0.70, 0.90): high     (1.05, 20%)
 *  - [0.90, 1.00): perfect  (1.10, 10%)
 */
export const EQUIPMENT_SUB_STAT_ROLL_QUALITIES: Readonly<
  Record<SubStatRollQuality, SubStatRollQualityDefinition>
> = Object.freeze({
  minimum: Object.freeze({
    qualityId: 'minimum',
    localizedName: Object.freeze({ en: 'Minimum', th: 'ต่ำสุด' }),
    multiplier: 0.9,
    probability: 0.1,
    intervalStartInclusive: 0.0,
    intervalEndExclusive: 0.1,
  }),
  low: Object.freeze({
    qualityId: 'low',
    localizedName: Object.freeze({ en: 'Low', th: 'ต่ำ' }),
    multiplier: 0.95,
    probability: 0.2,
    intervalStartInclusive: 0.1,
    intervalEndExclusive: 0.3,
  }),
  standard: Object.freeze({
    qualityId: 'standard',
    localizedName: Object.freeze({ en: 'Standard', th: 'มาตรฐาน' }),
    multiplier: 1.0,
    probability: 0.4,
    intervalStartInclusive: 0.3,
    intervalEndExclusive: 0.7,
  }),
  high: Object.freeze({
    qualityId: 'high',
    localizedName: Object.freeze({ en: 'High', th: 'สูง' }),
    multiplier: 1.05,
    probability: 0.2,
    intervalStartInclusive: 0.7,
    intervalEndExclusive: 0.9,
  }),
  perfect: Object.freeze({
    qualityId: 'perfect',
    localizedName: Object.freeze({ en: 'Perfect', th: 'สมบูรณ์แบบ' }),
    multiplier: 1.1,
    probability: 0.1,
    intervalStartInclusive: 0.9,
    intervalEndExclusive: 1.0,
  }),
});

/**
 * Enhancement Milestone Contract metadata (ACTIVE in Phase 03.5.5-C3).
 */
export const EQUIPMENT_SUB_STAT_MILESTONE_CONTRACT = Object.freeze({
  active: true,
  milestones: EQUIPMENT_ENHANCEMENT_MILESTONES,
  maxTotalRollsByRarity: Object.freeze({
    R: 6,
    SR: 7,
    SSR: 8,
    UR: 9,
    SECRET: 9,
  } as Readonly<Record<EquipmentRarity, number>>),
  maxRollsOnSingleSubStatByRarity: Object.freeze({
    R: 3,
    SR: 4,
    SSR: 5,
    UR: 6,
    SECRET: 6,
  } as Readonly<Record<EquipmentRarity, number>>),
});

export function isValidSubStatRollQuality(value: unknown): value is SubStatRollQuality {
  return typeof value === 'string' && SUB_STAT_ROLL_QUALITY_SET.has(value);
}

/**
 * Sub Stat precision rule:
 *  - `hp_flat`, `atk_flat`, `def_flat`: integer (0 decimal places)
 *  - `spd_flat`, relative %, and percentage-point stats: 2 decimal places
 */
export function getSubStatDecimalPrecision(statId: EquipmentStatId): 0 | 2 {
  if (statId === 'hp_flat' || statId === 'atk_flat' || statId === 'def_flat') {
    return 0;
  }
  return 2;
}

export function hasValidSubStatPrecision(statId: EquipmentStatId, value: number): boolean {
  if (!Number.isFinite(value) || value < 0) {
    return false;
  }
  const decimals = getSubStatDecimalPrecision(statId);
  if (decimals === 0) {
    return Number.isInteger(value);
  }
  return Math.abs(Math.round(value * 100) - value * 100) < 1e-6;
}

/**
 * Exact scaled-integer Round Half Up Sub Stat roll calculation:
 *   V = B * R * Q
 * Eliminates floating-point drift on decimal boundary cases (e.g. 22.5 -> 23, 1.125 -> 1.13).
 */
export function calculateSubStatRollValue(
  statId: EquipmentStatId,
  rarity: EquipmentRarity,
  qualityId: SubStatRollQuality
): number {
  const bScaled = Math.round(EQUIPMENT_SUB_STAT_SSR_BASE_VALUES[statId] * 100);
  const rScaled = Math.round(EQUIPMENT_RARITY_SUB_STAT_MULTIPLIER[rarity] * 100);
  const qScaled = Math.round(EQUIPMENT_SUB_STAT_ROLL_QUALITIES[qualityId].multiplier * 100);
  const prod = bScaled * rScaled * qScaled; // exact value * 10^6

  if (getSubStatDecimalPrecision(statId) === 0) {
    return Math.floor((prod + 500_000) / 1_000_000);
  }
  return Math.floor((prod + 5_000) / 10_000) / 100;
}

/**
 * Exact scaled-integer additive aggregation for persisted Sub Stat roll values.
 * Never multiplies, compounds, or scales historical roll values.
 */
export function sumSubStatRollValues(
  statId: EquipmentStatId,
  rolls: readonly Pick<EquipmentSubStatRoll, 'value'>[]
): number {
  if (getSubStatDecimalPrecision(statId) === 0) {
    let total = 0;
    for (const roll of rolls) {
      total += Math.round(roll.value);
    }
    return total;
  }
  let totalScaled = 0;
  for (const roll of rolls) {
    totalScaled += Math.round(roll.value * 100);
  }
  return totalScaled / 100;
}

export type SubStatQualitySelectionResult =
  | {
      readonly ok: true;
      readonly qualityId: SubStatRollQuality;
      readonly multiplier: number;
    }
  | {
      readonly ok: false;
      readonly code: 'INVALID_RNG_VALUE';
      readonly message: string;
    };

export function selectSubStatRollQuality(rng?: EquipmentRngInput): SubStatQualitySelectionResult {
  const u = drawUnitRandom(rng);
  if (typeof u !== 'number' || !Number.isFinite(u) || u < 0 || u >= 1) {
    return {
      ok: false,
      code: 'INVALID_RNG_VALUE',
      message: `RNG source returned an out-of-range value (${String(u)}); expected finite number in [0, 1).`,
    };
  }
  for (const qualityId of SUB_STAT_ROLL_QUALITY_ORDER) {
    const def = EQUIPMENT_SUB_STAT_ROLL_QUALITIES[qualityId];
    if (u >= def.intervalStartInclusive && u < def.intervalEndExclusive) {
      return {
        ok: true,
        qualityId,
        multiplier: def.multiplier,
      };
    }
  }
  // Unreachable for finite u in [0, 1), kept for strict exhaustiveness without substitution
  return {
    ok: false,
    code: 'INVALID_RNG_VALUE',
    message: `RNG value (${String(u)}) did not match any Roll Quality interval.`,
  };
}

export type SubStatTypeSelectionResult =
  | {
      readonly ok: true;
      readonly statId: EquipmentStatId;
      readonly remainingCandidateCount: number;
    }
  | {
      readonly ok: false;
      readonly code:
        | 'INVALID_MAIN_STAT'
        | 'INVALID_EXISTING_SUB_STAT'
        | 'NO_ELIGIBLE_CANDIDATES'
        | 'INVALID_RNG_VALUE';
      readonly message: string;
    };

/**
 * Bounded uniform Sub Stat Type selector without replacement.
 * Excludes the exact Main Stat ID and all existing Sub Stat IDs.
 * Never uses unbounded rejection loops.
 */
export function selectNewSubStatType(
  mainStatId: EquipmentStatId | string,
  existingSubStatIds: readonly (EquipmentStatId | string)[],
  rng?: EquipmentRngInput
): SubStatTypeSelectionResult {
  if (!isValidEquipmentStatId(mainStatId)) {
    return {
      ok: false,
      code: 'INVALID_MAIN_STAT',
      message: `Invalid Main Stat ID "${String(mainStatId)}".`,
    };
  }

  const excluded = new Set<string>([mainStatId]);
  for (const existing of existingSubStatIds) {
    if (!isValidEquipmentStatId(existing)) {
      return {
        ok: false,
        code: 'INVALID_EXISTING_SUB_STAT',
        message: `Invalid existing Sub Stat ID "${String(existing)}".`,
      };
    }
    excluded.add(existing);
  }

  const candidates = EQUIPMENT_SUB_STAT_POOL.filter((id) => !excluded.has(id));
  if (candidates.length === 0) {
    return {
      ok: false,
      code: 'NO_ELIGIBLE_CANDIDATES',
      message: 'No eligible Sub Stat candidates remain.',
    };
  }

  const u = drawUnitRandom(rng);
  if (typeof u !== 'number' || !Number.isFinite(u) || u < 0 || u >= 1) {
    return {
      ok: false,
      code: 'INVALID_RNG_VALUE',
      message: `RNG source returned an out-of-range value (${String(u)}); expected finite number in [0, 1).`,
    };
  }

  const index = Math.floor(u * candidates.length);
  return {
    ok: true,
    statId: candidates[index],
    remainingCandidateCount: candidates.length,
  };
}

export type SubStatRollGenerationResult =
  | {
      readonly ok: true;
      readonly statId: EquipmentStatId;
      readonly qualityId: SubStatRollQuality;
      readonly value: number;
      readonly modifierType: EquipmentModifierKind;
      readonly unit: 'FLAT' | 'PERCENT_POINTS';
    }
  | {
      readonly ok: false;
      readonly code: 'INVALID_STAT_ID' | 'INVALID_RARITY' | 'INVALID_RNG_VALUE';
      readonly message: string;
    };

/**
 * Generates one individual Sub Stat roll without mutating inventory, instances, or saves.
 */
export function generateSubStatRoll(
  statId: EquipmentStatId | string,
  rarity: EquipmentRarity | string,
  rng?: EquipmentRngInput
): SubStatRollGenerationResult {
  if (!isValidEquipmentStatId(statId)) {
    return {
      ok: false,
      code: 'INVALID_STAT_ID',
      message: `Unknown Equipment Stat ID "${String(statId)}".`,
    };
  }
  if (!isValidEquipmentRarity(rarity)) {
    return {
      ok: false,
      code: 'INVALID_RARITY',
      message: `Unknown Equipment Rarity "${String(rarity)}".`,
    };
  }

  const quality = selectSubStatRollQuality(rng);
  if (!quality.ok) {
    return quality;
  }

  const statDef = EQUIPMENT_STAT_REGISTRY[statId];
  const value = calculateSubStatRollValue(statId, rarity, quality.qualityId);

  return {
    ok: true,
    statId,
    qualityId: quality.qualityId,
    value,
    modifierType: statDef.modifierKind,
    unit: statDef.internalUnit,
  };
}

export type InitialSubStatsGenerationResult =
  | {
      readonly ok: true;
      readonly slot: StandardEquipmentSlot;
      readonly rarity: EquipmentRarity;
      readonly mainStatId: EquipmentStatId;
      readonly initialCount: number;
      readonly subStats: EquipmentSubStatEntry[];
    }
  | {
      readonly ok: false;
      readonly code:
        | 'INVALID_SLOT'
        | 'EXCLUSIVE_SLOT_RESERVED'
        | 'INVALID_RARITY'
        | 'INVALID_MAIN_STAT'
        | 'INELIGIBLE_MAIN_STAT_FOR_SLOT'
        | 'NO_ELIGIBLE_CANDIDATES'
        | 'INVALID_RNG_VALUE'
        | 'VALIDATION_FAILED';
      readonly message: string;
    };

/**
 * Generates initial +0 Sub Stats with compact persistent Roll History.
 * Preserves generated order, guarantees uniqueness and Main Stat exclusion,
 * and never mutates inventory or save data.
 */
export function generateInitialSubStats(
  slot: EquipmentSlot | string,
  rarity: EquipmentRarity | string,
  mainStatId: EquipmentStatId | string,
  rng?: EquipmentRngInput
): InitialSubStatsGenerationResult {
  if (!isValidEquipmentSlot(slot)) {
    return {
      ok: false,
      code: 'INVALID_SLOT',
      message: `Unknown Equipment Slot "${String(slot)}".`,
    };
  }
  if (slot === EXCLUSIVE_EQUIPMENT_SLOT) {
    return {
      ok: false,
      code: 'EXCLUSIVE_SLOT_RESERVED',
      message: 'Exclusive Equipment slot is reserved outside standard Sub Stat generation.',
    };
  }
  if (!isValidEquipmentRarity(rarity)) {
    return {
      ok: false,
      code: 'INVALID_RARITY',
      message: `Unknown Equipment Rarity "${String(rarity)}".`,
    };
  }
  if (!isValidEquipmentStatId(mainStatId)) {
    return {
      ok: false,
      code: 'INVALID_MAIN_STAT',
      message: `Unknown Equipment Main Stat ID "${String(mainStatId)}".`,
    };
  }
  if (!isValidMainStatForSlot(slot, mainStatId)) {
    return {
      ok: false,
      code: 'INELIGIBLE_MAIN_STAT_FOR_SLOT',
      message: `Stat "${mainStatId}" is not an eligible Main Stat for slot "${slot}".`,
    };
  }

  const initialCount = EQUIPMENT_RARITY_REGISTRY[rarity].initialSubStatCount;
  const subStats: EquipmentSubStatEntry[] = [];
  const chosenIds: EquipmentStatId[] = [];

  for (let i = 0; i < initialCount; i += 1) {
    const picked = selectNewSubStatType(mainStatId, chosenIds, rng);
    if (!picked.ok) {
      return {
        ok: false,
        code: picked.code === 'NO_ELIGIBLE_CANDIDATES' ? 'NO_ELIGIBLE_CANDIDATES' : 'INVALID_RNG_VALUE',
        message: picked.message,
      };
    }

    const roll = generateSubStatRoll(picked.statId, rarity, rng);
    if (!roll.ok) {
      return {
        ok: false,
        code: roll.code === 'INVALID_RNG_VALUE' ? 'INVALID_RNG_VALUE' : 'INVALID_MAIN_STAT',
        message: roll.message,
      };
    }

    chosenIds.push(picked.statId);
    subStats.push({
      statId: picked.statId,
      value: roll.value,
      rolls: [
        {
          source: 'initial',
          enhancementLevel: 0,
          qualityId: roll.qualityId,
          value: roll.value,
        },
      ],
    });
  }

  const validation = validateInitialSubStats(slot, rarity, mainStatId, subStats);
  if (!validation.valid) {
    return {
      ok: false,
      code: 'VALIDATION_FAILED',
      message: validation.issues.map((issue) => issue.message).join('; '),
    };
  }

  return {
    ok: true,
    slot,
    rarity,
    mainStatId,
    initialCount,
    subStats,
  };
}

function validateSubStatRollHistory(
  statId: EquipmentStatId,
  aggregateValue: unknown,
  rolls: unknown
): EquipmentValidationIssue[] {
  const issues: EquipmentValidationIssue[] = [];
  if (!Array.isArray(rolls) || rolls.length === 0) {
    issues.push({
      code: 'INVALID_ROLL_HISTORY',
      message: `Sub stat "${statId}" roll history must be a non-empty array when present.`,
    });
    return issues;
  }

  const validRolls: EquipmentSubStatRoll[] = [];
  for (let i = 0; i < rolls.length; i += 1) {
    const roll = rolls[i] as Partial<EquipmentSubStatRoll> | null | undefined;
    if (!roll || typeof roll !== 'object') {
      issues.push({
        code: 'INVALID_ROLL_HISTORY',
        message: `Sub stat "${statId}" roll entry at index ${i} must be an object.`,
      });
      continue;
    }
    if (roll.source !== 'initial' && roll.source !== 'milestone') {
      issues.push({
        code: 'INVALID_ROLL_SOURCE',
        message: `Sub stat "${statId}" roll ${i} has invalid source "${String(roll.source)}".`,
      });
    }
    if (!isValidEquipmentEnhancementLevel(roll.enhancementLevel)) {
      issues.push({
        code: 'INVALID_ENHANCEMENT_LEVEL',
        message: `Sub stat "${statId}" roll ${i} has invalid enhancementLevel (${String(roll.enhancementLevel)}).`,
      });
    }
    if (!isValidSubStatRollQuality(roll.qualityId)) {
      issues.push({
        code: 'INVALID_ROLL_QUALITY',
        message: `Sub stat "${statId}" roll ${i} has invalid qualityId "${String(roll.qualityId)}".`,
      });
    }
    if (typeof roll.value !== 'number' || !Number.isFinite(roll.value) || roll.value < 0) {
      issues.push({
        code: 'INVALID_ROLL_VALUE',
        message: `Sub stat "${statId}" roll ${i} has invalid value (${String(roll.value)}).`,
      });
    } else if (!hasValidSubStatPrecision(statId, roll.value)) {
      issues.push({
        code: 'INVALID_ROLL_PRECISION',
        message: `Sub stat "${statId}" roll ${i} value (${roll.value}) violates required precision.`,
      });
    } else {
      validRolls.push(roll as EquipmentSubStatRoll);
    }
  }

  if (
    validRolls.length === rolls.length &&
    typeof aggregateValue === 'number' &&
    Number.isFinite(aggregateValue)
  ) {
    const expectedSum = sumSubStatRollValues(statId, validRolls);
    if (Math.abs(aggregateValue - expectedSum) > 1e-6) {
      issues.push({
        code: 'ROLL_HISTORY_SUM_MISMATCH',
        message: `Sub stat "${statId}" aggregate value (${aggregateValue}) does not match roll history sum (${expectedSum}).`,
      });
    }
  }

  return issues;
}

/**
 * Validates newly generated +0 Equipment Sub Stats against rarity initial count
 * and strict initial-only Roll History invariants.
 */
export function validateInitialSubStats(
  slot: EquipmentSlot,
  rarity: EquipmentRarity,
  mainStatId: EquipmentStatId,
  subStats: unknown
): EquipmentValidationResult {
  const issues: EquipmentValidationIssue[] = [];
  if (!isStandardEquipmentSlot(slot)) {
    issues.push({
      code: 'INVALID_SLOT',
      slot: String(slot),
      message: `Slot "${String(slot)}" is not a standard Equipment Slot.`,
    });
    return { valid: false, issues: Object.freeze(issues) };
  }
  if (!isValidEquipmentRarity(rarity)) {
    issues.push({
      code: 'INVALID_RARITY',
      message: `Unknown Equipment Rarity "${String(rarity)}".`,
    });
    return { valid: false, issues: Object.freeze(issues) };
  }
  if (!isValidMainStatForSlot(slot, mainStatId)) {
    issues.push({
      code: 'INELIGIBLE_MAIN_STAT_FOR_SLOT',
      slot,
      message: `Main Stat "${String(mainStatId)}" is not eligible for slot "${slot}".`,
    });
  }

  const baseRes = validateEquipmentSubStats(subStats, mainStatId);
  issues.push(...baseRes.issues);
  if (!Array.isArray(subStats)) {
    return { valid: false, issues: Object.freeze(issues) };
  }

  const expectedCount = EQUIPMENT_RARITY_REGISTRY[rarity].initialSubStatCount;
  if (subStats.length !== expectedCount) {
    issues.push({
      code: 'INITIAL_SUB_STAT_COUNT_MISMATCH',
      slot,
      message: `Rarity "${rarity}" requires exactly ${expectedCount} initial Sub Stats (got ${subStats.length}).`,
    });
  }

  for (const entry of subStats as Partial<EquipmentSubStatEntry>[]) {
    if (!entry || typeof entry !== 'object' || !Array.isArray(entry.rolls)) {
      issues.push({
        code: 'MISSING_ROLL_HISTORY',
        slot,
        message: `Initial Sub Stat "${String(entry?.statId)}" is missing Roll History.`,
      });
      continue;
    }
    if (entry.rolls.length !== 1) {
      issues.push({
        code: 'INVALID_INITIAL_ROLL',
        slot,
        message: `Initial Sub Stat "${String(entry.statId)}" must have exactly 1 roll (got ${entry.rolls.length}).`,
      });
      continue;
    }
    const r0 = entry.rolls[0];
    if (!r0 || r0.source !== 'initial' || r0.enhancementLevel !== 0) {
      issues.push({
        code: 'INVALID_INITIAL_ROLL',
        slot,
        message: `Initial Sub Stat "${String(entry.statId)}" roll must have source "initial" and enhancementLevel 0.`,
      });
    }
  }

  return {
    valid: issues.length === 0,
    issues: Object.freeze(issues),
  };
}

export interface EquipmentSubStatHistoryAudit {
  readonly instanceId: string;
  readonly hasCompleteHistory: boolean;
  readonly missingHistoryStatIds: readonly string[];
  readonly issues: readonly EquipmentValidationIssue[];
}

/**
 * Read-only audit checking whether an Equipment Instance has complete Roll History.
 * Preserves legacy records without fabricating missing historical rolls or invoking RNG.
 */
export function auditEquipmentSubStatHistory(
  instance: EquipmentInstance
): EquipmentSubStatHistoryAudit {
  const missing: string[] = [];
  const issues: EquipmentValidationIssue[] = [];
  if (!Array.isArray(instance.subStats)) {
    return {
      instanceId: instance.instanceId,
      hasCompleteHistory: false,
      missingHistoryStatIds: Object.freeze([]),
      issues: Object.freeze([
        Object.freeze({
          code: 'INVALID_SUB_STAT_ARRAY',
          instanceId: instance.instanceId,
          message: 'Sub stats must be an array.',
        }),
      ]),
    };
  }

  for (const sub of instance.subStats) {
    if (!sub || typeof sub !== 'object') {
      continue;
    }
    if (sub.rolls === undefined) {
      missing.push(sub.statId);
      issues.push({
        code: 'MISSING_ROLL_HISTORY',
        instanceId: instance.instanceId,
        message: `Legacy Sub Stat "${sub.statId}" has no persisted Roll History (value preserved).`,
      });
    } else {
      issues.push(
        ...validateSubStatRollHistory(sub.statId, sub.value, sub.rolls).map((issue) => ({
          ...issue,
          instanceId: instance.instanceId,
        }))
      );
    }
  }

  return {
    instanceId: instance.instanceId,
    hasCompleteHistory: missing.length === 0 && issues.length === 0,
    missingHistoryStatIds: Object.freeze(missing),
    issues: Object.freeze(issues),
  };
}

// =============================================================================
// 17. PHASE 03.5.5-C1 — ENHANCEMENT CORE & EXP FORMULA (V1.0)
// =============================================================================

export const EQUIPMENT_ENHANCEMENT_RULES_VERSION = '1.0.0' as const;

/**
 * Independent Equipment Enhancement Cost Multipliers (V1.0).
 * Intentionally separate from B1 Main Stat Multipliers and B2 Sub Stat Multipliers.
 *   RequiredEXP(L, R) = (100 + 40L + 10L^2) * R
 */
export const EQUIPMENT_ENHANCEMENT_COST_MULTIPLIER: Readonly<Record<EquipmentRarity, number>> =
  Object.freeze({
    R: 0.6,
    SR: 0.8,
    SSR: 1.0,
    UR: 1.2,
    SECRET: 1.4,
  });

/**
 * Reserved future resource identifier for Equipment Enhancement EXP refunds.
 * INACTIVE in Phase 03.5.5-C1 — no grants, deductions, or conversions occur here.
 */
export const EQUIPMENT_EXP_CREDIT_ITEM_ID = 'equipment_exp_credit' as const;

export const EQUIPMENT_EXP_CREDIT_CONTRACT = Object.freeze({
  active: true,
  itemId: EQUIPMENT_EXP_CREDIT_ITEM_ID,
  expPerCredit: 1,
  stackable: true,
  expiring: false,
  sellable: false,
  convertibleToRiderExp: false,
});

export const EQUIPMENT_SALE_RECOVERY_CONTRACT = Object.freeze({
  active: true,
  recoveryRate: 0.5,
  formulaReference: 'RecoveredEXP = floor(EligibleInvestedEXP * 0.50)',
  refundsGold: false,
  allowsLockedSale: false,
  allowsEquippedSale: false,
  tracksEligibleInvestmentIndependently: true,
});

/**
 * Phase 03.5.5-E — Approved Equipment Inventory Capacity Configuration.
 * Counts owned standard Equipment Instances only (equipped + unequipped).
 * Excludes materials, Gold, Equipment EXP Credit, and Exclusive Equipment.
 */
export const EQUIPMENT_INVENTORY_CAPACITY_CONFIG = Object.freeze({
  startingCapacity: 300,
  maxCapacity: 2000,
  expansionSize: 100,
  expansionCostGold: 10000,
  maxExpansions: 17,
  totalExpansionCostGold: 170000,
  requiresPremiumCurrency: false,
});

/**
 * Phase 03.5.5-E — Fixed Gold sale prices by Equipment Rarity.
 * `null` indicates permanently unsellable (`SECRET`).
 */
export const EQUIPMENT_SALE_PRICE_BY_RARITY: Readonly<Record<EquipmentRarity, number | null>> =
  Object.freeze({
    R: 100,
    SR: 250,
    SSR: 600,
    UR: 1500,
    SECRET: null,
  });

/**
 * Auto-Lock policy for newly acquired Equipment Instances ONLY.
 * Never call during save load or migration so player manual unlocks persist.
 */
export function shouldAutoLockNewEquipment(rarity: EquipmentRarity): boolean {
  return rarity === 'UR' || rarity === 'SECRET';
}

export type EquipmentManagementTxAction = 'EXPAND_CAPACITY' | 'SET_LOCK' | 'SELL';

export interface CommittedEquipmentManagementTxRecord {
  readonly transactionId: string;
  readonly action: EquipmentManagementTxAction;
  readonly committedAt: number;
  /** Optional action-specific compact summary for idempotent replay. */
  readonly previousCapacity?: number;
  readonly newCapacity?: number;
  readonly goldSpent?: number;
  readonly instanceId?: string;
  readonly locked?: boolean;
  readonly soldInstanceIds?: readonly string[];
  readonly totalGoldGranted?: number;
  readonly totalRecoveredExpCredit?: number;
}

export const EQUIPMENT_ENHANCEMENT_FUTURE_TRANSACTION_CONTRACT = Object.freeze({
  active: true,
  preservesUnnecessaryWholeMaterialsFirst: true,
  refundsUnavoidableExcessAsCredit: true,
  chargesGoldOnlyForAcceptedExp: true,
  atomicAndIdempotent: true,
});

export function isSafeNonNegativeIntegerExp(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/**
 * Internal exact scaled-integer quadratic EXP calculation with Round Half Up:
 *   RequiredEXP(L, R) = (100 + 40L + 10L^2) * R
 */
function computeRequiredExpForLevel(level: number, rarity: EquipmentRarity): number {
  const ssrBase = 100 + 40 * level + 10 * level * level;
  const rScaled = Math.round(EQUIPMENT_ENHANCEMENT_COST_MULTIPLIER[rarity] * 100);
  return Math.floor((ssrBase * rScaled + 50) / 100);
}

/**
 * Internal pre-validated cumulative EXP from +0 to `targetLevel` (0..15).
 */
function computeCumulativeExpToLevel(targetLevel: number, rarity: EquipmentRarity): number {
  let total = 0;
  for (let lvl = EQUIPMENT_ENHANCEMENT_MIN_LEVEL; lvl < targetLevel; lvl += 1) {
    total += computeRequiredExpForLevel(lvl, rarity);
  }
  return total;
}

export type EnhancementCalculationErrorCode =
  | 'INVALID_SLOT'
  | 'EXCLUSIVE_SLOT_RESERVED'
  | 'INVALID_RARITY'
  | 'INVALID_ENHANCEMENT_LEVEL'
  | 'MAX_LEVEL_HAS_NO_NEXT_REQUIREMENT'
  | 'INVALID_ENHANCEMENT_EXP'
  | 'ENHANCEMENT_EXP_NOT_SAFE_INTEGER'
  | 'STORED_EXP_EXCEEDS_LEVEL_REQUIREMENT'
  | 'STORED_EXP_AT_MAX_LEVEL'
  | 'INVALID_OFFERED_EXP'
  | 'INVALID_TARGET_LEVEL'
  | 'TARGET_BELOW_CURRENT_LEVEL'
  | 'INVALID_MAIN_STAT'
  | 'MAIN_STAT_RESOLUTION_FAILED'
  | 'CONSERVATION_CHECK_FAILED';

export interface EnhancementCalculationFailure {
  readonly ok: false;
  readonly code: EnhancementCalculationErrorCode;
  readonly message: string;
}

export type EquipmentRequiredExpResult =
  | {
      readonly ok: true;
      readonly level: number;
      readonly rarity: EquipmentRarity;
      readonly costMultiplier: number;
      readonly requiredExp: number;
    }
  | EnhancementCalculationFailure;

/**
 * Pure utility returning the exact EXP required to advance from `level` to `level + 1`.
 * Valid levels: integer 0..14.
 */
export function getEquipmentEnhancementRequiredExp(
  level: number,
  rarity: EquipmentRarity | string
): EquipmentRequiredExpResult {
  if (!isValidEquipmentRarity(rarity)) {
    return {
      ok: false,
      code: 'INVALID_RARITY',
      message: `Unknown Equipment Rarity "${String(rarity)}".`,
    };
  }
  if (!isValidEquipmentEnhancementLevel(level)) {
    return {
      ok: false,
      code: 'INVALID_ENHANCEMENT_LEVEL',
      message: `Enhancement level must be an integer 0..15 (got ${String(level)}).`,
    };
  }
  if (level >= EQUIPMENT_ENHANCEMENT_MAX_LEVEL) {
    return {
      ok: false,
      code: 'MAX_LEVEL_HAS_NO_NEXT_REQUIREMENT',
      message: `Enhancement level +${EQUIPMENT_ENHANCEMENT_MAX_LEVEL} has no next-level EXP requirement.`,
    };
  }
  return {
    ok: true,
    level,
    rarity,
    costMultiplier: EQUIPMENT_ENHANCEMENT_COST_MULTIPLIER[rarity],
    requiredExp: computeRequiredExpForLevel(level, rarity),
  };
}

export type EquipmentCumulativeExpResult =
  | {
      readonly ok: true;
      readonly targetLevel: number;
      readonly rarity: EquipmentRarity;
      readonly cumulativeExp: number;
    }
  | EnhancementCalculationFailure;

/**
 * Pure utility returning cumulative EXP from +0 to `targetLevel` (integer 0..15).
 */
export function getEquipmentEnhancementCumulativeExp(
  targetLevel: number,
  rarity: EquipmentRarity | string
): EquipmentCumulativeExpResult {
  if (!isValidEquipmentRarity(rarity)) {
    return {
      ok: false,
      code: 'INVALID_RARITY',
      message: `Unknown Equipment Rarity "${String(rarity)}".`,
    };
  }
  if (!isValidEquipmentEnhancementLevel(targetLevel)) {
    return {
      ok: false,
      code: 'INVALID_ENHANCEMENT_LEVEL',
      message: `Target level must be an integer 0..15 (got ${String(targetLevel)}).`,
    };
  }
  return {
    ok: true,
    targetLevel,
    rarity,
    cumulativeExp: computeCumulativeExpToLevel(targetLevel, rarity),
  };
}

/**
 * Pure validator for a standard Equipment Enhancement state.
 */
export function validateEquipmentEnhancementState(
  slot: EquipmentSlot | string,
  rarity: EquipmentRarity | string,
  enhancementLevel: number,
  enhancementExp: number
): EnhancementCalculationFailure | null {
  if (!isValidEquipmentSlot(slot)) {
    return {
      ok: false,
      code: 'INVALID_SLOT',
      message: `Unknown Equipment Slot "${String(slot)}".`,
    };
  }
  if (slot === EXCLUSIVE_EQUIPMENT_SLOT) {
    return {
      ok: false,
      code: 'EXCLUSIVE_SLOT_RESERVED',
      message: 'Exclusive Equipment is excluded from standard Enhancement calculations.',
    };
  }
  if (!isValidEquipmentRarity(rarity)) {
    return {
      ok: false,
      code: 'INVALID_RARITY',
      message: `Unknown Equipment Rarity "${String(rarity)}".`,
    };
  }
  if (!isValidEquipmentEnhancementLevel(enhancementLevel)) {
    return {
      ok: false,
      code: 'INVALID_ENHANCEMENT_LEVEL',
      message: `Enhancement level must be an integer 0..15 (got ${String(enhancementLevel)}).`,
    };
  }
  if (!isValidEquipmentEnhancementExp(enhancementExp)) {
    return {
      ok: false,
      code: 'INVALID_ENHANCEMENT_EXP',
      message: `Stored enhancement EXP must be a finite non-negative number (got ${String(enhancementExp)}).`,
    };
  }
  if (!Number.isSafeInteger(enhancementExp)) {
    return {
      ok: false,
      code: 'ENHANCEMENT_EXP_NOT_SAFE_INTEGER',
      message: `Stored enhancement EXP must be a non-negative safe integer (got ${String(enhancementExp)}).`,
    };
  }
  if (enhancementLevel === EQUIPMENT_ENHANCEMENT_MAX_LEVEL) {
    if (enhancementExp !== 0) {
      return {
        ok: false,
        code: 'STORED_EXP_AT_MAX_LEVEL',
        message: `Stored enhancement EXP must be 0 at +${EQUIPMENT_ENHANCEMENT_MAX_LEVEL} (got ${enhancementExp}).`,
      };
    }
    return null;
  }
  const req = computeRequiredExpForLevel(enhancementLevel, rarity);
  if (enhancementExp >= req) {
    return {
      ok: false,
      code: 'STORED_EXP_EXCEEDS_LEVEL_REQUIREMENT',
      message: `Stored enhancement EXP (${enhancementExp}) must be below next-level requirement (${req}) at +${enhancementLevel}.`,
    };
  }
  return null;
}

export type EquipmentExpToTargetResult =
  | {
      readonly ok: true;
      readonly currentLevel: number;
      readonly targetLevel: number;
      readonly rarity: EquipmentRarity;
      readonly storedExp: number;
      readonly requiredAdditionalExp: number;
    }
  | EnhancementCalculationFailure;

/**
 * Pure utility returning additional EXP required to reach `targetLevel`
 * from `(currentLevel, storedExp)`. Defaults to standard slots only.
 */
export function getEquipmentEnhancementExpToTarget(
  currentLevel: number,
  targetLevel: number,
  rarity: EquipmentRarity | string,
  storedExp = 0,
  slot: EquipmentSlot | string = 'weapon'
): EquipmentExpToTargetResult {
  const stateError = validateEquipmentEnhancementState(slot, rarity, currentLevel, storedExp);
  if (stateError) {
    return stateError;
  }
  if (!isValidEquipmentEnhancementLevel(targetLevel)) {
    return {
      ok: false,
      code: 'INVALID_TARGET_LEVEL',
      message: `Target enhancement level must be an integer 0..15 (got ${String(targetLevel)}).`,
    };
  }
  if (targetLevel < currentLevel) {
    return {
      ok: false,
      code: 'TARGET_BELOW_CURRENT_LEVEL',
      message: `Target level (+${targetLevel}) cannot be below current level (+${currentLevel}).`,
    };
  }
  if (targetLevel === currentLevel) {
    return {
      ok: true,
      currentLevel,
      targetLevel,
      rarity: rarity as EquipmentRarity,
      storedExp,
      requiredAdditionalExp: 0,
    };
  }
  const validRarity = rarity as EquipmentRarity;
  const currentCumulative = computeCumulativeExpToLevel(currentLevel, validRarity);
  const targetCumulative = computeCumulativeExpToLevel(targetLevel, validRarity);
  const requiredAdditionalExp = targetCumulative - currentCumulative - storedExp;
  return {
    ok: true,
    currentLevel,
    targetLevel,
    rarity: validRarity,
    storedExp,
    requiredAdditionalExp,
  };
}

export type EquipmentRemainingCapacityResult =
  | {
      readonly ok: true;
      readonly currentLevel: number;
      readonly targetLevel: number;
      readonly rarity: EquipmentRarity;
      readonly storedExp: number;
      readonly remainingCapacity: number;
    }
  | EnhancementCalculationFailure;

/**
 * Pure utility returning remaining EXP capacity from `(currentLevel, storedExp)`
 * to `targetLevel` (defaults to +15).
 */
export function getEquipmentEnhancementRemainingCapacity(
  currentLevel: number,
  storedExp: number,
  rarity: EquipmentRarity | string,
  targetLevel: number = EQUIPMENT_ENHANCEMENT_MAX_LEVEL,
  slot: EquipmentSlot | string = 'weapon'
): EquipmentRemainingCapacityResult {
  const res = getEquipmentExpToTargetInternal(currentLevel, targetLevel, rarity, storedExp, slot);
  if (!res.ok) {
    return res;
  }
  return {
    ok: true,
    currentLevel: res.currentLevel,
    targetLevel: res.targetLevel,
    rarity: res.rarity,
    storedExp: res.storedExp,
    remainingCapacity: res.requiredAdditionalExp,
  };
}

function getEquipmentExpToTargetInternal(
  currentLevel: number,
  targetLevel: number,
  rarity: EquipmentRarity | string,
  storedExp: number,
  slot: EquipmentSlot | string
): EquipmentExpToTargetResult {
  return getEquipmentEnhancementExpToTarget(currentLevel, targetLevel, rarity, storedExp, slot);
}

/**
 * Pure helper returning Enhancement Milestones strictly crossed between
 * `currentLevel` and `projectedLevel`: Current Level < Milestone <= Projected Level.
 */
export function getCrossedEnhancementMilestones(
  currentLevel: number,
  projectedLevel: number
): readonly number[] {
  const crossed: number[] = [];
  for (const milestone of EQUIPMENT_ENHANCEMENT_MILESTONES) {
    if (currentLevel < milestone && milestone <= projectedLevel) {
      crossed.push(milestone);
    }
  }
  return Object.freeze(crossed);
}

export interface EquipmentEnhancementCalculationInput {
  readonly slot: EquipmentSlot | string;
  readonly rarity: EquipmentRarity | string;
  readonly currentLevel: number;
  readonly storedExp: number;
  readonly offeredExp: number;
  readonly targetLevel?: number;
}

export interface EquipmentEnhancementCalculationSuccess {
  readonly ok: true;
  readonly rulesVersion: typeof EQUIPMENT_ENHANCEMENT_RULES_VERSION;
  readonly slot: StandardEquipmentSlot;
  readonly rarity: EquipmentRarity;
  readonly currentLevel: number;
  readonly projectedLevel: number;
  readonly targetLevel: number;
  readonly levelsGained: number;
  readonly currentStoredExp: number;
  readonly offeredExp: number;
  readonly acceptedExp: number;
  readonly excessExp: number;
  readonly remainingStoredExp: number;
  readonly remainingCapacityToTarget: number;
  readonly remainingCapacityToMax: number;
  readonly isMaxLevel: boolean;
  readonly nextLevelRequiredExp: number | null;
  readonly crossedMilestones: readonly number[];
  readonly pendingSubStatRollCount: number;
  readonly cumulativeExpBefore: number;
  readonly cumulativeExpAfter: number;
}

export type EquipmentEnhancementCalculationResult =
  | EquipmentEnhancementCalculationSuccess
  | EnhancementCalculationFailure;

/**
 * Pure centralized Equipment Enhancement progression calculator.
 * Bounded loop of at most 15 level transitions. Never mutates state,
 * never invokes RNG, never consumes resources, and never executes Sub Stat Rolls.
 */
export function calculateEquipmentEnhancement(
  input: EquipmentEnhancementCalculationInput
): EquipmentEnhancementCalculationResult {
  const { slot, rarity, currentLevel, storedExp, offeredExp } = input;
  const targetLevel = input.targetLevel ?? EQUIPMENT_ENHANCEMENT_MAX_LEVEL;

  const stateError = validateEquipmentEnhancementState(slot, rarity, currentLevel, storedExp);
  if (stateError) {
    return stateError;
  }
  if (!isSafeNonNegativeIntegerExp(offeredExp)) {
    return {
      ok: false,
      code: 'INVALID_OFFERED_EXP',
      message: `Offered EXP must be a non-negative safe integer (got ${String(offeredExp)}).`,
    };
  }
  if (!isValidEquipmentEnhancementLevel(targetLevel)) {
    return {
      ok: false,
      code: 'INVALID_TARGET_LEVEL',
      message: `Target level must be an integer 0..15 (got ${String(targetLevel)}).`,
    };
  }
  if (targetLevel < currentLevel) {
    return {
      ok: false,
      code: 'TARGET_BELOW_CURRENT_LEVEL',
      message: `Target level (+${targetLevel}) cannot be below current level (+${currentLevel}).`,
    };
  }

  const validSlot = slot as StandardEquipmentSlot;
  const validRarity = rarity as EquipmentRarity;

  const cumulativeExpBefore = computeCumulativeExpToLevel(currentLevel, validRarity);
  const cumulativeTarget = computeCumulativeExpToLevel(targetLevel, validRarity);
  const cumulativeMax = computeCumulativeExpToLevel(EQUIPMENT_ENHANCEMENT_MAX_LEVEL, validRarity);

  const capacityToTarget =
    targetLevel === currentLevel ? 0 : cumulativeTarget - cumulativeExpBefore - storedExp;
  const acceptedExp = Math.min(offeredExp, capacityToTarget);
  const excessExp = offeredExp - acceptedExp;

  let projectedLevel = currentLevel;
  let remainingExp = storedExp + acceptedExp;

  if (acceptedExp > 0) {
    for (let step = 0; step < EQUIPMENT_ENHANCEMENT_MAX_LEVEL; step += 1) {
      if (projectedLevel >= targetLevel) {
        break;
      }
      const req = computeRequiredExpForLevel(projectedLevel, validRarity);
      if (remainingExp >= req) {
        remainingExp -= req;
        projectedLevel += 1;
      } else {
        break;
      }
    }
  }

  // At +15 stored partial EXP must strictly equal 0
  if (projectedLevel === EQUIPMENT_ENHANCEMENT_MAX_LEVEL) {
    remainingExp = 0;
  }

  const cumulativeExpAfter = computeCumulativeExpToLevel(projectedLevel, validRarity);

  // Strict EXP conservation invariant check
  if (
    offeredExp !== acceptedExp + excessExp ||
    cumulativeExpBefore + storedExp + acceptedExp !== cumulativeExpAfter + remainingExp
  ) {
    return {
      ok: false,
      code: 'CONSERVATION_CHECK_FAILED',
      message: 'Enhancement EXP conservation invariant failed.',
    };
  }

  const crossedMilestones = getCrossedEnhancementMilestones(currentLevel, projectedLevel);
  const isMaxLevel = projectedLevel === EQUIPMENT_ENHANCEMENT_MAX_LEVEL;
  const nextLevelRequiredExp = isMaxLevel
    ? null
    : computeRequiredExpForLevel(projectedLevel, validRarity);
  const remainingCapacityToTarget =
    targetLevel === projectedLevel ? 0 : cumulativeTarget - cumulativeExpAfter - remainingExp;
  const remainingCapacityToMax = isMaxLevel
    ? 0
    : cumulativeMax - cumulativeExpAfter - remainingExp;

  return {
    ok: true,
    rulesVersion: EQUIPMENT_ENHANCEMENT_RULES_VERSION,
    slot: validSlot,
    rarity: validRarity,
    currentLevel,
    projectedLevel,
    targetLevel,
    levelsGained: projectedLevel - currentLevel,
    currentStoredExp: storedExp,
    offeredExp,
    acceptedExp,
    excessExp,
    remainingStoredExp: remainingExp,
    remainingCapacityToTarget,
    remainingCapacityToMax,
    isMaxLevel,
    nextLevelRequiredExp,
    crossedMilestones,
    pendingSubStatRollCount: crossedMilestones.length,
    cumulativeExpBefore,
    cumulativeExpAfter,
  };
}

export interface EquipmentEnhancementPreviewSuccess extends EquipmentEnhancementCalculationSuccess {
  readonly mainStatId: EquipmentStatId;
  readonly mainStatModifierType: EquipmentModifierKind;
  readonly mainStatUnit: 'FLAT' | 'PERCENT_POINTS';
  readonly currentMainStatValue: number;
  readonly projectedMainStatValue: number;
  readonly mainStatDelta: number;
}

export type EquipmentEnhancementPreviewResult =
  | EquipmentEnhancementPreviewSuccess
  | EnhancementCalculationFailure;

/**
 * Pure read-only Enhancement Preview combining Enhancement Core EXP resolution
 * with the existing Phase 03.5.5-B1 Main Stat Resolver.
 * Never mutates the instance, never invokes RNG, never consumes resources,
 * and never executes Sub Stat Milestone Rolls.
 */
export function previewEquipmentEnhancement(
  instance: Pick<
    EquipmentInstance,
    'slot' | 'rarity' | 'enhancementLevel' | 'enhancementExp' | 'mainStat'
  >,
  offeredExp: number,
  options?: { readonly targetLevel?: number }
): EquipmentEnhancementPreviewResult {
  if (!instance?.mainStat || !isValidEquipmentStatId(instance.mainStat.statId)) {
    return {
      ok: false,
      code: 'INVALID_MAIN_STAT',
      message: 'Equipment instance has an invalid or missing mainStat.',
    };
  }

  const calc = calculateEquipmentEnhancement({
    slot: instance.slot,
    rarity: instance.rarity,
    currentLevel: instance.enhancementLevel,
    storedExp: instance.enhancementExp,
    offeredExp,
    targetLevel: options?.targetLevel,
  });
  if (!calc.ok) {
    return calc;
  }

  const mainStatId = instance.mainStat.statId;
  const currentMain = resolveEquipmentMainStat(
    calc.slot,
    mainStatId,
    calc.rarity,
    calc.currentLevel
  );
  if (!currentMain.ok) {
    return {
      ok: false,
      code: 'MAIN_STAT_RESOLUTION_FAILED',
      message: currentMain.message,
    };
  }

  const projectedMain = resolveEquipmentMainStat(
    calc.slot,
    mainStatId,
    calc.rarity,
    calc.projectedLevel
  );
  if (!projectedMain.ok) {
    return {
      ok: false,
      code: 'MAIN_STAT_RESOLUTION_FAILED',
      message: projectedMain.message,
    };
  }

  const mainStatDelta =
    currentMain.modifierType === 'FLAT'
      ? projectedMain.value - currentMain.value
      : Math.round((projectedMain.value - currentMain.value) * 100) / 100;

  return {
    ...calc,
    mainStatId,
    mainStatModifierType: currentMain.modifierType,
    mainStatUnit: currentMain.unit,
    currentMainStatValue: currentMain.value,
    projectedMainStatValue: projectedMain.value,
    mainStatDelta,
  };
}

/**
 * Convenience read-only preview for advancing a standard Equipment Instance by one level
 * (or safe no-op at +15).
 */
export function previewEquipmentEnhancementSingleLevel(
  instance: Pick<
    EquipmentInstance,
    'slot' | 'rarity' | 'enhancementLevel' | 'enhancementExp' | 'mainStat'
  >
): EquipmentEnhancementPreviewResult {
  const targetLevel = Math.min(EQUIPMENT_ENHANCEMENT_MAX_LEVEL, instance.enhancementLevel + 1);
  const expNeeded = getEquipmentEnhancementExpToTarget(
    instance.enhancementLevel,
    targetLevel,
    instance.rarity,
    instance.enhancementExp,
    instance.slot
  );
  if (!expNeeded.ok) {
    return expNeeded;
  }
  return previewEquipmentEnhancement(instance, expNeeded.requiredAdditionalExp, { targetLevel });
}

/**
 * Convenience read-only preview for enhancing a standard Equipment Instance to MAX (+15).
 */
export function previewEquipmentEnhancementMax(
  instance: Pick<
    EquipmentInstance,
    'slot' | 'rarity' | 'enhancementLevel' | 'enhancementExp' | 'mainStat'
  >
): EquipmentEnhancementPreviewResult {
  const cap = getEquipmentEnhancementRemainingCapacity(
    instance.enhancementLevel,
    instance.enhancementExp,
    instance.rarity,
    EQUIPMENT_ENHANCEMENT_MAX_LEVEL,
    instance.slot
  );
  if (!cap.ok) {
    return cap;
  }
  return previewEquipmentEnhancement(instance, cap.remainingCapacity, {
    targetLevel: EQUIPMENT_ENHANCEMENT_MAX_LEVEL,
  });
}

/**
 * Read-only reference formula for future Equipment Sale EXP Recovery (INACTIVE in C1).
 *   RecoveredEXP = floor(EligibleInvestedEXP * 0.50)
 * Does not sell Equipment, refund Gold, or grant EXP Credits.
 */
export function calculateFutureEquipmentSaleRecovery(eligibleInvestedExp: number):
  | {
      readonly ok: true;
      readonly active: false;
      readonly eligibleInvestedExp: number;
      readonly recoveryRate: number;
      readonly recoveredExp: number;
    }
  | EnhancementCalculationFailure {
  if (!isSafeNonNegativeIntegerExp(eligibleInvestedExp)) {
    return {
      ok: false,
      code: 'INVALID_OFFERED_EXP',
      message: `Eligible invested EXP must be a non-negative safe integer (got ${String(eligibleInvestedExp)}).`,
    };
  }
  return {
    ok: true,
    active: false,
    eligibleInvestedExp,
    recoveryRate: EQUIPMENT_SALE_RECOVERY_CONTRACT.recoveryRate,
    recoveredExp: Math.floor(eligibleInvestedExp * EQUIPMENT_SALE_RECOVERY_CONTRACT.recoveryRate),
  };
}

// =============================================================================
// 18. PHASE 03.5.5-D — EQUIPMENT SET BONUS SYSTEM (REVISED BALANCE V1.0)
// =============================================================================

export const EQUIPMENT_SET_FUTURE_STAT_INTEGRATION_CONTRACT = Object.freeze({
  active: false,
  targetPhase: 'Phase J',
  hpAtkDefFormula: 'FinalStat = round(P * (1 + E + S) + F)',
  spdFormula: 'FinalSPD = round(BaseSPD * (1 + SetSPDPercent) + FlatEquipmentSPD)',
});

export const EQUIPMENT_SET_SPECIAL_EFFECT_COMBAT_CONTRACT = Object.freeze({
  active: false,
  targetPhase: 'Phase 04.4',
  defIgnoreCapMin: 0,
  defIgnoreCapMax: 1,
});

export interface EquipmentSetActivationEntry {
  readonly setId: EquipmentSetId;
  readonly equippedPieces: number;
  readonly requiredPieces: 2 | 4;
  readonly maxActivations: 1 | 2;
  readonly activeStacks: number;
  readonly isActive: boolean;
  readonly definition: EquipmentSetDefinition;
}

export interface AggregatedEquipmentSetModifiers {
  /** Relative percentage modifiers as decimal ratios (e.g. `0.30` = +30%). */
  readonly relativePercent: Readonly<{
    hp_percent: number;
    atk_percent: number;
    def_percent: number;
    spd_percent: number;
  }>;
  /** Percentage-point modifiers in pp units (e.g. `24` = +24 pp). */
  readonly percentPoints: Readonly<{
    crit_rate: number;
    crit_dmg: number;
    effect_hit_rate: number;
    effect_resistance: number;
    block_rate: number;
    healing_bonus: number;
  }>;
  /** Special effect decimal ratios (declarative metadata only; inactive in combat until Phase 04.4). */
  readonly specialEffects: Readonly<{
    def_ignore: number;
    lifesteal: number;
  }>;
}

export interface ActiveEquipmentSetSpecialEffect {
  readonly setId: 'penetration' | 'immortal';
  readonly activeStacks: number;
  readonly totalValue: number;
  readonly metadata: EquipmentSetSpecialEffectMetadata;
}

export interface EquipmentSetBonusResolution {
  readonly rulesVersion: typeof EQUIPMENT_SET_RULES_VERSION;
  readonly collectibleId: string | null;
  readonly equippedStandardPieceCount: number;
  readonly pieceCountsBySet: Readonly<Partial<Record<EquipmentSetId, number>>>;
  readonly activeSets: readonly EquipmentSetActivationEntry[];
  readonly incompleteSets: readonly EquipmentSetActivationEntry[];
  readonly allPresentSets: readonly EquipmentSetActivationEntry[];
  readonly modifiers: AggregatedEquipmentSetModifiers;
  readonly specialEffects: readonly ActiveEquipmentSetSpecialEffect[];
  readonly exclusiveExcluded: boolean;
  readonly issues: readonly EquipmentValidationIssue[];
}

function roundDecimalRatio(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function roundPercentPoints(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Pure O(4) Equipment Set Bonus Resolver over the four standard slots ONLY.
 * Derived data only — never mutates loadouts, inventory, or save data.
 * Rejects invalid, missing, slot-mismatched, invalid-set, and duplicate references.
 * Exclusive Equipment never contributes to Set counts.
 */
export function resolveEquipmentSetBonusesFromLoadout(
  loadout: EquipmentLoadout | null | undefined,
  inventory: Pick<PlayerInventoryState, 'equipmentInstances'> | null | undefined,
  options?: { readonly collectibleId?: string | null }
): EquipmentSetBonusResolution {
  const issues: EquipmentValidationIssue[] = [];
  const collectibleId = options?.collectibleId ?? null;
  const exclusiveExcluded = Boolean(loadout?.exclusive);

  const relativePercent = {
    hp_percent: 0,
    atk_percent: 0,
    def_percent: 0,
    spd_percent: 0,
  };
  const percentPoints = {
    crit_rate: 0,
    crit_dmg: 0,
    effect_hit_rate: 0,
    effect_resistance: 0,
    block_rate: 0,
    healing_bonus: 0,
  };
  const specialEffectValues = {
    def_ignore: 0,
    lifesteal: 0,
  };

  if (!loadout || typeof loadout !== 'object') {
    return Object.freeze({
      rulesVersion: EQUIPMENT_SET_RULES_VERSION,
      collectibleId,
      equippedStandardPieceCount: 0,
      pieceCountsBySet: Object.freeze({}),
      activeSets: Object.freeze([]),
      incompleteSets: Object.freeze([]),
      allPresentSets: Object.freeze([]),
      modifiers: Object.freeze({
        relativePercent: Object.freeze(relativePercent),
        percentPoints: Object.freeze(percentPoints),
        specialEffects: Object.freeze(specialEffectValues),
      }),
      specialEffects: Object.freeze([]),
      exclusiveExcluded: false,
      issues: Object.freeze(issues),
    });
  }

  // Detect duplicate instanceIds across the 4 standard slots first so no duplicate grants any bonus
  const refCounts = new Map<string, number>();
  for (const slot of STANDARD_EQUIPMENT_SLOTS) {
    const refId = loadout[slot];
    if (typeof refId === 'string' && refId.length > 0) {
      refCounts.set(refId, (refCounts.get(refId) ?? 0) + 1);
    }
  }

  const pieceCounts: Partial<Record<EquipmentSetId, number>> = {};
  let equippedStandardPieceCount = 0;

  for (const slot of STANDARD_EQUIPMENT_SLOTS) {
    const refId = loadout[slot];
    if (!refId || typeof refId !== 'string') {
      continue;
    }

    if ((refCounts.get(refId) ?? 0) > 1) {
      issues.push({
        code: 'DUPLICATE_INSTANCE_ASSIGNMENT',
        instanceId: refId,
        slot,
        message: `Equipment instance "${refId}" is referenced in multiple standard slots and excluded from Set bonuses.`,
      });
      continue;
    }

    const inst = getOwnedEquipmentInstance(inventory, refId);
    if (!inst) {
      issues.push({
        code: 'MISSING_OWNED_INSTANCE',
        instanceId: refId,
        slot,
        message: `Equipped instance "${refId}" in slot "${slot}" does not exist in inventory.`,
      });
      continue;
    }

    if (inst.instanceId !== refId) {
      issues.push({
        code: 'INSTANCE_ID_MISMATCH',
        instanceId: refId,
        slot,
        message: `Instance ID mismatch for "${refId}" in slot "${slot}".`,
      });
      continue;
    }

    if (inst.slot !== slot) {
      issues.push({
        code: 'SLOT_MISMATCH',
        instanceId: refId,
        slot,
        message: `Instance "${refId}" belongs to slot "${inst.slot}", not "${slot}".`,
      });
      continue;
    }

    if (!isValidEquipmentSetId(inst.setId)) {
      issues.push({
        code: 'INVALID_SET',
        instanceId: refId,
        slot,
        message: `Instance "${refId}" has invalid Set ID "${String(inst.setId)}".`,
      });
      continue;
    }

    equippedStandardPieceCount += 1;
    pieceCounts[inst.setId] = (pieceCounts[inst.setId] ?? 0) + 1;
  }

  const activeSets: EquipmentSetActivationEntry[] = [];
  const incompleteSets: EquipmentSetActivationEntry[] = [];
  const allPresentSets: EquipmentSetActivationEntry[] = [];
  const activeSpecialEffects: ActiveEquipmentSetSpecialEffect[] = [];

  for (const setId of EQUIPMENT_SET_ORDER) {
    const count = pieceCounts[setId] ?? 0;
    if (count === 0) {
      continue;
    }
    const def = EQUIPMENT_SET_REGISTRY[setId];
    const activeStacks = Math.min(def.maxActivations, Math.floor(count / def.requiredPieces));
    const entry: EquipmentSetActivationEntry = Object.freeze({
      setId,
      equippedPieces: count,
      requiredPieces: def.requiredPieces,
      maxActivations: def.maxActivations,
      activeStacks,
      isActive: activeStacks > 0,
      definition: def,
    });
    allPresentSets.push(entry);

    if (activeStacks > 0) {
      activeSets.push(entry);
      const bonus = def.bonus;
      if (bonus.modifierType === 'RELATIVE_PERCENT') {
        const key = bonus.statId as keyof typeof relativePercent;
        relativePercent[key] = roundDecimalRatio(relativePercent[key] + bonus.value * activeStacks);
      } else if (bonus.modifierType === 'PERCENT_POINTS') {
        const key = bonus.statId as keyof typeof percentPoints;
        percentPoints[key] = roundPercentPoints(percentPoints[key] + bonus.value * activeStacks);
      } else if (bonus.modifierType === 'SPECIAL_EFFECT') {
        if (bonus.effectId === 'DEF_IGNORE') {
          const total = roundDecimalRatio(bonus.value * activeStacks);
          specialEffectValues.def_ignore = roundDecimalRatio(
            specialEffectValues.def_ignore + total
          );
          activeSpecialEffects.push(
            Object.freeze({
              setId: 'penetration',
              activeStacks,
              totalValue: total,
              metadata: bonus,
            })
          );
        } else if (bonus.effectId === 'LIFESTEAL') {
          const total = roundDecimalRatio(bonus.value * activeStacks);
          specialEffectValues.lifesteal = roundDecimalRatio(
            specialEffectValues.lifesteal + total
          );
          activeSpecialEffects.push(
            Object.freeze({
              setId: 'immortal',
              activeStacks,
              totalValue: total,
              metadata: bonus,
            })
          );
        }
      }
    } else {
      incompleteSets.push(entry);
    }
  }

  return Object.freeze({
    rulesVersion: EQUIPMENT_SET_RULES_VERSION,
    collectibleId,
    equippedStandardPieceCount,
    pieceCountsBySet: Object.freeze(pieceCounts),
    activeSets: Object.freeze(activeSets),
    incompleteSets: Object.freeze(incompleteSets),
    allPresentSets: Object.freeze(allPresentSets),
    modifiers: Object.freeze({
      relativePercent: Object.freeze(relativePercent),
      percentPoints: Object.freeze(percentPoints),
      specialEffects: Object.freeze(specialEffectValues),
    }),
    specialEffects: Object.freeze(activeSpecialEffects),
    exclusiveExcluded,
    issues: Object.freeze(issues),
  });
}

/**
 * Pure Rider/Form Set Bonus Resolver respecting canonical loadout ownership:
 *  - Hybrid Forms (`UNLOCKABLE_FORM`) share the parent Rider's loadout.
 *  - Independent Variants (`INDEPENDENT_VARIANT`) use their own loadout.
 */
export function resolveRiderEquipmentSetBonuses(
  roster: PlayerRosterSaveData,
  inventory: Pick<PlayerInventoryState, 'equipmentInstances'> | null | undefined,
  riderId: string,
  formId?: string | null
): EquipmentSetBonusResolution {
  const owner = resolveEquipmentLoadoutOwner(riderId, formId);
  const loadout = getRiderEquipmentLoadout(roster, riderId, formId);
  return resolveEquipmentSetBonusesFromLoadout(loadout, inventory, {
    collectibleId: owner?.collectibleId ?? null,
  });
}

export interface EquipmentSetBonusChangePreview {
  readonly current: EquipmentSetBonusResolution;
  readonly projected: EquipmentSetBonusResolution;
  readonly activatedSets: readonly EquipmentSetId[];
  readonly deactivatedSets: readonly EquipmentSetId[];
  readonly pieceCountDeltas: Readonly<Partial<Record<EquipmentSetId, number>>>;
  readonly modifierDeltas: AggregatedEquipmentSetModifiers;
}

/**
 * Pure read-only Set Bonus preview comparing current and hypothetical loadouts.
 * Never mutates loadouts, inventory, or save data.
 */
export function previewEquipmentSetBonusChange(
  currentLoadout: EquipmentLoadout | null | undefined,
  projectedLoadout: EquipmentLoadout | null | undefined,
  inventory: Pick<PlayerInventoryState, 'equipmentInstances'> | null | undefined,
  options?: { readonly collectibleId?: string | null }
): EquipmentSetBonusChangePreview {
  const current = resolveEquipmentSetBonusesFromLoadout(currentLoadout, inventory, options);
  const projected = resolveEquipmentSetBonusesFromLoadout(projectedLoadout, inventory, options);

  const curActiveStacks: Partial<Record<EquipmentSetId, number>> = {};
  for (const s of current.activeSets) curActiveStacks[s.setId] = s.activeStacks;
  const projActiveStacks: Partial<Record<EquipmentSetId, number>> = {};
  for (const s of projected.activeSets) projActiveStacks[s.setId] = s.activeStacks;

  const activatedSets: EquipmentSetId[] = [];
  const deactivatedSets: EquipmentSetId[] = [];
  const pieceCountDeltas: Partial<Record<EquipmentSetId, number>> = {};

  for (const setId of EQUIPMENT_SET_ORDER) {
    const curCount = current.pieceCountsBySet[setId] ?? 0;
    const projCount = projected.pieceCountsBySet[setId] ?? 0;
    if (projCount !== curCount) {
      pieceCountDeltas[setId] = projCount - curCount;
    }
    const curStack = curActiveStacks[setId] ?? 0;
    const projStack = projActiveStacks[setId] ?? 0;
    if (projStack > curStack) {
      activatedSets.push(setId);
    } else if (projStack < curStack) {
      deactivatedSets.push(setId);
    }
  }

  const modifierDeltas: AggregatedEquipmentSetModifiers = Object.freeze({
    relativePercent: Object.freeze({
      hp_percent: roundDecimalRatio(
        projected.modifiers.relativePercent.hp_percent -
          current.modifiers.relativePercent.hp_percent
      ),
      atk_percent: roundDecimalRatio(
        projected.modifiers.relativePercent.atk_percent -
          current.modifiers.relativePercent.atk_percent
      ),
      def_percent: roundDecimalRatio(
        projected.modifiers.relativePercent.def_percent -
          current.modifiers.relativePercent.def_percent
      ),
      spd_percent: roundDecimalRatio(
        projected.modifiers.relativePercent.spd_percent -
          current.modifiers.relativePercent.spd_percent
      ),
    }),
    percentPoints: Object.freeze({
      crit_rate: roundPercentPoints(
        projected.modifiers.percentPoints.crit_rate - current.modifiers.percentPoints.crit_rate
      ),
      crit_dmg: roundPercentPoints(
        projected.modifiers.percentPoints.crit_dmg - current.modifiers.percentPoints.crit_dmg
      ),
      effect_hit_rate: roundPercentPoints(
        projected.modifiers.percentPoints.effect_hit_rate -
          current.modifiers.percentPoints.effect_hit_rate
      ),
      effect_resistance: roundPercentPoints(
        projected.modifiers.percentPoints.effect_resistance -
          current.modifiers.percentPoints.effect_resistance
      ),
      block_rate: roundPercentPoints(
        projected.modifiers.percentPoints.block_rate - current.modifiers.percentPoints.block_rate
      ),
      healing_bonus: roundPercentPoints(
        projected.modifiers.percentPoints.healing_bonus -
          current.modifiers.percentPoints.healing_bonus
      ),
    }),
    specialEffects: Object.freeze({
      def_ignore: roundDecimalRatio(
        projected.modifiers.specialEffects.def_ignore -
          current.modifiers.specialEffects.def_ignore
      ),
      lifesteal: roundDecimalRatio(
        projected.modifiers.specialEffects.lifesteal - current.modifiers.specialEffects.lifesteal
      ),
    }),
  });

  return Object.freeze({
    current,
    projected,
    activatedSets: Object.freeze(activatedSets),
    deactivatedSets: Object.freeze(deactivatedSets),
    pieceCountDeltas: Object.freeze(pieceCountDeltas),
    modifierDeltas,
  });
}

/**
 * Pure isolated formula helper for the approved additive Equipment Modifier Layer
 * (deferred for full production character-stat integration to Phase J):
 *  - HP / ATK / DEF: `round(P * (1 + E + S) + F)`
 *  - SPD:            `round(BaseSPD * (1 + SetSPDPercent) + FlatEquipmentSPD)`
 */
export function calculateEquipmentStatLayer(params:
  | {
      readonly kind: 'HP_ATK_DEF';
      readonly progressionStat: number;
      readonly equipmentRelativePercent: number;
      readonly setRelativePercent: number;
      readonly equipmentFlatBonus: number;
    }
  | {
      readonly kind: 'SPD';
      readonly baseSpd: number;
      readonly setSpdRelativePercent: number;
      readonly equipmentFlatSpd: number;
    }
): number {
  if (params.kind === 'SPD') {
    return Math.round(params.baseSpd * (1 + params.setSpdRelativePercent) + params.equipmentFlatSpd);
  }
  return Math.round(
    params.progressionStat * (1 + params.equipmentRelativePercent + params.setRelativePercent) +
      params.equipmentFlatBonus
  );
}

/**
 * Pure additive DEF Ignore reference helper capped to [0, 1] (0–100%).
 * Actual combat execution deferred to Phase 04.4.
 */
export function calculateCombinedDefIgnore(
  skillDefIgnoreRatio: number,
  setDefIgnoreRatio: number,
  otherDefIgnoreRatio = 0
): number {
  const raw = skillDefIgnoreRatio + setDefIgnoreRatio + otherDefIgnoreRatio;
  if (!Number.isFinite(raw)) {
    return 0;
  }
  return Math.max(0, Math.min(1, roundDecimalRatio(raw)));
}

/**
 * Pure declarative Immortal Set Lifesteal reference calculation (before HP cap).
 * Actual combat execution, Multi-Hit/AoE timing, and terminal ordering deferred to Phase 04.4.
 */
export function calculateImmortalLifestealPreview(
  actualEnemyHpDamage: number,
  lifestealRate = EQUIPMENT_SET_REGISTRY.immortal.bonus.value
): number {
  if (!Number.isFinite(actualEnemyHpDamage) || actualEnemyHpDamage <= 0 || lifestealRate <= 0) {
    return 0;
  }
  return actualEnemyHpDamage * lifestealRate;
}

// =============================================================================
// 19. PHASE 03.5.5-G — FARMING PERSISTENCE TYPES & SECRET PRESENTATION METADATA
// =============================================================================

export type ResourceDungeonId =
  | 'assault_training_grounds'
  | 'guardian_fortress'
  | 'temporal_laboratory'
  | 'abyssal_reactor'
  | 'enhancement_forge';

export type DungeonDifficultyId = 'EASY' | 'NORMAL' | 'HARD' | 'EXPERT' | 'MASTER';

/** Reserved metadata for Phase 04.7 Battle Result presentation (no FX implemented in Phase G). */
export const SECRET_EQUIPMENT_PRESENTATION_METADATA = Object.freeze({
  targetPhase: '04.7',
  active: false,
  frameStyle: 'IRIDESCENT_COSMIC_RAINBOW' as const,
  glowColors: Object.freeze(['purple', 'cyan', 'gold'] as const),
  revealDurationMsMin: 1000,
  revealDurationMsMax: 1500,
  skippable: true,
  soundReference: 'sfx_secret_equipment_drop_reserved',
  reducedMotionImmediate: true,
});

export interface DungeonProgressRecord {
  readonly unlockedDifficulties: readonly DungeonDifficultyId[];
  readonly clearedDifficulties: readonly DungeonDifficultyId[];
}

export interface DungeonMaterialRewardAmounts {
  readonly enhancement_stone_basic: number;
  readonly enhancement_stone_advanced: number;
  readonly enhancement_stone_master: number;
}

export interface DungeonRewardPayload {
  readonly battleSessionId: string;
  readonly dungeonId: ResourceDungeonId;
  readonly difficulty: DungeonDifficultyId;
  readonly targetSetId: EquipmentSetId | null;
  readonly staminaCost: number;
  readonly goldGranted: number;
  readonly equipmentInstances: readonly EquipmentInstance[];
  readonly materialsGranted: DungeonMaterialRewardAmounts;
  readonly masterPityBefore: number;
  readonly masterPityAfter: number;
  readonly generatedAt: number;
}

export interface DungeonPendingRewardRecord {
  readonly battleSessionId: string;
  readonly status: 'PENDING_SETTLEMENT' | 'BLOCKED_CAPACITY' | 'BLOCKED_STAMINA';
  readonly payload: DungeonRewardPayload;
  readonly reservedSlots: number;
  readonly reservedStamina: number;
  readonly lastErrorCode?: string;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface DungeonRewardReceipt {
  readonly battleSessionId: string;
  readonly dungeonId: ResourceDungeonId;
  readonly difficulty: DungeonDifficultyId;
  readonly targetSetId: EquipmentSetId | null;
  readonly staminaDeducted: number;
  readonly goldGranted: number;
  readonly equipmentInstanceIds: readonly string[];
  readonly secretDropInstanceIds: readonly string[];
  readonly materialsGranted: DungeonMaterialRewardAmounts;
  readonly masterPityBefore: number;
  readonly masterPityAfter: number;
  readonly unlockedNextDifficulty: DungeonDifficultyId | null;
  readonly committedAt: number;
}

export interface ActiveDungeonSessionRecord {
  readonly battleSessionId: string;
  readonly dungeonId: ResourceDungeonId;
  readonly difficulty: DungeonDifficultyId;
  readonly targetSetId: EquipmentSetId | null;
  readonly teamRiderIds: readonly string[];
  readonly reservedStamina: number;
  readonly reservedSlots: number;
  readonly startedAt: number;
}

export interface EquipmentFarmingPersistenceState {
  readonly masterPityCounter: number;
  readonly progressByDungeon: Partial<Record<ResourceDungeonId, DungeonProgressRecord>>;
  readonly activeSessions: Record<string, ActiveDungeonSessionRecord>;
  readonly pendingRewards: Record<string, DungeonPendingRewardRecord>;
  readonly committedReceipts: Record<string, DungeonRewardReceipt>;
}


