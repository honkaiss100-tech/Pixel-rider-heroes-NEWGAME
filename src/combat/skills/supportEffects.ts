/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.4-C Healing, Shield & Survival Effect Handlers
 *
 * Pure, immutable, battle-only handlers that extend the Skill Execution Engine:
 *  - Healing (ATK, CASTER_MAX_HP, RECIPIENT_MAX_HP, LOST_HP, FLAT + conditional low-HP bonus)
 *  - Shields (battle-only Shield instances, stacking/refresh rules, simulation-clock expiration,
 *    deterministic earliest-expiration-first consumption priority, break & absorption tracking)
 *  - Survival (Minimum HP Protection, Death Prevention, Self-Revive, Active Revival)
 *
 * STRICT GUARANTEES:
 *  - Normal healing NEVER revives defeated units.
 *  - Healing Bonus applies ONLY to HEAL effects (percentage points: 1 + healingBonus / 100).
 *  - Shields NEVER modify Max HP and NEVER go negative.
 *  - True Damage consumes Shield per existing Damage Calculator rules.
 *  - Death Prevention resolves AFTER Shield absorption and BEFORE Defeated state.
 *  - Self-Revive resolves strictly AFTER Death Prevention and is NEVER consumed when DP saves.
 *  - Revival restores the existing unit in-place (same battleUnitId/slotId/position; zero duplicates).
 *  - ZERO revival or survival activation after a finalized terminal battle outcome.
 *  - ZERO mutation of permanent Rider/Skill/Player save data.
 *  - Passive-triggered execution remains deferred to Phase 04.4-E.
 */

import {
  COMBAT_TIMING_CONFIG,
  clampHp,
  clampShield,
  deriveActionTimerFromTiming,
  getAllCombatUnits,
  getCombatUnitById,
  getUnitActiveShieldTotal,
  getUnitCurrentHp,
  getUnitMaxHp,
  getUnitShieldInstances,
  isUnitEligibleForAction,
  setUnitCurrentHp,
  setUnitCurrentShield,
} from '../../combatState';
import { getCardOutgoingHealBonusPercent } from '../../cards/cardCombatPassives';
import type {
  CombatDeathPreventionCharge,
  CombatEventRecord,
  CombatReviveCharge,
  CombatSession,
  CombatShieldInstance,
  CombatUnit,
  DeathPreventionResult,
  HealingResult,
  ReviveResult,
  ShieldRefreshRule,
  ShieldResult,
  ShieldStackingRule,
  UnitActionTiming,
} from '../../combatState';
import type { ResolvedSkillData } from '../../progression/skillResolver';
import { STATUS_EFFECT_BY_ID } from '../../skillDatabase';
import type { SkillEffectDefinition } from '../../skillDatabase';
import type { DamageResult } from '../damage/damageTypes';

const MAX_CONSUMED_SUPPORT_KEYS = 200;

// =============================================================================
// INTERNAL HELPERS (IMMUTABLE, BOUNDED, DEDUPLICATED)
// =============================================================================

function hasConsumedKey(session: CombatSession, key: string): boolean {
  return (session.consumedSupportEffectKeys ?? []).includes(key);
}

function recordConsumedKey(session: CombatSession, key: string): CombatSession {
  const prev = session.consumedSupportEffectKeys ?? [];
  if (prev.includes(key)) return session;
  const nextKeys =
    prev.length >= MAX_CONSUMED_SUPPORT_KEYS
      ? [...prev.slice(prev.length - MAX_CONSUMED_SUPPORT_KEYS + 1), key]
      : [...prev, key];
  return {
    ...session,
    consumedSupportEffectKeys: nextKeys,
  };
}

function replaceUnit(
  session: CombatSession,
  updatedUnit: CombatUnit
): CombatSession {
  const mapList = (units: readonly CombatUnit[]): readonly CombatUnit[] => {
    let changed = false;
    const mapped = units.map((u) => {
      if (u.battleUnitId !== updatedUnit.battleUnitId) return u;
      changed = true;
      return updatedUnit;
    });
    return changed ? mapped : units;
  };
  const nextPlayers = mapList(session.playerUnits);
  const nextEnemies = mapList(session.enemyUnits);
  if (nextPlayers === session.playerUnits && nextEnemies === session.enemyUnits) {
    return session;
  }
  return {
    ...session,
    playerUnits: nextPlayers,
    enemyUnits: nextEnemies,
  };
}

function appendSupportEvent(
  session: CombatSession,
  eventData: Omit<CombatEventRecord, 'eventId' | 'sessionId' | 'timestampSeconds'>
): { session: CombatSession; event: CombatEventRecord } {
  const nextSeq = session.eventSequence + 1;
  const timestampMs = eventData.timestampMs ?? session.simulationTimeMs;
  const event: CombatEventRecord = {
    ...eventData,
    eventId: `${session.sessionId}_evt_${String(nextSeq).padStart(4, '0')}`,
    sessionId: session.sessionId,
    timestampMs,
    timestampSeconds: timestampMs / 1000,
  };
  const maxEntries = COMBAT_TIMING_CONFIG.maxCombatLogEntries;
  const prev = session.events;
  const nextEvents =
    prev.length >= maxEntries
      ? [...prev.slice(prev.length - maxEntries + 1), event]
      : [...prev, event];
  return {
    session: {
      ...session,
      eventSequence: nextSeq,
      events: nextEvents,
    },
    event,
  };
}

function resolveScalingFormula(
  effect: SkillEffectDefinition
): HealingResult['scalingFormula'] {
  if (
    typeof effect.flatValue === 'number' &&
    Number.isFinite(effect.flatValue) &&
    effect.flatValue > 0 &&
    !effect.scalingStat
  ) {
    return 'FLAT';
  }
  const source: string | null | undefined = effect.scalingSource;
  const stat: string | null | undefined = effect.scalingStat;
  if (source === 'LOST_HP' || stat === 'LOST_HP') {
    return 'LOST_HP';
  }
  if (source === 'RECIPIENT_MAX_HP') {
    return 'RECIPIENT_MAX_HP';
  }
  if (source === 'CASTER_MAX_HP' || effect.scalingStat === 'HP') {
    return 'CASTER_MAX_HP';
  }
  if (effect.scalingStat === 'ATK') {
    return 'ATK';
  }
  return 'FLAT';
}

function computeRawScalingValue(
  caster: CombatUnit,
  target: CombatUnit,
  effect: SkillEffectDefinition
): number {
  const multiplier =
    typeof effect.scalingMultiplier === 'number' &&
    Number.isFinite(effect.scalingMultiplier) &&
    effect.scalingMultiplier >= 0
      ? effect.scalingMultiplier
      : 0;
  const flat =
    typeof effect.flatValue === 'number' &&
    Number.isFinite(effect.flatValue) &&
    effect.flatValue > 0
      ? effect.flatValue
      : 0;

  let scaled = 0;
  const source: string | null | undefined = effect.scalingSource;
  const stat: string | null | undefined = effect.scalingStat;
  if (source === 'LOST_HP' || stat === 'LOST_HP') {
    const lostHp = Math.max(0, getUnitMaxHp(target) - getUnitCurrentHp(target));
    scaled = lostHp * multiplier;
  } else if (source === 'RECIPIENT_MAX_HP') {
    scaled = getUnitMaxHp(target) * multiplier;
  } else if (source === 'CASTER_MAX_HP' || stat === 'HP') {
    scaled = getUnitMaxHp(caster) * multiplier;
  } else if (source === 'CASTER_DEF' || stat === 'DEF') {
    scaled = Math.max(0, caster.effectiveStats.defense) * multiplier;
  } else if (stat === 'ATK') {
    scaled = Math.max(0, caster.effectiveStats.attack) * multiplier;
  }

  return Math.max(0, scaled + flat);
}

/**
 * Resolves explicit low-HP conditional healing bonuses from Awakening abilities
 * already resolved by `resolveSkill` (e.g., Hibiki ★5 `Oni's Blessing`).
 * Strictly requires `awakeningCategory === 'HEALING_MODIFIER'`, `hpBelowPercent`,
 * and `additionalLowHpScalingMultiplier`. Never invents missing coefficients.
 */
function computeConditionalLowHpHealBonus(
  caster: CombatUnit,
  target: CombatUnit,
  resolvedSkill?: ResolvedSkillData | null
): number {
  if (!resolvedSkill?.conditionalEffects || resolvedSkill.conditionalEffects.length === 0) {
    return 0;
  }

  const maxHp = getUnitMaxHp(target);
  if (maxHp <= 0) return 0;
  const currentHpPercent = (getUnitCurrentHp(target) / maxHp) * 100;

  let bonus = 0;
  for (const cond of resolvedSkill.conditionalEffects) {
    if (cond.awakeningCategory !== 'HEALING_MODIFIER') continue;
    const condParams = cond.conditionParameters as Record<string, unknown> | undefined;
    const effParams = cond.effectParameters as Record<string, unknown> | undefined;
    if (!condParams || !effParams) continue;

    const threshold = condParams.hpBelowPercent;
    const extraMult = effParams.additionalLowHpScalingMultiplier;
    const scalingSource = effParams.scalingSource;

    if (
      typeof threshold !== 'number' ||
      !Number.isFinite(threshold) ||
      typeof extraMult !== 'number' ||
      !Number.isFinite(extraMult) ||
      extraMult <= 0
    ) {
      continue;
    }

    if (currentHpPercent < threshold) {
      const refHp =
        scalingSource === 'RECIPIENT_MAX_HP'
          ? getUnitMaxHp(target)
          : getUnitMaxHp(caster);
      bonus += Math.max(0, refHp * extraMult);
    }
  }

  return bonus;
}

// =============================================================================
// 1. HEALING SYSTEM
// =============================================================================

export interface HealingCalculationInput {
  readonly caster: CombatUnit;
  readonly target: CombatUnit;
  readonly effect: SkillEffectDefinition;
  readonly skillId: string | null;
  readonly sourceEffectKey: string;
  readonly resolvedSkill?: ResolvedSkillData | null;
  readonly applyHealingBonus?: boolean;
}

/**
 * Pure healing calculator supporting ATK, CASTER_MAX_HP, RECIPIENT_MAX_HP,
 * LOST_HP, flat healing, conditional low-HP Awakening modifiers, and caster
 * Healing Bonus (percentage points). Tracks calculatedHeal, actualHpRestored,
 * and overhealing separately. Never revives defeated units.
 */
export function calculateHealing(input: HealingCalculationInput): HealingResult {
  const { caster, target, effect, skillId, sourceEffectKey, resolvedSkill } = input;
  const maxHp = getUnitMaxHp(target);
  const hpBefore = getUnitCurrentHp(target);
  const scalingFormula = resolveScalingFormula(effect);
  const rawHealingBonus =
    input.applyHealingBonus !== false &&
    typeof caster.effectiveStats.healingBonus === 'number' &&
    Number.isFinite(caster.effectiveStats.healingBonus) &&
    caster.effectiveStats.healingBonus > 0
      ? caster.effectiveStats.healingBonus
      : 0;

  // Normal healing strictly cannot revive defeated units.
  if (target.lifeState === 'defeated' || hpBefore <= 0 || maxHp <= 0) {
    return {
      sourceEffectKey,
      casterBattleUnitId: caster.battleUnitId,
      targetBattleUnitId: target.battleUnitId,
      skillId,
      scalingFormula,
      baseHeal: 0,
      conditionalBonusHeal: 0,
      healingBonusPercent: rawHealingBonus,
      calculatedHeal: 0,
      actualHpRestored: 0,
      overhealing: 0,
      hpBefore,
      hpAfter: hpBefore,
      maxHp,
      skippedDefeated: true,
      duplicateSkipped: false,
    };
  }

  const baseHeal = computeRawScalingValue(caster, target, effect);
  const conditionalBonusHeal = computeConditionalLowHpHealBonus(
    caster,
    target,
    resolvedSkill
  );
  const combinedBase = baseHeal + conditionalBonusHeal;
  let healingReceivedDelta = 0;
  for (const st of target.statusEffects) {
    if (!st || st.metadata?.isValid === false) continue;
    if (st.modifierStat !== 'HEALING_RECEIVED') continue;
    const mag = typeof st.magnitude === 'number' && Number.isFinite(st.magnitude) ? st.magnitude : 0;
    healingReceivedDelta += mag * Math.max(1, st.stacks || 1);
  }
  const healingReceivedMultiplier = Math.max(0, 1 + healingReceivedDelta / 100);
  const cardLowHpHealBonus =
    input.applyHealingBonus !== false ? getCardOutgoingHealBonusPercent(caster, target) : 0;
  const totalHealingBonus = rawHealingBonus + cardLowHpHealBonus;
  const calculatedHeal = Math.max(
    0,
    Math.round(combinedBase * (1 + totalHealingBonus / 100) * healingReceivedMultiplier)
  );
  const hpAfter = clampHp(hpBefore + calculatedHeal, maxHp);
  const actualHpRestored = Math.max(0, hpAfter - hpBefore);
  const overhealing = Math.max(0, calculatedHeal - actualHpRestored);

  return {
    sourceEffectKey,
    casterBattleUnitId: caster.battleUnitId,
    targetBattleUnitId: target.battleUnitId,
    skillId,
    scalingFormula,
    baseHeal: Math.round(baseHeal * 100) / 100,
    conditionalBonusHeal: Math.round(conditionalBonusHeal * 100) / 100,
    healingBonusPercent: totalHealingBonus,
    calculatedHeal,
    actualHpRestored,
    overhealing,
    hpBefore,
    hpAfter,
    maxHp,
    skippedDefeated: false,
    duplicateSkipped: false,
  };
}

export interface AppliedSupportOutcome<T> {
  readonly session: CombatSession;
  readonly result: T;
  readonly event?: CombatEventRecord;
}

/**
 * Applies a healing effect once to an eligible living unit in the authoritative
 * CombatSession. Prevents duplicates via `sourceEffectKey`. Never revives KO units.
 */
export function applyHealingToUnit(
  session: CombatSession,
  params: {
    readonly casterBattleUnitId: string;
    readonly targetBattleUnitId: string;
    readonly effect: SkillEffectDefinition;
    readonly skillId: string | null;
    readonly actionId?: string;
    readonly sourceEffectKey: string;
    readonly resolvedSkill?: ResolvedSkillData | null;
    readonly applyHealingBonus?: boolean;
  }
): AppliedSupportOutcome<HealingResult> {
  const caster = getCombatUnitById(session, params.casterBattleUnitId);
  const target = getCombatUnitById(session, params.targetBattleUnitId);

  if (!caster || !target || session.battleOutcome !== null || session.phase === 'finished') {
    const fallbackMax = target ? getUnitMaxHp(target) : 0;
    const fallbackHp = target ? getUnitCurrentHp(target) : 0;
    return {
      session,
      result: {
        sourceEffectKey: params.sourceEffectKey,
        casterBattleUnitId: params.casterBattleUnitId,
        targetBattleUnitId: params.targetBattleUnitId,
        skillId: params.skillId,
        scalingFormula: resolveScalingFormula(params.effect),
        baseHeal: 0,
        conditionalBonusHeal: 0,
        healingBonusPercent: 0,
        calculatedHeal: 0,
        actualHpRestored: 0,
        overhealing: 0,
        hpBefore: fallbackHp,
        hpAfter: fallbackHp,
        maxHp: fallbackMax,
        skippedDefeated: !target || target.lifeState === 'defeated' || fallbackHp <= 0,
        duplicateSkipped: false,
      },
    };
  }

  if (hasConsumedKey(session, params.sourceEffectKey)) {
    const hp = getUnitCurrentHp(target);
    return {
      session,
      result: {
        sourceEffectKey: params.sourceEffectKey,
        casterBattleUnitId: caster.battleUnitId,
        targetBattleUnitId: target.battleUnitId,
        skillId: params.skillId,
        scalingFormula: resolveScalingFormula(params.effect),
        baseHeal: 0,
        conditionalBonusHeal: 0,
        healingBonusPercent: caster.effectiveStats.healingBonus,
        calculatedHeal: 0,
        actualHpRestored: 0,
        overhealing: 0,
        hpBefore: hp,
        hpAfter: hp,
        maxHp: getUnitMaxHp(target),
        skippedDefeated: target.lifeState === 'defeated' || hp <= 0,
        duplicateSkipped: true,
      },
    };
  }

  const healResult = calculateHealing({
    caster,
    target,
    effect: params.effect,
    skillId: params.skillId,
    sourceEffectKey: params.sourceEffectKey,
    resolvedSkill: params.resolvedSkill,
    applyHealingBonus: params.applyHealingBonus,
  });

  if (healResult.skippedDefeated) {
    return { session, result: healResult };
  }

  let next = recordConsumedKey(session, params.sourceEffectKey);
  if (healResult.actualHpRestored > 0) {
    next = setUnitCurrentHp(next, target.battleUnitId, healResult.hpAfter);
  }

  const bonusNote =
    healResult.conditionalBonusHeal > 0 ? ` +lowHP` : '';
  const overhealNote =
    healResult.overhealing > 0 ? ` · overheal ${healResult.overhealing}` : '';

  const appended = appendSupportEvent(next, {
    timestampMs: next.simulationTimeMs,
    type: 'HEAL_APPLIED',
    actorBattleUnitId: caster.battleUnitId,
    targetBattleUnitId: target.battleUnitId,
    actionId: params.actionId,
    skillId: params.skillId ?? undefined,
    healResult,
    message: `${caster.displayName} → ${target.displayName}: +${healResult.actualHpRestored} HP (calc ${healResult.calculatedHeal}${bonusNote}${overhealNote})`,
    payload: {
      sourceEffectKey: params.sourceEffectKey,
      scalingFormula: healResult.scalingFormula,
      calculatedHeal: healResult.calculatedHeal,
      actualHpRestored: healResult.actualHpRestored,
      overhealing: healResult.overhealing,
    },
  });

  return {
    session: appended.session,
    result: healResult,
    event: appended.event,
  };
}

// =============================================================================
// 2. SHIELD SYSTEM (BATTLE-ONLY INSTANCES + SIMULATION CLOCK EXPIRATION)
// =============================================================================

function resolveShieldStackingRule(raw?: string): ShieldStackingRule {
  switch (raw) {
    case 'STACK':
    case 'INDEPENDENT':
    case 'UNIQUE':
    case 'NONE':
    case 'HIGHEST_VALUE':
      return raw;
    default:
      return (STATUS_EFFECT_BY_ID.SHIELD.stackingRule as ShieldStackingRule) ?? 'HIGHEST_VALUE';
  }
}

function resolveShieldRefreshRule(raw?: string): ShieldRefreshRule {
  switch (raw) {
    case 'REFRESH_DURATION':
    case 'EXTEND_DURATION':
    case 'KEEP_EXISTING':
    case 'NONE':
      return raw;
    default:
      return (STATUS_EFFECT_BY_ID.SHIELD.refreshRule as ShieldRefreshRule) ?? 'REFRESH_DURATION';
  }
}

function computeInstanceListTotal(instances: readonly CombatShieldInstance[]): number {
  let total = 0;
  for (const inst of instances) {
    total += clampShield(inst.remainingAmount);
  }
  return clampShield(total);
}

/**
 * Applies a battle-only Shield instance to a living unit according to the skill's
 * configured value, duration, stacking, and refresh rules (falling back to
 * `STATUS_EFFECT_BY_ID.SHIELD` defaults: HIGHEST_VALUE + REFRESH_DURATION).
 *
 * Never treats Shield as Max HP, never applies Healing Bonus, never produces
 * negative Shield, and prevents duplicate application via `sourceEffectKey`.
 */
export function applyShieldToUnit(
  session: CombatSession,
  params: {
    readonly casterBattleUnitId: string;
    readonly targetBattleUnitId: string;
    readonly effect: SkillEffectDefinition;
    readonly skillId: string | null;
    readonly actionId?: string;
    readonly sourceEffectKey: string;
    readonly stackingRuleOverride?: ShieldStackingRule;
    readonly refreshRuleOverride?: ShieldRefreshRule;
  }
): AppliedSupportOutcome<ShieldResult> {
  const caster = getCombatUnitById(session, params.casterBattleUnitId);
  const target = getCombatUnitById(session, params.targetBattleUnitId);
  const rawEff = params.effect as SkillEffectDefinition & {
    readonly stackingRule?: string;
    readonly refreshRule?: string;
  };
  const stackingRule =
    params.stackingRuleOverride ??
    resolveShieldStackingRule(rawEff.stackingRule);
  const refreshRule =
    params.refreshRuleOverride ??
    resolveShieldRefreshRule(rawEff.refreshRule);

  if (!caster || !target || session.battleOutcome !== null || session.phase === 'finished') {
    const cur = target ? getUnitActiveShieldTotal(target) : 0;
    return {
      session,
      result: {
        action: 'skipped',
        sourceEffectKey: params.sourceEffectKey,
        sourceBattleUnitId: params.casterBattleUnitId,
        targetBattleUnitId: params.targetBattleUnitId,
        skillId: params.skillId,
        amountApplied: 0,
        amountAbsorbed: 0,
        shieldBefore: cur,
        shieldAfter: cur,
        brokenInstancesCount: 0,
        expiredInstancesCount: 0,
        expiresAtMs: null,
        stackingRule,
        refreshRule,
        reason: 'target_missing_or_battle_ended',
      },
    };
  }

  const shieldBefore = getUnitActiveShieldTotal(target);
  if (target.lifeState === 'defeated' || getUnitCurrentHp(target) <= 0) {
    return {
      session,
      result: {
        action: 'skipped',
        sourceEffectKey: params.sourceEffectKey,
        sourceBattleUnitId: caster.battleUnitId,
        targetBattleUnitId: target.battleUnitId,
        skillId: params.skillId,
        amountApplied: 0,
        amountAbsorbed: 0,
        shieldBefore,
        shieldAfter: shieldBefore,
        brokenInstancesCount: 0,
        expiredInstancesCount: 0,
        expiresAtMs: null,
        stackingRule,
        refreshRule,
        reason: 'target_defeated',
      },
    };
  }

  if (hasConsumedKey(session, params.sourceEffectKey)) {
    return {
      session,
      result: {
        action: 'skipped',
        sourceEffectKey: params.sourceEffectKey,
        sourceBattleUnitId: caster.battleUnitId,
        targetBattleUnitId: target.battleUnitId,
        skillId: params.skillId,
        amountApplied: 0,
        amountAbsorbed: 0,
        shieldBefore,
        shieldAfter: shieldBefore,
        brokenInstancesCount: 0,
        expiredInstancesCount: 0,
        expiresAtMs: null,
        stackingRule,
        refreshRule,
        duplicateSkipped: true,
        reason: 'duplicate_effect_key',
      },
    };
  }

  // Raw shield amount — Healing Bonus is intentionally NEVER applied to Shields.
  const rawAmount = clampShield(Math.round(computeRawScalingValue(caster, target, params.effect)));
  const durationSec =
    typeof params.effect.durationSeconds === 'number' &&
    Number.isFinite(params.effect.durationSeconds) &&
    params.effect.durationSeconds > 0
      ? params.effect.durationSeconds
      : null;
  const durationMs = durationSec !== null ? Math.round(durationSec * 1000) : null;
  const expiresAtMs =
    durationMs !== null ? session.simulationTimeMs + durationMs : null;

  if (rawAmount <= 0) {
    return {
      session,
      result: {
        action: 'skipped',
        sourceEffectKey: params.sourceEffectKey,
        sourceBattleUnitId: caster.battleUnitId,
        targetBattleUnitId: target.battleUnitId,
        skillId: params.skillId,
        amountApplied: 0,
        amountAbsorbed: 0,
        shieldBefore,
        shieldAfter: shieldBefore,
        brokenInstancesCount: 0,
        expiredInstancesCount: 0,
        expiresAtMs: null,
        stackingRule,
        refreshRule,
        reason: 'zero_shield_amount',
      },
    };
  }

  const existing = [...getUnitShieldInstances(target)];
  const instanceId = `${target.battleUnitId}_shd_${params.skillId ?? 'custom'}_${session.eventSequence + 1}`;
  let nextInstances: CombatShieldInstance[];
  let action: ShieldResult['action'] = 'applied';
  let resultExpiresAtMs = expiresAtMs;

  if (stackingRule === 'STACK' || stackingRule === 'INDEPENDENT') {
    nextInstances = [
      ...existing,
      {
        instanceId,
        sourceBattleUnitId: caster.battleUnitId,
        sourceSkillId: params.skillId,
        sourceEffectKey: params.sourceEffectKey,
        initialAmount: rawAmount,
        remainingAmount: rawAmount,
        createdAtMs: session.simulationTimeMs,
        durationMs,
        expiresAtMs,
        stackingRule,
        refreshRule,
        removable: STATUS_EFFECT_BY_ID.SHIELD.removable ?? true,
      },
    ];
    action = existing.length > 0 ? 'stacked' : 'applied';
  } else if (stackingRule === 'UNIQUE' || stackingRule === 'NONE') {
    if (existing.length > 0 && refreshRule === 'KEEP_EXISTING') {
      nextInstances = existing;
      action = 'kept';
      resultExpiresAtMs = existing[0].expiresAtMs;
    } else {
      nextInstances = [
        {
          instanceId,
          sourceBattleUnitId: caster.battleUnitId,
          sourceSkillId: params.skillId,
          sourceEffectKey: params.sourceEffectKey,
          initialAmount: rawAmount,
          remainingAmount: rawAmount,
          createdAtMs: session.simulationTimeMs,
          durationMs,
          expiresAtMs,
          stackingRule,
          refreshRule,
          removable: STATUS_EFFECT_BY_ID.SHIELD.removable ?? true,
        },
      ];
      action = existing.length > 0 ? 'replaced' : 'applied';
    }
  } else {
    // HIGHEST_VALUE (official STATUS_EFFECT_BY_ID.SHIELD default)
    if (existing.length === 0) {
      nextInstances = [
        {
          instanceId,
          sourceBattleUnitId: caster.battleUnitId,
          sourceSkillId: params.skillId,
          sourceEffectKey: params.sourceEffectKey,
          initialAmount: rawAmount,
          remainingAmount: rawAmount,
          createdAtMs: session.simulationTimeMs,
          durationMs,
          expiresAtMs,
          stackingRule,
          refreshRule,
          removable: STATUS_EFFECT_BY_ID.SHIELD.removable ?? true,
        },
      ];
      action = 'applied';
    } else {
      const current = existing[0];
      const keepAmount = Math.max(clampShield(current.remainingAmount), rawAmount);
      let nextExp = current.expiresAtMs;
      if (refreshRule === 'REFRESH_DURATION') {
        nextExp =
          durationMs !== null
            ? Math.max(current.expiresAtMs ?? 0, expiresAtMs ?? 0)
            : null;
      } else if (refreshRule === 'EXTEND_DURATION') {
        nextExp =
          current.expiresAtMs !== null && durationMs !== null
            ? current.expiresAtMs + durationMs
            : expiresAtMs;
      } else if (refreshRule === 'NONE') {
        nextExp = rawAmount > current.remainingAmount ? expiresAtMs : current.expiresAtMs;
      }

      const upgraded = rawAmount > current.remainingAmount;
      nextInstances = [
        {
          ...current,
          instanceId: upgraded ? instanceId : current.instanceId,
          sourceBattleUnitId: upgraded ? caster.battleUnitId : current.sourceBattleUnitId,
          sourceSkillId: upgraded ? params.skillId : current.sourceSkillId,
          sourceEffectKey: upgraded ? params.sourceEffectKey : current.sourceEffectKey,
          initialAmount: upgraded ? rawAmount : current.initialAmount,
          remainingAmount: keepAmount,
          createdAtMs: upgraded ? session.simulationTimeMs : current.createdAtMs,
          durationMs: upgraded ? durationMs : current.durationMs,
          expiresAtMs: nextExp,
          stackingRule,
          refreshRule,
        },
      ];
      resultExpiresAtMs = nextExp;
      action = upgraded ? 'replaced' : nextExp !== current.expiresAtMs ? 'refreshed' : 'kept';
    }
  }

  const shieldAfter = computeInstanceListTotal(nextInstances);
  let next = recordConsumedKey(session, params.sourceEffectKey);
  next = replaceUnit(next, {
    ...target,
    currentShield: shieldAfter,
    shieldInstances: nextInstances,
  });

  const shieldResult: ShieldResult = {
    action,
    sourceEffectKey: params.sourceEffectKey,
    sourceBattleUnitId: caster.battleUnitId,
    targetBattleUnitId: target.battleUnitId,
    skillId: params.skillId,
    instanceId,
    amountApplied: rawAmount,
    amountAbsorbed: 0,
    shieldBefore,
    shieldAfter,
    brokenInstancesCount: 0,
    expiredInstancesCount: 0,
    expiresAtMs: resultExpiresAtMs,
    stackingRule,
    refreshRule,
  };

  const durText = durationSec !== null ? ` (${durationSec}s)` : '';
  const appended = appendSupportEvent(next, {
    timestampMs: next.simulationTimeMs,
    type: 'SHIELD_APPLIED',
    actorBattleUnitId: caster.battleUnitId,
    targetBattleUnitId: target.battleUnitId,
    actionId: params.actionId,
    skillId: params.skillId ?? undefined,
    shieldResult,
    message: `${caster.displayName} → ${target.displayName}: Shield ${action.toUpperCase()} +${rawAmount}${durText} (total ${shieldAfter})`,
    payload: {
      sourceEffectKey: params.sourceEffectKey,
      action,
      amountApplied: rawAmount,
      shieldBefore,
      shieldAfter,
      expiresAtMs: resultExpiresAtMs,
    },
  });

  return {
    session: appended.session,
    result: shieldResult,
    event: appended.event,
  };
}

/**
 * Emits structured `SHIELD_ABSORBED` and (when broken) `SHIELD_BROKEN` events
 * immediately after the Damage Engine applies damage to a shielded target.
 */
export function recordShieldAbsorptionEvents(
  session: CombatSession,
  params: {
    readonly attackerBattleUnitId: string;
    readonly targetBattleUnitId: string;
    readonly actionId?: string;
    readonly skillId?: string;
    readonly damageResult: DamageResult;
    readonly prevInstanceCount: number;
    readonly emittedCollector?: CombatEventRecord[];
  }
): CombatSession {
  const { damageResult, prevInstanceCount } = params;
  if (damageResult.shieldAbsorbed <= 0) return session;

  const target = getCombatUnitById(session, params.targetBattleUnitId);
  const nextInstanceCount = target ? getUnitShieldInstances(target).length : 0;
  const brokenCount = Math.max(0, prevInstanceCount - nextInstanceCount);
  const shieldBroken = damageResult.shieldBefore > 0 && damageResult.shieldAfter === 0;

  let next = session;
  const absorbResult: ShieldResult = {
    action: shieldBroken ? 'broken' : 'absorbed',
    sourceEffectKey: `${damageResult.calculationId}:absorb`,
    sourceBattleUnitId: params.attackerBattleUnitId,
    targetBattleUnitId: params.targetBattleUnitId,
    skillId: params.skillId ?? null,
    amountApplied: 0,
    amountAbsorbed: damageResult.shieldAbsorbed,
    shieldBefore: damageResult.shieldBefore,
    shieldAfter: damageResult.shieldAfter,
    brokenInstancesCount: brokenCount,
    expiredInstancesCount: 0,
    expiresAtMs: null,
    stackingRule: 'HIGHEST_VALUE',
    refreshRule: 'REFRESH_DURATION',
  };

  const absorbedApp = appendSupportEvent(next, {
    timestampMs: next.simulationTimeMs,
    type: 'SHIELD_ABSORBED',
    actorBattleUnitId: params.attackerBattleUnitId,
    targetBattleUnitId: params.targetBattleUnitId,
    actionId: params.actionId,
    skillId: params.skillId,
    shieldResult: absorbResult,
    damageResult,
    message: `${target?.displayName ?? params.targetBattleUnitId} Shield absorbed ${damageResult.shieldAbsorbed} (${damageResult.shieldBefore} → ${damageResult.shieldAfter})`,
  });
  next = absorbedApp.session;
  params.emittedCollector?.push(absorbedApp.event);

  if (shieldBroken) {
    const brokenApp = appendSupportEvent(next, {
      timestampMs: next.simulationTimeMs,
      type: 'SHIELD_BROKEN',
      actorBattleUnitId: params.attackerBattleUnitId,
      targetBattleUnitId: params.targetBattleUnitId,
      actionId: params.actionId,
      skillId: params.skillId,
      shieldResult: absorbResult,
      damageResult,
      message: `${target?.displayName ?? params.targetBattleUnitId} Shield BROKEN!`,
    });
    next = brokenApp.session;
    params.emittedCollector?.push(brokenApp.event);
  }

  return next;
}

/**
 * Returns the earliest upcoming shield expiration timestamp across all units,
 * or `Infinity` if no timed shield instances exist. Used by `findNextEventTimestamp`.
 */
export function getNextShieldExpirationMs(session: CombatSession): number {
  let earliest = Number.POSITIVE_INFINITY;
  for (const unit of getAllCombatUnits(session)) {
    const instances = unit.shieldInstances;
    if (!instances || instances.length === 0) continue;
    for (const inst of instances) {
      if (inst.expiresAtMs !== null && inst.expiresAtMs < earliest) {
        earliest = inst.expiresAtMs;
      }
    }
  }
  return earliest;
}

/**
 * Expires all Shield instances whose `expiresAtMs <= atMs + epsilon` using the
 * authoritative simulation clock. Emits `SHIELD_EXPIRED` per unit with expired shields.
 */
export function expireUnitShields(
  session: CombatSession,
  atMs: number,
  emittedCollector?: CombatEventRecord[]
): { session: CombatSession; expiredAny: boolean } {
  const eps = COMBAT_TIMING_CONFIG.timestampEpsilonMs;
  let next = session;
  let expiredAny = false;

  for (const unit of getAllCombatUnits(session)) {
    const instances = unit.shieldInstances;
    if (!instances || instances.length === 0) continue;

    const remaining: CombatShieldInstance[] = [];
    const expired: CombatShieldInstance[] = [];
    for (const inst of instances) {
      if (inst.expiresAtMs !== null && atMs + eps >= inst.expiresAtMs) {
        expired.push(inst);
      } else {
        remaining.push(inst);
      }
    }

    if (expired.length === 0) continue;
    expiredAny = true;

    const shieldBefore = computeInstanceListTotal(instances);
    const shieldAfter = computeInstanceListTotal(remaining);

    next = replaceUnit(next, {
      ...unit,
      currentShield: shieldAfter,
      shieldInstances: remaining,
    });

    const shieldResult: ShieldResult = {
      action: 'expired',
      sourceEffectKey: `shield_expired:${unit.battleUnitId}:${atMs}`,
      sourceBattleUnitId: expired[0].sourceBattleUnitId,
      targetBattleUnitId: unit.battleUnitId,
      skillId: expired[0].sourceSkillId,
      amountApplied: 0,
      amountAbsorbed: 0,
      shieldBefore,
      shieldAfter,
      brokenInstancesCount: 0,
      expiredInstancesCount: expired.length,
      expiresAtMs: expired[0].expiresAtMs,
      stackingRule: expired[0].stackingRule,
      refreshRule: expired[0].refreshRule,
    };

    const app = appendSupportEvent(next, {
      timestampMs: atMs,
      type: 'SHIELD_EXPIRED',
      targetBattleUnitId: unit.battleUnitId,
      skillId: expired[0].sourceSkillId ?? undefined,
      shieldResult,
      message: `${unit.displayName} Shield expired (${shieldBefore} → ${shieldAfter})`,
      payload: {
        expiredCount: expired.length,
        shieldBefore,
        shieldAfter,
      },
    });
    next = app.session;
    emittedCollector?.push(app.event);
  }

  return { session: next, expiredAny };
}

// =============================================================================
// 3. SURVIVAL EFFECTS (MINIMUM HP, DEATH PREVENTION, SELF-REVIVE, ACTIVE REVIVE)
// =============================================================================

export function registerDeathPreventionCharge(
  session: CombatSession,
  charge: CombatDeathPreventionCharge
): CombatSession {
  const existing = session.deathPreventionCharges ?? [];
  if (existing.some((c) => c.sourceEffectKey === charge.sourceEffectKey || c.chargeId === charge.chargeId)) {
    return session;
  }
  return {
    ...session,
    deathPreventionCharges: [...existing, charge],
  };
}

export function registerReviveCharge(
  session: CombatSession,
  battleUnitId: string,
  charge: CombatReviveCharge
): CombatSession {
  const unit = getCombatUnitById(session, battleUnitId);
  if (!unit) return session;
  const existing = unit.reviveCharges ?? [];
  if (existing.some((c) => c.sourceEffectKey === charge.sourceEffectKey || c.chargeId === charge.chargeId)) {
    return session;
  }
  return replaceUnit(session, {
    ...unit,
    reviveCharges: [...existing, charge],
  });
}

export function setUnitMinimumHpFloor(
  session: CombatSession,
  battleUnitId: string,
  floor: number
): CombatSession {
  const unit = getCombatUnitById(session, battleUnitId);
  if (!unit) return session;
  const clampedFloor =
    Number.isFinite(floor) && floor > 0 ? Math.min(getUnitMaxHp(unit), Math.round(floor)) : 0;
  return replaceUnit(session, {
    ...unit,
    minimumHpFloor: clampedFloor,
  });
}

/**
 * Authoritative pre-defeat survival evaluation pipeline.
 * Must be invoked immediately AFTER Shield absorption / HP subtraction and
 * BEFORE emitting `UNIT_DEFEATED` or finalizing battle outcome.
 *
 * Resolution order (exact match to Skill Database specification):
 *   1. Minimum HP Protection (unit.minimumHpFloor)
 *   2. Eligible Death Prevention charges (e.g., Wizard `The Last Hope`, shared 1×/battle)
 *   3. Eligible Self-Revive charges (e.g., Ghost `Undying Soul`, 1×/battle — ONLY if not saved by DP)
 *   4. Otherwise returns `defeated: true` so caller emits `UNIT_DEFEATED`
 */
export function evaluateLethalSurvivalBeforeDefeat(
  session: CombatSession,
  params: {
    readonly targetBattleUnitId: string;
    readonly attackerBattleUnitId?: string;
    readonly actionId?: string;
    readonly skillId?: string;
    readonly damageResult?: DamageResult;
    readonly emittedCollector?: CombatEventRecord[];
  }
): {
  readonly session: CombatSession;
  readonly savedByDeathPrevention: boolean;
  readonly revivedBySelfRevive: boolean;
  readonly defeated: boolean;
} {
  // Never fire survival or revival after a finalized terminal battle outcome.
  if (session.battleOutcome !== null || session.phase === 'finished') {
    return {
      session,
      savedByDeathPrevention: false,
      revivedBySelfRevive: false,
      defeated: false,
    };
  }

  const target = getCombatUnitById(session, params.targetBattleUnitId);
  if (!target) {
    return {
      session,
      savedByDeathPrevention: false,
      revivedBySelfRevive: false,
      defeated: false,
    };
  }

  // Only triggers when lethal damage dropped the target to 0 HP.
  if (target.currentHp > 0 && target.lifeState === 'alive') {
    return {
      session,
      savedByDeathPrevention: false,
      revivedBySelfRevive: false,
      defeated: false,
    };
  }

  let next = session;
  const maxHp = getUnitMaxHp(target);

  // Step 1: Minimum HP Protection
  if (typeof target.minimumHpFloor === 'number' && target.minimumHpFloor > 0 && maxHp > 0) {
    const floorHp = Math.max(1, Math.min(maxHp, Math.round(target.minimumHpFloor)));
    next = setUnitCurrentHp(next, target.battleUnitId, floorHp);
    const dpResult: DeathPreventionResult = {
      chargeId: `min_hp_floor:${target.battleUnitId}`,
      sourceBattleUnitId: target.battleUnitId,
      protectedBattleUnitId: target.battleUnitId,
      sourceSkillId: params.skillId ?? 'minimum_hp_floor',
      triggerReason: 'minimum_hp_floor',
      hpBeforeSave: 0,
      minimumHpOnSave: floorHp,
      postSaveHealCalculated: 0,
      postSaveHealRestored: 0,
      hpAfterSave: floorHp,
      remainingActivations: 0,
      grantsInvincibility: false,
    };
    const app = appendSupportEvent(next, {
      timestampMs: next.simulationTimeMs,
      type: 'DEATH_PREVENTION_TRIGGERED',
      actorBattleUnitId: target.battleUnitId,
      targetBattleUnitId: target.battleUnitId,
      actionId: params.actionId,
      skillId: params.skillId,
      deathPreventionResult: dpResult,
      damageResult: params.damageResult,
      message: `${target.displayName} Minimum HP Protection kept HP at ${floorHp}!`,
    });
    next = app.session;
    params.emittedCollector?.push(app.event);
    return {
      session: next,
      savedByDeathPrevention: true,
      revivedBySelfRevive: false,
      defeated: false,
    };
  }

  // Step 2: Death Prevention charges (e.g., Wizard `The Last Hope`)
  const dpCharges = next.deathPreventionCharges ?? [];
  const matchingIndex = dpCharges.findIndex((charge) => {
    if (charge.remainingActivations <= 0) return false;
    if (charge.protectedSide !== target.side) return false;
    if (!charge.sharedTeamScope && charge.protectedBattleUnitId !== target.battleUnitId) {
      return false;
    }
    if (!charge.protectsCaster && charge.sourceBattleUnitId === target.battleUnitId) {
      return false;
    }
    if (charge.requiresSourceAlive) {
      const source = getCombatUnitById(next, charge.sourceBattleUnitId);
      if (!source) return false;
      // Source unit itself may be the unit taking lethal damage here; Wizard's passive protects Wizard too!
      const isSourceBeingSaved = source.battleUnitId === target.battleUnitId;
      if (!isSourceBeingSaved && !isUnitEligibleForAction(source)) {
        return false;
      }
    }
    return true;
  });

  if (matchingIndex !== -1) {
    const charge = dpCharges[matchingIndex];
    const remaining = Math.max(0, charge.remainingActivations - 1);
    const updatedCharges = dpCharges.map((c, idx) =>
      idx === matchingIndex ? { ...c, remainingActivations: remaining } : c
    );
    const sourceUnit = getCombatUnitById(next, charge.sourceBattleUnitId);
    const minSaveHp = Math.max(1, Math.min(maxHp, Math.round(charge.minimumHpOnSave)));
    const healBase =
      charge.healScalingSource === 'RECIPIENT_MAX_HP'
        ? maxHp
        : charge.healScalingSource === 'CASTER_MAX_HP'
          ? sourceUnit
            ? getUnitMaxHp(sourceUnit)
            : maxHp
          : 0;
    const postSaveCalc =
      charge.postSaveHealFraction > 0
        ? Math.max(0, Math.round(healBase * charge.postSaveHealFraction))
        : 0;
    const hpAfterSave = clampHp(minSaveHp + postSaveCalc, maxHp);
    const postSaveRestored = Math.max(0, hpAfterSave - minSaveHp);

    next = {
      ...next,
      deathPreventionCharges: updatedCharges,
    };
    next = setUnitCurrentHp(next, target.battleUnitId, hpAfterSave);

    const dpResult: DeathPreventionResult = {
      chargeId: charge.chargeId,
      sourceBattleUnitId: charge.sourceBattleUnitId,
      protectedBattleUnitId: target.battleUnitId,
      sourceSkillId: charge.sourceSkillId,
      triggerReason: 'death_prevention',
      hpBeforeSave: 0,
      minimumHpOnSave: minSaveHp,
      postSaveHealCalculated: postSaveCalc,
      postSaveHealRestored: postSaveRestored,
      hpAfterSave,
      remainingActivations: remaining,
      grantsInvincibility: false,
    };

    const app = appendSupportEvent(next, {
      timestampMs: next.simulationTimeMs,
      type: 'DEATH_PREVENTION_TRIGGERED',
      actorBattleUnitId: charge.sourceBattleUnitId,
      targetBattleUnitId: target.battleUnitId,
      actionId: params.actionId,
      skillId: charge.sourceSkillId,
      deathPreventionResult: dpResult,
      damageResult: params.damageResult,
      message: `${target.displayName} saved by Death Prevention! HP ${minSaveHp}${postSaveRestored > 0 ? ` +${postSaveRestored}` : ''} → ${hpAfterSave}`,
      payload: {
        chargeId: charge.chargeId,
        remainingActivations: remaining,
        minimumHpOnSave: minSaveHp,
        postSaveHealRestored: postSaveRestored,
        hpAfterSave,
      },
    });
    next = app.session;
    params.emittedCollector?.push(app.event);
    return {
      session: next,
      savedByDeathPrevention: true,
      revivedBySelfRevive: false,
      defeated: false,
    };
  }

  // Step 3: Self-Revive (strictly AFTER Death Prevention; NOT consumed if DP saved)
  const reviveCharges = target.reviveCharges ?? [];
  const revIdx = reviveCharges.findIndex(
    (c) => c.scope === 'SELF_ONLY' && c.remainingActivations > 0
  );
  if (revIdx !== -1 && maxHp > 0) {
    const revCharge = reviveCharges[revIdx];
    const remaining = Math.max(0, revCharge.remainingActivations - 1);
    const updatedRevives = reviveCharges.map((c, idx) =>
      idx === revIdx ? { ...c, remainingActivations: remaining } : c
    );

    const hpAfter = Math.max(
      1,
      clampHp(Math.round(maxHp * revCharge.restoresHpFraction), maxHp)
    );
    const prevShield = revCharge.clearsExistingShields
      ? getUnitActiveShieldTotal(target)
      : 0;
    const prevStatuses = target.statusEffects;
    const nextStatuses = revCharge.removesRemovableStatuses
      ? prevStatuses.filter((s) => s.metadata?.removable === false)
      : prevStatuses;
    const statusesCleared = prevStatuses.length - nextStatuses.length;

    const nextTiming: UnitActionTiming = revCharge.resetsActionTimerToFullInterval
      ? {
          ...target.actionTiming,
          actionState: 'waiting',
          nextReadyAtMs: next.simulationTimeMs + target.actionTiming.actionIntervalMs,
          readySinceMs: null,
        }
      : {
          ...target.actionTiming,
          actionState: 'waiting',
          nextReadyAtMs:
            target.actionTiming.nextReadyAtMs ??
            next.simulationTimeMs + target.actionTiming.actionIntervalMs,
          readySinceMs: null,
        };

    // Restore in-place — preserves battleUnitId, slotId, position, and cooldowns.
    next = replaceUnit(next, {
      ...target,
      currentHp: hpAfter,
      lifeState: 'alive',
      currentShield: revCharge.clearsExistingShields ? 0 : target.currentShield,
      shieldInstances: revCharge.clearsExistingShields ? [] : target.shieldInstances,
      statusEffects: nextStatuses,
      reviveCharges: updatedRevives,
      actionTiming: nextTiming,
      actionTimer: deriveActionTimerFromTiming(nextTiming, next.simulationTimeMs),
    });

    const reviveResult: ReviveResult = {
      chargeId: revCharge.chargeId,
      reviverBattleUnitId: target.battleUnitId,
      targetBattleUnitId: target.battleUnitId,
      sourceSkillId: revCharge.sourceSkillId,
      reviveMode: 'self_revive',
      hpBefore: 0,
      hpRestored: hpAfter,
      hpAfter,
      maxHp,
      shieldsCleared: prevShield,
      statusesCleared,
      timerReset: revCharge.resetsActionTimerToFullInterval,
      cooldownsPreserved: revCharge.preservesCooldowns,
      remainingActivations: remaining,
    };

    const app = appendSupportEvent(next, {
      timestampMs: next.simulationTimeMs,
      type: 'UNIT_REVIVED',
      actorBattleUnitId: target.battleUnitId,
      targetBattleUnitId: target.battleUnitId,
      actionId: params.actionId,
      skillId: revCharge.sourceSkillId,
      reviveResult,
      damageResult: params.damageResult,
      message: `${target.displayName} REVIVED at ${hpAfter}/${maxHp} HP (Self-Revive)`,
      payload: {
        reviveMode: 'self_revive',
        hpAfter,
        maxHp,
        remainingActivations: remaining,
        shieldsCleared: prevShield,
        statusesCleared,
      },
    });
    next = app.session;
    params.emittedCollector?.push(app.event);
    return {
      session: next,
      savedByDeathPrevention: false,
      revivedBySelfRevive: true,
      defeated: false,
    };
  }

  return {
    session: next,
    savedByDeathPrevention: false,
    revivedBySelfRevive: false,
    defeated: true,
  };
}

/**
 * Restores a valid defeated unit in-place without duplicating battle entities.
 * Strictly rejects living targets and finalized terminal battle outcomes.
 */
export function applyActiveReviveToUnit(
  session: CombatSession,
  params: {
    readonly reviverBattleUnitId: string;
    readonly targetBattleUnitId: string;
    readonly skillId: string | null;
    readonly sourceEffectKey: string;
    readonly hpFraction?: number;
    readonly flatHp?: number;
    readonly clearsExistingShields?: boolean;
    readonly removesRemovableStatuses?: boolean;
    readonly resetsActionTimerToFullInterval?: boolean;
    readonly actionId?: string;
  }
): {
  readonly ok: boolean;
  readonly session: CombatSession;
  readonly result?: ReviveResult;
  readonly event?: CombatEventRecord;
  readonly reason?: string;
} {
  if (session.battleOutcome !== null || session.phase === 'finished') {
    return {
      ok: false,
      session,
      reason: 'Cannot revive a unit after a finalized terminal battle outcome.',
    };
  }

  if (hasConsumedKey(session, params.sourceEffectKey)) {
    return {
      ok: false,
      session,
      reason: `Duplicate revival key "${params.sourceEffectKey}" already consumed.`,
    };
  }

  const target = getCombatUnitById(session, params.targetBattleUnitId);
  if (!target) {
    return {
      ok: false,
      session,
      reason: `Target unit "${params.targetBattleUnitId}" does not exist in session.`,
    };
  }

  if (target.lifeState === 'alive' && target.currentHp > 0) {
    return {
      ok: false,
      session,
      reason: `Target unit "${target.displayName}" is already alive.`,
    };
  }

  const maxHp = getUnitMaxHp(target);
  if (maxHp <= 0) {
    return { ok: false, session, reason: 'Target unit has invalid maxHp.' };
  }

  const desiredHp =
    typeof params.hpFraction === 'number' && params.hpFraction > 0
      ? Math.round(maxHp * params.hpFraction)
      : typeof params.flatHp === 'number' && params.flatHp > 0
        ? Math.round(params.flatHp)
        : 1;
  const hpAfter = Math.max(1, clampHp(desiredHp, maxHp));
  const clearShields = params.clearsExistingShields !== false;
  const removeRemovable = params.removesRemovableStatuses === true;
  const resetTimer = params.resetsActionTimerToFullInterval !== false;

  const prevShield = clearShields ? getUnitActiveShieldTotal(target) : 0;
  const prevStatuses = target.statusEffects;
  const nextStatuses = removeRemovable
    ? prevStatuses.filter((s) => s.metadata?.removable === false)
    : prevStatuses;
  const statusesCleared = prevStatuses.length - nextStatuses.length;

  const nextTiming: UnitActionTiming = resetTimer
    ? {
        ...target.actionTiming,
        actionState: 'waiting',
        nextReadyAtMs: session.simulationTimeMs + target.actionTiming.actionIntervalMs,
        readySinceMs: null,
      }
    : {
        ...target.actionTiming,
        actionState: 'waiting',
        nextReadyAtMs:
          target.actionTiming.nextReadyAtMs ??
          session.simulationTimeMs + target.actionTiming.actionIntervalMs,
        readySinceMs: null,
      };

  let next = recordConsumedKey(session, params.sourceEffectKey);
  next = replaceUnit(next, {
    ...target,
    currentHp: hpAfter,
    lifeState: 'alive',
    currentShield: clearShields ? 0 : target.currentShield,
    shieldInstances: clearShields ? [] : target.shieldInstances,
    statusEffects: nextStatuses,
    actionTiming: nextTiming,
    actionTimer: deriveActionTimerFromTiming(nextTiming, next.simulationTimeMs),
  });

  const reviveResult: ReviveResult = {
    chargeId: null,
    reviverBattleUnitId: params.reviverBattleUnitId,
    targetBattleUnitId: target.battleUnitId,
    sourceSkillId: params.skillId,
    reviveMode: 'active_revive',
    hpBefore: 0,
    hpRestored: hpAfter,
    hpAfter,
    maxHp,
    shieldsCleared: prevShield,
    statusesCleared,
    timerReset: resetTimer,
    cooldownsPreserved: true,
    remainingActivations: null,
  };

  const app = appendSupportEvent(next, {
    timestampMs: next.simulationTimeMs,
    type: 'UNIT_REVIVED',
    actorBattleUnitId: params.reviverBattleUnitId,
    targetBattleUnitId: target.battleUnitId,
    actionId: params.actionId,
    skillId: params.skillId ?? undefined,
    reviveResult,
    message: `${target.displayName} REVIVED at ${hpAfter}/${maxHp} HP`,
    payload: {
      reviveMode: 'active_revive',
      hpAfter,
      maxHp,
      shieldsCleared: prevShield,
      statusesCleared,
    },
  });

  return {
    ok: true,
    session: app.session,
    result: reviveResult,
    event: app.event,
  };
}

// Unused helper export kept for clarity if direct reset needed
export { setUnitCurrentShield };
