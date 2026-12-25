/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.3.3 Validation Test Suite (Tests A–N + Edge Cases)
 *
 * Pure, deterministic, isolated fixtures. Never mutates production databases or saves.
 */

import {
  COMBAT_TIMING_CONFIG,
  calculateActionIntervalMs,
  createDevPrototypeSnapshot,
  getAllCombatUnits,
  getCombatUnitById,
  getUnitCurrentHp,
  getUnitRemainingWaitMs,
  initializeCombatSessionFromSnapshot,
  setUnitCurrentHp,
} from '../../combatState';
import type { CombatSession, CombatStats, EnemyEncounterDefinition } from '../../combatState';
import { RIDER_DATABASE, validateRiderDatabase } from '../../riderDatabase';
import { SKILL_DATABASE } from '../../skillDatabase';
import { createFixedRandomSource, createSeededRandomSource } from '../damage';
import {
  CombatSimulationDriver,
  advanceOpeningPresentation,
  checkBattleOutcome,
  compareReadyUnits,
  disposeCombatSession,
  resolveBasicAttackDefinition,
  resolveBasicAttackTarget,
  selectActionOrderEntries,
  setCombatSessionPaused,
  setCombatSessionSpeed,
  startCombatSession,
  stepCombatSimulation,
} from './index';
import type { CombatSimulationStepOptions } from './index';

export interface SimulationTestCaseResult {
  readonly id: string;
  readonly name: string;
  readonly passed: boolean;
  readonly details: string;
}

export interface SimulationTestSuiteReport {
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
  readonly results: readonly SimulationTestCaseResult[];
}

function makeStats(overrides?: Partial<CombatStats>): CombatStats {
  return {
    hp: 1000,
    attack: 300,
    defense: 100,
    speed: 100,
    criticalRate: 0,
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
    enemyId: overrides?.enemyId ?? `test_enemy_${slotId.toLowerCase()}`,
    displayName: overrides?.displayName ?? `Enemy ${slotId}`,
    slotId,
    position,
    level: 1,
    element: overrides?.element === undefined ? null : overrides.element,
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
    accentColor: '#D74444',
    isTemporaryFixture: true,
    ...overrides,
  };
}

function makeSinglePlayerSnapshot(statsOverrides?: Partial<CombatStats>) {
  const base = createDevPrototypeSnapshot();
  const first = base.members[0];
  return {
    ...base,
    members: [
      {
        ...first,
        teamSlotId: 'P1' as const,
        resolvedStats: makeStats(statsOverrides),
      },
    ],
    teamSlots: [base.teamSlots[0]],
  };
}

function createRunningSession(
  snapshot: ReturnType<typeof createDevPrototypeSnapshot>,
  enemies?: readonly EnemyEncounterDefinition[]
): CombatSession {
  const init = initializeCombatSessionFromSnapshot(snapshot, {
    enemies,
    isDevFixtureSession: true,
  });
  assertEqual(init.status, 'READY', 'init status READY');
  const started = startCombatSession(init).session;
  assertEqual(started.phase, 'opening', 'started phase opening');
  const running = advanceOpeningPresentation(started, 1000).session;
  assertEqual(running.phase, 'running', 'after 1000ms phase running');
  return running;
}

function assertEqual(actual: unknown, expected: unknown, label: string): void {
  if (actual !== expected) {
    throw new Error(`${label}: expected ${String(expected)}, got ${String(actual)}`);
  }
}

function assertClose(actual: number, expected: number, label: string, eps = 1e-4): void {
  if (!Number.isFinite(actual) || Math.abs(actual - expected) > eps) {
    throw new Error(`${label}: expected ${expected}, got ${actual}`);
  }
}

function assertTrue(condition: boolean, label: string): void {
  if (!condition) {
    throw new Error(`Assertion failed: ${label}`);
  }
}

function runTest(id: string, name: string, fn: () => string): SimulationTestCaseResult {
  try {
    const details = fn();
    return { id, name, passed: true, details };
  } catch (err) {
    return {
      id,
      name,
      passed: false,
      details: err instanceof Error ? err.message : String(err),
    };
  }
}

export function runAllSimulationTests(): SimulationTestSuiteReport {
  const results: SimulationTestCaseResult[] = [];

  // TEST A — OPENING SEQUENCE
  results.push(
    runTest('TEST_A', 'Validation Test A — Opening Sequence (1.00s Unscaled + Pause)', () => {
      const snap = makeSinglePlayerSnapshot({ speed: 100 });
      const init = initializeCombatSessionFromSnapshot(snap, {
        enemies: [makeEnemy('E1', { stats: { speed: 100 } })],
        isDevFixtureSession: true,
      });
      let s = startCombatSession(init).session;
      assertEqual(s.phase, 'opening', 'phase is opening');
      assertEqual(s.openingRemainingMs, 1000, 'opening starts at 1000ms');

      // Pause during opening stops countdown
      s = setCombatSessionPaused(s, true).session;
      const pausedAdvance = advanceOpeningPresentation(s, 500).session;
      assertEqual(pausedAdvance.openingRemainingMs, 1000, 'opening paused remains 1000ms');
      assertEqual(pausedAdvance.simulationTimeMs, 0, 'sim time remains 0');
      s = setCombatSessionPaused(pausedAdvance, false).session;

      // Speed x2 does not shorten unscaled opening
      s = setCombatSessionSpeed(s, 2).session;
      s = advanceOpeningPresentation(s, 500).session;
      assertEqual(s.phase, 'opening', 'still opening at 500ms real time');
      assertEqual(s.openingRemainingMs, 500, '500ms remaining even at x2');
      assertEqual(s.simulationTimeMs, 0, 'sim time still 0 during opening');

      // No attacks or damage during opening
      const attemptedStep = stepCombatSimulation(s, 1000).session;
      assertEqual(attemptedStep.simulationTimeMs, 0, 'no combat steps during opening');

      // Complete opening
      s = advanceOpeningPresentation(s, 500).session;
      assertEqual(s.phase, 'running', 'transitions to running at 1000ms');
      assertEqual(s.openingCompleted, true, 'openingCompleted true');
      assertEqual(s.simulationTimeMs, 0, 'sim time starts cleanly at 0ms');
      assertEqual(
        s.events.filter((e) => e.type === 'BATTLE_OPENING_STARTED').length,
        1,
        'BATTLE_OPENING_STARTED emitted once'
      );
      assertEqual(
        s.events.filter((e) => e.type === 'BATTLE_STARTED').length,
        1,
        'BATTLE_STARTED emitted once'
      );
      return 'Opening=1000ms unscaled, Pause respected, x2 unchanged, BATTLE_STARTED once';
    })
  );

  // TEST B — INITIAL ACTION INTERVAL
  results.push(
    runTest('TEST_B', 'Validation Test B — Initial Action Interval (300000 / effectiveSPD)', () => {
      assertClose(calculateActionIntervalMs(50)!, 6000, 'SPD 50');
      assertClose(calculateActionIntervalMs(75)!, 4000, 'SPD 75');
      assertClose(calculateActionIntervalMs(100)!, 3000, 'SPD 100');
      assertClose(calculateActionIntervalMs(125)!, 2400, 'SPD 125');
      assertClose(calculateActionIntervalMs(150)!, 2000, 'SPD 150');
      assertClose(calculateActionIntervalMs(200)!, 1500, 'SPD 200');
      assertClose(calculateActionIntervalMs(250)!, 1200, 'SPD 250');
      assertClose(calculateActionIntervalMs(300)!, 1000, 'SPD 300');

      const s = createRunningSession(makeSinglePlayerSnapshot({ speed: 100 }), [
        makeEnemy('E1', { stats: { speed: 75 } }),
      ]);
      const p = s.playerUnits[0];
      const e = s.enemyUnits[0];
      assertEqual(p.actionTiming.actionState, 'waiting', 'P waiting initially');
      assertEqual(e.actionTiming.actionState, 'waiting', 'E waiting initially');
      assertEqual(p.actionTiming.nextReadyAtMs, 3000, 'P first ready 3000ms');
      assertEqual(e.actionTiming.nextReadyAtMs, 4000, 'E first ready 4000ms');

      // Advance to 2950ms — neither ready yet
      const s2950 = stepCombatSimulation(s, 2950).session;
      assertEqual(s2950.activeAction, null, 'no opening attack before 3000ms');
      assertEqual(s2950.playerUnits[0].actionTiming.actionState, 'waiting', 'P still waiting');

      // Advance 50ms -> 3000ms — P starts acting, E still waiting (1000ms left)
      const s3000 = stepCombatSimulation(s2950, 50).session;
      assertEqual(s3000.activeAction?.actorBattleUnitId, p.battleUnitId, 'P acts first at 3000ms');
      assertClose(getUnitRemainingWaitMs(s3000.enemyUnits[0], 3000), 1000, 'E still 1000ms left');
      return 'SPD 100=3000ms, SPD 75=4000ms, no immediate opening attack';
    })
  );

  // TEST C — ACTION LIFECYCLE
  results.push(
    runTest('TEST_C', 'Validation Test C — Basic Attack Lifecycle (600ms: 200/100/300)', () => {
      const s0 = createRunningSession(makeSinglePlayerSnapshot({ speed: 100, attack: 300 }), [
        makeEnemy('E1', { stats: { speed: 50, hp: 2000, defense: 100 } }),
      ]);
      const pId = s0.playerUnits[0].battleUnitId;
      const opts: CombatSimulationStepOptions = { forceCritical: false, forceBlock: false };

      const s3000 = stepCombatSimulation(s0, 3000, opts).session;
      assertEqual(s3000.activeAction?.phase, 'windup', 'windup at 3000ms');
      assertEqual(s3000.activeAction?.damageApplied, false, 'no dmg during windup');

      const s3150 = stepCombatSimulation(s3000, 150, opts).session;
      assertEqual(s3150.activeAction?.phase, 'windup', 'still windup at 3150ms');
      assertEqual(s3150.enemyUnits[0].currentHp, 2000, 'HP untouched before 3200ms');

      const s3200 = stepCombatSimulation(s3150, 50, opts).session;
      assertEqual(s3200.activeAction?.phase, 'hit', 'hit phase at 3200ms');
      assertEqual(s3200.activeAction?.damageApplied, true, 'damageApplied true at 3200ms');
      assertEqual(s3200.enemyUnits[0].currentHp, 1850, '150 dmg applied at 3200ms');

      const s3300 = stepCombatSimulation(s3200, 100, opts).session;
      assertEqual(s3300.activeAction?.phase, 'recovery', 'recovery phase at 3300ms');
      assertEqual(s3300.enemyUnits[0].currentHp, 1850, 'no duplicate dmg entering recovery');

      const s3600 = stepCombatSimulation(s3300, 300, opts).session;
      assertEqual(s3600.activeAction, null, 'lock released at 3600ms');
      assertEqual(s3600.actionController.isActionLocked, false, 'isActionLocked false');
      const actorAfter = getCombatUnitById(s3600, pId)!;
      assertEqual(actorAfter.actionTiming.actionState, 'waiting', 'reset to waiting');
      assertEqual(actorAfter.actionTiming.completedActionCount, 1, 'completedActionCount = 1');
      assertEqual(actorAfter.actionTiming.nextReadyAtMs, 6600, 'nextReadyAtMs = 3600 + 3000 = 6600');
      assertEqual(
        s3600.events.filter((e) => e.type === 'DAMAGE_APPLIED').length,
        1,
        'exactly 1 DAMAGE_APPLIED event'
      );
      return '3000 START, 3200 HIT (150 dmg), 3300 RECOVERY, 3600 COMPLETE, next=6600ms';
    })
  );

  // TEST D — SEQUENTIAL EXECUTION & TIE-BREAKING
  results.push(
    runTest('TEST_D', 'Validation Test D — Sequential Execution & Deterministic Tie-Breaking', () => {
      const s0 = createRunningSession(makeSinglePlayerSnapshot({ speed: 100 }), [
        makeEnemy('E1', { stats: { speed: 100, hp: 2000 } }),
      ]);
      const p = s0.playerUnits[0];
      const e = s0.enemyUnits[0];
      const orderByTie = [p, e]
        .map((u) => ({
          ...u,
          actionTiming: { ...u.actionTiming, actionState: 'ready' as const, readySinceMs: 3000 },
        }))
        .sort(compareReadyUnits);

      const expectedFirstId = orderByTie[0].battleUnitId;
      const expectedSecondId = orderByTie[1].battleUnitId;

      const s3000 = stepCombatSimulation(s0, 3000, { forceCritical: false, forceBlock: false }).session;
      assertEqual(s3000.activeAction?.actorBattleUnitId, expectedFirstId, 'first matches tie-break');
      assertEqual(
        getCombatUnitById(s3000, expectedSecondId)!.actionTiming.actionState,
        'ready',
        'second waits in READY state'
      );

      // Complete first action at 3600ms -> second starts immediately at 3600ms
      const s3600 = stepCombatSimulation(s3000, 600, { forceCritical: false, forceBlock: false }).session;
      assertEqual(s3600.activeAction?.actorBattleUnitId, expectedSecondId, 'second starts at 3600ms');
      assertEqual(s3600.activeAction?.startedAtMs, 3600, 'second startedAtMs = 3600');
      assertEqual(s3600.actionController.isActionLocked, true, 'lock still single owner');
      return `First=${expectedFirstId.slice(-7)}, Second=${expectedSecondId.slice(-7)} at 3600ms`;
    })
  );

  // TEST E — READY STATE HOLD (NO BONUS ACCUMULATION)
  results.push(
    runTest('TEST_E', 'Validation Test E — Ready State Holding (No Backlog)', () => {
      const s0 = createRunningSession(makeSinglePlayerSnapshot({ speed: 100 }), [
        makeEnemy('E1', { stats: { speed: 150, hp: 3000 } }), // Ready at 2000ms
        makeEnemy('E2', { stats: { speed: 100, hp: 3000 } }), // Ready at 3000ms
      ]);
      // At 2000ms E1 acts [2000, 2600]
      // At 3000ms P1 and E2 become ready -> one acts [3000, 3600], other holds READY
      const s3000 = stepCombatSimulation(s0, 3000, { forceCritical: false, forceBlock: false }).session;
      const holding = getAllCombatUnits(s3000).find((u) => u.actionTiming.actionState === 'ready');
      assertTrue(Boolean(holding), 'one unit holds READY at 3000ms');
      const holdingId = holding!.battleUnitId;
      assertEqual(getUnitRemainingWaitMs(holding!, 3000), 0, 'remaining wait is 0');

      const s3300 = stepCombatSimulation(s3000, 300, { forceCritical: false, forceBlock: false }).session;
      assertEqual(
        getUnitRemainingWaitMs(getCombatUnitById(s3300, holdingId)!, 3300),
        0,
        'no negative backlog at 3300ms'
      );

      // Finish lock at 3600ms -> holding unit executes exactly ONE action
      const s4200 = stepCombatSimulation(s3300, 900, { forceCritical: false, forceBlock: false }).session;
      assertEqual(
        getCombatUnitById(s4200, holdingId)!.actionTiming.completedActionCount,
        1,
        'executed exactly 1 action (no bonus attack)'
      );
      assertEqual(
        s4200.events.filter((ev) => ev.type === 'UNIT_READY' && ev.actorBattleUnitId === holdingId).length,
        1,
        'no duplicate UNIT_READY event'
      );
      return 'Held READY from 3000ms->3600ms, 0 backlog, executed exactly 1 action';
    })
  );

  // TEST F — WEIGHTED DYNAMIC TARGETING (60/20/20, DEFEATED, EMPTY SLOTS, BOTH SIDES)
  results.push(
    runTest('TEST_F', 'Validation Test F — Weighted Dynamic Targeting (Both Sides & Empty Slots)', () => {
      let s = createRunningSession(makeSinglePlayerSnapshot({ speed: 100 }), [
        makeEnemy('E1'),
        makeEnemy('E2'),
        makeEnemy('E3'),
      ]);
      const p = s.playerUnits[0];
      assertEqual(resolveBasicAttackTarget(s, p, { targetingRandomSource: createFixedRandomSource(0.59) })?.slotId, 'E1', 'roll 0.59 -> E1 (60%)');
      assertEqual(resolveBasicAttackTarget(s, p, { targetingRandomSource: createFixedRandomSource(0.60) })?.slotId, 'E2', 'roll 0.60 -> E2 (20%)');
      assertEqual(resolveBasicAttackTarget(s, p, { targetingRandomSource: createFixedRandomSource(0.80) })?.slotId, 'E3', 'roll 0.80 -> E3 (20%)');

      // Defeat E1 -> E2/E3 become 50% / 50%
      s = setUnitCurrentHp(s, s.enemyUnits.find((u) => u.slotId === 'E1')!.battleUnitId, 0);
      assertEqual(resolveBasicAttackTarget(s, p, { targetingRandomSource: createFixedRandomSource(0.49) })?.slotId, 'E2', 'after E1 KO roll 0.49 -> E2');
      assertEqual(resolveBasicAttackTarget(s, p, { targetingRandomSource: createFixedRandomSource(0.50) })?.slotId, 'E3', 'after E1 KO roll 0.50 -> E3');

      // Defeat E2 -> E3 becomes 100% and keeps rearLower position
      s = setUnitCurrentHp(s, s.enemyUnits.find((u) => u.slotId === 'E2')!.battleUnitId, 0);
      assertEqual(resolveBasicAttackTarget(s, p)?.slotId, 'E3', 'sole survivor E3 = 100%');
      assertEqual(
        s.enemyUnits.find((u) => u.slotId === 'E3')?.position,
        'rearLower',
        'surviving unit keeps original position'
      );

      // Empty front slot test (only E2 and E3 -> 50% / 50%)
      const sEmptyFront = createRunningSession(makeSinglePlayerSnapshot({ speed: 100 }), [
        makeEnemy('E2'),
        makeEnemy('E3'),
      ]);
      assertEqual(
        resolveBasicAttackTarget(sEmptyFront, sEmptyFront.playerUnits[0], { targetingRandomSource: createFixedRandomSource(0.1) })?.slotId,
        'E2',
        'empty E1 -> E2 reachable'
      );
      assertEqual(
        resolveBasicAttackTarget(sEmptyFront, sEmptyFront.playerUnits[0], { targetingRandomSource: createFixedRandomSource(0.9) })?.slotId,
        'E3',
        'empty E1 -> E3 reachable'
      );

      // Enemy perspective (identical 60/20/20 rules)
      let sFull = createRunningSession(createDevPrototypeSnapshot(), [makeEnemy('E1')]);
      const e1 = sFull.enemyUnits[0];
      assertEqual(resolveBasicAttackTarget(sFull, e1, { targetingRandomSource: createFixedRandomSource(0.1) })?.slotId, 'P1', 'enemy roll 0.1 -> P1');
      assertEqual(resolveBasicAttackTarget(sFull, e1, { targetingRandomSource: createFixedRandomSource(0.7) })?.slotId, 'P2', 'enemy roll 0.7 -> P2');
      assertEqual(resolveBasicAttackTarget(sFull, e1, { targetingRandomSource: createFixedRandomSource(0.9) })?.slotId, 'P3', 'enemy roll 0.9 -> P3');
      sFull = setUnitCurrentHp(sFull, sFull.playerUnits.find((u) => u.slotId === 'P1')!.battleUnitId, 0);
      sFull = setUnitCurrentHp(sFull, sFull.playerUnits.find((u) => u.slotId === 'P2')!.battleUnitId, 0);
      assertEqual(resolveBasicAttackTarget(sFull, e1)?.slotId, 'P3', 'enemy hits sole survivor P3');

      return 'Both sides use Weighted Dynamic 60/20/20; defeated/empty slots excluded, positions preserved';
    })
  );

  // TEST G — DAMAGE ENGINE INTEGRATION
  results.push(
    runTest('TEST_G', 'Validation Test G — Damage Engine Integration (300 ATK vs 100 DEF = 150)', () => {
      const s0 = createRunningSession(makeSinglePlayerSnapshot({ attack: 300, speed: 100 }), [
        makeEnemy('E1', { element: null, stats: { hp: 1000, defense: 100, speed: 50 } }),
      ]);
      const s = stepCombatSimulation(s0, 3200, { forceCritical: false, forceBlock: false }).session;
      const dmgEvent = s.events.find((e) => e.type === 'DAMAGE_APPLIED');
      assertTrue(Boolean(dmgEvent && dmgEvent.damageResult), 'DAMAGE_APPLIED carries DamageResult');
      assertEqual(dmgEvent!.damageResult!.calculatedDamage, 150, 'calculatedDamage = 150');
      assertEqual(dmgEvent!.damageResult!.actualHpLoss, 150, 'actualHpLoss = 150');
      assertEqual(s.enemyUnits[0].currentHp, 850, 'remaining HP = 850');
      return 'Authoritative DamageEngine result: Calc=150, Loss=150, HP=850/1000';
    })
  );

  // TEST H — DEFEATED UNIT
  results.push(
    runTest('TEST_H', 'Validation Test H — Defeated Unit & Overkill Handling', () => {
      let s0 = createRunningSession(makeSinglePlayerSnapshot({ attack: 300, speed: 100 }), [
        makeEnemy('E1', { stats: { hp: 100, defense: 100, speed: 100 } }),
        makeEnemy('E2', { stats: { hp: 1000, defense: 100, speed: 50 } }),
      ]);
      const e1Id = s0.enemyUnits.find((u) => u.slotId === 'E1')!.battleUnitId;
      // Ensure player wins tie-break or acts cleanly by boosting player speed slightly
      s0 = createRunningSession(makeSinglePlayerSnapshot({ attack: 300, speed: 120 }), [
        makeEnemy('E1', { stats: { hp: 100, defense: 100, speed: 80 } }),
        makeEnemy('E2', { stats: { hp: 1000, defense: 100, speed: 50 } }),
      ]);
      const targetId = s0.enemyUnits.find((u) => u.slotId === 'E1')!.battleUnitId;
      const s = stepCombatSimulation(s0, 2700, {
        forceCritical: false,
        forceBlock: false,
        targetingRandomSource: createFixedRandomSource(0.1),
      }).session;
      const defeated = getCombatUnitById(s, targetId)!;
      assertEqual(defeated.currentHp, 0, 'HP clamped to 0');
      assertEqual(defeated.lifeState, 'defeated', 'lifeState defeated');
      assertEqual(defeated.actionTiming.actionState, 'inactive', 'actionState inactive');
      assertEqual(defeated.slotId, 'E1', 'slot preserved');
      const koDmg = s.events.find((e) => e.type === 'DAMAGE_APPLIED')?.damageResult;
      assertEqual(koDmg?.actualHpLoss, 100, 'actualHpLoss = 100');
      assertEqual(koDmg?.overkillDamage, 50, 'overkillDamage = 50');
      assertTrue(
        !selectActionOrderEntries(s).some((entry) => entry.battleUnitId === targetId),
        'excluded from Action Order selector'
      );
      assertTrue(Boolean(e1Id), 'unit id preserved');
      return 'HP=0, Loss=100, Overkill=50, Life=defeated, Action=inactive, excluded from order';
    })
  );

  // TEST I — PAUSE DURING WINDUP / HIT / RECOVERY
  results.push(
    runTest('TEST_I', 'Validation Test I — Pause & Resume During Windup / Hit / Recovery', () => {
      const s0 = createRunningSession(makeSinglePlayerSnapshot({ speed: 100, attack: 300 }), [
        makeEnemy('E1', { stats: { hp: 2000, defense: 100, speed: 50 } }),
      ]);
      const opts: CombatSimulationStepOptions = { forceCritical: false, forceBlock: false };
      let s = stepCombatSimulation(s0, 3100, opts).session;
      assertEqual(s.activeAction?.phase, 'windup', 'windup at 3100ms');

      s = setCombatSessionPaused(s, true).session;
      const stuck = stepCombatSimulation(s, 5000, opts).session;
      assertEqual(stuck.simulationTimeMs, 3100, 'time frozen while paused');
      assertEqual(stuck.enemyUnits[0].currentHp, 2000, 'no damage while paused');

      s = setCombatSessionPaused(stuck, false).session;
      s = stepCombatSimulation(s, 100, opts).session;
      assertEqual(s.simulationTimeMs, 3200, 'hit reached after 100ms resumed');
      assertEqual(s.enemyUnits[0].currentHp, 1850, 'damage applied once at 3200ms');

      // Pause during Hit
      s = setCombatSessionPaused(s, true).session;
      assertEqual(stepCombatSimulation(s, 1000, opts).session.simulationTimeMs, 3200, 'frozen in hit');
      s = setCombatSessionPaused(s, false).session;
      s = stepCombatSimulation(s, 150, opts).session;
      assertEqual(s.activeAction?.phase, 'recovery', 'recovery reached at 3350ms');

      // Pause during Recovery
      s = setCombatSessionPaused(s, true).session;
      assertEqual(stepCombatSimulation(s, 1000, opts).session.simulationTimeMs, 3350, 'frozen in recovery');
      s = setCombatSessionPaused(s, false).session;
      s = stepCombatSimulation(s, 250, opts).session;
      assertEqual(s.activeAction, null, 'completed at 3600ms');
      assertEqual(s.events.filter((e) => e.type === 'DAMAGE_APPLIED').length, 1, 'still exactly 1 dmg');
      return 'Pause preserved state across Windup, Hit, and Recovery with 1 dmg event';
    })
  );

  // TEST J — BATTLE SPEED (x1 vs x2 IDENTICAL SEEDED OUTCOMES)
  results.push(
    runTest('TEST_J', 'Validation Test J — Battle Speed x1 vs x2 Determinism', () => {
      const runToEnd = (speed: 1 | 2) => {
        const snap = createDevPrototypeSnapshot();
        const init = initializeCombatSessionFromSnapshot(snap, {
          isDevFixtureSession: true,
          targetingSeed: 424242,
        });
        let s = startCombatSession(init).session;
        s = setCombatSessionSpeed(s, speed).session;
        s = advanceOpeningPresentation(s, 1000).session;

        const rng = createSeededRandomSource(424242);
        const stepMs = COMBAT_TIMING_CONFIG.simulationStepMs;
        let ticks = 0;
        while (s.phase === 'running' && ticks < 4000) {
          s = stepCombatSimulation(s, stepMs, { randomSource: rng }).session;
          ticks += 1;
        }
        return s;
      };

      const s1 = runToEnd(1);
      const s2 = runToEnd(2);
      assertTrue(s1.battleOutcome !== null, 'x1 reached outcome');
      assertEqual(s1.battleOutcome, s2.battleOutcome, 'same outcome');
      assertEqual(s1.simulationTimeMs, s2.simulationTimeMs, 'same terminal sim timestamp');
      assertEqual(s1.events.length, s2.events.length, 'same event count');
      assertEqual(
        s1.playerUnits.map((u) => u.currentHp).join(','),
        s2.playerUnits.map((u) => u.currentHp).join(','),
        'identical final player HPs'
      );
      assertEqual(
        s1.enemyUnits.map((u) => u.currentHp).join(','),
        s2.enemyUnits.map((u) => u.currentHp).join(','),
        'identical final enemy HPs'
      );
      return `Outcome=${s1.battleOutcome} at ${s1.simulationTimeMs}ms, x1 & x2 bit-identical`;
    })
  );

  // TEST K — AUTO BATTLE TOGGLE INDEPENDENCE
  results.push(
    runTest('TEST_K', 'Validation Test K — Basic Attacks Run Regardless of Auto Flag', () => {
      // Simulation core has no dependency on UI AUTO toggle; both player & enemy attack
      const s0 = createRunningSession(makeSinglePlayerSnapshot({ speed: 120 }), [
        makeEnemy('E1', { stats: { hp: 2000, speed: 100 } }),
      ]);
      const s = stepCombatSimulation(s0, 4000, { forceCritical: false, forceBlock: false }).session;
      const dmgEvents = s.events.filter((e) => e.type === 'DAMAGE_APPLIED');
      assertTrue(dmgEvents.length >= 2, 'both player and enemy executed Basic Attacks');
      assertTrue(
        dmgEvents.every((e) => e.damageResult?.damageSource === 'basic'),
        'only Basic Attacks executed (no active/ultimate)'
      );
      return `Executed ${dmgEvents.length} Basic Attacks only; independent of AUTO UI toggle`;
    })
  );

  // TEST L — BATTLE END (VICTORY & DEFEAT)
  results.push(
    runTest('TEST_L', 'Validation Test L — Battle End Detection (Victory & Defeat)', () => {
      // Victory
      const sWin0 = createRunningSession(makeSinglePlayerSnapshot({ attack: 1000, speed: 100 }), [
        makeEnemy('E1', { stats: { hp: 100, defense: 0, speed: 50 } }),
      ]);
      const sWin = stepCombatSimulation(sWin0, 5000, { forceCritical: false, forceBlock: false }).session;
      assertEqual(sWin.phase, 'finished', 'victory phase finished');
      assertEqual(sWin.battleOutcome, 'victory', 'outcome victory');
      assertEqual(sWin.actionController.isActionLocked, false, 'lock released on victory');
      assertEqual(sWin.terminalAtMs, 3200, 'stopped immediately at hit (no recovery wait)');
      assertEqual(
        sWin.events.filter((e) => e.type === 'BATTLE_FINISHED').length,
        1,
        'BATTLE_FINISHED emitted once'
      );

      // Defeat
      const sLose0 = createRunningSession(makeSinglePlayerSnapshot({ hp: 50, defense: 0, speed: 50 }), [
        makeEnemy('E1', { stats: { attack: 500, speed: 100 } }),
      ]);
      const sLose = stepCombatSimulation(sLose0, 5000, { forceCritical: false, forceBlock: false }).session;
      assertEqual(sLose.phase, 'finished', 'defeat phase finished');
      assertEqual(sLose.battleOutcome, 'defeat', 'outcome defeat');
      assertEqual(checkBattleOutcome(sLose), 'defeat', 'checkBattleOutcome agrees');
      return 'Victory stopped at 3200ms, Defeat detected cleanly, BATTLE_FINISHED emitted once';
    })
  );

  // TEST M — SESSION CLEANUP & STALE CALLBACK REJECTION
  results.push(
    runTest('TEST_M', 'Validation Test M — Session Cleanup & Disposal Guards', () => {
      const s0 = createRunningSession(makeSinglePlayerSnapshot({ speed: 100 }), [
        makeEnemy('E1', { stats: { hp: 2000, speed: 50 } }),
      ]);
      const driver = new CombatSimulationDriver(s0);
      driver.start();
      driver.dispose();
      assertTrue(driver.isDisposed(), 'driver marked disposed');
      assertEqual(driver.getSession().phase, 'disposed', 'session phase disposed');
      assertEqual(driver.getSession().actionController.isActionLocked, false, 'lock released');

      const disposedStep = stepCombatSimulation(disposeCombatSession(s0), 5000).session;
      assertEqual(disposedStep.events.length, s0.events.length, 'no events emitted after dispose');
      return 'Disposal stops loop, releases Action Lock, rejects stale steps';
    })
  );

  // TEST N — ALL TEAM SIZES (1v1..3v3), BOUNDED LOG, TARGET INVALIDATION & DB PROTECTION
  results.push(
    runTest('TEST_N', 'Additional — Team Sizes, Target Invalidation, Bounded Log & DB Protection', () => {
      // Target invalidation during windup (NO retargeting mid-swing!)
      const sWind = createRunningSession(makeSinglePlayerSnapshot({ speed: 100 }), [
        makeEnemy('E1', { stats: { hp: 1000, speed: 50 } }),
        makeEnemy('E2', { stats: { hp: 1000, speed: 50 } }),
      ]);
      let sInv = stepCombatSimulation(sWind, 3100, { forceCritical: false, forceBlock: false }).session;
      assertEqual(sInv.activeAction?.phase, 'windup', 'in windup with locked target');
      const lockedTargetId = sInv.activeAction!.targetBattleUnitId;
      const otherEnemyId = sInv.enemyUnits.find((u) => u.battleUnitId !== lockedTargetId)!.battleUnitId;
      sInv = setUnitCurrentHp(sInv, lockedTargetId, 0);
      sInv = stepCombatSimulation(sInv, 200, { forceCritical: false, forceBlock: false }).session;
      assertEqual(getCombatUnitById(sInv, otherEnemyId)!.currentHp, 1000, 'other enemy NOT hit by redirected swing');
      assertTrue(
        sInv.events.some((e) => e.type === 'ACTION_CANCELLED'),
        'ACTION_CANCELLED emitted on target invalidation'
      );

      // Verify all 9 team size combinations (1..3 vs 1..3)
      const fullSnap = createDevPrototypeSnapshot();
      const allEnemies = [makeEnemy('E1'), makeEnemy('E2'), makeEnemy('E3')];
      for (let pCount = 1; pCount <= 3; pCount += 1) {
        for (let eCount = 1; eCount <= 3; eCount += 1) {
          const snap = {
            ...fullSnap,
            members: fullSnap.members.slice(0, pCount),
            teamSlots: fullSnap.teamSlots.slice(0, pCount),
          };
          const session = createRunningSession(snap, allEnemies.slice(0, eCount));
          assertEqual(session.playerUnits.length, pCount, `P=${pCount}`);
          assertEqual(session.enemyUnits.length, eCount, `E=${eCount}`);
        }
      }

      // Bounded Combat Log (<= 100 entries)
      let sLong = createRunningSession(createDevPrototypeSnapshot(), [
        makeEnemy('E1', { stats: { hp: 50000, speed: 100 } }),
      ]);
      for (let i = 0; i < 600; i += 1) {
        sLong = stepCombatSimulation(sLong, 50, { forceCritical: false, forceBlock: false }).session;
      }
      assertTrue(
        sLong.events.length <= COMBAT_TIMING_CONFIG.maxCombatLogEntries,
        `log bounded <= ${COMBAT_TIMING_CONFIG.maxCombatLogEntries}`
      );

      // Authoritative Basic Attack skill definitions exist for deployed Batch 01 Riders
      const kuugaUnit = sLong.playerUnits.find((u) => u.riderId === 'heisei_01_kuuga')!;
      const agitoUnit = sLong.playerUnits.find((u) => u.riderId === 'heisei_02_agito')!;
      const ryukiUnit = sLong.playerUnits.find((u) => u.riderId === 'heisei_03_ryuki')!;
      const kuugaBasic = resolveBasicAttackDefinition(kuugaUnit);
      const agitoBasic = resolveBasicAttackDefinition(agitoUnit);
      const ryukiBasic = resolveBasicAttackDefinition(ryukiUnit);
      assertTrue(!kuugaBasic.isTemporaryFixture && kuugaBasic.skill?.skillName === 'Mighty Punch', 'Kuuga Mighty Punch resolved from Skill DB');
      assertTrue(!agitoBasic.isTemporaryFixture && agitoBasic.skill?.skillName === 'Ground Punch', 'Agito Ground Punch resolved from Skill DB');
      assertTrue(!ryukiBasic.isTemporaryFixture && ryukiBasic.skill?.skillName === 'Drag Saber', 'Ryuki Drag Saber resolved from Skill DB');

      // Invalid SPD rejected safely
      assertEqual(calculateActionIntervalMs(0), null, 'SPD 0 rejected');
      assertEqual(calculateActionIntervalMs(-10), null, 'SPD -10 rejected');
      assertEqual(calculateActionIntervalMs(Number.NaN), null, 'SPD NaN rejected');

      // Permanent DB integrity preserved
      assertTrue(validateRiderDatabase().valid, 'RIDER_DATABASE intact');
      assertEqual(RIDER_DATABASE.length, 20, '20 Heisei Riders intact');
      assertTrue(SKILL_DATABASE.length >= 40, 'At least 40 skills (Batch 01 + Batch 02) intact');

      return 'Target invalidation safe, all 9 team sizes OK, log bounded <=100, DB intact';
    })
  );

  const passed = results.filter((r) => r.passed).length;
  return {
    total: results.length,
    passed,
    failed: results.length - passed,
    results,
  };
}
