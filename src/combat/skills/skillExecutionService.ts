/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.4-B Centralized Skill Execution Service
 *
 * Shared, data-driven Skill Execution Core supporting:
 *  - Single Target Damage
 *  - Multi-Target Damage (Double / Triple Target, no duplicates)
 *  - Multi-Hit Damage (sequential per-hit resolution, defeat cancellation, no retarget)
 *  - AoE Damage (ALL_ENEMIES, Taunt-bypass)
 *  - Primary Target + Splash Damage (independent damage per target, primary excluded)
 *  - True Damage & Skill-Specific DEF Ignore
 *
 * Strictly reuses:
 *  - Centralized Skill Resolver (`src/progression/skillResolver.ts`)
 *  - Phase 04.3.2 Damage Engine (`buildDamageRequestsFromSkill`, `calculateAndApplyDamage`)
 *  - Phase 04.3.3-A Target Resolver (`resolveTarget`, `resolvePrimaryAndSplashTargets`, `validateLockedTargetAtHitTime`)
 *  - Phase 04.3.3 Action Scheduler (`ActiveCombatAction`, single global Action Lock)
 *  - Phase 04.3.5 Combat Events (`ACTION_HIT`, `DAMAGE_APPLIED`, `UNIT_DEFEATED`, etc.)
 *
 * Execution Lifecycle:
 *   REQUESTED -> VALIDATED -> EXECUTING -> RESOLVED -> COMPLETED
 *   (or safe REJECTED / CANCELLED without partial state mutation)
 */

import {
  COMBAT_TIMING_CONFIG,
  getCombatUnitById,
  getUnitCurrentHp,
  getUnitHpRatio,
  getUnitShieldInstances,
  isUnitEligibleForAction,
  isUnitEligibleForNormalTarget,
} from '../../combatState';
import type {
  ActiveCombatAction,
  ActiveSkillHitStep,
  CombatEventRecord,
  CombatEventType,
  CombatSession,
  CombatUnit,
  SkillDamagePattern,
  SkillExecutionState,
  SkillStepTargetMode,
} from '../../combatState';
import { resolveSkill } from '../../progression/skillResolver';
import type { ResolvedSkillData } from '../../progression/skillResolver';
import type {
  SkillDefinition,
  SkillEffectDefinition,
  SkillSlotKey,
} from '../../skillDatabase';
import type { CombatRandomSource } from '../damage';
import {
  buildBasicAttackTargetingConfig,
  createStatefulSeededRng,
  resolvePrimaryAndSplashTargets,
  resolveTarget,
  validateLockedTargetAtHitTime,
} from '../targeting';
import type {
  FocusTargetReference,
  LockedActionTargets,
  TargetMarkReference,
  TauntTargetingReference,
  TargetingConfig,
} from '../targeting';
import {
  SKILL_EFFECT_HANDLER_REGISTRY,
  applyResolvedParametersToSkill,
  classifySkillEffects,
} from './effectRegistry';
import {
  recordEligibleLifestealDamage,
  resolvePostActionEquipmentLifesteal,
} from './equipmentEffects';
import type {
  SkillEffectCategory,
  SkillEffectClassification,
} from './effectRegistry';
import {
  getIncapacitatingCCName,
  isUnitIncapacitatedByCC,
  isUnitSilenced,
} from './statusEffects';
import {
  evaluateLethalSurvivalBeforeDefeat,
  recordShieldAbsorptionEvents,
} from './supportEffects';
import {
  dispatchPassiveEvent,
  evaluateHpThresholdPassivesForUnit,
  syncTeamAurasAndContinuousPassives,
} from './passiveEngine';

// =============================================================================
// CONSTANTS & TYPES
// =============================================================================

const MAX_CONSUMED_EXECUTION_IDS = 100;

/**
 * Shared fallback interval between sequential hits / primary-to-splash impacts
 * when a SkillDefinition does not provide custom hit-timing metadata.
 */
export const DEFAULT_MULTI_HIT_INTERVAL_MS = 140;

export type SkillExecutionRejectionCode =
  | 'INVALID_SESSION'
  | 'BATTLE_ENDED'
  | 'BATTLE_PAUSED'
  | 'ACTION_LOCK_BUSY'
  | 'DUPLICATE_EXECUTION'
  | 'INVALID_CASTER'
  | 'CASTER_INELIGIBLE'
  | 'CASTER_RESTRICTED'
  | 'CASTER_SILENCED'
  | 'INVALID_SKILL_SLOT'
  | 'PASSIVE_DEFERRED'
  | 'SKILL_NOT_OWNED_OR_MISSING'
  | 'UNSUPPORTED_EFFECTS'
  | 'INVALID_TARGET'
  | 'TARGET_INELIGIBLE'
  | 'FRIENDLY_FIRE_BLOCKED'
  | 'RESOLUTION_FAILED';

export interface SkillExecutionRequest {
  /** Optional explicit execution ID (auto-generated when omitted). */
  readonly executionId?: string;
  readonly casterBattleUnitId: string;
  readonly skillSlot: SkillSlotKey;
  /** Optional explicit single target unit ID; when omitted, uses existing Target Resolver. */
  readonly targetBattleUnitId?: string;
  /** Optional explicit multi-target list (deduplicated & validated against living enemies). */
  readonly targetBattleUnitIds?: readonly string[];
}

export interface SkillExecutionOptions {
  /** Optional injectable RNG strictly for TARGET_SELECTION_RNG. */
  readonly targetingRandomSource?: CombatRandomSource;
  /** Optional injectable RNG strictly for Damage Engine. */
  readonly randomSource?: CombatRandomSource;
  /** Optional test-only forced Crit/Block flags passed straight to Damage Engine. */
  readonly forceCritical?: boolean;
  readonly forceBlock?: boolean;
  /** Optional targeting foundation references passed straight to Phase 04.3.3-A resolver. */
  readonly activeTaunts?: readonly TauntTargetingReference[];
  readonly activeFocusTargets?: readonly FocusTargetReference[];
  readonly activeMarks?: readonly TargetMarkReference[];
  /**
   * @internal Isolated automated-test override only (never used in production gameplay).
   * Lets tests verify True Damage, 2/3-target, and multi-hit handlers without mutating SKILL_BY_ID.
   */
  readonly resolvedSkillOverride?: ResolvedSkillData;
}

export interface SkillExecutionEligibilityReport {
  readonly eligible: boolean;
  readonly casterBattleUnitId: string;
  readonly skillSlot: SkillSlotKey;
  readonly skillId: string | null;
  readonly skillName: string | null;
  readonly skillType: ResolvedSkillData['skillType'] | null;
  readonly damagePattern: SkillDamagePattern | null;
  readonly cooldownSecondsMetadata: number | null;
  readonly requiredCategories: readonly SkillEffectCategory[];
  readonly unsupportedCategories: readonly SkillEffectCategory[];
  readonly rejectionCode: SkillExecutionRejectionCode | null;
  readonly rejectionReasons: readonly string[];
  readonly resolvedSkill: ResolvedSkillData | null;
  readonly classification: SkillEffectClassification | null;
}

export interface SkillExecutionRequestResult {
  readonly ok: boolean;
  readonly executionId: string;
  readonly lifecycleState: SkillExecutionState;
  readonly session: CombatSession;
  readonly emittedEvents: readonly CombatEventRecord[];
  readonly rejectionCode: SkillExecutionRejectionCode | null;
  readonly rejectionReason: string | null;
  readonly resolvedSkill: ResolvedSkillData | null;
  readonly classification: SkillEffectClassification | null;
  readonly actionId: string | null;
}

export interface SkillExecutionHitResult {
  readonly ok: boolean;
  readonly session: CombatSession;
  readonly executionState: SkillExecutionState;
  readonly allHitsProcessed: boolean;
  readonly errorCode?: string;
  readonly errorReason?: string;
}

// =============================================================================
// INTERNAL HELPERS (PURE & BOUNDED)
// =============================================================================

function appendExecutionEvent(
  session: CombatSession,
  type: CombatEventType,
  params: {
    timestampMs?: number;
    actorBattleUnitId?: string;
    targetBattleUnitId?: string;
    actionId?: string;
    skillId?: string;
    message?: string;
    damageResult?: CombatEventRecord['damageResult'];
    healResult?: CombatEventRecord['healResult'];
    shieldResult?: CombatEventRecord['shieldResult'];
    deathPreventionResult?: CombatEventRecord['deathPreventionResult'];
    reviveResult?: CombatEventRecord['reviveResult'];
    outcome?: CombatEventRecord['outcome'];
    payload?: Readonly<Record<string, unknown>>;
  },
  emittedCollector?: CombatEventRecord[]
): CombatSession {
  const nextSeq = session.eventSequence + 1;
  const timestampMs = params.timestampMs ?? session.simulationTimeMs;
  const event: CombatEventRecord = {
    eventId: `${session.sessionId}_evt_${String(nextSeq).padStart(4, '0')}`,
    sessionId: session.sessionId,
    timestampMs,
    timestampSeconds: timestampMs / 1000,
    type,
    actorBattleUnitId: params.actorBattleUnitId,
    targetBattleUnitId: params.targetBattleUnitId,
    actionId: params.actionId,
    skillId: params.skillId,
    damageResult: params.damageResult,
    healResult: params.healResult,
    shieldResult: params.shieldResult,
    deathPreventionResult: params.deathPreventionResult,
    reviveResult: params.reviveResult,
    outcome: params.outcome,
    message: params.message,
    payload: params.payload,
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

function recordConsumedExecutionId(
  session: CombatSession,
  executionId: string
): readonly string[] {
  const prev = session.executedSkillExecutionIds ?? [];
  if (prev.includes(executionId)) return prev;
  if (prev.length >= MAX_CONSUMED_EXECUTION_IDS) {
    return [...prev.slice(prev.length - MAX_CONSUMED_EXECUTION_IDS + 1), executionId];
  }
  return [...prev, executionId];
}

function mapSlotToActionType(
  slot: SkillSlotKey
): 'basic' | 'active' | 'ultimate' | null {
  switch (slot) {
    case 'basicAttack':
      return 'basic';
    case 'activeSkill':
      return 'active';
    case 'ultimateSkill':
      return 'ultimate';
    default:
      return null;
  }
}

export function createSkillExecutionId(
  sessionId: string,
  skillSlot: SkillSlotKey,
  sequence: number
): string {
  return `${sessionId}_skexec_${skillSlot}_${String(sequence).padStart(4, '0')}`;
}

function updateUnitTimingToExecuting(
  session: CombatSession,
  battleUnitId: string,
  startedAtMs: number
): CombatSession {
  const mapList = (units: readonly CombatUnit[]): readonly CombatUnit[] =>
    units.map((u) =>
      u.battleUnitId === battleUnitId
        ? {
            ...u,
            actionTiming: {
              ...u.actionTiming,
              actionState: 'executing',
              readySinceMs: null,
              lastActionStartedAtMs: startedAtMs,
            },
          }
        : u
    );

  return {
    ...session,
    playerUnits: mapList(session.playerUnits),
    enemyUnits: mapList(session.enemyUnits),
  };
}

function sortUnitIdsDeterministically(
  session: CombatSession,
  unitIds: readonly string[]
): string[] {
  const unique = Array.from(new Set(unitIds));
  return unique.sort((aId, bId) => {
    const a = getCombatUnitById(session, aId);
    const b = getCombatUnitById(session, bId);
    const slotOrder = (slot?: string): number => {
      if (slot === 'E1' || slot === 'P1') return 0;
      if (slot === 'E2' || slot === 'P2') return 1;
      if (slot === 'E3' || slot === 'P3') return 2;
      return 9;
    };
    const diff = slotOrder(a?.slotId) - slotOrder(b?.slotId);
    if (diff !== 0) return diff;
    return aId.localeCompare(bId);
  });
}

// =============================================================================
// CENTRALIZED SKILL RESOLUTION (USES BATTLE SNAPSHOT PROGRESSION DATA)
// =============================================================================

export function resolveUnitSkillForExecution(
  unit: CombatUnit,
  skillSlot: SkillSlotKey,
  override?: ResolvedSkillData
): ResolvedSkillData | null {
  if (override) return override;
  if (!unit || !unit.riderId) return null;
  const slotRef = unit.skills[skillSlot];
  if (!slotRef || !slotRef.available || !slotRef.skillId) {
    return null;
  }

  const snapshotSkillLevel = unit.skillLevels?.[skillSlot] ?? 1;
  const cached = unit.resolvedSkillData?.[skillSlot];
  if (
    cached &&
    cached.skillId === slotRef.skillId &&
    cached.starLevel === (unit.starLevel ?? 0) &&
    cached.skillLevel === snapshotSkillLevel
  ) {
    return cached;
  }

  const resolved = resolveSkill(unit.riderId, skillSlot, {
    formId: unit.formId ?? null,
    starLevel: unit.starLevel ?? 0,
    skillLevel: snapshotSkillLevel,
    gameMode: 'pve',
  });

  if (!resolved) return null;
  if (resolved.skillId !== slotRef.skillId) {
    return null;
  }
  return resolved;
}

// =============================================================================
// READ-ONLY ELIGIBILITY AUDIT
// =============================================================================

export function evaluateSkillExecutionEligibility(
  session: CombatSession,
  casterBattleUnitId: string,
  skillSlot: SkillSlotKey,
  options?: Pick<SkillExecutionOptions, 'resolvedSkillOverride'>
): SkillExecutionEligibilityReport {
  const caster = session ? getCombatUnitById(session, casterBattleUnitId) : null;
  if (!caster) {
    return {
      eligible: false,
      casterBattleUnitId,
      skillSlot,
      skillId: null,
      skillName: null,
      skillType: null,
      damagePattern: null,
      cooldownSecondsMetadata: null,
      requiredCategories: [],
      unsupportedCategories: [],
      rejectionCode: 'INVALID_CASTER',
      rejectionReasons: [`Caster "${casterBattleUnitId}" does not exist in session.`],
      resolvedSkill: null,
      classification: null,
    };
  }

  if (skillSlot === 'passiveSkill' && !options?.resolvedSkillOverride) {
    const resolvedPassive = resolveUnitSkillForExecution(caster, skillSlot);
    return {
      eligible: false,
      casterBattleUnitId,
      skillSlot,
      skillId: resolvedPassive?.skillId ?? caster.skills.passiveSkill.skillId,
      skillName:
        resolvedPassive?.skillName ??
        caster.skills.passiveSkill.definition?.skillName ??
        null,
      skillType: 'PASSIVE_SKILL',
      damagePattern: null,
      cooldownSecondsMetadata: null,
      requiredCategories: ['PASSIVE_TRIGGERS'],
      unsupportedCategories: ['PASSIVE_TRIGGERS'],
      rejectionCode: 'PASSIVE_DEFERRED',
      rejectionReasons: ['PASSIVE_SKILL execution is deferred to Phase 04.4-E.'],
      resolvedSkill: resolvedPassive,
      classification: resolvedPassive
        ? classifySkillEffects(resolvedPassive.originalSkill)
        : null,
    };
  }

  const actionType = mapSlotToActionType(skillSlot);
  if (!actionType) {
    return {
      eligible: false,
      casterBattleUnitId,
      skillSlot,
      skillId: null,
      skillName: null,
      skillType: null,
      damagePattern: null,
      cooldownSecondsMetadata: null,
      requiredCategories: [],
      unsupportedCategories: [],
      rejectionCode: 'INVALID_SKILL_SLOT',
      rejectionReasons: [`Invalid skill slot "${String(skillSlot)}".`],
      resolvedSkill: null,
      classification: null,
    };
  }

  const resolved = resolveUnitSkillForExecution(
    caster,
    skillSlot,
    options?.resolvedSkillOverride
  );
  if (!resolved) {
    return {
      eligible: false,
      casterBattleUnitId,
      skillSlot,
      skillId: caster.skills[skillSlot]?.skillId ?? null,
      skillName: caster.skills[skillSlot]?.definition?.skillName ?? null,
      skillType: null,
      damagePattern: null,
      cooldownSecondsMetadata: null,
      requiredCategories: [],
      unsupportedCategories: [],
      rejectionCode: 'SKILL_NOT_OWNED_OR_MISSING',
      rejectionReasons: [
        caster.skills[skillSlot]?.missingReason ??
          `${caster.displayName} does not have a valid resolved skill in slot "${skillSlot}".`,
      ],
      resolvedSkill: null,
      classification: null,
    };
  }

  const classification = classifySkillEffects(resolved.originalSkill);
  const cooldownMeta =
    typeof resolved.originalSkill.cooldownSeconds === 'number'
      ? resolved.originalSkill.cooldownSeconds
      : null;

  if (!classification.supported) {
    return {
      eligible: false,
      casterBattleUnitId,
      skillSlot,
      skillId: resolved.skillId,
      skillName: resolved.skillName,
      skillType: resolved.skillType,
      damagePattern: classification.damagePattern,
      cooldownSecondsMetadata: cooldownMeta,
      requiredCategories: classification.requiredCategories,
      unsupportedCategories: classification.unsupportedCategories,
      rejectionCode: 'UNSUPPORTED_EFFECTS',
      rejectionReasons: classification.unsupportedReasons,
      resolvedSkill: resolved,
      classification,
    };
  }

  return {
    eligible: true,
    casterBattleUnitId,
    skillSlot,
    skillId: resolved.skillId,
    skillName: resolved.skillName,
    skillType: resolved.skillType,
    damagePattern: classification.damagePattern,
    cooldownSecondsMetadata: cooldownMeta,
    requiredCategories: classification.requiredCategories,
    unsupportedCategories: [],
    rejectionCode: null,
    rejectionReasons: [],
    resolvedSkill: resolved,
    classification,
  };
}

// =============================================================================
// TARGET RESOLUTION & DETERMINISTIC HIT PLAN BUILDER (PHASE 04.4-B)
// =============================================================================

function deriveTargetingConfigForSkill(
  skill: SkillDefinition,
  damagePattern: SkillDamagePattern
): TargetingConfig {
  const base = buildBasicAttackTargetingConfig(skill.targeting);

  if (damagePattern === 'aoe' || skill.targetType === 'ALL_ENEMIES') {
    return {
      ...base,
      targetSide: 'enemy',
      targetCount: 'all',
      ignoreTaunt: true, // AoE must NEVER be reduced to single-target by Taunt
      allowDuplicateTargets: false,
      fallbackToDefault: true,
    };
  }

  if (damagePattern === 'multi_target') {
    const count =
      typeof skill.targeting?.targetCount === 'number' &&
      skill.targeting.targetCount >= 1
        ? skill.targeting.targetCount
        : 2;
    return {
      ...base,
      targetSide: 'enemy',
      targetCount: count,
      allowDuplicateTargets: false,
      fallbackToDefault: true,
    };
  }

  if (skill.targetType === 'LOWEST_HP_ENEMY' && !skill.targeting?.targetRule) {
    return {
      ...base,
      targetRule: 'lowest_hp',
    };
  }

  if (skill.targetType === 'RANDOM_ENEMY' && !skill.targeting?.targetRule) {
    return {
      ...base,
      targetRule: 'pure_random',
    };
  }

  return base;
}

function mapEffectTargetToStepMode(target: string): SkillStepTargetMode {
  switch (target) {
    case 'ALL_ALLIES':
      return 'all_allies';
    case 'ALL_ENEMIES':
      return 'all_enemies';
    case 'LOWEST_HP_ALLY':
      return 'lowest_hp_ally';
    case 'SELF':
      return 'self';
    case 'SINGLE_ALLY':
      return 'single_ally';
    case 'HIGHEST_ATK_ALLY':
      return 'highest_atk_ally';
    default:
      return 'locked';
  }
}

function resolveAllyTargetsForStep(
  session: CombatSession,
  caster: CombatUnit,
  targetMode: SkillStepTargetMode,
  options: {
    readonly explicitTargetId?: string;
    readonly includeCaster?: boolean;
    readonly lowestHpMode?: 'HP_RATIO' | 'ABSOLUTE_HP';
  }
): CombatUnit[] {
  const allyPool = caster.side === 'player' ? session.playerUnits : session.enemyUnits;
  const includeCaster = options.includeCaster !== false;
  const livingAllies = allyPool.filter(
    (u) =>
      isUnitEligibleForNormalTarget(u) &&
      (includeCaster || u.battleUnitId !== caster.battleUnitId)
  );
  const sortedIds = sortUnitIdsDeterministically(
    session,
    livingAllies.map((u) => u.battleUnitId)
  );
  const sortedUnits = sortedIds
    .map((id) => getCombatUnitById(session, id))
    .filter((u): u is CombatUnit => u !== null);

  if (sortedUnits.length === 0) return [];

  if (targetMode === 'self') {
    return isUnitEligibleForNormalTarget(caster) ? [caster] : [];
  }

  if (targetMode === 'all_allies') {
    return sortedUnits;
  }

  if (targetMode === 'lowest_hp_ally') {
    const mode = options.lowestHpMode ?? 'HP_RATIO';
    const best = [...sortedUnits].sort((a, b) => {
      const valA = mode === 'ABSOLUTE_HP' ? getUnitCurrentHp(a) : getUnitHpRatio(a);
      const valB = mode === 'ABSOLUTE_HP' ? getUnitCurrentHp(b) : getUnitHpRatio(b);
      if (Math.abs(valA - valB) > 1e-9) return valA - valB;
      return a.battleUnitId.localeCompare(b.battleUnitId);
    })[0];
    return best ? [best] : [];
  }

  if (targetMode === 'highest_atk_ally') {
    const best = [...sortedUnits].sort((a, b) => {
      const diff = b.effectiveStats.attack - a.effectiveStats.attack;
      if (diff !== 0) return diff;
      return a.battleUnitId.localeCompare(b.battleUnitId);
    })[0];
    return best ? [best] : [];
  }

  // single_ally / locked ally
  if (options.explicitTargetId) {
    const explicit = sortedUnits.find(
      (u) => u.battleUnitId === options.explicitTargetId
    );
    if (explicit) return [explicit];
  }
  return [sortedUnits[0]];
}

function buildSupportStep(
  executionId: string,
  effect: SkillEffectDefinition,
  effectIndex: number,
  casterBattleUnitId: string,
  scheduledAtMs: number,
  explicitTargetId?: string
): ActiveSkillHitStep {
  const targetMode = mapEffectTargetToStepMode(effect.target);
  const stepEffectType: ActiveSkillHitStep['effectType'] =
    effect.effectType === 'HEAL' ||
    effect.effectType === 'SHIELD' ||
    effect.effectType === 'DEATH_PREVENTION' ||
    effect.effectType === 'SELF_REVIVE' ||
    effect.effectType === 'APPLY_BUFF' ||
    effect.effectType === 'APPLY_DEBUFF' ||
    effect.effectType === 'MODIFY_STAT' ||
    effect.effectType === 'CLEANSE' ||
    effect.effectType === 'DISPEL' ||
    effect.effectType === 'ACTION_ADVANCE' ||
    effect.effectType === 'ACTION_DELAY'
      ? effect.effectType
      : 'HEAL';
  const anchorTarget =
    (targetMode === 'single_ally' || targetMode === 'locked') && explicitTargetId
      ? explicitTargetId
      : casterBattleUnitId;
  return {
    hitKey: `${executionId}:e${effectIndex}:sup:${targetMode}`,
    effectIndex,
    hitIndex: 1,
    totalHits: 1,
    targetBattleUnitId: anchorTarget,
    role: 'support',
    scheduledAtMs,
    effectType: stepEffectType,
    targetMode,
    includeCaster: effect.includeCaster !== false,
    lowestHpMode: effect.lowestHpMode ?? 'HP_RATIO',
  };
}

function buildHitPlan(
  executionId: string,
  skill: SkillDefinition,
  damagePattern: SkillDamagePattern,
  primaryTargetIds: readonly string[],
  secondarySplashIds: readonly string[],
  firstHitAtMs: number,
  casterBattleUnitId: string
): ActiveSkillHitStep[] {
  const damageEffects = skill.effects.filter((e) => e.effectType === 'DAMAGE');
  const steps: ActiveSkillHitStep[] = [];

  if (damagePattern === 'support') {
    let cursorMs = firstHitAtMs;
    skill.effects.forEach((effect, idx) => {
      steps.push(
        buildSupportStep(
          executionId,
          effect,
          idx,
          casterBattleUnitId,
          cursorMs,
          primaryTargetIds[0]
        )
      );
      cursorMs += DEFAULT_MULTI_HIT_INTERVAL_MS;
    });
    return steps;
  }

  if (damagePattern === 'mixed') {
    let cursorMs = firstHitAtMs;
    let dmgOrdinal = 0;
    skill.effects.forEach((effect, idx) => {
      if (effect.effectType === 'DAMAGE') {
        const totalHits = Math.max(1, Math.floor(effect.hitCount ?? 1));
        for (let h = 1; h <= totalHits; h += 1) {
          primaryTargetIds.forEach((targetId) => {
            steps.push({
              hitKey: `${executionId}:e${dmgOrdinal}:h${h}:${targetId}`,
              effectIndex: dmgOrdinal,
              hitIndex: h,
              totalHits,
              targetBattleUnitId: targetId,
              role: 'primary',
              scheduledAtMs: cursorMs,
              effectType: 'DAMAGE',
              targetMode: 'locked',
            });
          });
          cursorMs += DEFAULT_MULTI_HIT_INTERVAL_MS;
        }
        dmgOrdinal += 1;
      } else {
        steps.push(
          buildSupportStep(
            executionId,
            effect,
            idx,
            casterBattleUnitId,
            cursorMs,
            primaryTargetIds[0]
          )
        );
        cursorMs += DEFAULT_MULTI_HIT_INTERVAL_MS;
      }
    });
    return steps;
  }

  if (damagePattern === 'splash' && damageEffects.length >= 2) {
    const primaryHits = Math.max(1, Math.floor(damageEffects[0].hitCount ?? 1));
    const splashHits = Math.max(1, Math.floor(damageEffects[1].hitCount ?? 1));
    const primaryId = primaryTargetIds[0];

    if (primaryId) {
      for (let h = 1; h <= primaryHits; h += 1) {
        steps.push({
          hitKey: `${executionId}:e0:h${h}:${primaryId}`,
          effectIndex: 0,
          hitIndex: h,
          totalHits: primaryHits,
          targetBattleUnitId: primaryId,
          role: 'primary',
          scheduledAtMs: firstHitAtMs + (h - 1) * DEFAULT_MULTI_HIT_INTERVAL_MS,
          effectType: 'DAMAGE',
        });
      }
    }

    const splashStartMs = firstHitAtMs + primaryHits * DEFAULT_MULTI_HIT_INTERVAL_MS;
    const dedupSplash = secondarySplashIds.filter((id) => id !== primaryId);
    for (let h = 1; h <= splashHits; h += 1) {
      const waveMs = splashStartMs + (h - 1) * DEFAULT_MULTI_HIT_INTERVAL_MS;
      for (const splashId of dedupSplash) {
        steps.push({
          hitKey: `${executionId}:e1:h${h}:${splashId}`,
          effectIndex: 1,
          hitIndex: h,
          totalHits: splashHits,
          targetBattleUnitId: splashId,
          role: 'splash',
          scheduledAtMs: waveMs,
          effectType: 'DAMAGE',
        });
      }
    }
    return steps;
  }

  const totalHits = Math.max(1, Math.floor(damageEffects[0]?.hitCount ?? 1));
  const role: ActiveSkillHitStep['role'] =
    damagePattern === 'aoe'
      ? 'aoe'
      : damagePattern === 'multi_target'
        ? 'secondary'
        : 'primary';

  for (let h = 1; h <= totalHits; h += 1) {
    const waveMs = firstHitAtMs + (h - 1) * DEFAULT_MULTI_HIT_INTERVAL_MS;
    primaryTargetIds.forEach((targetId, idx) => {
      steps.push({
        hitKey: `${executionId}:e0:h${h}:${targetId}`,
        effectIndex: 0,
        hitIndex: h,
        totalHits,
        targetBattleUnitId: targetId,
        role: damagePattern === 'multi_target' && idx === 0 ? 'primary' : role,
        scheduledAtMs: waveMs,
        effectType: 'DAMAGE',
      });
    });
  }

  return steps;
}

// =============================================================================
// AUTHORITATIVE SKILL REQUEST & VALIDATION (ACQUIRES ACTION LOCK ON SUCCESS)
// =============================================================================

function rejectWithoutMutation(
  session: CombatSession,
  executionId: string,
  request: SkillExecutionRequest,
  rejectionCode: SkillExecutionRejectionCode,
  rejectionReason: string,
  resolvedSkill: ResolvedSkillData | null = null,
  classification: SkillEffectClassification | null = null
): SkillExecutionRequestResult {
  const diagnosticEvent: CombatEventRecord = {
    eventId: `${session?.sessionId ?? 'invalid'}_evt_rej_${executionId}`,
    sessionId: session?.sessionId,
    timestampMs: session?.simulationTimeMs ?? 0,
    timestampSeconds: (session?.simulationTimeMs ?? 0) / 1000,
    type: 'SKILL_EXECUTION_REJECTED',
    actorBattleUnitId: request.casterBattleUnitId,
    targetBattleUnitId: request.targetBattleUnitId,
    skillId: resolvedSkill?.skillId ?? undefined,
    message: `Skill execution rejected [${rejectionCode}]: ${rejectionReason}`,
    payload: {
      executionId,
      skillSlot: request.skillSlot,
      executionState: 'REJECTED' as SkillExecutionState,
      rejectionCode,
      rejectionReason,
      unsupportedCategories: classification?.unsupportedCategories ?? [],
    },
  };

  return {
    ok: false,
    executionId,
    lifecycleState: 'REJECTED',
    session,
    emittedEvents: [diagnosticEvent],
    rejectionCode,
    rejectionReason,
    resolvedSkill,
    classification,
    actionId: null,
  };
}

export function requestAndValidateSkillExecution(
  session: CombatSession,
  request: SkillExecutionRequest,
  options?: SkillExecutionOptions
): SkillExecutionRequestResult {
  const tentativeSeq = (session?.actionSequence ?? 0) + 1;
  const executionId =
    request.executionId?.trim() ||
    createSkillExecutionId(session?.sessionId ?? 'unknown', request.skillSlot, tentativeSeq);

  // 1. Active session check
  if (
    !session ||
    typeof session !== 'object' ||
    !session.sessionId ||
    session.status === 'ERROR' ||
    session.status === 'ABORTED' ||
    session.phase === 'disposed'
  ) {
    return rejectWithoutMutation(
      session,
      executionId,
      request,
      'INVALID_SESSION',
      'Combat session is missing, aborted, disposed, or in error state.'
    );
  }

  // 2. Terminal outcome protection
  if (session.battleOutcome !== null || session.phase === 'finished') {
    return rejectWithoutMutation(
      session,
      executionId,
      request,
      'BATTLE_ENDED',
      `Battle has already ended (${session.battleOutcome ?? 'finished'}).`
    );
  }

  // 3. Running phase check
  if (session.phase !== 'running') {
    return rejectWithoutMutation(
      session,
      executionId,
      request,
      'INVALID_SESSION',
      `Combat session is in phase "${session.phase}" (must be "running").`
    );
  }

  // 4. Pause protection
  if (session.isPaused) {
    return rejectWithoutMutation(
      session,
      executionId,
      request,
      'BATTLE_PAUSED',
      'Cannot start skill execution while battle is paused.'
    );
  }

  // 5. Duplicate execution prevention
  if (
    session.activeAction?.executionId === executionId ||
    (session.executedSkillExecutionIds?.includes(executionId) ?? false)
  ) {
    return rejectWithoutMutation(
      session,
      executionId,
      request,
      'DUPLICATE_EXECUTION',
      `Execution ID "${executionId}" has already been consumed or is active.`
    );
  }

  // 6. Single global Action Lock availability
  if (session.actionController.isActionLocked || session.activeAction !== null) {
    return rejectWithoutMutation(
      session,
      executionId,
      request,
      'ACTION_LOCK_BUSY',
      'Global Action Lock is currently held by another executing action.'
    );
  }

  // 7. Caster validity & eligibility
  const caster = getCombatUnitById(session, request.casterBattleUnitId);
  if (!caster) {
    return rejectWithoutMutation(
      session,
      executionId,
      request,
      'INVALID_CASTER',
      `Caster unit "${request.casterBattleUnitId}" does not exist in session.`
    );
  }
  if (!isUnitEligibleForAction(caster)) {
    return rejectWithoutMutation(
      session,
      executionId,
      request,
      'CASTER_INELIGIBLE',
      `Caster "${caster.displayName}" is defeated or ineligible to act.`
    );
  }
  // Phase 04.4-D Crowd Control restrictions (STUN / FREEZE / SILENCE)
  if (isUnitIncapacitatedByCC(caster)) {
    const ccName = getIncapacitatingCCName(caster) ?? 'CROWD_CONTROL';
    return rejectWithoutMutation(
      session,
      executionId,
      request,
      'CASTER_RESTRICTED',
      `Caster "${caster.displayName}" is incapacitated by ${ccName} and cannot act.`
    );
  }
  if (
    (request.skillSlot === 'activeSkill' || request.skillSlot === 'ultimateSkill') &&
    isUnitSilenced(caster)
  ) {
    return rejectWithoutMutation(
      session,
      executionId,
      request,
      'CASTER_SILENCED',
      `Caster "${caster.displayName}" is Silenced and cannot use Active or Ultimate skills.`
    );
  }

  // 8. Skill slot, ownership, resolution, and strict effect support check
  const actionType = mapSlotToActionType(request.skillSlot);
  if (request.skillSlot === 'passiveSkill' && !options?.resolvedSkillOverride) {
    return rejectWithoutMutation(
      session,
      executionId,
      request,
      'PASSIVE_DEFERRED',
      'PASSIVE_SKILL execution is deferred to Phase 04.4-E.'
    );
  }
  if (!actionType) {
    return rejectWithoutMutation(
      session,
      executionId,
      request,
      'INVALID_SKILL_SLOT',
      `Unsupported skill slot "${String(request.skillSlot)}".`
    );
  }

  const eligibility = evaluateSkillExecutionEligibility(
    session,
    caster.battleUnitId,
    request.skillSlot,
    { resolvedSkillOverride: options?.resolvedSkillOverride }
  );
  if (
    !eligibility.eligible ||
    !eligibility.resolvedSkill ||
    !eligibility.classification
  ) {
    return rejectWithoutMutation(
      session,
      executionId,
      request,
      eligibility.rejectionCode ?? 'UNSUPPORTED_EFFECTS',
      eligibility.rejectionReasons.join(' | ') ||
        'Skill is not eligible for Phase 04.4-B execution.',
      eligibility.resolvedSkill,
      eligibility.classification
    );
  }

  const resolvedSkill = eligibility.resolvedSkill;
  const classification = eligibility.classification;
  const damagePattern: SkillDamagePattern = classification.damagePattern ?? 'single';

  // 9. Target validation & locking (using Phase 04.3.3-A Target Resolver)
  let nextTargetingRngState = session.targetingRngState;
  const nextActionSeq = session.actionSequence + 1;
  const actionId = `${session.sessionId}_act_${String(nextActionSeq).padStart(4, '0')}`;
  const startedAtMs = session.simulationTimeMs;

  let primaryTargetIds: string[] = [];
  let secondarySplashIds: string[] = [];
  let appliedTargetRule = 'normal';
  let overrideSource: LockedActionTargets['overrideSource'];
  let overrideDetail: string | undefined;
  let fallbackUsed = false;

  const sessionRng = options?.targetingRandomSource
    ? null
    : createStatefulSeededRng(session.targetingRngState);
  const rng = options?.targetingRandomSource ?? sessionRng!;

  const targetingConfig = deriveTargetingConfigForSkill(
    resolvedSkill.originalSkill,
    damagePattern
  );

  if (damagePattern === 'support') {
    const firstEffect = resolvedSkill.originalSkill.effects[0];
    const mode = mapEffectTargetToStepMode(resolvedSkill.originalSkill.targetType);
    if (mode === 'all_enemies') {
      const enemyPool = caster.side === 'player' ? session.enemyUnits : session.playerUnits;
      const livingEnemies = enemyPool.filter((u) => isUnitEligibleForNormalTarget(u));
      if (livingEnemies.length === 0) {
        return rejectWithoutMutation(
          session,
          executionId,
          request,
          'TARGET_INELIGIBLE',
          `No living enemy targets available for "${resolvedSkill.skillName}".`,
          resolvedSkill,
          classification
        );
      }
      primaryTargetIds = livingEnemies.map((u) => u.battleUnitId);
      appliedTargetRule = 'all_enemies';
    } else if (request.targetBattleUnitId !== undefined) {
      const explicitAlly = getCombatUnitById(session, request.targetBattleUnitId);
      if (!explicitAlly) {
        return rejectWithoutMutation(
          session,
          executionId,
          request,
          'INVALID_TARGET',
          `Target unit "${request.targetBattleUnitId}" does not exist in session.`,
          resolvedSkill,
          classification
        );
      }
      if (explicitAlly.side !== caster.side) {
        return rejectWithoutMutation(
          session,
          executionId,
          request,
          'INVALID_TARGET',
          `Support skill "${resolvedSkill.skillName}" cannot target opposing unit "${explicitAlly.displayName}".`,
          resolvedSkill,
          classification
        );
      }
      if (!isUnitEligibleForNormalTarget(explicitAlly)) {
        return rejectWithoutMutation(
          session,
          executionId,
          request,
          'TARGET_INELIGIBLE',
          `Target ally "${explicitAlly.displayName}" is defeated (normal healing/shielding cannot revive).`,
          resolvedSkill,
          classification
        );
      }
      primaryTargetIds = [explicitAlly.battleUnitId];
      appliedTargetRule = 'explicit_ally';
    } else {
      const resolvedAllies = resolveAllyTargetsForStep(session, caster, mode, {
        includeCaster: firstEffect?.includeCaster !== false,
        lowestHpMode: firstEffect?.lowestHpMode ?? 'HP_RATIO',
      });
      if (resolvedAllies.length === 0) {
        return rejectWithoutMutation(
          session,
          executionId,
          request,
          'TARGET_INELIGIBLE',
          `No living allied targets available for "${resolvedSkill.skillName}".`,
          resolvedSkill,
          classification
        );
      }
      primaryTargetIds = resolvedAllies.map((u) => u.battleUnitId);
      appliedTargetRule = mode;
    }
  } else if (damagePattern === 'splash') {
    const splashResult = resolvePrimaryAndSplashTargets(
      {
        combatSessionId: session.sessionId,
        actorBattleUnitId: caster.battleUnitId,
        skillId: resolvedSkill.skillId,
        targetingConfig: request.targetBattleUnitId
          ? { ...targetingConfig, targetCount: 1 }
          : targetingConfig,
        combatState: session,
        actionId,
        randomSource: rng,
        tauntReferences: options?.activeTaunts,
        focusTargetReferences: options?.activeFocusTargets,
        targetMarkReferences: options?.activeMarks,
      },
      { targetCount: 'all', ignoreTaunt: true }
    );
    nextTargetingRngState = sessionRng
      ? sessionRng.getState()
      : session.targetingRngState;

    if (request.targetBattleUnitId !== undefined) {
      const explicitPrimary = getCombatUnitById(session, request.targetBattleUnitId);
      if (!explicitPrimary) {
        return rejectWithoutMutation(
          session,
          executionId,
          request,
          'INVALID_TARGET',
          `Primary target "${request.targetBattleUnitId}" does not exist in session.`,
          resolvedSkill,
          classification
        );
      }
      if (explicitPrimary.side === caster.side) {
        return rejectWithoutMutation(
          session,
          executionId,
          request,
          'FRIENDLY_FIRE_BLOCKED',
          `Skill "${resolvedSkill.skillName}" cannot target allied unit "${explicitPrimary.displayName}".`,
          resolvedSkill,
          classification
        );
      }
      if (!isUnitEligibleForNormalTarget(explicitPrimary)) {
        return rejectWithoutMutation(
          session,
          executionId,
          request,
          'TARGET_INELIGIBLE',
          `Primary target "${explicitPrimary.displayName}" is defeated or ineligible.`,
          resolvedSkill,
          classification
        );
      }
      primaryTargetIds = [explicitPrimary.battleUnitId];
      // Resolve all other living enemies deterministically excluding primary
      const opposingUnits =
        caster.side === 'player' ? session.enemyUnits : session.playerUnits;
      secondarySplashIds = sortUnitIdsDeterministically(
        session,
        opposingUnits
          .filter(
            (u) =>
              u.battleUnitId !== explicitPrimary.battleUnitId &&
              isUnitEligibleForNormalTarget(u)
          )
          .map((u) => u.battleUnitId)
      );
      appliedTargetRule = 'primary_and_splash';
      overrideDetail = 'Explicit primary target + all other living enemies';
    } else {
      if (!splashResult.primary.success || !splashResult.primary.primaryTargetId) {
        return rejectWithoutMutation(
          session,
          executionId,
          request,
          'TARGET_INELIGIBLE',
          splashResult.primary.failureDetail ??
            splashResult.primary.failureReason ??
            'No valid living enemy target available for splash skill.',
          resolvedSkill,
          classification
        );
      }
      primaryTargetIds = [splashResult.primary.primaryTargetId];
      secondarySplashIds = sortUnitIdsDeterministically(
        session,
        splashResult.secondary.success
          ? splashResult.secondary.targetIds.filter(
              (id) => id !== splashResult.primary.primaryTargetId
            )
          : []
      );
      appliedTargetRule = 'primary_and_splash';
      overrideSource = splashResult.primary.overrideSource;
      overrideDetail = splashResult.primary.overrideDetail;
      fallbackUsed = splashResult.primary.fallbackUsed;
    }
  } else if (request.targetBattleUnitIds && request.targetBattleUnitIds.length > 0) {
    const dedupIds = Array.from(new Set(request.targetBattleUnitIds));
    for (const tid of dedupIds) {
      const unit = getCombatUnitById(session, tid);
      if (!unit) {
        return rejectWithoutMutation(
          session,
          executionId,
          request,
          'INVALID_TARGET',
          `Target unit "${tid}" does not exist in session.`,
          resolvedSkill,
          classification
        );
      }
      if (unit.side === caster.side) {
        return rejectWithoutMutation(
          session,
          executionId,
          request,
          'FRIENDLY_FIRE_BLOCKED',
          `Skill "${resolvedSkill.skillName}" cannot target allied unit "${unit.displayName}".`,
          resolvedSkill,
          classification
        );
      }
      if (!isUnitEligibleForNormalTarget(unit)) {
        return rejectWithoutMutation(
          session,
          executionId,
          request,
          'TARGET_INELIGIBLE',
          `Target unit "${unit.displayName}" is defeated or ineligible.`,
          resolvedSkill,
          classification
        );
      }
    }
    primaryTargetIds = sortUnitIdsDeterministically(session, dedupIds);
    appliedTargetRule = 'explicit_multi_target';
  } else if (
    request.targetBattleUnitId !== undefined &&
    damagePattern !== 'aoe' &&
    targetingConfig.targetCount !== 'all'
  ) {
    const explicitTarget = getCombatUnitById(session, request.targetBattleUnitId);
    if (!explicitTarget) {
      return rejectWithoutMutation(
        session,
        executionId,
        request,
        'INVALID_TARGET',
        `Target unit "${request.targetBattleUnitId}" does not exist in session.`,
        resolvedSkill,
        classification
      );
    }
    if (explicitTarget.side === caster.side) {
      return rejectWithoutMutation(
        session,
        executionId,
        request,
        'FRIENDLY_FIRE_BLOCKED',
        `Skill "${resolvedSkill.skillName}" cannot target allied unit "${explicitTarget.displayName}".`,
        resolvedSkill,
        classification
      );
    }
    if (!isUnitEligibleForNormalTarget(explicitTarget)) {
      return rejectWithoutMutation(
        session,
        executionId,
        request,
        'TARGET_INELIGIBLE',
        `Target unit "${explicitTarget.displayName}" is defeated or ineligible.`,
        resolvedSkill,
        classification
      );
    }
    primaryTargetIds = [explicitTarget.battleUnitId];
    appliedTargetRule = 'normal';
    overrideDetail = 'Explicit validated target';
  } else {
    const targetRes = resolveTarget({
      combatSessionId: session.sessionId,
      actorBattleUnitId: caster.battleUnitId,
      skillId: resolvedSkill.skillId,
      targetingConfig,
      combatState: session,
      actionId,
      randomSource: rng,
      tauntReferences: options?.activeTaunts,
      focusTargetReferences: options?.activeFocusTargets,
      targetMarkReferences: options?.activeMarks,
    });
    nextTargetingRngState = sessionRng
      ? sessionRng.getState()
      : session.targetingRngState;

    if (!targetRes.success || targetRes.targetIds.length === 0) {
      return rejectWithoutMutation(
        session,
        executionId,
        request,
        'TARGET_INELIGIBLE',
        targetRes.failureDetail ??
          targetRes.failureReason ??
          'No valid living enemy target available.',
        resolvedSkill,
        classification
      );
    }

    const isMultiOrAllResolved =
      damagePattern === 'aoe' ||
      damagePattern === 'multi_target' ||
      targetingConfig.targetCount === 'all' ||
      (typeof targetingConfig.targetCount === 'number' && targetingConfig.targetCount > 1);
    primaryTargetIds = isMultiOrAllResolved
      ? sortUnitIdsDeterministically(session, targetRes.targetIds)
      : [targetRes.targetIds[0]];
    appliedTargetRule = targetRes.appliedTargetRule;
    overrideSource = targetRes.overrideSource;
    overrideDetail = targetRes.overrideDetail;
    fallbackUsed = targetRes.fallbackUsed;
  }

  const allLockedTargetIds = Array.from(
    new Set([...primaryTargetIds, ...secondarySplashIds])
  );
  if (allLockedTargetIds.length === 0) {
    return rejectWithoutMutation(
      session,
      executionId,
      request,
      'TARGET_INELIGIBLE',
      'No eligible target remained after validation.',
      resolvedSkill,
      classification
    );
  }

  // 10. Build deterministic sequential hit plan & commit action lock
  const firstHitAtMs = startedAtMs + COMBAT_TIMING_CONFIG.windupDurationMs;
  const hitPlan = buildHitPlan(
    executionId,
    resolvedSkill.originalSkill,
    damagePattern,
    primaryTargetIds,
    secondarySplashIds,
    firstHitAtMs,
    caster.battleUnitId
  );
  const lastHitAtMs =
    hitPlan.length > 0
      ? Math.max(...hitPlan.map((step) => step.scheduledAtMs))
      : firstHitAtMs;
  const recoveryAtMs = lastHitAtMs + COMBAT_TIMING_CONFIG.hitPhaseDurationMs;
  const completesAtMs = recoveryAtMs + COMBAT_TIMING_CONFIG.recoveryDurationMs;

  const lockedTargets: LockedActionTargets = {
    primaryTargetId: allLockedTargetIds[0],
    targetIds: allLockedTargetIds,
    appliedTargetRule,
    overrideSource,
    overrideDetail,
    fallbackUsed,
    resolvedAtMs: startedAtMs,
  };

  const activeAction: ActiveCombatAction = {
    actionId,
    combatSessionId: session.sessionId,
    actorBattleUnitId: caster.battleUnitId,
    targetBattleUnitId: allLockedTargetIds[0],
    skillId: resolvedSkill.skillId,
    skillName: resolvedSkill.skillName,
    actionType,
    executionId,
    skillSlot: request.skillSlot,
    executionState: 'EXECUTING',
    damagePattern,
    hitPlan,
    appliedHitKeys: [],
    startedAtMs,
    hitAtMs: firstHitAtMs,
    recoveryAtMs,
    completesAtMs,
    phase: 'windup',
    damageApplied: false,
    lockedTargets,
  };

  const emitted: CombatEventRecord[] = [];
  let next: CombatSession = updateUnitTimingToExecuting(
    session,
    caster.battleUnitId,
    startedAtMs
  );
  next = {
    ...next,
    actionSequence: nextActionSeq,
    targetingRngState: nextTargetingRngState,
    executedSkillExecutionIds: recordConsumedExecutionId(next, executionId),
    activeAction,
    actionController: {
      isActionLocked: true,
      currentAction: {
        actionId,
        actorBattleUnitId: caster.battleUnitId,
        actionType,
        skillId: resolvedSkill.skillId,
        targetBattleUnitIds: [...allLockedTargetIds],
        lifecycle: 'STARTED',
      },
    },
  };

  next = appendExecutionEvent(
    next,
    'SKILL_EXECUTION_REQUESTED',
    {
      timestampMs: startedAtMs,
      actorBattleUnitId: caster.battleUnitId,
      targetBattleUnitId: allLockedTargetIds[0],
      actionId,
      skillId: resolvedSkill.skillId,
      message: `${caster.displayName} requested ${resolvedSkill.skillName}`,
      payload: {
        executionId,
        skillSlot: request.skillSlot,
        damagePattern,
        hitCount: hitPlan.length,
        executionState: 'REQUESTED' as SkillExecutionState,
      },
    },
    emitted
  );

  next = appendExecutionEvent(
    next,
    'SKILL_EXECUTION_VALIDATED',
    {
      timestampMs: startedAtMs,
      actorBattleUnitId: caster.battleUnitId,
      targetBattleUnitId: allLockedTargetIds[0],
      actionId,
      skillId: resolvedSkill.skillId,
      message: `${caster.displayName} validated ${resolvedSkill.skillName} (Lv.${resolvedSkill.skillLevel}, ★${resolvedSkill.starLevel}, ${damagePattern})`,
      payload: {
        executionId,
        skillSlot: request.skillSlot,
        damagePattern,
        targetCount: allLockedTargetIds.length,
        scheduledHitSteps: hitPlan.length,
        timingFallbackUsed: hitPlan.length > 1,
        executionState: 'VALIDATED' as SkillExecutionState,
        categories: classification.requiredCategories,
      },
    },
    emitted
  );

  next = appendExecutionEvent(
    next,
    'TARGET_RESOLVED',
    {
      timestampMs: startedAtMs,
      actorBattleUnitId: caster.battleUnitId,
      targetBattleUnitId: allLockedTargetIds[0],
      actionId,
      skillId: resolvedSkill.skillId,
      message: `${caster.slotId} ${caster.displayName} [${damagePattern.toUpperCase()}] → ${allLockedTargetIds.length} target(s)`,
      payload: {
        executionId,
        selectedTargetIds: allLockedTargetIds,
        primaryTargetIds,
        secondarySplashIds,
        appliedTargetRule,
      },
    },
    emitted
  );

  next = appendExecutionEvent(
    next,
    'ACTION_STARTED',
    {
      timestampMs: startedAtMs,
      actorBattleUnitId: caster.battleUnitId,
      targetBattleUnitId: allLockedTargetIds[0],
      actionId,
      skillId: resolvedSkill.skillId,
      message: `${caster.slotId} ${caster.displayName} ACTION_STARTED (${resolvedSkill.skillName})`,
      payload: {
        executionId,
        actionType,
        damagePattern,
        executionState: 'EXECUTING' as SkillExecutionState,
      },
    },
    emitted
  );

  return {
    ok: true,
    executionId,
    lifecycleState: 'EXECUTING',
    session: next,
    emittedEvents: emitted,
    rejectionCode: null,
    rejectionReason: null,
    resolvedSkill,
    classification,
    actionId,
  };
}

// =============================================================================
// AUTHORIZED HIT-TIME RESOLUTION (SEQUENTIAL, EXACTLY-ONCE PER HIT & TARGET)
// =============================================================================

export function resolveNextScheduledSkillHit(
  session: CombatSession,
  action: ActiveCombatAction,
  emitted: CombatEventRecord[],
  options?: SkillExecutionOptions
): SkillExecutionHitResult {
  const eps = COMBAT_TIMING_CONFIG.timestampEpsilonMs;
  const hitPlan = action.hitPlan ?? [];
  const appliedKeys = new Set(action.appliedHitKeys ?? []);

  // Legacy single-hit fallback (no explicit hitPlan)
  if (hitPlan.length === 0) {
    return resolveSkillExecutionAtHit(session, action, emitted, options);
  }

  const pendingSteps = hitPlan.filter((step) => !appliedKeys.has(step.hitKey));
  if (pendingSteps.length === 0) {
    return {
      ok: true,
      session: {
        ...session,
        activeAction: { ...action, damageApplied: true, executionState: 'RESOLVED' },
      },
      executionState: 'RESOLVED',
      allHitsProcessed: true,
    };
  }

  const nextStep = pendingSteps.find(
    (step) => step.scheduledAtMs <= session.simulationTimeMs + eps
  );
  if (!nextStep) {
    return {
      ok: true,
      session,
      executionState: action.executionState ?? 'EXECUTING',
      allHitsProcessed: false,
    };
  }

  if (
    session.phase !== 'running' ||
    session.battleOutcome !== null ||
    !session.activeAction ||
    session.activeAction.actionId !== action.actionId
  ) {
    return {
      ok: false,
      session,
      executionState: 'CANCELLED',
      allHitsProcessed: true,
      errorCode: 'INVALID_SESSION_OR_ACTION',
      errorReason: 'Active session or action ID mismatch at hit resolution.',
    };
  }

  const executionId = action.executionId ?? action.actionId;
  const skillSlot: SkillSlotKey =
    action.skillSlot ??
    (action.actionType === 'ultimate'
      ? 'ultimateSkill'
      : action.actionType === 'active'
        ? 'activeSkill'
        : 'basicAttack');

  const caster = getCombatUnitById(session, action.actorBattleUnitId);
  if (!caster || !isUnitEligibleForAction(caster)) {
    return {
      ok: false,
      session,
      executionState: 'CANCELLED',
      allHitsProcessed: true,
      errorCode: 'ACTOR_INVALIDATED',
      errorReason: 'Caster became invalid or defeated before hit resolution.',
    };
  }

  const stepEffectType = nextStep.effectType ?? 'DAMAGE';

  // Phase 04.4-C Support / Survival Step Dispatch (HEAL, SHIELD, DEATH_PREVENTION, SELF_REVIVE)
  if (stepEffectType !== 'DAMAGE') {
    const resolvedSkill = resolveUnitSkillForExecution(
      caster,
      skillSlot,
      options?.resolvedSkillOverride
    );
    if (!resolvedSkill) {
      return {
        ok: false,
        session,
        executionState: 'CANCELLED',
        allHitsProcessed: true,
        errorCode: 'SKILL_RESOLUTION_FAILED',
        errorReason: `Could not resolve "${skillSlot}" for ${caster.displayName}.`,
      };
    }

    const projectedSkill = applyResolvedParametersToSkill(resolvedSkill);
    const effectDef = projectedSkill.effects[nextStep.effectIndex];
    const handlerKey: SkillEffectCategory =
      stepEffectType === 'HEAL'
        ? 'HEALING'
        : stepEffectType === 'SHIELD'
          ? 'SHIELD'
          : stepEffectType === 'APPLY_BUFF' || stepEffectType === 'MODIFY_STAT'
            ? 'BUFF'
            : stepEffectType === 'APPLY_DEBUFF'
              ? 'DEBUFF'
              : stepEffectType === 'CLEANSE' || stepEffectType === 'DISPEL'
                ? 'DISPEL'
                : stepEffectType === 'ACTION_ADVANCE' || stepEffectType === 'ACTION_DELAY'
                  ? 'ACTION_MANIPULATION'
                  : 'SURVIVAL_EFFECTS';
    const handler = SKILL_EFFECT_HANDLER_REGISTRY[handlerKey];
    if (!handler.supported || !handler.execute) {
      return {
        ok: false,
        session,
        executionState: 'REJECTED',
        allHitsProcessed: true,
        errorCode: 'MISSING_HANDLER',
        errorReason: `Handler "${handlerKey}" is not available.`,
      };
    }

    const targetMode = nextStep.targetMode ?? 'all_allies';
    const isEnemyStep =
      stepEffectType === 'APPLY_DEBUFF' ||
      stepEffectType === 'DISPEL' ||
      stepEffectType === 'ACTION_DELAY' ||
      targetMode === 'all_enemies';

    let stepTargets: CombatUnit[] = [];
    if (isEnemyStep) {
      const enemyPool = caster.side === 'player' ? session.enemyUnits : session.playerUnits;
      if (targetMode === 'all_enemies' || effectDef?.target === 'ALL_ENEMIES') {
        stepTargets = enemyPool.filter((u) => isUnitEligibleForNormalTarget(u));
      } else {
        const lockedIds: readonly string[] =
          action.lockedTargets?.targetIds && action.lockedTargets.targetIds.length > 0
            ? action.lockedTargets.targetIds
            : action.lockedTargets?.primaryTargetId
              ? [action.lockedTargets.primaryTargetId]
              : [nextStep.targetBattleUnitId];
        stepTargets = lockedIds
          .map((id) => getCombatUnitById(session, id))
          .filter((u): u is CombatUnit => u !== null && isUnitEligibleForNormalTarget(u));
      }
    } else {
      stepTargets = resolveAllyTargetsForStep(session, caster, targetMode, {
        explicitTargetId:
          targetMode === 'single_ally' ? nextStep.targetBattleUnitId : undefined,
        includeCaster: nextStep.includeCaster !== false,
        lowestHpMode: nextStep.lowestHpMode ?? 'HP_RATIO',
      });
    }

    let next = session;
    for (const stepTarget of stepTargets) {
      const prevEvtLen = next.events.length;
      const sourceEffectKey = `${executionId}:e${nextStep.effectIndex}:${stepEffectType}:${stepTarget.battleUnitId}`;
      const handlerRes = handler.execute({
        session: next,
        caster,
        target: stepTarget,
        executionId,
        actionId: action.actionId,
        sourceEffectKey,
        skillSlot,
        resolvedSkill,
        projectedSkill,
        effectIndex: nextStep.effectIndex,
        randomSource: options?.randomSource,
      });
      if (!handlerRes.ok) {
        return {
          ok: false,
          session: next,
          executionState: 'CANCELLED',
          allHitsProcessed: true,
          errorCode: handlerRes.errorCode,
          errorReason: handlerRes.message,
        };
      }
      next = handlerRes.session;
      // Forward newly appended support/status events to the simulation collector
      if (next.events.length > prevEvtLen) {
        const added = next.events.slice(prevEvtLen);
        emitted.push(...added);
      } else if (next.events.length === prevEvtLen && next.eventSequence > session.eventSequence) {
        const latest = next.events[next.events.length - 1];
        if (latest && !emitted.some((e) => e.eventId === latest.eventId)) {
          emitted.push(latest);
        }
      }
      if (stepEffectType === 'HEAL') {
        next = evaluateHpThresholdPassivesForUnit(
          next,
          stepTarget.battleUnitId,
          `${executionId}:e${nextStep.effectIndex}:${stepTarget.battleUnitId}`,
          action.actionId,
          emitted
        );
      }
    }
    const resolvedAllies = stepTargets;

    appliedKeys.add(nextStep.hitKey);
    const updatedKeys = Array.from(appliedKeys);
    const remainingCount = hitPlan.filter((s) => !appliedKeys.has(s.hitKey)).length;
    const allDone = remainingCount === 0;

    const updatedAction: ActiveCombatAction = {
      ...action,
      appliedHitKeys: updatedKeys,
      phase: 'hit',
      damageApplied: allDone,
      executionState: allDone ? 'RESOLVED' : 'EXECUTING',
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

    if (allDone) {
      next = appendExecutionEvent(
        next,
        'SKILL_EXECUTION_RESOLVED',
        {
          timestampMs: next.simulationTimeMs,
          actorBattleUnitId: caster.battleUnitId,
          targetBattleUnitId: resolvedAllies[0]?.battleUnitId ?? caster.battleUnitId,
          actionId: action.actionId,
          skillId: projectedSkill.skillId,
          message: `${projectedSkill.skillName} resolved (${updatedKeys.length} step(s))`,
          payload: {
            executionId,
            skillSlot,
            damagePattern: action.damagePattern ?? 'support',
            totalScheduledSteps: hitPlan.length,
            executionState: 'RESOLVED' as SkillExecutionState,
          },
        },
        emitted
      );
    }

    return {
      ok: true,
      session: next,
      executionState: allDone ? 'RESOLVED' : 'EXECUTING',
      allHitsProcessed: allDone,
    };
  }

  const hitValidation = validateLockedTargetAtHitTime({
    expectedSessionId: action.combatSessionId,
    expectedActionId: session.activeAction.actionId,
    actualActionId: action.actionId,
    combatState: session,
    actorBattleUnitId: action.actorBattleUnitId,
    targetBattleUnitId: nextStep.targetBattleUnitId,
    expectedTargetSide: 'enemy',
  });

  // If this locked target is already defeated, cancel/skip its remaining hits
  // without retargeting — other valid locked targets may continue!
  if (!hitValidation.valid) {
    appliedKeys.add(nextStep.hitKey);
    const updatedKeys = Array.from(appliedKeys);
    const remainingAfterSkip = hitPlan.filter((s) => !appliedKeys.has(s.hitKey));
    const allDone = remainingAfterSkip.length === 0;
    const updatedAction: ActiveCombatAction = {
      ...action,
      appliedHitKeys: updatedKeys,
      phase: 'hit',
      damageApplied: allDone,
      executionState: allDone ? 'RESOLVED' : 'EXECUTING',
    };
    return {
      ok: true,
      session: { ...session, activeAction: updatedAction },
      executionState: updatedAction.executionState ?? 'EXECUTING',
      allHitsProcessed: allDone,
    };
  }

  const target = getCombatUnitById(session, nextStep.targetBattleUnitId)!;
  const prevShieldInstanceCount = getUnitShieldInstances(target).length;
  const resolvedSkill = resolveUnitSkillForExecution(
    caster,
    skillSlot,
    options?.resolvedSkillOverride
  );
  if (!resolvedSkill) {
    return {
      ok: false,
      session,
      executionState: 'CANCELLED',
      allHitsProcessed: true,
      errorCode: 'SKILL_RESOLUTION_FAILED',
      errorReason: `Could not resolve "${skillSlot}" for ${caster.displayName}.`,
    };
  }

  const classification = classifySkillEffects(resolvedSkill.originalSkill);
  if (!classification.supported) {
    return {
      ok: false,
      session,
      executionState: 'REJECTED',
      allHitsProcessed: true,
      errorCode: 'UNSUPPORTED_EFFECTS',
      errorReason: classification.unsupportedReasons.join(' | '),
    };
  }

  const handlerKey =
    action.damagePattern === 'multi_hit'
      ? 'MULTI_HIT_DAMAGE'
      : action.damagePattern === 'aoe' ||
          action.damagePattern === 'multi_target' ||
          action.damagePattern === 'splash'
        ? 'MULTI_TARGET_DAMAGE'
        : 'DIRECT_DAMAGE';
  const handler = SKILL_EFFECT_HANDLER_REGISTRY[handlerKey];
  if (!handler.supported || !handler.execute) {
    return {
      ok: false,
      session,
      executionState: 'REJECTED',
      allHitsProcessed: true,
      errorCode: 'MISSING_HANDLER',
      errorReason: `Handler "${handlerKey}" is not available.`,
    };
  }

  const projectedSkill = applyResolvedParametersToSkill(resolvedSkill);

  let next = appendExecutionEvent(
    session,
    'ACTION_HIT',
    {
      timestampMs: session.simulationTimeMs,
      actorBattleUnitId: caster.battleUnitId,
      targetBattleUnitId: target.battleUnitId,
      actionId: action.actionId,
      skillId: projectedSkill.skillId,
      message: `${caster.slotId} ${caster.displayName} → ${target.slotId} ${target.displayName} (${projectedSkill.skillName} #${nextStep.hitIndex})`,
      payload: {
        executionId,
        skillSlot,
        hitKey: nextStep.hitKey,
        hitIndex: nextStep.hitIndex,
        totalHits: nextStep.totalHits,
        role: nextStep.role,
        damagePattern: action.damagePattern ?? 'single',
      },
    },
    emitted
  );

  // Scoped per-hit executionId guarantees unique damage calculation even for multi-hit/splash
  const hitScopedExecId = `${executionId}:e${nextStep.effectIndex}:h${nextStep.hitIndex}:${target.battleUnitId}`;
  const handlerResult = handler.execute({
    session: next,
    caster,
    target,
    executionId: hitScopedExecId,
    actionId: action.actionId,
    skillSlot,
    resolvedSkill,
    projectedSkill,
    damageEffectIndex: nextStep.effectIndex,
    hitIndex: nextStep.hitIndex,
    randomSource: options?.randomSource,
    forceCritical: options?.forceCritical,
    forceBlock: options?.forceBlock,
  });

  if (!handlerResult.ok || !handlerResult.damageResult) {
    return {
      ok: false,
      session: next,
      executionState: 'CANCELLED',
      allHitsProcessed: true,
      errorCode: handlerResult.ok ? 'MISSING_DAMAGE_RESULT' : handlerResult.errorCode,
      errorReason: handlerResult.ok
        ? 'Damage handler returned no DamageResult.'
        : handlerResult.message,
    };
  }

  const { damageResult } = handlerResult;
  next = handlerResult.session;

  appliedKeys.add(nextStep.hitKey);
  const updatedKeys = Array.from(appliedKeys);
  const remainingCount = hitPlan.filter((s) => !appliedKeys.has(s.hitKey)).length;
  const allDone = remainingCount === 0;

  const updatedAction: ActiveCombatAction = {
    ...action,
    targetBattleUnitId: target.battleUnitId,
    appliedHitKeys: updatedKeys,
    phase: 'hit',
    damageApplied: allDone,
    executionState: allDone ? 'RESOLVED' : 'EXECUTING',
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
    damageResult.damageType === 'true' ? 'TRUE' : null,
    damageResult.isCritical ? 'CRIT' : null,
    damageResult.isBlocked ? 'BLOCK' : null,
    damageResult.shieldAbsorbed > 0 ? `SHD-${damageResult.shieldAbsorbed}` : null,
    nextStep.role === 'splash' ? 'SPLASH' : null,
  ]
    .filter(Boolean)
    .join(' ');

  next = appendExecutionEvent(
    next,
    'DAMAGE_APPLIED',
    {
      timestampMs: next.simulationTimeMs,
      actorBattleUnitId: caster.battleUnitId,
      targetBattleUnitId: target.battleUnitId,
      actionId: action.actionId,
      skillId: projectedSkill.skillId,
      damageResult,
      message: `${caster.displayName} → ${target.displayName}: ${damageResult.calculatedDamage} dmg (HP -${damageResult.actualHpLoss}${flags ? ` · ${flags}` : ''})`,
      payload: {
        executionId,
        skillSlot,
        hitKey: nextStep.hitKey,
        hitIndex: nextStep.hitIndex,
        totalHits: nextStep.totalHits,
        role: nextStep.role,
        damagePattern: action.damagePattern ?? 'single',
        isTrueDamage: damageResult.damageType === 'true',
      },
    },
    emitted
  );

  // Phase 04.4-C: Emit Shield absorption / break events
  if (damageResult.shieldAbsorbed > 0) {
    next = recordShieldAbsorptionEvents(next, {
      attackerBattleUnitId: caster.battleUnitId,
      targetBattleUnitId: target.battleUnitId,
      actionId: action.actionId,
      skillId: projectedSkill.skillId,
      damageResult,
      prevInstanceCount: prevShieldInstanceCount,
      emittedCollector: emitted,
    });
  }

  // Phase 04.4-F: Accumulate eligible actual enemy HP lost for Immortal Set Lifesteal
  next = recordEligibleLifestealDamage(next, {
    executionId,
    hitKey: nextStep.hitKey,
    attackerBattleUnitId: caster.battleUnitId,
    targetBattleUnitId: target.battleUnitId,
    skillId: projectedSkill.skillId,
    damageResult,
  });

  // Phase 04.4-E Post-Effect Passive Checkpoints (non-retroactive, deterministic order)
  const hitEventId = `${executionId}:e${nextStep.effectIndex}:h${nextStep.hitIndex}:${target.battleUnitId}`;
  const isBasicSlot = skillSlot === 'basicAttack';
  if (damageResult.isCritical) {
    next = dispatchPassiveEvent(next, {
      triggerType: 'ON_CRITICAL',
      eventId: `crit:${hitEventId}`,
      rootActionId: action.actionId,
      executionId,
      triggerChainId: `chain:${action.actionId}`,
      depth: 0,
      actorBattleUnitId: caster.battleUnitId,
      targetBattleUnitId: target.battleUnitId,
      skillId: projectedSkill.skillId,
      skillSlot,
      isBasicAttack: isBasicSlot,
      isCritical: true,
      damageResult,
      randomSource: options?.randomSource,
      emittedCollector: emitted,
    }).session;
  }
  if (damageResult.isBlocked) {
    next = dispatchPassiveEvent(next, {
      triggerType: 'ON_BLOCK',
      eventId: `block:${hitEventId}`,
      rootActionId: action.actionId,
      executionId,
      triggerChainId: `chain:${action.actionId}`,
      depth: 0,
      actorBattleUnitId: caster.battleUnitId,
      targetBattleUnitId: target.battleUnitId,
      skillId: projectedSkill.skillId,
      skillSlot,
      isBlocked: true,
      damageResult,
      randomSource: options?.randomSource,
      emittedCollector: emitted,
    }).session;
  }
  if (damageResult.calculatedDamage > 0) {
    next = dispatchPassiveEvent(next, {
      triggerType: 'ON_DAMAGE_DEALT',
      eventId: `dmg_dealt:${hitEventId}`,
      rootActionId: action.actionId,
      executionId,
      triggerChainId: `chain:${action.actionId}`,
      depth: 0,
      actorBattleUnitId: caster.battleUnitId,
      targetBattleUnitId: target.battleUnitId,
      skillId: projectedSkill.skillId,
      skillSlot,
      isBasicAttack: isBasicSlot,
      isCritical: damageResult.isCritical,
      damageResult,
      randomSource: options?.randomSource,
      emittedCollector: emitted,
    }).session;

    next = dispatchPassiveEvent(next, {
      triggerType: 'ON_DAMAGE_RECEIVED',
      eventId: `dmg_recv:${hitEventId}`,
      rootActionId: action.actionId,
      executionId,
      triggerChainId: `chain:${action.actionId}`,
      depth: 0,
      actorBattleUnitId: caster.battleUnitId,
      targetBattleUnitId: target.battleUnitId,
      skillId: projectedSkill.skillId,
      skillSlot,
      isBasicAttack: isBasicSlot,
      damageResult,
      randomSource: options?.randomSource,
      emittedCollector: emitted,
    }).session;
  }

  // Phase 04.4-C/E: Evaluate Minimum HP / Death Prevention / Self-Revive BEFORE UNIT_DEFEATED
  if (damageResult.targetDefeated) {
    const survival = evaluateLethalSurvivalBeforeDefeat(next, {
      targetBattleUnitId: target.battleUnitId,
      attackerBattleUnitId: caster.battleUnitId,
      actionId: action.actionId,
      skillId: projectedSkill.skillId,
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
      next = appendExecutionEvent(
        next,
        'UNIT_DEFEATED',
        {
          timestampMs: next.simulationTimeMs,
          actorBattleUnitId: caster.battleUnitId,
          targetBattleUnitId: target.battleUnitId,
          actionId: action.actionId,
          skillId: projectedSkill.skillId,
          damageResult,
          message: `${target.slotId} ${target.displayName} DEFEATED (overkill ${damageResult.overkillDamage})`,
        },
        emitted
      );
      next = syncTeamAurasAndContinuousPassives(next, {
        emitAuraEvents: true,
        emittedCollector: emitted,
      });
      next = dispatchPassiveEvent(next, {
        triggerType: 'ON_KILL',
        eventId: `kill:${hitEventId}`,
        rootActionId: action.actionId,
        executionId,
        triggerChainId: `chain:${action.actionId}`,
        depth: 0,
        actorBattleUnitId: caster.battleUnitId,
        targetBattleUnitId: target.battleUnitId,
        skillId: projectedSkill.skillId,
        damageResult,
        emittedCollector: emitted,
      }).session;
      next = dispatchPassiveEvent(next, {
        triggerType: 'ON_ALLY_DEFEATED',
        eventId: `ally_def:${hitEventId}`,
        rootActionId: action.actionId,
        executionId,
        triggerChainId: `chain:${action.actionId}`,
        depth: 0,
        actorBattleUnitId: caster.battleUnitId,
        targetBattleUnitId: target.battleUnitId,
        skillId: projectedSkill.skillId,
        damageResult,
        emittedCollector: emitted,
      }).session;
    }
  }

  // Evaluate HP Threshold passives (e.g., Agito Evolution of Light) after damage/survival resolution
  next = evaluateHpThresholdPassivesForUnit(
    next,
    target.battleUnitId,
    hitEventId,
    action.actionId,
    emitted
  );

  if (allDone) {
    // Phase 04.4-F: Resolve Immortal Set Lifesteal ONCE per execution BEFORE terminal settlement
    next = resolvePostActionEquipmentLifesteal(next, {
      executionId,
      actionId: action.actionId,
      emittedCollector: emitted,
    }).session;

    next = appendExecutionEvent(
      next,
      'SKILL_EXECUTION_RESOLVED',
      {
        timestampMs: next.simulationTimeMs,
        actorBattleUnitId: caster.battleUnitId,
        targetBattleUnitId: target.battleUnitId,
        actionId: action.actionId,
        skillId: projectedSkill.skillId,
        damageResult,
        message: `${projectedSkill.skillName} resolved (${updatedKeys.length} step(s))`,
        payload: {
          executionId,
          skillSlot,
          damagePattern: action.damagePattern ?? 'single',
          totalScheduledSteps: hitPlan.length,
          executionState: 'RESOLVED' as SkillExecutionState,
        },
      },
      emitted
    );
  }

  return {
    ok: true,
    session: next,
    executionState: allDone ? 'RESOLVED' : 'EXECUTING',
    allHitsProcessed: allDone,
  };
}

/**
 * Backward-compatible single-hit entry point (used directly by Phase 04.4-A tests).
 */
export function resolveSkillExecutionAtHit(
  session: CombatSession,
  action: ActiveCombatAction,
  emitted: CombatEventRecord[],
  options?: SkillExecutionOptions
): SkillExecutionHitResult {
  if (action.damageApplied) {
    return {
      ok: true,
      session,
      executionState: 'RESOLVED',
      allHitsProcessed: true,
    };
  }
  if (action.hitPlan && action.hitPlan.length > 0) {
    return resolveNextScheduledSkillHit(session, action, emitted, options);
  }
  return resolveNextScheduledSkillHit(
    session,
    {
      ...action,
      hitPlan: [
        {
          hitKey: `${action.executionId ?? action.actionId}:e0:h1:${action.targetBattleUnitId}`,
          effectIndex: 0,
          hitIndex: 1,
          totalHits: 1,
          targetBattleUnitId: action.targetBattleUnitId,
          role: 'primary',
          scheduledAtMs: action.hitAtMs,
        },
      ],
      appliedHitKeys: [],
    },
    emitted,
    options
  );
}
