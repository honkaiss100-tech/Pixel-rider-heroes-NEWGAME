/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.3.2 Pure Damage Calculation Engine
 *
 * Strictly pure mathematical calculations:
 *   - ZERO CombatSession / CombatUnit state mutation
 *   - ZERO permanent Rider / Skill / Roster data mutation
 *   - Fixed damage calculation (no random raw damage variance)
 *   - Supports ATK, DEF, Max HP, Hybrid Scaling, and Flat Damage
 *   - Diminishing-returns Defense + temporary Defense Penetration
 *   - Independent Critical Hit & Block with injectable RNG
 *   - Direct Damage, Damage Over Time, and True Damage
 *   - Multi-Hit preview & Skill Database adapter
 */

import {
  clampHp,
  clampShield,
  getUnitCurrentHp,
  getUnitCurrentShield,
  getUnitMaxHp,
} from '../../combatState';
import type { CombatStats, CombatUnit } from '../../combatState';
import type { SkillDefinition, SkillScalingStat } from '../../skillDatabase';
import {
  DAMAGE_CONFIG,
  clampNumber,
  isValidFiniteNumber,
  normalizeCombatStatsToRatios,
  percentPointsToDecimal,
} from './damageConfig';
import { resolveCriticalAndBlock } from './criticalBlockResolver';
import { resolveDamageModifiers } from './damageModifierResolver';
import { isValidAttributeOrNull, resolveAttributeRelationship } from './elementResolver';
import type {
  CombatFeedbackCategory,
  CombatRandomSource,
  DamageEngineOutcome,
  DamageModifier,
  DamageRequest,
  DamageResult,
  DamageSource,
  DamageType,
  DamageUnitSnapshot,
  MultiHitDamageRequest,
  MultiHitDamageResult,
  ScalingComponent,
  ScalingStatSource,
} from './damageTypes';

const VALID_DAMAGE_TYPES = new Set<DamageType>(['direct', 'damageOverTime', 'true']);
const VALID_DAMAGE_SOURCES = new Set<DamageSource>([
  'basic',
  'active',
  'ultimate',
  'passive',
  'statusEffect',
]);
const VALID_SCALING_STATS = new Set<ScalingStatSource>(['ATK', 'DEF', 'MAX_HP']);

let calculationSequence = 0;

export function createDamageCalculationId(): string {
  calculationSequence += 1;
  return `dmgcalc_${Date.now().toString(36)}_${String(calculationSequence).padStart(4, '0')}`;
}

export function createAbilityExecutionId(prefix = 'abil'): string {
  calculationSequence += 1;
  return `${prefix}_${Date.now().toString(36)}_${String(calculationSequence).padStart(4, '0')}`;
}

export function createDamageUnitSnapshot(unit: CombatUnit): DamageUnitSnapshot {
  return {
    battleUnitId: unit.battleUnitId,
    side: unit.side,
    attribute: unit.attribute ?? unit.element,
    element: unit.attribute ?? unit.element,
    effectiveStats: unit.effectiveStats,
    maxHp: getUnitMaxHp(unit),
    currentHp: getUnitCurrentHp(unit),
    currentShield: getUnitCurrentShield(unit),
    lifeState: unit.lifeState,
  };
}

export interface DamageApplicationPreview {
  readonly shieldBefore: number;
  readonly shieldAbsorbed: number;
  readonly shieldAfter: number;
  readonly hpBefore: number;
  readonly actualHpLoss: number;
  readonly hpAfter: number;
  readonly overkillDamage: number;
  readonly targetDefeated: boolean;
}

/**
 * Pure resolution of Shield absorption, actual HP loss, Overkill, and resulting Life State.
 */
export function resolveDamageApplicationPreview(input: {
  readonly finalDamage: number;
  readonly targetCurrentHp: number;
  readonly targetShield: number;
}): DamageEngineOutcome<DamageApplicationPreview> {
  const { finalDamage, targetCurrentHp, targetShield } = input;
  if (!isValidFiniteNumber(finalDamage) || finalDamage < 0) {
    return {
      ok: false,
      errorCode: 'INVALID_SCALING',
      message: `Invalid finalDamage (${String(finalDamage)}). Must be finite and >= 0.`,
    };
  }
  if (!isValidFiniteNumber(targetCurrentHp) || targetCurrentHp < 0) {
    return {
      ok: false,
      errorCode: 'INVALID_HP',
      message: `Invalid targetCurrentHp (${String(targetCurrentHp)}). Must be finite and >= 0.`,
    };
  }
  if (!isValidFiniteNumber(targetShield) || targetShield < 0) {
    return {
      ok: false,
      errorCode: 'INVALID_SHIELD',
      message: `Invalid targetShield (${String(targetShield)}). Must be finite and >= 0.`,
    };
  }

  const shieldBefore = Math.round(targetShield);
  const hpBefore = Math.round(targetCurrentHp);
  const shieldAbsorbed = Math.min(shieldBefore, finalDamage);
  const shieldAfter = Math.max(0, shieldBefore - shieldAbsorbed);
  const remainingDamage = Math.max(0, finalDamage - shieldAbsorbed);
  const actualHpLoss = Math.min(hpBefore, remainingDamage);
  const hpAfter = Math.max(0, hpBefore - actualHpLoss);
  const overkillDamage = Math.max(0, finalDamage - shieldAbsorbed - actualHpLoss);
  const targetDefeated = hpAfter <= 0;

  return {
    ok: true,
    data: {
      shieldBefore,
      shieldAbsorbed,
      shieldAfter,
      hpBefore,
      actualHpLoss,
      hpAfter,
      overkillDamage,
      targetDefeated,
    },
  };
}

export function deriveCombatFeedbackCategories(params: {
  readonly damageType: DamageType;
  readonly isCritical: boolean;
  readonly isBlocked: boolean;
  readonly elementRelationship: 'advantage' | 'neutral' | 'disadvantage';
  readonly shieldAbsorbed: number;
  readonly targetDefeated: boolean;
}): CombatFeedbackCategory[] {
  const categories: CombatFeedbackCategory[] = [];

  if (params.damageType === 'true') {
    categories.push('TRUE_DAMAGE');
  } else if (params.damageType === 'damageOverTime') {
    categories.push('DAMAGE_OVER_TIME');
  } else if (params.isCritical && params.isBlocked) {
    categories.push('CRITICAL_AND_BLOCK');
  } else if (params.isCritical) {
    categories.push('CRITICAL_HIT');
  } else if (params.isBlocked) {
    categories.push('BLOCK');
  } else {
    categories.push('NORMAL_DAMAGE');
  }

  if (params.elementRelationship === 'advantage') {
    categories.push('ATTRIBUTE_ADVANTAGE');
    categories.push('ELEMENT_ADVANTAGE');
  } else if (params.elementRelationship === 'disadvantage') {
    categories.push('ATTRIBUTE_DISADVANTAGE');
    categories.push('ELEMENT_DISADVANTAGE');
  }

  if (params.shieldAbsorbed > 0) {
    categories.push('SHIELD_ABSORPTION');
  }

  if (params.targetDefeated) {
    categories.push('DEFEATED');
  }

  return categories;
}

function validateStatsForDamage(
  stats: CombatStats | null | undefined,
  label: string
): DamageEngineOutcome<true> {
  if (!stats || typeof stats !== 'object') {
    return {
      ok: false,
      errorCode: 'INVALID_STAT',
      message: `${label}: Missing effective statistics.`,
    };
  }
  const requiredKeys: (keyof CombatStats)[] = [
    'hp',
    'attack',
    'defense',
    'criticalRate',
    'criticalDamage',
    'blockRate',
  ];
  for (const key of requiredKeys) {
    const val = stats[key];
    if (!isValidFiniteNumber(val) || val < 0) {
      return {
        ok: false,
        errorCode: 'INVALID_STAT',
        message: `${label}: Invalid ${key} (${String(val)}). Must be finite and >= 0.`,
      };
    }
  }
  if (stats.hp <= 0) {
    return {
      ok: false,
      errorCode: 'INVALID_HP',
      message: `${label}: Max HP (${stats.hp}) must be > 0.`,
    };
  }
  return { ok: true, data: true };
}

function resolveStatValueForScaling(
  stats: CombatStats,
  stat: ScalingStatSource
): number {
  switch (stat) {
    case 'ATK':
      return stats.attack;
    case 'DEF':
      return stats.defense;
    case 'MAX_HP':
      return stats.hp;
  }
}

export interface CalculateDamageOptions {
  readonly randomSource?: CombatRandomSource;
  /** Skip alive check ONLY for pure hypothetical preview / validation calculators. */
  readonly allowDefeatedTargetForPreview?: boolean;
}

/**
 * Pure Damage Calculator:
 * Validates inputs, executes the 15-stage formula without intermediate rounding,
 * and returns a structured DamageResult without mutating any state.
 */
export function calculateDamage(
  attacker: DamageUnitSnapshot,
  target: DamageUnitSnapshot,
  request: DamageRequest,
  options?: CalculateDamageOptions
): DamageEngineOutcome<DamageResult> {
  if (!attacker || !attacker.battleUnitId) {
    return {
      ok: false,
      errorCode: 'MISSING_ATTACKER',
      message: 'Attacker snapshot is missing.',
    };
  }
  if (!target || !target.battleUnitId) {
    return {
      ok: false,
      errorCode: 'MISSING_TARGET',
      message: 'Target snapshot is missing.',
    };
  }
  if (!request || typeof request !== 'object') {
    return {
      ok: false,
      errorCode: 'INVALID_SCALING',
      message: 'DamageRequest is missing.',
    };
  }
  if (!VALID_DAMAGE_TYPES.has(request.damageType)) {
    return {
      ok: false,
      errorCode: 'INVALID_DAMAGE_TYPE',
      message: `Unknown damageType "${String(request.damageType)}".`,
    };
  }
  if (!VALID_DAMAGE_SOURCES.has(request.damageSource)) {
    return {
      ok: false,
      errorCode: 'INVALID_DAMAGE_SOURCE',
      message: `Unknown damageSource "${String(request.damageSource)}".`,
    };
  }

  // Normal attacks must not target allied units (no Friendly Fire).
  if (
    request.damageSource !== 'statusEffect' &&
    attacker.side &&
    target.side &&
    attacker.side === target.side
  ) {
    return {
      ok: false,
      errorCode: 'FRIENDLY_FIRE_BLOCKED',
      message: 'Allied units cannot be targeted by normal damage requests.',
    };
  }

  const resolvedAttackerAttribute = attacker.attribute !== undefined ? attacker.attribute : attacker.element;
  const resolvedTargetAttribute = target.attribute !== undefined ? target.attribute : target.element;
  if (!isValidAttributeOrNull(resolvedAttackerAttribute)) {
    return {
      ok: false,
      errorCode: 'INVALID_ATTRIBUTE',
      message: `Unknown attacker attribute "${String(resolvedAttackerAttribute)}".`,
    };
  }
  if (!isValidAttributeOrNull(resolvedTargetAttribute)) {
    return {
      ok: false,
      errorCode: 'INVALID_ATTRIBUTE',
      message: `Unknown target attribute "${String(resolvedTargetAttribute)}".`,
    };
  }

  const attackerStatsCheck = validateStatsForDamage(attacker.effectiveStats, 'Attacker');
  if (!attackerStatsCheck.ok) return attackerStatsCheck;
  const targetStatsCheck = validateStatsForDamage(target.effectiveStats, 'Target');
  if (!targetStatsCheck.ok) return targetStatsCheck;

  if (!isValidFiniteNumber(target.maxHp) || target.maxHp <= 0) {
    return {
      ok: false,
      errorCode: 'INVALID_HP',
      message: `Target maxHp (${String(target.maxHp)}) must be finite and > 0.`,
    };
  }
  if (
    !isValidFiniteNumber(target.currentHp) ||
    target.currentHp < 0 ||
    target.currentHp > target.maxHp
  ) {
    return {
      ok: false,
      errorCode: 'INVALID_HP',
      message: `Target currentHp (${String(target.currentHp)}) is out of valid bounds [0, ${target.maxHp}].`,
    };
  }
  if (!isValidFiniteNumber(target.currentShield) || target.currentShield < 0) {
    return {
      ok: false,
      errorCode: 'INVALID_SHIELD',
      message: `Target currentShield (${String(target.currentShield)}) must be finite and >= 0.`,
    };
  }

  if (
    !options?.allowDefeatedTargetForPreview &&
    (target.lifeState === 'defeated' || target.currentHp <= 0)
  ) {
    return {
      ok: false,
      errorCode: 'TARGET_DEFEATED',
      message: `Target "${target.battleUnitId}" is already defeated.`,
    };
  }

  if (!Array.isArray(request.scalingComponents)) {
    return {
      ok: false,
      errorCode: 'INVALID_SCALING',
      message: 'scalingComponents must be an array.',
    };
  }

  const hasFlatDamage = request.flatDamage !== undefined;
  if (request.scalingComponents.length === 0 && !hasFlatDamage) {
    return {
      ok: false,
      errorCode: 'INVALID_SCALING',
      message: 'DamageRequest requires at least one scalingComponent or explicit flatDamage.',
    };
  }

  let scaledSum = 0;
  for (let i = 0; i < request.scalingComponents.length; i += 1) {
    const comp = request.scalingComponents[i];
    if (!comp || !VALID_SCALING_STATS.has(comp.stat)) {
      return {
        ok: false,
        errorCode: 'INVALID_SCALING',
        message: `Invalid scaling stat at index ${i}: "${String(comp?.stat)}".`,
      };
    }
    if (!isValidFiniteNumber(comp.multiplier) || comp.multiplier < 0) {
      return {
        ok: false,
        errorCode: 'INVALID_SCALING',
        message: `Invalid scaling multiplier at index ${i}: ${String(comp.multiplier)}.`,
      };
    }
    const statValue = resolveStatValueForScaling(attacker.effectiveStats, comp.stat);
    scaledSum += statValue * comp.multiplier;
  }

  const flatDamage = request.flatDamage ?? 0;
  if (!isValidFiniteNumber(flatDamage) || flatDamage < 0) {
    return {
      ok: false,
      errorCode: 'INVALID_SCALING',
      message: `Invalid flatDamage (${String(flatDamage)}). Must be finite and >= 0.`,
    };
  }

  const rawDamage = scaledSum + flatDamage;
  if (!isValidFiniteNumber(rawDamage) || rawDamage < 0) {
    return {
      ok: false,
      errorCode: 'INVALID_SCALING',
      message: `Computed rawDamage (${String(rawDamage)}) is invalid.`,
    };
  }

  const rawDefPen = request.defensePenetration ?? 0;
  if (!isValidFiniteNumber(rawDefPen)) {
    return {
      ok: false,
      errorCode: 'INVALID_PERCENTAGE',
      message: `Invalid defensePenetration (${String(rawDefPen)}).`,
    };
  }

  // Stage 4–5: Defense Penetration & Defense Multiplier
  const targetDefense = Math.max(0, target.effectiveStats.defense);
  let defensePenetration = 0;
  let effectiveDefense = 0;
  let defenseMultiplier = 1.0;

  if (request.damageType === 'true') {
    defensePenetration = 0;
    effectiveDefense = 0;
    defenseMultiplier = 1.0;
  } else {
    const defPenEnabled =
      request.damageType === 'direct' || request.enableDefPenForDot === true;
    defensePenetration = defPenEnabled ? clampNumber(rawDefPen, 0, 1) : 0;
    effectiveDefense = targetDefense * (1 - defensePenetration);
    defenseMultiplier =
      DAMAGE_CONFIG.defenseConstant /
      (DAMAGE_CONFIG.defenseConstant + effectiveDefense);
  }

  // Stage 6: Attribute Relationship (single centralized 5×5 matrix lookup)
  const elementResolution = resolveAttributeRelationship(
    resolvedAttackerAttribute,
    resolvedTargetAttribute,
    request.damageType,
    {
      enableAttributeForDot: request.enableAttributeForDot,
      enableElementForDot: request.enableElementForDot,
    }
  );

  // Stage 7–8: Independent Critical Hit & Block
  const attackerRatios = normalizeCombatStatsToRatios(attacker.effectiveStats);
  const targetRatios = normalizeCombatStatsToRatios(target.effectiveStats);

  const critBlockResult = resolveCriticalAndBlock({
    damageType: request.damageType,
    baseCritRate: attackerRatios.criticalRate,
    criticalRateBonus: request.criticalRateBonus ?? 0,
    baseCritDamage: attackerRatios.criticalDamage,
    criticalDamageBonus: request.criticalDamageBonus ?? 0,
    targetBlockRate: targetRatios.blockRate,
    canCritical: request.canCritical,
    canBlock: request.canBlock,
    forceCritical: request.forceCritical,
    forceBlock: request.forceBlock,
    randomSource: options?.randomSource,
  });

  if (!critBlockResult.ok) {
    return {
      ok: false,
      errorCode: 'INVALID_RANDOM_VALUE',
      message: critBlockResult.message,
    };
  }

  // Stage 9: Damage Modifiers
  const modifierResolution = resolveDamageModifiers(
    request.modifiers,
    request.damageType
  );
  if (!modifierResolution.ok) {
    return {
      ok: false,
      errorCode: 'INVALID_MODIFIER',
      message: modifierResolution.message,
    };
  }

  // Stage 10–11: Unrounded Product, Single Rounding & Minimum Positive Damage
  const unroundedDamage =
    rawDamage *
    defenseMultiplier *
    elementResolution.elementMultiplier *
    critBlockResult.criticalMultiplier *
    critBlockResult.blockMultiplier *
    modifierResolution.breakdown.combinedMultiplier;

  if (!isValidFiniteNumber(unroundedDamage) || unroundedDamage < 0) {
    return {
      ok: false,
      errorCode: 'INVALID_SCALING',
      message: 'Final calculated damage is non-finite or negative.',
    };
  }

  let calculatedDamage = 0;
  if (rawDamage === 0 || unroundedDamage === 0) {
    // Explicit zero-damage requests or valid 100% reduction remain 0.
    calculatedDamage = 0;
  } else {
    calculatedDamage = Math.max(
      DAMAGE_CONFIG.minimumPositiveDamage,
      Math.round(unroundedDamage)
    );
  }

  // Stage 12–15: Shield Absorption, Actual HP Loss, Overkill & Life State Preview
  const appPreview = resolveDamageApplicationPreview({
    finalDamage: calculatedDamage,
    targetCurrentHp: target.currentHp,
    targetShield: target.currentShield,
  });
  if (!appPreview.ok) {
    return appPreview;
  }

  const feedbackCategories = deriveCombatFeedbackCategories({
    damageType: request.damageType,
    isCritical: critBlockResult.isCritical,
    isBlocked: critBlockResult.isBlocked,
    elementRelationship: elementResolution.elementRelationship,
    shieldAbsorbed: appPreview.data.shieldAbsorbed,
    targetDefeated: appPreview.data.targetDefeated,
  });

  return {
    ok: true,
    data: {
      calculationId: createDamageCalculationId(),
      attackerBattleUnitId: attacker.battleUnitId,
      targetBattleUnitId: target.battleUnitId,
      abilityExecutionId: request.abilityExecutionId,
      skillId: request.skillId,
      damageType: request.damageType,
      damageSource: request.damageSource,
      hitIndex: request.hitIndex ?? 0,
      rawDamage,
      targetDefense,
      defensePenetration,
      effectiveDefense,
      defenseMultiplier,
      attackerAttribute: resolvedAttackerAttribute,
      targetAttribute: resolvedTargetAttribute,
      attributeMultiplier: elementResolution.attributeMultiplier,
      attributeRelationship: elementResolution.attributeRelationship,
      attackerElement: resolvedAttackerAttribute,
      targetElement: resolvedTargetAttribute,
      elementMultiplier: elementResolution.attributeMultiplier,
      elementRelationship: elementResolution.attributeRelationship,
      effectiveCritRate: critBlockResult.effectiveCritRate,
      effectiveCritDamage: critBlockResult.effectiveCritDamage,
      isCritical: critBlockResult.isCritical,
      criticalMultiplier: critBlockResult.criticalMultiplier,
      effectiveBlockRate: critBlockResult.effectiveBlockRate,
      isBlocked: critBlockResult.isBlocked,
      blockMultiplier: critBlockResult.blockMultiplier,
      damageModifierMultiplier: modifierResolution.breakdown.combinedMultiplier,
      modifierBreakdown: modifierResolution.breakdown,
      unroundedDamage,
      calculatedDamage,
      displayDamage: calculatedDamage,
      shieldBefore: appPreview.data.shieldBefore,
      shieldAbsorbed: appPreview.data.shieldAbsorbed,
      shieldAfter: appPreview.data.shieldAfter,
      hpBefore: appPreview.data.hpBefore,
      actualHpLoss: appPreview.data.actualHpLoss,
      hpAfter: appPreview.data.hpAfter,
      overkillDamage: appPreview.data.overkillDamage,
      targetDefeated: appPreview.data.targetDefeated,
      feedbackCategories,
    },
  };
}

/**
 * Pure Multi-Hit Damage Preview:
 * Processes Hits sequentially against an updated temporary target snapshot.
 * Stops creating damage events if the target reaches 0 HP early.
 * Preserves one abilityExecutionId across every Hit.
 */
export function calculateMultiHitDamagePreview(
  attacker: DamageUnitSnapshot,
  target: DamageUnitSnapshot,
  multiRequest: MultiHitDamageRequest,
  options?: CalculateDamageOptions
): DamageEngineOutcome<MultiHitDamageResult> {
  if (!Array.isArray(multiRequest.hits) || multiRequest.hits.length === 0) {
    return {
      ok: false,
      errorCode: 'INVALID_HIT_COUNT',
      message: 'MultiHitDamageRequest requires at least 1 hit.',
    };
  }

  const executionId =
    multiRequest.abilityExecutionId ?? createAbilityExecutionId('multihit');

  let runningTarget: DamageUnitSnapshot = {
    ...target,
    currentHp: clampHp(target.currentHp, target.maxHp),
    currentShield: clampShield(target.currentShield),
  };

  const initialHp = runningTarget.currentHp;
  const initialShield = runningTarget.currentShield;
  const hits: DamageResult[] = [];
  let skippedHits = 0;

  for (let i = 0; i < multiRequest.hits.length; i += 1) {
    if (runningTarget.currentHp <= 0 || runningTarget.lifeState === 'defeated') {
      if (i === 0) {
        return {
          ok: false,
          errorCode: 'TARGET_DEFEATED',
          message: `Target "${target.battleUnitId}" is already defeated.`,
        };
      }
      skippedHits += multiRequest.hits.length - i;
      break;
    }

    const hitSpec = multiRequest.hits[i];
    const hitOutcome = calculateDamage(
      attacker,
      runningTarget,
      {
        ...hitSpec,
        attackerBattleUnitId: multiRequest.attackerBattleUnitId,
        targetBattleUnitId: multiRequest.targetBattleUnitId,
        skillId: multiRequest.skillId,
        abilityExecutionId: executionId,
        damageSource: multiRequest.damageSource,
        hitIndex: i + 1,
      },
      options
    );

    if (!hitOutcome.ok) {
      return hitOutcome;
    }

    const res = hitOutcome.data;
    hits.push(res);

    runningTarget = {
      ...runningTarget,
      currentHp: res.hpAfter,
      currentShield: res.shieldAfter,
      lifeState: res.targetDefeated ? 'defeated' : 'alive',
    };
  }

  return {
    ok: true,
    data: {
      abilityExecutionId: executionId,
      attackerBattleUnitId: multiRequest.attackerBattleUnitId,
      targetBattleUnitId: multiRequest.targetBattleUnitId,
      skillId: multiRequest.skillId,
      hits,
      skippedHits,
      totalCalculatedDamage: hits.reduce((acc, h) => acc + h.calculatedDamage, 0),
      totalDisplayDamage: hits.reduce((acc, h) => acc + h.displayDamage, 0),
      totalShieldAbsorbed: hits.reduce((acc, h) => acc + h.shieldAbsorbed, 0),
      totalActualHpLoss: hits.reduce((acc, h) => acc + h.actualHpLoss, 0),
      totalOverkillDamage: hits.reduce((acc, h) => acc + h.overkillDamage, 0),
      shieldBefore: initialShield,
      shieldAfter: runningTarget.currentShield,
      hpBefore: initialHp,
      hpAfter: runningTarget.currentHp,
      targetDefeated: runningTarget.currentHp <= 0,
    },
  };
}

// =============================================================================
// SKILL DATABASE -> DAMAGE REQUEST ADAPTER (NO FABRICATED SKILLS)
// =============================================================================

function mapSkillScalingStat(stat: SkillScalingStat): ScalingStatSource | null {
  switch (stat) {
    case 'ATK':
      return 'ATK';
    case 'DEF':
      return 'DEF';
    case 'HP':
      return 'MAX_HP';
    default:
      return null;
  }
}

function mapSkillTypeToDamageSource(skillType: SkillDefinition['skillType']): DamageSource {
  switch (skillType) {
    case 'BASIC_ATTACK':
      return 'basic';
    case 'ACTIVE_SKILL':
      return 'active';
    case 'ULTIMATE_SKILL':
      return 'ultimate';
    case 'PASSIVE_SKILL':
      return 'passive';
  }
}

export interface SkillDamageAdapterContext {
  /** Optional explicit Rouse Stack count (e.g. Blade Lightning Blast: 0..5). */
  readonly rouseStacks?: number;
  /** Optional explicit Burn state flag for conditional damage preview (e.g. Kuuga/Ryuki). */
  readonly targetHasBurn?: boolean;
  /** For skills with secondary splash damage (e.g. Ryuki Ultimate), pick 'primary' or 'secondary'. */
  readonly damageEffectIndex?: number;
}

export interface AdaptedSkillDamagePlan {
  readonly skill: SkillDefinition;
  readonly hasDamagingEffect: boolean;
  readonly multiHitRequest: MultiHitDamageRequest | null;
  readonly unsupportedEffects: readonly string[];
  readonly notes: readonly string[];
}

/**
 * Translates an authoritative SkillDefinition from skillDatabase.ts into
 * Damage Engine requests without inventing missing skills or executing non-damage effects.
 */
export function buildDamageRequestsFromSkill(
  skill: SkillDefinition,
  attackerBattleUnitId: string,
  targetBattleUnitId: string,
  context?: SkillDamageAdapterContext
): AdaptedSkillDamagePlan {
  const unsupportedEffects: string[] = [];
  const notes: string[] = [];

  const damageEffects = skill.effects.filter((e) => e.effectType === 'DAMAGE');
  for (const eff of skill.effects) {
    if (eff.effectType !== 'DAMAGE') {
      if (eff.effectType === 'CONDITIONAL_EFFECT') {
        notes.push(
          eff.note ??
            `Conditional effect: ${eff.activationCondition ?? eff.stackMechanicName ?? 'Condition'}`
        );
      } else {
        unsupportedEffects.push(
          `${eff.effectType}${eff.statusEffectId ? ` (${eff.statusEffectId})` : ''} — not executed in Phase 04.3.2`
        );
      }
    }
  }

  if (skill.skillType === 'PASSIVE_SKILL') {
    unsupportedEffects.push(
      `PASSIVE_SKILL (${skill.passiveTrigger ?? 'PASSIVE'}) — passive trigger execution deferred to future phase`
    );
  }

  if (damageEffects.length === 0) {
    return {
      skill,
      hasDamagingEffect: false,
      multiHitRequest: null,
      unsupportedEffects,
      notes,
    };
  }

  const chosenIndex = Math.max(
    0,
    Math.min(damageEffects.length - 1, context?.damageEffectIndex ?? 0)
  );
  const chosenEffect = damageEffects[chosenIndex];
  const mappedStat = chosenEffect.scalingStat
    ? mapSkillScalingStat(chosenEffect.scalingStat)
    : null;

  if (!mappedStat || typeof chosenEffect.scalingMultiplier !== 'number') {
    unsupportedEffects.push('Missing or unsupported DAMAGE scaling definition.');
    return {
      skill,
      hasDamagingEffect: false,
      multiHitRequest: null,
      unsupportedEffects,
      notes,
    };
  }

  let effectiveMultiplier = chosenEffect.scalingMultiplier;

  // Support per-stack scaling metadata from Skill Database (e.g. Blade Lightning Blast)
  if (
    typeof chosenEffect.perStackScalingMultiplier === 'number' &&
    chosenEffect.perStackScalingMultiplier > 0
  ) {
    const requestedStacks = Math.max(0, Math.floor(context?.rouseStacks ?? 0));
    const rawBonus = requestedStacks * chosenEffect.perStackScalingMultiplier;
    const cappedBonus =
      typeof chosenEffect.maxAdditionalScalingMultiplier === 'number'
        ? Math.min(chosenEffect.maxAdditionalScalingMultiplier, rawBonus)
        : rawBonus;
    if (cappedBonus > 0) {
      effectiveMultiplier += cappedBonus;
      notes.push(
        `Applied ${requestedStacks} ${chosenEffect.stackMechanicName ?? 'Stack'}(s): +${Math.round(
          cappedBonus * 100
        )}% ${mappedStat}`
      );
    }
  }

  const conditionalModifiers: DamageModifier[] = [];
  if (context?.targetHasBurn) {
    for (const eff of skill.effects) {
      if (
        eff.effectType === 'CONDITIONAL_EFFECT' &&
        eff.statusEffectId === 'BURN' &&
        typeof eff.flatValue === 'number' &&
        eff.flatValue > 0
      ) {
        conditionalModifiers.push({
          id: `${skill.skillId}_burn_cond`,
          label: `${skill.skillName} vs Burn (+${eff.flatValue}%)`,
          category: 'conditionalModifier',
          value: percentPointsToDecimal(eff.flatValue),
          appliesToDirect: true,
          appliesToDot: false,
          appliesToTrueDamage: false,
        });
      }
    }
  }

  const hitCount = Math.max(1, Math.floor(chosenEffect.hitCount ?? 1));
  const defPen =
    typeof chosenEffect.defIgnorePercent === 'number'
      ? clampNumber(percentPointsToDecimal(chosenEffect.defIgnorePercent), 0, 1)
      : 0;
  const critRateBonus =
    typeof chosenEffect.bonusCritRatePoints === 'number'
      ? percentPointsToDecimal(chosenEffect.bonusCritRatePoints)
      : 0;

  const singleHitSpec: MultiHitDamageRequest['hits'][number] = {
    damageType: 'direct',
    scalingComponents: [
      {
        stat: mappedStat,
        multiplier: effectiveMultiplier,
        label: `${skill.skillName} (${Math.round(effectiveMultiplier * 100)}% ${mappedStat})`,
      },
    ],
    flatDamage: chosenEffect.flatValue ?? 0,
    defensePenetration: defPen,
    criticalRateBonus: critRateBonus,
    canCritical: true,
    canBlock: true,
    modifiers: conditionalModifiers,
  };

  const hits = Array.from({ length: hitCount }, () => singleHitSpec);

  return {
    skill,
    hasDamagingEffect: true,
    multiHitRequest: {
      attackerBattleUnitId,
      targetBattleUnitId,
      skillId: skill.skillId,
      abilityExecutionId: createAbilityExecutionId(skill.skillId),
      damageSource: mapSkillTypeToDamageSource(skill.skillType),
      hits,
    },
    unsupportedEffects,
    notes,
  };
}
