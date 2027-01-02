/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Authoritative Card Combat Passives Runtime (Phase 04-R2 / 04-R2-B)
 *
 * Single cohesive module executing all battle-runtime Card passives from immutable
 * `signatureCardSnapshot` entries without coupling to animation frames or UI speed.
 *
 * Implemented Passives:
 *  - R-ATK-002 Power Strike        (+8% Basic ATK direct DMG)
 *  - R-DEF-002 Last Stand          (-6% incoming DMG while HP < 50%)
 *  - SR-ATK-001 Opening Edge       (+12% outgoing direct DMG vs enemies with HP >= 70%)
 *  - SR-ATK-002 Crimson Momentum   (Basic ATK -> Rising Force: next Active Skill +15% direct DMG)
 *  - SR-DEF-001 Unbroken Fortress  (-9% incoming DMG while wearer HP >= 70%)
 *  - SR-DEF-002 Guardian’s Resolve (Surviving actual HP loss -> +10% DEF until end of next wearer turn)
 *  - SR-SUP-001 Merciful Light     (+15% outgoing HP recovery vs living target with HP < 50%)
 *  - SR-SUP-002 Tactical Link      (Active Skill supporting allies -> +8% DEF to lowest HP% living ally excl. wearer)
 *  - SSR-ATK-001 Final Verdict     (+18% outgoing direct DMG vs enemies with HP <= 40%)
 *  - SSR-DEF-001 Eternal Aegis     (-18% incoming DMG from first eligible attack action between turns)
 *  - SSR-DEF-002 Titan’s Will      (Active Skill -> +15% DEF for next 2 wearer turns, non-stacking)
 *  - SSR-SUP-001 Radiant Covenant  (Heal ally pre-heal HP < 50% w/ actual restore -> +10% DEF for 1 target turn)
 *  - SSR-SUP-002 Battle Symphony   (Active Skill supporting allies -> +10% ATK to highest current ATK ally excl. wearer)
 */

import type {
  CombatEventRecord,
  CombatSession,
  CombatStatusEffect,
  CombatUnit,
} from '../combatState';
import { getCombatUnitById } from '../combatState';
import type { DamageModifier, DamageRequest, DamageResult } from '../combat/damage/damageTypes';
import { CARD_PROGRESSION_CONFIG } from './signatureCardRegistry';

export const CARD_RISING_FORCE_STATUS_ID = 'CARD_RISING_FORCE' as const;
export const CARD_ENDURANCE_STATUS_ID = 'CARD_ENDURANCE_DEF_UP' as const;
export const CARD_TACTICAL_LINK_STATUS_ID = 'CARD_TACTICAL_LINK_DEF_UP' as const;
export const CARD_SACRED_PROTECTION_STATUS_ID = 'CARD_SACRED_PROTECTION' as const;
export const CARD_IRON_DOMINION_STATUS_ID = 'CARD_IRON_DOMINION_DEF_UP' as const;
export const CARD_DIVINE_GRACE_STATUS_ID = 'CARD_DIVINE_GRACE_DEF_UP' as const;
export const CARD_COMMANDER_STATUS_ID = 'CARD_COMMANDER_ATK_UP' as const;

export const CARD_RISING_FORCE_MODIFIER_ID = 'card_passive_rising_force' as const;
export const CARD_OPENING_EDGE_MODIFIER_ID = 'card_passive_opening_edge' as const;
export const CARD_FORTRESS_GUARD_MODIFIER_ID = 'card_passive_fortress_guard' as const;
export const CARD_POWER_STRIKE_MODIFIER_ID = 'card_passive_basic_atk_dmg' as const;
export const CARD_LAST_STAND_MODIFIER_ID = 'card_passive_low_hp_dmg_red' as const;
export const CARD_EXECUTION_MODIFIER_ID = 'card_passive_execution' as const;
export const CARD_SACRED_PROTECTION_MODIFIER_ID = 'card_passive_sacred_protection' as const;

const HP_HIGH_THRESHOLD = 0.7;
const HP_LOW_THRESHOLD = 0.5;
const HP_EXECUTION_THRESHOLD = 0.4;
const EPS = 1e-9;

function upsertNonStackingCardStatus(
  unit: CombatUnit,
  status: CombatStatusEffect
): { readonly unit: CombatUnit; readonly refreshed: boolean } {
  const existingIdx = unit.statusEffects.findIndex(
    (st) => st && st.statusId === status.statusId
  );
  const nextStatuses = [...unit.statusEffects];
  let refreshed = false;
  if (existingIdx >= 0) {
    refreshed = true;
    nextStatuses[existingIdx] = {
      ...nextStatuses[existingIdx],
      ...status,
      instanceId: nextStatuses[existingIdx].instanceId,
      stacks: 1,
    };
  } else {
    nextStatuses.push(status);
  }
  return {
    unit: {
      ...unit,
      statusEffects: nextStatuses,
    },
    refreshed,
  };
}

function updateUnit(
  session: CombatSession,
  battleUnitId: string,
  updater: (unit: CombatUnit) => CombatUnit
): CombatSession {
  const updateList = (list: readonly CombatUnit[]) => {
    let changed = false;
    const next = list.map((u) => {
      if (u.battleUnitId !== battleUnitId) return u;
      changed = true;
      return updater(u);
    });
    return { next, changed };
  };
  const p = updateList(session.playerUnits);
  if (p.changed) return { ...session, playerUnits: p.next };
  const e = updateList(session.enemyUnits);
  if (e.changed) return { ...session, enemyUnits: e.next };
  return session;
}

function appendCardStatusEvent(
  session: CombatSession,
  event: Omit<CombatEventRecord, 'eventId' | 'timestampMs' | 'timestampSeconds'>,
  emittedCollector?: CombatEventRecord[]
): CombatSession {
  const nextSeq = session.eventSequence + 1;
  const record: CombatEventRecord = {
    ...event,
    eventId: `evt_${nextSeq}`,
    timestampMs: session.simulationTimeMs,
    timestampSeconds: session.simulationTimeMs / 1000,
  };
  if (emittedCollector) emittedCollector.push(record);
  const events = [...session.events, record];
  return {
    ...session,
    eventSequence: nextSeq,
    events: events.length > 200 ? events.slice(events.length - 200) : events,
  };
}

/**
 * Pure modifier injection called by `calculateDamageInSession` before every damage event.
 * Deduplicates by modifier ID and enforces global incoming damage-reduction stacking cap.
 */
export function buildCardDamageModifiers(
  attacker: CombatUnit | null | undefined,
  target: CombatUnit,
  request: DamageRequest,
  existingModifiers: readonly DamageModifier[]
): DamageModifier[] {
  const out = [...existingModifiers];
  const hasId = (id: string) => out.some((m) => m.id === id);

  const atkCard = attacker?.signatureCardSnapshot;
  const isDirectAttack =
    request.damageType === 'direct' && request.damageSource !== 'statusEffect';

  // R-ATK-002: Power Strike (+X% Basic Attack direct damage)
  const basicBonusPct = atkCard?.basicAttackDmgPercent ?? 0;
  if (
    basicBonusPct > 0 &&
    isDirectAttack &&
    request.damageSource === 'basic' &&
    !hasId(CARD_POWER_STRIKE_MODIFIER_ID)
  ) {
    out.push({
      id: CARD_POWER_STRIKE_MODIFIER_ID,
      category: 'skillModifier',
      value: basicBonusPct / 100,
      label: `Card Basic ATK +${basicBonusPct}%`,
      appliesToDirect: true,
      appliesToDot: false,
      appliesToTrueDamage: false,
    });
  }

  // SR-ATK-001: Opening Edge (+12% outgoing direct damage vs target HP >= 70%)
  const highHpTargetBonusPct = atkCard?.highHpTargetDmgPercent ?? 0;
  if (
    highHpTargetBonusPct > 0 &&
    isDirectAttack &&
    target.maxHp > 0 &&
    target.currentHp / target.maxHp + EPS >= HP_HIGH_THRESHOLD &&
    !hasId(CARD_OPENING_EDGE_MODIFIER_ID)
  ) {
    out.push({
      id: CARD_OPENING_EDGE_MODIFIER_ID,
      category: 'skillModifier',
      value: highHpTargetBonusPct / 100,
      label: `Card First Pressure +${highHpTargetBonusPct}%`,
      appliesToDirect: true,
      appliesToDot: false,
      appliesToTrueDamage: false,
    });
  }

  // SR-ATK-002: Crimson Momentum / Rising Force (+15% Active Skill direct damage)
  if (attacker && isDirectAttack && request.damageSource === 'active' && !hasId(CARD_RISING_FORCE_MODIFIER_ID)) {
    const risingForce = attacker.statusEffects.find(
      (st) => st && st.statusId === CARD_RISING_FORCE_STATUS_ID && st.metadata?.isValid !== false
    );
    const rfPct =
      risingForce && typeof risingForce.magnitude === 'number' && risingForce.magnitude > 0
        ? risingForce.magnitude
        : 0;
    if (rfPct > 0) {
      out.push({
        id: CARD_RISING_FORCE_MODIFIER_ID,
        category: 'skillModifier',
        value: rfPct / 100,
        label: `Card Rising Force +${rfPct}%`,
        appliesToDirect: true,
        appliesToDot: false,
        appliesToTrueDamage: false,
      });
    }
  }

  // SSR-ATK-001: Final Verdict / Execution (+18% outgoing direct DMG vs enemies with HP <= 40%)
  const lowHpTargetBonusPct = atkCard?.lowHpTargetDmgPercent ?? 0;
  if (
    lowHpTargetBonusPct > 0 &&
    isDirectAttack &&
    target.maxHp > 0 &&
    target.currentHp / target.maxHp <= HP_EXECUTION_THRESHOLD + EPS &&
    !hasId(CARD_EXECUTION_MODIFIER_ID)
  ) {
    out.push({
      id: CARD_EXECUTION_MODIFIER_ID,
      category: 'skillModifier',
      value: lowHpTargetBonusPct / 100,
      label: `Card Execution +${lowHpTargetBonusPct}%`,
      appliesToDirect: true,
      appliesToDot: false,
      appliesToTrueDamage: false,
    });
  }

  // Track cumulative incoming DMG reduction so combined Card passives respect maxTotalIncomingDmgReduction.
  const defCard = target.signatureCardSnapshot;
  const maxRed = CARD_PROGRESSION_CONFIG.maxTotalIncomingDmgReduction;
  let usedCardRed = 0;
  for (const m of out) {
    if (m.category === 'damageReceivedReduction' && typeof m.value === 'number' && m.value > 0) {
      usedCardRed += m.value;
    }
  }

  // R-DEF-002: Last Stand (-6% incoming damage while HP < 50%)
  const lowHpRedPct = defCard?.lowHpDmgReductionPercent ?? 0;
  if (
    lowHpRedPct > 0 &&
    target.maxHp > 0 &&
    target.currentHp / target.maxHp < HP_LOW_THRESHOLD &&
    !hasId(CARD_LAST_STAND_MODIFIER_ID)
  ) {
    const clampedDec = Math.max(0, Math.min(maxRed - usedCardRed, lowHpRedPct / 100));
    if (clampedDec > 0) {
      usedCardRed += clampedDec;
      out.push({
        id: CARD_LAST_STAND_MODIFIER_ID,
        category: 'damageReceivedReduction',
        value: clampedDec,
        label: `Card Last Stand -${Math.round(clampedDec * 1000) / 10}%`,
        appliesToDirect: true,
        appliesToDot: false,
        appliesToTrueDamage: false,
      });
    }
  }

  // SR-DEF-001: Unbroken Fortress / Fortress Guard (-9% incoming damage while HP >= 70%)
  const highHpRedPct = defCard?.highHpDmgReductionPercent ?? 0;
  if (
    highHpRedPct > 0 &&
    target.maxHp > 0 &&
    target.currentHp / target.maxHp + EPS >= HP_HIGH_THRESHOLD &&
    !hasId(CARD_FORTRESS_GUARD_MODIFIER_ID)
  ) {
    const clampedDec = Math.max(0, Math.min(maxRed - usedCardRed, highHpRedPct / 100));
    if (clampedDec > 0) {
      usedCardRed += clampedDec;
      out.push({
        id: CARD_FORTRESS_GUARD_MODIFIER_ID,
        category: 'damageReceivedReduction',
        value: clampedDec,
        label: `Card Fortress Guard -${Math.round(clampedDec * 1000) / 10}%`,
        appliesToDirect: true,
        appliesToDot: false,
        appliesToTrueDamage: false,
      });
    }
  }

  // SSR-DEF-001: Eternal Aegis / Sacred Protection (-18% incoming direct DMG on first eligible attack action between turns)
  const spPct = defCard?.firstAttackDmgReductionPercent ?? 0;
  if (spPct > 0 && isDirectAttack && !hasId(CARD_SACRED_PROTECTION_MODIFIER_ID)) {
    const spStatus = target.statusEffects.find(
      (st) => st && st.statusId === CARD_SACRED_PROTECTION_STATUS_ID && st.metadata?.isValid !== false
    );
    const isAvailable = spStatus?.metadata?.available === true;
    const boundActionId =
      typeof spStatus?.metadata?.activeActionId === 'string' ? spStatus.metadata.activeActionId : '';
    const reqActionId = request.abilityExecutionId ?? '';
    const eligibleForAction =
      isAvailable && (!boundActionId || (reqActionId !== '' && boundActionId === reqActionId));
    if (eligibleForAction) {
      const clampedDec = Math.max(0, Math.min(maxRed - usedCardRed, spPct / 100));
      if (clampedDec > 0) {
        out.push({
          id: CARD_SACRED_PROTECTION_MODIFIER_ID,
          category: 'damageReceivedReduction',
          value: clampedDec,
          label: `Card Sacred Protection -${Math.round(clampedDec * 1000) / 10}%`,
          appliesToDirect: true,
          appliesToDot: false,
          appliesToTrueDamage: false,
        });
      }
    }
  }

  return out;
}

/**
 * SR-SUP-001 Merciful Light: returns extra outgoing HP recovery percentage points
 * when healing a living target whose current HP is strictly below 50% of max HP.
 */
export function getCardOutgoingHealBonusPercent(
  caster: CombatUnit,
  target: CombatUnit
): number {
  const pct = caster.signatureCardSnapshot?.lowHpOutgoingHealPercent ?? 0;
  if (pct <= 0) return 0;
  if (target.lifeState === 'defeated' || target.maxHp <= 0 || target.currentHp <= 0) {
    return 0;
  }
  return target.currentHp / target.maxHp < HP_LOW_THRESHOLD ? pct : 0;
}

/**
 * SR-ATK-002 Crimson Momentum: grant/refresh non-stacking `CARD_RISING_FORCE` after a valid Basic Attack completes.
 * Called inside `completeActiveAction` AFTER `decrementActionCountStatuses` so `remainingActions: 1`
 * persists through the entire next wearer turn and expires at the end of that turn.
 */
export function applyCardRisingForceAfterBasicAction(
  session: CombatSession,
  actorBattleUnitId: string,
  actionId: string,
  emittedCollector?: CombatEventRecord[]
): CombatSession {
  const actor = getCombatUnitById(session, actorBattleUnitId);
  if (!actor || actor.lifeState === 'defeated' || actor.currentHp <= 0) return session;
  const pct = actor.signatureCardSnapshot?.risingForceActiveDmgPercent ?? 0;
  if (pct <= 0) return session;

  let refreshed = false;
  const status: CombatStatusEffect = {
    instanceId: `card_rf_${actorBattleUnitId}`,
    statusId: CARD_RISING_FORCE_STATUS_ID,
    sourceBattleUnitId: actorBattleUnitId,
    targetBattleUnitId: actorBattleUnitId,
    sourceEffectKey: `card_rising_force:${actionId}`,
    displayName: 'Rising Force',
    description: `Next Active Skill deals +${pct}% damage.`,
    category: 'BUFF',
    effectKind: 'STAT_MODIFIER',
    modifierStat: null,
    modifierUnit: 'PERCENT_POINTS',
    magnitude: pct,
    durationMode: 'ACTIONS',
    remainingDurationSeconds: null,
    durationMs: null,
    remainingActions: 1,
    stacks: 1,
    maxStacks: 1,
    stackingRule: 'UNIQUE',
    refreshRule: 'REFRESH_DURATION',
    removable: true,
    appliedAtMs: session.simulationTimeMs,
    metadata: { sourceCardId: actor.signatureCardSnapshot?.cardId ?? 'card_sr_gen_atk_002' },
  };

  let next = updateUnit(session, actorBattleUnitId, (u) => {
    const res = upsertNonStackingCardStatus(u, status);
    refreshed = res.refreshed;
    return res.unit;
  });

  next = appendCardStatusEvent(
    next,
    {
      type: refreshed ? 'STATUS_REFRESHED' : 'STATUS_APPLIED',
      actorBattleUnitId,
      targetBattleUnitId: actorBattleUnitId,
      actionId,
      message: `${actor.displayName} gained Rising Force (+${pct}% next Active Skill).`,
      payload: {
        statusId: CARD_RISING_FORCE_STATUS_ID,
        magnitude: pct,
        remainingActions: 1,
        refreshed,
      },
    },
    emittedCollector
  );

  return next;
}

function defaultRecalculateStat(unit: CombatUnit): CombatUnit {
  let defPctDelta = 0;
  let defFlatDelta = 0;
  let atkPctDelta = 0;
  let atkFlatDelta = 0;
  for (const st of unit.statusEffects) {
    if (!st || st.metadata?.isValid === false) continue;
    const mag =
      typeof st.magnitude === 'number' && Number.isFinite(st.magnitude) ? st.magnitude : 0;
    const total = mag * Math.max(1, st.stacks || 1);
    if (st.modifierStat === 'DEF') {
      if (st.modifierUnit === 'FLAT') defFlatDelta += total;
      else defPctDelta += total;
    } else if (st.modifierStat === 'ATK') {
      if (st.modifierUnit === 'FLAT') atkFlatDelta += total;
      else atkPctDelta += total;
    }
  }
  const nextDef = Math.max(0, Math.round(unit.baseStats.defense * (1 + defPctDelta / 100) + defFlatDelta));
  const nextAtk = Math.max(0, Math.round(unit.baseStats.attack * (1 + atkPctDelta / 100) + atkFlatDelta));
  return {
    ...unit,
    effectiveStats: {
      ...unit.effectiveStats,
      defense: nextDef,
      attack: nextAtk,
    },
  };
}

/**
 * SR-DEF-002 Guardian’s Resolve: after surviving actual HP loss, apply/refresh non-stacking
 * `DEF +10%` buff until end of wearer's next turn. Runs strictly post-damage (no retroactive reduction).
 * Uses optional `recalculateUnit` callback (defaults to pure DEF recalc to avoid circular imports).
 */
export function applyCardEnduranceAfterDamage(
  session: CombatSession,
  result: DamageResult,
  recalculateUnit?: (unit: CombatUnit, atMs: number) => CombatUnit,
  emittedCollector?: CombatEventRecord[]
): CombatSession {
  if (result.actualHpLoss <= 0 || result.hpAfter <= 0) return session;
  const target = getCombatUnitById(session, result.targetBattleUnitId);
  if (!target || target.lifeState === 'defeated' || target.currentHp <= 0) return session;
  const pct = target.signatureCardSnapshot?.onDamagedDefUpPercent ?? 0;
  if (pct <= 0) return session;

  let refreshed = false;
  const status: CombatStatusEffect = {
    instanceId: `card_endurance_${target.battleUnitId}`,
    statusId: CARD_ENDURANCE_STATUS_ID,
    sourceBattleUnitId: target.battleUnitId,
    targetBattleUnitId: target.battleUnitId,
    sourceEffectKey: `card_endurance:${result.calculationId}`,
    displayName: 'Endurance',
    description: `DEF +${pct}% until end of next turn.`,
    category: 'BUFF',
    effectKind: 'STAT_MODIFIER',
    modifierStat: 'DEF',
    modifierUnit: 'PERCENT_POINTS',
    magnitude: pct,
    durationMode: 'ACTIONS',
    remainingDurationSeconds: null,
    durationMs: null,
    remainingActions: 1,
    stacks: 1,
    maxStacks: 1,
    stackingRule: 'UNIQUE',
    refreshRule: 'REFRESH_DURATION',
    removable: true,
    appliedAtMs: session.simulationTimeMs,
    metadata: { sourceCardId: target.signatureCardSnapshot?.cardId ?? 'card_sr_gen_def_002' },
  };

  let next = updateUnit(session, target.battleUnitId, (u) => {
    const res = upsertNonStackingCardStatus(u, status);
    refreshed = res.refreshed;
    return recalculateUnit
      ? recalculateUnit(res.unit, session.simulationTimeMs)
      : defaultRecalculateStat(res.unit);
  });

  next = appendCardStatusEvent(
    next,
    {
      type: refreshed ? 'STATUS_REFRESHED' : 'STATUS_APPLIED',
      actorBattleUnitId: target.battleUnitId,
      targetBattleUnitId: target.battleUnitId,
      message: `${target.displayName} activated Endurance (DEF +${pct}%).`,
      payload: {
        statusId: CARD_ENDURANCE_STATUS_ID,
        magnitude: pct,
        remainingActions: 1,
        refreshed,
      },
    },
    emittedCollector
  );

  return next;
}

/**
 * SR-SUP-002 Tactical Link: after completing a valid Active Skill that supported allies,
 * apply/refresh non-stacking `DEF +8%` on the single affected living ally (excluding wearer)
 * with the lowest current HP percentage (deterministic tie-breaker: `battleUnitId` ascending).
 */
export function applyCardTacticalLinkAfterActiveSupport(
  session: CombatSession,
  actorBattleUnitId: string,
  affectedAllyUnitIds: readonly string[],
  actionId: string,
  recalculateUnit: (unit: CombatUnit, atMs: number) => CombatUnit,
  emittedCollector?: CombatEventRecord[]
): CombatSession {
  const actor = getCombatUnitById(session, actorBattleUnitId);
  if (!actor || actor.lifeState === 'defeated' || actor.currentHp <= 0) return session;
  const pct = actor.signatureCardSnapshot?.tacticalLinkAllyDefUpPercent ?? 0;
  if (pct <= 0 || !affectedAllyUnitIds || affectedAllyUnitIds.length === 0) return session;

  // Deduplicate & keep only living allied units excluding the wearer.
  const uniqueEligible: CombatUnit[] = [];
  const seen = new Set<string>();
  for (const allyId of affectedAllyUnitIds) {
    if (!allyId || allyId === actorBattleUnitId || seen.has(allyId)) continue;
    seen.add(allyId);
    const ally = getCombatUnitById(session, allyId);
    if (!ally || ally.side !== actor.side) continue;
    if (ally.lifeState === 'defeated' || ally.currentHp <= 0 || ally.maxHp <= 0) continue;
    uniqueEligible.push(ally);
  }
  if (uniqueEligible.length === 0) return session;

  // Once per actionId guard across all allies (prevents double-application even if re-invoked).
  const sourceKey = `card_tactical_link:${actionId}`;
  const alreadyAppliedForAction = [...session.playerUnits, ...session.enemyUnits].some((u) =>
    u.statusEffects.some((st) => st && st.sourceEffectKey === sourceKey)
  );
  if (alreadyAppliedForAction) return session;

  // Lowest current HP%; deterministic tie-break by battleUnitId ascending.
  uniqueEligible.sort((a, b) => {
    const ratioA = a.currentHp / a.maxHp;
    const ratioB = b.currentHp / b.maxHp;
    if (Math.abs(ratioA - ratioB) > EPS) return ratioA - ratioB;
    return a.battleUnitId.localeCompare(b.battleUnitId);
  });
  const target = uniqueEligible[0];

  let refreshed = false;
  const status: CombatStatusEffect = {
    instanceId: `card_tl_${target.battleUnitId}`,
    statusId: CARD_TACTICAL_LINK_STATUS_ID,
    sourceBattleUnitId: actorBattleUnitId,
    targetBattleUnitId: target.battleUnitId,
    sourceEffectKey: sourceKey,
    displayName: 'Protective Support',
    description: `DEF +${pct}% until end of next turn.`,
    category: 'BUFF',
    effectKind: 'STAT_MODIFIER',
    modifierStat: 'DEF',
    modifierUnit: 'PERCENT_POINTS',
    magnitude: pct,
    durationMode: 'ACTIONS',
    remainingDurationSeconds: null,
    durationMs: null,
    remainingActions: 1,
    stacks: 1,
    maxStacks: 1,
    stackingRule: 'UNIQUE',
    refreshRule: 'REFRESH_DURATION',
    removable: true,
    appliedAtMs: session.simulationTimeMs,
    metadata: { sourceCardId: actor.signatureCardSnapshot?.cardId ?? 'card_sr_gen_sup_002' },
  };

  let next = updateUnit(session, target.battleUnitId, (u) => {
    const res = upsertNonStackingCardStatus(u, status);
    refreshed = res.refreshed;
    return recalculateUnit(res.unit, session.simulationTimeMs);
  });

  next = appendCardStatusEvent(
    next,
    {
      type: refreshed ? 'STATUS_REFRESHED' : 'STATUS_APPLIED',
      actorBattleUnitId,
      targetBattleUnitId: target.battleUnitId,
      actionId,
      message: `${actor.displayName}’s Tactical Link boosted ${target.displayName}’s DEF +${pct}%.`,
      payload: {
        statusId: CARD_TACTICAL_LINK_STATUS_ID,
        magnitude: pct,
        remainingActions: 1,
        refreshed,
      },
    },
    emittedCollector
  );

  return next;
}

// =============================================================================
// PHASE 04-R2-C GENERAL SSR CARD PASSIVES
// =============================================================================

/**
 * SSR-DEF-001 Eternal Aegis: restore Sacred Protection at the start of each wearer turn.
 */
export function restoreSacredProtectionAtTurnStart(
  session: CombatSession,
  actorBattleUnitId: string,
  emittedCollector?: CombatEventRecord[]
): CombatSession {
  const actor = getCombatUnitById(session, actorBattleUnitId);
  if (!actor || actor.lifeState === 'defeated' || actor.currentHp <= 0) return session;
  const spPct = actor.signatureCardSnapshot?.firstAttackDmgReductionPercent ?? 0;
  if (spPct <= 0) return session;

  const existing = actor.statusEffects.find(
    (st) => st && st.statusId === CARD_SACRED_PROTECTION_STATUS_ID
  );
  if (
    existing &&
    existing.metadata?.available === true &&
    (!existing.metadata?.activeActionId || existing.metadata.activeActionId === '')
  ) {
    return session;
  }

  let refreshed = false;
  const status: CombatStatusEffect = {
    instanceId: `card_sp_${actorBattleUnitId}`,
    statusId: CARD_SACRED_PROTECTION_STATUS_ID,
    sourceBattleUnitId: actorBattleUnitId,
    targetBattleUnitId: actorBattleUnitId,
    sourceEffectKey: `card_sacred_protection:turn:${session.simulationTimeMs}`,
    displayName: 'Sacred Protection',
    description: `Reduces incoming damage from the first enemy attack by ${spPct}%.`,
    category: 'BUFF',
    effectKind: 'STAT_MODIFIER',
    modifierStat: null,
    modifierUnit: 'PERCENT_POINTS',
    magnitude: spPct,
    durationMode: 'BATTLE_LONG',
    remainingDurationSeconds: null,
    durationMs: null,
    remainingActions: null,
    stacks: 1,
    maxStacks: 1,
    stackingRule: 'UNIQUE',
    refreshRule: 'REFRESH_DURATION',
    removable: false,
    appliedAtMs: session.simulationTimeMs,
    metadata: {
      sourceCardId: actor.signatureCardSnapshot?.cardId ?? 'card_ssr_gen_def_001',
      available: true,
      activeActionId: '',
    },
  };

  let next = updateUnit(session, actorBattleUnitId, (u) => {
    const res = upsertNonStackingCardStatus(u, status);
    refreshed = res.refreshed;
    return res.unit;
  });

  next = appendCardStatusEvent(
    next,
    {
      type: refreshed ? 'STATUS_REFRESHED' : 'STATUS_APPLIED',
      actorBattleUnitId,
      targetBattleUnitId: actorBattleUnitId,
      message: `${actor.displayName} restored Sacred Protection (-${spPct}% first attack).`,
      payload: {
        statusId: CARD_SACRED_PROTECTION_STATUS_ID,
        magnitude: spPct,
        available: true,
      },
    },
    emittedCollector
  );

  return next;
}

/**
 * SSR-DEF-001 Eternal Aegis: bind Sacred Protection to the first triggering direct attack
 * action so all hits of that same multi-hit action receive the reduction, while subsequent
 * actions cannot reuse it before turn reset.
 */
export function bindSacredProtectionForActionHit(
  session: CombatSession,
  result: DamageResult
): CombatSession {
  const isDirectAttack =
    result.damageType === 'direct' && result.damageSource !== 'statusEffect';
  if (!isDirectAttack) return session;

  const target = getCombatUnitById(session, result.targetBattleUnitId);
  if (!target) return session;
  const spPct = target.signatureCardSnapshot?.firstAttackDmgReductionPercent ?? 0;
  if (spPct <= 0) return session;

  const spStatus = target.statusEffects.find(
    (st) => st && st.statusId === CARD_SACRED_PROTECTION_STATUS_ID
  );
  if (!spStatus || spStatus.metadata?.available !== true) return session;

  const existingActionId =
    typeof spStatus.metadata?.activeActionId === 'string' ? spStatus.metadata.activeActionId : '';
  const hitActionId = result.abilityExecutionId ?? '';

  // Already bound to this action -> keep available for remaining hits of the same action.
  if (existingActionId && existingActionId === hitActionId) return session;
  // Already bound to a different action -> do not overwrite.
  if (existingActionId && existingActionId !== hitActionId) return session;

  return updateUnit(session, target.battleUnitId, (u) => ({
    ...u,
    statusEffects: u.statusEffects.map((st) => {
      if (!st || st.statusId !== CARD_SACRED_PROTECTION_STATUS_ID) return st;
      if (hitActionId) {
        return {
          ...st,
          metadata: {
            ...st.metadata,
            available: true,
            activeActionId: hitActionId,
          },
        };
      }
      // No action ID provided (single isolated hit) -> consume immediately.
      return {
        ...st,
        metadata: {
          ...st.metadata,
          available: false,
          activeActionId: '',
        },
      };
    }),
  }));
}

/**
 * SSR-DEF-001 Eternal Aegis: consume Sacred Protection once after the triggering action completes.
 */
export function consumeSacredProtectionAfterAction(
  session: CombatSession,
  actionIds: readonly (string | undefined)[],
  emittedCollector?: CombatEventRecord[]
): CombatSession {
  const validIds = new Set(actionIds.filter((id): id is string => typeof id === 'string' && id.length > 0));
  if (validIds.size === 0) return session;

  let next = session;
  const units = [...session.playerUnits, ...session.enemyUnits];
  for (const unit of units) {
    const spStatus = unit.statusEffects.find(
      (st) => st && st.statusId === CARD_SACRED_PROTECTION_STATUS_ID
    );
    if (!spStatus || spStatus.metadata?.available !== true) continue;
    const boundActionId =
      typeof spStatus.metadata?.activeActionId === 'string' ? spStatus.metadata.activeActionId : '';
    if (!boundActionId || !validIds.has(boundActionId)) continue;

    next = updateUnit(next, unit.battleUnitId, (u) => ({
      ...u,
      statusEffects: u.statusEffects.map((st) =>
        st && st.statusId === CARD_SACRED_PROTECTION_STATUS_ID
          ? {
              ...st,
              metadata: {
                ...st.metadata,
                available: false,
                activeActionId: '',
              },
            }
          : st
      ),
    }));

    next = appendCardStatusEvent(
      next,
      {
        type: 'STATUS_EXPIRED',
        actorBattleUnitId: unit.battleUnitId,
        targetBattleUnitId: unit.battleUnitId,
        actionId: boundActionId,
        message: `${unit.displayName} consumed Sacred Protection.`,
        payload: {
          statusId: CARD_SACRED_PROTECTION_STATUS_ID,
          available: false,
        },
      },
      emittedCollector
    );
  }
  return next;
}

/**
 * SSR-DEF-002 Titan’s Will: after completing a valid Active Skill, increase wearer DEF +15%
 * for the next 2 wearer turns (non-stacking refresh, never restores HP).
 */
export function applyCardIronDominionAfterActiveSkill(
  session: CombatSession,
  actorBattleUnitId: string,
  actionId: string,
  recalculateUnit?: (unit: CombatUnit, atMs: number) => CombatUnit,
  emittedCollector?: CombatEventRecord[]
): CombatSession {
  const actor = getCombatUnitById(session, actorBattleUnitId);
  if (!actor || actor.lifeState === 'defeated' || actor.currentHp <= 0) return session;
  const pct = actor.signatureCardSnapshot?.activeSkillSelfDefUpPercent ?? 0;
  if (pct <= 0) return session;

  let refreshed = false;
  const status: CombatStatusEffect = {
    instanceId: `card_id_${actorBattleUnitId}`,
    statusId: CARD_IRON_DOMINION_STATUS_ID,
    sourceBattleUnitId: actorBattleUnitId,
    targetBattleUnitId: actorBattleUnitId,
    sourceEffectKey: `card_iron_dominion:${actionId}`,
    displayName: 'Iron Dominion',
    description: `DEF +${pct}% for 2 turns.`,
    category: 'BUFF',
    effectKind: 'STAT_MODIFIER',
    modifierStat: 'DEF',
    modifierUnit: 'PERCENT_POINTS',
    magnitude: pct,
    durationMode: 'ACTIONS',
    remainingDurationSeconds: null,
    durationMs: null,
    remainingActions: 2,
    stacks: 1,
    maxStacks: 1,
    stackingRule: 'UNIQUE',
    refreshRule: 'REFRESH_DURATION',
    removable: true,
    appliedAtMs: session.simulationTimeMs,
    metadata: { sourceCardId: actor.signatureCardSnapshot?.cardId ?? 'card_ssr_gen_def_002' },
  };

  let next = updateUnit(session, actorBattleUnitId, (u) => {
    const res = upsertNonStackingCardStatus(u, status);
    refreshed = res.refreshed;
    return recalculateUnit
      ? recalculateUnit(res.unit, session.simulationTimeMs)
      : defaultRecalculateStat(res.unit);
  });

  next = appendCardStatusEvent(
    next,
    {
      type: refreshed ? 'STATUS_REFRESHED' : 'STATUS_APPLIED',
      actorBattleUnitId,
      targetBattleUnitId: actorBattleUnitId,
      actionId,
      message: `${actor.displayName} activated Iron Dominion (DEF +${pct}% for 2 turns).`,
      payload: {
        statusId: CARD_IRON_DOMINION_STATUS_ID,
        magnitude: pct,
        remainingActions: 2,
        refreshed,
      },
    },
    emittedCollector
  );

  return next;
}

export interface DivineGraceHealCandidate {
  readonly battleUnitId: string;
  readonly preHealHpRatio: number;
}

/**
 * SSR-SUP-001 Radiant Covenant: after healing an ally whose pre-healing HP was < 50%
 * AND actual HP was restored (> 0), grant DEF +10% for 1 target turn.
 * Excludes wearer & defeated allies; deterministic tie-break by battleUnitId ascending;
 * triggers at most once per wearer action.
 */
export function applyCardDivineGraceAfterHeal(
  session: CombatSession,
  actorBattleUnitId: string,
  candidates: readonly DivineGraceHealCandidate[],
  actionId: string,
  recalculateUnit?: (unit: CombatUnit, atMs: number) => CombatUnit,
  emittedCollector?: CombatEventRecord[]
): CombatSession {
  const actor = getCombatUnitById(session, actorBattleUnitId);
  if (!actor || actor.lifeState === 'defeated' || actor.currentHp <= 0) return session;
  const pct = actor.signatureCardSnapshot?.lowHpHealAllyDefUpPercent ?? 0;
  if (pct <= 0 || !candidates || candidates.length === 0) return session;

  const sourceKey = `card_divine_grace:${actionId}`;
  const alreadyApplied = [...session.playerUnits, ...session.enemyUnits].some((u) =>
    u.statusEffects.some((st) => st && st.sourceEffectKey === sourceKey)
  );
  if (alreadyApplied) return session;

  // Deduplicate keeping lowest recorded pre-heal HP ratio per eligible living ally (excl. wearer).
  const bestByUnit = new Map<string, number>();
  for (const cand of candidates) {
    if (!cand || !cand.battleUnitId || cand.battleUnitId === actorBattleUnitId) continue;
    if (cand.preHealHpRatio >= HP_LOW_THRESHOLD) continue;
    const ally = getCombatUnitById(session, cand.battleUnitId);
    if (!ally || ally.side !== actor.side) continue;
    if (ally.lifeState === 'defeated' || ally.currentHp <= 0 || ally.maxHp <= 0) continue;
    const prev = bestByUnit.get(cand.battleUnitId);
    if (prev === undefined || cand.preHealHpRatio < prev) {
      bestByUnit.set(cand.battleUnitId, cand.preHealHpRatio);
    }
  }
  if (bestByUnit.size === 0) return session;

  const sorted = Array.from(bestByUnit.entries()).sort(([idA, ratioA], [idB, ratioB]) => {
    if (Math.abs(ratioA - ratioB) > EPS) return ratioA - ratioB;
    return idA.localeCompare(idB);
  });
  const targetId = sorted[0][0];
  const target = getCombatUnitById(session, targetId);
  if (!target) return session;

  let refreshed = false;
  const status: CombatStatusEffect = {
    instanceId: `card_dg_${target.battleUnitId}`,
    statusId: CARD_DIVINE_GRACE_STATUS_ID,
    sourceBattleUnitId: actorBattleUnitId,
    targetBattleUnitId: target.battleUnitId,
    sourceEffectKey: sourceKey,
    displayName: 'Divine Grace',
    description: `DEF +${pct}% until end of next turn.`,
    category: 'BUFF',
    effectKind: 'STAT_MODIFIER',
    modifierStat: 'DEF',
    modifierUnit: 'PERCENT_POINTS',
    magnitude: pct,
    durationMode: 'ACTIONS',
    remainingDurationSeconds: null,
    durationMs: null,
    remainingActions: 1,
    stacks: 1,
    maxStacks: 1,
    stackingRule: 'UNIQUE',
    refreshRule: 'REFRESH_DURATION',
    removable: true,
    appliedAtMs: session.simulationTimeMs,
    metadata: { sourceCardId: actor.signatureCardSnapshot?.cardId ?? 'card_ssr_gen_sup_001' },
  };

  let next = updateUnit(session, target.battleUnitId, (u) => {
    const res = upsertNonStackingCardStatus(u, status);
    refreshed = res.refreshed;
    return recalculateUnit
      ? recalculateUnit(res.unit, session.simulationTimeMs)
      : defaultRecalculateStat(res.unit);
  });

  next = appendCardStatusEvent(
    next,
    {
      type: refreshed ? 'STATUS_REFRESHED' : 'STATUS_APPLIED',
      actorBattleUnitId,
      targetBattleUnitId: target.battleUnitId,
      actionId,
      message: `${actor.displayName}’s Divine Grace boosted ${target.displayName}’s DEF +${pct}%.`,
      payload: {
        statusId: CARD_DIVINE_GRACE_STATUS_ID,
        magnitude: pct,
        remainingActions: 1,
        refreshed,
      },
    },
    emittedCollector
  );

  return next;
}

/**
 * SSR-SUP-002 Battle Symphony: after completing a valid Active Skill supporting allies,
 * grant ATK +10% for 1 target turn to the affected living ally (excl. wearer) with the
 * highest current ATK (deterministic tie-break by battleUnitId ascending; max once per action).
 */
export function applyCardCommanderAfterActiveSupport(
  session: CombatSession,
  actorBattleUnitId: string,
  affectedAllyUnitIds: readonly string[],
  actionId: string,
  recalculateUnit?: (unit: CombatUnit, atMs: number) => CombatUnit,
  emittedCollector?: CombatEventRecord[]
): CombatSession {
  const actor = getCombatUnitById(session, actorBattleUnitId);
  if (!actor || actor.lifeState === 'defeated' || actor.currentHp <= 0) return session;
  const pct = actor.signatureCardSnapshot?.battleSymphonyAllyAtkUpPercent ?? 0;
  if (pct <= 0 || !affectedAllyUnitIds || affectedAllyUnitIds.length === 0) return session;

  const sourceKey = `card_commander:${actionId}`;
  const alreadyApplied = [...session.playerUnits, ...session.enemyUnits].some((u) =>
    u.statusEffects.some((st) => st && st.sourceEffectKey === sourceKey)
  );
  if (alreadyApplied) return session;

  const uniqueEligible: CombatUnit[] = [];
  const seen = new Set<string>();
  for (const allyId of affectedAllyUnitIds) {
    if (!allyId || allyId === actorBattleUnitId || seen.has(allyId)) continue;
    seen.add(allyId);
    const ally = getCombatUnitById(session, allyId);
    if (!ally || ally.side !== actor.side) continue;
    if (ally.lifeState === 'defeated' || ally.currentHp <= 0 || ally.maxHp <= 0) continue;
    uniqueEligible.push(ally);
  }
  if (uniqueEligible.length === 0) return session;

  // Highest current effective ATK; deterministic tie-break by battleUnitId ascending.
  uniqueEligible.sort((a, b) => {
    const atkDiff = b.effectiveStats.attack - a.effectiveStats.attack;
    if (Math.abs(atkDiff) > EPS) return atkDiff;
    return a.battleUnitId.localeCompare(b.battleUnitId);
  });
  const target = uniqueEligible[0];

  let refreshed = false;
  const status: CombatStatusEffect = {
    instanceId: `card_cmd_${target.battleUnitId}`,
    statusId: CARD_COMMANDER_STATUS_ID,
    sourceBattleUnitId: actorBattleUnitId,
    targetBattleUnitId: target.battleUnitId,
    sourceEffectKey: sourceKey,
    displayName: 'Commander',
    description: `ATK +${pct}% until end of next turn.`,
    category: 'BUFF',
    effectKind: 'STAT_MODIFIER',
    modifierStat: 'ATK',
    modifierUnit: 'PERCENT_POINTS',
    magnitude: pct,
    durationMode: 'ACTIONS',
    remainingDurationSeconds: null,
    durationMs: null,
    remainingActions: 1,
    stacks: 1,
    maxStacks: 1,
    stackingRule: 'UNIQUE',
    refreshRule: 'REFRESH_DURATION',
    removable: true,
    appliedAtMs: session.simulationTimeMs,
    metadata: { sourceCardId: actor.signatureCardSnapshot?.cardId ?? 'card_ssr_gen_sup_002' },
  };

  let next = updateUnit(session, target.battleUnitId, (u) => {
    const res = upsertNonStackingCardStatus(u, status);
    refreshed = res.refreshed;
    return recalculateUnit
      ? recalculateUnit(res.unit, session.simulationTimeMs)
      : defaultRecalculateStat(res.unit);
  });

  next = appendCardStatusEvent(
    next,
    {
      type: refreshed ? 'STATUS_REFRESHED' : 'STATUS_APPLIED',
      actorBattleUnitId,
      targetBattleUnitId: target.battleUnitId,
      actionId,
      message: `${actor.displayName}’s Commander boosted ${target.displayName}’s ATK +${pct}%.`,
      payload: {
        statusId: CARD_COMMANDER_STATUS_ID,
        magnitude: pct,
        remainingActions: 1,
        refreshed,
      },
    },
    emittedCollector
  );

  return next;
}
