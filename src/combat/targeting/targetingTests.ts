/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.3.3-A Advanced Targeting Validation Suite
 *
 * Covers Validation Tests A through S plus comprehensive Edge Cases (§§45–64).
 * Uses isolated fixtures and deterministic seeded RNG streams.
 * Does NOT modify permanent Rider/Skill databases or player saves.
 */

import {
  COMBAT_TIMING_CONFIG,
  createDevPrototypeSnapshot,
  getCombatUnitById,
  initializeCombatSessionFromSnapshot,
  setUnitCurrentHp,
} from '../../combatState';
import { createFixedRandomSource, createSeededRandomSource } from '../damage/criticalBlockResolver';
import {
  advanceOpeningPresentation,
  checkBattleOutcome,
  disposeCombatSession,
  setCombatSessionPaused,
  setCombatSessionSpeed,
  startCombatSession,
  stepCombatSimulation,
} from '../simulation/combatSimulation';
import { TARGETING_CONFIG, createStatefulSeededRng } from './targetingConfig';
import {
  calculateEffectiveTargetWeight,
  computeExactInclusionProbabilities,
  computeFirstSelectionProbabilities,
  resolvePrimaryAndSplashTargets,
  resolveTarget,
  selectWeightedTarget,
  validateLockedTargetAtHitTime,
} from './targetResolver';
import type {
  AggroModifierReference,
  FocusTargetReference,
  ReadonlyTargetingCombatState,
  TargetResolutionRequest,
  TargetingConfig,
  TargetingUnitSnapshot,
  TauntTargetingReference,
} from './targetingTypes';
import { DEFAULT_BASIC_ATTACK_TARGETING_CONFIG } from './targetingTypes';

export interface TargetingTestCaseResult {
  readonly id: string;
  readonly name: string;
  readonly passed: boolean;
  readonly detail: string;
}

export interface TargetingTestSuiteReport {
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
  readonly results: readonly TargetingTestCaseResult[];
}

function assertTrue(condition: boolean, message: string): void {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  if (actual !== expected) {
    throw new Error(`${message} (expected=${String(expected)}, actual=${String(actual)})`);
  }
}

function assertApprox(actual: number, expected: number, tolerance: number, message: string): void {
  if (Math.abs(actual - expected) > tolerance) {
    throw new Error(
      `${message} (expected=${expected.toFixed(4)}±${tolerance}, actual=${actual.toFixed(4)})`
    );
  }
}

function makeUnit(
  battleUnitId: string,
  side: 'player' | 'enemy',
  position: 'front' | 'rearUpper' | 'rearLower',
  overrides?: Partial<TargetingUnitSnapshot>
): TargetingUnitSnapshot {
  const slotId =
    side === 'player'
      ? position === 'front'
        ? 'P1'
        : position === 'rearUpper'
          ? 'P2'
          : 'P3'
      : position === 'front'
        ? 'E1'
        : position === 'rearUpper'
          ? 'E2'
          : 'E3';
  return {
    battleUnitId,
    combatSessionId: 'test_session_01',
    side,
    position,
    slotId,
    displayName: battleUnitId,
    classId: 'DPS',
    lifeState: 'alive',
    currentHp: 1000,
    maxHp: 1000,
    effectiveStats: { attack: 200, defense: 100, speed: 100 },
    ...overrides,
  };
}

function makeFixtureState(
  enemies: TargetingUnitSnapshot[],
  players?: TargetingUnitSnapshot[],
  sessionId = 'test_session_01'
): ReadonlyTargetingCombatState {
  return {
    sessionId,
    phase: 'running',
    playerUnits: players ?? [makeUnit('P1', 'player', 'front', { combatSessionId: sessionId })],
    enemyUnits: enemies.map((e) => ({
      ...e,
      combatSessionId: e.combatSessionId ?? sessionId,
    })),
  };
}

function runTest(
  id: string,
  name: string,
  fn: () => string
): TargetingTestCaseResult {
  try {
    const detail = fn();
    return { id, name, passed: true, detail };
  } catch (err) {
    return {
      id,
      name,
      passed: false,
      detail: err instanceof Error ? err.message : String(err),
    };
  }
}

function runStatisticalDistribution(
  state: ReadonlyTargetingCombatState,
  trials: number,
  seed: number,
  config: TargetingConfig = DEFAULT_BASIC_ATTACK_TARGETING_CONFIG,
  extras?: Partial<TargetResolutionRequest>
): { first: Record<string, number>; inclusion: Record<string, number>; duplicates: number; invalid: number } {
  const rng = createStatefulSeededRng(seed);
  const first: Record<string, number> = {};
  const inclusion: Record<string, number> = {};
  let duplicates = 0;
  let invalid = 0;
  for (let i = 0; i < trials; i += 1) {
    const res = resolveTarget({
      combatSessionId: state.sessionId,
      actorBattleUnitId: state.playerUnits[0].battleUnitId,
      skillId: 'basic_attack',
      targetingConfig: config,
      combatState: state,
      randomSource: rng,
      ...extras,
    });
    if (!res.success || !res.primaryTargetId) {
      invalid += 1;
      continue;
    }
    first[res.primaryTargetId] = (first[res.primaryTargetId] ?? 0) + 1;
    const seen = new Set<string>();
    for (const id of res.targetIds) {
      if (seen.has(id)) duplicates += 1;
      seen.add(id);
      inclusion[id] = (inclusion[id] ?? 0) + 1;
    }
  }
  return { first, inclusion, duplicates, invalid };
}

export function runAllTargetingTests(): TargetingTestSuiteReport {
  const results: TargetingTestCaseResult[] = [];

  // TEST A — Full Formation (60% / 20% / 20%)
  results.push(
    runTest('TEST_A', 'Validation Test A — Full Formation (60/20/20)', () => {
      const state = makeFixtureState([
        makeUnit('E1', 'enemy', 'front'),
        makeUnit('E2', 'enemy', 'rearUpper'),
        makeUnit('E3', 'enemy', 'rearLower'),
      ]);
      // Exact boundary rolls: [0..0.6) -> E1, [0.6..0.8) -> E2, [0.8..1.0) -> E3
      const r1 = resolveTarget({
        combatSessionId: state.sessionId,
        actorBattleUnitId: 'P1',
        skillId: 'basic',
        targetingConfig: DEFAULT_BASIC_ATTACK_TARGETING_CONFIG,
        combatState: state,
        randomSource: createFixedRandomSource(0.5999),
      });
      const r2 = resolveTarget({
        combatSessionId: state.sessionId,
        actorBattleUnitId: 'P1',
        skillId: 'basic',
        targetingConfig: DEFAULT_BASIC_ATTACK_TARGETING_CONFIG,
        combatState: state,
        randomSource: createFixedRandomSource(0.6),
      });
      const r3 = resolveTarget({
        combatSessionId: state.sessionId,
        actorBattleUnitId: 'P1',
        skillId: 'basic',
        targetingConfig: DEFAULT_BASIC_ATTACK_TARGETING_CONFIG,
        combatState: state,
        randomSource: createFixedRandomSource(0.8),
      });
      assertEqual(r1.primaryTargetId, 'E1', 'boundary 0.5999 -> E1');
      assertEqual(r2.primaryTargetId, 'E2', 'boundary 0.6000 -> E2');
      assertEqual(r3.primaryTargetId, 'E3', 'boundary 0.8000 -> E3');

      const stats = runStatisticalDistribution(state, 5000, 1001);
      assertEqual(stats.invalid, 0, 'no invalid selections');
      const p1 = (stats.first.E1 ?? 0) / 5000;
      const p2 = (stats.first.E2 ?? 0) / 5000;
      const p3 = (stats.first.E3 ?? 0) / 5000;
      assertApprox(p1, 0.6, 0.03, 'E1 ~60%');
      assertApprox(p2, 0.2, 0.03, 'E2 ~20%');
      assertApprox(p3, 0.2, 0.03, 'E3 ~20%');
      return `Observed 5k trials: E1=${(p1 * 100).toFixed(1)}% / E2=${(p2 * 100).toFixed(1)}% / E3=${(p3 * 100).toFixed(1)}%`;
    })
  );

  // TEST B — Defeated Front (0% / 50% / 50%)
  results.push(
    runTest('TEST_B', 'Validation Test B — Defeated Front (0/50/50)', () => {
      const state = makeFixtureState([
        makeUnit('E1', 'enemy', 'front', { lifeState: 'defeated', currentHp: 0 }),
        makeUnit('E2', 'enemy', 'rearUpper'),
        makeUnit('E3', 'enemy', 'rearLower'),
      ]);
      const stats = runStatisticalDistribution(state, 4000, 2002);
      assertEqual(stats.first.E1 ?? 0, 0, 'defeated E1 never selected');
      const p2 = (stats.first.E2 ?? 0) / 4000;
      const p3 = (stats.first.E3 ?? 0) / 4000;
      assertApprox(p2, 0.5, 0.03, 'E2 ~50%');
      assertApprox(p3, 0.5, 0.03, 'E3 ~50%');
      assertEqual(state.enemyUnits[1].position, 'rearUpper', 'E2 position preserved');
      assertEqual(state.enemyUnits[2].position, 'rearLower', 'E3 position preserved');
      return `E1=0, E2=${(p2 * 100).toFixed(1)}%, E3=${(p3 * 100).toFixed(1)}% (positions intact)`;
    })
  );

  // TEST C — Two Remaining Units (75% / 25% both defeated & empty)
  results.push(
    runTest('TEST_C', 'Validation Test C — Two Remaining Units (75/25)', () => {
      const sDefeated = makeFixtureState([
        makeUnit('E1', 'enemy', 'front'),
        makeUnit('E2', 'enemy', 'rearUpper', { lifeState: 'defeated', currentHp: 0 }),
        makeUnit('E3', 'enemy', 'rearLower'),
      ]);
      const d1 = runStatisticalDistribution(sDefeated, 4000, 3003);
      assertEqual(d1.first.E2 ?? 0, 0, 'E2 defeated excluded');
      assertApprox((d1.first.E1 ?? 0) / 4000, 0.75, 0.03, 'E1 ~75%');
      assertApprox((d1.first.E3 ?? 0) / 4000, 0.25, 0.03, 'E3 ~25%');

      const sEmpty = makeFixtureState([
        makeUnit('E1', 'enemy', 'front'),
        makeUnit('E2', 'enemy', 'rearUpper'),
      ]);
      const d2 = runStatisticalDistribution(sEmpty, 4000, 3004);
      assertApprox((d2.first.E1 ?? 0) / 4000, 0.75, 0.03, 'E1 ~75% with empty E3');
      assertApprox((d2.first.E2 ?? 0) / 4000, 0.25, 0.03, 'E2 ~25% with empty E3');
      return 'Defeated E2 & empty E3 both dynamically resolve to 75% / 25%';
    })
  );

  // TEST D — One Remaining Unit (100%)
  results.push(
    runTest('TEST_D', 'Validation Test D — One Remaining Unit (100%)', () => {
      for (const pos of ['front', 'rearUpper', 'rearLower'] as const) {
        const state = makeFixtureState([makeUnit('ONLY', 'enemy', pos)]);
        const res = resolveTarget({
          combatSessionId: state.sessionId,
          actorBattleUnitId: 'P1',
          skillId: 'basic',
          targetingConfig: DEFAULT_BASIC_ATTACK_TARGETING_CONFIG,
          combatState: state,
        });
        assertTrue(res.success && res.primaryTargetId === 'ONLY', `${pos} sole target selected`);
        assertEqual(res.consumedRngRolls, 0, 'sole target requires 0 RNG rolls');
        assertEqual(
          res.candidates.find((c) => c.battleUnitId === 'ONLY')?.firstSelectionProbability,
          1,
          'sole target probability is 100%'
        );
      }
      return 'Front, Rear Upper, and Rear Lower sole targets all resolve at 100% (0 RNG)';
    })
  );

  // TEST E — Class Independence (Tank / DPS / Support all 300 in front)
  results.push(
    runTest('TEST_E', 'Validation Test E — Class Independence (No Hidden Aggro)', () => {
      assertEqual(TARGETING_CONFIG.classBasedAggroEnabled, false, 'class aggro disabled');
      const state = makeFixtureState([
        makeUnit('E1', 'enemy', 'front', { classId: 'TANK' }),
        makeUnit('E2', 'enemy', 'rearUpper', { classId: 'DPS' }),
        makeUnit('E3', 'enemy', 'rearLower', { classId: 'SUPPORT' }),
      ]);
      const resA = resolveTarget({
        combatSessionId: state.sessionId,
        actorBattleUnitId: 'P1',
        skillId: 'basic',
        targetingConfig: DEFAULT_BASIC_ATTACK_TARGETING_CONFIG,
        combatState: state,
      });
      const stateSwapped = makeFixtureState([
        makeUnit('E1', 'enemy', 'front', { classId: 'SUPPORT' }),
        makeUnit('E2', 'enemy', 'rearUpper', { classId: 'TANK' }),
        makeUnit('E3', 'enemy', 'rearLower', { classId: 'DPS' }),
      ]);
      const resB = resolveTarget({
        combatSessionId: stateSwapped.sessionId,
        actorBattleUnitId: 'P1',
        skillId: 'basic',
        targetingConfig: DEFAULT_BASIC_ATTACK_TARGETING_CONFIG,
        combatState: stateSwapped,
      });
      assertEqual(resA.candidateWeights.join(','), '300,100,100', 'Tank in front = 300');
      assertEqual(resB.candidateWeights.join(','), '300,100,100', 'Support in front / Tank rear = 300/100/100');
      return 'Tank, DPS, and Support all share identical 300 / 100 / 100 position weights';
    })
  );

  // TEST F — Valid Taunt (100% forced primary target)
  results.push(
    runTest('TEST_F', 'Validation Test F — Valid Taunt Override (100%)', () => {
      const state = makeFixtureState([
        makeUnit('E1', 'enemy', 'front'),
        makeUnit('E2', 'enemy', 'rearUpper'),
        makeUnit('E3', 'enemy', 'rearLower'),
      ]);
      const taunt: TauntTargetingReference = {
        statusInstanceId: 'taunt_e3',
        affectedBattleUnitId: 'P1',
        sourceBattleUnitId: 'E3',
        appliedAtMs: 1000,
        applicationSequence: 1,
      };
      const stats = runStatisticalDistribution(state, 500, 6006, DEFAULT_BASIC_ATTACK_TARGETING_CONFIG, {
        tauntReferences: [taunt],
      });
      assertEqual(stats.first.E3, 500, 'E3 forced 500/500 times');
      assertEqual(stats.first.E1 ?? 0, 0, 'E1 never selected while taunted by E3');
      // Another unaffected actor is NOT forced
      const otherActorState = makeFixtureState(
        [...state.enemyUnits],
        [makeUnit('P1', 'player', 'front'), makeUnit('P2', 'player', 'rearUpper')]
      );
      const unaffectedRes = resolveTarget({
        combatSessionId: otherActorState.sessionId,
        actorBattleUnitId: 'P2',
        skillId: 'basic',
        targetingConfig: DEFAULT_BASIC_ATTACK_TARGETING_CONFIG,
        combatState: otherActorState,
        tauntReferences: [taunt],
        randomSource: createFixedRandomSource(0.1),
      });
      assertEqual(unaffectedRes.primaryTargetId, 'E1', 'unaffected actor uses normal targeting');
      return 'Valid Taunt forced E3 500/500 (100%); unaffected ally remained normal';
    })
  );

  // TEST G — Invalid Taunt Handling
  results.push(
    runTest('TEST_G', 'Validation Test G — Invalid Taunt Ignored Safely', () => {
      const state = makeFixtureState([
        makeUnit('E1', 'enemy', 'front'),
        makeUnit('E2', 'enemy', 'rearUpper', { lifeState: 'defeated', currentHp: 0 }),
        makeUnit('E3', 'enemy', 'rearLower'),
      ]);
      const badTaunts: TauntTargetingReference[] = [
        { statusInstanceId: 't_dead', affectedBattleUnitId: 'P1', sourceBattleUnitId: 'E2', appliedAtMs: 5000, applicationSequence: 4 },
        { statusInstanceId: 't_missing', affectedBattleUnitId: 'P1', sourceBattleUnitId: 'GHOST', appliedAtMs: 4000, applicationSequence: 3 },
        { statusInstanceId: 't_session', affectedBattleUnitId: 'P1', sourceBattleUnitId: 'E3', appliedAtMs: 3000, applicationSequence: 2, combatSessionId: 'other_session' },
        { statusInstanceId: 't_invalid', affectedBattleUnitId: 'P1', sourceBattleUnitId: 'E3', appliedAtMs: 2000, applicationSequence: 1, isValid: false },
      ];
      const res = resolveTarget({
        combatSessionId: state.sessionId,
        actorBattleUnitId: 'P1',
        skillId: 'basic',
        targetingConfig: DEFAULT_BASIC_ATTACK_TARGETING_CONFIG,
        combatState: state,
        tauntReferences: badTaunts,
        randomSource: createFixedRandomSource(0.1),
      });
      assertTrue(res.success && res.primaryTargetId === 'E1', 'fell back to normal targeting');
      assertEqual(res.overrideSource, undefined, 'no taunt override applied');

      // Taunt outside strict scope is ignored
      const scopeRes = resolveTarget({
        combatSessionId: state.sessionId,
        actorBattleUnitId: 'P1',
        skillId: 'rear_only',
        targetingConfig: { ...DEFAULT_BASIC_ATTACK_TARGETING_CONFIG, targetScope: 'rear', scopeMode: 'strict' },
        combatState: state,
        tauntReferences: [
          { statusInstanceId: 't_front', affectedBattleUnitId: 'P1', sourceBattleUnitId: 'E1', appliedAtMs: 9000, applicationSequence: 9 },
        ],
      });
      assertEqual(scopeRes.primaryTargetId, 'E3', 'strict rear scope rejects front Taunt source');
      return 'Dead, missing, wrong-session, invalid, and out-of-scope Taunts ignored cleanly';
    })
  );

  // TEST H — Ignore Taunt Metadata
  results.push(
    runTest('TEST_H', 'Validation Test H — Ignore Taunt Metadata', () => {
      const state = makeFixtureState([
        makeUnit('E1', 'enemy', 'front', { effectiveStats: { attack: 100, defense: 100, speed: 100 } }),
        makeUnit('E2', 'enemy', 'rearUpper', { effectiveStats: { attack: 150, defense: 100, speed: 100 } }),
        makeUnit('E3', 'enemy', 'rearLower', { effectiveStats: { attack: 400, defense: 100, speed: 100 } }),
      ]);
      const taunt: TauntTargetingReference = {
        statusInstanceId: 't1',
        affectedBattleUnitId: 'P1',
        sourceBattleUnitId: 'E1',
        appliedAtMs: 1000,
        applicationSequence: 1,
      };
      const ignored = resolveTarget({
        combatSessionId: state.sessionId,
        actorBattleUnitId: 'P1',
        skillId: 'snipe',
        targetingConfig: { ...DEFAULT_BASIC_ATTACK_TARGETING_CONFIG, targetRule: 'highest_atk', ignoreTaunt: true },
        combatState: state,
        tauntReferences: [taunt],
      });
      assertEqual(ignored.primaryTargetId, 'E3', 'ignoreTaunt=true hits highest ATK E3');
      const enforced = resolveTarget({
        combatSessionId: state.sessionId,
        actorBattleUnitId: 'P1',
        skillId: 'snipe',
        targetingConfig: { ...DEFAULT_BASIC_ATTACK_TARGETING_CONFIG, targetRule: 'highest_atk', ignoreTaunt: false },
        combatState: state,
        tauntReferences: [taunt],
      });
      assertEqual(enforced.primaryTargetId, 'E1', 'ignoreTaunt=false hits Taunt E1');
      return 'ignoreTaunt=true -> E3 (Highest ATK); ignoreTaunt=false -> E1 (Taunt)';
    })
  );

  // TEST I — Multiple Taunts (Latest Valid Taunt Wins)
  results.push(
    runTest('TEST_I', 'Validation Test I — Multiple Taunts (Latest Valid Wins)', () => {
      const state = makeFixtureState([
        makeUnit('E1', 'enemy', 'front'),
        makeUnit('E2', 'enemy', 'rearUpper'),
        makeUnit('E3', 'enemy', 'rearLower'),
      ]);
      const tA: TauntTargetingReference = { statusInstanceId: 'tA', affectedBattleUnitId: 'P1', sourceBattleUnitId: 'E1', appliedAtMs: 3000, applicationSequence: 1 };
      const tB: TauntTargetingReference = { statusInstanceId: 'tB', affectedBattleUnitId: 'P1', sourceBattleUnitId: 'E3', appliedAtMs: 5000, applicationSequence: 2 };
      const r1 = resolveTarget({
        combatSessionId: state.sessionId,
        actorBattleUnitId: 'P1',
        skillId: 'basic',
        targetingConfig: DEFAULT_BASIC_ATTACK_TARGETING_CONFIG,
        combatState: state,
        tauntReferences: [tA, tB],
      });
      assertEqual(r1.primaryTargetId, 'E3', 'newest Taunt B wins');
      const r2 = resolveTarget({
        combatSessionId: state.sessionId,
        actorBattleUnitId: 'P1',
        skillId: 'basic',
        targetingConfig: DEFAULT_BASIC_ATTACK_TARGETING_CONFIG,
        combatState: state,
        tauntReferences: [tA, { ...tB, isValid: false }],
      });
      assertEqual(r2.primaryTargetId, 'E1', 'falls back to valid older Taunt A');
      const r3 = resolveTarget({
        combatSessionId: state.sessionId,
        actorBattleUnitId: 'P1',
        skillId: 'basic',
        targetingConfig: DEFAULT_BASIC_ATTACK_TARGETING_CONFIG,
        combatState: state,
        tauntReferences: [{ ...tA, isValid: false }, { ...tB, isValid: false }],
        randomSource: createFixedRandomSource(0.7),
      });
      assertEqual(r3.primaryTargetId, 'E2', 'both invalid -> normal weighted selection');
      return 'Latest valid Taunt B -> fallback A -> normal targeting verified';
    })
  );

  // TEST J — Multi-Target Uniqueness & Inclusion Probability (90/55/55)
  results.push(
    runTest('TEST_J', 'Validation Test J — Multi-Target Uniqueness & 90/55/55 Inclusion', () => {
      const state = makeFixtureState([
        makeUnit('E1', 'enemy', 'front'),
        makeUnit('E2', 'enemy', 'rearUpper'),
        makeUnit('E3', 'enemy', 'rearLower'),
      ]);
      const doubleCfg: TargetingConfig = { ...DEFAULT_BASIC_ATTACK_TARGETING_CONFIG, targetCount: 2 };
      const incl = computeExactInclusionProbabilities(
        [
          { battleUnitId: 'E1', effectiveWeight: 300 },
          { battleUnitId: 'E2', effectiveWeight: 100 },
          { battleUnitId: 'E3', effectiveWeight: 100 },
        ],
        2
      );
      assertApprox(incl.get('E1')!, 0.9, 1e-6, 'exact inclusion E1=90%');
      assertApprox(incl.get('E2')!, 0.55, 1e-6, 'exact inclusion E2=55%');
      assertApprox(incl.get('E3')!, 0.55, 1e-6, 'exact inclusion E3=55%');

      const stats = runStatisticalDistribution(state, 5000, 7777, doubleCfg);
      assertEqual(stats.duplicates, 0, 'zero duplicate targets across 5000 trials');
      assertApprox((stats.inclusion.E1 ?? 0) / 5000, 0.9, 0.03, 'observed E1 inclusion ~90%');
      assertApprox((stats.inclusion.E2 ?? 0) / 5000, 0.55, 0.03, 'observed E2 inclusion ~55%');
      assertApprox((stats.inclusion.E3 ?? 0) / 5000, 0.55, 0.03, 'observed E3 inclusion ~55%');

      // Request 3 when only 2 eligible -> returns exactly 2
      const twoOnly = makeFixtureState([
        makeUnit('E1', 'enemy', 'front'),
        makeUnit('E2', 'enemy', 'rearUpper'),
      ]);
      const r3of2 = resolveTarget({
        combatSessionId: twoOnly.sessionId,
        actorBattleUnitId: 'P1',
        skillId: 'triple',
        targetingConfig: { ...DEFAULT_BASIC_ATTACK_TARGETING_CONFIG, targetCount: 3 },
        combatState: twoOnly,
      });
      assertEqual(r3of2.targetIds.length, 2, 'triple on 2 alive returns 2 unique targets');
      return `0 duplicates; Inclusion E1=${(((stats.inclusion.E1 ?? 0) / 5000) * 100).toFixed(1)}% E2=${(((stats.inclusion.E2 ?? 0) / 5000) * 100).toFixed(1)}% E3=${(((stats.inclusion.E3 ?? 0) / 5000) * 100).toFixed(1)}%`;
    })
  );

  // TEST K — Multi-Target With Taunt (E3 primary, secondary 75/25)
  results.push(
    runTest('TEST_K', 'Validation Test K — Multi-Target With Taunt (E3 + 75/25)', () => {
      const state = makeFixtureState([
        makeUnit('E1', 'enemy', 'front'),
        makeUnit('E2', 'enemy', 'rearUpper'),
        makeUnit('E3', 'enemy', 'rearLower'),
      ]);
      const taunt: TauntTargetingReference = { statusInstanceId: 't_e3', affectedBattleUnitId: 'P1', sourceBattleUnitId: 'E3', appliedAtMs: 1000, applicationSequence: 1 };
      const rng = createStatefulSeededRng(8080);
      let secE1 = 0;
      let secE2 = 0;
      for (let i = 0; i < 4000; i += 1) {
        const res = resolveTarget({
          combatSessionId: state.sessionId,
          actorBattleUnitId: 'P1',
          skillId: 'double',
          targetingConfig: { ...DEFAULT_BASIC_ATTACK_TARGETING_CONFIG, targetCount: 2 },
          combatState: state,
          tauntReferences: [taunt],
          randomSource: rng,
        });
        assertEqual(res.targetIds.length, 2, 'still 2 targets');
        assertEqual(res.targetIds[0], 'E3', 'primary is Taunt E3');
        assertTrue(res.targetIds[0] !== res.targetIds[1], 'no duplicate E3');
        if (res.targetIds[1] === 'E1') secE1 += 1;
        if (res.targetIds[1] === 'E2') secE2 += 1;
      }
      assertApprox(secE1 / 4000, 0.75, 0.03, 'secondary E1 ~75%');
      assertApprox(secE2 / 4000, 0.25, 0.03, 'secondary E2 ~25%');
      return `Primary=E3 100%, Secondary E1=${((secE1 / 4000) * 100).toFixed(1)}% / E2=${((secE2 / 4000) * 100).toFixed(1)}%`;
    })
  );

  // TEST L — All Targets (AoE bypasses Taunt & 0 RNG) + Primary/Splash foundation
  results.push(
    runTest('TEST_L', 'Validation Test L — All Targets & Primary+Splash', () => {
      const state = makeFixtureState([
        makeUnit('E1', 'enemy', 'front'),
        makeUnit('E2', 'enemy', 'rearUpper'),
        makeUnit('E3', 'enemy', 'rearLower'),
      ]);
      const taunt: TauntTargetingReference = { statusInstanceId: 't1', affectedBattleUnitId: 'P1', sourceBattleUnitId: 'E1', appliedAtMs: 1000, applicationSequence: 1 };
      const aoe = resolveTarget({
        combatSessionId: state.sessionId,
        actorBattleUnitId: 'P1',
        skillId: 'aoe',
        targetingConfig: { ...DEFAULT_BASIC_ATTACK_TARGETING_CONFIG, targetCount: 'all' },
        combatState: state,
        tauntReferences: [taunt],
      });
      assertEqual(aoe.targetIds.join(','), 'E1,E2,E3', 'all enemies hit despite Taunt');
      assertEqual(aoe.consumedRngRolls, 0, 'AoE consumes 0 RNG rolls');

      // Primary + Splash (e.g. Ryuki Dragon Rider Kick pattern)
      const splash = resolvePrimaryAndSplashTargets({
        combatSessionId: state.sessionId,
        actorBattleUnitId: 'P1',
        skillId: 'dragon_rider_kick',
        targetingConfig: DEFAULT_BASIC_ATTACK_TARGETING_CONFIG,
        combatState: state,
        tauntReferences: [
          { statusInstanceId: 't3', affectedBattleUnitId: 'P1', sourceBattleUnitId: 'E3', appliedAtMs: 2000, applicationSequence: 2 },
        ],
      });
      assertEqual(splash.primary.primaryTargetId, 'E3', 'Taunt overrides primary to E3');
      assertEqual(splash.secondary.targetIds.join(','), 'E1,E2', 'secondary excludes primary E3');
      return 'AoE hits E1/E2/E3 (0 RNG); Splash excludes primary E3 cleanly';
    })
  );

  // TEST M — Special Target Rules (including Lowest HP vs Lowest HP Ratio)
  results.push(
    runTest('TEST_M', 'Validation Test M — Special Target Rules & Distinction', () => {
      const state = makeFixtureState([
        makeUnit('E1', 'enemy', 'front', { currentHp: 1800, maxHp: 2400, effectiveStats: { attack: 180, defense: 300, speed: 90 } }),
        makeUnit('E2', 'enemy', 'rearUpper', { currentHp: 900, maxHp: 1800, effectiveStats: { attack: 320, defense: 120, speed: 150 } }),
        makeUnit('E3', 'enemy', 'rearLower', { currentHp: 1200, maxHp: 1500, effectiveStats: { attack: 380, defense: 100, speed: 110 } }),
      ]);
      const pick = (rule: TargetingConfig['targetRule'], st = state) =>
        resolveTarget({
          combatSessionId: st.sessionId,
          actorBattleUnitId: 'P1',
          skillId: rule,
          targetingConfig: { ...DEFAULT_BASIC_ATTACK_TARGETING_CONFIG, targetRule: rule },
          combatState: st,
        }).primaryTargetId;
      assertEqual(pick('highest_atk'), 'E3', 'highest ATK = E3');
      assertEqual(pick('highest_def'), 'E1', 'highest DEF = E1');
      assertEqual(pick('highest_spd'), 'E2', 'highest SPD = E2');
      assertEqual(pick('lowest_hp'), 'E2', 'lowest HP = E2');
      assertEqual(pick('lowest_hp_ratio'), 'E2', 'lowest HP ratio = E2');
      assertEqual(pick('highest_max_hp'), 'E1', 'highest max HP = E1');

      // Separate fixture where Lowest HP != Lowest HP Ratio
      const diffState = makeFixtureState([
        makeUnit('E1', 'enemy', 'front', { currentHp: 1000, maxHp: 4000 }), // ratio 0.25
        makeUnit('E2', 'enemy', 'rearUpper', { currentHp: 600, maxHp: 800 }), // ratio 0.75 (lower HP!)
      ]);
      assertEqual(pick('lowest_hp', diffState), 'E2', 'lowest HP selects 600 (E2)');
      assertEqual(pick('lowest_hp_ratio', diffState), 'E1', 'lowest ratio selects 25% (E1)');
      return 'All special rules accurate; Lowest HP (E2) != Lowest Ratio (E1) verified';
    })
  );

  // TEST N — Target Fallback (Preferred vs Strict)
  results.push(
    runTest('TEST_N', 'Validation Test N — Target Fallback & Strict Scope', () => {
      const frontOnly = makeFixtureState([makeUnit('E1', 'enemy', 'front')]);
      const withFallback = resolveTarget({
        combatSessionId: frontOnly.sessionId,
        actorBattleUnitId: 'P1',
        skillId: 'rear_pref',
        targetingConfig: { ...DEFAULT_BASIC_ATTACK_TARGETING_CONFIG, targetRule: 'rear_priority', fallbackToDefault: true },
        combatState: frontOnly,
      });
      assertTrue(withFallback.success && withFallback.primaryTargetId === 'E1' && withFallback.fallbackUsed, 'fallback picks E1');

      const noFallback = resolveTarget({
        combatSessionId: frontOnly.sessionId,
        actorBattleUnitId: 'P1',
        skillId: 'rear_pref',
        targetingConfig: { ...DEFAULT_BASIC_ATTACK_TARGETING_CONFIG, targetRule: 'rear_priority', fallbackToDefault: false },
        combatState: frontOnly,
      });
      assertTrue(!noFallback.success && noFallback.failureReason === 'NO_MATCHING_RULE_TARGET', 'fallback disabled fails safely');

      const strictRear = resolveTarget({
        combatSessionId: frontOnly.sessionId,
        actorBattleUnitId: 'P1',
        skillId: 'rear_strict',
        targetingConfig: { ...DEFAULT_BASIC_ATTACK_TARGETING_CONFIG, targetScope: 'rear', scopeMode: 'strict', fallbackToDefault: true },
        combatState: frontOnly,
      });
      assertTrue(!strictRear.success && strictRear.failureReason === 'NO_VALID_TARGETS', 'strict rear never falls back to front');
      return 'Preferred fallback, disabled fallback, and strict-scope protection verified';
    })
  );

  // TEST O — Priority Chain (Taunt > Focus > Special Rule)
  results.push(
    runTest('TEST_O', 'Validation Test O — Priority Chain (Taunt > Focus > Special)', () => {
      const state = makeFixtureState([
        makeUnit('E1', 'enemy', 'front', { effectiveStats: { attack: 100, defense: 100, speed: 100 } }),
        makeUnit('E2', 'enemy', 'rearUpper', { effectiveStats: { attack: 150, defense: 100, speed: 100 } }),
        makeUnit('E3', 'enemy', 'rearLower', { effectiveStats: { attack: 400, defense: 100, speed: 100 } }),
      ]);
      const taunt: TauntTargetingReference = { statusInstanceId: 't', affectedBattleUnitId: 'P1', sourceBattleUnitId: 'E1', appliedAtMs: 1000, applicationSequence: 1 };
      const focus: FocusTargetReference = { affectedBattleUnitId: 'P1', focusedBattleUnitId: 'E2', sourceEffectId: 'focus_e2' };
      const cfg: TargetingConfig = { ...DEFAULT_BASIC_ATTACK_TARGETING_CONFIG, targetRule: 'highest_atk' };

      const r1 = resolveTarget({ combatSessionId: state.sessionId, actorBattleUnitId: 'P1', skillId: 's', targetingConfig: cfg, combatState: state, tauntReferences: [taunt], focusTargetReferences: [focus] });
      assertEqual(r1.primaryTargetId, 'E1', 'Taunt wins over Focus & Highest ATK');

      const r2 = resolveTarget({ combatSessionId: state.sessionId, actorBattleUnitId: 'P1', skillId: 's', targetingConfig: cfg, combatState: state, tauntReferences: [{ ...taunt, isValid: false }], focusTargetReferences: [focus] });
      assertEqual(r2.primaryTargetId, 'E2', 'Focus wins when Taunt invalid');

      const r3 = resolveTarget({ combatSessionId: state.sessionId, actorBattleUnitId: 'P1', skillId: 's', targetingConfig: cfg, combatState: state, tauntReferences: [{ ...taunt, isValid: false }], focusTargetReferences: [{ ...focus, isValid: false }] });
      assertEqual(r3.primaryTargetId, 'E3', 'Highest ATK wins when Taunt & Focus invalid');
      return 'Taunt (E1) > Focus (E2) > Highest ATK (E3) verified';
    })
  );

  // TEST P — Aggro Modifier (600 / 100 / 100 -> 75% / 12.5% / 12.5%)
  results.push(
    runTest('TEST_P', 'Validation Test P — Aggro Modifier (+100% -> 75/12.5/12.5)', () => {
      const state = makeFixtureState([
        makeUnit('E1', 'enemy', 'front'),
        makeUnit('E2', 'enemy', 'rearUpper'),
        makeUnit('E3', 'enemy', 'rearLower'),
      ]);
      const mod: AggroModifierReference = {
        sourceId: 'test_guardian',
        targetBattleUnitId: 'E1',
        kind: 'bonus_percent',
        value: 1.0,
      };
      const probs = computeFirstSelectionProbabilities([
        { battleUnitId: 'E1', effectiveWeight: 600 },
        { battleUnitId: 'E2', effectiveWeight: 100 },
        { battleUnitId: 'E3', effectiveWeight: 100 },
      ]);
      assertApprox(probs.get('E1')!, 0.75, 1e-6, 'E1=75%');
      assertApprox(probs.get('E2')!, 0.125, 1e-6, 'E2=12.5%');
      const stats = runStatisticalDistribution(state, 5000, 9090, DEFAULT_BASIC_ATTACK_TARGETING_CONFIG, {
        aggroModifiers: [mod],
      });
      assertApprox((stats.first.E1 ?? 0) / 5000, 0.75, 0.03, 'observed E1 ~75%');
      assertApprox((stats.first.E2 ?? 0) / 5000, 0.125, 0.025, 'observed E2 ~12.5%');
      assertEqual(state.enemyUnits[0].effectiveStats.speed, 100, 'SPD unchanged');
      return `Effective weights 600/100/100 -> E1=${(((stats.first.E1 ?? 0) / 5000) * 100).toFixed(1)}%`;
    })
  );

  // TEST Q — Target Lock & Hit-Time Invalidation
  results.push(
    runTest('TEST_Q', 'Validation Test Q — Target Lock & Hit-Time Validation', () => {
      const snap = createDevPrototypeSnapshot();
      let s = initializeCombatSessionFromSnapshot(snap, {
        isDevFixtureSession: true,
        targetingSeed: 123456,
      });
      s = startCombatSession(s).session;
      s = advanceOpeningPresentation(s, 1000).session;
      // Step until an action enters windup
      for (let i = 0; i < 120 && !s.activeAction; i += 1) {
        s = stepCombatSimulation(s, 50, { forceCritical: false, forceBlock: false }).session;
      }
      assertTrue(s.activeAction !== null, 'active action started');
      const lockedActionId = s.activeAction!.actionId;
      const lockedId = s.activeAction!.targetBattleUnitId;
      const otherEnemy = s.enemyUnits.find((u) => u.battleUnitId !== lockedId) ?? s.playerUnits[0];

      // Defeat locked target before hit
      s = setUnitCurrentHp(s, lockedId, 0);
      const otherHpBefore = getCombatUnitById(s, otherEnemy.battleUnitId)!.currentHp;
      s = stepCombatSimulation(s, 250, { forceCritical: false, forceBlock: false }).session;
      assertEqual(getCombatUnitById(s, otherEnemy.battleUnitId)!.currentHp, otherHpBefore, 'no retarget to another unit');
      assertTrue(
        s.events.some((e) => e.type === 'ACTION_CANCELLED' && e.actionId === lockedActionId),
        'locked action cancelled safely'
      );
      assertTrue(
        s.activeAction === null || s.activeAction.actionId !== lockedActionId,
        'cancelled Action Lock released (no stuck cancelled action)'
      );
      return 'Locked target never rerolled; defeated target skipped with Action Lock released';
    })
  );

  // TEST R — Seeded Reproducibility (including x1 vs x2 determinism)
  results.push(
    runTest('TEST_R', 'Validation Test R — Seeded Reproducibility (x1 === x2)', () => {
      const runBattle = (speed: 1 | 2) => {
        const snap = createDevPrototypeSnapshot();
        let s = initializeCombatSessionFromSnapshot(snap, {
          isDevFixtureSession: true,
          targetingSeed: 555777,
        });
        s = startCombatSession(s).session;
        s = setCombatSessionSpeed(s, speed).session;
        s = advanceOpeningPresentation(s, 1000).session;
        const dmgRng = createSeededRandomSource(999111);
        let ticks = 0;
        while (s.phase === 'running' && ticks < 4000) {
          s = stepCombatSimulation(s, COMBAT_TIMING_CONFIG.simulationStepMs, { randomSource: dmgRng }).session;
          ticks += 1;
        }
        return s;
      };
      const b1 = runBattle(1);
      const b2 = runBattle(2);
      assertEqual(b1.battleOutcome, b2.battleOutcome, 'identical outcome');
      assertEqual(b1.simulationTimeMs, b2.simulationTimeMs, 'identical finish time');
      assertEqual(b1.targetingRngState, b2.targetingRngState, 'identical final targeting RNG state');
      const seq1 = b1.events
        .filter((e) => e.type === 'TARGET_RESOLVED')
        .map((e) => getCombatUnitById(b1, e.targetBattleUnitId ?? '')?.slotId ?? '?')
        .join(',');
      const seq2 = b2.events
        .filter((e) => e.type === 'TARGET_RESOLVED')
        .map((e) => getCombatUnitById(b2, e.targetBattleUnitId ?? '')?.slotId ?? '?')
        .join(',');
      assertEqual(seq1, seq2, 'identical target slot sequence across x1 & x2');
      return `x1 === x2 exact match (outcome=${b1.battleOutcome}, time=${b1.simulationTimeMs}ms)`;
    })
  );

  // TEST S — Production Basic Attack Integration (Rear hit while front alive, pause, dispose)
  results.push(
    runTest('TEST_S', 'Validation Test S — Production Basic Attack Integration', () => {
      const snap = createDevPrototypeSnapshot();
      let s = initializeCombatSessionFromSnapshot(snap, {
        isDevFixtureSession: true,
        targetingSeed: 24680,
      });
      s = startCombatSession(s).session;
      s = advanceOpeningPresentation(s, 1000).session;
      // Pause must freeze simulation
      s = setCombatSessionPaused(s, true).session;
      assertEqual(stepCombatSimulation(s, 2000).session.simulationTimeMs, 0, 'pause freezes sim');
      s = setCombatSessionPaused(s, false).session;

      let rearTargeted = false;
      const rearIds = new Set([
        ...s.playerUnits.filter((u) => u.position !== 'front').map((u) => u.battleUnitId),
        ...s.enemyUnits.filter((u) => u.position !== 'front').map((u) => u.battleUnitId),
      ]);
      for (let i = 0; i < 600 && s.phase === 'running'; i += 1) {
        const res = stepCombatSimulation(s, 50, { forceCritical: false, forceBlock: false });
        s = res.session;
        for (const evt of res.emittedEvents) {
          if (evt.type === 'TARGET_RESOLVED' && evt.targetBattleUnitId && rearIds.has(evt.targetBattleUnitId)) {
            rearTargeted = true;
          }
        }
      }
      assertTrue(rearTargeted, 'at least one rear unit targeted while battle ran');
      assertTrue(s.events.some((e) => e.type === 'TARGET_RESOLVED'), 'TARGET_RESOLVED emitted');
      assertTrue(checkBattleOutcome(disposeCombatSession(s)) === null, 'disposed session clean');
      return 'Weighted Basic Attacks hit rear units; Pause, TARGET_RESOLVED, and Dispose OK';
    })
  );

  // EDGE CASES (§64)
  results.push(
    runTest('EDGE', 'Edge Cases — Invalid Weights, Zero Weights, Bad RNG, Self/Ally', () => {
      const state = makeFixtureState([
        makeUnit('E1', 'enemy', 'front'),
        makeUnit('E2', 'enemy', 'rearUpper'),
      ]);
      assertEqual(calculateEffectiveTargetWeight({ position: 'front', aggroMultiplier: -1 }).valid, false, 'negative aggro rejected');
      assertEqual(calculateEffectiveTargetWeight({ position: 'front', aggroMultiplier: Number.NaN }).valid, false, 'NaN aggro rejected');
      assertEqual(calculateEffectiveTargetWeight({ position: 'front', aggroMultiplier: Number.POSITIVE_INFINITY }).valid, false, 'Infinity aggro rejected');
      const badRng = selectWeightedTarget(
        [{ battleUnitId: 'E1', effectiveWeight: 300 }, { battleUnitId: 'E2', effectiveWeight: 100 }],
        createFixedRandomSource(Number.NaN)
      );
      assertTrue(!badRng.ok && badRng.failureReason === 'INVALID_RNG_VALUE', 'NaN RNG rejected');
      const zeroUniform = selectWeightedTarget(
        [{ battleUnitId: 'E1', effectiveWeight: 0 }, { battleUnitId: 'E2', effectiveWeight: 0 }],
        createFixedRandomSource(0.2),
        { allowZeroWeightUniformFallback: true }
      );
      assertTrue(zeroUniform.ok && zeroUniform.usedZeroWeightUniformFallback === true, 'all-zero uniform fallback OK');
      const badSession = resolveTarget({
        combatSessionId: 'wrong',
        actorBattleUnitId: 'P1',
        skillId: 'basic',
        targetingConfig: DEFAULT_BASIC_ATTACK_TARGETING_CONFIG,
        combatState: state,
      });
      assertEqual(badSession.failureReason, 'INVALID_SESSION', 'session mismatch fails cleanly');
      const badCount = resolveTarget({
        combatSessionId: state.sessionId,
        actorBattleUnitId: 'P1',
        skillId: 'basic',
        targetingConfig: { ...DEFAULT_BASIC_ATTACK_TARGETING_CONFIG, targetCount: 0 },
        combatState: state,
      });
      assertEqual(badCount.failureReason, 'INVALID_TARGET_COUNT', 'zero targetCount rejected');
      const selfHit = resolveTarget({
        combatSessionId: state.sessionId,
        actorBattleUnitId: 'P1',
        skillId: 'guard',
        targetingConfig: { ...DEFAULT_BASIC_ATTACK_TARGETING_CONFIG, targetSide: 'self' },
        combatState: state,
      });
      assertEqual(selfHit.primaryTargetId, 'P1', 'self ignores enemies/taunt');
      const hitCheck = validateLockedTargetAtHitTime({
        expectedSessionId: state.sessionId,
        expectedActionId: 'a1',
        actualActionId: 'a2',
        combatState: state,
        actorBattleUnitId: 'P1',
        targetBattleUnitId: 'E1',
      });
      assertTrue(!hitCheck.valid && hitCheck.reason === 'INVALID_ACTION', 'action ID mismatch rejected');
      return 'All weight, RNG, session, count, self-scope, and hit-time guards passed';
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
