/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 05.9-B Authoritative Monster Role, Stat & Skill Registry
 *
 * Single authoritative source for Chapter 01 monster combat roles, preliminary
 * baseline-relative stat multipliers, monster skill definitions (kept strictly
 * separate from the 80 Rider skills in `SKILL_DATABASE`), and universal 4×4
 * monster sprite asset registry metadata.
 *
 * STRICT CONSTRAINTS:
 *  - Zero mutation of `SKILL_DATABASE` (Rider skills remain exactly 80).
 *  - Every monster skill binds exclusively to supported authoritative effectTypes
 *    and canonical status IDs from `skillDatabase.ts` / `effectRegistry.ts`.
 *  - Universal Character Scale = 100% (`targetHeightRatio = 1.0`) for all 6 monsters.
 *  - No new monster artwork is generated in this phase; 4 regular archetypes are
 *    explicitly marked `temporary_placeholder` pending Phase 05.9-C.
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
// AUTHORITATIVE MONSTER SKILL DEFINITIONS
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

export const MONSTER_SKILL_DATABASE: readonly SkillDefinition[] = Object.freeze([
  // ── ANCIENT GRUNT (Fighter) ────────────────────────────────────────────────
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
    developmentStatus: 'PROVISIONAL',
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
    cooldownSeconds: 14,
    initialCooldownSeconds: 4,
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
    developmentStatus: 'PROVISIONAL',
  }),
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.ancient_grunt.passiveSkill,
    riderId: 'monster_archetype_ancient_grunt',
    formId: 'monster_base',
    skillName: 'Primal Instinct',
    skillType: 'PASSIVE_SKILL',
    description: 'At battle start, grants self ATK Up (+10%) for 20s.',
    iconAsset: null,
    targetType: 'SELF',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'APPLY_BUFF',
        target: 'SELF',
        statusEffectId: 'ATK_UP',
        activationProbability: 100,
        durationSeconds: 20,
        stackLimit: 1,
        note: 'Compatible existing ATK_UP buff behavior (Phase 05.9-B).',
      },
    ],
    passiveTrigger: 'BATTLE_START',
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: 1,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  }),

  // ── MANTIS STALKER (Assassin) ──────────────────────────────────────────────
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.mantis_stalker.basicAttack,
    riderId: 'monster_archetype_mantis_stalker',
    formId: 'monster_base',
    skillName: 'Swift Slash',
    skillType: 'BASIC_ATTACK',
    description: 'Quick single-target slash dealing 100% ATK damage.',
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
    developmentStatus: 'PROVISIONAL',
  }),
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.mantis_stalker.activeSkill,
    riderId: 'monster_archetype_mantis_stalker',
    formId: 'monster_base',
    skillName: 'Phantom Slice',
    skillType: 'ACTIVE_SKILL',
    description: 'Two rapid slashes dealing 80% ATK each (160% total) with a 30% chance to inflict Bleed for 6s.',
    iconAsset: null,
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: 16,
    initialCooldownSeconds: 5,
    effects: [
      {
        effectType: 'DAMAGE',
        target: 'SINGLE_ENEMY',
        damageType: 'DIRECT',
        scalingStat: 'ATK',
        scalingMultiplier: 0.8,
        hitCount: 2,
      },
      {
        effectType: 'APPLY_DEBUFF',
        target: 'SINGLE_ENEMY',
        statusEffectId: 'BLEED',
        activationProbability: 30,
        durationSeconds: 6,
        stackLimit: 1,
        appliesAfterDamage: true,
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  }),
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.mantis_stalker.passiveSkill,
    riderId: 'monster_archetype_mantis_stalker',
    formId: 'monster_base',
    skillName: 'Predator Instinct',
    skillType: 'PASSIVE_SKILL',
    description: 'At battle start, grants self CRIT Rate Up for 20s.',
    iconAsset: null,
    targetType: 'SELF',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'APPLY_BUFF',
        target: 'SELF',
        statusEffectId: 'CRIT_RATE_UP',
        activationProbability: 100,
        durationSeconds: 20,
        stackLimit: 1,
        note: 'Compatible existing CRIT_RATE_UP buff behavior (Phase 05.9-B).',
      },
    ],
    passiveTrigger: 'BATTLE_START',
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: 1,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  }),

  // ── BEETLE GUARDIAN (Tank) ─────────────────────────────────────────────────
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.beetle_guardian.basicAttack,
    riderId: 'monster_archetype_beetle_guardian',
    formId: 'monster_base',
    skillName: 'Heavy Blow',
    skillType: 'BASIC_ATTACK',
    description: 'Sturdy armored bash dealing 100% ATK damage to one enemy.',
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
    developmentStatus: 'PROVISIONAL',
  }),
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.beetle_guardian.activeSkill,
    riderId: 'monster_archetype_beetle_guardian',
    formId: 'monster_base',
    skillName: 'Iron Shell',
    skillType: 'ACTIVE_SKILL',
    description: 'Grants self a Shield equal to 22% of Max HP and DEF Up for 8s.',
    iconAsset: null,
    targetType: 'SELF',
    cooldownSeconds: 18,
    initialCooldownSeconds: 4,
    effects: [
      {
        effectType: 'SHIELD',
        target: 'SELF',
        statusEffectId: 'SHIELD',
        scalingStat: 'HP',
        scalingMultiplier: 0.22,
        durationSeconds: 8,
        activationProbability: 100,
      },
      {
        effectType: 'APPLY_BUFF',
        target: 'SELF',
        statusEffectId: 'DEF_UP',
        durationSeconds: 8,
        activationProbability: 100,
        stackLimit: 1,
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  }),
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.beetle_guardian.passiveSkill,
    riderId: 'monster_archetype_beetle_guardian',
    formId: 'monster_base',
    skillName: 'Fortified Armor',
    skillType: 'PASSIVE_SKILL',
    description: 'At battle start, grants self Damage Reduction for 20s.',
    iconAsset: null,
    targetType: 'SELF',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'APPLY_BUFF',
        target: 'SELF',
        statusEffectId: 'DAMAGE_REDUCTION',
        activationProbability: 100,
        durationSeconds: 20,
        stackLimit: 1,
        note: 'Compatible existing DAMAGE_REDUCTION buff behavior (Phase 05.9-B).',
      },
    ],
    passiveTrigger: 'BATTLE_START',
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: 1,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  }),

  // ── MOTH SHAMAN (Support) ──────────────────────────────────────────────────
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.moth_shaman.basicAttack,
    riderId: 'monster_archetype_moth_shaman',
    formId: 'monster_base',
    skillName: 'Mystic Dust',
    skillType: 'BASIC_ATTACK',
    description: 'Ranged spore bolt dealing 95% ATK damage to one enemy.',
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
    developmentStatus: 'PROVISIONAL',
  }),
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.moth_shaman.activeSkill,
    riderId: 'monster_archetype_moth_shaman',
    formId: 'monster_base',
    skillName: 'Ancient Blessing',
    skillType: 'ACTIVE_SKILL',
    description: 'Heals the lowest-HP living ally for 22% of caster Max HP and grants ATK Up for 8s.',
    iconAsset: null,
    targetType: 'LOWEST_HP_ALLY',
    cooldownSeconds: 18,
    initialCooldownSeconds: 5,
    effects: [
      {
        effectType: 'HEAL',
        target: 'LOWEST_HP_ALLY',
        scalingStat: 'HP',
        scalingSource: 'CASTER_MAX_HP',
        scalingMultiplier: 0.22,
        livingTargetsOnly: true,
        noRevive: true,
        lowestHpMode: 'HP_RATIO',
      },
      {
        effectType: 'APPLY_BUFF',
        target: 'LOWEST_HP_ALLY',
        statusEffectId: 'ATK_UP',
        durationSeconds: 8,
        activationProbability: 100,
        stackLimit: 1,
        livingTargetsOnly: true,
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  }),
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.moth_shaman.passiveSkill,
    riderId: 'monster_archetype_moth_shaman',
    formId: 'monster_base',
    skillName: 'Moonlit Aura',
    skillType: 'PASSIVE_SKILL',
    description: 'At battle start, grants all living allies DEF Up for 15s.',
    iconAsset: null,
    targetType: 'ALL_ALLIES',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'APPLY_BUFF',
        target: 'ALL_ALLIES',
        statusEffectId: 'DEF_UP',
        activationProbability: 100,
        durationSeconds: 15,
        stackLimit: 1,
        livingTargetsOnly: true,
        note: 'Uses ON_BATTLE_START all-ally DEF_UP (non-stacking; avoids continuous aura drift).',
      },
    ],
    passiveTrigger: 'BATTLE_START',
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: 1,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  }),

  // ── BAT MONSTER (Mini Boss) ────────────────────────────────────────────────
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.bat_monster.basicAttack,
    riderId: 'ch01_02_w2_shield',
    formId: 'monster_base',
    skillName: 'Night Claw',
    skillType: 'BASIC_ATTACK',
    description: 'Fast nocturnal slash dealing 100% ATK damage to one enemy.',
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
    developmentStatus: 'PROVISIONAL',
  }),
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.bat_monster.activeSkill,
    riderId: 'ch01_02_w2_shield',
    formId: 'monster_base',
    skillName: 'Sonic Wave',
    skillType: 'ACTIVE_SKILL',
    description: 'Ranged sonic shriek hitting all enemies for 115% ATK with a 45% chance to inflict Slow for 6s.',
    iconAsset: null,
    targetType: 'ALL_ENEMIES',
    cooldownSeconds: 16,
    initialCooldownSeconds: 4,
    effects: [
      {
        effectType: 'DAMAGE',
        target: 'ALL_ENEMIES',
        damageType: 'DIRECT',
        scalingStat: 'ATK',
        scalingMultiplier: 1.15,
        hitCount: 1,
      },
      {
        effectType: 'APPLY_DEBUFF',
        target: 'ALL_ENEMIES',
        statusEffectId: 'SLOW',
        activationProbability: 45,
        durationSeconds: 6,
        stackLimit: 1,
        appliesAfterDamage: true,
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  }),
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.bat_monster.ultimateSkill,
    riderId: 'ch01_02_w2_shield',
    formId: 'monster_base',
    skillName: 'Nightfall Assault',
    skillType: 'ULTIMATE_SKILL',
    description: 'Aerial 3-hit swoop dealing 75% ATK per hit (225% total) and 55% chance to inflict ATK Down for 8s.',
    iconAsset: null,
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: 34,
    initialCooldownSeconds: 12,
    effects: [
      {
        effectType: 'DAMAGE',
        target: 'SINGLE_ENEMY',
        damageType: 'DIRECT',
        scalingStat: 'ATK',
        scalingMultiplier: 0.75,
        hitCount: 3,
      },
      {
        effectType: 'APPLY_DEBUFF',
        target: 'SINGLE_ENEMY',
        statusEffectId: 'ATK_DOWN',
        activationProbability: 55,
        durationSeconds: 8,
        stackLimit: 1,
        appliesAfterDamage: true,
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  }),
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.bat_monster.passiveSkill,
    riderId: 'ch01_02_w2_shield',
    formId: 'monster_base',
    skillName: 'Night Hunter',
    skillType: 'PASSIVE_SKILL',
    description: 'At battle start, grants self SPD Up for 20s.',
    iconAsset: null,
    targetType: 'SELF',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'APPLY_BUFF',
        target: 'SELF',
        statusEffectId: 'SPD_UP',
        activationProbability: 100,
        durationSeconds: 20,
        stackLimit: 1,
        note: 'Compatible existing SPD_UP buff behavior (Phase 05.9-B).',
      },
    ],
    passiveTrigger: 'BATTLE_START',
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: 1,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  }),

  // ── SPIDER BOSS (Chapter Boss) ─────────────────────────────────────────────
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.spider_boss.basicAttack,
    riderId: 'ch01_03_boss_sanctum_warden',
    formId: 'monster_base',
    skillName: 'Venom Claw',
    skillType: 'BASIC_ATTACK',
    description: 'Venomous strike dealing 105% ATK damage with a 40% chance to inflict Bleed for 6s.',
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
        scalingMultiplier: 1.05,
        hitCount: 1,
      },
      {
        effectType: 'APPLY_DEBUFF',
        target: 'SINGLE_ENEMY',
        statusEffectId: 'BLEED',
        activationProbability: 40,
        durationSeconds: 6,
        stackLimit: 1,
        appliesAfterDamage: true,
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  }),
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.spider_boss.activeSkill,
    riderId: 'ch01_03_boss_sanctum_warden',
    formId: 'monster_base',
    skillName: 'Ancient Web',
    skillType: 'ACTIVE_SKILL',
    description: 'Snaring web sweep hitting all enemies for 110% ATK with a 60% chance to inflict Slow for 8s.',
    iconAsset: null,
    targetType: 'ALL_ENEMIES',
    cooldownSeconds: 18,
    initialCooldownSeconds: 5,
    effects: [
      {
        effectType: 'DAMAGE',
        target: 'ALL_ENEMIES',
        damageType: 'DIRECT',
        scalingStat: 'ATK',
        scalingMultiplier: 1.1,
        hitCount: 1,
      },
      {
        effectType: 'APPLY_DEBUFF',
        target: 'ALL_ENEMIES',
        statusEffectId: 'SLOW',
        activationProbability: 60,
        durationSeconds: 8,
        stackLimit: 1,
        appliesAfterDamage: true,
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  }),
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.spider_boss.ultimateSkill,
    riderId: 'ch01_03_boss_sanctum_warden',
    formId: 'monster_base',
    skillName: 'Abyssal Web Assault',
    skillType: 'ULTIMATE_SKILL',
    description: 'Two-hit abyssal barrage across all enemies (92% ATK per hit, 184% total) with a 65% chance to inflict DEF Down for 8s.',
    iconAsset: null,
    targetType: 'ALL_ENEMIES',
    cooldownSeconds: 38,
    initialCooldownSeconds: 14,
    effects: [
      {
        effectType: 'DAMAGE',
        target: 'ALL_ENEMIES',
        damageType: 'DIRECT',
        scalingStat: 'ATK',
        scalingMultiplier: 0.92,
        hitCount: 2,
      },
      {
        effectType: 'APPLY_DEBUFF',
        target: 'ALL_ENEMIES',
        statusEffectId: 'DEF_DOWN',
        activationProbability: 65,
        durationSeconds: 8,
        stackLimit: 1,
        appliesAfterDamage: true,
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  }),
  makeMonsterSkill({
    skillId: MONSTER_SKILL_IDS.spider_boss.passiveSkill,
    riderId: 'ch01_03_boss_sanctum_warden',
    formId: 'monster_base',
    skillName: 'Ancient Predator',
    skillType: 'PASSIVE_SKILL',
    description: 'At battle start, grants self ATK Up for 25s.',
    iconAsset: null,
    targetType: 'SELF',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'APPLY_BUFF',
        target: 'SELF',
        statusEffectId: 'ATK_UP',
        activationProbability: 100,
        durationSeconds: 25,
        stackLimit: 1,
        note: 'Compatible existing ATK_UP buff behavior (Phase 05.9-B).',
      },
    ],
    passiveTrigger: 'BATTLE_START',
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: 1,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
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
    notes: 'Approved 4×4 master sprite sheet & portrait; normalized to Universal Character Scale = 100%.',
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
    notes: 'Approved 4×4 master sprite sheet & portrait; normalized to Universal Character Scale = 100%.',
  }),
});

// =============================================================================
// VALIDATION
// =============================================================================

const ALLOWED_MONSTER_EFFECT_TYPES: ReadonlySet<SkillEffectType> = new Set<SkillEffectType>([
  'DAMAGE',
  'HEAL',
  'SHIELD',
  'APPLY_BUFF',
  'APPLY_DEBUFF',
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
