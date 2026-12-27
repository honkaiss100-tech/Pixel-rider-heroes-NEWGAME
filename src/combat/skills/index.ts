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

export {
  CONTROL_STATUS_IDS,
  INCAPACITATING_CC_STATUS_IDS,
  STATUS_ALIASES,
  STATUS_ATTACK_INTERVAL_NUMERATOR_MS,
  applyActionManipulation,
  applyCleanseOrDispel,
  applySpdChangeToUnitTiming,
  applyStatusEffect,
  clearAllRemovableStatuses,
  collectStatusDamageModifiers,
  computeActionIntervalMsFromSpeed,
  computeStatusApplicationChance,
  decrementActionCountStatuses,
  getIncapacitatingCCName,
  getNextStatusEventMs,
  getUnitHealingReceivedModifierPercent,
  hasActiveStatus,
  isUnitIncapacitatedByCC,
  isUnitSilenced,
  normalizeStatusId,
  processStatusEventsAt,
  recalculateEffectiveStatsFromStatuses,
  recalculateUnitStatsAndTiming,
  resolveCanonicalStatusDef,
  unitHasCrowdControlImmunity,
  unitHasDebuffImmunity,
} from './statusEffects';
export type {
  ActionManipulationInput,
  ActionManipulationResult,
  ApplyStatusEffectInput,
  ApplyStatusEffectResult,
  CleanseOrDispelInput,
  CleanseOrDispelResult,
  StatusApplicationOutcomeKind,
} from './statusEffects';

export {
  ALL_PASSIVE_CATEGORIES,
  PASSIVE_DEFAULT_MAX_CHAIN_DEPTH,
  PASSIVE_DEFAULT_MAX_CHAIN_EVENTS,
  classifyPassiveSkill,
  cleanupBattlePassives,
  collectPassiveDamageModifiers,
  consumePassiveStacks,
  dispatchPassiveEvent,
  evaluateHpThresholdPassivesForUnit,
  getNextPeriodicPassiveEventMs,
  getUnitPassiveStackCount,
  getUnitPassiveStacks,
  grantPassiveStack,
  initializeBattlePassives,
  popNextPendingCounterattack,
  processPeriodicPassivesAt,
  registerTestPassiveSubscription,
  scheduleCounterattack,
  syncTeamAurasAndContinuousPassives,
} from './passiveEngine';
export type {
  PassiveClassificationResult,
  PassiveDamageModifierBundle,
  PassiveDispatchContext,
  PassiveDispatchResult,
} from './passiveEngine';

export {
  clearEquipmentLifestealAccumulators,
  combineEquipmentDefensePenetration,
  getUnitEquipmentDefIgnore,
  getUnitEquipmentLifesteal,
  recordEligibleLifestealDamage,
  resolvePostActionEquipmentLifesteal,
} from './equipmentEffects';
export type {
  EquipmentLifestealResolution,
  RecordLifestealDamageParams,
} from './equipmentEffects';
