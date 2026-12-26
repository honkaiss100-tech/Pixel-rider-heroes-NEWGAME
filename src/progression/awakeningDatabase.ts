/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 03.5.3-C1
 * Lightweight Hybrid Rider Awakening — Centralized Database & PvE/PvP-Ready Resolver.
 *
 * Batch 01 (V1.0): 5 Heisei Riders × 5 cumulative Awakening tiers = 25 declarative definitions.
 *   1. Kamen Rider Kuuga (heisei_01_kuuga)
 *   2. Kamen Rider Agito (heisei_02_agito)
 *   3. Kamen Rider Ryuki (heisei_03_ryuki)
 *   4. Kamen Rider Faiz  (heisei_04_faiz)
 *   5. Kamen Rider Blade (heisei_05_blade)
 *
 * Strict architectural guarantees:
 *  - Pure declarative data ONLY (zero executable functions, zero per-Rider scripts).
 *  - All Batch 01 records carry `implementationStatus: 'DEFINED'` (combat execution pending).
 *  - `resolveEligibleAwakeningAbilitiesForBattle` returns ONLY `IMPLEMENTED` records ([] in C1).
 *  - Zero mutation of original `SKILL_DATABASE` records or persistent player save data.
 *  - Single shared database supporting optional future mode-specific overrides (PvE / PvP).
 */

import {
  normalizeStarLevelValue,
  resolveCanonicalRiderId,
} from '../riderDatabase';
import { BATCH_01_SKILL_IDS } from '../skillDatabase';
import type { PassiveTriggerType, SkillEffectType } from '../skillDatabase';

export const AWAKENING_RULES_VERSION = '1.0.0' as const;

export const AWAKENING_PENDING_LABEL =
  'AWAKENING ABILITY — PENDING IMPLEMENTATION' as const;
export const AWAKENING_COMING_SOON_LABEL = 'COMING SOON' as const;
export const AWAKENING_COMBAT_PENDING_LABEL =
  'COMBAT IMPLEMENTATION PENDING' as const;

export type AwakeningCategory =
  | 'SKILL_MODIFIER'
  | 'PASSIVE_MODIFIER'
  | 'CONDITIONAL_EFFECT'
  | 'STACK_MODIFIER'
  | 'STATUS_MODIFIER'
  | 'HEALING_MODIFIER'
  | 'SHIELD_MODIFIER'
  | 'COOLDOWN_MODIFIER'
  | 'ACTION_TIMING_MODIFIER'
  | 'STAT_MODIFIER';

export type AwakeningImplementationStatus =
  | 'PENDING'
  | 'DEFINED'
  | 'IMPLEMENTED';

export type AwakeningResolutionMode =
  | 'SKILL_PARAM_REPLACEMENT'
  | 'STATUS_CHANCE_REPLACEMENT'
  | 'STATUS_DURATION_REPLACEMENT'
  | 'STACK_LIMIT_REPLACEMENT'
  | 'CONDITIONAL_STAT_MODIFIER'
  | 'CONDITIONAL_DIRECT_DAMAGE_MODIFIER'
  | 'TRIGGER_EFFECT_ENHANCEMENT'
  | 'TRIGGER_ADDITIONAL_SHIELD';

export type AwakeningGameMode =
  | 'pve'
  | 'adventure'
  | 'dungeon'
  | 'boss'
  | 'pvp'
  | 'ranked_arena'
  | 'fair_arena'
  | 'async_pvp'
  | 'realtime_pvp';

export type AwakeningParameterValue = string | number | boolean | null;
export type AwakeningParameterMap = Readonly<
  Record<string, AwakeningParameterValue>
>;

/**
 * Optional future mode-specific parameter override structure.
 * Keys inside an override REPLACE the corresponding default parameter rather than stacking.
 */
export interface AwakeningModeOverride {
  readonly conditionParameters?: AwakeningParameterMap;
  readonly effectParameters?: AwakeningParameterMap;
}

export interface AwakeningValueDelta {
  readonly label: string;
  readonly original: string;
  readonly awakened: string;
}

export interface AwakeningTierMeta {
  readonly requiredStar: 1 | 2 | 3 | 4 | 5;
  readonly displayName: string;
  readonly shortLabel: string;
}

export const AWAKENING_TIER_META: readonly AwakeningTierMeta[] = [
  { requiredStar: 1, displayName: 'Awakening I', shortLabel: 'AWK I' },
  { requiredStar: 2, displayName: 'Awakening II', shortLabel: 'AWK II' },
  { requiredStar: 3, displayName: 'Awakening III', shortLabel: 'AWK III' },
  { requiredStar: 4, displayName: 'Awakening IV', shortLabel: 'AWK IV' },
  { requiredStar: 5, displayName: 'True Awakening', shortLabel: 'TRUE' },
] as const;

/**
 * Pure declarative Awakening definition schema (PvE & PvP ready).
 * Strictly data-only (NO executable functions or per-Rider scripts).
 */
export interface AwakeningAbilityDefinition {
  readonly awakeningId: string;
  readonly collectibleId: string;
  readonly requiredStar: 1 | 2 | 3 | 4 | 5;
  readonly awakeningTier: 1 | 2 | 3 | 4 | 5;
  readonly displayName: string;
  readonly description: string;
  readonly awakeningCategory: AwakeningCategory;
  readonly resolutionMode?: AwakeningResolutionMode;
  readonly awakeningRulesVersion?: string;
  /** Optional explicit Form scope for future Form-specific Awakening enhancements. */
  readonly formId?: string | null;
  readonly targetSkillId?: string | null;
  readonly triggerType?: PassiveTriggerType | null;
  readonly effectType?: SkillEffectType | null;
  readonly conditionParameters?: AwakeningParameterMap;
  readonly effectParameters?: AwakeningParameterMap;
  /** Optional future mode-specific parameter overrides (default inherits PvE base params). */
  readonly optionalModeOverrides?: Readonly<
    Partial<Record<AwakeningGameMode, AwakeningModeOverride>>
  >;
  /** Declarative before/after display values for Progression UI clarity. */
  readonly displayComparison?: readonly AwakeningValueDelta[];
  readonly implementationStatus: AwakeningImplementationStatus;
}

// =============================================================================
// BATCH 01 — 5 RIDERS × 5 AWAKENING ABILITIES = 25 DECLARATIVE DEFINITIONS
// =============================================================================

export const AWAKENING_BATCH_01: readonly AwakeningAbilityDefinition[] = Object.freeze([
  // ---------------------------------------------------------------------------
  // 01. KAMEN RIDER KUUGA (SSR · FORCE · DPS)
  // ---------------------------------------------------------------------------
  {
    awakeningId: 'awk_heisei_01_kuuga_01_mighty_strength',
    collectibleId: 'heisei_01_kuuga',
    requiredStar: 1,
    awakeningTier: 1,
    displayName: 'Mighty Strength',
    description:
      'Increases Mighty Punch damage multiplier from 100% ATK to 110% ATK (replaces original multiplier).',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_01_SKILL_IDS.kuuga.basicAttack,
    triggerType: null,
    effectType: 'DAMAGE',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
    }),
    effectParameters: Object.freeze({
      scalingStat: 'ATK',
      originalScalingMultiplier: 1.0,
      scalingMultiplier: 1.1,
      multiplierPercent: 110,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Damage', original: '100% ATK', awakened: '110% ATK' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_01_kuuga_02_burning_fist',
    collectibleId: 'heisei_01_kuuga',
    requiredStar: 2,
    awakeningTier: 2,
    displayName: 'Burning Fist',
    description:
      'Increases Mighty Assault base Burn application chance from 60% to 75%. Preserves damage multiplier, 6s Burn duration, EHR/RES rules, and cooldown.',
    awakeningCategory: 'STATUS_MODIFIER',
    resolutionMode: 'STATUS_CHANCE_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_01_SKILL_IDS.kuuga.activeSkill,
    triggerType: null,
    effectType: 'APPLY_DEBUFF',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      subjectToEffectHitAndResistance: true,
      preservesDamageMultiplier: true,
      preservesDurationSeconds: 6,
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'BURN',
      originalActivationProbability: 60,
      activationProbability: 75,
      durationSeconds: 6,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Burn Base Chance', original: '60%', awakened: '75%' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_01_kuuga_03_ancient_evolution',
    collectibleId: 'heisei_01_kuuga',
    requiredStar: 3,
    awakeningTier: 3,
    displayName: 'Ancient Evolution',
    description:
      'Increases maximum Ancient Warrior stacks from 5 to 6 (+5% ATK per stack; max +25% → +30% ATK). Preserves max 1 stack per damaging ability; no DoT or multi-hit extra stacks.',
    awakeningCategory: 'STACK_MODIFIER',
    resolutionMode: 'STACK_LIMIT_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_01_SKILL_IDS.kuuga.passiveSkill,
    triggerType: 'ON_DAMAGE_DEALT',
    effectType: 'APPLY_BUFF',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      maxStacksPerAbilityExecution: 1,
      excludesMultiHitBonusStacks: true,
      excludesDamageOverTime: true,
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'ATK_UP',
      stackMechanicName: 'Ancient Warrior',
      originalStackLimit: 5,
      stackLimit: 6,
      atkBonusPercentPerStack: 5,
      originalMaxAtkBonusPercent: 25,
      maxAtkBonusPercent: 30,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Max Stacks', original: '5 stacks (+25% ATK)', awakened: '6 stacks (+30% ATK)' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_01_kuuga_04_rising_impact',
    collectibleId: 'heisei_01_kuuga',
    requiredStar: 4,
    awakeningTier: 4,
    displayName: 'Rising Impact',
    description:
      'Increases Mighty Kick conditional direct damage bonus against Burned targets from 20% to 30%. Preserves 500% ATK base multiplier and replaces the existing bonus.',
    awakeningCategory: 'CONDITIONAL_EFFECT',
    resolutionMode: 'CONDITIONAL_DIRECT_DAMAGE_MODIFIER',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_01_SKILL_IDS.kuuga.ultimateSkill,
    triggerType: 'ON_CONDITIONAL_DAMAGE_EVAL',
    effectType: 'CONDITIONAL_EFFECT',
    conditionParameters: Object.freeze({
      requiredTargetStatusId: 'BURN',
      directDamageOnly: true,
      replacesExistingBonus: true,
      preservesBaseMultiplier: 5.0,
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'BURN',
      originalConditionalDamageBonusPercent: 20,
      conditionalDamageBonusPercent: 30,
      damageBonusFraction: 0.3,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Bonus vs Burn', original: '+20%', awakened: '+30%' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_01_kuuga_05_ultimate_warrior',
    collectibleId: 'heisei_01_kuuga',
    requiredStar: 5,
    awakeningTier: 5,
    displayName: 'Ultimate Warrior',
    description:
      'While Ancient Warrior is at its resolved maximum stacks, increases Kuuga’s Direct Damage Dealt by 10%. Excludes DoT, healing, and shields; the attack that generates the final stack does not retroactively gain the bonus.',
    awakeningCategory: 'CONDITIONAL_EFFECT',
    resolutionMode: 'CONDITIONAL_DIRECT_DAMAGE_MODIFIER',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_01_SKILL_IDS.kuuga.passiveSkill,
    triggerType: 'ON_DAMAGE_DEALT',
    effectType: 'CONDITIONAL_EFFECT',
    conditionParameters: Object.freeze({
      stackMechanicName: 'Ancient Warrior',
      requiresMaxStacks: true,
      usesResolvedMaxStacks: true,
      directDamageOnly: true,
      excludesDamageOverTime: true,
      excludesHealingAndShields: true,
      nonRetroactive: true,
      noExtraAttack: true,
      noExtraStacks: true,
    }),
    effectParameters: Object.freeze({
      modifierCategory: 'DAMAGE_DEALT',
      directDamageBonusPercent: 10,
      directDamageBonusFraction: 0.1,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Direct DMG at Max Stacks', original: '0%', awakened: '+10%' }),
    ]),
    implementationStatus: 'DEFINED',
  },

  // ---------------------------------------------------------------------------
  // 02. KAMEN RIDER AGITO (SSR · COSMIC · TANK)
  // ---------------------------------------------------------------------------
  {
    awakeningId: 'awk_heisei_02_agito_01_ground_protection',
    collectibleId: 'heisei_02_agito',
    requiredStar: 1,
    awakeningTier: 1,
    displayName: 'Ground Protection',
    description:
      'Increases Ground Guard self-shield strength from 20% to 25% of Agito’s Max HP. Preserves 8s duration.',
    awakeningCategory: 'SHIELD_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_01_SKILL_IDS.agito.activeSkill,
    triggerType: null,
    effectType: 'SHIELD',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      preservesDurationSeconds: 8,
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'SHIELD',
      scalingStat: 'HP',
      scalingSource: 'CASTER_MAX_HP',
      originalScalingMultiplier: 0.2,
      scalingMultiplier: 0.25,
      shieldMaxHpPercent: 25,
      durationSeconds: 8,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Self Shield', original: '20% Max HP', awakened: '25% Max HP' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_02_agito_02_guardian_instinct',
    collectibleId: 'heisei_02_agito',
    requiredStar: 2,
    awakeningTier: 2,
    displayName: 'Guardian Instinct',
    description:
      'Increases Ground Guard Taunt duration from 5s to 6s. Preserves original 100% base application chance and resistance rules.',
    awakeningCategory: 'STATUS_MODIFIER',
    resolutionMode: 'STATUS_DURATION_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_01_SKILL_IDS.agito.activeSkill,
    triggerType: null,
    effectType: 'APPLY_DEBUFF',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      preservesActivationProbability: 100,
      subjectToEffectHitAndResistance: true,
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'TAUNT',
      originalDurationSeconds: 5,
      durationSeconds: 6,
      activationProbability: 100,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Taunt Duration', original: '5s', awakened: '6s' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_02_agito_03_evolving_armor',
    collectibleId: 'heisei_02_agito',
    requiredStar: 3,
    awakeningTier: 3,
    displayName: 'Evolving Armor',
    description:
      'Increases Evolution of Light conditional DEF bonus while HP is below 50% from 25% to 35%. Removed when HP threshold is no longer met.',
    awakeningCategory: 'STAT_MODIFIER',
    resolutionMode: 'CONDITIONAL_STAT_MODIFIER',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_01_SKILL_IDS.agito.passiveSkill,
    triggerType: 'ON_HP_THRESHOLD',
    effectType: 'APPLY_BUFF',
    conditionParameters: Object.freeze({
      hpBelowPercent: 50,
      removeWhenThresholdNotMet: true,
      replacesOriginalParameter: true,
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'DEF_UP',
      scalingStat: 'DEF',
      originalDefBonusPercent: 25,
      defBonusPercent: 35,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'DEF Bonus (<50% HP)', original: '+25% DEF', awakened: '+35% DEF' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_02_agito_04_light_protection',
    collectibleId: 'heisei_02_agito',
    requiredStar: 4,
    awakeningTier: 4,
    displayName: 'Light Protection',
    description:
      'Increases Rider Kick: Awakened Light team Damage Received Reduction from 20% to 25%. Preserves 8s duration, 300% DEF damage multiplier, cooldown, and ally targeting.',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_01_SKILL_IDS.agito.ultimateSkill,
    triggerType: null,
    effectType: 'APPLY_BUFF',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      preservesDurationSeconds: 8,
      preservesDamageMultiplier: 3.0,
      preservesAllyTargeting: true,
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'DAMAGE_REDUCTION',
      modifierCategory: 'DAMAGE_RECEIVED_REDUCTION',
      originalDamageReductionPercent: 20,
      damageReductionPercent: 25,
      durationSeconds: 8,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Team DMG Reduction', original: '20% (8s)', awakened: '25% (8s)' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_02_agito_05_infinite_evolution',
    collectibleId: 'heisei_02_agito',
    requiredStar: 5,
    awakeningTier: 5,
    displayName: 'Infinite Evolution',
    description:
      'Enhances Evolution of Light once-per-battle emergency recovery (<50% HP while alive) from 15% to 25% Max HP healing and adds a 15% Max HP Shield for 8s. Reuses the existing trigger; does not prevent lethal damage, revive, or reset.',
    awakeningCategory: 'HEALING_MODIFIER',
    resolutionMode: 'TRIGGER_EFFECT_ENHANCEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_01_SKILL_IDS.agito.passiveSkill,
    triggerType: 'ON_HP_THRESHOLD',
    effectType: 'HEAL',
    conditionParameters: Object.freeze({
      hpBelowPercent: 50,
      oncePerBattle: true,
      firstValidCrossingOnly: true,
      reusesExistingTrigger: true,
      noLethalPrevention: true,
      noRevive: true,
      noInvulnerability: true,
      doesNotResetOnRecovery: true,
    }),
    effectParameters: Object.freeze({
      scalingStat: 'HP',
      scalingSource: 'CASTER_MAX_HP',
      originalHealMaxHpPercent: 15,
      healMaxHpPercent: 25,
      healScalingMultiplier: 0.25,
      additionalShieldStatusEffectId: 'SHIELD',
      additionalShieldMaxHpPercent: 15,
      additionalShieldScalingMultiplier: 0.15,
      additionalShieldDurationSeconds: 8,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Emergency Heal', original: '15% Max HP', awakened: '25% Max HP' }),
      Object.freeze({ label: 'Emergency Shield', original: 'None', awakened: '15% Max HP (8s)' }),
    ]),
    implementationStatus: 'DEFINED',
  },

  // ---------------------------------------------------------------------------
  // 03. KAMEN RIDER RYUKI (SR · FORCE · DPS)
  // ---------------------------------------------------------------------------
  {
    awakeningId: 'awk_heisei_03_ryuki_01_dragon_blade',
    collectibleId: 'heisei_03_ryuki',
    requiredStar: 1,
    awakeningTier: 1,
    displayName: 'Dragon Blade',
    description:
      'Increases Drag Saber damage multiplier from 100% ATK to 115% ATK (replaces original multiplier).',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_01_SKILL_IDS.ryuki.basicAttack,
    triggerType: null,
    effectType: 'DAMAGE',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
    }),
    effectParameters: Object.freeze({
      scalingStat: 'ATK',
      originalScalingMultiplier: 1.0,
      scalingMultiplier: 1.15,
      multiplierPercent: 115,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Damage', original: '100% ATK', awakened: '115% ATK' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_03_ryuki_02_burning_contract',
    collectibleId: 'heisei_03_ryuki',
    requiredStar: 2,
    awakeningTier: 2,
    displayName: 'Burning Contract',
    description:
      'Increases Dragreder Assault base Burn application chance per eligible enemy from 70% to 85%. Preserves independent per-target checks.',
    awakeningCategory: 'STATUS_MODIFIER',
    resolutionMode: 'STATUS_CHANCE_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_01_SKILL_IDS.ryuki.activeSkill,
    triggerType: null,
    effectType: 'APPLY_DEBUFF',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      independentPerTargetCheck: true,
      subjectToEffectHitAndResistance: true,
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'BURN',
      originalActivationProbability: 70,
      activationProbability: 85,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Burn Base Chance', original: '70%', awakened: '85%' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_03_ryuki_03_dragon_flame',
    collectibleId: 'heisei_03_ryuki',
    requiredStar: 3,
    awakeningTier: 3,
    displayName: 'Dragon Flame',
    description:
      'Increases Burn duration applied by Dragreder Assault from 6s to 8s. Does not alter global Burn duration for other Riders.',
    awakeningCategory: 'STATUS_MODIFIER',
    resolutionMode: 'STATUS_DURATION_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_01_SKILL_IDS.ryuki.activeSkill,
    triggerType: null,
    effectType: 'APPLY_DEBUFF',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      skillLocalOverrideOnly: true,
      preservesGlobalBurnRules: true,
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'BURN',
      originalDurationSeconds: 6,
      durationSeconds: 8,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Burn Duration', original: '6s', awakened: '8s' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_03_ryuki_04_dragon_impact',
    collectibleId: 'heisei_03_ryuki',
    requiredStar: 4,
    awakeningTier: 4,
    displayName: 'Dragon Impact',
    description:
      'Increases Dragon Rider Kick secondary-target splash damage from 150% ATK to 180% ATK. Preserves primary-target damage at 420% ATK and existing target count.',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_01_SKILL_IDS.ryuki.ultimateSkill,
    triggerType: null,
    effectType: 'DAMAGE',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      secondaryTargetOnly: true,
      preservesPrimaryMultiplier: 4.2,
      preservesTargetCount: true,
    }),
    effectParameters: Object.freeze({
      target: 'ALL_OTHER_ENEMIES',
      scalingStat: 'ATK',
      originalSecondaryScalingMultiplier: 1.5,
      secondaryScalingMultiplier: 1.8,
      splashMultiplierPercent: 180,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Splash Damage', original: '150% ATK', awakened: '180% ATK' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_03_ryuki_05_dragreders_fury',
    collectibleId: 'heisei_03_ryuki',
    requiredStar: 5,
    awakeningTier: 5,
    displayName: 'Dragreder’s Fury',
    description:
      'Increases Dragon Contract conditional Direct Damage bonus against Burned targets from 15% to 30%. Replaces the original bonus; excludes Burn DoT ticks.',
    awakeningCategory: 'CONDITIONAL_EFFECT',
    resolutionMode: 'CONDITIONAL_DIRECT_DAMAGE_MODIFIER',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_01_SKILL_IDS.ryuki.passiveSkill,
    triggerType: 'ON_DAMAGE_DEALT',
    effectType: 'CONDITIONAL_EFFECT',
    conditionParameters: Object.freeze({
      requiredTargetStatusId: 'BURN',
      directDamageOnly: true,
      excludesDamageOverTime: true,
      noExtraBurnApplications: true,
      replacesExistingBonus: true,
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'BURN',
      originalConditionalDamageBonusPercent: 15,
      conditionalDamageBonusPercent: 30,
      damageBonusFraction: 0.3,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Direct DMG vs Burn', original: '+15%', awakened: '+30%' }),
    ]),
    implementationStatus: 'DEFINED',
  },

  // ---------------------------------------------------------------------------
  // 04. KAMEN RIDER FAIZ (SSR · TECH · DPS)
  // ---------------------------------------------------------------------------
  {
    awakeningId: 'awk_heisei_04_faiz_01_photon_edge',
    collectibleId: 'heisei_04_faiz',
    requiredStar: 1,
    awakeningTier: 1,
    displayName: 'Photon Edge',
    description:
      'Increases Faiz Edge Slash damage multiplier from 100% ATK to 110% ATK (replaces original multiplier).',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_01_SKILL_IDS.faiz.basicAttack,
    triggerType: null,
    effectType: 'DAMAGE',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
    }),
    effectParameters: Object.freeze({
      scalingStat: 'ATK',
      originalScalingMultiplier: 1.0,
      scalingMultiplier: 1.1,
      multiplierPercent: 110,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Damage', original: '100% ATK', awakened: '110% ATK' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_04_faiz_02_critical_circuit',
    collectibleId: 'heisei_04_faiz',
    requiredStar: 2,
    awakeningTier: 2,
    displayName: 'Critical Circuit',
    description:
      'Increases Sparkle Cut temporary CRIT Rate bonus from +25 to +35 percentage points. Preserves 230% ATK multiplier, cooldown, and existing CRIT Rate cap.',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_01_SKILL_IDS.faiz.activeSkill,
    triggerType: null,
    effectType: 'DAMAGE',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      respectsCritRateCap: true,
      preservesDamageMultiplier: 2.3,
    }),
    effectParameters: Object.freeze({
      unit: 'PERCENT_POINTS',
      originalBonusCritRatePoints: 25,
      bonusCritRatePoints: 35,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Skill CRIT Rate Bonus', original: '+25 pts', awakened: '+35 pts' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_04_faiz_03_photon_acceleration',
    collectibleId: 'heisei_04_faiz',
    requiredStar: 3,
    awakeningTier: 3,
    displayName: 'Photon Acceleration',
    description:
      'Increases Photon Blood SPD bonus from 15% to 20%. Preserves direct critical-hit trigger, 5s duration, refresh, and non-stacking behavior.',
    awakeningCategory: 'STAT_MODIFIER',
    resolutionMode: 'CONDITIONAL_STAT_MODIFIER',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_01_SKILL_IDS.faiz.passiveSkill,
    triggerType: 'ON_CRITICAL_HIT',
    effectType: 'APPLY_BUFF',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      preservesDurationSeconds: 5,
      refreshesDuration: true,
      nonStacking: true,
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'SPD_UP',
      scalingStat: 'SPD',
      originalSpdBonusPercent: 15,
      spdBonusPercent: 20,
      durationSeconds: 5,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Photon Blood SPD', original: '+15% SPD', awakened: '+20% SPD' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_04_faiz_04_crimson_penetration',
    collectibleId: 'heisei_04_faiz',
    requiredStar: 4,
    awakeningTier: 4,
    displayName: 'Crimson Penetration',
    description:
      'Increases Crimson Smash DEF penetration from 25% to 35%. Preserves the original 480% ATK damage multiplier.',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_01_SKILL_IDS.faiz.ultimateSkill,
    triggerType: null,
    effectType: 'DAMAGE',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      preservesDamageMultiplier: 4.8,
    }),
    effectParameters: Object.freeze({
      originalDefIgnorePercent: 25,
      defIgnorePercent: 35,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'DEF Penetration', original: '25%', awakened: '35%' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_04_faiz_05_overcharged_photon',
    collectibleId: 'heisei_04_faiz',
    requiredStar: 5,
    awakeningTier: 5,
    displayName: 'Overcharged Photon',
    description:
      'While Photon Blood is active, grants Faiz +25 percentage points of CRIT DMG. Expires and refreshes with Photon Blood; non-stacking and non-retroactive.',
    awakeningCategory: 'CONDITIONAL_EFFECT',
    resolutionMode: 'CONDITIONAL_STAT_MODIFIER',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_01_SKILL_IDS.faiz.passiveSkill,
    triggerType: 'ON_CRITICAL_HIT',
    effectType: 'MODIFY_STAT',
    conditionParameters: Object.freeze({
      requiresActiveStatusId: 'SPD_UP',
      linkedStatusLifecycle: 'Photon Blood',
      noIndependentTimer: true,
      nonStacking: true,
      nonRetroactive: true,
      doesNotModifyBaseCritDmg: true,
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'CRIT_DMG_UP',
      unit: 'PERCENT_POINTS',
      bonusCritDamagePoints: 25,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'CRIT DMG (Active Buff)', original: '0 pts', awakened: '+25 pts' }),
    ]),
    implementationStatus: 'DEFINED',
  },

  // ---------------------------------------------------------------------------
  // 05. KAMEN RIDER BLADE (SR · TECH · DPS)
  // ---------------------------------------------------------------------------
  {
    awakeningId: 'awk_heisei_05_blade_01_rouse_blade',
    collectibleId: 'heisei_05_blade',
    requiredStar: 1,
    awakeningTier: 1,
    displayName: 'Rouse Blade',
    description:
      'Increases Blay Rouzer Slash damage multiplier from 100% ATK to 115% ATK (replaces original multiplier).',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_01_SKILL_IDS.blade.basicAttack,
    triggerType: null,
    effectType: 'DAMAGE',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
    }),
    effectParameters: Object.freeze({
      scalingStat: 'ATK',
      originalScalingMultiplier: 1.0,
      scalingMultiplier: 1.15,
      multiplierPercent: 115,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Damage', original: '100% ATK', awakened: '115% ATK' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_05_blade_02_thunder_slash',
    collectibleId: 'heisei_05_blade',
    requiredStar: 2,
    awakeningTier: 2,
    displayName: 'Thunder Slash',
    description:
      'Increases Lightning Slash base Shock application chance from 50% to 65%. Preserves two-hit damage structure, once-per-cast roll, 5s duration, and resistance rules.',
    awakeningCategory: 'STATUS_MODIFIER',
    resolutionMode: 'STATUS_CHANCE_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_01_SKILL_IDS.blade.activeSkill,
    triggerType: null,
    effectType: 'APPLY_DEBUFF',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      oncePerCastApplication: true,
      preservesHitCount: 2,
      preservesDurationSeconds: 5,
      subjectToEffectHitAndResistance: true,
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'SHOCK',
      originalActivationProbability: 50,
      activationProbability: 65,
      durationSeconds: 5,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Shock Base Chance', original: '50%', awakened: '65%' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_05_blade_03_card_mastery',
    collectibleId: 'heisei_05_blade',
    requiredStar: 3,
    awakeningTier: 3,
    displayName: 'Card Mastery',
    description:
      'Increases maximum Rouse stacks from 5 to 6. Preserves 1 stack per successful Basic or Active Skill cast (multi-hit attacks grant at most 1 stack).',
    awakeningCategory: 'STACK_MODIFIER',
    resolutionMode: 'STACK_LIMIT_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_01_SKILL_IDS.blade.passiveSkill,
    triggerType: 'AFTER_SKILL_USE',
    effectType: 'CONDITIONAL_EFFECT',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      maxStacksPerAbilityExecution: 1,
      excludesMultiHitBonusStacks: true,
    }),
    effectParameters: Object.freeze({
      stackMechanicName: 'Rouse Stack',
      originalStackLimit: 5,
      stackLimit: 6,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Max Rouse Stacks', original: '5 stacks', awakened: '6 stacks' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_05_blade_04_lightning_charge',
    collectibleId: 'heisei_05_blade',
    requiredStar: 4,
    awakeningTier: 4,
    displayName: 'Lightning Charge',
    description:
      'Increases Lightning Blast bonus damage per Rouse stack from +40% ATK to +45% ATK. Preserves 400% ATK base multiplier (670% ATK at 6 stacks) and stack consumption rule.',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_01_SKILL_IDS.blade.ultimateSkill,
    triggerType: null,
    effectType: 'DAMAGE',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      preservesBaseMultiplier: 4.0,
      consumesStacks: true,
    }),
    effectParameters: Object.freeze({
      stackMechanicName: 'Rouse Stack',
      baseScalingMultiplier: 4.0,
      originalPerStackScalingMultiplier: 0.4,
      perStackScalingMultiplier: 0.45,
      perStackPercent: 45,
      maxStackScalingMultiplierAt6: 6.7,
      maxStackPercentAt6: 670,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'ATK / Rouse Stack', original: '+40% ATK', awakened: '+45% ATK' }),
      Object.freeze({ label: 'At 6 Stacks', original: '600% (5 max)', awakened: '670% ATK' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_05_blade_05_perfect_combination',
    collectibleId: 'heisei_05_blade',
    requiredStar: 5,
    awakeningTier: 5,
    displayName: 'Perfect Combination',
    description:
      'When Lightning Blast executes at maximum Rouse stacks (pre-consumption count), increases its Direct Damage by ×1.15 (770.5% equivalent ATK coefficient at 6 stacks).',
    awakeningCategory: 'CONDITIONAL_EFFECT',
    resolutionMode: 'CONDITIONAL_DIRECT_DAMAGE_MODIFIER',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_01_SKILL_IDS.blade.ultimateSkill,
    triggerType: 'ON_CONDITIONAL_DAMAGE_EVAL',
    effectType: 'CONDITIONAL_EFFECT',
    conditionParameters: Object.freeze({
      stackMechanicName: 'Rouse Stack',
      requiresMaxStacks: true,
      usesPreConsumptionStackCount: true,
      targetSkillOnly: true,
      noExtraStacks: true,
      noExtraHits: true,
      preservesStackConsumption: true,
    }),
    effectParameters: Object.freeze({
      directDamageMultiplier: 1.15,
      directDamageBonusPercent: 15,
      equivalentCoefficientAt6Stacks: 7.705,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Max-Stack Ult Bonus', original: '×1.00', awakened: '×1.15 (770.5%)' }),
    ]),
    implementationStatus: 'DEFINED',
  },
]);

/**
 * Centralized Awakening Ability Registry (Phase 03.5.3-C1: Batch 01 = 25 definitions).
 * Batch 02–04 definitions remain empty until future phases.
 */
export const AWAKENING_REGISTRY: readonly AwakeningAbilityDefinition[] = Object.freeze([
  ...AWAKENING_BATCH_01,
]);

/**
 * Pure, read-only PvE/PvP-ready parameter resolver.
 * Inherits default parameters when no override exists for `mode`.
 * When a mode override exists, replaces ONLY the overridden parameter keys (never stacks).
 * Never mutates the definition, `SKILL_DATABASE`, or persistent player save data.
 */
export interface ResolvedAwakeningParameters {
  readonly awakeningId: string;
  readonly mode: AwakeningGameMode;
  readonly overrideApplied: boolean;
  readonly conditionParameters: AwakeningParameterMap;
  readonly effectParameters: AwakeningParameterMap;
}

export function resolveAwakeningParameters(
  definition: AwakeningAbilityDefinition,
  mode: AwakeningGameMode = 'pve'
): ResolvedAwakeningParameters {
  const baseCondition = definition.conditionParameters ?? {};
  const baseEffect = definition.effectParameters ?? {};
  const override = definition.optionalModeOverrides?.[mode];

  if (!override) {
    return {
      awakeningId: definition.awakeningId,
      mode,
      overrideApplied: false,
      conditionParameters: baseCondition,
      effectParameters: baseEffect,
    };
  }

  return {
    awakeningId: definition.awakeningId,
    mode,
    overrideApplied: true,
    conditionParameters: override.conditionParameters
      ? { ...baseCondition, ...override.conditionParameters }
      : baseCondition,
    effectParameters: override.effectParameters
      ? { ...baseEffect, ...override.effectParameters }
      : baseEffect,
  };
}

/**
 * Lazy-safe lookup helper returning all registered Awakening definitions for a collectible Rider.
 */
export function getAwakeningAbilitiesForRider(
  collectibleId: string,
  registry: readonly AwakeningAbilityDefinition[] = AWAKENING_REGISTRY,
  formId?: string | null
): readonly AwakeningAbilityDefinition[] {
  const canonicalId = resolveCanonicalRiderId(collectibleId);
  return registry.filter(
    (entry) =>
      entry.collectibleId === canonicalId &&
      (entry.formId === undefined || entry.formId === null || entry.formId === formId)
  );
}

export interface AwakeningTierState {
  readonly requiredStar: 1 | 2 | 3 | 4 | 5;
  readonly tierName: string;
  readonly shortLabel: string;
  /** True when the Rider's current Star Level satisfies this tier's requirement. */
  readonly starRequirementMet: boolean;
  /** True only when a declarative Awakening definition exists in the registry. */
  readonly definitionAvailable: boolean;
  /** True only when the definition is marked IMPLEMENTED. */
  readonly effectImplemented: boolean;
  readonly definition: AwakeningAbilityDefinition | null;
  readonly statusLabel: string;
}

/**
 * Resolves the 5 sequential Awakening tiers for UI display and eligibility checks.
 * Clearly distinguishes:
 *  - Star requirement satisfied (LOCKED vs UNLOCKED)
 *  - Awakening definition available (COMING SOON vs DEFINED)
 *  - Awakening effect implemented (COMBAT IMPLEMENTATION PENDING vs IMPLEMENTED)
 */
export function getAwakeningTierStates(
  collectibleId: string,
  starLevel: number,
  registry: readonly AwakeningAbilityDefinition[] = AWAKENING_REGISTRY,
  formId?: string | null
): readonly AwakeningTierState[] {
  const safeStar = normalizeStarLevelValue(starLevel);
  const defs = getAwakeningAbilitiesForRider(collectibleId, registry, formId);
  return AWAKENING_TIER_META.map((tier) => {
    const def = defs.find((d) => d.requiredStar === tier.requiredStar) ?? null;
    const starRequirementMet = safeStar >= tier.requiredStar;
    const definitionAvailable = def !== null;
    const effectImplemented = def?.implementationStatus === 'IMPLEMENTED';
    const statusLabel = !definitionAvailable
      ? AWAKENING_COMING_SOON_LABEL
      : effectImplemented
        ? 'IMPLEMENTED'
        : AWAKENING_COMBAT_PENDING_LABEL;
    return {
      requiredStar: tier.requiredStar,
      tierName: tier.displayName,
      shortLabel: tier.shortLabel,
      starRequirementMet,
      definitionAvailable,
      effectImplemented,
      definition: def,
      statusLabel,
    };
  });
}

/**
 * Future Battle Session initializer hook.
 * Strictly returns ONLY Awakening abilities whose Star requirement is satisfied
 * AND whose `implementationStatus === 'IMPLEMENTED'`.
 * Returns an empty array in Phase 03.5.3-C1 so pending definitions NEVER execute.
 */
export function resolveEligibleAwakeningAbilitiesForBattle(
  collectibleId: string,
  starLevel: number,
  formId?: string | null,
  registry: readonly AwakeningAbilityDefinition[] = AWAKENING_REGISTRY
): readonly AwakeningAbilityDefinition[] {
  const safeStar = normalizeStarLevelValue(starLevel);
  if (safeStar <= 0 || registry.length === 0) {
    return [];
  }
  return getAwakeningAbilitiesForRider(collectibleId, registry, formId).filter(
    (entry) =>
      safeStar >= entry.requiredStar && entry.implementationStatus === 'IMPLEMENTED'
  );
}
