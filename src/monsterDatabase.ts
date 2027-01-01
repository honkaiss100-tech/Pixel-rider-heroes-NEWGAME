/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 05.9-E Authoritative Monster Role, Stat & Skill Registry
 *
 * Single authoritative source for Chapter 01 monster combat roles, baseline-relative
 * stat multipliers, owner-turn-equivalent cooldown conversions, all 20 monster skill
 * definitions (strictly isolated from the 80 Rider skills in `SKILL_DATABASE`), and
 * universal 4×4 monster sprite asset registry metadata.
 *
 * Balance Version: V1.0 (Chapter 01: Burning Church)
 *
 * STRICT CONSTRAINTS:
 *  - Zero mutation of `SKILL_DATABASE` (Rider skills remain exactly 80).
 *  - Every monster skill binds exclusively to supported authoritative effectTypes
 *    and canonical status IDs from `skillDatabase.ts` / `effectRegistry.ts`.
 *  - Universal Character Scale = 100% (`targetHeightRatio = 1.0`) for all 6 monsters.
 *  - No duplicate combat formulas, schedulers, or competing cooldown clocks.
 */

import type { CombatStats } from './combatState';
import type {
  SkillDefinition,
  SkillEffectType,
  SkillSlotKey,
  StatusId,
} from './skillDatabase';
import type { ResolvedSkillData } from './progression/skillResolver';

export interface MonsterSkillIdRefs {
  readonly basicAttack: string | null;
  readonly activeSkill: string | null;
  readonly ultimateSkill: string | null;
  readonly passiveSkill: string | null;
}

// =============================================================================
// UNIVERSAL CHARACTER SCALE & MONSTER ROLE TYPES
// =============================================================================

/** Hard design lock: ALL Riders, normal enemies, elites, mini-bosses, and chapter bosses share 100% neutral idle height. */
export const UNIVERSAL_MONSTER_SCALE_RATIO = 1.0 as const;

export type MonsterCombatRoleId =
  | 'FIGHTER'
  | 'ASSASSIN'
  | 'TANK'
  | 'SUPPORT'
  | 'MINI_BOSS'
  | 'CHAPTER_BOSS';

export type MonsterArchetypeKey =
  | 'ancient_grunt'
  | 'mantis_stalker'
  | 'beetle_guardian'
  | 'moth_shaman'
  | 'bat_monster'
  | 'spider_boss';

export type MonsterAssetRegistryStatus = 'approved' | 'temporary_placeholder';

export interface MonsterStatMultipliers {
  readonly hp: number;
  readonly attack: number;
  readonly defense: number;
  readonly speed: number;
}

export interface MonsterPortraitCropMetadata {
  readonly columns: 4;
  readonly rows: 4;
  /** 1-based neutral idle frame used for Turn Order portrait crop. */
  readonly frameIndex: 1;
  /** Horizontal focal point percentage inside Pose 1 cell (0..100). */
  readonly cropX: number;
  /** Vertical focal point percentage inside Pose 1 cell (0..100). */
  readonly cropY: number;
  /** Controlled zoom scale isolating monster face & upper body inside portrait frame. */
  readonly cropScale: number;
}

export interface MonsterAssetRegistryEntry {
  readonly archetypeId: MonsterArchetypeKey;
  readonly canonicalEnemyId: string | null;
  readonly displayName: string;
  readonly roleId: MonsterCombatRoleId;
  readonly assetStatus: MonsterAssetRegistryStatus;
  readonly targetHeightRatio: 1.0;
  readonly facing: 'left';
  readonly columns: 4;
  readonly rows: 4;
  readonly totalPoses: 16;
  readonly frameMapping: Readonly<{
    readonly idle: readonly [1, 2];
    readonly run: readonly [3, 4];
    readonly basicAttack: readonly [5, 6, 7, 8];
    readonly activeSkill: readonly [9, 10, 11];
    readonly hitReaction: readonly [12];
    readonly ultimate: readonly [13, 14, 15];
    readonly defeat: readonly [16];
  }>;
  readonly spriteSheetAsset: string | null;
  readonly portraitAsset: string | null;
  /** Controlled Pose 1 face/upper-body crop metadata used when no standalone portrait PNG exists. */
  readonly portraitCrop: MonsterPortraitCropMetadata;
  readonly notes: string;
}

// =============================================================================
// PRELIMINARY STAT ARCHITECTURE (PHASE 05.9-B SECTION 4)
// Relative to Ancient Grunt = 100% / 100% / 100% / 100%
// =============================================================================

export const ANCIENT_GRUNT_BASELINE_STATS: Readonly<CombatStats> = Object.freeze({
  hp: 980,
  attack: 86,
  defense: 72,
  speed: 80,
  criticalRate: 5,
  criticalDamage: 150,
  effectHitRate: 0,
  effectResistance: 8,
  blockRate: 6,
  healingBonus: 0,
});

export const MONSTER_ROLE_BY_ARCHETYPE: Readonly<
  Record<MonsterArchetypeKey, MonsterCombatRoleId>
> = Object.freeze({
  ancient_grunt: 'FIGHTER',
  mantis_stalker: 'ASSASSIN',
  beetle_guardian: 'TANK',
  moth_shaman: 'SUPPORT',
  bat_monster: 'MINI_BOSS',
  spider_boss: 'CHAPTER_BOSS',
});

export const MONSTER_STAT_MULTIPLIERS: Readonly<
  Record<MonsterArchetypeKey, MonsterStatMultipliers>
> = Object.freeze({
  ancient_grunt: Object.freeze({ hp: 1.0, attack: 1.0, defense: 1.0, speed: 1.0 }),
  mantis_stalker: Object.freeze({ hp: 0.78, attack: 1.15, defense: 0.75, speed: 1.35 }),
  beetle_guardian: Object.freeze({ hp: 1.45, attack: 0.85, defense: 1.45, speed: 0.75 }),
  moth_shaman: Object.freeze({ hp: 0.9, attack: 0.8, defense: 0.9, speed: 1.15 }),
  bat_monster: Object.freeze({ hp: 2.0, attack: 1.2, defense: 1.05, speed: 1.25 }),
  spider_boss: Object.freeze({ hp: 3.0, attack: 1.3, defense: 1.2, speed: 0.95 }),
});

const MONSTER_SECONDARY_STATS: Readonly<
  Record<
    MonsterArchetypeKey,
    Pick<
      CombatStats,
      'criticalRate' | 'criticalDamage' | 'effectHitRate' | 'effectResistance' | 'blockRate' | 'healingBonus'
    >
  >
> = Object.freeze({
  ancient_grunt: Object.freeze({
    criticalRate: 5,
    criticalDamage: 150,
    effectHitRate: 0,
    effectResistance: 8,
    blockRate: 6,
    healingBonus: 0,
  }),
  mantis_stalker: Object.freeze({
    criticalRate: 14,
    criticalDamage: 155,
    effectHitRate: 8,
    effectResistance: 4,
    blockRate: 0,
    healingBonus: 0,
  }),
  beetle_guardian: Object.freeze({
    criticalRate: 5,
    criticalDamage: 150,
    effectHitRate: 0,
    effectResistance: 14,
    blockRate: 16,
    healingBonus: 0,
  }),
  moth_shaman: Object.freeze({
    criticalRate: 6,
    criticalDamage: 150,
    effectHitRate: 10,
    effectResistance: 12,
    blockRate: 4,
    healingBonus: 12,
  }),
  bat_monster: Object.freeze({
    criticalRate: 12,
    criticalDamage: 155,
    effectHitRate: 10,
    effectResistance: 16,
    blockRate: 10,
    healingBonus: 0,
  }),
  spider_boss: Object.freeze({
    criticalRate: 14,
    criticalDamage: 160,
    effectHitRate: 14,
    effectResistance: 22,
    blockRate: 14,
    healingBonus: 0,
  }),
});

/**
 * Computes preliminary role-based base stats from Ancient Grunt baseline multipliers.
 * Preserves authoritative damage and SPD formulas (never modifies combat formulas).
 */
export function computeMonsterBaseStats(archetypeId: MonsterArchetypeKey): CombatStats {
  const m = MONSTER_STAT_MULTIPLIERS[archetypeId];
  const sec = MONSTER_SECONDARY_STATS[archetypeId];
  return {
    hp: Math.round(ANCIENT_GRUNT_BASELINE_STATS.hp * m.hp),
    attack: Math.round(ANCIENT_GRUNT_BASELINE_STATS.attack * m.attack),
    defense: Math.round(ANCIENT_GRUNT_BASELINE_STATS.defense * m.defense),
    speed: Math.round(ANCIENT_GRUNT_BASELINE_STATS.speed * m.speed),
    criticalRate: sec.criticalRate,
    criticalDamage: sec.criticalDamage,
    effectHitRate: sec.effectHitRate,
    effectResistance: sec.effectResistance,
    blockRate: sec.blockRate,
    healingBonus: sec.healingBonus,
  };
}

// =============================================================================
// AUTHORITATIVE COOLDOWN CONVERSION (OWNER-TURN EQUIVALENTS -> SIMULATION SEC)
// Uses the existing SPD scheduler constant: Action Interval = 300_000 / SPD ms
// Formula: seconds = round((ownerTurns * 300) / baseSpeed, 2)
// =============================================================================

export const MONSTER_ACTION_INTERVAL_CONSTANT = 300 as const;

export function convertOwnerTurnsToCooldownSeconds(
  ownerTurnEquivalents: number,
  baseSpeed: number
): number {
  const safeSpd = Math.max(1, baseSpeed);
  return Math.round(((ownerTurnEquivalents * MONSTER_ACTION_INTERVAL_CONSTANT) / safeSpd) * 100) / 100;
}

export interface MonsterCooldownConversionRecord {
  readonly archetypeId: MonsterArchetypeKey;
  readonly skillId: string;
  readonly slotKey: 'activeSkill' | 'ultimateSkill';
  readonly baseSpeed: number;
  readonly ownerActionIntervalSeconds: number;
  readonly targetOwnerTurns: number;
  readonly cooldownSeconds: number;
  readonly cooldownMs: number;
  readonly initialOwnerTurns: number;
  readonly initialCooldownSeconds: number;
}

function makeCooldownConversion(
  archetypeId: MonsterArchetypeKey,
  skillId: string,
  slotKey: 'activeSkill' | 'ultimateSkill',
  targetOwnerTurns: number,
  initialOwnerTurns: number
): MonsterCooldownConversionRecord {
  const baseSpeed = computeMonsterBaseStats(archetypeId).speed;
  const intervalSec = Math.round((MONSTER_ACTION_INTERVAL_CONSTANT / baseSpeed) * 100) / 100;
  const cooldownSeconds = convertOwnerTurnsToCooldownSeconds(targetOwnerTurns, baseSpeed);
  const initialCooldownSeconds = convertOwnerTurnsToCooldownSeconds(initialOwnerTurns, baseSpeed);
  return Object.freeze({
    archetypeId,
    skillId,
    slotKey,
    baseSpeed,
    ownerActionIntervalSeconds: intervalSec,
    targetOwnerTurns,
    cooldownSeconds,
    cooldownMs: Math.round(cooldownSeconds * 1000),
    initialOwnerTurns,
    initialCooldownSeconds,
  });
}

// =============================================================================
// AUTHORITATIVE MONSTER SKILL DEFINITIONS (BALANCE V1.0 — PHASE 05.9-E)
// Isolated from SKILL_DATABASE (preserves exactly 80 Rider skill records).
// Every effect strictly uses supported authoritative effectType & StatusId values.
// =============================================================================

export const MONSTER_SKILL_IDS = Object.freeze({
  ancient_grunt: Object.freeze({
    basicAttack: 'monster_grunt_savage_claw',
    activeSkill: 'monster_grunt_ancient_strike',
    ultimateSkill: null,
    passiveSkill: 'monster_grunt_primal_instinct',
  }),
  mantis_stalker: Object.freeze({
    basicAttack: 'monster_mantis_swift_slash',
    activeSkill: 'monster_mantis_phantom_slice',
    ultimateSkill: null,
    passiveSkill: 'monster_mantis_predator_instinct',
  }),
  beetle_guardian: Object.freeze({
    basicAttack: 'monster_beetle_heavy_blow',
    activeSkill: 'monster_beetle_iron_shell',
    ultimateSkill: null,
    passiveSkill: 'monster_beetle_fortified_armor',
  }),
  moth_shaman: Object.freeze({
    basicAttack: 'monster_moth_mystic_dust',
    activeSkill: 'monster_moth_ancient_blessing',
    ultimateSkill: null,
    passiveSkill: 'monster_moth_moonlit_aura',
  }),
  bat_monster: Object.freeze({
    basicAttack: 'monster_bat_night_claw',
    activeSkill: 'monster_bat_sonic_wave',
    ultimateSkill: 'monster_bat_nightfall_assault',
    passiveSkill: 'monster_bat_night_hunter',
  }),
  spider_boss: Object.freeze({
    basicAttack: 'monster_spider_venom_claw',
    activeSkill: 'monster_spider_ancient_web',
    ultimateSkill: 'monster_spider_abyssal_web_assault',
    passiveSkill: 'monster_spider_ancient_predator',
  }),
} as const satisfies Readonly<Record<MonsterArchetypeKey, MonsterSkillIdRefs>>);

function makeMonsterSkill(def: SkillDefinition): SkillDefinition {
  return Object.freeze({
    ...def,
    effects: Object.freeze(def.effects.map((e) => Object.freeze({ ...e }))),
    activationConditions: Object.freeze([...def.activationConditions]),
  });
}

export const MONSTER_COOLDOWN_CONVERSIONS: Readonly<Record<string, MonsterCooldownConversionRecord>> = Object.freeze({
  [MONSTER_SKILL_IDS.ancient_grunt.activeSkill]: makeCooldownConversion('ancient_grunt', MONSTER_SKILL_IDS.ancient_grunt.activeSkill, 'activeSkill', 3, 1),
  [MONSTER_SKILL_IDS.mantis_stalker.activeSkill]: makeCooldownConversion('mantis_stalker', MONSTER_SKILL_IDS.mantis_stalker.activeSkill, 'activeSkill', 3, 1),
  [MONSTER_SKILL_IDS.beetle_guardian.activeSkill]: makeCooldownConversion('beetle_guardian', MONSTER_SKILL_IDS.beetle_guardian.activeSkill, 'activeSkill', 4, 1),
  [MONSTER_SKILL_IDS.moth_shaman.activeSkill]: makeCooldownConversion('moth_shaman', MONSTER_SKILL_IDS.moth_shaman.activeSkill, 'activeSkill', 4, 1),
  [MONSTER_SKILL_IDS.bat_monster.activeSkill]: makeCooldownConversion('bat_monster', MONSTER_SKILL_IDS.bat_monster.activeSkill, 'activeSkill', 3, 1),
  [MONSTER_SKILL_IDS.bat_monster.ultimateSkill]: makeCooldownConversion('bat_monster', MONSTER_SKILL_IDS.bat_monster.ultimateSkill, 'ultimateSkill', 6, 3),
  [MONSTER_SKILL_IDS.spider_boss.activeSkill]: makeCooldownConversion('spider_boss', MONSTER_SKILL_IDS.spider_boss.activeSkill, 'activeSkill', 4, 1),
  [MONSTER_SKILL_IDS.spider_boss.ultimateSkill]: makeCooldownConversion('spider_boss', MONSTER_SKILL_IDS.spider_boss.ultimateSkill, 'ultimateSkill', 7, 3),
});

export const MONSTER_SKILL_DATABASE: readonly SkillDefinition[] = Object.freeze([
  // ── ANCIENT GRUNT (Fighter | Base SPD 80 | Interval 3.75s) ─────────────────
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.ancient_grunt.basicAttack,
    riderId: 'monster_archetype_ancient_grunt',
    formId: 'monster_base',
    skillName: 'Savage Claw',
    skillType: 'BASIC_ATTACK',
    description: 'Balanced melee claw strike dealing 100% ATK damage to one enemy.',
    iconAsset: null,
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        target: 'SINGLE_ENEMY',
        damageType: 'DIRECT',
        scalingStat: 'ATK',
        scalingMultiplier: 1.0,
        hitCount: 1,
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'CONFIRMED',
  }),
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.ancient_grunt.activeSkill,
    riderId: 'monster_archetype_ancient_grunt',
    formId: 'monster_base',
    skillName: 'Ancient Strike',
    skillType: 'ACTIVE_SKILL',
    description: 'Heavy melee blow dealing 145% ATK damage to one enemy.',
    iconAsset: null,
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: MONSTER_COOLDOWN_CONVERSIONS[MONSTER_SKILL_IDS.ancient_grunt.activeSkill].cooldownSeconds,
    initialCooldownSeconds: MONSTER_COOLDOWN_CONVERSIONS[MONSTER_SKILL_IDS.ancient_grunt.activeSkill].initialCooldownSeconds,
    effects: [
      {
        effectType: 'DAMAGE',
        target: 'SINGLE_ENEMY',
        damageType: 'DIRECT',
        scalingStat: 'ATK',
        scalingMultiplier: 1.45,
        hitCount: 1,
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'CONFIRMED',
  }),
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.ancient_grunt.passiveSkill,
    riderId: 'monster_archetype_ancient_grunt',
    formId: 'monster_base',
    skillName: 'Primal Instinct',
    skillType: 'PASSIVE_SKILL',
    description: 'Grants ATK +12% while current HP is at or below 35%. Non-stacking; removed when above 35%.',
    iconAsset: null,
    targetType: 'SELF',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'MODIFY_STAT',
        target: 'SELF',
        modifierCategory: 'ATK_UP',
        flatValue: 12,
        stackLimit: 1,
        activationCondition: 'HP <= 35%',
        note: 'Conditional non-stacking ATK +12% while HP <= 35% (Balance V1.0).',
      },
    ],
    passiveTrigger: 'ON_HP_THRESHOLD',
    activationConditions: ['HP_LTE_35_PERCENT'],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'CONFIRMED',
  }),

  // ── MANTIS STALKER (Assassin | Base SPD 108 | Interval 2.78s) ──────────────
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.mantis_stalker.basicAttack,
    riderId: 'monster_archetype_mantis_stalker',
    formId: 'monster_base',
    skillName: 'Swift Slash',
    skillType: 'BASIC_ATTACK',
    description: 'Quick single-target melee slash dealing 95% ATK damage.',
    iconAsset: null,
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        target: 'SINGLE_ENEMY',
        damageType: 'DIRECT',
        scalingStat: 'ATK',
        scalingMultiplier: 0.95,
        hitCount: 1,
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'CONFIRMED',
  }),
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.mantis_stalker.activeSkill,
    riderId: 'monster_archetype_mantis_stalker',
    formId: 'monster_base',
    skillName: 'Phantom Slice',
    skillType: 'ACTIVE_SKILL',
    description: 'Three rapid melee hits dealing 50% ATK each (150% total) to one enemy. Stops remaining hits if target dies.',
    iconAsset: null,
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: MONSTER_COOLDOWN_CONVERSIONS[MONSTER_SKILL_IDS.mantis_stalker.activeSkill].cooldownSeconds,
    initialCooldownSeconds: MONSTER_COOLDOWN_CONVERSIONS[MONSTER_SKILL_IDS.mantis_stalker.activeSkill].initialCooldownSeconds,
    effects: [
      {
        effectType: 'DAMAGE',
        target: 'SINGLE_ENEMY',
        damageType: 'DIRECT',
        scalingStat: 'ATK',
        scalingMultiplier: 0.5,
        hitCount: 3,
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'CONFIRMED',
  }),
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.mantis_stalker.passiveSkill,
    riderId: 'monster_archetype_mantis_stalker',
    formId: 'monster_base',
    skillName: 'Predator Instinct',
    skillType: 'PASSIVE_SKILL',
    description: 'Grants SPD +10% while current HP is above 70%. Non-stacking; removed at or below 70%.',
    iconAsset: null,
    targetType: 'SELF',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'MODIFY_STAT',
        target: 'SELF',
        modifierCategory: 'SPD_UP',
        flatValue: 10,
        stackLimit: 1,
        activationCondition: 'HP > 70%',
        note: 'Conditional non-stacking SPD +10% while HP > 70% via authoritative SPD recalculation (Balance V1.0).',
      },
    ],
    passiveTrigger: 'ON_HP_THRESHOLD',
    activationConditions: ['HP_GT_70_PERCENT'],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'CONFIRMED',
  }),

  // ── BEETLE GUARDIAN (Tank | Base SPD 60 | Interval 5.00s) ──────────────────
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.beetle_guardian.basicAttack,
    riderId: 'monster_archetype_beetle_guardian',
    formId: 'monster_base',
    skillName: 'Heavy Blow',
    skillType: 'BASIC_ATTACK',
    description: 'Sturdy armored melee bash dealing 100% ATK damage to one enemy.',
    iconAsset: null,
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        target: 'SINGLE_ENEMY',
        damageType: 'DIRECT',
        scalingStat: 'ATK',
        scalingMultiplier: 1.0,
        hitCount: 1,
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'CONFIRMED',
  }),
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.beetle_guardian.activeSkill,
    riderId: 'monster_archetype_beetle_guardian',
    formId: 'monster_base',
    skillName: 'Iron Shell',
    skillType: 'ACTIVE_SKILL',
    description: 'Grants self a Shield equal to 18% of Max HP for 2 owner-turn equivalents (10s). Non-stacking refresh.',
    iconAsset: null,
    targetType: 'SELF',
    cooldownSeconds: MONSTER_COOLDOWN_CONVERSIONS[MONSTER_SKILL_IDS.beetle_guardian.activeSkill].cooldownSeconds,
    initialCooldownSeconds: MONSTER_COOLDOWN_CONVERSIONS[MONSTER_SKILL_IDS.beetle_guardian.activeSkill].initialCooldownSeconds,
    effects: [
      {
        effectType: 'SHIELD',
        target: 'SELF',
        statusEffectId: 'SHIELD',
        scalingStat: 'HP',
        scalingSource: 'CASTER_MAX_HP',
        scalingMultiplier: 0.18,
        durationSeconds: convertOwnerTurnsToCooldownSeconds(2, computeMonsterBaseStats('beetle_guardian').speed),
        activationProbability: 100,
        note: 'Duration 2 owner-turn eq converted at Beetle base SPD 60 -> 10.0s.',
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'CONFIRMED',
  }),
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.beetle_guardian.passiveSkill,
    riderId: 'monster_archetype_beetle_guardian',
    formId: 'monster_base',
    skillName: 'Fortified Armor',
    skillType: 'PASSIVE_SKILL',
    description: 'Reduces incoming damage by 8% while alive.',
    iconAsset: null,
    targetType: 'SELF',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'MODIFY_STAT',
        target: 'SELF',
        modifierCategory: 'DAMAGE_RECEIVED_REDUCTION',
        flatValue: 8,
        stackLimit: 1,
        note: 'Single-source 8% incoming damage reduction via DAMAGE_TAKEN_REDUCTION (Balance V1.0).',
      },
    ],
    passiveTrigger: 'WHILE_SOURCE_ALIVE',
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'CONFIRMED',
  }),

  // ── MOTH SHAMAN (Support | Base SPD 92 | Interval 3.26s) ───────────────────
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.moth_shaman.basicAttack,
    riderId: 'monster_archetype_moth_shaman',
    formId: 'monster_base',
    skillName: 'Mystic Dust',
    skillType: 'BASIC_ATTACK',
    description: 'Ranged spore bolt dealing 85% ATK damage to one enemy.',
    iconAsset: null,
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        target: 'SINGLE_ENEMY',
        damageType: 'DIRECT',
        scalingStat: 'ATK',
        scalingMultiplier: 0.85,
        hitCount: 1,
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'CONFIRMED',
  }),
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.moth_shaman.activeSkill,
    riderId: 'monster_archetype_moth_shaman',
    formId: 'monster_base',
    skillName: 'Ancient Blessing',
    skillType: 'ACTIVE_SKILL',
    description: "Heals one eligible living ally for 12% of the target's Max HP (clamped to missing HP).",
    iconAsset: null,
    targetType: 'LOWEST_HP_ALLY',
    cooldownSeconds: MONSTER_COOLDOWN_CONVERSIONS[MONSTER_SKILL_IDS.moth_shaman.activeSkill].cooldownSeconds,
    initialCooldownSeconds: MONSTER_COOLDOWN_CONVERSIONS[MONSTER_SKILL_IDS.moth_shaman.activeSkill].initialCooldownSeconds,
    effects: [
      {
        effectType: 'HEAL',
        target: 'LOWEST_HP_ALLY',
        scalingStat: 'HP',
        scalingSource: 'RECIPIENT_MAX_HP',
        scalingMultiplier: 0.12,
        livingTargetsOnly: true,
        noRevive: true,
        lowestHpMode: 'HP_RATIO',
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'CONFIRMED',
  }),
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.moth_shaman.passiveSkill,
    riderId: 'monster_archetype_moth_shaman',
    formId: 'monster_base',
    skillName: 'Moonlit Aura',
    skillType: 'PASSIVE_SKILL',
    description: 'Grants DEF +6% to other living allied units while Moth Shaman remains alive. Multiple auras do not stack.',
    iconAsset: null,
    targetType: 'ALL_ALLIES',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'TEAM_AURA',
        target: 'ALL_ALLIES',
        modifierCategory: 'DEF_UP',
        flatValue: 6,
        stackLimit: 1,
        includeCaster: false,
        excludeCaster: true,
        auraSourceBound: true,
        livingTargetsOnly: true,
        note: 'Non-stacking shared team aura excluding caster; removed when last Moth Shaman dies (Balance V1.0).',
      },
    ],
    passiveTrigger: 'WHILE_SOURCE_ALIVE',
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'CONFIRMED',
  }),

  // ── BAT MONSTER (Mini Boss | Base SPD 100 | Interval 3.00s) ────────────────
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.bat_monster.basicAttack,
    riderId: 'ch01_02_w2_shield',
    formId: 'monster_base',
    skillName: 'Night Claw',
    skillType: 'BASIC_ATTACK',
    description: 'Nocturnal melee slash dealing 110% ATK damage to one enemy.',
    iconAsset: null,
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        target: 'SINGLE_ENEMY',
        damageType: 'DIRECT',
        scalingStat: 'ATK',
        scalingMultiplier: 1.1,
        hitCount: 1,
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'CONFIRMED',
  }),
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.bat_monster.activeSkill,
    riderId: 'ch01_02_w2_shield',
    formId: 'monster_base',
    skillName: 'Sonic Wave',
    skillType: 'ACTIVE_SKILL',
    description: 'Ranged sonic shriek dealing 125% ATK damage to one enemy.',
    iconAsset: null,
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: MONSTER_COOLDOWN_CONVERSIONS[MONSTER_SKILL_IDS.bat_monster.activeSkill].cooldownSeconds,
    initialCooldownSeconds: MONSTER_COOLDOWN_CONVERSIONS[MONSTER_SKILL_IDS.bat_monster.activeSkill].initialCooldownSeconds,
    effects: [
      {
        effectType: 'DAMAGE',
        target: 'SINGLE_ENEMY',
        damageType: 'DIRECT',
        scalingStat: 'ATK',
        scalingMultiplier: 1.25,
        hitCount: 1,
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'CONFIRMED',
  }),
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.bat_monster.ultimateSkill,
    riderId: 'ch01_02_w2_shield',
    formId: 'monster_base',
    skillName: 'Nightfall Assault',
    skillType: 'ULTIMATE_SKILL',
    description: 'Aerial cinematic assault dealing 220% ATK damage to one enemy.',
    iconAsset: null,
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: MONSTER_COOLDOWN_CONVERSIONS[MONSTER_SKILL_IDS.bat_monster.ultimateSkill].cooldownSeconds,
    initialCooldownSeconds: MONSTER_COOLDOWN_CONVERSIONS[MONSTER_SKILL_IDS.bat_monster.ultimateSkill].initialCooldownSeconds,
    effects: [
      {
        effectType: 'DAMAGE',
        target: 'SINGLE_ENEMY',
        damageType: 'DIRECT',
        scalingStat: 'ATK',
        scalingMultiplier: 2.2,
        hitCount: 1,
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'CONFIRMED',
  }),
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.bat_monster.passiveSkill,
    riderId: 'ch01_02_w2_shield',
    formId: 'monster_base',
    skillName: 'Night Hunter',
    skillType: 'PASSIVE_SKILL',
    description: 'After successfully using its Active Skill, grants SPD +8% for 2 owner actions. Refreshes without stacking.',
    iconAsset: null,
    targetType: 'SELF',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'APPLY_BUFF',
        target: 'SELF',
        statusEffectId: 'SPD_UP',
        flatValue: 8,
        activationProbability: 100,
        durationActions: 2,
        durationSeconds: convertOwnerTurnsToCooldownSeconds(2, computeMonsterBaseStats('bat_monster').speed),
        stackLimit: 1,
        note: 'Triggered strictly on completed activeSkill; ACTIONS duration = 2 owner turns (Balance V1.0).',
      },
    ],
    passiveTrigger: 'AFTER_SKILL_USE',
    activationConditions: ['ACTIVE_SKILL_COMPLETED'],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'CONFIRMED',
  }),

  // ── SPIDER BOSS (Chapter Boss | Base SPD 76 | Interval 3.95s) ──────────────
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.spider_boss.basicAttack,
    riderId: 'ch01_03_boss_sanctum_warden',
    formId: 'monster_base',
    skillName: 'Venom Claw',
    skillType: 'BASIC_ATTACK',
    description: 'Vicious melee strike dealing 110% ATK damage to one enemy.',
    iconAsset: null,
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        target: 'SINGLE_ENEMY',
        damageType: 'DIRECT',
        scalingStat: 'ATK',
        scalingMultiplier: 1.1,
        hitCount: 1,
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'CONFIRMED',
  }),
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.spider_boss.activeSkill,
    riderId: 'ch01_03_boss_sanctum_warden',
    formId: 'monster_base',
    skillName: 'Ancient Web',
    skillType: 'ACTIVE_SKILL',
    description: 'Snaring web strike dealing 110% ATK damage to one enemy and reducing SPD by 15% for 2 target actions.',
    iconAsset: null,
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: MONSTER_COOLDOWN_CONVERSIONS[MONSTER_SKILL_IDS.spider_boss.activeSkill].cooldownSeconds,
    initialCooldownSeconds: MONSTER_COOLDOWN_CONVERSIONS[MONSTER_SKILL_IDS.spider_boss.activeSkill].initialCooldownSeconds,
    effects: [
      {
        effectType: 'DAMAGE',
        target: 'SINGLE_ENEMY',
        damageType: 'DIRECT',
        scalingStat: 'ATK',
        scalingMultiplier: 1.1,
        hitCount: 1,
      },
      {
        effectType: 'APPLY_DEBUFF',
        target: 'SINGLE_ENEMY',
        statusEffectId: 'SLOW',
        flatValue: 15,
        activationProbability: 100,
        durationActions: 2,
        stackLimit: 1,
        appliesAfterDamage: true,
        note: 'Uses authoritative EHR/ERes check and ACTIONS duration (2 target actions).',
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'CONFIRMED',
  }),
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.spider_boss.ultimateSkill,
    riderId: 'ch01_03_boss_sanctum_warden',
    formId: 'monster_base',
    skillName: 'Abyssal Web Assault',
    skillType: 'ULTIMATE_SKILL',
    description: 'Chapter boss barrage dealing 150% ATK damage to all living enemies.',
    iconAsset: null,
    targetType: 'ALL_ENEMIES',
    cooldownSeconds: MONSTER_COOLDOWN_CONVERSIONS[MONSTER_SKILL_IDS.spider_boss.ultimateSkill].cooldownSeconds,
    initialCooldownSeconds: MONSTER_COOLDOWN_CONVERSIONS[MONSTER_SKILL_IDS.spider_boss.ultimateSkill].initialCooldownSeconds,
    effects: [
      {
        effectType: 'DAMAGE',
        target: 'ALL_ENEMIES',
        damageType: 'DIRECT',
        scalingStat: 'ATK',
        scalingMultiplier: 1.5,
        hitCount: 1,
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'CONFIRMED',
  }),
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.spider_boss.passiveSkill,
    riderId: 'ch01_03_boss_sanctum_warden',
    formId: 'monster_base',
    skillName: 'Ancient Predator',
    skillType: 'PASSIVE_SKILL',
    description: 'Grants ATK +12% while current HP is at or below 45%. Non-stacking; removed when above 45%.',
    iconAsset: null,
    targetType: 'SELF',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'MODIFY_STAT',
        target: 'SELF',
        modifierCategory: 'ATK_UP',
        flatValue: 12,
        stackLimit: 1,
        activationCondition: 'HP <= 45%',
        note: 'Conditional non-stacking ATK +12% while HP <= 45% (Balance V1.0).',
      },
    ],
    passiveTrigger: 'ON_HP_THRESHOLD',
    activationConditions: ['HP_LTE_45_PERCENT'],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'CONFIRMED',
  }),
]);

export const MONSTER_SKILL_BY_ID: Readonly<Record<string, SkillDefinition>> = Object.freeze(
  MONSTER_SKILL_DATABASE.reduce<Record<string, SkillDefinition>>((acc, skill) => {
    acc[skill.skillId] = skill;
    return acc;
  }, {})
);

export function getMonsterSkillById(
  skillId: string | null | undefined
): SkillDefinition | null {
  if (!skillId) return null;
  return MONSTER_SKILL_BY_ID[skillId] ?? null;
}

/**
 * Builds an authoritative-compatible `ResolvedSkillData` snapshot for a monster
 * skill so `skillExecutionService.resolveUnitSkillForExecution` executes it
 * through the exact same combat, cooldown, targeting, and status pipelines
 * as player Rider skills without mutating `SKILL_DATABASE`.
 */
export function buildResolvedMonsterSkill(
  skill: SkillDefinition,
  slotKey: SkillSlotKey
): ResolvedSkillData {
  return Object.freeze({
    skillId: skill.skillId,
    skillName: skill.skillName,
    skillType: skill.skillType,
    slotKey,
    collectibleId: skill.riderId,
    baseRiderId: skill.riderId,
    formId: skill.formId,
    inheritsFromParent: false,
    isIndependentVariant: false,
    skillLevel: 1,
    starLevel: 0,
    gameMode: 'pve' as const,
    growthRateForSlot: 0,
    originalSkill: skill,
    originalParameters: Object.freeze({}),
    awakenedParameters: Object.freeze({}),
    scaledParameters: Object.freeze({}),
    parameterEntries: Object.freeze([]),
    protectedParameters: Object.freeze({}),
    appliedAwakenings: Object.freeze([]),
    conditionalEffects: Object.freeze([]),
    conditionalScalingParameters: Object.freeze([]),
    scalingMappingStatus: 'PENDING' as const,
    combatImplementationStatus: 'BASE_ONLY' as const,
    hasAnyAwakeningOverride: false,
    hasAnyConditionalEffect: false,
    hasAnyScalingImprovement: false,
  });
}

// =============================================================================
// UNIVERSAL 4×4 16-POSE MONSTER ASSET REGISTRY METADATA (SECTION 10)
// =============================================================================

const STANDARD_FRAME_MAPPING = Object.freeze({
  idle: [1, 2] as const,
  run: [3, 4] as const,
  basicAttack: [5, 6, 7, 8] as const,
  activeSkill: [9, 10, 11] as const,
  hitReaction: [12] as const,
  ultimate: [13, 14, 15] as const,
  defeat: [16] as const,
});

export const MONSTER_ASSET_REGISTRY_ENTRIES: Readonly<
  Record<MonsterArchetypeKey, MonsterAssetRegistryEntry>
> = Object.freeze({
  ancient_grunt: Object.freeze({
    archetypeId: 'ancient_grunt',
    canonicalEnemyId: null,
    displayName: 'Ancient Grunt',
    roleId: 'FIGHTER',
    assetStatus: 'approved',
    targetHeightRatio: UNIVERSAL_MONSTER_SCALE_RATIO,
    facing: 'left',
    columns: 4,
    rows: 4,
    totalPoses: 16,
    frameMapping: STANDARD_FRAME_MAPPING,
    spriteSheetAsset: '/assets/aistudio/1F58C159-D244-4E8A-B631-BFC8B63EE858_9376067b.png',
    portraitAsset: null,
    portraitCrop: Object.freeze({ columns: 4, rows: 4, frameIndex: 1, cropX: 50, cropY: 39, cropScale: 2.0 }),
    notes: 'Approved 1024×1024 RGBA 4×4 master sprite sheet; normalized to Universal Character Scale = 100% (renderScale 0.998).',
  }),
  mantis_stalker: Object.freeze({
    archetypeId: 'mantis_stalker',
    canonicalEnemyId: null,
    displayName: 'Mantis Stalker',
    roleId: 'ASSASSIN',
    assetStatus: 'approved',
    targetHeightRatio: UNIVERSAL_MONSTER_SCALE_RATIO,
    facing: 'left',
    columns: 4,
    rows: 4,
    totalPoses: 16,
    frameMapping: STANDARD_FRAME_MAPPING,
    spriteSheetAsset: '/assets/aistudio/D8665D94-3E9E-403A-AF29-9C342B0B4413_d1f979ab.png',
    portraitAsset: null,
    portraitCrop: Object.freeze({ columns: 4, rows: 4, frameIndex: 1, cropX: 47, cropY: 38, cropScale: 2.05 }),
    notes: 'Approved 1024×1024 RGBA 4×4 master sprite sheet (dual curved forearm blades intact across all 16 poses); normalized to 100% (renderScale 0.955).',
  }),
  beetle_guardian: Object.freeze({
    archetypeId: 'beetle_guardian',
    canonicalEnemyId: null,
    displayName: 'Beetle Guardian',
    roleId: 'TANK',
    assetStatus: 'approved',
    targetHeightRatio: UNIVERSAL_MONSTER_SCALE_RATIO,
    facing: 'left',
    columns: 4,
    rows: 4,
    totalPoses: 16,
    frameMapping: STANDARD_FRAME_MAPPING,
    spriteSheetAsset: '/assets/aistudio/1D32A616-15C4-4456-A6AA-E55A7D8ADEE0_6cf6aa44.png',
    portraitAsset: null,
    portraitCrop: Object.freeze({ columns: 4, rows: 4, frameIndex: 1, cropX: 49, cropY: 35, cropScale: 1.95 }),
    notes: 'Approved 1024×1024 RGBA 4×4 master sprite sheet; normalized to Universal Character Scale = 100% (renderScale 0.900).',
  }),
  moth_shaman: Object.freeze({
    archetypeId: 'moth_shaman',
    canonicalEnemyId: null,
    displayName: 'Moth Shaman',
    roleId: 'SUPPORT',
    assetStatus: 'approved',
    targetHeightRatio: UNIVERSAL_MONSTER_SCALE_RATIO,
    facing: 'left',
    columns: 4,
    rows: 4,
    totalPoses: 16,
    frameMapping: STANDARD_FRAME_MAPPING,
    spriteSheetAsset: '/assets/aistudio/8A4DD3BA-701A-4711-92CB-8DDA87817161_bf9d8f78.png',
    portraitAsset: null,
    portraitCrop: Object.freeze({ columns: 4, rows: 4, frameIndex: 1, cropX: 46, cropY: 34, cropScale: 1.95 }),
    notes: 'Approved 1024×1024 RGBA 4×4 master sprite sheet (stationary ranged/support caster); normalized to 100% (renderScale 0.942).',
  }),
  bat_monster: Object.freeze({
    archetypeId: 'bat_monster',
    canonicalEnemyId: 'ch01_02_w2_shield',
    displayName: 'Bat Monster',
    roleId: 'MINI_BOSS',
    assetStatus: 'approved',
    targetHeightRatio: UNIVERSAL_MONSTER_SCALE_RATIO,
    facing: 'left',
    columns: 4,
    rows: 4,
    totalPoses: 16,
    frameMapping: STANDARD_FRAME_MAPPING,
    spriteSheetAsset: '/assets/aistudio/A8550BAA-024E-4B40-8FE4-2A524769EB84_01e24f49.png',
    portraitAsset: '/assets/aistudio/21CF5E22-0C8D-475C-A015-D1037004DC14_637f7abe.png',
    portraitCrop: Object.freeze({ columns: 4, rows: 4, frameIndex: 1, cropX: 50, cropY: 30, cropScale: 1.9 }),
    notes: 'Approved 1024×1024 RGBA 4×4 master sprite sheet & portrait; normalized to Universal Character Scale = 100% (renderScale 0.888).',
  }),
  spider_boss: Object.freeze({
    archetypeId: 'spider_boss',
    canonicalEnemyId: 'ch01_03_boss_sanctum_warden',
    displayName: 'Spider Boss',
    roleId: 'CHAPTER_BOSS',
    assetStatus: 'approved',
    targetHeightRatio: UNIVERSAL_MONSTER_SCALE_RATIO,
    facing: 'left',
    columns: 4,
    rows: 4,
    totalPoses: 16,
    frameMapping: STANDARD_FRAME_MAPPING,
    spriteSheetAsset: '/assets/aistudio/8B47A5CA-D7A0-4F3B-B26E-5003FEB4A5B4_bb5c1ba6.png',
    portraitAsset: '/assets/aistudio/050B7477-EF0A-400C-9637-910C6000501D_90c39a43.png',
    portraitCrop: Object.freeze({ columns: 4, rows: 4, frameIndex: 1, cropX: 50, cropY: 32, cropScale: 1.9 }),
    notes: 'Approved 1024×1024 RGBA 4×4 master sprite sheet & portrait; normalized to Universal Character Scale = 100% (renderScale 0.876).',
  }),
});

/**
 * Single authoritative lookup resolving a monster asset registry entry from a
 * combat instance's `riderId`/enemyId or sprite sheet path.
 * Preserves battle instance ID separation (never mutates instance identities).
 */
export function resolveMonsterAssetEntry(
  enemyId: string | null | undefined,
  spriteAsset?: string | null | undefined
): MonsterAssetRegistryEntry | null {
  if (!enemyId && !spriteAsset) return null;
  for (const entry of Object.values(MONSTER_ASSET_REGISTRY_ENTRIES)) {
    if (enemyId && (entry.canonicalEnemyId === enemyId || entry.archetypeId === enemyId)) {
      return entry;
    }
    if (spriteAsset && entry.spriteSheetAsset === spriteAsset) {
      return entry;
    }
  }
  if (enemyId) {
    const id = enemyId.toLowerCase();
    if (id.includes('spider')) return MONSTER_ASSET_REGISTRY_ENTRIES.spider_boss;
    if (id.includes('bat')) return MONSTER_ASSET_REGISTRY_ENTRIES.bat_monster;
    if (id.includes('mantis')) return MONSTER_ASSET_REGISTRY_ENTRIES.mantis_stalker;
    if (id.includes('beetle')) return MONSTER_ASSET_REGISTRY_ENTRIES.beetle_guardian;
    if (id.includes('moth')) return MONSTER_ASSET_REGISTRY_ENTRIES.moth_shaman;
    if (id.includes('grunt')) return MONSTER_ASSET_REGISTRY_ENTRIES.ancient_grunt;
  }
  return null;
}

// =============================================================================
// VALIDATION
// =============================================================================

const ALLOWED_MONSTER_EFFECT_TYPES: ReadonlySet<SkillEffectType> = new Set<SkillEffectType>([
  'DAMAGE',
  'HEAL',
  'SHIELD',
  'APPLY_BUFF',
  'APPLY_DEBUFF',
  'MODIFY_STAT',
  'TEAM_AURA',
]);

const ALLOWED_MONSTER_STATUS_IDS: ReadonlySet<StatusId> = new Set<StatusId>([
  'ATK_UP',
  'DEF_UP',
  'SPD_UP',
  'CRIT_RATE_UP',
  'SHIELD',
  'DAMAGE_REDUCTION',
  'BLEED',
  'SLOW',
  'ATK_DOWN',
  'DEF_DOWN',
]);

export interface MonsterDatabaseValidationIssue {
  readonly code: string;
  readonly targetId: string;
  readonly message: string;
}

export function validateMonsterDatabase(): readonly MonsterDatabaseValidationIssue[] {
  const issues: MonsterDatabaseValidationIssue[] = [];
  const seenSkillIds = new Set<string>();

  for (const skill of MONSTER_SKILL_DATABASE) {
    if (seenSkillIds.has(skill.skillId)) {
      issues.push({
        code: 'DUPLICATE_MONSTER_SKILL_ID',
        targetId: skill.skillId,
        message: `Duplicate monster skillId "${skill.skillId}".`,
      });
    }
    seenSkillIds.add(skill.skillId);

    if (skill.effects.length === 0) {
      issues.push({
        code: 'EMPTY_MONSTER_SKILL_EFFECTS',
        targetId: skill.skillId,
        message: `Monster skill "${skill.skillId}" has no effects.`,
      });
    }
    for (const eff of skill.effects) {
      if (!ALLOWED_MONSTER_EFFECT_TYPES.has(eff.effectType)) {
        issues.push({
          code: 'UNSUPPORTED_MONSTER_EFFECT',
          targetId: skill.skillId,
          message: `Monster skill "${skill.skillId}" uses unsupported effectType "${eff.effectType}".`,
        });
      }
      if (eff.statusEffectId && !ALLOWED_MONSTER_STATUS_IDS.has(eff.statusEffectId)) {
        issues.push({
          code: 'UNSUPPORTED_MONSTER_STATUS',
          targetId: skill.skillId,
          message: `Monster skill "${skill.skillId}" references unsupported status "${eff.statusEffectId}".`,
        });
      }
    }
    if (
      (skill.skillType === 'ACTIVE_SKILL' || skill.skillType === 'ULTIMATE_SKILL') &&
      (!skill.cooldownSeconds || skill.cooldownSeconds <= 0)
    ) {
      issues.push({
        code: 'MISSING_MONSTER_SKILL_COOLDOWN',
        targetId: skill.skillId,
        message: `Active/Ultimate monster skill "${skill.skillId}" must define a positive cooldown.`,
      });
    }
  }

  for (const [archetypeKey, refs] of Object.entries(MONSTER_SKILL_IDS) as [
    MonsterArchetypeKey,
    MonsterSkillIdRefs,
  ][]) {
    const assetEntry = MONSTER_ASSET_REGISTRY_ENTRIES[archetypeKey];
    if (assetEntry.targetHeightRatio !== 1.0) {
      issues.push({
        code: 'INVALID_UNIVERSAL_SCALE',
        targetId: archetypeKey,
        message: `Monster "${archetypeKey}" violates Universal Character Scale = 100%.`,
      });
    }
    for (const [slotKey, skillId] of Object.entries(refs) as [string, string | null][]) {
      if (skillId && !MONSTER_SKILL_BY_ID[skillId]) {
        issues.push({
          code: 'MISSING_MONSTER_SKILL_REF',
          targetId: `${archetypeKey}.${slotKey}`,
          message: `Missing monster skill "${skillId}".`,
        });
      }
    }
  }

  return issues;
}
