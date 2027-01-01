/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Centralized Skill, Status Effect & Reservation Database (Phase 03.4.1–03.4.4)
 *
 * Authoritative single source of truth for:
 *  - Four-category Skill schema (BASIC_ATTACK, ACTIVE_SKILL, ULTIMATE_SKILL, PASSIVE_SKILL)
 *  - Reusable Target, Effect, Resource, and Passive Trigger metadata (declarative, zero functions)
 *  - Centralized Status Effect Database (10 Buffs + 11 Debuffs, including enriched BLEED/BLEEDING)
 *  - Heisei Rider Batch 01 complete skill sets (Kuuga, Agito, Ryuki, Faiz, Blade — 20 skills)
 *  - Heisei Rider Batch 02 complete skill sets (Hibiki, Kabuto, Den-O, Kiva, Decade — 20 skills)
 *  - Heisei Rider Batch 03 complete skill sets (W, OOO, Fourze, Wizard, Gaim — 20 skills)
 *  - Heisei Rider Batch 04 complete skill sets (Drive, Ghost, Ex-Aid, Build, Zi-O — 20 skills)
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
  | 'ADDITIONAL_ATTACK'
  | 'ACTION_ADVANCE'
  | 'TEAM_AURA'
  | 'RESOURCE_GAIN'
  | 'RESOURCE_CONSUME'
  | 'DEATH_PREVENTION'
  | 'SELF_REVIVE'
  | 'ACTION_DELAY';

export type SkillScalingStat = 'HP' | 'ATK' | 'DEF' | 'SPD';

export type CombatResourceId =
  | 'DECADE_RIDER_CARD'
  | 'OOO_CORE_MEDAL'
  | 'GAIM_ARMOR_STACK'
  | 'DRIVE_GEAR_STACK'
  | 'BUILD_ANALYSIS_STACK'
  | 'ZIO_TIME_STACK';

export type PassiveTriggerType =
  | 'BATTLE_START'
  | 'WHILE_SOURCE_ALIVE'
  | 'BEFORE_BASIC_ATTACK'
  | 'AFTER_BASIC_ATTACK'
  | 'BEFORE_SKILL_USE'
  | 'AFTER_SKILL_USE'
  | 'AFTER_ULTIMATE_USE'
  | 'ON_CONDITIONAL_DAMAGE_EVAL'
  | 'ON_DAMAGE_DEALT'
  | 'ON_DAMAGE_RECEIVED'
  | 'ON_CRITICAL_HIT'
  | 'ON_ALLY_DAMAGE_RECEIVED'
  | 'ON_HP_THRESHOLD'
  | 'ON_ENEMY_DEFEAT'
  | 'ON_SOURCE_DEFEAT'
  | 'ON_BATTLE_END'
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

export interface DotExecutionRules {
  readonly criticalEligible: boolean;
  readonly blockEligible: boolean;
  readonly usesDefenseCalculation: boolean;
  readonly attributeAdvantageEnabled: boolean;
  readonly defensePenetrationEnabled: boolean;
  readonly initialTickImmediate: boolean;
  readonly finalTickBeforeExpiration: boolean;
  readonly sourceDefeatRemovesStatus: boolean;
  readonly targetDefeatRemovesStatus: boolean;
}

export interface CombatResourceDefinition {
  readonly resourceId: CombatResourceId;
  readonly displayName: string;
  readonly ownerRiderId: string;
  readonly initialValue: number;
  readonly minValue: number;
  readonly maxValue: number;
  readonly persistentBetweenBattles: boolean;
  readonly persistentInPlayerSave: boolean;
  readonly generatedBySkillId: string;
  readonly additionalGeneratedBySkillIds?: readonly string[];
  readonly consumedBySkillId: string | null;
  readonly maxGainPerExecution: number;
  readonly countsShieldAbsorbedHit: boolean;
  readonly excludesDamageOverTime?: boolean;
  readonly excludesAoEPerTargetBonus?: boolean;
  readonly resetOnNewBattle?: boolean;
  readonly perStackDefBonusPoints?: number;
  readonly perStackSpdBonusPoints?: number;
  readonly perStackDamageReductionPoints?: number;
  readonly description: string;
}

export interface DeathPreventionRules {
  readonly sharedTeamScope: boolean;
  readonly maxActivationsPerBattle: number;
  readonly initialAvailable: boolean;
  readonly resetsOnNewBattle: boolean;
  readonly persistentInPlayerSave: boolean;
  readonly requiresSourceAlive: boolean;
  readonly protectsCaster: boolean;
  readonly evaluationStage: 'AFTER_SHIELD_BEFORE_DEFEAT';
  readonly minimumHpOnSave: number;
  readonly postSaveHealMaxHpFraction: number;
  readonly healScalingSource: 'RECIPIENT_MAX_HP';
  readonly grantsInvincibility: boolean;
  readonly grantsStatusImmunity: boolean;
  readonly isRevive: boolean;
  readonly multiHitEvaluation: 'SEQUENTIAL_PER_HIT';
  readonly aoeEvaluation: 'DETERMINISTIC_ORDER';
}

export interface SelfReviveRules {
  readonly scope: 'SELF_ONLY';
  readonly canReviveOtherAllies: false;
  readonly maxActivationsPerBattle: number;
  readonly initialAvailable: boolean;
  readonly resetsOnNewBattle: boolean;
  readonly persistentInPlayerSave: boolean;
  readonly triggerCondition: 'FIRST_DEFEAT_IN_BATTLE';
  readonly restoresHpFractionOfMaxHp: number;
  readonly healScalingSource: 'CASTER_MAX_HP';
  readonly removesRemovableBuffsAndDebuffs: boolean;
  readonly clearsExistingShields: boolean;
  readonly resetsActionTimerToFullInterval: boolean;
  readonly preservesActiveSkillCooldown: boolean;
  readonly preservesUltimateSkillCooldown: boolean;
  readonly restoresFormationPosition: boolean;
  readonly restoresBattleSprite: boolean;
  readonly restoresControlPortrait: boolean;
  readonly restoresActionOrderEligibility: boolean;
  readonly grantsInvulnerability: boolean;
  readonly grantsImmediateExtraAction: boolean;
  readonly resolutionOrderAfterDeathPrevention: boolean;
  readonly requiredResolutionOrder: readonly string[];
}

export interface CooldownReductionRules {
  readonly targetSkillSlot: 'ACTIVE_SKILL';
  readonly reductionSeconds: number;
  readonly excludeCaster: boolean;
  readonly excludeDefeatedAllies: boolean;
  readonly affectsUltimateSkill: boolean;
  readonly minRemainingCooldown: number;
  readonly storesExcessReduction: boolean;
  readonly autoExecutesOnReady: boolean;
  readonly preservesSkillReservationOrder: boolean;
  readonly grantsAdditionalCharges: boolean;
}

export interface ActionDelayRules {
  readonly delayFractionOfFullActionInterval: number;
  readonly actionIntervalFormula: '300 / Effective SPD';
  readonly avConversionFormula: 'ceil(Remaining Action Time * 10000 / 300)';
  readonly modifiesAuthoritativeTimer: boolean;
  readonly directlyModifiesUiValues: boolean;
  readonly readyUnitMayReturnToWaiting: boolean;
  readonly interruptsExecutingAction: boolean;
  readonly preservesSerialActionExecution: boolean;
  readonly cancelsUnrelatedReservations: boolean;
  readonly modifiesSpeed: boolean;
  readonly usesSimulationTime: boolean;
  readonly appliesOnlyToSurvivingTargets: boolean;
  readonly finalizedInPhase: '04.4';
}

export interface AttributeResolutionPolicy {
  readonly mode: 'ADVANTAGE_AGAINST_LOCKED_TARGET' | 'CASTER_RESOLVED';
  readonly scope: 'CURRENT_DAMAGE_EFFECT_ONLY';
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
  /** Interval in seconds for DAMAGE_OVER_TIME effects (e.g. Burn = 2s, Bleeding = 2s). */
  readonly tickIntervalSeconds?: number | null;
  /** Whether reapplying replaces stored source reference (e.g. Burn = true, Bleeding = false). */
  readonly replacesSourceOnRefresh?: boolean;
  /** Whether each stack retains independent source attribution & ATK snapshot (e.g. Bleeding). */
  readonly preservePerStackSource?: boolean;
  readonly dotRules?: DotExecutionRules;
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
  readonly damageType?: 'DIRECT' | 'DAMAGE_OVER_TIME' | 'TRUE';
  readonly scalingStat?: SkillScalingStat | null;
  /** Multiplier expressed as decimal factor (e.g., 2.5 = 250% scaling stat) */
  readonly scalingMultiplier?: number | null;
  /** Number of hits for multi-hit attacks (total damage = hitCount * scalingMultiplier) */
  readonly hitCount?: number | null;
  readonly flatValue?: number | null;
  /** Percentage points 0..100 (e.g., 60 = 60% base application chance) */
  readonly activationProbability?: number | null;
  readonly durationSeconds?: number | null;
  /** Duration in owner/target completed actions (uses existing ACTIONS duration mode). */
  readonly durationActions?: number | null;
  readonly durationLabel?: string | null;
  readonly stackLimit?: number | null;
  /** Number of status stacks applied in a single application attempt (e.g. Kiva Active = 2). */
  readonly stackCountApplied?: number | null;
  readonly activationCondition?: string | null;
  readonly statusEffectId?: StatusId | null;
  /** Additional CRIT Rate in percentage points for this execution only (e.g. Faiz Sparkle Cut = 25) */
  readonly bonusCritRatePoints?: number | null;
  /** Target DEF ignored in percentage points for this execution only (e.g. Faiz Crimson Smash = 25) */
  readonly defIgnorePercent?: number | null;
  /** Outgoing Healing Bonus in percentage points (e.g. Hibiki Pure Sound = 20). */
  readonly healingBonusPoints?: number | null;
  /** Outgoing Damage Dealt bonus in percentage points (e.g. Den-O Aura = 10, Kabuto Passive = 20). */
  readonly damageDealtBonusPoints?: number | null;
  /** Effect Hit Rate bonus in percentage points (e.g. W Gaia Library = 20). */
  readonly effectHitRateBonusPoints?: number | null;
  /** Effect Resistance bonus in percentage points (e.g. Wizard Strike Wizard = 30). */
  readonly effectResistanceBonusPoints?: number | null;
  /** Block Rate bonus in percentage points (e.g. Gaim Orange Armor Guard = 25). */
  readonly blockRateBonusPoints?: number | null;
  /** Bonus CRIT DMG in percentage points per conditional stack (e.g. OOO TaToBa Scanning Charge = 15). */
  readonly bonusCritDamagePointsPerStack?: number | null;
  /** Passive DEF bonus in percentage points per stack (e.g. Gaim Armor Stack = 5, Zi-O Time Stack = 8). */
  readonly perStackDefBonusPoints?: number | null;
  /** Passive SPD bonus in percentage points per stack (e.g. Drive Gear Stack = 5). */
  readonly perStackSpdBonusPoints?: number | null;
  /** Passive damage received reduction in percentage points per stack (e.g. Build Analysis Stack = 4). */
  readonly perStackDamageReductionPoints?: number | null;
  /** Number of removable debuffs cleansed (e.g. Wizard Magic Restoration = 1). */
  readonly cleanseCount?: number | null;
  /** Selection order for Cleanse when multiple removable debuffs exist. */
  readonly cleansePriority?: 'OLDEST_FIRST' | 'NEWEST_FIRST' | null;
  /** Explicit stat-scaling owner for Shield/Heal/Death Prevention metadata. */
  readonly scalingSource?: 'CASTER_MAX_HP' | 'RECIPIENT_MAX_HP' | 'CASTER_DEF' | 'CASTER_ATK' | null;
  /** Whether execution snapshots stacks and effective stats at start of resolution (e.g. Gaim Orange Charge). */
  readonly snapshotExecution?: boolean;
  /** Declarative Death Prevention configuration (e.g. Wizard The Last Hope). */
  readonly deathPreventionRules?: DeathPreventionRules;
  /** Declarative Self-Revive configuration (e.g. Ghost Undying Soul — strictly self-only). */
  readonly selfReviveRules?: SelfReviveRules;
  /** Declarative Cooldown Reduction configuration (e.g. Ex-Aid Mighty Critical Strike). */
  readonly cooldownReductionRules?: CooldownReductionRules;
  /** Declarative Action Delay configuration (e.g. Zi-O Time Distortion / Time Break). */
  readonly actionDelayRules?: ActionDelayRules;
  /** Fraction of full Action Interval to advance readiness (e.g. Kabuto Ultimate = 0.30). */
  readonly actionAdvanceFraction?: number | null;
  /** Fraction of full Action Interval to delay remaining action time (e.g. Zi-O Active = 0.25, Ult = 0.30). */
  readonly actionDelayFraction?: number | null;
  /** Active Skill cooldown reduction in simulation seconds (e.g. Ex-Aid Ultimate = 5). */
  readonly cooldownReductionSeconds?: number | null;
  /** Per-stack bonus scaling multiplier (e.g. Blade Lightning Blast = 0.4 per Rouse Stack) */
  readonly perStackScalingMultiplier?: number | null;
  readonly maxAdditionalScalingMultiplier?: number | null;
  /** Multiplicative bonus factor per stack applied to base coefficient (e.g. Kiva 0.08, Decade 0.10). */
  readonly perStackBonusFactor?: number | null;
  readonly maxConditionalStacks?: number | null;
  readonly conditionalMultiplierMode?: 'ADDITIVE_TO_BASE_COEFFICIENT' | 'MULTIPLICATIVE_TO_BASE_COEFFICIENT' | null;
  /** Required status on target for conditional damage bonuses (e.g. Drive Speed Drop → SLOW / SPD Down). */
  readonly conditionalRequiredStatusId?: StatusId | null;
  /** Conditional bonus multiplier fraction (e.g. Drive Speed Drop = 0.25 → ×1.25 = 600% ATK). */
  readonly conditionalDamageBonusFraction?: number | null;
  /** Guarantees conditional bonus is never double-applied on the same execution. */
  readonly doesNotDoubleApply?: boolean;
  /** Character-specific stack identifier (not global Energy/AP) */
  readonly stackMechanicName?: string | null;
  readonly consumesStacks?: boolean;
  readonly doesNotConsumeTargetStatus?: boolean;
  readonly doesNotResetTargetStatusDuration?: boolean;
  readonly includeCaster?: boolean;
  readonly excludeCaster?: boolean;
  readonly livingTargetsOnly?: boolean;
  readonly lowestHpMode?: 'HP_RATIO' | 'ABSOLUTE_HP' | null;
  readonly noRevive?: boolean;
  readonly appliesAfterDamage?: boolean;
  readonly appliesAfterCurrentAbility?: boolean;
  readonly nonRetroactive?: boolean;
  readonly excludesDamageOverTime?: boolean;
  readonly noExtraAction?: boolean;
  readonly auraSourceBound?: boolean;
  readonly modifierCategory?:
    | 'ATK_UP'
    | 'DEF_UP'
    | 'SPD_UP'
    | 'CRIT_RATE_UP'
    | 'HEALING_BONUS'
    | 'DAMAGE_DEALT'
    | 'DAMAGE_RECEIVED_REDUCTION'
    | 'EFFECT_HIT_RATE'
    | 'EFFECT_RESISTANCE'
    | 'BLOCK_RATE'
    | null;
  /** Optional attack-specific Attribute override strategy (e.g. Decade Dimension Slash). */
  readonly attributeResolution?: AttributeResolutionPolicy;
  /** Optional temporary combat resource reference (e.g. DECADE_RIDER_CARD, OOO_CORE_MEDAL, GAIM_ARMOR_STACK). */
  readonly resourceId?: CombatResourceId | null;
  readonly resourceAmount?: number | null;
  readonly applicationRule?: string | null;
  /** Marks declarative metadata whose runtime combat handler is not implemented yet. */
  readonly pendingRuntimeImplementation?: boolean;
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
    accentColor: null, // Uses Rider Attribute accent color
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
  WHILE_SOURCE_ALIVE: 'While Source Alive',
  BEFORE_BASIC_ATTACK: 'Before Basic Attack',
  AFTER_BASIC_ATTACK: 'After Basic Attack',
  BEFORE_SKILL_USE: 'Before Skill Use',
  AFTER_SKILL_USE: 'After Skill Use',
  AFTER_ULTIMATE_USE: 'After Ultimate Use',
  ON_CONDITIONAL_DAMAGE_EVAL: 'On Conditional Damage Evaluation',
  ON_DAMAGE_DEALT: 'On Damaging Ability',
  ON_DAMAGE_RECEIVED: 'On Damage Received',
  ON_CRITICAL_HIT: 'On Critical Hit',
  ON_ALLY_DAMAGE_RECEIVED: 'On Ally Damage Received',
  ON_HP_THRESHOLD: 'On HP Threshold',
  ON_ENEMY_DEFEAT: 'On Enemy Defeat',
  ON_SOURCE_DEFEAT: 'On Source Defeat',
  ON_BATTLE_END: 'On Battle End',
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
  ACTION_ADVANCE: 'Action Advance',
  TEAM_AURA: 'Team Aura',
  RESOURCE_GAIN: 'Resource Gain',
  RESOURCE_CONSUME: 'Resource Consume',
  DEATH_PREVENTION: 'Death Prevention',
  SELF_REVIVE: 'Self-Revive',
  ACTION_DELAY: 'Action Delay',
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
    statusName: 'Bleeding',
    statusCategory: 'DEBUFF',
    effectKind: 'DAMAGE_OVER_TIME',
    description:
      'Deals 15% of the applying unit’s ATK per stack every 2s for 10s (max 5 stacks). Cannot crit or be blocked, uses DEF calculation, and ignores Attribute advantage. Reapplication refreshes shared duration while preserving each stack’s source ATK snapshot.',
    iconAsset: null,
    duration: 10,
    durationUnit: 'SECONDS',
    tickIntervalSeconds: 2,
    replacesSourceOnRefresh: false,
    preservePerStackSource: true,
    dotRules: {
      criticalEligible: false,
      blockEligible: false,
      usesDefenseCalculation: true,
      attributeAdvantageEnabled: false,
      defensePenetrationEnabled: false,
      initialTickImmediate: false,
      finalTickBeforeExpiration: true,
      sourceDefeatRemovesStatus: false,
      targetDefeatRemovesStatus: true,
    },
    stackLimit: 5,
    stackingRule: 'STACK',
    refreshRule: 'REFRESH_DURATION',
    removable: true,
    effectModifiers: [
      {
        stat: 'ATK',
        value: 15,
        unit: 'PERCENT_POINTS',
        note: '15% source ATK per stack per 2s tick; max 5 stacks per target; DoT uses Damage Engine.',
      },
    ],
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

/** Alias mapping so references to "BLEEDING" resolve to the single canonical "BLEED" entry. */
export const STATUS_ID_ALIASES: Readonly<Record<string, StatusId>> = {
  BLEEDING: 'BLEED',
};

export function getStatusEffectById(
  statusId: StatusId | 'BLEEDING' | string | null | undefined
): StatusEffectDefinition | undefined {
  if (!statusId) return undefined;
  const canonical = STATUS_ID_ALIASES[statusId] ?? (statusId as StatusId);
  return STATUS_EFFECT_BY_ID[canonical];
}

// =============================================================================
// TEMPORARY COMBAT RESOURCE DEFINITIONS (PHASE 03.4.3–03.4.4)
// =============================================================================

export const COMBAT_RESOURCES: Readonly<Record<CombatResourceId, CombatResourceDefinition>> = {
  DECADE_RIDER_CARD: {
    resourceId: 'DECADE_RIDER_CARD',
    displayName: 'Rider Card',
    ownerRiderId: 'heisei_10_decade',
    initialValue: 0,
    minValue: 0,
    maxValue: 3,
    persistentBetweenBattles: false,
    persistentInPlayerSave: false,
    generatedBySkillId: 'skill_heisei_10_decade_base_active',
    consumedBySkillId: 'skill_heisei_10_decade_base_ultimate',
    maxGainPerExecution: 1,
    countsShieldAbsorbedHit: true,
    resetOnNewBattle: true,
    description:
      'Temporary battle-only resource accumulated by executing Attack Ride: Dimension Slash (max 3). Increases Final Attack Ride: Decade damage by 10% per Card and consumes all Cards upon successful resolution.',
  },
  OOO_CORE_MEDAL: {
    resourceId: 'OOO_CORE_MEDAL',
    displayName: 'Core Medal',
    ownerRiderId: 'heisei_12_ooo',
    initialValue: 0,
    minValue: 0,
    maxValue: 3,
    persistentBetweenBattles: false,
    persistentInPlayerSave: false,
    generatedBySkillId: 'skill_heisei_12_ooo_base_active',
    additionalGeneratedBySkillIds: ['skill_heisei_12_ooo_base_basic'],
    consumedBySkillId: 'skill_heisei_12_ooo_base_ultimate',
    maxGainPerExecution: 1,
    countsShieldAbsorbedHit: true,
    excludesDamageOverTime: true,
    resetOnNewBattle: true,
    description:
      'Temporary battle-only resource accumulated by executing Tora Claw or Medajalibur Assault (max 3, 1 per execution). Grants +15 percentage points CRIT DMG per Core Medal on TaToBa Scanning Charge (max +45 pp) and consumes all Medals upon successful resolution. Pending runtime implementation.',
  },
  GAIM_ARMOR_STACK: {
    resourceId: 'GAIM_ARMOR_STACK',
    displayName: 'Armor Stack',
    ownerRiderId: 'heisei_15_gaim',
    initialValue: 0,
    minValue: 0,
    maxValue: 5,
    persistentBetweenBattles: false,
    persistentInPlayerSave: false,
    generatedBySkillId: 'skill_heisei_15_gaim_base_passive',
    consumedBySkillId: 'skill_heisei_15_gaim_base_ultimate',
    maxGainPerExecution: 1,
    countsShieldAbsorbedHit: true,
    excludesDamageOverTime: true,
    resetOnNewBattle: true,
    perStackDefBonusPoints: 5,
    description:
      'Temporary battle-only stack accumulated when Gaim receives a successful direct attack ability execution (max 5, 1 per ability execution). Grants +5% DEF per stack (max +25%). Orange Charge snapshots stacks and effective DEF, adds +25% DEF scaling per stack (up to 375% DEF), and consumes all stacks upon successful resolution. Pending runtime implementation.',
  },
  DRIVE_GEAR_STACK: {
    resourceId: 'DRIVE_GEAR_STACK',
    displayName: 'Gear Stack',
    ownerRiderId: 'heisei_16_drive',
    initialValue: 0,
    minValue: 0,
    maxValue: 5,
    persistentBetweenBattles: false,
    persistentInPlayerSave: false,
    generatedBySkillId: 'skill_heisei_16_drive_base_basic',
    additionalGeneratedBySkillIds: ['skill_heisei_16_drive_base_active'],
    consumedBySkillId: null,
    maxGainPerExecution: 1,
    countsShieldAbsorbedHit: true,
    excludesDamageOverTime: true,
    resetOnNewBattle: true,
    perStackSpdBonusPoints: 5,
    description:
      'Temporary battle-only stack gained after Drive executes a successful Basic Attack or Active Skill (max 5, 1 per ability execution; multi-hit and DoT do not grant extra stacks). Grants +5% SPD per stack (max +25%; e.g. 125 × 1.25 = 156.25 SPD). Persists until battle end; not saved. Pending runtime implementation.',
  },
  BUILD_ANALYSIS_STACK: {
    resourceId: 'BUILD_ANALYSIS_STACK',
    displayName: 'Analysis Stack',
    ownerRiderId: 'heisei_19_build',
    initialValue: 0,
    minValue: 0,
    maxValue: 5,
    persistentBetweenBattles: false,
    persistentInPlayerSave: false,
    generatedBySkillId: 'skill_heisei_19_build_base_passive',
    consumedBySkillId: null,
    maxGainPerExecution: 1,
    countsShieldAbsorbedHit: true,
    excludesDamageOverTime: true,
    resetOnNewBattle: true,
    perStackDamageReductionPoints: 4,
    description:
      'Temporary battle-only stack gained after Build receives a successful direct damaging attack (max 5, 1 per incoming ability execution; multi-hit and DoT excluded; non-retroactive). Grants 4% damage received reduction per stack (max 20%; e.g. 500 × 0.80 = 400 before Shield). Persists until battle end; not saved. Pending runtime implementation.',
  },
  ZIO_TIME_STACK: {
    resourceId: 'ZIO_TIME_STACK',
    displayName: 'Time Stack',
    ownerRiderId: 'heisei_20_zi_o',
    initialValue: 0,
    minValue: 0,
    maxValue: 5,
    persistentBetweenBattles: false,
    persistentInPlayerSave: false,
    generatedBySkillId: 'skill_heisei_20_zi_o_base_active',
    additionalGeneratedBySkillIds: ['skill_heisei_20_zi_o_base_ultimate'],
    consumedBySkillId: null,
    maxGainPerExecution: 1,
    countsShieldAbsorbedHit: false,
    excludesDamageOverTime: true,
    excludesAoEPerTargetBonus: true,
    resetOnNewBattle: true,
    perStackDefBonusPoints: 8,
    description:
      'Temporary battle-only stack gained after Zi-O successfully executes an Active Skill or Ultimate Skill (max 5, 1 per execution; AoE does not grant extra stacks per target; canceled/invalid abilities do not grant stacks). Grants +8% DEF per stack (max +40%; e.g. 235 × 1.40 = 329 DEF). Applies after triggering ability resolves. Persists until battle end; not saved. Pending runtime implementation.',
  },
};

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

export const BATCH_02_SKILL_IDS = {
  hibiki: {
    basicAttack: 'skill_heisei_06_hibiki_base_basic',
    activeSkill: 'skill_heisei_06_hibiki_base_active',
    ultimateSkill: 'skill_heisei_06_hibiki_base_ultimate',
    passiveSkill: 'skill_heisei_06_hibiki_base_passive',
  },
  kabuto: {
    basicAttack: 'skill_heisei_07_kabuto_base_basic',
    activeSkill: 'skill_heisei_07_kabuto_base_active',
    ultimateSkill: 'skill_heisei_07_kabuto_base_ultimate',
    passiveSkill: 'skill_heisei_07_kabuto_base_passive',
  },
  denO: {
    basicAttack: 'skill_heisei_08_den_o_base_basic',
    activeSkill: 'skill_heisei_08_den_o_base_active',
    ultimateSkill: 'skill_heisei_08_den_o_base_ultimate',
    passiveSkill: 'skill_heisei_08_den_o_base_passive',
  },
  kiva: {
    basicAttack: 'skill_heisei_09_kiva_base_basic',
    activeSkill: 'skill_heisei_09_kiva_base_active',
    ultimateSkill: 'skill_heisei_09_kiva_base_ultimate',
    passiveSkill: 'skill_heisei_09_kiva_base_passive',
  },
  decade: {
    basicAttack: 'skill_heisei_10_decade_base_basic',
    activeSkill: 'skill_heisei_10_decade_base_active',
    ultimateSkill: 'skill_heisei_10_decade_base_ultimate',
    passiveSkill: 'skill_heisei_10_decade_base_passive',
  },
} as const;

export const BATCH_03_SKILL_IDS = {
  w: {
    basicAttack: 'skill_heisei_11_w_base_basic',
    activeSkill: 'skill_heisei_11_w_base_active',
    ultimateSkill: 'skill_heisei_11_w_base_ultimate',
    passiveSkill: 'skill_heisei_11_w_base_passive',
  },
  ooo: {
    basicAttack: 'skill_heisei_12_ooo_base_basic',
    activeSkill: 'skill_heisei_12_ooo_base_active',
    ultimateSkill: 'skill_heisei_12_ooo_base_ultimate',
    passiveSkill: 'skill_heisei_12_ooo_base_passive',
  },
  fourze: {
    basicAttack: 'skill_heisei_13_fourze_base_basic',
    activeSkill: 'skill_heisei_13_fourze_base_active',
    ultimateSkill: 'skill_heisei_13_fourze_base_ultimate',
    passiveSkill: 'skill_heisei_13_fourze_base_passive',
  },
  wizard: {
    basicAttack: 'skill_heisei_14_wizard_base_basic',
    activeSkill: 'skill_heisei_14_wizard_base_active',
    ultimateSkill: 'skill_heisei_14_wizard_base_ultimate',
    passiveSkill: 'skill_heisei_14_wizard_base_passive',
  },
  gaim: {
    basicAttack: 'skill_heisei_15_gaim_base_basic',
    activeSkill: 'skill_heisei_15_gaim_base_active',
    ultimateSkill: 'skill_heisei_15_gaim_base_ultimate',
    passiveSkill: 'skill_heisei_15_gaim_base_passive',
  },
} as const;

/**
 * Approved ASCII-only filenames for Batch 03 assets (integrated in Phase 03.4.4-C).
 */
export const BATCH_03_FUTURE_ASSET_REFERENCES = {
  skillIcons: {
    [BATCH_03_SKILL_IDS.w.basicAttack]: 'w_cyclone_punch.png',
    [BATCH_03_SKILL_IDS.w.activeSkill]: 'w_cyclone_acceleration.png',
    [BATCH_03_SKILL_IDS.w.ultimateSkill]: 'w_joker_extreme.png',
    [BATCH_03_SKILL_IDS.w.passiveSkill]: 'w_gaia_library.png',
    [BATCH_03_SKILL_IDS.ooo.basicAttack]: 'ooo_tora_claw.png',
    [BATCH_03_SKILL_IDS.ooo.activeSkill]: 'ooo_medajalibur_assault.png',
    [BATCH_03_SKILL_IDS.ooo.ultimateSkill]: 'ooo_tatoba_scanning_charge.png',
    [BATCH_03_SKILL_IDS.ooo.passiveSkill]: 'ooo_core_medal_resonance.png',
    [BATCH_03_SKILL_IDS.fourze.basicAttack]: 'fourze_rocket_punch.png',
    [BATCH_03_SKILL_IDS.fourze.activeSkill]: 'fourze_shield_module.png',
    [BATCH_03_SKILL_IDS.fourze.ultimateSkill]: 'fourze_rocket_drill_limit_break.png',
    [BATCH_03_SKILL_IDS.fourze.passiveSkill]: 'fourze_power_of_friendship.png',
    [BATCH_03_SKILL_IDS.wizard.basicAttack]: 'wizard_flame_slash.png',
    [BATCH_03_SKILL_IDS.wizard.activeSkill]: 'wizard_magic_restoration.png',
    [BATCH_03_SKILL_IDS.wizard.ultimateSkill]: 'wizard_strike_wizard.png',
    [BATCH_03_SKILL_IDS.wizard.passiveSkill]: 'wizard_the_last_hope.png',
    [BATCH_03_SKILL_IDS.gaim.basicAttack]: 'gaim_daidaimaru_slash.png',
    [BATCH_03_SKILL_IDS.gaim.activeSkill]: 'gaim_orange_armor_guard.png',
    [BATCH_03_SKILL_IDS.gaim.ultimateSkill]: 'gaim_orange_charge.png',
    [BATCH_03_SKILL_IDS.gaim.passiveSkill]: 'gaim_unbreakable_samurai.png',
  },
  battleSprites: {
    heisei_11_w: 'w_cyclonejoker_battle_idle.png',
    heisei_12_ooo: 'ooo_tatoba_battle_idle.png',
    heisei_13_fourze: 'fourze_base_battle_idle.png',
    heisei_14_wizard: 'wizard_flame_battle_idle.png',
    heisei_15_gaim: 'gaim_orange_battle_idle.png',
  },
} as const;

export const BATCH_04_SKILL_IDS = {
  drive: {
    basicAttack: 'skill_heisei_16_drive_base_basic',
    activeSkill: 'skill_heisei_16_drive_base_active',
    ultimateSkill: 'skill_heisei_16_drive_base_ultimate',
    passiveSkill: 'skill_heisei_16_drive_base_passive',
  },
  ghost: {
    basicAttack: 'skill_heisei_17_ghost_base_basic',
    activeSkill: 'skill_heisei_17_ghost_base_active',
    ultimateSkill: 'skill_heisei_17_ghost_base_ultimate',
    passiveSkill: 'skill_heisei_17_ghost_base_passive',
  },
  exAid: {
    basicAttack: 'skill_heisei_18_ex_aid_base_basic',
    activeSkill: 'skill_heisei_18_ex_aid_base_active',
    ultimateSkill: 'skill_heisei_18_ex_aid_base_ultimate',
    passiveSkill: 'skill_heisei_18_ex_aid_base_passive',
  },
  build: {
    basicAttack: 'skill_heisei_19_build_base_basic',
    activeSkill: 'skill_heisei_19_build_base_active',
    ultimateSkill: 'skill_heisei_19_build_base_ultimate',
    passiveSkill: 'skill_heisei_19_build_base_passive',
  },
  ziO: {
    basicAttack: 'skill_heisei_20_zi_o_base_basic',
    activeSkill: 'skill_heisei_20_zi_o_base_active',
    ultimateSkill: 'skill_heisei_20_zi_o_base_ultimate',
    passiveSkill: 'skill_heisei_20_zi_o_base_passive',
  },
} as const;

/**
 * Approved ASCII-only filenames for future Batch 04 assets (placeholders active until supplied).
 */
export const BATCH_04_FUTURE_ASSET_REFERENCES = {
  skillIcons: {
    [BATCH_04_SKILL_IDS.drive.basicAttack]: 'drive_handle_ken_slash.png',
    [BATCH_04_SKILL_IDS.drive.activeSkill]: 'drive_speed_overdrive.png',
    [BATCH_04_SKILL_IDS.drive.ultimateSkill]: 'drive_speed_drop.png',
    [BATCH_04_SKILL_IDS.drive.passiveSkill]: 'drive_top_gear.png',
    [BATCH_04_SKILL_IDS.ghost.basicAttack]: 'ghost_gan_gun_saber_slash.png',
    [BATCH_04_SKILL_IDS.ghost.activeSkill]: 'ghost_soul_resonance.png',
    [BATCH_04_SKILL_IDS.ghost.ultimateSkill]: 'ghost_omega_drive.png',
    [BATCH_04_SKILL_IDS.ghost.passiveSkill]: 'ghost_undying_soul.png',
    [BATCH_04_SKILL_IDS.exAid.basicAttack]: 'exaid_gashacon_breaker.png',
    [BATCH_04_SKILL_IDS.exAid.activeSkill]: 'exaid_recovery_item.png',
    [BATCH_04_SKILL_IDS.exAid.ultimateSkill]: 'exaid_mighty_critical_strike.png',
    [BATCH_04_SKILL_IDS.exAid.passiveSkill]: 'exaid_genius_gamer.png',
    [BATCH_04_SKILL_IDS.build.basicAttack]: 'build_drill_crusher_slash.png',
    [BATCH_04_SKILL_IDS.build.activeSkill]: 'build_tank_defense.png',
    [BATCH_04_SKILL_IDS.build.ultimateSkill]: 'build_vortex_finish.png',
    [BATCH_04_SKILL_IDS.build.passiveSkill]: 'build_best_match_analysis.png',
    [BATCH_04_SKILL_IDS.ziO.basicAttack]: 'zio_zikan_girade_slash.png',
    [BATCH_04_SKILL_IDS.ziO.activeSkill]: 'zio_time_distortion.png',
    [BATCH_04_SKILL_IDS.ziO.ultimateSkill]: 'zio_time_break.png',
    [BATCH_04_SKILL_IDS.ziO.passiveSkill]: 'zio_king_of_time.png',
  },
  battleSprites: {
    heisei_16_drive: 'drive_type_speed_battle_idle.png',
    heisei_17_ghost: 'ghost_ore_battle_idle.png',
    heisei_18_ex_aid: 'exaid_action_gamer_lv2_battle_idle.png',
    heisei_19_build: 'build_rabbittank_battle_idle.png',
    heisei_20_zi_o: 'zio_base_battle_idle.png',
  },
} as const;

// =============================================================================
// CENTRALIZED SKILL DATABASE (BATCH 01–04: 80 PRIMARY SKILLS)
// =============================================================================

export const SKILL_DATABASE: readonly SkillDefinition[] = [
  // ---- 01. KUUGA (MIGHTY FORM — SSR FORCE DPS) ----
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

  // ---- 02. AGITO (GROUND FORM — SSR COSMIC TANK) ----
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

  // ---- 03. RYUKI (BASE FORM — SR FORCE DPS) ----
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

  // ---- 04. FAIZ (BASE FORM — SSR TECH DPS) ----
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

  // ---- 05. BLADE (BASE FORM — SR TECH DPS) ----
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

  // ===========================================================================
  // HEISEI RIDER BATCH 02 (PHASE 03.4.3 — HIBIKI, KABUTO, DEN-O, KIVA, DECADE)
  // ===========================================================================

  // ---- 06. HIBIKI (BASE FORM — SR MYSTIC SUPPORT — RESONANCE HEALER) ----
  {
    skillId: BATCH_02_SKILL_IDS.hibiki.basicAttack,
    riderId: 'heisei_06_hibiki',
    formId: 'form_heisei_06_hibiki_base',
    skillName: 'Ongekibou Strike',
    skillType: 'BASIC_ATTACK',
    description:
      'Strike a single enemy with the Ongekibou weapon, dealing damage equal to 100% of ATK.',
    iconAsset: '/assets/skills/hibiki_ongekibou_strike.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        damageType: 'DIRECT',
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
    skillId: BATCH_02_SKILL_IDS.hibiki.activeSkill,
    riderId: 'heisei_06_hibiki',
    formId: 'form_heisei_06_hibiki_base',
    skillName: 'Purifying Resonance',
    skillType: 'ACTIVE_SKILL',
    description:
      'Release a purifying resonance that restores HP to all living allies (including Hibiki) equal to 15% of Hibiki’s Max HP per recipient. Cannot exceed Max HP or revive defeated allies.',
    iconAsset: '/assets/skills/hibiki_purifying_resonance.png',
    targetType: 'ALL_ALLIES',
    cooldownSeconds: 25,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'HEAL',
        target: 'ALL_ALLIES',
        scalingStat: 'HP',
        scalingMultiplier: 0.15,
        activationProbability: 100,
        includeCaster: true,
        livingTargetsOnly: true,
        noRevive: true,
        applicationRule:
          'Heals each living ally (including Hibiki) for 15% of Hibiki’s Max HP, clamped to missing HP. Healing Bonus applies via centralized healing rules.',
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
    skillId: BATCH_02_SKILL_IDS.hibiki.ultimateSkill,
    riderId: 'heisei_06_hibiki',
    formId: 'form_heisei_06_hibiki_base',
    skillName: 'Ongeki Da: Bakuretsu Kyoda',
    skillType: 'ULTIMATE_SKILL',
    description:
      'Unleash a powerful sound-based finishing attack, dealing 200% ATK damage to all living enemies and increasing the DEF of all living allies (including Hibiki) by 25% for 10 seconds.',
    iconAsset: '/assets/skills/hibiki_bakuretsu_kyoda.png',
    targetType: 'ALL_ENEMIES',
    secondaryTargetType: 'ALL_ALLIES',
    cooldownSeconds: 70,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        damageType: 'DIRECT',
        target: 'ALL_ENEMIES',
        scalingStat: 'ATK',
        scalingMultiplier: 2.0,
        activationProbability: 100,
        livingTargetsOnly: true,
      },
      {
        effectType: 'APPLY_BUFF',
        target: 'ALL_ALLIES',
        statusEffectId: 'DEF_UP',
        flatValue: 25,
        durationSeconds: 10,
        activationProbability: 100,
        includeCaster: true,
        livingTargetsOnly: true,
        modifierCategory: 'DEF_UP',
        applicationRule: 'Separate allied target resolution from enemy damage effect.',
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
    skillId: BATCH_02_SKILL_IDS.hibiki.passiveSkill,
    riderId: 'heisei_06_hibiki',
    formId: 'form_heisei_06_hibiki_base',
    skillName: 'Pure Sound',
    skillType: 'PASSIVE_SKILL',
    description:
      'Increase Hibiki’s outgoing Healing Bonus by 20 percentage points throughout combat while active. Applied once.',
    iconAsset: '/assets/skills/hibiki_pure_sound.png',
    targetType: 'SELF',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'MODIFY_STAT',
        target: 'SELF',
        flatValue: 20,
        healingBonusPoints: 20,
        modifierCategory: 'HEALING_BONUS',
        durationLabel: 'Active while passive is active',
        applicationRule: 'Increases outgoing Healing Bonus by +20 percentage points (not applied twice).',
      },
    ],
    passiveTrigger: 'WHILE_SOURCE_ALIVE',
    activationConditions: ['Active throughout combat while Hibiki is alive'],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  },

  // ---- 07. KABUTO (RIDER FORM — SSR NATURE DPS — SPEED ASSASSIN) ----
  {
    skillId: BATCH_02_SKILL_IDS.kabuto.basicAttack,
    riderId: 'heisei_07_kabuto',
    formId: 'form_heisei_07_kabuto_base',
    skillName: 'Rider Punch',
    skillType: 'BASIC_ATTACK',
    description: 'Deliver a powerful punch to a single enemy, dealing 100% ATK damage.',
    iconAsset: '/assets/skills/kabuto_rider_punch.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        damageType: 'DIRECT',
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
    skillId: BATCH_02_SKILL_IDS.kabuto.activeSkill,
    riderId: 'heisei_07_kabuto',
    formId: 'form_heisei_07_kabuto_base',
    skillName: 'Clock Up',
    skillType: 'ACTIVE_SKILL',
    description:
      'Strike a single enemy with high-speed movement, dealing 220% ATK damage and increasing Kabuto’s SPD by 40% for 8 seconds.',
    iconAsset: '/assets/skills/kabuto_clock_up.png',
    targetType: 'SINGLE_ENEMY',
    secondaryTargetType: 'SELF',
    cooldownSeconds: 25,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        damageType: 'DIRECT',
        target: 'SINGLE_ENEMY',
        scalingStat: 'ATK',
        scalingMultiplier: 2.2,
        activationProbability: 100,
      },
      {
        effectType: 'APPLY_BUFF',
        target: 'SELF',
        statusEffectId: 'SPD_UP',
        flatValue: 40,
        durationSeconds: 8,
        activationProbability: 100,
        modifierCategory: 'SPD_UP',
        applicationRule:
          'Temporary effective-stat SPD modifier (+40%). Preserves Action Timer progress ratio; never mutates base SPD.',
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
    skillId: BATCH_02_SKILL_IDS.kabuto.ultimateSkill,
    riderId: 'heisei_07_kabuto',
    formId: 'form_heisei_07_kabuto_base',
    skillName: 'Rider Kick',
    skillType: 'ULTIMATE_SKILL',
    description:
      'Perform Kabuto’s signature Rider Kick, dealing 480% ATK damage to one enemy and advancing his next Basic Attack readiness by 30% of a full Action Interval.',
    iconAsset: '/assets/skills/kabuto_rider_kick.png',
    targetType: 'SINGLE_ENEMY',
    secondaryTargetType: 'SELF',
    cooldownSeconds: 65,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        damageType: 'DIRECT',
        target: 'SINGLE_ENEMY',
        scalingStat: 'ATK',
        scalingMultiplier: 4.8,
        activationProbability: 100,
      },
      {
        effectType: 'ACTION_ADVANCE',
        target: 'SELF',
        actionAdvanceFraction: 0.3,
        flatValue: 30,
        noExtraAction: true,
        appliesAfterDamage: true,
        applicationRule:
          'Reduces next applicable Basic Attack timer by 30% of full Action Interval (clamped to 0). Never grants an Extra Action or duplicate READY entry.',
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
    skillId: BATCH_02_SKILL_IDS.kabuto.passiveSkill,
    riderId: 'heisei_07_kabuto',
    formId: 'form_heisei_07_kabuto_base',
    skillName: 'Walking the Path of Heaven',
    skillType: 'PASSIVE_SKILL',
    description:
      'Deal 20% additional direct damage against enemies whose Effective SPD is strictly lower than Kabuto’s. Equal SPD grants no bonus. Does not affect Damage over Time.',
    iconAsset: '/assets/skills/kabuto_walking_path_of_heaven.png',
    targetType: 'SELF',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'CONDITIONAL_EFFECT',
        target: 'SELF',
        flatValue: 20,
        damageDealtBonusPoints: 20,
        modifierCategory: 'DAMAGE_DEALT',
        excludesDamageOverTime: true,
        activationCondition: 'Caster Effective SPD > Target Effective SPD (strict inequality)',
        applicationRule:
          'Evaluated using effective combat SPD, not rounded Action Values. Excludes Damage over Time.',
      },
    ],
    passiveTrigger: 'ON_CONDITIONAL_DAMAGE_EVAL',
    activationConditions: [
      'Caster Effective SPD > Target Effective SPD',
      'Direct damage only (excludes DoT)',
    ],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  },

  // ---- 08. DEN-O (SWORD FORM — SSR FORCE SUPPORT — OFFENSIVE SUPPORT) ----
  {
    skillId: BATCH_02_SKILL_IDS.denO.basicAttack,
    riderId: 'heisei_08_den_o',
    formId: 'form_heisei_08_den_o_base',
    skillName: 'DenGasher Slash',
    skillType: 'BASIC_ATTACK',
    description: 'Slash a single enemy using DenGasher in Sword Mode, dealing 100% ATK damage.',
    iconAsset: '/assets/skills/deno_dengasher_slash.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        damageType: 'DIRECT',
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
    skillId: BATCH_02_SKILL_IDS.denO.activeSkill,
    riderId: 'heisei_08_den_o',
    formId: 'form_heisei_08_den_o_base',
    skillName: 'Ore, Sanjou!',
    skillType: 'ACTIVE_SKILL',
    description:
      'Inspire the team, increasing the ATK of all living allies (including Den-O) by 25% for 10 seconds. Non-damaging support ability.',
    iconAsset: '/assets/skills/deno_ore_sanjou.png',
    targetType: 'ALL_ALLIES',
    cooldownSeconds: 25,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'APPLY_BUFF',
        target: 'ALL_ALLIES',
        statusEffectId: 'ATK_UP',
        flatValue: 25,
        durationSeconds: 10,
        activationProbability: 100,
        includeCaster: true,
        livingTargetsOnly: true,
        modifierCategory: 'ATK_UP',
        applicationRule: 'Non-damaging team buff; modifies effective ATK without generating a damage event.',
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
    skillId: BATCH_02_SKILL_IDS.denO.ultimateSkill,
    riderId: 'heisei_08_den_o',
    formId: 'form_heisei_08_den_o_base',
    skillName: 'Extreme Slash',
    skillType: 'ULTIMATE_SKILL',
    description:
      'Perform a finishing slash dealing 400% ATK damage to one enemy, then increasing the CRIT Rate of all living allies (including Den-O) by 20 percentage points for 10 seconds.',
    iconAsset: '/assets/skills/deno_extreme_slash.png',
    targetType: 'SINGLE_ENEMY',
    secondaryTargetType: 'ALL_ALLIES',
    cooldownSeconds: 70,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        damageType: 'DIRECT',
        target: 'SINGLE_ENEMY',
        scalingStat: 'ATK',
        scalingMultiplier: 4.0,
        activationProbability: 100,
      },
      {
        effectType: 'APPLY_BUFF',
        target: 'ALL_ALLIES',
        statusEffectId: 'CRIT_RATE_UP',
        flatValue: 20,
        bonusCritRatePoints: 20,
        durationSeconds: 10,
        activationProbability: 100,
        includeCaster: true,
        livingTargetsOnly: true,
        appliesAfterDamage: true,
        modifierCategory: 'CRIT_RATE_UP',
        applicationRule:
          'Applies after Ultimate damage resolves. Adds +20 percentage points to allied CRIT Rate without affecting the triggering hit.',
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
    skillId: BATCH_02_SKILL_IDS.denO.passiveSkill,
    riderId: 'heisei_08_den_o',
    formId: 'form_heisei_08_den_o_base',
    skillName: 'Climax Spirit',
    skillType: 'PASSIVE_SKILL',
    description:
      'Team Aura: Increase Damage Dealt by all living allies (including Den-O) by 10% while Den-O remains alive. Ceases immediately if Den-O is defeated.',
    iconAsset: '/assets/skills/deno_climax_spirit.png',
    targetType: 'ALL_ALLIES',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'TEAM_AURA',
        target: 'ALL_ALLIES',
        flatValue: 10,
        damageDealtBonusPoints: 10,
        includeCaster: true,
        livingTargetsOnly: true,
        auraSourceBound: true,
        modifierCategory: 'DAMAGE_DEALT',
        durationLabel: 'While Den-O is alive',
        applicationRule:
          'Source-bound Damage Dealt +10% team aura. Never mutates base stats and does not stack across ticks or UI renders.',
      },
    ],
    passiveTrigger: 'WHILE_SOURCE_ALIVE',
    activationConditions: ['Den-O is alive', 'Removed immediately upon Den-O defeat'],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  },

  // ---- 09. KIVA (KIVA FORM — SR MYSTIC DPS — BLOOD HUNTER) ----
  {
    skillId: BATCH_02_SKILL_IDS.kiva.basicAttack,
    riderId: 'heisei_09_kiva',
    formId: 'form_heisei_09_kiva_base',
    skillName: 'Fangire Strike',
    skillType: 'BASIC_ATTACK',
    description:
      'Strike a single enemy using Kiva’s physical combat abilities, dealing 100% ATK damage. May trigger Fangire Blood.',
    iconAsset: '/assets/skills/kiva_fangire_strike.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        damageType: 'DIRECT',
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
    skillId: BATCH_02_SKILL_IDS.kiva.activeSkill,
    riderId: 'heisei_09_kiva',
    formId: 'form_heisei_09_kiva_base',
    skillName: 'Vampire Assault',
    skillType: 'ACTIVE_SKILL',
    description:
      'Attack a single enemy for 230% ATK damage and make one attempt (100% base chance) to apply 2 Bleeding Stacks for 10 seconds if the target survives.',
    iconAsset: '/assets/skills/kiva_vampire_assault.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: 22,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        damageType: 'DIRECT',
        target: 'SINGLE_ENEMY',
        scalingStat: 'ATK',
        scalingMultiplier: 2.3,
        activationProbability: 100,
      },
      {
        effectType: 'APPLY_DEBUFF',
        target: 'SINGLE_ENEMY',
        statusEffectId: 'BLEED',
        stackCountApplied: 2,
        stackLimit: 5,
        durationSeconds: 10,
        activationProbability: 100,
        livingTargetsOnly: true,
        appliesAfterDamage: true,
        applicationRule:
          'Single application attempt (100% base chance before EHR/ERES) applies 2 Bleeding Stacks if target survives direct damage.',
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
    skillId: BATCH_02_SKILL_IDS.kiva.ultimateSkill,
    riderId: 'heisei_09_kiva',
    formId: 'form_heisei_09_kiva_base',
    skillName: 'Darkness Moon Break',
    skillType: 'ULTIMATE_SKILL',
    description:
      'Deal 420% ATK damage to a single enemy, increased by 8% of the base coefficient per active Bleeding Stack on the target (up to +40% / 588% ATK at 5 stacks). Does not consume Bleeding.',
    iconAsset: '/assets/skills/kiva_darkness_moon_break.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: 65,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        damageType: 'DIRECT',
        target: 'SINGLE_ENEMY',
        scalingStat: 'ATK',
        scalingMultiplier: 4.2,
        activationProbability: 100,
        statusEffectId: 'BLEED',
        perStackBonusFactor: 0.08,
        maxConditionalStacks: 5,
        conditionalMultiplierMode: 'MULTIPLICATIVE_TO_BASE_COEFFICIENT',
        doesNotConsumeTargetStatus: true,
        doesNotResetTargetStatusDuration: true,
        applicationRule:
          'Coefficient = 420% × (1 + 0.08 × Bleeding Stacks), capped at 5 stacks (588% ATK). Does not consume stacks, trigger extra ticks, or reset duration.',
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
    skillId: BATCH_02_SKILL_IDS.kiva.passiveSkill,
    riderId: 'heisei_09_kiva',
    formId: 'form_heisei_09_kiva_base',
    skillName: 'Fangire Blood',
    skillType: 'PASSIVE_SKILL',
    description:
      'Kiva’s successful Basic Attacks against a surviving enemy have a 50% base chance to apply 1 Bleeding Stack for 10 seconds. Triggers at most once per Basic Attack.',
    iconAsset: '/assets/skills/kiva_fangire_blood.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'APPLY_DEBUFF',
        target: 'SINGLE_ENEMY',
        statusEffectId: 'BLEED',
        stackCountApplied: 1,
        stackLimit: 5,
        durationSeconds: 10,
        activationProbability: 50,
        livingTargetsOnly: true,
        applicationRule:
          'Triggers at most once per successful Basic Attack on a surviving target. Does not trigger from Bleeding ticks, Active Skills, Ultimate Skills, or Healing.',
      },
    ],
    passiveTrigger: 'AFTER_BASIC_ATTACK',
    activationConditions: [
      'Successful Basic Attack against a surviving enemy',
      'At most once per Basic Attack execution',
    ],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  },

  // ---- 10. DECADE (BASE FORM — UR COSMIC DPS — MASTER OF RIDER CARDS) ----
  {
    skillId: BATCH_02_SKILL_IDS.decade.basicAttack,
    riderId: 'heisei_10_decade',
    formId: 'form_heisei_10_decade_base',
    skillName: 'Ride Booker Slash',
    skillType: 'BASIC_ATTACK',
    description:
      'Slash a single enemy using Ride Booker in Sword Mode, dealing 100% ATK damage using Decade’s resolved Attribute (COSMIC). Does not generate Rider Cards.',
    iconAsset: '/assets/skills/decade_ride_booker_slash.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        damageType: 'DIRECT',
        target: 'SINGLE_ENEMY',
        scalingStat: 'ATK',
        scalingMultiplier: 1.0,
        activationProbability: 100,
        attributeResolution: {
          mode: 'CASTER_RESOLVED',
          scope: 'CURRENT_DAMAGE_EFFECT_ONLY',
        },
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
    skillId: BATCH_02_SKILL_IDS.decade.activeSkill,
    riderId: 'heisei_10_decade',
    formId: 'form_heisei_10_decade_base',
    skillName: 'Attack Ride: Dimension Slash',
    skillType: 'ACTIVE_SKILL',
    description:
      'Perform a dimensional slash for 280% ATK damage using the Attribute that has an advantage against the locked enemy target (1.20×). Grants 1 Rider Card upon successful execution. Decade remains COSMIC.',
    iconAsset: '/assets/skills/decade_dimension_slash.png',
    targetType: 'SINGLE_ENEMY',
    secondaryTargetType: 'SELF',
    cooldownSeconds: 22,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        damageType: 'DIRECT',
        target: 'SINGLE_ENEMY',
        scalingStat: 'ATK',
        scalingMultiplier: 2.8,
        activationProbability: 100,
        attributeResolution: {
          mode: 'ADVANTAGE_AGAINST_LOCKED_TARGET',
          scope: 'CURRENT_DAMAGE_EFFECT_ONLY',
        },
        applicationRule:
          'Attack-specific Attribute override resolved from centralized 5×5 matrix against locked target. Never mutates Decade’s canonical COSMIC Attribute or retargets enemies.',
      },
      {
        effectType: 'RESOURCE_GAIN',
        target: 'SELF',
        resourceId: 'DECADE_RIDER_CARD',
        resourceAmount: 1,
        stackMechanicName: 'Rider Card',
        stackLimit: 3,
        appliesAfterDamage: true,
        applicationRule:
          'Grants at most 1 Rider Card per successful Active Skill execution (shield-absorbed valid hit counts; canceled attacks do not grant a Card).',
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
    skillId: BATCH_02_SKILL_IDS.decade.ultimateSkill,
    riderId: 'heisei_10_decade',
    formId: 'form_heisei_10_decade_base',
    skillName: 'Final Attack Ride: Decade',
    skillType: 'ULTIMATE_SKILL',
    description:
      'Deal 550% ATK damage to a single enemy while ignoring 30% of DEF, using Decade’s resolved Attribute (COSMIC). Each accumulated Rider Card increases damage by 10% of the base coefficient (up to +30% / 715% ATK at 3 Cards). Consumes all Rider Cards after resolving; usable at 0 Cards.',
    iconAsset: '/assets/skills/decade_final_attack_ride.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: 75,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        damageType: 'DIRECT',
        target: 'SINGLE_ENEMY',
        scalingStat: 'ATK',
        scalingMultiplier: 5.5,
        defIgnorePercent: 30,
        activationProbability: 100,
        attributeResolution: {
          mode: 'CASTER_RESOLVED',
          scope: 'CURRENT_DAMAGE_EFFECT_ONLY',
        },
        resourceId: 'DECADE_RIDER_CARD',
        stackMechanicName: 'Rider Card',
        perStackBonusFactor: 0.1,
        maxConditionalStacks: 3,
        conditionalMultiplierMode: 'MULTIPLICATIVE_TO_BASE_COEFFICIENT',
        consumesStacks: true,
        applicationRule:
          'Coefficient = 550% × (1 + 0.10 × Rider Cards), max 3 Cards (715% ATK). Ignores 30% DEF. Usable with 0 Cards.',
      },
      {
        effectType: 'RESOURCE_CONSUME',
        target: 'SELF',
        resourceId: 'DECADE_RIDER_CARD',
        stackMechanicName: 'Rider Card',
        consumesStacks: true,
        appliesAfterDamage: true,
        applicationRule:
          'Consumes all accumulated Rider Cards only after successful Ultimate damage resolution.',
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
    skillId: BATCH_02_SKILL_IDS.decade.passiveSkill,
    riderId: 'heisei_10_decade',
    formId: 'form_heisei_10_decade_base',
    skillName: 'Master of Rider Cards',
    skillType: 'PASSIVE_SKILL',
    description:
      'Gain 1 Rider Card (max 3) after each successful Attack Ride: Dimension Slash execution. Each Card boosts Final Attack Ride: Decade by 10% (max +30%). All Cards are consumed when Final Attack Ride resolves. Temporary combat resource only.',
    iconAsset: '/assets/skills/decade_master_of_rider_cards.png',
    targetType: 'SELF',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'CONDITIONAL_EFFECT',
        target: 'SELF',
        resourceId: 'DECADE_RIDER_CARD',
        stackMechanicName: 'Rider Card',
        stackLimit: 3,
        perStackBonusFactor: 0.1,
        maxConditionalStacks: 3,
        conditionalMultiplierMode: 'MULTIPLICATIVE_TO_BASE_COEFFICIENT',
        durationLabel: 'Temporary battle-only resource (0–3)',
        applicationRule:
          'Initial: 0, Max: 3. Generated strictly by Attack Ride: Dimension Slash (max 1 per execution). Not Energy, AP, currency, or Skill Copy.',
      },
    ],
    passiveTrigger: 'AFTER_SKILL_USE',
    activationConditions: [
      'Successful Attack Ride: Dimension Slash execution',
      'Initial: 0, Max: 3 Rider Cards',
      'Shield-absorbed valid hit counts as successful execution',
      'No Skill Copy mechanic',
    ],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  },

  // ===========================================================================
  // HEISEI RIDER BATCH 03 (W, OOO, FOURZE, WIZARD, GAIM — 20 SKILLS)
  // Declarative metadata only; runtime mechanics pending future combat phases.
  // ===========================================================================

  // ---- 11. W (CYCLONEJOKER — SSR NATURE SUPPORT) ----
  {
    skillId: BATCH_03_SKILL_IDS.w.basicAttack,
    riderId: 'heisei_11_w',
    formId: 'form_heisei_11_w_base',
    skillName: 'Cyclone Punch',
    skillType: 'BASIC_ATTACK',
    description: 'Deal 100% ATK direct damage to a single enemy.',
    iconAsset: '/assets/skills/w_cyclone_punch.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        damageType: 'DIRECT',
        target: 'SINGLE_ENEMY',
        scalingStat: 'ATK',
        scalingMultiplier: 1.0,
        activationProbability: 100,
        livingTargetsOnly: true,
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
    skillId: BATCH_03_SKILL_IDS.w.activeSkill,
    riderId: 'heisei_11_w',
    formId: 'form_heisei_11_w_base',
    skillName: 'Cyclone Acceleration',
    skillType: 'ACTIVE_SKILL',
    description:
      'Increase SPD of all living allies (including W) by 25% for 8s. Non-damaging support skill.',
    iconAsset: '/assets/skills/w_cyclone_acceleration.png',
    targetType: 'ALL_ALLIES',
    cooldownSeconds: 25,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'APPLY_BUFF',
        target: 'ALL_ALLIES',
        statusEffectId: 'SPD_UP',
        flatValue: 25,
        durationSeconds: 8,
        activationProbability: 100,
        includeCaster: true,
        livingTargetsOnly: true,
        noRevive: true,
        modifierCategory: 'SPD_UP',
        pendingRuntimeImplementation: true,
        applicationRule:
          'Applies SPD Up (+25%) to all living allies including W for 8s. Non-damaging; refreshes duration on reapply.',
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
    skillId: BATCH_03_SKILL_IDS.w.ultimateSkill,
    riderId: 'heisei_11_w',
    formId: 'form_heisei_11_w_base',
    skillName: 'Joker Extreme',
    skillType: 'ULTIMATE_SKILL',
    description:
      'Deal 420% ATK direct damage to a single enemy, then attempt to apply DEF Down (-30%) for 10s (100% base chance before Effect Hit Rate / Effect Resistance).',
    iconAsset: '/assets/skills/w_joker_extreme.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: 65,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        damageType: 'DIRECT',
        target: 'SINGLE_ENEMY',
        scalingStat: 'ATK',
        scalingMultiplier: 4.2,
        activationProbability: 100,
        livingTargetsOnly: true,
      },
      {
        effectType: 'APPLY_DEBUFF',
        target: 'SINGLE_ENEMY',
        statusEffectId: 'DEF_DOWN',
        flatValue: 30,
        durationSeconds: 10,
        activationProbability: 100,
        appliesAfterDamage: true,
        livingTargetsOnly: true,
        pendingRuntimeImplementation: true,
        applicationRule:
          'Attempts DEF Down (-30%) for 10s after damage resolves (100% base chance; subject to EHR/ERES and target survival).',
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
    skillId: BATCH_03_SKILL_IDS.w.passiveSkill,
    riderId: 'heisei_11_w',
    formId: 'form_heisei_11_w_base',
    skillName: 'Gaia Library',
    skillType: 'PASSIVE_SKILL',
    description:
      'Team Aura: While W is alive, increase Effect Hit Rate of all living allies (including W) by 20 percentage points.',
    iconAsset: '/assets/skills/w_gaia_library.png',
    targetType: 'ALL_ALLIES',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'TEAM_AURA',
        target: 'ALL_ALLIES',
        effectHitRateBonusPoints: 20,
        durationLabel: 'While W is alive',
        includeCaster: true,
        livingTargetsOnly: true,
        auraSourceBound: true,
        modifierCategory: 'EFFECT_HIT_RATE',
        pendingRuntimeImplementation: true,
        applicationRule:
          'Non-stacking Team Aura granting +20 percentage points Effect Hit Rate while W remains alive.',
      },
    ],
    passiveTrigger: 'WHILE_SOURCE_ALIVE',
    activationConditions: [
      'W must remain alive',
      'Applies to all living allies including W',
    ],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  },

  // ---- 12. OOO (TATOBA COMBO — SSR NATURE DPS) ----
  {
    skillId: BATCH_03_SKILL_IDS.ooo.basicAttack,
    riderId: 'heisei_12_ooo',
    formId: 'form_heisei_12_ooo_base',
    skillName: 'Tora Claw',
    skillType: 'BASIC_ATTACK',
    description:
      'Deal 100% ATK direct damage to a single enemy. Grants 1 Core Medal (max 3) on successful execution.',
    iconAsset: '/assets/skills/ooo_tora_claw.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        damageType: 'DIRECT',
        target: 'SINGLE_ENEMY',
        scalingStat: 'ATK',
        scalingMultiplier: 1.0,
        activationProbability: 100,
        livingTargetsOnly: true,
      },
      {
        effectType: 'RESOURCE_GAIN',
        target: 'SELF',
        resourceId: 'OOO_CORE_MEDAL',
        resourceAmount: 1,
        stackMechanicName: 'Core Medal',
        stackLimit: 3,
        appliesAfterDamage: true,
        excludesDamageOverTime: true,
        pendingRuntimeImplementation: true,
        applicationRule:
          'Grants 1 Core Medal (max 3) per successful Basic Attack execution. Canceled attacks do not grant a Medal.',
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
    skillId: BATCH_03_SKILL_IDS.ooo.activeSkill,
    riderId: 'heisei_12_ooo',
    formId: 'form_heisei_12_ooo_base',
    skillName: 'Medajalibur Assault',
    skillType: 'ACTIVE_SKILL',
    description:
      'Strike a single enemy 3 times for 90% ATK direct damage per hit (270% ATK total). Each hit evaluates Critical and Block independently; stops remaining hits if the locked target is defeated. Grants 1 Core Medal (max 3) per execution.',
    iconAsset: '/assets/skills/ooo_medajalibur_assault.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: 22,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        damageType: 'DIRECT',
        target: 'SINGLE_ENEMY',
        scalingStat: 'ATK',
        scalingMultiplier: 0.9,
        hitCount: 3,
        activationProbability: 100,
        livingTargetsOnly: true,
        applicationRule:
          '3 hits × 90% ATK (270% total) against the same locked target. Independent Critical/Block per hit; stops if target is defeated.',
      },
      {
        effectType: 'RESOURCE_GAIN',
        target: 'SELF',
        resourceId: 'OOO_CORE_MEDAL',
        resourceAmount: 1,
        stackMechanicName: 'Core Medal',
        stackLimit: 3,
        appliesAfterDamage: true,
        excludesDamageOverTime: true,
        pendingRuntimeImplementation: true,
        applicationRule:
          'Grants at most 1 Core Medal per Active Skill execution regardless of hit count (max 3 total).',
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
    skillId: BATCH_03_SKILL_IDS.ooo.ultimateSkill,
    riderId: 'heisei_12_ooo',
    formId: 'form_heisei_12_ooo_base',
    skillName: 'TaToBa Scanning Charge',
    skillType: 'ULTIMATE_SKILL',
    description:
      'Deal 450% ATK direct damage to a single enemy. Each Core Medal grants +15 percentage points CRIT DMG for this attack (max +45 pp at 3 Medals: 160/175/190/205% total CRIT DMG). Applies on Critical Hits only. Consumes all Core Medals after successful execution; usable at 0 Medals.',
    iconAsset: '/assets/skills/ooo_tatoba_scanning_charge.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: 65,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        damageType: 'DIRECT',
        target: 'SINGLE_ENEMY',
        scalingStat: 'ATK',
        scalingMultiplier: 4.5,
        activationProbability: 100,
        livingTargetsOnly: true,
        resourceId: 'OOO_CORE_MEDAL',
        stackMechanicName: 'Core Medal',
        bonusCritDamagePointsPerStack: 15,
        maxConditionalStacks: 3,
        consumesStacks: true,
        pendingRuntimeImplementation: true,
        applicationRule:
          '+15 percentage points CRIT DMG per Core Medal (max +45 pp). Crit-only bonus; does not alter base CRIT Rate. Usable at 0 Medals.',
      },
      {
        effectType: 'RESOURCE_CONSUME',
        target: 'SELF',
        resourceId: 'OOO_CORE_MEDAL',
        stackMechanicName: 'Core Medal',
        consumesStacks: true,
        appliesAfterDamage: true,
        pendingRuntimeImplementation: true,
        applicationRule:
          'Consumes all accumulated Core Medals after successful Ultimate execution. Ultimate never grants Core Medals.',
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
    skillId: BATCH_03_SKILL_IDS.ooo.passiveSkill,
    riderId: 'heisei_12_ooo',
    formId: 'form_heisei_12_ooo_base',
    skillName: 'Core Medal Resonance',
    skillType: 'PASSIVE_SKILL',
    description:
      'Gain 1 Core Medal (max 3) per successful Tora Claw (Basic) or Medajalibur Assault (Active) execution. Ultimate, DoT, and canceled attacks do not grant Medals. Each Medal adds +15 percentage points CRIT DMG to TaToBa Scanning Charge (max +45 pp). Temporary battle-only resource.',
    iconAsset: '/assets/skills/ooo_core_medal_resonance.png',
    targetType: 'SELF',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'CONDITIONAL_EFFECT',
        target: 'SELF',
        resourceId: 'OOO_CORE_MEDAL',
        stackMechanicName: 'Core Medal',
        stackLimit: 3,
        bonusCritDamagePointsPerStack: 15,
        maxConditionalStacks: 3,
        excludesDamageOverTime: true,
        durationLabel: 'Temporary battle-only resource (0–3)',
        pendingRuntimeImplementation: true,
        applicationRule:
          'Initial: 0, Max: 3. +1 per successful Basic or Active execution (multi-hit Active grants max 1). Ultimate/DoT/canceled attacks do not grant Medals. Not Energy, AP, or persistent progression.',
      },
    ],
    passiveTrigger: 'ON_DAMAGE_DEALT',
    activationConditions: [
      'Successful Basic Attack (Tora Claw) or Active Skill (Medajalibur Assault) execution',
      'Initial: 0, Max: 3 Core Medals',
      'Ultimate, DoT, and canceled executions do not grant Medals',
    ],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  },

  // ---- 13. FOURZE (BASE STATES — SR TECH TANK) ----
  {
    skillId: BATCH_03_SKILL_IDS.fourze.basicAttack,
    riderId: 'heisei_13_fourze',
    formId: 'form_heisei_13_fourze_base',
    skillName: 'Rocket Punch',
    skillType: 'BASIC_ATTACK',
    description: 'Deal 100% ATK direct damage to a single enemy.',
    iconAsset: '/assets/skills/fourze_rocket_punch.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        damageType: 'DIRECT',
        target: 'SINGLE_ENEMY',
        scalingStat: 'ATK',
        scalingMultiplier: 1.0,
        activationProbability: 100,
        livingTargetsOnly: true,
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
    skillId: BATCH_03_SKILL_IDS.fourze.activeSkill,
    riderId: 'heisei_13_fourze',
    formId: 'form_heisei_13_fourze_base',
    skillName: 'Shield Module',
    skillType: 'ACTIVE_SKILL',
    description:
      'Grant every living ally (including Fourze) an individual Shield equal to 15% of Fourze’s Max HP for 8s (raw 262.5 at base HP 1750).',
    iconAsset: '/assets/skills/fourze_shield_module.png',
    targetType: 'ALL_ALLIES',
    cooldownSeconds: 25,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'SHIELD',
        target: 'ALL_ALLIES',
        statusEffectId: 'SHIELD',
        scalingStat: 'HP',
        scalingMultiplier: 0.15,
        scalingSource: 'CASTER_MAX_HP',
        durationSeconds: 8,
        activationProbability: 100,
        includeCaster: true,
        livingTargetsOnly: true,
        noRevive: true,
        pendingRuntimeImplementation: true,
        applicationRule:
          'Individual Shield per living ally (including Fourze) = 15% of Fourze’s Max HP (raw 262.5 at base HP 1750) for 8s.',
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
    skillId: BATCH_03_SKILL_IDS.fourze.ultimateSkill,
    riderId: 'heisei_13_fourze',
    formId: 'form_heisei_13_fourze_base',
    skillName: 'Rocket Drill Limit Break',
    skillType: 'ULTIMATE_SKILL',
    description:
      'Deal 350% DEF direct damage to a single enemy, then attempt to apply Taunt to all living enemies for 5s (100% base chance before EHR/ERES; source: Fourze).',
    iconAsset: '/assets/skills/fourze_rocket_drill_limit_break.png',
    targetType: 'SINGLE_ENEMY',
    secondaryTargetType: 'ALL_ENEMIES',
    cooldownSeconds: 70,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        damageType: 'DIRECT',
        target: 'SINGLE_ENEMY',
        scalingStat: 'DEF',
        scalingMultiplier: 3.5,
        scalingSource: 'CASTER_DEF',
        activationProbability: 100,
        livingTargetsOnly: true,
      },
      {
        effectType: 'APPLY_DEBUFF',
        target: 'ALL_ENEMIES',
        statusEffectId: 'TAUNT',
        durationSeconds: 5,
        activationProbability: 100,
        appliesAfterDamage: true,
        livingTargetsOnly: true,
        pendingRuntimeImplementation: true,
        applicationRule:
          'Separate target group: attempts Taunt (5s, 100% base chance, source Fourze) against all living enemies after damage resolves.',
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
    skillId: BATCH_03_SKILL_IDS.fourze.passiveSkill,
    riderId: 'heisei_13_fourze',
    formId: 'form_heisei_13_fourze_base',
    skillName: 'Power of Friendship',
    skillType: 'PASSIVE_SKILL',
    description:
      'Team Aura: While Fourze is alive, increase DEF of all living allies (including Fourze) by 15%.',
    iconAsset: '/assets/skills/fourze_power_of_friendship.png',
    targetType: 'ALL_ALLIES',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'TEAM_AURA',
        target: 'ALL_ALLIES',
        flatValue: 15,
        durationLabel: 'While Fourze is alive',
        includeCaster: true,
        livingTargetsOnly: true,
        auraSourceBound: true,
        modifierCategory: 'DEF_UP',
        pendingRuntimeImplementation: true,
        applicationRule:
          'Non-stacking Team Aura granting +15% DEF while Fourze remains alive (Fourze base DEF 200 → 230).',
      },
    ],
    passiveTrigger: 'WHILE_SOURCE_ALIVE',
    activationConditions: [
      'Fourze must remain alive',
      'Applies to all living allies including Fourze',
    ],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  },

  // ---- 14. WIZARD (FLAME STYLE — SSR FORCE SUPPORT) ----
  {
    skillId: BATCH_03_SKILL_IDS.wizard.basicAttack,
    riderId: 'heisei_14_wizard',
    formId: 'form_heisei_14_wizard_base',
    skillName: 'Flame Slash',
    skillType: 'BASIC_ATTACK',
    description: 'Deal 100% ATK direct damage to a single enemy.',
    iconAsset: '/assets/skills/wizard_flame_slash.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        damageType: 'DIRECT',
        target: 'SINGLE_ENEMY',
        scalingStat: 'ATK',
        scalingMultiplier: 1.0,
        activationProbability: 100,
        livingTargetsOnly: true,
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
    skillId: BATCH_03_SKILL_IDS.wizard.activeSkill,
    riderId: 'heisei_14_wizard',
    formId: 'form_heisei_14_wizard_base',
    skillName: 'Magic Restoration',
    skillType: 'ACTIVE_SKILL',
    description:
      'Heal all living allies (including Wizard) for 12% of Wizard’s Max HP (raw 156 at base HP 1300) and independently cleanse 1 removable Debuff (provisional: oldest first). Does not revive; full-HP allies still receive Cleanse.',
    iconAsset: '/assets/skills/wizard_magic_restoration.png',
    targetType: 'ALL_ALLIES',
    cooldownSeconds: 25,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'HEAL',
        target: 'ALL_ALLIES',
        scalingStat: 'HP',
        scalingMultiplier: 0.12,
        scalingSource: 'CASTER_MAX_HP',
        activationProbability: 100,
        includeCaster: true,
        livingTargetsOnly: true,
        noRevive: true,
        pendingRuntimeImplementation: true,
        applicationRule:
          'Heals each living ally (including Wizard) for 12% of Wizard’s Max HP (raw 156 at base HP 1300). No revive.',
      },
      {
        effectType: 'CLEANSE',
        target: 'ALL_ALLIES',
        cleanseCount: 1,
        cleansePriority: 'OLDEST_FIRST',
        activationProbability: 100,
        includeCaster: true,
        livingTargetsOnly: true,
        noRevive: true,
        pendingRuntimeImplementation: true,
        applicationRule:
          'Independently removes 1 removable Debuff (provisional oldest-first order). Applies even when ally is already at full HP.',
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
    skillId: BATCH_03_SKILL_IDS.wizard.ultimateSkill,
    riderId: 'heisei_14_wizard',
    formId: 'form_heisei_14_wizard_base',
    skillName: 'Strike Wizard',
    skillType: 'ULTIMATE_SKILL',
    description:
      'Deal 400% ATK direct damage to a single enemy, then grant all living allies (including Wizard) +30 percentage points Effect Resistance for 10s.',
    iconAsset: '/assets/skills/wizard_strike_wizard.png',
    targetType: 'SINGLE_ENEMY',
    secondaryTargetType: 'ALL_ALLIES',
    cooldownSeconds: 70,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        damageType: 'DIRECT',
        target: 'SINGLE_ENEMY',
        scalingStat: 'ATK',
        scalingMultiplier: 4.0,
        activationProbability: 100,
        livingTargetsOnly: true,
      },
      {
        effectType: 'MODIFY_STAT',
        target: 'ALL_ALLIES',
        effectResistanceBonusPoints: 30,
        durationSeconds: 10,
        activationProbability: 100,
        includeCaster: true,
        livingTargetsOnly: true,
        noRevive: true,
        appliesAfterDamage: true,
        modifierCategory: 'EFFECT_RESISTANCE',
        pendingRuntimeImplementation: true,
        applicationRule:
          'Separate target group: grants +30 percentage points Effect Resistance to all living allies (including Wizard) for 10s after damage resolves. Pending Status DB / runtime handler.',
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
    skillId: BATCH_03_SKILL_IDS.wizard.passiveSkill,
    riderId: 'heisei_14_wizard',
    formId: 'form_heisei_14_wizard_base',
    skillName: 'The Last Hope',
    skillType: 'PASSIVE_SKILL',
    description:
      'Death Prevention (1 shared team activation per battle): While Wizard is alive, the first time any living ally (including Wizard) would be defeated after Shield absorption, set their HP to 1 and heal them for 15% of the protected recipient’s Max HP. Consumes the shared activation; grants no invincibility, immunity, or revive.',
    iconAsset: '/assets/skills/wizard_the_last_hope.png',
    targetType: 'ALL_ALLIES',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DEATH_PREVENTION',
        target: 'ALL_ALLIES',
        scalingStat: 'HP',
        scalingMultiplier: 0.15,
        scalingSource: 'RECIPIENT_MAX_HP',
        includeCaster: true,
        livingTargetsOnly: true,
        noRevive: true,
        auraSourceBound: true,
        durationLabel: '1 shared team activation per battle',
        pendingRuntimeImplementation: true,
        deathPreventionRules: {
          sharedTeamScope: true,
          maxActivationsPerBattle: 1,
          initialAvailable: true,
          resetsOnNewBattle: true,
          persistentInPlayerSave: false,
          requiresSourceAlive: true,
          protectsCaster: true,
          evaluationStage: 'AFTER_SHIELD_BEFORE_DEFEAT',
          minimumHpOnSave: 1,
          postSaveHealMaxHpFraction: 0.15,
          healScalingSource: 'RECIPIENT_MAX_HP',
          grantsInvincibility: false,
          grantsStatusImmunity: false,
          isRevive: false,
          multiHitEvaluation: 'SEQUENTIAL_PER_HIT',
          aoeEvaluation: 'DETERMINISTIC_ORDER',
        },
        applicationRule:
          'Shared once-per-battle Death Prevention evaluated after Shield absorption and before Defeated state. Sets HP to 1, then heals 15% of recipient’s Max HP (e.g. 1000 max, 300 HP, 500 dmg → 1 + 150 = 151). Resets on new battle; not saved.',
      },
    ],
    passiveTrigger: 'ON_ALLY_DAMAGE_RECEIVED',
    activationConditions: [
      'Wizard must remain alive',
      'Shared team limit: 1 activation per battle (resets each battle)',
      'Evaluated after Shield absorption and before Defeated state',
      'Heals 15% of protected recipient’s Max HP (not Wizard’s)',
      'Sequential per-hit evaluation; deterministic AoE order',
    ],
    internalCooldownSeconds: null,
    maximumActivations: 1,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  },

  // ---- 15. GAIM (ORANGE ARMS — SSR NATURE TANK) ----
  {
    skillId: BATCH_03_SKILL_IDS.gaim.basicAttack,
    riderId: 'heisei_15_gaim',
    formId: 'form_heisei_15_gaim_base',
    skillName: 'Daidaimaru Slash',
    skillType: 'BASIC_ATTACK',
    description: 'Deal 100% ATK direct damage to a single enemy.',
    iconAsset: '/assets/skills/gaim_daidaimaru_slash.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        damageType: 'DIRECT',
        target: 'SINGLE_ENEMY',
        scalingStat: 'ATK',
        scalingMultiplier: 1.0,
        activationProbability: 100,
        livingTargetsOnly: true,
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
    skillId: BATCH_03_SKILL_IDS.gaim.activeSkill,
    riderId: 'heisei_15_gaim',
    formId: 'form_heisei_15_gaim_base',
    skillName: 'Orange Armor Guard',
    skillType: 'ACTIVE_SKILL',
    description:
      'Grant Gaim +35% DEF and +25 percentage points Block Rate for 10s each. Does not create a Shield or apply Taunt.',
    iconAsset: '/assets/skills/gaim_orange_armor_guard.png',
    targetType: 'SELF',
    cooldownSeconds: 25,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'APPLY_BUFF',
        target: 'SELF',
        statusEffectId: 'DEF_UP',
        flatValue: 35,
        durationSeconds: 10,
        activationProbability: 100,
        modifierCategory: 'DEF_UP',
        pendingRuntimeImplementation: true,
        applicationRule: 'Self DEF Up (+35%) for 10s. No Shield or Taunt.',
      },
      {
        effectType: 'MODIFY_STAT',
        target: 'SELF',
        blockRateBonusPoints: 25,
        durationSeconds: 10,
        activationProbability: 100,
        modifierCategory: 'BLOCK_RATE',
        pendingRuntimeImplementation: true,
        applicationRule:
          'Self Block Rate +25 percentage points for 10s. Pending Status DB / runtime handler.',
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
    skillId: BATCH_03_SKILL_IDS.gaim.ultimateSkill,
    riderId: 'heisei_15_gaim',
    formId: 'form_heisei_15_gaim_base',
    skillName: 'Orange Charge',
    skillType: 'ULTIMATE_SKILL',
    description:
      'Deal 250% DEF direct damage to all living enemies. Each Armor Stack adds +25% DEF scaling (max 5 stacks: 250/275/300/325/350/375% DEF). Snapshots Armor Stacks and effective DEF before consuming all stacks after successful execution; usable at 0 stacks.',
    iconAsset: '/assets/skills/gaim_orange_charge.png',
    targetType: 'ALL_ENEMIES',
    cooldownSeconds: 70,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        damageType: 'DIRECT',
        target: 'ALL_ENEMIES',
        scalingStat: 'DEF',
        scalingMultiplier: 2.5,
        scalingSource: 'CASTER_DEF',
        activationProbability: 100,
        livingTargetsOnly: true,
        resourceId: 'GAIM_ARMOR_STACK',
        stackMechanicName: 'Armor Stack',
        perStackScalingMultiplier: 0.25,
        maxConditionalStacks: 5,
        maxAdditionalScalingMultiplier: 1.25,
        conditionalMultiplierMode: 'ADDITIVE_TO_BASE_COEFFICIENT',
        snapshotExecution: true,
        consumesStacks: true,
        pendingRuntimeImplementation: true,
        applicationRule:
          '250% DEF + 25% DEF per Armor Stack (max 5 → 375% DEF). Snapshots stacks & effective DEF; usable at 0 stacks. Raw base DEF 220: 0 stacks=550, 5 stacks=1031.25, 5 stacks + Guard=1320.',
      },
      {
        effectType: 'RESOURCE_CONSUME',
        target: 'SELF',
        resourceId: 'GAIM_ARMOR_STACK',
        stackMechanicName: 'Armor Stack',
        consumesStacks: true,
        appliesAfterDamage: true,
        pendingRuntimeImplementation: true,
        applicationRule:
          'Consumes all accumulated Armor Stacks after successful Ultimate execution.',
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
    skillId: BATCH_03_SKILL_IDS.gaim.passiveSkill,
    riderId: 'heisei_15_gaim',
    formId: 'form_heisei_15_gaim_base',
    skillName: 'Unbreakable Samurai',
    skillType: 'PASSIVE_SKILL',
    description:
      'Gain 1 Armor Stack (max 5) per successful incoming direct attack ability execution (multi-hit grants max 1; DoT, canceled hits, and post-defeat hits do not grant stacks; non-retroactive). Each stack grants +5% DEF (max +25%). Temporary battle-only resource.',
    iconAsset: '/assets/skills/gaim_unbreakable_samurai.png',
    targetType: 'SELF',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'RESOURCE_GAIN',
        target: 'SELF',
        resourceId: 'GAIM_ARMOR_STACK',
        resourceAmount: 1,
        stackMechanicName: 'Armor Stack',
        stackLimit: 5,
        perStackDefBonusPoints: 5,
        maxConditionalStacks: 5,
        excludesDamageOverTime: true,
        durationLabel: 'Temporary battle-only resource (0–5)',
        pendingRuntimeImplementation: true,
        applicationRule:
          'Initial: 0, Max: 5. +1 per incoming direct attack ability execution (multi-hit max 1). Each stack grants +5% DEF (max +25%). Non-retroactive; not granted after defeat.',
      },
    ],
    passiveTrigger: 'ON_DAMAGE_RECEIVED',
    activationConditions: [
      'Successful incoming direct attack ability execution',
      'Multi-hit enemy abilities grant at most 1 stack per execution',
      'DoT, canceled hits, and hits after defeat do not grant stacks',
      'Non-retroactive: gained stack applies after resolving hit',
      'Initial: 0, Max: 5 Armor Stacks (+5% DEF each, max +25%)',
    ],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  },

  // ---- 16. DRIVE (TYPE SPEED — SSR TECH DPS) ----
  {
    skillId: BATCH_04_SKILL_IDS.drive.basicAttack,
    riderId: 'heisei_16_drive',
    formId: 'form_heisei_16_drive_base',
    skillName: 'Handle-Ken Slash',
    skillType: 'BASIC_ATTACK',
    description:
      'Deal 100% ATK direct damage to a single enemy using the existing weighted targeting system.',
    iconAsset: '/assets/skills/drive_handle_ken_slash.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        damageType: 'DIRECT',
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
    skillId: BATCH_04_SKILL_IDS.drive.activeSkill,
    riderId: 'heisei_16_drive',
    formId: 'form_heisei_16_drive_base',
    skillName: 'Speed Overdrive',
    skillType: 'ACTIVE_SKILL',
    description:
      'Deal 240% ATK direct damage to a single enemy. After damage, attempt to apply SPD Down (-30% SPD) for 8s (100% base chance before resistance; surviving valid target only).',
    iconAsset: '/assets/skills/drive_speed_overdrive.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: 22,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        damageType: 'DIRECT',
        target: 'SINGLE_ENEMY',
        scalingStat: 'ATK',
        scalingMultiplier: 2.4,
        activationProbability: 100,
      },
      {
        effectType: 'APPLY_DEBUFF',
        target: 'SINGLE_ENEMY',
        statusEffectId: 'SLOW',
        flatValue: 30,
        durationSeconds: 8,
        activationProbability: 100,
        livingTargetsOnly: true,
        appliesAfterDamage: true,
        pendingRuntimeImplementation: true,
        applicationRule:
          'Applies SPD Down (reusing canonical SLOW debuff): -30% SPD for 8s, 100% base chance before resistance. Surviving valid target only.',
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
    skillId: BATCH_04_SKILL_IDS.drive.ultimateSkill,
    riderId: 'heisei_16_drive',
    formId: 'form_heisei_16_drive_base',
    skillName: 'Speed Drop',
    skillType: 'ULTIMATE_SKILL',
    description:
      'Deal 480% ATK direct damage to a single enemy. Deals +25% bonus damage if the target has an active SPD Down effect (evaluated before damage, never applied twice: max 480% × 1.25 = 600% ATK before other modifiers).',
    iconAsset: '/assets/skills/drive_speed_drop.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: 65,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        damageType: 'DIRECT',
        target: 'SINGLE_ENEMY',
        scalingStat: 'ATK',
        scalingMultiplier: 4.8,
        activationProbability: 100,
      },
      {
        effectType: 'CONDITIONAL_EFFECT',
        target: 'SINGLE_ENEMY',
        statusEffectId: 'SLOW',
        conditionalRequiredStatusId: 'SLOW',
        conditionalDamageBonusFraction: 0.25,
        conditionalMultiplierMode: 'MULTIPLICATIVE_TO_BASE_COEFFICIENT',
        doesNotDoubleApply: true,
        doesNotConsumeTargetStatus: true,
        doesNotResetTargetStatusDuration: true,
        pendingRuntimeImplementation: true,
        activationCondition: 'Target has active SPD Down (SLOW) before damage calculation',
        applicationRule:
          'Evaluated before damage calculation; never double-applied. Max conditional scaling: 480% × 1.25 = 600% ATK before other modifiers.',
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
    skillId: BATCH_04_SKILL_IDS.drive.passiveSkill,
    riderId: 'heisei_16_drive',
    formId: 'form_heisei_16_drive_base',
    skillName: 'Top Gear',
    skillType: 'PASSIVE_SKILL',
    description:
      'After a successful Basic Attack or Active Skill, gain 1 Gear Stack (max 5). Each Gear Stack grants +5% SPD (max +25%; e.g. base 125 × 1.25 = 156.25 SPD). Max 1 stack per execution; multi-hit and DoT excluded. Persists until battle end only.',
    iconAsset: '/assets/skills/drive_top_gear.png',
    targetType: 'SELF',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'RESOURCE_GAIN',
        target: 'SELF',
        resourceId: 'DRIVE_GEAR_STACK',
        resourceAmount: 1,
        stackMechanicName: 'Gear Stack',
        stackLimit: 5,
        perStackSpdBonusPoints: 5,
        maxConditionalStacks: 5,
        excludesDamageOverTime: true,
        durationLabel: 'Temporary battle-only stack (0–5)',
        pendingRuntimeImplementation: true,
        applicationRule:
          'Initial: 0, Max: 5. +1 per successful Basic Attack or Active Skill execution (multi-hit and DoT excluded). Each stack grants +5% SPD (max +25%: 125 × 1.25 = 156.25). Persists until battle end; resets between battles. Future SPD updates preserve fractional Action Timer progress.',
      },
    ],
    passiveTrigger: 'ON_DAMAGE_DEALT',
    activationConditions: [
      'After a successful Basic Attack or Active Skill execution',
      'Max 1 Gear Stack per execution (multi-hit excluded)',
      'Damage over time does not generate Gear Stacks',
      'Initial: 0, Max: 5 Gear Stacks (+5% SPD each, max +25%)',
      'Persists until battle end; does not persist between battles',
    ],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  },

  // ---- 17. GHOST (ORE DAMASHII — SR FORCE SUPPORT) ----
  {
    skillId: BATCH_04_SKILL_IDS.ghost.basicAttack,
    riderId: 'heisei_17_ghost',
    formId: 'form_heisei_17_ghost_base',
    skillName: 'Gan Gun Saber Slash',
    skillType: 'BASIC_ATTACK',
    description: 'Deal 100% ATK direct damage to a single enemy.',
    iconAsset: '/assets/skills/ghost_gan_gun_saber_slash.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        damageType: 'DIRECT',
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
    skillId: BATCH_04_SKILL_IDS.ghost.activeSkill,
    riderId: 'heisei_17_ghost',
    formId: 'form_heisei_17_ghost_base',
    skillName: 'Soul Resonance',
    skillType: 'ACTIVE_SKILL',
    description:
      'Heal all living allies (including Ghost) for 12% of Ghost’s Max HP per target (uses Healing Bonus; cannot revive) and grant +20 percentage points Effect Resistance for 8s.',
    iconAsset: '/assets/skills/ghost_soul_resonance.png',
    targetType: 'ALL_ALLIES',
    cooldownSeconds: 25,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'HEAL',
        target: 'ALL_ALLIES',
        scalingStat: 'HP',
        scalingMultiplier: 0.12,
        scalingSource: 'CASTER_MAX_HP',
        includeCaster: true,
        livingTargetsOnly: true,
        noRevive: true,
        pendingRuntimeImplementation: true,
        applicationRule:
          'Heals each living ally (including Ghost) for 12% of Ghost’s Max HP using Healing Bonus. Defeated allies cannot receive healing. Base HP 1350 → raw heal 162.',
      },
      {
        effectType: 'MODIFY_STAT',
        target: 'ALL_ALLIES',
        effectResistanceBonusPoints: 20,
        modifierCategory: 'EFFECT_RESISTANCE',
        durationSeconds: 8,
        includeCaster: true,
        livingTargetsOnly: true,
        pendingRuntimeImplementation: true,
        applicationRule:
          'Grants +20 percentage points Effect Resistance for 8s to all living allies including Ghost.',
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
    skillId: BATCH_04_SKILL_IDS.ghost.ultimateSkill,
    riderId: 'heisei_17_ghost',
    formId: 'form_heisei_17_ghost_base',
    skillName: 'Omega Drive',
    skillType: 'ULTIMATE_SKILL',
    description:
      'Deal 400% ATK direct damage to a single enemy, then heal the living ally with the lowest current HP ratio (including Ghost) for 20% of Ghost’s Max HP.',
    iconAsset: '/assets/skills/ghost_omega_drive.png',
    targetType: 'SINGLE_ENEMY',
    secondaryTargetType: 'LOWEST_HP_ALLY',
    cooldownSeconds: 70,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        damageType: 'DIRECT',
        target: 'SINGLE_ENEMY',
        scalingStat: 'ATK',
        scalingMultiplier: 4.0,
        activationProbability: 100,
      },
      {
        effectType: 'HEAL',
        target: 'LOWEST_HP_ALLY',
        scalingStat: 'HP',
        scalingMultiplier: 0.2,
        scalingSource: 'CASTER_MAX_HP',
        includeCaster: true,
        livingTargetsOnly: true,
        lowestHpMode: 'HP_RATIO',
        noRevive: true,
        appliesAfterDamage: true,
        pendingRuntimeImplementation: true,
        applicationRule:
          'Resolved after damage. Selects living ally with lowest current HP ratio (not absolute HP); Ghost is eligible. Heals 20% of Ghost’s Max HP (base HP 1350 → raw heal 270).',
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
    skillId: BATCH_04_SKILL_IDS.ghost.passiveSkill,
    riderId: 'heisei_17_ghost',
    formId: 'form_heisei_17_ghost_base',
    skillName: 'Undying Soul',
    skillType: 'PASSIVE_SKILL',
    description:
      'Self-Revive (Ghost only — NEVER revives other allies; 1 activation per battle): When Ghost enters Defeated state for the first time, revive Ghost at 30% of Ghost’s Max HP (base 1350 → 405 HP). Removes removable Buffs/Debuffs, clears shields, resets Action Timer to 1 full interval, preserves skill cooldowns, and grants no invulnerability or extra action. Evaluated after Wizard’s Death Prevention.',
    iconAsset: '/assets/skills/ghost_undying_soul.png',
    targetType: 'SELF',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'SELF_REVIVE',
        target: 'SELF',
        scalingStat: 'HP',
        scalingMultiplier: 0.3,
        scalingSource: 'CASTER_MAX_HP',
        noExtraAction: true,
        durationLabel: 'Self-Revive · 1 activation per battle',
        pendingRuntimeImplementation: true,
        selfReviveRules: {
          scope: 'SELF_ONLY',
          canReviveOtherAllies: false,
          maxActivationsPerBattle: 1,
          initialAvailable: true,
          resetsOnNewBattle: true,
          persistentInPlayerSave: false,
          triggerCondition: 'FIRST_DEFEAT_IN_BATTLE',
          restoresHpFractionOfMaxHp: 0.3,
          healScalingSource: 'CASTER_MAX_HP',
          removesRemovableBuffsAndDebuffs: true,
          clearsExistingShields: true,
          resetsActionTimerToFullInterval: true,
          preservesActiveSkillCooldown: true,
          preservesUltimateSkillCooldown: true,
          restoresFormationPosition: true,
          restoresBattleSprite: true,
          restoresControlPortrait: true,
          restoresActionOrderEligibility: true,
          grantsInvulnerability: false,
          grantsImmediateExtraAction: false,
          resolutionOrderAfterDeathPrevention: true,
          requiredResolutionOrder: [
            '1. Calculate incoming damage',
            '2. Resolve shield absorption',
            '3. Evaluate lethal damage',
            '4. Evaluate eligible Death Prevention effects (e.g. Wizard The Last Hope)',
            '5. Apply Defeated state if death was not prevented',
            '6. Evaluate Ghost Self-Revive (Undying Soul)',
            '7. Evaluate final battle victory or defeat',
          ],
        },
        applicationRule:
          'SELF-REVIVE ONLY (never revives other allies). 1× per Battle Session. Restores 30% of Ghost Max HP (1350 → 405). Clears removable buffs/debuffs & shields; resets Action Timer to 1 full interval; preserves Active/Ultimate cooldowns; restores formation/sprite/portrait/Action Order eligibility. If Wizard Death Prevention prevents lethal damage, Self-Revive charge is NOT consumed.',
      },
    ],
    passiveTrigger: 'ON_SOURCE_DEFEAT',
    activationConditions: [
      'Self-Revive ONLY — Ghost must NOT revive other allies',
      'First time Ghost enters Defeated state in the Battle Session',
      'Max 1 activation per battle (does not reset in same battle)',
      'Evaluated strictly AFTER Death Prevention (e.g. Wizard The Last Hope)',
      'Does not grant invulnerability or immediate extra action',
    ],
    internalCooldownSeconds: null,
    maximumActivations: 1,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  },

  // ---- 18. EX-AID (ACTION GAMER LEVEL 2 — SSR TECH SUPPORT) ----
  {
    skillId: BATCH_04_SKILL_IDS.exAid.basicAttack,
    riderId: 'heisei_18_ex_aid',
    formId: 'form_heisei_18_ex_aid_base',
    skillName: 'Gashacon Breaker',
    skillType: 'BASIC_ATTACK',
    description: 'Deal 100% ATK direct damage to a single enemy.',
    iconAsset: '/assets/skills/exaid_gashacon_breaker.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        damageType: 'DIRECT',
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
    skillId: BATCH_04_SKILL_IDS.exAid.activeSkill,
    riderId: 'heisei_18_ex_aid',
    formId: 'form_heisei_18_ex_aid_base',
    skillName: 'Recovery Item',
    skillType: 'ACTIVE_SKILL',
    description:
      'Heal all living allies (including Ex-Aid) for 18% of Ex-Aid’s Max HP per target using existing healing rules. Cannot heal defeated allies.',
    iconAsset: '/assets/skills/exaid_recovery_item.png',
    targetType: 'ALL_ALLIES',
    cooldownSeconds: 25,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'HEAL',
        target: 'ALL_ALLIES',
        scalingStat: 'HP',
        scalingMultiplier: 0.18,
        scalingSource: 'CASTER_MAX_HP',
        includeCaster: true,
        livingTargetsOnly: true,
        noRevive: true,
        pendingRuntimeImplementation: true,
        applicationRule:
          'Heals each living ally (including Ex-Aid) for 18% of Ex-Aid’s Max HP using Healing Bonus. Defeated allies excluded. Base HP 1400 → raw heal 252.',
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
    skillId: BATCH_04_SKILL_IDS.exAid.ultimateSkill,
    riderId: 'heisei_18_ex_aid',
    formId: 'form_heisei_18_ex_aid_base',
    skillName: 'Mighty Critical Strike',
    skillType: 'ULTIMATE_SKILL',
    description:
      'Deal 420% ATK direct damage to a single enemy, then reduce remaining Active Skill Cooldown of all other living allies (excluding Ex-Aid) by 5 simulation seconds. Clamped at 0s; does not affect Ultimate cooldowns or auto-execute skills.',
    iconAsset: '/assets/skills/exaid_mighty_critical_strike.png',
    targetType: 'SINGLE_ENEMY',
    secondaryTargetType: 'ALL_ALLIES',
    cooldownSeconds: 75,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        damageType: 'DIRECT',
        target: 'SINGLE_ENEMY',
        scalingStat: 'ATK',
        scalingMultiplier: 4.2,
        activationProbability: 100,
      },
      {
        effectType: 'MODIFY_COOLDOWN',
        target: 'ALL_ALLIES',
        cooldownReductionSeconds: 5,
        includeCaster: false,
        excludeCaster: true,
        livingTargetsOnly: true,
        appliesAfterDamage: true,
        pendingRuntimeImplementation: true,
        cooldownReductionRules: {
          targetSkillSlot: 'ACTIVE_SKILL',
          reductionSeconds: 5,
          excludeCaster: true,
          excludeDefeatedAllies: true,
          affectsUltimateSkill: false,
          minRemainingCooldown: 0,
          storesExcessReduction: false,
          autoExecutesOnReady: false,
          preservesSkillReservationOrder: true,
          grantsAdditionalCharges: false,
        },
        applicationRule:
          'New Remaining CD = max(0, Current − 5s). Examples: 12→7s, 3→0s, 0→0s. Active Skill only; excludes Ex-Aid and defeated allies; preserves Skill Reservation order; does not auto-execute.',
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
    skillId: BATCH_04_SKILL_IDS.exAid.passiveSkill,
    riderId: 'heisei_18_ex_aid',
    formId: 'form_heisei_18_ex_aid_base',
    skillName: 'Genius Gamer',
    skillType: 'PASSIVE_SKILL',
    description:
      'Continuous team aura: While Ex-Aid is alive, all living allies (including Ex-Aid) gain +15 percentage points Healing Bonus. Does not stack through refresh; removed on defeat and restored if Ex-Aid is revived.',
    iconAsset: '/assets/skills/exaid_genius_gamer.png',
    targetType: 'ALL_ALLIES',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'TEAM_AURA',
        target: 'ALL_ALLIES',
        healingBonusPoints: 15,
        modifierCategory: 'HEALING_BONUS',
        includeCaster: true,
        livingTargetsOnly: true,
        auraSourceBound: true,
        durationLabel: 'Continuous aura while Ex-Aid is alive',
        pendingRuntimeImplementation: true,
        applicationRule:
          '+15 percentage points Healing Bonus team aura. Non-stacking on refresh; removed when Ex-Aid is defeated; restored if Ex-Aid is revived.',
      },
    ],
    passiveTrigger: 'WHILE_SOURCE_ALIVE',
    activationConditions: [
      'Continuous team aura active while Ex-Aid is alive',
      'Does not stack repeatedly through refresh events',
      'Removed on defeat; restored if revived by an eligible future mechanic',
    ],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  },

  // ---- 19. BUILD (RABBITTANK — SSR TECH TANK) ----
  {
    skillId: BATCH_04_SKILL_IDS.build.basicAttack,
    riderId: 'heisei_19_build',
    formId: 'form_heisei_19_build_base',
    skillName: 'Drill Crusher Slash',
    skillType: 'BASIC_ATTACK',
    description: 'Deal 100% ATK direct damage to a single enemy.',
    iconAsset: '/assets/skills/build_drill_crusher_slash.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        damageType: 'DIRECT',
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
    skillId: BATCH_04_SKILL_IDS.build.activeSkill,
    riderId: 'heisei_19_build',
    formId: 'form_heisei_19_build_base',
    skillName: 'Tank Defense',
    skillType: 'ACTIVE_SKILL',
    description:
      'Grant Build a Shield equal to 25% of Build’s Max HP for 10s, then attempt to apply Taunt to all living enemies for 5s (100% base chance before resistance).',
    iconAsset: '/assets/skills/build_tank_defense.png',
    targetType: 'SELF',
    secondaryTargetType: 'ALL_ENEMIES',
    cooldownSeconds: 25,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'SHIELD',
        target: 'SELF',
        statusEffectId: 'SHIELD',
        scalingStat: 'HP',
        scalingMultiplier: 0.25,
        scalingSource: 'CASTER_MAX_HP',
        durationSeconds: 10,
        pendingRuntimeImplementation: true,
        applicationRule:
          'Grants Shield equal to 25% of Build’s Max HP for 10s (base HP 1800 → raw Shield 450).',
      },
      {
        effectType: 'APPLY_DEBUFF',
        target: 'ALL_ENEMIES',
        statusEffectId: 'TAUNT',
        durationSeconds: 5,
        activationProbability: 100,
        livingTargetsOnly: true,
        pendingRuntimeImplementation: true,
        applicationRule:
          'Attempts to apply Taunt for 5s (100% base chance before resistance) using the existing Advanced Targeting System.',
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
    skillId: BATCH_04_SKILL_IDS.build.ultimateSkill,
    riderId: 'heisei_19_build',
    formId: 'form_heisei_19_build_base',
    skillName: 'Vortex Finish',
    skillType: 'ULTIMATE_SKILL',
    description:
      'Deal 400% of Build’s effective DEF direct damage to a single enemy, then grant all living allies (including Build) a Shield equal to 10% of Build’s Max HP for 8s.',
    iconAsset: '/assets/skills/build_vortex_finish.png',
    targetType: 'SINGLE_ENEMY',
    secondaryTargetType: 'ALL_ALLIES',
    cooldownSeconds: 70,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        damageType: 'DIRECT',
        target: 'SINGLE_ENEMY',
        scalingStat: 'DEF',
        scalingMultiplier: 4.0,
        scalingSource: 'CASTER_DEF',
        activationProbability: 100,
      },
      {
        effectType: 'SHIELD',
        target: 'ALL_ALLIES',
        statusEffectId: 'SHIELD',
        scalingStat: 'HP',
        scalingMultiplier: 0.1,
        scalingSource: 'CASTER_MAX_HP',
        durationSeconds: 8,
        includeCaster: true,
        livingTargetsOnly: true,
        appliesAfterDamage: true,
        pendingRuntimeImplementation: true,
        applicationRule:
          'Resolved after damage. Grants Shield equal to 10% of Build’s Max HP for 8s to all living allies including Build (base HP 1800 → raw Shield 180). Uses existing Shield architecture.',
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
    skillId: BATCH_04_SKILL_IDS.build.passiveSkill,
    riderId: 'heisei_19_build',
    formId: 'form_heisei_19_build_base',
    skillName: 'Best Match Analysis',
    skillType: 'PASSIVE_SKILL',
    description:
      'After receiving a successful direct damaging attack, gain 1 Analysis Stack (max 5). Each stack grants 4% damage received reduction (max 20%; e.g. 500 × 0.80 = 400 before Shield). Max 1 stack per incoming execution; multi-hit and DoT excluded; non-retroactive. Not represented as DEF. Persists until battle end only.',
    iconAsset: '/assets/skills/build_best_match_analysis.png',
    targetType: 'SELF',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'RESOURCE_GAIN',
        target: 'SELF',
        resourceId: 'BUILD_ANALYSIS_STACK',
        resourceAmount: 1,
        stackMechanicName: 'Analysis Stack',
        stackLimit: 5,
        perStackDamageReductionPoints: 4,
        maxConditionalStacks: 5,
        modifierCategory: 'DAMAGE_RECEIVED_REDUCTION',
        nonRetroactive: true,
        excludesDamageOverTime: true,
        durationLabel: 'Temporary battle-only stack (0–5)',
        pendingRuntimeImplementation: true,
        applicationRule:
          'Initial: 0, Max: 5. +1 per incoming direct damaging ability execution (multi-hit max 1; DoT excluded; non-retroactive). 4% damage received reduction per stack (max 20%: 500 × 0.80 = 400 before Shield). Additive with same-category reductions; not DEF.',
      },
    ],
    passiveTrigger: 'ON_DAMAGE_RECEIVED',
    activationConditions: [
      'After receiving a successful direct damaging attack',
      'Max 1 Analysis Stack per incoming ability execution (multi-hit excluded)',
      'Damage over time does not generate stacks',
      'Non-retroactive: does not reduce the triggering hit',
      'Initial: 0, Max: 5 Analysis Stacks (4% DMG reduction each, max 20%)',
    ],
    internalCooldownSeconds: null,
    maximumActivations: null,
    levelScaling: null,
    developmentStatus: 'PROVISIONAL',
  },

  // ---- 20. ZI-O (ZI-O BASE FORM — UR MYSTIC TANK) ----
  {
    skillId: BATCH_04_SKILL_IDS.ziO.basicAttack,
    riderId: 'heisei_20_zi_o',
    formId: 'form_heisei_20_zi_o_base',
    skillName: 'Zikan Girade Slash',
    skillType: 'BASIC_ATTACK',
    description: 'Deal 100% ATK direct damage to a single enemy.',
    iconAsset: '/assets/skills/zio_zikan_girade_slash.png',
    targetType: 'SINGLE_ENEMY',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        damageType: 'DIRECT',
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
    skillId: BATCH_04_SKILL_IDS.ziO.activeSkill,
    riderId: 'heisei_20_zi_o',
    formId: 'form_heisei_20_zi_o_base',
    skillName: 'Time Distortion',
    skillType: 'ACTIVE_SKILL',
    description:
      'Delay all living enemies’ Action Timers by 25% of each target’s full effective Action Interval (instantaneous timer delay, not SPD reduction), and grant all living allies (including Zi-O) 15% damage received reduction for 8s.',
    iconAsset: '/assets/skills/zio_time_distortion.png',
    targetType: 'ALL_ENEMIES',
    secondaryTargetType: 'ALL_ALLIES',
    cooldownSeconds: 28,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'ACTION_DELAY',
        target: 'ALL_ENEMIES',
        actionDelayFraction: 0.25,
        livingTargetsOnly: true,
        pendingRuntimeImplementation: true,
        actionDelayRules: {
          delayFractionOfFullActionInterval: 0.25,
          actionIntervalFormula: '300 / Effective SPD',
          avConversionFormula: 'ceil(Remaining Action Time * 10000 / 300)',
          modifiesAuthoritativeTimer: true,
          directlyModifiesUiValues: false,
          readyUnitMayReturnToWaiting: true,
          interruptsExecutingAction: false,
          preservesSerialActionExecution: true,
          cancelsUnrelatedReservations: false,
          modifiesSpeed: false,
          usesSimulationTime: true,
          appliesOnlyToSurvivingTargets: true,
          finalizedInPhase: '04.4',
        },
        applicationRule:
          'Instantaneous timer modification (not SPD reduction). Example: SPD 100 → Interval 3s, 25% = +0.75s (0.9s/AV 30 → 1.65s/AV 55). Finalized in Phase 04.4.',
      },
      {
        effectType: 'APPLY_BUFF',
        target: 'ALL_ALLIES',
        statusEffectId: 'DAMAGE_REDUCTION',
        flatValue: 15,
        durationSeconds: 8,
        includeCaster: true,
        livingTargetsOnly: true,
        modifierCategory: 'DAMAGE_RECEIVED_REDUCTION',
        pendingRuntimeImplementation: true,
        applicationRule:
          'Grants 15% damage received reduction for 8s to all living allies including Zi-O (reuses canonical DAMAGE_REDUCTION buff).',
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
    skillId: BATCH_04_SKILL_IDS.ziO.ultimateSkill,
    riderId: 'heisei_20_zi_o',
    formId: 'form_heisei_20_zi_o_base',
    skillName: 'Time Break',
    skillType: 'ULTIMATE_SKILL',
    description:
      'Deal 320% of Zi-O’s effective DEF direct damage to all living enemies, then delay surviving enemies’ Action Timers by 30% of each target’s full effective Action Interval.',
    iconAsset: '/assets/skills/zio_time_break.png',
    targetType: 'ALL_ENEMIES',
    cooldownSeconds: 80,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'DAMAGE',
        damageType: 'DIRECT',
        target: 'ALL_ENEMIES',
        scalingStat: 'DEF',
        scalingMultiplier: 3.2,
        scalingSource: 'CASTER_DEF',
        livingTargetsOnly: true,
        activationProbability: 100,
      },
      {
        effectType: 'ACTION_DELAY',
        target: 'ALL_ENEMIES',
        actionDelayFraction: 0.3,
        livingTargetsOnly: true,
        appliesAfterDamage: true,
        pendingRuntimeImplementation: true,
        actionDelayRules: {
          delayFractionOfFullActionInterval: 0.3,
          actionIntervalFormula: '300 / Effective SPD',
          avConversionFormula: 'ceil(Remaining Action Time * 10000 / 300)',
          modifiesAuthoritativeTimer: true,
          directlyModifiesUiValues: false,
          readyUnitMayReturnToWaiting: true,
          interruptsExecutingAction: false,
          preservesSerialActionExecution: true,
          cancelsUnrelatedReservations: false,
          modifiesSpeed: false,
          usesSimulationTime: true,
          appliesOnlyToSurvivingTargets: true,
          finalizedInPhase: '04.4',
        },
        applicationRule:
          'Resolved after damage; surviving enemies only. Adds 30% of each target’s full Action Interval (300 / Effective SPD). Raw dmg at 5 Time Stacks: 329 × 3.20 = 1052.8 per enemy before mitigation.',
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
    skillId: BATCH_04_SKILL_IDS.ziO.passiveSkill,
    riderId: 'heisei_20_zi_o',
    formId: 'form_heisei_20_zi_o_base',
    skillName: 'King of Time',
    skillType: 'PASSIVE_SKILL',
    description:
      'After successfully executing an Active Skill or Ultimate Skill, gain 1 Time Stack (max 5). Each stack grants +8% DEF (max +40%; e.g. base 235 × 1.40 = 329 DEF). Max 1 stack per execution; AoE does not grant extra stacks per target; canceled/invalid abilities excluded; applies after triggering ability resolves. Persists until battle end only.',
    iconAsset: '/assets/skills/zio_king_of_time.png',
    targetType: 'SELF',
    cooldownSeconds: null,
    initialCooldownSeconds: null,
    effects: [
      {
        effectType: 'RESOURCE_GAIN',
        target: 'SELF',
        resourceId: 'ZIO_TIME_STACK',
        resourceAmount: 1,
        stackMechanicName: 'Time Stack',
        stackLimit: 5,
        perStackDefBonusPoints: 8,
        maxConditionalStacks: 5,
        appliesAfterCurrentAbility: true,
        excludesDamageOverTime: true,
        durationLabel: 'Temporary battle-only stack (0–5)',
        pendingRuntimeImplementation: true,
        applicationRule:
          'Initial: 0, Max: 5. +1 per successful Active or Ultimate Skill execution (AoE max 1; canceled/invalid excluded). +8% DEF per stack (max +40%: 235 × 1.40 = 329 DEF). Applies after triggering ability resolves; persists until battle end only.',
      },
    ],
    passiveTrigger: 'AFTER_SKILL_USE',
    activationConditions: [
      'After successfully executing an Active Skill or Ultimate Skill',
      'Max 1 Time Stack per execution (AoE excluded from per-target gain)',
      'Canceled or invalid abilities do not generate Time Stacks',
      'Applies after triggering ability resolves',
      'Initial: 0, Max: 5 Time Stacks (+8% DEF each, max +40%)',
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
    if ('copySkill' in record || 'skillCopy' in record || 'copiedSkillId' in record) {
      errors.push(`Skill ${skill.skillId} must not define rejected Skill Copy fields.`);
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
