/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 03.5.3-C1 / C2
 * Lightweight Hybrid Rider Awakening — Centralized Database & PvE/PvP-Ready Resolver.
 *
 * Batch 01 (V1.0): 5 Heisei Riders × 5 cumulative Awakening tiers = 25 declarative definitions.
 *   1. Kamen Rider Kuuga (heisei_01_kuuga)
 *   2. Kamen Rider Agito (heisei_02_agito)
 *   3. Kamen Rider Ryuki (heisei_03_ryuki)
 *   4. Kamen Rider Faiz  (heisei_04_faiz)
 *   5. Kamen Rider Blade (heisei_05_blade)
 *
 * Batch 02 (V1.0): 5 Heisei Riders × 5 cumulative Awakening tiers = 25 declarative definitions.
 *   6. Kamen Rider Hibiki (heisei_06_hibiki)
 *   7. Kamen Rider Kabuto (heisei_07_kabuto)
 *   8. Kamen Rider Den-O  (heisei_08_den_o)
 *   9. Kamen Rider Kiva   (heisei_09_kiva)
 *  10. Kamen Rider Decade (heisei_10_decade)
 *
 * Batch 03 (V1.0): 5 Heisei Riders × 5 cumulative Awakening tiers = 25 declarative definitions.
 *  11. Kamen Rider W      (heisei_11_w)
 *  12. Kamen Rider OOO    (heisei_12_ooo)
 *  13. Kamen Rider Fourze (heisei_13_fourze)
 *  14. Kamen Rider Wizard (heisei_14_wizard)
 *  15. Kamen Rider Gaim   (heisei_15_gaim)
 *
 * Batch 04 (V1.0 — Complete): 5 Heisei Riders × 5 cumulative Awakening tiers = 25 declarative definitions.
 *  16. Kamen Rider Drive  (heisei_16_drive)
 *  17. Kamen Rider Ghost  (heisei_17_ghost)
 *  18. Kamen Rider Ex-Aid (heisei_18_ex_aid)
 *  19. Kamen Rider Build  (heisei_19_build)
 *  20. Kamen Rider Zi-O   (heisei_20_zi_o)
 *
 * Combined total: 20 Riders × 5 tiers = 100 declarative definitions.
 *
 * Strict architectural guarantees:
 *  - Pure declarative data ONLY (zero executable functions, zero per-Rider scripts).
 *  - All Batch 01–04 records carry `implementationStatus: 'DEFINED'` (combat execution pending).
 *  - `resolveEligibleAwakeningAbilitiesForBattle` returns ONLY `IMPLEMENTED` records ([] in C1–C4.3).
 *  - Zero mutation of original `SKILL_DATABASE` records or persistent player save data.
 *  - Single shared database supporting optional future mode-specific overrides (PvE / PvP).
 */

import {
  normalizeStarLevelValue,
  resolveCanonicalRiderId,
} from '../riderDatabase';
import {
  BATCH_01_SKILL_IDS,
  BATCH_02_SKILL_IDS,
  BATCH_03_SKILL_IDS,
  BATCH_04_SKILL_IDS,
} from '../skillDatabase';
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
  | 'TRIGGER_ADDITIONAL_SHIELD'
  | 'AURA_PARAM_REPLACEMENT';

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
  /** Optional additional affected skills when one Awakening modifies multiple skills (e.g. Kiva Vampire’s Curse). */
  readonly additionalTargetSkillIds?: readonly string[];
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

// =============================================================================
// BATCH 02 — 5 RIDERS × 5 AWAKENING ABILITIES = 25 DECLARATIVE DEFINITIONS
// =============================================================================

export const AWAKENING_BATCH_02: readonly AwakeningAbilityDefinition[] = Object.freeze([
  // ---------------------------------------------------------------------------
  // 06. KAMEN RIDER HIBIKI (SR · MYSTIC · SUPPORT)
  // ---------------------------------------------------------------------------
  {
    awakeningId: 'awk_heisei_06_hibiki_01_resonant_strike',
    collectibleId: 'heisei_06_hibiki',
    requiredStar: 1,
    awakeningTier: 1,
    displayName: 'Resonant Strike',
    description:
      'Increases Ongekibou Strike damage multiplier from 100% ATK to 115% ATK (replaces original multiplier).',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_02_SKILL_IDS.hibiki.basicAttack,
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
    awakeningId: 'awk_heisei_06_hibiki_02_healing_rhythm',
    collectibleId: 'heisei_06_hibiki',
    requiredStar: 2,
    awakeningTier: 2,
    displayName: 'Healing Rhythm',
    description:
      'Increases Purifying Resonance healing applied to all living allies (including Hibiki) from 15% to 18% of Hibiki’s Max HP. Preserves 25s cooldown, ally targeting, Healing Bonus calculations, and no-revive rule.',
    awakeningCategory: 'HEALING_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_02_SKILL_IDS.hibiki.activeSkill,
    triggerType: null,
    effectType: 'HEAL',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      includeCaster: true,
      livingTargetsOnly: true,
      noRevive: true,
      preservesCooldownSeconds: 25,
      preservesHealingBonusCalculation: true,
    }),
    effectParameters: Object.freeze({
      scalingStat: 'HP',
      scalingSource: 'CASTER_MAX_HP',
      originalScalingMultiplier: 0.15,
      scalingMultiplier: 0.18,
      healMaxHpPercent: 18,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Team Heal', original: '15% Max HP', awakened: '18% Max HP' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_06_hibiki_03_pure_resonance',
    collectibleId: 'heisei_06_hibiki',
    requiredStar: 3,
    awakeningTier: 3,
    displayName: 'Pure Resonance',
    description:
      'Increases Hibiki’s personal Healing Bonus from +20 to +25 percentage points (replaces original value). Applies only to Hibiki’s outgoing healing.',
    awakeningCategory: 'HEALING_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_02_SKILL_IDS.hibiki.passiveSkill,
    triggerType: 'WHILE_SOURCE_ALIVE',
    effectType: 'MODIFY_STAT',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      personalOnly: true,
      excludesAllyHealingAbilities: true,
    }),
    effectParameters: Object.freeze({
      modifierCategory: 'HEALING_BONUS',
      unit: 'PERCENT_POINTS',
      originalHealingBonusPoints: 20,
      healingBonusPoints: 25,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Healing Bonus', original: '+20 pts', awakened: '+25 pts' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_06_hibiki_04_sacred_rhythm',
    collectibleId: 'heisei_06_hibiki',
    requiredStar: 4,
    awakeningTier: 4,
    displayName: 'Sacred Rhythm',
    description:
      'Increases Ongeki Da: Bakuretsu Kyoda team DEF buff from +25% to +30% DEF. Preserves 10s duration, 200% ATK area damage, 70s cooldown, and ally targeting (no second DEF buff).',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_02_SKILL_IDS.hibiki.ultimateSkill,
    triggerType: null,
    effectType: 'APPLY_BUFF',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      preservesDurationSeconds: 10,
      preservesDamageMultiplier: 2.0,
      preservesCooldownSeconds: 70,
      preservesAllyTargeting: true,
      noSecondDefBuff: true,
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'DEF_UP',
      modifierCategory: 'DEF_UP',
      originalDefBonusPercent: 25,
      defBonusPercent: 30,
      durationSeconds: 10,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Team DEF Buff', original: '+25% DEF (10s)', awakened: '+30% DEF (10s)' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_06_hibiki_05_onis_blessing',
    collectibleId: 'heisei_06_hibiki',
    requiredStar: 5,
    awakeningTier: 5,
    displayName: 'Oni’s Blessing',
    description:
      'Purifying Resonance grants an additional 5% of Hibiki’s Max HP base healing to living allies below 50% HP immediately before healing resolves (18% normal / 23% low-HP before Healing Bonus). No revive, recursion, shield conversion, or cooldown reduction.',
    awakeningCategory: 'HEALING_MODIFIER',
    resolutionMode: 'TRIGGER_EFFECT_ENHANCEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_02_SKILL_IDS.hibiki.activeSkill,
    triggerType: 'ON_HP_THRESHOLD',
    effectType: 'HEAL',
    conditionParameters: Object.freeze({
      hpBelowPercent: 50,
      evaluateBeforeHealingPerRecipient: true,
      includeCaster: true,
      livingTargetsOnly: true,
      noRevive: true,
      noSeparateHealingCast: true,
      noRecursiveTrigger: true,
      noExcessShieldConversion: true,
      noCooldownReduction: true,
      appliesHealingBonusToCombinedAmount: true,
    }),
    effectParameters: Object.freeze({
      scalingStat: 'HP',
      scalingSource: 'CASTER_MAX_HP',
      baseHealMaxHpPercentAt5Stars: 18,
      additionalLowHpHealMaxHpPercent: 5,
      additionalLowHpScalingMultiplier: 0.05,
      totalLowHpBaseHealMaxHpPercent: 23,
      totalLowHpBaseScalingMultiplier: 0.23,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Heal (<50% HP Ally)', original: '18% Max HP', awakened: '23% Max HP (+5%)' }),
    ]),
    implementationStatus: 'DEFINED',
  },

  // ---------------------------------------------------------------------------
  // 07. KAMEN RIDER KABUTO (SSR · NATURE · DPS)
  // ---------------------------------------------------------------------------
  {
    awakeningId: 'awk_heisei_07_kabuto_01_perfect_strike',
    collectibleId: 'heisei_07_kabuto',
    requiredStar: 1,
    awakeningTier: 1,
    displayName: 'Perfect Strike',
    description:
      'Increases Rider Punch damage multiplier from 100% ATK to 110% ATK (replaces original multiplier).',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_02_SKILL_IDS.kabuto.basicAttack,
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
    awakeningId: 'awk_heisei_07_kabuto_02_hyper_acceleration',
    collectibleId: 'heisei_07_kabuto',
    requiredStar: 2,
    awakeningTier: 2,
    displayName: 'Hyper Acceleration',
    description:
      'Increases Clock Up SPD buff duration from 8s to 10s. Preserves +40% SPD bonus, 220% ATK damage multiplier, 25s cooldown, and buff lifecycle (no second speed buff).',
    awakeningCategory: 'STATUS_MODIFIER',
    resolutionMode: 'STATUS_DURATION_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_02_SKILL_IDS.kabuto.activeSkill,
    triggerType: null,
    effectType: 'APPLY_BUFF',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      preservesSpdBonusPercent: 40,
      preservesDamageMultiplier: 2.2,
      preservesCooldownSeconds: 25,
      noSecondSpeedBuff: true,
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'SPD_UP',
      modifierCategory: 'SPD_UP',
      spdBonusPercent: 40,
      originalDurationSeconds: 8,
      durationSeconds: 10,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Clock Up Duration', original: '8s (+40% SPD)', awakened: '10s (+40% SPD)' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_07_kabuto_03_heavenly_supremacy',
    collectibleId: 'heisei_07_kabuto',
    requiredStar: 3,
    awakeningTier: 3,
    displayName: 'Heavenly Supremacy',
    description:
      'Increases Walking the Path of Heaven conditional Direct Damage bonus against strictly slower enemies (effective SPD > target effective SPD) from 20% to 25%. Equal SPD excluded; excludes DoT.',
    awakeningCategory: 'CONDITIONAL_EFFECT',
    resolutionMode: 'CONDITIONAL_DIRECT_DAMAGE_MODIFIER',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_02_SKILL_IDS.kabuto.passiveSkill,
    triggerType: 'ON_CONDITIONAL_DAMAGE_EVAL',
    effectType: 'CONDITIONAL_EFFECT',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      requiresStrictlyHigherEffectiveSpd: true,
      equalSpdExcluded: true,
      directDamageOnly: true,
      excludesDamageOverTime: true,
    }),
    effectParameters: Object.freeze({
      modifierCategory: 'DAMAGE_DEALT',
      originalConditionalDamageBonusPercent: 20,
      conditionalDamageBonusPercent: 25,
      damageBonusFraction: 0.25,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Direct DMG vs Slower', original: '+20%', awakened: '+25%' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_07_kabuto_04_beyond_time',
    collectibleId: 'heisei_07_kabuto',
    requiredStar: 4,
    awakeningTier: 4,
    displayName: 'Beyond Time',
    description:
      'Increases Rider Kick self Action Advance from 30% to 35% of the resolved full Action Interval. Preserves 480% ATK multiplier and 65s cooldown; not a SPD bonus, no extra turn, no interrupt.',
    awakeningCategory: 'ACTION_TIMING_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_02_SKILL_IDS.kabuto.ultimateSkill,
    triggerType: null,
    effectType: 'ACTION_ADVANCE',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      basedOnFullActionInterval: true,
      preservesDamageMultiplier: 4.8,
      preservesCooldownSeconds: 65,
      notSpdIncrease: true,
      noExtraAction: true,
      noInterrupt: true,
      clampRemainingTimeAtZero: true,
    }),
    effectParameters: Object.freeze({
      originalActionAdvanceFraction: 0.3,
      actionAdvanceFraction: 0.35,
      originalActionAdvancePercent: 30,
      actionAdvancePercent: 35,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Action Advance', original: '30% Interval', awakened: '35% Interval' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_07_kabuto_05_the_man_who_rules_everything',
    collectibleId: 'heisei_07_kabuto',
    requiredStar: 5,
    awakeningTier: 5,
    displayName: 'The Man Who Rules Everything',
    description:
      'While the existing Clock Up buff is active, increases Kabuto’s Direct Damage Dealt by 10%. Excludes DoT; non-stacking, no extra attacks/SPD/Action Advance, expires with Clock Up (no independent timer), and non-retroactive on the initial Clock Up cast.',
    awakeningCategory: 'CONDITIONAL_EFFECT',
    resolutionMode: 'CONDITIONAL_DIRECT_DAMAGE_MODIFIER',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_02_SKILL_IDS.kabuto.activeSkill,
    triggerType: 'ON_DAMAGE_DEALT',
    effectType: 'CONDITIONAL_EFFECT',
    conditionParameters: Object.freeze({
      requiresActiveStatusId: 'SPD_UP',
      linkedStatusLifecycle: 'Clock Up',
      noIndependentTimer: true,
      directDamageOnly: true,
      excludesDamageOverTime: true,
      noExtraAttack: true,
      noAdditionalSpd: true,
      noAdditionalActionAdvance: true,
      nonStacking: true,
      nonRetroactive: true,
    }),
    effectParameters: Object.freeze({
      modifierCategory: 'DAMAGE_DEALT',
      directDamageBonusPercent: 10,
      directDamageBonusFraction: 0.1,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Direct DMG (Clock Up)', original: '0%', awakened: '+10%' }),
    ]),
    implementationStatus: 'DEFINED',
  },

  // ---------------------------------------------------------------------------
  // 08. KAMEN RIDER DEN-O (SSR · FORCE · SUPPORT)
  // ---------------------------------------------------------------------------
  {
    awakeningId: 'awk_heisei_08_den_o_01_climax_slash',
    collectibleId: 'heisei_08_den_o',
    requiredStar: 1,
    awakeningTier: 1,
    displayName: 'Climax Slash',
    description:
      'Increases DenGasher Slash damage multiplier from 100% ATK to 110% ATK (replaces original multiplier).',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_02_SKILL_IDS.denO.basicAttack,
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
    awakeningId: 'awk_heisei_08_den_o_02_imagin_power',
    collectibleId: 'heisei_08_den_o',
    requiredStar: 2,
    awakeningTier: 2,
    displayName: 'Imagin Power',
    description:
      'Increases Ore, Sanjou! team ATK buff for all living allies (including Den-O) from +25% to +30% ATK (replaces original value). Preserves targeting and 25s cooldown.',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_02_SKILL_IDS.denO.activeSkill,
    triggerType: null,
    effectType: 'APPLY_BUFF',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      includeCaster: true,
      livingTargetsOnly: true,
      preservesCooldownSeconds: 25,
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'ATK_UP',
      modifierCategory: 'ATK_UP',
      originalAtkBonusPercent: 25,
      atkBonusPercent: 30,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Team ATK Buff', original: '+25% ATK', awakened: '+30% ATK' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_08_den_o_03_unstoppable_climax',
    collectibleId: 'heisei_08_den_o',
    requiredStar: 3,
    awakeningTier: 3,
    displayName: 'Unstoppable Climax',
    description:
      'Increases Ore, Sanjou! team ATK buff duration from 10s to 12s. Preserves 25s cooldown and does not create a second ATK buff.',
    awakeningCategory: 'STATUS_MODIFIER',
    resolutionMode: 'STATUS_DURATION_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_02_SKILL_IDS.denO.activeSkill,
    triggerType: null,
    effectType: 'APPLY_BUFF',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      preservesCooldownSeconds: 25,
      noSecondAtkBuff: true,
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'ATK_UP',
      modifierCategory: 'ATK_UP',
      originalDurationSeconds: 10,
      durationSeconds: 12,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'ATK Buff Duration', original: '10s', awakened: '12s' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_08_den_o_04_extreme_spirit',
    collectibleId: 'heisei_08_den_o',
    requiredStar: 4,
    awakeningTier: 4,
    displayName: 'Extreme Spirit',
    description:
      'Increases Extreme Slash team CRIT Rate bonus from +20 to +25 percentage points. Preserves 400% ATK damage, 10s duration, 70s cooldown, ally targeting, and CRIT Rate cap.',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_02_SKILL_IDS.denO.ultimateSkill,
    triggerType: null,
    effectType: 'APPLY_BUFF',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      preservesDamageMultiplier: 4.0,
      preservesDurationSeconds: 10,
      preservesCooldownSeconds: 70,
      preservesAllyTargeting: true,
      respectsCritRateCap: true,
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'CRIT_RATE_UP',
      modifierCategory: 'CRIT_RATE_UP',
      unit: 'PERCENT_POINTS',
      originalBonusCritRatePoints: 20,
      bonusCritRatePoints: 25,
      durationSeconds: 10,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Team CRIT Rate', original: '+20 pts (10s)', awakened: '+25 pts (10s)' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_08_den_o_05_climax_together',
    collectibleId: 'heisei_08_den_o',
    requiredStar: 5,
    awakeningTier: 5,
    displayName: 'Climax Together',
    description:
      'Replaces Climax Spirit team Damage Dealt aura from 10% to 15% for living allies (including Den-O) while Den-O is alive. Removed when defeated and restored on valid future revive; no separate aura.',
    awakeningCategory: 'PASSIVE_MODIFIER',
    resolutionMode: 'AURA_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_02_SKILL_IDS.denO.passiveSkill,
    triggerType: 'WHILE_SOURCE_ALIVE',
    effectType: 'TEAM_AURA',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      requiresSourceAlive: true,
      includeCaster: true,
      livingTargetsOnly: true,
      auraSourceBound: true,
      removeOnSourceDefeat: true,
      restoreOnValidRevive: true,
      noSeparateAura: true,
    }),
    effectParameters: Object.freeze({
      modifierCategory: 'DAMAGE_DEALT',
      originalDamageDealtBonusPercent: 10,
      damageDealtBonusPercent: 15,
      damageBonusFraction: 0.15,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Team DMG Dealt Aura', original: '+10%', awakened: '+15%' }),
    ]),
    implementationStatus: 'DEFINED',
  },

  // ---------------------------------------------------------------------------
  // 09. KAMEN RIDER KIVA (SR · MYSTIC · DPS)
  // ---------------------------------------------------------------------------
  {
    awakeningId: 'awk_heisei_09_kiva_01_fangire_strength',
    collectibleId: 'heisei_09_kiva',
    requiredStar: 1,
    awakeningTier: 1,
    displayName: 'Fangire Strength',
    description:
      'Increases Fangire Strike damage multiplier from 100% ATK to 115% ATK (replaces original multiplier).',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_02_SKILL_IDS.kiva.basicAttack,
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
    awakeningId: 'awk_heisei_09_kiva_02_crimson_blood',
    collectibleId: 'heisei_09_kiva',
    requiredStar: 2,
    awakeningTier: 2,
    displayName: 'Crimson Blood',
    description:
      'Increases Fangire Blood base chance to apply 1 Bleeding stack after a successful Basic Attack from 50% to 65%. Preserves EHR/RES and stack generation rules.',
    awakeningCategory: 'STATUS_MODIFIER',
    resolutionMode: 'STATUS_CHANCE_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_02_SKILL_IDS.kiva.passiveSkill,
    triggerType: 'AFTER_BASIC_ATTACK',
    effectType: 'APPLY_DEBUFF',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      subjectToEffectHitAndResistance: true,
      preservesStackCountApplied: 1,
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'BLEED',
      originalActivationProbability: 50,
      activationProbability: 65,
      stackCountApplied: 1,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Bleed Base Chance', original: '50%', awakened: '65%' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_09_kiva_03_vampires_curse',
    collectibleId: 'heisei_09_kiva',
    requiredStar: 3,
    awakeningTier: 3,
    displayName: 'Vampire’s Curse',
    description:
      'Increases Bleeding duration applied by Kiva’s Vampire Assault and Fangire Blood from 10s to 12s. Preserves 5 max stacks, 2s tick interval, damage/stack, ATK snapshot, tick cadence, and global Bleeding rules.',
    awakeningCategory: 'STATUS_MODIFIER',
    resolutionMode: 'STATUS_DURATION_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_02_SKILL_IDS.kiva.activeSkill,
    additionalTargetSkillIds: Object.freeze([BATCH_02_SKILL_IDS.kiva.passiveSkill]),
    triggerType: 'ON_STATUS_EFFECT_APPLIED',
    effectType: 'APPLY_DEBUFF',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      skillLocalOverrideOnly: true,
      preservesGlobalBleedRules: true,
      preservesMaxStacks: 5,
      preservesTickIntervalSeconds: 2,
      preservesSourceAtkSnapshot: true,
      preservesTickCadenceOnRefresh: true,
      noKivaSpecificBleedStatus: true,
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'BLEED',
      originalDurationSeconds: 10,
      durationSeconds: 12,
      stackLimit: 5,
      tickIntervalSeconds: 2,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Kiva Bleed Duration', original: '10s', awakened: '12s' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_09_kiva_04_moonlight_execution',
    collectibleId: 'heisei_09_kiva',
    requiredStar: 4,
    awakeningTier: 4,
    displayName: 'Moonlight Execution',
    description:
      'Increases Darkness Moon Break conditional bonus per Bleeding stack on the target from +8% to +10% (420% base; max 630% ATK at 5 stacks). Does not consume stacks or raise max stack count.',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'CONDITIONAL_DIRECT_DAMAGE_MODIFIER',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_02_SKILL_IDS.kiva.ultimateSkill,
    triggerType: 'ON_CONDITIONAL_DAMAGE_EVAL',
    effectType: 'DAMAGE',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      requiredTargetStatusId: 'BLEED',
      preservesBaseMultiplier: 4.2,
      preservesMaxStacks: 5,
      doesNotConsumeTargetStatus: true,
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'BLEED',
      baseScalingMultiplier: 4.2,
      originalPerStackBonusFactor: 0.08,
      perStackBonusFactor: 0.1,
      perStackBonusPercent: 10,
      maxConditionalStacks: 5,
      maxStackScalingMultiplierAt5: 6.3,
      maxStackPercentAt5: 630,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Bonus / Bleed Stack', original: '+8%', awakened: '+10%' }),
      Object.freeze({ label: 'At 5 Stacks', original: '588% ATK', awakened: '630% ATK' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_09_kiva_05_king_of_fangire',
    collectibleId: 'heisei_09_kiva',
    requiredStar: 5,
    awakeningTier: 5,
    displayName: 'King of Fangire',
    description:
      'When Darkness Moon Break strikes a target with the maximum 5 Bleeding stacks, grants an additional 15% conditional Direct Damage bonus (724.5% ATK equivalent coefficient before other modifiers). Does not consume stacks or add attacks/DoT/statuses.',
    awakeningCategory: 'CONDITIONAL_EFFECT',
    resolutionMode: 'CONDITIONAL_DIRECT_DAMAGE_MODIFIER',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_02_SKILL_IDS.kiva.ultimateSkill,
    triggerType: 'ON_CONDITIONAL_DAMAGE_EVAL',
    effectType: 'CONDITIONAL_EFFECT',
    conditionParameters: Object.freeze({
      requiredTargetStatusId: 'BLEED',
      requiresMaxStacks: true,
      requiredStackCount: 5,
      targetSkillOnly: true,
      directDamageOnly: true,
      doesNotConsumeTargetStatus: true,
      noBleedTickIncrease: true,
      noExtraAttack: true,
      noAdditionalStatusEffects: true,
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'BLEED',
      directDamageBonusPercent: 15,
      directDamageMultiplier: 1.15,
      equivalentCoefficientAt5Stacks: 7.245,
      equivalentPercentAt5Stacks: 724.5,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Max-Stack Ult Bonus', original: '×1.00', awakened: '×1.15 (724.5%)' }),
    ]),
    implementationStatus: 'DEFINED',
  },

  // ---------------------------------------------------------------------------
  // 10. KAMEN RIDER DECADE (UR · COSMIC · DPS)
  // ---------------------------------------------------------------------------
  {
    awakeningId: 'awk_heisei_10_decade_01_dimensional_blade',
    collectibleId: 'heisei_10_decade',
    requiredStar: 1,
    awakeningTier: 1,
    displayName: 'Dimensional Blade',
    description:
      'Increases Ride Booker Slash damage multiplier from 100% ATK to 110% ATK. Preserves COSMIC attack attribute.',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_02_SKILL_IDS.decade.basicAttack,
    triggerType: null,
    effectType: 'DAMAGE',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      preservesAttackAttribute: 'COSMIC',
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
    awakeningId: 'awk_heisei_10_decade_02_advanced_attack_ride',
    collectibleId: 'heisei_10_decade',
    requiredStar: 2,
    awakeningTier: 2,
    displayName: 'Advanced Attack Ride',
    description:
      'Increases Attack Ride: Dimension Slash damage multiplier from 280% ATK to 300% ATK. Preserves adaptive attack attribute behavior (FORCE→TECH, TECH→NATURE, NATURE→FORCE, COSMIC→MYSTIC, MYSTIC→COSMIC), permanent COSMIC attribute, and 22s cooldown.',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_02_SKILL_IDS.decade.activeSkill,
    triggerType: null,
    effectType: 'DAMAGE',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      preservesAdaptiveAttributeResolution: true,
      preservesPermanentAttribute: 'COSMIC',
      noDoubleAttributeAdvantage: true,
      preservesCooldownSeconds: 22,
    }),
    effectParameters: Object.freeze({
      scalingStat: 'ATK',
      originalScalingMultiplier: 2.8,
      scalingMultiplier: 3.0,
      multiplierPercent: 300,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Damage', original: '280% ATK', awakened: '300% ATK' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_10_decade_03_rider_card_mastery',
    collectibleId: 'heisei_10_decade',
    requiredStar: 3,
    awakeningTier: 3,
    displayName: 'Rider Card Mastery',
    description:
      'Increases maximum temporary combat Rider Card stacks from 3 to 4. Preserves 1 stack per successful Active Skill cast; strictly separate from inventory Rider Cards and Universal Rider Cards.',
    awakeningCategory: 'STACK_MODIFIER',
    resolutionMode: 'STACK_LIMIT_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_02_SKILL_IDS.decade.passiveSkill,
    triggerType: 'AFTER_SKILL_USE',
    effectType: 'CONDITIONAL_EFFECT',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      maxStacksPerAbilityExecution: 1,
      excludesMultiHitBonusStacks: true,
      temporaryCombatResourceOnly: true,
      isolatedFromPersistentInventory: true,
    }),
    effectParameters: Object.freeze({
      resourceId: 'DECADE_RIDER_CARD',
      stackMechanicName: 'Rider Card',
      originalStackLimit: 3,
      stackLimit: 4,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Max Combat Cards', original: '3 stacks', awakened: '4 stacks' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_10_decade_04_dimensional_breaker',
    collectibleId: 'heisei_10_decade',
    requiredStar: 4,
    awakeningTier: 4,
    displayName: 'Dimensional Breaker',
    description:
      'Increases Final Attack Ride: Decade DEF penetration from 30% to 35%. Preserves 550% ATK base multiplier, +10% per Rider Card stack (770% ATK at 4 stacks), 75s cooldown, and stack consumption.',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_02_SKILL_IDS.decade.ultimateSkill,
    triggerType: null,
    effectType: 'DAMAGE',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      preservesBaseMultiplier: 5.5,
      preservesPerStackBonusFactor: 0.1,
      preservesCooldownSeconds: 75,
      preservesStackConsumption: true,
    }),
    effectParameters: Object.freeze({
      resourceId: 'DECADE_RIDER_CARD',
      stackMechanicName: 'Rider Card',
      originalDefIgnorePercent: 30,
      defIgnorePercent: 35,
      baseScalingMultiplier: 5.5,
      perStackBonusFactor: 0.1,
      maxConditionalStacks: 4,
      maxStackScalingMultiplierAt4: 7.7,
      maxStackPercentAt4: 770,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'DEF Penetration', original: '30%', awakened: '35%' }),
      Object.freeze({ label: 'At 4 Card Stacks', original: '715% (3 max)', awakened: '770% ATK' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_10_decade_05_destroyer_of_worlds',
    collectibleId: 'heisei_10_decade',
    requiredStar: 5,
    awakeningTier: 5,
    displayName: 'Destroyer of Worlds',
    description:
      'When Final Attack Ride: Decade executes at maximum Rider Card stacks (pre-consumption count), grants an additional 15% conditional Direct Damage bonus (885.5% ATK equivalent coefficient at 4 stacks before other modifiers). Preserves stack consumption; no extra attacks, skill copy, forms, extra turn, or full DEF bypass.',
    awakeningCategory: 'CONDITIONAL_EFFECT',
    resolutionMode: 'CONDITIONAL_DIRECT_DAMAGE_MODIFIER',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_02_SKILL_IDS.decade.ultimateSkill,
    triggerType: 'ON_CONDITIONAL_DAMAGE_EVAL',
    effectType: 'CONDITIONAL_EFFECT',
    conditionParameters: Object.freeze({
      resourceId: 'DECADE_RIDER_CARD',
      stackMechanicName: 'Rider Card',
      requiresMaxStacks: true,
      usesPreConsumptionStackCount: true,
      targetSkillOnly: true,
      directDamageOnly: true,
      preservesStackConsumption: true,
      noExtraStacks: true,
      noExtraAttack: true,
      noSkillCopy: true,
      noAdditionalTransformations: true,
      noExtraTurn: true,
      noFullDefBypass: true,
    }),
    effectParameters: Object.freeze({
      resourceId: 'DECADE_RIDER_CARD',
      directDamageBonusPercent: 15,
      directDamageMultiplier: 1.15,
      equivalentCoefficientAt4Stacks: 8.855,
      equivalentPercentAt4Stacks: 885.5,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Max-Stack Ult Bonus', original: '×1.00', awakened: '×1.15 (885.5%)' }),
    ]),
    implementationStatus: 'DEFINED',
  },
]);

// =============================================================================
// BATCH 03 — 5 RIDERS × 5 AWAKENING ABILITIES = 25 DECLARATIVE DEFINITIONS
// =============================================================================

export const AWAKENING_BATCH_03: readonly AwakeningAbilityDefinition[] = Object.freeze([
  // ---------------------------------------------------------------------------
  // 11. KAMEN RIDER W (SSR · NATURE · SUPPORT)
  // ---------------------------------------------------------------------------
  {
    awakeningId: 'awk_heisei_11_w_01_cyclone_force',
    collectibleId: 'heisei_11_w',
    requiredStar: 1,
    awakeningTier: 1,
    displayName: 'Cyclone Force',
    description:
      'Increases Cyclone Punch damage multiplier from 100% ATK to 110% ATK (replaces original multiplier).',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_03_SKILL_IDS.w.basicAttack,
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
    awakeningId: 'awk_heisei_11_w_02_accelerated_wind',
    collectibleId: 'heisei_11_w',
    requiredStar: 2,
    awakeningTier: 2,
    displayName: 'Accelerated Wind',
    description:
      'Increases Cyclone Acceleration team SPD buff duration from 8s to 10s. Preserves +25% SPD bonus, 25s cooldown, living-ally targeting, refresh rules, and buff lifecycle (no Action Advance, no extra turns).',
    awakeningCategory: 'STATUS_MODIFIER',
    resolutionMode: 'STATUS_DURATION_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_03_SKILL_IDS.w.activeSkill,
    triggerType: null,
    effectType: 'APPLY_BUFF',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      preservesSpdBonusPercent: 25,
      preservesCooldownSeconds: 25,
      livingTargetsOnly: true,
      preservesBuffRefreshBehavior: true,
      noActionAdvance: true,
      noAdditionalTurns: true,
      noSecondSpeedBuff: true,
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'SPD_UP',
      modifierCategory: 'SPD_UP',
      spdBonusPercent: 25,
      originalDurationSeconds: 8,
      durationSeconds: 10,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'SPD Buff Duration', original: '8s (+25% SPD)', awakened: '10s (+25% SPD)' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_11_w_03_perfect_investigation',
    collectibleId: 'heisei_11_w',
    requiredStar: 3,
    awakeningTier: 3,
    displayName: 'Perfect Investigation',
    description:
      'Replaces the Gaia Library team Effect Hit Rate aura from +20 to +25 percentage points for all living allies (including W) while W is alive. Removed on defeat and restored on valid future revive; no separate aura; respects existing Effect Resistance rules.',
    awakeningCategory: 'PASSIVE_MODIFIER',
    resolutionMode: 'AURA_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_03_SKILL_IDS.w.passiveSkill,
    triggerType: 'WHILE_SOURCE_ALIVE',
    effectType: 'TEAM_AURA',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      requiresSourceAlive: true,
      includeCaster: true,
      livingTargetsOnly: true,
      auraSourceBound: true,
      removeOnSourceDefeat: true,
      restoreOnValidRevive: true,
      noSeparateAura: true,
      doesNotBypassEffectResistance: true,
    }),
    effectParameters: Object.freeze({
      modifierCategory: 'EFFECT_HIT_RATE',
      unit: 'PERCENT_POINTS',
      originalEffectHitRateBonusPoints: 20,
      effectHitRateBonusPoints: 25,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Team EHR Aura', original: '+20 pts', awakened: '+25 pts' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_11_w_04_joker_breaker',
    collectibleId: 'heisei_11_w',
    requiredStar: 4,
    awakeningTier: 4,
    displayName: 'Joker Breaker',
    description:
      'Increases Joker Extreme enemy DEF reduction from 30% to 35%. Preserves 420% ATK damage, 100% base application chance, 10s duration, 65s cooldown, status resistance rules, and target selection (no separate DEF reduction status).',
    awakeningCategory: 'STATUS_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_03_SKILL_IDS.w.ultimateSkill,
    triggerType: null,
    effectType: 'APPLY_DEBUFF',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      preservesDamageMultiplier: 4.2,
      preservesActivationProbability: 100,
      preservesDurationSeconds: 10,
      preservesCooldownSeconds: 65,
      subjectToStatusResistance: true,
      preservesTargetSelection: true,
      noSeparateDefReductionStatus: true,
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'DEF_DOWN',
      modifierCategory: 'DEF_DOWN',
      originalDefReductionPercent: 30,
      defReductionPercent: 35,
      durationSeconds: 10,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Enemy DEF Reduction', original: '30% (10s)', awakened: '35% (10s)' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_11_w_05_two_as_one',
    collectibleId: 'heisei_11_w',
    requiredStar: 5,
    awakeningTier: 5,
    displayName: 'Two as One',
    description:
      'Cyclone Acceleration additionally grants affected living allies +10% ATK for the buff’s duration. Shares the existing buff lifecycle (expires and refreshes with it); non-stacking, no independent timer, no Action Advance, extra attacks, or permanent ATK change.',
    awakeningCategory: 'STAT_MODIFIER',
    resolutionMode: 'CONDITIONAL_STAT_MODIFIER',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_03_SKILL_IDS.w.activeSkill,
    triggerType: null,
    effectType: 'APPLY_BUFF',
    conditionParameters: Object.freeze({
      associatedBuffStatusId: 'SPD_UP',
      associatedBuffSkill: 'Cyclone Acceleration',
      appliesToBuffRecipients: true,
      expiresWithAssociatedBuff: true,
      refreshesWithBuffRules: true,
      nonStacking: true,
      noIndependentTimer: true,
      noActionAdvance: true,
      noAdditionalAttacks: true,
      doesNotModifyBaseAtk: true,
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'ATK_UP',
      modifierCategory: 'ATK_UP',
      atkBonusPercent: 10,
      atkBonusFraction: 0.1,
      buffDurationSecondsAt5Stars: 10,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Cyclone Acceleration', original: '+25% SPD (10s)', awakened: '+25% SPD / +10% ATK (10s)' }),
    ]),
    implementationStatus: 'DEFINED',
  },

  // ---------------------------------------------------------------------------
  // 12. KAMEN RIDER OOO (SSR · NATURE · DPS)
  // ---------------------------------------------------------------------------
  {
    awakeningId: 'awk_heisei_12_ooo_01_tora_instinct',
    collectibleId: 'heisei_12_ooo',
    requiredStar: 1,
    awakeningTier: 1,
    displayName: 'Tora Instinct',
    description:
      'Increases Tora Claw damage multiplier from 100% ATK to 110% ATK (replaces original multiplier).',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_03_SKILL_IDS.ooo.basicAttack,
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
    awakeningId: 'awk_heisei_12_ooo_02_medal_assault',
    collectibleId: 'heisei_12_ooo',
    requiredStar: 2,
    awakeningTier: 2,
    displayName: 'Medal Assault',
    description:
      'Increases Medajalibur Assault per-hit damage from 90% ATK to 100% ATK (3 hits; 300% ATK isolated total). Preserves three-hit structure, same-target behavior, 22s cooldown, per-hit CRIT/Block calculations, defeated-target handling, and Core Medal generation (max 1 stack per cast).',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_03_SKILL_IDS.ooo.activeSkill,
    triggerType: null,
    effectType: 'DAMAGE',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      preservesHitCount: 3,
      preservesSameTargetBehavior: true,
      preservesCooldownSeconds: 22,
      preservesPerHitCritAndBlock: true,
      preservesDefeatedTargetHandling: true,
      noAdditionalCoreMedalStacks: true,
    }),
    effectParameters: Object.freeze({
      scalingStat: 'ATK',
      hitCount: 3,
      originalPerHitScalingMultiplier: 0.9,
      perHitScalingMultiplier: 1.0,
      perHitMultiplierPercent: 100,
      totalIsolatedCoefficient: 3.0,
      totalIsolatedPercent: 300,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Per-Hit Damage', original: '3 × 90% ATK', awakened: '3 × 100% ATK (300%)' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_12_ooo_03_core_evolution',
    collectibleId: 'heisei_12_ooo',
    requiredStar: 3,
    awakeningTier: 3,
    displayName: 'Core Evolution',
    description:
      'Increases maximum temporary Core Medal stacks from 3 to 4. Preserves 1 stack per successful eligible Basic or Active Skill cast (multi-hit grants at most 1 stack; no stacks from Damage over Time; strictly separate from persistent inventory).',
    awakeningCategory: 'STACK_MODIFIER',
    resolutionMode: 'STACK_LIMIT_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_03_SKILL_IDS.ooo.passiveSkill,
    triggerType: 'AFTER_SKILL_USE',
    effectType: 'CONDITIONAL_EFFECT',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      eligibleCasts: 'BASIC_OR_ACTIVE_SKILL',
      maxStacksPerAbilityExecution: 1,
      excludesMultiHitBonusStacks: true,
      excludesDamageOverTime: true,
      temporaryCombatResourceOnly: true,
      isolatedFromPersistentInventory: true,
    }),
    effectParameters: Object.freeze({
      resourceId: 'OOO_CORE_MEDAL',
      stackMechanicName: 'Core Medal',
      originalStackLimit: 3,
      stackLimit: 4,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Max Core Medal Stacks', original: '3 stacks', awakened: '4 stacks' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_12_ooo_04_medal_resonance',
    collectibleId: 'heisei_12_ooo',
    requiredStar: 4,
    awakeningTier: 4,
    displayName: 'Medal Resonance',
    description:
      'Increases TaToBa Scanning Charge temporary CRIT DMG bonus per Core Medal stack from +15 to +20 percentage points (+80 pts at 4 stacks; isolated resolved CRIT DMG 240% from a 160% base). Preserves 450% ATK multiplier, 65s cooldown, and successful-Ultimate stack consumption; the bonus applies only to this Ultimate and never permanently modifies CRIT DMG.',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_03_SKILL_IDS.ooo.ultimateSkill,
    triggerType: null,
    effectType: 'DAMAGE',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      temporaryCritDmgOnlyForThisUltimate: true,
      preservesBaseMultiplier: 4.5,
      preservesCooldownSeconds: 65,
      preservesUltimateStackConsumption: true,
      doesNotPermanentlyModifyCritDmg: true,
    }),
    effectParameters: Object.freeze({
      resourceId: 'OOO_CORE_MEDAL',
      stackMechanicName: 'Core Medal',
      unit: 'PERCENT_POINTS',
      baseScalingMultiplier: 4.5,
      originalCritDmgPointsPerStack: 15,
      critDmgPointsPerStack: 20,
      maxConditionalStacks: 4,
      maxStackCritDmgPointsAt4: 80,
      isolatedResolvedCritDmgPercentAt4: 240,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'CRIT DMG / Medal Stack', original: '+15 pts', awakened: '+20 pts' }),
      Object.freeze({ label: 'At 4 Stacks', original: '+45 pts (205%)', awakened: '+80 pts (240%)' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_12_ooo_05_complete_combo',
    collectibleId: 'heisei_12_ooo',
    requiredStar: 5,
    awakeningTier: 5,
    displayName: 'Complete Combo',
    description:
      'When TaToBa Scanning Charge executes at maximum Core Medal stacks (evaluated pre-consumption), grants that Ultimate an additional +25 percentage points of temporary CRIT Rate (isolated resolved CRIT Rate 40% from a 15% base at 4 stacks; isolated critical coefficient 1080% ATK). Does not guarantee a critical, respects the CRIT Rate cap, never grants permanent CRIT Rate, and does not affect consumption, hits, or stack generation.',
    awakeningCategory: 'CONDITIONAL_EFFECT',
    resolutionMode: 'CONDITIONAL_STAT_MODIFIER',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_03_SKILL_IDS.ooo.ultimateSkill,
    triggerType: 'ON_CONDITIONAL_DAMAGE_EVAL',
    effectType: 'CONDITIONAL_EFFECT',
    conditionParameters: Object.freeze({
      resourceId: 'OOO_CORE_MEDAL',
      stackMechanicName: 'Core Medal',
      requiresMaxStacks: true,
      usesPreConsumptionStackCount: true,
      targetSkillOnly: true,
      respectsCritRateCap: true,
      doesNotGuaranteeCritical: true,
      preservesStackConsumption: true,
      noExtraStacks: true,
      noExtraHits: true,
      doesNotGrantPermanentCritRate: true,
      preservesNonCriticalDamage: true,
    }),
    effectParameters: Object.freeze({
      unit: 'PERCENT_POINTS',
      bonusCritRatePoints: 25,
      isolatedResolvedCritRatePercentAt4Stacks: 40,
      isolatedCriticalCoefficientAt4Stacks: 10.8,
      isolatedCriticalPercentAt4Stacks: 1080,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Max-Stack Ult CRIT Rate', original: '+0 pts', awakened: '+25 pts' }),
    ]),
    implementationStatus: 'DEFINED',
  },

  // ---------------------------------------------------------------------------
  // 13. KAMEN RIDER FOURZE (SR · TECH · TANK)
  // ---------------------------------------------------------------------------
  {
    awakeningId: 'awk_heisei_13_fourze_01_rocket_power',
    collectibleId: 'heisei_13_fourze',
    requiredStar: 1,
    awakeningTier: 1,
    displayName: 'Rocket Power',
    description:
      'Increases Rocket Punch damage multiplier from 100% ATK to 115% ATK (replaces original multiplier).',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_03_SKILL_IDS.fourze.basicAttack,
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
    awakeningId: 'awk_heisei_13_fourze_02_reinforced_shield',
    collectibleId: 'heisei_13_fourze',
    requiredStar: 2,
    awakeningTier: 2,
    displayName: 'Reinforced Shield',
    description:
      'Increases Shield Module team shield strength from 15% to 18% of Fourze’s resolved Max HP for each living ally (including Fourze). Preserves 25s cooldown and shared shield resolution rules; never uses the recipient’s Max HP.',
    awakeningCategory: 'SHIELD_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_03_SKILL_IDS.fourze.activeSkill,
    triggerType: null,
    effectType: 'SHIELD',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      includeCaster: true,
      livingTargetsOnly: true,
      preservesCooldownSeconds: 25,
      preservesSharedShieldResolution: true,
      scalingSource: 'CASTER_MAX_HP',
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'SHIELD',
      scalingStat: 'HP',
      scalingSource: 'CASTER_MAX_HP',
      originalScalingMultiplier: 0.15,
      scalingMultiplier: 0.18,
      shieldMaxHpPercent: 18,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Team Shield', original: '15% Max HP', awakened: '18% Max HP' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_13_fourze_03_cosmic_protection',
    collectibleId: 'heisei_13_fourze',
    requiredStar: 3,
    awakeningTier: 3,
    displayName: 'Cosmic Protection',
    description:
      'Increases Shield Module shield duration from 8s to 10s. No second shield, no automatic shield regeneration, and no additional application events; preserves existing shield replacement, absorption, and expiration rules.',
    awakeningCategory: 'SHIELD_MODIFIER',
    resolutionMode: 'STATUS_DURATION_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_03_SKILL_IDS.fourze.activeSkill,
    triggerType: null,
    effectType: 'SHIELD',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      noSecondShield: true,
      noAutomaticRegeneration: true,
      noAdditionalApplicationEvents: true,
      preservesShieldReplacementAndAbsorption: true,
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'SHIELD',
      originalDurationSeconds: 8,
      durationSeconds: 10,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Shield Duration', original: '8s', awakened: '10s' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_13_fourze_04_limit_break_impact',
    collectibleId: 'heisei_13_fourze',
    requiredStar: 4,
    awakeningTier: 4,
    displayName: 'Limit Break Impact',
    description:
      'Increases Rocket Drill Limit Break DEF-scaling damage from 350% to 400% effective DEF (using Fourze’s resolved effective DEF at damage calculation). Preserves targeting, all-enemy Taunt (100% base chance, 5s duration), 70s cooldown, and the global Taunt targeting system.',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_03_SKILL_IDS.fourze.ultimateSkill,
    triggerType: null,
    effectType: 'DAMAGE',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      usesResolvedEffectiveDef: true,
      preservesTargeting: true,
      preservesTauntActivationProbability: 100,
      preservesTauntDurationSeconds: 5,
      preservesCooldownSeconds: 70,
      doesNotModifyGlobalTauntTargeting: true,
    }),
    effectParameters: Object.freeze({
      scalingStat: 'DEF',
      originalScalingMultiplier: 3.5,
      scalingMultiplier: 4.0,
      multiplierPercent: 400,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Damage', original: '350% DEF', awakened: '400% DEF' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_13_fourze_05_bonds_of_friendship',
    collectibleId: 'heisei_13_fourze',
    requiredStar: 5,
    awakeningTier: 5,
    displayName: 'Bonds of Friendship',
    description:
      'Replaces the Power of Friendship team DEF aura from +15% to +20% DEF for all living allies (including Fourze) while Fourze is alive. Removed on defeat and restored on valid future revive; no separate aura, shields, damage reflection, or automatic recovery.',
    awakeningCategory: 'PASSIVE_MODIFIER',
    resolutionMode: 'AURA_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_03_SKILL_IDS.fourze.passiveSkill,
    triggerType: 'WHILE_SOURCE_ALIVE',
    effectType: 'TEAM_AURA',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      requiresSourceAlive: true,
      includeCaster: true,
      livingTargetsOnly: true,
      auraSourceBound: true,
      removeOnSourceDefeat: true,
      restoreOnValidRevive: true,
      noSeparateAura: true,
      noAdditionalShieldsOrReflection: true,
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'DEF_UP',
      modifierCategory: 'DEF_UP',
      originalDefBonusPercent: 15,
      defBonusPercent: 20,
      defBonusFraction: 0.2,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Team DEF Aura', original: '+15% DEF', awakened: '+20% DEF' }),
    ]),
    implementationStatus: 'DEFINED',
  },

  // ---------------------------------------------------------------------------
  // 14. KAMEN RIDER WIZARD (SSR · FORCE · SUPPORT)
  // ---------------------------------------------------------------------------
  {
    awakeningId: 'awk_heisei_14_wizard_01_flame_magic',
    collectibleId: 'heisei_14_wizard',
    requiredStar: 1,
    awakeningTier: 1,
    displayName: 'Flame Magic',
    description:
      'Increases Flame Slash damage multiplier from 100% ATK to 110% ATK (replaces original multiplier).',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_03_SKILL_IDS.wizard.basicAttack,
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
    awakeningId: 'awk_heisei_14_wizard_02_restoration_magic',
    collectibleId: 'heisei_14_wizard',
    requiredStar: 2,
    awakeningTier: 2,
    displayName: 'Restoration Magic',
    description:
      'Increases Magic Restoration healing for all living allies (including Wizard) from 12% to 15% of Wizard’s Max HP. Preserves 25s cooldown, Healing Bonus calculations, heal-then-cleanse ordering, and the no-revive rule.',
    awakeningCategory: 'HEALING_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_03_SKILL_IDS.wizard.activeSkill,
    triggerType: null,
    effectType: 'HEAL',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      includeCaster: true,
      livingTargetsOnly: true,
      noRevive: true,
      preservesCooldownSeconds: 25,
      preservesHealingBonusCalculation: true,
      preservesHealThenCleanseOrder: true,
    }),
    effectParameters: Object.freeze({
      scalingStat: 'HP',
      scalingSource: 'CASTER_MAX_HP',
      originalScalingMultiplier: 0.12,
      scalingMultiplier: 0.15,
      healMaxHpPercent: 15,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Team Heal', original: '12% Max HP', awakened: '15% Max HP' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_14_wizard_03_magical_resistance',
    collectibleId: 'heisei_14_wizard',
    requiredStar: 3,
    awakeningTier: 3,
    displayName: 'Magical Resistance',
    description:
      'Increases Strike Wizard team Effect Resistance buff from +30 to +35 percentage points. Preserves 400% ATK damage, 10s buff duration, 70s cooldown, living-ally targeting, existing Effect Resistance rules and caps (no complete status immunity).',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_03_SKILL_IDS.wizard.ultimateSkill,
    triggerType: null,
    effectType: 'APPLY_BUFF',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      preservesDamageMultiplier: 4.0,
      preservesDurationSeconds: 10,
      preservesCooldownSeconds: 70,
      livingTargetsOnly: true,
      respectsEffectResistanceCaps: true,
      noCompleteImmunity: true,
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'EFFECT_RESISTANCE_UP',
      modifierCategory: 'EFFECT_RESISTANCE_UP',
      unit: 'PERCENT_POINTS',
      originalEffectResistanceBonusPoints: 30,
      effectResistanceBonusPoints: 35,
      durationSeconds: 10,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Team Effect Resistance', original: '+30 pts (10s)', awakened: '+35 pts (10s)' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_14_wizard_04_purifying_magic',
    collectibleId: 'heisei_14_wizard',
    requiredStar: 4,
    awakeningTier: 4,
    displayName: 'Purifying Magic',
    description:
      'Increases Magic Restoration cleanse limit from 1 to 2 removable debuffs per living ally (applied independently per recipient; fewer debuffs are removed if fewer exist; none if no removable debuffs). Preserves cleanse selection and ordering rules; never removes protected statuses, beneficial buffs, combat resource stacks, cooldowns, or permanent passives, and grants no immunity or extra casts. Cleanse resolution policy remains deferred to the Combat Skill Execution phase.',
    awakeningCategory: 'STATUS_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_03_SKILL_IDS.wizard.activeSkill,
    triggerType: null,
    effectType: 'CLEANSE',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      perRecipientIndependentLimit: true,
      removableDebuffsOnly: true,
      preservesCleanseSelectionAndOrdering: true,
      noProtectedStatusRemoval: true,
      noBuffRemoval: true,
      noResourceStackRemoval: true,
      noCooldownReset: true,
      noPermanentPassiveRemoval: true,
      noStatusImmunity: true,
      noAdditionalSkillCasts: true,
      deferCleanseResolutionToCombatPhase: true,
    }),
    effectParameters: Object.freeze({
      originalCleanseLimitPerAlly: 1,
      cleanseLimitPerAlly: 2,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Debuffs Cleansed / Ally', original: 'Max 1', awakened: 'Max 2' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_14_wizard_05_final_hope',
    collectibleId: 'heisei_14_wizard',
    requiredStar: 5,
    awakeningTier: 5,
    displayName: 'Final Hope',
    description:
      'Increases The Last Hope post-Death-Prevention recovery from 15% to 25% of the protected recipient’s own Max HP. Preserves the original Death Prevention sequence and the shared once-per-team-per-battle allowance (no additional activations at five stars, no per-ally allowance, no revive of defeated units, no invulnerability or immunity, no Action Timer reset, and no allowance restoration after revive). Resolution before defeated-state self-revive remains a future Combat Execution concern; this phase only defines the recovery enhancement.',
    awakeningCategory: 'HEALING_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_03_SKILL_IDS.wizard.passiveSkill,
    triggerType: null,
    effectType: 'HEAL',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      scalingSource: 'RECIPIENT_MAX_HP',
      preservesDeathPreventionSequence: true,
      maxActivationsPerTeamPerBattle: 1,
      noPerAllyAllowance: true,
      noAdditionalActivationsAtFiveStars: true,
      requiresWizardAlive: true,
      selfProtectionEligible: true,
      noReviveOfDefeatedUnit: true,
      noInvulnerabilityOrImmunity: true,
      noInterrupt: true,
      noAutomaticDebuffCleanse: true,
      noActionTimerReset: true,
      noExtraAction: true,
      noAllowanceRestoreOnRevive: true,
      multiHitProtectsSingleLethalHit: true,
      deathPreventionResolvesBeforeSelfRevive: true,
    }),
    effectParameters: Object.freeze({
      scalingStat: 'HP',
      scalingSource: 'RECIPIENT_MAX_HP',
      originalRecoveryMaxHpPercent: 15,
      recoveryMaxHpPercent: 25,
      recoveryScalingMultiplier: 0.25,
      preservesExistingRecoveryModifiers: true,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Death Prevention Recovery', original: '15% Max HP', awakened: '25% Max HP (recipient)' }),
      Object.freeze({ label: 'Allowance / Battle', original: '1 per team', awakened: '1 per team (unchanged)' }),
    ]),
    implementationStatus: 'DEFINED',
  },

  // ---------------------------------------------------------------------------
  // 15. KAMEN RIDER GAIM (SSR · NATURE · TANK)
  // ---------------------------------------------------------------------------
  {
    awakeningId: 'awk_heisei_15_gaim_01_samurai_slash',
    collectibleId: 'heisei_15_gaim',
    requiredStar: 1,
    awakeningTier: 1,
    displayName: 'Samurai Slash',
    description:
      'Increases Daidaimaru Slash damage multiplier from 100% ATK to 110% ATK (replaces original multiplier).',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_03_SKILL_IDS.gaim.basicAttack,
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
    awakeningId: 'awk_heisei_15_gaim_02_reinforced_armor',
    collectibleId: 'heisei_15_gaim',
    requiredStar: 2,
    awakeningTier: 2,
    displayName: 'Reinforced Armor',
    description:
      'Increases Orange Armor Guard self DEF buff from +35% to +40% DEF. Preserves 10s duration, 25s cooldown, self-targeting, and buff refresh rules (no second DEF buff).',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_03_SKILL_IDS.gaim.activeSkill,
    triggerType: null,
    effectType: 'APPLY_BUFF',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      preservesDurationSeconds: 10,
      preservesCooldownSeconds: 25,
      selfTargetOnly: true,
      preservesBuffRefreshRules: true,
      noSecondDefBuff: true,
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'DEF_UP',
      modifierCategory: 'DEF_UP',
      originalDefBonusPercent: 35,
      defBonusPercent: 40,
      durationSeconds: 10,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Self DEF Buff', original: '+35% DEF (10s)', awakened: '+40% DEF (10s)' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_15_gaim_03_unbreakable_guard',
    collectibleId: 'heisei_15_gaim',
    requiredStar: 3,
    awakeningTier: 3,
    displayName: 'Unbreakable Guard',
    description:
      'Increases Orange Armor Guard self Block Rate bonus from +25 to +30 percentage points. Preserves the 10s duration and existing Block Rate cap; shares the buff’s existing timer (no independent Block Rate timer) and does not modify the global Block damage reduction multiplier or guarantee blocking.',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_03_SKILL_IDS.gaim.activeSkill,
    triggerType: null,
    effectType: 'APPLY_BUFF',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      preservesDurationSeconds: 10,
      respectsBlockRateCap: true,
      noIndependentBlockRateTimer: true,
      doesNotModifyGlobalBlockDamageReduction: true,
      doesNotGuaranteeBlock: true,
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'BLOCK_RATE_UP',
      modifierCategory: 'BLOCK_RATE_UP',
      unit: 'PERCENT_POINTS',
      originalBlockRateBonusPoints: 25,
      blockRateBonusPoints: 30,
      durationSeconds: 10,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Block Rate Bonus', original: '+25 pts (10s)', awakened: '+30 pts (10s)' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_15_gaim_04_armor_evolution',
    collectibleId: 'heisei_15_gaim',
    requiredStar: 4,
    awakeningTier: 4,
    displayName: 'Armor Evolution',
    description:
      'Increases maximum Armor stacks from 5 to 6 (5% DEF per stack; max passive DEF bonus 25% → 30%). Preserves generation rules (max 1 stack per enemy cast on a successful eligible incoming direct attack; no per-hit stacks from multi-hit attacks; no stacks from Damage over Time) and existing stack persistence and consumption rules (no new defensive resource).',
    awakeningCategory: 'STACK_MODIFIER',
    resolutionMode: 'STACK_LIMIT_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_03_SKILL_IDS.gaim.passiveSkill,
    triggerType: 'ON_DAMAGE_RECEIVED',
    effectType: 'CONDITIONAL_EFFECT',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      maxStacksPerEnemyCast: 1,
      excludesMultiHitBonusStacks: true,
      excludesDamageOverTime: true,
      requiresSuccessfulEligibleDirectAttack: true,
      preservesStackPersistenceAndConsumption: true,
      noNewDefensiveResource: true,
    }),
    effectParameters: Object.freeze({
      resourceId: 'GAIM_ARMOR_STACK',
      stackMechanicName: 'Armor',
      originalStackLimit: 5,
      stackLimit: 6,
      defBonusPercentPerStack: 5,
      originalMaxDefBonusPercent: 25,
      maxDefBonusPercent: 30,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Max Armor Stacks', original: '5 stacks (+25% DEF)', awakened: '6 stacks (+30% DEF)' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_15_gaim_05_warlords_resolve',
    collectibleId: 'heisei_15_gaim',
    requiredStar: 5,
    awakeningTier: 5,
    displayName: 'Warlord’s Resolve',
    description:
      'When Orange Charge executes at maximum Armor stacks (evaluated pre-consumption), grants an additional 15% conditional Direct Damage bonus (at 6 stacks: 400% effective DEF × 1.15 = 460% equivalent coefficient per eligible enemy before other modifiers). Preserves the 250% DEF base coefficient, +25 percentage points of DEF scaling per stack, area-of-effect targeting, 70s cooldown, and stack consumption; snapshots effective DEF and stack count consistently for the entire cast. No extra targets, stacks, attacks, reflection, or shields; stack processing and damage execution remain future Combat Execution concerns.',
    awakeningCategory: 'CONDITIONAL_EFFECT',
    resolutionMode: 'CONDITIONAL_DIRECT_DAMAGE_MODIFIER',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_03_SKILL_IDS.gaim.ultimateSkill,
    triggerType: 'ON_CONDITIONAL_DAMAGE_EVAL',
    effectType: 'CONDITIONAL_EFFECT',
    conditionParameters: Object.freeze({
      resourceId: 'GAIM_ARMOR_STACK',
      stackMechanicName: 'Armor',
      requiresMaxStacks: true,
      usesPreConsumptionStackCount: true,
      targetSkillOnly: true,
      directDamageOnly: true,
      snapshotEffectiveDefAndStacksForWholeCast: true,
      consumptionDoesNotReduceCoefficientForSubsequentTargets: true,
      preservesBaseDefCoefficient: 2.5,
      preservesPerStackDefCoefficientPoints: 25,
      preservesAreaOfEffectTargeting: true,
      preservesCooldownSeconds: 70,
      preservesStackConsumption: true,
      noExtraTargets: true,
      noExtraStacks: true,
      noAdditionalAttacks: true,
      noDamageReflection: true,
      noAutomaticShields: true,
    }),
    effectParameters: Object.freeze({
      directDamageBonusPercent: 15,
      directDamageMultiplier: 1.15,
      maxStackCoefficientAt6Stacks: 4.0,
      combinedMaxCoefficientAt6Stacks: 4.6,
      combinedMaxPercentAt6Stacks: 460,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Max-Stack Ult Bonus', original: '×1.00 (400% DEF)', awakened: '×1.15 (460% DEF)' }),
    ]),
    implementationStatus: 'DEFINED',
  },
]);

/**
 * Future PvP balance testing priorities for Batch 02 (documentation metadata only).
 * Does not activate PvP caps, healing/damage reductions, or restrictions in this phase.
 */
export const AWAKENING_BATCH_02_PVP_BALANCE_WATCHLIST: Readonly<
  Record<string, readonly string[]>
> = Object.freeze({
  heisei_06_hibiki: Object.freeze([
    'Team healing efficiency',
    'Low-HP additional healing',
    'Healing Bonus stacking',
    'Defensive team compositions',
    'Excessive battle duration',
  ]),
  heisei_07_kabuto: Object.freeze([
    'Clock Up uptime',
    'Effective SPD advantage',
    'Action Advance frequency',
    'Action Order dominance',
    'Combined conditional damage bonuses',
  ]),
  heisei_08_den_o: Object.freeze([
    'Team ATK amplification',
    'Team CRIT Rate amplification',
    'Damage Dealt aura',
    'Offensive support stacking',
    'High-damage team combinations',
  ]),
  heisei_09_kiva: Object.freeze([
    'Bleeding uptime',
    'Status resistance interactions',
    'Maximum-stack Ultimate burst damage',
    'Damage over Time pressure',
  ]),
  heisei_10_decade: Object.freeze([
    'Adaptive Attribute Advantage',
    'DEF penetration',
    'Maximum-stack Ultimate burst damage',
    'Combined offensive support bonuses',
  ]),
});

/**
 * Future PvP balance testing priorities for Batch 03 (documentation metadata only).
 * Does not activate PvP caps, healing/damage reductions, or restrictions in this phase.
 */
export const AWAKENING_BATCH_03_PVP_BALANCE_WATCHLIST: Readonly<
  Record<string, readonly string[]>
> = Object.freeze({
  heisei_11_w: Object.freeze([
    'Team SPD buff uptime',
    'Team ATK amplification',
    'Effect Hit Rate aura',
    'Enemy DEF reduction',
    'Combined offensive support stacking',
  ]),
  heisei_12_ooo: Object.freeze([
    'Critical burst damage',
    'Temporary CRIT Rate amplification',
    'Temporary CRIT DMG amplification',
    'Core Medal generation frequency',
    'Multi-hit interaction with defensive effects',
  ]),
  heisei_13_fourze: Object.freeze([
    'Team shield strength',
    'Shield uptime',
    'Team DEF amplification',
    'DEF-scaling damage',
    'Defensive team compositions',
  ]),
  heisei_14_wizard: Object.freeze([
    'Healing efficiency',
    'Double-debuff cleanse',
    'Effect Resistance amplification',
    'Death Prevention recovery',
    'Death Prevention and self-revive interaction',
    'Excessive defensive battle duration',
  ]),
  heisei_15_gaim: Object.freeze([
    'DEF stacking',
    'Block Rate amplification',
    'Armor stack generation',
    'DEF-scaling area damage',
    'Maximum-stack Ultimate burst damage',
    'Defensive team compositions',
  ]),
});

// =============================================================================
// BATCH 04 — 5 RIDERS × 5 AWAKENING ABILITIES = 25 DECLARATIVE DEFINITIONS
// =============================================================================

export const AWAKENING_BATCH_04: readonly AwakeningAbilityDefinition[] = Object.freeze([
  // ---------------------------------------------------------------------------
  // 16. KAMEN RIDER DRIVE (SSR · TECH · DPS)
  // ---------------------------------------------------------------------------
  {
    awakeningId: 'awk_heisei_16_drive_01_high_speed_slash',
    collectibleId: 'heisei_16_drive',
    requiredStar: 1,
    awakeningTier: 1,
    displayName: 'High-Speed Slash',
    description:
      'Increases Handle-Ken Slash damage multiplier from 100% ATK to 110% ATK (replaces original multiplier).',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_04_SKILL_IDS.drive.basicAttack,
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
    awakeningId: 'awk_heisei_16_drive_02_speed_suppression',
    collectibleId: 'heisei_16_drive',
    requiredStar: 2,
    awakeningTier: 2,
    displayName: 'Speed Suppression',
    description:
      'Increases Speed Overdrive target SPD reduction from 30% to 35%. Preserves 240% ATK damage, 8s duration, 100% base application chance, 22s cooldown, resistance rules, and surviving-target check.',
    awakeningCategory: 'STATUS_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_04_SKILL_IDS.drive.activeSkill,
    triggerType: null,
    effectType: 'APPLY_DEBUFF',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      preservesDamageMultiplier: 2.4,
      preservesDurationSeconds: 8,
      preservesActivationProbability: 100,
      preservesCooldownSeconds: 22,
      subjectToStatusResistance: true,
      livingTargetsOnly: true,
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'SLOW',
      modifierCategory: 'SPD_DOWN',
      originalSpdReductionPercent: 30,
      spdReductionPercent: 35,
      durationSeconds: 8,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Target SPD Reduction', original: '-30% SPD (8s)', awakened: '-35% SPD (8s)' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_16_drive_03_gear_evolution',
    collectibleId: 'heisei_16_drive',
    requiredStar: 3,
    awakeningTier: 3,
    displayName: 'Gear Evolution',
    description:
      'Increases maximum temporary Gear Stacks from 5 to 6 (preserving +5% SPD per stack; max passive SPD bonus 25% → 30%). Generates 1 stack per successful Basic Attack or Active Skill cast; multi-hit abilities and Damage over Time must not generate extra stacks.',
    awakeningCategory: 'STACK_MODIFIER',
    resolutionMode: 'STACK_LIMIT_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_04_SKILL_IDS.drive.passiveSkill,
    triggerType: 'ON_DAMAGE_DEALT',
    effectType: 'RESOURCE_GAIN',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      eligibleCasts: 'BASIC_OR_ACTIVE_SKILL',
      maxStacksPerAbilityExecution: 1,
      excludesMultiHitBonusStacks: true,
      excludesDamageOverTime: true,
      temporaryCombatResourceOnly: true,
      isolatedFromPersistentInventory: true,
    }),
    effectParameters: Object.freeze({
      resourceId: 'DRIVE_GEAR_STACK',
      stackMechanicName: 'Gear Stack',
      originalStackLimit: 5,
      stackLimit: 6,
      spdBonusPercentPerStack: 5,
      originalMaxSpdBonusPercent: 25,
      maxSpdBonusPercent: 30,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Max Gear Stacks', original: '5 stacks (+25% SPD)', awakened: '6 stacks (+30% SPD)' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_16_drive_04_maximum_overdrive',
    collectibleId: 'heisei_16_drive',
    requiredStar: 4,
    awakeningTier: 4,
    displayName: 'Maximum Overdrive',
    description:
      'Increases Speed Drop conditional bonus damage against targets affected by SPD Down (SLOW) from +25% to +35% (preserving the 480% ATK base multiplier; conditional multiplier: 480% × 1.35 = 648% ATK before other modifiers).',
    awakeningCategory: 'CONDITIONAL_EFFECT',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_04_SKILL_IDS.drive.ultimateSkill,
    triggerType: null,
    effectType: 'CONDITIONAL_EFFECT',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      conditionalRequiredStatusId: 'SLOW',
      evaluatedBeforeDamage: true,
      doesNotDoubleApply: true,
      doesNotConsumeTargetStatus: true,
      doesNotResetTargetStatusDuration: true,
      preservesBaseMultiplier: 4.8,
      preservesCooldownSeconds: 65,
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'SLOW',
      baseScalingMultiplier: 4.8,
      originalConditionalDamageBonusPercent: 25,
      conditionalDamageBonusPercent: 35,
      conditionalDamageBonusFraction: 0.35,
      conditionalScalingMultiplier: 6.48,
      conditionalMultiplierPercent: 648,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'vs SPD Down Bonus', original: '+25% (600% ATK)', awakened: '+35% (648% ATK)' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_16_drive_05_full_throttle',
    collectibleId: 'heisei_16_drive',
    requiredStar: 5,
    awakeningTier: 5,
    displayName: 'Full Throttle',
    description:
      'While at 6 Gear Stacks, increases direct damage by 10% (excludes Damage over Time). The attack generating the final Gear Stack does not receive this bonus retroactively. Maximum conditional Ultimate multiplier: 480% × 1.35 × 1.10 = 712.8% ATK before other modifiers. No Action Advance, extra actions, or cooldown reduction.',
    awakeningCategory: 'CONDITIONAL_EFFECT',
    resolutionMode: 'CONDITIONAL_DIRECT_DAMAGE_MODIFIER',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_04_SKILL_IDS.drive.passiveSkill,
    additionalTargetSkillIds: Object.freeze([BATCH_04_SKILL_IDS.drive.ultimateSkill]),
    triggerType: 'ON_CONDITIONAL_DAMAGE_EVAL',
    effectType: 'CONDITIONAL_EFFECT',
    conditionParameters: Object.freeze({
      resourceId: 'DRIVE_GEAR_STACK',
      stackMechanicName: 'Gear Stack',
      requiresMaxStacks: true,
      requiredStackCount: 6,
      directDamageOnly: true,
      excludesDamageOverTime: true,
      noRetroactiveBonusOnFinalStackCast: true,
      noActionAdvance: true,
      noExtraActions: true,
      noCooldownReduction: true,
    }),
    effectParameters: Object.freeze({
      directDamageBonusPercent: 10,
      directDamageMultiplier: 1.1,
      maxConditionalUltimateCoefficient: 7.128,
      maxConditionalUltimatePercent: 712.8,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Direct DMG at 6 Stacks', original: '×1.00 (648% Ult)', awakened: '×1.10 (712.8% Ult)' }),
    ]),
    implementationStatus: 'DEFINED',
  },

  // ---------------------------------------------------------------------------
  // 17. KAMEN RIDER GHOST (SR · FORCE · SUPPORT)
  // ---------------------------------------------------------------------------
  {
    awakeningId: 'awk_heisei_17_ghost_01_spiritual_slash',
    collectibleId: 'heisei_17_ghost',
    requiredStar: 1,
    awakeningTier: 1,
    displayName: 'Spiritual Slash',
    description:
      'Increases Gan Gun Saber Slash damage multiplier from 100% ATK to 110% ATK (replaces original multiplier).',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_04_SKILL_IDS.ghost.basicAttack,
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
    awakeningId: 'awk_heisei_17_ghost_02_soul_restoration',
    collectibleId: 'heisei_17_ghost',
    requiredStar: 2,
    awakeningTier: 2,
    displayName: 'Soul Restoration',
    description:
      'Increases Soul Resonance team healing from 12% to 15% of Ghost’s Max HP for all living allies (including Ghost). Preserves 25s cooldown, Healing Bonus calculations, and the no-revive rule.',
    awakeningCategory: 'HEALING_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_04_SKILL_IDS.ghost.activeSkill,
    triggerType: null,
    effectType: 'HEAL',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      includeCaster: true,
      livingTargetsOnly: true,
      noRevive: true,
      preservesCooldownSeconds: 25,
      preservesHealingBonusCalculation: true,
    }),
    effectParameters: Object.freeze({
      scalingStat: 'HP',
      scalingSource: 'CASTER_MAX_HP',
      originalScalingMultiplier: 0.12,
      scalingMultiplier: 0.15,
      healMaxHpPercent: 15,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Team Heal', original: '12% Max HP', awakened: '15% Max HP' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_17_ghost_03_spiritual_protection',
    collectibleId: 'heisei_17_ghost',
    requiredStar: 3,
    awakeningTier: 3,
    displayName: 'Spiritual Protection',
    description:
      'Increases Soul Resonance team Effect Resistance bonus from +20 to +25 percentage points. Preserves the original 8s duration, living-ally targeting (including Ghost), and Effect Resistance cap rules.',
    awakeningCategory: 'STATUS_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_04_SKILL_IDS.ghost.activeSkill,
    triggerType: null,
    effectType: 'MODIFY_STAT',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      includeCaster: true,
      livingTargetsOnly: true,
      preservesDurationSeconds: 8,
      respectsEffectResistanceCaps: true,
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'EFFECT_RESISTANCE_UP',
      modifierCategory: 'EFFECT_RESISTANCE',
      unit: 'PERCENT_POINTS',
      originalEffectResistanceBonusPoints: 20,
      effectResistanceBonusPoints: 25,
      durationSeconds: 8,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Team Effect Resistance', original: '+20 pts (8s)', awakened: '+25 pts (8s)' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_17_ghost_04_soul_salvation',
    collectibleId: 'heisei_17_ghost',
    requiredStar: 4,
    awakeningTier: 4,
    displayName: 'Soul Salvation',
    description:
      'Increases Omega Drive post-damage healing from 20% to 25% of Ghost’s Max HP. Preserves lowest-HP-ratio living ally targeting (including Ghost), 400% ATK Ultimate damage, 70s cooldown, and the no-revive rule.',
    awakeningCategory: 'HEALING_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_04_SKILL_IDS.ghost.ultimateSkill,
    triggerType: null,
    effectType: 'HEAL',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      includeCaster: true,
      livingTargetsOnly: true,
      lowestHpMode: 'HP_RATIO',
      appliesAfterDamage: true,
      noRevive: true,
      preservesDamageMultiplier: 4.0,
      preservesCooldownSeconds: 70,
    }),
    effectParameters: Object.freeze({
      scalingStat: 'HP',
      scalingSource: 'CASTER_MAX_HP',
      originalScalingMultiplier: 0.2,
      scalingMultiplier: 0.25,
      healMaxHpPercent: 25,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Lowest-Ratio Ally Heal', original: '20% Max HP', awakened: '25% Max HP' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_17_ghost_05_immortal_soul',
    collectibleId: 'heisei_17_ghost',
    requiredStar: 5,
    awakeningTier: 5,
    displayName: 'Immortal Soul',
    description:
      'Increases Undying Soul self-revival HP from 30% to 45% of Ghost’s own Max HP. Preserves 1 self-revival per battle triggered only after entering the Defeated state, resolves strictly after Wizard’s Death Prevention and before terminal battle result, preserves revival cleanup, full Action Timer reset, battlefield position restoration, and remaining skill cooldowns. No additional charges, ally revival, invulnerability, extra actions, or cooldown resets.',
    awakeningCategory: 'PASSIVE_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_04_SKILL_IDS.ghost.passiveSkill,
    triggerType: 'ON_SOURCE_DEFEAT',
    effectType: 'SELF_REVIVE',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      scope: 'SELF_ONLY',
      canReviveOtherAllies: false,
      maxActivationsPerBattle: 1,
      triggersOnlyAfterDefeatedState: true,
      resolvesAfterWizardDeathPrevention: true,
      resolvesBeforeTerminalBattleResult: true,
      preservesRevivalCleanup: true,
      resetsActionTimerToFullInterval: true,
      restoresBattlefieldPosition: true,
      preservesRemainingCooldowns: true,
      noAdditionalRevivalCharges: true,
      noAllyRevival: true,
      noInvulnerability: true,
      noExtraActions: true,
      noCooldownReset: true,
    }),
    effectParameters: Object.freeze({
      scalingStat: 'HP',
      scalingSource: 'CASTER_MAX_HP',
      originalScalingMultiplier: 0.3,
      scalingMultiplier: 0.45,
      originalReviveMaxHpPercent: 30,
      reviveMaxHpPercent: 45,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Self-Revival HP', original: '30% Max HP', awakened: '45% Max HP' }),
      Object.freeze({ label: 'Charges / Battle', original: '1 (self only)', awakened: '1 (self only, unchanged)' }),
    ]),
    implementationStatus: 'DEFINED',
  },

  // ---------------------------------------------------------------------------
  // 18. KAMEN RIDER EX-AID (SSR · TECH · SUPPORT)
  // ---------------------------------------------------------------------------
  {
    awakeningId: 'awk_heisei_18_ex_aid_01_mighty_power',
    collectibleId: 'heisei_18_ex_aid',
    requiredStar: 1,
    awakeningTier: 1,
    displayName: 'Mighty Power',
    description:
      'Increases Gashacon Breaker damage multiplier from 100% ATK to 110% ATK (replaces original multiplier).',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_04_SKILL_IDS.exAid.basicAttack,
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
    awakeningId: 'awk_heisei_18_ex_aid_02_enhanced_recovery',
    collectibleId: 'heisei_18_ex_aid',
    requiredStar: 2,
    awakeningTier: 2,
    displayName: 'Enhanced Recovery',
    description:
      'Increases Recovery Item team healing from 18% to 22% of Ex-Aid’s Max HP for all living allies (including Ex-Aid). Preserves 25s cooldown, Healing Bonus calculations, and the no-revive rule.',
    awakeningCategory: 'HEALING_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_04_SKILL_IDS.exAid.activeSkill,
    triggerType: null,
    effectType: 'HEAL',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      includeCaster: true,
      livingTargetsOnly: true,
      noRevive: true,
      preservesCooldownSeconds: 25,
      preservesHealingBonusCalculation: true,
    }),
    effectParameters: Object.freeze({
      scalingStat: 'HP',
      scalingSource: 'CASTER_MAX_HP',
      originalScalingMultiplier: 0.18,
      scalingMultiplier: 0.22,
      healMaxHpPercent: 22,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Team Heal', original: '18% Max HP', awakened: '22% Max HP' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_18_ex_aid_03_genius_recovery',
    collectibleId: 'heisei_18_ex_aid',
    requiredStar: 3,
    awakeningTier: 3,
    displayName: 'Genius Recovery',
    description:
      'Replaces the Genius Gamer team Healing Bonus aura from +15 to +20 percentage points for all living allies (including Ex-Aid) while Ex-Aid is alive. Removed on defeat and restored on valid future revive; no separate aura or stacking.',
    awakeningCategory: 'PASSIVE_MODIFIER',
    resolutionMode: 'AURA_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_04_SKILL_IDS.exAid.passiveSkill,
    triggerType: 'WHILE_SOURCE_ALIVE',
    effectType: 'TEAM_AURA',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      requiresSourceAlive: true,
      includeCaster: true,
      livingTargetsOnly: true,
      auraSourceBound: true,
      removeOnSourceDefeat: true,
      restoreOnValidRevive: true,
      noSeparateAura: true,
    }),
    effectParameters: Object.freeze({
      modifierCategory: 'HEALING_BONUS',
      unit: 'PERCENT_POINTS',
      originalHealingBonusPoints: 15,
      healingBonusPoints: 20,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Team Healing Bonus Aura', original: '+15 pts', awakened: '+20 pts' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_18_ex_aid_04_critical_finish',
    collectibleId: 'heisei_18_ex_aid',
    requiredStar: 4,
    awakeningTier: 4,
    displayName: 'Critical Finish',
    description:
      'Increases Mighty Critical Strike damage multiplier from 420% ATK to 460% ATK. Preserves single-enemy targeting and the 75s cooldown.',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_04_SKILL_IDS.exAid.ultimateSkill,
    triggerType: null,
    effectType: 'DAMAGE',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      preservesTargeting: true,
      preservesCooldownSeconds: 75,
    }),
    effectParameters: Object.freeze({
      scalingStat: 'ATK',
      originalScalingMultiplier: 4.2,
      scalingMultiplier: 4.6,
      multiplierPercent: 460,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Ultimate Damage', original: '420% ATK', awakened: '460% ATK' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_18_ex_aid_05_hyper_gamer',
    collectibleId: 'heisei_18_ex_aid',
    requiredStar: 5,
    awakeningTier: 5,
    displayName: 'Hyper Gamer',
    description:
      'Increases Mighty Critical Strike ally Active Skill cooldown reduction from 5s to 7s for all other living allies (excluding Ex-Aid). Clamped at 0s minimum remaining cooldown; never reduces Ultimate cooldowns, never auto-executes skills, preserves Skill Reservation order, and grants no extra actions or Action Timer resets.',
    awakeningCategory: 'COOLDOWN_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_04_SKILL_IDS.exAid.ultimateSkill,
    triggerType: null,
    effectType: 'MODIFY_COOLDOWN',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      targetSkillSlot: 'ACTIVE_SKILL',
      excludeCaster: true,
      livingTargetsOnly: true,
      excludeDefeatedAllies: true,
      minRemainingCooldownSeconds: 0,
      storesExcessReduction: false,
      affectsUltimateSkill: false,
      autoExecutesOnReady: false,
      preservesSkillReservationOrder: true,
      noExtraActions: true,
      noActionTimerReset: true,
    }),
    effectParameters: Object.freeze({
      originalCooldownReductionSeconds: 5,
      cooldownReductionSeconds: 7,
      unit: 'SIMULATION_SECONDS',
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Ally Active CD Reduction', original: '-5s (min 0s)', awakened: '-7s (min 0s)' }),
    ]),
    implementationStatus: 'DEFINED',
  },

  // ---------------------------------------------------------------------------
  // 19. KAMEN RIDER BUILD (SSR · TECH · TANK)
  // ---------------------------------------------------------------------------
  {
    awakeningId: 'awk_heisei_19_build_01_best_match_strike',
    collectibleId: 'heisei_19_build',
    requiredStar: 1,
    awakeningTier: 1,
    displayName: 'Best Match Strike',
    description:
      'Increases Drill Crusher Slash damage multiplier from 100% ATK to 110% ATK (replaces original multiplier).',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_04_SKILL_IDS.build.basicAttack,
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
    awakeningId: 'awk_heisei_19_build_02_reinforced_tank',
    collectibleId: 'heisei_19_build',
    requiredStar: 2,
    awakeningTier: 2,
    displayName: 'Reinforced Tank',
    description:
      'Increases Tank Defense self-shield from 25% to 30% of Build’s Max HP. Preserves the original 10s shield duration, 5s Taunt duration, and 25s cooldown.',
    awakeningCategory: 'SHIELD_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_04_SKILL_IDS.build.activeSkill,
    triggerType: null,
    effectType: 'SHIELD',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      selfTargetOnly: true,
      scalingSource: 'CASTER_MAX_HP',
      preservesShieldDurationSeconds: 10,
      preservesTauntDurationSeconds: 5,
      preservesCooldownSeconds: 25,
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'SHIELD',
      scalingStat: 'HP',
      scalingSource: 'CASTER_MAX_HP',
      originalScalingMultiplier: 0.25,
      scalingMultiplier: 0.3,
      shieldMaxHpPercent: 30,
      durationSeconds: 10,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Self Shield', original: '25% Max HP (10s)', awakened: '30% Max HP (10s)' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_19_build_03_advanced_analysis',
    collectibleId: 'heisei_19_build',
    requiredStar: 3,
    awakeningTier: 3,
    displayName: 'Advanced Analysis',
    description:
      'Increases Best Match Analysis maximum stacks from 5 to 6 (preserving 4% damage received reduction per stack; max passive damage reduction 20% → 24%). Generates 1 stack per successful incoming direct damaging attack cast; multi-hit attacks and Damage over Time must not generate extra stacks; non-retroactive.',
    awakeningCategory: 'STACK_MODIFIER',
    resolutionMode: 'STACK_LIMIT_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_04_SKILL_IDS.build.passiveSkill,
    triggerType: 'ON_DAMAGE_RECEIVED',
    effectType: 'RESOURCE_GAIN',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      maxStacksPerIncomingCast: 1,
      excludesMultiHitBonusStacks: true,
      excludesDamageOverTime: true,
      nonRetroactive: true,
      temporaryCombatResourceOnly: true,
      isolatedFromPersistentInventory: true,
    }),
    effectParameters: Object.freeze({
      resourceId: 'BUILD_ANALYSIS_STACK',
      stackMechanicName: 'Analysis Stack',
      originalStackLimit: 5,
      stackLimit: 6,
      damageReductionPercentPerStack: 4,
      originalMaxDamageReductionPercent: 20,
      maxDamageReductionPercent: 24,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Max Analysis Stacks', original: '5 stacks (20% DR)', awakened: '6 stacks (24% DR)' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_19_build_04_vortex_evolution',
    collectibleId: 'heisei_19_build',
    requiredStar: 4,
    awakeningTier: 4,
    displayName: 'Vortex Evolution',
    description:
      'Increases Vortex Finish DEF-scaling damage from 400% to 450% of Build’s effective DEF. Preserves existing team shield, targeting, and 70s cooldown.',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_04_SKILL_IDS.build.ultimateSkill,
    triggerType: null,
    effectType: 'DAMAGE',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      usesResolvedEffectiveDef: true,
      preservesTargeting: true,
      preservesTeamShieldRules: true,
      preservesCooldownSeconds: 70,
    }),
    effectParameters: Object.freeze({
      scalingStat: 'DEF',
      scalingSource: 'CASTER_DEF',
      originalScalingMultiplier: 4.0,
      scalingMultiplier: 4.5,
      multiplierPercent: 450,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Ultimate Damage', original: '400% DEF', awakened: '450% DEF' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_19_build_05_perfect_best_match',
    collectibleId: 'heisei_19_build',
    requiredStar: 5,
    awakeningTier: 5,
    displayName: 'Perfect Best Match',
    description:
      'While at 6 Analysis Stacks, increases newly generated shields from Build’s abilities by 20% multiplicatively (Tank Defense self-shield: 30% × 1.20 = 36% of Build’s Max HP; Vortex Finish team shield: 10% × 1.20 = 12% of Build’s Max HP per eligible ally). Preserves shield durations and lifecycle, does not retroactively buff existing shields, does not consume Analysis Stacks, and does not raise passive damage reduction beyond 24%. No extra shields, automatic generation, reflection, or Taunt extension.',
    awakeningCategory: 'SHIELD_MODIFIER',
    resolutionMode: 'CONDITIONAL_STAT_MODIFIER',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_04_SKILL_IDS.build.passiveSkill,
    additionalTargetSkillIds: Object.freeze([
      BATCH_04_SKILL_IDS.build.activeSkill,
      BATCH_04_SKILL_IDS.build.ultimateSkill,
    ]),
    triggerType: 'BEFORE_SKILL_USE',
    effectType: 'SHIELD',
    conditionParameters: Object.freeze({
      resourceId: 'BUILD_ANALYSIS_STACK',
      stackMechanicName: 'Analysis Stack',
      requiresMaxStacks: true,
      requiredStackCount: 6,
      newlyGeneratedShieldsOnly: true,
      noRetroactiveShieldIncrease: true,
      doesNotConsumeStacks: true,
      preservesShieldDurationAndLifecycle: true,
      maxPassiveDamageReductionPercent: 24,
      noAdditionalShields: true,
      noAutomaticShieldGeneration: true,
      noDamageReflection: true,
      noTauntExtension: true,
    }),
    effectParameters: Object.freeze({
      shieldMultiplier: 1.2,
      shieldBonusPercent: 20,
      tankDefenseSelfShieldPercentAt6Stacks: 36,
      vortexFinishTeamShieldPercentAt6Stacks: 12,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Tank Defense (6 Stacks)', original: '30% Max HP', awakened: '36% Max HP' }),
      Object.freeze({ label: 'Vortex Finish Team Shield', original: '10% Max HP', awakened: '12% Max HP' }),
    ]),
    implementationStatus: 'DEFINED',
  },

  // ---------------------------------------------------------------------------
  // 20. KAMEN RIDER ZI-O (UR · MYSTIC · TANK)
  // ---------------------------------------------------------------------------
  {
    awakeningId: 'awk_heisei_20_zi_o_01_royal_slash',
    collectibleId: 'heisei_20_zi_o',
    requiredStar: 1,
    awakeningTier: 1,
    displayName: 'Royal Slash',
    description:
      'Increases Zikan Girade Slash damage multiplier from 100% ATK to 110% ATK (replaces original multiplier).',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_04_SKILL_IDS.ziO.basicAttack,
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
    awakeningId: 'awk_heisei_20_zi_o_02_temporal_protection',
    collectibleId: 'heisei_20_zi_o',
    requiredStar: 2,
    awakeningTier: 2,
    displayName: 'Temporal Protection',
    description:
      'Increases Time Distortion team damage received reduction from 15% to 20%. Preserves the original 8s duration, 25% enemy Action Delay, 28s cooldown, and living-ally targeting (including Zi-O).',
    awakeningCategory: 'STATUS_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_04_SKILL_IDS.ziO.activeSkill,
    triggerType: null,
    effectType: 'APPLY_BUFF',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      includeCaster: true,
      livingTargetsOnly: true,
      preservesDurationSeconds: 8,
      preservesActionDelayFraction: 0.25,
      preservesCooldownSeconds: 28,
    }),
    effectParameters: Object.freeze({
      statusEffectId: 'DAMAGE_REDUCTION',
      modifierCategory: 'DAMAGE_RECEIVED_REDUCTION',
      originalDamageReductionPercent: 15,
      damageReductionPercent: 20,
      durationSeconds: 8,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Team DMG Reduction', original: '15% (8s)', awakened: '20% (8s)' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_20_zi_o_03_time_evolution',
    collectibleId: 'heisei_20_zi_o',
    requiredStar: 3,
    awakeningTier: 3,
    displayName: 'Time Evolution',
    description:
      'Increases King of Time maximum Time Stacks from 5 to 6 (preserving +8% DEF per stack; max passive DEF bonus 40% → 48%). Generates only 1 stack per successful Active or Ultimate Skill cast after the triggering ability resolves; non-retroactive; Time Stacks are never consumed by Ultimate execution.',
    awakeningCategory: 'STACK_MODIFIER',
    resolutionMode: 'STACK_LIMIT_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_04_SKILL_IDS.ziO.passiveSkill,
    triggerType: 'AFTER_SKILL_USE',
    effectType: 'RESOURCE_GAIN',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      eligibleCasts: 'ACTIVE_OR_ULTIMATE_SKILL',
      maxStacksPerAbilityExecution: 1,
      appliesAfterTriggeringAbilityResolves: true,
      nonRetroactive: true,
      notConsumedByUltimate: true,
      temporaryCombatResourceOnly: true,
      isolatedFromPersistentInventory: true,
    }),
    effectParameters: Object.freeze({
      resourceId: 'ZIO_TIME_STACK',
      stackMechanicName: 'Time Stack',
      originalStackLimit: 5,
      stackLimit: 6,
      defBonusPercentPerStack: 8,
      originalMaxDefBonusPercent: 40,
      maxDefBonusPercent: 48,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Max Time Stacks', original: '5 stacks (+40% DEF)', awakened: '6 stacks (+48% DEF)' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_20_zi_o_04_kings_judgment',
    collectibleId: 'heisei_20_zi_o',
    requiredStar: 4,
    awakeningTier: 4,
    displayName: 'King’s Judgment',
    description:
      'Increases Time Break AoE damage multiplier from 320% to 360% of Zi-O’s effective DEF. Preserves all-living-enemies targeting, 30% Action Delay against surviving enemies, and the 80s cooldown.',
    awakeningCategory: 'SKILL_MODIFIER',
    resolutionMode: 'SKILL_PARAM_REPLACEMENT',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_04_SKILL_IDS.ziO.ultimateSkill,
    triggerType: null,
    effectType: 'DAMAGE',
    conditionParameters: Object.freeze({
      replacesOriginalParameter: true,
      usesResolvedEffectiveDef: true,
      preservesTargeting: true,
      preservesActionDelayFraction: 0.3,
      appliesActionDelayToSurvivingEnemiesOnly: true,
      preservesCooldownSeconds: 80,
    }),
    effectParameters: Object.freeze({
      scalingStat: 'DEF',
      scalingSource: 'CASTER_DEF',
      originalScalingMultiplier: 3.2,
      scalingMultiplier: 3.6,
      multiplierPercent: 360,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'AoE Ultimate Damage', original: '320% DEF', awakened: '360% DEF' }),
    ]),
    implementationStatus: 'DEFINED',
  },
  {
    awakeningId: 'awk_heisei_20_zi_o_05_sovereign_of_time',
    collectibleId: 'heisei_20_zi_o',
    requiredStar: 5,
    awakeningTier: 5,
    displayName: 'Sovereign of Time',
    description:
      'When Time Break is activated with 6 Time Stacks, increases its direct damage by an additional 15% (maximum Ultimate multiplier: 360% × 1.15 = 414% effective DEF before other modifiers). Snapshots effective DEF and Time Stacks before damage resolution and uses the same snapshot across every AoE target. Does not consume Time Stacks, never grants retroactive bonus on the stack-generating cast, does not increase Action Delay, and grants no Time Stop, Action Advance, extra actions, or cooldown reduction.',
    awakeningCategory: 'CONDITIONAL_EFFECT',
    resolutionMode: 'CONDITIONAL_DIRECT_DAMAGE_MODIFIER',
    awakeningRulesVersion: AWAKENING_RULES_VERSION,
    targetSkillId: BATCH_04_SKILL_IDS.ziO.ultimateSkill,
    additionalTargetSkillIds: Object.freeze([BATCH_04_SKILL_IDS.ziO.passiveSkill]),
    triggerType: 'ON_CONDITIONAL_DAMAGE_EVAL',
    effectType: 'CONDITIONAL_EFFECT',
    conditionParameters: Object.freeze({
      resourceId: 'ZIO_TIME_STACK',
      stackMechanicName: 'Time Stack',
      requiresMaxStacks: true,
      requiredStackCount: 6,
      directDamageOnly: true,
      snapshotEffectiveDefAndStacksBeforeDamage: true,
      sharedSnapshotForAllAoeTargets: true,
      doesNotConsumeStacks: true,
      noRetroactiveBonusOnSixthStackCast: true,
      doesNotIncreaseActionDelay: true,
      noTimeStop: true,
      noActionAdvance: true,
      noExtraActions: true,
      noCooldownReduction: true,
    }),
    effectParameters: Object.freeze({
      directDamageBonusPercent: 15,
      directDamageMultiplier: 1.15,
      baseSixStackCoefficient: 3.6,
      combinedMaxCoefficientAt6Stacks: 4.14,
      combinedMaxPercentAt6Stacks: 414,
    }),
    displayComparison: Object.freeze([
      Object.freeze({ label: 'Max-Stack Ult Bonus', original: '×1.00 (360% DEF)', awakened: '×1.15 (414% DEF)' }),
    ]),
    implementationStatus: 'DEFINED',
  },
]);

/**
 * Centralized Awakening Ability Registry (Phase 03.5.3-C1–C4 Complete:
 * Batch 01 + 02 + 03 + 04 = 20 Riders × 5 tiers = 100 unique definitions).
 */
export const AWAKENING_REGISTRY: readonly AwakeningAbilityDefinition[] = Object.freeze([
  ...AWAKENING_BATCH_01,
  ...AWAKENING_BATCH_02,
  ...AWAKENING_BATCH_03,
  ...AWAKENING_BATCH_04,
]);

/**
 * Returns all deduplicated target skill IDs referenced by an Awakening definition
 * (primary `targetSkillId` plus any `additionalTargetSkillIds`).
 */
export function getAwakeningTargetSkillIds(
  definition: AwakeningAbilityDefinition
): readonly string[] {
  const ids: string[] = [];
  if (definition.targetSkillId) {
    ids.push(definition.targetSkillId);
  }
  if (definition.additionalTargetSkillIds) {
    for (const id of definition.additionalTargetSkillIds) {
      if (id && !ids.includes(id)) {
        ids.push(id);
      }
    }
  }
  return ids;
}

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
