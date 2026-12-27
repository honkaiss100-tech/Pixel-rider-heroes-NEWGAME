/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.4-D Centralized Status Effect System
 *
 * Single data-driven, battle-local status engine shared by all Riders and enemies.
 * Strictly reuses:
 *  - `STATUS_EFFECT_BY_ID` / `getStatusEffectById` from `src/skillDatabase.ts`
 *  - `CombatSession`, `CombatUnit`, `CombatStatusEffect` from `src/combatState.ts`
 *  - `calculateAndApplyDamage` & `createDamageUnitSnapshot` from `src/combat/damage`
 *  - `evaluateLethalSurvivalBeforeDefeat` & `recordShieldAbsorptionEvents` from `supportEffects.ts`
 *  - Action interval formula `300000 / effectiveSPD` (i.e. `300 / effectiveSPD` seconds)
 *
 * ZERO per-Rider status engines.
 * ZERO independent timers or loops (authoritative simulation clock only).
 * ZERO `Math.random()` calls (deterministic battle-local RNG stream).
 * ZERO permanent character progression / save / database mutations.
 */

import {
  getAllCombatUnits,
  getCombatUnitById,
  getUnitCurrentHp,
  getUnitMaxHp,
  getUnitShieldInstances,
} from '../../combatState';
import type {
  CombatEventRecord,
  CombatSession,
  CombatStats,
  CombatStatusEffect,
  CombatUnit,
  StatusEffectCategoryKind,
  StatusEffectDurationMode,
  StatusEffectKind,
  StatusModifierStatKey,
  StatusModifierUnit,
  StatusRefreshRule,
  StatusStackSourceEntry,
  StatusStackingRule,
} from '../../combatState';
import { getStatusEffectById } from '../../skillDatabase';
import type {
  SkillEffectDefinition,
  StatusEffectDefinition,
  StatusId,
} from '../../skillDatabase';
import {
  calculateAndApplyDamage,
  createDamageUnitSnapshot,
} from '../damage';
import type {
  CombatRandomSource,
  DamageModifier,
  DamageResult,
  DamageUnitSnapshot,
} from '../damage';
import {
  evaluateLethalSurvivalBeforeDefeat,
  recordShieldAbsorptionEvents,
} from './supportEffects';

// =============================================================================
// CONSTANTS & DETERMINISTIC STATUS RNG
// =============================================================================

export const STATUS_ATTACK_INTERVAL_NUMERATOR_MS = 300_000;
const MIN_EFFECTIVE_SPD = 1;
const MAX_STATUS_TICK_KEYS = 256;
const MAX_LOG_EVENTS = 100;

export const STATUS_ALIASES: Readonly<Record<string, StatusId>> = Object.freeze({
  BLEEDING: 'BLEED',
});

export function normalizeStatusId(raw: StatusId | string | undefined | null): string {
  if (!raw) return '';
  const upper = String(raw).toUpperCase();
  return STATUS_ALIASES[upper] ?? upper;
}

/** Deterministic Xorshift32 PRNG step strictly scoped to session.statusRngState. */
function nextStatusRngRoll(
  session: CombatSession,
  rngOverride?: CombatRandomSource
): { readonly roll: number; readonly nextRngState: number } {
  const currentState =
    typeof session.statusRngState === 'number' && Number.isFinite(session.statusRngState)
      ? (session.statusRngState >>> 0) || 0x9e3779b9
      : (((session.targetingSeed || 1) ^ 0x51a7b3cd) >>> 0) || 0x9e3779b9;

  if (rngOverride) {
    const raw = rngOverride.next();
    const clamped = Number.isFinite(raw) ? Math.max(0, Math.min(0.999999999, raw)) : 0;
    return { roll: clamped, nextRngState: currentState };
  }

  let x = currentState >>> 0;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  const nextState = (x >>> 0) || 1;
  return {
    roll: (nextState >>> 0) / 0x100000000,
    nextRngState: nextState,
  };
}

/**
 * Alpha fallback application chance formula (percentage-point units):
 *   clamp(Base Chance + Effect Hit Rate - Effect Resistance, 0, 100)
 */
export function computeStatusApplicationChance(
  baseChancePercent: number,
  effectHitRatePoints: number,
  effectResistancePoints: number
): number {
  const base = Number.isFinite(baseChancePercent) ? baseChancePercent : 0;
  const ehr = Number.isFinite(effectHitRatePoints) ? effectHitRatePoints : 0;
  const eres = Number.isFinite(effectResistancePoints) ? effectResistancePoints : 0;
  return Math.max(0, Math.min(100, base + ehr - eres));
}

// =============================================================================
// SESSION / UNIT IMMUTABLE HELPERS
// =============================================================================

function appendBoundedEvent(
  session: CombatSession,
  event: Omit<CombatEventRecord, 'eventId' | 'sessionId' | 'timestampSeconds' | 'timestampMs'>,
  emitted?: CombatEventRecord[]
): CombatSession {
  const nextSeq = session.eventSequence + 1;
  const record: CombatEventRecord = {
    ...event,
    eventId: `evt_${session.sessionId}_${nextSeq}`,
    sessionId: session.sessionId,
    timestampMs: session.simulationTimeMs,
    timestampSeconds: Number((session.simulationTimeMs / 1000).toFixed(3)),
  };
  if (emitted) {
    emitted.push(record);
  }
  const combined = [...session.events, record];
  const bounded =
    combined.length > MAX_LOG_EVENTS
      ? combined.slice(combined.length - MAX_LOG_EVENTS)
      : combined;
  return {
    ...session,
    eventSequence: nextSeq,
    events: bounded,
  };
}

function updateUnitInSession(
  session: CombatSession,
  battleUnitId: string,
  updater: (unit: CombatUnit) => CombatUnit
): CombatSession {
  let changed = false;
  const mapUnit = (u: CombatUnit): CombatUnit => {
    if (u.battleUnitId !== battleUnitId) return u;
    const next = updater(u);
    if (next !== u) changed = true;
    return next;
  };
  const nextPlayers = session.playerUnits.map(mapUnit);
  const nextEnemies = session.enemyUnits.map(mapUnit);
  if (!changed) return session;
  return {
    ...session,
    playerUnits: nextPlayers,
    enemyUnits: nextEnemies,
  };
}

function hasConsumedTickKey(session: CombatSession, tickKey: string): boolean {
  return Boolean(session.consumedStatusTickKeys?.includes(tickKey));
}

function recordConsumedTickKey(session: CombatSession, tickKey: string): CombatSession {
  const existing = session.consumedStatusTickKeys ?? [];
  if (existing.includes(tickKey)) return session;
  const combined = [...existing, tickKey];
  const bounded =
    combined.length > MAX_STATUS_TICK_KEYS
      ? combined.slice(combined.length - MAX_STATUS_TICK_KEYS)
      : combined;
  return {
    ...session,
    consumedStatusTickKeys: bounded,
  };
}

function isTerminalSession(session: CombatSession): boolean {
  return (
    session.phase === 'finished' ||
    session.phase === 'disposed' ||
    session.battleOutcome !== null ||
    session.status === 'ABORTED' ||
    session.status === 'ERROR'
  );
}

// =============================================================================
// STATUS METADATA RESOLUTION (FROM SKILL DATABASE)
// =============================================================================

export const CONTROL_STATUS_IDS = new Set<string>([
  'STUN',
  'FREEZE',
  'SILENCE',
  'TAUNT',
]);

export const INCAPACITATING_CC_STATUS_IDS = new Set<string>(['STUN', 'FREEZE']);

export function resolveCanonicalStatusDef(statusId: string | undefined | null): StatusEffectDefinition | null {
  const normalized = normalizeStatusId(statusId);
  if (!normalized) return null;
  return getStatusEffectById(normalized as StatusId) ?? null;
}

function mapModifierCategoryToStat(
  category?: SkillEffectDefinition['modifierCategory'] | null,
  statusId?: string
): { stat: StatusModifierStatKey | null; unit: StatusModifierUnit; defaultSign: number } {
  switch (category) {
    case 'ATK_UP':
      return { stat: 'ATK', unit: 'PERCENT_POINTS', defaultSign: 1 };
    case 'DEF_UP':
      return { stat: 'DEF', unit: 'PERCENT_POINTS', defaultSign: 1 };
    case 'SPD_UP':
      return { stat: 'SPD', unit: 'PERCENT_POINTS', defaultSign: 1 };
    case 'CRIT_RATE_UP':
      return { stat: 'CRIT_RATE', unit: 'PERCENT_POINTS', defaultSign: 1 };
    case 'BLOCK_RATE':
      return { stat: 'BLOCK_RATE', unit: 'PERCENT_POINTS', defaultSign: 1 };
    case 'EFFECT_HIT_RATE':
      return { stat: 'EFFECT_HIT_RATE', unit: 'PERCENT_POINTS', defaultSign: 1 };
    case 'EFFECT_RESISTANCE':
      return { stat: 'EFFECT_RESISTANCE', unit: 'PERCENT_POINTS', defaultSign: 1 };
    case 'DAMAGE_RECEIVED_REDUCTION':
      return { stat: 'DAMAGE_TAKEN_REDUCTION', unit: 'PERCENT_POINTS', defaultSign: 1 };
    case 'HEALING_BONUS':
      return { stat: 'HEALING_BONUS', unit: 'PERCENT_POINTS', defaultSign: 1 };
    default:
      break;
  }

  switch (statusId) {
    case 'ATK_UP':
      return { stat: 'ATK', unit: 'PERCENT_POINTS', defaultSign: 1 };
    case 'ATK_DOWN':
      return { stat: 'ATK', unit: 'PERCENT_POINTS', defaultSign: -1 };
    case 'DEF_UP':
      return { stat: 'DEF', unit: 'PERCENT_POINTS', defaultSign: 1 };
    case 'DEF_DOWN':
      return { stat: 'DEF', unit: 'PERCENT_POINTS', defaultSign: -1 };
    case 'SPD_UP':
      return { stat: 'SPD', unit: 'PERCENT_POINTS', defaultSign: 1 };
    case 'SLOW':
    case 'SHOCK':
      return { stat: 'SPD', unit: 'PERCENT_POINTS', defaultSign: -1 };
    case 'CRIT_RATE_UP':
      return { stat: 'CRIT_RATE', unit: 'PERCENT_POINTS', defaultSign: 1 };
    case 'CRIT_DMG_UP':
      return { stat: 'CRIT_DMG', unit: 'PERCENT_POINTS', defaultSign: 1 };
    case 'DAMAGE_REDUCTION':
      return { stat: 'DAMAGE_TAKEN_REDUCTION', unit: 'PERCENT_POINTS', defaultSign: 1 };
    case 'HEALING_REDUCTION':
      return { stat: 'HEALING_RECEIVED', unit: 'PERCENT_POINTS', defaultSign: -1 };
    case 'VULNERABILITY':
      return { stat: 'DAMAGE_TAKEN_INCREASE', unit: 'PERCENT_POINTS', defaultSign: 1 };
    case 'DMG_UP':
    case 'DAMAGE_UP':
      return { stat: 'DAMAGE_DEALT_INCREASE', unit: 'PERCENT_POINTS', defaultSign: 1 };
    case 'DMG_DOWN':
    case 'DAMAGE_DOWN':
      return { stat: 'DAMAGE_DEALT_REDUCTION', unit: 'PERCENT_POINTS', defaultSign: 1 };
    case 'EFFECT_RESISTANCE_UP':
      return { stat: 'EFFECT_RESISTANCE', unit: 'PERCENT_POINTS', defaultSign: 1 };
    case 'BLOCK_RATE_UP':
      return { stat: 'BLOCK_RATE', unit: 'PERCENT_POINTS', defaultSign: 1 };
    case 'EFFECT_HIT_RATE_UP':
      return { stat: 'EFFECT_HIT_RATE', unit: 'PERCENT_POINTS', defaultSign: 1 };
    default:
      return { stat: null, unit: 'FLAG', defaultSign: 1 };
  }
}

function resolveStatusDisplayName(
  statusId: string,
  def: StatusEffectDefinition | null,
  modifierStat: StatusModifierStatKey | null
): string {
  if (def?.statusName) return def.statusName;
  switch (modifierStat) {
    case 'EFFECT_RESISTANCE':
      return 'E.RES UP';
    case 'EFFECT_HIT_RATE':
      return 'E.HIT UP';
    case 'BLOCK_RATE':
      return 'BLOCK UP';
    case 'DAMAGE_TAKEN_INCREASE':
      return 'VULNERABLE';
    case 'DAMAGE_TAKEN_REDUCTION':
      return 'DMG RED';
    case 'DAMAGE_DEALT_INCREASE':
      return 'DMG UP';
    case 'DAMAGE_DEALT_REDUCTION':
      return 'WEAKEN';
    case 'HEALING_RECEIVED':
      return 'HEAL DOWN';
    case 'HEALING_BONUS':
      return 'HEAL UP';
    default:
      return statusId.replace(/_/g, ' ');
  }
}

function getStatusEffectKind(
  statusId: string,
  def: StatusEffectDefinition | null
): StatusEffectKind {
  if (def?.effectKind) return def.effectKind;
  if (CONTROL_STATUS_IDS.has(statusId)) return 'CONTROL';
  if (statusId === 'BURN' || statusId === 'BLEED' || statusId === 'POISON') {
    return 'DAMAGE_OVER_TIME';
  }
  return 'STAT_MODIFIER';
}

function getStatusMagnitudeFromEffect(
  effect: SkillEffectDefinition,
  def: StatusEffectDefinition | null,
  statInfo: { stat: StatusModifierStatKey | null; unit: StatusModifierUnit; defaultSign: number }
): number {
  if (typeof effect.bonusCritRatePoints === 'number' && Number.isFinite(effect.bonusCritRatePoints)) {
    return effect.bonusCritRatePoints;
  }
  if (typeof effect.effectResistanceBonusPoints === 'number' && Number.isFinite(effect.effectResistanceBonusPoints)) {
    return effect.effectResistanceBonusPoints;
  }
  if (typeof effect.blockRateBonusPoints === 'number' && Number.isFinite(effect.blockRateBonusPoints)) {
    return effect.blockRateBonusPoints;
  }
  if (typeof effect.flatValue === 'number' && Number.isFinite(effect.flatValue)) {
    const abs = Math.abs(effect.flatValue);
    return statInfo.defaultSign < 0 ? -abs : effect.flatValue;
  }
  const defMod = def?.effectModifiers?.[0]?.value;
  if (typeof defMod === 'number' && Number.isFinite(defMod)) {
    return defMod;
  }
  return 0;
}

// =============================================================================
// STAT RECALCULATION & SPD READINESS TRANSITION
// =============================================================================

export function computeActionIntervalMsFromSpeed(effectiveSpeed: number): number {
  const safeSpd = Math.max(
    MIN_EFFECTIVE_SPD,
    Number.isFinite(effectiveSpeed) ? effectiveSpeed : MIN_EFFECTIVE_SPD
  );
  return STATUS_ATTACK_INTERVAL_NUMERATOR_MS / safeSpd;
}

/**
 * Pure effective-stat recalculation from `unit.baseStats` + active `statusEffects`.
 * Never mutates `unit.baseStats`. Restores exact `baseStats` when statuses clear.
 *
 * Rules:
 *  - Percentage-point stat modifiers on core stats (ATK/DEF/SPD) sum additively and
 *    scale `base * max(0, 1 + sumPct / 100)`.
 *  - Rate stats (CRIT_RATE, CRIT_DMG, BLOCK_RATE, EFFECT_HIT_RATE, EFFECT_RESISTANCE,
 *    HEALING_BONUS) add percentage-point deltas directly to base stats (clamped >= 0).
 *  - Each instance contributes `magnitude * stacks` (unique statuses have stacks=1).
 *  - SPD is clamped >= 1 so Attack Interval = 300000 / SPD never divides by zero.
 */
export function recalculateEffectiveStatsFromStatuses(
  baseStats: CombatStats,
  statusEffects: readonly CombatStatusEffect[]
): CombatStats {
  let atkPct = 0;
  let defPct = 0;
  let spdPct = 0;
  let critRateAdd = 0;
  let critDmgAdd = 0;
  let blockRateAdd = 0;
  let ehrAdd = 0;
  let eresAdd = 0;
  let healBonusAdd = 0;

  for (const st of statusEffects) {
    if (!st || st.metadata?.isValid === false) continue;
    const stat = st.modifierStat;
    if (!stat) continue;
    const mag = typeof st.magnitude === 'number' && Number.isFinite(st.magnitude) ? st.magnitude : 0;
    const stacks = Math.max(1, st.stacks || 1);
    const total = mag * stacks;

    switch (stat) {
      case 'ATK':
        atkPct += total;
        break;
      case 'DEF':
        defPct += total;
        break;
      case 'SPD':
        spdPct += total;
        break;
      case 'CRIT_RATE':
        critRateAdd += total;
        break;
      case 'CRIT_DMG':
        critDmgAdd += total;
        break;
      case 'BLOCK_RATE':
        blockRateAdd += total;
        break;
      case 'EFFECT_HIT_RATE':
        ehrAdd += total;
        break;
      case 'EFFECT_RESISTANCE':
        eresAdd += total;
        break;
      case 'HEALING_BONUS':
        healBonusAdd += total;
        break;
      default:
        break;
    }
  }

  return {
    ...baseStats,
    attack: Math.max(0, Math.round(baseStats.attack * Math.max(0, 1 + atkPct / 100))),
    defense: Math.max(0, Math.round(baseStats.defense * Math.max(0, 1 + defPct / 100))),
    speed: Math.max(
      MIN_EFFECTIVE_SPD,
      Math.round(baseStats.speed * Math.max(0.01, 1 + spdPct / 100) * 100) / 100
    ),
    criticalRate: Math.max(0, Math.round((baseStats.criticalRate + critRateAdd) * 100) / 100),
    criticalDamage: Math.max(0, Math.round((baseStats.criticalDamage + critDmgAdd) * 100) / 100),
    blockRate: Math.max(0, Math.round((baseStats.blockRate + blockRateAdd) * 100) / 100),
    effectHitRate: Math.max(0, Math.round((baseStats.effectHitRate + ehrAdd) * 100) / 100),
    effectResistance: Math.max(0, Math.round((baseStats.effectResistance + eresAdd) * 100) / 100),
    healingBonus: Math.max(0, Math.round((baseStats.healingBonus + healBonusAdd) * 100) / 100),
  };
}

/**
 * Alpha SPD transition rule:
 * Preserves normalized action readiness progress when effective SPD changes:
 *   Remaining Time = New Interval × (1 − Existing Progress)
 * Preserves `ready` and `executing` states without resetting or duplicating actions.
 */
export function applySpdChangeToUnitTiming(
  unit: CombatUnit,
  newEffectiveSpeed: number,
  simulationTimeMs: number
): CombatUnit {
  const newIntervalMs = computeActionIntervalMsFromSpeed(newEffectiveSpeed);
  const oldTiming = unit.actionTiming;
  const oldIntervalMs =
    oldTiming.actionIntervalMs > 0 ? oldTiming.actionIntervalMs : newIntervalMs;

  if (Math.abs(newIntervalMs - oldIntervalMs) < 0.001) {
    return unit;
  }

  // Never interrupt or reset READY or EXECUTING units.
  if (
    oldTiming.actionState === 'ready' ||
    oldTiming.actionState === 'executing' ||
    unit.lifeState === 'defeated'
  ) {
    return {
      ...unit,
      actionTiming: {
        ...oldTiming,
        actionIntervalMs: newIntervalMs,
      },
      actionTimer: {
        ...unit.actionTimer,
        intervalSeconds: newIntervalMs / 1000,
      },
    };
  }

  const existingRemainingMs =
    oldTiming.nextReadyAtMs !== null
      ? Math.max(0, oldTiming.nextReadyAtMs - simulationTimeMs)
      : oldIntervalMs;
  const existingProgress = Math.max(
    0,
    Math.min(1, 1 - existingRemainingMs / oldIntervalMs)
  );
  const newRemainingMs = Math.max(0, newIntervalMs * (1 - existingProgress));
  const newNextReadyAtMs = simulationTimeMs + newRemainingMs;

  return {
    ...unit,
    actionTiming: {
      ...oldTiming,
      actionIntervalMs: newIntervalMs,
      nextReadyAtMs: newNextReadyAtMs,
    },
    actionTimer: {
      ...unit.actionTimer,
      intervalSeconds: newIntervalMs / 1000,
      remainingSeconds: newRemainingMs / 1000,
      isReady: newRemainingMs <= 0.001,
    },
  };
}

/**
 * Recalculates a single unit's effective stats and updates Action Scheduler timing
 * if effective SPD changed. Only called when status state actually changes.
 */
export function recalculateUnitStatsAndTiming(
  unit: CombatUnit,
  simulationTimeMs: number
): CombatUnit {
  const prevSpd = unit.effectiveStats.speed;
  const nextStats = recalculateEffectiveStatsFromStatuses(
    unit.baseStats,
    unit.statusEffects
  );
  const updatedUnit: CombatUnit = {
    ...unit,
    effectiveStats: nextStats,
  };
  if (Math.abs(nextStats.speed - prevSpd) >= 0.001) {
    return applySpdChangeToUnitTiming(updatedUnit, nextStats.speed, simulationTimeMs);
  }
  return updatedUnit;
}

// =============================================================================
// DAMAGE & HEALING MODIFIER EXTRACTION
// =============================================================================

/**
 * Extracts active status-driven DamageModifiers for the Damage Calculator.
 * Keeps additive/multiplicative handling inside `damageModifierResolver.ts`.
 */
export function collectStatusDamageModifiers(
  attacker: CombatUnit | null | undefined,
  target: CombatUnit | null | undefined
): DamageModifier[] {
  const modifiers: DamageModifier[] = [];

  if (attacker) {
    for (const st of attacker.statusEffects) {
      if (!st || st.metadata?.isValid === false) continue;
      const mag = (typeof st.magnitude === 'number' ? st.magnitude : 0) * Math.max(1, st.stacks || 1);
      if (mag === 0) continue;
      if (st.modifierStat === 'DAMAGE_DEALT_INCREASE') {
        modifiers.push({
          id: st.instanceId,
          label: st.displayName ?? String(st.statusId),
          category: 'damageDealtIncrease',
          value: Math.abs(mag) / 100,
          appliesToDirect: true,
          appliesToDot: false,
          appliesToTrueDamage: false,
        });
      } else if (st.modifierStat === 'DAMAGE_DEALT_REDUCTION') {
        modifiers.push({
          id: st.instanceId,
          label: st.displayName ?? String(st.statusId),
          category: 'damageDealtReduction',
          value: Math.abs(mag) / 100,
          appliesToDirect: true,
          appliesToDot: false,
          appliesToTrueDamage: false,
        });
      }
    }
  }

  if (target) {
    for (const st of target.statusEffects) {
      if (!st || st.metadata?.isValid === false) continue;
      const mag = (typeof st.magnitude === 'number' ? st.magnitude : 0) * Math.max(1, st.stacks || 1);
      if (mag === 0) continue;
      if (st.modifierStat === 'DAMAGE_TAKEN_REDUCTION') {
        modifiers.push({
          id: st.instanceId,
          label: st.displayName ?? String(st.statusId),
          category: 'damageReceivedReduction',
          value: Math.abs(mag) / 100,
          appliesToDirect: true,
          appliesToDot: false,
          appliesToTrueDamage: false,
        });
      } else if (st.modifierStat === 'DAMAGE_TAKEN_INCREASE') {
        modifiers.push({
          id: st.instanceId,
          label: st.displayName ?? String(st.statusId),
          category: 'damageReceivedIncrease',
          value: Math.abs(mag) / 100,
          appliesToDirect: true,
          appliesToDot: false,
          appliesToTrueDamage: false,
        });
      }
    }
  }

  return modifiers;
}

/**
 * Returns total Healing Received reduction percentage points on target (e.g. 30 = -30% healing).
 */
export function getUnitHealingReceivedModifierPercent(unit: CombatUnit): number {
  let deltaPct = 0;
  for (const st of unit.statusEffects) {
    if (!st || st.metadata?.isValid === false) continue;
    if (st.modifierStat !== 'HEALING_RECEIVED') continue;
    const mag = typeof st.magnitude === 'number' && Number.isFinite(st.magnitude) ? st.magnitude : 0;
    deltaPct += mag * Math.max(1, st.stacks || 1);
  }
  return deltaPct;
}

/**
 * Returns true if the unit currently has a valid active status matching `statusId` (alias-aware).
 */
export function hasActiveStatus(unit: CombatUnit | null | undefined, statusId: string): boolean {
  if (!unit) return false;
  const normalized = normalizeStatusId(statusId);
  if (!normalized) return false;
  return unit.statusEffects.some(
    (st) => st && st.metadata?.isValid !== false && normalizeStatusId(st.statusId) === normalized
  );
}

// =============================================================================
// CROWD CONTROL & IMMUNITY QUERIES
// =============================================================================

export function isUnitIncapacitatedByCC(unit: CombatUnit): boolean {
  if (unit.lifeState === 'defeated') return false;
  return unit.statusEffects.some(
    (st) =>
      st.metadata?.isValid !== false &&
      INCAPACITATING_CC_STATUS_IDS.has(normalizeStatusId(st.statusId))
  );
}

export function getIncapacitatingCCName(unit: CombatUnit): string | null {
  const found = unit.statusEffects.find(
    (st) =>
      st.metadata?.isValid !== false &&
      INCAPACITATING_CC_STATUS_IDS.has(normalizeStatusId(st.statusId))
  );
  return found ? (found.displayName ?? String(found.statusId)) : null;
}

export function isUnitSilenced(unit: CombatUnit): boolean {
  if (unit.lifeState === 'defeated') return false;
  return unit.statusEffects.some(
    (st) =>
      st.metadata?.isValid !== false &&
      normalizeStatusId(st.statusId) === 'SILENCE'
  );
}

export function unitHasDebuffImmunity(unit: CombatUnit): boolean {
  return unit.statusEffects.some(
    (st) =>
      st.metadata?.isValid !== false &&
      (st.blocksDebuffs === true || normalizeStatusId(st.statusId) === 'IMMUNITY')
  );
}

export function unitHasCrowdControlImmunity(unit: CombatUnit): boolean {
  return unit.statusEffects.some(
    (st) =>
      st.metadata?.isValid !== false &&
      (st.blocksCrowdControl === true || normalizeStatusId(st.statusId) === 'CC_IMMUNITY')
  );
}

// =============================================================================
// STATUS APPLICATION (REGISTRY-DRIVEN, DETERMINISTIC, EXACT-ONCE)
// =============================================================================

export type StatusApplicationOutcomeKind =
  | 'applied'
  | 'refreshed'
  | 'stacked'
  | 'resisted'
  | 'immune'
  | 'skipped_duplicate'
  | 'skipped_invalid'
  | 'skipped_missing_chance'
  | 'skipped_defeated'
  | 'skipped_terminal';

export interface ApplyStatusEffectInput {
  readonly casterBattleUnitId: string;
  readonly targetBattleUnitId: string;
  readonly skillId?: string | null;
  readonly actionId?: string;
  readonly sourceEffectKey: string;
  readonly effect?: SkillEffectDefinition;
  /** Direct registry overrides for isolated tests or debug controls. */
  readonly statusIdOverride?: StatusId | string;
  readonly categoryOverride?: StatusEffectCategoryKind;
  readonly magnitudeOverride?: number;
  readonly modifierStatOverride?: StatusModifierStatKey | null;
  readonly durationSecondsOverride?: number | null;
  readonly durationModeOverride?: StatusEffectDurationMode;
  readonly durationActionsOverride?: number | null;
  readonly baseChancePercentOverride?: number;
  readonly stackCountOverride?: number;
  readonly maxStacksOverride?: number;
  readonly stackingRuleOverride?: StatusStackingRule;
  readonly refreshRuleOverride?: StatusRefreshRule;
  readonly removableOverride?: boolean;
  readonly tickIntervalSecondsOverride?: number | null;
  readonly bypassResistance?: boolean;
  readonly forceGuaranteed?: boolean;
  readonly randomSource?: CombatRandomSource;
  readonly emittedEvents?: CombatEventRecord[];
}

export interface ApplyStatusEffectResult {
  readonly session: CombatSession;
  readonly outcome: StatusApplicationOutcomeKind;
  readonly statusInstance?: CombatStatusEffect;
  readonly finalChancePercent?: number;
  readonly rollPercent?: number;
  readonly reason?: string;
}

function buildSourceSnapshotForDoT(caster: CombatUnit | null): {
  atk: number;
  attribute: DamageUnitSnapshot['attribute'];
} {
  if (!caster) return { atk: 0, attribute: null };
  return {
    atk: Math.max(0, caster.effectiveStats.attack),
    attribute: caster.attribute ?? caster.element ?? null,
  };
}

export function applyStatusEffect(
  session: CombatSession,
  input: ApplyStatusEffectInput
): ApplyStatusEffectResult {
  if (isTerminalSession(session)) {
    return {
      session,
      outcome: 'skipped_terminal',
      reason: 'Battle session has ended.',
    };
  }

  const target = getCombatUnitById(session, input.targetBattleUnitId);
  if (!target || target.lifeState === 'defeated' || getUnitCurrentHp(target) <= 0) {
    return {
      session,
      outcome: 'skipped_defeated',
      reason: 'Target unit is missing or defeated.',
    };
  }

  const caster = getCombatUnitById(session, input.casterBattleUnitId) ?? null;

  // Duplicate guard per sourceEffectKey
  if (
    input.sourceEffectKey &&
    target.statusEffects.some((s) => s.sourceEffectKey === input.sourceEffectKey)
  ) {
    return {
      session,
      outcome: 'skipped_duplicate',
      reason: `Status effect key "${input.sourceEffectKey}" already applied on target.`,
    };
  }

  const effect = input.effect;
  const rawStatusId = input.statusIdOverride ?? effect?.statusEffectId ?? '';
  const modifierCat = effect?.modifierCategory ?? null;

  // Derive canonical status ID for MODIFY_STAT effects lacking explicit statusEffectId
  const normalizedStatusId = rawStatusId
    ? normalizeStatusId(rawStatusId)
    : modifierCat
      ? normalizeStatusId(`${modifierCat}_MOD`)
      : '';

  if (!normalizedStatusId) {
    return {
      session,
      outcome: 'skipped_invalid',
      reason: 'Missing statusEffectId and modifierCategory.',
    };
  }

  const def = resolveCanonicalStatusDef(normalizedStatusId);
  const statInfo = mapModifierCategoryToStat(modifierCat, normalizedStatusId);

  const category: StatusEffectCategoryKind =
    input.categoryOverride ??
    def?.statusCategory ??
    (effect?.effectType === 'APPLY_DEBUFF' ? 'DEBUFF' : 'BUFF');

  const effectKind: StatusEffectKind = getStatusEffectKind(normalizedStatusId, def);
  const isDebuff = category === 'DEBUFF';
  const isCC = effectKind === 'CONTROL' || CONTROL_STATUS_IDS.has(normalizedStatusId);

  const displayName = resolveStatusDisplayName(normalizedStatusId, def, statInfo.stat);

  // Immunity checks apply to harmful effects (debuffs / CC)
  if (isDebuff) {
    if (unitHasDebuffImmunity(target)) {
      const next = appendBoundedEvent(
        session,
        {
          type: 'STATUS_IMMUNE',
          actorBattleUnitId: input.casterBattleUnitId,
          targetBattleUnitId: target.battleUnitId,
          actionId: input.actionId,
          skillId: input.skillId ?? undefined,
          message: `${target.displayName} is IMMUNE to ${displayName}!`,
          payload: {
            statusId: normalizedStatusId,
            displayName,
            category,
            immunityType: 'DEBUFF_IMMUNITY',
          },
        },
        input.emittedEvents
      );
      return { session: next, outcome: 'immune', reason: 'Target has Debuff Immunity.' };
    }
    if (isCC && unitHasCrowdControlImmunity(target)) {
      const next = appendBoundedEvent(
        session,
        {
          type: 'STATUS_IMMUNE',
          actorBattleUnitId: input.casterBattleUnitId,
          targetBattleUnitId: target.battleUnitId,
          actionId: input.actionId,
          skillId: input.skillId ?? undefined,
          message: `${target.displayName} is IMMUNE to ${displayName} (CC)!`,
          payload: {
            statusId: normalizedStatusId,
            displayName,
            category,
            immunityType: 'CC_IMMUNITY',
          },
        },
        input.emittedEvents
      );
      return { session: next, outcome: 'immune', reason: 'Target has CC Immunity.' };
    }
  }

  // Application chance & EHR/ER check
  let runningSession = session;
  let finalChancePercent: number | undefined;
  let rollPercent: number | undefined;

  const declaredChance =
    input.baseChancePercentOverride !== undefined
      ? input.baseChancePercentOverride
      : effect?.activationProbability;

  const skipResistanceCheck =
    input.forceGuaranteed === true ||
    input.bypassResistance === true ||
    (!isDebuff && declaredChance === undefined) ||
    (!isDebuff && target.side === (caster?.side ?? target.side));

  if (isDebuff && !input.forceGuaranteed && declaredChance === undefined) {
    return {
      session,
      outcome: 'skipped_missing_chance',
      reason: `Debuff "${normalizedStatusId}" has no configured activationProbability (missing metadata — refusing to invent).`,
    };
  }

  if (!skipResistanceCheck && typeof declaredChance === 'number') {
    const ehr = caster?.effectiveStats.effectHitRate ?? 0;
    const eres = target.effectiveStats.effectResistance ?? 0;
    finalChancePercent = input.bypassResistance
      ? Math.max(0, Math.min(100, declaredChance))
      : computeStatusApplicationChance(declaredChance, ehr, eres);

    const rngStep = nextStatusRngRoll(runningSession, input.randomSource);
    runningSession = { ...runningSession, statusRngState: rngStep.nextRngState };
    rollPercent = Math.round(rngStep.roll * 10000) / 100;

    if (rngStep.roll * 100 >= finalChancePercent) {
      runningSession = appendBoundedEvent(
        runningSession,
        {
          type: 'STATUS_RESISTED',
          actorBattleUnitId: input.casterBattleUnitId,
          targetBattleUnitId: target.battleUnitId,
          actionId: input.actionId,
          skillId: input.skillId ?? undefined,
          message: `${target.displayName} resisted ${displayName} (${Math.round(finalChancePercent)}%).`,
          payload: {
            statusId: normalizedStatusId,
            displayName,
            category,
            baseChancePercent: declaredChance,
            effectHitRate: ehr,
            effectResistance: eres,
            finalChancePercent,
            rollPercent,
          },
        },
        input.emittedEvents
      );
      return {
        session: runningSession,
        outcome: 'resisted',
        finalChancePercent,
        rollPercent,
      };
    }
  }

  // Duration & stacking resolution
  const durationMode: StatusEffectDurationMode =
    input.durationModeOverride ??
    (input.durationActionsOverride !== undefined && input.durationActionsOverride !== null
      ? 'ACTIONS'
      : 'SECONDS');

  const rawDurationSec =
    input.durationSecondsOverride !== undefined
      ? input.durationSecondsOverride
      : effect?.durationSeconds ?? def?.duration ?? null;

  if (durationMode === 'SECONDS' && (rawDurationSec === null || rawDurationSec <= 0)) {
    return {
      session: runningSession,
      outcome: 'skipped_invalid',
      reason: `Status "${normalizedStatusId}" has no positive durationSeconds defined.`,
    };
  }

  const durationMs =
    durationMode === 'SECONDS' && typeof rawDurationSec === 'number'
      ? Math.round(rawDurationSec * 1000)
      : null;

  const expiresAtMs =
    durationMode === 'SECONDS' && durationMs !== null
      ? runningSession.simulationTimeMs + durationMs
      : null;

  const remainingActions =
    durationMode === 'ACTIONS'
      ? Math.max(1, Math.round(input.durationActionsOverride ?? 1))
      : null;

  const maxStacks = Math.max(
    1,
    input.maxStacksOverride ?? effect?.stackLimit ?? def?.stackLimit ?? 1
  );
  const stacksToAdd = Math.max(
    1,
    input.stackCountOverride ?? effect?.stackCountApplied ?? 1
  );
  const stackingRule: StatusStackingRule =
    input.stackingRuleOverride ??
    def?.stackingRule ??
    (maxStacks > 1 ? 'STACK' : 'UNIQUE');
  const refreshRule: StatusRefreshRule =
    input.refreshRuleOverride ?? def?.refreshRule ?? 'REFRESH_DURATION';

  const tickIntervalSeconds =
    input.tickIntervalSecondsOverride !== undefined
      ? input.tickIntervalSecondsOverride
      : def?.tickIntervalSeconds ?? null;
  const tickIntervalMs =
    tickIntervalSeconds && tickIntervalSeconds > 0
      ? Math.round(tickIntervalSeconds * 1000)
      : null;

  const magnitude =
    input.magnitudeOverride !== undefined
      ? input.magnitudeOverride
      : effect
        ? getStatusMagnitudeFromEffect(effect, def, statInfo)
        : (def?.effectModifiers?.[0]?.value ?? 0);

  const modifierStat: StatusModifierStatKey | null =
    input.modifierStatOverride !== undefined
      ? input.modifierStatOverride
      : effectKind === 'DAMAGE_OVER_TIME' || effectKind === 'CONTROL' || effectKind === 'UTILITY'
        ? null
        : statInfo.stat;

  const removable = input.removableOverride ?? def?.removable ?? true;
  const replacesSourceOnRefresh = def?.replacesSourceOnRefresh ?? false;
  const preservePerStackSource = def?.preservePerStackSource ?? false;
  const dotSrc = buildSourceSnapshotForDoT(caster);
  const dotFraction = Math.abs(magnitude || (def?.effectModifiers?.[0]?.value ?? 0)) / 100;

  const nextSeq = (runningSession.statusInstanceSequence ?? 0) + 1;
  runningSession = { ...runningSession, statusInstanceSequence: nextSeq };

  const liveTarget = getCombatUnitById(runningSession, input.targetBattleUnitId)!;
  const existingIdx =
    stackingRule === 'INDEPENDENT'
      ? -1
      : liveTarget.statusEffects.findIndex(
          (s) => normalizeStatusId(s.statusId) === normalizedStatusId && s.metadata?.isValid !== false
        );

  const newStackEntries = (): StatusStackSourceEntry[] => {
    const entries: StatusStackSourceEntry[] = [];
    const count = Math.min(stacksToAdd, maxStacks);
    for (let i = 0; i < count; i += 1) {
      entries.push({
        stackId: `stk_${nextSeq}_${i + 1}`,
        sourceBattleUnitId: input.casterBattleUnitId,
        appliedAtMs: runningSession.simulationTimeMs,
        sourceAtkSnapshot: dotSrc.atk,
        sourceAttribute: dotSrc.attribute,
        damagePerTickFraction: dotFraction,
        remainingDurationMs: durationMs,
      });
    }
    return entries;
  };

  let nextStatuses: CombatStatusEffect[];
  let resultingInstance: CombatStatusEffect;
  let outcome: StatusApplicationOutcomeKind = 'applied';

  if (existingIdx >= 0) {
    const existing = liveTarget.statusEffects[existingIdx];
    const existingExpires = existing.expiresAtMs ?? null;
    const nextExpiresAtMs =
      durationMode !== 'SECONDS'
        ? null
        : refreshRule === 'KEEP_EXISTING' && existingExpires !== null
          ? existingExpires
          : refreshRule === 'EXTEND_DURATION' && existingExpires !== null && durationMs !== null
            ? existingExpires + durationMs
            : expiresAtMs;
    const nextRemainingSec =
      nextExpiresAtMs !== null
        ? Math.max(0, (nextExpiresAtMs - runningSession.simulationTimeMs) / 1000)
        : null;

    if (stackingRule === 'HIGHEST_VALUE') {
      const keepExistingMag = Math.abs(existing.magnitude ?? 0) > Math.abs(magnitude);
      resultingInstance = {
        ...existing,
        sourceBattleUnitId: keepExistingMag
          ? existing.sourceBattleUnitId
          : input.casterBattleUnitId,
        magnitude: keepExistingMag ? existing.magnitude : magnitude,
        expiresAtMs: nextExpiresAtMs,
        remainingDurationSeconds: nextRemainingSec,
        durationMs: durationMs ?? existing.durationMs,
        remainingActions:
          durationMode === 'ACTIONS'
            ? Math.max(existing.remainingActions ?? 0, remainingActions ?? 0)
            : existing.remainingActions,
        applicationSequence: nextSeq,
        metadata: {
          ...(existing.metadata ?? {}),
          appliedAtMs: runningSession.simulationTimeMs,
          applicationSequence: nextSeq,
          combatSessionId: runningSession.sessionId,
          isValid: true,
        },
      };
      outcome = 'refreshed';
    } else if (stackingRule === 'STACK') {
      const prevStacks = Math.max(1, existing.stacks || 1);
      const added = newStackEntries();
      const mergedEntries = preservePerStackSource
        ? [...(existing.stackEntries ?? []), ...added].slice(-maxStacks)
        : undefined;
      const nextStacks = mergedEntries
        ? Math.min(maxStacks, mergedEntries.length)
        : Math.min(maxStacks, prevStacks + stacksToAdd);
      resultingInstance = {
        ...existing,
        stacks: nextStacks,
        maxStacks,
        expiresAtMs: nextExpiresAtMs,
        remainingDurationSeconds: nextRemainingSec,
        sourceBattleUnitId: replacesSourceOnRefresh
          ? input.casterBattleUnitId
          : existing.sourceBattleUnitId,
        sourceAtkSnapshot: replacesSourceOnRefresh
          ? dotSrc.atk
          : existing.sourceAtkSnapshot,
        sourceAttribute: replacesSourceOnRefresh
          ? dotSrc.attribute
          : existing.sourceAttribute,
        stackEntries: mergedEntries,
        applicationSequence: nextSeq,
        metadata: {
          ...(existing.metadata ?? {}),
          appliedAtMs: runningSession.simulationTimeMs,
          applicationSequence: nextSeq,
          combatSessionId: runningSession.sessionId,
          isValid: true,
        },
      };
      outcome = nextStacks > prevStacks ? 'stacked' : 'refreshed';
    } else {
      // UNIQUE refresh/replace
      const keepExisting = refreshRule === 'KEEP_EXISTING';
      resultingInstance = {
        ...existing,
        sourceBattleUnitId:
          keepExisting || !replacesSourceOnRefresh
            ? (replacesSourceOnRefresh ? existing.sourceBattleUnitId : input.casterBattleUnitId)
            : input.casterBattleUnitId,
        magnitude: keepExisting ? existing.magnitude : magnitude,
        expiresAtMs: nextExpiresAtMs,
        remainingDurationSeconds: nextRemainingSec,
        sourceAtkSnapshot:
          !keepExisting && replacesSourceOnRefresh ? dotSrc.atk : existing.sourceAtkSnapshot,
        sourceAttribute:
          !keepExisting && replacesSourceOnRefresh ? dotSrc.attribute : existing.sourceAttribute,
        remainingActions:
          durationMode === 'ACTIONS'
            ? (keepExisting ? existing.remainingActions : remainingActions)
            : existing.remainingActions,
        applicationSequence: nextSeq,
        metadata: {
          ...(existing.metadata ?? {}),
          appliedAtMs: keepExisting
            ? (existing.metadata?.appliedAtMs ?? runningSession.simulationTimeMs)
            : runningSession.simulationTimeMs,
          applicationSequence: keepExisting
            ? (existing.metadata?.applicationSequence ?? nextSeq)
            : nextSeq,
          combatSessionId: runningSession.sessionId,
          isValid: true,
        },
      };
      outcome = 'refreshed';
    }

    nextStatuses = liveTarget.statusEffects.map((s, i) =>
      i === existingIdx ? resultingInstance : s
    );
  } else {
    const initialStacks = Math.min(stacksToAdd, maxStacks);
    resultingInstance = {
      instanceId: `st_${runningSession.sessionId}_${nextSeq}_${normalizedStatusId}`,
      statusId: normalizedStatusId,
      sourceBattleUnitId: input.casterBattleUnitId,
      targetBattleUnitId: liveTarget.battleUnitId,
      sourceSkillId: input.skillId ?? null,
      sourceEffectKey: input.sourceEffectKey,
      displayName,
      description: def?.description ?? effect?.applicationRule ?? `${displayName} status effect.`,
      category,
      effectKind,
      magnitude,
      modifierStat,
      modifierUnit: statInfo.unit,
      durationMode,
      durationMs,
      remainingDurationSeconds:
        durationMode === 'SECONDS' && durationMs !== null ? durationMs / 1000 : null,
      appliedAtMs: runningSession.simulationTimeMs,
      expiresAtMs,
      remainingActions,
      stacks: initialStacks,
      maxStacks,
      stackingRule,
      refreshRule,
      tickIntervalMs,
      nextTickAtMs:
        effectKind === 'DAMAGE_OVER_TIME' && tickIntervalMs !== null
          ? runningSession.simulationTimeMs + tickIntervalMs
          : null,
      lastTickAtMs: null,
      replacesSourceOnRefresh,
      preservePerStackSource,
      sourceAtkSnapshot: effectKind === 'DAMAGE_OVER_TIME' ? dotSrc.atk : undefined,
      sourceAttribute: effectKind === 'DAMAGE_OVER_TIME' ? dotSrc.attribute : undefined,
      stackEntries:
        effectKind === 'DAMAGE_OVER_TIME' && preservePerStackSource
          ? newStackEntries()
          : undefined,
      removable,
      blocksDebuffs: normalizedStatusId === 'IMMUNITY',
      blocksCrowdControl: normalizedStatusId === 'CC_IMMUNITY',
      applicationSequence: nextSeq,
      metadata: {
        appliedAtMs: runningSession.simulationTimeMs,
        applicationSequence: nextSeq,
        combatSessionId: runningSession.sessionId,
        isValid: true,
      },
    };
    nextStatuses = [...liveTarget.statusEffects, resultingInstance];
    outcome = 'applied';
  }

  runningSession = updateUnitInSession(runningSession, liveTarget.battleUnitId, (u) =>
    recalculateUnitStatsAndTiming(
      { ...u, statusEffects: nextStatuses },
      runningSession.simulationTimeMs
    )
  );

  const eventType = outcome === 'applied' ? 'STATUS_APPLIED' : 'STATUS_REFRESHED';
  const stackLabel = resultingInstance.stacks > 1 ? ` ×${resultingInstance.stacks}` : '';
  const durLabel =
    resultingInstance.durationMode === 'SECONDS' && resultingInstance.remainingDurationSeconds !== null
      ? ` (${resultingInstance.remainingDurationSeconds.toFixed(1)}s)`
      : resultingInstance.durationMode === 'ACTIONS' && resultingInstance.remainingActions !== null
        ? ` (${resultingInstance.remainingActions} act)`
        : ' (battle)';

  runningSession = appendBoundedEvent(
    runningSession,
    {
      type: eventType,
      actorBattleUnitId: input.casterBattleUnitId,
      targetBattleUnitId: liveTarget.battleUnitId,
      actionId: input.actionId,
      skillId: input.skillId ?? undefined,
      message: `${liveTarget.displayName} ${outcome === 'applied' ? 'gained' : 'refreshed'} ${displayName}${stackLabel}${durLabel}.`,
      payload: {
        instanceId: resultingInstance.instanceId,
        statusId: normalizedStatusId,
        displayName,
        category,
        effectKind,
        stacks: resultingInstance.stacks,
        maxStacks: resultingInstance.maxStacks,
        magnitude: resultingInstance.magnitude,
        durationSeconds: resultingInstance.remainingDurationSeconds,
        durationMode,
        finalChancePercent,
        rollPercent,
      },
    },
    input.emittedEvents
  );

  return {
    session: runningSession,
    outcome,
    statusInstance: resultingInstance,
    finalChancePercent,
    rollPercent,
  };
}

// =============================================================================
// CLEANSE & DISPEL (CATEGORIES, LIMITS, PRIORITIES, UNDISPELLABLE GUARD)
// =============================================================================

export interface CleanseOrDispelInput {
  readonly actorBattleUnitId: string;
  readonly targetBattleUnitId: string;
  readonly mode: 'CLEANSE' | 'DISPEL';
  readonly skillId?: string | null;
  readonly actionId?: string;
  readonly count: number;
  readonly priority?: 'OLDEST_FIRST' | 'NEWEST_FIRST';
  readonly emittedEvents?: CombatEventRecord[];
}

export interface CleanseOrDispelResult {
  readonly session: CombatSession;
  readonly removedCount: number;
  readonly removedStatusIds: readonly string[];
}

/**
 * Removes eligible debuffs (`CLEANSE`) or buffs (`DISPEL`) respecting:
 *  - `removable !== false` (undispellable protection)
 *  - Never removes shields or survival charges (`SHIELD` instances live separately)
 *  - Removal count limit & priority (`OLDEST_FIRST` / `NEWEST_FIRST`)
 *  - Immediately recalculates affected stats & SPD readiness once.
 */
export function applyCleanseOrDispel(
  session: CombatSession,
  input: CleanseOrDispelInput
): CleanseOrDispelResult {
  if (isTerminalSession(session) || input.count <= 0) {
    return { session, removedCount: 0, removedStatusIds: [] };
  }
  const target = getCombatUnitById(session, input.targetBattleUnitId);
  if (!target || target.lifeState === 'defeated') {
    return { session, removedCount: 0, removedStatusIds: [] };
  }

  const wantedCategory: StatusEffectCategoryKind = input.mode === 'CLEANSE' ? 'DEBUFF' : 'BUFF';
  const eligible = target.statusEffects
    .map((s, idx) => ({ s, idx }))
    .filter(
      ({ s }) =>
        s.metadata?.isValid !== false &&
        s.category === wantedCategory &&
        s.removable !== false &&
        s.effectKind !== 'SHIELD' &&
        normalizeStatusId(s.statusId) !== 'SHIELD'
    );

  if (eligible.length === 0) {
    return { session, removedCount: 0, removedStatusIds: [] };
  }

  const priority = input.priority ?? 'OLDEST_FIRST';
  eligible.sort((a, b) => {
    const seqA = a.s.applicationSequence ?? a.idx;
    const seqB = b.s.applicationSequence ?? b.idx;
    return priority === 'NEWEST_FIRST' ? seqB - seqA : seqA - seqB;
  });

  const toRemove = eligible.slice(0, Math.max(0, Math.floor(input.count)));
  const removeIds = new Set(toRemove.map((r) => r.s.instanceId));
  const removedStatusIds = toRemove.map((r) => String(r.s.statusId));

  let nextSession = updateUnitInSession(session, target.battleUnitId, (u) =>
    recalculateUnitStatsAndTiming(
      {
        ...u,
        statusEffects: u.statusEffects.filter((s) => !removeIds.has(s.instanceId)),
      },
      session.simulationTimeMs
    )
  );

  const eventType = input.mode === 'CLEANSE' ? 'STATUS_CLEANSED' : 'STATUS_DISPELLED';
  const names = toRemove.map((r) => r.s.displayName ?? r.s.statusId).join(', ');
  nextSession = appendBoundedEvent(
    nextSession,
    {
      type: eventType,
      actorBattleUnitId: input.actorBattleUnitId,
      targetBattleUnitId: target.battleUnitId,
      actionId: input.actionId,
      skillId: input.skillId ?? undefined,
      message: `${input.mode === 'CLEANSE' ? 'Cleansed' : 'Dispelled'} ${names} from ${target.displayName}.`,
      payload: {
        mode: input.mode,
        removedCount: toRemove.length,
        removedStatusIds,
        priority,
      },
    },
    input.emittedEvents
  );

  return {
    session: nextSession,
    removedCount: toRemove.length,
    removedStatusIds,
  };
}

// =============================================================================
// ACTION ADVANCE & ACTION DELAY (AUTHORITATIVE SCHEDULER TIMERS)
// =============================================================================

export interface ActionManipulationInput {
  readonly actorBattleUnitId: string;
  readonly targetBattleUnitId: string;
  readonly mode: 'ADVANCE' | 'DELAY';
  /** Fraction of full Action Interval (300 / Effective SPD), e.g., 0.30 = 30%. */
  readonly fraction: number;
  readonly skillId?: string | null;
  readonly actionId?: string;
  readonly readyUnitMayReturnToWaiting?: boolean;
  readonly emittedEvents?: CombatEventRecord[];
}

export interface ActionManipulationResult {
  readonly session: CombatSession;
  readonly applied: boolean;
  readonly deltaMs: number;
  readonly remainingBeforeMs: number;
  readonly remainingAfterMs: number;
  readonly reason?: string;
}

/**
 * Applies instantaneous Action Advance or Action Delay to a target unit's
 * authoritative Action Scheduler timer without modifying SPD or granting extra actions.
 *  - Never interrupts an executing action.
 *  - Never produces negative remaining timers.
 *  - Action Delay may push a READY (non-executing) unit back to `waiting` when configured.
 */
export function applyActionManipulation(
  session: CombatSession,
  input: ActionManipulationInput
): ActionManipulationResult {
  if (isTerminalSession(session)) {
    return {
      session,
      applied: false,
      deltaMs: 0,
      remainingBeforeMs: 0,
      remainingAfterMs: 0,
      reason: 'Battle ended.',
    };
  }
  const target = getCombatUnitById(session, input.targetBattleUnitId);
  if (!target || target.lifeState === 'defeated') {
    return {
      session,
      applied: false,
      deltaMs: 0,
      remainingBeforeMs: 0,
      remainingAfterMs: 0,
      reason: 'Target missing or defeated.',
    };
  }
  const fraction = Number.isFinite(input.fraction) ? Math.max(0, Math.min(1, input.fraction)) : 0;
  if (fraction <= 0) {
    return {
      session,
      applied: false,
      deltaMs: 0,
      remainingBeforeMs: 0,
      remainingAfterMs: 0,
      reason: 'Zero manipulation fraction.',
    };
  }

  const timing = target.actionTiming;
  // Never interrupt an active executing action (per actionDelayRules & Kabuto noExtraAction).
  if (
    timing.actionState === 'executing' ||
    session.activeAction?.actorBattleUnitId === target.battleUnitId
  ) {
    return {
      session,
      applied: false,
      deltaMs: 0,
      remainingBeforeMs: 0,
      remainingAfterMs: 0,
      reason: 'Cannot manipulate timer of an executing unit.',
    };
  }

  const intervalMs = computeActionIntervalMsFromSpeed(target.effectiveStats.speed);
  const deltaMs = intervalMs * fraction;
  const remainingBeforeMs =
    timing.actionState === 'ready'
      ? 0
      : timing.nextReadyAtMs !== null
        ? Math.max(0, timing.nextReadyAtMs - session.simulationTimeMs)
        : 0;

  let remainingAfterMs = remainingBeforeMs;
  let nextActionState = timing.actionState;
  let nextReadySinceMs = timing.readySinceMs;

  if (input.mode === 'ADVANCE') {
    if (timing.actionState === 'ready') {
      return {
        session,
        applied: false,
        deltaMs: 0,
        remainingBeforeMs: 0,
        remainingAfterMs: 0,
        reason: 'Unit is already READY (no extra action granted).',
      };
    }
    remainingAfterMs = Math.max(0, remainingBeforeMs - deltaMs);
    if (remainingAfterMs <= 0.001) {
      remainingAfterMs = 0;
      nextActionState = 'ready';
      nextReadySinceMs = timing.readySinceMs ?? session.simulationTimeMs;
    }
  } else {
    // DELAY
    if (timing.actionState === 'ready' && input.readyUnitMayReturnToWaiting === false) {
      return {
        session,
        applied: false,
        deltaMs: 0,
        remainingBeforeMs: 0,
        remainingAfterMs: 0,
        reason: 'READY unit cannot be delayed by rule.',
      };
    }
    remainingAfterMs = remainingBeforeMs + deltaMs;
    if (timing.actionState === 'ready') {
      nextActionState = 'waiting';
      nextReadySinceMs = null;
    }
  }

  const nextReadyAtMs = session.simulationTimeMs + remainingAfterMs;
  let nextSession = updateUnitInSession(session, target.battleUnitId, (u) => ({
    ...u,
    actionTiming: {
      ...u.actionTiming,
      actionIntervalMs: intervalMs,
      actionState: nextActionState,
      nextReadyAtMs,
      readySinceMs: nextReadySinceMs,
    },
    actionTimer: {
      ...u.actionTimer,
      intervalSeconds: intervalMs / 1000,
      remainingSeconds: remainingAfterMs / 1000,
      isReady: nextActionState === 'ready',
    },
  }));

  const pctLabel = Math.round(fraction * 100);
  nextSession = appendBoundedEvent(
    nextSession,
    {
      type: 'ACTION_MANIPULATED',
      actorBattleUnitId: input.actorBattleUnitId,
      targetBattleUnitId: target.battleUnitId,
      actionId: input.actionId,
      skillId: input.skillId ?? undefined,
      message: `${target.displayName} Action ${input.mode === 'ADVANCE' ? 'ADV' : 'DELAY'} ${pctLabel}% (${(remainingBeforeMs / 1000).toFixed(2)}s → ${(remainingAfterMs / 1000).toFixed(2)}s).`,
      payload: {
        mode: input.mode,
        fraction,
        deltaMs,
        remainingBeforeMs,
        remainingAfterMs,
        becameReady: input.mode === 'ADVANCE' && nextActionState === 'ready',
        returnedToWaiting: timing.actionState === 'ready' && nextActionState === 'waiting',
      },
    },
    input.emittedEvents
  );

  return {
    session: nextSession,
    applied: true,
    deltaMs,
    remainingBeforeMs,
    remainingAfterMs,
  };
}

// =============================================================================
// SIMULATION CLOCK: NEXT EVENT, DoT TICKS, EXPIRATION & ACTION-COUNT DECREMENT
// =============================================================================

/**
 * Earliest simulation timestamp of any pending DoT tick or status expiration
 * across all living units. Used by `combatSimulation.ts` `findNextEventTimestamp`.
 */
export function getNextStatusEventMs(session: CombatSession): number | null {
  let earliest: number | null = null;
  for (const unit of getAllCombatUnits(session)) {
    if (unit.lifeState === 'defeated') continue;
    for (const st of unit.statusEffects) {
      if (!st || st.metadata?.isValid === false) continue;
      if (
        st.effectKind === 'DAMAGE_OVER_TIME' &&
        typeof st.nextTickAtMs === 'number' &&
        Number.isFinite(st.nextTickAtMs)
      ) {
        if (earliest === null || st.nextTickAtMs < earliest) {
          earliest = st.nextTickAtMs;
        }
      }
      if (
        st.durationMode === 'SECONDS' &&
        typeof st.expiresAtMs === 'number' &&
        Number.isFinite(st.expiresAtMs)
      ) {
        if (earliest === null || st.expiresAtMs < earliest) {
          earliest = st.expiresAtMs;
        }
      }
    }
  }
  return earliest;
}

function executeDotTick(
  session: CombatSession,
  target: CombatUnit,
  status: CombatStatusEffect,
  tickAtMs: number,
  emittedEvents: CombatEventRecord[]
): CombatSession {
  const tickKey = `${status.instanceId}:tick:${tickAtMs}`;
  if (hasConsumedTickKey(session, tickKey)) {
    return session;
  }

  let running = recordConsumedTickKey(session, tickKey);
  const def = resolveCanonicalStatusDef(status.statusId);
  const dotRules = def?.dotRules;
  const enableAttributeForDot = dotRules?.attributeAdvantageEnabled === true;
  const enableDefPenForDot = dotRules?.defensePenetrationEnabled === true;

  // Build tick batches: per-stack snapshots for BLEED, single source snapshot for BURN
  const tickBatches: Array<{
    sourceBattleUnitId: string;
    atk: number;
    attribute: DamageUnitSnapshot['attribute'];
    fraction: number;
    stackLabel?: string;
  }> = [];

  if (status.preservePerStackSource && status.stackEntries && status.stackEntries.length > 0) {
    for (const entry of status.stackEntries) {
      tickBatches.push({
        sourceBattleUnitId: entry.sourceBattleUnitId,
        atk: entry.sourceAtkSnapshot,
        attribute: entry.sourceAttribute ?? null,
        fraction: entry.damagePerTickFraction,
        stackLabel: entry.stackId,
      });
    }
  } else {
    const unitFrac = Math.abs(status.magnitude || (def?.effectModifiers?.[0]?.value ?? 0)) / 100;
    const stacks = Math.max(1, status.stacks || 1);
    tickBatches.push({
      sourceBattleUnitId: status.sourceBattleUnitId ?? target.battleUnitId,
      atk: status.sourceAtkSnapshot ?? 0,
      attribute: status.sourceAttribute ?? null,
      fraction: unitFrac * stacks,
    });
  }

  let totalCalculatedDamage = 0;
  let totalHpLoss = 0;
  let totalShieldAbsorbed = 0;
  let lastDamageResult: DamageResult | undefined;

  for (let i = 0; i < tickBatches.length; i += 1) {
    if (isTerminalSession(running)) break;
    const liveTarget = getCombatUnitById(running, target.battleUnitId);
    if (!liveTarget || liveTarget.lifeState === 'defeated' || getUnitCurrentHp(liveTarget) <= 0) {
      break;
    }

    const batch = tickBatches[i];
    if (batch.atk <= 0 || batch.fraction <= 0) continue;

    // Preserved source snapshot (works even if source rider is defeated or buffed later)
    const liveSource = getCombatUnitById(running, batch.sourceBattleUnitId);
    const sourceSnap: DamageUnitSnapshot = liveSource
      ? {
          ...createDamageUnitSnapshot(liveSource),
          effectiveStats: {
            ...liveSource.effectiveStats,
            attack: batch.atk,
          },
          attribute: batch.attribute ?? liveSource.attribute ?? null,
          element: batch.attribute ?? liveSource.element ?? null,
        }
      : {
          battleUnitId: batch.sourceBattleUnitId,
          side: liveTarget.side === 'player' ? 'enemy' : 'player',
          attribute: batch.attribute ?? null,
          element: batch.attribute ?? null,
          effectiveStats: {
            hp: 1,
            attack: batch.atk,
            defense: 0,
            speed: 100,
            criticalRate: 0,
            criticalDamage: 150,
            effectHitRate: 0,
            effectResistance: 0,
            blockRate: 0,
            healingBonus: 0,
          },
          maxHp: 1,
          currentHp: 1,
          currentShield: 0,
        };

    const prevShieldInstanceCount = getUnitShieldInstances(liveTarget).length;
    const commit = calculateAndApplyDamage(
      running,
      {
        attackerBattleUnitId: batch.sourceBattleUnitId,
        targetBattleUnitId: liveTarget.battleUnitId,
        skillId: status.sourceSkillId ?? undefined,
        abilityExecutionId: tickKey,
        damageType: 'damageOverTime',
        damageSource: 'statusEffect',
        scalingComponents: [
          {
            stat: 'ATK',
            multiplier: batch.fraction,
          },
        ],
        canCritical: dotRules?.criticalEligible === true,
        canBlock: dotRules?.blockEligible === true,
        enableAttributeForDot,
        enableDefPenForDot,
        hitIndex: i + 1,
      },
      { sourceSnapshotOverride: sourceSnap }
    );

    if (!commit.ok) continue;
    running = commit.data.session;
    const dmg = commit.data.result;
    lastDamageResult = dmg;
    totalCalculatedDamage += dmg.calculatedDamage;
    totalHpLoss += dmg.actualHpLoss;
    totalShieldAbsorbed += dmg.shieldAbsorbed;

    if (dmg.shieldAbsorbed > 0) {
      running = recordShieldAbsorptionEvents(running, {
        attackerBattleUnitId: batch.sourceBattleUnitId,
        targetBattleUnitId: liveTarget.battleUnitId,
        skillId: status.sourceSkillId ?? undefined,
        damageResult: dmg,
        prevInstanceCount: prevShieldInstanceCount,
        emittedCollector: emittedEvents,
      });
    }

    // Check Death Prevention / Self-Revive strictly before finalizing defeat
    if (dmg.targetDefeated) {
      const survival = evaluateLethalSurvivalBeforeDefeat(running, {
        targetBattleUnitId: liveTarget.battleUnitId,
        attackerBattleUnitId: batch.sourceBattleUnitId,
        skillId: status.sourceSkillId ?? undefined,
        damageResult: dmg,
        emittedCollector: emittedEvents,
      });
      running = survival.session;
      if (survival.defeated) {
        // Clear target statuses on defeat
        running = updateUnitInSession(running, liveTarget.battleUnitId, (u) =>
          u.statusEffects.length > 0
            ? recalculateUnitStatsAndTiming({ ...u, statusEffects: [] }, running.simulationTimeMs)
            : u
        );
        running = appendBoundedEvent(
          running,
          {
            type: 'UNIT_DEFEATED',
            actorBattleUnitId: batch.sourceBattleUnitId,
            targetBattleUnitId: liveTarget.battleUnitId,
            message: `${liveTarget.displayName} defeated by ${status.displayName ?? status.statusId}!`,
            payload: { cause: 'statusEffect', statusId: status.statusId },
          },
          emittedEvents
        );
        break;
      }
    }
  }

  if (totalCalculatedDamage > 0) {
    running = appendBoundedEvent(
      running,
      {
        type: 'DOT_TICK_APPLIED',
        actorBattleUnitId: status.sourceBattleUnitId ?? undefined,
        targetBattleUnitId: target.battleUnitId,
        skillId: status.sourceSkillId ?? undefined,
        damageResult: lastDamageResult
          ? {
              ...lastDamageResult,
              calculatedDamage: totalCalculatedDamage,
              actualHpLoss: totalHpLoss,
              shieldAbsorbed: totalShieldAbsorbed,
            }
          : undefined,
        message: `${target.displayName} took ${totalCalculatedDamage} ${status.displayName ?? status.statusId} DoT damage${status.stacks > 1 ? ` (${status.stacks} stacks)` : ''}.`,
        payload: {
          instanceId: status.instanceId,
          statusId: status.statusId,
          displayName: status.displayName ?? status.statusId,
          stacks: status.stacks,
          calculatedDamage: totalCalculatedDamage,
          actualHpLoss: totalHpLoss,
          shieldAbsorbed: totalShieldAbsorbed,
          tickAtMs,
          lifestealTriggered: false,
        },
      },
      emittedEvents
    );
  }

  return running;
}

/**
 * Processes all due DoT ticks FIRST (respecting `finalTickBeforeExpiration: true`),
 * then expires any due statuses and updates affected units' effective stats & SPD timing.
 * Safe to invoke repeatedly at the same timestamp (exact-once guaranteed).
 */
export function processStatusEventsAt(
  session: CombatSession,
  atMs: number,
  emittedEvents: CombatEventRecord[]
): CombatSession {
  if (isTerminalSession(session)) return session;

  let running = session;
  const EPS = 0.001;

  // Phase 1: DoT ticks due at <= atMs
  for (const unitSnapshot of getAllCombatUnits(running)) {
    if (isTerminalSession(running)) break;
    const liveUnit = getCombatUnitById(running, unitSnapshot.battleUnitId);
    if (!liveUnit || liveUnit.lifeState === 'defeated') continue;

    for (const st of liveUnit.statusEffects) {
      if (isTerminalSession(running)) break;
      const recheckUnit = getCombatUnitById(running, liveUnit.battleUnitId);
      if (!recheckUnit || recheckUnit.lifeState === 'defeated') break;

      if (
        st.effectKind !== 'DAMAGE_OVER_TIME' ||
        typeof st.nextTickAtMs !== 'number' ||
        !Number.isFinite(st.nextTickAtMs) ||
        st.nextTickAtMs > atMs + EPS
      ) {
        continue;
      }

      const tickAtMs = st.nextTickAtMs;
      const expiresAtMs =
        typeof st.expiresAtMs === 'number' && Number.isFinite(st.expiresAtMs)
          ? st.expiresAtMs
          : null;
      const def = resolveCanonicalStatusDef(st.statusId);
      const allowFinalTick = def?.dotRules?.finalTickBeforeExpiration !== false;

      if (expiresAtMs !== null && tickAtMs > expiresAtMs + EPS) {
        continue;
      }
      if (expiresAtMs !== null && Math.abs(tickAtMs - expiresAtMs) <= EPS && !allowFinalTick) {
        continue;
      }

      running = executeDotTick(running, recheckUnit, st, tickAtMs, emittedEvents);

      // Advance nextTickAtMs strictly once on the surviving instance
      const postUnit = getCombatUnitById(running, liveUnit.battleUnitId);
      if (postUnit && postUnit.lifeState !== 'defeated') {
        const nextTickCandidate =
          st.tickIntervalMs && st.tickIntervalMs > 0
            ? tickAtMs + st.tickIntervalMs
            : null;
        const stillValidNext =
          nextTickCandidate !== null &&
          (expiresAtMs === null ||
            nextTickCandidate < expiresAtMs - EPS ||
            (allowFinalTick && Math.abs(nextTickCandidate - expiresAtMs) <= EPS))
            ? nextTickCandidate
            : null;

        running = updateUnitInSession(running, postUnit.battleUnitId, (u) => ({
          ...u,
          statusEffects: u.statusEffects.map((entry) =>
            entry.instanceId === st.instanceId
              ? {
                  ...entry,
                  lastTickAtMs: tickAtMs,
                  nextTickAtMs: stillValidNext,
                }
              : entry
          ),
        }));
      }
    }
  }

  // Phase 2: Expire due statuses & sync remainingDurationSeconds on active ones
  for (const unitSnapshot of getAllCombatUnits(running)) {
    const liveUnit = getCombatUnitById(running, unitSnapshot.battleUnitId);
    if (!liveUnit || liveUnit.lifeState === 'defeated') continue;
    if (liveUnit.statusEffects.length === 0) continue;

    const expired: CombatStatusEffect[] = [];
    const remaining: CombatStatusEffect[] = [];

    for (const st of liveUnit.statusEffects) {
      if (
        st.durationMode === 'SECONDS' &&
        typeof st.expiresAtMs === 'number' &&
        Number.isFinite(st.expiresAtMs) &&
        st.expiresAtMs <= atMs + EPS
      ) {
        expired.push(st);
      } else if (
        st.durationMode === 'SECONDS' &&
        typeof st.expiresAtMs === 'number' &&
        Number.isFinite(st.expiresAtMs)
      ) {
        const remSec = Math.max(0, (st.expiresAtMs - atMs) / 1000);
        remaining.push({
          ...st,
          remainingDurationSeconds: remSec,
        });
      } else {
        remaining.push(st);
      }
    }

    if (expired.length > 0) {
      running = updateUnitInSession(running, liveUnit.battleUnitId, (u) =>
        recalculateUnitStatsAndTiming(
          { ...u, statusEffects: remaining },
          atMs
        )
      );

      for (const exp of expired) {
        running = appendBoundedEvent(
          running,
          {
            type: 'STATUS_EXPIRED',
            targetBattleUnitId: liveUnit.battleUnitId,
            message: `${exp.displayName ?? exp.statusId} expired on ${liveUnit.displayName}.`,
            payload: {
              instanceId: exp.instanceId,
              statusId: exp.statusId,
              displayName: exp.displayName ?? exp.statusId,
              category: exp.category,
            },
          },
          emittedEvents
        );
      }
    } else if (remaining.length > 0) {
      running = updateUnitInSession(running, liveUnit.battleUnitId, (u) => ({
        ...u,
        statusEffects: remaining,
      }));
    }
  }

  return running;
}

/**
 * Decrements `ACTIONS`-duration statuses on the acting unit when its action completes.
 * Immediately recalculates stats & SPD timing if any expire.
 */
export function decrementActionCountStatuses(
  session: CombatSession,
  battleUnitId: string,
  emittedEvents: CombatEventRecord[]
): CombatSession {
  const unit = getCombatUnitById(session, battleUnitId);
  if (!unit || unit.lifeState === 'defeated' || unit.statusEffects.length === 0) {
    return session;
  }

  const expired: CombatStatusEffect[] = [];
  const nextStatuses: CombatStatusEffect[] = [];
  let changed = false;

  for (const st of unit.statusEffects) {
    if (st.durationMode !== 'ACTIONS' || typeof st.remainingActions !== 'number') {
      nextStatuses.push(st);
      continue;
    }
    changed = true;
    const decremented = st.remainingActions - 1;
    if (decremented <= 0) {
      expired.push(st);
    } else {
      nextStatuses.push({ ...st, remainingActions: decremented });
    }
  }

  if (!changed) return session;

  let running = updateUnitInSession(session, battleUnitId, (u) =>
    expired.length > 0
      ? recalculateUnitStatsAndTiming({ ...u, statusEffects: nextStatuses }, session.simulationTimeMs)
      : { ...u, statusEffects: nextStatuses }
  );

  for (const exp of expired) {
    running = appendBoundedEvent(
      running,
      {
        type: 'STATUS_EXPIRED',
        targetBattleUnitId: battleUnitId,
        message: `${exp.displayName ?? exp.statusId} expired on ${unit.displayName}.`,
        payload: {
          instanceId: exp.instanceId,
          statusId: exp.statusId,
          displayName: exp.displayName ?? exp.statusId,
          category: exp.category,
          reason: 'action_count_elapsed',
        },
      },
      emittedEvents
    );
  }

  return running;
}

/** Utility for tests/inspectors: restore base stats cleanly when clearing all removable statuses. */
export function clearAllRemovableStatuses(
  session: CombatSession,
  battleUnitId: string
): CombatSession {
  return updateUnitInSession(session, battleUnitId, (u) =>
    recalculateUnitStatsAndTiming(
      {
        ...u,
        statusEffects: u.statusEffects.filter((s) => s.removable === false),
      },
      session.simulationTimeMs
    )
  );
}
