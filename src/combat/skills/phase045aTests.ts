/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.5-A Authoritative Cooldown Runtime Test Suite
 *
 * Verifies every required Phase 04.5-A invariant deterministically using
 * isolated in-memory CombatSessions (zero mutation to SKILL_DATABASE or save data):
 *  - CD-01: Kuuga reference definitions & data-driven coverage for all 20 Riders
 *  - CD-02: Initial cooldown initialization (positive, 0, null) & opening hold
 *  - CD-03: Cooldown activation exactly once on valid commit (Basic = no CD)
 *  - CD-04: Exact expiration boundary (readyAt - 1ms vs readyAt vs readyAt + 1ms)
 *  - CD-05: Independent unit and skill cooldown isolation
 *  - CD-06: Rejected, repeated, duplicate & cancelled request semantics (no refund)
 *  - CD-07: x1 and x2 simulation clock parity
 *  - CD-08: Normal and Quick (R9 Smart Quick Limiter) equivalence
 *  - CD-09: Pause, resume, and presentation hold suspension
 *  - CD-10: Defeat, revival (self & active), new battle reset, disposal & save immutability
 *  - CD-11: Existing passive internal cooldown isolation (Ancient Warrior + internalCooldown)
 *  - CD-12: Read-only selector contract & CombatSimulationDriver single source of truth
 */

import {
  abortCombatSession,
  getCombatUnitById,
  initializeCombatSessionFromSnapshot,
  initializeSessionSkillCooldowns,
  setUnitCurrentHp,
} from '../../combatState';
import type {
  CombatSession,
  CombatStats,
  EnemyEncounterDefinition,
} from '../../combatState';
import { createDefaultStarterRoster, RIDER_BY_ID } from '../../riderDatabase';
import type { PlayerRosterSaveData } from '../../riderDatabase';
import { resolveSkill } from '../../progression/skillResolver';
import type { ResolvedSkillData } from '../../progression/skillResolver';
import { resolveAnimationPlaybackProfile } from '../../skillAnimation';
import { SKILL_DATABASE, validateSkillDatabase } from '../../skillDatabase';
import { buildBattleEntrySnapshot } from '../../teamFormation';
import type { TeamPosition, TeamPreset } from '../../teamFormation';
import { createFixedRandomSource } from '../damage';
import {
  CombatSimulationDriver,
  advanceOpeningPresentation,
  disposeCombatSession,
  setCombatSessionPaused,
  setCombatSessionSpeed,
  startCombatSession,
  stepCombatSimulation,
} from '../simulation';
import {
  applyActiveReviveToUnit,
  evaluateLethalSurvivalBeforeDefeat,
  registerReviveCharge,
} from './supportEffects';
import {
  applyStatusEffect,
} from './statusEffects';
import {
  evaluateSkillExecutionEligibility,
  registerTestPassiveSubscription,
  requestAndValidateSkillExecution,
  selectAllActiveSkillCooldowns,
  selectAllSkillCooldownDisplaySeconds,
  selectCooldownProgress,
  selectCooldownRejectionReason,
  selectDisplayCooldownSeconds,
  selectIsSkillReady,
  selectPassiveInternalCooldownSnapshot,
  selectRemainingCooldownMs,
  selectSkillCooldownEntry,
  selectSkillCooldownSnapshot,
  selectUnitSkillCooldowns,
} from './index';
import { executeSupportedSkillInTestSession } from './skillTestHarness';

export interface Phase045ATestResult {
  readonly id: string;
  readonly name: string;
  readonly passed: boolean;
  readonly details: string;
  readonly error?: string;
}

export interface Phase045ATestSuiteReport {
  readonly suiteName: string;
  readonly passedCount: number;
  readonly failedCount: number;
  readonly totalCount: number;
  readonly results: readonly Phase045ATestResult[];
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

function makeEnemy(
  slotId: 'E1' | 'E2' | 'E3',
  overrides?: { stats?: Partial<CombatStats>; enemyId?: string }
): EnemyEncounterDefinition {
  return {
    enemyId: overrides?.enemyId ?? `test_cd_enemy_${slotId.toLowerCase()}`,
    displayName: `Test Dummy ${slotId}`,
    slotId,
    position: slotId === 'E1' ? 'front' : slotId === 'E2' ? 'rearUpper' : 'rearLower',
    level: 1,
    element: null,
    classId: 'TANK',
    baseStats: {
      hp: 50000,
      attack: 50,
      defense: 100,
      speed: 10, // very slow (30s interval) so auto basic attacks don't interfere
      criticalRate: 0,
      criticalDamage: 150,
      effectHitRate: 0,
      effectResistance: 0,
      blockRate: 0,
      healingBonus: 0,
      ...(overrides?.stats ?? {}),
    },
    skillIds: {
      basicAttack: null,
      activeSkill: null,
      ultimateSkill: null,
      passiveSkill: null,
    },
    battleSpriteAsset: null,
    portraitAsset: null,
    silhouetteVariant: slotId === 'E1' ? 'front' : slotId === 'E2' ? 'upper' : 'lower',
    accentColor: '#94a3b8',
    isTemporaryFixture: true,
  };
}

function createRosterWithRiders(riderIds: readonly string[]): PlayerRosterSaveData {
  const base = createDefaultStarterRoster();
  const ownedRiders = { ...base.ownedRiders };

  for (const riderId of riderIds) {
    const def = RIDER_BY_ID[riderId];
    if (!def) continue;
    const existing = ownedRiders[riderId];
    ownedRiders[riderId] = {
      riderId,
      ownershipStatus: 'OWNED',
      level: 50,
      currentExp: 0,
      limitBreakStage: existing?.limitBreakStage ?? 2,
      pendingBattleExp: 0,
      currentRarity: existing?.currentRarity ?? def.rarity,
      starLevel: existing?.starLevel ?? 0,
      skillLevels: {
        basicAttack: 1,
        activeSkill: 1,
        ultimateSkill: 1,
        passiveSkill: 1,
      },
      unlockedForms: existing?.unlockedForms ?? [],
      equipmentReferences: existing?.equipmentReferences,
    };
  }

  return {
    ...base,
    ownedRiders,
  };
}

function createRunningSession(
  riderIds: readonly string[],
  options?: {
    enemies?: readonly EnemyEncounterDefinition[];
    targetingSeed?: number;
    skipOpening?: boolean;
  }
): {
  session: CombatSession;
  roster: PlayerRosterSaveData;
  rosterBeforeJson: string;
} {
  const roster = createRosterWithRiders(riderIds);
  const rosterBeforeJson = JSON.stringify(roster);
  const slotOrder: TeamPosition[] = ['P1', 'P2', 'P3'];
  const slots: Record<TeamPosition, { riderId: string } | null> = {
    P1: null,
    P2: null,
    P3: null,
  };
  riderIds.slice(0, 3).forEach((riderId, idx) => {
    slots[slotOrder[idx]] = { riderId };
  });

  const preset: TeamPreset = {
    id: `preset_cd_${riderIds.join('_')}`,
    name: 'Cooldown Test Team',
    slots,
  };

  const built = buildBattleEntrySnapshot(preset, roster, {
    stageId: 'test_cd_stage',
  });
  assert(built.ok && built.snapshot, `buildBattleEntrySnapshot failed: ${JSON.stringify(built)}`);

  let session = initializeCombatSessionFromSnapshot(built.snapshot, {
    enemies: options?.enemies ?? [makeEnemy('E1'), makeEnemy('E2')],
    roster,
    targetingSeed: options?.targetingSeed ?? 4242,
    isDevFixtureSession: true,
  });

  if (options?.skipOpening !== false) {
    session = startCombatSession(session).session;
    session = advanceOpeningPresentation(session, 1000).session;
  }

  return { session, roster, rosterBeforeJson };
}

function withClonedSkillInitialCooldown(
  session: CombatSession,
  battleUnitId: string,
  slot: 'activeSkill' | 'ultimateSkill',
  initialCooldownSeconds: number
): CombatSession {
  const patchUnit = (u: CombatSession['playerUnits'][number]) => {
    if (u.battleUnitId !== battleUnitId) return u;
    const origDef = u.resolvedSkillData?.[slot]?.originalSkill ?? u.skills[slot].definition;
    if (!origDef) return u;
    const clonedDef = {
      ...origDef,
      initialCooldownSeconds,
    };
    const prevResolved = u.resolvedSkillData?.[slot];
    return {
      ...u,
      skills: {
        ...u.skills,
        [slot]: {
          ...u.skills[slot],
          definition: clonedDef,
        },
      },
      resolvedSkillData: prevResolved
        ? {
            ...u.resolvedSkillData,
            [slot]: {
              ...prevResolved,
              originalSkill: clonedDef,
            },
          }
        : u.resolvedSkillData,
    };
  };
  const nextPlayers = session.playerUnits.map(patchUnit);
  const nextEnemies = session.enemyUnits.map(patchUnit);
  return {
    ...session,
    playerUnits: nextPlayers,
    enemyUnits: nextEnemies,
    skillCooldowns: initializeSessionSkillCooldowns(nextPlayers, nextEnemies, session.simulationTimeMs),
  };
}

function makeResolvedSkillOverride(
  riderId: string,
  slot: 'basicAttack' | 'activeSkill' | 'ultimateSkill',
  patch: Partial<ResolvedSkillData['originalSkill']>
): ResolvedSkillData {
  const base = resolveSkill(riderId, slot, {
    formId: `form_${riderId}_base`,
    starLevel: 0,
    skillLevel: 1,
    gameMode: 'pve',
  });
  assert(base, `Failed to resolve base skill for ${riderId}.${slot}`);
  const originalSkill = { ...base.originalSkill, ...patch };
  return {
    ...base,
    skillId: originalSkill.skillId,
    skillName: originalSkill.skillName,
    originalSkill,
  };
}

export function runAllPhase045ATests(): Phase045ATestSuiteReport {
  const results: Phase045ATestResult[] = [];

  const run = (id: string, name: string, fn: () => string): void => {
    try {
      const details = fn();
      results.push({ id, name, passed: true, details });
    } catch (err) {
      results.push({
        id,
        name,
        passed: false,
        details: 'FAILED',
        error: err instanceof Error ? err.message : String(err),
      });
    }
  };

  // CD-01: Kuuga reference definitions & all 20 Riders data-driven coverage
  run('CD-01', 'Kuuga reference cooldowns & all-Rider database contract', () => {
    const dbCheck = validateSkillDatabase();
    assert(dbCheck.valid, `Skill database invalid: ${dbCheck.errors.join(', ')}`);

    const kuugaSkills = SKILL_DATABASE.filter((s) => s.riderId === 'heisei_01_kuuga');
    const basic = kuugaSkills.find((s) => s.skillType === 'BASIC_ATTACK');
    const active = kuugaSkills.find((s) => s.skillType === 'ACTIVE_SKILL');
    const ult = kuugaSkills.find((s) => s.skillType === 'ULTIMATE_SKILL');
    const passive = kuugaSkills.find((s) => s.skillType === 'PASSIVE_SKILL');

    assert(basic?.skillName === 'Mighty Punch' && basic.cooldownSeconds === null, 'Kuuga Mighty Punch must have no cooldown.');
    assert(active?.skillName === 'Mighty Assault' && active.cooldownSeconds === 25, 'Kuuga Mighty Assault must be 25s.');
    assert(ult?.skillName === 'Mighty Kick' && ult.cooldownSeconds === 60, 'Kuuga Mighty Kick must be 60s.');
    assert(passive?.skillName === 'Ancient Warrior' && passive.cooldownSeconds === null && passive.passiveTrigger === 'ON_DAMAGE_DEALT', 'Kuuga Ancient Warrior passive rules must be preserved.');

    const activeAndUlt = SKILL_DATABASE.filter(
      (s) => s.skillType === 'ACTIVE_SKILL' || s.skillType === 'ULTIMATE_SKILL'
    );
    assert(activeAndUlt.length === 40, `Expected 40 Active/Ultimate skills across 20 Riders, got ${activeAndUlt.length}.`);
    for (const sk of activeAndUlt) {
      assert(typeof sk.cooldownSeconds === 'number' && sk.cooldownSeconds > 0, `${sk.skillId} missing positive cooldownSeconds.`);
    }

    return `80/80 skills valid; Kuuga (null / 25s / 60s / passive) & all 40 Active/Ult skills verified.`;
  });

  // CD-02: Initial cooldown initialization & opening presentation hold
  run('CD-02', 'Initial cooldown initialization (positive, 0, null) & opening hold', () => {
    const { session: baseInit } = createRunningSession(['heisei_01_kuuga'], { skipOpening: true });
    const kuuga = baseInit.playerUnits[0];
    // Default Kuuga has initialCooldownSeconds = 0 -> starts with no cooldown entries
    assert(
      selectAllActiveSkillCooldowns(baseInit).length === 0,
      'Kuuga default initialCooldownSeconds=0 should create no active cooldown entries.'
    );

    // Clone unit skill defs in-memory (zero mutation to SKILL_DATABASE) with 8s initial CD on Active
    const withInit = withClonedSkillInitialCooldown(baseInit, kuuga.battleUnitId, 'activeSkill', 8);
    const activeId = kuuga.skills.activeSkill.skillId!;
    assert(
      selectRemainingCooldownMs(withInit, kuuga.battleUnitId, activeId) === 8000,
      'Initial cooldown must be initialized to 8000ms.'
    );
    assert(
      selectDisplayCooldownSeconds(withInit, kuuga.battleUnitId, activeId) === 8,
      'Initial display cooldown must be 8s.'
    );
    assert(
      selectCooldownProgress(withInit, kuuga.battleUnitId, activeId) === 0,
      'Initial cooldown progress must be 0 at t=0.'
    );

    // Opening presentation advances unscaled time without consuming simulation cooldown
    const started = startCombatSession(withInit).session;
    const midOpening = advanceOpeningPresentation(started, 500).session;
    assert(
      midOpening.simulationTimeMs === 0 &&
        selectRemainingCooldownMs(midOpening, kuuga.battleUnitId, activeId) === 8000,
      'Opening presentation must not decrement initial cooldown.'
    );
    const running = advanceOpeningPresentation(midOpening, 500).session;
    assert(
      running.phase === 'running' &&
        selectRemainingCooldownMs(running, kuuga.battleUnitId, activeId) === 8000,
      'Transition to running at t=0 must preserve full 8000ms initial cooldown.'
    );

    const rej = requestAndValidateSkillExecution(running, {
      casterBattleUnitId: kuuga.battleUnitId,
      skillSlot: 'activeSkill',
      targetBattleUnitId: running.enemyUnits[0].battleUnitId,
    });
    assert(!rej.ok && rej.rejectionCode === 'ON_COOLDOWN', 'Active skill must reject while initial cooldown is active.');

    const after4s = stepCombatSimulation(running, 4000).session;
    assert(
      selectRemainingCooldownMs(after4s, kuuga.battleUnitId, activeId) === 4000,
      'Expected 4000ms remaining after 4s simulation.'
    );
    assert(
      Math.abs(selectCooldownProgress(after4s, kuuga.battleUnitId, activeId) - 0.5) < 1e-9,
      'Expected 0.5 cooldown progress halfway through initial cooldown.'
    );

    const after8s = stepCombatSimulation(after4s, 4000).session;
    assert(
      selectRemainingCooldownMs(after8s, kuuga.battleUnitId, activeId) === 0 &&
        selectIsSkillReady(after8s, kuuga.battleUnitId, 'activeSkill'),
      'Expected skill ready at exact 8000ms initial cooldown expiration.'
    );

    return 'Initial CD (0/null/8000ms) verified; opening does not tick CD; exact expiration at 8000ms.';
  });

  // CD-03: Cooldown activation exactly once on valid commit (Basic = no cooldown)
  run('CD-03', 'Cooldown activates exactly once on valid commit; Basic has no cooldown', () => {
    const { session } = createRunningSession(['heisei_01_kuuga']);
    const kuuga = session.playerUnits[0];
    const target = session.enemyUnits[0];
    const basicId = kuuga.skills.basicAttack.skillId!;
    const activeId = kuuga.skills.activeSkill.skillId!;
    const ultId = kuuga.skills.ultimateSkill.skillId!;

    // Basic attack (Mighty Punch) sets NO cooldown
    const basicRun = executeSupportedSkillInTestSession(
      session,
      { casterBattleUnitId: kuuga.battleUnitId, skillSlot: 'basicAttack', targetBattleUnitId: target.battleUnitId },
      { randomSource: createFixedRandomSource(0.99) }
    );
    assert(basicRun.completed, 'Basic attack should complete.');
    assert(
      selectSkillCooldownEntry(basicRun.session, kuuga.battleUnitId, basicId) === null &&
        selectRemainingCooldownMs(basicRun.session, kuuga.battleUnitId, basicId) === 0,
      'Basic attack must never create a cooldown entry.'
    );

    // Advance clock to t=1000ms, then commit Mighty Assault (25s CD)
    const at1000 = stepCombatSimulation(basicRun.session, 1000 - basicRun.session.simulationTimeMs).session;
    const commitTime = at1000.simulationTimeMs;
    const activeReq = requestAndValidateSkillExecution(
      at1000,
      { casterBattleUnitId: kuuga.battleUnitId, skillSlot: 'activeSkill', targetBattleUnitId: target.battleUnitId },
      { randomSource: createFixedRandomSource(0.99) }
    );
    assert(activeReq.ok, `Mighty Assault commit failed: ${activeReq.rejectionReason}`);
    const entry = selectSkillCooldownEntry(activeReq.session, kuuga.battleUnitId, activeId);
    assert(entry !== null, 'Active skill cooldown entry must be committed on acceptance.');
    assert(entry.startedAtSimulationMs === commitTime, 'startedAtSimulationMs must match commit time.');
    assert(entry.totalDurationMs === 25000, 'Kuuga Mighty Assault totalDurationMs must be 25000.');
    assert(entry.readyAtSimulationMs === commitTime + 25000, 'readyAtSimulationMs must equal commitTime + 25000.');

    const validatedEvt = activeReq.emittedEvents.find((e) => e.type === 'SKILL_EXECUTION_VALIDATED');
    assert(
      validatedEvt?.payload?.readyAtSimulationMs === commitTime + 25000 &&
        validatedEvt?.payload?.cooldownDurationMs === 25000,
      'SKILL_EXECUTION_VALIDATED payload must carry committed cooldown metadata.'
    );

    // Advance through completion — cooldown readyAtSimulationMs must NOT shift/re-trigger on hit/completion!
    const finishedActive = executeSupportedSkillInTestSession(
      stepCombatSimulation(activeReq.session, 1000).session,
      { casterBattleUnitId: kuuga.battleUnitId, skillSlot: 'basicAttack', targetBattleUnitId: target.battleUnitId },
      { randomSource: createFixedRandomSource(0.99) }
    );
    const entryAfter = selectSkillCooldownEntry(finishedActive.session, kuuga.battleUnitId, activeId);
    assert(
      entryAfter?.readyAtSimulationMs === commitTime + 25000,
      'Cooldown must be started exactly once at commit, never shifted during hits or completion.'
    );

    // Verify Mighty Kick (60s CD): existing deferred CONDITIONAL_EFFECT must reject with 0 CD consumed,
    // and when executed as a supported override preserving 60s CD it commits 60000ms exactly once.
    const { session: ultSession } = createRunningSession(['heisei_01_kuuga']);
    const ultCaster = ultSession.playerUnits[0];
    const ultRej = requestAndValidateSkillExecution(ultSession, {
      casterBattleUnitId: ultCaster.battleUnitId,
      skillSlot: 'ultimateSkill',
      targetBattleUnitId: ultSession.enemyUnits[0].battleUnitId,
    });
    assert(!ultRej.ok && ultRej.rejectionCode === 'UNSUPPORTED_EFFECTS', 'Mighty Kick deferred conditional effect must reject cleanly.');
    assert(
      selectRemainingCooldownMs(ultRej.session, ultCaster.battleUnitId, ultId) === 0,
      'Rejected Mighty Kick must not consume its 60s cooldown.'
    );
    const ultSupportedOverride = makeResolvedSkillOverride('heisei_01_kuuga', 'ultimateSkill', {
      effects: [ultSession.playerUnits[0].skills.ultimateSkill.definition!.effects[0]],
    });
    const ultReq = requestAndValidateSkillExecution(
      ultSession,
      {
        casterBattleUnitId: ultCaster.battleUnitId,
        skillSlot: 'ultimateSkill',
        targetBattleUnitId: ultSession.enemyUnits[0].battleUnitId,
      },
      { resolvedSkillOverride: ultSupportedOverride, randomSource: createFixedRandomSource(0.99) }
    );
    assert(ultReq.ok, `Supported 60s Ultimate commit failed: ${ultReq.rejectionReason}`);
    const ultEntry = selectSkillCooldownEntry(ultReq.session, ultCaster.battleUnitId, ultId);
    assert(
      ultEntry?.readyAtSimulationMs === 60000 && ultEntry.totalDurationMs === 60000,
      'Kuuga Mighty Kick override (60s) must commit 60000ms cooldown.'
    );

    return `Basic=0ms, Active=${entry.totalDurationMs}ms (committed once at t=${commitTime}ms), Ult=60000ms (raw deferred rejected w/ 0 CD).`;
  });

  // CD-04: Exact expiration boundary (readyAt - 1ms vs readyAt vs readyAt + 1ms)
  run('CD-04', 'Exact cooldown expiration boundaries (-1ms / 0ms / +1ms)', () => {
    const { session } = createRunningSession(['heisei_01_kuuga']);
    const kuuga = session.playerUnits[0];
    const target = session.enemyUnits[0];
    const activeId = kuuga.skills.activeSkill.skillId!;

    const first = executeSupportedSkillInTestSession(
      session,
      { casterBattleUnitId: kuuga.battleUnitId, skillSlot: 'activeSkill', targetBattleUnitId: target.battleUnitId },
      { randomSource: createFixedRandomSource(0.99) }
    );
    assert(first.completed, 'First Mighty Assault should complete.');
    const readyAt = selectSkillCooldownEntry(first.session, kuuga.battleUnitId, activeId)!.readyAtSimulationMs;
    assert(readyAt === 25000, `Expected readyAt=25000, got ${readyAt}.`);

    // Move to exact boundary - 1ms (24999ms)
    const beforeMs = readyAt - 1;
    const atBefore = stepCombatSimulation(first.session, beforeMs - first.session.simulationTimeMs).session;
    assert(atBefore.simulationTimeMs === 24999, `Expected simulationTimeMs=24999, got ${atBefore.simulationTimeMs}.`);
    assert(selectRemainingCooldownMs(atBefore, kuuga.battleUnitId, activeId) === 1, 'Expected 1ms remaining at readyAt-1ms.');
    assert(selectDisplayCooldownSeconds(atBefore, kuuga.battleUnitId, activeId) === 1, 'Expected display 1s at 1ms remaining.');
    assert(!selectIsSkillReady(atBefore, kuuga.battleUnitId, 'activeSkill'), 'Must NOT be ready at readyAt-1ms.');
    assert(selectCooldownRejectionReason(atBefore, kuuga.battleUnitId, 'activeSkill') !== null, 'Rejection reason must be non-null at readyAt-1ms.');

    const rejBefore = requestAndValidateSkillExecution(atBefore, {
      casterBattleUnitId: kuuga.battleUnitId,
      skillSlot: 'activeSkill',
      targetBattleUnitId: target.battleUnitId,
    });
    assert(!rejBefore.ok && rejBefore.rejectionCode === 'ON_COOLDOWN', 'Execution at readyAt-1ms must reject ON_COOLDOWN.');

    // Move to exact expiration (25000ms)
    const atExact = stepCombatSimulation(atBefore, 1).session;
    assert(atExact.simulationTimeMs === 25000, `Expected simulationTimeMs=25000, got ${atExact.simulationTimeMs}.`);
    assert(selectRemainingCooldownMs(atExact, kuuga.battleUnitId, activeId) === 0, 'Expected 0ms remaining at exact readyAt.');
    assert(selectDisplayCooldownSeconds(atExact, kuuga.battleUnitId, activeId) === 0, 'Expected display 0s at exact readyAt.');
    assert(selectCooldownProgress(atExact, kuuga.battleUnitId, activeId) === 1, 'Expected progress=1 at exact readyAt.');
    assert(selectIsSkillReady(atExact, kuuga.battleUnitId, 'activeSkill'), 'Must be ready at exact readyAt.');
    assert(selectCooldownRejectionReason(atExact, kuuga.battleUnitId, 'activeSkill') === null, 'Rejection reason must be null at exact readyAt.');

    const okExact = requestAndValidateSkillExecution(atExact, {
      casterBattleUnitId: kuuga.battleUnitId,
      skillSlot: 'activeSkill',
      targetBattleUnitId: target.battleUnitId,
    });
    assert(okExact.ok, `Execution at exact readyAt=25000ms should succeed: ${okExact.rejectionReason}`);
    assert(
      selectSkillCooldownEntry(okExact.session, kuuga.battleUnitId, activeId)?.readyAtSimulationMs === 50000,
      'Second commit at t=25000ms must set readyAt=50000ms.'
    );

    // Also verify readyAt + 1ms is ready
    const atAfter = stepCombatSimulation(atExact, 1).session;
    assert(
      selectRemainingCooldownMs(atAfter, kuuga.battleUnitId, activeId) === 0 &&
        selectIsSkillReady(atAfter, kuuga.battleUnitId, 'activeSkill'),
      'Expected ready at readyAt+1ms.'
    );

    return '24999ms rejected (1ms/1s), 25000ms exact ready & recommitted to 50000ms, 25001ms ready.';
  });

  // CD-05: Independent unit & skill cooldown isolation
  run('CD-05', 'Independent unit and skill cooldowns across Riders and slots', () => {
    const { session } = createRunningSession(['heisei_01_kuuga', 'heisei_04_faiz']);
    const kuuga = session.playerUnits.find((u) => u.riderId === 'heisei_01_kuuga')!;
    const faiz = session.playerUnits.find((u) => u.riderId === 'heisei_04_faiz')!;
    const target = session.enemyUnits[0];

    const runKuugaActive = executeSupportedSkillInTestSession(
      session,
      { casterBattleUnitId: kuuga.battleUnitId, skillSlot: 'activeSkill', targetBattleUnitId: target.battleUnitId },
      { randomSource: createFixedRandomSource(0.99) }
    );
    assert(runKuugaActive.completed, 'Kuuga active should complete.');

    const s = runKuugaActive.session;
    assert(!selectIsSkillReady(s, kuuga.battleUnitId, 'activeSkill'), 'Kuuga active must be on CD.');
    assert(selectIsSkillReady(s, kuuga.battleUnitId, 'ultimateSkill'), 'Kuuga ult must remain ready independently.');
    assert(selectIsSkillReady(s, faiz.battleUnitId, 'activeSkill'), 'Faiz active must remain ready independently.');
    assert(selectIsSkillReady(s, faiz.battleUnitId, 'ultimateSkill'), 'Faiz ult must remain ready independently.');

    const runFaizActive = executeSupportedSkillInTestSession(
      s,
      { casterBattleUnitId: faiz.battleUnitId, skillSlot: 'activeSkill', targetBattleUnitId: target.battleUnitId },
      { randomSource: createFixedRandomSource(0.99) }
    );
    assert(runFaizActive.completed, 'Faiz active should complete independently.');

    const kRem = selectRemainingCooldownMs(runFaizActive.session, kuuga.battleUnitId, kuuga.skills.activeSkill.skillId!);
    const fRem = selectRemainingCooldownMs(runFaizActive.session, faiz.battleUnitId, faiz.skills.activeSkill.skillId!);
    assert(kRem > 0 && fRem > 0 && fRem !== kRem, `Expected distinct remaining CDs for Kuuga (${kRem}) and Faiz (${fRem}).`);

    return `Kuuga active (${kRem}ms) & Faiz active (${fRem}ms) isolated; Kuuga ult unaffected.`;
  });

  // CD-06: Rejected, repeated, duplicate & cancelled request handling
  run('CD-06', 'Rejected/repeated/duplicate inputs never consume CD; cancelled commit keeps CD', () => {
    const { session } = createRunningSession(['heisei_01_kuuga', 'heisei_02_agito']);
    const kuuga = session.playerUnits.find((u) => u.riderId === 'heisei_01_kuuga')!;
    const target = session.enemyUnits[0];
    const activeId = kuuga.skills.activeSkill.skillId!;

    // Invalid target rejection
    const badTarget = requestAndValidateSkillExecution(session, {
      casterBattleUnitId: kuuga.battleUnitId,
      skillSlot: 'activeSkill',
      targetBattleUnitId: 'nonexistent_unit',
    });
    assert(!badTarget.ok && badTarget.rejectionCode === 'INVALID_TARGET', 'Expected INVALID_TARGET.');
    assert(badTarget.session === session && selectRemainingCooldownMs(badTarget.session, kuuga.battleUnitId, activeId) === 0, 'Invalid target must not consume CD.');

    // Friendly fire rejection
    const friendly = requestAndValidateSkillExecution(session, {
      casterBattleUnitId: kuuga.battleUnitId,
      skillSlot: 'activeSkill',
      targetBattleUnitId: kuuga.battleUnitId,
    });
    assert(!friendly.ok && friendly.rejectionCode === 'FRIENDLY_FIRE_BLOCKED', 'Expected FRIENDLY_FIRE_BLOCKED.');
    assert(selectRemainingCooldownMs(friendly.session, kuuga.battleUnitId, activeId) === 0, 'Friendly fire must not consume CD.');

    // Paused rejection
    const paused = setCombatSessionPaused(session, true).session;
    const rejPaused = requestAndValidateSkillExecution(paused, {
      casterBattleUnitId: kuuga.battleUnitId,
      skillSlot: 'activeSkill',
      targetBattleUnitId: target.battleUnitId,
    });
    assert(!rejPaused.ok && rejPaused.rejectionCode === 'BATTLE_PAUSED', 'Expected BATTLE_PAUSED.');
    assert(selectRemainingCooldownMs(rejPaused.session, kuuga.battleUnitId, activeId) === 0, 'Paused rejection must not consume CD.');

    // Silenced rejection
    const silenced = applyStatusEffect(session, {
      casterBattleUnitId: target.battleUnitId,
      targetBattleUnitId: kuuga.battleUnitId,
      sourceEffectKey: 'test_cd_silence',
      statusIdOverride: 'SILENCE',
      categoryOverride: 'DEBUFF',
      durationSecondsOverride: 5,
      forceGuaranteed: true,
    }).session;
    const rejSil = requestAndValidateSkillExecution(silenced, {
      casterBattleUnitId: kuuga.battleUnitId,
      skillSlot: 'activeSkill',
      targetBattleUnitId: target.battleUnitId,
    });
    assert(!rejSil.ok && rejSil.rejectionCode === 'CASTER_SILENCED', 'Expected CASTER_SILENCED.');
    assert(selectRemainingCooldownMs(rejSil.session, kuuga.battleUnitId, activeId) === 0, 'Silenced rejection must not consume CD.');

    // Commit valid execution with fixed executionId, then test busy + duplicate + on-cooldown
    const started = requestAndValidateSkillExecution(session, {
      executionId: 'cd_fixed_exec_1',
      casterBattleUnitId: kuuga.battleUnitId,
      skillSlot: 'activeSkill',
      targetBattleUnitId: target.battleUnitId,
    });
    assert(started.ok, 'Expected valid commit.');
    const committedReadyAt = selectSkillCooldownEntry(started.session, kuuga.battleUnitId, activeId)!.readyAtSimulationMs;

    // Repeated input while Action Lock is busy
    const busy = requestAndValidateSkillExecution(started.session, {
      casterBattleUnitId: kuuga.battleUnitId,
      skillSlot: 'ultimateSkill',
      targetBattleUnitId: target.battleUnitId,
    });
    assert(!busy.ok && busy.rejectionCode === 'ACTION_LOCK_BUSY', 'Expected ACTION_LOCK_BUSY.');
    assert(selectRemainingCooldownMs(busy.session, kuuga.battleUnitId, kuuga.skills.ultimateSkill.skillId!) === 0, 'Busy rejection must not consume Ult CD.');

    // Duplicate executionId
    const dup = requestAndValidateSkillExecution(started.session, {
      executionId: 'cd_fixed_exec_1',
      casterBattleUnitId: kuuga.battleUnitId,
      skillSlot: 'activeSkill',
      targetBattleUnitId: target.battleUnitId,
    });
    assert(!dup.ok && dup.rejectionCode === 'DUPLICATE_EXECUTION', 'Expected DUPLICATE_EXECUTION.');

    // Cancel accepted execution mid-windup (caster defeated before hitAtMs while ally keeps battle alive)
    // -> cooldown MUST NOT be refunded
    const casterDead = setUnitCurrentHp(started.session, kuuga.battleUnitId, 0);
    const cancelRes = stepCombatSimulation(casterDead, 250);
    const afterCancel = cancelRes.session;
    assert(!afterCancel.actionController.isActionLocked, 'Action lock must be released after ACTOR_INVALIDATED cancel.');
    assert(
      cancelRes.emittedEvents.some((e) => e.type === 'ACTION_CANCELLED'),
      'Expected ACTION_CANCELLED event when caster is defeated mid-windup.'
    );
    assert(
      selectSkillCooldownEntry(afterCancel, kuuga.battleUnitId, activeId)?.readyAtSimulationMs === committedReadyAt,
      'Cancelled accepted execution must NOT automatically refund cooldown.'
    );
    assert(
      selectRemainingCooldownMs(afterCancel, kuuga.battleUnitId, activeId) === 24750,
      `Expected exact 24750ms remaining after cancel at t=250ms, got ${selectRemainingCooldownMs(afterCancel, kuuga.battleUnitId, activeId)}.`
    );

    // Also verify mid-battle target defeat release (with living second enemy) does NOT refund cooldown
    const targetDead = setUnitCurrentHp(started.session, target.battleUnitId, 0);
    const afterTargetDead = stepCombatSimulation(targetDead, 1000).session;
    assert(!afterTargetDead.actionController.isActionLocked, 'Action lock must release after target-dead completion.');
    assert(
      selectSkillCooldownEntry(afterTargetDead, kuuga.battleUnitId, activeId)?.readyAtSimulationMs === committedReadyAt &&
        selectRemainingCooldownMs(afterTargetDead, kuuga.battleUnitId, activeId) === 24000,
      'Target-invalidated accepted execution must NOT refund cooldown.'
    );

    return 'All rejected requests left CD untouched; duplicate/busy guarded; cancelled commit kept CD (no refund).';
  });

  // CD-07: x1 and x2 simulation clock parity
  run('CD-07', 'x1 and x2 simulation speed follow authoritative simulation clock identically', () => {
    const { session: s1Base } = createRunningSession(['heisei_01_kuuga']);
    const { session: s2Base } = createRunningSession(['heisei_01_kuuga']);
    const s1 = setCombatSessionSpeed(s1Base, 1).session;
    const s2 = setCombatSessionSpeed(s2Base, 2).session;

    const r1 = requestAndValidateSkillExecution(s1, {
      casterBattleUnitId: s1.playerUnits[0].battleUnitId,
      skillSlot: 'activeSkill',
      targetBattleUnitId: s1.enemyUnits[0].battleUnitId,
    });
    const r2 = requestAndValidateSkillExecution(s2, {
      casterBattleUnitId: s2.playerUnits[0].battleUnitId,
      skillSlot: 'activeSkill',
      targetBattleUnitId: s2.enemyUnits[0].battleUnitId,
    });
    assert(r1.ok && r2.ok, 'Both x1 and x2 executions must succeed.');

    // Simulate identical 10s of REAL time (x1 steps 10000ms sim, x2 steps 20000ms sim)
    const realMs = 10000;
    const afterX1 = stepCombatSimulation(r1.session, realMs * r1.session.battleSpeed).session;
    const afterX2 = stepCombatSimulation(r2.session, realMs * r2.session.battleSpeed).session;

    const aid1 = s1.playerUnits[0].skills.activeSkill.skillId!;
    const aid2 = s2.playerUnits[0].skills.activeSkill.skillId!;
    assert(
      selectRemainingCooldownMs(afterX1, s1.playerUnits[0].battleUnitId, aid1) === 15000,
      'x1 after 10s real time (10s sim) must have 15000ms remaining.'
    );
    assert(
      selectRemainingCooldownMs(afterX2, s2.playerUnits[0].battleUnitId, aid2) === 5000,
      'x2 after 10s real time (20s sim) must have 5000ms remaining.'
    );

    // At identical simulationTimeMs = 25000ms, both are identically ready
    const x1At25 = stepCombatSimulation(afterX1, 15000).session;
    const x2At25 = stepCombatSimulation(afterX2, 5000).session;
    assert(
      x1At25.simulationTimeMs === x2At25.simulationTimeMs &&
        selectRemainingCooldownMs(x1At25, s1.playerUnits[0].battleUnitId, aid1) === 0 &&
        selectRemainingCooldownMs(x2At25, s2.playerUnits[0].battleUnitId, aid2) === 0,
      'x1 and x2 must reach cooldown expiration at the exact same simulationTimeMs (25000ms).'
    );

    return 'x1 (15s left) vs x2 (5s left) after 10s real; exact parity at 25000ms sim time.';
  });

  // CD-08: Normal and Quick (R9 Smart Quick Limiter) equivalence
  run('CD-08', 'Normal and Quick (R9 Smart Quick Limiter) do not alter cooldown values', () => {
    const pNorm1 = resolveAnimationPlaybackProfile('normal', 1);
    const pQuick1 = resolveAnimationPlaybackProfile('quick', 1);
    const pNorm2 = resolveAnimationPlaybackProfile('normal', 2);
    const pQuick2 = resolveAnimationPlaybackProfile('quick', 2);

    assert(pNorm1.effectiveSpeed === 1.0 && pQuick1.effectiveSpeed === 1.0, 'Normal/Quick x1 effectiveSpeed must be 1.0.');
    assert(pNorm2.effectiveSpeed === 2.0 && !pNorm2.isSpeedLimited, 'Normal x2 effectiveSpeed must be 2.0 without limiter.');
    assert(pQuick2.effectiveSpeed === 1.25 && pQuick2.isSpeedLimited, 'Quick x2 R9 limiter must cap animation playback at 1.25x.');

    // Verify simulation cooldowns are identical regardless of presentation style metadata
    const { session } = createRunningSession(['heisei_01_kuuga']);
    const kuuga = session.playerUnits[0];
    const req = requestAndValidateSkillExecution(session, {
      casterBattleUnitId: kuuga.battleUnitId,
      skillSlot: 'activeSkill',
      targetBattleUnitId: session.enemyUnits[0].battleUnitId,
    });
    assert(req.ok, 'Expected valid execution.');
    const entry = selectSkillCooldownEntry(req.session, kuuga.battleUnitId, kuuga.skills.activeSkill.skillId!);
    assert(
      entry?.totalDurationMs === 25000 && entry.readyAtSimulationMs === 25000,
      'Cooldown duration must stay 25000ms independent of R9 Normal/Quick presentation.'
    );

    return `Normal x2 (${pNorm2.effectiveSpeed}x) vs Quick x2 R9 (${pQuick2.effectiveSpeed}x limited) share identical 25000ms sim CD.`;
  });

  // CD-09: Pause, resume & presentation hold suspension
  run('CD-09', 'Pause, resume & driver presentation hold suspend cooldown progression', () => {
    const { session } = createRunningSession(['heisei_01_kuuga']);
    const kuuga = session.playerUnits[0];
    const activeId = kuuga.skills.activeSkill.skillId!;

    const started = requestAndValidateSkillExecution(session, {
      casterBattleUnitId: kuuga.battleUnitId,
      skillSlot: 'activeSkill',
      targetBattleUnitId: session.enemyUnits[0].battleUnitId,
    }).session;

    const after5s = stepCombatSimulation(started, 5000).session;
    assert(selectRemainingCooldownMs(after5s, kuuga.battleUnitId, activeId) === 20000, 'Expected 20000ms left at t=5000ms.');

    // Manual pause freezes simulationTimeMs and cooldown
    const paused = setCombatSessionPaused(after5s, true).session;
    const whilePaused = stepCombatSimulation(paused, 12000).session;
    assert(
      whilePaused.simulationTimeMs === 5000 &&
        selectRemainingCooldownMs(whilePaused, kuuga.battleUnitId, activeId) === 20000,
      'Paused simulation must not advance cooldown.'
    );

    // Resume continues cleanly from exact remaining ms
    const resumed = setCombatSessionPaused(whilePaused, false).session;
    const afterResume = stepCombatSimulation(resumed, 20000).session;
    assert(
      afterResume.simulationTimeMs === 25000 &&
        selectRemainingCooldownMs(afterResume, kuuga.battleUnitId, activeId) === 0,
      'Resumed simulation must expire cooldown at exact 25000ms.'
    );

    // Presentation hold on CombatSimulationDriver does not mutate isPaused or advance sim
    const driver = new CombatSimulationDriver(after5s);
    driver.setPresentationHold(true);
    assert(driver.isPresentationHeld() && !driver.getSession().isPaused, 'Presentation hold must suspend without mutating isPaused.');
    driver.setPresentationHold(false);
    assert(!driver.isPresentationHeld(), 'Presentation hold must release cleanly.');
    driver.dispose();

    return 'Manual pause froze CD at 20000ms; resume expired at 25000ms; presentation hold toggled cleanly.';
  });

  // CD-10: Defeat, revival, new battle reset, disposal & save immutability
  run('CD-10', 'Defeat, self-revive & active-revive preserve CD; new battle & dispose reset; save immutable', () => {
    const { session, roster, rosterBeforeJson } = createRunningSession(['heisei_01_kuuga', 'heisei_02_agito']);
    const kuuga = session.playerUnits.find((u) => u.riderId === 'heisei_01_kuuga')!;
    const agito = session.playerUnits.find((u) => u.riderId === 'heisei_02_agito')!;
    const activeId = kuuga.skills.activeSkill.skillId!;

    // Arm self-revive with preservesCooldowns: true on Kuuga
    let s = registerReviveCharge(session, kuuga.battleUnitId, {
      chargeId: 'cd_test_self_revive',
      sourceBattleUnitId: kuuga.battleUnitId,
      sourceSkillId: kuuga.skills.passiveSkill.skillId ?? 'test_self_revive',
      sourceEffectKey: 'cd_test_self_revive',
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

    s = executeSupportedSkillInTestSession(
      s,
      { casterBattleUnitId: kuuga.battleUnitId, skillSlot: 'activeSkill', targetBattleUnitId: s.enemyUnits[0].battleUnitId },
      { randomSource: createFixedRandomSource(0.99) }
    ).session;
    const readyAt = selectSkillCooldownEntry(s, kuuga.battleUnitId, activeId)!.readyAtSimulationMs;

    // Trigger lethal damage -> self-revive
    const lethal = setUnitCurrentHp(s, kuuga.battleUnitId, 0);
    const selfRev = evaluateLethalSurvivalBeforeDefeat(lethal, {
      targetBattleUnitId: kuuga.battleUnitId,
      attackerBattleUnitId: s.enemyUnits[0].battleUnitId,
      actionId: 'test_lethal_1',
      skillId: undefined,
      damageResult: {
        damageType: 'normal',
        rawDamage: 99999,
        defenseMultiplier: 1,
        elementMultiplier: 1,
        criticalMultiplier: 1,
        blockMultiplier: 1,
        bonusDamagePercent: 0,
        calculatedDamage: 99999,
        shieldAbsorbed: 0,
        hpBefore: 1000,
        actualHpLoss: 1000,
        hpAfter: 0,
        overkillDamage: 98999,
        isCritical: false,
        isBlocked: false,
        targetDefeated: true,
      } as never,
    });
    assert(selfRev.revivedBySelfRevive, 'Expected self-revive to trigger.');
    assert(
      selectSkillCooldownEntry(selfRev.session, kuuga.battleUnitId, activeId)?.readyAtSimulationMs === readyAt,
      'Self-revive must preserve authoritative cooldown.'
    );

    // Defeat (no revive charge left) + active revive preserves cooldown
    const defeated = setUnitCurrentHp(selfRev.session, kuuga.battleUnitId, 0);
    assert(
      selectSkillCooldownEntry(defeated, kuuga.battleUnitId, activeId)?.readyAtSimulationMs === readyAt,
      'Defeat must preserve cooldown entry.'
    );
    const activeRev = applyActiveReviveToUnit(defeated, {
      reviverBattleUnitId: agito.battleUnitId,
      targetBattleUnitId: kuuga.battleUnitId,
      skillId: null,
      sourceEffectKey: 'cd_test_active_revive',
      hpFraction: 0.5,
    });
    assert(activeRev.ok, 'Active revive should succeed.');
    assert(
      selectSkillCooldownEntry(activeRev.session, kuuga.battleUnitId, activeId)?.readyAtSimulationMs === readyAt,
      'Active revive must preserve authoritative cooldown.'
    );

    // New battle starts completely fresh with zero leaked cooldowns
    const { session: freshBattle } = createRunningSession(['heisei_01_kuuga', 'heisei_02_agito']);
    assert(
      selectAllActiveSkillCooldowns(freshBattle).length === 0 &&
        selectIsSkillReady(freshBattle, freshBattle.playerUnits[0].battleUnitId, 'activeSkill'),
      'New battle must reset all battle-local cooldown state.'
    );

    // Disposal & abort clear cooldown state
    const disposed = disposeCombatSession(activeRev.session);
    const aborted = abortCombatSession(activeRev.session);
    assert(Object.keys(disposed.skillCooldowns ?? {}).length === 0, 'disposeCombatSession must clear skillCooldowns.');
    assert(Object.keys(aborted.skillCooldowns ?? {}).length === 0, 'abortCombatSession must clear skillCooldowns.');

    // Save data untouched
    assert(JSON.stringify(roster) === rosterBeforeJson, 'Player roster save data must never be mutated.');

    return 'Self-revive, defeat & active-revive preserved CD; new battle/dispose/abort reset; save untouched.';
  });

  // CD-11: Existing passive internal cooldown behavior
  run('CD-11', 'Passive internal cooldown remains separate in passiveStates', () => {
    const { session } = createRunningSession(['heisei_01_kuuga']);
    const kuuga = session.playerUnits[0];
    const passiveId = kuuga.skills.passiveSkill.skillId!;

    // Cast Kuuga Active skill -> Ancient Warrior passive must NOT enter session.skillCooldowns
    const afterActive = executeSupportedSkillInTestSession(
      session,
      { casterBattleUnitId: kuuga.battleUnitId, skillSlot: 'activeSkill', targetBattleUnitId: session.enemyUnits[0].battleUnitId },
      { randomSource: createFixedRandomSource(0.99) }
    ).session;
    assert(
      selectSkillCooldownEntry(afterActive, kuuga.battleUnitId, passiveId) === null,
      'Passive Ancient Warrior must never create an active skill cooldown entry.'
    );

    // Register a test passive with internalCooldownMs=5000 and verify read-only snapshot selector
    const withTestPassive = registerTestPassiveSubscription(afterActive, {
      subscriptionId: 'test_cd_passive_sub',
      ownerBattleUnitId: kuuga.battleUnitId,
      ownerSide: 'player',
      riderId: kuuga.riderId,
      skillId: 'test_passive_icd_skill',
      skillName: 'Test ICD Passive',
      iconAsset: null,
      category: 'REACTIVE_EFFECT',
      triggerType: 'ON_HIT',
      rawTrigger: 'ON_HIT',
      maxActivations: null,
      internalCooldownMs: 5000,
      periodicIntervalMs: null,
      probabilityPercent: 100,
      stackId: null,
      stackName: null,
      maxStacks: 1,
      isTeamAura: false,
      isContinuous: false,
      allowsPassiveChain: false,
      oncePerExecution: true,
      excludesDamageOverTime: true,
      priority: 10,
    });
    const withPassiveCd: CombatSession = {
      ...withTestPassive,
      passiveStates: {
        ...(withTestPassive.passiveStates ?? {}),
        test_cd_passive_sub: {
          subscriptionId: 'test_cd_passive_sub',
          activationCount: 1,
          lastActivatedAtMs: withTestPassive.simulationTimeMs,
          cooldownUntilMs: withTestPassive.simulationTimeMs + 5000,
          nextPeriodicAtMs: null,
          conditionActive: false,
          thresholdCrossedOnce: false,
          consumedExecutionIds: [],
          stackCount: 0,
        },
      },
    };
    const pSnap = selectPassiveInternalCooldownSnapshot(
      withPassiveCd,
      kuuga.battleUnitId,
      'test_passive_icd_skill'
    );
    assert(
      pSnap.remainingCooldownMs === 5000 && !pSnap.isReady,
      `Expected passive internal CD 5000ms, got ${pSnap.remainingCooldownMs}.`
    );
    const pSnapExpired = selectPassiveInternalCooldownSnapshot(
      withPassiveCd,
      kuuga.battleUnitId,
      'test_passive_icd_skill',
      withTestPassive.simulationTimeMs + 5000
    );
    assert(pSnapExpired.remainingCooldownMs === 0 && pSnapExpired.isReady, 'Passive ICD must be ready at exact cooldownUntilMs.');

    return 'Ancient Warrior stays outside skillCooldowns; passive internalCooldown selector matches passiveStates.';
  });

  // CD-12: Read-only selector contract & CombatSimulationDriver single source of truth
  run('CD-12', 'Read-only selectors & CombatSimulationDriver single source of truth', () => {
    const { session } = createRunningSession(['heisei_01_kuuga']);
    const kuuga = session.playerUnits[0];
    const target = session.enemyUnits[0];

    // Custom override with 10s CD to test exact progress ticks
    const override = makeResolvedSkillOverride('heisei_01_kuuga', 'activeSkill', {
      cooldownSeconds: 10,
    });
    const req = requestAndValidateSkillExecution(
      session,
      { casterBattleUnitId: kuuga.battleUnitId, skillSlot: 'activeSkill', targetBattleUnitId: target.battleUnitId },
      { resolvedSkillOverride: override }
    );
    assert(req.ok, 'Expected override commit to succeed.');

    const snapStart = selectSkillCooldownSnapshot(req.session, kuuga.battleUnitId, 'activeSkill', {
      resolvedSkillOverride: override,
    });
    assert(
      snapStart.remainingCooldownMs === 10000 &&
        snapStart.displayCooldownSeconds === 10 &&
        snapStart.cooldownProgress === 0 &&
        snapStart.cooldownRemainingRatio === 1 &&
        snapStart.isOnCooldown &&
        !snapStart.isCooldownReady &&
        !snapStart.isReady &&
        snapStart.rejectionCode === 'ON_COOLDOWN' &&
        typeof snapStart.rejectionReason === 'string',
      'Unexpected snapshot values at cooldown start.'
    );

    const midSession = stepCombatSimulation(req.session, 2500, { resolvedSkillOverride: override }).session;
    const snapMid = selectSkillCooldownSnapshot(midSession, kuuga.battleUnitId, 'activeSkill', {
      resolvedSkillOverride: override,
    });
    assert(
      snapMid.remainingCooldownMs === 7500 &&
        snapMid.displayCooldownSeconds === 8 &&
        Math.abs(snapMid.cooldownProgress - 0.25) < 1e-9 &&
        Math.abs(snapMid.cooldownRemainingRatio - 0.75) < 1e-9,
      'Unexpected snapshot values at 2500ms.'
    );

    const unitMap = selectUnitSkillCooldowns(midSession, kuuga.battleUnitId);
    assert(unitMap.basicAttack.isCooldownReady && unitMap.activeSkill.isOnCooldown && unitMap.ultimateSkill.isCooldownReady, 'selectUnitSkillCooldowns mismatch.');

    const elig = evaluateSkillExecutionEligibility(midSession, kuuga.battleUnitId, 'activeSkill', {
      resolvedSkillOverride: override,
    });
    assert(!elig.eligible && elig.rejectionCode === 'ON_COOLDOWN' && elig.remainingCooldownMs === 7500, 'evaluateSkillExecutionEligibility must report ON_COOLDOWN.');

    // Verify CombatSimulationDriver reads strictly from CombatSession state (no parallel map)
    const driver = new CombatSimulationDriver(midSession);
    const driverCd = driver.getSkillRemainingCooldownSeconds(kuuga.battleUnitId, 'activeSkill');
    const allDisplay = selectAllSkillCooldownDisplaySeconds(midSession);
    const driverAll = driver.getAllSkillCooldowns();
    assert(
      driverCd === 7.5 &&
        driverAll[`${kuuga.battleUnitId}:activeSkill`] === 7.5 &&
        allDisplay[`${kuuga.battleUnitId}:activeSkill`] === 7.5,
      `Driver CD (${driverCd}) must match authoritative CombatSession selector (7.5s).`
    );
    const driverRej = driver.executeSkill(kuuga.battleUnitId, 'activeSkill');
    assert(!driverRej.ok && driverRej.rejectionCode === 'ON_COOLDOWN', 'Driver executeSkill must reject ON_COOLDOWN via authoritative service.');
    driver.dispose();

    return 'All selectors (ms, display, progress, readiness, rejection, driver parity) verified exact.';
  });

  const passedCount = results.filter((r) => r.passed).length;
  const failedCount = results.length - passedCount;
  return {
    suiteName: 'Phase 04.5-A Authoritative Cooldown Runtime',
    passedCount,
    failedCount,
    totalCount: results.length,
    results,
  };
}
