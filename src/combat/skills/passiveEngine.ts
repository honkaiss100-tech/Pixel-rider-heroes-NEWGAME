/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.4-E Centralized Passive & Trigger System
 *
 * Single authoritative, event-driven Passive Registry & Trigger Engine shared
 * across all Riders. Reuses the existing:
 *  - Skill definitions (20 Heisei Rider Passive Skills via `unit.skills.passiveSkill`)
 *  - Effective stat & SPD timing engine (`recalculateUnitStatsAndTiming`)
 *  - Status Registry (`applyStatusEffect` / `hasActiveStatus`)
 *  - Healing / Death Prevention / Self-Revive (`applyHealingToUnit`, `registerDeathPreventionCharge`, `registerReviveCharge`)
 *  - Action Scheduler (counterattacks queued onto `session.pendingCounterattacks`)
 *  - Simulation Clock (`session.simulationTimeMs`)
 *
 * STRICT GUARANTEES:
 *  - Battle-local only (never mutates `SKILL_BY_ID`, `RIDER_BY_ID`, or player saves)
 *  - Zero per-Rider passive engines
 *  - Zero per-frame full-passive scanning (event-indexed dispatch only)
 *  - Bounded loop protection (dedup keys, chain depth, max events per chain)
 *  - Zero passive execution after terminal battle outcome or disposal
 */

import {
  COMBAT_TIMING_CONFIG,
  getAllCombatUnits,
  getCombatUnitById,
  getUnitMaxHp,
} from '../../combatState';
import type {
  CombatEventRecord,
  CombatEventType,
  CombatSession,
  CombatSide,
  CombatStatusEffect,
  CombatUnit,
  PassiveCategory,
  PassiveRuntimeState,
  PassiveStackEntry,
  PassiveStackStatBonus,
  PassiveSubscription,
  PassiveTriggerType,
  PendingCounterattackEntry,
  StatusModifierStatKey,
  StatusModifierUnit,
} from '../../combatState';
import type { SkillDefinition, SkillEffectDefinition, SkillSlotKey } from '../../skillDatabase';
import type { CombatRandomSource, DamageModifier, DamageResult } from '../damage/damageTypes';
import {
  applyStatusEffect,
  hasActiveStatus,
  recalculateUnitStatsAndTiming,
} from './statusEffects';
import { applyResolvedParametersToSkill } from './effectRegistry';
import {
  applyHealingToUnit,
  applyShieldToUnit,
  registerDeathPreventionCharge,
  registerReviveCharge,
} from './supportEffects';

// =============================================================================
// CONSTANTS & SAFETY LIMITS
// =============================================================================

export const PASSIVE_DEFAULT_MAX_CHAIN_DEPTH = 8;
export const PASSIVE_DEFAULT_MAX_CHAIN_EVENTS = 32;
const MAX_CONSUMED_PASSIVE_EVENT_KEYS = 256;
const MAX_CONSUMED_EXEC_IDS_PER_SUB = 64;
const MAX_PENDING_COUNTERATTACKS = 16;

export const ALL_PASSIVE_CATEGORIES: readonly PassiveCategory[] = Object.freeze([
  'PERMANENT_MODIFIER',
  'CONDITIONAL_MODIFIER',
  'REACTIVE_EFFECT',
  'STACK_ACCUMULATION',
  'TEAM_AURA',
  'SURVIVAL_EFFECT',
  'COUNTERATTACK',
  'PERIODIC_EFFECT',
]);

// =============================================================================
// INTERNAL HELPERS
// =============================================================================

function isTerminalOrDisposed(session: CombatSession): boolean {
  return (
    session.battleOutcome !== null ||
    session.phase === 'finished' ||
    session.phase === 'disposed'
  );
}

function isUnitAlive(unit: CombatUnit | null | undefined): unit is CombatUnit {
  return Boolean(unit && unit.lifeState === 'alive' && unit.currentHp > 0);
}

function getResolvedPassiveDefinition(unit: CombatUnit | null | undefined): SkillDefinition | null {
  if (!unit) return null;
  const baseDef = unit.skills.passiveSkill?.definition ?? null;
  const resolved = unit.resolvedSkillData?.passiveSkill;
  if (resolved && (!baseDef || resolved.skillId === baseDef.skillId)) {
    return applyResolvedParametersToSkill(resolved);
  }
  return baseDef;
}

function hasUnlockedAwakening(unit: CombatUnit | null | undefined, awakeningId: string): boolean {
  if (!unit) return false;
  return Boolean(
    unit.unlockedAwakeningIds?.includes(awakeningId) ||
      unit.awakeningAbilityIds?.includes(awakeningId)
  );
}

function getConditionalScalingValue(
  unit: CombatUnit | null | undefined,
  slotKey: SkillSlotKey,
  parameterKey: string
): number | null {
  const entries = unit?.resolvedSkillData?.[slotKey]?.conditionalScalingParameters;
  if (!entries || entries.length === 0) return null;
  const match = entries.find((entry) => entry.parameterKey === parameterKey);
  return typeof match?.combinedValue === 'number' && Number.isFinite(match.combinedValue)
    ? match.combinedValue
    : null;
}

function nextPassiveRngRoll(
  session: CombatSession,
  override?: CombatRandomSource
): { readonly roll: number; readonly nextRngState: number } {
  const currentState = (session.passiveRngState ?? 0x2c9f1a77) >>> 0 || 1;
  if (override) {
    const raw = override.next();
    const clamped = Number.isFinite(raw) ? Math.max(0, Math.min(0.999999999, raw)) : 0;
    return { roll: clamped, nextRngState: currentState };
  }
  let x = currentState;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  const nextState = x >>> 0 || 1;
  return { roll: (nextState >>> 0) / 0x100000000, nextRngState: nextState };
}

function replaceUnit(session: CombatSession, updated: CombatUnit): CombatSession {
  if (updated.side === 'player') {
    return {
      ...session,
      playerUnits: session.playerUnits.map((u) =>
        u.battleUnitId === updated.battleUnitId ? updated : u
      ),
    };
  }
  return {
    ...session,
    enemyUnits: session.enemyUnits.map((u) =>
      u.battleUnitId === updated.battleUnitId ? updated : u
    ),
  };
}

function appendPassiveEvent(
  session: CombatSession,
  type: CombatEventType,
  fields: Omit<CombatEventRecord, 'eventId' | 'sessionId' | 'timestampSeconds' | 'type'> & {
    readonly timestampMs?: number;
  },
  emitted?: CombatEventRecord[]
): { readonly session: CombatSession; readonly event: CombatEventRecord } {
  const nextSeq = session.eventSequence + 1;
  const tsMs = fields.timestampMs ?? session.simulationTimeMs;
  const event: CombatEventRecord = {
    eventId: `${session.sessionId}_evt_${String(nextSeq).padStart(4, '0')}`,
    sessionId: session.sessionId,
    timestampSeconds: tsMs / 1000,
    timestampMs: tsMs,
    type,
    ...fields,
  };
  const nextEvents = [...session.events, event];
  const boundedEvents =
    nextEvents.length > COMBAT_TIMING_CONFIG.maxCombatLogEntries
      ? nextEvents.slice(nextEvents.length - COMBAT_TIMING_CONFIG.maxCombatLogEntries)
      : nextEvents;
  emitted?.push(event);
  return {
    session: {
      ...session,
      eventSequence: nextSeq,
      events: boundedEvents,
    },
    event,
  };
}

function pushBounded(list: readonly string[], item: string, cap: number): readonly string[] {
  const next = [...list, item];
  return next.length > cap ? next.slice(next.length - cap) : next;
}

function getOrCreateRuntimeState(
  session: CombatSession,
  subId: string
): PassiveRuntimeState {
  return (
    session.passiveStates?.[subId] ?? {
      subscriptionId: subId,
      activationCount: 0,
      lastActivatedAtMs: null,
      cooldownUntilMs: null,
      nextPeriodicAtMs: null,
      conditionActive: false,
      thresholdCrossedOnce: false,
      consumedExecutionIds: [],
      stackCount: 0,
    }
  );
}

function setRuntimeState(
  session: CombatSession,
  subId: string,
  state: PassiveRuntimeState
): CombatSession {
  return {
    ...session,
    passiveStates: {
      ...(session.passiveStates ?? {}),
      [subId]: state,
    },
  };
}

// =============================================================================
// SYNTHETIC NON-REMOVABLE PASSIVE MODIFIER HELPERS (SINGLE STAT ENGINE)
// =============================================================================

interface PassiveModifierStatusSpec {
  readonly sourceEffectKey: string;
  readonly statusId: string;
  readonly displayName: string;
  readonly sourceBattleUnitId: string;
  readonly sourceSkillId: string;
  readonly category: 'BUFF' | 'DEBUFF';
  readonly modifierStat: StatusModifierStatKey;
  readonly modifierUnit: StatusModifierUnit;
  readonly magnitude: number;
  readonly stacks: number;
  readonly maxStacks: number;
  readonly sourceKind: 'passive_aura' | 'passive_continuous' | 'passive_stack';
  readonly description?: string;
}

function upsertPassiveModifierStatus(
  session: CombatSession,
  targetBattleUnitId: string,
  spec: PassiveModifierStatusSpec
): { readonly session: CombatSession; readonly changed: boolean } {
  const target = getCombatUnitById(session, targetBattleUnitId);
  if (!target) return { session, changed: false };

  const existingIdx = target.statusEffects.findIndex(
    (s) => s.sourceEffectKey === spec.sourceEffectKey
  );
  const existing = existingIdx >= 0 ? target.statusEffects[existingIdx] : null;
  if (
    existing &&
    existing.magnitude === spec.magnitude &&
    existing.stacks === spec.stacks &&
    existing.modifierStat === spec.modifierStat
  ) {
    return { session, changed: false };
  }

  const nextSeq = (session.statusInstanceSequence ?? 0) + 1;
  const entry: CombatStatusEffect = {
    instanceId: existing?.instanceId ?? `pst_${session.sessionId}_${nextSeq}`,
    statusId: spec.statusId as CombatStatusEffect['statusId'],
    sourceBattleUnitId: spec.sourceBattleUnitId,
    targetBattleUnitId,
    sourceSkillId: spec.sourceSkillId,
    sourceEffectKey: spec.sourceEffectKey,
    displayName: spec.displayName,
    description: spec.description,
    category: spec.category,
    effectKind: 'STAT_MODIFIER',
    magnitude: spec.magnitude,
    modifierStat: spec.modifierStat,
    modifierUnit: spec.modifierUnit,
    durationMode: 'BATTLE_LONG',
    remainingDurationSeconds: null,
    durationMs: null,
    appliedAtMs: existing?.appliedAtMs ?? session.simulationTimeMs,
    expiresAtMs: null,
    remainingActions: null,
    stacks: spec.stacks,
    maxStacks: spec.maxStacks,
    stackingRule: 'UNIQUE',
    refreshRule: 'KEEP_EXISTING',
    removable: false,
    metadata: {
      isValid: true,
      removable: false,
      isPassive: true,
      hideFromStatusBar: true,
      sourceKind: spec.sourceKind,
    },
  };

  const nextStatuses =
    existingIdx >= 0
      ? target.statusEffects.map((s, idx) => (idx === existingIdx ? entry : s))
      : [...target.statusEffects, entry];

  const recalculated = recalculateUnitStatsAndTiming(
    { ...target, statusEffects: nextStatuses },
    session.simulationTimeMs
  );

  return {
    session: {
      ...replaceUnit(session, recalculated),
      statusInstanceSequence: existing ? session.statusInstanceSequence : nextSeq,
    },
    changed: true,
  };
}

function removePassiveModifierStatus(
  session: CombatSession,
  targetBattleUnitId: string,
  sourceEffectKey: string
): { readonly session: CombatSession; readonly removed: boolean } {
  const target = getCombatUnitById(session, targetBattleUnitId);
  if (!target) return { session, removed: false };

  const nextStatuses = target.statusEffects.filter(
    (s) => s.sourceEffectKey !== sourceEffectKey
  );
  if (nextStatuses.length === target.statusEffects.length) {
    return { session, removed: false };
  }

  const recalculated = recalculateUnitStatsAndTiming(
    { ...target, statusEffects: nextStatuses },
    session.simulationTimeMs
  );
  return { session: replaceUnit(session, recalculated), removed: true };
}

// =============================================================================
// PASSIVE REGISTRY: CLASSIFICATION OF SKILL DEFINITIONS
// =============================================================================

function mapRawTriggerToType(rawTrigger: string | null | undefined): PassiveTriggerType {
  switch (rawTrigger) {
    case 'ON_BATTLE_START':
    case 'BATTLE_START':
      return 'ON_BATTLE_START';
    case 'AFTER_BASIC_ATTACK':
    case 'ON_BASIC_ATTACK':
      return 'ON_BASIC_ATTACK';
    case 'ON_SKILL_CAST':
      return 'ON_SKILL_CAST';
    case 'ON_HIT':
      return 'ON_HIT';
    case 'ON_CRITICAL_HIT':
    case 'ON_CRITICAL':
      return 'ON_CRITICAL';
    case 'ON_BLOCK':
      return 'ON_BLOCK';
    case 'ON_DAMAGE_DEALT':
      return 'ON_DAMAGE_DEALT';
    case 'ON_DAMAGE_RECEIVED':
      return 'ON_DAMAGE_RECEIVED';
    case 'ON_ALLY_DAMAGE_RECEIVED':
    case 'ON_LETHAL_DAMAGE':
    case 'ON_SOURCE_DEFEAT':
      return 'ON_LETHAL_DAMAGE';
    case 'ON_HP_THRESHOLD':
      return 'ON_HP_THRESHOLD';
    case 'ON_KILL':
      return 'ON_KILL';
    case 'ON_ALLY_DEFEATED':
      return 'ON_ALLY_DEFEATED';
    case 'ON_STATUS_APPLIED':
      return 'ON_STATUS_APPLIED';
    case 'AFTER_SKILL_USE':
    case 'ON_ACTION_COMPLETED':
      return 'ON_ACTION_COMPLETED';
    case 'WHILE_SOURCE_ALIVE':
      return 'WHILE_SOURCE_ALIVE';
    case 'ON_CONDITIONAL_DAMAGE_EVAL':
      return 'ON_CONDITIONAL_DAMAGE_EVAL';
    case 'PERIODIC_TICK':
      return 'PERIODIC_TICK';
    default:
      return 'ON_BATTLE_START';
  }
}

function mapModifierCategoryToStatusStat(
  effect: SkillEffectDefinition
): { readonly stat: StatusModifierStatKey; readonly unit: StatusModifierUnit; readonly value: number } | null {
  if (typeof effect.healingBonusPoints === 'number') {
    return { stat: 'HEALING_BONUS', unit: 'PERCENT_POINTS', value: effect.healingBonusPoints };
  }
  if (typeof effect.effectHitRateBonusPoints === 'number') {
    return { stat: 'EFFECT_HIT_RATE', unit: 'PERCENT_POINTS', value: effect.effectHitRateBonusPoints };
  }
  if (typeof effect.damageDealtBonusPoints === 'number') {
    return { stat: 'DAMAGE_DEALT_INCREASE', unit: 'PERCENT_POINTS', value: effect.damageDealtBonusPoints };
  }
  if (typeof effect.perStackDefBonusPoints === 'number') {
    return { stat: 'DEF', unit: 'PERCENT_POINTS', value: effect.perStackDefBonusPoints };
  }
  if (typeof effect.perStackSpdBonusPoints === 'number') {
    return { stat: 'SPD', unit: 'PERCENT_POINTS', value: effect.perStackSpdBonusPoints };
  }
  if (typeof effect.perStackDamageReductionPoints === 'number') {
    return { stat: 'DAMAGE_TAKEN_REDUCTION', unit: 'PERCENT_POINTS', value: effect.perStackDamageReductionPoints };
  }
  if (typeof effect.bonusCritDamagePointsPerStack === 'number') {
    return { stat: 'CRIT_DMG', unit: 'PERCENT_POINTS', value: effect.bonusCritDamagePointsPerStack };
  }
  switch (effect.modifierCategory) {
    case 'ATK_UP':
      return { stat: 'ATK', unit: 'PERCENT_POINTS', value: effect.flatValue ?? 0 };
    case 'DEF_UP':
      return { stat: 'DEF', unit: 'PERCENT_POINTS', value: effect.flatValue ?? 0 };
    case 'SPD_UP':
      return { stat: 'SPD', unit: 'PERCENT_POINTS', value: effect.flatValue ?? 0 };
    case 'HEALING_BONUS':
      return { stat: 'HEALING_BONUS', unit: 'PERCENT_POINTS', value: effect.flatValue ?? 0 };
    case 'EFFECT_HIT_RATE':
      return { stat: 'EFFECT_HIT_RATE', unit: 'PERCENT_POINTS', value: effect.flatValue ?? 0 };
    case 'EFFECT_RESISTANCE':
      return { stat: 'EFFECT_RESISTANCE', unit: 'PERCENT_POINTS', value: effect.flatValue ?? 0 };
    case 'DAMAGE_DEALT':
      return { stat: 'DAMAGE_DEALT_INCREASE', unit: 'PERCENT_POINTS', value: effect.flatValue ?? 0 };
    case 'DAMAGE_RECEIVED_REDUCTION':
      return { stat: 'DAMAGE_TAKEN_REDUCTION', unit: 'PERCENT_POINTS', value: effect.flatValue ?? 0 };
    default:
      return null;
  }
}

export interface PassiveClassificationResult {
  readonly skillId: string;
  readonly supported: boolean;
  readonly category: PassiveCategory | null;
  readonly triggerType: PassiveTriggerType | null;
  readonly reason?: string;
}

const SUPPORTED_PASSIVE_EFFECT_TYPES = new Set<string>([
  'APPLY_BUFF',
  'APPLY_DEBUFF',
  'MODIFY_STAT',
  'TEAM_AURA',
  'CONDITIONAL_EFFECT',
  'RESOURCE_GAIN',
  'HEAL',
  'SHIELD',
  'DEATH_PREVENTION',
  'SELF_REVIVE',
  'COUNTERATTACK',
]);

/**
 * Classifies a `PASSIVE_SKILL` definition for the centralized Passive Registry.
 * Strictly validates that mandatory effect handlers and metadata exist.
 */
export function classifyPassiveSkill(skill: SkillDefinition | null | undefined): PassiveClassificationResult {
  if (!skill || skill.skillType !== 'PASSIVE_SKILL') {
    return {
      skillId: skill?.skillId ?? 'unknown',
      supported: false,
      category: null,
      triggerType: null,
      reason: 'Not a PASSIVE_SKILL definition.',
    };
  }
  if (!skill.passiveTrigger) {
    return {
      skillId: skill.skillId,
      supported: false,
      category: null,
      triggerType: null,
      reason: 'Missing passiveTrigger definition.',
    };
  }
  if (!skill.effects || skill.effects.length === 0) {
    return {
      skillId: skill.skillId,
      supported: false,
      category: null,
      triggerType: null,
      reason: 'Passive has no effect definitions.',
    };
  }

  for (const eff of skill.effects) {
    if (!SUPPORTED_PASSIVE_EFFECT_TYPES.has(eff.effectType)) {
      return {
        skillId: skill.skillId,
        supported: false,
        category: null,
        triggerType: null,
        reason: `Unsupported passive effectType "${eff.effectType}".`,
      };
    }
  }

  const first = skill.effects[0];
  let triggerType = mapRawTriggerToType(skill.passiveTrigger);
  let category: PassiveCategory = 'REACTIVE_EFFECT';

  if (first.effectType === 'TEAM_AURA') {
    category = 'TEAM_AURA';
    triggerType = 'WHILE_SOURCE_ALIVE';
  } else if (first.effectType === 'DEATH_PREVENTION' || first.effectType === 'SELF_REVIVE') {
    category = 'SURVIVAL_EFFECT';
    triggerType = 'ON_LETHAL_DAMAGE';
  } else if (first.effectType === 'MODIFY_STAT' && skill.passiveTrigger === 'WHILE_SOURCE_ALIVE') {
    category = 'PERMANENT_MODIFIER';
    triggerType = 'WHILE_SOURCE_ALIVE';
  } else if (skill.passiveTrigger === 'ON_HP_THRESHOLD' || skill.passiveTrigger === 'ON_CONDITIONAL_DAMAGE_EVAL') {
    category = 'CONDITIONAL_MODIFIER';
  } else if (first.effectType === 'CONDITIONAL_EFFECT' && first.statusEffectId) {
    category = 'CONDITIONAL_MODIFIER';
    triggerType = 'ON_CONDITIONAL_DAMAGE_EVAL';
  } else if (
    first.effectType === 'RESOURCE_GAIN' ||
    (first.effectType === 'CONDITIONAL_EFFECT' && Boolean(first.stackMechanicName || first.resourceId))
  ) {
    category = 'STACK_ACCUMULATION';
  } else if ((first.effectType as string) === 'COUNTERATTACK') {
    category = 'COUNTERATTACK';
  } else if ((skill.passiveTrigger as string) === 'PERIODIC_TICK') {
    category = 'PERIODIC_EFFECT';
  } else if (first.effectType === 'APPLY_BUFF' && (first.stackLimit ?? 1) > 1) {
    category = 'STACK_ACCUMULATION';
  }

  return {
    skillId: skill.skillId,
    supported: true,
    category,
    triggerType,
  };
}

function buildSubscriptionFromUnit(unit: CombatUnit): PassiveSubscription | null {
  const passiveDef = unit.skills.passiveSkill?.definition;
  if (!passiveDef || passiveDef.skillType !== 'PASSIVE_SKILL') return null;
  const cls = classifyPassiveSkill(passiveDef);
  if (!cls.supported || !cls.category || !cls.triggerType) return null;

  const first = passiveDef.effects[0];
  const stackId =
    first.resourceId ??
    (first.stackMechanicName
      ? `STACK_${first.stackMechanicName.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`
      : null);
  const stackName = first.stackMechanicName ?? null;
  const maxStacks = typeof first.stackLimit === 'number' && first.stackLimit > 0 ? first.stackLimit : 0;

  const internalCooldownMs =
    typeof passiveDef.internalCooldownSeconds === 'number' && passiveDef.internalCooldownSeconds > 0
      ? Math.round(passiveDef.internalCooldownSeconds * 1000)
      : 0;

  const probabilityPercent =
    typeof first.activationProbability === 'number' && Number.isFinite(first.activationProbability)
      ? first.activationProbability
      : null;

  const isTeamAura = cls.category === 'TEAM_AURA';
  const isContinuous =
    isTeamAura ||
    cls.category === 'PERMANENT_MODIFIER' ||
    passiveDef.passiveTrigger === 'ON_HP_THRESHOLD' ||
    passiveDef.passiveTrigger === 'ON_CONDITIONAL_DAMAGE_EVAL';

  const oncePerExecution =
    cls.triggerType === 'ON_DAMAGE_DEALT' ||
    cls.triggerType === 'ON_DAMAGE_RECEIVED' ||
    cls.triggerType === 'ON_ACTION_COMPLETED' ||
    cls.triggerType === 'ON_BASIC_ATTACK';

  const priority =
    cls.category === 'SURVIVAL_EFFECT'
      ? 10
      : cls.category === 'TEAM_AURA' || cls.category === 'PERMANENT_MODIFIER'
        ? 20
        : cls.category === 'CONDITIONAL_MODIFIER'
          ? 30
          : 50;

  return {
    subscriptionId: `psub:${unit.battleUnitId}:${passiveDef.skillId}`,
    ownerBattleUnitId: unit.battleUnitId,
    ownerSide: unit.side,
    riderId: unit.riderId,
    skillId: passiveDef.skillId,
    skillName: passiveDef.skillName,
    iconAsset: passiveDef.iconAsset ?? null,
    category: cls.category,
    triggerType: cls.triggerType,
    rawTrigger: passiveDef.passiveTrigger ?? '',
    maxActivations:
      typeof passiveDef.maximumActivations === 'number' && passiveDef.maximumActivations > 0
        ? passiveDef.maximumActivations
        : null,
    internalCooldownMs,
    periodicIntervalMs:
      cls.category === 'PERIODIC_EFFECT' &&
      typeof first.durationSeconds === 'number' &&
      first.durationSeconds > 0
        ? Math.round(first.durationSeconds * 1000)
        : null,
    probabilityPercent,
    stackId,
    stackName,
    maxStacks,
    isTeamAura,
    isContinuous,
    allowsPassiveChain: false,
    oncePerExecution,
    excludesDamageOverTime: Boolean(
      first.excludesDamageOverTime ||
        passiveDef.skillId === 'skill_heisei_01_kuuga_mighty_passive' ||
        passiveDef.skillId === 'skill_heisei_03_ryuki_base_passive' ||
        passiveDef.skillId === 'skill_heisei_04_faiz_base_passive' ||
        passiveDef.skillId === 'skill_heisei_09_kiva_base_passive' ||
        passiveDef.skillId === 'skill_heisei_12_ooo_base_passive' ||
        passiveDef.skillId === 'skill_heisei_15_gaim_base_passive' ||
        passiveDef.skillId === 'skill_heisei_16_drive_base_passive' ||
        passiveDef.skillId === 'skill_heisei_19_build_base_passive'
    ),
    priority,
    metadata: {
      effectCount: passiveDef.effects.length,
    },
  };
}

// =============================================================================
// PASSIVE STACK HELPERS (BATTLE-LOCAL)
// =============================================================================

export function getUnitPassiveStacks(
  session: CombatSession,
  ownerBattleUnitId: string
): readonly PassiveStackEntry[] {
  return session.passiveStacks?.[ownerBattleUnitId] ?? [];
}

export function getUnitPassiveStackCount(
  session: CombatSession,
  ownerBattleUnitId: string,
  stackId: string
): number {
  const list = session.passiveStacks?.[ownerBattleUnitId] ?? [];
  return list.find((s) => s.stackId === stackId)?.count ?? 0;
}

export function grantPassiveStack(
  session: CombatSession,
  params: {
    readonly ownerBattleUnitId: string;
    readonly sourceSkillId: string;
    readonly sourceSkillName: string;
    readonly stackId: string;
    readonly stackName: string;
    readonly amount: number;
    readonly maxStacks: number;
    readonly executionId: string | null;
    readonly statBonus?: PassiveStackStatBonus;
    readonly emittedCollector?: CombatEventRecord[];
  }
): { readonly session: CombatSession; readonly gained: number; readonly newCount: number } {
  if (isTerminalOrDisposed(session)) {
    return { session, gained: 0, newCount: getUnitPassiveStackCount(session, params.ownerBattleUnitId, params.stackId) };
  }
  const owner = getCombatUnitById(session, params.ownerBattleUnitId);
  if (!isUnitAlive(owner)) {
    return { session, gained: 0, newCount: getUnitPassiveStackCount(session, params.ownerBattleUnitId, params.stackId) };
  }

  const maxStacks = Math.max(1, params.maxStacks);
  const existingList = session.passiveStacks?.[params.ownerBattleUnitId] ?? [];
  const existingIdx = existingList.findIndex((s) => s.stackId === params.stackId);
  const existing = existingIdx >= 0 ? existingList[existingIdx] : null;

  // Duplicate gain guard per execution
  if (params.executionId && existing?.lastGainExecutionId === params.executionId) {
    return { session, gained: 0, newCount: existing.count };
  }

  const prevCount = existing?.count ?? 0;
  const newCount = Math.max(0, Math.min(maxStacks, prevCount + Math.max(0, Math.floor(params.amount))));
  const gained = newCount - prevCount;

  const entry: PassiveStackEntry = {
    stackId: params.stackId,
    ownerBattleUnitId: params.ownerBattleUnitId,
    sourceSkillId: params.sourceSkillId,
    name: params.stackName,
    count: newCount,
    maxStacks,
    lastGainAtMs: session.simulationTimeMs,
    lastGainExecutionId: params.executionId,
    expiresAtMs: null,
    resetOnConsume: true,
    statBonus: params.statBonus ?? existing?.statBonus,
  };

  const nextList =
    existingIdx >= 0
      ? existingList.map((s, idx) => (idx === existingIdx ? entry : s))
      : [...existingList, entry];

  let next: CombatSession = {
    ...session,
    passiveStacks: {
      ...(session.passiveStacks ?? {}),
      [params.ownerBattleUnitId]: nextList,
    },
  };

  // Apply stat bonus through unified stat/SPD recalculator if configured
  if (entry.statBonus && gained !== 0) {
    const modRes = upsertPassiveModifierStatus(next, params.ownerBattleUnitId, {
      sourceEffectKey: `passive_stack:${params.ownerBattleUnitId}:${params.stackId}`,
      statusId: params.stackId,
      displayName: `${params.stackName} ×${newCount}`,
      description: `${params.sourceSkillName}: +${entry.statBonus.perStackValue * newCount}% ${entry.statBonus.stat}`,
      sourceBattleUnitId: params.ownerBattleUnitId,
      sourceSkillId: params.sourceSkillId,
      category: 'BUFF',
      modifierStat: entry.statBonus.stat,
      modifierUnit: entry.statBonus.unit,
      magnitude: entry.statBonus.perStackValue,
      stacks: newCount,
      maxStacks,
      sourceKind: 'passive_stack',
    });
    next = modRes.session;
  }

  if (gained > 0) {
    next = appendPassiveEvent(
      next,
      'PASSIVE_STACK_CHANGED',
      {
        actorBattleUnitId: params.ownerBattleUnitId,
        targetBattleUnitId: params.ownerBattleUnitId,
        skillId: params.sourceSkillId,
        message: `${owner.displayName} gained ${params.stackName} (${newCount}/${maxStacks})`,
        payload: {
          skillName: params.sourceSkillName,
          stackId: params.stackId,
          stackName: params.stackName,
          count: newCount,
          maxStacks,
          gained,
        },
      },
      params.emittedCollector
    ).session;
  }

  return { session: next, gained, newCount };
}

export function consumePassiveStacks(
  session: CombatSession,
  ownerBattleUnitId: string,
  stackId: string,
  amount?: number
): { readonly session: CombatSession; readonly consumed: number; readonly remaining: number } {
  const existingList = session.passiveStacks?.[ownerBattleUnitId] ?? [];
  const idx = existingList.findIndex((s) => s.stackId === stackId);
  if (idx < 0) return { session, consumed: 0, remaining: 0 };

  const existing = existingList[idx];
  const consumeCount =
    typeof amount === 'number' ? Math.max(0, Math.min(existing.count, Math.floor(amount))) : existing.count;
  const remaining = Math.max(0, existing.count - consumeCount);
  if (consumeCount === 0) return { session, consumed: 0, remaining };

  const updated = existingList.map((s, i) => (i === idx ? { ...s, count: remaining } : s));
  let next: CombatSession = {
    ...session,
    passiveStacks: {
      ...(session.passiveStacks ?? {}),
      [ownerBattleUnitId]: updated,
    },
  };

  if (existing.statBonus) {
    if (remaining === 0) {
      next = removePassiveModifierStatus(
        next,
        ownerBattleUnitId,
        `passive_stack:${ownerBattleUnitId}:${stackId}`
      ).session;
    } else {
      next = upsertPassiveModifierStatus(next, ownerBattleUnitId, {
        sourceEffectKey: `passive_stack:${ownerBattleUnitId}:${stackId}`,
        statusId: stackId,
        displayName: `${existing.name} ×${remaining}`,
        sourceBattleUnitId: ownerBattleUnitId,
        sourceSkillId: existing.sourceSkillId,
        category: 'BUFF',
        modifierStat: existing.statBonus.stat,
        modifierUnit: existing.statBonus.unit,
        magnitude: existing.statBonus.perStackValue,
        stacks: remaining,
        maxStacks: existing.maxStacks,
        sourceKind: 'passive_stack',
      }).session;
    }
  }

  return { session: next, consumed: consumeCount, remaining };
}

// =============================================================================
// TEAM AURA & CONTINUOUS MODIFIER SYNC (SOURCE-BOUND, ZERO DUPLICATES)
// =============================================================================

export function syncTeamAurasAndContinuousPassives(
  session: CombatSession,
  options?: { readonly emitAuraEvents?: boolean; readonly emittedCollector?: CombatEventRecord[] }
): CombatSession {
  if (isTerminalOrDisposed(session)) return session;
  const subs = session.passiveSubscriptions ?? [];
  if (subs.length === 0) return session;

  let next = session;

  for (const sub of subs) {
    if (sub.triggerType !== 'WHILE_SOURCE_ALIVE') continue;
    const owner = getCombatUnitById(next, sub.ownerBattleUnitId);
    const passiveDef = getResolvedPassiveDefinition(owner);
    const effect = passiveDef?.effects[0];
    if (!owner || !passiveDef || !effect) continue;

    const spec = mapModifierCategoryToStatusStat(effect);
    if (!spec || spec.value === 0) continue;

    const sourceAlive = isUnitAlive(owner);
    const targetPool = sub.isTeamAura
      ? sub.ownerSide === 'player'
        ? next.playerUnits
        : next.enemyUnits
      : [owner];

    const runtime = getOrCreateRuntimeState(next, sub.subscriptionId);
    let anyChanged = false;

    const isSharedUniqueAura = sub.isTeamAura && sub.skillId === 'monster_moth_moonlit_aura';

    for (const target of targetPool) {
      if (isSharedUniqueAura) {
        const sourceEffectKey = `passive_aura_shared:${sub.ownerSide}:${sub.skillId}:${target.battleUnitId}`;
        const activeOtherSub = subs.find((otherSub) => {
          if (otherSub.ownerSide !== sub.ownerSide || otherSub.skillId !== sub.skillId) {
            return false;
          }
          if (otherSub.ownerBattleUnitId === target.battleUnitId) {
            return false;
          }
          const otherOwner = getCombatUnitById(next, otherSub.ownerBattleUnitId);
          return Boolean(otherOwner && isUnitAlive(otherOwner));
        });
        const shouldHaveShared = isUnitAlive(target) && Boolean(activeOtherSub);
        if (shouldHaveShared && activeOtherSub) {
          const res = upsertPassiveModifierStatus(next, target.battleUnitId, {
            sourceEffectKey,
            statusId: `AURA_${sub.skillId.toUpperCase()}`,
            displayName: sub.skillName,
            description: passiveDef.description,
            sourceBattleUnitId: activeOtherSub.ownerBattleUnitId,
            sourceSkillId: sub.skillId,
            category: 'BUFF',
            modifierStat: spec.stat,
            modifierUnit: spec.unit,
            magnitude: spec.value,
            stacks: 1,
            maxStacks: 1,
            sourceKind: 'passive_aura',
          });
          next = res.session;
          if (res.changed) anyChanged = true;
        } else {
          const rem = removePassiveModifierStatus(next, target.battleUnitId, sourceEffectKey);
          next = rem.session;
          if (rem.removed) anyChanged = true;
        }
        continue;
      }

      const sourceEffectKey = `passive_aura:${sub.subscriptionId}:${target.battleUnitId}`;
      const shouldHave =
        sourceAlive &&
        isUnitAlive(target) &&
        (sub.isTeamAura
          ? effect.includeCaster !== false || target.battleUnitId !== owner.battleUnitId
          : target.battleUnitId === owner.battleUnitId);

      if (shouldHave) {
        const res = upsertPassiveModifierStatus(next, target.battleUnitId, {
          sourceEffectKey,
          statusId: `AURA_${sub.riderId.toUpperCase()}`,
          displayName: sub.skillName,
          description: passiveDef.description,
          sourceBattleUnitId: owner.battleUnitId,
          sourceSkillId: sub.skillId,
          category: 'BUFF',
          modifierStat: spec.stat,
          modifierUnit: spec.unit,
          magnitude: spec.value,
          stacks: 1,
          maxStacks: 1,
          sourceKind: sub.isTeamAura ? 'passive_aura' : 'passive_continuous',
        });
        next = res.session;
        if (res.changed) anyChanged = true;
      } else {
        const rem = removePassiveModifierStatus(next, target.battleUnitId, sourceEffectKey);
        next = rem.session;
        if (rem.removed) anyChanged = true;
      }
    }

    if (anyChanged && sub.isTeamAura) {
      if (sourceAlive && !runtime.conditionActive) {
        next = setRuntimeState(next, sub.subscriptionId, {
          ...runtime,
          conditionActive: true,
          activationCount: runtime.activationCount + 1,
          lastActivatedAtMs: next.simulationTimeMs,
        });
        if (options?.emitAuraEvents) {
          next = appendPassiveEvent(
            next,
            'TEAM_AURA_APPLIED',
            {
              actorBattleUnitId: owner.battleUnitId,
              targetBattleUnitId: owner.battleUnitId,
              skillId: sub.skillId,
              message: `${sub.skillName}: +${spec.value}${spec.unit === 'PERCENT_POINTS' ? '%' : ''} ${spec.stat} (Team Aura)`,
              payload: {
                skillName: sub.skillName,
                iconAsset: sub.iconAsset,
                stat: spec.stat,
                value: spec.value,
              },
            },
            options.emittedCollector
          ).session;
        }
      } else if (!sourceAlive && runtime.conditionActive) {
        next = setRuntimeState(next, sub.subscriptionId, {
          ...runtime,
          conditionActive: false,
        });
        if (options?.emitAuraEvents) {
          next = appendPassiveEvent(
            next,
            'TEAM_AURA_REMOVED',
            {
              actorBattleUnitId: sub.ownerBattleUnitId,
              targetBattleUnitId: sub.ownerBattleUnitId,
              skillId: sub.skillId,
              message: `${sub.skillName} aura faded.`,
              payload: {
                skillName: sub.skillName,
              },
            },
            options.emittedCollector
          ).session;
        }
      }
    }
  }

  return next;
}

// =============================================================================
// INITIALIZATION & CLEANUP
// =============================================================================

/**
 * Registers all unit passive subscriptions, survival charges (Wizard DP, Ghost Self-Revive),
 * and continuous team auras once per battle session. Idempotent.
 */
export function initializeBattlePassives(
  session: CombatSession,
  options?: { readonly emitEvents?: boolean; readonly emittedCollector?: CombatEventRecord[] }
): CombatSession {
  if (session.passiveInitialized || isTerminalOrDisposed(session)) {
    return session;
  }

  let next: CombatSession = session;
  const subs: PassiveSubscription[] = [];
  const states: Record<string, PassiveRuntimeState> = {};

  for (const unit of getAllCombatUnits(next)) {
    const sub = buildSubscriptionFromUnit(unit);
    if (!sub) continue;
    subs.push(sub);
    states[sub.subscriptionId] = {
      subscriptionId: sub.subscriptionId,
      activationCount: 0,
      lastActivatedAtMs: null,
      cooldownUntilMs: null,
      nextPeriodicAtMs:
        sub.periodicIntervalMs !== null
          ? next.simulationTimeMs + sub.periodicIntervalMs
          : null,
      conditionActive: false,
      thresholdCrossedOnce: false,
      consumedExecutionIds: [],
      stackCount: 0,
    };
  }

  subs.sort((a, b) => a.priority - b.priority || a.subscriptionId.localeCompare(b.subscriptionId));

  next = {
    ...next,
    passiveInitialized: true,
    passiveSubscriptions: subs,
    passiveStates: states,
    passiveStacks: next.passiveStacks ?? {},
    consumedPassiveEventKeys: next.consumedPassiveEventKeys ?? [],
    pendingCounterattacks: next.pendingCounterattacks ?? [],
    passiveChainMaxDepth: next.passiveChainMaxDepth ?? PASSIVE_DEFAULT_MAX_CHAIN_DEPTH,
    passiveChainMaxEvents: next.passiveChainMaxEvents ?? PASSIVE_DEFAULT_MAX_CHAIN_EVENTS,
  };

  // Auto-register Survival passive charges via existing Phase 04.4-C handlers!
  for (const sub of subs) {
    if (sub.category !== 'SURVIVAL_EFFECT') continue;
    const owner = getCombatUnitById(next, sub.ownerBattleUnitId);
    const passiveDef = getResolvedPassiveDefinition(owner);
    const effect = passiveDef?.effects[0];
    if (!owner || !passiveDef || !effect) continue;

    if (effect.effectType === 'DEATH_PREVENTION') {
      const dpRules = effect.deathPreventionRules;
      const condRecoveryPct = getConditionalScalingValue(
        owner,
        'passiveSkill',
        'conditional.deathPreventionRecoveryMaxHpPercent'
      );
      const resolvedPostSaveFraction =
        condRecoveryPct !== null && condRecoveryPct > 0
          ? condRecoveryPct / 100
          : effect.scalingMultiplier ?? dpRules?.postSaveHealMaxHpFraction ?? 0.15;
      next = registerDeathPreventionCharge(next, {
        chargeId: `passive_dp:${sub.subscriptionId}`,
        sourceBattleUnitId: owner.battleUnitId,
        sourceSkillId: passiveDef.skillId,
        sourceEffectKey: `passive_dp:${sub.subscriptionId}`,
        sharedTeamScope: dpRules?.sharedTeamScope ?? true,
        protectedSide: owner.side,
        protectedBattleUnitId: dpRules?.sharedTeamScope === false ? owner.battleUnitId : null,
        requiresSourceAlive: dpRules?.requiresSourceAlive ?? true,
        protectsCaster: dpRules?.protectsCaster ?? true,
        minimumHpOnSave: dpRules?.minimumHpOnSave ?? 1,
        postSaveHealFraction: resolvedPostSaveFraction,
        healScalingSource: dpRules?.healScalingSource ?? 'RECIPIENT_MAX_HP',
        remainingActivations: dpRules?.maxActivationsPerBattle ?? 1,
        maxActivations: dpRules?.maxActivationsPerBattle ?? 1,
        grantsInvincibility: false,
        grantsStatusImmunity: false,
      });
    } else if (effect.effectType === 'SELF_REVIVE') {
      const revRules = effect.selfReviveRules;
      next = registerReviveCharge(next, owner.battleUnitId, {
        chargeId: `passive_rev:${sub.subscriptionId}`,
        sourceBattleUnitId: owner.battleUnitId,
        sourceSkillId: passiveDef.skillId,
        sourceEffectKey: `passive_rev:${sub.subscriptionId}`,
        scope: revRules?.scope ?? 'SELF_ONLY',
        restoresHpFraction: effect.scalingMultiplier ?? revRules?.restoresHpFractionOfMaxHp ?? 0.3,
        healScalingSource: revRules?.healScalingSource ?? 'CASTER_MAX_HP',
        clearsExistingShields: revRules?.clearsExistingShields ?? true,
        removesRemovableStatuses: revRules?.removesRemovableBuffsAndDebuffs ?? true,
        resetsActionTimerToFullInterval: revRules?.resetsActionTimerToFullInterval ?? true,
        preservesCooldowns: revRules?.preservesActiveSkillCooldown ?? true,
        remainingActivations: revRules?.maxActivationsPerBattle ?? 1,
        maxActivations: revRules?.maxActivationsPerBattle ?? 1,
      });
    }
  }

  // Sync continuous & team aura modifiers cleanly once.
  next = syncTeamAurasAndContinuousPassives(next, {
    emitAuraEvents: options?.emitEvents ?? false,
    emittedCollector: options?.emittedCollector,
  });

  // Evaluate any initial HP thresholds or ON_BATTLE_START passives once.
  next = dispatchPassiveEvent(next, {
    triggerType: 'ON_BATTLE_START',
    eventId: `battle_start:${next.sessionId}`,
    rootActionId: `battle_start:${next.sessionId}`,
    executionId: null,
    triggerChainId: `chain_start:${next.sessionId}`,
    depth: 0,
    emittedCollector: options?.emittedCollector,
  }).session;

  for (const unit of getAllCombatUnits(next)) {
    if (!isUnitAlive(unit)) continue;
    next = evaluateHpThresholdPassivesForUnit(
      next,
      unit.battleUnitId,
      `battle_start_hp:${next.sessionId}:${unit.battleUnitId}`,
      `battle_start:${next.sessionId}`,
      options?.emittedCollector
    );
  }

  return next;
}

/**
 * Registers passive subscriptions for newly spawned units (e.g. Wave 2+ enemies),
 * syncs continuous/team auras, and evaluates their initial HP-threshold passives.
 * Idempotent by `subscriptionId`.
 */
export function registerPassiveSubscriptionsForUnits(
  session: CombatSession,
  units: readonly CombatUnit[],
  options?: { readonly emitEvents?: boolean; readonly emittedCollector?: CombatEventRecord[] }
): CombatSession {
  if (isTerminalOrDisposed(session) || units.length === 0) {
    return session;
  }

  const existingSubs = session.passiveSubscriptions ?? [];
  const existingSubIds = new Set(existingSubs.map((s) => s.subscriptionId));
  const nextSubs = [...existingSubs];
  const nextStates: Record<string, PassiveRuntimeState> = { ...(session.passiveStates ?? {}) };
  let addedAny = false;
  const addedUnitIds: string[] = [];

  for (const unit of units) {
    const sub = buildSubscriptionFromUnit(unit);
    if (!sub || existingSubIds.has(sub.subscriptionId)) continue;
    existingSubIds.add(sub.subscriptionId);
    nextSubs.push(sub);
    nextStates[sub.subscriptionId] = {
      subscriptionId: sub.subscriptionId,
      activationCount: 0,
      lastActivatedAtMs: null,
      cooldownUntilMs: null,
      nextPeriodicAtMs:
        sub.periodicIntervalMs !== null
          ? session.simulationTimeMs + sub.periodicIntervalMs
          : null,
      conditionActive: false,
      thresholdCrossedOnce: false,
      consumedExecutionIds: [],
      stackCount: 0,
    };
    addedAny = true;
    addedUnitIds.push(unit.battleUnitId);
  }

  let next: CombatSession = session;
  if (addedAny) {
    nextSubs.sort((a, b) => a.priority - b.priority || a.subscriptionId.localeCompare(b.subscriptionId));
    next = {
      ...next,
      passiveSubscriptions: nextSubs,
      passiveStates: nextStates,
    };
  }

  next = syncTeamAurasAndContinuousPassives(next, {
    emitAuraEvents: options?.emitEvents ?? false,
    emittedCollector: options?.emittedCollector,
  });

  const waveTag = `wave_${next.waveCurrent ?? 1}`;
  for (const unitId of addedUnitIds) {
    const unit = getCombatUnitById(next, unitId);
    if (!unit || !isUnitAlive(unit)) continue;
    next = evaluateHpThresholdPassivesForUnit(
      next,
      unitId,
      `wave_start_hp:${next.sessionId}:${waveTag}:${unitId}`,
      `wave_start:${next.sessionId}:${waveTag}`,
      options?.emittedCollector
    );
  }

  return next;
}

/**
 * Allows tests to register a custom passive subscription (e.g. COUNTERATTACK or
 * PERIODIC_EFFECT or loop-guard fixtures) without altering production SKILL_BY_ID.
 */
export function registerTestPassiveSubscription(
  session: CombatSession,
  subscription: PassiveSubscription
): CombatSession {
  const existing = session.passiveSubscriptions ?? [];
  if (existing.some((s) => s.subscriptionId === subscription.subscriptionId)) {
    return session;
  }
  const nextSubs = [...existing, subscription].sort(
    (a, b) => a.priority - b.priority || a.subscriptionId.localeCompare(b.subscriptionId)
  );
  return {
    ...session,
    passiveInitialized: true,
    passiveSubscriptions: nextSubs,
    passiveStates: {
      ...(session.passiveStates ?? {}),
      [subscription.subscriptionId]: {
        ...getOrCreateRuntimeState(session, subscription.subscriptionId),
        nextPeriodicAtMs:
          subscription.periodicIntervalMs !== null
            ? session.simulationTimeMs + subscription.periodicIntervalMs
            : null,
      },
    },
  };
}

/**
 * Releases all battle-local passive subscriptions, stacks, loop-guard keys, and
 * pending counterattacks on battle exit / disposal.
 */
export function cleanupBattlePassives(session: CombatSession): CombatSession {
  return {
    ...session,
    passiveInitialized: false,
    passiveSubscriptions: [],
    passiveStates: {},
    passiveStacks: {},
    consumedPassiveEventKeys: [],
    pendingCounterattacks: [],
  };
}

// =============================================================================
// PRE-EFFECT: CONDITIONAL DAMAGE MODIFIER EVALUATION
// =============================================================================

export interface PassiveDamageModifierBundle {
  readonly modifiers: readonly DamageModifier[];
  readonly criticalDamageBonus: number;
}

/**
 * Pure Pre-Effect evaluation for conditional damage passives:
 *  - Ryuki (`Dragon Contract`): +15% direct Damage Dealt vs BURN target (no DoT)
 *  - Kabuto (`Walking the Path of Heaven`): +20% direct Damage Dealt if caster SPD > target SPD (strict, no DoT)
 *  - OOO (`Core Medal`): +15pp CRIT DMG per stack (handled via effectiveStats / bonus)
 *  - Build (`Analysis Stack`): already reflected via `DAMAGE_TAKEN_REDUCTION` status modifier
 */
export function collectPassiveDamageModifiers(
  session: CombatSession,
  attacker: CombatUnit | null | undefined,
  target: CombatUnit | null | undefined,
  options?: { readonly isDot?: boolean; readonly isTrueDamage?: boolean }
): PassiveDamageModifierBundle {
  if (options?.isDot || !attacker || !target || isTerminalOrDisposed(session)) {
    return { modifiers: [], criticalDamageBonus: 0 };
  }

  const modifiers: DamageModifier[] = [];
  const subs = session.passiveSubscriptions ?? [];

  for (const sub of subs) {
    if (sub.ownerBattleUnitId !== attacker.battleUnitId) continue;
    if (!isUnitAlive(attacker)) continue;

    // Kuuga ★5 Awakening — Ultimate Warrior: +10% direct DMG while Ancient Warrior is at resolved max stacks
    if (
      sub.skillId === 'skill_heisei_01_kuuga_mighty_passive' &&
      !options?.isTrueDamage &&
      hasUnlockedAwakening(attacker, 'awk_heisei_01_kuuga_05_ultimate_warrior')
    ) {
      const passiveDef = getResolvedPassiveDefinition(attacker);
      const resolvedMaxStacks = passiveDef?.effects[0]?.stackLimit ?? 5;
      const ancientAtkStacks = attacker.statusEffects
        .filter(
          (s) =>
            s.statusId === 'ATK_UP' &&
            s.sourceSkillId === 'skill_heisei_01_kuuga_mighty_passive'
        )
        .reduce((acc, s) => Math.max(acc, s.stacks), 0);
      if (ancientAtkStacks >= resolvedMaxStacks) {
        modifiers.push({
          id: `${sub.subscriptionId}:awk_ultimate_warrior`,
          label: 'Ultimate Warrior',
          category: 'conditionalModifier',
          value: 0.1,
          appliesToDirect: true,
          appliesToDot: false,
          appliesToTrueDamage: false,
        });
      }
      continue;
    }

    if (sub.triggerType !== 'ON_CONDITIONAL_DAMAGE_EVAL') continue;

    const passiveDef = getResolvedPassiveDefinition(attacker);
    const effect = passiveDef?.effects[0];
    if (!passiveDef || !effect) continue;

    // Ryuki — Dragon Contract: +15% (+30% ★5, +2%/lvl) direct damage vs BURN
    if (
      sub.skillId === 'skill_heisei_03_ryuki_base_passive' ||
      (effect.statusEffectId === 'BURN' && typeof effect.flatValue === 'number')
    ) {
      if (hasActiveStatus(target, 'BURN')) {
        modifiers.push({
          id: sub.subscriptionId,
          label: sub.skillName,
          category: 'conditionalModifier',
          value: (effect.flatValue ?? 0) / 100,
          appliesToDirect: true,
          appliesToDot: false,
          appliesToTrueDamage: false,
        });
      }
      continue;
    }

    // Kabuto — Walking the Path of Heaven: +20% (+25% ★3, +2%/lvl) direct damage if caster effective SPD > target effective SPD
    if (
      sub.skillId === 'skill_heisei_07_kabuto_base_passive' ||
      typeof effect.damageDealtBonusPoints === 'number'
    ) {
      if (attacker.effectiveStats.speed > target.effectiveStats.speed) {
        modifiers.push({
          id: sub.subscriptionId,
          label: sub.skillName,
          category: 'conditionalModifier',
          value: (effect.damageDealtBonusPoints ?? effect.flatValue ?? 0) / 100,
          appliesToDirect: true,
          appliesToDot: false,
          appliesToTrueDamage: false,
        });
      }
    }
  }

  // Kabuto ★5 Awakening — The Man Who Rules Everything: +10% direct DMG while Clock Up SPD_UP is active
  if (
    isUnitAlive(attacker) &&
    hasUnlockedAwakening(attacker, 'awk_heisei_07_kabuto_05_the_man_who_rules_everything') &&
    attacker.statusEffects.some(
      (s) =>
        s.statusId === 'SPD_UP' &&
        s.sourceSkillId === 'skill_heisei_07_kabuto_base_active'
    )
  ) {
    modifiers.push({
      id: `awk_kabuto_05:${attacker.battleUnitId}`,
      label: 'The Man Who Rules Everything',
      category: 'conditionalModifier',
      value: 0.1,
      appliesToDirect: true,
      appliesToDot: false,
      appliesToTrueDamage: false,
    });
  }

  return { modifiers, criticalDamageBonus: 0 };
}

// =============================================================================
// COUNTERATTACK SCHEDULING (AUTHORITATIVE ACTION SCHEDULER — NO NESTED LOOPS)
// =============================================================================

export function scheduleCounterattack(
  session: CombatSession,
  entry: Omit<PendingCounterattackEntry, 'counterId' | 'createdAtMs'>,
  emittedCollector?: CombatEventRecord[]
): CombatSession {
  if (isTerminalOrDisposed(session)) return session;
  const actor = getCombatUnitById(session, entry.actorBattleUnitId);
  const target = getCombatUnitById(session, entry.targetBattleUnitId);
  if (!isUnitAlive(actor) || !isUnitAlive(target)) return session;

  const existing = session.pendingCounterattacks ?? [];
  if (existing.length >= MAX_PENDING_COUNTERATTACKS) return session;
  if (existing.some((c) => c.rootActionId === entry.rootActionId && c.actorBattleUnitId === entry.actorBattleUnitId)) {
    return session;
  }

  const counterEntry: PendingCounterattackEntry = {
    ...entry,
    counterId: `ctr_${session.sessionId}_${existing.length + 1}_${session.eventSequence + 1}`,
    createdAtMs: session.simulationTimeMs,
  };

  let next: CombatSession = {
    ...session,
    pendingCounterattacks: [...existing, counterEntry],
  };

  next = appendPassiveEvent(
    next,
    'COUNTERATTACK_SCHEDULED',
    {
      actorBattleUnitId: entry.actorBattleUnitId,
      targetBattleUnitId: entry.targetBattleUnitId,
      actionId: entry.rootActionId,
      skillId: entry.sourceSkillId,
      message: `${actor.displayName} prepares ${entry.sourceSkillName} counterattack!`,
      payload: {
        counterId: counterEntry.counterId,
        skillName: entry.sourceSkillName,
        scalingMultiplier: entry.scalingMultiplier,
        triggerChainId: entry.triggerChainId,
      },
    },
    emittedCollector
  ).session;

  return next;
}

export function popNextPendingCounterattack(
  session: CombatSession
): { readonly session: CombatSession; readonly entry: PendingCounterattackEntry | null } {
  const queue = session.pendingCounterattacks ?? [];
  if (queue.length === 0) return { session, entry: null };
  const [entry, ...rest] = queue;
  return {
    session: {
      ...session,
      pendingCounterattacks: rest,
    },
    entry,
  };
}

// =============================================================================
// EVENT-DRIVEN PASSIVE DISPATCHER (CHECKPOINTS + LOOP PROTECTION)
// =============================================================================

export interface PassiveDispatchContext {
  readonly triggerType: PassiveTriggerType;
  readonly eventId: string;
  readonly rootActionId: string;
  readonly executionId: string | null;
  readonly triggerChainId: string;
  readonly depth: number;
  readonly actorBattleUnitId?: string;
  readonly targetBattleUnitId?: string;
  readonly skillId?: string | null;
  readonly skillSlot?: SkillSlotKey | null;
  readonly isBasicAttack?: boolean;
  readonly isDot?: boolean;
  readonly isCritical?: boolean;
  readonly isBlocked?: boolean;
  readonly isFromPassive?: boolean;
  readonly isActionCanceled?: boolean;
  readonly damageResult?: DamageResult;
  readonly statusId?: string;
  readonly randomSource?: CombatRandomSource;
  readonly emittedCollector?: CombatEventRecord[];
  readonly chainEventCounter?: { count: number };
}

export interface PassiveDispatchResult {
  readonly session: CombatSession;
  readonly triggeredCount: number;
  readonly loopGuardStopped: boolean;
}

function tryConsumePassiveEventKey(
  session: CombatSession,
  key: string
): { readonly ok: boolean; readonly session: CombatSession } {
  const existing = session.consumedPassiveEventKeys ?? [];
  if (existing.includes(key)) {
    return { ok: false, session };
  }
  return {
    ok: true,
    session: {
      ...session,
      consumedPassiveEventKeys: pushBounded(existing, key, MAX_CONSUMED_PASSIVE_EVENT_KEYS),
    },
  };
}

function evaluateSingleSubscription(
  session: CombatSession,
  sub: PassiveSubscription,
  ctx: PassiveDispatchContext
): { readonly session: CombatSession; readonly committed: boolean } {
  if (isTerminalOrDisposed(session)) return { session, committed: false };

  const owner = getCombatUnitById(session, sub.ownerBattleUnitId);
  if (!owner) return { session, committed: false };

  // Survival effects already run through evaluateLethalSurvivalBeforeDefeat.
  if (sub.category === 'SURVIVAL_EFFECT' || sub.triggerType === 'WHILE_SOURCE_ALIVE') {
    return { session, committed: false };
  }

  // Trigger chain protection: block passive-generated events from chaining unless opted in.
  if (ctx.isFromPassive && !sub.allowsPassiveChain) {
    return { session, committed: false };
  }

  // Ownership / target matching by trigger type
  switch (sub.triggerType) {
    case 'ON_DAMAGE_DEALT':
    case 'ON_CRITICAL':
    case 'ON_BASIC_ATTACK':
    case 'ON_SKILL_CAST':
    case 'ON_ACTION_COMPLETED':
    case 'ON_HIT':
    case 'ON_KILL':
      if (ctx.actorBattleUnitId !== sub.ownerBattleUnitId) return { session, committed: false };
      break;
    case 'ON_DAMAGE_RECEIVED':
    case 'ON_BLOCK':
    case 'ON_HP_THRESHOLD':
    case 'ON_STATUS_APPLIED':
      if (ctx.targetBattleUnitId !== sub.ownerBattleUnitId) return { session, committed: false };
      break;
    case 'ON_ALLY_DEFEATED':
      if (ctx.targetBattleUnitId === sub.ownerBattleUnitId) return { session, committed: false };
      const defeated = ctx.targetBattleUnitId
        ? getCombatUnitById(session, ctx.targetBattleUnitId)
        : null;
      if (!defeated || defeated.side !== sub.ownerSide) return { session, committed: false };
      break;
    default:
      break;
  }

  // DoT exclusion guard
  if (sub.excludesDamageOverTime && ctx.isDot) {
    return { session, committed: false };
  }

  // Alive guard (non-defeat triggers require owner alive)
  if (!isUnitAlive(owner)) {
    return { session, committed: false };
  }

  // Canceled / invalid ability guard
  if (ctx.isActionCanceled) {
    return { session, committed: false };
  }

  // Duplicate event guard
  const dedupKey = `${sub.subscriptionId}|${ctx.eventId}`;
  const dedupRes = tryConsumePassiveEventKey(session, dedupKey);
  if (!dedupRes.ok) return { session, committed: false };

  let next = dedupRes.session;
  const runtime = getOrCreateRuntimeState(next, sub.subscriptionId);

  // Max activation count check
  if (sub.maxActivations !== null && runtime.activationCount >= sub.maxActivations) {
    // Special case: Agito Evolution of Light still maintains continuous DEF_UP while HP < 50%!
    if (sub.skillId === 'skill_heisei_02_agito_ground_passive') {
      return evaluateAgitoHpThreshold(next, sub, owner, runtime, ctx);
    }
    return { session, committed: false };
  }

  // Internal cooldown check
  if (runtime.cooldownUntilMs !== null && next.simulationTimeMs < runtime.cooldownUntilMs) {
    return { session, committed: false };
  }

  // Once-per-execution guard (multi-hit / AoE -> max 1 trigger per execution)
  if (
    sub.oncePerExecution &&
    ctx.executionId &&
    runtime.consumedExecutionIds.includes(ctx.executionId)
  ) {
    return { session, committed: false };
  }

  const passiveDef = getResolvedPassiveDefinition(owner);
  const firstEff = passiveDef?.effects[0];
  if (!passiveDef || !firstEff) {
    return { session, committed: false };
  }

  // --- Skill-Specific Rules (Data-Driven via Skill IDs & Effect Metadata) ---

  // 1. Kuuga — Ancient Warrior: +5% ATK stack (max 5, per execution, no DoT)
  if (sub.skillId === 'skill_heisei_01_kuuga_mighty_passive') {
    const res = applyStatusEffect(next, {
      casterBattleUnitId: owner.battleUnitId,
      targetBattleUnitId: owner.battleUnitId,
      sourceEffectKey: `passive:${sub.subscriptionId}:${runtime.activationCount + 1}`,
      skillId: sub.skillId,
      statusIdOverride: 'ATK_UP',
      magnitudeOverride: firstEff.flatValue ?? 5,
      stackCountOverride: 1,
      maxStacksOverride: firstEff.stackLimit ?? 5,
      durationModeOverride: 'BATTLE_LONG',
      stackingRuleOverride: 'STACK',
      forceGuaranteed: true,
      bypassResistance: true,
      emittedEvents: ctx.emittedCollector,
    });
    if (res.outcome !== 'applied' && res.outcome !== 'refreshed' && res.outcome !== 'stacked') {
      return { session, committed: false };
    }
    next = commitActivation(res.session, sub, runtime, ctx, `${owner.displayName}: ${sub.skillName} (+${firstEff.flatValue ?? 5}% ATK)`);
    return { session: next, committed: true };
  }

  // 2. Agito — Evolution of Light: continuous DEF +25% while HP < 50% + 1× 15% Max HP heal
  if (sub.skillId === 'skill_heisei_02_agito_ground_passive') {
    return evaluateAgitoHpThreshold(next, sub, owner, runtime, ctx);
  }

  // 3. Faiz — Photon Blood: on Critical Hit -> SPD_UP (+15%/+20% ★3) for 5s (refreshes)
  //    + Overcharged Photon (★5 / Skill Level bonus): linked CRIT_DMG_UP
  if (sub.skillId === 'skill_heisei_04_faiz_base_passive') {
    if (!ctx.isCritical || ctx.isDot) return { session, committed: false };
    const photonDuration = firstEff.durationSeconds ?? 5;
    const res = applyStatusEffect(next, {
      casterBattleUnitId: owner.battleUnitId,
      targetBattleUnitId: owner.battleUnitId,
      sourceEffectKey: `passive:${sub.subscriptionId}:spd`,
      skillId: sub.skillId,
      statusIdOverride: 'SPD_UP',
      magnitudeOverride: firstEff.flatValue ?? 15,
      durationSecondsOverride: photonDuration,
      forceGuaranteed: true,
      emittedEvents: ctx.emittedCollector,
    });
    if (res.outcome !== 'applied' && res.outcome !== 'refreshed' && res.outcome !== 'stacked') {
      return { session, committed: false };
    }
    next = res.session;
    const critDmgBonus =
      getConditionalScalingValue(owner, 'passiveSkill', 'conditional.photonBloodCritDamagePoints') ??
      (hasUnlockedAwakening(owner, 'awk_heisei_04_faiz_05_overcharged_photon') ? 25 : 0);
    if (critDmgBonus > 0) {
      const cdRes = applyStatusEffect(next, {
        casterBattleUnitId: owner.battleUnitId,
        targetBattleUnitId: owner.battleUnitId,
        sourceEffectKey: `passive:${sub.subscriptionId}:crit_dmg`,
        skillId: sub.skillId,
        statusIdOverride: 'CRIT_DMG_UP',
        magnitudeOverride: critDmgBonus,
        durationSecondsOverride: photonDuration,
        forceGuaranteed: true,
        emittedEvents: ctx.emittedCollector,
      });
      next = cdRes.session;
      if (
        hasUnlockedAwakening(owner, 'awk_heisei_04_faiz_05_overcharged_photon') &&
        (cdRes.outcome === 'applied' || cdRes.outcome === 'refreshed')
      ) {
        next = appendPassiveEvent(
          next,
          'AWAKENING_EFFECT_ACTIVATED',
          {
            actorBattleUnitId: owner.battleUnitId,
            targetBattleUnitId: owner.battleUnitId,
            skillId: sub.skillId,
            message: `${owner.displayName}: Overcharged Photon (+${critDmgBonus}pp CRIT DMG)`,
            payload: {
              awakeningId: 'awk_heisei_04_faiz_05_overcharged_photon',
              label: 'OVERCHARGED PHOTON',
              bonusCritDamagePoints: critDmgBonus,
            },
          },
          ctx.emittedCollector
        ).session;
      }
    }
    next = commitActivation(next, sub, runtime, ctx, `${owner.displayName}: ${sub.skillName} (+${firstEff.flatValue ?? 15}% SPD)`);
    return { session: next, committed: true };
  }

  // 4. Blade — Rouse Combination: +1 Rouse Stack per Basic or Active execution (max 5)
  if (sub.skillId === 'skill_heisei_05_blade_base_passive') {
    if (ctx.skillSlot !== 'basicAttack' && ctx.skillSlot !== 'activeSkill') {
      return { session, committed: false };
    }
    const stackRes = grantPassiveStack(next, {
      ownerBattleUnitId: owner.battleUnitId,
      sourceSkillId: sub.skillId,
      sourceSkillName: sub.skillName,
      stackId: sub.stackId ?? 'STACK_ROUSE_STACK',
      stackName: sub.stackName ?? 'Rouse Stack',
      amount: 1,
      maxStacks: firstEff.stackLimit ?? 5,
      executionId: ctx.executionId,
      emittedCollector: ctx.emittedCollector,
    });
    if (stackRes.gained <= 0) return { session, committed: false };
    next = commitActivation(
      stackRes.session,
      sub,
      { ...runtime, stackCount: stackRes.newCount },
      ctx,
      `${owner.displayName}: ${sub.stackName ?? 'Rouse Stack'} ${stackRes.newCount}/${firstEff.stackLimit ?? 5}`
    );
    return { session: next, committed: true };
  }

  // 5. Kiva — Fangire Blood: after Basic Attack -> 50% Bleed (1 stack, limit 5, 10s) on surviving target
  if (sub.skillId === 'skill_heisei_09_kiva_base_passive') {
    if (!ctx.isBasicAttack || !ctx.targetBattleUnitId) return { session, committed: false };
    const target = getCombatUnitById(next, ctx.targetBattleUnitId);
    if (!isUnitAlive(target)) return { session, committed: false };

    const prob = firstEff.activationProbability ?? 50;
    const rng = nextPassiveRngRoll(next, ctx.randomSource);
    next = { ...next, passiveRngState: rng.nextRngState };
    if (rng.roll * 100 >= prob) {
      return { session: next, committed: false };
    }
    const res = applyStatusEffect(next, {
      casterBattleUnitId: owner.battleUnitId,
      targetBattleUnitId: target.battleUnitId,
      sourceEffectKey: `passive:${sub.subscriptionId}:${ctx.executionId ?? ctx.eventId}`,
      skillId: sub.skillId,
      statusIdOverride: 'BLEED',
      stackCountOverride: firstEff.stackCountApplied ?? 1,
      maxStacksOverride: firstEff.stackLimit ?? 5,
      durationSecondsOverride: firstEff.durationSeconds ?? 10,
      forceGuaranteed: true, // Passive probability already rolled deterministically above
      emittedEvents: ctx.emittedCollector,
    });
    if (res.outcome !== 'applied' && res.outcome !== 'refreshed' && res.outcome !== 'stacked') {
      return { session: res.session, committed: false };
    }
    next = commitActivation(res.session, sub, runtime, ctx, `${owner.displayName}: ${sub.skillName} (Bleed → ${target.displayName})`);
    return { session: next, committed: true };
  }

  // 6. Decade — Master of Rider Cards: strictly Attack Ride: Dimension Slash (max 1/exec, cap 3)
  if (sub.skillId === 'skill_heisei_10_decade_base_passive') {
    if (ctx.skillId !== 'skill_heisei_10_decade_base_active') {
      return { session, committed: false };
    }
    const stackRes = grantPassiveStack(next, {
      ownerBattleUnitId: owner.battleUnitId,
      sourceSkillId: sub.skillId,
      sourceSkillName: sub.skillName,
      stackId: 'DECADE_RIDER_CARD',
      stackName: 'Rider Card',
      amount: 1,
      maxStacks: firstEff.stackLimit ?? 3,
      executionId: ctx.executionId,
      emittedCollector: ctx.emittedCollector,
    });
    if (stackRes.gained <= 0) return { session, committed: false };
    next = commitActivation(
      stackRes.session,
      sub,
      { ...runtime, stackCount: stackRes.newCount },
      ctx,
      `${owner.displayName}: Rider Card ${stackRes.newCount}/3`
    );
    return { session: next, committed: true };
  }

  // 7. OOO — Core Medal Resonance: Basic or Active (max 1 multi-hit, no Ult/DoT), +15pp CRIT DMG/stack
  if (sub.skillId === 'skill_heisei_12_ooo_base_passive') {
    if (ctx.skillSlot !== 'basicAttack' && ctx.skillSlot !== 'activeSkill') {
      return { session, committed: false };
    }
    const stackRes = grantPassiveStack(next, {
      ownerBattleUnitId: owner.battleUnitId,
      sourceSkillId: sub.skillId,
      sourceSkillName: sub.skillName,
      stackId: 'OOO_CORE_MEDAL',
      stackName: 'Core Medal',
      amount: firstEff.resourceAmount ?? 1,
      maxStacks: firstEff.stackLimit ?? 3,
      executionId: ctx.executionId,
      statBonus: {
        stat: 'CRIT_DMG',
        perStackValue: firstEff.bonusCritDamagePointsPerStack ?? 15,
        unit: 'PERCENT_POINTS',
      },
      emittedCollector: ctx.emittedCollector,
    });
    if (stackRes.gained <= 0) return { session, committed: false };
    next = commitActivation(
      stackRes.session,
      sub,
      { ...runtime, stackCount: stackRes.newCount },
      ctx,
      `${owner.displayName}: Core Medal ${stackRes.newCount}/3`
    );
    return { session: next, committed: true };
  }

  // 8. Gaim — Unbreakable Samurai: incoming direct attack (multi-hit max 1, non-retroactive), +5% DEF/stack
  if (sub.skillId === 'skill_heisei_15_gaim_base_passive') {
    if (ctx.isDot) return { session, committed: false };
    const stackRes = grantPassiveStack(next, {
      ownerBattleUnitId: owner.battleUnitId,
      sourceSkillId: sub.skillId,
      sourceSkillName: sub.skillName,
      stackId: 'GAIM_ARMOR_STACK',
      stackName: 'Armor Stack',
      amount: firstEff.resourceAmount ?? 1,
      maxStacks: firstEff.stackLimit ?? 5,
      executionId: ctx.executionId,
      statBonus: {
        stat: 'DEF',
        perStackValue: firstEff.perStackDefBonusPoints ?? 5,
        unit: 'PERCENT_POINTS',
      },
      emittedCollector: ctx.emittedCollector,
    });
    if (stackRes.gained <= 0) return { session, committed: false };
    next = commitActivation(
      stackRes.session,
      sub,
      { ...runtime, stackCount: stackRes.newCount },
      ctx,
      `${owner.displayName}: Armor Stack ${stackRes.newCount}/5`
    );
    return { session: next, committed: true };
  }

  // 9. Drive — Top Gear: Basic or Active (multi-hit max 1, no DoT), +5% SPD/stack (preserves Action Timer ratio!)
  if (sub.skillId === 'skill_heisei_16_drive_base_passive') {
    if (ctx.skillSlot !== 'basicAttack' && ctx.skillSlot !== 'activeSkill') {
      return { session, committed: false };
    }
    const stackRes = grantPassiveStack(next, {
      ownerBattleUnitId: owner.battleUnitId,
      sourceSkillId: sub.skillId,
      sourceSkillName: sub.skillName,
      stackId: 'DRIVE_GEAR_STACK',
      stackName: 'Gear Stack',
      amount: firstEff.resourceAmount ?? 1,
      maxStacks: firstEff.stackLimit ?? 5,
      executionId: ctx.executionId,
      statBonus: {
        stat: 'SPD',
        perStackValue: firstEff.perStackSpdBonusPoints ?? 5,
        unit: 'PERCENT_POINTS',
      },
      emittedCollector: ctx.emittedCollector,
    });
    if (stackRes.gained <= 0) return { session, committed: false };
    next = commitActivation(
      stackRes.session,
      sub,
      { ...runtime, stackCount: stackRes.newCount },
      ctx,
      `${owner.displayName}: Gear Stack ${stackRes.newCount}/5`
    );
    return { session: next, committed: true };
  }

  // 10. Build — Best Match Analysis: incoming direct attack (multi-hit max 1, no DoT), +4% DMG RED/stack
  if (sub.skillId === 'skill_heisei_19_build_base_passive') {
    if (ctx.isDot) return { session, committed: false };
    const stackRes = grantPassiveStack(next, {
      ownerBattleUnitId: owner.battleUnitId,
      sourceSkillId: sub.skillId,
      sourceSkillName: sub.skillName,
      stackId: 'BUILD_ANALYSIS_STACK',
      stackName: 'Analysis Stack',
      amount: firstEff.resourceAmount ?? 1,
      maxStacks: firstEff.stackLimit ?? 5,
      executionId: ctx.executionId,
      statBonus: {
        stat: 'DAMAGE_TAKEN_REDUCTION',
        perStackValue: firstEff.perStackDamageReductionPoints ?? 4,
        unit: 'PERCENT_POINTS',
      },
      emittedCollector: ctx.emittedCollector,
    });
    if (stackRes.gained <= 0) return { session, committed: false };
    next = commitActivation(
      stackRes.session,
      sub,
      { ...runtime, stackCount: stackRes.newCount },
      ctx,
      `${owner.displayName}: Analysis Stack ${stackRes.newCount}/5`
    );
    return { session: next, committed: true };
  }

  // 11. Zi-O — King of Time: Active or Ultimate (AoE max 1, canceled excluded), +8% DEF/stack
  if (sub.skillId === 'skill_heisei_20_zi_o_base_passive') {
    if (ctx.skillSlot !== 'activeSkill' && ctx.skillSlot !== 'ultimateSkill') {
      return { session, committed: false };
    }
    const stackRes = grantPassiveStack(next, {
      ownerBattleUnitId: owner.battleUnitId,
      sourceSkillId: sub.skillId,
      sourceSkillName: sub.skillName,
      stackId: 'ZIO_TIME_STACK',
      stackName: 'Time Stack',
      amount: firstEff.resourceAmount ?? 1,
      maxStacks: firstEff.stackLimit ?? 5,
      executionId: ctx.executionId,
      statBonus: {
        stat: 'DEF',
        perStackValue: firstEff.perStackDefBonusPoints ?? 8,
        unit: 'PERCENT_POINTS',
      },
      emittedCollector: ctx.emittedCollector,
    });
    if (stackRes.gained <= 0) return { session, committed: false };
    next = commitActivation(
      stackRes.session,
      sub,
      { ...runtime, stackCount: stackRes.newCount },
      ctx,
      `${owner.displayName}: Time Stack ${stackRes.newCount}/5`
    );
    return { session: next, committed: true };
  }

  // --- Monster Passives (Balance V1.0 — Phase 05.9-E) ---

  // Ancient Grunt — Primal Instinct: ATK +12% while HP <= 35% (non-stacking conditional)
  if (sub.skillId === 'monster_grunt_primal_instinct') {
    return evaluateMonsterHpThresholdModifier(next, sub, owner, runtime, ctx, {
      keySuffix: 'atk_up',
      statusId: 'ATK_UP',
      modifierStat: 'ATK',
      magnitude: firstEff.flatValue ?? 12,
      conditionLabel: 'HP <= 35%',
      isSatisfied: (hpRatio) => hpRatio <= 0.35 + 1e-9,
    });
  }

  // Mantis Stalker — Predator Instinct: SPD +10% while HP > 70% (non-stacking conditional)
  if (sub.skillId === 'monster_mantis_predator_instinct') {
    return evaluateMonsterHpThresholdModifier(next, sub, owner, runtime, ctx, {
      keySuffix: 'spd_up',
      statusId: 'SPD_UP',
      modifierStat: 'SPD',
      magnitude: firstEff.flatValue ?? 10,
      conditionLabel: 'HP > 70%',
      isSatisfied: (hpRatio) => hpRatio > 0.70 + 1e-9,
    });
  }

  // Spider Boss — Ancient Predator: ATK +12% while HP <= 45% (non-stacking conditional)
  if (sub.skillId === 'monster_spider_ancient_predator') {
    return evaluateMonsterHpThresholdModifier(next, sub, owner, runtime, ctx, {
      keySuffix: 'atk_up',
      statusId: 'ATK_UP',
      modifierStat: 'ATK',
      magnitude: firstEff.flatValue ?? 12,
      conditionLabel: 'HP <= 45%',
      isSatisfied: (hpRatio) => hpRatio <= 0.45 + 1e-9,
    });
  }

  // Bat Monster — Night Hunter: after successfully using Active Skill, SPD +8% for 2 owner actions (refresh without stacking)
  if (sub.skillId === 'monster_bat_night_hunter') {
    if (ctx.skillSlot !== 'activeSkill') {
      return { session, committed: false };
    }
    const res = applyStatusEffect(next, {
      casterBattleUnitId: owner.battleUnitId,
      targetBattleUnitId: owner.battleUnitId,
      sourceEffectKey: `passive:${sub.subscriptionId}:spd_up:${ctx.eventId}`,
      skillId: sub.skillId,
      actionId: ctx.rootActionId,
      statusIdOverride: 'SPD_UP',
      magnitudeOverride: firstEff.flatValue ?? 8,
      stackCountOverride: 1,
      maxStacksOverride: 1,
      durationModeOverride: 'ACTIONS',
      durationActionsOverride: firstEff.durationActions ?? 2,
      stackingRuleOverride: 'UNIQUE',
      refreshRuleOverride: 'REFRESH_DURATION',
      forceGuaranteed: true,
      bypassResistance: true,
      emittedEvents: ctx.emittedCollector,
    });
    if (res.outcome !== 'applied' && res.outcome !== 'refreshed') {
      return { session, committed: false };
    }
    next = commitActivation(
      res.session,
      sub,
      runtime,
      ctx,
      `${owner.displayName}: ${sub.skillName} (+${firstEff.flatValue ?? 8}% SPD, 2 actions)`
    );
    return { session: next, committed: true };
  }

  // 12. Generic Counterattack Subscription (schema-driven, scheduled through Action Scheduler)
  if (sub.category === 'COUNTERATTACK') {
    if (!ctx.actorBattleUnitId || ctx.actorBattleUnitId === owner.battleUnitId) {
      return { session, committed: false };
    }
    const prob = sub.probabilityPercent ?? 100;
    if (prob < 100) {
      const rng = nextPassiveRngRoll(next, ctx.randomSource);
      next = { ...next, passiveRngState: rng.nextRngState };
      if (rng.roll * 100 >= prob) return { session: next, committed: false };
    }
    next = scheduleCounterattack(
      next,
      {
        actorBattleUnitId: owner.battleUnitId,
        targetBattleUnitId: ctx.actorBattleUnitId,
        sourceSkillId: sub.skillId,
        sourceSkillName: sub.skillName,
        scalingMultiplier: firstEff.scalingMultiplier ?? 1.0,
        rootActionId: ctx.rootActionId,
        triggerChainId: ctx.triggerChainId,
      },
      ctx.emittedCollector
    );
    next = commitActivation(next, sub, runtime, ctx, `${owner.displayName}: ${sub.skillName} (Counter)`);
    return { session: next, committed: true };
  }

  // 13. Generic Periodic / Test Buff Subscription
  if (sub.category === 'PERIODIC_EFFECT' || sub.category === 'REACTIVE_EFFECT') {
    const prob = sub.probabilityPercent;
    if (prob !== null && prob < 100) {
      const rng = nextPassiveRngRoll(next, ctx.randomSource);
      next = { ...next, passiveRngState: rng.nextRngState };
      if (rng.roll * 100 >= prob) return { session: next, committed: false };
    }
    if (firstEff.effectType === 'HEAL') {
      const healRes = applyHealingToUnit(next, {
        casterBattleUnitId: owner.battleUnitId,
        targetBattleUnitId: owner.battleUnitId,
        skillId: sub.skillId,
        sourceEffectKey: `passive:${sub.subscriptionId}:${ctx.eventId}`,
        effect: firstEff,
      });
      next = healRes.session;
    } else if (firstEff.effectType === 'APPLY_BUFF' && firstEff.statusEffectId) {
      const app = applyStatusEffect(next, {
        casterBattleUnitId: owner.battleUnitId,
        targetBattleUnitId: owner.battleUnitId,
        sourceEffectKey: `passive:${sub.subscriptionId}:${ctx.eventId}`,
        skillId: sub.skillId,
        statusIdOverride: firstEff.statusEffectId,
        magnitudeOverride: firstEff.flatValue ?? undefined,
        durationSecondsOverride: firstEff.durationSeconds,
        forceGuaranteed: true,
        emittedEvents: ctx.emittedCollector,
      });
      next = app.session;
    }
    next = commitActivation(next, sub, runtime, ctx, `${owner.displayName}: ${sub.skillName}`);
    return { session: next, committed: true };
  }

  return { session, committed: false };
}

function evaluateMonsterHpThresholdModifier(
  session: CombatSession,
  sub: PassiveSubscription,
  owner: CombatUnit,
  runtime: PassiveRuntimeState,
  ctx: PassiveDispatchContext,
  config: {
    readonly keySuffix: string;
    readonly statusId: string;
    readonly modifierStat: 'ATK' | 'SPD';
    readonly magnitude: number;
    readonly conditionLabel: string;
    readonly isSatisfied: (hpRatio: number) => boolean;
  }
): { readonly session: CombatSession; readonly committed: boolean } {
  const maxHp = getUnitMaxHp(owner);
  if (maxHp <= 0 || !isUnitAlive(owner)) return { session, committed: false };

  const hpRatio = owner.currentHp / maxHp;
  const satisfied = config.isSatisfied(hpRatio);
  const sourceEffectKey = `passive_cond:${sub.subscriptionId}:${config.keySuffix}`;
  let next = session;
  let committed = false;

  if (satisfied && !runtime.conditionActive) {
    const res = upsertPassiveModifierStatus(next, owner.battleUnitId, {
      sourceEffectKey,
      statusId: config.statusId,
      displayName: sub.skillName,
      description: `While ${config.conditionLabel}: +${config.magnitude}% ${config.modifierStat}`,
      sourceBattleUnitId: owner.battleUnitId,
      sourceSkillId: sub.skillId,
      category: 'BUFF',
      modifierStat: config.modifierStat,
      modifierUnit: 'PERCENT_POINTS',
      magnitude: config.magnitude,
      stacks: 1,
      maxStacks: 1,
      sourceKind: 'passive_continuous',
    });
    next = res.session;
    committed = res.changed;
    next = setRuntimeState(next, sub.subscriptionId, {
      ...runtime,
      conditionActive: true,
      activationCount: runtime.activationCount + (res.changed ? 1 : 0),
      lastActivatedAtMs: res.changed ? next.simulationTimeMs : runtime.lastActivatedAtMs,
    });
    if (res.changed) {
      next = appendPassiveEvent(
        next,
        'CONDITIONAL_EFFECT_APPLIED',
        {
          actorBattleUnitId: owner.battleUnitId,
          targetBattleUnitId: owner.battleUnitId,
          skillId: sub.skillId,
          message: `${owner.displayName}: ${sub.skillName} (+${config.magnitude}% ${config.modifierStat} while ${config.conditionLabel})`,
          payload: {
            skillName: sub.skillName,
            condition: config.conditionLabel,
            stat: config.modifierStat,
            value: config.magnitude,
            active: true,
          },
        },
        ctx.emittedCollector
      ).session;
    }
  } else if (!satisfied && runtime.conditionActive) {
    const remRes = removePassiveModifierStatus(next, owner.battleUnitId, sourceEffectKey);
    next = remRes.session;
    committed = remRes.removed;
    next = setRuntimeState(next, sub.subscriptionId, {
      ...runtime,
      conditionActive: false,
    });
  }

  return { session: next, committed };
}

function evaluateAgitoHpThreshold(
  session: CombatSession,
  sub: PassiveSubscription,
  owner: CombatUnit,
  runtime: PassiveRuntimeState,
  ctx: PassiveDispatchContext
): { readonly session: CombatSession; readonly committed: boolean } {
  const maxHp = getUnitMaxHp(owner);
  if (maxHp <= 0 || !isUnitAlive(owner)) return { session, committed: false };

  const belowHalf = owner.currentHp / maxHp < 0.5;
  const defKey = `passive_cond:${sub.subscriptionId}:def_up`;
  let next = session;
  let committed = false;

  const resolvedPassiveDef = getResolvedPassiveDefinition(owner);
  if (belowHalf && !runtime.conditionActive) {
    // Apply continuous +25% (+35% ★3, +2%/lvl) DEF while HP < 50%
    const defEff = resolvedPassiveDef?.effects.find((e) => e.effectType === 'APPLY_BUFF');
    const defMagnitude = defEff?.flatValue ?? 25;
    const defRes = upsertPassiveModifierStatus(next, owner.battleUnitId, {
      sourceEffectKey: defKey,
      statusId: 'DEF_UP',
      displayName: sub.skillName,
      description: `While HP < 50%: +${defMagnitude}% DEF`,
      sourceBattleUnitId: owner.battleUnitId,
      sourceSkillId: sub.skillId,
      category: 'BUFF',
      modifierStat: 'DEF',
      modifierUnit: 'PERCENT_POINTS',
      magnitude: defMagnitude,
      stacks: 1,
      maxStacks: 1,
      sourceKind: 'passive_continuous',
    });
    next = defRes.session;
    committed = defRes.changed;

    next = appendPassiveEvent(
      next,
      'CONDITIONAL_EFFECT_APPLIED',
      {
        actorBattleUnitId: owner.battleUnitId,
        targetBattleUnitId: owner.battleUnitId,
        skillId: sub.skillId,
        message: `${owner.displayName}: ${sub.skillName} (+${defMagnitude}% DEF while HP < 50%)`,
        payload: { skillName: sub.skillName, condition: 'HP < 50%', active: true },
      },
      ctx.emittedCollector
    ).session;
  } else if (!belowHalf && runtime.conditionActive) {
    // Remove continuous DEF_UP when HP >= 50%
    const remRes = removePassiveModifierStatus(next, owner.battleUnitId, defKey);
    next = remRes.session;
    committed = remRes.removed;
  }

  // One-shot emergency heal (15% base; 25% + 15% Max HP Shield for 8s with ★5 Infinite Evolution)
  let healedOnce = runtime.thresholdCrossedOnce;
  let actCount = runtime.activationCount;
  if (belowHalf && !runtime.thresholdCrossedOnce) {
    const healEff = resolvedPassiveDef?.effects.find((e) => e.effectType === 'HEAL');
    if (healEff) {
      const hasInfiniteEvo = hasUnlockedAwakening(
        owner,
        'awk_heisei_02_agito_05_infinite_evolution'
      );
      const effectiveHealEffect: SkillEffectDefinition = hasInfiniteEvo
        ? {
            ...healEff,
            scalingMultiplier: Math.max(0.25, healEff.scalingMultiplier ?? 0.25),
          }
        : healEff;
      const healRes = applyHealingToUnit(next, {
        casterBattleUnitId: owner.battleUnitId,
        targetBattleUnitId: owner.battleUnitId,
        skillId: sub.skillId,
        sourceEffectKey: `passive_heal:${sub.subscriptionId}`,
        effect: effectiveHealEffect,
      });
      next = healRes.session;
      if (healRes.event) {
        ctx.emittedCollector?.push(healRes.event);
      }
      healedOnce = true;
      actCount += 1;
      committed = true;

      if (hasInfiniteEvo) {
        const shieldRes = applyShieldToUnit(next, {
          casterBattleUnitId: owner.battleUnitId,
          targetBattleUnitId: owner.battleUnitId,
          skillId: sub.skillId,
          sourceEffectKey: `passive_shield:${sub.subscriptionId}`,
          effect: {
            effectType: 'SHIELD',
            target: 'SELF',
            scalingStat: 'HP',
            scalingSource: 'CASTER_MAX_HP',
            scalingMultiplier: 0.15,
            durationSeconds: 8,
            activationProbability: 100,
          },
        });
        next = shieldRes.session;
        if (shieldRes.event) {
          ctx.emittedCollector?.push(shieldRes.event);
        }
        next = appendPassiveEvent(
          next,
          'AWAKENING_EFFECT_ACTIVATED',
          {
            actorBattleUnitId: owner.battleUnitId,
            targetBattleUnitId: owner.battleUnitId,
            skillId: sub.skillId,
            message: `${owner.displayName}: Infinite Evolution (25% Heal + 15% Shield)`,
            payload: {
              awakeningId: 'awk_heisei_02_agito_05_infinite_evolution',
              label: 'INFINITE EVOLUTION',
              healRestored: healRes.result.actualHpRestored,
              shieldGranted: shieldRes.result.amountApplied,
            },
          },
          ctx.emittedCollector
        ).session;
      }

      next = appendPassiveEvent(
        next,
        'PASSIVE_TRIGGERED',
        {
          actorBattleUnitId: owner.battleUnitId,
          targetBattleUnitId: owner.battleUnitId,
          skillId: sub.skillId,
          message: `${owner.displayName}: ${sub.skillName} (Healed +${healRes.result.actualHpRestored} HP)`,
          payload: {
            skillName: sub.skillName,
            iconAsset: sub.iconAsset,
            activationCount: actCount,
            healRestored: healRes.result.actualHpRestored,
          },
        },
        ctx.emittedCollector
      ).session;
    }
  }

  const nextRuntime: PassiveRuntimeState = {
    ...runtime,
    conditionActive: belowHalf,
    thresholdCrossedOnce: healedOnce,
    activationCount: actCount,
    lastActivatedAtMs: committed ? next.simulationTimeMs : runtime.lastActivatedAtMs,
  };
  next = setRuntimeState(next, sub.subscriptionId, nextRuntime);

  // If Agito's heal brought HP back >= 50%, immediately remove the continuous DEF_UP!
  const refreshedOwner = getCombatUnitById(next, owner.battleUnitId);
  if (refreshedOwner && healedOnce && refreshedOwner.currentHp / maxHp >= 0.5 && belowHalf) {
    const rem = removePassiveModifierStatus(next, owner.battleUnitId, defKey);
    next = rem.session;
    next = setRuntimeState(next, sub.subscriptionId, {
      ...nextRuntime,
      conditionActive: false,
    });
  }

  return { session: next, committed };
}

function commitActivation(
  session: CombatSession,
  sub: PassiveSubscription,
  runtime: PassiveRuntimeState,
  ctx: PassiveDispatchContext,
  message: string
): CombatSession {
  const nextCount = runtime.activationCount + 1;
  const nextExecIds =
    ctx.executionId && !runtime.consumedExecutionIds.includes(ctx.executionId)
      ? pushBounded(runtime.consumedExecutionIds, ctx.executionId, MAX_CONSUMED_EXEC_IDS_PER_SUB)
      : runtime.consumedExecutionIds;

  let next = setRuntimeState(session, sub.subscriptionId, {
    ...runtime,
    activationCount: nextCount,
    lastActivatedAtMs: session.simulationTimeMs,
    cooldownUntilMs:
      sub.internalCooldownMs > 0
        ? session.simulationTimeMs + sub.internalCooldownMs
        : null,
    consumedExecutionIds: nextExecIds,
  });

  next = appendPassiveEvent(
    next,
    'PASSIVE_TRIGGERED',
    {
      actorBattleUnitId: sub.ownerBattleUnitId,
      targetBattleUnitId: ctx.targetBattleUnitId ?? sub.ownerBattleUnitId,
      actionId: ctx.rootActionId,
      skillId: sub.skillId,
      message,
      payload: {
        subscriptionId: sub.subscriptionId,
        skillName: sub.skillName,
        iconAsset: sub.iconAsset,
        category: sub.category,
        triggerType: ctx.triggerType,
        activationCount: nextCount,
        maxActivations: sub.maxActivations,
        triggerChainId: ctx.triggerChainId,
        depth: ctx.depth,
      },
    },
    ctx.emittedCollector
  ).session;

  return next;
}

/**
 * Event-indexed passive dispatcher with bounded depth & event-count loop protection.
 */
export function dispatchPassiveEvent(
  session: CombatSession,
  ctx: PassiveDispatchContext
): PassiveDispatchResult {
  if (isTerminalOrDisposed(session)) {
    return { session, triggeredCount: 0, loopGuardStopped: false };
  }

  const maxDepth = session.passiveChainMaxDepth ?? PASSIVE_DEFAULT_MAX_CHAIN_DEPTH;
  const maxEvents = session.passiveChainMaxEvents ?? PASSIVE_DEFAULT_MAX_CHAIN_EVENTS;
  const counter = ctx.chainEventCounter ?? { count: 0 };

  if (ctx.depth > maxDepth || counter.count >= maxEvents) {
    const reason =
      ctx.depth > maxDepth
        ? `Passive trigger chain exceeded max depth (${maxDepth}).`
        : `Passive trigger chain exceeded max events (${maxEvents}).`;
    const next = appendPassiveEvent(
      session,
      'PASSIVE_LOOP_GUARD_STOPPED',
      {
        actorBattleUnitId: ctx.actorBattleUnitId,
        targetBattleUnitId: ctx.targetBattleUnitId,
        actionId: ctx.rootActionId,
        skillId: ctx.skillId ?? undefined,
        message: reason,
        payload: {
          triggerChainId: ctx.triggerChainId,
          depth: ctx.depth,
          maxDepth,
          eventsInChain: counter.count,
          maxEvents,
          reason,
        },
      },
      ctx.emittedCollector
    ).session;
    return { session: next, triggeredCount: 0, loopGuardStopped: true };
  }

  const subs = (session.passiveSubscriptions ?? []).filter(
    (s) => s.triggerType === ctx.triggerType
  );
  if (subs.length === 0) {
    return { session, triggeredCount: 0, loopGuardStopped: false };
  }

  let next = session;
  let triggeredCount = 0;

  for (const sub of subs) {
    if (isTerminalOrDisposed(next)) break;
    if (counter.count >= maxEvents) {
      const guarded = appendPassiveEvent(
        next,
        'PASSIVE_LOOP_GUARD_STOPPED',
        {
          actorBattleUnitId: sub.ownerBattleUnitId,
          actionId: ctx.rootActionId,
          skillId: sub.skillId,
          message: `Passive trigger chain stopped at event limit (${maxEvents}).`,
          payload: { triggerChainId: ctx.triggerChainId, maxEvents },
        },
        ctx.emittedCollector
      ).session;
      return { session: guarded, triggeredCount, loopGuardStopped: true };
    }

    const res = evaluateSingleSubscription(next, sub, ctx);
    next = res.session;
    if (res.committed) {
      triggeredCount += 1;
      counter.count += 1;
    }
  }

  return { session: next, triggeredCount, loopGuardStopped: false };
}

/**
 * Evaluates periodic passive subscriptions due at `atMs` (uses authoritative Simulation Clock).
 */
export function processPeriodicPassivesAt(
  session: CombatSession,
  atMs: number,
  emittedCollector?: CombatEventRecord[]
): CombatSession {
  if (isTerminalOrDisposed(session)) return session;
  const subs = session.passiveSubscriptions ?? [];
  let next = session;

  for (const sub of subs) {
    if (sub.category !== 'PERIODIC_EFFECT' || sub.periodicIntervalMs === null) continue;
    const owner = getCombatUnitById(next, sub.ownerBattleUnitId);
    if (!isUnitAlive(owner)) continue;

    const runtime = getOrCreateRuntimeState(next, sub.subscriptionId);
    if (runtime.nextPeriodicAtMs === null || atMs < runtime.nextPeriodicAtMs - 0.001) continue;

    const tickEventId = `periodic:${sub.subscriptionId}:${Math.round(runtime.nextPeriodicAtMs)}`;
    const dispatchRes = dispatchPassiveEvent(next, {
      triggerType: 'PERIODIC_TICK',
      eventId: tickEventId,
      rootActionId: tickEventId,
      executionId: tickEventId,
      triggerChainId: tickEventId,
      depth: 0,
      actorBattleUnitId: owner.battleUnitId,
      targetBattleUnitId: owner.battleUnitId,
      emittedCollector,
    });
    next = dispatchRes.session;

    const updatedRt = getOrCreateRuntimeState(next, sub.subscriptionId);
    next = setRuntimeState(next, sub.subscriptionId, {
      ...updatedRt,
      nextPeriodicAtMs: runtime.nextPeriodicAtMs + sub.periodicIntervalMs,
    });
  }

  return next;
}

export function getNextPeriodicPassiveEventMs(session: CombatSession): number | null {
  if (isTerminalOrDisposed(session)) return null;
  let earliest: number | null = null;
  for (const sub of session.passiveSubscriptions ?? []) {
    if (sub.category !== 'PERIODIC_EFFECT' || sub.periodicIntervalMs === null) continue;
    const owner = getCombatUnitById(session, sub.ownerBattleUnitId);
    if (!isUnitAlive(owner)) continue;
    const rt = session.passiveStates?.[sub.subscriptionId];
    if (rt?.nextPeriodicAtMs === null || rt?.nextPeriodicAtMs === undefined) continue;
    if (earliest === null || rt.nextPeriodicAtMs < earliest) {
      earliest = rt.nextPeriodicAtMs;
    }
  }
  return earliest;
}

/**
 * Convenience helper: re-evaluates HP threshold passives (e.g. Agito) for a specific unit
 * after any HP change (damage, DoT, or heal).
 */
export function evaluateHpThresholdPassivesForUnit(
  session: CombatSession,
  targetBattleUnitId: string,
  eventId: string,
  rootActionId: string,
  emittedCollector?: CombatEventRecord[]
): CombatSession {
  if (isTerminalOrDisposed(session)) return session;
  return dispatchPassiveEvent(session, {
    triggerType: 'ON_HP_THRESHOLD',
    eventId: `hp_thresh:${eventId}:${targetBattleUnitId}`,
    rootActionId,
    executionId: null,
    triggerChainId: `chain_hp:${eventId}`,
    depth: 0,
    targetBattleUnitId,
    emittedCollector,
  }).session;
}
