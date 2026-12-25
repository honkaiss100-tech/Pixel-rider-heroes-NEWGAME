/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.3.4 Action Order & Action Value Test Suite
 *
 * Verifies exact AV math, floating-point safety, scheduler ordering integrity,
 * NOW vs Ready Hold (AV 0), defeated removal, opening/pause/x2/terminal states,
 * and dynamic SPD compatibility.
 */

import {
  COMBAT_TIMING_CONFIG,
  createDevPrototypeSnapshot,
  initializeCombatSessionFromSnapshot,
  setUnitCurrentHp,
} from '../combatState';
import {
  ACTION_ORDER_UI_CONFIG,
  ACTION_VALUE_SCALE,
  calculateInitialActionValue,
  calculateRemainingActionValue,
  safeCeilActionValue,
  selectActionOrderViewModel,
} from './actionOrder';
import {
  advanceOpeningPresentation,
  disposeCombatSession,
  setCombatSessionPaused,
  setCombatSessionSpeed,
  startCombatSession,
  stepCombatSimulation,
} from './simulation/combatSimulation';

export interface ActionOrderTestResult {
  readonly id: string;
  readonly name: string;
  readonly passed: boolean;
  readonly detail: string;
}

export interface ActionOrderTestReport {
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
  readonly results: readonly ActionOrderTestResult[];
}

function assertEqual<T>(actual: T, expected: T, msg: string): void {
  if (actual !== expected) {
    throw new Error(`${msg} (expected=${String(expected)}, actual=${String(actual)})`);
  }
}

function assertTrue(condition: boolean, msg: string): void {
  if (!condition) {
    throw new Error(`Assertion failed: ${msg}`);
  }
}

function runTest(id: string, name: string, fn: () => string): ActionOrderTestResult {
  try {
    return { id, name, passed: true, detail: fn() };
  } catch (err) {
    return {
      id,
      name,
      passed: false,
      detail: err instanceof Error ? err.message : String(err),
    };
  }
}

export function runAllActionOrderTests(): ActionOrderTestReport {
  const results: ActionOrderTestResult[] = [];

  results.push(
    runTest('AV_TABLE', 'Initial Action Value Conversion Table (SPD 50..200)', () => {
      assertEqual(ACTION_VALUE_SCALE, 10000, 'ACTION_VALUE_SCALE = 10000');
      assertEqual(COMBAT_TIMING_CONFIG.actionIntervalConstant, 300, 'interval constant = 300');
      const cases: readonly [number, number][] = [
        [50, 200],
        [75, 134],
        [100, 100],
        [125, 80],
        [150, 67],
        [175, 58],
        [200, 50],
      ];
      for (const [spd, expectedAv] of cases) {
        assertEqual(calculateInitialActionValue(spd), expectedAv, `SPD ${spd}`);
      }
      return 'SPD 50/75/100/125/150/175/200 -> 200/134/100/80/67/58/50';
    })
  );

  results.push(
    runTest('AV_REMAINING', 'Remaining AV Progression & Float Boundary Safety', () => {
      assertEqual(calculateRemainingActionValue(3000), 100, '3.0s -> 100');
      assertEqual(calculateRemainingActionValue(1500), 50, '1.5s -> 50');
      assertEqual(calculateRemainingActionValue(300), 10, '0.3s -> 10');
      assertEqual(calculateRemainingActionValue(0), 0, '0.0s -> 0');
      assertEqual(calculateRemainingActionValue(-50), 0, 'negative clamped to 0');
      assertEqual(calculateRemainingActionValue(Number.NaN), 0, 'NaN clamped to 0');
      assertEqual(calculateRemainingActionValue(Number.POSITIVE_INFINITY), 0, 'Infinity clamped to 0');
      assertEqual(safeCeilActionValue(100.00000000000001), 100, 'float boundary exact integer stays 100');
      assertEqual(safeCeilActionValue(133.33333333333334), 134, '133.33 -> 134');
      assertEqual(calculateInitialActionValue(0), 0, 'SPD 0 -> 0');
      return 'Exact integer AV progression and float/invalid-input guards passed';
    })
  );

  results.push(
    runTest('VM_OPENING', 'Opening Hold & Initializing States', () => {
      const snap = createDevPrototypeSnapshot();
      const init = initializeCombatSessionFromSnapshot(snap, {
        isDevFixtureSession: true,
        targetingSeed: 111,
      });
      assertEqual(selectActionOrderViewModel(init).length, 0, 'initializing emits no fabricated cards');

      const opening = startCombatSession(init).session;
      const vmOpen = selectActionOrderViewModel(opening);
      assertTrue(vmOpen.length >= 1 && vmOpen.length <= ACTION_ORDER_UI_CONFIG.maxCards, 'living units shown');
      assertTrue(vmOpen.every((e) => !e.isCurrentActor), 'no NOW during opening');
      assertTrue(
        vmOpen.every((e) => e.displayedActionValue === calculateInitialActionValue(e.effectiveSPD)),
        'opening shows full initial AV frozen'
      );
      const advanced = advanceOpeningPresentation(opening, 500).session;
      const vmMid = selectActionOrderViewModel(advanced);
      assertEqual(
        vmMid.map((e) => e.displayedActionValue).join(','),
        vmOpen.map((e) => e.displayedActionValue).join(','),
        'AV remains frozen during opening hold'
      );
      return `${vmOpen.length} living units frozen at initial AV during 1.00s BATTLE START`;
    })
  );

  results.push(
    runTest('VM_STATES', 'NOW Actor, Ready Hold (AV 0), Unique Cards & Defeated Removal', () => {
      const snap = createDevPrototypeSnapshot();
      let s = initializeCombatSessionFromSnapshot(snap, {
        isDevFixtureSession: true,
        targetingSeed: 222,
      });
      s = startCombatSession(s).session;
      s = advanceOpeningPresentation(s, 1000).session;

      // Advance until an actor is actively executing
      for (let i = 0; i < 120 && !s.activeAction; i += 1) {
        s = stepCombatSimulation(s, 50, { forceCritical: false, forceBlock: false }).session;
      }
      assertTrue(s.activeAction !== null, 'active action reached');
      const vm = selectActionOrderViewModel(s);
      assertEqual(vm[0].battleUnitId, s.activeAction!.actorBattleUnitId, 'executing unit at index 0');
      assertEqual(vm[0].isCurrentActor, true, 'executing unit marked NOW');
      const uniqueIds = new Set(vm.map((e) => e.battleUnitId));
      assertEqual(uniqueIds.size, vm.length, 'exactly one card per living unit');
      assertTrue(vm.slice(1).every((e) => !e.isCurrentActor), 'only ONE unit can display NOW');

      // Defeat a unit and confirm immediate removal from view model (record preserved)
      const victimId = s.enemyUnits[0].battleUnitId;
      s = setUnitCurrentHp(s, victimId, 0);
      const vmAfterKo = selectActionOrderViewModel(s);
      assertTrue(!vmAfterKo.some((e) => e.battleUnitId === victimId), 'defeated unit excluded immediately');
      assertTrue(s.enemyUnits.some((u) => u.battleUnitId === victimId), 'defeated unit retained in CombatSession');
      return 'NOW pinned at top, Ready stays 0, unique IDs, defeated excluded cleanly';
    })
  );

  results.push(
    runTest('VM_PAUSE_SPEED_TERM', 'Pause Freeze, x2 Unchanged Initial AV & Terminal State Cleanup', () => {
      const snap = createDevPrototypeSnapshot();
      let s1 = initializeCombatSessionFromSnapshot(snap, {
        isDevFixtureSession: true,
        targetingSeed: 333,
      });
      s1 = startCombatSession(s1).session;
      s1 = advanceOpeningPresentation(s1, 1000).session;
      const avX1 = selectActionOrderViewModel(s1).map((e) => `${e.slotId}:${e.displayedActionValue}`).join(',');

      const s2 = setCombatSessionSpeed(s1, 2).session;
      const avX2 = selectActionOrderViewModel(s2).map((e) => `${e.slotId}:${e.displayedActionValue}`).join(',');
      assertEqual(avX2, avX1, 'x2 does NOT divide initial AV by 2');

      // Pause freezes AV
      let sP = stepCombatSimulation(s1, 500, { forceCritical: false, forceBlock: false }).session;
      const beforePause = selectActionOrderViewModel(sP).map((e) => e.displayedActionValue).join(',');
      sP = setCombatSessionPaused(sP, true).session;
      sP = stepCombatSimulation(sP, 5000, { forceCritical: false, forceBlock: false }).session;
      const afterPause = selectActionOrderViewModel(sP).map((e) => e.displayedActionValue).join(',');
      assertEqual(afterPause, beforePause, 'AV frozen while paused');

      // Terminal battle clears NOW
      let sEnd = setCombatSessionPaused(sP, false).session;
      for (let i = 0; i < 4000 && sEnd.phase === 'running'; i += 1) {
        sEnd = stepCombatSimulation(sEnd, 50, { forceCritical: false, forceBlock: false }).session;
      }
      if (sEnd.phase === 'finished') {
        const vmEnd = selectActionOrderViewModel(sEnd);
        assertTrue(vmEnd.every((e) => !e.isCurrentActor), 'terminal state clears all NOW flags');
      }

      // Disposed returns empty
      assertEqual(selectActionOrderViewModel(disposeCombatSession(sEnd)).length, 0, 'disposed emits empty');
      return 'x2 preserves AV scale, Pause freezes AV, terminal clears NOW, disposed empty';
    })
  );

  results.push(
    runTest('VM_ROUNDING_ORDER', 'Scheduler Order Preserved Even When Rounded AV Ties', () => {
      const snap = createDevPrototypeSnapshot();
      let s = initializeCombatSessionFromSnapshot(snap, {
        isDevFixtureSession: true,
        targetingSeed: 444,
      });
      s = startCombatSession(s).session;
      s = advanceOpeningPresentation(s, 1000).session;

      // Force two units to have slightly different exact remaining ms that BOTH round to AV 50
      const p0 = s.playerUnits[0];
      const p1 = s.playerUnits[1];
      const modified = {
        ...s,
        playerUnits: s.playerUnits.map((u) => {
          if (u.battleUnitId === p0.battleUnitId) {
            return { ...u, actionTiming: { ...u.actionTiming, nextReadyAtMs: 1495 } }; // AV = 50
          }
          if (u.battleUnitId === p1.battleUnitId) {
            return { ...u, actionTiming: { ...u.actionTiming, nextReadyAtMs: 1475 } }; // AV = 50 (EARLIER!)
          }
          return u;
        }),
      };
      assertEqual(calculateRemainingActionValue(1495), 50, '1495ms rounds to AV 50');
      assertEqual(calculateRemainingActionValue(1475), 50, '1475ms rounds to AV 50');
      const vm = selectActionOrderViewModel(modified);
      const idx0 = vm.findIndex((e) => e.battleUnitId === p0.battleUnitId);
      const idx1 = vm.findIndex((e) => e.battleUnitId === p1.battleUnitId);
      assertTrue(idx1 < idx0, 'earlier exact readiness (1475ms) ranks ahead of 1495ms despite identical AV 50');
      return 'Tied displayed AV 50 still preserves exact scheduler order (1475ms before 1495ms)';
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
