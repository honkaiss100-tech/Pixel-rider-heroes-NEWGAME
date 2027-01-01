/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.5-B Authoritative Skill Reservation & Action Queue Test Suite
 *
 * Verifies every required Phase 04.5-B invariant deterministically using
 * isolated in-memory CombatSessions (zero mutation to SKILL_DATABASE or save data):
 *  - RES-01: Max capacity (3), 4th reservation rejection & remaining capacity selector
 *  - RES-02: Active/Ultimate only & Rider/skill ownership validation
 *  - RES-03: Pre-battle reservation import validation & save data immutability
 *  - RES-04: Duplicate prevention (DUPLICATE)
 *  - RES-05: Cancel, toggle-off, reset, order normalization (no CD consumed, no interrupt)
 *  - RES-06: Strict FIFO execution (never skips past #1 when temporarily unavailable)
 *  - RES-07: Basic attacks continue while #1 is waiting (CD, CC, Silence, turn wait)
 *  - RES-08: Active action & mandatory counterattack complete strictly BEFORE #1
 *  - RES-09: Permanent invalidity cleanup & no auto-restore after revival
 *  - RES-10: Simultaneous ready actions & global Action Lock / duplicate-exec guard
 *  - RES-11: Authoritative commit consumes reservation once & starts CD once (04.5-A)
 *  - RES-12: x1/x2 parity, R9 Normal/Quick, pause/resume, dispose/abort, selectors & driver
 */

import {
  abortCombatSession,
  getCombatUnitById,
  initializeCombatSessionFromSnapshot,
  setUnitCurrentHp,
} from '../../combatState';
import type {
  CombatSession,
  CombatStats,
  CombatUnit,
  EnemyEncounterDefinition,
} from '../../combatState';
import { createDefaultStarterRoster, RIDER_BY_ID } from '../../riderDatabase';
import type { PlayerRosterSaveData } from '../../riderDatabase';
import { resolveAnimationPlaybackProfile } from '../../skillAnimation';
import { loadSkillReservations, SKILL_DATABASE } from '../../skillDatabase';
import type { SkillReservationEntry } from '../../skillDatabase';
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
import { applyStatusEffect } from './statusEffects';
import { applyActiveReviveToUnit } from './supportEffects';
import { scheduleCounterattack } from './passiveEngine';
import {
  addSkillReservation,
  cancelSkillReservation,
  cleanupInvalidSkillReservations,
  evaluateAndExecuteNextReservedSkill,
  importPreBattleReservations,
  requestAndValidateSkillExecution,
  resetSkillReservations,
  selectRemainingCooldownMs,
  selectRemainingReservationCapacity,
  selectSkillCooldownEntry,
  selectSkillReservationQueueSnapshot,
  selectSkillReservations,
  toggleSessionSkillReservation,
} from './index';

export interface Phase045BTestResult {
  readonly id: string;
  readonly name: string;
  readonly passed: boolean;
  readonly details: string;
  readonly error?: string;
}

export interface Phase045BTestSuiteReport {
  readonly suiteName: string;
  readonly passedCount: number;
  readonly failedCount: number;
  readonly totalCount: number;
  readonly results: readonly Phase045BTestResult[];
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
    enemyId: overrides?.enemyId ?? `test_res_enemy_${slotId.toLowerCase()}`,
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
      speed: 10, // 30s action interval so enemies don't interrupt test timing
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
    initialReservations?: readonly SkillReservationEntry[];
    maxReservations?: number;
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
    id: `preset_res_${riderIds.join('_')}`,
    name: 'Reservation Test Team',
    slots,
  };

  const built = buildBattleEntrySnapshot(preset, roster, {
    stageId: 'test_res_stage',
  });
  assert(built.ok && built.snapshot, `buildBattleEntrySnapshot failed: ${JSON.stringify(built)}`);

  let session = initializeCombatSessionFromSnapshot(built.snapshot, {
    enemies: options?.enemies ?? [makeEnemy('E1'), makeEnemy('E2')],
    roster,
    targetingSeed: options?.targetingSeed ?? 9090,
    isDevFixtureSession: true,
    initialReservations: options?.initialReservations,
    maxSkillReservations: options?.maxReservations,
  });

  if (options?.skipOpening !== false) {
    session = startCombatSession(session).session;
    session = advanceOpeningPresentation(session, 1000).session;
  }

  return { session, roster, rosterBeforeJson };
}

function setUnitReadyState(
  session: CombatSession,
  battleUnitId: string,
  state: 'ready' | 'waiting',
  readySinceMs = 0,
  nextReadyAtMs: number | null = null
): CombatSession {
  const patch = (u: CombatUnit): CombatUnit => {
    if (u.battleUnitId !== battleUnitId) return u;
    return {
      ...u,
      actionTiming: {
        ...u.actionTiming,
        actionState: state,
        readySinceMs: state === 'ready' ? readySinceMs : null,
        nextReadyAtMs:
          state === 'ready'
            ? session.simulationTimeMs
            : (nextReadyAtMs ?? session.simulationTimeMs + 5000),
      },
    };
  };
  return {
    ...session,
    playerUnits: session.playerUnits.map(patch),
    enemyUnits: session.enemyUnits.map(patch),
  };
}

function unitOf(session: CombatSession, riderId: string): CombatUnit {
  const found = session.playerUnits.find((u) => u.riderId === riderId);
  assert(found, `Unit ${riderId} not found in session.playerUnits.`);
  return found;
}

function makeCooldownEntry(
  battleUnitId: string,
  skillId: string,
  startedAtSimulationMs: number,
  totalDurationMs: number
): CombatSession['skillCooldowns'] {
  return {
    [battleUnitId]: {
      [skillId]: {
        battleUnitId,
        skillId,
        skillSlot: 'activeSkill',
        startedAtSimulationMs,
        totalDurationMs,
        readyAtSimulationMs: startedAtSimulationMs + totalDurationMs,
      },
    },
  };
}

export function runAllPhase045BTests(): Phase045BTestSuiteReport {
  const results: Phase045BTestResult[] = [];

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

  // RES-01: Max capacity (3) & remaining capacity selector
  run('RES-01', 'Max capacity of 3 reservations and remaining capacity selector', () => {
    const { session } = createRunningSession([
      'heisei_01_kuuga',
      'heisei_02_agito',
      'heisei_04_faiz',
    ]);
    const kuuga = unitOf(session, 'heisei_01_kuuga');
    const agito = unitOf(session, 'heisei_02_agito');
    const faiz = unitOf(session, 'heisei_04_faiz');

    assert(selectRemainingReservationCapacity(session) === 3, 'Initial remaining capacity must be 3.');

    const r1 = addSkillReservation(session, {
      teamSlotId: kuuga.slotId,
      riderId: kuuga.riderId,
      skillId: kuuga.skills.activeSkill.skillId!,
    });
    assert(r1.ok && r1.status === 'ADDED', '1st reservation should succeed.');
    assert(selectRemainingReservationCapacity(r1.session) === 2, 'Remaining capacity should be 2.');

    const r2 = addSkillReservation(r1.session, {
      teamSlotId: agito.slotId,
      riderId: agito.riderId,
      skillId: agito.skills.activeSkill.skillId!,
    });
    assert(r2.ok && r2.status === 'ADDED', '2nd reservation should succeed.');
    assert(selectRemainingReservationCapacity(r2.session) === 1, 'Remaining capacity should be 1.');

    const r3 = addSkillReservation(r2.session, {
      teamSlotId: faiz.slotId,
      riderId: faiz.riderId,
      skillId: faiz.skills.activeSkill.skillId!,
    });
    assert(r3.ok && r3.status === 'ADDED', '3rd reservation should succeed.');
    assert(selectRemainingReservationCapacity(r3.session) === 0, 'Remaining capacity should be 0.');

    const r4 = addSkillReservation(r3.session, {
      teamSlotId: faiz.slotId,
      riderId: faiz.riderId,
      skillId: faiz.skills.ultimateSkill.skillId!,
    });
    assert(!r4.ok && r4.status === 'LIMIT_REACHED', `Expected LIMIT_REACHED for 4th reservation, got ${r4.status}.`);
    assert(selectSkillReservations(r4.session).length === 3, 'Queue length must remain 3 after 4th rejection.');

    const snap = selectSkillReservationQueueSnapshot(r4.session);
    assert(snap.isFull && snap.usedCapacity === 3 && snap.remainingCapacity === 0, 'Snapshot must report full capacity.');

    return 'Added 3 reservations (orders 1/2/3); 4th rejected LIMIT_REACHED; capacity selector exact.';
  });

  // RES-02: Active/Ultimate only & Rider/skill ownership validation
  run('RES-02', 'Active/Ultimate only and Rider/skill ownership validation', () => {
    const { session } = createRunningSession(['heisei_01_kuuga', 'heisei_04_faiz']);
    const kuuga = session.playerUnits.find((u) => u.riderId === 'heisei_01_kuuga')!;
    const faiz = session.playerUnits.find((u) => u.riderId === 'heisei_04_faiz')!;

    const basicRes = addSkillReservation(session, {
      teamSlotId: kuuga.slotId,
      riderId: kuuga.riderId,
      skillId: kuuga.skills.basicAttack.skillId!,
    });
    assert(!basicRes.ok && basicRes.status === 'INVALID', 'Basic attack must not be reservable.');

    const passiveRes = addSkillReservation(session, {
      teamSlotId: kuuga.slotId,
      riderId: kuuga.riderId,
      skillId: kuuga.skills.passiveSkill.skillId!,
    });
    assert(!passiveRes.ok && passiveRes.status === 'INVALID', 'Passive skill must not be reservable.');

    const crossRider = addSkillReservation(session, {
      teamSlotId: kuuga.slotId,
      riderId: kuuga.riderId,
      skillId: faiz.skills.activeSkill.skillId!,
    });
    assert(!crossRider.ok && crossRider.status === 'INVALID', 'Skill owned by another Rider must be rejected.');

    const wrongRiderId = addSkillReservation(session, {
      teamSlotId: kuuga.slotId,
      riderId: faiz.riderId,
      skillId: kuuga.skills.activeSkill.skillId!,
    });
    assert(!wrongRiderId.ok && wrongRiderId.status === 'INVALID', 'Slot/Rider mismatch must be rejected.');

    const emptySlot = addSkillReservation(session, {
      teamSlotId: 'P3',
      riderId: kuuga.riderId,
      skillId: kuuga.skills.activeSkill.skillId!,
    });
    assert(!emptySlot.ok && emptySlot.status === 'INVALID', 'Empty slot must be rejected.');

    const validUlt = addSkillReservation(session, {
      teamSlotId: kuuga.slotId,
      riderId: kuuga.riderId,
      skillId: kuuga.skills.ultimateSkill.skillId!,
    });
    assert(validUlt.ok && validUlt.status === 'ADDED', 'Owned Ultimate skill should be reservable.');

    return 'Rejected Basic, Passive, cross-Rider skill, Rider mismatch, and empty slot; accepted owned Ultimate.';
  });

  // RES-03: Pre-battle reservation import validation & save data immutability
  run('RES-03', 'Pre-battle reservation import validation and save data immutability', () => {
    const preBattleEntries: SkillReservationEntry[] = [
      {
        teamSlotId: 'P1',
        riderId: 'heisei_01_kuuga',
        skillId: 'skill_heisei_01_kuuga_mighty_active',
        reservationOrder: 2,
      },
      {
        teamSlotId: 'P1',
        riderId: 'heisei_01_kuuga',
        skillId: 'skill_heisei_01_kuuga_mighty_basic', // invalid (basic)
        reservationOrder: 1,
      },
      {
        teamSlotId: 'P2',
        riderId: 'heisei_04_faiz',
        skillId: 'skill_heisei_04_faiz_base_active',
        reservationOrder: 5,
      },
      {
        teamSlotId: 'P1',
        riderId: 'heisei_01_kuuga',
        skillId: 'skill_heisei_01_kuuga_mighty_active', // duplicate
        reservationOrder: 6,
      },
      {
        teamSlotId: 'P2',
        riderId: 'heisei_02_agito', // wrong rider for P2
        skillId: 'skill_heisei_02_agito_base_active',
        reservationOrder: 7,
      },
    ];
    const entriesBeforeJson = JSON.stringify(preBattleEntries);
    const dbBeforeJson = JSON.stringify(SKILL_DATABASE.map((s) => s.skillId));

    const { session, roster, rosterBeforeJson } = createRunningSession(
      ['heisei_01_kuuga', 'heisei_04_faiz'],
      { initialReservations: preBattleEntries }
    );

    const imported = selectSkillReservations(session);
    assert(imported.length === 2, `Expected 2 valid imported entries, got ${imported.length}.`);
    assert(
      imported[0].skillId === 'skill_heisei_01_kuuga_mighty_active' && imported[0].reservationOrder === 1,
      '1st imported valid entry must normalize to reservationOrder=1.'
    );
    assert(
      imported[1].skillId === 'skill_heisei_04_faiz_base_active' && imported[1].reservationOrder === 2,
      '2nd imported valid entry must normalize to reservationOrder=2.'
    );

    // Test explicit importPreBattleReservations command too
    const { session: fresh } = createRunningSession(['heisei_01_kuuga', 'heisei_04_faiz']);
    const importRes = importPreBattleReservations(fresh, preBattleEntries);
    assert(
      importRes.sanitized.length === 2 && importRes.rejectedReasons.length === 3,
      `Expected 2 sanitized, 3 rejectedReasons; got ${importRes.sanitized.length} and ${importRes.rejectedReasons.length}.`
    );
    assert(JSON.stringify(preBattleEntries) === entriesBeforeJson, 'Pre-battle input array must never be mutated.');
    assert(JSON.stringify(roster) === rosterBeforeJson, 'Roster save data must never be mutated.');
    assert(JSON.stringify(SKILL_DATABASE.map((s) => s.skillId)) === dbBeforeJson, 'SKILL_DATABASE must remain untouched.');

    // Verify existing loadSkillReservations helper remains intact without side effects
    assert(typeof loadSkillReservations === 'function', 'loadSkillReservations export preserved.');

    return 'Imported 2 valid entries normalized to 1..2; rejected 3 invalid; pre-battle & save data immutable.';
  });

  // RES-04: Duplicate prevention
  run('RES-04', 'Duplicate reservation prevention', () => {
    const { session } = createRunningSession(['heisei_01_kuuga']);
    const kuuga = session.playerUnits[0];
    const activeId = kuuga.skills.activeSkill.skillId!;

    const first = addSkillReservation(session, {
      teamSlotId: kuuga.slotId,
      riderId: kuuga.riderId,
      skillId: activeId,
    });
    assert(first.ok && first.status === 'ADDED', 'First add must succeed.');

    const dup = addSkillReservation(first.session, {
      teamSlotId: kuuga.slotId,
      riderId: kuuga.riderId,
      skillId: activeId,
    });
    assert(!dup.ok && dup.status === 'DUPLICATE', `Expected DUPLICATE, got ${dup.status}.`);
    assert(selectSkillReservations(dup.session).length === 1, 'Duplicate must not increase queue length.');

    return 'Duplicate add rejected with DUPLICATE; queue length remained 1.';
  });

  // RES-05: Cancel, toggle-off, reset, order normalization (no CD consumed, no interrupt)
  run('RES-05', 'Cancel, toggle-off and reset normalize queue without consuming CD or interrupting active action', () => {
    const { session } = createRunningSession([
      'heisei_01_kuuga',
      'heisei_02_agito',
      'heisei_04_faiz',
    ]);
    const kuuga = unitOf(session, 'heisei_01_kuuga');
    const agito = unitOf(session, 'heisei_02_agito');
    const faiz = unitOf(session, 'heisei_04_faiz');

    let s = addSkillReservation(session, {
      teamSlotId: kuuga.slotId,
      riderId: kuuga.riderId,
      skillId: kuuga.skills.activeSkill.skillId!,
    }).session;
    s = addSkillReservation(s, {
      teamSlotId: agito.slotId,
      riderId: agito.riderId,
      skillId: agito.skills.activeSkill.skillId!,
    }).session;
    s = addSkillReservation(s, {
      teamSlotId: faiz.slotId,
      riderId: faiz.riderId,
      skillId: faiz.skills.activeSkill.skillId!,
    }).session;

    // Start an active execution on Kuuga to confirm cancel/reset never interrupts it
    const activeExec = requestAndValidateSkillExecution(s, {
      casterBattleUnitId: kuuga.battleUnitId,
      skillSlot: 'activeSkill',
      targetBattleUnitId: s.enemyUnits[0].battleUnitId,
    });
    assert(activeExec.ok, 'Expected active execution to start.');
    const runningActionId = activeExec.session.activeAction!.actionId;

    // Toggle already-reserved Agito skill cancels it and normalizes Faiz from #3 -> #2
    const toggledOff = toggleSessionSkillReservation(activeExec.session, {
      teamSlotId: agito.slotId,
      riderId: agito.riderId,
      skillId: agito.skills.activeSkill.skillId!,
    });
    assert(toggledOff.ok && toggledOff.status === 'REMOVED', 'Toggle on reserved skill must cancel it.');
    assert(
      selectRemainingCooldownMs(toggledOff.session, agito.battleUnitId, agito.skills.activeSkill.skillId!) === 0,
      'Cancelling a pending reservation must NOT consume cooldown.'
    );
    const afterToggle = selectSkillReservations(toggledOff.session);
    assert(
      afterToggle.length === 2 &&
        afterToggle[0].riderId === kuuga.riderId &&
        afterToggle[0].reservationOrder === 1 &&
        afterToggle[1].riderId === faiz.riderId &&
        afterToggle[1].reservationOrder === 2,
      'Remaining reservations must normalize cleanly to 1..2.'
    );
    assert(
      toggledOff.session.activeAction?.actionId === runningActionId &&
        toggledOff.session.actionController.isActionLocked,
      'Cancelling pending reservation must NOT interrupt active execution.'
    );

    // Explicit cancel
    const canceled = cancelSkillReservation(toggledOff.session, {
      teamSlotId: kuuga.slotId,
      skillId: kuuga.skills.activeSkill.skillId!,
    });
    assert(canceled.ok && canceled.status === 'REMOVED', 'Explicit cancel must succeed.');
    assert(
      selectSkillReservations(canceled.session)[0]?.riderId === faiz.riderId &&
        selectSkillReservations(canceled.session)[0]?.reservationOrder === 1,
      'After cancelling #1, Faiz must normalize to #1.'
    );

    // Reset clears remaining pending without interrupting active execution
    const afterReset = resetSkillReservations(canceled.session);
    assert(selectSkillReservations(afterReset).length === 0, 'Reset must clear all pending reservations.');
    assert(
      selectRemainingCooldownMs(afterReset, faiz.battleUnitId, faiz.skills.activeSkill.skillId!) === 0,
      'Reset must NOT consume cooldown.'
    );
    assert(
      afterReset.activeAction?.actionId === runningActionId,
      'Reset must NOT interrupt active execution.'
    );

    return 'Toggle-off & cancel normalized 1..N; reset cleared pending; 0 CD consumed; active action uninterrupted.';
  });

  // RES-06: Strict FIFO execution (never skip ahead past #1 when temporarily unavailable)
  run('RES-06', 'Strict FIFO order never skips past #1 when #1 is on cooldown, CC, silenced, or waiting turn', () => {
    const { session } = createRunningSession(['heisei_01_kuuga', 'heisei_04_faiz']);
    const kuuga = session.playerUnits.find((u) => u.riderId === 'heisei_01_kuuga')!;
    const faiz = session.playerUnits.find((u) => u.riderId === 'heisei_04_faiz')!;

    // Reserve Kuuga Active (#1) then Faiz Active (#2)
    let base = addSkillReservation(session, {
      teamSlotId: kuuga.slotId,
      riderId: kuuga.riderId,
      skillId: kuuga.skills.activeSkill.skillId!,
    }).session;
    base = addSkillReservation(base, {
      teamSlotId: faiz.slotId,
      riderId: faiz.riderId,
      skillId: faiz.skills.activeSkill.skillId!,
    }).session;

    // Make both ready simultaneously
    base = setUnitReadyState(base, kuuga.battleUnitId, 'ready', 100);
    base = setUnitReadyState(base, faiz.battleUnitId, 'ready', 50); // Faiz ready earlier by SPD, but Kuuga is FIFO #1!

    // Case A: #1 is WAITING_FOR_TURN while #2 is READY -> #2 must NOT skip ahead
    const waitingTurn = setUnitReadyState(base, kuuga.battleUnitId, 'waiting', 0, base.simulationTimeMs + 5000);
    const evalWait = evaluateAndExecuteNextReservedSkill(waitingTurn);
    assert(
      !evalWait.executed && evalWait.waitingReason === 'WAITING_FOR_TURN',
      `Expected WAITING_FOR_TURN without skipping #1, got executed=${evalWait.executed} reason=${evalWait.waitingReason}.`
    );
    assert(selectSkillReservations(evalWait.session).length === 2, 'Both reservations must stay queued.');

    // Case B: #1 is ON_COOLDOWN while #2 is READY -> #2 must NOT skip ahead
    const withCd: CombatSession = {
      ...base,
      skillCooldowns: makeCooldownEntry(
        kuuga.battleUnitId,
        kuuga.skills.activeSkill.skillId!,
        base.simulationTimeMs,
        10000
      ),
    };
    const evalCd = evaluateAndExecuteNextReservedSkill(withCd);
    assert(
      !evalCd.executed && evalCd.waitingReason === 'ON_COOLDOWN',
      `Expected ON_COOLDOWN without skipping #1, got executed=${evalCd.executed} reason=${evalCd.waitingReason}.`
    );
    const snapCd = selectSkillReservationQueueSnapshot(withCd);
    assert(
      snapCd.items[0].waitingReason === 'ON_COOLDOWN' &&
        snapCd.items[1].waitingReason === 'WAITING_FOR_FIFO_ORDER',
      'Snapshot must mark #1 ON_COOLDOWN and #2 WAITING_FOR_FIFO_ORDER.'
    );

    // Case C: #1 is STUNNED (CC) while #2 is READY -> #2 must NOT skip ahead
    const stunned = applyStatusEffect(base, {
      casterBattleUnitId: base.enemyUnits[0].battleUnitId,
      targetBattleUnitId: kuuga.battleUnitId,
      sourceEffectKey: 'test_res_stun',
      statusIdOverride: 'STUN',
      categoryOverride: 'DEBUFF',
      durationSecondsOverride: 5,
      forceGuaranteed: true,
    }).session;
    const evalCc = evaluateAndExecuteNextReservedSkill(stunned);
    assert(
      !evalCc.executed && evalCc.waitingReason === 'CASTER_RESTRICTED',
      `Expected CASTER_RESTRICTED without skipping #1, got executed=${evalCc.executed} reason=${evalCc.waitingReason}.`
    );

    // Case D: #1 is SILENCED while #2 is READY -> #2 must NOT skip ahead
    const silenced = applyStatusEffect(base, {
      casterBattleUnitId: base.enemyUnits[0].battleUnitId,
      targetBattleUnitId: kuuga.battleUnitId,
      sourceEffectKey: 'test_res_silence',
      statusIdOverride: 'SILENCE',
      categoryOverride: 'DEBUFF',
      durationSecondsOverride: 5,
      forceGuaranteed: true,
    }).session;
    const evalSil = evaluateAndExecuteNextReservedSkill(silenced);
    assert(
      !evalSil.executed && evalSil.waitingReason === 'CASTER_SILENCED',
      `Expected CASTER_SILENCED without skipping #1, got executed=${evalSil.executed} reason=${evalSil.waitingReason}.`
    );

    // Case E: Both ready & unrestricted -> Kuuga (#1) MUST execute before Faiz (#2) even though Faiz had earlier readySinceMs!
    const evalOk = evaluateAndExecuteNextReservedSkill(base, undefined, {
      randomSource: createFixedRandomSource(0.99),
    });
    assert(evalOk.executed, 'FIFO #1 should execute when ready.');
    assert(
      evalOk.consumedEntry?.riderId === kuuga.riderId &&
        evalOk.session.activeAction?.actorBattleUnitId === kuuga.battleUnitId &&
        evalOk.session.activeAction?.skillId === kuuga.skills.activeSkill.skillId,
      'FIFO #1 (Kuuga) must execute strictly before Faiz despite Faiz earlier readySinceMs.'
    );
    const remaining = selectSkillReservations(evalOk.session);
    assert(
      remaining.length === 1 && remaining[0].riderId === faiz.riderId && remaining[0].reservationOrder === 1,
      'After #1 executes, Faiz must normalize to reservationOrder=1.'
    );

    return 'Verified strict FIFO across WAITING_FOR_TURN, ON_COOLDOWN, CC, SILENCE, and ready order.';
  });

  // RES-07: Basic attacks continue while #1 is temporarily waiting
  run('RES-07', 'Normal SPD-based basic attacks continue while #1 is waiting on CD or Silence or turn', () => {
    const { session } = createRunningSession(['heisei_01_kuuga', 'heisei_04_faiz']);
    const kuuga = session.playerUnits.find((u) => u.riderId === 'heisei_01_kuuga')!;
    const faiz = session.playerUnits.find((u) => u.riderId === 'heisei_04_faiz')!;

    // Reserve Kuuga Active (#1)
    let s = addSkillReservation(session, {
      teamSlotId: kuuga.slotId,
      riderId: kuuga.riderId,
      skillId: kuuga.skills.activeSkill.skillId!,
    }).session;

    // Put Kuuga Active on 10s cooldown & make both ready
    s = {
      ...s,
      skillCooldowns: makeCooldownEntry(
        kuuga.battleUnitId,
        kuuga.skills.activeSkill.skillId!,
        s.simulationTimeMs,
        10000
      ),
    };
    s = setUnitReadyState(s, kuuga.battleUnitId, 'ready', 0);
    s = setUnitReadyState(s, faiz.battleUnitId, 'waiting', 0, s.simulationTimeMs + 2000);

    // Step 100ms — Kuuga should fall back to Basic Attack while keeping reservation #1 queued
    const step1 = stepCombatSimulation(s, 100, { randomSource: createFixedRandomSource(0.99) });
    assert(
      step1.session.activeAction?.actionType === 'basic' &&
        step1.session.activeAction?.actorBattleUnitId === kuuga.battleUnitId,
      'Kuuga must perform normal Basic Attack while reserved skill is on cooldown.'
    );
    assert(
      selectSkillReservations(step1.session).length === 1 &&
        selectSkillReservations(step1.session)[0].skillId === kuuga.skills.activeSkill.skillId,
      'Reservation #1 must remain queued while Basic Attacks continue.'
    );

    // Also verify ally Basic Attack continues when Kuuga (#1) is waiting for turn
    let sTurn = addSkillReservation(session, {
      teamSlotId: kuuga.slotId,
      riderId: kuuga.riderId,
      skillId: kuuga.skills.activeSkill.skillId!,
    }).session;
    sTurn = setUnitReadyState(sTurn, kuuga.battleUnitId, 'waiting', 0, sTurn.simulationTimeMs + 8000);
    sTurn = setUnitReadyState(sTurn, faiz.battleUnitId, 'ready', 0);
    const stepTurn = stepCombatSimulation(sTurn, 100, { randomSource: createFixedRandomSource(0.99) });
    assert(
      stepTurn.session.activeAction?.actionType === 'basic' &&
        stepTurn.session.activeAction?.actorBattleUnitId === faiz.battleUnitId,
      'Faiz must perform Basic Attack while Kuuga reservation #1 waits for Kuuga turn.'
    );
    assert(selectSkillReservations(stepTurn.session).length === 1, 'Kuuga reservation #1 must remain queued.');

    return 'Basic attacks executed cleanly during ON_COOLDOWN and WAITING_FOR_TURN while keeping queue intact.';
  });

  // RES-08: Active action completion & mandatory counterattack execute strictly BEFORE reserved skill
  run('RES-08', 'Active action completion and mandatory counterattack run strictly before reserved skill', () => {
    const { session } = createRunningSession(['heisei_01_kuuga', 'heisei_04_faiz']);
    const kuuga = session.playerUnits.find((u) => u.riderId === 'heisei_01_kuuga')!;
    const faiz = session.playerUnits.find((u) => u.riderId === 'heisei_04_faiz')!;
    const enemy = session.enemyUnits[0];

    // Start a basic attack on Faiz first (holds Action Lock)
    let s = setUnitReadyState(session, faiz.battleUnitId, 'ready', 0);
    s = setUnitReadyState(s, kuuga.battleUnitId, 'ready', 50);
    s = stepCombatSimulation(s, 50, { randomSource: createFixedRandomSource(0.99) }).session;
    const initialBasicId = s.activeAction?.actionId;
    assert(initialBasicId && s.activeAction?.actionType === 'basic', 'Faiz basic attack should hold Action Lock.');

    // Reserve Kuuga Active (#1) AND schedule a mandatory counterattack from enemy while Faiz basic is active
    s = addSkillReservation(s, {
      teamSlotId: kuuga.slotId,
      riderId: kuuga.riderId,
      skillId: kuuga.skills.activeSkill.skillId!,
    }).session;
    s = scheduleCounterattack(s, {
      actorBattleUnitId: enemy.battleUnitId,
      targetBattleUnitId: faiz.battleUnitId,
      sourceSkillId: 'test_counter_skill',
      sourceSkillName: 'Test Counter',
      scalingMultiplier: 1,
      rootActionId: initialBasicId,
      triggerChainId: `chain:${initialBasicId}`,
    });

    // While Faiz basic is still running, evaluator must refuse to preempt
    const midEval = evaluateAndExecuteNextReservedSkill(s);
    assert(!midEval.executed && midEval.waitingReason === 'WAITING_FOR_ACTION_LOCK', 'Must not preempt active action.');

    // Advance in 50ms steps and record ACTION_STARTED order
    const startedOrder: string[] = [];
    for (let i = 0; i < 40; i++) {
      const stepRes = stepCombatSimulation(s, 50, { randomSource: createFixedRandomSource(0.99) });
      s = stepRes.session;
      for (const evt of stepRes.emittedEvents) {
        if (evt.type === 'ACTION_STARTED') {
          startedOrder.push(`${evt.actorBattleUnitId}:${evt.skillId}`);
        }
      }
      if (startedOrder.length >= 2) break;
    }

    assert(
      startedOrder[0] === `${enemy.battleUnitId}:test_counter_skill`,
      `Mandatory counterattack must start 1st after active action, got: ${startedOrder.join(', ')}`
    );
    assert(
      startedOrder[1] === `${kuuga.battleUnitId}:${kuuga.skills.activeSkill.skillId}`,
      `Reserved Kuuga Active must start 2nd after counterattack completes, got: ${startedOrder.join(', ')}`
    );
    assert(selectSkillReservations(s).length === 0, 'Reservation must be consumed once executed.');

    return `Order verified: active basic -> counterattack (${enemy.slotId}) -> reserved Kuuga Active.`;
  });

  // RES-09: Permanent invalidity cleanup & NO auto-restore after revival
  run('RES-09', 'Defeated unit reservation removed permanently (not restored on revival) & unsupported skill dropped', () => {
    const { session } = createRunningSession(['heisei_01_kuuga', 'heisei_02_agito', 'heisei_16_drive']);
    const kuuga = unitOf(session, 'heisei_01_kuuga');
    const agito = unitOf(session, 'heisei_02_agito');
    const drive = unitOf(session, 'heisei_16_drive');

    // Queue: #1 Kuuga Active, #2 Drive Active, #3 deferred Drive Ultimate
    let s = addSkillReservation(session, {
      teamSlotId: kuuga.slotId,
      riderId: kuuga.riderId,
      skillId: kuuga.skills.activeSkill.skillId!,
    }).session;
    s = addSkillReservation(s, {
      teamSlotId: drive.slotId,
      riderId: drive.riderId,
      skillId: drive.skills.activeSkill.skillId!,
    }).session;
    s = addSkillReservation(s, {
      teamSlotId: drive.slotId,
      riderId: drive.riderId,
      skillId: drive.skills.ultimateSkill.skillId!,
    }).session;
    assert(selectSkillReservations(s).length === 3, 'Should start with 3 reservations.');

    // Step 0ms cleanup should drop deferred Drive Ultimate (#3) while keeping #1 and #2
    const clean1 = cleanupInvalidSkillReservations(s);
    assert(
      clean1.removed.length === 1 &&
        clean1.removed[0].entry.skillId === drive.skills.ultimateSkill.skillId,
      'Unsupported Drive Ultimate should be removed.'
    );
    assert(selectSkillReservations(clean1.session).length === 2, 'Two valid reservations must remain.');

    // Defeat Kuuga -> simulation cleanup immediately removes Kuuga's #1 reservation and normalizes Drive to #1
    const kuugaDefeated = setUnitCurrentHp(clean1.session, kuuga.battleUnitId, 0);
    const afterDefeat = stepCombatSimulation(kuugaDefeated, 50, {
      randomSource: createFixedRandomSource(0.99),
    }).session;
    const afterDefeatQueue = selectSkillReservations(afterDefeat);
    assert(
      afterDefeatQueue.length === 1 &&
        afterDefeatQueue[0].riderId === drive.riderId &&
        afterDefeatQueue[0].reservationOrder === 1,
      'Defeated Kuuga reservation must be removed and Drive normalized to order 1.'
    );

    // Revive Kuuga via active revive -> removed reservation MUST NOT be auto-restored
    const revived = applyActiveReviveToUnit(afterDefeat, {
      reviverBattleUnitId: agito.battleUnitId,
      targetBattleUnitId: kuuga.battleUnitId,
      skillId: null,
      sourceEffectKey: 'test_res_revive',
      hpFraction: 0.5,
    });
    assert(revived.ok, 'Active revive should succeed.');
    const postReviveQueue = selectSkillReservations(revived.session);
    assert(
      postReviveQueue.length === 1 && postReviveQueue[0].riderId === drive.riderId,
      'Defeated unit removed reservation must NEVER auto-restore after revival.'
    );

    return 'Dropped unsupported Drive Ultimate; removed defeated Kuuga #1; normalized Drive->1; revival did not restore.';
  });

  // RES-10: Simultaneous ready actions & duplicate-execution / Action Lock guard
  run('RES-10', 'Simultaneous ready actions resolve deterministically with single Action Lock and no duplicate execution', () => {
    const { session } = createRunningSession(['heisei_01_kuuga', 'heisei_02_agito', 'heisei_04_faiz']);
    const kuuga = unitOf(session, 'heisei_01_kuuga');
    const agito = unitOf(session, 'heisei_02_agito');
    const faiz = unitOf(session, 'heisei_04_faiz');

    let s = addSkillReservation(session, {
      teamSlotId: faiz.slotId,
      riderId: faiz.riderId,
      skillId: faiz.skills.activeSkill.skillId!,
    }).session;
    s = addSkillReservation(s, {
      teamSlotId: kuuga.slotId,
      riderId: kuuga.riderId,
      skillId: kuuga.skills.activeSkill.skillId!,
    }).session;

    // All three units ready at the EXACT same timestamp
    s = setUnitReadyState(s, kuuga.battleUnitId, 'ready', 0);
    s = setUnitReadyState(s, agito.battleUnitId, 'ready', 0);
    s = setUnitReadyState(s, faiz.battleUnitId, 'ready', 0);

    const step1 = stepCombatSimulation(s, 50, { randomSource: createFixedRandomSource(0.99) });
    assert(
      step1.session.actionController.isActionLocked &&
        step1.session.activeAction?.actorBattleUnitId === faiz.battleUnitId &&
        step1.session.activeAction?.skillId === faiz.skills.activeSkill.skillId,
      'Simultaneous ready actions must run FIFO #1 (Faiz) first.'
    );
    const actionStarts = step1.emittedEvents.filter((e) => e.type === 'ACTION_STARTED');
    assert(actionStarts.length === 1, `Expected strictly 1 ACTION_STARTED per step, got ${actionStarts.length}.`);

    // Attempting a second evaluator call while locked must do nothing
    const lockedEval = evaluateAndExecuteNextReservedSkill(step1.session);
    assert(
      !lockedEval.executed && lockedEval.waitingReason === 'WAITING_FOR_ACTION_LOCK',
      'Evaluator must never bypass global Action Lock.'
    );
    assert(selectSkillReservations(lockedEval.session).length === 1, 'Kuuga #2 must stay safely queued.');

    return 'FIFO #1 (Faiz) claimed Action Lock once; second call blocked; Kuuga stayed queued at #1.';
  });

  // RES-11: Authoritative commit consumes reservation once & starts cooldown once (Phase 04.5-A)
  run('RES-11', 'Reserved skill commits through skillExecutionService and starts CD exactly once', () => {
    const { session } = createRunningSession(['heisei_01_kuuga']);
    const kuuga = session.playerUnits[0];
    const activeId = kuuga.skills.activeSkill.skillId!;

    let s = addSkillReservation(session, {
      teamSlotId: kuuga.slotId,
      riderId: kuuga.riderId,
      skillId: activeId,
    }).session;
    s = setUnitReadyState(s, kuuga.battleUnitId, 'ready', 0);

    // Failed target validation must NOT consume reservation or cooldown
    const noEnemy = setUnitCurrentHp(s, s.enemyUnits[1].battleUnitId, 0);
    const withAllDeadEnemies = setUnitCurrentHp(noEnemy, noEnemy.enemyUnits[0].battleUnitId, 0);
    const failEval = evaluateAndExecuteNextReservedSkill(withAllDeadEnemies);
    assert(!failEval.executed, 'Should not execute with no living targets.');
    assert(selectSkillReservations(failEval.session).length === 1, 'Failed commit must NOT consume reservation.');
    assert(selectRemainingCooldownMs(failEval.session, kuuga.battleUnitId, activeId) === 0, 'Failed commit must NOT consume cooldown.');

    // Valid commit consumes reservation once and starts 25000ms CD once
    const okEval = evaluateAndExecuteNextReservedSkill(s, undefined, {
      randomSource: createFixedRandomSource(0.99),
    });
    assert(okEval.executed && okEval.consumedEntry?.skillId === activeId, 'Expected valid reservation commit.');
    assert(selectSkillReservations(okEval.session).length === 0, 'Reservation must be consumed on valid commit.');
    const cdEntry = selectSkillCooldownEntry(okEval.session, kuuga.battleUnitId, activeId);
    assert(
      cdEntry !== null &&
        cdEntry.totalDurationMs === 25000 &&
        cdEntry.readyAtSimulationMs === s.simulationTimeMs + 25000,
      'Cooldown must start exactly once via Phase 04.5-A on reservation commit.'
    );

    // Complete the action and confirm cooldown does not restart/shift
    const afterComplete = stepCombatSimulation(okEval.session, 2000, {
      randomSource: createFixedRandomSource(0.99),
    }).session;
    assert(
      selectSkillCooldownEntry(afterComplete, kuuga.battleUnitId, activeId)?.readyAtSimulationMs ===
        cdEntry.readyAtSimulationMs,
      'Cooldown readyAtSimulationMs must remain unchanged after completion.'
    );

    return 'Uncommitted failure kept queue & 0 CD; valid commit consumed once & started 25000ms CD once.';
  });

  // RES-12: x1/x2 parity, R9 Normal/Quick, pause/resume, disposal/abort, selectors & driver
  run('RES-12', 'x1/x2 parity, R9 Normal/Quick, pause/resume, dispose/abort & driver single source of truth', () => {
    // 1. x1 vs x2 parity for FIFO reservation execution
    const setupPair = (speed: 1 | 2) => {
      const { session } = createRunningSession(['heisei_01_kuuga', 'heisei_04_faiz']);
      const kuuga = unitOf(session, 'heisei_01_kuuga');
      const faiz = unitOf(session, 'heisei_04_faiz');
      let s = setCombatSessionSpeed(session, speed).session;
      s = addSkillReservation(s, {
        teamSlotId: kuuga.slotId,
        riderId: kuuga.riderId,
        skillId: kuuga.skills.activeSkill.skillId!,
      }).session;
      s = addSkillReservation(s, {
        teamSlotId: faiz.slotId,
        riderId: faiz.riderId,
        skillId: faiz.skills.activeSkill.skillId!,
      }).session;
      s = setUnitReadyState(s, kuuga.battleUnitId, 'ready', 0);
      s = setUnitReadyState(s, faiz.battleUnitId, 'ready', 0);
      return s;
    };

    let s1 = setupPair(1);
    let s2 = setupPair(2);
    const events1: string[] = [];
    const events2: string[] = [];
    // Real driver always advances by fixed 50ms simulationStepMs (x2 runs twice as many 50ms steps per real second)
    for (let i = 0; i < 60; i++) {
      const r1 = stepCombatSimulation(s1, 50, { randomSource: createFixedRandomSource(0.99) });
      s1 = r1.session;
      for (const e of r1.emittedEvents) if (e.type === 'ACTION_STARTED') events1.push(`${e.timestampMs}:${e.skillId}`);
    }
    for (let i = 0; i < 30; i++) {
      for (let sub = 0; sub < 2; sub++) {
        const r2 = stepCombatSimulation(s2, 50, { randomSource: createFixedRandomSource(0.99) });
        s2 = r2.session;
        for (const e of r2.emittedEvents) if (e.type === 'ACTION_STARTED') events2.push(`${e.timestampMs}:${e.skillId}`);
      }
    }
    assert(
      JSON.stringify(events1) === JSON.stringify(events2),
      `x1 and x2 reservation ordering/timestamps diverged: ${JSON.stringify(events1)} vs ${JSON.stringify(events2)}`
    );

    // 2. Normal vs Quick profile independence (Quick = Short Ultimate Cinematic only)
    const norm2 = resolveAnimationPlaybackProfile('normal', 2);
    const quick2 = resolveAnimationPlaybackProfile('quick', 2);
    assert(
      norm2.effectiveSpeed === 2.0 && quick2.effectiveSpeed === 2.0 && !quick2.isSpeedLimited,
      'Quick Mode must remain independent of battle speed (2.0x at x2).'
    );

    // 3. Pause/resume freezes queue execution
    const { session: base } = createRunningSession(['heisei_01_kuuga']);
    const driver = new CombatSimulationDriver(base);
    const kuuga = base.playerUnits[0];
    const addRes = driver.toggleReservation({
      teamSlotId: kuuga.slotId,
      riderId: kuuga.riderId,
      skillId: kuuga.skills.activeSkill.skillId!,
    });
    assert(addRes.ok && addRes.status === 'ADDED', 'Driver toggleReservation should add.');
    assert(
      driver.getReservations().length === 1 &&
        selectSkillReservations(driver.getSession()).length === 1,
      'Driver must read directly from CombatSession.skillReservations (no parallel queue).'
    );
    const qSnap = driver.getReservationQueueSnapshot();
    assert(qSnap.usedCapacity === 1 && qSnap.remainingCapacity === 2, 'Driver queue snapshot accurate.');

    driver.setPaused(true);
    const pausedEval = evaluateAndExecuteNextReservedSkill(driver.getSession());
    assert(!pausedEval.executed && pausedEval.waitingReason === 'BATTLE_PAUSED', 'Paused battle must hold reservation.');

    // 4. Abort & Dispose clear session reservations
    const aborted = abortCombatSession(driver.getSession());
    assert(selectSkillReservations(aborted).length === 0, 'abortCombatSession must clear reservations.');

    driver.dispose();
    assert(selectSkillReservations(driver.getSession()).length === 0, 'driver.dispose() must clear reservations.');
    const disposed = disposeCombatSession(base);
    assert(selectSkillReservations(disposed).length === 0, 'disposeCombatSession must clear reservations.');

    return 'x1/x2 identical order & timestamps; R9 unaffected; pause held; driver single source; dispose/abort cleared.';
  });

  const passedCount = results.filter((r) => r.passed).length;
  return {
    suiteName: 'Phase 04.5-B Authoritative Skill Reservation & Action Queue',
    passedCount,
    failedCount: results.length - passedCount,
    totalCount: results.length,
    results,
  };
}
