/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.3.3 Central Simulation Clock Driver
 *
 * ONE authoritative requestAnimationFrame driver per active CombatSession:
 *  - Monotonic clock (`performance.now()`)
 *  - Fixed-step simulation accumulator (50ms / 20Hz) with bounded catch-up
 *  - Unscaled presentation delta during OPENING (so x2 never shortens BATTLE START)
 *  - Scaled simulation delta (`realDelta * battleSpeed`) during RUNNING
 *  - Automatic suspension on `document.visibilitychange` (respects manual pause!)
 *  - Rejects stale callbacks using sessionId guards
 *  - Lightweight subscriber pattern separating simulation ticks from UI rendering
 */

import type { BattleSpeedMode } from '../../battleData';
import type { CombatSession, CombatUnit } from '../../combatState';
import {
  COMBAT_TIMING_CONFIG,
  getCombatUnitById,
  isUnitEligibleForAction,
  setUnitHpRatio,
} from '../../combatState';
import type { SkillReservationEntry, SkillSlotKey } from '../../skillDatabase';
import {
  addSkillReservation,
  cancelSkillReservation,
  importPreBattleReservations,
  requestAndValidateSkillExecution,
  resetSkillReservations,
  selectAllSkillCooldownDisplaySeconds,
  selectRemainingCooldownMs,
  selectSkillReservationQueueSnapshot,
  selectSkillReservations,
  toggleSessionSkillReservation,
} from '../skills/skillExecutionService';
import type {
  ImportPreBattleReservationsResult,
  ReservationCommandResult,
  SkillReservationCandidate,
  SkillReservationQueueSnapshot,
} from '../skills/skillExecutionService';
import {
  applyActiveReviveToUnit,
  applyHealingToUnit,
  applyShieldToUnit,
  registerDeathPreventionCharge,
  registerReviveCharge,
} from '../skills/supportEffects';
import {
  applyActionManipulation,
  applyCleanseOrDispel,
  applyStatusEffect,
  isUnitIncapacitatedByCC,
} from '../skills/statusEffects';
import {
  advanceOpeningPresentation,
  compareReadyUnits,
  disposeCombatSession,
  setCombatSessionPaused,
  setCombatSessionSpeed,
  startCombatSession,
  stepCombatSimulation,
} from './combatSimulation';
import type { CombatSimulationStepOptions } from './combatSimulation';
import {
  buildAiDecisionTraceEntry,
  evaluateUnitAiDecision,
  MAX_AI_COMMIT_ATTEMPTS,
  MAX_AI_TRACE_ENTRIES,
} from './enemyAi';
import type {
  AiDecisionTraceEntry,
  AiDifficultyProfileId,
  AiPersonalityProfileId,
} from './enemyAi';

export type SimulationNotificationReason = 'meaningful' | 'tick' | 'control' | 'lifecycle';

export type CombatSessionListener = (
  session: CombatSession,
  reason: SimulationNotificationReason
) => void;

export interface CombatSimulationDriverOptions extends CombatSimulationStepOptions {
  /** Interval for emitting low-priority 'tick' updates (debug inspector). Default: 100ms. */
  readonly tickNotifyIntervalMs?: number;
  /** Optional Phase 04.6 AI difficulty profile (defaults to NORMAL). */
  readonly enemyAiDifficulty?: AiDifficultyProfileId;
  /** Optional Phase 04.6 default enemy AI personality override. */
  readonly enemyAiPersonalityOverride?: AiPersonalityProfileId;
  /** Enable bounded dev-only AI decision trace (default: true in DEV, false in prod). */
  readonly enableAiTrace?: boolean;
}

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

export class CombatSimulationDriver {
  private session: CombatSession;
  private readonly ownerSessionId: string;
  private readonly options: CombatSimulationDriverOptions;
  private readonly listeners = new Set<CombatSessionListener>();
  private readonly tickNotifyIntervalMs: number;

  private rafId: number | null = null;
  private lastFrameTimeMs: number | null = null;
  private simAccumulatorMs = 0;
  private lastTickNotifyMs = 0;
  private disposed = false;
  private suspendedByVisibility = false;
  private suspendedByCutscene = false;
  private holdOwnerToken: string | null = null;
  private visibilityListenerAttached = false;
  private autoBattleEnabled = false;
  private readonly enableAiTrace: boolean;
  private aiTraceSequence = 0;
  private aiDecisionTrace: AiDecisionTraceEntry[] = [];

  constructor(
    initialSession: CombatSession,
    options?: CombatSimulationDriverOptions
  ) {
    this.session = initialSession;
    this.ownerSessionId = initialSession.sessionId;
    this.options = options ?? {};
    this.tickNotifyIntervalMs = Math.max(50, options?.tickNotifyIntervalMs ?? 100);
    this.enableAiTrace =
      options?.enableAiTrace ??
      (typeof import.meta !== 'undefined' && Boolean(import.meta.env?.DEV));
  }

  /** Read-only bounded dev-only trace of recent Enemy AI decisions. */
  public getAiDecisionTrace(): readonly AiDecisionTraceEntry[] {
    return this.aiDecisionTrace;
  }

  private recordAiTrace(entry: AiDecisionTraceEntry): void {
    if (!this.enableAiTrace) return;
    if (this.aiDecisionTrace.length >= MAX_AI_TRACE_ENTRIES) {
      this.aiDecisionTrace = [
        ...this.aiDecisionTrace.slice(this.aiDecisionTrace.length - MAX_AI_TRACE_ENTRIES + 1),
        entry,
      ];
    } else {
      this.aiDecisionTrace.push(entry);
    }
  }

  public getSession(): CombatSession {
    return this.session;
  }

  public getSessionId(): string {
    return this.ownerSessionId;
  }

  public isDisposed(): boolean {
    return this.disposed;
  }

  public subscribe(listener: CombatSessionListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(reason: SimulationNotificationReason): void {
    if (this.disposed && reason !== 'lifecycle') return;
    for (const listener of this.listeners) {
      listener(this.session, reason);
    }
  }

  private isCurrentSessionValid(): boolean {
    return (
      !this.disposed &&
      this.session.sessionId === this.ownerSessionId &&
      this.session.phase !== 'disposed'
    );
  }

  public start(): void {
    if (this.disposed || this.session.status === 'ERROR') return;

    if (this.session.phase === 'initializing') {
      const started = startCombatSession(this.session);
      this.session = started.session;
      this.emit('lifecycle');
    }

    if (this.session.phase === 'finished' || this.session.phase === 'disposed') {
      return;
    }

    this.attachVisibilityListener();
    this.lastFrameTimeMs = nowMs();
    this.lastTickNotifyMs = this.lastFrameTimeMs;
    this.scheduleFrame();
  }

  public getSkillRemainingCooldownSeconds(
    battleUnitId: string,
    skillSlot: SkillSlotKey,
    atSimTimeMs?: number
  ): number {
    const unit = getCombatUnitById(this.session, battleUnitId);
    const skillId = unit?.skills[skillSlot]?.skillId ?? null;
    if (!skillId) return 0;
    const remMs = selectRemainingCooldownMs(
      this.session,
      battleUnitId,
      skillId,
      atSimTimeMs
    );
    return remMs > 0 ? remMs / 1000 : 0;
  }

  public getAllSkillCooldowns(): Readonly<Record<string, number>> {
    return selectAllSkillCooldownDisplaySeconds(this.session);
  }

  public getReservations(): readonly SkillReservationEntry[] {
    return selectSkillReservations(this.session);
  }

  public getReservationQueueSnapshot(): SkillReservationQueueSnapshot {
    return selectSkillReservationQueueSnapshot(this.session, this.options);
  }

  public addReservation(candidate: SkillReservationCandidate): ReservationCommandResult {
    if (!this.isCurrentSessionValid()) {
      return {
        ok: false,
        status: 'INVALID',
        session: this.session,
        reason: 'Combat session is not active.',
      };
    }
    const result = addSkillReservation(this.session, candidate);
    if (result.ok && result.session !== this.session) {
      this.session = result.session;
      this.emit('control');
    }
    return result;
  }

  public cancelReservation(candidate: {
    readonly teamSlotId: string;
    readonly skillId: string;
    readonly reservationOrder?: number;
  }): ReservationCommandResult {
    if (!this.isCurrentSessionValid()) {
      return {
        ok: false,
        status: 'INVALID',
        session: this.session,
        reason: 'Combat session is not active.',
      };
    }
    const result = cancelSkillReservation(this.session, candidate);
    if (result.ok && result.session !== this.session) {
      this.session = result.session;
      this.emit('control');
    }
    return result;
  }

  public toggleReservation(candidate: SkillReservationCandidate): ReservationCommandResult {
    if (!this.isCurrentSessionValid()) {
      return {
        ok: false,
        status: 'INVALID',
        session: this.session,
        reason: 'Combat session is not active.',
      };
    }
    const result = toggleSessionSkillReservation(this.session, candidate);
    if (result.ok && result.session !== this.session) {
      this.session = result.session;
      this.emit('control');
    }
    return result;
  }

  public resetReservations(): void {
    if (!this.isCurrentSessionValid()) return;
    const next = resetSkillReservations(this.session);
    if (next !== this.session) {
      this.session = next;
      this.emit('control');
    }
  }

  public importPreBattleReservations(
    entries: readonly SkillReservationEntry[]
  ): ImportPreBattleReservationsResult {
    if (!this.isCurrentSessionValid()) {
      return {
        session: this.session,
        sanitized: selectSkillReservations(this.session),
        rejectedReasons: ['Combat session is not active for reservation import.'],
      };
    }
    const result = importPreBattleReservations(this.session, entries);
    if (result.session !== this.session) {
      this.session = result.session;
      this.emit('control');
    }
    return result;
  }

  public setSkillReservations(next: readonly SkillReservationEntry[]): void {
    this.importPreBattleReservations(next);
  }

  public setAutoBattle(enabled: boolean): void {
    this.autoBattleEnabled = enabled;
  }

  public executeSkill(
    casterBattleUnitId: string,
    skillSlot: SkillSlotKey,
    _bypassCooldown = false,
    targetSession?: CombatSession,
    targetBattleUnitId?: string
  ): { ok: boolean; rejectionCode?: string; message: string; session?: CombatSession } {
    const activeSession = targetSession ?? this.session;
    if (
      !this.isCurrentSessionValid() ||
      activeSession.phase !== 'running' ||
      activeSession.isPaused ||
      activeSession.battleOutcome !== null
    ) {
      return { ok: false, rejectionCode: 'SESSION_NOT_RUNNING', message: 'Battle is not running.' };
    }
    const caster = getCombatUnitById(activeSession, casterBattleUnitId);
    if (!caster) {
      return { ok: false, rejectionCode: 'INVALID_CASTER', message: 'Caster not found.' };
    }
    // Authoritative cooldown validation and single-commit activation occur inside
    // requestAndValidateSkillExecution on the CombatSession state.
    const res = requestAndValidateSkillExecution(
      activeSession,
      {
        casterBattleUnitId,
        skillSlot,
        ...(targetBattleUnitId ? { targetBattleUnitId } : {}),
      },
      this.options
    );
    if (!res.ok) {
      return {
        ok: false,
        rejectionCode: res.rejectionCode ?? undefined,
        message: res.rejectionReason ?? res.rejectionCode ?? 'Rejected',
      };
    }
    this.session = res.session;
    if (!targetSession) {
      this.emit('meaningful');
    }
    return {
      ok: true,
      message: `Started ${res.resolvedSkill?.skillName ?? skillSlot}`,
      session: res.session,
    };
  }

  /**
   * Attempts at most one legal Active/Ultimate action when the global Action Lock is free:
   *   1) Ready player Auto Battle (Ultimate -> Active) when enabled
   *   2) Lightweight Enemy AI (Ultimate -> Active when authored & legal)
   * Note: Player FIFO queued reservations are evaluated authoritatively inside
   * `stepCombatSimulation` BEFORE this hook is invoked.
   * Returns true if a skill started; otherwise caller runs Basic Attack fallback.
   */
  public tryDispatchReadySkillOrAI(targetSession?: CombatSession): boolean {
    const activeSession = targetSession ?? this.session;
    if (
      !this.isCurrentSessionValid() ||
      activeSession.phase !== 'running' ||
      activeSession.isPaused ||
      activeSession.battleOutcome !== null ||
      activeSession.actionController.isActionLocked ||
      activeSession.activeAction !== null
    ) {
      return false;
    }

    const readyPlayers = activeSession.playerUnits
      .filter(
        (u) =>
          isUnitEligibleForAction(u) &&
          u.actionTiming.actionState === 'ready' &&
          !isUnitIncapacitatedByCC(u)
      )
      .sort(compareReadyUnits);

    const readyEnemies = activeSession.enemyUnits
      .filter(
        (u) =>
          isUnitEligibleForAction(u) &&
          u.actionTiming.actionState === 'ready' &&
          !isUnitIncapacitatedByCC(u)
      )
      .sort(compareReadyUnits);

    // Compare who holds earliest priority among eligible non-CC'd ready units across both sides
    const nextReady: CombatUnit | null = (() => {
      if (readyPlayers.length === 0) return readyEnemies[0] ?? null;
      if (readyEnemies.length === 0) return readyPlayers[0] ?? null;
      return compareReadyUnits(readyPlayers[0], readyEnemies[0]) <= 0
        ? readyPlayers[0]
        : readyEnemies[0];
    })();

    if (!nextReady) {
      return false;
    }

    // 2. Player Auto Battle (only when enabled; Phase 04.7 upgrades this further)
    if (nextReady.side === 'player' && this.autoBattleEnabled) {
      for (const slot of ['ultimateSkill', 'activeSkill'] as const) {
        if (!nextReady.skills[slot].definition) continue;
        if (
          this.getSkillRemainingCooldownSeconds(
            nextReady.battleUnitId,
            slot,
            activeSession.simulationTimeMs
          ) > 0
        ) {
          continue;
        }
        const res = this.executeSkill(nextReady.battleUnitId, slot, false, activeSession);
        if (res.ok) {
          return true;
        }
      }
      return false;
    }

    // 3. Authoritative Phase 04.6 Enemy Utility AI
    if (nextReady.side === 'enemy') {
      const decision = evaluateUnitAiDecision(activeSession, nextReady.battleUnitId, {
        difficulty: this.options.enemyAiDifficulty,
        personality: this.options.enemyAiPersonalityOverride,
        executionOptions: this.options,
      });

      const candidates = decision.rankedCandidates;
      let fallbackReason: string | null = decision.fallbackReason;
      const attemptLimit = Math.min(MAX_AI_COMMIT_ATTEMPTS, candidates.length);

      for (let i = 0; i < attemptLimit; i += 1) {
        const candidate = candidates[i];
        // When Basic Attack is the chosen action, let the authoritative scheduler execute it
        // cleanly so original weighted-dynamic basic attack events/timing remain identical.
        if (candidate.skillSlot === 'basicAttack') {
          this.aiTraceSequence += 1;
          this.recordAiTrace(
            buildAiDecisionTraceEntry(
              this.ownerSessionId,
              this.aiTraceSequence,
              decision,
              null,
              fallbackReason ?? 'BASIC_ATTACK_FALLBACK'
            )
          );
          return false;
        }

        const res = this.executeSkill(
          nextReady.battleUnitId,
          candidate.skillSlot,
          false,
          activeSession,
          candidate.targetBattleUnitId
        );
        if (res.ok) {
          const committedActionId = res.session?.activeAction?.actionId ?? null;
          this.aiTraceSequence += 1;
          this.recordAiTrace(
            buildAiDecisionTraceEntry(
              this.ownerSessionId,
              this.aiTraceSequence,
              { ...decision, selected: candidate },
              committedActionId,
              i > 0 ? `FALLBACK_CANDIDATE_${i}` : null
            )
          );
          return true;
        }
        fallbackReason = res.rejectionCode ?? 'VALIDATION_FAILED';
      }

      this.aiTraceSequence += 1;
      this.recordAiTrace(
        buildAiDecisionTraceEntry(
          this.ownerSessionId,
          this.aiTraceSequence,
          decision,
          null,
          fallbackReason ?? 'FALLBACK_BASIC_ATTACK'
        )
      );
      return false;
    }

    return false;
  }

  public setPaused(isPaused: boolean): void {
    if (!this.isCurrentSessionValid()) return;
    const res = setCombatSessionPaused(this.session, isPaused);
    if (res.session !== this.session) {
      this.session = res.session;
      // Reset monotonic sampling reference so paused real time is never accumulated
      this.lastFrameTimeMs = nowMs();
      this.simAccumulatorMs = 0;
      this.emit('control');
    }
  }

  public setBattleSpeed(speed: BattleSpeedMode): void {
    if (!this.isCurrentSessionValid()) return;
    const res = setCombatSessionSpeed(this.session, speed);
    if (res.session !== this.session) {
      this.session = res.session;
      this.emit('control');
    }
  }

  /**
   * Presentation-only simulation hold for authorized skill cutscenes (Phase 04.9-P0.4 / 04.5-D).
   * Identical in spirit to visibility suspension: never mutates session.isPaused,
   * combat formulas, damage, or action ordering, and resets accumulator on hold/release.
   * Optional `ownerToken` prevents stale callbacks from releasing a newer hold.
   */
  public setPresentationHold(hold: boolean, ownerToken?: string): void {
    if (hold) {
      if (!this.isCurrentSessionValid() || this.session.phase === 'finished') return;
      if (this.suspendedByCutscene && this.holdOwnerToken === (ownerToken ?? null)) return;
      this.suspendedByCutscene = true;
      this.holdOwnerToken = ownerToken ?? this.holdOwnerToken;
      this.lastFrameTimeMs = nowMs();
      this.simAccumulatorMs = 0;
      return;
    }

    if (!this.suspendedByCutscene) return;
    if (ownerToken !== undefined && this.holdOwnerToken !== null && this.holdOwnerToken !== ownerToken) {
      // Ignore stale release attempts belonging to a superseded or previous cutscene.
      return;
    }
    this.suspendedByCutscene = false;
    this.holdOwnerToken = null;
    this.lastFrameTimeMs = nowMs();
    this.simAccumulatorMs = 0;
  }

  public isPresentationHeld(): boolean {
    return this.suspendedByCutscene;
  }

  /**
   * Developer-only helper to test HP / Defeated states directly on the live session.
   */
  public applyDebugUnitHpRatio(battleUnitId: string, ratio: number): void {
    if (!this.isCurrentSessionValid()) return;
    const next = setUnitHpRatio(this.session, battleUnitId, ratio);
    if (next !== this.session) {
      this.session = next;
      // Re-run a 0ms step so active action cancellation / battle outcome triggers immediately
      if (this.session.phase === 'running' && !this.session.isPaused) {
        const res = stepCombatSimulation(this.session, 0, this.options);
        this.session = res.session;
      }
      this.emit('meaningful');
    }
  }

  /**
   * Developer-only helper to execute a supported Active/Ultimate skill on the live session.
   */
  public applyDebugExecuteSkill(
    casterBattleUnitId: string,
    skillSlot: SkillSlotKey
  ): { ok: boolean; message: string } {
    if (!this.isCurrentSessionValid()) {
      return { ok: false, message: 'Session is not active.' };
    }
    const res = requestAndValidateSkillExecution(
      this.session,
      {
        casterBattleUnitId,
        skillSlot,
      },
      this.options
    );
    if (!res.ok) {
      return { ok: false, message: res.rejectionReason ?? res.rejectionCode ?? 'Rejected' };
    }
    this.session = res.session;
    this.emit('meaningful');
    return { ok: true, message: `Started ${res.resolvedSkill?.skillName ?? skillSlot}` };
  }

  /**
   * Developer-only helper to test Healing / Shield / Survival handlers on the live session.
   */
  public applyDebugHealUnit(targetBattleUnitId: string, flatValue = 250): { ok: boolean; message: string } {
    if (!this.isCurrentSessionValid()) return { ok: false, message: 'Session inactive.' };
    const key = `dev_heal:${this.session.eventSequence + 1}:${targetBattleUnitId}`;
    const res = applyHealingToUnit(this.session, {
      casterBattleUnitId: targetBattleUnitId,
      targetBattleUnitId,
      skillId: null,
      sourceEffectKey: key,
      effect: {
        effectType: 'HEAL',
        target: 'SELF',
        flatValue,
      },
    });
    this.session = res.session;
    this.emit('meaningful');
    return {
      ok: !res.result.skippedDefeated,
      message: res.result.skippedDefeated
        ? 'Defeated unit cannot be healed.'
        : `+${res.result.actualHpRestored} HP (overheal ${res.result.overhealing})`,
    };
  }

  public applyDebugShieldUnit(
    targetBattleUnitId: string,
    flatValue = 300,
    durationSeconds = 8
  ): { ok: boolean; message: string } {
    if (!this.isCurrentSessionValid()) return { ok: false, message: 'Session inactive.' };
    const key = `dev_shield:${this.session.eventSequence + 1}:${targetBattleUnitId}`;
    const res = applyShieldToUnit(this.session, {
      casterBattleUnitId: targetBattleUnitId,
      targetBattleUnitId,
      skillId: null,
      sourceEffectKey: key,
      effect: {
        effectType: 'SHIELD',
        target: 'SELF',
        statusEffectId: 'SHIELD',
        flatValue,
        durationSeconds,
      },
    });
    this.session = res.session;
    this.emit('meaningful');
    return {
      ok: res.result.action !== 'skipped',
      message: `Shield ${res.result.action} (total ${res.result.shieldAfter})`,
    };
  }

  public applyDebugRegisterDeathPrevention(sourceBattleUnitId: string): { ok: boolean; message: string } {
    if (!this.isCurrentSessionValid()) return { ok: false, message: 'Session inactive.' };
    const source = getCombatUnitById(this.session, sourceBattleUnitId);
    if (!source) return { ok: false, message: 'Unit not found.' };
    const chargeId = `dev_dp_${source.side}_${this.session.sessionId}`;
    const next = registerDeathPreventionCharge(this.session, {
      chargeId,
      sourceBattleUnitId: source.battleUnitId,
      sourceSkillId: 'skill_heisei_14_wizard_base_passive',
      sourceEffectKey: chargeId,
      sharedTeamScope: true,
      protectedSide: source.side,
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
    this.session = next;
    this.emit('meaningful');
    return { ok: true, message: 'Team Death Prevention (1×) armed.' };
  }

  public applyDebugRegisterSelfRevive(targetBattleUnitId: string): { ok: boolean; message: string } {
    if (!this.isCurrentSessionValid()) return { ok: false, message: 'Session inactive.' };
    const unit = getCombatUnitById(this.session, targetBattleUnitId);
    if (!unit) return { ok: false, message: 'Unit not found.' };
    const chargeId = `dev_rev_${unit.battleUnitId}`;
    const next = registerReviveCharge(this.session, unit.battleUnitId, {
      chargeId,
      sourceBattleUnitId: unit.battleUnitId,
      sourceSkillId: 'skill_heisei_17_ghost_base_passive',
      sourceEffectKey: chargeId,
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
    this.session = next;
    this.emit('meaningful');
    return { ok: true, message: `Self-Revive (30% HP) armed on ${unit.displayName}.` };
  }

  public applyDebugReviveUnit(targetBattleUnitId: string, hpFraction = 0.3): { ok: boolean; message: string } {
    if (!this.isCurrentSessionValid()) return { ok: false, message: 'Session inactive.' };
    const key = `dev_active_revive:${this.session.eventSequence + 1}:${targetBattleUnitId}`;
    const res = applyActiveReviveToUnit(this.session, {
      reviverBattleUnitId: targetBattleUnitId,
      targetBattleUnitId,
      skillId: null,
      sourceEffectKey: key,
      hpFraction,
    });
    if (!res.ok) return { ok: false, message: res.reason ?? 'Revive rejected.' };
    this.session = res.session;
    this.emit('meaningful');
    return { ok: true, message: `Revived at ${res.result?.hpAfter}/${res.result?.maxHp} HP` };
  }

  public applyDebugStatus(
    targetBattleUnitId: string,
    statusId: string,
    options?: { durationSeconds?: number; magnitude?: number; category?: 'BUFF' | 'DEBUFF'; stacks?: number }
  ): { ok: boolean; message: string } {
    if (!this.isCurrentSessionValid()) return { ok: false, message: 'Session inactive.' };
    const unit = getCombatUnitById(this.session, targetBattleUnitId);
    if (!unit) return { ok: false, message: 'Unit not found.' };
    const key = `dev_status:${this.session.eventSequence + 1}:${targetBattleUnitId}:${statusId}`;
    const res = applyStatusEffect(this.session, {
      casterBattleUnitId: targetBattleUnitId,
      targetBattleUnitId,
      sourceEffectKey: key,
      statusIdOverride: statusId,
      categoryOverride: options?.category,
      durationSecondsOverride: options?.durationSeconds ?? 8,
      magnitudeOverride: options?.magnitude,
      stackCountOverride: options?.stacks,
      forceGuaranteed: true,
    });
    this.session = res.session;
    this.emit('meaningful');
    return { ok: res.outcome === 'applied' || res.outcome === 'refreshed' || res.outcome === 'stacked', message: `${statusId}: ${res.outcome}` };
  }

  public applyDebugCleanseOrDispel(
    targetBattleUnitId: string,
    mode: 'CLEANSE' | 'DISPEL',
    count = 1
  ): { ok: boolean; message: string } {
    if (!this.isCurrentSessionValid()) return { ok: false, message: 'Session inactive.' };
    const res = applyCleanseOrDispel(this.session, {
      actorBattleUnitId: targetBattleUnitId,
      targetBattleUnitId,
      mode,
      count,
      priority: 'OLDEST_FIRST',
    });
    this.session = res.session;
    this.emit('meaningful');
    return { ok: res.removedCount > 0, message: `${mode}: removed ${res.removedCount}` };
  }

  public applyDebugActionManip(
    targetBattleUnitId: string,
    mode: 'ADVANCE' | 'DELAY',
    fraction = 0.3
  ): { ok: boolean; message: string } {
    if (!this.isCurrentSessionValid()) return { ok: false, message: 'Session inactive.' };
    const res = applyActionManipulation(this.session, {
      actorBattleUnitId: targetBattleUnitId,
      targetBattleUnitId,
      mode,
      fraction,
    });
    this.session = res.session;
    this.emit('meaningful');
    return { ok: res.applied, message: `${mode}: ${res.applied ? 'applied' : res.reason}` };
  }

  private handleVisibilityChange = (): void => {
    if (!this.isCurrentSessionValid()) return;
    if (typeof document === 'undefined') return;

    if (document.hidden) {
      this.suspendedByVisibility = true;
      this.lastFrameTimeMs = null;
      this.simAccumulatorMs = 0;
      this.cancelFrame();
    } else if (this.suspendedByVisibility) {
      this.suspendedByVisibility = false;
      // Reset sampling reference — NO background catch-up, manual Pause preserved!
      this.lastFrameTimeMs = nowMs();
      this.simAccumulatorMs = 0;
      if (this.session.phase !== 'finished' && this.session.phase !== 'disposed') {
        this.scheduleFrame();
      }
    }
  };

  private attachVisibilityListener(): void {
    if (this.visibilityListenerAttached || typeof document === 'undefined') return;
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.visibilityListenerAttached = true;
  }

  private detachVisibilityListener(): void {
    if (!this.visibilityListenerAttached || typeof document === 'undefined') return;
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.visibilityListenerAttached = false;
  }

  private cancelFrame(): void {
    if (this.rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private scheduleFrame(): void {
    if (
      this.disposed ||
      this.rafId !== null ||
      this.suspendedByVisibility ||
      typeof requestAnimationFrame !== 'function'
    ) {
      return;
    }
    const expectedSessionId = this.ownerSessionId;
    this.rafId = requestAnimationFrame((frameTimeMs) => {
      this.rafId = null;
      if (this.disposed || this.ownerSessionId !== expectedSessionId) {
        return;
      }
      this.onFrame(frameTimeMs);
    });
  }

  private onFrame(frameTimeMs: number): void {
    if (!this.isCurrentSessionValid()) {
      this.stopLoop();
      return;
    }

    if (this.session.phase === 'finished' || this.session.phase === 'disposed') {
      this.stopLoop();
      return;
    }

    if (this.suspendedByVisibility) {
      return;
    }

    const sampleTime = Number.isFinite(frameTimeMs) ? frameTimeMs : nowMs();
    if (this.lastFrameTimeMs === null) {
      this.lastFrameTimeMs = sampleTime;
      this.scheduleFrame();
      return;
    }

    const rawDeltaMs = Math.max(0, sampleTime - this.lastFrameTimeMs);
    this.lastFrameTimeMs = sampleTime;

    // Bound real delta per frame to prevent massive catch-up bursts after stalls
    const stepMs = COMBAT_TIMING_CONFIG.simulationStepMs;
    const maxRealDeltaMs = stepMs * COMBAT_TIMING_CONFIG.maxCatchUpStepsPerTick;
    const clampedRealDeltaMs = Math.min(rawDeltaMs, maxRealDeltaMs);

    if (this.session.isPaused || this.suspendedByCutscene) {
      this.scheduleFrame();
      return;
    }

    let notifiedMeaningful = false;

    if (this.session.phase === 'opening') {
      // Opening presentation ALWAYS runs in unscaled real time (x1 and x2 identical)
      const res = advanceOpeningPresentation(this.session, clampedRealDeltaMs);
      this.session = res.session;
      if (res.meaningfulChange) {
        this.simAccumulatorMs = 0;
        this.emit('lifecycle');
        notifiedMeaningful = true;
      }
    } else if (this.session.phase === 'running') {
      this.simAccumulatorMs += clampedRealDeltaMs * this.session.battleSpeed;
      const maxSteps = COMBAT_TIMING_CONFIG.maxCatchUpStepsPerTick;
      let stepsRun = 0;

      while (
        this.simAccumulatorMs >= stepMs &&
        stepsRun < maxSteps &&
        this.session.phase === 'running' &&
        !this.session.isPaused &&
        this.session.battleOutcome === null
      ) {
        const res = stepCombatSimulation(this.session, stepMs, {
          ...this.options,
          beforeScheduleNextAction: (simSession, emitted) => {
            const prevLastEventId =
              simSession.events[simSession.events.length - 1]?.eventId ?? null;
            const dispatched = this.tryDispatchReadySkillOrAI(simSession);
            if (!dispatched) {
              return null;
            }
            const nextSession = this.session;
            if (nextSession.sessionId !== this.ownerSessionId) {
              return null;
            }
            if (prevLastEventId === null) {
              for (const evt of nextSession.events) emitted.push(evt);
            } else {
              const prevIdx = nextSession.events.findIndex(
                (evt) => evt.eventId === prevLastEventId
              );
              const startIdx = prevIdx >= 0 ? prevIdx + 1 : 0;
              for (let i = startIdx; i < nextSession.events.length; i++) {
                emitted.push(nextSession.events[i]);
              }
            }
            notifiedMeaningful = true;
            return nextSession;
          },
        });
        this.session = res.session;
        this.simAccumulatorMs -= stepMs;
        stepsRun += 1;
        if (res.meaningfulChange) {
          notifiedMeaningful = true;
        }
      }

      // Discard excessive residual accumulator after severe frame stalls
      if (this.simAccumulatorMs > stepMs * maxSteps) {
        this.simAccumulatorMs = 0;
      }

      if (notifiedMeaningful) {
        this.lastTickNotifyMs = sampleTime;
        this.emit('meaningful');
      }
    }

    if (!notifiedMeaningful && sampleTime - this.lastTickNotifyMs >= this.tickNotifyIntervalMs) {
      this.lastTickNotifyMs = sampleTime;
      this.emit('tick');
    }

    if (this.session.phase === 'finished' || this.session.phase === 'disposed') {
      this.stopLoop();
      return;
    }

    this.scheduleFrame();
  }

  private stopLoop(): void {
    this.cancelFrame();
    this.detachVisibilityListener();
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopLoop();
    this.simAccumulatorMs = 0;
    this.lastFrameTimeMs = null;
    this.autoBattleEnabled = false;
    this.suspendedByCutscene = false;
    this.holdOwnerToken = null;
    this.aiDecisionTrace = [];
    this.aiTraceSequence = 0;
    this.session = disposeCombatSession(this.session);
    this.emit('lifecycle');
    this.listeners.clear();
  }
}
