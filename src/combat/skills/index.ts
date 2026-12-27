/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.4-A Skill Execution Core Public Exports
 */

export {
  ALL_SKILL_EFFECT_CATEGORIES,
  SKILL_EFFECT_HANDLER_REGISTRY,
  applyResolvedParametersToSkill,
  classifySkillEffects,
} from './effectRegistry';
export type {
  SkillEffectCategory,
  SkillEffectClassification,
  SkillEffectExecutionContext,
  SkillEffectExecutionFailure,
  SkillEffectExecutionOutcome,
  SkillEffectHandlerEntry,
  SkillEffectHandlerResult,
} from './effectRegistry';

export {
  DEFAULT_MULTI_HIT_INTERVAL_MS,
  createSkillExecutionId,
  evaluateSkillExecutionEligibility,
  requestAndValidateSkillExecution,
  resolveNextScheduledSkillHit,
  resolveSkillExecutionAtHit,
  resolveUnitSkillForExecution,
} from './skillExecutionService';
export type {
  SkillExecutionEligibilityReport,
  SkillExecutionHitResult,
  SkillExecutionOptions,
  SkillExecutionRejectionCode,
  SkillExecutionRequest,
  SkillExecutionRequestResult,
} from './skillExecutionService';

export { executeSupportedSkillInTestSession } from './skillTestHarness';
export type { IsolatedTestSkillRunResult } from './skillTestHarness';

export {
  applyActiveReviveToUnit,
  applyHealingToUnit,
  applyShieldToUnit,
  calculateHealing,
  evaluateLethalSurvivalBeforeDefeat,
  expireUnitShields,
  getNextShieldExpirationMs,
  recordShieldAbsorptionEvents,
  registerDeathPreventionCharge,
  registerReviveCharge,
  setUnitMinimumHpFloor,
} from './supportEffects';
export type {
  AppliedSupportOutcome,
  HealingCalculationInput,
} from './supportEffects';
