/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.4-B Centralized Skill Effect Handler Registry
 *
 * Defines all 13 canonical extensible effect categories for the Skill Execution Core.
 * In Phase 04.4-B, the three foundational offensive damage categories are implemented:
 *  - `DIRECT_DAMAGE` (single-target, skill-specific DEF Ignore, TRUE damage)
 *  - `MULTI_HIT_DAMAGE` (sequential per-hit resolution, independent Crit/Block)
 *  - `MULTI_TARGET_DAMAGE` (double/triple target, AoE ALL_ENEMIES, primary + splash)
 *
 * All other 10 categories remain explicitly registered as UNSUPPORTED so mixed-effect
 * skills (e.g., damage + debuff, damage + shield, damage + heal, stack-based skills,
 * or passives) are cleanly rejected — never silently ignored or partially executed.
 *
 * STRICT GUARANTEES:
 *  - ZERO duplicated damage math (delegates straight to Phase 04.3.2 Damage Engine)
 *  - ZERO Rider-specific hardcoded execution branches
 *  - ZERO Equipment Penetration / Lifesteal activation (deferred to Phase 04.4-F)
 *  - ZERO fake no-op success handlers for unimplemented categories
 *  - ZERO mutation of Skill Database definitions (`SKILL_BY_ID`)
 */

import type {
  CombatSession,
  CombatUnit,
  DeathPreventionResult,
  HealingResult,
  ShieldResult,
  SkillDamagePattern,
} from '../../combatState';
import type { ResolvedSkillData } from '../../progression/skillResolver';
import type {
  SkillDefinition,
  SkillEffectDefinition,
  SkillSlotKey,
  StatusId,
} from '../../skillDatabase';
import {
  buildDamageRequestsFromSkill,
  calculateAndApplyDamage,
} from '../damage';
import type {
  CombatRandomSource,
  DamageResult,
  DamageSource,
  DamageType,
} from '../damage';
import {
  applyHealingToUnit,
  applyShieldToUnit,
  registerDeathPreventionCharge,
  registerReviveCharge,
} from './supportEffects';

// =============================================================================
// CANONICAL 13 EFFECT CATEGORIES
// =============================================================================

export type SkillEffectCategory =
  | 'DIRECT_DAMAGE'
  | 'MULTI_HIT_DAMAGE'
  | 'MULTI_TARGET_DAMAGE'
  | 'HEALING'
  | 'SHIELD'
  | 'BUFF'
  | 'DEBUFF'
  | 'DAMAGE_OVER_TIME'
  | 'DISPEL'
  | 'CROWD_CONTROL'
  | 'ACTION_MANIPULATION'
  | 'PASSIVE_TRIGGERS'
  | 'SURVIVAL_EFFECTS';

export const ALL_SKILL_EFFECT_CATEGORIES: readonly SkillEffectCategory[] = Object.freeze([
  'DIRECT_DAMAGE',
  'MULTI_HIT_DAMAGE',
  'MULTI_TARGET_DAMAGE',
  'HEALING',
  'SHIELD',
  'BUFF',
  'DEBUFF',
  'DAMAGE_OVER_TIME',
  'DISPEL',
  'CROWD_CONTROL',
  'ACTION_MANIPULATION',
  'PASSIVE_TRIGGERS',
  'SURVIVAL_EFFECTS',
]);

const DOT_STATUS_IDS = new Set<StatusId | string>(['BURN', 'BLEED', 'SHOCK']);
const CROWD_CONTROL_STATUS_IDS = new Set<StatusId | string>([
  'STUN',
  'FREEZE',
  'SILENCE',
  'TAUNT',
]);

const SUPPORTED_OFFENSIVE_TARGETS = new Set<string>([
  'SINGLE_ENEMY',
  'ALL_ENEMIES',
  'ALL_OTHER_ENEMIES',
  'MULTIPLE_ENEMIES',
  'RANDOM_ENEMY',
  'LOWEST_HP_ENEMY',
]);

const SUPPORTED_ALLY_TARGETS = new Set<string>([
  'SELF',
  'SINGLE_ALLY',
  'ALL_ALLIES',
  'LOWEST_HP_ALLY',
  'HIGHEST_ATK_ALLY',
]);

const SUPPORTED_SKILL_TARGETS = new Set<string>([
  ...SUPPORTED_OFFENSIVE_TARGETS,
  ...SUPPORTED_ALLY_TARGETS,
]);

const IMPLEMENTED_RUNTIME_EFFECT_TYPES = new Set<string>([
  'DAMAGE',
  'HEAL',
  'SHIELD',
  'DEATH_PREVENTION',
  'SELF_REVIVE',
]);

const MULTI_TARGET_TYPES = new Set<string>([
  'ALL_ENEMIES',
  'ALL_OTHER_ENEMIES',
  'MULTIPLE_ENEMIES',
]);

// =============================================================================
// EFFECT CLASSIFICATION (STRICT — ZERO SILENT IGNORES)
// =============================================================================

export interface SkillEffectClassification {
  readonly skillId: string;
  readonly skillType: SkillDefinition['skillType'];
  readonly damagePattern: SkillDamagePattern | null;
  readonly requiredCategories: readonly SkillEffectCategory[];
  readonly supported: boolean;
  readonly unsupportedCategories: readonly SkillEffectCategory[];
  readonly unsupportedReasons: readonly string[];
}

function addUnique<T>(list: T[], value: T): void {
  if (!list.includes(value)) {
    list.push(value);
  }
}

function classifySingleEffect(
  effect: SkillEffectDefinition,
  index: number,
  categories: SkillEffectCategory[],
  reasons: string[]
): void {
  const prefix = `effects[${index}]`;

  if (
    effect.pendingRuntimeImplementation &&
    !IMPLEMENTED_RUNTIME_EFFECT_TYPES.has(effect.effectType)
  ) {
    addUnique(categories, 'PASSIVE_TRIGGERS');
    reasons.push(`${prefix}: marked pendingRuntimeImplementation (deferred).`);
  }

  switch (effect.effectType) {
    case 'DAMAGE': {
      if (effect.damageType === 'DAMAGE_OVER_TIME') {
        addUnique(categories, 'DAMAGE_OVER_TIME');
        reasons.push(`${prefix}: DAMAGE_OVER_TIME execution is deferred to Phase 04.4-D.`);
        return;
      }

      if (effect.damageType && effect.damageType !== 'DIRECT' && effect.damageType !== 'TRUE') {
        reasons.push(`${prefix}: unrecognized damageType "${String(effect.damageType)}".`);
        return;
      }

      if (!SUPPORTED_OFFENSIVE_TARGETS.has(effect.target)) {
        reasons.push(
          `${prefix}: unsupported DAMAGE target "${effect.target}" (offensive enemy targets only).`
        );
      }

      const hitCount = effect.hitCount ?? 1;
      if (!Number.isInteger(hitCount) || hitCount < 1) {
        reasons.push(`${prefix}: invalid hitCount (${String(effect.hitCount)}).`);
      } else if (hitCount > 1) {
        addUnique(categories, 'MULTI_HIT_DAMAGE');
      }

      if (MULTI_TARGET_TYPES.has(effect.target)) {
        addUnique(categories, 'MULTI_TARGET_DAMAGE');
      }

      if (
        typeof effect.perStackScalingMultiplier === 'number' &&
        effect.perStackScalingMultiplier > 0
      ) {
        addUnique(categories, 'PASSIVE_TRIGGERS');
        reasons.push(
          `${prefix}: stack-based scaling (${effect.stackMechanicName ?? 'stack'}) is not yet implemented.`
        );
      }
      if (
        typeof effect.perStackBonusFactor === 'number' &&
        effect.perStackBonusFactor > 0
      ) {
        addUnique(categories, 'PASSIVE_TRIGGERS');
        reasons.push(
          `${prefix}: conditional per-stack bonus factor (${effect.stackMechanicName ?? effect.statusEffectId ?? 'stack'}) is not yet implemented.`
        );
      }
      if (effect.consumesStacks) {
        addUnique(categories, 'PASSIVE_TRIGGERS');
        reasons.push(
          `${prefix}: stack consumption (${effect.stackMechanicName ?? effect.resourceId ?? 'stack'}) is not yet implemented.`
        );
      }
      if (effect.conditionalRequiredStatusId || effect.conditionalDamageBonusFraction) {
        addUnique(categories, 'DEBUFF');
        reasons.push(
          `${prefix}: conditional status-based damage modifier (${effect.conditionalRequiredStatusId ?? 'status'}) is not yet implemented.`
        );
      }
      if (effect.resourceId) {
        addUnique(categories, 'PASSIVE_TRIGGERS');
        reasons.push(
          `${prefix}: combat resource interaction (${effect.resourceId}) is not yet implemented.`
        );
      }

      if (
        !effect.scalingStat ||
        typeof effect.scalingMultiplier !== 'number' ||
        !Number.isFinite(effect.scalingMultiplier) ||
        effect.scalingMultiplier < 0
      ) {
        reasons.push(`${prefix}: missing valid scalingStat or scalingMultiplier for DAMAGE.`);
      }

      addUnique(categories, 'DIRECT_DAMAGE');
      return;
    }

    case 'HEAL': {
      addUnique(categories, 'HEALING');
      if (!SUPPORTED_ALLY_TARGETS.has(effect.target)) {
        reasons.push(
          `${prefix}: unsupported HEAL target "${effect.target}".`
        );
      }
      const hasScaling =
        Boolean(effect.scalingStat) &&
        typeof effect.scalingMultiplier === 'number' &&
        Number.isFinite(effect.scalingMultiplier) &&
        effect.scalingMultiplier >= 0;
      const hasFlat =
        typeof effect.flatValue === 'number' &&
        Number.isFinite(effect.flatValue) &&
        effect.flatValue > 0;
      if (!hasScaling && !hasFlat) {
        reasons.push(
          `${prefix}: missing valid scalingStat/scalingMultiplier or flatValue for HEAL.`
        );
      }
      return;
    }

    case 'SHIELD': {
      addUnique(categories, 'SHIELD');
      if (!SUPPORTED_ALLY_TARGETS.has(effect.target)) {
        reasons.push(
          `${prefix}: unsupported SHIELD target "${effect.target}".`
        );
      }
      const hasScaling =
        Boolean(effect.scalingStat) &&
        typeof effect.scalingMultiplier === 'number' &&
        Number.isFinite(effect.scalingMultiplier) &&
        effect.scalingMultiplier >= 0;
      const hasFlat =
        typeof effect.flatValue === 'number' &&
        Number.isFinite(effect.flatValue) &&
        effect.flatValue > 0;
      if (!hasScaling && !hasFlat) {
        reasons.push(
          `${prefix}: missing valid scalingStat/scalingMultiplier or flatValue for SHIELD.`
        );
      }
      if (
        effect.durationSeconds !== undefined &&
        effect.durationSeconds !== null &&
        (typeof effect.durationSeconds !== 'number' ||
          !Number.isFinite(effect.durationSeconds) ||
          effect.durationSeconds <= 0)
      ) {
        reasons.push(
          `${prefix}: invalid durationSeconds (${String(effect.durationSeconds)}) for SHIELD.`
        );
      }
      return;
    }

    case 'APPLY_BUFF':
    case 'MODIFY_STAT':
    case 'TEAM_AURA':
      addUnique(categories, 'BUFF');
      reasons.push(`${prefix}: ${effect.effectType} effect handler is deferred to Phase 04.4-D.`);
      return;

    case 'APPLY_DEBUFF': {
      const sid = effect.statusEffectId ?? '';
      if (DOT_STATUS_IDS.has(sid)) {
        addUnique(categories, 'DAMAGE_OVER_TIME');
        reasons.push(`${prefix}: APPLY_DEBUFF (${sid}) requires DAMAGE_OVER_TIME handler (deferred to Phase 04.4-D).`);
      } else if (CROWD_CONTROL_STATUS_IDS.has(sid)) {
        addUnique(categories, 'CROWD_CONTROL');
        reasons.push(`${prefix}: APPLY_DEBUFF (${sid}) requires CROWD_CONTROL handler (deferred to Phase 04.4-D).`);
      } else {
        addUnique(categories, 'DEBUFF');
        reasons.push(`${prefix}: APPLY_DEBUFF${sid ? ` (${sid})` : ''} effect handler is deferred to Phase 04.4-D.`);
      }
      return;
    }

    case 'CLEANSE':
    case 'DISPEL':
      addUnique(categories, 'DISPEL');
      reasons.push(`${prefix}: ${effect.effectType} effect handler is deferred.`);
      return;

    case 'ACTION_ADVANCE':
    case 'ACTION_DELAY':
    case 'MODIFY_COOLDOWN':
      addUnique(categories, 'ACTION_MANIPULATION');
      reasons.push(`${prefix}: ${effect.effectType} effect handler is deferred.`);
      return;

    case 'DEATH_PREVENTION': {
      addUnique(categories, 'SURVIVAL_EFFECTS');
      if (!SUPPORTED_ALLY_TARGETS.has(effect.target)) {
        reasons.push(
          `${prefix}: unsupported DEATH_PREVENTION target "${effect.target}".`
        );
      }
      return;
    }

    case 'SELF_REVIVE': {
      addUnique(categories, 'SURVIVAL_EFFECTS');
      if (effect.target !== 'SELF') {
        reasons.push(
          `${prefix}: SELF_REVIVE must target SELF (got "${effect.target}").`
        );
      }
      return;
    }

    case 'CONDITIONAL_EFFECT':
    case 'ADDITIONAL_ATTACK':
    case 'RESOURCE_GAIN':
    case 'RESOURCE_CONSUME':
      addUnique(categories, 'PASSIVE_TRIGGERS');
      reasons.push(
        `${prefix}: ${effect.effectType}${effect.resourceId ? ` (${effect.resourceId})` : ''}${effect.statusEffectId ? ` (${effect.statusEffectId})` : ''} is deferred.`
      );
      return;

    default: {
      const unknownType: string = String((effect as { effectType?: unknown }).effectType ?? 'UNKNOWN');
      reasons.push(`${prefix}: unrecognized effectType "${unknownType}".`);
    }
  }
}

function inferDamagePattern(skill: SkillDefinition): SkillDamagePattern | null {
  const dmgEffects = skill.effects.filter((e) => e.effectType === 'DAMAGE');
  const supportEffects = skill.effects.filter(
    (e) =>
      e.effectType === 'HEAL' ||
      e.effectType === 'SHIELD' ||
      e.effectType === 'DEATH_PREVENTION' ||
      e.effectType === 'SELF_REVIVE'
  );

  if (dmgEffects.length === 0) {
    return supportEffects.length > 0 ? 'support' : null;
  }

  if (supportEffects.length > 0) {
    return 'mixed';
  }

  const hasSplash =
    skill.secondaryTargetType === 'ALL_OTHER_ENEMIES' ||
    dmgEffects.some((e) => e.target === 'ALL_OTHER_ENEMIES');
  if (hasSplash) return 'splash';

  const primary = dmgEffects[0];
  if (primary.target === 'ALL_ENEMIES' || skill.targetType === 'ALL_ENEMIES') {
    return 'aoe';
  }

  if (
    primary.target === 'MULTIPLE_ENEMIES' ||
    skill.targetType === 'MULTIPLE_ENEMIES' ||
    (typeof skill.targeting?.targetCount === 'number' && skill.targeting.targetCount > 1)
  ) {
    return 'multi_target';
  }

  if (dmgEffects.some((e) => (e.hitCount ?? 1) > 1)) {
    return 'multi_hit';
  }

  return 'single';
}

/**
 * Classifies all effects of a SkillDefinition into the 13 canonical categories.
 * Strict policy: if ANY effect, modifier, or secondary effect is unsupported in
 * Phase 04.4-B, `supported` is `false`. Zero silent ignoring or partial execution.
 */
export function classifySkillEffects(skill: SkillDefinition): SkillEffectClassification {
  const categories: SkillEffectCategory[] = [];
  const reasons: string[] = [];

  if (skill.skillType === 'PASSIVE_SKILL') {
    addUnique(categories, 'PASSIVE_TRIGGERS');
    reasons.push('PASSIVE_SKILL execution is deferred to Phase 04.4-E.');
  }

  if (!Array.isArray(skill.effects) || skill.effects.length === 0) {
    reasons.push('Skill has no declared effects to execute.');
  } else {
    if (!SUPPORTED_SKILL_TARGETS.has(skill.targetType) && skill.skillType !== 'PASSIVE_SKILL') {
      reasons.push(
        `Skill targetType "${skill.targetType}" is unsupported in Phase 04.4-C.`
      );
    }

    const damageEffects = skill.effects.filter((e) => e.effectType === 'DAMAGE');
    if (damageEffects.length > 1) {
      const isPrimaryAndSplash =
        damageEffects.length === 2 &&
        damageEffects[0].target === 'SINGLE_ENEMY' &&
        damageEffects[1].target === 'ALL_OTHER_ENEMIES';
      if (!isPrimaryAndSplash) {
        reasons.push(
          `Skill contains ${damageEffects.length} separate DAMAGE effects in an unsupported combination.`
        );
      } else {
        addUnique(categories, 'MULTI_TARGET_DAMAGE');
      }
    }

    skill.effects.forEach((effect, idx) => {
      classifySingleEffect(effect, idx, categories, reasons);
    });
  }

  const unsupportedCategories = categories.filter(
    (cat) => !SKILL_EFFECT_HANDLER_REGISTRY[cat].supported
  );
  const allSupported = categories.every(
    (cat) => SKILL_EFFECT_HANDLER_REGISTRY[cat].supported
  );

  return Object.freeze({
    skillId: skill.skillId,
    skillType: skill.skillType,
    damagePattern: inferDamagePattern(skill),
    requiredCategories: Object.freeze(categories),
    supported:
      reasons.length === 0 &&
      unsupportedCategories.length === 0 &&
      categories.length > 0 &&
      allSupported,
    unsupportedCategories: Object.freeze(unsupportedCategories),
    unsupportedReasons: Object.freeze(reasons),
  });
}

// =============================================================================
// RESOLVED PARAMETER OVERLAY (NO DUPLICATED SKILL DEFINITIONS)
// =============================================================================

const ALLOWED_EFFECT_NUMERIC_OVERLAY_KEYS = new Set<string>([
  'scalingMultiplier',
  'flatValue',
  'bonusCritRatePoints',
  'defIgnorePercent',
  'activationProbability',
  'durationSeconds',
]);

/**
 * Projects `ResolvedSkillData.scaledParameters` onto a shallow copy of the
 * authoritative `SkillDefinition` so the existing Damage Engine receives final
 * Awakening + Skill Level scaled parameters without mutating `SKILL_BY_ID`.
 */
export function applyResolvedParametersToSkill(
  resolved: ResolvedSkillData
): SkillDefinition {
  const original = resolved.originalSkill;
  const clonedEffects = original.effects.map((eff) => ({ ...eff }));

  for (const [key, value] of Object.entries(resolved.scaledParameters)) {
    const match = /^effects\[(\d+)\]\.([a-zA-Z0-9_]+)$/.exec(key);
    if (!match) continue;
    const idx = Number(match[1]);
    const field = match[2];
    if (
      idx < 0 ||
      idx >= clonedEffects.length ||
      !ALLOWED_EFFECT_NUMERIC_OVERLAY_KEYS.has(field) ||
      typeof value !== 'number' ||
      !Number.isFinite(value)
    ) {
      continue;
    }
    (clonedEffects[idx] as Record<string, unknown>)[field] = value;
  }

  return {
    ...original,
    effects: clonedEffects,
  };
}

// =============================================================================
// EXTENSIBLE EFFECT HANDLER REGISTRY
// =============================================================================

export interface SkillEffectExecutionContext {
  readonly session: CombatSession;
  readonly caster: CombatUnit;
  readonly target: CombatUnit;
  readonly executionId: string;
  readonly actionId?: string;
  readonly sourceEffectKey?: string;
  readonly skillSlot: SkillSlotKey;
  readonly resolvedSkill: ResolvedSkillData;
  readonly projectedSkill: SkillDefinition;
  /** Index among DAMAGE effects in `projectedSkill.effects` (0 = primary, 1 = splash). */
  readonly damageEffectIndex?: number;
  /** Index inside `projectedSkill.effects` for HEAL / SHIELD / SURVIVAL handlers. */
  readonly effectIndex?: number;
  /** 1-based hit number for multi-hit attacks. */
  readonly hitIndex?: number;
  readonly randomSource?: CombatRandomSource;
  readonly forceCritical?: boolean;
  readonly forceBlock?: boolean;
}

export interface SkillEffectExecutionOutcome {
  readonly ok: true;
  readonly session: CombatSession;
  readonly damageResult?: DamageResult;
  readonly healResult?: HealingResult;
  readonly shieldResult?: ShieldResult;
  readonly deathPreventionResult?: DeathPreventionResult;
  readonly registeredSurvival?: 'death_prevention' | 'self_revive';
}

export interface SkillEffectExecutionFailure {
  readonly ok: false;
  readonly errorCode: string;
  readonly message: string;
}

export type SkillEffectHandlerResult =
  | SkillEffectExecutionOutcome
  | SkillEffectExecutionFailure;

export interface SkillEffectHandlerEntry {
  readonly category: SkillEffectCategory;
  readonly supported: boolean;
  readonly statusNote: string;
  readonly execute?: (ctx: SkillEffectExecutionContext) => SkillEffectHandlerResult;
}

function mapSlotToDamageSource(skillSlot: SkillSlotKey): DamageSource {
  switch (skillSlot) {
    case 'basicAttack':
      return 'basic';
    case 'activeSkill':
      return 'active';
    case 'ultimateSkill':
      return 'ultimate';
    default:
      return 'basic';
  }
}

function mapEffectDamageType(raw?: SkillEffectDefinition['damageType']): DamageType {
  if (raw === 'TRUE') return 'true';
  return 'direct';
}

/**
 * Shared authoritative Phase 04.4-B damage handler used by DIRECT_DAMAGE,
 * MULTI_HIT_DAMAGE, and MULTI_TARGET_DAMAGE (including AoE & Primary+Splash).
 *
 * Reuses Phase 04.3.2 `buildDamageRequestsFromSkill` + `calculateAndApplyDamage`
 * verbatim with zero duplicated formulas. Supports:
 *  - `damageType: 'DIRECT' | 'TRUE'`
 *  - Skill-specific `defIgnorePercent` (clamped 0..100% once in Damage Calculator)
 *  - Skill-specific `bonusCritRatePoints`
 *  - Independent `damageEffectIndex` (primary vs splash multiplier separation)
 *  - Equipment Penetration & Lifesteal intentionally NOT activated (Phase 04.4-F)
 */
function executeDamageStepHandler(
  ctx: SkillEffectExecutionContext
): SkillEffectHandlerResult {
  const effectIdx = Math.max(0, ctx.damageEffectIndex ?? 0);
  const hitIndex = Math.max(1, ctx.hitIndex ?? 1);

  const damageEffects = ctx.projectedSkill.effects.filter(
    (e) => e.effectType === 'DAMAGE'
  );
  const chosenEffect = damageEffects[effectIdx];
  if (!chosenEffect) {
    return {
      ok: false,
      errorCode: 'INVALID_DAMAGE_EFFECT_INDEX',
      message: `Skill "${ctx.projectedSkill.skillName}" lacks DAMAGE effect at index ${effectIdx}.`,
    };
  }

  const adapted = buildDamageRequestsFromSkill(
    ctx.projectedSkill,
    ctx.caster.battleUnitId,
    ctx.target.battleUnitId,
    { damageEffectIndex: effectIdx }
  );

  if (
    !adapted.hasDamagingEffect ||
    !adapted.multiHitRequest ||
    adapted.multiHitRequest.hits.length === 0
  ) {
    return {
      ok: false,
      errorCode: 'INVALID_DIRECT_DAMAGE_PLAN',
      message: `Skill "${ctx.projectedSkill.skillName}" could not produce a valid DAMAGE request.`,
    };
  }

  const resolvedDamageType = mapEffectDamageType(chosenEffect.damageType);
  const hitSpec = adapted.multiHitRequest.hits[0];

  const commit = calculateAndApplyDamage(
    ctx.session,
    {
      ...hitSpec,
      damageType: resolvedDamageType,
      // True Damage strictly bypasses DEF, Attribute, Critical, and Block in calculateDamage()
      canCritical: resolvedDamageType === 'true' ? false : hitSpec.canCritical,
      canBlock: resolvedDamageType === 'true' ? false : hitSpec.canBlock,
      defensePenetration: resolvedDamageType === 'true' ? 0 : hitSpec.defensePenetration,
      attackerBattleUnitId: ctx.caster.battleUnitId,
      targetBattleUnitId: ctx.target.battleUnitId,
      skillId: ctx.projectedSkill.skillId,
      abilityExecutionId: ctx.executionId,
      damageSource: mapSlotToDamageSource(ctx.skillSlot),
      hitIndex,
      forceCritical: resolvedDamageType === 'true' ? false : ctx.forceCritical,
      forceBlock: resolvedDamageType === 'true' ? false : ctx.forceBlock,
    },
    {
      randomSource: ctx.randomSource,
    }
  );

  if (!commit.ok) {
    return {
      ok: false,
      errorCode: commit.errorCode,
      message: commit.message,
    };
  }

  return {
    ok: true,
    session: commit.data.session,
    damageResult: commit.data.result,
  };
}

function executeHealStepHandler(
  ctx: SkillEffectExecutionContext
): SkillEffectHandlerResult {
  const effectIdx = Math.max(0, ctx.effectIndex ?? 0);
  const effect = ctx.projectedSkill.effects[effectIdx];
  if (!effect || effect.effectType !== 'HEAL') {
    return {
      ok: false,
      errorCode: 'INVALID_HEAL_EFFECT_INDEX',
      message: `Skill "${ctx.projectedSkill.skillName}" lacks HEAL effect at index ${effectIdx}.`,
    };
  }
  const sourceEffectKey =
    ctx.sourceEffectKey ??
    `${ctx.executionId}:heal:e${effectIdx}:${ctx.target.battleUnitId}`;
  const applied = applyHealingToUnit(ctx.session, {
    casterBattleUnitId: ctx.caster.battleUnitId,
    targetBattleUnitId: ctx.target.battleUnitId,
    effect,
    skillId: ctx.projectedSkill.skillId,
    actionId: ctx.actionId,
    sourceEffectKey,
    resolvedSkill: ctx.resolvedSkill,
    applyHealingBonus: true,
  });
  return {
    ok: true,
    session: applied.session,
    healResult: applied.result,
  };
}

function executeShieldStepHandler(
  ctx: SkillEffectExecutionContext
): SkillEffectHandlerResult {
  const effectIdx = Math.max(0, ctx.effectIndex ?? 0);
  const effect = ctx.projectedSkill.effects[effectIdx];
  if (!effect || effect.effectType !== 'SHIELD') {
    return {
      ok: false,
      errorCode: 'INVALID_SHIELD_EFFECT_INDEX',
      message: `Skill "${ctx.projectedSkill.skillName}" lacks SHIELD effect at index ${effectIdx}.`,
    };
  }
  const sourceEffectKey =
    ctx.sourceEffectKey ??
    `${ctx.executionId}:shield:e${effectIdx}:${ctx.target.battleUnitId}`;
  const applied = applyShieldToUnit(ctx.session, {
    casterBattleUnitId: ctx.caster.battleUnitId,
    targetBattleUnitId: ctx.target.battleUnitId,
    effect,
    skillId: ctx.projectedSkill.skillId,
    actionId: ctx.actionId,
    sourceEffectKey,
  });
  return {
    ok: true,
    session: applied.session,
    shieldResult: applied.result,
  };
}

function executeSurvivalStepHandler(
  ctx: SkillEffectExecutionContext
): SkillEffectHandlerResult {
  const effectIdx = Math.max(0, ctx.effectIndex ?? 0);
  const effect = ctx.projectedSkill.effects[effectIdx];
  if (!effect || (effect.effectType !== 'DEATH_PREVENTION' && effect.effectType !== 'SELF_REVIVE')) {
    return {
      ok: false,
      errorCode: 'INVALID_SURVIVAL_EFFECT_INDEX',
      message: `Skill "${ctx.projectedSkill.skillName}" lacks survival effect at index ${effectIdx}.`,
    };
  }
  const sourceEffectKey =
    ctx.sourceEffectKey ??
    `${ctx.executionId}:survival:e${effectIdx}:${ctx.target.battleUnitId}`;

  if (effect.effectType === 'DEATH_PREVENTION') {
    const rules = effect.deathPreventionRules;
    const next = registerDeathPreventionCharge(ctx.session, {
      chargeId: `dp_${ctx.projectedSkill.skillId}_${ctx.caster.battleUnitId}_${effectIdx}`,
      sourceBattleUnitId: ctx.caster.battleUnitId,
      sourceSkillId: ctx.projectedSkill.skillId,
      sourceEffectKey,
      sharedTeamScope: rules?.sharedTeamScope ?? effect.target === 'ALL_ALLIES',
      protectedSide: ctx.caster.side,
      protectedBattleUnitId:
        effect.target === 'ALL_ALLIES' ? null : ctx.target.battleUnitId,
      requiresSourceAlive: rules?.requiresSourceAlive ?? Boolean(effect.auraSourceBound),
      protectsCaster: rules?.protectsCaster ?? (effect.includeCaster !== false),
      minimumHpOnSave: rules?.minimumHpOnSave ?? 1,
      postSaveHealFraction:
        rules?.postSaveHealMaxHpFraction ?? effect.scalingMultiplier ?? 0,
      healScalingSource:
        rules?.healScalingSource === 'RECIPIENT_MAX_HP' ||
        effect.scalingSource === 'RECIPIENT_MAX_HP'
          ? 'RECIPIENT_MAX_HP'
          : effect.scalingSource === 'CASTER_MAX_HP'
            ? 'CASTER_MAX_HP'
            : 'NONE',
      remainingActivations: rules?.maxActivationsPerBattle ?? 1,
      maxActivations: rules?.maxActivationsPerBattle ?? 1,
      grantsInvincibility: false,
      grantsStatusImmunity: false,
    });
    return {
      ok: true,
      session: next,
      registeredSurvival: 'death_prevention',
    };
  }

  const rules = effect.selfReviveRules;
  const next = registerReviveCharge(ctx.session, ctx.caster.battleUnitId, {
    chargeId: `rev_${ctx.projectedSkill.skillId}_${ctx.caster.battleUnitId}_${effectIdx}`,
    sourceBattleUnitId: ctx.caster.battleUnitId,
    sourceSkillId: ctx.projectedSkill.skillId,
    sourceEffectKey,
    scope: 'SELF_ONLY',
    restoresHpFraction:
      rules?.restoresHpFractionOfMaxHp ?? effect.scalingMultiplier ?? 0.3,
    healScalingSource:
      (rules?.healScalingSource as string | undefined) === 'RECIPIENT_MAX_HP'
        ? 'RECIPIENT_MAX_HP'
        : 'CASTER_MAX_HP',
    clearsExistingShields: rules?.clearsExistingShields ?? true,
    removesRemovableStatuses: rules?.removesRemovableBuffsAndDebuffs ?? true,
    resetsActionTimerToFullInterval: rules?.resetsActionTimerToFullInterval ?? true,
    preservesCooldowns:
      (rules?.preservesActiveSkillCooldown ?? true) &&
      (rules?.preservesUltimateSkillCooldown ?? true),
    remainingActivations: rules?.maxActivationsPerBattle ?? 1,
    maxActivations: rules?.maxActivationsPerBattle ?? 1,
  });
  return {
    ok: true,
    session: next,
    registeredSurvival: 'self_revive',
  };
}

/**
 * Single centralized Effect Handler Registry covering all 13 categories.
 * Phase 04.4-C enables DIRECT_DAMAGE, MULTI_HIT_DAMAGE, MULTI_TARGET_DAMAGE,
 * HEALING, SHIELD, and SURVIVAL_EFFECTS.
 */
export const SKILL_EFFECT_HANDLER_REGISTRY: Readonly<
  Record<SkillEffectCategory, SkillEffectHandlerEntry>
> = Object.freeze({
  DIRECT_DAMAGE: Object.freeze({
    category: 'DIRECT_DAMAGE',
    supported: true,
    statusNote:
      'Implemented (Phase 04.4-A/B): single-target direct damage, skill-specific DEF Ignore, and TRUE damage via Damage Engine.',
    execute: executeDamageStepHandler,
  }),
  MULTI_HIT_DAMAGE: Object.freeze({
    category: 'MULTI_HIT_DAMAGE',
    supported: true,
    statusNote:
      'Implemented (Phase 04.4-B): sequential scheduler-driven per-hit execution with independent Crit/Block and defeat cancellation.',
    execute: executeDamageStepHandler,
  }),
  MULTI_TARGET_DAMAGE: Object.freeze({
    category: 'MULTI_TARGET_DAMAGE',
    supported: true,
    statusNote:
      'Implemented (Phase 04.4-B): double/triple target, AoE ALL_ENEMIES (Taunt-bypass), and primary + splash via Target Resolver.',
    execute: executeDamageStepHandler,
  }),
  HEALING: Object.freeze({
    category: 'HEALING',
    supported: true,
    statusNote:
      'Implemented (Phase 04.4-C): ATK/MAX_HP/LOST_HP/FLAT & conditional healing, Healing Bonus, overheal tracking, no-revive guard.',
    execute: executeHealStepHandler,
  }),
  SHIELD: Object.freeze({
    category: 'SHIELD',
    supported: true,
    statusNote:
      'Implemented (Phase 04.4-C): battle-only Shield instances, stacking/refresh rules, simulation-clock expiration, break & absorption events.',
    execute: executeShieldStepHandler,
  }),
  BUFF: Object.freeze({
    category: 'BUFF',
    supported: false,
    statusNote: 'Registered interface only — deferred to Phase 04.4-D.',
  }),
  DEBUFF: Object.freeze({
    category: 'DEBUFF',
    supported: false,
    statusNote: 'Registered interface only — deferred to Phase 04.4-D.',
  }),
  DAMAGE_OVER_TIME: Object.freeze({
    category: 'DAMAGE_OVER_TIME',
    supported: false,
    statusNote: 'Registered interface only — deferred to Phase 04.4-D.',
  }),
  DISPEL: Object.freeze({
    category: 'DISPEL',
    supported: false,
    statusNote: 'Registered interface only — deferred beyond Phase 04.4-C.',
  }),
  CROWD_CONTROL: Object.freeze({
    category: 'CROWD_CONTROL',
    supported: false,
    statusNote: 'Registered interface only — deferred to Phase 04.4-D.',
  }),
  ACTION_MANIPULATION: Object.freeze({
    category: 'ACTION_MANIPULATION',
    supported: false,
    statusNote: 'Registered interface only — deferred beyond Phase 04.4-C.',
  }),
  PASSIVE_TRIGGERS: Object.freeze({
    category: 'PASSIVE_TRIGGERS',
    supported: false,
    statusNote: 'Registered interface only — deferred to Phase 04.4-E.',
  }),
  SURVIVAL_EFFECTS: Object.freeze({
    category: 'SURVIVAL_EFFECTS',
    supported: true,
    statusNote:
      'Implemented (Phase 04.4-C): Minimum HP Protection, Death Prevention, Self-Revive, and Active Revival handlers. Passive triggers deferred to Phase 04.4-E.',
    execute: executeSurvivalStepHandler,
  }),
});
