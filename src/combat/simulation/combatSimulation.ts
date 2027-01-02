/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.3.3 Real-Time Sequential Combat Simulation
 *
 * Authoritative pure state transitions for:
 *  - Combat Session lifecycle (initializing -> opening -> running -> finished -> disposed)
 *  - Unscaled 1000ms BATTLE START opening sequence
 *  - Fixed-step simulation clock (ms internally, event-exact sub-stepping inside each step)
 *  - Individual SPD-based Action Timers (300000 / effectiveSPD)
 *  - Single global Action Lock & deterministic sequential Action Scheduler
 *  - Ready State holding (no bonus attack accumulation, no negative backlog)
 *  - Weighted Dynamic target resolution (60/20/20) & target locking (no mid-swing retargeting)
 *  - Authoritative Basic Attack definition resolution from Skill Database
 *  - Exact 600ms Basic Attack lifecycle (200ms windup / 100ms hit / 300ms recovery)
 *  - Exactly-once damage integration via Phase 04.3.2 Damage Engine
 *  - Post-completion Action Timer reset
 *  - Immediate defeated state handling (actionTiming -> inactive)
 *  - Terminal battle outcome detection (victory / defeat / draw)
 *  - Bounded rolling Combat Event Log (max 100 entries)
 *  - Read-only HSR-compatible Action Order selector
 *
 * STRICT PHASE BOUNDARIES:
 *  - NO Active / Ultimate / Passive skill execution
 *  - NO Skill cooldown progression, Energy, or Action Points
 *  - NO Buff/Debuff/DoT/Taunt/Stun/Healing/Shield creation
 *  - NO mutation of permanent Rider Database, Skill Database, Roster, or Saves
 */

import type { BattleSpeedMode } from '../../battleData';
import type { SkillDefinition } from '../../skillDatabase';
import {
  COMBAT_TIMING_CONFIG,
  buildEnemyCombatUnits,
  calculateActionIntervalMs,
  deriveActionTimerFromTiming,
  getAllCombatUnits,
  getCombatUnitById,
  getUnitRemainingWaitMs,
  getUnitShieldInstances,
  hasUnitDefeatedEventSinceRevive,
  initializeSessionSkillCooldowns,
  isUnitEligibleForAction,
  isUnitEligibleForNormalTarget,
  purgePendingStateForDefeatedUnit,
} from '../../combatState';
import type {
  ActionState,
  ActiveCombatAction,
  BattleControlMode,
  BattleLifecycleStatus,
  BattleOutcome,
  CombatDiagnostic,
  CombatEventRecord,
  CombatEventType,
  CombatSession,
  CombatUnit,
} from '../../combatState';
import {
  buildDamageRequestsFromSkill,
  calculateAndApplyDamage,
} from '../damage';
import type { CombatRandomSource, DamageResult } from '../damage';
import {
  buildBasicAttackTargetingConfig,
  createStatefulSeededRng,
  resolveTarget,
  validateLockedTargetAtHitTime,
} from '../targeting';
import type {
  LockedActionTargets,
  TargetResolutionResult,
} from '../targeting';
import {
  evaluateLethalSurvivalBeforeDefeat,
  expireUnitShields,
  getNextShieldExpirationMs,
  recordShieldAbsorptionEvents,
} from '../skills/supportEffects';
import {
  collectStatusDamageModifiers,
  decrementActionCountStatuses,
  getIncapacitatingCCName,
  getNextStatusEventMs,
  isUnitIncapacitatedByCC,
  processStatusEventsAt,
  recalculateUnitStatsAndTiming,
} from '../skills/statusEffects';
import {
  applyCardCommanderAfterActiveSupport,
  applyCardDivineGraceAfterHeal,
  applyCardIronDominionAfterActiveSkill,
  applyCardRisingForceAfterBasicAction,
  applyCardTacticalLinkAfterActiveSupport,
  consumeSacredProtectionAfterAction,
  restoreSacredProtectionAtTurnStart,
} from '../../cards/cardCombatPassives';
import {
  cleanupBattlePassives,
  collectPassiveDamageModifiers,
  dispatchPassiveEvent,
  evaluateHpThresholdPassivesForUnit,
  getNextPeriodicPassiveEventMs,
  initializeBattlePassives,
  popNextPendingCounterattack,
  processPeriodicPassivesAt,
  registerPassiveSubscriptionsForUnits,
  syncTeamAurasAndContinuousPassives,
} from '../skills/passiveEngine';
import {
  applyResolvedParametersToSkill,
  cleanupInvalidSkillReservations,
  clearEquipmentLifestealAccumulators,
  combineEquipmentDefensePenetration,
  evaluateAndExecuteNextReservedSkill,
  recordEligibleLifestealDamage,
  resolveNextScheduledSkillHit,
  resolvePostActionEquipmentLifesteal,
  resolveUnitSkillForExecution,
} from '../skills';
import type { SkillExecutionOptions } from '../skills';
import { createDevEnemyBasicAttackFixture } from './combatFixtures';

// =============================================================================
// TYPES
// =============================================================================

export interface BasicAttackResolution {
  readonly skill: SkillDefinition | null;
  readonly isTemporaryFixture: boolean;
  readonly missingReason?: string;
}

export interface CombatSimulationStepOptions {
  /** Optional injectable RNG source (passed straight to Phase 04.3.2 Damage Engine). */
  readonly randomSource?: CombatRandomSource;
  /** Optional injectable RNG source strictly for TARGET_SELECTION_RNG (separate from Damage RNG). */
  readonly targetingRandomSource?: CombatRandomSource;
  /** Optional developer-only forced Crit/Block flags for controlled tests. */
  readonly forceCritical?: boolean;
  readonly forceBlock?: boolean;
  /** @internal Optional isolated test override forwarded strictly to Skill Execution Service. */
  readonly resolvedSkillOverride?: SkillExecutionOptions['resolvedSkillOverride'];
  /** @internal Optional hook invoked at exact READY sub-step before Basic Attack scheduling. */
  readonly beforeScheduleNextAction?: (
    session: CombatSession,
    emitted: CombatEventRecord[]
  ) => CombatSession | null;
}

export interface CombatSimulationStepResult {
  readonly session: CombatSession;
  readonly emittedEvents: readonly CombatEventRecord[];
  readonly meaningfulChange: boolean;
}

export interface FutureActionOrderEntry {
  readonly battleUnitId: string;
  readonly riderId: string;
  readonly formId?: string;
  readonly displayName: string;
  readonly slotId: string;
  readonly side: 'player' | 'enemy';
  readonly effectiveSPD: number;
  readonly actionState: ActionState;
  readonly remainingWaitMs: number;
  readonly readySinceMs: number | null;
  readonly isExecuting: boolean;
}

// =============================================================================
// BOUNDED STRUCTURED EVENT HELPERS
// =============================================================================

function appendEvent(
  session: CombatSession,
  type: CombatEventType,
  params?: {
    timestampMs?: number;
    actorBattleUnitId?: string;
    targetBattleUnitId?: string;
    actionId?: string;
    skillId?: string;
    outcome?: BattleOutcome;
    damageResult?: DamageResult;
    message?: string;
    payload?: Readonly<Record<string, unknown>>;
  },
  emittedCollector?: CombatEventRecord[]
): CombatSession {
  const nextSeq = session.eventSequence + 1;
  const timestampMs = params?.timestampMs ?? session.simulationTimeMs;
  const event: CombatEventRecord = {
    eventId: `${session.sessionId}_evt_${String(nextSeq).padStart(4, '0')}`,
    sessionId: session.sessionId,
    timestampMs,
    timestampSeconds: timestampMs / 1000,
    type,
    actorBattleUnitId: params?.actorBattleUnitId,
    targetBattleUnitId: params?.targetBattleUnitId,
    actionId: params?.actionId,
    skillId: params?.skillId,
    outcome: params?.outcome,
    damageResult: params?.damageResult,
    message: params?.message,
    payload: params?.payload,
  };

  if (emittedCollector) {
    emittedCollector.push(event);
  }

  const maxEntries = COMBAT_TIMING_CONFIG.maxCombatLogEntries;
  const prevEvents = session.events;
  const nextEvents =
    prevEvents.length >= maxEntries
      ? [...prevEvents.slice(prevEvents.length - maxEntries + 1), event]
      : [...prevEvents, event];

  return {
    ...session,
    eventSequence: nextSeq,
    events: nextEvents,
  };
}

function appendDiagnostic(
  session: CombatSession,
  diagnostic: CombatDiagnostic
): CombatSession {
  return {
    ...session,
    diagnostics: [...session.diagnostics, diagnostic],
  };
}

// =============================================================================
// UNIT MAPPING & TIMING SYNC HELPERS
// =============================================================================

function updateUnitById(
  session: CombatSession,
  battleUnitId: string,
  updater: (unit: CombatUnit) => CombatUnit
): CombatSession {
  const mapList = (units: readonly CombatUnit[]): readonly CombatUnit[] => {
    let changed = false;
    const mapped = units.map((unit) => {
      if (unit.battleUnitId !== battleUnitId) return unit;
      const next = updater(unit);
      if (next !== unit) changed = true;
      return next;
    });
    return changed ? mapped : units;
  };

  const nextPlayers = mapList(session.playerUnits);
  const nextEnemies = mapList(session.enemyUnits);
  if (nextPlayers === session.playerUnits && nextEnemies === session.enemyUnits) {
    return session;
  }

  return {
    ...session,
    playerUnits: nextPlayers,
    enemyUnits: nextEnemies,
  };
}

function syncAllUnitActionTimers(session: CombatSession): CombatSession {
  const simTimeMs = session.simulationTimeMs;
  const syncList = (units: readonly CombatUnit[]): readonly CombatUnit[] => {
    let changed = false;
    const mapped = units.map((unit) => {
      const nextTimer = deriveActionTimerFromTiming(unit.actionTiming, simTimeMs);
      if (
        nextTimer.intervalSeconds === unit.actionTimer.intervalSeconds &&
        nextTimer.elapsedSeconds === unit.actionTimer.elapsedSeconds &&
        nextTimer.remainingSeconds === unit.actionTimer.remainingSeconds &&
        nextTimer.isReady === unit.actionTimer.isReady
      ) {
        return unit;
      }
      changed = true;
      return {
        ...unit,
        actionTimer: nextTimer,
      };
    });
    return changed ? mapped : units;
  };

  const nextPlayers = syncList(session.playerUnits);
  const nextEnemies = syncList(session.enemyUnits);
  if (nextPlayers === session.playerUnits && nextEnemies === session.enemyUnits) {
    return session;
  }

  return {
    ...session,
    playerUnits: nextPlayers,
    enemyUnits: nextEnemies,
  };
}

// =============================================================================
// DETERMINISTIC ACTION ORDER COMPARISON & TARGET RESOLUTION
// =============================================================================

/**
 * Approved tie-breaking order for READY units:
 *   1) Earliest readiness timestamp (readySinceMs ascending)
 *   2) Higher Effective SPD (descending)
 *   3) Stable Battle Unit ID (lexicographic ascending)
 * Never prioritizes player side, rarity, element, class, or insertion order.
 */
export function compareReadyUnits(a: CombatUnit, b: CombatUnit): number {
  const aReady = a.actionTiming.readySinceMs ?? Number.POSITIVE_INFINITY;
  const bReady = b.actionTiming.readySinceMs ?? Number.POSITIVE_INFINITY;
  const eps = COMBAT_TIMING_CONFIG.timestampEpsilonMs;

  if (Math.abs(aReady - bReady) > eps) {
    return aReady - bReady;
  }

  const spdDelta = b.effectiveStats.speed - a.effectiveStats.speed;
  if (spdDelta !== 0) {
    return spdDelta;
  }

  return a.battleUnitId.localeCompare(b.battleUnitId);
}

/**
 * Full Phase 04.3.3-A Basic Attack target resolution using the centralized
 * Weighted Dynamic Target Resolver and isolated TARGET_SELECTION_RNG stream.
 * Identical rules apply to both player and enemy units.
 */
export function resolveBasicAttackTargets(
  session: CombatSession,
  actor: CombatUnit,
  skill?: SkillDefinition | null,
  options?: {
    actionId?: string;
    targetingRandomSource?: CombatRandomSource;
  }
): { result: TargetResolutionResult; nextTargetingRngState: number } {
  const sessionRng = options?.targetingRandomSource
    ? null
    : createStatefulSeededRng(session.targetingRngState);
  const rng = options?.targetingRandomSource ?? sessionRng!;

  const targetingConfig = buildBasicAttackTargetingConfig(skill?.targeting);
  const result = resolveTarget({
    combatSessionId: session.sessionId,
    actorBattleUnitId: actor.battleUnitId,
    skillId: skill?.skillId ?? 'basic_attack',
    targetingConfig,
    combatState: session,
    actionId: options?.actionId,
    randomSource: rng,
  });

  return {
    result,
    nextTargetingRngState: sessionRng ? sessionRng.getState() : session.targetingRngState,
  };
}

/**
 * Convenience single-target wrapper returning the resolved primary target unit
 * from the centralized Weighted Dynamic Target Resolver (never mutates session).
 */
export function resolveBasicAttackTarget(
  session: CombatSession,
  actor: CombatUnit,
  options?: { targetingRandomSource?: CombatRandomSource }
): CombatUnit | null {
  const skill = resolveBasicAttackDefinition(actor).skill;
  const { result } = resolveBasicAttackTargets(session, actor, skill, options);
  if (!result.success || !result.primaryTargetId) return null;
  return getCombatUnitById(session, result.primaryTargetId);
}

/**
 * Resolves the Basic Attack SkillDefinition strictly from existing skill refs
 * (originating in skillDatabase.ts), or from the isolated dev fixture for
 * temporary enemy Villain Rider encounters.
 * Never fabricates replacement production abilities.
 */
export function resolveBasicAttackDefinition(unit: CombatUnit): BasicAttackResolution {
  if (unit.skills.basicAttack.available && unit.skills.basicAttack.definition) {
    return {
      skill: unit.skills.basicAttack.definition,
      isTemporaryFixture: false,
    };
  }

  if (unit.side === 'enemy' && unit.isTemporaryFixture) {
    return {
      skill: createDevEnemyBasicAttackFixture(unit.riderId, unit.displayName),
      isTemporaryFixture: true,
    };
  }

  return {
    skill: null,
    isTemporaryFixture: false,
    missingReason:
      unit.skills.basicAttack.missingReason ??
      `${unit.displayName} lacks a valid Basic Attack definition in Skill Database.`,
  };
}

// =============================================================================
// BATTLE OUTCOME DETECTION & TERMINAL TRANSITION
// =============================================================================

export function checkBattleOutcome(session: CombatSession): BattleOutcome | null {
  if (session.status === 'ERROR' || session.phase === 'disposed') {
    return null;
  }
  const hasLivingPlayer = session.playerUnits.some(isUnitEligibleForNormalTarget);
  const hasLivingEnemy = session.enemyUnits.some(isUnitEligibleForNormalTarget);

  if (hasLivingPlayer && !hasLivingEnemy) return 'victory';
  if (!hasLivingPlayer && hasLivingEnemy) return 'defeat';
  if (!hasLivingPlayer && !hasLivingEnemy) return 'draw';
  return null;
}

function outcomeToLifecycleStatus(outcome: BattleOutcome): BattleLifecycleStatus {
  switch (outcome) {
    case 'victory':
      return 'VICTORY';
    case 'defeat':
      return 'DEFEAT';
    case 'draw':
      return 'DRAW';
  }
}

function finalizeBattleOutcome(
  session: CombatSession,
  outcome: BattleOutcome,
  emittedCollector?: CombatEventRecord[]
): CombatSession {
  if (session.battleOutcome !== null || session.phase === 'finished') {
    return session;
  }

  const terminalAtMs = session.simulationTimeMs;
  let next: CombatSession = {
    ...session,
    phase: 'finished',
    status: outcomeToLifecycleStatus(outcome),
    battleOutcome: outcome,
    terminalAtMs,
    activeAction: null,
    actionController: {
      currentAction: null,
      isActionLocked: false,
    },
  };

  next = syncAllUnitActionTimers(next);
  next = appendEvent(
    next,
    'BATTLE_FINISHED',
    {
      timestampMs: terminalAtMs,
      outcome,
      message: `Battle finished: ${outcome.toUpperCase()}`,
    },
    emittedCollector
  );

  return next;
}

// =============================================================================
// PHASE 05.2 / 05.3 — MULTI-WAVE TRANSITIONS & BOSS PHASE EVALUATION
// =============================================================================

export interface WaveTransitionAdvanceResult {
  readonly session: CombatSession;
  readonly emittedEvents: readonly CombatEventRecord[];
  readonly meaningfulChange: boolean;
  readonly waveStarted: boolean;
}

export interface CampaignBalanceObservation {
  readonly stageId: string;
  readonly outcome: BattleOutcome | null;
  readonly durationSeconds: number;
  readonly wavesCleared: number;
  readonly totalWaves: number;
  readonly totalEnemiesDefeated: number;
  readonly livingPlayerCount: number;
  readonly totalPlayerCount: number;
  readonly playerDamageDealt: number;
  readonly playerDamageTaken: number;
  readonly bossEncountered: boolean;
  readonly bossDefeated: boolean;
  readonly bossPhaseTransitions: number;
}

/**
 * Evaluates exact-once Boss phase triggers for all living Boss units.
 * Single-phase bosses (bossPhases empty or omitted) remain strictly inert.
 */
export function evaluateBossPhaseTransitions(
  session: CombatSession,
  emittedCollector?: CombatEventRecord[],
  encounterEventKeys?: readonly string[]
): CombatSession {
  const livingBosses = session.enemyUnits.filter(
    (u) =>
      u.isBoss &&
      isUnitEligibleForNormalTarget(u) &&
      u.bossPhases &&
      u.bossPhases.length > 0
  );
  if (livingBosses.length === 0) return session;

  const triggered = new Set(session.bossPhaseTriggeredKeys ?? []);
  const eventKeySet = encounterEventKeys ? new Set(encounterEventKeys) : null;
  let next = session;

  for (const boss of livingBosses) {
    const phases = [...(boss.bossPhases ?? [])].sort(
      (a, b) => a.phaseNumber - b.phaseNumber
    );
    const hpRatio = boss.maxHp > 0 ? boss.currentHp / boss.maxHp : 0;

    for (const phase of phases) {
      const key = `${boss.battleUnitId}:${phase.phaseId}`;
      if (triggered.has(key)) continue;

      let shouldTrigger = false;
      if (phase.triggerType === 'HP_PERCENT') {
        const threshold = phase.hpPercentThreshold;
        if (typeof threshold === 'number' && Number.isFinite(threshold)) {
          shouldTrigger = hpRatio <= threshold / 100;
        }
      } else if (phase.triggerType === 'STATUS_ACTIVE') {
        shouldTrigger =
          Boolean(phase.statusId) &&
          boss.statusEffects.some((s) => s.statusId === phase.statusId);
      } else if (phase.triggerType === 'ENCOUNTER_EVENT') {
        shouldTrigger =
          Boolean(phase.encounterEventKey) &&
          Boolean(eventKeySet?.has(phase.encounterEventKey as string));
      }

      if (!shouldTrigger) continue;
      triggered.add(key);

      next = {
        ...next,
        bossPhaseTriggeredKeys: Array.from(triggered),
      };
      next = appendEvent(
        next,
        'BOSS_PHASE_CHANGED',
        {
          timestampMs: next.simulationTimeMs,
          actorBattleUnitId: boss.battleUnitId,
          message:
            phase.message ??
            `${boss.displayName} entered Phase ${phase.phaseNumber}: ${phase.label}`,
          payload: {
            phaseId: phase.phaseId,
            phaseNumber: phase.phaseNumber,
            label: phase.label,
            triggerType: phase.triggerType,
          },
        },
        emittedCollector
      );
    }
  }

  return next;
}

function beginWaveTransition(
  session: CombatSession,
  emittedCollector?: CombatEventRecord[]
): CombatSession {
  const remaining = session.remainingWaves ?? [];
  const nextWave = remaining[0];
  if (!nextWave) {
    return finalizeBattleOutcome(session, 'victory', emittedCollector);
  }

  const completedWaveNum = session.waveCurrent;
  const totalWaves = session.waveTotal;
  const completedLabel = `WAVE ${completedWaveNum}/${totalWaves} COMPLETE`;
  const nextLabel = nextWave.isBossWave
    ? `WAVE ${nextWave.waveNumber}/${totalWaves} · BOSS`
    : nextWave.isFinalWave
      ? `FINAL WAVE ${nextWave.waveNumber}/${totalWaves}`
      : `WAVE ${nextWave.waveNumber}/${totalWaves}`;
  const durationMs =
    typeof session.waveTransitionDurationMs === 'number' &&
    Number.isFinite(session.waveTransitionDurationMs) &&
    session.waveTransitionDurationMs > 0
      ? session.waveTransitionDurationMs
      : COMBAT_TIMING_CONFIG.waveTransitionDurationMs;

  let next: CombatSession = {
    ...session,
    waveTransitionState: 'TRANSITIONING',
    waveTransitionRemainingMs: durationMs,
    waveTransitionDurationMs: durationMs,
    waveTransitionCompletedLabel: completedLabel,
    waveTransitionNextLabel: nextLabel,
    waveTransitionNonce: (session.waveTransitionNonce ?? 0) + 1,
    activeAction: null,
    pendingCounterattacks: [],
    actionController: {
      currentAction: null,
      isActionLocked: false,
    },
  };

  next = appendEvent(
    next,
    'WAVE_COMPLETED',
    {
      timestampMs: next.simulationTimeMs,
      message: completedLabel,
      payload: {
        completedWaveNumber: completedWaveNum,
        totalWaves,
      },
    },
    emittedCollector
  );
  next = appendEvent(
    next,
    'WAVE_TRANSITION_STARTED',
    {
      timestampMs: next.simulationTimeMs,
      message: nextLabel,
      payload: {
        nextWaveNumber: nextWave.waveNumber,
        isBossWave: Boolean(nextWave.isBossWave),
        isFinalWave: Boolean(nextWave.isFinalWave),
        durationMs,
      },
    },
    emittedCollector
  );

  return next;
}

/**
 * Routes battle outcome checks so clearing a non-final wave begins a wave
 * transition instead of ending the battle. Defeat/Draw ALWAYS terminate immediately.
 */
function handleEncounterOutcome(
  session: CombatSession,
  outcome: BattleOutcome,
  emittedCollector?: CombatEventRecord[]
): CombatSession {
  if (outcome === 'victory' && (session.remainingWaves?.length ?? 0) > 0) {
    return beginWaveTransition(session, emittedCollector);
  }
  return finalizeBattleOutcome(session, outcome, emittedCollector);
}

/**
 * Advances the unscaled real-time wave transition banner and spawns the next wave
 * while preserving player HP, defeated allies, cooldowns, passives, statuses,
 * Auto Battle mode, and valid queued reservations.
 */
export function advanceWaveTransition(
  session: CombatSession,
  unscaledDeltaMs: number,
  options?: CombatSimulationStepOptions
): WaveTransitionAdvanceResult {
  if (
    session.phase !== 'running' ||
    session.isPaused ||
    session.battleOutcome !== null ||
    session.waveTransitionState !== 'TRANSITIONING' ||
    !Number.isFinite(unscaledDeltaMs) ||
    unscaledDeltaMs < 0
  ) {
    return {
      session,
      emittedEvents: [],
      meaningfulChange: false,
      waveStarted: false,
    };
  }

  const remainingMs = Math.max(
    0,
    (session.waveTransitionRemainingMs ?? 0) - unscaledDeltaMs
  );
  if (remainingMs > COMBAT_TIMING_CONFIG.timestampEpsilonMs) {
    return {
      session: {
        ...session,
        waveTransitionRemainingMs: remainingMs,
      },
      emittedEvents: [],
      meaningfulChange: false,
      waveStarted: false,
    };
  }

  const remainingWaves = session.remainingWaves ?? [];
  const nextWave = remainingWaves[0];
  const emitted: CombatEventRecord[] = [];
  if (!nextWave) {
    const finalized = finalizeBattleOutcome(
      {
        ...session,
        waveTransitionState: 'IDLE',
        waveTransitionRemainingMs: 0,
      },
      'victory',
      emitted
    );
    return {
      session: finalized,
      emittedEvents: emitted,
      meaningfulChange: true,
      waveStarted: false,
    };
  }

  const historicalEnemies = [
    ...(session.defeatedWaveEnemyHistory ?? []),
    ...session.enemyUnits,
  ];
  const buildRes = buildEnemyCombatUnits(
    session.sessionId,
    nextWave.enemies,
    nextWave.waveNumber,
    historicalEnemies.length * 10
  );
  const simTimeMs = session.simulationTimeMs;
  const spawnedEnemies = buildRes.enemyUnits.map((enemy) => {
    const intervalMs = enemy.actionTiming.actionIntervalMs;
    return {
      ...enemy,
      actionTiming: {
        ...enemy.actionTiming,
        actionState: 'waiting' as const,
        nextReadyAtMs: simTimeMs + intervalMs,
        readySinceMs: null,
        lastActionStartedAtMs: null,
        lastActionCompletedAtMs: null,
        completedActionCount: 0,
      },
    };
  });

  // Merge fresh cooldowns for newly spawned enemies while preserving ALL player cooldowns
  const enemyInitialCooldowns = initializeSessionSkillCooldowns(
    [],
    spawnedEnemies,
    simTimeMs
  );
  const mergedCooldowns = {
    ...(session.skillCooldowns ?? {}),
    ...enemyInitialCooldowns,
  };

  let next: CombatSession = {
    ...session,
    enemyUnits: spawnedEnemies,
    defeatedWaveEnemyHistory: historicalEnemies,
    remainingWaves: remainingWaves.slice(1),
    currentWaveIndex: (session.currentWaveIndex ?? 0) + 1,
    waveCurrent: nextWave.waveNumber,
    currentWaveIsBoss: Boolean(
      nextWave.isBossWave || spawnedEnemies.some((u) => u.isBoss)
    ),
    waveTransitionState: 'IDLE',
    waveTransitionRemainingMs: 0,
    waveTransitionCompletedLabel: null,
    waveTransitionNextLabel: null,
    skillCooldowns: mergedCooldowns,
    activeAction: null,
    pendingCounterattacks: [],
    actionController: {
      currentAction: null,
      isActionLocked: false,
    },
  };

  if ((next.skillReservations?.length ?? 0) > 0) {
    next = cleanupInvalidSkillReservations(next, options).session;
  }

  next = registerPassiveSubscriptionsForUnits(next, spawnedEnemies, {
    emittedCollector: emitted,
  });
  next = syncAllUnitActionTimers(next);
  next = appendEvent(
    next,
    'WAVE_STARTED',
    {
      timestampMs: simTimeMs,
      message: nextWave.isBossWave
        ? `WAVE ${nextWave.waveNumber}/${next.waveTotal} — BOSS ENGAGED`
        : `WAVE ${nextWave.waveNumber}/${next.waveTotal} STARTED`,
      payload: {
        waveNumber: nextWave.waveNumber,
        totalWaves: next.waveTotal,
        isBossWave: Boolean(nextWave.isBossWave),
        isFinalWave: Boolean(nextWave.isFinalWave),
        enemyCount: spawnedEnemies.length,
      },
    },
    emitted
  );

  return {
    session: next,
    emittedEvents: emitted,
    meaningfulChange: true,
    waveStarted: true,
  };
}

/**
 * Pure dev-only balance observation snapshot computed strictly from authoritative
 * CombatSession state and events.
 */
export function computeCampaignBalanceObservation(
  session: CombatSession
): CampaignBalanceObservation {
  const allEnemies = [
    ...(session.defeatedWaveEnemyHistory ?? []),
    ...session.enemyUnits,
  ];
  const durationMs = session.terminalAtMs ?? session.simulationTimeMs;
  const totalWaves = Math.max(1, session.waveTotal);
  const completedWaveEvents = session.events.filter(
    (e) => e.type === 'WAVE_COMPLETED'
  ).length;
  const wavesCleared =
    session.battleOutcome === 'victory' ? totalWaves : completedWaveEvents;
  let playerDamageDealt = 0;
  let playerDamageTaken = 0;
  let bossPhaseTransitions = 0;

  const playerIds = new Set(session.playerUnits.map((u) => u.battleUnitId));
  for (const evt of session.events) {
    if (evt.type === 'DAMAGE_APPLIED' && evt.damageResult) {
      const dmg = evt.damageResult.actualHpLoss ?? 0;
      if (evt.actorBattleUnitId && playerIds.has(evt.actorBattleUnitId)) {
        playerDamageDealt += dmg;
      }
      if (evt.targetBattleUnitId && playerIds.has(evt.targetBattleUnitId)) {
        playerDamageTaken += dmg;
      }
    } else if (evt.type === 'BOSS_PHASE_CHANGED') {
      bossPhaseTransitions += 1;
    }
  }

  const bosses = allEnemies.filter((e) => e.isBoss);
  return {
    stageId: session.stageId,
    outcome: session.battleOutcome,
    durationSeconds: Number((durationMs / 1000).toFixed(2)),
    wavesCleared,
    totalWaves,
    totalEnemiesDefeated: allEnemies.filter((e) => e.lifeState === 'defeated')
      .length,
    livingPlayerCount: session.playerUnits.filter(isUnitEligibleForNormalTarget)
      .length,
    totalPlayerCount: session.playerUnits.length,
    playerDamageDealt,
    playerDamageTaken,
    bossEncountered: bosses.length > 0,
    bossDefeated: bosses.length > 0 && bosses.every((b) => b.lifeState === 'defeated'),
    bossPhaseTransitions,
  };
}

// =============================================================================
// SESSION LIFECYCLE CONTROLS
// =============================================================================

/**
 * Transitions a freshly initialized CombatSession into the unscaled 1.00s
 * BATTLE START opening sequence. Emits BATTLE_INITIALIZED and BATTLE_OPENING_STARTED.
 * Does NOT advance combat elapsed time or action timers.
 */
export function startCombatSession(session: CombatSession): CombatSimulationStepResult {
  if (session.status === 'ERROR' || session.phase !== 'initializing') {
    return { session, emittedEvents: [], meaningfulChange: false };
  }

  const emitted: CombatEventRecord[] = [];
  let next = appendEvent(
    session,
    'BATTLE_INITIALIZED',
    {
      timestampMs: 0,
      message: `Initialized P:${session.playerUnits.length} vs E:${session.enemyUnits.length}`,
    },
    emitted
  );

  // Defensive validation: ensure units exist and check initial SPD validity
  for (const unit of getAllCombatUnits(next)) {
    const intervalMs = calculateActionIntervalMs(unit.effectiveStats.speed);
    if (intervalMs === null) {
      next = appendDiagnostic(next, {
        severity: 'error',
        code: 'INVALID_SPD',
        slotId: unit.slotId,
        battleUnitId: unit.battleUnitId,
        message: `${unit.displayName}: Invalid effective SPD (${unit.effectiveStats.speed}) during start.`,
      });
      return {
        session: {
          ...next,
          status: 'ERROR',
          phase: 'disposed',
          isPaused: true,
        },
        emittedEvents: emitted,
        meaningfulChange: true,
      };
    }
  }

  next = {
    ...next,
    phase: 'opening',
    status: 'READY',
    simulationTimeMs: 0,
    elapsedSimulationTime: 0,
    openingRemainingMs: COMBAT_TIMING_CONFIG.openingDurationMs,
    openingCompleted: false,
  };

  next = appendEvent(
    next,
    'BATTLE_OPENING_STARTED',
    {
      timestampMs: 0,
      message: 'BATTLE START (1.00s)',
    },
    emitted
  );

  return { session: next, emittedEvents: emitted, meaningfulChange: true };
}

/**
 * Advances the unscaled 1.00s BATTLE START opening presentation timer.
 * Respects Pause and does NOT scale by battleSpeed (x1 or x2).
 * When reaching 0ms, transitions to 'running', sets every living unit's
 * initial readiness to its full Action Interval, and emits BATTLE_STARTED.
 */
export function advanceOpeningPresentation(
  session: CombatSession,
  unscaledDeltaMs: number
): CombatSimulationStepResult {
  if (
    session.phase !== 'opening' ||
    session.isPaused ||
    session.status === 'ERROR' ||
    !Number.isFinite(unscaledDeltaMs) ||
    unscaledDeltaMs <= 0
  ) {
    return { session, emittedEvents: [], meaningfulChange: false };
  }

  const remaining = Math.max(0, session.openingRemainingMs - unscaledDeltaMs);
  if (remaining > COMBAT_TIMING_CONFIG.timestampEpsilonMs) {
    return {
      session: {
        ...session,
        openingRemainingMs: remaining,
      },
      emittedEvents: [],
      meaningfulChange: false,
    };
  }

  // Opening sequence completed -> enter RUNNING with full initial Action Intervals
  const emitted: CombatEventRecord[] = [];
  const initUnits = (units: readonly CombatUnit[]): readonly CombatUnit[] =>
    units.map((unit) => {
      if (!isUnitEligibleForAction(unit)) {
        const inactiveTiming = {
          ...unit.actionTiming,
          actionState: 'inactive' as const,
          nextReadyAtMs: null,
          readySinceMs: null,
        };
        return {
          ...unit,
          actionTiming: inactiveTiming,
          actionTimer: deriveActionTimerFromTiming(inactiveTiming, 0),
        };
      }
      const intervalMs =
        calculateActionIntervalMs(unit.effectiveStats.speed) ??
        unit.actionTiming.actionIntervalMs;
      const waitingTiming = {
        actionState: 'waiting' as const,
        actionIntervalMs: intervalMs,
        nextReadyAtMs: intervalMs, // Full initial interval — no immediate opening attack
        readySinceMs: null,
        lastActionStartedAtMs: null,
        lastActionCompletedAtMs: null,
        completedActionCount: 0,
      };
      return {
        ...unit,
        actionTiming: waitingTiming,
        actionTimer: deriveActionTimerFromTiming(waitingTiming, 0),
      };
    });

  let next: CombatSession = {
    ...session,
    phase: 'running',
    status: 'RUNNING',
    simulationTimeMs: 0,
    elapsedSimulationTime: 0,
    openingRemainingMs: 0,
    openingCompleted: true,
    playerUnits: initUnits(session.playerUnits),
    enemyUnits: initUnits(session.enemyUnits),
  };

  next = appendEvent(
    next,
    'BATTLE_STARTED',
    {
      timestampMs: 0,
      message: 'Combat simulation started',
    },
    emitted
  );

  // Phase 04.4-E: Register battle-local passive subscriptions, survival charges & team auras once.
  next = initializeBattlePassives(next, {
    emitEvents: true,
    emittedCollector: emitted,
  });

  const initialOutcome = checkBattleOutcome(next);
  if (initialOutcome) {
    next = finalizeBattleOutcome(next, initialOutcome, emitted);
  }

  return { session: next, emittedEvents: emitted, meaningfulChange: true };
}

/**
 * Sets manual pause state while preserving the underlying session phase
 * ('opening' or 'running'). Never creates a new Combat Session.
 */
export function setCombatSessionPaused(
  session: CombatSession,
  isPaused: boolean
): CombatSimulationStepResult {
  if (
    session.phase === 'finished' ||
    session.phase === 'disposed' ||
    session.status === 'ERROR' ||
    session.isPaused === isPaused
  ) {
    return { session, emittedEvents: [], meaningfulChange: false };
  }

  const emitted: CombatEventRecord[] = [];
  let next: CombatSession = {
    ...session,
    isPaused,
  };
  next = appendEvent(
    next,
    isPaused ? 'BATTLE_PAUSED' : 'BATTLE_RESUMED',
    {
      timestampMs: next.simulationTimeMs,
      message: isPaused
        ? `Paused during ${next.phase}`
        : `Resumed during ${next.phase}`,
    },
    emitted
  );

  return { session: next, emittedEvents: emitted, meaningfulChange: true };
}

/**
 * Updates battle speed (x1 or x2) without modifying character SPD, resetting
 * progress, or restarting the Combat Session.
 */
export function setCombatSessionSpeed(
  session: CombatSession,
  speed: BattleSpeedMode
): CombatSimulationStepResult {
  const safeSpeed: BattleSpeedMode = speed === 2 ? 2 : 1;
  if (
    session.phase === 'finished' ||
    session.phase === 'disposed' ||
    session.status === 'ERROR' ||
    session.battleSpeed === safeSpeed
  ) {
    return { session, emittedEvents: [], meaningfulChange: false };
  }

  const emitted: CombatEventRecord[] = [];
  let next: CombatSession = {
    ...session,
    battleSpeed: safeSpeed,
  };
  next = appendEvent(
    next,
    'BATTLE_SPEED_CHANGED',
    {
      timestampMs: next.simulationTimeMs,
      message: `Battle speed changed to x${safeSpeed}`,
      payload: { battleSpeed: safeSpeed },
    },
    emitted
  );

  return { session: next, emittedEvents: emitted, meaningfulChange: true };
}

/**
 * Phase 04.7-A: Authoritatively transitions battle control mode between 'MANUAL' and 'AUTO'.
 * Never restarts the battle, resets cooldowns, restores HP, alters stats, interrupts an
 * already committed action, or clears pending manual reservations.
 */
export function setCombatSessionControlMode(
  session: CombatSession,
  mode: BattleControlMode
): CombatSimulationStepResult {
  const safeMode: BattleControlMode = mode === 'AUTO' ? 'AUTO' : 'MANUAL';
  const currentMode: BattleControlMode =
    session.battleControlMode === 'AUTO' ? 'AUTO' : 'MANUAL';
  if (
    session.phase === 'finished' ||
    session.phase === 'disposed' ||
    session.status === 'ERROR' ||
    session.status === 'ABORTED' ||
    session.battleOutcome !== null ||
    currentMode === safeMode
  ) {
    return { session, emittedEvents: [], meaningfulChange: false };
  }

  const emitted: CombatEventRecord[] = [];
  let next: CombatSession = {
    ...session,
    battleControlMode: safeMode,
  };
  next = appendEvent(
    next,
    'BATTLE_CONTROL_MODE_CHANGED',
    {
      timestampMs: next.simulationTimeMs,
      message: `Control mode changed to ${safeMode}`,
      payload: {
        battleControlMode: safeMode,
        autoBattleEnabled: safeMode === 'AUTO',
      },
    },
    emitted
  );

  return { session: next, emittedEvents: emitted, meaningfulChange: true };
}

/**
 * Disposes the active Combat Session, releasing the Action Lock and rejecting
 * all subsequent simulation steps and stale callbacks.
 */
export function disposeCombatSession(session: CombatSession): CombatSession {
  if (session.phase === 'disposed') {
    return session;
  }
  const cleaned = clearEquipmentLifestealAccumulators(cleanupBattlePassives(session));
  return {
    ...cleaned,
    phase: 'disposed',
    status: cleaned.battleOutcome ? cleaned.status : 'ABORTED',
    isPaused: true,
    battleControlMode: 'MANUAL',
    activeAction: null,
    skillCooldowns: {},
    skillReservations: [],
    actionController: {
      currentAction: null,
      isActionLocked: false,
    },
  };
}

// =============================================================================
// INTERNAL SIMULATION EVENT TRANSITIONS
// =============================================================================

function promoteReadyUnitsAt(
  session: CombatSession,
  atMs: number,
  emitted: CombatEventRecord[]
): { session: CombatSession; promoted: boolean } {
  const eps = COMBAT_TIMING_CONFIG.timestampEpsilonMs;
  let next = session;
  let promoted = false;

  const units = getAllCombatUnits(next);
  for (const unit of units) {
    if (
      !isUnitEligibleForAction(unit) ||
      unit.actionTiming.actionState !== 'waiting' ||
      unit.actionTiming.nextReadyAtMs === null
    ) {
      continue;
    }

    if (unit.actionTiming.nextReadyAtMs <= atMs + eps) {
      const readyTimestamp = unit.actionTiming.nextReadyAtMs;
      next = updateUnitById(next, unit.battleUnitId, (u) => ({
        ...u,
        actionTiming: {
          ...u.actionTiming,
          actionState: 'ready',
          nextReadyAtMs: readyTimestamp,
          readySinceMs: readyTimestamp,
        },
      }));
      next = appendEvent(
        next,
        'UNIT_READY',
        {
          timestampMs: readyTimestamp,
          actorBattleUnitId: unit.battleUnitId,
          message: `${unit.slotId} ${unit.displayName} READY`,
        },
        emitted
      );
      promoted = true;
    }
  }

  return { session: next, promoted };
}

function cancelActiveAction(
  session: CombatSession,
  action: ActiveCombatAction,
  reason: string,
  resetActorTimer: boolean,
  emitted: CombatEventRecord[]
): CombatSession {
  const nowMs = session.simulationTimeMs;
  let next: CombatSession = {
    ...session,
    activeAction: null,
    actionController: {
      currentAction: null,
      isActionLocked: false,
    },
  };

  if (resetActorTimer) {
    const actor = getCombatUnitById(next, action.actorBattleUnitId);
    if (actor && isUnitEligibleForAction(actor)) {
      const intervalMs =
        calculateActionIntervalMs(actor.effectiveStats.speed) ??
        actor.actionTiming.actionIntervalMs;
      next = updateUnitById(next, actor.battleUnitId, (u) => ({
        ...u,
        actionTiming: {
          ...u.actionTiming,
          actionState: 'waiting',
          actionIntervalMs: intervalMs,
          nextReadyAtMs: nowMs + intervalMs,
          readySinceMs: null,
          lastActionCompletedAtMs: nowMs,
          completedActionCount: u.actionTiming.completedActionCount + 1,
        },
      }));
    }
  }

  next = appendEvent(
    next,
    'ACTION_CANCELLED',
    {
      timestampMs: nowMs,
      actorBattleUnitId: action.actorBattleUnitId,
      targetBattleUnitId: action.targetBattleUnitId,
      actionId: action.actionId,
      skillId: action.skillId,
      message: `Action cancelled: ${reason}`,
      payload: {
        reason,
        executionId: action.executionId ?? null,
        executionState: 'CANCELLED',
      },
    },
    emitted
  );

  if (action.executionId) {
    next = appendEvent(
      next,
      'SKILL_EXECUTION_REJECTED',
      {
        timestampMs: nowMs,
        actorBattleUnitId: action.actorBattleUnitId,
        targetBattleUnitId: action.targetBattleUnitId,
        actionId: action.actionId,
        skillId: action.skillId,
        message: `Skill execution cancelled: ${reason}`,
        payload: {
          executionId: action.executionId,
          skillSlot: action.skillSlot ?? null,
          executionState: 'CANCELLED',
          reason,
        },
      },
      emitted
    );
  }

  return next;
}

function completeActiveAction(
  session: CombatSession,
  action: ActiveCombatAction,
  emitted: CombatEventRecord[]
): CombatSession {
  const nowMs = session.simulationTimeMs;
  let next: CombatSession = {
    ...session,
    activeAction: null,
    actionController: {
      currentAction: null,
      isActionLocked: false,
    },
  };

  const actor = getCombatUnitById(next, action.actorBattleUnitId);
  if (actor && isUnitEligibleForAction(actor)) {
    if (action.actionType === 'passive') {
      // Counterattacks do not reset the unit's normal scheduled turn timer or action count.
      next = updateUnitById(next, actor.battleUnitId, (u) => ({
        ...u,
        actionTiming: {
          ...u.actionTiming,
          actionState:
            u.actionTiming.nextReadyAtMs !== null && u.actionTiming.nextReadyAtMs <= nowMs
              ? 'ready'
              : 'waiting',
        },
      }));
    } else {
      const intervalMs = calculateActionIntervalMs(actor.effectiveStats.speed);
      if (intervalMs !== null) {
        next = updateUnitById(next, actor.battleUnitId, (u) => ({
          ...u,
          actionTiming: {
            ...u.actionTiming,
            actionState: 'waiting',
            actionIntervalMs: intervalMs,
            nextReadyAtMs: nowMs + intervalMs,
            readySinceMs: null,
            lastActionCompletedAtMs: nowMs,
            completedActionCount: u.actionTiming.completedActionCount + 1,
          },
        }));
      } else {
        next = updateUnitById(next, actor.battleUnitId, (u) => ({
          ...u,
          actionTiming: {
            ...u.actionTiming,
            actionState: 'inactive',
            nextReadyAtMs: null,
            readySinceMs: null,
            lastActionCompletedAtMs: nowMs,
          },
        }));
      }
    }
  }

  next = appendEvent(
    next,
    'ACTION_COMPLETED',
    {
      timestampMs: nowMs,
      actorBattleUnitId: action.actorBattleUnitId,
      targetBattleUnitId: action.targetBattleUnitId,
      actionId: action.actionId,
      skillId: action.skillId,
      message: `${actor?.slotId ?? ''} ${actor?.displayName ?? action.actorBattleUnitId} ACTION_COMPLETED`,
      payload: action.executionId
        ? {
            executionId: action.executionId,
            skillSlot: action.skillSlot ?? null,
            executionState: 'COMPLETED',
          }
        : undefined,
    },
    emitted
  );

  if (action.executionId) {
    next = appendEvent(
      next,
      'SKILL_EXECUTION_COMPLETED',
      {
        timestampMs: nowMs,
        actorBattleUnitId: action.actorBattleUnitId,
        targetBattleUnitId: action.targetBattleUnitId,
        actionId: action.actionId,
        skillId: action.skillId,
        message: `${actor?.displayName ?? action.actorBattleUnitId} completed ${action.skillName}`,
        payload: {
          executionId: action.executionId,
          skillSlot: action.skillSlot ?? null,
          executionState: 'COMPLETED',
        },
      },
      emitted
    );
  }

  // Decrement action-count-duration statuses on the acting unit
  next = decrementActionCountStatuses(next, action.actorBattleUnitId, emitted);

  // Phase 04-R2-C (SSR-DEF-001 Eternal Aegis): consume Sacred Protection once after the triggering action completes.
  next = consumeSacredProtectionAfterAction(next, [action.executionId, action.actionId], emitted);

  // Phase 04-R2-B / 04-R2-C Card Post-Action Passives (after decrementActionCountStatuses so turn buffs last through next turns)
  if (next.battleOutcome === null && next.phase === 'running' && action.actionType !== 'passive') {
    if (action.actionType === 'basic') {
      next = applyCardRisingForceAfterBasicAction(
        next,
        action.actorBattleUnitId,
        action.actionId,
        emitted
      );
    } else if (action.actionType === 'active') {
      next = applyCardIronDominionAfterActiveSkill(
        next,
        action.actorBattleUnitId,
        action.actionId,
        recalculateUnitStatsAndTiming,
        emitted
      );
      if (action.supportedAllyUnitIds && action.supportedAllyUnitIds.length > 0) {
        next = applyCardTacticalLinkAfterActiveSupport(
          next,
          action.actorBattleUnitId,
          action.supportedAllyUnitIds,
          action.actionId,
          recalculateUnitStatsAndTiming,
          emitted
        );
        next = applyCardCommanderAfterActiveSupport(
          next,
          action.actorBattleUnitId,
          action.supportedAllyUnitIds,
          action.actionId,
          recalculateUnitStatsAndTiming,
          emitted
        );
      }
    }
    if (action.divineGraceCandidates && action.divineGraceCandidates.length > 0) {
      next = applyCardDivineGraceAfterHeal(
        next,
        action.actorBattleUnitId,
        action.divineGraceCandidates,
        action.actionId,
        recalculateUnitStatsAndTiming,
        emitted
      );
    }
  }

  // Phase 04.4-F safety fallback: settle any pending Lifesteal before post-action passives/end
  next = resolvePostActionEquipmentLifesteal(next, {
    executionId: action.executionId ?? action.actionId,
    actionId: action.actionId,
    emittedCollector: emitted,
  }).session;

  // Phase 04.4-E Post-Action Passive Checkpoints (skip for passive counterattacks to prevent loops)
  if (next.battleOutcome === null && next.phase === 'running' && action.actionType !== 'passive') {
    const execId = action.executionId ?? action.actionId;
    const skillSlot =
      action.skillSlot ??
      (action.actionType === 'ultimate'
        ? 'ultimateSkill'
        : action.actionType === 'active'
          ? 'activeSkill'
          : 'basicAttack');
    if (action.actionType === 'basic') {
      next = dispatchPassiveEvent(next, {
        triggerType: 'ON_BASIC_ATTACK',
        eventId: `post_basic:${action.actionId}`,
        rootActionId: action.actionId,
        executionId: execId,
        triggerChainId: `chain:${action.actionId}`,
        depth: 0,
        actorBattleUnitId: action.actorBattleUnitId,
        targetBattleUnitId: action.targetBattleUnitId,
        skillId: action.skillId,
        skillSlot: 'basicAttack',
        isBasicAttack: true,
        emittedCollector: emitted,
      }).session;
    }
    next = dispatchPassiveEvent(next, {
      triggerType: 'ON_ACTION_COMPLETED',
      eventId: `post_action:${action.actionId}`,
      rootActionId: action.actionId,
      executionId: execId,
      triggerChainId: `chain:${action.actionId}`,
      depth: 0,
      actorBattleUnitId: action.actorBattleUnitId,
      targetBattleUnitId: action.targetBattleUnitId,
      skillId: action.skillId,
      skillSlot,
      isBasicAttack: action.actionType === 'basic',
      emittedCollector: emitted,
    }).session;
  }

  return next;
}

function executeBasicAttackHit(
  session: CombatSession,
  action: ActiveCombatAction,
  emitted: CombatEventRecord[],
  options?: CombatSimulationStepOptions
): CombatSession {
  // Guard: already processed for this active action
  if (action.damageApplied) {
    return session;
  }

  // Validate active session & action ID match
  if (
    session.phase !== 'running' ||
    !session.activeAction ||
    session.activeAction.actionId !== action.actionId
  ) {
    return session;
  }

  const actor = getCombatUnitById(session, action.actorBattleUnitId);
  if (!actor || !isUnitEligibleForAction(actor)) {
    return cancelActiveAction(session, action, 'ACTOR_INVALIDATED', false, emitted);
  }

  // Validate locked target strictly at Hit Time (NO automatic retargeting, NO RNG!)
  const hitValidation = validateLockedTargetAtHitTime({
    expectedSessionId: action.combatSessionId,
    expectedActionId: session.activeAction.actionId,
    actualActionId: action.actionId,
    combatState: session,
    actorBattleUnitId: action.actorBattleUnitId,
    targetBattleUnitId: action.targetBattleUnitId,
    expectedTargetSide: 'enemy',
  });
  if (!hitValidation.valid) {
    const cancelReason =
      hitValidation.reason === 'ACTOR_INELIGIBLE' || hitValidation.reason === 'INVALID_ACTOR'
        ? 'ACTOR_INVALIDATED'
        : 'TARGET_INVALIDATED';
    const resetTimer = cancelReason === 'TARGET_INVALIDATED';
    return cancelActiveAction(session, action, cancelReason, resetTimer, emitted);
  }
  const target = getCombatUnitById(session, action.targetBattleUnitId)!;

  const skillRes = resolveBasicAttackDefinition(actor);
  if (!skillRes.skill) {
    return cancelActiveAction(
      session,
      action,
      skillRes.missingReason ?? 'MISSING_BASIC_ATTACK',
      true,
      emitted
    );
  }

  const resolvedBasicData =
    action.actionType !== 'passive'
      ? resolveUnitSkillForExecution(actor, 'basicAttack')
      : null;
  const effectiveBasicSkill = resolvedBasicData
    ? applyResolvedParametersToSkill(resolvedBasicData)
    : skillRes.skill;

  const adapted = buildDamageRequestsFromSkill(
    effectiveBasicSkill,
    actor.battleUnitId,
    target.battleUnitId
  );

  if (!adapted.hasDamagingEffect || !adapted.multiHitRequest || adapted.multiHitRequest.hits.length === 0) {
    return cancelActiveAction(
      session,
      action,
      'UNSUPPORTED_BASIC_ATTACK_EFFECT',
      true,
      emitted
    );
  }

  // Execute the authoritative Phase 04.3.2 Damage Engine exactly once
  const firstHitSpec = adapted.multiHitRequest.hits[0];
  let next: CombatSession = appendEvent(
    session,
    'ACTION_HIT',
    {
      timestampMs: session.simulationTimeMs,
      actorBattleUnitId: actor.battleUnitId,
      targetBattleUnitId: target.battleUnitId,
      actionId: action.actionId,
      skillId: effectiveBasicSkill.skillId,
      message: `${actor.slotId} ${actor.displayName} → ${target.slotId} ${target.displayName} (${effectiveBasicSkill.skillName})`,
    },
    emitted
  );

  const prevShieldInstanceCount = getUnitShieldInstances(target).length;
  const isCounterAction = action.actionType === 'passive';
  const statusModifiers = collectStatusDamageModifiers(actor, target);
  const passiveModifiers = collectPassiveDamageModifiers(next, actor, target, {
    isDot: false,
    isTrueDamage: false,
  });
  const extraModifiers = [...statusModifiers, ...passiveModifiers.modifiers];
  const combinedModifiers =
    extraModifiers.length > 0
      ? [...(firstHitSpec.modifiers ?? []), ...extraModifiers]
      : firstHitSpec.modifiers;
  const effectiveDefPen = combineEquipmentDefensePenetration(
    firstHitSpec.defensePenetration,
    actor,
    'direct'
  );
  const commit = calculateAndApplyDamage(
    next,
    {
      ...firstHitSpec,
      defensePenetration: effectiveDefPen,
      modifiers: combinedModifiers,
      attackerBattleUnitId: actor.battleUnitId,
      targetBattleUnitId: target.battleUnitId,
      skillId: action.skillId ?? effectiveBasicSkill.skillId,
      abilityExecutionId: action.actionId,
      damageSource: isCounterAction ? 'passive' : 'basic',
      hitIndex: 1,
      forceCritical: options?.forceCritical,
      forceBlock: options?.forceBlock,
    },
    {
      randomSource: options?.randomSource,
    }
  );

  if (!commit.ok) {
    return cancelActiveAction(next, action, commit.errorCode, true, emitted);
  }

  const damageResult = commit.data.result;
  next = commit.data.session;

  // Mark active action as Hit phase with damageApplied = true (exactly-once guard)
  const updatedAction: ActiveCombatAction = {
    ...action,
    phase: 'hit',
    damageApplied: true,
  };
  next = {
    ...next,
    activeAction: updatedAction,
    actionController: {
      ...next.actionController,
      currentAction: next.actionController.currentAction
        ? { ...next.actionController.currentAction, lifecycle: 'RESOLVING' }
        : null,
    },
  };

  const flags = [
    damageResult.isCritical ? 'CRIT' : null,
    damageResult.isBlocked ? 'BLOCK' : null,
    damageResult.shieldAbsorbed > 0 ? `SHD-${damageResult.shieldAbsorbed}` : null,
  ]
    .filter(Boolean)
    .join(' ');

  next = appendEvent(
    next,
    'DAMAGE_APPLIED',
    {
      timestampMs: next.simulationTimeMs,
      actorBattleUnitId: actor.battleUnitId,
      targetBattleUnitId: target.battleUnitId,
      actionId: action.actionId,
      skillId: skillRes.skill.skillId,
      damageResult,
      message: `${actor.displayName} → ${target.displayName}: ${damageResult.calculatedDamage} dmg (HP -${damageResult.actualHpLoss}${flags ? ` · ${flags}` : ''})`,
    },
    emitted
  );

  // Phase 04.4-C: Emit Shield absorption / break events
  if (damageResult.shieldAbsorbed > 0) {
    next = recordShieldAbsorptionEvents(next, {
      attackerBattleUnitId: actor.battleUnitId,
      targetBattleUnitId: target.battleUnitId,
      actionId: action.actionId,
      skillId: skillRes.skill.skillId,
      damageResult,
      prevInstanceCount: prevShieldInstanceCount,
      emittedCollector: emitted,
    });
  }

  // Phase 04.4-F: Accumulate eligible actual enemy HP lost for Immortal Set Lifesteal
  next = recordEligibleLifestealDamage(next, {
    executionId: action.executionId ?? action.actionId,
    hitKey: `${action.actionId}:h1:${target.battleUnitId}`,
    attackerBattleUnitId: actor.battleUnitId,
    targetBattleUnitId: target.battleUnitId,
    skillId: action.skillId ?? effectiveBasicSkill.skillId,
    damageResult,
  });

  // Phase 04.4-E Post-Effect Passive Checkpoints (non-retroactive, deterministic order)
  const basicHitEvtId = `${action.actionId}:h1:${target.battleUnitId}`;
  if (damageResult.isCritical) {
    next = dispatchPassiveEvent(next, {
      triggerType: 'ON_CRITICAL',
      eventId: `crit:${basicHitEvtId}`,
      rootActionId: action.actionId,
      executionId: action.actionId,
      triggerChainId: `chain:${action.actionId}`,
      depth: 0,
      actorBattleUnitId: actor.battleUnitId,
      targetBattleUnitId: target.battleUnitId,
      skillId: action.skillId ?? skillRes.skill.skillId,
      skillSlot: 'basicAttack',
      isBasicAttack: !isCounterAction,
      isCritical: true,
      isFromPassive: isCounterAction,
      damageResult,
      randomSource: options?.randomSource,
      emittedCollector: emitted,
    }).session;
  }
  if (damageResult.isBlocked) {
    next = dispatchPassiveEvent(next, {
      triggerType: 'ON_BLOCK',
      eventId: `block:${basicHitEvtId}`,
      rootActionId: action.actionId,
      executionId: action.actionId,
      triggerChainId: `chain:${action.actionId}`,
      depth: 0,
      actorBattleUnitId: actor.battleUnitId,
      targetBattleUnitId: target.battleUnitId,
      skillId: action.skillId ?? skillRes.skill.skillId,
      skillSlot: 'basicAttack',
      isBlocked: true,
      isFromPassive: isCounterAction,
      damageResult,
      randomSource: options?.randomSource,
      emittedCollector: emitted,
    }).session;
  }
  if (damageResult.calculatedDamage > 0) {
    next = dispatchPassiveEvent(next, {
      triggerType: 'ON_DAMAGE_DEALT',
      eventId: `dmg_dealt:${basicHitEvtId}`,
      rootActionId: action.actionId,
      executionId: action.actionId,
      triggerChainId: `chain:${action.actionId}`,
      depth: 0,
      actorBattleUnitId: actor.battleUnitId,
      targetBattleUnitId: target.battleUnitId,
      skillId: action.skillId ?? skillRes.skill.skillId,
      skillSlot: 'basicAttack',
      isBasicAttack: !isCounterAction,
      isCritical: damageResult.isCritical,
      isFromPassive: isCounterAction,
      damageResult,
      randomSource: options?.randomSource,
      emittedCollector: emitted,
    }).session;

    next = dispatchPassiveEvent(next, {
      triggerType: 'ON_DAMAGE_RECEIVED',
      eventId: `dmg_recv:${basicHitEvtId}`,
      rootActionId: action.actionId,
      executionId: action.actionId,
      triggerChainId: `chain:${action.actionId}`,
      depth: 0,
      actorBattleUnitId: actor.battleUnitId,
      targetBattleUnitId: target.battleUnitId,
      skillId: action.skillId ?? skillRes.skill.skillId,
      skillSlot: 'basicAttack',
      isBasicAttack: !isCounterAction,
      isFromPassive: isCounterAction,
      damageResult,
      randomSource: options?.randomSource,
      emittedCollector: emitted,
    }).session;
  }

  // Phase 04.4-C/E: Evaluate Minimum HP / Death Prevention / Self-Revive BEFORE UNIT_DEFEATED
  if (damageResult.targetDefeated) {
    const survival = evaluateLethalSurvivalBeforeDefeat(next, {
      targetBattleUnitId: target.battleUnitId,
      attackerBattleUnitId: actor.battleUnitId,
      actionId: action.actionId,
      skillId: skillRes.skill.skillId,
      damageResult,
      emittedCollector: emitted,
    });
    next = survival.session;
    if (survival.revivedBySelfRevive) {
      next = syncTeamAurasAndContinuousPassives(next, {
        emitAuraEvents: true,
        emittedCollector: emitted,
      });
    }
    if (survival.defeated) {
      next = purgePendingStateForDefeatedUnit(next, target.battleUnitId);
      if (!hasUnitDefeatedEventSinceRevive(next, target.battleUnitId)) {
        next = appendEvent(
          next,
          'UNIT_DEFEATED',
          {
            timestampMs: next.simulationTimeMs,
            actorBattleUnitId: actor.battleUnitId,
            targetBattleUnitId: target.battleUnitId,
            actionId: action.actionId,
            skillId: skillRes.skill.skillId,
            damageResult,
            message: `${target.slotId} ${target.displayName} DEFEATED (overkill ${damageResult.overkillDamage})`,
          },
          emitted
        );
      }
      next = syncTeamAurasAndContinuousPassives(next, {
        emitAuraEvents: true,
        emittedCollector: emitted,
      });
      next = dispatchPassiveEvent(next, {
        triggerType: 'ON_KILL',
        eventId: `kill:${basicHitEvtId}`,
        rootActionId: action.actionId,
        executionId: action.actionId,
        triggerChainId: `chain:${action.actionId}`,
        depth: 0,
        actorBattleUnitId: actor.battleUnitId,
        targetBattleUnitId: target.battleUnitId,
        skillId: skillRes.skill.skillId,
        isFromPassive: isCounterAction,
        damageResult,
        emittedCollector: emitted,
      }).session;
      next = dispatchPassiveEvent(next, {
        triggerType: 'ON_ALLY_DEFEATED',
        eventId: `ally_def:${basicHitEvtId}`,
        rootActionId: action.actionId,
        executionId: action.actionId,
        triggerChainId: `chain:${action.actionId}`,
        depth: 0,
        actorBattleUnitId: actor.battleUnitId,
        targetBattleUnitId: target.battleUnitId,
        skillId: skillRes.skill.skillId,
        isFromPassive: isCounterAction,
        damageResult,
        emittedCollector: emitted,
      }).session;
    }
  }

  // Evaluate HP Threshold passives (e.g., Agito Evolution of Light)
  next = evaluateHpThresholdPassivesForUnit(
    next,
    target.battleUnitId,
    basicHitEvtId,
    action.actionId,
    emitted
  );

  // Phase 04.4-F: Resolve Immortal Set Lifesteal BEFORE final terminal battle settlement
  next = resolvePostActionEquipmentLifesteal(next, {
    executionId: action.executionId ?? action.actionId,
    actionId: action.actionId,
    emittedCollector: emitted,
  }).session;

  // Evaluate authorized Boss phase triggers before outcome resolution
  next = evaluateBossPhaseTransitions(next, emitted);

  // Check encounter outcome immediately after every committed damage & lifesteal event
  const outcome = checkBattleOutcome(next);
  if (outcome) {
    next = handleEncounterOutcome(next, outcome, emitted);
  }

  return next;
}

function tryScheduleNextAction(
  session: CombatSession,
  emitted: CombatEventRecord[],
  options?: CombatSimulationStepOptions
): { session: CombatSession; started: boolean } {
  if (
    session.phase !== 'running' ||
    session.isPaused ||
    session.battleOutcome !== null ||
    session.actionController.isActionLocked ||
    session.activeAction !== null
  ) {
    return { session, started: false };
  }

  // Phase 04.4-E: Drain queued counterattacks sequentially through the authoritative Action Scheduler
  let drainedSession = session;
  while ((drainedSession.pendingCounterattacks?.length ?? 0) > 0) {
    const pop = popNextPendingCounterattack(drainedSession);
    drainedSession = pop.session;
    const ctr = pop.entry;
    if (!ctr) break;
    const ctrActor = getCombatUnitById(drainedSession, ctr.actorBattleUnitId);
    const ctrTarget = getCombatUnitById(drainedSession, ctr.targetBattleUnitId);
    if (
      !ctrActor ||
      !ctrTarget ||
      !isUnitEligibleForAction(ctrActor) ||
      !isUnitEligibleForNormalTarget(ctrTarget) ||
      isUnitIncapacitatedByCC(ctrActor)
    ) {
      continue;
    }
    const nextActionSeq = drainedSession.actionSequence + 1;
    const actionId = `${drainedSession.sessionId}_act_${String(nextActionSeq).padStart(4, '0')}`;
    const startedAtMs = drainedSession.simulationTimeMs;
    const hitAtMs = startedAtMs + COMBAT_TIMING_CONFIG.windupDurationMs;
    const recoveryAtMs = hitAtMs + COMBAT_TIMING_CONFIG.hitPhaseDurationMs;
    const completesAtMs = recoveryAtMs + COMBAT_TIMING_CONFIG.recoveryDurationMs;
    const counterAction: ActiveCombatAction = {
      actionId,
      combatSessionId: drainedSession.sessionId,
      actorBattleUnitId: ctrActor.battleUnitId,
      targetBattleUnitId: ctrTarget.battleUnitId,
      skillId: ctr.sourceSkillId,
      skillName: `${ctr.sourceSkillName} (Counter)`,
      actionType: 'passive',
      executionId: ctr.counterId,
      startedAtMs,
      hitAtMs,
      recoveryAtMs,
      completesAtMs,
      phase: 'windup',
      damageApplied: false,
      lockedTargets: {
        primaryTargetId: ctrTarget.battleUnitId,
        targetIds: [ctrTarget.battleUnitId],
        appliedTargetRule: 'counterattack',
        fallbackUsed: false,
        resolvedAtMs: startedAtMs,
      },
    };
    let nextCtr = updateUnitById(drainedSession, ctrActor.battleUnitId, (u) => ({
      ...u,
      actionTiming: {
        ...u.actionTiming,
        actionState: 'executing',
        readySinceMs: null,
        lastActionStartedAtMs: startedAtMs,
      },
    }));
    nextCtr = {
      ...nextCtr,
      actionSequence: nextActionSeq,
      activeAction: counterAction,
      actionController: {
        isActionLocked: true,
        currentAction: {
          actionId,
          actorBattleUnitId: ctrActor.battleUnitId,
          actionType: 'passive',
          skillId: ctr.sourceSkillId,
          targetBattleUnitIds: [ctrTarget.battleUnitId],
          lifecycle: 'STARTED',
        },
      },
    };
    nextCtr = appendEvent(
      nextCtr,
      'ACTION_STARTED',
      {
        timestampMs: startedAtMs,
        actorBattleUnitId: ctrActor.battleUnitId,
        targetBattleUnitId: ctrTarget.battleUnitId,
        actionId,
        skillId: ctr.sourceSkillId,
        message: `${ctrActor.displayName} COUNTERATTACK → ${ctrTarget.displayName} (${ctr.sourceSkillName})`,
      },
      emitted
    );
    return { session: nextCtr, started: true };
  }

  const readyUnits = getAllCombatUnits(drainedSession)
    .filter(
      (unit) =>
        isUnitEligibleForAction(unit) && unit.actionTiming.actionState === 'ready'
    )
    .sort(compareReadyUnits);

  if (readyUnits.length === 0) {
    return { session: drainedSession, started: false };
  }

  let next = drainedSession;

  for (const candidate of readyUnits) {
    // Phase 04.4-D Crowd Control restriction (STUN / FREEZE): prevent action without
    // accumulating pending attacks or resetting readiness unnecessarily.
    if (isUnitIncapacitatedByCC(candidate)) {
      const ccName = getIncapacitatingCCName(candidate) ?? 'CROWD_CONTROL';
      const alreadyLogged = next.events.some(
        (e) =>
          e.type === 'ACTION_RESTRICTED' &&
          e.actorBattleUnitId === candidate.battleUnitId &&
          e.timestampMs === next.simulationTimeMs
      );
      if (!alreadyLogged) {
        next = appendEvent(
          next,
          'ACTION_RESTRICTED',
          {
            timestampMs: next.simulationTimeMs,
            actorBattleUnitId: candidate.battleUnitId,
            message: `${candidate.displayName} is restricted by ${ccName}.`,
            payload: { ccName },
          },
          emitted
        );
      }
      continue;
    }

    const skillRes = resolveBasicAttackDefinition(candidate);
    if (!skillRes.skill) {
      next = appendDiagnostic(next, {
        severity: 'warning',
        code: 'MISSING_SKILL',
        slotId: candidate.slotId,
        battleUnitId: candidate.battleUnitId,
        message:
          skillRes.missingReason ??
          `${candidate.displayName}: Missing valid Basic Attack definition.`,
      });
      // Reset this unit to waiting so scheduler cannot spin infinitely
      const intervalMs =
        calculateActionIntervalMs(candidate.effectiveStats.speed) ??
        candidate.actionTiming.actionIntervalMs;
      next = updateUnitById(next, candidate.battleUnitId, (u) => ({
        ...u,
        actionTiming: {
          ...u.actionTiming,
          actionState: 'waiting',
          nextReadyAtMs: next.simulationTimeMs + intervalMs,
          readySinceMs: null,
        },
      }));
      continue;
    }

    const nextActionSeq = next.actionSequence + 1;
    const actionId = `${next.sessionId}_act_${String(nextActionSeq).padStart(4, '0')}`;
    const targetRes = resolveBasicAttackTargets(next, candidate, skillRes.skill, {
      actionId,
      targetingRandomSource: options?.targetingRandomSource,
    });
    next = {
      ...next,
      targetingRngState: targetRes.nextTargetingRngState,
    };

    if (!targetRes.result.success || !targetRes.result.primaryTargetId) {
      const outcome = checkBattleOutcome(next);
      if (outcome) {
        next = handleEncounterOutcome(next, outcome, emitted);
        return { session: next, started: true };
      }
      continue;
    }

    const target = getCombatUnitById(next, targetRes.result.primaryTargetId);
    if (!target) {
      continue;
    }

    const startedAtMs = next.simulationTimeMs;
    const hitAtMs = startedAtMs + COMBAT_TIMING_CONFIG.windupDurationMs;
    const recoveryAtMs = hitAtMs + COMBAT_TIMING_CONFIG.hitPhaseDurationMs;
    const completesAtMs =
      startedAtMs + COMBAT_TIMING_CONFIG.basicAttackDurationMs;

    const lockedTargets: LockedActionTargets = {
      primaryTargetId: targetRes.result.primaryTargetId,
      targetIds: targetRes.result.targetIds,
      appliedTargetRule: targetRes.result.appliedTargetRule,
      overrideSource: targetRes.result.overrideSource,
      overrideDetail: targetRes.result.overrideDetail,
      fallbackUsed: targetRes.result.fallbackUsed,
      resolvedAtMs: startedAtMs,
    };

    const activeAction: ActiveCombatAction = {
      actionId,
      combatSessionId: next.sessionId,
      actorBattleUnitId: candidate.battleUnitId,
      targetBattleUnitId: target.battleUnitId,
      skillId: skillRes.skill.skillId,
      skillName: skillRes.skill.skillName,
      actionType: 'basic',
      startedAtMs,
      hitAtMs,
      recoveryAtMs,
      completesAtMs,
      phase: 'windup',
      damageApplied: false,
      lockedTargets,
    };

    next = updateUnitById(next, candidate.battleUnitId, (u) => ({
      ...u,
      actionTiming: {
        ...u.actionTiming,
        actionState: 'executing',
        readySinceMs: null,
        lastActionStartedAtMs: startedAtMs,
      },
    }));

    next = {
      ...next,
      actionSequence: nextActionSeq,
      activeAction,
      actionController: {
        isActionLocked: true,
        currentAction: {
          actionId,
          actorBattleUnitId: candidate.battleUnitId,
          actionType: 'basic',
          skillId: skillRes.skill.skillId,
          targetBattleUnitIds: [...targetRes.result.targetIds],
          lifecycle: 'STARTED',
        },
      },
    };

    const candidateSlotSummary = targetRes.result.candidateIds
      .map((id) => getCombatUnitById(next, id)?.slotId ?? id)
      .join(' / ');
    const weightSummary = targetRes.result.candidateWeights.join(' / ');

    next = appendEvent(
      next,
      'TARGET_RESOLVED',
      {
        timestampMs: startedAtMs,
        actorBattleUnitId: candidate.battleUnitId,
        targetBattleUnitId: target.battleUnitId,
        actionId,
        skillId: skillRes.skill.skillId,
        message: `${candidate.slotId} ${candidate.displayName} [${targetRes.result.appliedTargetRule.toUpperCase()}] ${candidateSlotSummary} (${weightSummary}) → ${target.slotId}`,
        payload: {
          combatSessionId: next.sessionId,
          actionId,
          actorBattleUnitId: candidate.battleUnitId,
          skillId: skillRes.skill.skillId,
          candidateIds: targetRes.result.candidateIds,
          candidateWeights: targetRes.result.candidateWeights,
          selectedTargetIds: targetRes.result.targetIds,
          appliedTargetRule: targetRes.result.appliedTargetRule,
          overrideSource: targetRes.result.overrideSource ?? null,
          fallbackUsed: targetRes.result.fallbackUsed,
        },
      },
      emitted
    );

    next = restoreSacredProtectionAtTurnStart(next, candidate.battleUnitId, emitted);

    next = appendEvent(
      next,
      'ACTION_STARTED',
      {
        timestampMs: startedAtMs,
        actorBattleUnitId: candidate.battleUnitId,
        targetBattleUnitId: target.battleUnitId,
        actionId,
        skillId: skillRes.skill.skillId,
        message: `${candidate.slotId} ${candidate.displayName} ACTION_STARTED (${skillRes.skill.skillName} → ${target.slotId})`,
      },
      emitted
    );

    return { session: next, started: true };
  }

  return { session: next, started: false };
}

function findNextEventTimestamp(
  session: CombatSession,
  limitMs: number
): number {
  let nextMs = limitMs;

  if (session.activeAction) {
    const act = session.activeAction;
    if (act.hitPlan && act.hitPlan.length > 0 && !act.damageApplied) {
      const applied = new Set(act.appliedHitKeys ?? []);
      const earliestPending = act.hitPlan
        .filter((s) => !applied.has(s.hitKey))
        .reduce(
          (min, s) => (s.scheduledAtMs < min ? s.scheduledAtMs : min),
          Number.POSITIVE_INFINITY
        );
      if (Number.isFinite(earliestPending) && earliestPending < nextMs) {
        nextMs = earliestPending;
      }
    } else if (act.phase === 'windup' && !act.damageApplied && act.hitAtMs < nextMs) {
      nextMs = act.hitAtMs;
    } else if (act.phase === 'hit' && act.recoveryAtMs < nextMs) {
      nextMs = act.recoveryAtMs;
    } else if (act.completesAtMs < nextMs) {
      nextMs = act.completesAtMs;
    }
  }

  for (const unit of getAllCombatUnits(session)) {
    if (
      isUnitEligibleForAction(unit) &&
      unit.actionTiming.actionState === 'waiting' &&
      unit.actionTiming.nextReadyAtMs !== null &&
      unit.actionTiming.nextReadyAtMs < nextMs
    ) {
      nextMs = unit.actionTiming.nextReadyAtMs;
    }
  }

  const nextShieldExpMs = getNextShieldExpirationMs(session);
  if (Number.isFinite(nextShieldExpMs) && nextShieldExpMs < nextMs) {
    nextMs = nextShieldExpMs;
  }

  const nextStatusEventMs = getNextStatusEventMs(session);
  if (nextStatusEventMs !== null && Number.isFinite(nextStatusEventMs) && nextStatusEventMs < nextMs) {
    nextMs = nextStatusEventMs;
  }

  const nextPeriodicPassiveMs = getNextPeriodicPassiveEventMs(session);
  if (
    nextPeriodicPassiveMs !== null &&
    Number.isFinite(nextPeriodicPassiveMs) &&
    nextPeriodicPassiveMs < nextMs
  ) {
    nextMs = nextPeriodicPassiveMs;
  }

  return Math.max(session.simulationTimeMs, nextMs);
}

// =============================================================================
// FIXED-STEP SIMULATION ADVANCE (EVENT-EXACT INSIDE EACH STEP)
// =============================================================================

/**
 * Advances the authoritative CombatSession by `stepMs` simulation milliseconds.
 * Event-exact sub-stepping guarantees exact 200ms/100ms/300ms action phase
 * boundaries and deterministic x1 === x2 outcomes regardless of tick size.
 */
export function stepCombatSimulation(
  session: CombatSession,
  stepMs: number,
  options?: CombatSimulationStepOptions
): CombatSimulationStepResult {
  if (
    session.phase !== 'running' ||
    session.isPaused ||
    session.battleOutcome !== null ||
    session.waveTransitionState === 'TRANSITIONING' ||
    session.status === 'ERROR' ||
    !Number.isFinite(stepMs) ||
    stepMs < 0
  ) {
    return { session, emittedEvents: [], meaningfulChange: false };
  }

  const targetTimeMs = session.simulationTimeMs + stepMs;
  const eps = COMBAT_TIMING_CONFIG.timestampEpsilonMs;
  const maxTransitions = COMBAT_TIMING_CONFIG.maxSameTimestampTransitions;

  let next = session;
  const emitted: CombatEventRecord[] = [];

  const immediateOutcome = checkBattleOutcome(next);
  if (immediateOutcome) {
    next = handleEncounterOutcome(next, immediateOutcome, emitted);
    return {
      session: next,
      emittedEvents: emitted,
      meaningfulChange: true,
    };
  }

  let sameTimestampCount = 0;
  let lastTimestamp = next.simulationTimeMs;
  let totalGuard = 0;

  while (
    next.phase === 'running' &&
    next.battleOutcome === null &&
    next.waveTransitionState !== 'TRANSITIONING' &&
    totalGuard < 256
  ) {
    totalGuard += 1;

    // 1. Find earliest upcoming event timestamp within [current, targetTimeMs]
    const nextEventMs = findNextEventTimestamp(next, targetTimeMs);
    const prevTime = next.simulationTimeMs;

    if (nextEventMs > prevTime) {
      next = {
        ...next,
        simulationTimeMs: nextEventMs,
        elapsedSimulationTime: nextEventMs / 1000,
      };
    }

    if (Math.abs(next.simulationTimeMs - lastTimestamp) <= eps) {
      sameTimestampCount += 1;
      if (sameTimestampCount > maxTransitions) {
        break;
      }
    } else {
      lastTimestamp = next.simulationTimeMs;
      sameTimestampCount = 0;
    }

    let progressed = false;

    // 1b. Expire battle-only Shield instances on the authoritative simulation clock
    const shieldExpRes = expireUnitShields(next, next.simulationTimeMs, emitted);
    next = shieldExpRes.session;
    if (shieldExpRes.expiredAny) progressed = true;

    // 1c. Process Phase 04.4-D DoT ticks & status expirations on authoritative clock
    const prevEventSeqBeforeStatus = next.eventSequence;
    next = processStatusEventsAt(next, next.simulationTimeMs, emitted);
    if (next.eventSequence !== prevEventSeqBeforeStatus) {
      progressed = true;
      const outcomeAfterDot = checkBattleOutcome(next);
      if (outcomeAfterDot) {
        next = handleEncounterOutcome(next, outcomeAfterDot, emitted);
        break;
      }
    }

    // 1d. Process Phase 04.4-E Periodic passives on authoritative clock
    const prevEventSeqBeforePeriodic = next.eventSequence;
    next = processPeriodicPassivesAt(next, next.simulationTimeMs, emitted);
    if (next.eventSequence !== prevEventSeqBeforePeriodic) {
      progressed = true;
    }

    // 2. Promote any living WAITING units whose full interval has elapsed
    const readyRes = promoteReadyUnitsAt(next, next.simulationTimeMs, emitted);
    next = readyRes.session;
    if (readyRes.promoted) progressed = true;

    // 3. Advance active action lifecycle (windup -> hit -> recovery -> completed)
    if (next.activeAction) {
      const act = next.activeAction;
      const actor = getCombatUnitById(next, act.actorBattleUnitId);

      if (!actor || !isUnitEligibleForAction(actor)) {
        next = cancelActiveAction(next, act, 'ACTOR_INVALIDATED', false, emitted);
        progressed = true;
        const outcome = checkBattleOutcome(next);
        if (outcome) {
          next = handleEncounterOutcome(next, outcome, emitted);
          break;
        }
      } else if (
        (act.phase === 'windup' || act.phase === 'hit') &&
        !act.damageApplied &&
        (act.actionType === 'active' || act.actionType === 'ultimate') &&
        act.hitPlan &&
        act.hitPlan.length > 0 &&
        act.hitPlan.some(
          (s) =>
            !(act.appliedHitKeys ?? []).includes(s.hitKey) &&
            next.simulationTimeMs + eps >= s.scheduledAtMs
        )
      ) {
        const hitRes = resolveNextScheduledSkillHit(next, act, emitted, options);
        if (hitRes.ok) {
          next = evaluateBossPhaseTransitions(hitRes.session, emitted);
          const outcome = checkBattleOutcome(next);
          if (outcome) {
            next = handleEncounterOutcome(next, outcome, emitted);
          }
        } else {
          const resetTimer = hitRes.errorCode !== 'ACTOR_INVALIDATED';
          next = cancelActiveAction(
            hitRes.session,
            act,
            hitRes.errorCode ?? 'SKILL_EXECUTION_FAILED',
            resetTimer,
            emitted
          );
          const outcome = checkBattleOutcome(next);
          if (outcome) {
            next = handleEncounterOutcome(next, outcome, emitted);
          }
        }
        progressed = true;
        if (
          next.battleOutcome !== null ||
          next.phase === 'finished' ||
          next.waveTransitionState === 'TRANSITIONING'
        ) {
          break;
        }
      } else if (
        act.phase === 'windup' &&
        !act.damageApplied &&
        next.simulationTimeMs + eps >= act.hitAtMs
      ) {
        if (act.actionType === 'active' || act.actionType === 'ultimate') {
          const hitRes = resolveNextScheduledSkillHit(next, act, emitted, options);
          if (hitRes.ok) {
            next = evaluateBossPhaseTransitions(hitRes.session, emitted);
            const outcome = checkBattleOutcome(next);
            if (outcome) {
              next = handleEncounterOutcome(next, outcome, emitted);
            }
          } else {
            const resetTimer = hitRes.errorCode !== 'ACTOR_INVALIDATED';
            next = cancelActiveAction(
              hitRes.session,
              act,
              hitRes.errorCode ?? 'SKILL_EXECUTION_FAILED',
              resetTimer,
              emitted
            );
            const outcome = checkBattleOutcome(next);
            if (outcome) {
              next = handleEncounterOutcome(next, outcome, emitted);
            }
          }
        } else {
          next = executeBasicAttackHit(next, act, emitted, options);
        }
        progressed = true;
        if (
          next.battleOutcome !== null ||
          next.phase === 'finished' ||
          next.waveTransitionState === 'TRANSITIONING'
        ) {
          break;
        }
      } else if (
        act.phase === 'hit' &&
        next.simulationTimeMs + eps >= act.recoveryAtMs
      ) {
        next = {
          ...next,
          activeAction: {
            ...act,
            phase: 'recovery',
          },
        };
        progressed = true;
      } else if (
        (act.phase === 'recovery' || act.phase === 'hit') &&
        next.simulationTimeMs + eps >= act.completesAtMs
      ) {
        next = completeActiveAction(next, act, emitted);
        progressed = true;
        const outcome = checkBattleOutcome(next);
        if (outcome) {
          next = handleEncounterOutcome(next, outcome, emitted);
          break;
        }
      }
    }

    // 3b. Remove permanently invalid reservations immediately (e.g. defeated casters)
    // so they are never restored on revival, even if an active action or counterattack exists.
    if ((next.skillReservations?.length ?? 0) > 0) {
      const cleanupRes = cleanupInvalidSkillReservations(next, options);
      if (cleanupRes.removed.length > 0 || cleanupRes.session !== next) {
        next = cleanupRes.session;
        if (cleanupRes.removed.length > 0) {
          progressed = true;
        }
      }
    }

    // 4. If global Action Lock is free, schedule next action strictly in order:
    //    (a) Mandatory pending counterattacks (handled in tryScheduleNextAction)
    //    (b) First valid reserved skill (strict FIFO — never skips ahead)
    //    (c) Optional driver hook (Auto Battle / Enemy AI)
    //    (d) Normal SPD-based basic attack fallback
    if (
      next.phase === 'running' &&
      next.battleOutcome === null &&
      !next.actionController.isActionLocked &&
      !next.activeAction
    ) {
      if ((next.pendingCounterattacks?.length ?? 0) === 0) {
        const resEval = evaluateAndExecuteNextReservedSkill(next, emitted, options);
        next = resEval.session;
        if (resEval.executed || resEval.removedInvalid.length > 0) {
          progressed = true;
        }
      }
      if (
        !next.actionController.isActionLocked &&
        !next.activeAction &&
        (next.pendingCounterattacks?.length ?? 0) === 0 &&
        options?.beforeScheduleNextAction
      ) {
        const customSession = options.beforeScheduleNextAction(next, emitted);
        if (customSession && customSession !== next) {
          next = customSession;
          progressed = true;
        }
      }
      if (!next.actionController.isActionLocked && !next.activeAction) {
        const schedRes = tryScheduleNextAction(next, emitted, options);
        next = schedRes.session;
        if (schedRes.started) progressed = true;
      }
    }

    // 5. Stop when we have reached targetTimeMs and no more immediate transitions remain
    if (!progressed && next.simulationTimeMs + eps >= targetTimeMs) {
      break;
    }
  }

  // Final authoritative timer sync so UI & legacy selectors stay consistent
  next = syncAllUnitActionTimers(next);

  const meaningfulChange =
    next.phase !== session.phase ||
    next.battleOutcome !== session.battleOutcome ||
    next.activeAction?.phase !== session.activeAction?.phase ||
    next.activeAction?.actionId !== session.activeAction?.actionId ||
    (next.skillReservations?.length ?? 0) !== (session.skillReservations?.length ?? 0) ||
    next.waveTransitionState !== session.waveTransitionState ||
    next.waveCurrent !== session.waveCurrent ||
    emitted.some(
      (e) =>
        e.type === 'DAMAGE_APPLIED' ||
        e.type === 'HEAL_APPLIED' ||
        e.type === 'SHIELD_APPLIED' ||
        e.type === 'SHIELD_ABSORBED' ||
        e.type === 'SHIELD_BROKEN' ||
        e.type === 'SHIELD_EXPIRED' ||
        e.type === 'DEATH_PREVENTION_TRIGGERED' ||
        e.type === 'UNIT_REVIVED' ||
        e.type === 'STATUS_APPLIED' ||
        e.type === 'STATUS_REFRESHED' ||
        e.type === 'STATUS_RESISTED' ||
        e.type === 'STATUS_IMMUNE' ||
        e.type === 'STATUS_EXPIRED' ||
        e.type === 'STATUS_CLEANSED' ||
        e.type === 'STATUS_DISPELLED' ||
        e.type === 'DOT_TICK_APPLIED' ||
        e.type === 'ACTION_MANIPULATED' ||
        e.type === 'PASSIVE_TRIGGERED' ||
        e.type === 'PASSIVE_STACK_CHANGED' ||
        e.type === 'TEAM_AURA_APPLIED' ||
        e.type === 'TEAM_AURA_REMOVED' ||
        e.type === 'CONDITIONAL_EFFECT_APPLIED' ||
        e.type === 'COUNTERATTACK_SCHEDULED' ||
        e.type === 'PASSIVE_LOOP_GUARD_STOPPED' ||
        e.type === 'EQUIPMENT_LIFESTEAL_APPLIED' ||
        e.type === 'AWAKENING_EFFECT_ACTIVATED' ||
        e.type === 'UNIT_DEFEATED' ||
        e.type === 'ACTION_STARTED' ||
        e.type === 'ACTION_COMPLETED' ||
        e.type === 'ACTION_CANCELLED' ||
        e.type === 'WAVE_COMPLETED' ||
        e.type === 'WAVE_TRANSITION_STARTED' ||
        e.type === 'WAVE_STARTED' ||
        e.type === 'BOSS_PHASE_CHANGED' ||
        e.type === 'BATTLE_FINISHED' ||
        e.type === 'BATTLE_STARTED'
    );

  return {
    session: next,
    emittedEvents: emitted,
    meaningfulChange,
  };
}

// =============================================================================
// FUTURE HSR-INSPIRED ACTION ORDER READ-ONLY SELECTOR (PHASE 04.3.3 §44)
// =============================================================================

/**
 * Exposes live read-only Action Order state strictly consistent with the
 * Action Scheduler:
 *   1) Currently executing unit (Action Lock owner)
 *   2) READY units in exact scheduler tie-break order
 *   3) WAITING units ordered by next readiness (ascending remaining wait)
 * Excludes defeated units. Does NOT predict speculative future turns.
 */
export function selectActionOrderEntries(
  session: CombatSession
): FutureActionOrderEntry[] {
  const executingId = session.activeAction?.actorBattleUnitId ?? null;
  const aliveUnits = getAllCombatUnits(session).filter(isUnitEligibleForAction);

  const executing: CombatUnit[] = [];
  const ready: CombatUnit[] = [];
  const waiting: CombatUnit[] = [];

  for (const unit of aliveUnits) {
    if (executingId !== null && unit.battleUnitId === executingId) {
      executing.push(unit);
    } else if (unit.actionTiming.actionState === 'ready') {
      ready.push(unit);
    } else if (unit.actionTiming.actionState === 'waiting') {
      waiting.push(unit);
    }
  }

  ready.sort(compareReadyUnits);

  waiting.sort((a, b) => {
    const aWait = getUnitRemainingWaitMs(a, session.simulationTimeMs);
    const bWait = getUnitRemainingWaitMs(b, session.simulationTimeMs);
    if (Math.abs(aWait - bWait) > COMBAT_TIMING_CONFIG.timestampEpsilonMs) {
      return aWait - bWait;
    }
    const spdDelta = b.effectiveStats.speed - a.effectiveStats.speed;
    if (spdDelta !== 0) return spdDelta;
    return a.battleUnitId.localeCompare(b.battleUnitId);
  });

  const ordered = [...executing, ...ready, ...waiting];

  return ordered.map((unit) => ({
    battleUnitId: unit.battleUnitId,
    riderId: unit.riderId,
    formId: unit.formId ?? undefined,
    displayName: unit.displayName,
    slotId: unit.slotId,
    side: unit.side,
    effectiveSPD: unit.effectiveStats.speed,
    actionState: unit.actionTiming.actionState,
    remainingWaitMs: getUnitRemainingWaitMs(unit, session.simulationTimeMs),
    readySinceMs: unit.actionTiming.readySinceMs,
    isExecuting: executingId !== null && unit.battleUnitId === executingId,
  }));
}
