/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.4-A/B Isolated Test-Only Skill Execution Harness
 *
 * Provides a controlled, in-memory execution path for testing supported offensive
 * skills (single, multi-hit, multi-target, AoE, splash, TRUE damage, DEF Ignore)
 * through the authoritative Action Scheduler and Skill Execution Core.
 */

import { COMBAT_TIMING_CONFIG } from '../../combatState';
import type { CombatEventRecord, CombatSession } from '../../combatState';
import { stepCombatSimulation } from '../simulation';
import { requestAndValidateSkillExecution } from './skillExecutionService';
import type {
  SkillExecutionOptions,
  SkillExecutionRequest,
  SkillExecutionRequestResult,
} from './skillExecutionService';

export interface IsolatedTestSkillRunResult {
  readonly requestResult: SkillExecutionRequestResult;
  readonly session: CombatSession;
  readonly allEmittedEvents: readonly CombatEventRecord[];
  readonly completed: boolean;
}

export function executeSupportedSkillInTestSession(
  session: CombatSession,
  request: SkillExecutionRequest,
  options?: SkillExecutionOptions & {
    /** When true (default), steps simulation through completion of this action. */
    readonly advanceToCompletion?: boolean;
    /** Optional fixed step chunk size in ms (default: 50ms). */
    readonly stepChunkMs?: number;
  }
): IsolatedTestSkillRunResult {
  const reqRes = requestAndValidateSkillExecution(session, request, options);
  if (!reqRes.ok) {
    return {
      requestResult: reqRes,
      session: reqRes.session,
      allEmittedEvents: reqRes.emittedEvents,
      completed: false,
    };
  }

  const shouldAdvance = options?.advanceToCompletion ?? true;
  if (!shouldAdvance) {
    return {
      requestResult: reqRes,
      session: reqRes.session,
      allEmittedEvents: reqRes.emittedEvents,
      completed: false,
    };
  }

  const emitted: CombatEventRecord[] = [...reqRes.emittedEvents];
  let current = reqRes.session;
  const speedMultiplier = current.battleSpeed === 2 ? 2 : 1;
  const rawChunk =
    typeof options?.stepChunkMs === 'number' && options.stepChunkMs > 0
      ? options.stepChunkMs
      : 50;
  const simChunkMs = rawChunk * speedMultiplier;
  const scheduledDuration = current.activeAction
    ? current.activeAction.completesAtMs - current.activeAction.startedAtMs
    : COMBAT_TIMING_CONFIG.basicAttackDurationMs;
  const targetSimBudgetMs = scheduledDuration + 250;
  let advancedMs = 0;

  while (
    current.phase === 'running' &&
    current.battleOutcome === null &&
    !current.isPaused &&
    current.activeAction?.executionId === reqRes.executionId &&
    advancedMs < targetSimBudgetMs
  ) {
    const stepRes = stepCombatSimulation(current, simChunkMs, {
      randomSource: options?.randomSource,
      targetingRandomSource: options?.targetingRandomSource,
      forceCritical: options?.forceCritical,
      forceBlock: options?.forceBlock,
      resolvedSkillOverride: options?.resolvedSkillOverride,
    });
    current = stepRes.session;
    emitted.push(...stepRes.emittedEvents);
    advancedMs += simChunkMs;
  }

  const completed = emitted.some(
    (e) =>
      (e.type === 'SKILL_EXECUTION_COMPLETED' || e.type === 'BATTLE_FINISHED') &&
      (e.type === 'BATTLE_FINISHED' || e.payload?.executionId === reqRes.executionId)
  );

  return {
    requestResult: reqRes,
    session: current,
    allEmittedEvents: emitted,
    completed,
  };
}
