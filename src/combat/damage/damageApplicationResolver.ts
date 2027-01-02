/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.3.2 Damage Application Resolver
 *
 * Bridges the pure Damage Calculator to the authoritative CombatSession
 * from Phase 04.3.1:
 *   - Validates CombatSession, Attacker, Target, and Friendly-Fire protection
 *   - Prevents duplicate application of the same DamageResult (calculationId)
 *   - Prevents stale application if target HP or Shield changed since calculation
 *   - Reuses authoritative setUnitCurrentHp & setUnitCurrentShield operations
 *   - Never mutates permanent Rider / Skill / Roster / Preset data
 */

import {
  getCombatUnitById,
  getUnitCurrentHp,
  getUnitCurrentShield,
  isUnitEligibleForNormalTarget,
  setUnitCurrentHp,
  setUnitCurrentShield,
} from '../../combatState';
import type { CombatSession, CombatUnit } from '../../combatState';
import {
  calculateDamage,
  createAbilityExecutionId,
  createDamageUnitSnapshot,
} from './damageCalculator';
import type { CalculateDamageOptions } from './damageCalculator';
import type {
  DamageEngineOutcome,
  DamageRequest,
  DamageResult,
  MultiHitDamageRequest,
  MultiHitDamageResult,
} from './damageTypes';
import {
  applyCardEnduranceAfterDamage,
  bindSacredProtectionForActionHit,
  buildCardDamageModifiers,
} from '../../cards/cardCombatPassives';

/** Tracks calculationIds already committed so identical results cannot be applied twice. */
const appliedCalculationRegistry = new Set<string>();

function validateSessionAndParticipants(
  session: CombatSession,
  attackerBattleUnitId: string,
  targetBattleUnitId: string,
  damageSource: DamageRequest['damageSource']
): DamageEngineOutcome<{ attacker: CombatUnit | null; target: CombatUnit }> {
  if (!session || typeof session !== 'object' || !session.sessionId) {
    return {
      ok: false,
      errorCode: 'INVALID_SESSION',
      message: 'CombatSession is missing or invalid.',
    };
  }
  if (session.status === 'ERROR' || session.status === 'ABORTED') {
    return {
      ok: false,
      errorCode: 'INVALID_SESSION',
      message: `Cannot apply damage to CombatSession in status "${session.status}".`,
    };
  }

  const target = getCombatUnitById(session, targetBattleUnitId);
  if (!target) {
    return {
      ok: false,
      errorCode: 'MISSING_TARGET',
      message: `Target "${targetBattleUnitId}" does not exist in CombatSession "${session.sessionId}".`,
    };
  }

  if (!isUnitEligibleForNormalTarget(target)) {
    return {
      ok: false,
      errorCode: 'TARGET_DEFEATED',
      message: `Target "${target.displayName}" is already defeated.`,
    };
  }

  const attacker = getCombatUnitById(session, attackerBattleUnitId);
  if (damageSource !== 'statusEffect' && !attacker) {
    return {
      ok: false,
      errorCode: 'MISSING_ATTACKER',
      message: `Attacker "${attackerBattleUnitId}" does not exist in CombatSession "${session.sessionId}".`,
    };
  }

  if (damageSource !== 'statusEffect' && attacker && attacker.side === target.side) {
    return {
      ok: false,
      errorCode: 'FRIENDLY_FIRE_BLOCKED',
      message: `Normal attacks cannot target allied unit "${target.displayName}".`,
    };
  }

  return {
    ok: true,
    data: { attacker, target },
  };
}

/**
 * Pure calculation against units currently inside an authoritative CombatSession.
 * Does NOT mutate the session.
 */
export function calculateDamageInSession(
  session: CombatSession,
  request: DamageRequest,
  options?: CalculateDamageOptions & {
    /** Optional preserved source snapshot for DoT when original source is unavailable. */
    readonly sourceSnapshotOverride?: ReturnType<typeof createDamageUnitSnapshot>;
  }
): DamageEngineOutcome<DamageResult> {
  const check = validateSessionAndParticipants(
    session,
    request.attackerBattleUnitId,
    request.targetBattleUnitId,
    request.damageSource
  );
  if (!check.ok) return check;

  const attackerSnap =
    options?.sourceSnapshotOverride ??
    (check.data.attacker
      ? createDamageUnitSnapshot(check.data.attacker)
      : null);

  if (!attackerSnap) {
    return {
      ok: false,
      errorCode: 'MISSING_ATTACKER',
      message: 'Attacker snapshot is required.',
    };
  }

  const targetSnap = createDamageUnitSnapshot(check.data.target);

  // Batch 04-R2 / 04-R2-B: Inject deduplicated Card passive combat modifiers from immutable snapshots.
  const existingMods = request.modifiers ?? [];
  const nextModifiers = buildCardDamageModifiers(
    check.data.attacker,
    check.data.target,
    request,
    existingMods
  );

  const effectiveRequest =
    nextModifiers.length !== existingMods.length
      ? { ...request, modifiers: nextModifiers }
      : request;

  return calculateDamage(attackerSnap, targetSnap, effectiveRequest, options);
}

export interface AppliedDamageCommit {
  readonly session: CombatSession;
  readonly result: DamageResult;
}

/**
 * Applies a previously calculated DamageResult to an authoritative CombatSession once.
 * Rejects duplicate calculationId applications and stale HP/Shield states.
 */
export function applyDamageResultToSession(
  session: CombatSession,
  result: DamageResult
): DamageEngineOutcome<AppliedDamageCommit> {
  if (!result || !result.calculationId) {
    return {
      ok: false,
      errorCode: 'INVALID_SCALING',
      message: 'DamageResult is missing calculationId.',
    };
  }

  if (appliedCalculationRegistry.has(result.calculationId)) {
    return {
      ok: false,
      errorCode: 'DUPLICATE_DAMAGE_APPLICATION',
      message: `DamageResult "${result.calculationId}" has already been applied.`,
    };
  }

  const check = validateSessionAndParticipants(
    session,
    result.attackerBattleUnitId,
    result.targetBattleUnitId,
    result.damageSource
  );
  if (!check.ok) return check;

  const target = check.data.target;
  const liveHp = getUnitCurrentHp(target);
  const liveShield = getUnitCurrentShield(target);

  if (liveHp !== result.hpBefore || liveShield !== result.shieldBefore) {
    return {
      ok: false,
      errorCode: 'STALE_TARGET_STATE',
      message: `Stale DamageResult "${result.calculationId}": target HP/Shield changed (expected ${result.hpBefore}/${result.shieldBefore}, live ${liveHp}/${liveShield}).`,
    };
  }

  appliedCalculationRegistry.add(result.calculationId);

  let nextSession = setUnitCurrentShield(
    session,
    result.targetBattleUnitId,
    result.shieldAfter
  );
  nextSession = setUnitCurrentHp(
    nextSession,
    result.targetBattleUnitId,
    result.hpAfter
  );

  // Phase 04-R2-B (SR-DEF-002 Guardian's Resolve): apply post-damage Endurance DEF+10% buff if surviving actual HP loss.
  nextSession = applyCardEnduranceAfterDamage(nextSession, result);

  // Phase 04-R2-C (SSR-DEF-001 Eternal Aegis): bind Sacred Protection to this direct attack action so all hits of the same action qualify.
  nextSession = bindSacredProtectionForActionHit(nextSession, result);

  return {
    ok: true,
    data: {
      session: nextSession,
      result,
    },
  };
}

/**
 * Atomic calculate-and-apply operation for a single Hit against a CombatSession.
 */
export function calculateAndApplyDamage(
  session: CombatSession,
  request: DamageRequest,
  options?: CalculateDamageOptions & {
    readonly sourceSnapshotOverride?: ReturnType<typeof createDamageUnitSnapshot>;
  }
): DamageEngineOutcome<AppliedDamageCommit> {
  const calcOutcome = calculateDamageInSession(session, request, options);
  if (!calcOutcome.ok) return calcOutcome;
  return applyDamageResultToSession(session, calcOutcome.data);
}

export interface AppliedMultiHitCommit {
  readonly session: CombatSession;
  readonly result: MultiHitDamageResult;
}

/**
 * Atomic calculate-and-apply operation for ordered Multi-Hit abilities.
 * Stops remaining Hits if target becomes defeated early without retargeting.
 */
export function calculateAndApplyMultiHitDamage(
  session: CombatSession,
  multiRequest: MultiHitDamageRequest,
  options?: CalculateDamageOptions
): DamageEngineOutcome<AppliedMultiHitCommit> {
  if (!Array.isArray(multiRequest.hits) || multiRequest.hits.length === 0) {
    return {
      ok: false,
      errorCode: 'INVALID_HIT_COUNT',
      message: 'MultiHitDamageRequest requires at least 1 hit.',
    };
  }

  const initialCheck = validateSessionAndParticipants(
    session,
    multiRequest.attackerBattleUnitId,
    multiRequest.targetBattleUnitId,
    multiRequest.damageSource
  );
  if (!initialCheck.ok) return initialCheck;

  const executionId =
    multiRequest.abilityExecutionId ?? createAbilityExecutionId('multihit');

  const initialHp = getUnitCurrentHp(initialCheck.data.target);
  const initialShield = getUnitCurrentShield(initialCheck.data.target);

  let runningSession = session;
  const committedHits: DamageResult[] = [];
  let skippedHits = 0;

  for (let i = 0; i < multiRequest.hits.length; i += 1) {
    const liveTarget = getCombatUnitById(
      runningSession,
      multiRequest.targetBattleUnitId
    );
    if (!liveTarget || !isUnitEligibleForNormalTarget(liveTarget)) {
      skippedHits += multiRequest.hits.length - i;
      break;
    }

    const hitSpec = multiRequest.hits[i];
    const hitCommit = calculateAndApplyDamage(
      runningSession,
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

    if (!hitCommit.ok) {
      return hitCommit;
    }

    runningSession = hitCommit.data.session;
    committedHits.push(hitCommit.data.result);
  }

  const finalTarget = getCombatUnitById(
    runningSession,
    multiRequest.targetBattleUnitId
  );
  const finalHp = finalTarget ? getUnitCurrentHp(finalTarget) : 0;
  const finalShield = finalTarget ? getUnitCurrentShield(finalTarget) : 0;

  return {
    ok: true,
    data: {
      session: runningSession,
      result: {
        abilityExecutionId: executionId,
        attackerBattleUnitId: multiRequest.attackerBattleUnitId,
        targetBattleUnitId: multiRequest.targetBattleUnitId,
        skillId: multiRequest.skillId,
        hits: committedHits,
        skippedHits,
        totalCalculatedDamage: committedHits.reduce(
          (acc, h) => acc + h.calculatedDamage,
          0
        ),
        totalDisplayDamage: committedHits.reduce(
          (acc, h) => acc + h.displayDamage,
          0
        ),
        totalShieldAbsorbed: committedHits.reduce(
          (acc, h) => acc + h.shieldAbsorbed,
          0
        ),
        totalActualHpLoss: committedHits.reduce(
          (acc, h) => acc + h.actualHpLoss,
          0
        ),
        totalOverkillDamage: committedHits.reduce(
          (acc, h) => acc + h.overkillDamage,
          0
        ),
        shieldBefore: initialShield,
        shieldAfter: finalShield,
        hpBefore: initialHp,
        hpAfter: finalHp,
        targetDefeated: finalHp <= 0,
      },
    },
  };
}
