/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.4-F Equipment Combat Effect Handlers
 *
 * Single centralized battle-local module activating:
 *  - Penetration Set (4pc): DEF Ignore (+15pp) combined additively with skill DEF Ignore,
 *    clamped to [0, 100%], eligible direct damage ONLY (excluded from DoT & True Damage).
 *  - Immortal Set (4pc): Lifesteal (10%) accumulated from eligible actual enemy HP lost
 *    per execution (excludes shield absorption, overkill, DoT, True Damage, friendly fire,
 *    and duplicate events). Rounded ONCE per execution, clamped to missing HP, resolved at
 *    post-action checkpoint BEFORE final terminal battle settlement, never heals/revives
 *    defeated attackers, ignores Healing Bonus, and emits a distinct equipment-effect event
 *    so it NEVER triggers ordinary healing passives recursively.
 *  - Recovery Set (2pc +15pp / 4pc +30pp): already aggregated additively into unit
 *    `effectiveStats.healingBonus` via `calculateCharacterStats` and applied ONCE inside
 *    the authoritative Healing Handler (`supportEffects.ts`).
 */

import {
  clampHp,
  getCombatUnitById,
  getUnitCurrentHp,
  getUnitMaxHp,
} from '../../combatState';
import type {
  CombatEventRecord,
  CombatSession,
  CombatUnit,
} from '../../combatState';
import type { DamageResult, DamageType } from '../damage/damageTypes';

function clampUnitInterval(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function replaceCombatUnit(session: CombatSession, updated: CombatUnit): CombatSession {
  const mapList = (list: readonly CombatUnit[]) =>
    list.map((u) => (u.battleUnitId === updated.battleUnitId ? updated : u));
  return {
    ...session,
    playerUnits: mapList(session.playerUnits),
    enemyUnits: mapList(session.enemyUnits),
  };
}

function appendEquipmentEvent(
  session: CombatSession,
  type: CombatEventRecord['type'],
  details: {
    readonly actorBattleUnitId: string;
    readonly targetBattleUnitId: string;
    readonly actionId?: string;
    readonly skillId?: string | null;
    readonly message: string;
    readonly payload?: Readonly<Record<string, unknown>>;
  },
  emittedCollector?: CombatEventRecord[]
): CombatSession {
  const seq = session.eventSequence + 1;
  const event: CombatEventRecord = {
    eventId: `${session.sessionId}_evt_${String(seq).padStart(5, '0')}`,
    sessionId: session.sessionId,
    timestampMs: session.simulationTimeMs,
    timestampSeconds: Number((session.simulationTimeMs / 1000).toFixed(3)),
    type,
    actorBattleUnitId: details.actorBattleUnitId,
    targetBattleUnitId: details.targetBattleUnitId,
    actionId: details.actionId,
    skillId: details.skillId ?? undefined,
    message: details.message,
    payload: details.payload,
  };
  emittedCollector?.push(event);
  return {
    ...session,
    eventSequence: seq,
    events: [...session.events, event],
  };
}

// =============================================================================
// PENETRATION SET (DEF IGNORE)
// =============================================================================

/** Reads battle-entry Equipment DEF Ignore ratio (0..1; 0.15 = 15pp) without scanning inventory. */
export function getUnitEquipmentDefIgnore(unit: CombatUnit | null | undefined): number {
  const raw = unit?.equipmentSetCombatModifiers?.defIgnore ?? 0;
  return clampUnitInterval(raw);
}

/**
 * Combines Skill DEF Ignore and Equipment Penetration DEF Ignore for eligible damage.
 * Formula: Total DEF Ignore = clamp(Skill DEF Ignore + Equipment DEF Ignore, 0, 1).
 * Strictly returns 0 for DoT and True Damage.
 */
export function combineEquipmentDefensePenetration(
  skillDefPenDecimal: number | undefined,
  attacker: CombatUnit | null | undefined,
  damageType: DamageType
): number {
  const safeSkill =
    typeof skillDefPenDecimal === 'number' && Number.isFinite(skillDefPenDecimal)
      ? Math.max(0, skillDefPenDecimal)
      : 0;
  if (damageType !== 'direct') {
    return 0;
  }
  const equipDefIgnore = getUnitEquipmentDefIgnore(attacker);
  return clampUnitInterval(safeSkill + equipDefIgnore);
}

// =============================================================================
// IMMORTAL SET (EQUIPMENT LIFESTEAL)
// =============================================================================

/** Reads battle-entry Equipment Lifesteal ratio (0..1; 0.10 = 10%) without scanning inventory. */
export function getUnitEquipmentLifesteal(unit: CombatUnit | null | undefined): number {
  const raw = unit?.equipmentSetCombatModifiers?.lifesteal ?? 0;
  return clampUnitInterval(raw);
}

export interface RecordLifestealDamageParams {
  readonly executionId: string;
  readonly hitKey: string;
  readonly attackerBattleUnitId: string;
  readonly targetBattleUnitId: string;
  readonly skillId: string | null;
  readonly damageResult: DamageResult;
}

/**
 * Accumulates eligible actual enemy HP lost for one authorized attack/cast execution.
 * Strictly excludes:
 *  - Non-direct damage (DoT, True Damage)
 *  - Status-effect damage sources
 *  - Friendly damage / self-damage
 *  - Shield absorption & overkill damage (uses `damageResult.actualHpLoss` ONLY)
 *  - Duplicate hit events (deduplicated by `hitKey`)
 */
export function recordEligibleLifestealDamage(
  session: CombatSession,
  params: RecordLifestealDamageParams
): CombatSession {
  const attacker = getCombatUnitById(session, params.attackerBattleUnitId);
  const target = getCombatUnitById(session, params.targetBattleUnitId);
  if (!attacker || !target) return session;

  const lifestealRatio = getUnitEquipmentLifesteal(attacker);
  if (lifestealRatio <= 0) return session;

  const dr = params.damageResult;
  if (dr.damageType !== 'direct') return session;
  if (dr.damageSource === 'statusEffect') return session;
  if (attacker.side === target.side) return session;

  const actualHpLoss =
    typeof dr.actualHpLoss === 'number' && Number.isFinite(dr.actualHpLoss) && dr.actualHpLoss > 0
      ? Math.round(dr.actualHpLoss)
      : 0;
  if (actualHpLoss <= 0) return session;

  const currentMap = session.equipmentLifestealAccumulators ?? {};
  const existing = currentMap[params.executionId];
  if (existing && existing.seenHitKeys.includes(params.hitKey)) {
    return session;
  }

  const nextEntry = {
    attackerBattleUnitId: attacker.battleUnitId,
    executionId: params.executionId,
    skillId: params.skillId,
    eligibleActualHpLoss: (existing?.eligibleActualHpLoss ?? 0) + actualHpLoss,
    seenHitKeys: existing ? [...existing.seenHitKeys, params.hitKey] : [params.hitKey],
  };

  return {
    ...session,
    equipmentLifestealAccumulators: {
      ...currentMap,
      [params.executionId]: nextEntry,
    },
  };
}

export interface EquipmentLifestealResolution {
  readonly session: CombatSession;
  readonly triggered: boolean;
  readonly totalEligibleHpLoss: number;
  readonly calculatedHeal: number;
  readonly actualHpRestored: number;
  readonly overhealing: number;
  readonly skippedDefeatedAttacker: boolean;
}

/**
 * Resolves accumulated Immortal Set Lifesteal ONCE at the post-action checkpoint
 * (BEFORE final terminal battle settlement).
 *  - Formula: round(Total Eligible Actual HP Lost × Lifesteal Ratio)
 *  - Clamped to attacker's missing HP (never exceeds Max HP)
 *  - Never heals or revives a defeated attacker
 *  - Never applies Healing Bonus
 *  - Emits distinct `EQUIPMENT_LIFESTEAL_APPLIED` event (does NOT trigger healing passives)
 */
export function resolvePostActionEquipmentLifesteal(
  session: CombatSession,
  params: {
    readonly executionId: string;
    readonly actionId?: string;
    readonly emittedCollector?: CombatEventRecord[];
  }
): EquipmentLifestealResolution {
  const currentMap = session.equipmentLifestealAccumulators ?? {};
  const entry = currentMap[params.executionId];
  if (!entry) {
    return {
      session,
      triggered: false,
      totalEligibleHpLoss: 0,
      calculatedHeal: 0,
      actualHpRestored: 0,
      overhealing: 0,
      skippedDefeatedAttacker: false,
    };
  }

  // Consume accumulator immediately so duplicate calls can never double-heal.
  const nextMap = { ...currentMap };
  delete nextMap[params.executionId];
  let next: CombatSession = {
    ...session,
    equipmentLifestealAccumulators: nextMap,
  };

  const attacker = getCombatUnitById(next, entry.attackerBattleUnitId);
  if (!attacker || attacker.lifeState === 'defeated' || getUnitCurrentHp(attacker) <= 0) {
    return {
      session: next,
      triggered: false,
      totalEligibleHpLoss: entry.eligibleActualHpLoss,
      calculatedHeal: 0,
      actualHpRestored: 0,
      overhealing: 0,
      skippedDefeatedAttacker: true,
    };
  }

  const lifestealRatio = getUnitEquipmentLifesteal(attacker);
  if (lifestealRatio <= 0 || entry.eligibleActualHpLoss <= 0) {
    return {
      session: next,
      triggered: false,
      totalEligibleHpLoss: entry.eligibleActualHpLoss,
      calculatedHeal: 0,
      actualHpRestored: 0,
      overhealing: 0,
      skippedDefeatedAttacker: false,
    };
  }

  const calculatedHeal = Math.max(0, Math.round(entry.eligibleActualHpLoss * lifestealRatio));
  const maxHp = getUnitMaxHp(attacker);
  const hpBefore = getUnitCurrentHp(attacker);
  const hpAfter = clampHp(hpBefore + calculatedHeal, maxHp);
  const actualHpRestored = Math.max(0, hpAfter - hpBefore);
  const overhealing = Math.max(0, calculatedHeal - actualHpRestored);

  if (actualHpRestored > 0) {
    next = replaceCombatUnit(next, {
      ...attacker,
      currentHp: hpAfter,
    });
  }

  next = appendEquipmentEvent(
    next,
    'EQUIPMENT_LIFESTEAL_APPLIED',
    {
      actorBattleUnitId: attacker.battleUnitId,
      targetBattleUnitId: attacker.battleUnitId,
      actionId: params.actionId,
      skillId: entry.skillId,
      message: `${attacker.displayName} Lifesteal +${actualHpRestored} HP (${Math.round(lifestealRatio * 100)}% of ${entry.eligibleActualHpLoss})`,
      payload: {
        sourceKind: 'equipment_lifesteal',
        setId: 'immortal',
        triggersHealingPassives: false,
        healingBonusApplied: false,
        lifestealRatio,
        totalEligibleHpLoss: entry.eligibleActualHpLoss,
        calculatedHeal,
        actualHpRestored,
        overhealing,
        hpBefore,
        hpAfter,
      },
    },
    params.emittedCollector
  );

  return {
    session: next,
    triggered: true,
    totalEligibleHpLoss: entry.eligibleActualHpLoss,
    calculatedHeal,
    actualHpRestored,
    overhealing,
    skippedDefeatedAttacker: false,
  };
}

/** Clears all battle-local Lifesteal accumulators on session disposal / cleanup. */
export function clearEquipmentLifestealAccumulators(session: CombatSession): CombatSession {
  if (!session.equipmentLifestealAccumulators) return session;
  return {
    ...session,
    equipmentLifestealAccumulators: {},
  };
}
