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
import type { CombatSession } from '../../combatState';
import { COMBAT_TIMING_CONFIG, setUnitHpRatio } from '../../combatState';
import {
  advanceOpeningPresentation,
  disposeCombatSession,
  setCombatSessionPaused,
  setCombatSessionSpeed,
  startCombatSession,
  stepCombatSimulation,
} from './combatSimulation';
import type { CombatSimulationStepOptions } from './combatSimulation';

export type SimulationNotificationReason = 'meaningful' | 'tick' | 'control' | 'lifecycle';

export type CombatSessionListener = (
  session: CombatSession,
  reason: SimulationNotificationReason
) => void;

export interface CombatSimulationDriverOptions extends CombatSimulationStepOptions {
  /** Interval for emitting low-priority 'tick' updates (debug inspector). Default: 100ms. */
  readonly tickNotifyIntervalMs?: number;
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
  private visibilityListenerAttached = false;

  constructor(
    initialSession: CombatSession,
    options?: CombatSimulationDriverOptions
  ) {
    this.session = initialSession;
    this.ownerSessionId = initialSession.sessionId;
    this.options = options ?? {};
    this.tickNotifyIntervalMs = Math.max(50, options?.tickNotifyIntervalMs ?? 100);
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

    if (this.session.isPaused) {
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
        const res = stepCombatSimulation(this.session, stepMs, this.options);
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
    this.session = disposeCombatSession(this.session);
    this.emit('lifecycle');
    this.listeners.clear();
  }
}
