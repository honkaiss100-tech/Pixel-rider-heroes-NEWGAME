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
  hasUnitDefeatedEventSinceRevive,
  isUnitEligibleForAction,
  isUnitEligibleForNormalTarget,
  normalizeCooldownSecondsToMs,
  purgePendingStateForDefeatedUnit,
  validateReservationsForUnits,
} from '../../combatState';
import type {
  ActiveCombatAction,
  ActiveSkillHitStep,
  BattleControlMode,
  CombatEventRecord,
  CombatEventType,
  CombatSession,
  CombatUnit,
  SkillCooldownEntry,
  SkillCooldownStateMap,
  SkillDamagePattern,
  SkillExecutionState,
  SkillStepTargetMode,
} from '../../combatState';
import {
  DEFAULT_MAX_SKILL_RESERVATIONS,
  isSkillReservableType,
  normalizeReservationOrders,
} from '../../skillDatabase';
import type { SkillReservationEntry } from '../../skillDatabase';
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
import { restoreSacredProtectionAtTurnStart } from '../../cards/cardCombatPassives';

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
  | 'ON_COOLDOWN'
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
  /** Phase 04.5-A remaining cooldown (ms) derived strictly from CombatSession clock. */
  readonly remainingCooldownMs?: number;
  /** Phase 04.5-A simulation timestamp (ms) when this skill becomes ready again. */
  readonly readyAtSimulationMs?: number | null;
  readonly requiredCategories: readonly SkillEffectCategory[];
  readonly unsupportedCategories: readonly SkillEffectCategory[];
  readonly rejectionCode: SkillExecutionRejectionCode | null;
  readonly rejectionReasons: readonly string[];
  readonly resolvedSkill: ResolvedSkillData | null;
  readonly classification: SkillEffectClassification | null;
}

// =============================================================================
// PHASE 04.5-A: READ-ONLY COOLDOWN SNAPSHOT & SELECTOR TYPES
// =============================================================================

export interface SkillCooldownSnapshot {
  readonly battleUnitId: string;
  readonly skillId: string | null;
  readonly skillSlot: SkillSlotKey;
  readonly baseCooldownMs: number;
  readonly initialCooldownMs: number;
  readonly readyAtSimulationMs: number | null;
  readonly startedAtSimulationMs: number | null;
  readonly totalDurationMs: number;
  readonly remainingCooldownMs: number;
  readonly displayCooldownSeconds: number;
  /** Normalized progress from 0 (just entered cooldown) to 1 (fully ready). */
  readonly cooldownProgress: number;
  /** Remaining ratio from 1 (just entered cooldown) to 0 (fully ready). */
  readonly cooldownRemainingRatio: number;
  readonly isOnCooldown: boolean;
  readonly isCooldownReady: boolean;
  /** Full readiness check combining cooldown state with caster/session eligibility. */
  readonly isReady: boolean;
  readonly rejectionCode: SkillExecutionRejectionCode | null;
  readonly rejectionReason: string | null;
}

export interface PassiveInternalCooldownSnapshot {
  readonly battleUnitId: string;
  readonly skillId: string;
  readonly cooldownUntilMs: number | null;
  readonly remainingCooldownMs: number;
  readonly isReady: boolean;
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
// PHASE 04.5-A: AUTHORITATIVE COOLDOWN HELPERS & READ-ONLY SELECTORS
// =============================================================================

/**
 * Pure read-only lookup for a unit's authoritative cooldown entry keyed by
 * `battleUnitId` and `skillId`. Never mutates session state.
 */
export function selectSkillCooldownEntry(
  session: CombatSession,
  battleUnitId: string,
  skillId: string
): SkillCooldownEntry | null {
  if (!session?.skillCooldowns || !battleUnitId || !skillId) {
    return null;
  }
  return session.skillCooldowns[battleUnitId]?.[skillId] ?? null;
}

/**
 * Pure remaining cooldown calculation strictly driven by the authoritative
 * simulation clock:
 *   remainingCooldownMs = max(0, readyAtSimulationMs - simulationTimeMs)
 */
export function selectRemainingCooldownMs(
  session: CombatSession,
  battleUnitId: string,
  skillId: string,
  atSimulationTimeMs?: number
): number {
  const entry = selectSkillCooldownEntry(session, battleUnitId, skillId);
  if (!entry) return 0;
  const nowSimMs =
    typeof atSimulationTimeMs === 'number' && Number.isFinite(atSimulationTimeMs)
      ? atSimulationTimeMs
      : session.simulationTimeMs;
  return Math.max(0, entry.readyAtSimulationMs - nowSimMs);
}

/**
 * Display cooldown in whole seconds (ceiling so 1ms remaining still shows 1s,
 * and 0ms shows 0s).
 */
export function selectDisplayCooldownSeconds(
  session: CombatSession,
  battleUnitId: string,
  skillId: string,
  atSimulationTimeMs?: number
): number {
  const remainingMs = selectRemainingCooldownMs(
    session,
    battleUnitId,
    skillId,
    atSimulationTimeMs
  );
  return remainingMs > 0 ? Math.ceil(remainingMs / 1000) : 0;
}

/**
 * Normalized cooldown progress in [0, 1], where 0 = just activated and 1 = ready.
 */
export function selectCooldownProgress(
  session: CombatSession,
  battleUnitId: string,
  skillId: string,
  atSimulationTimeMs?: number
): number {
  const entry = selectSkillCooldownEntry(session, battleUnitId, skillId);
  if (!entry || entry.totalDurationMs <= 0) return 1;
  const remainingMs = selectRemainingCooldownMs(
    session,
    battleUnitId,
    skillId,
    atSimulationTimeMs
  );
  if (remainingMs <= 0) return 1;
  const elapsedRatio = 1 - remainingMs / entry.totalDurationMs;
  return Math.min(1, Math.max(0, elapsedRatio));
}

function getEffectiveSkillDefForCooldown(
  unit: CombatUnit,
  skillSlot: SkillSlotKey,
  override?: ResolvedSkillData
): { skillId: string | null; skillDef: SkillDefinition | null } {
  if (override) {
    return {
      skillId: override.skillId,
      skillDef: override.originalSkill,
    };
  }
  const slotRef = unit.skills[skillSlot];
  const resolved = resolveUnitSkillForExecution(unit, skillSlot);
  const skillDef =
    resolved?.originalSkill ??
    unit.resolvedSkillData?.[skillSlot]?.originalSkill ??
    slotRef?.definition ??
    null;
  const skillId = resolved?.skillId ?? slotRef?.skillId ?? skillDef?.skillId ?? null;
  return { skillId, skillDef };
}

/**
 * Returns a complete read-only cooldown & readiness snapshot for a unit skill slot.
 * Designed for reuse by Phase 04.5-C battle controls without UI coupling.
 */
export function selectSkillCooldownSnapshot(
  session: CombatSession,
  battleUnitId: string,
  skillSlot: SkillSlotKey,
  options?: Pick<SkillExecutionOptions, 'resolvedSkillOverride'> & {
    readonly atSimulationTimeMs?: number;
  }
): SkillCooldownSnapshot {
  const unit = session ? getCombatUnitById(session, battleUnitId) : null;
  if (!unit) {
    return {
      battleUnitId,
      skillId: null,
      skillSlot,
      baseCooldownMs: 0,
      initialCooldownMs: 0,
      readyAtSimulationMs: null,
      startedAtSimulationMs: null,
      totalDurationMs: 0,
      remainingCooldownMs: 0,
      displayCooldownSeconds: 0,
      cooldownProgress: 1,
      cooldownRemainingRatio: 0,
      isOnCooldown: false,
      isCooldownReady: true,
      isReady: false,
      rejectionCode: 'INVALID_CASTER',
      rejectionReason: `Unit "${battleUnitId}" does not exist in session.`,
    };
  }

  const { skillId, skillDef } = getEffectiveSkillDefForCooldown(
    unit,
    skillSlot,
    options?.resolvedSkillOverride
  );
  const baseCooldownMs =
    skillDef && skillDef.skillType !== 'PASSIVE_SKILL' && skillDef.skillType !== 'BASIC_ATTACK'
      ? normalizeCooldownSecondsToMs(skillDef.cooldownSeconds)
      : 0;
  const initialCooldownMs =
    skillDef && skillDef.skillType !== 'PASSIVE_SKILL' && skillDef.skillType !== 'BASIC_ATTACK'
      ? normalizeCooldownSecondsToMs(skillDef.initialCooldownSeconds)
      : 0;

  const entry = skillId ? selectSkillCooldownEntry(session, battleUnitId, skillId) : null;
  const nowSimMs =
    typeof options?.atSimulationTimeMs === 'number' && Number.isFinite(options.atSimulationTimeMs)
      ? options.atSimulationTimeMs
      : session.simulationTimeMs;
  const remainingCooldownMs = entry
    ? Math.max(0, entry.readyAtSimulationMs - nowSimMs)
    : 0;
  const totalDurationMs = entry?.totalDurationMs ?? baseCooldownMs;
  const displayCooldownSeconds =
    remainingCooldownMs > 0 ? Math.ceil(remainingCooldownMs / 1000) : 0;
  const isOnCooldown = remainingCooldownMs > 0;
  const isCooldownReady = !isOnCooldown;
  const cooldownProgress =
    isCooldownReady || totalDurationMs <= 0
      ? 1
      : Math.min(1, Math.max(0, 1 - remainingCooldownMs / totalDurationMs));
  const cooldownRemainingRatio =
    isCooldownReady || totalDurationMs <= 0
      ? 0
      : Math.min(1, Math.max(0, remainingCooldownMs / totalDurationMs));

  let rejectionCode: SkillExecutionRejectionCode | null = null;
  let rejectionReason: string | null = null;

  if (session.phase === 'disposed' || session.status === 'ERROR' || session.status === 'ABORTED') {
    rejectionCode = 'INVALID_SESSION';
    rejectionReason = 'Combat session is not active.';
  } else if (session.battleOutcome !== null || session.phase === 'finished') {
    rejectionCode = 'BATTLE_ENDED';
    rejectionReason = `Battle has already ended (${session.battleOutcome ?? 'finished'}).`;
  } else if (session.phase !== 'running') {
    rejectionCode = 'INVALID_SESSION';
    rejectionReason = `Combat session is in phase "${session.phase}".`;
  } else if (session.isPaused) {
    rejectionCode = 'BATTLE_PAUSED';
    rejectionReason = 'Battle is paused.';
  } else if (skillSlot === 'passiveSkill' && !options?.resolvedSkillOverride) {
    rejectionCode = 'PASSIVE_DEFERRED';
    rejectionReason = 'Passive skills trigger automatically and cannot be cast manually.';
  } else if (!skillId || !skillDef) {
    rejectionCode = 'SKILL_NOT_OWNED_OR_MISSING';
    rejectionReason = `${unit.displayName} does not have a valid skill in slot "${skillSlot}".`;
  } else if (!isUnitEligibleForAction(unit)) {
    rejectionCode = 'CASTER_INELIGIBLE';
    rejectionReason = `${unit.displayName} is defeated or ineligible to act.`;
  } else if (isUnitIncapacitatedByCC(unit)) {
    const ccName = getIncapacitatingCCName(unit) ?? 'CROWD_CONTROL';
    rejectionCode = 'CASTER_RESTRICTED';
    rejectionReason = `${unit.displayName} is incapacitated by ${ccName}.`;
  } else if (
    (skillSlot === 'activeSkill' || skillSlot === 'ultimateSkill') &&
    isUnitSilenced(unit)
  ) {
    rejectionCode = 'CASTER_SILENCED';
    rejectionReason = `${unit.displayName} is Silenced.`;
  } else if (isOnCooldown) {
    rejectionCode = 'ON_COOLDOWN';
    rejectionReason = `${skillDef.skillName} is on cooldown (${displayCooldownSeconds}s remaining).`;
  } else if (session.actionController.isActionLocked || session.activeAction !== null) {
    rejectionCode = 'ACTION_LOCK_BUSY';
    rejectionReason = 'Another action is currently executing.';
  }

  return {
    battleUnitId,
    skillId,
    skillSlot,
    baseCooldownMs,
    initialCooldownMs,
    readyAtSimulationMs: entry?.readyAtSimulationMs ?? null,
    startedAtSimulationMs: entry?.startedAtSimulationMs ?? null,
    totalDurationMs,
    remainingCooldownMs,
    displayCooldownSeconds,
    cooldownProgress,
    cooldownRemainingRatio,
    isOnCooldown,
    isCooldownReady,
    isReady: rejectionCode === null,
    rejectionCode,
    rejectionReason,
  };
}

/**
 * Convenience read-only selector returning whether a skill is currently ready to cast.
 */
export function selectIsSkillReady(
  session: CombatSession,
  battleUnitId: string,
  skillSlot: SkillSlotKey,
  options?: Pick<SkillExecutionOptions, 'resolvedSkillOverride'> & {
    readonly atSimulationTimeMs?: number;
  }
): boolean {
  return selectSkillCooldownSnapshot(session, battleUnitId, skillSlot, options).isReady;
}

/**
 * Convenience read-only selector returning the cooldown rejection reason when a skill
 * is on cooldown (or null when cooldown is ready).
 */
export function selectCooldownRejectionReason(
  session: CombatSession,
  battleUnitId: string,
  skillSlot: SkillSlotKey,
  options?: Pick<SkillExecutionOptions, 'resolvedSkillOverride'> & {
    readonly atSimulationTimeMs?: number;
  }
): string | null {
  const snap = selectSkillCooldownSnapshot(session, battleUnitId, skillSlot, options);
  return snap.isOnCooldown ? snap.rejectionReason : null;
}

/**
 * Returns read-only cooldown snapshots for all skill slots belonging to a unit.
 */
export function selectUnitSkillCooldowns(
  session: CombatSession,
  battleUnitId: string,
  atSimulationTimeMs?: number
): Readonly<Record<SkillSlotKey, SkillCooldownSnapshot>> {
  const opts =
    typeof atSimulationTimeMs === 'number' ? { atSimulationTimeMs } : undefined;
  return {
    basicAttack: selectSkillCooldownSnapshot(session, battleUnitId, 'basicAttack', opts),
    activeSkill: selectSkillCooldownSnapshot(session, battleUnitId, 'activeSkill', opts),
    ultimateSkill: selectSkillCooldownSnapshot(session, battleUnitId, 'ultimateSkill', opts),
    passiveSkill: selectSkillCooldownSnapshot(session, battleUnitId, 'passiveSkill', opts),
  };
}

/**
 * Returns all authoritative active cooldown entries currently stored on the session.
 */
export function selectAllActiveSkillCooldowns(
  session: CombatSession,
  atSimulationTimeMs?: number
): readonly SkillCooldownEntry[] {
  const map = session?.skillCooldowns;
  if (!map) return [];
  const nowSimMs =
    typeof atSimulationTimeMs === 'number' && Number.isFinite(atSimulationTimeMs)
      ? atSimulationTimeMs
      : session.simulationTimeMs;
  const entries: SkillCooldownEntry[] = [];
  for (const unitEntries of Object.values(map)) {
    for (const entry of Object.values(unitEntries)) {
      if (entry.readyAtSimulationMs > nowSimMs) {
        entries.push(entry);
      }
    }
  }
  return entries;
}

/**
 * Returns fractional remaining cooldown seconds keyed by `${battleUnitId}:${skillSlot}`
 * strictly derived from `session.skillCooldowns` (0-duration/expired entries omitted).
 */
export function selectAllSkillCooldownDisplaySeconds(
  session: CombatSession,
  atSimulationTimeMs?: number
): Readonly<Record<string, number>> {
  const result: Record<string, number> = {};
  const map = session?.skillCooldowns;
  if (!map) return result;
  const nowSimMs =
    typeof atSimulationTimeMs === 'number' && Number.isFinite(atSimulationTimeMs)
      ? atSimulationTimeMs
      : session.simulationTimeMs;
  for (const unitEntries of Object.values(map)) {
    for (const entry of Object.values(unitEntries)) {
      const remMs = entry.readyAtSimulationMs - nowSimMs;
      if (remMs > 0) {
        result[`${entry.battleUnitId}:${entry.skillSlot}`] = remMs / 1000;
      }
    }
  }
  return result;
}

/**
 * Read-only view over existing passive `internalCooldownSeconds` state stored in
 * `session.passiveStates`. Never merges passive internal cooldowns with active skill cooldowns.
 */
export function selectPassiveInternalCooldownSnapshot(
  session: CombatSession,
  battleUnitId: string,
  skillId: string,
  atSimulationTimeMs?: number
): PassiveInternalCooldownSnapshot {
  const sub = (session.passiveSubscriptions ?? []).find(
    (s) => s.ownerBattleUnitId === battleUnitId && s.skillId === skillId
  );
  const cooldownUntilMs = sub
    ? session.passiveStates?.[sub.subscriptionId]?.cooldownUntilMs ?? null
    : null;
  const nowSimMs =
    typeof atSimulationTimeMs === 'number' && Number.isFinite(atSimulationTimeMs)
      ? atSimulationTimeMs
      : session.simulationTimeMs;
  const remainingCooldownMs =
    cooldownUntilMs !== null ? Math.max(0, cooldownUntilMs - nowSimMs) : 0;
  return {
    battleUnitId,
    skillId,
    cooldownUntilMs,
    remainingCooldownMs,
    isReady: remainingCooldownMs === 0,
  };
}

/**
 * Pure helper returning a new SkillCooldownStateMap with a single cooldown entry written.
 */
function commitSkillCooldownEntry(
  currentMap: SkillCooldownStateMap | undefined,
  entry: SkillCooldownEntry
): SkillCooldownStateMap {
  const prevUnitMap = currentMap?.[entry.battleUnitId] ?? {};
  return {
    ...(currentMap ?? {}),
    [entry.battleUnitId]: {
      ...prevUnitMap,
      [entry.skillId]: entry,
    },
  };
}

// =============================================================================
// PHASE 04.5-B: AUTHORITATIVE SKILL RESERVATION & STRICT FIFO ACTION QUEUE
// =============================================================================

export type ReservationCommandStatus =
  | 'ADDED'
  | 'REMOVED'
  | 'DUPLICATE'
  | 'LIMIT_REACHED'
  | 'NOT_FOUND'
  | 'INVALID';

export type ReservationExecutionStatus = 'READY' | 'WAITING' | 'INVALID';

export type ReservationWaitingReason =
  | 'WAITING_FOR_FIFO_ORDER'
  | 'WAITING_FOR_ACTION_LOCK'
  | 'WAITING_FOR_COUNTERATTACK'
  | 'WAITING_FOR_TURN'
  | 'ON_COOLDOWN'
  | 'CASTER_RESTRICTED'
  | 'CASTER_SILENCED'
  | 'BATTLE_PAUSED'
  | 'NO_VALID_TARGET'
  | null;

export interface SkillReservationCandidate {
  readonly teamSlotId: string;
  readonly riderId: string;
  readonly skillId: string;
}

export interface ReservationCommandResult {
  readonly ok: boolean;
  readonly status: ReservationCommandStatus;
  readonly session: CombatSession;
  readonly entry?: SkillReservationEntry;
  readonly removed?: SkillReservationEntry;
  readonly reason?: string;
}

export interface ImportPreBattleReservationsResult {
  readonly session: CombatSession;
  readonly sanitized: readonly SkillReservationEntry[];
  readonly rejectedReasons: readonly string[];
}

export interface RemovedReservationRecord {
  readonly entry: SkillReservationEntry;
  readonly reason: string;
}

export interface ReservationCleanupResult {
  readonly session: CombatSession;
  readonly removed: readonly RemovedReservationRecord[];
}

export interface SkillReservationStatusSnapshot {
  readonly entry: SkillReservationEntry;
  readonly reservationOrder: number;
  readonly battleUnitId: string | null;
  readonly skillSlot: SkillSlotKey | null;
  readonly skillName: string | null;
  readonly isFirstInQueue: boolean;
  readonly isReady: boolean;
  readonly executionStatus: ReservationExecutionStatus;
  readonly waitingReason: ReservationWaitingReason;
  readonly waitingMessage: string | null;
  readonly remainingCooldownMs: number;
  readonly displayCooldownSeconds: number;
}

export interface SkillReservationQueueSnapshot {
  readonly reservations: readonly SkillReservationEntry[];
  readonly items: readonly SkillReservationStatusSnapshot[];
  readonly maxReservations: number;
  readonly usedCapacity: number;
  readonly remainingCapacity: number;
  readonly isFull: boolean;
  readonly nextPending: SkillReservationStatusSnapshot | null;
}

export interface EvaluateReservedSkillResult {
  readonly session: CombatSession;
  readonly executed: boolean;
  readonly consumedEntry: SkillReservationEntry | null;
  readonly removedInvalid: readonly RemovedReservationRecord[];
  readonly emittedEvents: readonly CombatEventRecord[];
  readonly waitingReason: ReservationWaitingReason;
  readonly rejectionCode: SkillExecutionRejectionCode | null;
}

const PERMANENT_RESERVATION_REJECTION_CODES = new Set<SkillExecutionRejectionCode>([
  'INVALID_CASTER',
  'CASTER_INELIGIBLE',
  'INVALID_SKILL_SLOT',
  'PASSIVE_DEFERRED',
  'SKILL_NOT_OWNED_OR_MISSING',
  'UNSUPPORTED_EFFECTS',
]);

function getMaxReservationsForSession(session: CombatSession): number {
  const raw = session?.maxSkillReservations;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
    return Math.floor(raw);
  }
  return DEFAULT_MAX_SKILL_RESERVATIONS;
}

function resolveActiveOrUltSlotBySkillId(
  unit: CombatUnit,
  skillId: string
): 'activeSkill' | 'ultimateSkill' | null {
  for (const slot of ['ultimateSkill', 'activeSkill'] as const) {
    const ref = unit.skills[slot];
    const resolvedId =
      ref?.skillId ??
      unit.resolvedSkillData?.[slot]?.skillId ??
      ref?.definition?.skillId ??
      null;
    if (ref?.available && resolvedId === skillId) {
      return slot;
    }
  }
  return null;
}

function isSessionMutableForReservationCommands(session: CombatSession): boolean {
  return Boolean(
    session &&
      session.status !== 'ERROR' &&
      session.status !== 'ABORTED' &&
      session.phase !== 'finished' &&
      session.phase !== 'disposed' &&
      session.battleOutcome === null
  );
}

/**
 * Pure read-only selector returning the authoritative pending reservation queue.
 */
export function selectSkillReservations(
  session: CombatSession
): readonly SkillReservationEntry[] {
  return session?.skillReservations ?? [];
}

/**
 * Pure read-only selector returning remaining reservation capacity (0..max).
 */
export function selectRemainingReservationCapacity(
  session: CombatSession
): number {
  const max = getMaxReservationsForSession(session);
  const used = selectSkillReservations(session).length;
  return Math.max(0, max - used);
}

/**
 * Imports and validates pre-battle reservation entries into battle-local session state.
 * Never mutates permanent player configs or save data.
 */
export function importPreBattleReservations(
  session: CombatSession,
  entries: readonly SkillReservationEntry[],
  maxReservations?: number
): ImportPreBattleReservationsResult {
  if (!isSessionMutableForReservationCommands(session)) {
    return {
      session,
      sanitized: selectSkillReservations(session),
      rejectedReasons: ['Combat session is not active for reservation import.'],
    };
  }
  const safeMax =
    typeof maxReservations === 'number' && Number.isFinite(maxReservations) && maxReservations >= 0
      ? Math.floor(maxReservations)
      : getMaxReservationsForSession(session);
  const validation = validateReservationsForUnits(session.playerUnits, entries, safeMax);
  // Also strip defeated casters immediately at import time
  const livingOnly: SkillReservationEntry[] = [];
  const rejectedReasons = [...validation.errors];
  for (const entry of validation.sanitized) {
    const unit = session.playerUnits.find((u) => u.slotId === entry.teamSlotId);
    if (!unit || !isUnitEligibleForAction(unit)) {
      rejectedReasons.push(`Unit in slot "${entry.teamSlotId}" is defeated or ineligible.`);
      continue;
    }
    livingOnly.push(entry);
  }
  const normalized = normalizeReservationOrders(livingOnly);
  return {
    session: {
      ...session,
      skillReservations: normalized,
      maxSkillReservations: safeMax,
    },
    sanitized: normalized,
    rejectedReasons,
  };
}

/**
 * Authoritative command adding a single Active/Ultimate skill reservation to the
 * end of the battle-local FIFO queue. Enforces capacity, duplicate prevention,
 * Rider/Form/skill ownership, and living eligible caster checks.
 */
export function addSkillReservation(
  session: CombatSession,
  candidate: SkillReservationCandidate
): ReservationCommandResult {
  if (!isSessionMutableForReservationCommands(session)) {
    return {
      ok: false,
      status: 'INVALID',
      session,
      reason: 'Cannot modify reservations after battle has ended or been disposed.',
    };
  }

  const current = selectSkillReservations(session);
  const max = getMaxReservationsForSession(session);

  if (
    current.some(
      (entry) =>
        entry.skillId === candidate.skillId ||
        (entry.teamSlotId === candidate.teamSlotId && entry.skillId === candidate.skillId)
    )
  ) {
    return {
      ok: false,
      status: 'DUPLICATE',
      session,
      reason: 'This skill is already reserved.',
    };
  }

  if (current.length >= max) {
    return {
      ok: false,
      status: 'LIMIT_REACHED',
      session,
      reason: `Maximum ${max} skills can be reserved.`,
    };
  }

  const unit = session.playerUnits.find((u) => u.slotId === candidate.teamSlotId);
  if (!unit) {
    return {
      ok: false,
      status: 'INVALID',
      session,
      reason: `No deployed Rider in slot "${candidate.teamSlotId}".`,
    };
  }
  if (unit.riderId !== candidate.riderId) {
    return {
      ok: false,
      status: 'INVALID',
      session,
      reason: `Rider "${candidate.riderId}" does not match slot "${candidate.teamSlotId}".`,
    };
  }
  if (!isUnitEligibleForAction(unit)) {
    return {
      ok: false,
      status: 'INVALID',
      session,
      reason: `${unit.displayName} is defeated and cannot reserve skills.`,
    };
  }

  const slot = resolveActiveOrUltSlotBySkillId(unit, candidate.skillId);
  if (!slot) {
    return {
      ok: false,
      status: 'INVALID',
      session,
      reason: 'Only owned Active and Ultimate skills can be reserved.',
    };
  }
  const skillDef = unit.resolvedSkillData?.[slot]?.originalSkill ?? unit.skills[slot].definition;
  if (!skillDef || !isSkillReservableType(skillDef.skillType)) {
    return {
      ok: false,
      status: 'INVALID',
      session,
      reason: 'Only Active and Ultimate skills can be reserved.',
    };
  }

  const validation = validateReservationsForUnits(
    session.playerUnits,
    [
      ...current,
      {
        teamSlotId: candidate.teamSlotId,
        riderId: candidate.riderId,
        skillId: candidate.skillId,
        reservationOrder: current.length + 1,
      },
    ],
    max
  );
  if (!validation.valid) {
    return {
      ok: false,
      status: 'INVALID',
      session,
      reason: validation.errors[0] ?? 'Invalid reservation.',
    };
  }

  const addedEntry = validation.sanitized[validation.sanitized.length - 1];
  return {
    ok: true,
    status: 'ADDED',
    session: {
      ...session,
      skillReservations: validation.sanitized,
    },
    entry: addedEntry,
  };
}

/**
 * Authoritative command cancelling a pending reservation.
 * Never consumes cooldown or interrupts an active execution.
 */
export function cancelSkillReservation(
  session: CombatSession,
  candidate: {
    readonly teamSlotId: string;
    readonly skillId: string;
    readonly reservationOrder?: number;
  }
): ReservationCommandResult {
  const current = selectSkillReservations(session);
  const idx = current.findIndex(
    (entry) =>
      entry.teamSlotId === candidate.teamSlotId &&
      entry.skillId === candidate.skillId &&
      (candidate.reservationOrder === undefined ||
        entry.reservationOrder === candidate.reservationOrder)
  );
  if (idx < 0) {
    return {
      ok: false,
      status: 'NOT_FOUND',
      session,
      reason: 'Pending reservation not found.',
    };
  }
  const removed = current[idx];
  const nextQueue = normalizeReservationOrders(current.filter((_, i) => i !== idx));
  return {
    ok: true,
    status: 'REMOVED',
    session: {
      ...session,
      skillReservations: nextQueue,
    },
    removed,
  };
}

/**
 * Selecting an already reserved skill cancels its pending reservation;
 * otherwise adds it to the back of the FIFO queue.
 */
export function toggleSessionSkillReservation(
  session: CombatSession,
  candidate: SkillReservationCandidate
): ReservationCommandResult {
  const current = selectSkillReservations(session);
  const exists = current.some(
    (entry) =>
      entry.teamSlotId === candidate.teamSlotId && entry.skillId === candidate.skillId
  );
  if (exists) {
    return cancelSkillReservation(session, candidate);
  }
  return addSkillReservation(session, candidate);
}

/**
 * Authoritative command clearing all pending reservations without touching
 * cooldowns, active execution, or permanent player data.
 */
export function resetSkillReservations(session: CombatSession): CombatSession {
  const current = selectSkillReservations(session);
  if (current.length === 0) return session;
  return {
    ...session,
    skillReservations: [],
  };
}

/**
 * Removes permanently invalid reservations (defeated/missing caster, Rider mismatch,
 * non-owned or unsupported skills, duplicates) and normalizes remaining FIFO order.
 * Preserves temporarily unavailable reservations (cooldown, CC, Silence, waiting turn).
 */
export function cleanupInvalidSkillReservations(
  session: CombatSession,
  options?: Pick<SkillExecutionOptions, 'resolvedSkillOverride'>
): ReservationCleanupResult {
  const current = selectSkillReservations(session);
  if (current.length === 0) {
    return { session, removed: [] };
  }

  const max = getMaxReservationsForSession(session);
  const kept: SkillReservationEntry[] = [];
  const removed: RemovedReservationRecord[] = [];
  const seenSkillIds = new Set<string>();

  for (const entry of [...current].sort((a, b) => a.reservationOrder - b.reservationOrder)) {
    if (!entry || typeof entry.teamSlotId !== 'string' || typeof entry.skillId !== 'string') {
      removed.push({ entry, reason: 'Malformed reservation entry.' });
      continue;
    }
    if (seenSkillIds.has(entry.skillId)) {
      removed.push({ entry, reason: `Duplicate reservation for "${entry.skillId}".` });
      continue;
    }
    if (kept.length >= max) {
      removed.push({ entry, reason: `Exceeded max reservation capacity (${max}).` });
      continue;
    }
    const unit = session.playerUnits.find((u) => u.slotId === entry.teamSlotId);
    if (!unit) {
      removed.push({ entry, reason: `Slot "${entry.teamSlotId}" has no deployed unit.` });
      continue;
    }
    if (unit.riderId !== entry.riderId) {
      removed.push({ entry, reason: `Rider mismatch for slot "${entry.teamSlotId}".` });
      continue;
    }
    if (!isUnitEligibleForAction(unit)) {
      removed.push({ entry, reason: `${unit.displayName} is defeated.` });
      continue;
    }
    const slot = resolveActiveOrUltSlotBySkillId(unit, entry.skillId);
    if (!slot) {
      removed.push({ entry, reason: `Skill "${entry.skillId}" is not an owned Active/Ultimate skill.` });
      continue;
    }
    const skillDef = unit.resolvedSkillData?.[slot]?.originalSkill ?? unit.skills[slot].definition;
    if (!skillDef || !isSkillReservableType(skillDef.skillType)) {
      removed.push({ entry, reason: `Skill "${entry.skillId}" is not reservable.` });
      continue;
    }
    const override =
      options?.resolvedSkillOverride?.skillId === entry.skillId
        ? options.resolvedSkillOverride
        : undefined;
    const eligibility = evaluateSkillExecutionEligibility(
      session,
      unit.battleUnitId,
      slot,
      override ? { resolvedSkillOverride: override } : undefined
    );
    if (
      !eligibility.eligible &&
      eligibility.rejectionCode &&
      PERMANENT_RESERVATION_REJECTION_CODES.has(eligibility.rejectionCode)
    ) {
      removed.push({
        entry,
        reason: eligibility.rejectionReasons[0] ?? eligibility.rejectionCode,
      });
      continue;
    }
    seenSkillIds.add(entry.skillId);
    kept.push(entry);
  }

  if (removed.length === 0) {
    // Ensure ordering is strictly 1..N even if unchanged
    const needsRenumber = current.some((e, i) => e.reservationOrder !== i + 1);
    if (!needsRenumber) {
      return { session, removed: [] };
    }
    return {
      session: {
        ...session,
        skillReservations: normalizeReservationOrders(kept),
      },
      removed: [],
    };
  }

  return {
    session: {
      ...session,
      skillReservations: normalizeReservationOrders(kept),
    },
    removed,
  };
}

function hasAnyLivingTargetForReservedSkill(
  session: CombatSession,
  unit: CombatUnit,
  slot: 'activeSkill' | 'ultimateSkill'
): boolean {
  const skillDef = unit.resolvedSkillData?.[slot]?.originalSkill ?? unit.skills[slot].definition;
  if (!skillDef) return false;
  const targetType = skillDef.targetType;
  if (
    targetType === 'SELF' ||
    targetType === 'SINGLE_ALLY' ||
    targetType === 'ALL_ALLIES' ||
    targetType === 'LOWEST_HP_ALLY' ||
    targetType === 'HIGHEST_ATK_ALLY'
  ) {
    return session.playerUnits.some((u) => isUnitEligibleForNormalTarget(u));
  }
  return session.enemyUnits.some((u) => isUnitEligibleForNormalTarget(u));
}

/**
 * Pure read-only selector exposing reservation order, waiting reason, readiness,
 * execution status, and remaining capacity for UI/control consumption.
 */
export function selectSkillReservationQueueSnapshot(
  session: CombatSession,
  options?: Pick<SkillExecutionOptions, 'resolvedSkillOverride'>
): SkillReservationQueueSnapshot {
  const maxReservations = getMaxReservationsForSession(session);
  const reservations = [...selectSkillReservations(session)].sort(
    (a, b) => a.reservationOrder - b.reservationOrder
  );

  const items: SkillReservationStatusSnapshot[] = reservations.map((entry, idx) => {
    const isFirstInQueue = idx === 0;
    const unit = session.playerUnits.find((u) => u.slotId === entry.teamSlotId) ?? null;

    if (!unit || unit.riderId !== entry.riderId || !isUnitEligibleForAction(unit)) {
      return {
        entry,
        reservationOrder: idx + 1,
        battleUnitId: unit?.battleUnitId ?? null,
        skillSlot: null,
        skillName: null,
        isFirstInQueue,
        isReady: false,
        executionStatus: 'INVALID',
        waitingReason: null,
        waitingMessage: !unit
          ? 'Unit unavailable.'
          : unit.riderId !== entry.riderId
            ? 'Rider mismatch.'
            : `${unit.displayName} is defeated.`,
        remainingCooldownMs: 0,
        displayCooldownSeconds: 0,
      };
    }

    const slot = resolveActiveOrUltSlotBySkillId(unit, entry.skillId);
    const skillDef = slot
      ? unit.resolvedSkillData?.[slot]?.originalSkill ?? unit.skills[slot].definition ?? null
      : null;

    if (!slot || !skillDef || !isSkillReservableType(skillDef.skillType)) {
      return {
        entry,
        reservationOrder: idx + 1,
        battleUnitId: unit.battleUnitId,
        skillSlot: slot,
        skillName: skillDef?.skillName ?? null,
        isFirstInQueue,
        isReady: false,
        executionStatus: 'INVALID',
        waitingReason: null,
        waitingMessage: 'Skill is not an owned Active or Ultimate skill.',
        remainingCooldownMs: 0,
        displayCooldownSeconds: 0,
      };
    }

    const override =
      options?.resolvedSkillOverride?.skillId === entry.skillId
        ? options.resolvedSkillOverride
        : undefined;
    const eligibility = evaluateSkillExecutionEligibility(
      session,
      unit.battleUnitId,
      slot,
      override ? { resolvedSkillOverride: override } : undefined
    );
    const remainingCooldownMs = selectRemainingCooldownMs(session, unit.battleUnitId, entry.skillId);
    const displayCooldownSeconds =
      remainingCooldownMs > 0 ? Math.ceil(remainingCooldownMs / 1000) : 0;

    if (
      !eligibility.eligible &&
      eligibility.rejectionCode &&
      PERMANENT_RESERVATION_REJECTION_CODES.has(eligibility.rejectionCode)
    ) {
      return {
        entry,
        reservationOrder: idx + 1,
        battleUnitId: unit.battleUnitId,
        skillSlot: slot,
        skillName: skillDef.skillName,
        isFirstInQueue,
        isReady: false,
        executionStatus: 'INVALID',
        waitingReason: null,
        waitingMessage: eligibility.rejectionReasons[0] ?? eligibility.rejectionCode,
        remainingCooldownMs,
        displayCooldownSeconds,
      };
    }

    let waitingReason: ReservationWaitingReason = null;
    let waitingMessage: string | null = null;

    if (!isFirstInQueue) {
      waitingReason = 'WAITING_FOR_FIFO_ORDER';
      waitingMessage = `Queued #${idx + 1} (waiting for FIFO order).`;
    } else if (session.isPaused) {
      waitingReason = 'BATTLE_PAUSED';
      waitingMessage = 'Battle is paused.';
    } else if (session.actionController.isActionLocked || session.activeAction !== null) {
      waitingReason = 'WAITING_FOR_ACTION_LOCK';
      waitingMessage = 'Waiting for active action to complete.';
    } else if ((session.pendingCounterattacks?.length ?? 0) > 0) {
      waitingReason = 'WAITING_FOR_COUNTERATTACK';
      waitingMessage = 'Waiting for mandatory counterattack.';
    } else if (isUnitIncapacitatedByCC(unit)) {
      waitingReason = 'CASTER_RESTRICTED';
      waitingMessage = `${unit.displayName} is restricted by ${getIncapacitatingCCName(unit) ?? 'CC'}.`;
    } else if (isUnitSilenced(unit)) {
      waitingReason = 'CASTER_SILENCED';
      waitingMessage = `${unit.displayName} is Silenced.`;
    } else if (remainingCooldownMs > 0) {
      waitingReason = 'ON_COOLDOWN';
      waitingMessage = `On cooldown (${displayCooldownSeconds}s).`;
    } else if (unit.actionTiming.actionState !== 'ready') {
      waitingReason = 'WAITING_FOR_TURN';
      waitingMessage = `Waiting for ${unit.displayName}'s turn.`;
    } else if (!hasAnyLivingTargetForReservedSkill(session, unit, slot)) {
      waitingReason = 'NO_VALID_TARGET';
      waitingMessage = 'Waiting for valid target.';
    }

    const isReady = waitingReason === null && eligibility.eligible;
    return {
      entry,
      reservationOrder: idx + 1,
      battleUnitId: unit.battleUnitId,
      skillSlot: slot,
      skillName: skillDef.skillName,
      isFirstInQueue,
      isReady,
      executionStatus: isReady ? 'READY' : 'WAITING',
      waitingReason,
      waitingMessage,
      remainingCooldownMs,
      displayCooldownSeconds,
    };
  });

  const usedCapacity = reservations.length;
  return {
    reservations,
    items,
    maxReservations,
    usedCapacity,
    remainingCapacity: Math.max(0, maxReservations - usedCapacity),
    isFull: usedCapacity >= maxReservations,
    nextPending: items[0] ?? null,
  };
}

// =============================================================================
// PHASE 04.5-C: AUTHORITATIVE LIVE BATTLE HUD & SKILL BUTTON SELECTORS
// =============================================================================

export type LiveSkillHudState =
  | 'READY'
  | 'COOLDOWN'
  | 'RESERVED'
  | 'WAITING'
  | 'EXECUTING'
  | 'DISABLED';

export type BattleStateHudLabel =
  | 'INITIALIZING'
  | 'OPENING'
  | 'LIVE'
  | 'PAUSED'
  | 'VICTORY'
  | 'DEFEAT'
  | 'DRAW'
  | 'ERROR';

export interface LiveSkillSlotHudSnapshot {
  readonly battleUnitId: string;
  readonly teamSlotId: string;
  readonly riderId: string;
  readonly displayName: string;
  readonly skillSlot: 'activeSkill' | 'ultimateSkill';
  readonly skillId: string | null;
  readonly skillName: string | null;
  readonly skillDef: SkillDefinition | null;
  readonly iconAsset: string | null;
  /** Independent runtime state flags (cooldown, reservation & execution never overwrite each other). */
  readonly isOnCooldown: boolean;
  readonly remainingCooldownMs: number;
  readonly displayCooldownSeconds: number;
  readonly cooldownProgress: number;
  readonly totalDurationMs: number;
  readonly isReserved: boolean;
  readonly reservationOrder: number | null;
  readonly isExecuting: boolean;
  readonly isReady: boolean;
  readonly isWaiting: boolean;
  readonly waitingReason: ReservationWaitingReason;
  readonly waitingMessage: string | null;
  /** True when player may tap this button to add or cancel a pending reservation (allowed during cooldown!). */
  readonly canToggleReserve: boolean;
  readonly primaryState: LiveSkillHudState;
}

export interface BattleHudSnapshot {
  readonly sessionId: string;
  readonly battleStateLabel: BattleStateHudLabel;
  readonly isInteractionEnabled: boolean;
  readonly isPaused: boolean;
  readonly battleSpeed: 1 | 2;
  /** Phase 04.7-D authoritative control mode from CombatSession. */
  readonly battleControlMode: BattleControlMode;
  readonly isAutoBattleEnabled: boolean;
  readonly livingAlliesCount: number;
  readonly totalAlliesCount: number;
  readonly livingEnemiesCount: number;
  readonly totalEnemiesCount: number;
  readonly activeCasterBattleUnitId: string | null;
  readonly activeCasterName: string | null;
  readonly activeSkillId: string | null;
  readonly activeSkillName: string | null;
  readonly queue: SkillReservationQueueSnapshot;
  readonly skillStatesByUnitSlot: Readonly<Record<string, LiveSkillSlotHudSnapshot>>;
  /** Compact change fingerprint so BattleScreen only re-renders when visible HUD values change. */
  readonly hudSignature: string;
}

function resolveBattleStateHudLabel(session: CombatSession): BattleStateHudLabel {
  if (session.status === 'ERROR' || session.status === 'ABORTED') return 'ERROR';
  if (session.battleOutcome === 'victory') return 'VICTORY';
  if (session.battleOutcome === 'defeat') return 'DEFEAT';
  if (session.battleOutcome === 'draw') return 'DRAW';
  if (session.phase === 'finished') return 'DEFEAT';
  if (session.phase === 'initializing') return 'INITIALIZING';
  if (session.phase === 'opening') return 'OPENING';
  if (session.isPaused) return 'PAUSED';
  return 'LIVE';
}

/**
 * Pure read-only selector returning the complete live button state for a single
 * player Active or Ultimate skill slot, strictly derived from CombatSession.
 */
export function selectUnitLiveSkillHudSnapshot(
  session: CombatSession,
  battleUnitId: string,
  skillSlot: 'activeSkill' | 'ultimateSkill',
  queueSnapshot?: SkillReservationQueueSnapshot
): LiveSkillSlotHudSnapshot {
  const unit = getCombatUnitById(session, battleUnitId);
  const resolvedQueue = queueSnapshot ?? selectSkillReservationQueueSnapshot(session);
  const isBattleRunning =
    session.phase === 'running' &&
    session.battleOutcome === null &&
    session.status !== 'ERROR' &&
    session.status !== 'ABORTED';

  if (!unit) {
    return {
      battleUnitId,
      teamSlotId: '',
      riderId: '',
      displayName: '',
      skillSlot,
      skillId: null,
      skillName: null,
      skillDef: null,
      iconAsset: null,
      isOnCooldown: false,
      remainingCooldownMs: 0,
      displayCooldownSeconds: 0,
      cooldownProgress: 1,
      totalDurationMs: 0,
      isReserved: false,
      reservationOrder: null,
      isExecuting: false,
      isReady: false,
      isWaiting: false,
      waitingReason: null,
      waitingMessage: 'Unit unavailable.',
      canToggleReserve: false,
      primaryState: 'DISABLED',
    };
  }

  const slotRef = unit.skills[skillSlot];
  const skillDef =
    unit.resolvedSkillData?.[skillSlot]?.originalSkill ?? slotRef?.definition ?? null;
  const skillId = skillDef?.skillId ?? slotRef?.skillId ?? null;
  const isEligibleSkill =
    skillDef !== null &&
    skillId !== null &&
    isSkillReservableType(skillDef.skillType);
  const isAlive = isUnitEligibleForAction(unit);

  const cdSnap = selectSkillCooldownSnapshot(session, unit.battleUnitId, skillSlot);
  const queueItem =
    skillId !== null
      ? resolvedQueue.items.find(
          (item) =>
            item.entry.teamSlotId === unit.slotId && item.entry.skillId === skillId
        ) ?? null
      : null;

  const isExecuting = Boolean(
    session.activeAction &&
      session.activeAction.actorBattleUnitId === unit.battleUnitId &&
      skillId !== null &&
      session.activeAction.skillId === skillId
  );

  const isOnCooldown = cdSnap.isOnCooldown;
  const isReserved = queueItem !== null && !isExecuting;
  const reservationOrder = isReserved ? queueItem.reservationOrder : null;

  const isRestrictedCC = isAlive && isUnitIncapacitatedByCC(unit);
  const isSilenced = isAlive && isUnitSilenced(unit);
  const isActionLockedByOther =
    !isExecuting &&
    (session.actionController.isActionLocked || session.activeAction !== null);

  let waitingReason: ReservationWaitingReason = queueItem?.waitingReason ?? null;
  let waitingMessage: string | null = queueItem?.waitingMessage ?? null;

  if (!isReserved && isBattleRunning && isAlive && isEligibleSkill && !isExecuting) {
    if (session.isPaused) {
      waitingReason = 'BATTLE_PAUSED';
      waitingMessage = 'Battle is paused.';
    } else if (isRestrictedCC) {
      waitingReason = 'CASTER_RESTRICTED';
      waitingMessage = `${unit.displayName} is restricted by ${getIncapacitatingCCName(unit) ?? 'CC'}.`;
    } else if (isSilenced) {
      waitingReason = 'CASTER_SILENCED';
      waitingMessage = `${unit.displayName} is Silenced.`;
    } else if (isOnCooldown) {
      waitingReason = 'ON_COOLDOWN';
      waitingMessage = `On cooldown (${cdSnap.displayCooldownSeconds}s).`;
    } else if (isActionLockedByOther) {
      waitingReason = 'WAITING_FOR_ACTION_LOCK';
      waitingMessage = 'Waiting for active action to complete.';
    } else if (unit.actionTiming.actionState !== 'ready') {
      waitingReason = 'WAITING_FOR_TURN';
      waitingMessage = `Waiting for ${unit.displayName}'s turn.`;
    } else if (!hasAnyLivingTargetForReservedSkill(session, unit, skillSlot)) {
      waitingReason = 'NO_VALID_TARGET';
      waitingMessage = 'Waiting for valid target.';
    }
  }

  const isReady = Boolean(
    isBattleRunning &&
      isAlive &&
      isEligibleSkill &&
      !isExecuting &&
      !isOnCooldown &&
      !session.isPaused &&
      !isRestrictedCC &&
      !isSilenced &&
      !isActionLockedByOther &&
      cdSnap.isCooldownReady &&
      unit.actionTiming.actionState === 'ready' &&
      hasAnyLivingTargetForReservedSkill(session, unit, skillSlot)
  );

  // Check if permanently unsupported (cannot be queued)
  const permanentlyInvalid =
    queueItem?.executionStatus === 'INVALID' ||
    (isEligibleSkill &&
      skillDef &&
      !classifySkillEffects(skillDef).supported);

  // Eligible skills MAY be reserved while on cooldown (Phase 04.5-C requirement).
  // Executing skills, defeated units, finished/opening states, and permanently invalid skills are disabled.
  const canToggleReserve = Boolean(
    isBattleRunning &&
      isAlive &&
      isEligibleSkill &&
      !isExecuting &&
      !permanentlyInvalid &&
      (isReserved || !resolvedQueue.isFull)
  );

  const isWaiting = Boolean(
    isBattleRunning &&
      isAlive &&
      isEligibleSkill &&
      !isExecuting &&
      !isOnCooldown &&
      !isReady &&
      waitingReason !== null
  );

  let primaryState: LiveSkillHudState;
  if (isExecuting) {
    primaryState = 'EXECUTING';
  } else if (!isBattleRunning || !isAlive || !isEligibleSkill || permanentlyInvalid) {
    primaryState = 'DISABLED';
  } else if (isOnCooldown) {
    primaryState = 'COOLDOWN';
  } else if (isReserved) {
    primaryState = 'RESERVED';
  } else if (isWaiting) {
    primaryState = 'WAITING';
  } else if (!canToggleReserve && resolvedQueue.isFull) {
    primaryState = 'DISABLED';
  } else {
    primaryState = 'READY';
  }

  return {
    battleUnitId: unit.battleUnitId,
    teamSlotId: unit.slotId,
    riderId: unit.riderId,
    displayName: unit.displayName,
    skillSlot,
    skillId,
    skillName: skillDef?.skillName ?? null,
    skillDef,
    iconAsset: skillDef?.iconAsset ?? null,
    isOnCooldown,
    remainingCooldownMs: cdSnap.remainingCooldownMs,
    displayCooldownSeconds: cdSnap.displayCooldownSeconds,
    cooldownProgress: cdSnap.cooldownProgress,
    totalDurationMs: cdSnap.totalDurationMs,
    isReserved,
    reservationOrder,
    isExecuting,
    isReady,
    isWaiting,
    waitingReason,
    waitingMessage,
    canToggleReserve,
    primaryState,
  };
}

/**
 * Single authoritative read-only HUD snapshot selector for BattleScreen & BattleControls.
 * Combines Phase 04.5-A cooldown runtime and Phase 04.5-B FIFO reservation queue
 * without creating duplicate state or independent timers.
 */
export function selectBattleHudSnapshot(session: CombatSession): BattleHudSnapshot {
  const queue = selectSkillReservationQueueSnapshot(session);
  const battleStateLabel = resolveBattleStateHudLabel(session);
  const isInteractionEnabled =
    session.phase === 'running' &&
    session.battleOutcome === null &&
    session.status !== 'ERROR' &&
    session.status !== 'ABORTED';

  const livingAlliesCount = session.playerUnits.filter((u) => isUnitEligibleForAction(u)).length;
  const livingEnemiesCount = session.enemyUnits.filter((u) => isUnitEligibleForAction(u)).length;

  const activeActor = session.activeAction
    ? getCombatUnitById(session, session.activeAction.actorBattleUnitId)
    : null;

  const battleControlMode: BattleControlMode =
    session.battleControlMode === 'AUTO' ? 'AUTO' : 'MANUAL';
  const isAutoBattleEnabled = battleControlMode === 'AUTO';

  const skillStatesByUnitSlot: Record<string, LiveSkillSlotHudSnapshot> = {};
  const sigParts: string[] = [
    session.sessionId,
    battleStateLabel,
    String(session.battleSpeed),
    battleControlMode,
    `${livingAlliesCount}/${session.playerUnits.length}`,
    `${livingEnemiesCount}/${session.enemyUnits.length}`,
    session.activeAction?.actionId ?? '',
  ];

  for (const unit of session.playerUnits) {
    for (const slot of ['activeSkill', 'ultimateSkill'] as const) {
      const snap = selectUnitLiveSkillHudSnapshot(session, unit.battleUnitId, slot, queue);
      const key = `${unit.battleUnitId}:${slot}`;
      skillStatesByUnitSlot[key] = snap;
      const pctBucket = Math.round(snap.cooldownProgress * 50) * 2;
      sigParts.push(
        `${key}=${snap.primaryState}:${snap.displayCooldownSeconds}:${pctBucket}:${snap.reservationOrder ?? 0}:${snap.canToggleReserve ? 1 : 0}:${snap.waitingReason ?? ''}`
      );
    }
  }

  for (const item of queue.items) {
    sigParts.push(
      `q${item.reservationOrder}=${item.entry.teamSlotId}:${item.entry.skillId}:${item.executionStatus}:${item.waitingReason ?? ''}:${item.displayCooldownSeconds}`
    );
  }

  return {
    sessionId: session.sessionId,
    battleStateLabel,
    isInteractionEnabled,
    isPaused: session.isPaused,
    battleSpeed: session.battleSpeed,
    battleControlMode,
    isAutoBattleEnabled,
    livingAlliesCount,
    totalAlliesCount: session.playerUnits.length,
    livingEnemiesCount,
    totalEnemiesCount: session.enemyUnits.length,
    activeCasterBattleUnitId: session.activeAction?.actorBattleUnitId ?? null,
    activeCasterName: activeActor?.displayName ?? null,
    activeSkillId: session.activeAction?.skillId ?? null,
    activeSkillName: session.activeAction?.skillName ?? null,
    queue,
    skillStatesByUnitSlot,
    hudSignature: sigParts.join('|'),
  };
}


/**
 * Authoritative FIFO reservation evaluator invoked by `stepCombatSimulation`
 * strictly AFTER:
 *   1) Active action completes (global Action Lock is free)
 *   2) Mandatory passive/counterattack queue is empty
 *
 * Inspects ONLY the first valid pending reservation (strict FIFO).
 * Temporarily unavailable reservations wait without stalling basic attacks.
 * Permanently invalid reservations are removed and queue order is normalized.
 */
export function evaluateAndExecuteNextReservedSkill(
  session: CombatSession,
  emittedCollector?: CombatEventRecord[],
  options?: SkillExecutionOptions
): EvaluateReservedSkillResult {
  const cleaned = cleanupInvalidSkillReservations(session, options);
  let current = cleaned.session;

  if (
    current.phase !== 'running' ||
    current.isPaused ||
    current.battleOutcome !== null ||
    current.status === 'ERROR' ||
    current.status === 'ABORTED'
  ) {
    return {
      session: current,
      executed: false,
      consumedEntry: null,
      removedInvalid: cleaned.removed,
      emittedEvents: [],
      waitingReason: current.isPaused ? 'BATTLE_PAUSED' : null,
      rejectionCode: null,
    };
  }

  if (current.actionController.isActionLocked || current.activeAction !== null) {
    return {
      session: current,
      executed: false,
      consumedEntry: null,
      removedInvalid: cleaned.removed,
      emittedEvents: [],
      waitingReason: 'WAITING_FOR_ACTION_LOCK',
      rejectionCode: 'ACTION_LOCK_BUSY',
    };
  }

  if ((current.pendingCounterattacks?.length ?? 0) > 0) {
    return {
      session: current,
      executed: false,
      consumedEntry: null,
      removedInvalid: cleaned.removed,
      emittedEvents: [],
      waitingReason: 'WAITING_FOR_COUNTERATTACK',
      rejectionCode: null,
    };
  }

  const allRemoved = [...cleaned.removed];
  const maxAttempts = getMaxReservationsForSession(current) + 1;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const queue = selectSkillReservations(current);
    if (queue.length === 0) {
      return {
        session: current,
        executed: false,
        consumedEntry: null,
        removedInvalid: allRemoved,
        emittedEvents: [],
        waitingReason: null,
        rejectionCode: null,
      };
    }

    const first = queue[0];
    const unit = current.playerUnits.find((u) => u.slotId === first.teamSlotId);
    const slot = unit ? resolveActiveOrUltSlotBySkillId(unit, first.skillId) : null;

    if (!unit || !isUnitEligibleForAction(unit) || !slot) {
      allRemoved.push({ entry: first, reason: 'Caster or skill is no longer valid.' });
      current = {
        ...current,
        skillReservations: normalizeReservationOrders(queue.slice(1)),
      };
      continue;
    }

    // Strict FIFO temporary wait checks — NEVER skip ahead to queue[1]!
    if (isUnitIncapacitatedByCC(unit)) {
      return {
        session: current,
        executed: false,
        consumedEntry: null,
        removedInvalid: allRemoved,
        emittedEvents: [],
        waitingReason: 'CASTER_RESTRICTED',
        rejectionCode: 'CASTER_RESTRICTED',
      };
    }
    if (isUnitSilenced(unit)) {
      return {
        session: current,
        executed: false,
        consumedEntry: null,
        removedInvalid: allRemoved,
        emittedEvents: [],
        waitingReason: 'CASTER_SILENCED',
        rejectionCode: 'CASTER_SILENCED',
      };
    }
    if (selectRemainingCooldownMs(current, unit.battleUnitId, first.skillId) > 0) {
      return {
        session: current,
        executed: false,
        consumedEntry: null,
        removedInvalid: allRemoved,
        emittedEvents: [],
        waitingReason: 'ON_COOLDOWN',
        rejectionCode: 'ON_COOLDOWN',
      };
    }
    if (unit.actionTiming.actionState !== 'ready') {
      return {
        session: current,
        executed: false,
        consumedEntry: null,
        removedInvalid: allRemoved,
        emittedEvents: [],
        waitingReason: 'WAITING_FOR_TURN',
        rejectionCode: null,
      };
    }

    const scopedOptions =
      options?.resolvedSkillOverride && options.resolvedSkillOverride.skillId !== first.skillId
        ? { ...options, resolvedSkillOverride: undefined }
        : options;

    const reqRes = requestAndValidateSkillExecution(
      current,
      {
        casterBattleUnitId: unit.battleUnitId,
        skillSlot: slot,
      },
      scopedOptions
    );

    if (reqRes.ok) {
      // Consume reservation #1 atomically ONLY when execution is successfully committed.
      const remainingQueue = normalizeReservationOrders(queue.slice(1));
      const committedSession: CombatSession = {
        ...reqRes.session,
        skillReservations: remainingQueue,
      };
      if (emittedCollector) {
        emittedCollector.push(...reqRes.emittedEvents);
      }
      return {
        session: committedSession,
        executed: true,
        consumedEntry: first,
        removedInvalid: allRemoved,
        emittedEvents: reqRes.emittedEvents,
        waitingReason: null,
        rejectionCode: null,
      };
    }

    if (
      reqRes.rejectionCode &&
      PERMANENT_RESERVATION_REJECTION_CODES.has(reqRes.rejectionCode)
    ) {
      allRemoved.push({
        entry: first,
        reason: reqRes.rejectionReason ?? reqRes.rejectionCode,
      });
      current = {
        ...current,
        skillReservations: normalizeReservationOrders(queue.slice(1)),
      };
      continue;
    }

    const waitingReason: ReservationWaitingReason =
      reqRes.rejectionCode === 'ON_COOLDOWN'
        ? 'ON_COOLDOWN'
        : reqRes.rejectionCode === 'CASTER_RESTRICTED'
          ? 'CASTER_RESTRICTED'
          : reqRes.rejectionCode === 'CASTER_SILENCED'
            ? 'CASTER_SILENCED'
            : reqRes.rejectionCode === 'BATTLE_PAUSED'
              ? 'BATTLE_PAUSED'
              : reqRes.rejectionCode === 'ACTION_LOCK_BUSY'
                ? 'WAITING_FOR_ACTION_LOCK'
                : reqRes.rejectionCode === 'TARGET_INELIGIBLE'
                  ? 'NO_VALID_TARGET'
                  : null;

    return {
      session: current,
      executed: false,
      consumedEntry: null,
      removedInvalid: allRemoved,
      emittedEvents: [],
      waitingReason,
      rejectionCode: reqRes.rejectionCode,
    };
  }

  return {
    session: current,
    executed: false,
    consumedEntry: null,
    removedInvalid: allRemoved,
    emittedEvents: [],
    waitingReason: null,
    rejectionCode: null,
  };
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

  const remainingCooldownMs = selectRemainingCooldownMs(
    session,
    casterBattleUnitId,
    resolved.skillId
  );
  const cooldownEntry = selectSkillCooldownEntry(
    session,
    casterBattleUnitId,
    resolved.skillId
  );

  if (
    resolved.skillType !== 'BASIC_ATTACK' &&
    resolved.skillType !== 'PASSIVE_SKILL' &&
    remainingCooldownMs > 0
  ) {
    const displaySec = Math.ceil(remainingCooldownMs / 1000);
    return {
      eligible: false,
      casterBattleUnitId,
      skillSlot,
      skillId: resolved.skillId,
      skillName: resolved.skillName,
      skillType: resolved.skillType,
      damagePattern: classification.damagePattern,
      cooldownSecondsMetadata: cooldownMeta,
      remainingCooldownMs,
      readyAtSimulationMs: cooldownEntry?.readyAtSimulationMs ?? null,
      requiredCategories: classification.requiredCategories,
      unsupportedCategories: [],
      rejectionCode: 'ON_COOLDOWN',
      rejectionReasons: [
        `${resolved.skillName} is on cooldown (${displaySec}s remaining).`,
      ],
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
    remainingCooldownMs,
    readyAtSimulationMs: cooldownEntry?.readyAtSimulationMs ?? null,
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
    if (!targetingConfig.ignoreTaunt) {
      const tauntCheck = resolveTarget({
        combatSessionId: session.sessionId,
        actorBattleUnitId: caster.battleUnitId,
        skillId: resolvedSkill.skillId,
        targetingConfig: { ...targetingConfig, targetCount: 1 },
        combatState: session,
        actionId,
        randomSource: rng,
        tauntReferences: options?.activeTaunts,
        focusTargetReferences: options?.activeFocusTargets,
        targetMarkReferences: options?.activeMarks,
      });
      if (
        tauntCheck.success &&
        tauntCheck.overrideSource === 'TAUNT' &&
        tauntCheck.primaryTargetId &&
        tauntCheck.primaryTargetId !== explicitTarget.battleUnitId
      ) {
        primaryTargetIds = [tauntCheck.primaryTargetId];
        appliedTargetRule = tauntCheck.appliedTargetRule;
        overrideSource = 'TAUNT';
        overrideDetail = tauntCheck.overrideDetail ?? 'Explicit target redirected by active TAUNT';
        fallbackUsed = tauntCheck.fallbackUsed;
      } else {
        primaryTargetIds = [explicitTarget.battleUnitId];
        appliedTargetRule = 'normal';
        overrideDetail = 'Explicit validated target';
      }
    } else {
      primaryTargetIds = [explicitTarget.battleUnitId];
      appliedTargetRule = 'normal';
      overrideDetail = 'Explicit validated target';
    }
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

  const committedCooldownMs =
    resolvedSkill.skillType !== 'BASIC_ATTACK' &&
    resolvedSkill.skillType !== 'PASSIVE_SKILL'
      ? normalizeCooldownSecondsToMs(resolvedSkill.originalSkill.cooldownSeconds)
      : 0;
  const committedReadyAtMs =
    committedCooldownMs > 0 ? startedAtMs + committedCooldownMs : null;
  const nextSkillCooldowns =
    committedCooldownMs > 0 && committedReadyAtMs !== null
      ? commitSkillCooldownEntry(session.skillCooldowns, {
          battleUnitId: caster.battleUnitId,
          skillId: resolvedSkill.skillId,
          skillSlot: request.skillSlot,
          readyAtSimulationMs: committedReadyAtMs,
          totalDurationMs: committedCooldownMs,
          startedAtSimulationMs: startedAtMs,
        })
      : session.skillCooldowns;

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
    skillCooldowns: nextSkillCooldowns,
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
        cooldownDurationMs: committedCooldownMs,
        cooldownStartedAtMs: committedCooldownMs > 0 ? startedAtMs : null,
        readyAtSimulationMs: committedReadyAtMs,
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

  next = restoreSacredProtectionAtTurnStart(next, caster.battleUnitId, emitted);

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
    const stepDivineGraceCandidates: {
      readonly battleUnitId: string;
      readonly preHealHpRatio: number;
    }[] = [];
    for (const stepTarget of stepTargets) {
      const liveBefore = getCombatUnitById(next, stepTarget.battleUnitId) ?? stepTarget;
      const preHealHp = liveBefore.currentHp;
      const preHealMaxHp = liveBefore.maxHp;
      const preHealHpRatio = preHealMaxHp > 0 ? preHealHp / preHealMaxHp : 1;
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
        const liveAfter = getCombatUnitById(next, stepTarget.battleUnitId);
        if (
          !isEnemyStep &&
          liveAfter &&
          liveAfter.side === caster.side &&
          liveAfter.battleUnitId !== caster.battleUnitId &&
          liveAfter.lifeState !== 'defeated' &&
          liveAfter.currentHp > preHealHp &&
          preHealHpRatio < 0.5
        ) {
          stepDivineGraceCandidates.push({
            battleUnitId: liveAfter.battleUnitId,
            preHealHpRatio,
          });
        }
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
    const prevSupportedIds = action.supportedAllyUnitIds ?? [];
    const nextSupportedSet = new Set<string>(prevSupportedIds);
    if (!isEnemyStep) {
      for (const ally of resolvedAllies) {
        if (
          ally.side === caster.side &&
          ally.battleUnitId !== caster.battleUnitId &&
          ally.lifeState !== 'defeated' &&
          ally.currentHp > 0
        ) {
          nextSupportedSet.add(ally.battleUnitId);
        }
      }
    }
    const nextSupportedAllyIds = Array.from(nextSupportedSet);
    const nextDivineGraceCandidates =
      stepDivineGraceCandidates.length > 0
        ? [...(action.divineGraceCandidates ?? []), ...stepDivineGraceCandidates]
        : action.divineGraceCandidates;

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
      supportedAllyUnitIds: nextSupportedAllyIds.length > 0 ? nextSupportedAllyIds : action.supportedAllyUnitIds,
      divineGraceCandidates: nextDivineGraceCandidates,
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

  // If this locked target is already defeated/invalid/disposed, cancel/skip ALL
  // remaining unapplied hits targeting that dead unit immediately without retargeting.
  // Other valid locked targets in AoE/multi-target sequences continue cleanly.
  if (!hitValidation.valid) {
    const shouldSkipAllForTarget =
      hitValidation.reason === 'TARGET_DEFEATED' ||
      hitValidation.reason === 'INVALID_TARGET' ||
      hitValidation.reason === 'TARGET_DISPOSED';
    if (shouldSkipAllForTarget) {
      for (const step of hitPlan) {
        if (!appliedKeys.has(step.hitKey) && step.targetBattleUnitId === nextStep.targetBattleUnitId) {
          appliedKeys.add(step.hitKey);
        }
      }
    } else {
      appliedKeys.add(nextStep.hitKey);
    }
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
      next = purgePendingStateForDefeatedUnit(next, target.battleUnitId);
      if (!hasUnitDefeatedEventSinceRevive(next, target.battleUnitId)) {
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
      }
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
