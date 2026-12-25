/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Centralized Skill, Status Effect & Reservation Database (Phase 03.4.1–03.4.2)
 *
 * Authoritative single source of truth for:
 *  - Four-category Skill schema (BASIC_ATTACK, ACTIVE_SKILL, ULTIMATE_SKILL, PASSIVE_SKILL)
 *  - Reusable Target, Effect, and Passive Trigger metadata (declarative, zero functions)
 *  - Centralized Status Effect Database (10 Buffs + 11 Debuffs)
 *  - Heisei Rider Batch 01 complete skill sets (Kuuga, Agito, Ryuki, Faiz, Blade — 20 skills)
 *  - Three-Rider Team & Skill Reservation foundation (max 3 reservations, no Priority/Loop Queue)
 *
 * Removed combat concepts (NOT present in this schema):
 *  - Action Points (AP), Energy, Ultimate Energy gauges, Energy Recovery
 *  - Second Active Skill slot
 *  - Priority Queue, 10-slot Repeat Battle Queue, Loop Queue
 */

import type { TargetingConfig } from './combat/targeting/targetingTypes';

export type SkillType =
  | 'BASIC_ATTACK'
  | 'ACTIVE_SKILL'
  | 'ULTIMATE_SKILL'
  | 'PASSIVE_SKILL';

export type SkillSlotKey =
  | 'basicAttack'
  | 'activeSkill'
  | 'ultimateSkill'
  | 'passiveSkill';

export type DevelopmentStatus = 'PROVISIONAL' | 'CONFIRMED' | 'UNDER_DEVELOPMENT';

export type SkillTargetType =
  | 'SELF'
  | 'SINGLE_ENEMY'
  | 'ALL_ENEMIES'
  | 'ALL_OTHER_ENEMIES'
  | 'RANDOM_ENEMY'
  | 'MULTIPLE_ENEMIES'
  | 'LOWEST_HP_ENEMY'
  | 'SINGLE_ALLY'
  | 'ALL_ALLIES'
  | 'LOWEST_HP_ALLY'
  | 'HIGHEST_ATK_ALLY';

export type SkillEffectType =
  | 'DAMAGE'
  | 'HEAL'
  | 'SHIELD'
  | 'APPLY_BUFF'
  | 'APPLY_DEBUFF'
  | 'CLEANSE'
  | 'DISPEL'
  | 'MODIFY_COOLDOWN'
  | 'MODIFY_STAT'
  | 'CONDITIONAL_EFFECT'
  | 'ADDITIONAL_ATTACK';

export type SkillScalingStat = 'HP' | 'ATK' | 'DEF' | 'SPD';

export type PassiveTriggerType =
  | 'BATTLE_START'
  | 'BEFORE_BASIC_ATTACK'
  | 'AFTER_BASIC_ATTACK'
  | 'BEFORE_SKILL_USE'
  | 'AFTER_SKILL_USE'
  | 'AFTER_ULTIMATE_USE'
  | 'ON_DAMAGE_DEALT'
  | 'ON_DAMAGE_RECEIVED'
  | 'ON_CRITICAL_HIT'
  | 'ON_ALLY_DAMAGE_RECEIVED'
  | 'ON_HP_THRESHOLD'
  | 'ON_ENEMY_DEFEAT'
  | 'ON_STATUS_EFFECT_APPLIED'
  | 'ON_HEALING_RECEIVED';

export type StatusCategory = 'BUFF' | 'DEBUFF';
export type StatusEffectKind = 'STAT_MODIFIER' | 'DAMAGE_OVER_TIME' | 'SHIELD' | 'CONTROL' | 'UTILITY';
export type DurationUnit = 'SECONDS' | 'TURNS';
export type StackingRule = 'STACK' | 'INDEPENDENT' | 'UNIQUE' | 'HIGHEST_VALUE';
export type RefreshRule = 'REFRESH_DURATION' | 'EXTEND_DURATION' | 'KEEP_EXISTING' | 'NONE';

export type StatusId =
  // 10 Buffs
  | 'ATK_UP'
  | 'DEF_UP'
  | 'SPD_UP'
  | 'CRIT_RATE_UP'
  | 'CRIT_DMG_UP'
  | 'SHIELD'
  | 'REGENERATION'
  | 'IMMUNITY'
  | 'LIFE_STEAL'
  | 'DAMAGE_REDUCTION'
  // 11 Debuffs
  | 'BURN'
  | 'FREEZE'
  | 'SHOCK'
  | 'BLEED'
  | 'ATK_DOWN'
  | 'DEF_DOWN'
  | 'SLOW'
  | 'SILENCE'
  | 'TAUNT'
  | 'STUN'
  | 'HEALING_REDUCTION';

export interface StatusEffectModifier {
  readonly stat?: SkillScalingStat | 'CRIT_RATE' | 'CRIT_DMG' | 'DAMAGE_TAKEN' | 'HEALING_RECEIVED';
  readonly value: number | null;
  readonly unit: 'PERCENT_POINTS' | 'FLAT' | 'FLAG';
  readonly note?: string;
}

export interface StatusEffectDefinition {
  readonly statusId: StatusId;
  readonly statusName: string;
  readonly statusCategory: StatusCategory;
  readonly effectKind?: StatusEffectKind;
  readonly description: string;
  /** Static HD pixel icon path (64x64 / 128x128). Null uses shared neutral placeholder. */
  readonly iconAsset: string | null;
  readonly duration: number | null;
  readonly durationUnit: DurationUnit;
  /** Interval in seconds for DAMAGE_OVER_TIME effects (e.g. Burn = 2s). */
  readonly tickIntervalSeconds?: number | null;
  /** Whether reapplying replaces stored source reference (e.g. Burn). */
  readonly replacesSourceOnRefresh?: boolean;
  readonly stackLimit: number;
  readonly stackingRule: StackingRule;
  readonly refreshRule: RefreshRule;
  readonly removable: boolean;
  readonly effectModifiers: readonly StatusEffectModifier[];
  readonly isProvisional: boolean;
}

export interface SkillEffectDefinition {
  readonly effectType: SkillEffectType;
  readonly target: SkillTargetType;
  readonly scalingStat?: SkillScalingStat | null;
  /** Multiplier expressed as decimal factor (e.g., 2.5 = 250% scaling stat) */
  readonly scalingMultiplier?: number | null;
  /** Number of hits for multi-hit attacks (total damage = hitCount * scalingMultiplier) */
  readonly hitCount?: number | null;
  readonly flatValue?: number | null;
  /** Percentage points 0..100 (e.g., 60 = 60% base application chance) */
  readonly activationProbability?: number | null;
  readonly durationSeconds?: number | null;
  readonly durationLabel?: string | null;
  readonly stackLimit?: number | null;
  readonly activationCondition?: string | null;
  readonly statusEffectId?: StatusId | null;
  /** Additional CRIT Rate in percentage points for this execution only (e.g. Faiz Sparkle Cut = 25) */
  readonly bonusCritRatePoints?: number | null;
  /** Target DEF ignored in percentage points for this execution only (e.g. Faiz Crimson Smash = 25) */
  readonly defIgnorePercent?: number | null;
  /** Per-stack bonus scaling multiplier (e.g. Blade Lightning Blast = 0.4 per Rouse Stack) */
  readonly perStackScalingMultiplier?: number | null;
  readonly maxAdditionalScalingMultiplier?: number | null;
  /** Character-specific stack identifier (not global Energy/AP) */
  readonly stackMechanicName?: string | null;
  readonly consumesStacks?: boolean;
  readonly applicationRule?: string | null;
  /** Optional Phase 04.3.3-A per-effect targeting metadata foundation. */
  readonly targeting?: Partial<TargetingConfig>;
  readonly note?: string;
}

export interface SkillLevelScalingMetadata {
  /** Reserved for future Character Progression phase (no active costs or formulas) */
  readonly scalingNotes: string;
  readonly maxLevel: number | null;
}

/**
 * Authoritative declarative Skill definition.
 * Never store executable JS functions, AP costs, or Energy fields here.
 */
export interface SkillDefinition {
  readonly skillId: string;
  readonly riderId: string;
  readonly formId: string;
  readonly skillName: string;
  readonly skillType: SkillType;
  readonly description: string;
  /** Static HD pixel art icon path (64x64 / 128x128). Null uses shared placeholder. */
  readonly iconAsset: string | null;
  readonly targetType: SkillTargetType;
  /** Optional secondary target when skill affects multiple distinct groups. */
  readonly secondaryTargetType?: SkillTargetType | null;
  /** Seconds. Null / 0 for Basic Attack and Passive Skill. */
  readonly cooldownSeconds: number | null;
  /** Optional starting cooldown at battle start (seconds). */
  readonly initialCooldownSeconds: number | null;
  readonly effects: readonly SkillEffectDefinition[];
  readonly passiveTrigger: PassiveTriggerType | null;
  readonly activationConditions: readonly string[];
  readonly internalCooldownSeconds: number | null;
  readonly maximumActivations: number | null;
  readonly levelScaling: SkillLevelScalingMetadata | null;
  /** Optional Phase 04.3.3-A skill-level targeting metadata foundation. */
  readonly targeting?: Partial<TargetingConfig>;
  readonly developmentStatus: DevelopmentStatus;
}

// =============================================================================
// SLOT, CATEGORY, TARGET & TRIGGER METADATA
// =============================================================================

export interface SkillSlotMeta {
  readonly slotKey: SkillSlotKey;
  readonly skillType: SkillType;
  readonly label: string;
  readonly shortLabel: string;
  readonly reservable: boolean;
  readonly accentColor: string | null;
}

export const SKILL_SLOT_ORDER: readonly SkillSlotMeta[] = [
  {
    slotKey: 'basicAttack',
    skillType: 'BASIC_ATTACK',
    label: 'Basic Attack',
    shortLabel: 'Basic',
    reservable: false,
    accentColor: '#9299A6',
  },
  {
    slotKey: 'activeSkill',
    skillType: 'ACTIVE_SKILL',
    label: 'Active Skill',
    shortLabel: 'Active',
    reservable: true,
    accentColor: null, // Uses Rider Element accent color
  },
  {
    slotKey: 'ultimateSkill',
    skillType: 'ULTIMATE_SKILL',
    label: 'Ultimate Skill',
    shortLabel: 'Ultimate',
    reservable: true,
    accentColor: '#D4B477',
  },
  {
    slotKey: 'passiveSkill',
    skillType: 'PASSIVE_SKILL',
    label: 'Passive Skill',
    shortLabel: 'Passive',
    reservable: false,
    accentColor: '#A855F7',
  },
];

export const SKILL_TYPE_TO_SLOT: Readonly<Record<SkillType, SkillSlotKey>> = {
  BASIC_ATTACK: 'basicAttack',
  ACTIVE_SKILL: 'activeSkill',
  ULTIMATE_SKILL: 'ultimateSkill',
  PASSIVE_SKILL: 'passiveSkill',
};

export const SKILL_TARGET_LABELS: Readonly<Record<SkillTargetType, string>> = {
  SELF: 'Self',
  SINGLE_ENEMY: 'Single Enemy',
  ALL_ENEMIES: 'All Enemies',
  ALL_OTHER_ENEMIES: 'All Other Enemies',
  RANDOM_ENEMY: 'Random Enemy',
  MULTIPLE_ENEMIES: 'Multiple Enemies',
  LOWEST_HP_ENEMY: 'Lowest HP Enemy',
  SINGLE_ALLY: 'Single Ally',
  ALL_ALLIES: 'All Allies',
  LOWEST_HP_ALLY: 'Lowest HP Ally',
  HIGHEST_ATK_ALLY: 'Highest ATK Ally',
};

export const PASSIVE_TRIGGER_LABELS: Readonly<Record<PassiveTriggerType, string>> = {
  BATTLE_START: 'At Battle Start',
  BEFORE_BASIC_ATTACK: 'Before Basic Attack',
  AFTER_BASIC_ATTACK: 'After Basic Attack',
  BEFORE_SKILL_USE: 'Before Skill Use',
  AFTER_SKILL_USE: 'After Skill Use',
  AFTER_ULTIMATE_USE: 'After Ultimate Use',
  ON_DAMAGE_DEALT: 'On Damaging Ability',
  ON_DAMAGE_RECEIVED: 'On Damage Received',
  ON_CRITICAL_HIT: 'On Critical Hit',
  ON_ALLY_DAMAGE_RECEIVED: 'On Ally Damage Received',
  ON_HP_THRESHOLD: 'On HP Threshold',
  ON_ENEMY_DEFEAT: 'On Enemy Defeat',
  ON_STATUS_EFFECT_APPLIED: 'On Status Effect Applied',
  ON_HEALING_RECEIVED: 'On Healing Received',
};

export const SKILL_EFFECT_LABELS: Readonly<Record<SkillEffectType, string>> = {
  DAMAGE: 'Damage',
  HEAL: 'Heal',
  SHIELD: 'Shield',
  APPLY_BUFF: 'Apply Buff',
  APPLY_DEBUFF: 'Apply Debuff',
  CLEANSE: 'Cleanse',
  DISPEL: 'Dispel',
  MODIFY_COOLDOWN: 'Modify Cooldown',
  MODIFY_STAT: 'Modify Stat',
  CONDITIONAL_EFFECT: 'Conditional Bonus',
  ADDITIONAL_ATTACK: 'Extra Attack',
};

// =============================================================================
// CENTRALIZED STATUS EFFECT DATABASE (10 BUFFS + 11 DEBUFFS)
// =============================================================================

export const STATUS_EFFECT_DATABASE: readonly StatusEffectDefinition[] = [
  // ---- BUFFS (10) ----
  {
    statusId: 'ATK_UP',
    statusName: 'ATK UP',
    statusCategory: 'BUFF',
    effectKind: 'STAT_MODIFIER',
    description: 'Increases Attack by a configurable percentage. Supports conditional and stacking modifiers.',
    iconAsset: null,
    duration: null,
    durationUnit: 'SECONDS',
    stackLimit: 5,
    stackingRule: 'STACK',
    refreshRule: 'REFRESH_DURATION',
    removable: true,
    effectModifiers: [{ stat: 'ATK', value: null, unit: 'PERCENT_POINTS', note: 'Supports stacking up to 5 stacks.' }],
    isProvisional: true,
  },
  {
    statusId: 'DEF_UP',
    statusName: 'DEF UP',
    statusCategory: 'BUFF',
    effectKind: 'STAT_MODIFIER',
    description: 'Increases Defense by a configurable percentage. Supports conditional stat modifiers.',
    iconAsset: null,
    duration: null,
    durationUnit: 'SECONDS',
    stackLimit: 1,
    stackingRule: 'HIGHEST_VALUE',
    refreshRule: 'REFRESH_DURATION',
    removable: true,
    effectModifiers: [{ stat: 'DEF', value: null, unit: 'PERCENT_POINTS' }],
    isProvisional: true,
  },
  {
    statusId: 'SPD_UP',
    statusName: 'SPD UP',
    statusCategory: 'BUFF',
    effectKind: 'STAT_MODIFIER',
    description: 'Increases Speed by a configurable percentage. Non-stacking; reapplication refreshes duration.',
    iconAsset: null,
    duration: 5,
    durationUnit: 'SECONDS',
    stackLimit: 1,
    stackingRule: 'HIGHEST_VALUE',
    refreshRule: 'REFRESH_DURATION',
    removable: true,
    effectModifiers: [{ stat: 'SPD', value: 15, unit: 'PERCENT_POINTS', note: 'Provisional default.' }],
    isProvisional: true,
  },
  {
    statusId: 'CRIT_RATE_UP',
    statusName: 'CRIT Rate UP',
    statusCategory: 'BUFF',
    effectKind: 'STAT_MODIFIER',
    description: 'Increases Critical Hit Rate.',
    iconAsset: null,
    duration: null,
    durationUnit: 'SECONDS',
    stackLimit: 1,
    stackingRule: 'HIGHEST_VALUE',
    refreshRule: 'REFRESH_DURATION',
    removable: true,
    effectModifiers: [{ stat: 'CRIT_RATE', value: null, unit: 'PERCENT_POINTS' }],
    isProvisional: true,
  },
  {
    statusId: 'CRIT_DMG_UP',
    statusName: 'CRIT DMG UP',
    statusCategory: 'BUFF',
    effectKind: 'STAT_MODIFIER',
    description: 'Increases Critical Hit Damage.',
    iconAsset: null,
    duration: null,
    durationUnit: 'SECONDS',
    stackLimit: 1,
    stackingRule: 'HIGHEST_VALUE',
    refreshRule: 'REFRESH_DURATION',
    removable: true,
    effectModifiers: [{ stat: 'CRIT_DMG', value: null, unit: 'PERCENT_POINTS' }],
    isProvisional: true,
  },
  {
    statusId: 'SHIELD',
    statusName: 'Shield',
    statusCategory: 'BUFF',
    effectKind: 'SHIELD',
    description: 'Absorbs incoming damage up to the remaining Shield value. Supports configurable duration and source reference.',
    iconAsset: null,
    duration: null,
    durationUnit: 'SECONDS',
    stackLimit: 1,
    stackingRule: 'HIGHEST_VALUE',
    refreshRule: 'REFRESH_DURATION',
    removable: true,
    effectModifiers: [{ value: null, unit: 'FLAT', note: 'Barrier capacity defined by skill.' }],
    isProvisional: true,
  },
  {
    statusId: 'REGENERATION',
    statusName: 'Regeneration',
    statusCategory: 'BUFF',
    effectKind: 'UTILITY',
    description: 'Periodically restores HP while active.',
    iconAsset: null,
    duration: null,
    durationUnit: 'SECONDS',
    stackLimit: 1,
    stackingRule: 'HIGHEST_VALUE',
    refreshRule: 'REFRESH_DURATION',
    removable: true,
    effectModifiers: [{ stat: 'HP', value: null, unit: 'PERCENT_POINTS', note: 'Heal tick TBD.' }],
    isProvisional: true,
  },
  {
    statusId: 'IMMUNITY',
    statusName: 'Immunity',
    statusCategory: 'BUFF',
    effectKind: 'UTILITY',
    description: 'Prevents new debuffs from being applied while active.',
    iconAsset: null,
    duration: null,
    durationUnit: 'SECONDS',
    stackLimit: 1,
    stackingRule: 'UNIQUE',
    refreshRule: 'REFRESH_DURATION',
    removable: true,
    effectModifiers: [{ value: 1, unit: 'FLAG', note: 'Blocks debuff application.' }],
    isProvisional: true,
  },
  {
    statusId: 'LIFE_STEAL',
    statusName: 'Life Steal',
    statusCategory: 'BUFF',
    effectKind: 'UTILITY',
    description: 'Restores HP based on a portion of damage dealt.',
    iconAsset: null,
    duration: null,
    durationUnit: 'SECONDS',
    stackLimit: 1,
    stackingRule: 'HIGHEST_VALUE',
    refreshRule: 'REFRESH_DURATION',
    removable: true,
    effectModifiers: [{ value: null, unit: 'PERCENT_POINTS', note: 'Ratio TBD.' }],
    isProvisional: true,
  },
  {
    statusId: 'DAMAGE_REDUCTION',
    statusName: 'Damage Reduction',
    statusCategory: 'BUFF',
    effectKind: 'STAT_MODIFIER',
    description: 'Reduces incoming damage by the configured percentage for the configured duration.',
    iconAsset: null,
    duration: null,
    durationUnit: 'SECONDS',
    stackLimit: 1,
    stackingRule: 'HIGHEST_VALUE',
    refreshRule: 'REFRESH_DURATION',
    removable: true,
    effectModifiers: [{ stat: 'DAMAGE_TAKEN', value: null, unit: 'PERCENT_POINTS' }],
    isProvisional: true,
  },

  // ---- DEBUFFS (11) ----
  {
    statusId: 'BURN',
    statusName: 'Burn',
    statusCategory: 'DEBUFF',
    effectKind: 'DAMAGE_OVER_TIME',
    description: 'Deals 20% of the applying Rider’s ATK every 2s for 6s (provisional). Reapplication refreshes duration and replaces the stored source reference.',
    iconAsset: null,
    duration: 6,
    durationUnit: 'SECONDS',
    tickIntervalSeconds: 2,
    replacesSourceOnRefresh: true,
    stackLimit: 1,
    stackingRule: 'UNIQUE',
    refreshRule: 'REFRESH_DURATION',
    removable: true,
    effectModifiers: [{ stat: 'ATK', value: 20, unit: 'PERCENT_POINTS', note: 'Provisional DoT per 2s tick from applying Rider ATK.' }],
    isProvisional: true,
  },
  {
    statusId: 'FREEZE',
    statusName: 'Freeze',
    statusCategory: 'DEBUFF',
    effectKind: 'CONTROL',
    description: 'Temporarily incapacitates the target.',
    iconAsset: null,
    duration: null,
    durationUnit: 'SECONDS',
    stackLimit: 1,
    stackingRule: 'UNIQUE',
    refreshRule: 'KEEP_EXISTING',
    removable: true,
    effectModifiers: [{ value: 1, unit: 'FLAG', note: 'Prevents actions while active.' }],
    isProvisional: true,
  },
  {
    statusId: 'SHOCK',
    statusName: 'Shock',
    statusCategory: 'DEBUFF',
    effectKind: 'STAT_MODIFIER',
    description: 'Reduces target SPD by 15% for 5s (provisional). Reapplication refreshes duration.',
    iconAsset: null,
    duration: 5,
    durationUnit: 'SECONDS',
    stackLimit: 1,
    stackingRule: 'UNIQUE',
    refreshRule: 'REFRESH_DURATION',
    removable: true,
    effectModifiers: [{ stat: 'SPD', value: -15, unit: 'PERCENT_POINTS', note: 'Provisional SPD reduction.' }],
    isProvisional: true,
  },
  {
    statusId: 'BLEED',
    statusName: 'Bleed',
    statusCategory: 'DEBUFF',
    effectKind: 'DAMAGE_OVER_TIME',
    description: 'Inflicts bleeding damage over time.',
    iconAsset: null,
    duration: null,
    durationUnit: 'SECONDS',
    stackLimit: 5,
    stackingRule: 'STACK',
    refreshRule: 'REFRESH_DURATION',
    removable: true,
    effectModifiers: [{ value: null, unit: 'PERCENT_POINTS', note: 'Formula TBD.' }],
    isProvisional: true,
  },
  {
    statusId: 'ATK_DOWN',
    statusName: 'ATK DOWN',
    statusCategory: 'DEBUFF',
    effectKind: 'STAT_MODIFIER',
    description: 'Reduces Attack by a configurable percentage.',
    iconAsset: null,
    duration: null,
    durationUnit: 'SECONDS',
    stackLimit: 1,
    stackingRule: 'HIGHEST_VALUE',
    refreshRule: 'REFRESH_DURATION',
    removable: true,
    effectModifiers: [{ stat: 'ATK', value: null, unit: 'PERCENT_POINTS' }],
    isProvisional: true,
  },
  {
    statusId: 'DEF_DOWN',
    statusName: 'DEF DOWN',
    statusCategory: 'DEBUFF',
    effectKind: 'STAT_MODIFIER',
    description: 'Reduces Defense by a configurable percentage.',
    iconAsset: null,
    duration: null,
    durationUnit: 'SECONDS',
    stackLimit: 1,
    stackingRule: 'HIGHEST_VALUE',
    refreshRule: 'REFRESH_DURATION',
    removable: true,
    effectModifiers: [{ stat: 'DEF', value: null, unit: 'PERCENT_POINTS' }],
    isProvisional: true,
  },
  {
    statusId: 'SLOW',
    statusName: 'Slow',
    statusCategory: 'DEBUFF',
    effectKind: 'STAT_MODIFIER',
    description: 'Reduces Speed by a configurable percentage.',
    iconAsset: null,
    duration: null,
    durationUnit: 'SECONDS',
    stackLimit: 1,
    stackingRule: 'HIGHEST_VALUE',
    refreshRule: 'REFRESH_DURATION',
    removable: true,
    effectModifiers: [{ stat: 'SPD', value: null, unit: 'PERCENT_POINTS' }],
    isProvisional: true,
  },
  {
    statusId: 'SILENCE',
    statusName: 'Silence',
    statusCategory: 'DEBUFF',
    effectKind: 'CONTROL',
    description: 'Prevents using Active and Ultimate Skills while active.',
    iconAsset: null,
    duration: null,
    durationUnit: 'SECONDS',
    stackLimit: 1,
    stackingRule: 'UNIQUE',
    refreshRule: 'REFRESH_DURATION',
    removable: true,
    effectModifiers: [{ value: 1, unit: 'FLAG', note: 'Blocks Active & Ultimate skills.' }],
    isProvisional: true,
  },
  {
    statusId: 'TAUNT',
    statusName: 'Taunt',
    statusCategory: 'DEBUFF',
    effectKind: 'CONTROL',
    description: 'Redirects eligible single-target enemy attacks toward the Taunt source for 5s. Does not redirect all-target attacks.',
    iconAsset: null,
    duration: 5,
    durationUnit: 'SECONDS',
    stackLimit: 1,
    stackingRule: 'UNIQUE',
    refreshRule: 'REFRESH_DURATION',
    removable: true,
    effectModifiers: [{ value: 1, unit: 'FLAG', note: 'Single-target attacks only.' }],
    isProvisional: true,
  },
  {
    statusId: 'STUN',
    statusName: 'Stun',
    statusCategory: 'DEBUFF',
    effectKind: 'CONTROL',
    description: 'Stuns the target, preventing actions for the duration.',
    iconAsset: null,
    duration: null,
    durationUnit: 'SECONDS',
    stackLimit: 1,
    stackingRule: 'UNIQUE',
    refreshRule: 'KEEP_EXISTING',
    removable: true,
    effectModifiers: [{ value: 1, unit: 'FLAG', note: 'Prevents actions while active.' }],
    isProvisional: true,
  },
  {
    statusId: 'HEALING_REDUCTION',
    statusName: 'Healing Reduction',
    statusCategory: 'DEBUFF',
    effectKind: 'STAT_MODIFIER',
    description: 'Reduces healing received by the affected unit.',
    iconAsset: null,
    duration: null,
    durationUnit: 'SECONDS',
    stackLimit: 1,
    stackingRule: 'HIGHEST_VALUE',
    refreshRule: 'REFRESH_DURATION',
    removable: true,
    effectModifiers: [{ stat: 'HEALING_RECEIVED', value: null, unit: 'PERCENT_POINTS' }],
    isProvisional: true,
  },
];

export const STATUS_EFFECT_BY_ID: Readonly<Record<StatusId, StatusEffectDefinition>> =
  Object.fromEntries(
    STATUS_EFFECT_DATABASE.map((entry) => [entry.statusId, entry])
  ) as Readonly<Record<StatusId, StatusEffectDefinition>>;

// =============================================================================
// BATCH 01 SKILL ID CONSTANTS (KUUGA, AGITO, RYUKI, FAIZ, BLADE)
// =============================================================================

export const KUUGA_PROTOTYPE_SKILL_IDS = {
  basicAttack: 'skill_heisei_01_kuuga_mighty_basic',
  activeSkill: 'skill_heisei_01_kuuga_mighty_active',
  ultimateSkill: 'skill_heisei_01_kuuga_mighty_ultimate',
  passiveSkill: 'skill_heisei_01_kuuga_mighty_passive',
} as const;

export const BATCH_01_SKILL_IDS = {
  kuuga: KUUGA_PROTOTYPE_SKILL_IDS,
  agito: {
    basicAttack: 'skill_heisei_02_agito_ground_basic',
    activeSkill: 'skill_heisei_02_agito_ground_active',
    ultimateSkill: 'skill_heisei_02_agito_ground_ultimate',
    passiveSkill: 'skill_heisei_02_agito_ground_passive',
  },
  ryuki: {
    basicAttack: 'skill_heisei_03_ryuki_base_basic',
    activeSkill: 'skill_heisei_03_ryuki_base_active',
    ultimateSkill: 'skill_heisei_03_ryuki_base_ultimate',
    passiveSkill: 'skill_heisei_03_ryuki_base_passive',
  },
  faiz: {
    basicAttack: 'skill_heisei_04_faiz_base_basic',
    activeSkill: 'skill_heisei_04_faiz_base_active',
    ultimateSkill: 'skill_heisei_04_faiz_base_ultimate',
    passiveSkill: 'skill_heisei_04_faiz_base_passive',
  },
  blade: {
    basicAttack: 'skill_heisei_05_blade_base_basic',
    activeSkill: 'skill_heisei_05_blade_base_active',
    ultimateSkill: 'skill_heisei_05_blade_base_ultimate',
    passiveSkill: 'skill_heisei_05_blade_base_passive',
  },
} as const;

// =============================================================================
// CENTRALIZED SKILL DATABASE (PHASE 03.4.2 — BATCH 01: 20 SKILLS)
// =============================================================================

export const SKILL_DATABASE: readonly SkillDefinition[] = [
  // ---- 01. KUUGA (MIGHTY FORM — SSR FIRE DPS) ----
  {
    skillId: BATCH_01_SKILL_IDS.kuuga.basicAttack,
    riderId: 'heisei_01_kuuga',
    formId: 'form_heisei_01_kuuga_base',
    skillName: 'Mighty Punch',
    skillType: 'BASIC_ATTACK',
    description: 'Deals 100% ATK damage to a single enemy. Performed automatically with no Skill Cooldown.',
    iconAsset: '/assets/skills/kuuga_basic.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        target: 'SINGLE_ENEMY',
        scalingStat: 'ATK',
        scalingMultiplier: 1.0,
        activationProbability: 100,
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  },
  {
    skillId: BATCH_01_SKILL_IDS.kuuga.activeSkill,
    riderId: 'heisei_01_kuuga',
    formId: 'form_heisei_01_kuuga_base',
    skillName: 'Mighty Assault',
    skillType: 'ACTIVE_SKILL',
    description: 'Deals 250% ATK damage to a single enemy with a 60% base chance to inflict Burn for 6s.',
    iconAsset: '/assets/skills/kuuga_active.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: 25,
    initialCooldownSeconds: 0,
    effects: [
      {
        effectType: 'DAMAGE',
        target: 'SINGLE_ENEMY',
        scalingStat: 'ATK',
        scalingMultiplier: 2.5,
        activationProbability: 100,
      },
      {
        effectType: 'APPLY_DEBUFF',
        target: 'SINGLE_ENEMY',
        statusEffectId: 'BURN',
        activationProbability: 60,
        durationSeconds: 6,
        stackLimit: 1,
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  },
  {
    skillId: BATCH_01_SKILL_IDS.kuuga.ultimateSkill,
    riderId: 'heisei_01_kuuga',
    formId: 'form_heisei_01_kuuga_base',
    skillName: 'Mighty Kick',
    skillType: 'ULTIMATE_SKILL',
    description: 'Deals 500% ATK damage to a single enemy. If the target has Burn, direct damage from this Skill increases by 20%.',
    iconAsset: '/assets/skills/kuuga_ultimate.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: 60,
    initialCooldownSeconds: 0,
    effects: [
      {
        effectType: 'DAMAGE',
        target: 'SINGLE_ENEMY',
        scalingStat: 'ATK',
        scalingMultiplier: 5.0,
        activationProbability: 100,
      },
      {
        effectType: 'CONDITIONAL_EFFECT',
        target: 'SINGLE_ENEMY',
        flatValue: 20,
        statusEffectId: 'BURN',
        activationCondition: 'Target currently has Burn',
        note: '+20% direct damage bonus from Mighty Kick.',
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  },
  {
    skillId: BATCH_01_SKILL_IDS.kuuga.passiveSkill,
    riderId: 'heisei_01_kuuga',
    formId: 'form_heisei_01_kuuga_base',
    skillName: 'Ancient Warrior',
    skillType: 'PASSIVE_SKILL',
    description: 'After executing a damaging ability, gain 1 Stack of +5% ATK (max 5 Stacks, +25% ATK) until battle ends. At most 1 Stack per ability execution; DoT ticks do not trigger Stacks.',
    iconAsset: '/assets/skills/kuuga_passive.png',
    targetType: 'SELF',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'APPLY_BUFF',
        target: 'SELF',
        statusEffectId: 'ATK_UP',
        scalingStat: 'ATK',
        flatValue: 5,
        activationProbability: 100,
        stackLimit: 5,
        durationLabel: 'Until battle ends',
        applicationRule: 'Max 1 Stack per ability execution (after resolution); no DoT triggers.',
      },
    ],
    passiveTrigger: 'ON_DAMAGE_DEALT',
    activationConditions: [
      'Successful damaging ability execution',
      'Applied after triggering ability resolves',
      'Damage-over-time ticks do not trigger Stacks',
    ],
    internalCooldownSeconds: null,
    maximumActivations: 5,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  },

  // ---- 02. AGITO (GROUND FORM — SSR LIGHT TANK) ----
  {
    skillId: BATCH_01_SKILL_IDS.agito.basicAttack,
    riderId: 'heisei_02_agito',
    formId: 'form_heisei_02_agito_base',
    skillName: 'Ground Punch',
    skillType: 'BASIC_ATTACK',
    description: 'Deals 100% ATK damage to a single enemy. Performed automatically with no Skill Cooldown.',
    iconAsset: '/assets/skills/agito_basic.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        target: 'SINGLE_ENEMY',
        scalingStat: 'ATK',
        scalingMultiplier: 1.0,
        activationProbability: 100,
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  },
  {
    skillId: BATCH_01_SKILL_IDS.agito.activeSkill,
    riderId: 'heisei_02_agito',
    formId: 'form_heisei_02_agito_base',
    skillName: 'Ground Guard',
    skillType: 'ACTIVE_SKILL',
    description: 'Grants Agito a Shield equal to 20% of Max HP for 8s and applies Taunt to all enemies for 5s (100% base chance, subject to resistance/immunity).',
    iconAsset: '/assets/skills/agito_active.png',
    targetType: 'SELF',
    secondaryTargetType: 'ALL_ENEMIES',
    cooldownSeconds: 25,
    initialCooldownSeconds: 0,
    effects: [
      {
        effectType: 'SHIELD',
        target: 'SELF',
        statusEffectId: 'SHIELD',
        scalingStat: 'HP',
        scalingMultiplier: 0.2,
        durationSeconds: 8,
        activationProbability: 100,
        note: '20% of Agito Max HP.',
      },
      {
        effectType: 'APPLY_DEBUFF',
        target: 'ALL_ENEMIES',
        statusEffectId: 'TAUNT',
        activationProbability: 100,
        durationSeconds: 5,
        stackLimit: 1,
        note: 'Subject to future resistance and immunity rules.',
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  },
  {
    skillId: BATCH_01_SKILL_IDS.agito.ultimateSkill,
    riderId: 'heisei_02_agito',
    formId: 'form_heisei_02_agito_base',
    skillName: 'Rider Kick: Awakened Light',
    skillType: 'ULTIMATE_SKILL',
    description: 'Deals 300% DEF damage to a single enemy and grants all allies (including self) 20% Damage Reduction for 8s.',
    iconAsset: '/assets/skills/agito_ultimate.png',
    targetType: 'SINGLE_ENEMY',
    secondaryTargetType: 'ALL_ALLIES',
    cooldownSeconds: 70,
    initialCooldownSeconds: 0,
    effects: [
      {
        effectType: 'DAMAGE',
        target: 'SINGLE_ENEMY',
        scalingStat: 'DEF',
        scalingMultiplier: 3.0,
        activationProbability: 100,
      },
      {
        effectType: 'APPLY_BUFF',
        target: 'ALL_ALLIES',
        statusEffectId: 'DAMAGE_REDUCTION',
        flatValue: 20,
        durationSeconds: 8,
        stackLimit: 1,
        activationProbability: 100,
        note: 'Includes Agito.',
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  },
  {
    skillId: BATCH_01_SKILL_IDS.agito.passiveSkill,
    riderId: 'heisei_02_agito',
    formId: 'form_heisei_02_agito_base',
    skillName: 'Evolution of Light',
    skillType: 'PASSIVE_SKILL',
    description: 'While HP is below 50%, gain +25% DEF (non-stacking; removed when HP is 50% or higher). The first time HP drops below 50% each battle, restore 15% Max HP.',
    iconAsset: '/assets/skills/agito_passive.png',
    targetType: 'SELF',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'APPLY_BUFF',
        target: 'SELF',
        statusEffectId: 'DEF_UP',
        scalingStat: 'DEF',
        flatValue: 25,
        stackLimit: 1,
        durationLabel: 'While HP < 50%',
        activationCondition: 'Current HP below 50% of Max HP',
        note: 'Removed when HP is no longer below 50%.',
      },
      {
        effectType: 'HEAL',
        target: 'SELF',
        scalingStat: 'HP',
        scalingMultiplier: 0.15,
        applicationRule: 'Once per battle (first qualifying HP < 50% event).',
      },
    ],
    passiveTrigger: 'ON_HP_THRESHOLD',
    activationConditions: [
      'Current HP below 50% of Max HP',
      'Heal triggers once per battle on first qualifying event',
    ],
    internalCooldownSeconds: null,
    maximumActivations: 1,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  },

  // ---- 03. RYUKI (BASE FORM — SR FIRE DPS) ----
  {
    skillId: BATCH_01_SKILL_IDS.ryuki.basicAttack,
    riderId: 'heisei_03_ryuki',
    formId: 'form_heisei_03_ryuki_base',
    skillName: 'Drag Saber',
    skillType: 'BASIC_ATTACK',
    description: 'Deals 100% ATK damage to a single enemy. Performed automatically with no Skill Cooldown.',
    iconAsset: '/assets/skills/ryuki_basic.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        target: 'SINGLE_ENEMY',
        scalingStat: 'ATK',
        scalingMultiplier: 1.0,
        activationProbability: 100,
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  },
  {
    skillId: BATCH_01_SKILL_IDS.ryuki.activeSkill,
    riderId: 'heisei_03_ryuki',
    formId: 'form_heisei_03_ryuki_base',
    skillName: 'Dragreder Assault',
    skillType: 'ACTIVE_SKILL',
    description: 'Deals 150% ATK damage to all enemies with a 70% base chance per target to inflict Burn for 6s.',
    iconAsset: '/assets/skills/ryuki_active.png',
    targetType: 'ALL_ENEMIES',
    cooldownSeconds: 24,
    initialCooldownSeconds: 0,
    effects: [
      {
        effectType: 'DAMAGE',
        target: 'ALL_ENEMIES',
        scalingStat: 'ATK',
        scalingMultiplier: 1.5,
        activationProbability: 100,
      },
      {
        effectType: 'APPLY_DEBUFF',
        target: 'ALL_ENEMIES',
        statusEffectId: 'BURN',
        activationProbability: 70,
        durationSeconds: 6,
        stackLimit: 1,
        applicationRule: 'Rolled per target.',
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  },
  {
    skillId: BATCH_01_SKILL_IDS.ryuki.ultimateSkill,
    riderId: 'heisei_03_ryuki',
    formId: 'form_heisei_03_ryuki_base',
    skillName: 'Dragon Rider Kick',
    skillType: 'ULTIMATE_SKILL',
    description: 'Deals 420% ATK damage to the primary enemy target and 150% ATK damage to all other enemies (secondary damage does not hit the primary target).',
    iconAsset: '/assets/skills/ryuki_ultimate.png',
    targetType: 'SINGLE_ENEMY',
    secondaryTargetType: 'ALL_OTHER_ENEMIES',
    cooldownSeconds: 65,
    initialCooldownSeconds: 0,
    effects: [
      {
        effectType: 'DAMAGE',
        target: 'SINGLE_ENEMY',
        scalingStat: 'ATK',
        scalingMultiplier: 4.2,
        activationProbability: 100,
        note: 'Primary target damage.',
      },
      {
        effectType: 'DAMAGE',
        target: 'ALL_OTHER_ENEMIES',
        scalingStat: 'ATK',
        scalingMultiplier: 1.5,
        activationProbability: 100,
        note: 'Secondary splash; excludes primary target.',
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  },
  {
    skillId: BATCH_01_SKILL_IDS.ryuki.passiveSkill,
    riderId: 'heisei_03_ryuki',
    formId: 'form_heisei_03_ryuki_base',
    skillName: 'Dragon Contract',
    skillType: 'PASSIVE_SKILL',
    description: 'Increases Ryuki’s direct damage by 15% against targets currently afflicted with Burn (does not increase Burn DoT ticks; non-stacking).',
    iconAsset: '/assets/skills/ryuki_passive.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'CONDITIONAL_EFFECT',
        target: 'SINGLE_ENEMY',
        statusEffectId: 'BURN',
        flatValue: 15,
        stackLimit: 1,
        activationCondition: 'Target currently has Burn',
        note: 'Direct damage only; does not amplify Burn DoT ticks.',
      },
    ],
    passiveTrigger: 'ON_DAMAGE_DEALT',
    activationConditions: [
      'Target currently has Burn',
      'Direct damage only (excludes Burn DoT ticks)',
      'Non-stacking modifier',
    ],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  },

  // ---- 04. FAIZ (BASE FORM — SSR WIND DPS) ----
  {
    skillId: BATCH_01_SKILL_IDS.faiz.basicAttack,
    riderId: 'heisei_04_faiz',
    formId: 'form_heisei_04_faiz_base',
    skillName: 'Faiz Edge Slash',
    skillType: 'BASIC_ATTACK',
    description: 'Deals 100% ATK damage to a single enemy. Performed automatically with no Skill Cooldown.',
    iconAsset: '/assets/skills/faiz_basic.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        target: 'SINGLE_ENEMY',
        scalingStat: 'ATK',
        scalingMultiplier: 1.0,
        activationProbability: 100,
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  },
  {
    skillId: BATCH_01_SKILL_IDS.faiz.activeSkill,
    riderId: 'heisei_04_faiz',
    formId: 'form_heisei_04_faiz_base',
    skillName: 'Sparkle Cut',
    skillType: 'ACTIVE_SKILL',
    description: 'Deals 230% ATK damage to a single enemy with +25 percentage points bonus CRIT Rate for this Skill execution only.',
    iconAsset: '/assets/skills/faiz_active.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: 20,
    initialCooldownSeconds: 0,
    effects: [
      {
        effectType: 'DAMAGE',
        target: 'SINGLE_ENEMY',
        scalingStat: 'ATK',
        scalingMultiplier: 2.3,
        bonusCritRatePoints: 25,
        activationProbability: 100,
        note: '+25% CRIT Rate for this Skill execution only.',
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  },
  {
    skillId: BATCH_01_SKILL_IDS.faiz.ultimateSkill,
    riderId: 'heisei_04_faiz',
    formId: 'form_heisei_04_faiz_base',
    skillName: 'Crimson Smash',
    skillType: 'ULTIMATE_SKILL',
    description: 'Deals 480% ATK damage to a single enemy, ignoring 25% of the target’s DEF for this Skill execution.',
    iconAsset: '/assets/skills/faiz_ultimate.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: 60,
    initialCooldownSeconds: 0,
    effects: [
      {
        effectType: 'DAMAGE',
        target: 'SINGLE_ENEMY',
        scalingStat: 'ATK',
        scalingMultiplier: 4.8,
        defIgnorePercent: 25,
        activationProbability: 100,
        note: 'Ignores 25% target DEF for this Skill execution.',
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  },
  {
    skillId: BATCH_01_SKILL_IDS.faiz.passiveSkill,
    riderId: 'heisei_04_faiz',
    formId: 'form_heisei_04_faiz_base',
    skillName: 'Photon Blood',
    skillType: 'PASSIVE_SKILL',
    description: 'When Faiz lands a Critical Hit with a direct attack, gain +15% SPD for 5s (max 1 Stack; refreshes duration; DoT ticks do not trigger).',
    iconAsset: '/assets/skills/faiz_passive.png',
    targetType: 'SELF',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'APPLY_BUFF',
        target: 'SELF',
        statusEffectId: 'SPD_UP',
        scalingStat: 'SPD',
        flatValue: 15,
        durationSeconds: 5,
        stackLimit: 1,
        activationProbability: 100,
        applicationRule: 'Refreshes duration; direct attacks only.',
      },
    ],
    passiveTrigger: 'ON_CRITICAL_HIT',
    activationConditions: [
      'Successful Critical Hit from Faiz direct attack',
      'Does not trigger from damage-over-time ticks',
    ],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  },

  // ---- 05. BLADE (BASE FORM — SR WATER DPS) ----
  {
    skillId: BATCH_01_SKILL_IDS.blade.basicAttack,
    riderId: 'heisei_05_blade',
    formId: 'form_heisei_05_blade_base',
    skillName: 'Blay Rouzer Slash',
    skillType: 'BASIC_ATTACK',
    description: 'Deals 100% ATK damage to a single enemy. Performed automatically with no Skill Cooldown.',
    iconAsset: '/assets/skills/blade_basic.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        target: 'SINGLE_ENEMY',
        scalingStat: 'ATK',
        scalingMultiplier: 1.0,
        activationProbability: 100,
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  },
  {
    skillId: BATCH_01_SKILL_IDS.blade.activeSkill,
    riderId: 'heisei_05_blade',
    formId: 'form_heisei_05_blade_base',
    skillName: 'Lightning Slash',
    skillType: 'ACTIVE_SKILL',
    description: 'Strikes a single enemy 2 times for 120% ATK per hit (240% ATK total), with a 50% base chance per Skill execution to inflict Shock for 5s.',
    iconAsset: '/assets/skills/blade_active.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: 22,
    initialCooldownSeconds: 0,
    effects: [
      {
        effectType: 'DAMAGE',
        target: 'SINGLE_ENEMY',
        scalingStat: 'ATK',
        scalingMultiplier: 1.2,
        hitCount: 2,
        activationProbability: 100,
        note: '2 hits × 120% ATK (240% ATK total).',
      },
      {
        effectType: 'APPLY_DEBUFF',
        target: 'SINGLE_ENEMY',
        statusEffectId: 'SHOCK',
        activationProbability: 50,
        durationSeconds: 5,
        stackLimit: 1,
        applicationRule: 'Rolled once per Skill execution, not per hit.',
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  },
  {
    skillId: BATCH_01_SKILL_IDS.blade.ultimateSkill,
    riderId: 'heisei_05_blade',
    formId: 'form_heisei_05_blade_base',
    skillName: 'Lightning Blast',
    skillType: 'ULTIMATE_SKILL',
    description: 'Deals 400% ATK damage to a single enemy, plus 40% ATK per existing Rouse Stack (up to +200% / 600% total). Consumes all Rouse Stacks after execution; usable with 0 Stacks.',
    iconAsset: '/assets/skills/blade_ultimate.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: 65,
    initialCooldownSeconds: 0,
    effects: [
      {
        effectType: 'DAMAGE',
        target: 'SINGLE_ENEMY',
        scalingStat: 'ATK',
        scalingMultiplier: 4.0,
        perStackScalingMultiplier: 0.4,
        maxAdditionalScalingMultiplier: 2.0,
        stackMechanicName: 'Rouse Stack',
        consumesStacks: true,
        activationProbability: 100,
        note: 'Can be activated with 0 Rouse Stacks (not Energy/AP).',
      },
    ],
    passiveTrigger: null,
    activationConditions: [],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  },
  {
    skillId: BATCH_01_SKILL_IDS.blade.passiveSkill,
    riderId: 'heisei_05_blade',
    formId: 'form_heisei_05_blade_base',
    skillName: 'Rouse Combination',
    skillType: 'PASSIVE_SKILL',
    description: 'Each successful Basic Attack or Active Skill execution grants 1 Rouse Stack (max 5; multi-hit grants 1). Persists until consumed or battle ends. Ultimate and DoT ticks do not grant Stacks.',
    iconAsset: '/assets/skills/blade_passive.png',
    targetType: 'SELF',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'CONDITIONAL_EFFECT',
        target: 'SELF',
        stackMechanicName: 'Rouse Stack',
        stackLimit: 5,
        durationLabel: 'Until consumed or battle ends',
        applicationRule: '1 Stack per Basic Attack or Active Skill execution (multi-hit grants 1).',
        note: 'Character-specific damage modifier; NOT Energy or AP.',
      },
    ],
    passiveTrigger: 'AFTER_SKILL_USE',
    activationConditions: [
      'Successful Basic Attack or Active Skill execution',
      'Initial Stacks: 0, Maximum Stacks: 5',
      'Multi-hit attacks grant only 1 Stack',
      'Ultimate Skills and DoT ticks do not generate Stacks',
    ],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  },
];

export const SKILL_BY_ID: Readonly<Record<string, SkillDefinition>> = Object.fromEntries(
  SKILL_DATABASE.map((skill) => [skill.skillId, skill])
);

export function getSkillById(skillId: string | null | undefined): SkillDefinition | undefined {
  if (!skillId) {
    return undefined;
  }
  return SKILL_BY_ID[skillId];
}

// =============================================================================
// TEAM & SKILL RESERVATION FOUNDATION (MAX 3 RIDERS, NO PRIORITY/LOOP QUEUE)
// =============================================================================

export const MAX_TEAM_SIZE = 3;
export const DEFAULT_MAX_SKILL_RESERVATIONS = 3;
export const SKILL_RESERVATION_STORAGE_KEY = 'prh_skill_reservation_v1';

export interface TeamFormationSlot {
  readonly teamSlotId: string;
  readonly riderId: string | null;
  readonly formId?: string | null;
}

export interface SkillReservationEntry {
  readonly teamSlotId: string;
  readonly riderId: string;
  readonly skillId: string;
  readonly reservationOrder: number;
}

export interface SkillReservationConfig {
  readonly version: 1;
  readonly maxReservations: number;
  readonly reservations: readonly SkillReservationEntry[];
}

export function isSkillReservableType(skillType: SkillType): boolean {
  return skillType === 'ACTIVE_SKILL' || skillType === 'ULTIMATE_SKILL';
}

export function normalizeReservationOrders(
  entries: readonly SkillReservationEntry[]
): SkillReservationEntry[] {
  return entries.map((entry, idx) => ({
    teamSlotId: entry.teamSlotId,
    riderId: entry.riderId,
    skillId: entry.skillId,
    reservationOrder: idx + 1,
  }));
}

export interface ReservationValidationResult {
  readonly valid: boolean;
  readonly sanitized: SkillReservationEntry[];
  readonly errors: string[];
}

/**
 * Validates reservation entries against:
 *  - Team membership (teamSlotId + riderId)
 *  - Skill existence & ownership by that Rider (or valid Form override)
 *  - Skill category is ACTIVE_SKILL or ULTIMATE_SKILL only
 *  - No duplicate skillId reservations
 *  - Configurable maximum reservation limit
 */
export function validateSkillReservations(
  entries: readonly SkillReservationEntry[],
  team: readonly TeamFormationSlot[],
  maxReservations: number = DEFAULT_MAX_SKILL_RESERVATIONS,
  skillsById: Readonly<Record<string, SkillDefinition>> = SKILL_BY_ID,
  allowedSkillIdsBySlot?: Readonly<Record<string, ReadonlySet<string>>>
): ReservationValidationResult {
  const errors: string[] = [];
  const teamBySlot = new Map<string, TeamFormationSlot>();
  for (const slot of team.slice(0, MAX_TEAM_SIZE)) {
    teamBySlot.set(slot.teamSlotId, slot);
  }

  const seenSkillIds = new Set<string>();
  const validEntries: SkillReservationEntry[] = [];

  for (const entry of entries) {
    if (!entry || typeof entry.skillId !== 'string' || typeof entry.teamSlotId !== 'string') {
      errors.push('Invalid reservation entry structure.');
      continue;
    }

    const slot = teamBySlot.get(entry.teamSlotId);
    if (!slot || !slot.riderId) {
      errors.push(`Reservation references empty or invalid team slot "${entry.teamSlotId}".`);
      continue;
    }
    if (slot.riderId !== entry.riderId) {
      errors.push(
        `Reservation Rider "${entry.riderId}" does not match slot "${entry.teamSlotId}" Rider "${slot.riderId}".`
      );
      continue;
    }

    const skill = skillsById[entry.skillId];
    if (!skill) {
      errors.push(`Reservation references unknown skillId "${entry.skillId}".`);
      continue;
    }

    const allowedForSlot = allowedSkillIdsBySlot?.[entry.teamSlotId];
    if (allowedForSlot) {
      if (!allowedForSlot.has(skill.skillId)) {
        errors.push(`Skill "${skill.skillId}" is not assigned to slot "${entry.teamSlotId}".`);
        continue;
      }
    } else if (skill.riderId !== entry.riderId) {
      errors.push(`Skill "${skill.skillId}" does not belong to Rider "${entry.riderId}".`);
      continue;
    }

    if (!isSkillReservableType(skill.skillType)) {
      errors.push(
        `Skill "${skill.skillId}" (${skill.skillType}) cannot be reserved. Only Active and Ultimate Skills are allowed.`
      );
      continue;
    }

    if (seenSkillIds.has(skill.skillId)) {
      errors.push(`Duplicate reservation for skillId "${skill.skillId}".`);
      continue;
    }

    if (validEntries.length >= maxReservations) {
      errors.push(`Reservation limit (${maxReservations}) exceeded by "${skill.skillId}".`);
      continue;
    }

    seenSkillIds.add(skill.skillId);
    validEntries.push(entry);
  }

  return {
    valid: errors.length === 0,
    sanitized: normalizeReservationOrders(validEntries),
    errors,
  };
}

export function toggleSkillReservation(
  current: readonly SkillReservationEntry[],
  candidate: { teamSlotId: string; riderId: string; skillId: string },
  team: readonly TeamFormationSlot[],
  maxReservations: number = DEFAULT_MAX_SKILL_RESERVATIONS,
  skillsById: Readonly<Record<string, SkillDefinition>> = SKILL_BY_ID
): { next: SkillReservationEntry[]; status: 'ADDED' | 'REMOVED' | 'LIMIT_REACHED' | 'INVALID'; reason?: string } {
  const existingIdx = current.findIndex(
    (entry) =>
      entry.teamSlotId === candidate.teamSlotId && entry.skillId === candidate.skillId
  );

  if (existingIdx >= 0) {
    const remaining = current.filter((_, idx) => idx !== existingIdx);
    return {
      next: normalizeReservationOrders(remaining),
      status: 'REMOVED',
    };
  }

  if (current.length >= maxReservations) {
    return {
      next: normalizeReservationOrders(current),
      status: 'LIMIT_REACHED',
      reason: `Maximum ${maxReservations} skills can be reserved.`,
    };
  }

  const candidateEntry: SkillReservationEntry = {
    teamSlotId: candidate.teamSlotId,
    riderId: candidate.riderId,
    skillId: candidate.skillId,
    reservationOrder: current.length + 1,
  };
  const check = validateSkillReservations(
    [...current, candidateEntry],
    team,
    maxReservations,
    skillsById
  );
  if (!check.valid) {
    return {
      next: normalizeReservationOrders(current),
      status: 'INVALID',
      reason: check.errors[0] ?? 'Invalid reservation.',
    };
  }

  return {
    next: check.sanitized,
    status: 'ADDED',
  };
}

export function createEmptyReservationConfig(
  maxReservations: number = DEFAULT_MAX_SKILL_RESERVATIONS
): SkillReservationConfig {
  return {
    version: 1,
    maxReservations,
    reservations: [],
  };
}

export function loadSkillReservations(
  team: readonly TeamFormationSlot[],
  maxReservations: number = DEFAULT_MAX_SKILL_RESERVATIONS
): SkillReservationConfig {
  if (typeof window === 'undefined') {
    return createEmptyReservationConfig(maxReservations);
  }
  try {
    const raw = window.localStorage.getItem(SKILL_RESERVATION_STORAGE_KEY);
    if (!raw) {
      return createEmptyReservationConfig(maxReservations);
    }
    const parsed = JSON.parse(raw) as Partial<SkillReservationConfig> & {
      priorityQueue?: unknown;
      loopQueue?: unknown;
      repeatBattleQueue?: unknown;
    };
    const entries = Array.isArray(parsed.reservations) ? parsed.reservations : [];
    const validated = validateSkillReservations(entries, team, maxReservations);
    return {
      version: 1,
      maxReservations,
      reservations: validated.sanitized,
    };
  } catch {
    return createEmptyReservationConfig(maxReservations);
  }
}

export function saveSkillReservations(config: SkillReservationConfig): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(
      SKILL_RESERVATION_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        maxReservations: config.maxReservations,
        reservations: normalizeReservationOrders(config.reservations),
      })
    );
  } catch {
    // Safely ignore storage errors in restricted environments.
  }
}

// =============================================================================
// DATABASE VALIDATION UTILITIES
// =============================================================================

export interface SkillDatabaseValidationReport {
  readonly valid: boolean;
  readonly totalSkills: number;
  readonly totalStatusEffects: number;
  readonly buffs: number;
  readonly debuffs: number;
  readonly errors: string[];
}

export function validateStatusEffectDatabase(
  statuses: readonly StatusEffectDefinition[] = STATUS_EFFECT_DATABASE
): { valid: boolean; buffs: number; debuffs: number; errors: string[] } {
  const errors: string[] = [];
  const seen = new Set<string>();
  let buffs = 0;
  let debuffs = 0;

  for (const status of statuses) {
    if (seen.has(status.statusId)) {
      errors.push(`Duplicate statusId: ${status.statusId}`);
    }
    seen.add(status.statusId);
    if (status.statusCategory === 'BUFF') {
      buffs++;
    } else if (status.statusCategory === 'DEBUFF') {
      debuffs++;
    } else {
      errors.push(`Invalid statusCategory on ${status.statusId}`);
    }
    if (!Number.isFinite(status.stackLimit) || status.stackLimit < 1) {
      errors.push(`Invalid stackLimit on ${status.statusId}`);
    }
  }

  if (buffs !== 10) errors.push(`Expected 10 Buff definitions, found ${buffs}`);
  if (debuffs !== 11) errors.push(`Expected 11 Debuff definitions, found ${debuffs}`);

  return { valid: errors.length === 0, buffs, debuffs, errors };
}

export function validateSkillDatabase(
  skills: readonly SkillDefinition[] = SKILL_DATABASE,
  statusesById: Readonly<Record<string, StatusEffectDefinition>> = STATUS_EFFECT_BY_ID
): SkillDatabaseValidationReport {
  const errors: string[] = [];
  const seenIds = new Set<string>();

  for (const skill of skills) {
    if (seenIds.has(skill.skillId)) {
      errors.push(`Duplicate skillId: ${skill.skillId}`);
    }
    seenIds.add(skill.skillId);

    const record = skill as unknown as Record<string, unknown>;
    if ('energyCost' in record || 'apCost' in record || 'energyRequired' in record) {
      errors.push(`Skill ${skill.skillId} must not define Energy or AP fields.`);
    }

    if (skill.skillType === 'BASIC_ATTACK' && skill.cooldownSeconds) {
      errors.push(`Basic Attack ${skill.skillId} must not have an Active Skill Cooldown.`);
    }
    if (skill.skillType === 'PASSIVE_SKILL' && skill.cooldownSeconds) {
      errors.push(`Passive Skill ${skill.skillId} must use internalCooldownSeconds, not cooldownSeconds.`);
    }
    if (skill.skillType === 'PASSIVE_SKILL' && !skill.passiveTrigger) {
      errors.push(`Passive Skill ${skill.skillId} should define a passiveTrigger.`);
    }

    for (const effect of skill.effects) {
      if (effect.statusEffectId && !statusesById[effect.statusEffectId]) {
        errors.push(
          `Skill ${skill.skillId} references unknown statusEffectId "${effect.statusEffectId}".`
        );
      }
      if (
        effect.activationProbability !== undefined &&
        effect.activationProbability !== null &&
        (effect.activationProbability < 0 || effect.activationProbability > 100)
      ) {
        errors.push(`Skill ${skill.skillId} has out-of-range probability ${effect.activationProbability}.`);
      }
    }
  }

  const statusReport = validateStatusEffectDatabase();
  errors.push(...statusReport.errors);

  return {
    valid: errors.length === 0,
    totalSkills: skills.length,
    totalStatusEffects: statusReport.buffs + statusReport.debuffs,
    buffs: statusReport.buffs,
    debuffs: statusReport.debuffs,
    errors,
  };
}
