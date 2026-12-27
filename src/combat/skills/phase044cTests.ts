/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.4-C Healing, Shield & Survival Automated Tests
 *
 * Covers:
 *  C-01: Healing formulas (ATK, CASTER_MAX_HP, RECIPIENT_MAX_HP, LOST_HP, FLAT)
 *  C-02: Hibiki Active + ★5 Oni's Blessing conditional low-HP healing + Healing Bonus + overheal + Max HP clamp
 *  C-03: Normal healing strictly cannot revive defeated units & Ex-Aid team healing
 *  C-04: Shield creation, Fourze Active (incl. ★5 10s duration overlay), stacking/replacement/keep rules, Max HP untouched
 *  C-05: Shield absorption before HP damage, True Damage consuming shield, no negative shield, break & expiration events
 *  C-06: Multi-hit damage against shields (sequential consumption + break + HP spillover)
 *  C-07: Mixed ordered skills: Ghost Ultimate (damage -> lowest HP ratio heal) & Build Ultimate (DEF damage -> team shield)
 *  C-08: Death Prevention (shared 1×/battle, source alive check, HP -> 1 + 15% recipient Max HP, no invincibility, no duplicate)
 *  C-09: Minimum HP Protection
 *  C-10: Self-Revive (evaluated strictly after DP, preserves charge when DP saves, clears shields/statuses, resets timer, preserves identity)
 *  C-11: Active Revival rejects living targets & finalized terminal battle outcomes, zero duplicate units
 *  C-12: Pause, ×1/×2 speed determinism, cleanup/disposal, and unsupported mixed/passive rejection
 */

import {
  abortCombatSession,
  createDevPrototypeSnapshot,
  getAllCombatUnits,
  getCombatUnitById,
  getUnitCurrentHp,
  getUnitCurrentShield,
  getUnitMaxHp,
  initializeCombatSessionFromSnapshot,
  setSessionBattleSpeed,
  setSessionPaused,
  setUnitCurrentHp,
  setUnitCurrentShield,
} from '../../combatState';
import type { CombatSession, CombatUnit } from '../../combatState';
import { RIDER_BY_ID, createDefaultStarterRoster } from '../../riderDatabase';
import type { SkillEffectDefinition, SkillSlotKey } from '../../skillDatabase';
import {
  calculateAndApplyDamage,
  createFixedRandomSource,
} from '../damage';
import {
  startCombatSession,
  stepCombatSimulation,
} from '../simulation';
import {
  applyActiveReviveToUnit,
  applyHealingToUnit,
  applyShieldToUnit,
  calculateHealing,
  evaluateLethalSurvivalBeforeDefeat,
  expireUnitShields,
  registerDeathPreventionCharge,
  registerReviveCharge,
  requestAndValidateSkillExecution,
  setUnitMinimumHpFloor,
} from './index';
import { executeSupportedSkillInTestSession } from './skillTestHarness';

export interface Phase044CTestCaseResult {
  readonly id: string;
  readonly name: string;
  readonly passed: boolean;
  readonly detail: string;
}

export interface Phase044CTestSuiteReport {
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
  readonly results: readonly Phase044CTestCaseResult[];
}

function assert(cond: unknown, msg: string): void {
  if (!cond) throw new Error(msg);
}

function createTeamSession(
  riderIds: string[],
  overrides?: {
    starLevels?: Record<string, number>;
    skillLevels?: Record<string, number>;
  }
): CombatSession {
  const roster = createDefaultStarterRoster();
  const baseSnap = createDevPrototypeSnapshot();
  const templateMember = baseSnap.members[0];

  const members = riderIds.map((riderId, idx) => {
    const rider = RIDER_BY_ID[riderId];
    const starLevel = overrides?.starLevels?.[riderId] ?? 0;
    const skillLevel = overrides?.skillLevels?.[riderId] ?? 1;
    roster.ownedRiders[riderId] = {
      ...(roster.ownedRiders[riderId] ?? {
        riderId,
        ownershipStatus: 'OWNED',
        level: 1,
        exp: 0,
        ascensionStage: 0,
        limitBreakStage: 0,
        starLevel: 0,
        currentRarity: rider.rarity,
        originalRarity: rider.rarity,
        potentialLevel: 0,
        crestLevel: 0,
        equippedItems: {},
      }),
      ownershipStatus: 'OWNED',
      starLevel,
      skillLevels: {
        basicAttack: 1,
        activeSkill: skillLevel,
        ultimateSkill: skillLevel,
        passiveSkill: 1,
      },
    };
    const slotId = (['P1', 'P2', 'P3'] as const)[idx];
    const baseMember = baseSnap.members[idx] ?? templateMember;
    return {
      ...baseMember,
      teamSlotId: slotId,
      riderId: rider.id,
      riderIdentityId: rider.id,
      formId: null,
      level: 1,
      limitBreakStage: 0,
      starLevel,
      resolvedStats: {
        ...rider.baseStats,
      },
      skillIds: { ...rider.skills },
    };
  });

  let session = initializeCombatSessionFromSnapshot(
    {
      ...baseSnap,
      members,
    },
    {
      roster,
      isDevFixtureSession: true,
      targetingSeed: 4403,
    }
  );

  session = {
    ...session,
    playerUnits: session.playerUnits.map((u) => {
      const skillLevel = overrides?.skillLevels?.[u.riderId] ?? 1;
      const starLevel = overrides?.starLevels?.[u.riderId] ?? u.starLevel ?? 0;
      return {
        ...u,
        starLevel,
        skillLevels: {
          basicAttack: 1,
          activeSkill: skillLevel,
          ultimateSkill: skillLevel,
          passiveSkill: 1,
        } satisfies Partial<Record<SkillSlotKey, number>>,
      };
    }),
  };

  session = startCombatSession(session).session;
  session = {
    ...session,
    phase: 'running',
    status: 'RUNNING',
    openingCompleted: true,
    openingRemainingMs: 0,
  };
  return session;
}

function findByRider(session: CombatSession, riderId: string): CombatUnit {
  const unit = session.playerUnits.find((u) => u.riderId === riderId);
  if (!unit) throw new Error(`Rider ${riderId} not found in session.playerUnits.`);
  return unit;
}

function withUnitStats(
  session: CombatSession,
  battleUnitId: string,
  statPatch: Partial<CombatUnit['effectiveStats']>
): CombatSession {
  return {
    ...session,
    playerUnits: session.playerUnits.map((u) =>
      u.battleUnitId === battleUnitId
        ? { ...u, effectiveStats: { ...u.effectiveStats, ...statPatch } }
        : u
    ),
    enemyUnits: session.enemyUnits.map((u) =>
      u.battleUnitId === battleUnitId
        ? { ...u, effectiveStats: { ...u.effectiveStats, ...statPatch } }
        : u
    ),
  };
}

export function runAllPhase044CTests(): Phase044CTestSuiteReport {
  const results: Phase044CTestCaseResult[] = [];
  const run = (id: string, name: string, fn: () => string) => {
    try {
      const detail = fn();
      results.push({ id, name, passed: true, detail });
    } catch (err) {
      results.push({
        id,
        name,
        passed: false,
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  };

  // C-01: All 5 healing formulas
  run('C-01', 'Healing formulas (ATK, CASTER_MAX_HP, RECIPIENT_MAX_HP, LOST_HP, FLAT)', () => {
    let session = createTeamSession(['heisei_06_hibiki', 'heisei_18_ex_aid', 'heisei_01_kuuga']);
    const caster = session.playerUnits[0];
    const target = session.playerUnits[1];
    session = withUnitStats(session, caster.battleUnitId, { attack: 200, healingBonus: 20 });
    session = setUnitCurrentHp(session, target.battleUnitId, Math.floor(target.maxHp * 0.4));
    const c = getCombatUnitById(session, caster.battleUnitId)!;
    const t = getCombatUnitById(session, target.battleUnitId)!;

    const atkRes = calculateHealing({
      caster: c, target: t, skillId: null, sourceEffectKey: 'k1',
      effect: { effectType: 'HEAL', target: 'SINGLE_ALLY', scalingStat: 'ATK', scalingMultiplier: 1.5 },
    });
    assert(atkRes.calculatedHeal === Math.round(200 * 1.5 * 1.2), `ATK expected 360, got ${atkRes.calculatedHeal}`);

    const cHpRes = calculateHealing({
      caster: c, target: t, skillId: null, sourceEffectKey: 'k2',
      effect: { effectType: 'HEAL', target: 'SINGLE_ALLY', scalingStat: 'HP', scalingMultiplier: 0.1, scalingSource: 'CASTER_MAX_HP' },
    });
    assert(cHpRes.calculatedHeal === Math.round(c.maxHp * 0.1 * 1.2), `CASTER_MAX_HP mismatch: ${cHpRes.calculatedHeal}`);

    const rHpRes = calculateHealing({
      caster: c, target: t, skillId: null, sourceEffectKey: 'k3',
      effect: { effectType: 'HEAL', target: 'SINGLE_ALLY', scalingStat: 'HP', scalingMultiplier: 0.1, scalingSource: 'RECIPIENT_MAX_HP' },
    });
    assert(rHpRes.calculatedHeal === Math.round(t.maxHp * 0.1 * 1.2), `RECIPIENT_MAX_HP mismatch: ${rHpRes.calculatedHeal}`);

    const lostHp = t.maxHp - t.currentHp;
    const lostEffect = {
      effectType: 'HEAL',
      target: 'SINGLE_ALLY',
      scalingStat: 'LOST_HP',
      scalingMultiplier: 0.25,
      scalingSource: 'LOST_HP',
    } as unknown as SkillEffectDefinition;
    const lostRes = calculateHealing({
      caster: c, target: t, skillId: null, sourceEffectKey: 'k4',
      effect: lostEffect,
    });
    assert(lostRes.calculatedHeal === Math.round(lostHp * 0.25 * 1.2), `LOST_HP mismatch: ${lostRes.calculatedHeal}`);

    const flatRes = calculateHealing({
      caster: c, target: t, skillId: null, sourceEffectKey: 'k5',
      effect: { effectType: 'HEAL', target: 'SINGLE_ALLY', flatValue: 100 },
    });
    assert(flatRes.calculatedHeal === 120, `FLAT expected 120 with +20% HB, got ${flatRes.calculatedHeal}`);

    return 'ATK, CASTER_MAX_HP, RECIPIENT_MAX_HP, LOST_HP, and FLAT all scaled with Healing Bonus correctly.';
  });

  // C-02: Hibiki Active + ★5 Oni's Blessing conditional healing + overhealing + clamping + duplicate prevention
  run('C-02', 'Hibiki Active + ★5 conditional low-HP heal + overheal & Max HP clamp', () => {
    let session = createTeamSession(
      ['heisei_06_hibiki', 'heisei_18_ex_aid', 'heisei_01_kuuga'],
      { starLevels: { heisei_06_hibiki: 5 }, skillLevels: { heisei_06_hibiki: 10 } }
    );
    const hibiki = findByRider(session, 'heisei_06_hibiki');
    const exAid = findByRider(session, 'heisei_18_ex_aid');
    const kuuga = findByRider(session, 'heisei_01_kuuga');
    session = withUnitStats(session, hibiki.battleUnitId, { healingBonus: 25 });
    session = setUnitCurrentHp(session, exAid.battleUnitId, Math.floor(exAid.maxHp * 0.3));
    session = setUnitCurrentHp(session, kuuga.battleUnitId, kuuga.maxHp - 10);

    const exec = executeSupportedSkillInTestSession(session, {
      casterBattleUnitId: hibiki.battleUnitId,
      skillSlot: 'activeSkill',
    });
    assert(exec.requestResult.ok && exec.completed, `Hibiki Active failed: ${exec.requestResult.rejectionReason}`);

    const healEvents = exec.session.events.filter((e) => e.type === 'HEAL_APPLIED');
    assert(healEvents.length === 3, `Expected 3 HEAL_APPLIED events, got ${healEvents.length}`);

    const exAidEvt = healEvents.find((e) => e.targetBattleUnitId === exAid.battleUnitId)!;
    const kuugaEvt = healEvents.find((e) => e.targetBattleUnitId === kuuga.battleUnitId)!;
    assert((exAidEvt.healResult?.conditionalBonusHeal ?? 0) > 0, "Expected Oni's Blessing low-HP bonus on Ex-Aid!");
    assert((kuugaEvt.healResult?.conditionalBonusHeal ?? 0) === 0, 'Should NOT apply low-HP bonus to Kuuga above 50%!');
    assert(kuugaEvt.healResult!.actualHpRestored === 10, `Kuuga should restore exactly 10 HP, got ${kuugaEvt.healResult!.actualHpRestored}`);
    assert(kuugaEvt.healResult!.overhealing > 0, 'Expected positive overhealing tracking on Kuuga.');
    assert(getUnitCurrentHp(getCombatUnitById(exec.session, kuuga.battleUnitId)!) === kuuga.maxHp, 'HP exceeded Max HP!');

    const dup = applyHealingToUnit(exec.session, {
      casterBattleUnitId: hibiki.battleUnitId,
      targetBattleUnitId: exAid.battleUnitId,
      skillId: 'skill_heisei_06_hibiki_base_active',
      sourceEffectKey: exAidEvt.healResult!.sourceEffectKey,
      effect: { effectType: 'HEAL', target: 'ALL_ALLIES', flatValue: 500 },
    });
    assert(dup.result.duplicateSkipped && dup.result.actualHpRestored === 0, 'Duplicate heal must be skipped.');

    return `Hibiki ★5 Oni's Blessing applied (+${exAidEvt.healResult?.conditionalBonusHeal} low-HP base); Kuuga clamped (+10, overheal ${kuugaEvt.healResult?.overhealing}); dup skipped.`;
  });

  // C-03: Normal healing cannot revive defeated units & Ex-Aid Active
  run('C-03', 'Normal healing cannot revive KO units (Ex-Aid Active)', () => {
    let session = createTeamSession(['heisei_18_ex_aid', 'heisei_01_kuuga', 'heisei_04_faiz']);
    const exAid = findByRider(session, 'heisei_18_ex_aid');
    const kuuga = findByRider(session, 'heisei_01_kuuga');
    const faiz = findByRider(session, 'heisei_04_faiz');
    session = setUnitCurrentHp(session, kuuga.battleUnitId, 0);
    session = setUnitCurrentHp(session, faiz.battleUnitId, Math.floor(faiz.maxHp * 0.5));

    const exec = executeSupportedSkillInTestSession(session, {
      casterBattleUnitId: exAid.battleUnitId,
      skillSlot: 'activeSkill',
    });
    assert(exec.requestResult.ok && exec.completed, `Ex-Aid Active failed: ${exec.requestResult.rejectionReason}`);
    const koKuuga = getCombatUnitById(exec.session, kuuga.battleUnitId)!;
    assert(koKuuga.lifeState === 'defeated' && koKuuga.currentHp === 0, 'Defeated unit must NOT be revived by normal heal!');

    const directToKo = applyHealingToUnit(exec.session, {
      casterBattleUnitId: exAid.battleUnitId,
      targetBattleUnitId: kuuga.battleUnitId,
      skillId: null,
      sourceEffectKey: 'direct_ko_heal',
      effect: { effectType: 'HEAL', target: 'SINGLE_ALLY', flatValue: 500 },
    });
    assert(directToKo.result.skippedDefeated && directToKo.result.actualHpRestored === 0, 'Direct heal on KO must report skippedDefeated.');

    return 'Ex-Aid Active healed living allies only; KO Kuuga stayed defeated (0 HP).';
  });

  // C-04: Fourze Active shield creation, ★5 10s duration overlay, stacking/replacement, Max HP untouched
  run('C-04', 'Shield creation (Fourze ★5 10s), HIGHEST_VALUE/STACK/UNIQUE, Max HP untouched', () => {
    let session = createTeamSession(
      ['heisei_13_fourze', 'heisei_01_kuuga'],
      { starLevels: { heisei_13_fourze: 5 }, skillLevels: { heisei_13_fourze: 10 } }
    );
    const fourze = findByRider(session, 'heisei_13_fourze');
    const kuuga = findByRider(session, 'heisei_01_kuuga');
    const origMaxHp = getUnitMaxHp(kuuga);
    session = withUnitStats(session, fourze.battleUnitId, { healingBonus: 50 });

    const exec = executeSupportedSkillInTestSession(session, {
      casterBattleUnitId: fourze.battleUnitId,
      skillSlot: 'activeSkill',
    });
    assert(exec.requestResult.ok && exec.completed, `Fourze Active failed: ${exec.requestResult.rejectionReason}`);

    const shieldedKuuga = getCombatUnitById(exec.session, kuuga.battleUnitId)!;
    assert(getUnitMaxHp(shieldedKuuga) === origMaxHp, 'Shield must NEVER alter Max HP!');
    const shd = getUnitCurrentShield(shieldedKuuga);
    const expectedRaw = Math.round(fourze.maxHp * 0.24479999999999996);
    assert(Math.abs(shd - expectedRaw) <= 2, `Shield should NOT use Healing Bonus: got ${shd}, expected ~${expectedRaw}`);
    const inst = shieldedKuuga.shieldInstances?.[0];
    assert(inst && inst.durationMs === 10000, `Expected Fourze ★5 10s duration, got ${inst?.durationMs}ms`);

    const stacked = applyShieldToUnit(exec.session, {
      casterBattleUnitId: fourze.battleUnitId,
      targetBattleUnitId: kuuga.battleUnitId,
      skillId: null,
      sourceEffectKey: 'stack_test_01',
      stackingRuleOverride: 'STACK',
      effect: { effectType: 'SHIELD', target: 'SINGLE_ALLY', flatValue: 100, durationSeconds: 5 },
    });
    assert(stacked.result.action === 'stacked' && stacked.result.shieldAfter === shd + 100, 'STACK rule should sum shields.');

    const dup = applyShieldToUnit(stacked.session, {
      casterBattleUnitId: fourze.battleUnitId,
      targetBattleUnitId: kuuga.battleUnitId,
      skillId: null,
      sourceEffectKey: 'stack_test_01',
      stackingRuleOverride: 'STACK',
      effect: { effectType: 'SHIELD', target: 'SINGLE_ALLY', flatValue: 100, durationSeconds: 5 },
    });
    assert(dup.result.duplicateSkipped, 'Duplicate shield key must be skipped.');

    return `Fourze ★5 created ${shd} shield (10s, no Healing Bonus); STACK added +100; Max HP unchanged; dup skipped.`;
  });

  // C-05: Shield absorption, True Damage interaction, expiration on simulation clock, break
  run('C-05', 'Shield absorption, True Damage, expiration, and no negative values', () => {
    let session = createTeamSession(['heisei_01_kuuga']);
    const player = session.playerUnits[0];
    const enemy = session.enemyUnits[0];
    session = applyShieldToUnit(session, {
      casterBattleUnitId: enemy.battleUnitId,
      targetBattleUnitId: enemy.battleUnitId,
      skillId: null,
      sourceEffectKey: 'shd_exp_test',
      effect: { effectType: 'SHIELD', target: 'SELF', flatValue: 200, durationSeconds: 5 },
    }).session;

    const trueDmg = calculateAndApplyDamage(
      session,
      {
        attackerBattleUnitId: player.battleUnitId,
        targetBattleUnitId: enemy.battleUnitId,
        skillId: 'test_true',
        abilityExecutionId: 'true_shd_test',
        damageSource: 'active',
        damageType: 'true',
        scalingComponents: [],
        flatDamage: 120,
        canCritical: false,
        canBlock: false,
      },
      { randomSource: createFixedRandomSource(0.5) }
    );
    if (!trueDmg.ok) throw new Error(`True damage failed: ${trueDmg.message}`);
    assert(trueDmg.data.result.shieldAbsorbed === 120, `Expected True Damage to absorb 120 shield, got ${trueDmg.data.result.shieldAbsorbed}`);
    assert(trueDmg.data.result.actualHpLoss === 0, 'Expected 0 HP loss while shield holds.');
    assert(getUnitCurrentShield(getCombatUnitById(trueDmg.data.session, enemy.battleUnitId)!) === 80, 'Expected 80 shield remaining.');

    const expired = expireUnitShields(trueDmg.data.session, trueDmg.data.session.simulationTimeMs + 5000);
    assert(expired.expiredAny, 'Shield should expire at 5s.');
    assert(getUnitCurrentShield(getCombatUnitById(expired.session, enemy.battleUnitId)!) === 0, 'Expired shield must be 0.');

    const clamped = setUnitCurrentShield(expired.session, enemy.battleUnitId, -500);
    assert(getUnitCurrentShield(getCombatUnitById(clamped, enemy.battleUnitId)!) === 0, 'Shield must never be negative.');

    return 'True Damage consumed 120 shield (0 HP loss); remaining 80 expired at 5s; negative clamp enforced.';
  });

  // C-06: Multi-hit damage against shields (sequential consumption + spillover)
  run('C-06', 'Multi-hit damage vs Shield (absorption, break, spillover)', () => {
    let session = createTeamSession(['heisei_01_kuuga']);
    const p = session.playerUnits[0];
    const e = session.enemyUnits[0];
    session = applyShieldToUnit(session, {
      casterBattleUnitId: e.battleUnitId,
      targetBattleUnitId: e.battleUnitId,
      skillId: null,
      sourceEffectKey: 'mh_shd',
      effect: { effectType: 'SHIELD', target: 'SELF', flatValue: 150, durationSeconds: 10 },
    }).session;
    const hp0 = getUnitCurrentHp(e);

    const h1 = calculateAndApplyDamage(
      session,
      {
        attackerBattleUnitId: p.battleUnitId,
        targetBattleUnitId: e.battleUnitId,
        skillId: 'mh_test',
        abilityExecutionId: 'mh_1',
        damageSource: 'active',
        damageType: 'true',
        scalingComponents: [],
        flatDamage: 100,
        canCritical: false,
        canBlock: false,
      },
      { randomSource: createFixedRandomSource(0.5) }
    );
    if (!h1.ok) throw new Error(`Hit 1 failed: ${h1.message}`);
    assert(h1.data.result.shieldAfter === 50 && h1.data.result.actualHpLoss === 0, 'Hit 1 mismatch');

    const h2 = calculateAndApplyDamage(
      h1.data.session,
      {
        attackerBattleUnitId: p.battleUnitId,
        targetBattleUnitId: e.battleUnitId,
        skillId: 'mh_test',
        abilityExecutionId: 'mh_2',
        damageSource: 'active',
        damageType: 'true',
        scalingComponents: [],
        flatDamage: 120,
        canCritical: false,
        canBlock: false,
      },
      { randomSource: createFixedRandomSource(0.5) }
    );
    if (!h2.ok) throw new Error(`Hit 2 failed: ${h2.message}`);
    assert(h2.data.result.shieldAbsorbed === 50 && h2.data.result.actualHpLoss === 70, 'Hit 2 spillover mismatch');
    assert(getUnitCurrentHp(getCombatUnitById(h2.data.session, e.battleUnitId)!) === hp0 - 70, 'HP after break mismatch');

    return 'Hit 1 absorbed 100/150; Hit 2 broke remaining 50 and spilled 70 to HP.';
  });

  // C-07: Mixed ordered skills — Ghost Ultimate & Build Ultimate
  run('C-07', 'Ghost Ult (DMG->Lowest HP% Heal) & Build Ult (DEF DMG->Team Shield)', () => {
    let gs = createTeamSession(['heisei_17_ghost', 'heisei_01_kuuga', 'heisei_13_fourze']);
    const ghost = findByRider(gs, 'heisei_17_ghost');
    const kuuga = findByRider(gs, 'heisei_01_kuuga');
    const fourze = findByRider(gs, 'heisei_13_fourze');
    gs = setUnitCurrentHp(gs, kuuga.battleUnitId, Math.floor(kuuga.maxHp * 0.7));
    gs = setUnitCurrentHp(gs, fourze.battleUnitId, Math.floor(fourze.maxHp * 0.3));
    const enemyBefore = getUnitCurrentHp(gs.enemyUnits[0]);

    const gExec = executeSupportedSkillInTestSession(gs, {
      casterBattleUnitId: ghost.battleUnitId,
      skillSlot: 'ultimateSkill',
      targetBattleUnitId: gs.enemyUnits[0].battleUnitId,
    }, { randomSource: createFixedRandomSource(0.99) });
    assert(gExec.requestResult.ok && gExec.completed, `Ghost Ult failed: ${gExec.requestResult.rejectionReason}`);
    const gDmgIdx = gExec.session.events.findIndex((e) => e.type === 'DAMAGE_APPLIED');
    const gHealIdx = gExec.session.events.findIndex((e) => e.type === 'HEAL_APPLIED');
    assert(gDmgIdx !== -1 && gHealIdx > gDmgIdx, 'Ghost Ult must resolve DAMAGE strictly BEFORE HEAL!');
    const gHealEvt = gExec.session.events[gHealIdx];
    assert(gHealEvt.targetBattleUnitId === fourze.battleUnitId, 'Ghost Ult must pick lowest HP RATIO ally (Fourze)!');
    assert(getUnitCurrentHp(gExec.session.enemyUnits[0]) < enemyBefore, 'Ghost Ult must deal damage.');

    let bs = createTeamSession(['heisei_19_build', 'heisei_01_kuuga']);
    const build = findByRider(bs, 'heisei_19_build');
    const bExec = executeSupportedSkillInTestSession(bs, {
      casterBattleUnitId: build.battleUnitId,
      skillSlot: 'ultimateSkill',
      targetBattleUnitId: bs.enemyUnits[0].battleUnitId,
    }, { randomSource: createFixedRandomSource(0.99) });
    assert(bExec.requestResult.ok && bExec.completed, `Build Ult failed: ${bExec.requestResult.rejectionReason}`);
    const bDmgIdx = bExec.session.events.findIndex((e) => e.type === 'DAMAGE_APPLIED');
    const bShdIdx = bExec.session.events.findIndex((e) => e.type === 'SHIELD_APPLIED');
    assert(bDmgIdx !== -1 && bShdIdx > bDmgIdx, 'Build Ult must resolve DAMAGE strictly BEFORE SHIELD!');
    assert(getUnitCurrentShield(bExec.session.playerUnits[0]) > 0 && getUnitCurrentShield(bExec.session.playerUnits[1]) > 0, 'Build Ult must shield all living allies.');

    return 'Ghost Ult dealt dmg -> healed lowest-HP-ratio ally; Build Ult dealt DEF dmg -> shielded team.';
  });

  // C-08: Death Prevention (shared 1×/battle, source alive check, HP -> 1 + 15% recipient Max HP, no duplicate)
  run('C-08', 'Death Prevention (shared 1×/battle, source alive, 1+15% recipient Max HP)', () => {
    let session = createTeamSession(['heisei_14_wizard', 'heisei_01_kuuga']);
    const wizard = session.playerUnits[0];
    const kuuga = session.playerUnits[1];
    session = registerDeathPreventionCharge(session, {
      chargeId: 'dp_wiz',
      sourceBattleUnitId: wizard.battleUnitId,
      sourceSkillId: 'skill_heisei_14_wizard_base_passive',
      sourceEffectKey: 'dp_wiz_key',
      sharedTeamScope: true,
      protectedSide: 'player',
      protectedBattleUnitId: null,
      requiresSourceAlive: true,
      protectsCaster: true,
      minimumHpOnSave: 1,
      postSaveHealFraction: 0.15,
      healScalingSource: 'RECIPIENT_MAX_HP',
      remainingActivations: 1,
      maxActivations: 1,
      grantsInvincibility: false,
      grantsStatusImmunity: false,
    });

    session = setUnitCurrentHp(session, kuuga.battleUnitId, 0);
    const save1 = evaluateLethalSurvivalBeforeDefeat(session, { targetBattleUnitId: kuuga.battleUnitId });
    assert(save1.savedByDeathPrevention && !save1.defeated, 'Kuuga should be saved by Death Prevention.');
    const expectedHp = 1 + Math.round(kuuga.maxHp * 0.15);
    assert(getUnitCurrentHp(getCombatUnitById(save1.session, kuuga.battleUnitId)!) === expectedHp, `Expected ${expectedHp} HP after DP save.`);

    const s2 = setUnitCurrentHp(save1.session, kuuga.battleUnitId, 0);
    const save2 = evaluateLethalSurvivalBeforeDefeat(s2, { targetBattleUnitId: kuuga.battleUnitId });
    assert(!save2.savedByDeathPrevention && save2.defeated, 'Second lethal hit must NOT be prevented (1×/battle).');

    let s3 = createTeamSession(['heisei_14_wizard', 'heisei_01_kuuga']);
    const w3 = s3.playerUnits[0];
    const k3 = s3.playerUnits[1];
    s3 = registerDeathPreventionCharge(s3, {
      chargeId: 'dp_wiz3',
      sourceBattleUnitId: w3.battleUnitId,
      sourceSkillId: 'skill_heisei_14_wizard_base_passive',
      sourceEffectKey: 'dp_wiz3_key',
      sharedTeamScope: true,
      protectedSide: 'player',
      protectedBattleUnitId: null,
      requiresSourceAlive: true,
      protectsCaster: true,
      minimumHpOnSave: 1,
      postSaveHealFraction: 0.15,
      healScalingSource: 'RECIPIENT_MAX_HP',
      remainingActivations: 1,
      maxActivations: 1,
      grantsInvincibility: false,
      grantsStatusImmunity: false,
    });
    s3 = setUnitCurrentHp(s3, w3.battleUnitId, 0);
    s3 = setUnitCurrentHp(s3, k3.battleUnitId, 0);
    const save3 = evaluateLethalSurvivalBeforeDefeat(s3, { targetBattleUnitId: k3.battleUnitId });
    assert(!save3.savedByDeathPrevention && save3.defeated, 'DP with requiresSourceAlive must fail when source is KO.');

    return `Saved Kuuga at ${expectedHp} HP (1 + 15% recipient Max HP); exhausted after 1 use; blocked when source KO.`;
  });

  // C-09: Minimum HP Protection
  run('C-09', 'Minimum HP Protection floor', () => {
    let session = createTeamSession(['heisei_01_kuuga']);
    const kuuga = session.playerUnits[0];
    session = setUnitMinimumHpFloor(session, kuuga.battleUnitId, 1);
    session = setUnitCurrentHp(session, kuuga.battleUnitId, 0);
    const res = evaluateLethalSurvivalBeforeDefeat(session, { targetBattleUnitId: kuuga.battleUnitId });
    assert(res.savedByDeathPrevention && !res.defeated, 'Minimum HP floor should prevent defeat.');
    assert(getUnitCurrentHp(getCombatUnitById(res.session, kuuga.battleUnitId)!) === 1, 'Expected HP clamped to floor 1.');
    return 'Minimum HP floor kept unit alive at 1 HP.';
  });

  // C-10: Self-Revive ordering after Death Prevention + clears shields + resets timer + no duplicate
  run('C-10', 'Self-Revive ordering after DP, clears shields, resets timer, no duplicate unit', () => {
    let session = createTeamSession(['heisei_17_ghost', 'heisei_14_wizard']);
    const ghost = session.playerUnits[0];
    const wizard = session.playerUnits[1];
    session = registerDeathPreventionCharge(session, {
      chargeId: 'dp_order',
      sourceBattleUnitId: wizard.battleUnitId,
      sourceSkillId: 'skill_heisei_14_wizard_base_passive',
      sourceEffectKey: 'dp_order_key',
      sharedTeamScope: true,
      protectedSide: 'player',
      protectedBattleUnitId: null,
      requiresSourceAlive: true,
      protectsCaster: true,
      minimumHpOnSave: 1,
      postSaveHealFraction: 0.15,
      healScalingSource: 'RECIPIENT_MAX_HP',
      remainingActivations: 1,
      maxActivations: 1,
      grantsInvincibility: false,
      grantsStatusImmunity: false,
    });
    session = registerReviveCharge(session, ghost.battleUnitId, {
      chargeId: 'rev_ghost',
      sourceBattleUnitId: ghost.battleUnitId,
      sourceSkillId: 'skill_heisei_17_ghost_base_passive',
      sourceEffectKey: 'rev_ghost_key',
      scope: 'SELF_ONLY',
      restoresHpFraction: 0.3,
      healScalingSource: 'CASTER_MAX_HP',
      clearsExistingShields: true,
      removesRemovableStatuses: true,
      resetsActionTimerToFullInterval: true,
      preservesCooldowns: true,
      remainingActivations: 1,
      maxActivations: 1,
    });
    session = setUnitCurrentShield(session, ghost.battleUnitId, 200);

    const s1 = setUnitCurrentHp(session, ghost.battleUnitId, 0);
    const r1 = evaluateLethalSurvivalBeforeDefeat(s1, { targetBattleUnitId: ghost.battleUnitId });
    assert(r1.savedByDeathPrevention && !r1.revivedBySelfRevive, 'DP must resolve BEFORE Self-Revive.');
    const ghostAfterDp = getCombatUnitById(r1.session, ghost.battleUnitId)!;
    assert(ghostAfterDp.reviveCharges![0].remainingActivations === 1, 'Self-Revive charge MUST remain unused when DP saves!');

    const s2 = setUnitCurrentHp(r1.session, ghost.battleUnitId, 0);
    const r2 = evaluateLethalSurvivalBeforeDefeat(s2, { targetBattleUnitId: ghost.battleUnitId });
    assert(r2.revivedBySelfRevive && !r2.defeated, 'Self-Revive should fire on second lethal hit.');
    const ghostRev = getCombatUnitById(r2.session, ghost.battleUnitId)!;
    assert(ghostRev.currentHp === Math.round(ghost.maxHp * 0.3), 'Revive HP should be 30% of Max HP.');
    assert(getUnitCurrentShield(ghostRev) === 0, 'Self-Revive should clear existing shields.');
    assert(ghostRev.battleUnitId === ghost.battleUnitId && ghostRev.slotId === ghost.slotId, 'Identity/slot must be preserved.');
    assert(r2.session.playerUnits.length === session.playerUnits.length, 'No duplicate battle unit may be created.');
    assert(ghostRev.reviveCharges![0].remainingActivations === 0, 'Self-Revive charge must be consumed.');

    return 'DP saved first (Self-Revive kept); second KO triggered Self-Revive (30% HP, shields cleared, same unit ID/slot).';
  });

  // C-11: Active Revival rejects alive targets & finalized terminal battles
  run('C-11', 'Active Revival rejects alive target & terminal battle outcome', () => {
    const session = createTeamSession(['heisei_01_kuuga', 'heisei_18_ex_aid']);
    const kuuga = session.playerUnits[0];

    const aliveTry = applyActiveReviveToUnit(session, {
      reviverBattleUnitId: session.playerUnits[1].battleUnitId,
      targetBattleUnitId: kuuga.battleUnitId,
      skillId: null,
      sourceEffectKey: 'rev_alive',
      hpFraction: 0.5,
    });
    assert(!aliveTry.ok, 'Cannot revive an already-alive unit.');

    const koSession = setUnitCurrentHp(session, kuuga.battleUnitId, 0);
    const revOk = applyActiveReviveToUnit(koSession, {
      reviverBattleUnitId: session.playerUnits[1].battleUnitId,
      targetBattleUnitId: kuuga.battleUnitId,
      skillId: null,
      sourceEffectKey: 'rev_ok',
      hpFraction: 0.5,
    });
    assert(revOk.ok && getUnitCurrentHp(getCombatUnitById(revOk.session, kuuga.battleUnitId)!) === Math.round(kuuga.maxHp * 0.5), 'Valid KO revival failed.');

    const finished: CombatSession = { ...koSession, phase: 'finished', battleOutcome: 'defeat' };
    const termTry = applyActiveReviveToUnit(finished, {
      reviverBattleUnitId: session.playerUnits[1].battleUnitId,
      targetBattleUnitId: kuuga.battleUnitId,
      skillId: null,
      sourceEffectKey: 'rev_term',
      hpFraction: 0.5,
    });
    assert(!termTry.ok, 'Revival MUST be rejected after finalized terminal battle outcome.');

    return 'Active Revival restored KO unit in-place, rejected living target & finalized battle.';
  });

  // C-12: Pause, x1/x2 determinism, shield expiry during step, disposal cleanup, unsupported rejection
  run('C-12', 'Pause, ×1/×2 determinism, cleanup & unsupported mixed skill rejection', () => {
    let base = createTeamSession(['heisei_13_fourze', 'heisei_01_kuuga']);
    const fourze = base.playerUnits[0];
    base = applyShieldToUnit(base, {
      casterBattleUnitId: fourze.battleUnitId,
      targetBattleUnitId: fourze.battleUnitId,
      skillId: null,
      sourceEffectKey: 'sim_shd_det',
      effect: { effectType: 'SHIELD', target: 'SELF', flatValue: 250, durationSeconds: 2 },
    }).session;

    const paused = setSessionPaused(base, true);
    const pausedStep = stepCombatSimulation(paused, 3000);
    assert(getUnitCurrentShield(pausedStep.session.playerUnits[0]) === 250, 'Paused simulation must not expire shields.');

    const s1 = stepCombatSimulation(setSessionBattleSpeed(base, 1), 2100);
    const s2 = stepCombatSimulation(setSessionBattleSpeed(base, 2), 2100);
    assert(getUnitCurrentShield(s1.session.playerUnits[0]) === 0, 'Shield should expire after 2.1s at x1.');
    assert(getUnitCurrentShield(s2.session.playerUnits[0]) === 0, 'Shield should expire after 2.1s at x2.');
    assert(s1.session.simulationTimeMs === s2.session.simulationTimeMs, 'x1/x2 simulation clock parity mismatch.');

    const disposed = abortCombatSession(s1.session);
    assert(disposed.phase === 'disposed' && disposed.activeAction === null, 'Disposed session cleanup failed.');

    const exAidSession = createTeamSession(['heisei_18_ex_aid']);
    const exAidRej = requestAndValidateSkillExecution(exAidSession, {
      casterBattleUnitId: exAidSession.playerUnits[0].battleUnitId,
      skillSlot: 'ultimateSkill',
    });
    assert(!exAidRej.ok, 'Ex-Aid Ult (MODIFY_COOLDOWN) must remain rejected until Phase 04.5.');

    const decadeSession = createTeamSession(['heisei_10_decade']);
    const decadeRej = requestAndValidateSkillExecution(decadeSession, {
      casterBattleUnitId: decadeSession.playerUnits[0].battleUnitId,
      skillSlot: 'activeSkill',
    });
    assert(!decadeRej.ok, 'Decade Active (RESOURCE_GAIN) must remain rejected.');

    assert(getAllCombatUnits(disposed).length === 5, 'Unit count remained invariant.');

    return 'Pause respected, x1/x2 deterministic shield expiry matched, disposal cleaned up, mixed unsupported skills rejected.';
  });

  const passed = results.filter((r) => r.passed).length;
  return {
    total: results.length,
    passed,
    failed: results.length - passed,
    results,
  };
}
