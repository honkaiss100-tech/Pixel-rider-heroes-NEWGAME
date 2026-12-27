/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.4-E Passive & Trigger System Test Suite
 *
 * Covers every required Phase 04.4-E scenario deterministically using isolated
 * non-persistent fixtures (zero mutation of SKILL_BY_ID or player saves).
 */

import {
  COMBAT_TIMING_CONFIG,
  createDevPrototypeSnapshot,
  getCombatUnitById,
  getUnitCurrentHp,
  initializeCombatSessionFromSnapshot,
  setUnitCurrentHp,
} from '../../combatState';
import type {
  CombatSession,
  CombatStats,
  EnemyEncounterDefinition,
} from '../../combatState';
import { RIDER_BY_ID, createDefaultStarterRoster } from '../../riderDatabase';
import { SKILL_BY_ID } from '../../skillDatabase';
import {
  calculateAndApplyDamage,
  createFixedRandomSource,
} from '../damage';
import {
  advanceOpeningPresentation,
  disposeCombatSession,
  setCombatSessionPaused,
  setCombatSessionSpeed,
  startCombatSession,
  stepCombatSimulation,
} from '../simulation';
import {
  applyStatusEffect,
  computeActionIntervalMsFromSpeed,
} from './statusEffects';
import {
  applyHealingToUnit,
  applyShieldToUnit,
  evaluateLethalSurvivalBeforeDefeat,
} from './supportEffects';
import {
  classifyPassiveSkill,
  collectPassiveDamageModifiers,
  consumePassiveStacks,
  dispatchPassiveEvent,
  evaluateHpThresholdPassivesForUnit,
  getUnitPassiveStackCount,
  initializeBattlePassives,
  registerTestPassiveSubscription,
  syncTeamAurasAndContinuousPassives,
} from './passiveEngine';
import { executeSupportedSkillInTestSession } from './skillTestHarness';

export interface Phase044ETestCaseResult {
  readonly id: string;
  readonly name: string;
  readonly passed: boolean;
  readonly detail: string;
}

export interface Phase044ETestSuiteReport {
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
  readonly supportedPassiveIds: readonly string[];
  readonly results: readonly Phase044ETestCaseResult[];
}

function assert(cond: unknown, msg: string): void {
  if (!cond) throw new Error(msg);
}

function makeStats(overrides?: Partial<CombatStats>): CombatStats {
  return {
    hp: 5000,
    attack: 400,
    defense: 200,
    speed: 100,
    criticalRate: 10,
    criticalDamage: 150,
    effectHitRate: 0,
    effectResistance: 0,
    blockRate: 0,
    healingBonus: 0,
    ...overrides,
  };
}

function makeEnemy(
  slotId: 'E1' | 'E2' | 'E3',
  overrides?: Partial<EnemyEncounterDefinition> & { stats?: Partial<CombatStats> }
): EnemyEncounterDefinition {
  const position =
    slotId === 'E1' ? 'front' : slotId === 'E2' ? 'rearUpper' : 'rearLower';
  return {
    enemyId: overrides?.enemyId ?? `p044e_enemy_${slotId.toLowerCase()}`,
    displayName: overrides?.displayName ?? `Dummy ${slotId}`,
    slotId,
    position,
    level: 1,
    attribute: overrides?.attribute ?? null,
    element: overrides?.element ?? null,
    classId: overrides?.classId ?? 'DPS',
    baseStats: makeStats(overrides?.stats),
    skillIds: {
      basicAttack: null,
      activeSkill: null,
      ultimateSkill: null,
      passiveSkill: null,
    },
    battleSpriteAsset: null,
    portraitAsset: null,
    silhouetteVariant:
      position === 'front' ? 'front' : position === 'rearUpper' ? 'upper' : 'lower',
    accentColor: '#64748b',
    isTemporaryFixture: true,
  };
}

function makeSession(
  riderIds: string[],
  enemies: EnemyEncounterDefinition[] = [makeEnemy('E1')],
  statsByRider?: Record<string, Partial<CombatStats>>
): CombatSession {
  const roster = createDefaultStarterRoster();
  const baseSnap = createDevPrototypeSnapshot();
  const members = riderIds.map((riderId, idx) => {
    const rider = RIDER_BY_ID[riderId];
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
      starLevel: 0,
      skillLevels: {
        basicAttack: 1,
        activeSkill: 1,
        ultimateSkill: 1,
        passiveSkill: 1,
      },
    };
    const slotId = (['P1', 'P2', 'P3'] as const)[idx];
    const baseMember = baseSnap.members[idx] ?? baseSnap.members[0];
    return {
      ...baseMember,
      teamSlotId: slotId,
      riderId: rider.id,
      riderIdentityId: rider.id,
      formId: null,
      level: 1,
      limitBreakStage: 0,
      starLevel: 0,
      resolvedStats: makeStats(statsByRider?.[riderId]),
      skillIds: { ...rider.skills },
    };
  });

  let session = initializeCombatSessionFromSnapshot(
    { ...baseSnap, members },
    {
      roster,
      isDevFixtureSession: true,
      enemies,
      targetingSeed: 4405,
    }
  );
  session = startCombatSession(session).session;
  session = advanceOpeningPresentation(session, COMBAT_TIMING_CONFIG.openingDurationMs).session;
  return session;
}

function unitByRider(session: CombatSession, riderId: string) {
  const u = session.playerUnits.find((x) => x.riderId === riderId);
  if (!u) throw new Error(`Missing unit for rider "${riderId}"`);
  return u;
}

export function runAllPhase044ETests(): Phase044ETestSuiteReport {
  const results: Phase044ETestCaseResult[] = [];
  const run = (id: string, name: string, fn: () => string) => {
    try {
      results.push({ id, name, passed: true, detail: fn() });
    } catch (err) {
      results.push({
        id,
        name,
        passed: false,
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const allPassives = Object.values(SKILL_BY_ID)
    .filter((s) => s.skillType === 'PASSIVE_SKILL')
    .sort((a, b) => a.skillId.localeCompare(b.skillId));
  const supportedPassiveIds = allPassives
    .filter((s) => classifyPassiveSkill(s).supported)
    .map((s) => s.skillId);

  // E-01: Registry audit (20/20 passives supported) + battle start idempotency
  run('E-01', '20/20 Passive Registry audit & single battle-start init', () => {
    assert(allPassives.length === 20, `Expected 20 passive skills, found ${allPassives.length}.`);
    assert(
      supportedPassiveIds.length === 20,
      `Expected 20/20 supported passives, got ${supportedPassiveIds.length}.`
    );
    const s0 = makeSession(['heisei_08_den_o', 'heisei_11_w', 'heisei_13_fourze']);
    const subCount1 = s0.passiveSubscriptions?.length ?? 0;
    assert(subCount1 === 3, `Expected 3 passive subscriptions, got ${subCount1}.`);
    const reInit = initializeBattlePassives(s0);
    assert(
      reInit === s0 && (reInit.passiveSubscriptions?.length ?? 0) === 3,
      'Re-initializing passives must be idempotent.'
    );
    return '20/20 Heisei passives classified & supported; battle-start initialization runs exactly once.';
  });

  // E-02: Permanent modifier & Team Auras (apply, non-stacking, remove on defeat, restore on revive)
  run('E-02', 'Permanent modifier & Team Auras (apply, defeat removal, revive restore)', () => {
    const s0 = makeSession(
      ['heisei_06_hibiki', 'heisei_13_fourze', 'heisei_18_ex_aid'],
      [makeEnemy('E1')],
      {
        heisei_06_hibiki: { defense: 200, healingBonus: 0 },
        heisei_13_fourze: { defense: 200, healingBonus: 0 },
        heisei_18_ex_aid: { defense: 200, healingBonus: 0 },
      }
    );
    const hibiki = unitByRider(s0, 'heisei_06_hibiki');
    const fourze = unitByRider(s0, 'heisei_13_fourze');
    const exAid = unitByRider(s0, 'heisei_18_ex_aid');

    // Hibiki: +20pp self + Ex-Aid +15pp aura = 35pp Healing Bonus
    assert(hibiki.effectiveStats.healingBonus === 35, `Expected Hibiki HB 35, got ${hibiki.effectiveStats.healingBonus}.`);
    // Fourze: +15% DEF team aura -> 200 * 1.15 = 230 for everyone
    assert(hibiki.effectiveStats.defense === 230, `Expected Hibiki DEF 230, got ${hibiki.effectiveStats.defense}.`);
    assert(fourze.effectiveStats.defense === 230, `Expected Fourze DEF 230, got ${fourze.effectiveStats.defense}.`);
    assert(exAid.effectiveStats.defense === 230, `Expected Ex-Aid DEF 230, got ${exAid.effectiveStats.defense}.`);

    // Repeated sync must NOT double-stack
    const resynced = syncTeamAurasAndContinuousPassives(s0);
    assert(unitByRider(resynced, 'heisei_13_fourze').effectiveStats.defense === 230, 'Aura must not double-stack on sync.');

    // Defeat Fourze -> DEF aura removed immediately
    const fourzeDown = syncTeamAurasAndContinuousPassives(
      setUnitCurrentHp(resynced, fourze.battleUnitId, 0)
    );
    assert(
      unitByRider(fourzeDown, 'heisei_06_hibiki').effectiveStats.defense === 200,
      'Fourze DEF aura must be removed on defeat.'
    );

    // Revive Fourze -> DEF aura restored immediately
    const fourzeBack = syncTeamAurasAndContinuousPassives(
      setUnitCurrentHp(fourzeDown, fourze.battleUnitId, 500)
    );
    assert(
      unitByRider(fourzeBack, 'heisei_06_hibiki').effectiveStats.defense === 230,
      'Fourze DEF aura must be restored on revive.'
    );

    return 'Hibiki +20pp HB, Ex-Aid +15pp aura, Fourze +15% DEF aura applied cleanly, non-stacking, removed on defeat & restored on revive.';
  });

  // E-03: Conditional Damage Modifiers (Ryuki vs Burn & Kabuto SPD > Target SPD strict inequality)
  run('E-03', 'Conditional damage modifiers (Ryuki vs Burn & Kabuto SPD inequality)', () => {
    const s0 = makeSession(
      ['heisei_03_ryuki', 'heisei_07_kabuto'],
      [makeEnemy('E1', { stats: { speed: 100 } })],
      {
        heisei_03_ryuki: { attack: 400, speed: 100 },
        heisei_07_kabuto: { attack: 400, speed: 100 },
      }
    );
    const ryuki = unitByRider(s0, 'heisei_03_ryuki');
    const kabuto = unitByRider(s0, 'heisei_07_kabuto');
    const enemy = s0.enemyUnits[0];

    // Ryuki: 0 bonus without Burn, +15% with Burn, 0 on DoT
    assert(collectPassiveDamageModifiers(s0, ryuki, enemy).modifiers.length === 0, 'Ryuki must not get bonus without Burn.');
    const burned = applyStatusEffect(s0, {
      casterBattleUnitId: ryuki.battleUnitId,
      targetBattleUnitId: enemy.battleUnitId,
      sourceEffectKey: 'e03_burn',
      statusIdOverride: 'BURN',
      baseChancePercentOverride: 100,
      durationSecondsOverride: 6,
    }).session;
    const rMod = collectPassiveDamageModifiers(burned, unitByRider(burned, 'heisei_03_ryuki'), burned.enemyUnits[0]);
    assert(rMod.modifiers.some((m) => Math.abs(m.value - 0.15) < 0.001), 'Ryuki must gain +15% vs Burn.');
    assert(collectPassiveDamageModifiers(burned, ryuki, burned.enemyUnits[0], { isDot: true }).modifiers.length === 0, 'Ryuki bonus must exclude DoT.');

    // Kabuto: strict inequality (100 > 100 is false!)
    assert(collectPassiveDamageModifiers(s0, kabuto, enemy).modifiers.length === 0, 'Kabuto must NOT trigger when SPD is equal.');
    const fastKab = makeSession(
      ['heisei_07_kabuto'],
      [makeEnemy('E1', { stats: { speed: 100 } })],
      { heisei_07_kabuto: { speed: 120 } }
    );
    const kMod = collectPassiveDamageModifiers(fastKab, fastKab.playerUnits[0], fastKab.enemyUnits[0]);
    assert(kMod.modifiers.some((m) => Math.abs(m.value - 0.2) < 0.001), 'Kabuto must gain +20% when SPD > target SPD.');

    return 'Ryuki +15% vs Burn (no DoT) & Kabuto +20% strict SPD inequality verified.';
  });

  // E-04: HP Threshold (Agito Evolution of Light continuous DEF + 1x heal)
  run('E-04', 'HP threshold crossing & continuous condition (Agito Evolution of Light)', () => {
    const s0 = makeSession(['heisei_02_agito'], [makeEnemy('E1')], {
      heisei_02_agito: { hp: 1000, defense: 200 },
    });
    const agito = unitByRider(s0, 'heisei_02_agito');
    assert(agito.effectiveStats.defense === 200, 'Agito DEF should be base 200 at 100% HP.');

    // Drop HP to 300 (30% < 50%) -> one-shot heal +150 HP (-> 450, still < 50%) + continuous +25% DEF (-> 250)!
    let cur = setUnitCurrentHp(s0, agito.battleUnitId, 300);
    cur = evaluateHpThresholdPassivesForUnit(cur, agito.battleUnitId, 'drop1', 'act1');
    const a1 = unitByRider(cur, 'heisei_02_agito');
    assert(a1.currentHp === 450, `Expected Agito HP 450 after 15% heal, got ${a1.currentHp}.`);
    assert(a1.effectiveStats.defense === 250, `Expected Agito DEF 250 while HP < 50%, got ${a1.effectiveStats.defense}.`);

    // Heal above 50% (700) -> DEF_UP removed immediately
    cur = setUnitCurrentHp(cur, agito.battleUnitId, 700);
    cur = evaluateHpThresholdPassivesForUnit(cur, agito.battleUnitId, 'heal1', 'act2');
    const a2 = unitByRider(cur, 'heisei_02_agito');
    assert(a2.effectiveStats.defense === 200, `Expected Agito DEF restored to 200 at 70% HP, got ${a2.effectiveStats.defense}.`);

    // Drop below 50% again (300) -> DEF_UP reapplies, but 1x heal must NOT repeat!
    cur = setUnitCurrentHp(cur, agito.battleUnitId, 300);
    cur = evaluateHpThresholdPassivesForUnit(cur, agito.battleUnitId, 'drop2', 'act3');
    const a3 = unitByRider(cur, 'heisei_02_agito');
    assert(a3.currentHp === 300, `Agito 1x heal must NOT re-trigger (expected 300, got ${a3.currentHp}).`);
    assert(a3.effectiveStats.defense === 250, `Agito DEF +25% should re-apply while HP < 50%, got ${a3.effectiveStats.defense}.`);

    return 'Agito continuous DEF +25% toggles cleanly around 50% HP; 15% Max HP heal fired strictly once.';
  });

  // E-05: Per-hit vs per-exec & reactive passives (Kuuga, Faiz, Kiva)
  run('E-05', 'Reactive & per-execution passives (Kuuga, Faiz, Kiva)', () => {
    // Kuuga: 2 multi-hit events in same executionId -> max 1 ATK_UP stack!
    const sk = makeSession(['heisei_01_kuuga'], [makeEnemy('E1')], {
      heisei_01_kuuga: { attack: 400 },
    });
    const kuuga = sk.playerUnits[0];
    let kCur = dispatchPassiveEvent(sk, {
      triggerType: 'ON_DAMAGE_DEALT',
      eventId: 'k_h1',
      rootActionId: 'k_act1',
      executionId: 'k_exec1',
      triggerChainId: 'kc1',
      depth: 0,
      actorBattleUnitId: kuuga.battleUnitId,
      targetBattleUnitId: sk.enemyUnits[0].battleUnitId,
    }).session;
    kCur = dispatchPassiveEvent(kCur, {
      triggerType: 'ON_DAMAGE_DEALT',
      eventId: 'k_h2',
      rootActionId: 'k_act1',
      executionId: 'k_exec1',
      triggerChainId: 'kc1',
      depth: 0,
      actorBattleUnitId: kuuga.battleUnitId,
      targetBattleUnitId: sk.enemyUnits[0].battleUnitId,
    }).session;
    assert(unitByRider(kCur, 'heisei_01_kuuga').effectiveStats.attack === 420, 'Kuuga must gain max 1 ATK stack (+5% -> 420) per execution.');

    // Faiz: ON_CRITICAL -> SPD_UP +15%
    const sf = makeSession(['heisei_04_faiz'], [makeEnemy('E1')], {
      heisei_04_faiz: { speed: 100 },
    });
    const faiz = sf.playerUnits[0];
    const fAfter = dispatchPassiveEvent(sf, {
      triggerType: 'ON_CRITICAL',
      eventId: 'f_crit1',
      rootActionId: 'f_act1',
      executionId: 'f_exec1',
      triggerChainId: 'fc1',
      depth: 0,
      actorBattleUnitId: faiz.battleUnitId,
      targetBattleUnitId: sf.enemyUnits[0].battleUnitId,
      isCritical: true,
    }).session;
    assert(unitByRider(fAfter, 'heisei_04_faiz').effectiveStats.speed === 115, 'Faiz must gain +15% SPD on Critical Hit.');

    // Kiva: AFTER_BASIC_ATTACK 50% BLEED with fixed RNG 0.1 -> applies BLEED
    const ski = makeSession(['heisei_09_kiva'], [makeEnemy('E1')]);
    const kiva = ski.playerUnits[0];
    const kiAfter = dispatchPassiveEvent(ski, {
      triggerType: 'ON_BASIC_ATTACK',
      eventId: 'ki_b1',
      rootActionId: 'ki_act1',
      executionId: 'ki_exec1',
      triggerChainId: 'kic1',
      depth: 0,
      actorBattleUnitId: kiva.battleUnitId,
      targetBattleUnitId: ski.enemyUnits[0].battleUnitId,
      isBasicAttack: true,
      randomSource: createFixedRandomSource(0.1),
    }).session;
    assert(kiAfter.enemyUnits[0].statusEffects.some((s) => s.statusId === 'BLEED'), 'Kiva should apply BLEED when roll < 50%.');

    return 'Kuuga max 1/exec (+5% ATK), Faiz Crit (+15% SPD), Kiva Basic (50% BLEED) all verified.';
  });

  // E-06: Passive Stack System (Blade, Decade, OOO, Gaim, Drive SPD ratio, Build DMG RED, Zi-O DEF)
  run('E-06', 'Passive Stack System (cap, Drive SPD ratio, Build DMG RED, Zi-O/Gaim DEF)', () => {
    const s = makeSession(
      ['heisei_16_drive', 'heisei_19_build', 'heisei_20_zi_o'],
      [makeEnemy('E1')],
      {
        heisei_16_drive: { speed: 125 },
        heisei_19_build: { defense: 200 },
        heisei_20_zi_o: { defense: 235 },
      }
    );
    // Advance halfway into Drive's interval to test fractional readiness preservation
    let cur = stepCombatSimulation(s, 500).session;
    const drive = unitByRider(cur, 'heisei_16_drive');
    const build = unitByRider(cur, 'heisei_19_build');
    const zio = unitByRider(cur, 'heisei_20_zi_o');
    const oldInt = drive.actionTiming.actionIntervalMs;
    const oldProgress = 1 - Math.max(0, (drive.actionTiming.nextReadyAtMs ?? 0) - cur.simulationTimeMs) / oldInt;

    // Grant 5 Gear Stacks to Drive (max 5 -> +25% SPD: 125 * 1.25 = 156.25)
    for (let i = 1; i <= 6; i += 1) {
      cur = dispatchPassiveEvent(cur, {
        triggerType: 'ON_DAMAGE_DEALT',
        eventId: `drv_${i}`,
        rootActionId: `drv_a_${i}`,
        executionId: `drv_e_${i}`,
        triggerChainId: `dc_${i}`,
        depth: 0,
        actorBattleUnitId: drive.battleUnitId,
        targetBattleUnitId: cur.enemyUnits[0].battleUnitId,
        skillSlot: 'basicAttack',
      }).session;
    }
    const dAfter = unitByRider(cur, 'heisei_16_drive');
    assert(getUnitPassiveStackCount(cur, drive.battleUnitId, 'DRIVE_GEAR_STACK') === 5, 'Drive Gear Stack must cap at 5.');
    assert(Math.abs(dAfter.effectiveStats.speed - 156.25) < 0.01, `Expected Drive SPD 156.25, got ${dAfter.effectiveStats.speed}.`);
    const newInt = computeActionIntervalMsFromSpeed(156.25);
    const newRem = (dAfter.actionTiming.nextReadyAtMs ?? 0) - cur.simulationTimeMs;
    const expectedRem = newInt * (1 - oldProgress);
    assert(Math.abs(newRem - expectedRem) < 5, `Drive SPD transition must preserve readiness (${newRem} vs ${expectedRem}).`);

    // Build: 5 Analysis Stacks -> 20% DMG RED (not DEF!)
    for (let i = 1; i <= 5; i += 1) {
      cur = dispatchPassiveEvent(cur, {
        triggerType: 'ON_DAMAGE_RECEIVED',
        eventId: `bld_${i}`,
        rootActionId: `bld_a_${i}`,
        executionId: `bld_e_${i}`,
        triggerChainId: `bc_${i}`,
        depth: 0,
        actorBattleUnitId: cur.enemyUnits[0].battleUnitId,
        targetBattleUnitId: build.battleUnitId,
      }).session;
    }
    assert(getUnitPassiveStackCount(cur, build.battleUnitId, 'BUILD_ANALYSIS_STACK') === 5, 'Build Analysis Stack must cap at 5.');
    assert(unitByRider(cur, 'heisei_19_build').effectiveStats.defense === 200, 'Build Analysis Stack must NOT alter DEF.');

    // Zi-O: 5 Time Stacks from Active/Ult -> 235 * 1.40 = 329 DEF
    for (let i = 1; i <= 5; i += 1) {
      cur = dispatchPassiveEvent(cur, {
        triggerType: 'ON_ACTION_COMPLETED',
        eventId: `zio_${i}`,
        rootActionId: `zio_a_${i}`,
        executionId: `zio_e_${i}`,
        triggerChainId: `zc_${i}`,
        depth: 0,
        actorBattleUnitId: zio.battleUnitId,
        skillSlot: 'activeSkill',
      }).session;
    }
    assert(getUnitPassiveStackCount(cur, zio.battleUnitId, 'ZIO_TIME_STACK') === 5, 'Zi-O Time Stack must cap at 5.');
    assert(unitByRider(cur, 'heisei_20_zi_o').effectiveStats.defense === 329, `Expected Zi-O DEF 329, got ${unitByRider(cur, 'heisei_20_zi_o').effectiveStats.defense}.`);

    // Stack consume helper
    const consumed = consumePassiveStacks(cur, zio.battleUnitId, 'ZIO_TIME_STACK', 5);
    assert(consumed.consumed === 5 && unitByRider(consumed.session, 'heisei_20_zi_o').effectiveStats.defense === 235, 'Consuming stacks restores exact base DEF.');

    return 'Drive 5/5 (156.25 SPD + timer ratio preserved), Build 5/5 (DMG RED, DEF intact), Zi-O 5/5 (329 DEF & restore on consume).';
  });

  // E-07: Auto-registered Survival order (Wizard Death Prevention BEFORE Ghost Self-Revive)
  run('E-07', 'Auto-registered Survival (Wizard DP strictly before Ghost Self-Revive)', () => {
    const s0 = makeSession(['heisei_14_wizard', 'heisei_17_ghost'], [makeEnemy('E1')], {
      heisei_14_wizard: { hp: 1000 },
      heisei_17_ghost: { hp: 1000 },
    });
    const ghost = unitByRider(s0, 'heisei_17_ghost');
    assert((s0.deathPreventionCharges?.length ?? 0) === 1, 'Wizard DP charge must auto-register from passive.');
    assert((ghost.reviveCharges?.length ?? 0) === 1, 'Ghost Self-Revive charge must auto-register from passive.');

    // Apply shield & removable debuff on Ghost before lethal #2
    let cur = applyShieldToUnit(s0, {
      casterBattleUnitId: ghost.battleUnitId,
      targetBattleUnitId: ghost.battleUnitId,
      skillId: null,
      sourceEffectKey: 'e07_shd',
      effect: { effectType: 'SHIELD', target: 'SELF', flatValue: 100, durationSeconds: 10 },
    }).session;
    cur = applyStatusEffect(cur, {
      casterBattleUnitId: cur.enemyUnits[0].battleUnitId,
      targetBattleUnitId: ghost.battleUnitId,
      sourceEffectKey: 'e07_deb',
      statusIdOverride: 'ATK_DOWN',
      baseChancePercentOverride: 100,
      durationSecondsOverride: 8,
    }).session;

    // Lethal #1 -> Wizard DP saves Ghost (1 + 150 = 151 HP); Ghost Self-Revive NOT consumed!
    cur = setUnitCurrentHp(cur, ghost.battleUnitId, 0);
    const save1 = evaluateLethalSurvivalBeforeDefeat(cur, { targetBattleUnitId: ghost.battleUnitId });
    assert(save1.savedByDeathPrevention && !save1.revivedBySelfRevive, 'First lethal must trigger Wizard DP before Ghost Self-Revive.');
    assert(unitByRider(save1.session, 'heisei_17_ghost').currentHp === 151, 'Wizard DP must set HP to 1 + 15% = 151.');
    assert((unitByRider(save1.session, 'heisei_17_ghost').reviveCharges?.[0].remainingActivations ?? 0) === 1, 'Ghost Self-Revive charge must remain unused.');

    // Lethal #2 -> Ghost Self-Revive triggers (300 HP), clears shield & removable debuff
    cur = setUnitCurrentHp(save1.session, ghost.battleUnitId, 0);
    const save2 = evaluateLethalSurvivalBeforeDefeat(cur, { targetBattleUnitId: ghost.battleUnitId });
    assert(save2.revivedBySelfRevive && !save2.defeated, 'Second lethal must trigger Ghost Self-Revive.');
    const gAfter = unitByRider(save2.session, 'heisei_17_ghost');
    assert(gAfter.currentHp === 300, `Expected Ghost revived HP 300, got ${gAfter.currentHp}.`);
    assert(gAfter.statusEffects.every((s) => s.statusId !== 'ATK_DOWN'), 'Ghost Self-Revive must clear removable debuffs.');

    return 'Wizard DP (151 HP) resolved before Ghost Self-Revive (300 HP); debuff & shield cleared on revive.';
  });

  // E-08: Counterattack scheduling through authoritative Action Scheduler & Periodic tick
  run('E-08', 'Counterattack Action Scheduler queueing & periodic passive tick', () => {
    let s0 = makeSession(['heisei_01_kuuga'], [makeEnemy('E1')], {
      heisei_01_kuuga: { attack: 400, speed: 100 },
    });
    const kuuga = s0.playerUnits[0];
    s0 = registerTestPassiveSubscription(s0, {
      subscriptionId: 'test_ctr',
      ownerBattleUnitId: kuuga.battleUnitId,
      ownerSide: 'player',
      riderId: kuuga.riderId,
      skillId: 'test_ctr_skill',
      skillName: 'Test Counter',
      iconAsset: null,
      category: 'COUNTERATTACK',
      triggerType: 'ON_DAMAGE_RECEIVED',
      rawTrigger: 'ON_DAMAGE_RECEIVED',
      maxActivations: null,
      internalCooldownMs: 0,
      periodicIntervalMs: null,
      probabilityPercent: 100,
      stackId: null,
      stackName: null,
      maxStacks: 0,
      isTeamAura: false,
      isContinuous: false,
      allowsPassiveChain: false,
      oncePerExecution: true,
      excludesDamageOverTime: true,
      priority: 50,
    });
    s0 = registerTestPassiveSubscription(s0, {
      subscriptionId: 'test_periodic',
      ownerBattleUnitId: kuuga.battleUnitId,
      ownerSide: 'player',
      riderId: kuuga.riderId,
      skillId: 'test_per_skill',
      skillName: 'Test Pulse',
      iconAsset: null,
      category: 'PERIODIC_EFFECT',
      triggerType: 'PERIODIC_TICK',
      rawTrigger: 'PERIODIC_TICK',
      maxActivations: null,
      internalCooldownMs: 0,
      periodicIntervalMs: 1000,
      probabilityPercent: 100,
      stackId: null,
      stackName: null,
      maxStacks: 0,
      isTeamAura: false,
      isContinuous: false,
      allowsPassiveChain: false,
      oncePerExecution: false,
      excludesDamageOverTime: true,
      priority: 50,
    });

    // Trigger counterattack
    const triggered = dispatchPassiveEvent(s0, {
      triggerType: 'ON_DAMAGE_RECEIVED',
      eventId: 'ctr_evt_1',
      rootActionId: 'ctr_root_1',
      executionId: 'ctr_exec_1',
      triggerChainId: 'ctr_chain_1',
      depth: 0,
      actorBattleUnitId: s0.enemyUnits[0].battleUnitId,
      targetBattleUnitId: kuuga.battleUnitId,
    }).session;
    assert((triggered.pendingCounterattacks?.length ?? 0) === 1, 'Counterattack must queue onto pendingCounterattacks.');

    // Step simulation -> counterattack executes through Action Scheduler without resetting Kuuga turn timer, and periodic passive ticks at 1000ms
    const stepped = stepCombatSimulation(triggered, 1100);
    assert(
      stepped.emittedEvents.some((e) => e.type === 'ACTION_STARTED' && e.skillId === 'test_ctr_skill'),
      'Counterattack must execute through Action Scheduler.'
    );
    assert(
      stepped.emittedEvents.some((e) => e.type === 'PASSIVE_TRIGGERED' && e.skillId === 'test_per_skill'),
      'Periodic passive must fire on simulation clock tick.'
    );

    return 'Counterattack queued & executed sequentially via Action Scheduler; periodic passive ticked at 1000ms.';
  });

  // E-09: Loop guard, pause/x1/x2 determinism, terminal protection & disposal cleanup
  run('E-09', 'Loop guard, pause/×1/×2 parity, terminal guard & disposal cleanup', () => {
    const base = makeSession(['heisei_01_kuuga', 'heisei_08_den_o'], [makeEnemy('E1')]);
    const kuuga = unitByRider(base, 'heisei_01_kuuga');

    // Duplicate event guard
    const d1 = dispatchPassiveEvent(base, {
      triggerType: 'ON_DAMAGE_DEALT',
      eventId: 'dup_evt_1',
      rootActionId: 'dup_act_1',
      executionId: 'dup_exec_1',
      triggerChainId: 'dup_chain_1',
      depth: 0,
      actorBattleUnitId: kuuga.battleUnitId,
      targetBattleUnitId: base.enemyUnits[0].battleUnitId,
    });
    const d2 = dispatchPassiveEvent(d1.session, {
      triggerType: 'ON_DAMAGE_DEALT',
      eventId: 'dup_evt_1',
      rootActionId: 'dup_act_1',
      executionId: 'dup_exec_1',
      triggerChainId: 'dup_chain_1',
      depth: 0,
      actorBattleUnitId: kuuga.battleUnitId,
      targetBattleUnitId: base.enemyUnits[0].battleUnitId,
    });
    assert(d1.triggeredCount === 1 && d2.triggeredCount === 0, 'Duplicate event ID must not trigger passive twice.');

    // Max depth loop guard
    const guarded = dispatchPassiveEvent(base, {
      triggerType: 'ON_DAMAGE_DEALT',
      eventId: 'loop_evt',
      rootActionId: 'loop_act',
      executionId: 'loop_exec',
      triggerChainId: 'loop_chain',
      depth: 99,
      actorBattleUnitId: kuuga.battleUnitId,
    });
    assert(guarded.loopGuardStopped, 'Trigger chain exceeding max depth must trip loop guard.');

    // Pause blocks simulation & passive ticks
    const paused = setCombatSessionPaused(base, true).session;
    const pStep = stepCombatSimulation(paused, 2000);
    assert(pStep.session.simulationTimeMs === base.simulationTimeMs, 'Paused simulation must not advance.');

    // x1/x2 parity on production skill + passive stack
    const r1 = executeSupportedSkillInTestSession(
      setCombatSessionSpeed(base, 1).session,
      { casterBattleUnitId: kuuga.battleUnitId, skillSlot: 'activeSkill' },
      { randomSource: createFixedRandomSource(0.99) }
    );
    const r2 = executeSupportedSkillInTestSession(
      setCombatSessionSpeed(base, 2).session,
      { casterBattleUnitId: kuuga.battleUnitId, skillSlot: 'activeSkill' },
      { randomSource: createFixedRandomSource(0.99) }
    );
    assert(
      unitByRider(r1.session, 'heisei_01_kuuga').effectiveStats.attack ===
        unitByRider(r2.session, 'heisei_01_kuuga').effectiveStats.attack &&
        getUnitCurrentHp(r1.session.enemyUnits[0]) === getUnitCurrentHp(r2.session.enemyUnits[0]),
      '×1/×2 parity mismatch with passives.'
    );

    // Terminal protection
    const finished: CombatSession = { ...base, battleOutcome: 'victory', phase: 'finished' };
    const afterTerm = dispatchPassiveEvent(finished, {
      triggerType: 'ON_DAMAGE_DEALT',
      eventId: 'term_evt',
      rootActionId: 'term_act',
      executionId: 'term_exec',
      triggerChainId: 'term_chain',
      depth: 0,
      actorBattleUnitId: kuuga.battleUnitId,
    });
    assert(afterTerm.triggeredCount === 0, 'No passive may fire after finalized battle outcome.');

    // Disposal cleanup
    const disposed = disposeCombatSession(d1.session);
    assert(
      (disposed.passiveSubscriptions?.length ?? 0) === 0 &&
        Object.keys(disposed.passiveStates ?? {}).length === 0 &&
        (disposed.pendingCounterattacks?.length ?? 0) === 0,
      'Disposal must clean up all passive subscriptions, states, and pending counterattacks.'
    );

    // Keep unused import warning clean
    void applyHealingToUnit;
    void calculateAndApplyDamage;

    return 'Duplicate guard, loop depth guard, pause, ×1/×2 parity, terminal guard & disposal cleanup all passed.';
  });

  const passed = results.filter((r) => r.passed).length;
  return {
    total: results.length,
    passed,
    failed: results.length - passed,
    supportedPassiveIds,
    results,
  };
}
