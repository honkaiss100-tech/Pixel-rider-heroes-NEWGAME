/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.3.1 Combat State & Initialization Foundation
 *
 * Single authoritative, data-driven temporary Combat Session architecture.
 * Prepared for future real-time hybrid combat:
 *  - Individual Action Timers (static in Phase 04.3.1)
 *  - Sequential Action Controller (locked=false, currentAction=null)
 *  - Centralized HP & Life State clamping (0 <= currentHp <= maxHp)
 *  - Formation-aware normal target priority (front -> rearUpper -> rearLower)
 *  - Read-only HSR-inspired Action Order selector
 *  - Isolated Stage 1-1 enemy Villain Rider development fixture
 *
 * STRICT PHASE BOUNDARIES:
 *  - NO combat simulation loop (zero setInterval / requestAnimationFrame)
 *  - NO damage/healing/buff/debuff/passive execution
 *  - NO mutation of permanent Rider Database, Skill Database, Roster, or Team Presets
 *  - NO persistence of temporary combat session state to localStorage
 */

import {
  BURNING_CHURCH_STAGE,
  DEFAULT_FORMATION_SLOTS,
  ENEMY_SLOT_ORDER,
  PLAYER_SLOT_ORDER,
  PROTOTYPE_ENEMY_PLACEHOLDERS,
  PROTOTYPE_PLAYER_TEAM,
} from './battleData';
import type { BattleSlotId, BattleSpeedMode } from './battleData';
import {
  RIDER_BY_ID,
  RIDER_FORMS,
  getRiderAssetOrFallback,
  getRiderById,
  normalizeStarLevelValue,
  resolveEffectiveFormTraits,
  resolveRiderBattleSprite,
  resolveRiderSkills,
} from './riderDatabase';
import type {
  ElementId,
  PlayerRosterSaveData,
  RiderAttribute,
  RiderClassId,
  RiderFormDefinition,
  RiderStats,
} from './riderDatabase';
import {
  DEFAULT_MAX_SKILL_RESERVATIONS,
  getSkillById,
  validateSkillReservations,
} from './skillDatabase';
import type {
  SkillDefinition,
  SkillReservationEntry,
  SkillSlotKey,
  StatusId,
  TeamFormationSlot,
} from './skillDatabase';
import {
  buildResolvedMonsterSkill,
  getMonsterSkillById,
} from './monsterDatabase';
import {
  MAX_TEAM_SIZE,
  MIN_BATTLE_TEAM_SIZE,
  TEAM_POSITIONS,
  isFormUnlockedForPlayer,
  isRiderOwned,
  resolveFormStats,
  resolveMemberForm,
  resolveRiderIdentityId,
} from './teamFormation';
import { resolveProgressionRiderId } from './progression/progressionConfig';
import { calculateCharacterStats } from './progression/statCalculator';
import { resolveEligibleAwakeningAbilitiesForBattle } from './progression/starEnhancement';
import { getAwakeningAbilitiesForRider } from './progression/awakeningDatabase';
import { resolveSkill } from './progression/skillResolver';
import type { ResolvedSkillData } from './progression/skillResolver';
import {
  getRiderEquipmentLoadout,
  resolveEquipmentLoadoutOwner,
} from './progression/equipmentDatabase';
import type { EquipmentSlot } from './progression/equipmentDatabase';
import type { PlayerInventoryState } from './progression/itemDatabase';
import type {
  BattleEntrySnapshot,
  DeployedBattleMember,
  TeamPosition,
} from './teamFormation';

import type { DamageResult } from './combat/damage/damageTypes';
import {
  TARGETING_CONFIG,
  deriveTargetingStreamSeed,
  normalizeSeed,
} from './combat/targeting/targetingConfig';
import type { LockedActionTargets } from './combat/targeting/targetingTypes';

// =============================================================================
// CENTRALIZED COMBAT CONFIGURATION
// =============================================================================

/**
 * Centralized combat timing configuration (milliseconds internally).
 * Formula:
 *   actionIntervalSeconds = actionIntervalConstant / effectiveSPD
 *   actionIntervalMs      = (actionIntervalConstant * 1000) / effectiveSPD
 *
 * Examples:
 *   SPD 50  = 6000ms
 *   SPD 75  = 4000ms
 *   SPD 100 = 3000ms
 *   SPD 125 = 2400ms
 *   SPD 150 = 2000ms
 *   SPD 200 = 1500ms
 *   SPD 250 = 1200ms
 *   SPD 300 = 1000ms
 *
 * Provisional balancing baseline: actionIntervalConstant = 300.
 * Approved temporary Basic Attack timing standard: 600ms (200/100/300).
 */
export const COMBAT_TIMING_CONFIG = {
  actionIntervalCoefficient: 300,
  actionIntervalConstant: 300,
  basicAttackDurationMs: 600,
  windupDurationMs: 200,
  hitPhaseDurationMs: 100,
  recoveryDurationMs: 300,
  openingDurationMs: 1000,
  waveTransitionDurationMs: 1100,
  waveTransitionQuickDurationMs: 600,
  simulationStepMs: 50,
  maxCatchUpStepsPerTick: 6,
  maxSameTimestampTransitions: 16,
  supportedBattleSpeeds: [1, 2] as readonly BattleSpeedMode[],
  battleTimeLimitMs: null as number | null,
  maxCombatLogEntries: 100,
  defeatFadeDurationMs: 250,
  /** Tie-breaking tolerance for deterministic remainingSeconds comparisons. */
  readinessEpsilon: 1e-9,
  /** Millisecond comparison tolerance for floating-point timestamps. */
  timestampEpsilonMs: 1e-4,
} as const;

/**
 * Approved sequential action scheduling rules (active in Phase 04.3.3).
 */
export const FUTURE_ACTION_SCHEDULER_RULES = {
  singlePrimaryActionOnly: true,
  otherTimersContinueDuringAction: true,
  deduplicateReadyBasicAttacks: true,
  tieBreakOrder: ['earliestReadiness', 'higherEffectiveSpd', 'stableBattleUnitId'],
} as const;

/**
 * Stable display ordering for Battlefield positions (UI / deterministic iteration only).
 * Combat target selection is governed by the centralized Weighted Dynamic Target Resolver
 * in `src/combat/targeting/targetResolver.ts` (Phase 04.3.3-A).
 */
export const POSITION_DISPLAY_ORDER: readonly CombatPosition[] = [
  'front',
  'rearUpper',
  'rearLower',
];

export const SLOT_ID_TO_COMBAT_POSITION: Readonly<Record<BattleSlotId, CombatPosition>> = {
  P1: 'front',
  P2: 'rearUpper',
  P3: 'rearLower',
  E1: 'front',
  E2: 'rearUpper',
  E3: 'rearLower',
};

export const PLAYER_POSITION_TO_SLOT_ID: Readonly<Record<CombatPosition, Extract<BattleSlotId, 'P1' | 'P2' | 'P3'>>> = {
  front: 'P1',
  rearUpper: 'P2',
  rearLower: 'P3',
};

export const ENEMY_POSITION_TO_SLOT_ID: Readonly<Record<CombatPosition, Extract<BattleSlotId, 'E1' | 'E2' | 'E3'>>> = {
  front: 'E1',
  rearUpper: 'E2',
  rearLower: 'E3',
};

export function getCombatPositionForSlot(slotId: BattleSlotId): CombatPosition {
  return SLOT_ID_TO_COMBAT_POSITION[slotId];
}

// =============================================================================
// CORE COMBAT STATE TYPES
// =============================================================================

export type CombatSide = 'player' | 'enemy';

export type CombatPosition = 'front' | 'rearUpper' | 'rearLower';

export type CombatLifeState = 'alive' | 'defeated';

export type CombatSessionPhase =
  | 'initializing'
  | 'opening'
  | 'running'
  | 'finished'
  | 'disposed';

export type BattleOutcome = 'victory' | 'defeat' | 'draw';

/** Phase 04.7-A authoritative battle control mode owned by CombatSession. */
export type BattleControlMode = 'MANUAL' | 'AUTO';

export type ActionState = 'waiting' | 'ready' | 'executing' | 'inactive';

export type ActiveActionPhase =
  | 'windup'
  | 'hit'
  | 'recovery'
  | 'completed'
  | 'cancelled';

export type BattleLifecycleStatus =
  | 'INITIALIZING'
  | 'READY'
  | 'RUNNING'
  | 'PAUSED'
  | 'VICTORY'
  | 'DEFEAT'
  | 'DRAW'
  | 'ABORTED'
  | 'ERROR';

/**
 * Reuses existing RiderStats directly (6 primary + 4 advanced stats, NO Energy Recovery):
 *  Primary: hp, attack, defense, speed, criticalRate, criticalDamage
 *  Advanced: effectHitRate, effectResistance, blockRate, healingBonus
 */
export type CombatStats = RiderStats;

/**
 * Authoritative millisecond timestamp-based action timing state (Phase 04.3.3).
 * Remaining wait time is derived from (nextReadyAtMs - session.simulationTimeMs).
 * Kept strictly separate from Life State.
 */
export interface UnitActionTiming {
  readonly actionState: ActionState;
  readonly actionIntervalMs: number;
  readonly nextReadyAtMs: number | null;
  readonly readySinceMs: number | null;
  readonly lastActionStartedAtMs: number | null;
  readonly lastActionCompletedAtMs: number | null;
  readonly completedActionCount: number;
}

export interface ActionTimerState {
  /** Authoritative calculated interval: 300 / effectiveStats.speed */
  readonly intervalSeconds: number;
  /** Authoritative elapsed progress (0 at standard battle start). */
  readonly elapsedSeconds: number;
  /** Derived remaining time: max(0, intervalSeconds - elapsedSeconds). */
  readonly remainingSeconds: number;
  /** Derived readiness flag: remainingSeconds <= readinessEpsilon. */
  readonly isReady: boolean;
}

export interface CombatSkillSlotRef {
  readonly skillId: string | null;
  readonly definition: SkillDefinition | null;
  readonly available: boolean;
  readonly missingReason?: string;
}

export interface CombatSkillReferences {
  readonly basicAttack: CombatSkillSlotRef;
  readonly activeSkill: CombatSkillSlotRef;
  readonly ultimateSkill: CombatSkillSlotRef;
  readonly passiveSkill: CombatSkillSlotRef;
}

/**
 * Prepared for future status effect execution (empty at normal initialization).
 * Compatible with existing Phase 03 StatusId schema and future Action Order modifiers:
 *  SPD Up, SPD Down, Action Advance, Action Delay, Stun, Extra Action, Revive.
 */
export type StatusEffectDurationMode = 'SECONDS' | 'ACTIONS' | 'BATTLE_LONG';

export type StatusEffectCategoryKind = 'BUFF' | 'DEBUFF';

export type StatusEffectKind =
  | 'STAT_MODIFIER'
  | 'DAMAGE_OVER_TIME'
  | 'CONTROL'
  | 'SHIELD'
  | 'UTILITY';

export type StatusStackingRule = 'UNIQUE' | 'STACK' | 'INDEPENDENT' | 'HIGHEST_VALUE';

export type StatusRefreshRule =
  | 'REFRESH_DURATION'
  | 'EXTEND_DURATION'
  | 'KEEP_EXISTING'
  | 'NONE';

export type StatusModifierStatKey =
  | 'ATK'
  | 'DEF'
  | 'SPD'
  | 'CRIT_RATE'
  | 'CRIT_DMG'
  | 'BLOCK_RATE'
  | 'EFFECT_HIT_RATE'
  | 'EFFECT_RESISTANCE'
  | 'HEALING_BONUS'
  | 'HEALING_RECEIVED'
  | 'DAMAGE_DEALT_INCREASE'
  | 'DAMAGE_DEALT_REDUCTION'
  | 'DAMAGE_TAKEN_INCREASE'
  | 'DAMAGE_TAKEN_REDUCTION';

export type StatusModifierUnit = 'PERCENT_POINTS' | 'FLAT' | 'FLAG';

export interface StatusStackSourceEntry {
  readonly stackId: string;
  readonly sourceBattleUnitId: string;
  readonly appliedAtMs: number;
  readonly sourceAtkSnapshot: number;
  readonly sourceAttribute?: RiderAttribute | null;
  readonly damagePerTickFraction: number;
  readonly remainingDurationMs: number | null;
}

export interface CombatStatusEffect {
  readonly instanceId: string;
  readonly statusId: StatusId | string;
  readonly sourceBattleUnitId: string | null;
  readonly remainingDurationSeconds: number | null;
  readonly stacks: number;
  readonly metadata?: Readonly<Record<string, number | string | boolean>>;
  // Phase 04.4-D centralized battle-local status metadata (all optional for backward compatibility)
  readonly targetBattleUnitId?: string;
  readonly sourceSkillId?: string | null;
  readonly sourceEffectKey?: string;
  readonly displayName?: string;
  readonly description?: string;
  readonly category?: StatusEffectCategoryKind;
  readonly effectKind?: StatusEffectKind;
  readonly magnitude?: number;
  readonly modifierStat?: StatusModifierStatKey | null;
  readonly modifierUnit?: StatusModifierUnit;
  readonly durationMode?: StatusEffectDurationMode;
  readonly durationMs?: number | null;
  readonly appliedAtMs?: number;
  readonly expiresAtMs?: number | null;
  readonly remainingActions?: number | null;
  readonly maxStacks?: number;
  readonly stackingRule?: StatusStackingRule;
  readonly refreshRule?: StatusRefreshRule;
  readonly tickIntervalMs?: number | null;
  readonly nextTickAtMs?: number | null;
  readonly lastTickAtMs?: number | null;
  readonly replacesSourceOnRefresh?: boolean;
  readonly preservePerStackSource?: boolean;
  readonly sourceAtkSnapshot?: number;
  readonly sourceAttribute?: RiderAttribute | null;
  readonly stackEntries?: readonly StatusStackSourceEntry[];
  readonly removable?: boolean;
  readonly blocksDebuffs?: boolean;
  readonly blocksCrowdControl?: boolean;
  readonly applicationSequence?: number;
}

// =============================================================================
// PHASE 04.4-C: BATTLE-ONLY SHIELD, HEALING & SURVIVAL TYPES
// =============================================================================

export type ShieldStackingRule =
  | 'HIGHEST_VALUE'
  | 'STACK'
  | 'INDEPENDENT'
  | 'UNIQUE'
  | 'NONE';

export type ShieldRefreshRule =
  | 'REFRESH_DURATION'
  | 'EXTEND_DURATION'
  | 'KEEP_EXISTING'
  | 'NONE';

export interface CombatShieldInstance {
  readonly instanceId: string;
  readonly sourceBattleUnitId: string | null;
  readonly sourceSkillId: string | null;
  readonly sourceEffectKey: string;
  readonly initialAmount: number;
  readonly remainingAmount: number;
  readonly createdAtMs: number;
  readonly durationMs: number | null;
  readonly expiresAtMs: number | null;
  readonly stackingRule: ShieldStackingRule;
  readonly refreshRule: ShieldRefreshRule;
  readonly removable: boolean;
}

export interface CombatDeathPreventionCharge {
  readonly chargeId: string;
  readonly sourceBattleUnitId: string;
  readonly sourceSkillId: string;
  readonly sourceEffectKey: string;
  readonly sharedTeamScope: boolean;
  readonly protectedSide: CombatSide;
  readonly protectedBattleUnitId: string | null;
  readonly requiresSourceAlive: boolean;
  readonly protectsCaster: boolean;
  readonly minimumHpOnSave: number;
  readonly postSaveHealFraction: number;
  readonly healScalingSource: 'RECIPIENT_MAX_HP' | 'CASTER_MAX_HP' | 'NONE';
  readonly remainingActivations: number;
  readonly maxActivations: number;
  readonly grantsInvincibility: false;
  readonly grantsStatusImmunity: false;
}

export interface CombatReviveCharge {
  readonly chargeId: string;
  readonly sourceBattleUnitId: string;
  readonly sourceSkillId: string;
  readonly sourceEffectKey: string;
  readonly scope: 'SELF_ONLY';
  readonly restoresHpFraction: number;
  readonly healScalingSource: 'CASTER_MAX_HP' | 'RECIPIENT_MAX_HP';
  readonly clearsExistingShields: boolean;
  readonly removesRemovableStatuses: boolean;
  readonly resetsActionTimerToFullInterval: boolean;
  readonly preservesCooldowns: boolean;
  readonly remainingActivations: number;
  readonly maxActivations: number;
}

export interface HealingResult {
  readonly sourceEffectKey: string;
  readonly casterBattleUnitId: string;
  readonly targetBattleUnitId: string;
  readonly skillId: string | null;
  readonly scalingFormula:
    | 'ATK'
    | 'CASTER_MAX_HP'
    | 'RECIPIENT_MAX_HP'
    | 'LOST_HP'
    | 'FLAT';
  readonly baseHeal: number;
  readonly conditionalBonusHeal: number;
  readonly healingBonusPercent: number;
  readonly calculatedHeal: number;
  readonly actualHpRestored: number;
  readonly overhealing: number;
  readonly hpBefore: number;
  readonly hpAfter: number;
  readonly maxHp: number;
  readonly skippedDefeated: boolean;
  readonly duplicateSkipped: boolean;
}

export interface ShieldResult {
  readonly action: 'applied' | 'refreshed' | 'replaced' | 'stacked' | 'kept' | 'absorbed' | 'broken' | 'expired' | 'skipped';
  readonly sourceEffectKey: string;
  readonly sourceBattleUnitId: string | null;
  readonly targetBattleUnitId: string;
  readonly skillId: string | null;
  readonly instanceId?: string;
  readonly amountApplied: number;
  readonly amountAbsorbed: number;
  readonly shieldBefore: number;
  readonly shieldAfter: number;
  readonly brokenInstancesCount: number;
  readonly expiredInstancesCount: number;
  readonly expiresAtMs: number | null;
  readonly stackingRule: ShieldStackingRule;
  readonly refreshRule: ShieldRefreshRule;
  readonly duplicateSkipped?: boolean;
  readonly reason?: string;
}

export interface DeathPreventionResult {
  readonly chargeId: string;
  readonly sourceBattleUnitId: string;
  readonly protectedBattleUnitId: string;
  readonly sourceSkillId: string;
  readonly triggerReason: 'minimum_hp_floor' | 'death_prevention';
  readonly hpBeforeSave: number;
  readonly minimumHpOnSave: number;
  readonly postSaveHealCalculated: number;
  readonly postSaveHealRestored: number;
  readonly hpAfterSave: number;
  readonly remainingActivations: number;
  readonly grantsInvincibility: false;
}

export interface ReviveResult {
  readonly chargeId: string | null;
  readonly reviverBattleUnitId: string;
  readonly targetBattleUnitId: string;
  readonly sourceSkillId: string | null;
  readonly reviveMode: 'self_revive' | 'active_revive';
  readonly hpBefore: number;
  readonly hpRestored: number;
  readonly hpAfter: number;
  readonly maxHp: number;
  readonly shieldsCleared: number;
  readonly statusesCleared: number;
  readonly timerReset: boolean;
  readonly cooldownsPreserved: boolean;
  readonly remainingActivations: number | null;
}

export interface CombatAssetReferences {
  readonly battleSprite: string | null;
  readonly portrait: string | null;
  readonly fullArt: string | null;
  /** Optional neutral silhouette metadata for temporary enemy Villain Riders. */
  readonly silhouetteVariant?: 'front' | 'upper' | 'lower';
  readonly accentColor?: string;
}

export interface CombatUnit {
  readonly battleUnitId: string;
  readonly riderId: string;
  readonly riderIdentityId?: string;
  readonly formId?: string | null;
  readonly formName?: string;
  readonly displayName: string;
  readonly side: CombatSide;
  readonly position: CombatPosition;
  readonly slotId: BattleSlotId;
  readonly level: number;
  readonly limitBreakStage?: number;
  readonly starLevel?: number;
  /** Read-only battle snapshot of player skill levels (defaults to 1 when absent). */
  readonly skillLevels?: Readonly<Partial<Record<SkillSlotKey, number>>>;
  /** Future Phase 03.5.3-C hook: strictly empty unless abilities are IMPLEMENTED. */
  readonly awakeningAbilityIds?: readonly string[];
  /** Phase 04.4-F: immutable unlocked Awakening IDs (requiredStar <= starLevel, ascending order). */
  readonly unlockedAwakeningIds?: readonly string[];
  /** Phase 04.4-F: battle-entry snapshot of equipped standard Equipment slot instance IDs. */
  readonly equippedItemIds?: Readonly<Partial<Record<EquipmentSlot, string | null>>>;
  /** Phase 04.4-F: active Equipment Set IDs resolved once at battle entry. */
  readonly activeEquipmentSetIds?: readonly string[];
  /** Phase 04.4-F: immutable resolved Penetration (defIgnore) and Immortal (lifesteal) ratios. */
  readonly equipmentSetCombatModifiers?: Readonly<{
    readonly defIgnore: number;
    readonly lifesteal: number;
  }>;
  /** Batch 04-R1/R2/R2-B/R2-C: Immutable battle-entry Card snapshot (read-only inside combat). */
  readonly signatureCardSnapshot?: Readonly<{
    readonly instanceId: string;
    readonly cardId: string;
    readonly level: number;
    readonly rank: number;
    readonly isSignatureActive: boolean;
    readonly basicAttackDmgPercent?: number;
    readonly lowHpDmgReductionPercent?: number;
    readonly highHpTargetDmgPercent?: number;
    readonly risingForceActiveDmgPercent?: number;
    readonly highHpDmgReductionPercent?: number;
    readonly onDamagedDefUpPercent?: number;
    readonly lowHpOutgoingHealPercent?: number;
    readonly tacticalLinkAllyDefUpPercent?: number;
    readonly lowHpTargetDmgPercent?: number;
    readonly firstAttackDmgReductionPercent?: number;
    readonly activeSkillSelfDefUpPercent?: number;
    readonly lowHpHealAllyDefUpPercent?: number;
    readonly battleSymphonyAllyAtkUpPercent?: number;
  }> | null;
  /** Phase 04.4-F: battle-entry pre-resolved Awakened + Skill-Level-Scaled skills (zero per-attack recompute). */
  readonly resolvedSkillData?: Readonly<Partial<Record<SkillSlotKey, ResolvedSkillData>>>;
  /** Official Phase 03.4.2-C Attribute snapshot (null for neutral placeholder enemies). */
  readonly attribute?: RiderAttribute | null;
  /** Compatibility alias synchronized with `attribute`. */
  readonly element: ElementId | null;
  readonly classId: RiderClassId | 'UNKNOWN';
  /** Snapshot of resolved stats when entering the battle. */
  readonly baseStats: CombatStats;
  /** Current temporary battle stats (equals baseStats at initialization). */
  readonly effectiveStats: CombatStats;
  readonly maxHp: number;
  readonly currentHp: number;
  readonly currentShield?: number;
  readonly shieldInstances?: readonly CombatShieldInstance[];
  readonly minimumHpFloor?: number;
  readonly reviveCharges?: readonly CombatReviveCharge[];
  readonly lifeState: CombatLifeState;
  readonly actionTimer: ActionTimerState;
  readonly actionTiming: UnitActionTiming;
  readonly skills: CombatSkillReferences;
  readonly statusEffects: readonly CombatStatusEffect[];
  readonly assets: CombatAssetReferences;
  /** Optional Phase 04.6 AI personality profile override (defaults to BALANCED). */
  readonly aiPersonality?:
    | 'BALANCED'
    | 'AGGRESSIVE'
    | 'DEFENSIVE'
    | 'SUPPORT'
    | 'CONTROLLER'
    | 'BOSS';
  /** Phase 05.3: Authoritative Boss encounter flags & optional phase definitions. */
  readonly isBoss?: boolean;
  readonly bossTitle?: string;
  readonly bossPhases?: readonly BossPhaseDefinition[];
  /** True only for temporary development encounter / test fixtures. */
  readonly isTemporaryFixture?: boolean;
}

/** Phase 05.3: Explicit, data-driven boss phase transition definition (zero hidden actions). */
export interface BossPhaseDefinition {
  readonly phaseId: string;
  readonly phaseNumber: number;
  readonly label: string;
  readonly triggerType: 'HP_PERCENT' | 'STATUS_ACTIVE' | 'ENCOUNTER_EVENT';
  /** Trigger when currentHp / maxHp <= hpPercentThreshold / 100 (for HP_PERCENT). */
  readonly hpPercentThreshold?: number;
  /** Trigger when boss has this status active (for STATUS_ACTIVE). */
  readonly statusId?: string;
  /** Trigger when matching authorized encounter event fires (for ENCOUNTER_EVENT). */
  readonly encounterEventKey?: string;
  /** Optional message logged when phase activates. */
  readonly message?: string;
}

/** Phase 05.2: Wave transition state inside a single CombatSession. */
export type WaveTransitionState = 'IDLE' | 'TRANSITIONING';

/** Phase 05.2: Runtime enemy wave definition attached to CombatSession. */
export interface CombatWaveRuntimeDefinition {
  readonly waveNumber: number;
  readonly waveLabel?: string;
  readonly isBossWave: boolean;
  readonly isFinalWave: boolean;
  readonly enemies: readonly EnemyEncounterDefinition[];
}

export type CombatActionType = 'basic' | 'active' | 'ultimate' | 'passive';

export interface CombatAction {
  readonly actionId: string;
  readonly actorBattleUnitId: string;
  readonly actionType: CombatActionType;
  readonly skillId: string | null;
  readonly targetBattleUnitIds: readonly string[];
  readonly lifecycle: 'PENDING' | 'STARTED' | 'RESOLVING' | 'COMPLETED' | 'CANCELLED';
}

export type SkillExecutionState =
  | 'REQUESTED'
  | 'VALIDATED'
  | 'EXECUTING'
  | 'RESOLVED'
  | 'COMPLETED'
  | 'REJECTED'
  | 'CANCELLED';

export type SkillDamagePattern =
  | 'single'
  | 'multi_hit'
  | 'multi_target'
  | 'aoe'
  | 'splash'
  | 'support'
  | 'mixed';

export type SkillStepEffectType =
  | 'DAMAGE'
  | 'HEAL'
  | 'SHIELD'
  | 'DEATH_PREVENTION'
  | 'SELF_REVIVE'
  | 'APPLY_BUFF'
  | 'APPLY_DEBUFF'
  | 'MODIFY_STAT'
  | 'CLEANSE'
  | 'DISPEL'
  | 'ACTION_ADVANCE'
  | 'ACTION_DELAY';

export type SkillStepTargetMode =
  | 'locked'
  | 'all_allies'
  | 'all_enemies'
  | 'lowest_hp_ally'
  | 'self'
  | 'single_ally'
  | 'highest_atk_ally';

export interface ActiveSkillHitStep {
  readonly hitKey: string;
  readonly effectIndex: number;
  readonly hitIndex: number;
  readonly totalHits: number;
  readonly targetBattleUnitId: string;
  readonly role: 'primary' | 'secondary' | 'splash' | 'aoe' | 'support';
  readonly scheduledAtMs: number;
  readonly effectType?: SkillStepEffectType;
  readonly targetMode?: SkillStepTargetMode;
  readonly includeCaster?: boolean;
  readonly lowestHpMode?: 'HP_RATIO' | 'ABSOLUTE_HP';
}

export interface ActiveCombatAction {
  readonly actionId: string;
  readonly combatSessionId: string;
  readonly actorBattleUnitId: string;
  readonly targetBattleUnitId: string;
  readonly skillId: string;
  readonly skillName: string;
  readonly actionType: 'basic' | 'active' | 'ultimate' | 'passive';
  /** Authoritative Phase 04.4-A/B Skill Execution tracking metadata. */
  readonly executionId?: string;
  readonly skillSlot?: SkillSlotKey;
  readonly executionState?: SkillExecutionState;
  /** Phase 04.4-B sequential multi-hit / multi-target / AoE / splash plan. */
  readonly damagePattern?: SkillDamagePattern;
  readonly hitPlan?: readonly ActiveSkillHitStep[];
  readonly appliedHitKeys?: readonly string[];
  readonly startedAtMs: number;
  readonly hitAtMs: number;
  readonly recoveryAtMs: number;
  readonly completesAtMs: number;
  readonly phase: ActiveActionPhase;
  readonly damageApplied: boolean;
  readonly cancellationReason?: string;
  /** Locked target resolution snapshot from Phase 04.3.3-A Target Resolver. */
  readonly lockedTargets?: LockedActionTargets;
  /** Phase 04-R2-B (SR-SUP-002 Tactical Link): living allies supported by this action (excl. caster). */
  readonly supportedAllyUnitIds?: readonly string[];
  /** Phase 04-R2-C (SSR-SUP-001 Radiant Covenant): qualifying allies healed from <50% pre-heal HP with actualHpRestored > 0. */
  readonly divineGraceCandidates?: readonly {
    readonly battleUnitId: string;
    readonly preHealHpRatio: number;
  }[];
}

export interface CombatActionControllerState {
  readonly currentAction: CombatAction | null;
  readonly isActionLocked: boolean;
}

export type CombatEventType =
  | 'BATTLE_INITIALIZED'
  | 'BATTLE_OPENING_STARTED'
  | 'BATTLE_STARTED'
  | 'UNIT_READY'
  | 'TARGET_RESOLVED'
  | 'ACTION_STARTED'
  | 'ACTION_HIT'
  | 'DAMAGE_APPLIED'
  | 'HEAL_APPLIED'
  | 'SHIELD_APPLIED'
  | 'SHIELD_ABSORBED'
  | 'SHIELD_BROKEN'
  | 'SHIELD_EXPIRED'
  | 'DEATH_PREVENTION_TRIGGERED'
  | 'UNIT_REVIVED'
  | 'STATUS_APPLIED'
  | 'STATUS_REFRESHED'
  | 'STATUS_RESISTED'
  | 'STATUS_IMMUNE'
  | 'STATUS_EXPIRED'
  | 'STATUS_CLEANSED'
  | 'STATUS_DISPELLED'
  | 'DOT_TICK_APPLIED'
  | 'ACTION_MANIPULATED'
  | 'ACTION_RESTRICTED'
  | 'ACTION_COMPLETED'
  | 'ACTION_CANCELLED'
  | 'SKILL_EXECUTION_REQUESTED'
  | 'SKILL_EXECUTION_VALIDATED'
  | 'SKILL_EXECUTION_REJECTED'
  | 'SKILL_EXECUTION_RESOLVED'
  | 'SKILL_EXECUTION_COMPLETED'
  | 'UNIT_DEFEATED'
  | 'BATTLE_PAUSED'
  | 'BATTLE_RESUMED'
  | 'BATTLE_SPEED_CHANGED'
  | 'BATTLE_CONTROL_MODE_CHANGED'
  | 'BATTLE_FINISHED'
  | 'PASSIVE_TRIGGERED'
  | 'PASSIVE_STACK_CHANGED'
  | 'TEAM_AURA_APPLIED'
  | 'TEAM_AURA_REMOVED'
  | 'CONDITIONAL_EFFECT_APPLIED'
  | 'COUNTERATTACK_SCHEDULED'
  | 'PASSIVE_LOOP_GUARD_STOPPED'
  | 'EQUIPMENT_LIFESTEAL_APPLIED'
  | 'AWAKENING_EFFECT_ACTIVATED'
  | 'WAVE_COMPLETED'
  | 'WAVE_TRANSITION_STARTED'
  | 'WAVE_STARTED'
  | 'BOSS_PHASE_CHANGED';

// =============================================================================
// PHASE 04.4-E: BATTLE-LOCAL PASSIVE & TRIGGER TYPES
// =============================================================================

export type PassiveCategory =
  | 'PERMANENT_MODIFIER'
  | 'CONDITIONAL_MODIFIER'
  | 'REACTIVE_EFFECT'
  | 'STACK_ACCUMULATION'
  | 'TEAM_AURA'
  | 'SURVIVAL_EFFECT'
  | 'COUNTERATTACK'
  | 'PERIODIC_EFFECT';

export type PassiveTriggerType =
  | 'ON_BATTLE_START'
  | 'ON_BASIC_ATTACK'
  | 'ON_SKILL_CAST'
  | 'ON_HIT'
  | 'ON_CRITICAL'
  | 'ON_BLOCK'
  | 'ON_DAMAGE_DEALT'
  | 'ON_DAMAGE_RECEIVED'
  | 'ON_HP_THRESHOLD'
  | 'ON_KILL'
  | 'ON_ALLY_DEFEATED'
  | 'ON_LETHAL_DAMAGE'
  | 'ON_STATUS_APPLIED'
  | 'ON_ACTION_COMPLETED'
  | 'WHILE_SOURCE_ALIVE'
  | 'ON_CONDITIONAL_DAMAGE_EVAL'
  | 'PERIODIC_TICK';

export interface PassiveStackStatBonus {
  readonly stat: StatusModifierStatKey;
  readonly perStackValue: number;
  readonly unit: StatusModifierUnit;
}

export interface PassiveStackEntry {
  readonly stackId: string;
  readonly ownerBattleUnitId: string;
  readonly sourceSkillId: string;
  readonly name: string;
  readonly count: number;
  readonly maxStacks: number;
  readonly lastGainAtMs: number;
  readonly lastGainExecutionId: string | null;
  readonly expiresAtMs: number | null;
  readonly resetOnConsume: boolean;
  readonly statBonus?: PassiveStackStatBonus;
}

export interface PassiveSubscription {
  readonly subscriptionId: string;
  readonly ownerBattleUnitId: string;
  readonly ownerSide: CombatSide;
  readonly riderId: string;
  readonly skillId: string;
  readonly skillName: string;
  readonly iconAsset: string | null;
  readonly category: PassiveCategory;
  readonly triggerType: PassiveTriggerType;
  readonly rawTrigger: string;
  readonly maxActivations: number | null;
  readonly internalCooldownMs: number;
  readonly periodicIntervalMs: number | null;
  readonly probabilityPercent: number | null;
  readonly stackId: string | null;
  readonly stackName: string | null;
  readonly maxStacks: number;
  readonly isTeamAura: boolean;
  readonly isContinuous: boolean;
  readonly allowsPassiveChain: boolean;
  readonly oncePerExecution: boolean;
  readonly excludesDamageOverTime: boolean;
  readonly priority: number;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface PassiveRuntimeState {
  readonly subscriptionId: string;
  readonly activationCount: number;
  readonly lastActivatedAtMs: number | null;
  readonly cooldownUntilMs: number | null;
  readonly nextPeriodicAtMs: number | null;
  readonly conditionActive: boolean;
  readonly thresholdCrossedOnce: boolean;
  readonly consumedExecutionIds: readonly string[];
  readonly stackCount: number;
}

export interface PendingCounterattackEntry {
  readonly counterId: string;
  readonly actorBattleUnitId: string;
  readonly targetBattleUnitId: string;
  readonly sourceSkillId: string;
  readonly sourceSkillName: string;
  readonly scalingMultiplier: number;
  readonly rootActionId: string;
  readonly triggerChainId: string;
  readonly createdAtMs: number;
}

// =============================================================================
// PHASE 04.5-A: AUTHORITATIVE BATTLE-LOCAL SKILL COOLDOWN TYPES
// =============================================================================

export interface SkillCooldownEntry {
  readonly battleUnitId: string;
  readonly skillId: string;
  readonly skillSlot: SkillSlotKey;
  /** Authoritative simulation timestamp (ms) when the skill becomes ready again. */
  readonly readyAtSimulationMs: number;
  /** Total duration (ms) of the active/initial cooldown cycle for progress calculation. */
  readonly totalDurationMs: number;
  /** Authoritative simulation timestamp (ms) when this cooldown cycle began. */
  readonly startedAtSimulationMs: number;
}

/** Nested immutable map keyed strictly by battleUnitId -> skillId. */
export type SkillCooldownStateMap = Readonly<
  Record<string, Readonly<Record<string, SkillCooldownEntry>>>
>;

export interface CombatEventRecord {
  readonly eventId: string;
  readonly sessionId?: string;
  readonly timestampSeconds: number;
  readonly timestampMs?: number;
  readonly type: CombatEventType | string;
  readonly actorBattleUnitId?: string;
  readonly targetBattleUnitId?: string;
  readonly actionId?: string;
  readonly skillId?: string;
  readonly outcome?: BattleOutcome;
  readonly damageResult?: DamageResult;
  readonly healResult?: HealingResult;
  readonly shieldResult?: ShieldResult;
  readonly deathPreventionResult?: DeathPreventionResult;
  readonly reviveResult?: ReviveResult;
  readonly message?: string;
  readonly payload?: Readonly<Record<string, unknown>>;
}

export interface CombatDiagnostic {
  readonly severity: 'error' | 'warning';
  readonly code:
    | 'EMPTY_TEAM'
    | 'TOO_MANY_MEMBERS'
    | 'INVALID_RIDER'
    | 'UNOWNED_RIDER'
    | 'INVALID_FORM'
    | 'LOCKED_FORM'
    | 'DUPLICATE_IDENTITY'
    | 'INVALID_POSITION'
    | 'DUPLICATE_POSITION'
    | 'INVALID_HP'
    | 'INVALID_SPD'
    | 'INVALID_STAT'
    | 'MISSING_ENEMY_DEFINITION'
    | 'MISSING_SKILL'
    | 'MISSING_ASSET';
  readonly message: string;
  readonly slotId?: BattleSlotId;
  readonly battleUnitId?: string;
}

export interface CombatSession {
  readonly sessionId: string;
  readonly stageId: string;
  readonly stageCode: string;
  readonly stageName: string;
  readonly waveCurrent: number;
  readonly waveTotal: number;
  readonly presetId: string | null;
  readonly presetName: string | null;
  readonly createdAt: number;
  readonly status: BattleLifecycleStatus;
  readonly phase: CombatSessionPhase;
  readonly elapsedSimulationTime: number;
  readonly simulationTimeMs: number;
  readonly openingRemainingMs: number;
  readonly openingCompleted: boolean;
  readonly battleOutcome: BattleOutcome | null;
  readonly terminalAtMs: number | null;
  readonly battleSpeed: BattleSpeedMode;
  readonly isPaused: boolean;
  /** Phase 04.7-A authoritative player battle control mode ('MANUAL' | 'AUTO'). */
  readonly battleControlMode?: BattleControlMode;
  readonly actionController: CombatActionControllerState;
  readonly activeAction: ActiveCombatAction | null;
  readonly actionSequence: number;
  readonly eventSequence: number;
  /** Bounded FIFO list of consumed Phase 04.4-A skill execution IDs for duplicate prevention. */
  readonly executedSkillExecutionIds?: readonly string[];
  /** Bounded FIFO list of consumed Phase 04.4-C support effect keys for duplicate prevention. */
  readonly consumedSupportEffectKeys?: readonly string[];
  /** Bounded FIFO list of consumed Phase 04.4-D DoT tick keys for exact-once tick prevention. */
  readonly consumedStatusTickKeys?: readonly string[];
  /** Battle-only Death Prevention charges (team-shared or unit-scoped). */
  readonly deathPreventionCharges?: readonly CombatDeathPreventionCharge[];
  /** Base seed and immutable state cursor for dedicated TARGET_SELECTION_RNG stream. */
  readonly targetingSeed: number;
  readonly targetingRngState: number;
  /** Battle-local deterministic RNG state cursor & sequence for Phase 04.4-D status rolls. */
  readonly statusRngState?: number;
  readonly statusInstanceSequence?: number;
  /** Phase 04.4-E battle-local passive registry, runtime counters, stacks, loop guards & counterattack queue. */
  readonly passiveInitialized?: boolean;
  readonly passiveSubscriptions?: readonly PassiveSubscription[];
  readonly passiveStates?: Readonly<Record<string, PassiveRuntimeState>>;
  readonly passiveStacks?: Readonly<Record<string, readonly PassiveStackEntry[]>>;
  readonly passiveRngState?: number;
  readonly consumedPassiveEventKeys?: readonly string[];
  readonly pendingCounterattacks?: readonly PendingCounterattackEntry[];
  readonly passiveChainMaxDepth?: number;
  readonly passiveChainMaxEvents?: number;
  /** Phase 04.4-F battle-local per-execution Immortal Set Lifesteal accumulators. */
  readonly equipmentLifestealAccumulators?: Readonly<
    Record<
      string,
      {
        readonly attackerBattleUnitId: string;
        readonly executionId: string;
        readonly skillId: string | null;
        readonly eligibleActualHpLoss: number;
        readonly seenHitKeys: readonly string[];
      }
    >
  >;
  /** Phase 04.5-A authoritative battle-local skill cooldown state keyed by battleUnitId -> skillId. */
  readonly skillCooldowns?: SkillCooldownStateMap;
  /** Phase 04.5-B authoritative battle-local FIFO skill reservation queue (max 3). */
  readonly skillReservations?: readonly SkillReservationEntry[];
  /** Authoritative max reservation capacity for this battle session (default: 3). */
  readonly maxSkillReservations?: number;
  readonly playerUnits: readonly CombatUnit[];
  readonly enemyUnits: readonly CombatUnit[];
  /** Phase 05.2: Ordered remaining enemy waves for this single stage attempt. */
  readonly remainingWaves?: readonly CombatWaveRuntimeDefinition[];
  readonly currentWaveIndex?: number;
  readonly currentWaveIsBoss?: boolean;
  readonly waveTransitionState?: WaveTransitionState;
  readonly waveTransitionRemainingMs?: number;
  readonly waveTransitionDurationMs?: number;
  readonly waveTransitionCompletedLabel?: string | null;
  readonly waveTransitionNextLabel?: string | null;
  readonly waveTransitionNonce?: number;
  /** Phase 05.2: Completed previous-wave enemy units retained for accurate stage-wide statistics. */
  readonly defeatedWaveEnemyHistory?: readonly CombatUnit[];
  /** Phase 05.3: Exact-once boss phase trigger keys (`${battleUnitId}:${phaseId}`). */
  readonly bossPhaseTriggeredKeys?: readonly string[];
  readonly events: readonly CombatEventRecord[];
  readonly diagnostics: readonly CombatDiagnostic[];
  readonly isDevFixtureSession: boolean;
}

export interface ActionOrderEntry {
  readonly battleUnitId: string;
  readonly side: CombatSide;
  readonly displayName: string;
  readonly position: CombatPosition;
  readonly slotId: BattleSlotId;
  readonly portraitAsset: string | null;
  readonly accentColor: string | null;
  readonly remainingSeconds: number;
  readonly intervalSeconds: number;
  readonly isCurrentAction: boolean;
  readonly isReady: boolean;
}

// =============================================================================
// ISOLATED STAGE 1-1 ENEMY VILLAIN RIDER DEVELOPMENT FIXTURE
// =============================================================================

/**
 * Explicitly isolated Stage 1-1 development encounter fixture.
 *  - NOT registered in RIDER_DATABASE
 *  - NOT added to player ownership or collection
 *  - Humanoid Villain Rider scale (no giant monsters)
 *  - All stats below are TEMPORARY TEST VALUES for Phase 04.3.1 initialization only
 */
export interface EnemyEncounterDefinition {
  readonly enemyId: string;
  readonly displayName: string;
  readonly slotId: Extract<BattleSlotId, 'E1' | 'E2' | 'E3'>;
  readonly position: CombatPosition;
  readonly level: number;
  /** Optional Phase 03.4.2-C Attribute override (null for neutral placeholder enemies). */
  readonly attribute?: RiderAttribute | null;
  readonly element: ElementId | null;
  readonly classId: RiderClassId;
  readonly baseStats: CombatStats;
  readonly skillIds: {
    readonly basicAttack: string | null;
    readonly activeSkill: string | null;
    readonly ultimateSkill: string | null;
    readonly passiveSkill: string | null;
  };
  readonly battleSpriteAsset: string | null;
  readonly portraitAsset: string | null;
  readonly silhouetteVariant: 'front' | 'upper' | 'lower';
  readonly accentColor: string;
  /** Optional Phase 04.6 AI personality profile override (defaults to BALANCED). */
  readonly aiPersonality?:
    | 'BALANCED'
    | 'AGGRESSIVE'
    | 'DEFENSIVE'
    | 'SUPPORT'
    | 'CONTROLLER'
    | 'BOSS';
  /** Phase 05.3: Optional authoritative Boss encounter flags & phase config. */
  readonly isBoss?: boolean;
  readonly bossTitle?: string;
  readonly bossPhases?: readonly BossPhaseDefinition[];
  readonly isTemporaryFixture: true;
}

export const STAGE_1_1_DEV_ENEMY_FIXTURE: readonly EnemyEncounterDefinition[] = [
  {
    enemyId: 'dev_fixture_villain_rider_01',
    displayName: PROTOTYPE_ENEMY_PLACEHOLDERS[0]?.displayLabel ?? 'Enemy 01',
    slotId: 'E1',
    position: 'front',
    level: 1,
    element: null, // Neutral placeholder — no invented element
    classId: 'TANK',
    // TEMPORARY TEST VALUES — not final enemy balance
    baseStats: {
      hp: 1200,
      attack: 95,
      defense: 90,
      speed: 75, // 300 / 75 = 4.0s
      criticalRate: 5,
      criticalDamage: 150,
      effectHitRate: 0,
      effectResistance: 10,
      blockRate: 10,
      healingBonus: 0,
    },
    skillIds: {
      basicAttack: null,
      activeSkill: null,
      ultimateSkill: null,
      passiveSkill: null,
    },
    battleSpriteAsset: null,
    portraitAsset: null,
    silhouetteVariant: 'front',
    accentColor: '#D74444',
    isTemporaryFixture: true,
  },
  {
    enemyId: 'dev_fixture_villain_rider_02',
    displayName: PROTOTYPE_ENEMY_PLACEHOLDERS[1]?.displayLabel ?? 'Enemy 02',
    slotId: 'E2',
    position: 'rearUpper',
    level: 1,
    element: null,
    classId: 'DPS',
    // TEMPORARY TEST VALUES — not final enemy balance
    baseStats: {
      hp: 950,
      attack: 120,
      defense: 65,
      speed: 100, // 300 / 100 = 3.0s
      criticalRate: 10,
      criticalDamage: 150,
      effectHitRate: 5,
      effectResistance: 0,
      blockRate: 0,
      healingBonus: 0,
    },
    skillIds: {
      basicAttack: null,
      activeSkill: null,
      ultimateSkill: null,
      passiveSkill: null,
    },
    battleSpriteAsset: null,
    portraitAsset: null,
    silhouetteVariant: 'upper',
    accentColor: '#B83636',
    isTemporaryFixture: true,
  },
  {
    enemyId: 'dev_fixture_villain_rider_03',
    displayName: PROTOTYPE_ENEMY_PLACEHOLDERS[2]?.displayLabel ?? 'Enemy 03',
    slotId: 'E3',
    position: 'rearLower',
    level: 1,
    element: null,
    classId: 'DPS',
    // TEMPORARY TEST VALUES — not final enemy balance
    baseStats: {
      hp: 900,
      attack: 115,
      defense: 60,
      speed: 110, // 300 / 110 = ~2.73s
      criticalRate: 10,
      criticalDamage: 150,
      effectHitRate: 5,
      effectResistance: 0,
      blockRate: 0,
      healingBonus: 0,
    },
    skillIds: {
      basicAttack: null,
      activeSkill: null,
      ultimateSkill: null,
      passiveSkill: null,
    },
    battleSpriteAsset: null,
    portraitAsset: null,
    silhouetteVariant: 'lower',
    accentColor: '#9E2D2D',
    isTemporaryFixture: true,
  },
];

// =============================================================================
// SESSION ID & ACTION TIMER HELPERS
// =============================================================================

let sessionSequence = 0;

export function createBattleSessionId(stageId: string): string {
  sessionSequence += 1;
  const ts = Date.now().toString(36);
  const seq = String(sessionSequence).padStart(3, '0');
  const shortStage = stageId.replace(/[^a-zA-Z0-9]/g, '').slice(-8) || 'stage';
  return `battle_${shortStage}_${ts}_${seq}`;
}

export function createBattleUnitId(
  sessionId: string,
  side: CombatSide,
  slotId: BattleSlotId,
  ordinal: number
): string {
  const prefix = side === 'player' ? 'p' : 'e';
  return `${sessionId}_${prefix}_${slotId.toLowerCase()}_${ordinal}`;
}

/**
 * Pure calculation of Action Interval in seconds from effective SPD.
 * Returns null if SPD is not finite or <= 0 (caller must raise diagnostic error).
 */
export function calculateActionIntervalSeconds(effectiveSpd: number): number | null {
  if (typeof effectiveSpd !== 'number' || !Number.isFinite(effectiveSpd) || effectiveSpd <= 0) {
    return null;
  }
  return COMBAT_TIMING_CONFIG.actionIntervalConstant / effectiveSpd;
}

/**
 * Pure calculation of Action Interval in milliseconds from effective SPD.
 * Formula: (300 * 1000) / effectiveSPD = 300000 / effectiveSPD
 * Returns null if SPD is missing, non-finite, zero, or negative.
 */
export function calculateActionIntervalMs(effectiveSpd: number): number | null {
  if (typeof effectiveSpd !== 'number' || !Number.isFinite(effectiveSpd) || effectiveSpd <= 0) {
    return null;
  }
  return (COMBAT_TIMING_CONFIG.actionIntervalConstant * 1000) / effectiveSpd;
}

/**
 * Derives remainingSeconds and isReady from authoritative intervalSeconds & elapsedSeconds.
 */
export function createActionTimerState(
  intervalSeconds: number,
  elapsedSeconds: number
): ActionTimerState {
  const safeInterval = Number.isFinite(intervalSeconds) && intervalSeconds > 0 ? intervalSeconds : 0;
  const safeElapsed = Number.isFinite(elapsedSeconds) && elapsedSeconds > 0 ? elapsedSeconds : 0;
  const remainingSeconds = Math.max(0, safeInterval - safeElapsed);
  return {
    intervalSeconds: safeInterval,
    elapsedSeconds: safeElapsed,
    remainingSeconds,
    isReady: safeInterval > 0 && remainingSeconds <= COMBAT_TIMING_CONFIG.readinessEpsilon,
  };
}

/**
 * Derives legacy ActionTimerState (seconds) from authoritative UnitActionTiming (ms).
 */
export function deriveActionTimerFromTiming(
  timing: UnitActionTiming,
  simulationTimeMs: number
): ActionTimerState {
  const intervalSeconds = timing.actionIntervalMs / 1000;
  if (timing.actionState === 'inactive') {
    return {
      intervalSeconds,
      elapsedSeconds: 0,
      remainingSeconds: intervalSeconds,
      isReady: false,
    };
  }
  if (timing.actionState === 'ready') {
    return {
      intervalSeconds,
      elapsedSeconds: intervalSeconds,
      remainingSeconds: 0,
      isReady: true,
    };
  }
  if (timing.actionState === 'executing') {
    return {
      intervalSeconds,
      elapsedSeconds: 0,
      remainingSeconds: 0,
      isReady: false,
    };
  }
  const remainingMs =
    timing.nextReadyAtMs !== null
      ? Math.max(0, timing.nextReadyAtMs - simulationTimeMs)
      : timing.actionIntervalMs;
  const remainingSeconds = remainingMs / 1000;
  const elapsedSeconds = Math.max(0, intervalSeconds - remainingSeconds);
  return {
    intervalSeconds,
    elapsedSeconds,
    remainingSeconds,
    isReady: false,
  };
}

/**
 * Derives remaining wait time in milliseconds from the authoritative simulation clock.
 * Ready, executing, and inactive units return 0 (no negative backlog).
 */
export function getUnitRemainingWaitMs(
  unit: CombatUnit,
  simulationTimeMs: number
): number {
  if (
    unit.lifeState === 'defeated' ||
    unit.actionTiming.actionState !== 'waiting' ||
    unit.actionTiming.nextReadyAtMs === null
  ) {
    return 0;
  }
  return Math.max(0, unit.actionTiming.nextReadyAtMs - simulationTimeMs);
}

/**
 * Opening action rule: wait for the full initial Action Interval (no immediate attacks).
 */
export function createInitialActionTimer(effectiveSpd: number): ActionTimerState | null {
  const intervalSeconds = calculateActionIntervalSeconds(effectiveSpd);
  if (intervalSeconds === null) {
    return null;
  }
  return createActionTimerState(intervalSeconds, 0);
}

export function createInitialActionTiming(effectiveSpd: number): UnitActionTiming | null {
  const intervalMs = calculateActionIntervalMs(effectiveSpd);
  if (intervalMs === null) {
    return null;
  }
  return {
    actionState: 'waiting',
    actionIntervalMs: intervalMs,
    nextReadyAtMs: intervalMs,
    readySinceMs: null,
    lastActionStartedAtMs: null,
    lastActionCompletedAtMs: null,
    completedActionCount: 0,
  };
}

// =============================================================================
// STAT & SKILL VALIDATION HELPERS
// =============================================================================

function cloneCombatStats(stats: CombatStats): CombatStats {
  return {
    hp: stats.hp,
    attack: stats.attack,
    defense: stats.defense,
    speed: stats.speed,
    criticalRate: stats.criticalRate,
    criticalDamage: stats.criticalDamage,
    effectHitRate: stats.effectHitRate,
    effectResistance: stats.effectResistance,
    blockRate: stats.blockRate,
    healingBonus: stats.healingBonus,
  };
}

export function validateCombatStats(
  stats: Partial<CombatStats> | null | undefined,
  contextLabel: string,
  slotId?: BattleSlotId
): CombatDiagnostic[] {
  const diagnostics: CombatDiagnostic[] = [];
  if (!stats || typeof stats !== 'object') {
    diagnostics.push({
      severity: 'error',
      code: 'INVALID_STAT',
      slotId,
      message: `${contextLabel}: Missing combat statistics object.`,
    });
    return diagnostics;
  }

  // Max HP must be finite and strictly > 0
  if (typeof stats.hp !== 'number' || !Number.isFinite(stats.hp) || stats.hp <= 0) {
    diagnostics.push({
      severity: 'error',
      code: 'INVALID_HP',
      slotId,
      message: `${contextLabel}: Invalid HP (${String(stats.hp)}). Must be finite and > 0.`,
    });
  }

  // SPD must be finite and strictly > 0 for Action Timer initialization
  if (typeof stats.speed !== 'number' || !Number.isFinite(stats.speed) || stats.speed <= 0) {
    diagnostics.push({
      severity: 'error',
      code: 'INVALID_SPD',
      slotId,
      message: `${contextLabel}: Invalid SPD (${String(stats.speed)}). Must be finite and > 0.`,
    });
  }

  const nonNegativeKeys: (keyof CombatStats)[] = [
    'attack',
    'defense',
    'criticalRate',
    'criticalDamage',
    'effectHitRate',
    'effectResistance',
    'blockRate',
    'healingBonus',
  ];

  for (const key of nonNegativeKeys) {
    const val = stats[key];
    if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) {
      diagnostics.push({
        severity: 'error',
        code: 'INVALID_STAT',
        slotId,
        message: `${contextLabel}: Invalid ${key} (${String(val)}). Must be finite and >= 0.`,
      });
    }
  }

  return diagnostics;
}

function buildSkillSlotRef(
  slotKey: SkillSlotKey,
  skillId: string | null | undefined,
  resolvedDefinition: SkillDefinition | null | undefined,
  ownerLabel: string,
  slotId: BattleSlotId,
  diagnostics: CombatDiagnostic[],
  isEnemyPlaceholder: boolean
): CombatSkillSlotRef {
  if (!skillId) {
    if (!isEnemyPlaceholder) {
      diagnostics.push({
        severity: 'warning',
        code: 'MISSING_SKILL',
        slotId,
        message: `${ownerLabel}: Missing ${slotKey} reference.`,
      });
    }
    return {
      skillId: null,
      definition: null,
      available: false,
      missingReason: isEnemyPlaceholder
        ? 'No enemy skill definition assigned yet (fixture).'
        : `No ${slotKey} assigned.`,
    };
  }

  const def = resolvedDefinition ?? getSkillById(skillId) ?? getMonsterSkillById(skillId) ?? null;
  if (!def) {
    diagnostics.push({
      severity: 'warning',
      code: 'MISSING_SKILL',
      slotId,
      message: `${ownerLabel}: Skill definition "${skillId}" not found in Skill Database.`,
    });
    return {
      skillId,
      definition: null,
      available: false,
      missingReason: `Definition "${skillId}" not found.`,
    };
  }

  return {
    skillId: def.skillId,
    definition: def,
    available: true,
  };
}

// =============================================================================
// CENTRALIZED HP & LIFE STATE OPERATIONS
// =============================================================================

export function clampHp(value: number, maxHp: number): number {
  if (!Number.isFinite(maxHp) || maxHp <= 0) {
    return 0;
  }
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(maxHp, Math.round(value)));
}

export function resolveLifeStateFromHp(currentHp: number): CombatLifeState {
  return currentHp > 0 ? 'alive' : 'defeated';
}

export function getUnitCurrentHp(unit: CombatUnit): number {
  return clampHp(unit.currentHp, unit.maxHp);
}

export function getUnitMaxHp(unit: CombatUnit): number {
  return Number.isFinite(unit.maxHp) && unit.maxHp > 0 ? unit.maxHp : 0;
}

export function getUnitHpRatio(unit: CombatUnit): number {
  const maxHp = getUnitMaxHp(unit);
  if (maxHp <= 0) return 0;
  return Math.max(0, Math.min(1, getUnitCurrentHp(unit) / maxHp));
}

export function getUnitHpPercent(unit: CombatUnit): number {
  return getUnitHpRatio(unit) * 100;
}

export function isUnitEligibleForAction(unit: CombatUnit): boolean {
  return unit.lifeState === 'alive' && unit.currentHp > 0;
}

export function isUnitEligibleForNormalTarget(unit: CombatUnit): boolean {
  return unit.lifeState === 'alive' && unit.currentHp > 0;
}

export function getAllCombatUnits(session: CombatSession): CombatUnit[] {
  return [...session.playerUnits, ...session.enemyUnits];
}

export function getCombatUnitById(
  session: CombatSession,
  battleUnitId: string
): CombatUnit | null {
  for (const unit of session.playerUnits) {
    if (unit.battleUnitId === battleUnitId) return unit;
  }
  for (const unit of session.enemyUnits) {
    if (unit.battleUnitId === battleUnitId) return unit;
  }
  return null;
}

/**
 * Safe immutable HP setter on the authoritative CombatSession.
 * Always clamps 0 <= currentHp <= maxHp and updates lifeState accordingly.
 * Never mutates permanent Rider data or previous session snapshots.
 */
export function setUnitCurrentHp(
  session: CombatSession,
  battleUnitId: string,
  nextHp: number
): CombatSession {
  const updateList = (units: readonly CombatUnit[]): readonly CombatUnit[] => {
    let changed = false;
    const mapped = units.map((unit) => {
      if (unit.battleUnitId !== battleUnitId) return unit;
      const clampedHp = clampHp(nextHp, unit.maxHp);
      const nextLifeState = resolveLifeStateFromHp(clampedHp);
      if (clampedHp === unit.currentHp && nextLifeState === unit.lifeState) {
        return unit;
      }
      changed = true;
      const nextActionTiming: UnitActionTiming =
        nextLifeState === 'defeated'
          ? {
              ...unit.actionTiming,
              actionState: 'inactive',
              nextReadyAtMs: null,
              readySinceMs: null,
            }
          : unit.actionTiming.actionState === 'inactive'
            ? {
                ...unit.actionTiming,
                actionState: 'waiting',
                nextReadyAtMs: session.simulationTimeMs + unit.actionTiming.actionIntervalMs,
                readySinceMs: null,
              }
            : unit.actionTiming;
      return {
        ...unit,
        currentHp: clampedHp,
        lifeState: nextLifeState,
        actionTiming: nextActionTiming,
        actionTimer: deriveActionTimerFromTiming(nextActionTiming, session.simulationTimeMs),
      };
    });
    return changed ? mapped : units;
  };

  const nextPlayers = updateList(session.playerUnits);
  const nextEnemies = updateList(session.enemyUnits);
  if (nextPlayers === session.playerUnits && nextEnemies === session.enemyUnits) {
    return session;
  }

  return {
    ...session,
    playerUnits: nextPlayers,
    enemyUnits: nextEnemies,
  };
}

/**
 * Checks whether a UNIT_DEFEATED event has already been committed for this
 * battleUnitId after its most recent UNIT_REVIVED event (if any).
 * Prevents duplicate death commits from repeated/stale damage checks while
 * preserving compatibility with existing Self-Revive / Active Revive mechanics.
 */
export function hasUnitDefeatedEventSinceRevive(
  session: CombatSession,
  battleUnitId: string
): boolean {
  const events = session.events;
  for (let i = events.length - 1; i >= 0; i--) {
    const evt = events[i];
    if (evt.targetBattleUnitId !== battleUnitId) continue;
    if (evt.type === 'UNIT_REVIVED') return false;
    if (evt.type === 'UNIT_DEFEATED') return true;
  }
  return false;
}

/**
 * Authoritative runtime cleanup executed immediately when a unit transitions
 * to terminal defeated state:
 *  - Ensures HP clamped to 0, lifeState === 'defeated', actionTiming === 'inactive'
 *  - Removes pendingCounterattacks referencing the defeated unit as actor or target
 *  - Removes pending skillReservations belonging to a defeated player slot
 * Never mutates historical records (events, defeatedWaveEnemyHistory, result snapshot).
 */
export function purgePendingStateForDefeatedUnit(
  session: CombatSession,
  battleUnitId: string
): CombatSession {
  const unit = getCombatUnitById(session, battleUnitId);
  let next = session;

  if (unit && (unit.currentHp > 0 || unit.lifeState !== 'defeated' || unit.actionTiming.actionState !== 'inactive')) {
    const nextActionTiming: UnitActionTiming = {
      ...unit.actionTiming,
      actionState: 'inactive',
      nextReadyAtMs: null,
      readySinceMs: null,
    };
    const updateUnits = (list: readonly CombatUnit[]): readonly CombatUnit[] =>
      list.map((u) =>
        u.battleUnitId === battleUnitId
          ? {
              ...u,
              currentHp: 0,
              lifeState: 'defeated' as const,
              actionTiming: nextActionTiming,
              actionTimer: deriveActionTimerFromTiming(nextActionTiming, next.simulationTimeMs),
            }
          : u
      );
    next = {
      ...next,
      playerUnits:
        unit.side === 'player' ? updateUnits(next.playerUnits) : next.playerUnits,
      enemyUnits:
        unit.side === 'enemy' ? updateUnits(next.enemyUnits) : next.enemyUnits,
    };
  }

  const prevCounters = next.pendingCounterattacks ?? [];
  const nextCounters =
    prevCounters.length > 0
      ? prevCounters.filter(
          (c) =>
            c.actorBattleUnitId !== battleUnitId &&
            c.targetBattleUnitId !== battleUnitId
        )
      : prevCounters;

  const prevRes = next.skillReservations ?? [];
  const nextRes =
    unit?.side === 'player' && prevRes.length > 0
      ? prevRes
          .filter((r) => r.teamSlotId !== unit.slotId)
          .map((r, idx) => ({ ...r, reservationOrder: idx + 1 }))
      : prevRes;

  if (nextCounters.length !== prevCounters.length || nextRes.length !== prevRes.length) {
    next = {
      ...next,
      ...(nextCounters.length !== prevCounters.length
        ? { pendingCounterattacks: nextCounters }
        : {}),
      ...(nextRes.length !== prevRes.length
        ? { skillReservations: nextRes }
        : {}),
    };
  }

  return next;
}

export function clampShield(value: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.round(value));
}

export function getUnitShieldInstances(
  unit: CombatUnit
): readonly CombatShieldInstance[] {
  return unit.shieldInstances ?? [];
}

/**
 * Deterministic consumption priority for coexisting shield instances:
 * earliest expiration first (null/permanent last), then oldest creation time,
 * then stable instanceId.
 */
export function sortShieldInstancesForConsumption(
  instances: readonly CombatShieldInstance[]
): CombatShieldInstance[] {
  return [...instances].sort((a, b) => {
    const aExp = a.expiresAtMs ?? Number.POSITIVE_INFINITY;
    const bExp = b.expiresAtMs ?? Number.POSITIVE_INFINITY;
    if (aExp !== bExp) return aExp - bExp;
    if (a.createdAtMs !== b.createdAtMs) return a.createdAtMs - b.createdAtMs;
    return a.instanceId.localeCompare(b.instanceId);
  });
}

export function getUnitActiveShieldTotal(unit: CombatUnit): number {
  const instances = unit.shieldInstances;
  if (!instances || instances.length === 0) {
    return clampShield(unit.currentShield ?? 0);
  }
  let total = 0;
  for (const inst of instances) {
    total += clampShield(inst.remainingAmount);
  }
  return clampShield(total);
}

export function getUnitCurrentShield(unit: CombatUnit): number {
  return getUnitActiveShieldTotal(unit);
}

/**
 * Safe immutable Shield setter on the authoritative CombatSession.
 * Always clamps Shield >= 0 and keeps `shieldInstances` synchronized.
 * Never modifies Max HP or permanent data.
 */
export function setUnitCurrentShield(
  session: CombatSession,
  battleUnitId: string,
  nextShield: number
): CombatSession {
  const clampedShield = clampShield(nextShield);
  const updateList = (units: readonly CombatUnit[]): readonly CombatUnit[] => {
    let changed = false;
    const mapped = units.map((unit) => {
      if (unit.battleUnitId !== battleUnitId) return unit;
      const existingInstances = unit.shieldInstances;
      const currentTotal = getUnitActiveShieldTotal(unit);

      if (clampedShield === 0) {
        const hadInstances = existingInstances && existingInstances.length > 0;
        if (currentTotal === 0 && unit.currentShield === 0 && !hadInstances) {
          return unit;
        }
        changed = true;
        return {
          ...unit,
          currentShield: 0,
          shieldInstances: [],
        };
      }

      if (existingInstances && existingInstances.length > 0) {
        if (clampedShield === currentTotal && unit.currentShield === clampedShield) {
          return unit;
        }
        changed = true;
        if (clampedShield < currentTotal) {
          // Consume instances in deterministic priority order so Damage Engine absorption preserves metadata.
          let toConsume = currentTotal - clampedShield;
          const ordered = sortShieldInstancesForConsumption(existingInstances);
          const remaining: CombatShieldInstance[] = [];
          for (const inst of ordered) {
            const avail = clampShield(inst.remainingAmount);
            if (avail <= 0) continue;
            if (toConsume <= 0) {
              remaining.push(inst);
            } else if (toConsume >= avail) {
              toConsume -= avail;
            } else {
              remaining.push({
                ...inst,
                remainingAmount: avail - toConsume,
              });
              toConsume = 0;
            }
          }
          const synced = remaining.reduce((sum, i) => sum + clampShield(i.remainingAmount), 0);
          return {
            ...unit,
            currentShield: clampedShield === synced ? clampedShield : synced,
            shieldInstances: remaining,
          };
        }
        // Direct positive increase beyond existing instance sum (e.g. legacy test helper).
        const delta = clampedShield - currentTotal;
        const legacyInstance: CombatShieldInstance = {
          instanceId: `${unit.battleUnitId}_shd_direct_${session.simulationTimeMs}`,
          sourceBattleUnitId: unit.battleUnitId,
          sourceSkillId: null,
          sourceEffectKey: `legacy_direct_shield:${unit.battleUnitId}:${session.simulationTimeMs}`,
          initialAmount: delta,
          remainingAmount: delta,
          createdAtMs: session.simulationTimeMs,
          durationMs: null,
          expiresAtMs: null,
          stackingRule: 'STACK',
          refreshRule: 'NONE',
          removable: true,
        };
        return {
          ...unit,
          currentShield: clampedShield,
          shieldInstances: [...existingInstances, legacyInstance],
        };
      }

      if (currentTotal === clampedShield && unit.currentShield === clampedShield) {
        return unit;
      }
      changed = true;
      const synthetic: CombatShieldInstance = {
        instanceId: `${unit.battleUnitId}_shd_direct_${session.simulationTimeMs}`,
        sourceBattleUnitId: unit.battleUnitId,
        sourceSkillId: null,
        sourceEffectKey: `legacy_direct_shield:${unit.battleUnitId}`,
        initialAmount: clampedShield,
        remainingAmount: clampedShield,
        createdAtMs: session.simulationTimeMs,
        durationMs: null,
        expiresAtMs: null,
        stackingRule: 'HIGHEST_VALUE',
        refreshRule: 'REFRESH_DURATION',
        removable: true,
      };
      return {
        ...unit,
        currentShield: clampedShield,
        shieldInstances: [synthetic],
      };
    });
    return changed ? mapped : units;
  };

  const nextPlayers = updateList(session.playerUnits);
  const nextEnemies = updateList(session.enemyUnits);
  if (nextPlayers === session.playerUnits && nextEnemies === session.enemyUnits) {
    return session;
  }

  return {
    ...session,
    playerUnits: nextPlayers,
    enemyUnits: nextEnemies,
  };
}

/**
 * Convenience helper for Developer Debug Mode inspector (100% / 50% / 20% / 0%).
 */
export function setUnitHpRatio(
  session: CombatSession,
  battleUnitId: string,
  ratio: number
): CombatSession {
  const unit = getCombatUnitById(session, battleUnitId);
  if (!unit) return session;
  const clampedRatio = Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 0;
  return setUnitCurrentHp(session, battleUnitId, unit.maxHp * clampedRatio);
}

// =============================================================================
// BATTLE SPEED, PAUSE & LIFECYCLE CONTROLS (NO SIMULATION LOOP)
// =============================================================================

/**
 * Updates session battle speed (x1 or x2) without modifying character SPD stats.
 */
export function setSessionBattleSpeed(
  session: CombatSession,
  speed: BattleSpeedMode
): CombatSession {
  const safeSpeed: BattleSpeedMode = speed === 2 ? 2 : 1;
  if (session.battleSpeed === safeSpeed) return session;
  return {
    ...session,
    battleSpeed: safeSpeed,
  };
}

/**
 * Updates centralized pause flag without introducing independent timers.
 */
export function setSessionPaused(
  session: CombatSession,
  isPaused: boolean
): CombatSession {
  if (session.isPaused === isPaused) return session;
  return {
    ...session,
    isPaused,
  };
}

/**
 * Pure read-only selector returning the authoritative battle control mode ('MANUAL' | 'AUTO').
 */
export function selectBattleControlMode(session: CombatSession): BattleControlMode {
  return session?.battleControlMode === 'AUTO' ? 'AUTO' : 'MANUAL';
}

/**
 * Pure read-only selector returning true when authoritative Auto Battle is active.
 */
export function selectIsAutoBattleEnabled(session: CombatSession): boolean {
  return selectBattleControlMode(session) === 'AUTO';
}

export function abortCombatSession(session: CombatSession): CombatSession {
  if (session.status === 'ABORTED' && session.phase === 'disposed') return session;
  return {
    ...session,
    status: session.battleOutcome ? session.status : 'ABORTED',
    phase: 'disposed',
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

/**
 * Pure helper converting authored cooldown seconds into exact integer simulation ms.
 * Returns 0 when null, undefined, non-finite, or <= 0.
 */
export function normalizeCooldownSecondsToMs(
  seconds: number | null | undefined
): number {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) {
    return 0;
  }
  return Math.round(seconds * 1000);
}

/**
 * Initializes authoritative battle-local skill cooldown state for a fresh CombatSession.
 * Strictly reads existing `initialCooldownSeconds` without mutating skill definitions
 * or save data. Passive internal cooldowns remain owned by `passiveStates`.
 */
export function initializeSessionSkillCooldowns(
  playerUnits: readonly CombatUnit[],
  enemyUnits: readonly CombatUnit[],
  simulationTimeMs = 0
): SkillCooldownStateMap {
  const baseMs = Number.isFinite(simulationTimeMs) && simulationTimeMs >= 0 ? simulationTimeMs : 0;
  const result: Record<string, Record<string, SkillCooldownEntry>> = {};

  for (const unit of [...playerUnits, ...enemyUnits]) {
    for (const slot of ['activeSkill', 'ultimateSkill'] as const) {
      const slotRef = unit.skills[slot];
      if (!slotRef?.available || !slotRef.skillId) continue;
      const skillDef =
        unit.resolvedSkillData?.[slot]?.originalSkill ?? slotRef.definition ?? null;
      if (!skillDef || skillDef.skillType === 'PASSIVE_SKILL' || skillDef.skillType === 'BASIC_ATTACK') {
        continue;
      }
      const initMs = normalizeCooldownSecondsToMs(skillDef.initialCooldownSeconds);
      if (initMs <= 0) continue;
      if (!result[unit.battleUnitId]) {
        result[unit.battleUnitId] = {};
      }
      result[unit.battleUnitId][slotRef.skillId] = {
        battleUnitId: unit.battleUnitId,
        skillId: slotRef.skillId,
        skillSlot: slot,
        readyAtSimulationMs: baseMs + initMs,
        totalDurationMs: initMs,
        startedAtSimulationMs: baseMs,
      };
    }
  }

  return result;
}

/**
 * Pure helper validating reservation entries against a CombatSession's deployed
 * player units, form/resolved skill IDs, ownership, Active/Ultimate-only rule,
 * duplicate prevention, and max reservation capacity.
 * Strictly reuses `validateSkillReservations` from `skillDatabase.ts`.
 */
export function buildReservationValidationContext(
  playerUnits: readonly CombatUnit[]
): {
  readonly teamSlots: TeamFormationSlot[];
  readonly allowedSkillIdsBySlot: Record<string, ReadonlySet<string>>;
  readonly skillsById: Record<string, SkillDefinition>;
} {
  const teamSlots: TeamFormationSlot[] = [];
  const allowedSkillIdsBySlot: Record<string, ReadonlySet<string>> = {};
  const skillsById: Record<string, SkillDefinition> = {};

  for (const unit of playerUnits) {
    teamSlots.push({
      teamSlotId: unit.slotId,
      riderId: unit.riderId,
      formId: unit.formId ?? null,
    });
    const allowed = new Set<string>();
    for (const slot of ['basicAttack', 'activeSkill', 'ultimateSkill', 'passiveSkill'] as const) {
      const slotRef = unit.skills[slot];
      const def = unit.resolvedSkillData?.[slot]?.originalSkill ?? slotRef?.definition ?? null;
      const skillId = slotRef?.skillId ?? def?.skillId ?? null;
      if (slotRef?.available && skillId && def) {
        allowed.add(skillId);
        skillsById[skillId] = def;
      }
    }
    allowedSkillIdsBySlot[unit.slotId] = allowed;
  }

  return { teamSlots, allowedSkillIdsBySlot, skillsById };
}

export function validateReservationsForUnits(
  playerUnits: readonly CombatUnit[],
  entries: readonly SkillReservationEntry[],
  maxReservations: number = DEFAULT_MAX_SKILL_RESERVATIONS
): {
  readonly valid: boolean;
  readonly sanitized: SkillReservationEntry[];
  readonly errors: string[];
} {
  const safeMax =
    typeof maxReservations === 'number' && Number.isFinite(maxReservations) && maxReservations >= 0
      ? Math.floor(maxReservations)
      : DEFAULT_MAX_SKILL_RESERVATIONS;
  const ctx = buildReservationValidationContext(playerUnits);
  // Also preserve lookup of known global skills in case an invalid entry references a Basic/Passive
  const mergedSkillsById: Record<string, SkillDefinition> = { ...ctx.skillsById };
  for (const entry of entries) {
    if (entry?.skillId && !mergedSkillsById[entry.skillId]) {
      const globalDef = getSkillById(entry.skillId);
      if (globalDef) mergedSkillsById[entry.skillId] = globalDef;
    }
  }
  return validateSkillReservations(
    entries,
    ctx.teamSlots,
    safeMax,
    mergedSkillsById,
    ctx.allowedSkillIdsBySlot
  );
}

// =============================================================================
// TARGETING INTEGRATION NOTE (PHASE 04.3.3-A)
// =============================================================================
// Legacy Front-First `selectNormalTarget` / `selectNormalTargetFromUnits`
// have been replaced by the single centralized Weighted Dynamic Target Resolver
// in `src/combat/targeting/targetResolver.ts` (`resolveTarget`,
// `previewSideTargetProbabilities`, `validateLockedTargetAtHitTime`).

function deriveSessionTargetingSeed(sessionId: string): number {
  let hash = 2166136261 >>> 0;
  for (let i = 0; i < sessionId.length; i += 1) {
    hash ^= sessionId.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash || TARGETING_CONFIG.defaultSeed;
}

// =============================================================================
// HSR-INSPIRED ACTION ORDER READ-ONLY SELECTOR
// =============================================================================

/**
 * Derives a read-only Action Order preview directly from authoritative CombatSession.
 *  - Excludes defeated units
 *  - Never maintains an independent UI timer
 *  - Deterministic ordering:
 *      1) Current executing action first (if any)
 *      2) Earliest readiness (smallest remainingSeconds)
 *      3) Higher effectiveStats.speed
 *      4) Stable battleUnitId
 */
export function selectActionOrder(session: CombatSession): ActionOrderEntry[] {
  const currentActorId = session.actionController.currentAction?.actorBattleUnitId ?? null;
  const eligible = getAllCombatUnits(session).filter(isUnitEligibleForAction);

  const sorted = [...eligible].sort((a, b) => {
    const aCurrent = currentActorId !== null && a.battleUnitId === currentActorId;
    const bCurrent = currentActorId !== null && b.battleUnitId === currentActorId;
    if (aCurrent !== bCurrent) return aCurrent ? -1 : 1;

    const deltaRemaining = a.actionTimer.remainingSeconds - b.actionTimer.remainingSeconds;
    if (Math.abs(deltaRemaining) > COMBAT_TIMING_CONFIG.readinessEpsilon) {
      return deltaRemaining;
    }

    const deltaSpd = b.effectiveStats.speed - a.effectiveStats.speed;
    if (deltaSpd !== 0) {
      return deltaSpd;
    }

    return a.battleUnitId.localeCompare(b.battleUnitId);
  });

  return sorted.map((unit) => ({
    battleUnitId: unit.battleUnitId,
    side: unit.side,
    displayName: unit.displayName,
    position: unit.position,
    slotId: unit.slotId,
    portraitAsset: unit.assets.portrait ?? unit.assets.fullArt ?? null,
    accentColor: unit.assets.accentColor ?? null,
    remainingSeconds: unit.actionTimer.remainingSeconds,
    intervalSeconds: unit.actionTimer.intervalSeconds,
    isCurrentAction: currentActorId !== null && unit.battleUnitId === currentActorId,
    isReady: unit.actionTimer.isReady,
  }));
}

// =============================================================================
// COMBAT SESSION INITIALIZATION (FROM BATTLE ENTRY SNAPSHOT)
// =============================================================================

export interface InitializeCombatSessionOptions {
  /** Authoritative roster for strict ownership & unlock verification. */
  roster?: PlayerRosterSaveData;
  /** Optional custom forms registry for isolated unit tests. */
  forms?: readonly RiderFormDefinition[];
  /** Optional explicit identity map override for isolated unit tests. */
  identityMap?: Readonly<Record<string, string>>;
  /** Optional custom enemy encounter definitions (defaults to Stage 1-1 dev fixture). */
  enemies?: readonly EnemyEncounterDefinition[];
  /** Explicit flag marking isolated dev/prototype sessions. */
  isDevFixtureSession?: boolean;
  /** Optional override for stage metadata. */
  stageCode?: string;
  stageName?: string;
  waveCurrent?: number;
  waveTotal?: number;
  /** Optional deterministic seed for the dedicated TARGET_SELECTION_RNG stream. */
  targetingSeed?: number;
  /** Optional inventory snapshot for resolving standard Equipment stats & sets when snapshot omits resolvedStats. */
  inventory?: Pick<PlayerInventoryState, 'equipmentInstances'> | null;
  /** Phase 04.5-B optional pre-battle reservation entries imported & validated at battle entry. */
  initialReservations?: readonly SkillReservationEntry[];
  /** Phase 04.5-B optional max reservation capacity override (defaults to DEFAULT_MAX_SKILL_RESERVATIONS = 3). */
  maxSkillReservations?: number;
  /** Phase 05.2: Optional ordered enemy waves (including wave 1, or remaining waves after `enemies`). */
  waves?: readonly CombatWaveRuntimeDefinition[];
  /** Phase 05.2: Explicit wave transition duration override (ms). */
  waveTransitionDurationMs?: number;
}

const VALID_PLAYER_SLOTS = new Set<string>(TEAM_POSITIONS);
const VALID_ENEMY_SLOTS = new Set<string>(ENEMY_SLOT_ORDER);

function buildErrorSession(
  sessionId: string,
  snapshot: BattleEntrySnapshot | null,
  diagnostics: CombatDiagnostic[],
  isDevFixtureSession: boolean,
  stageMeta: { stageCode: string; stageName: string; waveCurrent: number; waveTotal: number }
): CombatSession {
  return {
    sessionId,
    stageId: snapshot?.stageId ?? BURNING_CHURCH_STAGE.stageId,
    stageCode: stageMeta.stageCode,
    stageName: stageMeta.stageName,
    waveCurrent: stageMeta.waveCurrent,
    waveTotal: stageMeta.waveTotal,
    presetId: snapshot?.presetId ?? null,
    presetName: snapshot?.presetName ?? null,
    createdAt: Date.now(),
    status: 'ERROR',
    phase: 'disposed',
    elapsedSimulationTime: 0,
    simulationTimeMs: 0,
    openingRemainingMs: 0,
    openingCompleted: false,
    battleOutcome: null,
    terminalAtMs: null,
    battleSpeed: 1,
    isPaused: true,
    battleControlMode: 'MANUAL',
    actionController: {
      currentAction: null,
      isActionLocked: false,
    },
    activeAction: null,
    actionSequence: 0,
    eventSequence: 0,
    targetingSeed: TARGETING_CONFIG.defaultSeed,
    targetingRngState: deriveTargetingStreamSeed(TARGETING_CONFIG.defaultSeed),
    playerUnits: [],
    enemyUnits: [],
    events: [],
    diagnostics,
    isDevFixtureSession,
  };
}

export interface BuildEnemyCombatUnitsResult {
  readonly enemyUnits: CombatUnit[];
  readonly diagnostics: CombatDiagnostic[];
}

/**
 * Builds validated enemy CombatUnits for an initial or subsequent wave.
 * Incorporates `waveNumber` and `ordinalOffset` into each `battleUnitId` so
 * units across different waves never collide in cooldown, targeting, or callback maps.
 */
export function buildEnemyCombatUnits(
  sessionId: string,
  enemyDefinitions: readonly EnemyEncounterDefinition[],
  waveNumber: number,
  ordinalOffset = 0,
  externalDiagnostics?: CombatDiagnostic[]
): BuildEnemyCombatUnitsResult {
  const diagnostics = externalDiagnostics ?? [];
  const enemyUnits: CombatUnit[] = [];
  const seenEnemySlots = new Set<string>();
  const safeWaveNumber = Number.isFinite(waveNumber) && waveNumber >= 1 ? Math.floor(waveNumber) : 1;

  enemyDefinitions.forEach((enemy, index) => {
    const slotId = enemy.slotId;
    if (!VALID_ENEMY_SLOTS.has(slotId)) {
      diagnostics.push({
        severity: 'error',
        code: 'INVALID_POSITION',
        slotId,
        message: `Enemy "${enemy.displayName}": Invalid enemy slot "${String(slotId)}".`,
      });
      return;
    }

    if (seenEnemySlots.has(slotId)) {
      diagnostics.push({
        severity: 'error',
        code: 'DUPLICATE_POSITION',
        slotId,
        message: `Wave ${safeWaveNumber}: Duplicate enemy formation slot "${slotId}".`,
      });
      return;
    }
    seenEnemySlots.add(slotId);

    const statDiagnostics = validateCombatStats(
      enemy.baseStats,
      `Enemy ${slotId} (${enemy.displayName})`,
      slotId
    );
    diagnostics.push(...statDiagnostics);
    if (statDiagnostics.some((d) => d.severity === 'error')) {
      return;
    }

    const actionTimer = createInitialActionTimer(enemy.baseStats.speed);
    const actionTiming = createInitialActionTiming(enemy.baseStats.speed);
    if (!actionTimer || !actionTiming) {
      diagnostics.push({
        severity: 'error',
        code: 'INVALID_SPD',
        slotId,
        message: `Enemy ${slotId} (${enemy.displayName}): Failed to initialize action timing for SPD ${enemy.baseStats.speed}.`,
      });
      return;
    }

    const baseStats = cloneCombatStats(enemy.baseStats);
    const effectiveStats = cloneCombatStats(enemy.baseStats);
    const maxHp = Math.max(1, Math.round(baseStats.hp));
    const ordinal = ordinalOffset + safeWaveNumber * 10 + index + 1;
    const battleUnitId = createBattleUnitId(sessionId, 'enemy', slotId, ordinal);

    const skills: CombatSkillReferences = {
      basicAttack: buildSkillSlotRef(
        'basicAttack',
        enemy.skillIds.basicAttack,
        undefined,
        enemy.displayName,
        slotId,
        diagnostics,
        true
      ),
      activeSkill: buildSkillSlotRef(
        'activeSkill',
        enemy.skillIds.activeSkill,
        undefined,
        enemy.displayName,
        slotId,
        diagnostics,
        true
      ),
      ultimateSkill: buildSkillSlotRef(
        'ultimateSkill',
        enemy.skillIds.ultimateSkill,
        undefined,
        enemy.displayName,
        slotId,
        diagnostics,
        true
      ),
      passiveSkill: buildSkillSlotRef(
        'passiveSkill',
        enemy.skillIds.passiveSkill,
        undefined,
        enemy.displayName,
        slotId,
        diagnostics,
        true
      ),
    };

    const resolvedSkillEntries: Partial<Record<SkillSlotKey, ResolvedSkillData>> = {};
    for (const slotKey of [
      'basicAttack',
      'activeSkill',
      'ultimateSkill',
      'passiveSkill',
    ] as const) {
      const slotDef = skills[slotKey].definition;
      if (slotDef && getMonsterSkillById(slotDef.skillId)) {
        resolvedSkillEntries[slotKey] = buildResolvedMonsterSkill(slotDef, slotKey);
      }
    }
    const resolvedSkillData =
      Object.keys(resolvedSkillEntries).length > 0
        ? Object.freeze(resolvedSkillEntries)
        : undefined;

    const resolvedElement = enemy.element ?? null;
    const resolvedAttribute = enemy.attribute ?? undefined;

    enemyUnits.push({
      battleUnitId,
      riderId: enemy.enemyId,
      displayName: enemy.displayName,
      side: 'enemy',
      position: getCombatPositionForSlot(slotId),
      slotId,
      level: enemy.level,
      attribute: resolvedAttribute,
      element: resolvedElement,
      classId: enemy.classId,
      baseStats,
      effectiveStats,
      maxHp,
      currentHp: maxHp,
      currentShield: 0,
      lifeState: 'alive',
      actionTimer,
      actionTiming,
      skills,
      resolvedSkillData,
      statusEffects: [],
      assets: {
        battleSprite: enemy.battleSpriteAsset ?? null,
        portrait: enemy.portraitAsset ?? null,
        fullArt: null,
        silhouetteVariant: enemy.silhouetteVariant,
        accentColor: enemy.accentColor,
      },
      aiPersonality: enemy.aiPersonality,
      isBoss: Boolean(enemy.isBoss),
      bossTitle: enemy.bossTitle,
      bossPhases: enemy.bossPhases ? [...enemy.bossPhases] : undefined,
      isTemporaryFixture: enemy.isTemporaryFixture,
    });
  });

  enemyUnits.sort(
    (a, b) =>
      ENEMY_SLOT_ORDER.indexOf(a.slotId as 'E1' | 'E2' | 'E3') -
      ENEMY_SLOT_ORDER.indexOf(b.slotId as 'E1' | 'E2' | 'E3')
  );

  return { enemyUnits, diagnostics };
}

/**
 * Resolves an immutable BattleEntrySnapshot into a fresh, isolated CombatSession.
 *
 * Strictly validates:
 *  - Team size (1..3)
 *  - Formation slot positions (no duplicates, no fake units in empty slots)
 *  - Rider definition existence
 *  - Ownership (when roster is provided and session is not an isolated dev fixture)
 *  - Selected Form validity & unlock state
 *  - Canonical Rider identity uniqueness
 *  - Required combat statistics (HP > 0 finite, SPD > 0 finite, others >= 0 finite)
 *  - Skill references (explicit missing status)
 *  - Artwork references (safe placeholder fallback with warning)
 */
export function initializeCombatSessionFromSnapshot(
  snapshot: BattleEntrySnapshot | null,
  options?: InitializeCombatSessionOptions
): CombatSession {
  const forms = options?.forms ?? RIDER_FORMS;
  const isDevFixtureSession = Boolean(options?.isDevFixtureSession);
  const stageMeta = {
    stageCode: options?.stageCode ?? BURNING_CHURCH_STAGE.stageCode,
    stageName: options?.stageName ?? BURNING_CHURCH_STAGE.stageName,
    waveCurrent: options?.waveCurrent ?? BURNING_CHURCH_STAGE.waveCurrent,
    waveTotal: options?.waveTotal ?? BURNING_CHURCH_STAGE.waveTotal,
  };
  const sessionId = createBattleSessionId(snapshot?.stageId ?? BURNING_CHURCH_STAGE.stageId);
  const diagnostics: CombatDiagnostic[] = [];

  if (!snapshot || !Array.isArray(snapshot.members)) {
    diagnostics.push({
      severity: 'error',
      code: 'EMPTY_TEAM',
      message: 'Battle Entry Snapshot is missing or invalid.',
    });
    return buildErrorSession(sessionId, snapshot, diagnostics, isDevFixtureSession, stageMeta);
  }

  if (snapshot.members.length < MIN_BATTLE_TEAM_SIZE) {
    diagnostics.push({
      severity: 'error',
      code: 'EMPTY_TEAM',
      message: 'At least 1 valid Rider is required to initialize combat.',
    });
  }

  if (snapshot.members.length > MAX_TEAM_SIZE) {
    diagnostics.push({
      severity: 'error',
      code: 'TOO_MANY_MEMBERS',
      message: `Maximum ${MAX_TEAM_SIZE} player Riders allowed in combat.`,
    });
  }

  const seenPlayerSlots = new Set<string>();
  const seenIdentities = new Map<string, BattleSlotId>();
  const playerUnits: CombatUnit[] = [];

  snapshot.members.forEach((member, idx) => {
    const slotId = member.teamSlotId;
    if (!VALID_PLAYER_SLOTS.has(slotId)) {
      diagnostics.push({
        severity: 'error',
        code: 'INVALID_POSITION',
        slotId,
        message: `Invalid player formation position "${String(slotId)}".`,
      });
      return;
    }

    if (seenPlayerSlots.has(slotId)) {
      diagnostics.push({
        severity: 'error',
        code: 'DUPLICATE_POSITION',
        slotId,
        message: `Duplicate player unit assigned to position ${slotId}.`,
      });
      return;
    }
    seenPlayerSlots.add(slotId);

    const rider = getRiderById(member.riderId);
    if (!rider) {
      diagnostics.push({
        severity: 'error',
        code: 'INVALID_RIDER',
        slotId,
        message: `${slotId}: Rider reference "${member.riderId}" does not exist.`,
      });
      return;
    }

    if (options?.roster && !isDevFixtureSession && !isRiderOwned(rider.id, options.roster)) {
      diagnostics.push({
        severity: 'error',
        code: 'UNOWNED_RIDER',
        slotId,
        message: `${slotId}: ${rider.name} is not owned by the player.`,
      });
      return;
    }

    if (member.formId) {
      const explicitForm = forms.find(
        (f) => f.formId === member.formId && f.parentRiderId === rider.id
      );
      if (!explicitForm) {
        diagnostics.push({
          severity: 'error',
          code: 'INVALID_FORM',
          slotId,
          message: `${slotId}: Form "${member.formId}" is invalid for ${rider.name}.`,
        });
        return;
      }
      if (
        options?.roster &&
        !isDevFixtureSession &&
        !isFormUnlockedForPlayer(explicitForm, options.roster)
      ) {
        diagnostics.push({
          severity: 'error',
          code: 'LOCKED_FORM',
          slotId,
          message: `${slotId}: Form "${explicitForm.formName}" is locked.`,
        });
        return;
      }
    }

    const identityId = resolveRiderIdentityId(rider.id, forms, options?.identityMap);
    const conflictSlot = seenIdentities.get(identityId);
    if (conflictSlot) {
      diagnostics.push({
        severity: 'error',
        code: 'DUPLICATE_IDENTITY',
        slotId,
        message: `${slotId}: ${rider.name} shares canonical identity "${identityId}" with ${conflictSlot}.`,
      });
      return;
    }
    seenIdentities.set(identityId, slotId);

    const resolvedForm = resolveMemberForm(rider.id, member.formId, forms);
    const effectiveTraits = resolvedForm
      ? resolveEffectiveFormTraits(rider, resolvedForm)
      : {
          attribute: rider.attribute,
          element: rider.attribute,
          riderClass: rider.class,
          fullArt: rider.assets.fullArt,
          portrait: rider.assets.portrait,
        };

    // Resolve progression record & Final Character Stats using the centralized calculator.
    // When the snapshot carries explicit resolvedStats (immutable battle entry or isolated
    // test override), clone them directly so active combat stays isolated from external edits.
    const progressionRiderId = resolveProgressionRiderId(rider.id, resolvedForm, forms);
    const rosterRecord = options?.roster?.ownedRiders?.[progressionRiderId];
    const resolvedLevel = Number.isFinite(member.level) && member.level >= 1
      ? member.level
      : rosterRecord?.level ?? 1;
    const resolvedLimitBreakStage =
      typeof member.limitBreakStage === 'number' && Number.isFinite(member.limitBreakStage)
        ? member.limitBreakStage
        : rosterRecord?.limitBreakStage ?? 0;
    const resolvedStarLevel = normalizeStarLevelValue(
      member.starLevel !== undefined ? member.starLevel : rosterRecord?.starLevel
    );
    const awakeningAbilityIds = resolveEligibleAwakeningAbilitiesForBattle(
      identityId,
      resolvedStarLevel,
      resolvedForm?.formId ?? null
    ).map((a) => a.awakeningId);
    const equipmentOwner =
      options?.inventory && options?.roster
        ? resolveEquipmentLoadoutOwner(rider.id, resolvedForm?.formId ?? null)
        : null;
    const equipmentLoadout =
      options?.inventory && options?.roster
        ? getRiderEquipmentLoadout(options.roster, rider.id, resolvedForm?.formId ?? null)
        : null;
    const statCalcResult = member.resolvedStats
      ? null
      : calculateCharacterStats(rider, {
          form: resolvedForm,
          level: resolvedLevel,
          limitBreakStage: resolvedLimitBreakStage,
          originalRarity: member.originalRarity ?? rider.rarity,
          currentRarity:
            member.currentRarity ??
            rosterRecord?.currentRarity ??
            member.originalRarity ??
            rider.rarity,
          starLevel: resolvedStarLevel,
          equipmentLoadout,
          inventory: options?.inventory ?? null,
          collectibleId: equipmentOwner?.collectibleId ?? progressionRiderId,
        });
    const statSource = member.resolvedStats ?? statCalcResult!.finalStats;
    const statDiagnostics = validateCombatStats(statSource, `${slotId} (${rider.name})`, slotId);
    diagnostics.push(...statDiagnostics);
    if (statDiagnostics.some((d) => d.severity === 'error')) {
      return;
    }

    const baseStats = cloneCombatStats(statSource);
    const effectiveStats = cloneCombatStats(baseStats);
    const maxHp = Math.round(baseStats.hp);
    const actionTiming = createInitialActionTiming(effectiveStats.speed);
    const actionTimer = actionTiming
      ? deriveActionTimerFromTiming(actionTiming, 0)
      : null;
    if (!actionTiming || !actionTimer) {
      diagnostics.push({
        severity: 'error',
        code: 'INVALID_SPD',
        slotId,
        message: `${slotId} (${rider.name}): Failed to calculate Action Interval from SPD ${effectiveStats.speed}.`,
      });
      return;
    }

    const skillDefs = resolveRiderSkills(rider, resolvedForm);
    const battleUnitId = createBattleUnitId(sessionId, 'player', slotId, idx + 1);

    const skills: CombatSkillReferences = {
      basicAttack: buildSkillSlotRef(
        'basicAttack',
        member.skillIds?.basicAttack ?? skillDefs.basicAttack?.skillId ?? rider.skills.basicAttack,
        skillDefs.basicAttack,
        rider.name,
        slotId,
        diagnostics,
        false
      ),
      activeSkill: buildSkillSlotRef(
        'activeSkill',
        member.skillIds?.activeSkill ?? skillDefs.activeSkill?.skillId ?? rider.skills.activeSkill,
        skillDefs.activeSkill,
        rider.name,
        slotId,
        diagnostics,
        false
      ),
      ultimateSkill: buildSkillSlotRef(
        'ultimateSkill',
        member.skillIds?.ultimateSkill ?? skillDefs.ultimateSkill?.skillId ?? rider.skills.ultimateSkill,
        skillDefs.ultimateSkill,
        rider.name,
        slotId,
        diagnostics,
        false
      ),
      passiveSkill: buildSkillSlotRef(
        'passiveSkill',
        member.skillIds?.passiveSkill ?? skillDefs.passiveSkill?.skillId ?? rider.skills.passiveSkill,
        skillDefs.passiveSkill,
        rider.name,
        slotId,
        diagnostics,
        false
      ),
    };

    const resolvedSprite =
      member.battleSpriteAsset ??
      resolveRiderBattleSprite(rider.id, resolvedForm?.formId ?? null, 'idle')?.assetPath ??
      null;
    const resolvedFullArt = member.fullArtAsset ?? effectiveTraits.fullArt ?? null;
    const resolvedPortrait = member.portraitAsset ?? effectiveTraits.portrait ?? resolvedFullArt;

    if (!resolvedSprite) {
      diagnostics.push({
        severity: 'warning',
        code: 'MISSING_ASSET',
        slotId,
        battleUnitId,
        message: `${slotId} (${rider.name}): Missing Battle Chibi sprite; placeholder will be used.`,
      });
    }
    if (!resolvedPortrait) {
      diagnostics.push({
        severity: 'warning',
        code: 'MISSING_ASSET',
        slotId,
        battleUnitId,
        message: `${slotId} (${rider.name}): Missing portrait artwork; placeholder will be used.`,
      });
    }

    const normalizeSlotLevel = (val: unknown): number =>
      typeof val === 'number' && Number.isFinite(val) && val >= 1
        ? Math.min(10, Math.floor(val))
        : 1;
    const resolvedSkillLevels: Readonly<Partial<Record<SkillSlotKey, number>>> = Object.freeze({
      basicAttack: normalizeSlotLevel(member.skillLevels?.basicAttack ?? rosterRecord?.skillLevels?.basicAttack),
      activeSkill: normalizeSlotLevel(member.skillLevels?.activeSkill ?? rosterRecord?.skillLevels?.activeSkill),
      ultimateSkill: normalizeSlotLevel(member.skillLevels?.ultimateSkill ?? rosterRecord?.skillLevels?.ultimateSkill),
      passiveSkill: normalizeSlotLevel(member.skillLevels?.passiveSkill ?? rosterRecord?.skillLevels?.passiveSkill),
    });
    const unlockedAwakeningIds: readonly string[] =
      member.unlockedAwakeningIds !== undefined
        ? Object.freeze([...member.unlockedAwakeningIds])
        : Object.freeze(
            getAwakeningAbilitiesForRider(
              equipmentOwner?.collectibleId ?? progressionRiderId,
              undefined,
              resolvedForm?.formId ?? null
            )
              .filter((def) => def.requiredStar <= resolvedStarLevel)
              .slice()
              .sort((a, b) => a.requiredStar - b.requiredStar || a.awakeningTier - b.awakeningTier)
              .map((def) => def.awakeningId)
          );
    const equippedItemIds: Readonly<Partial<Record<EquipmentSlot, string | null>>> | undefined =
      member.equippedItemIds !== undefined
        ? Object.freeze({ ...member.equippedItemIds })
        : equipmentLoadout
          ? Object.freeze({
              weapon: equipmentLoadout.weapon ?? null,
              armor: equipmentLoadout.armor ?? null,
              accessory: equipmentLoadout.accessory ?? null,
              boots: equipmentLoadout.boots ?? null,
            })
          : undefined;
    const activeEquipmentSetIds: readonly string[] | undefined =
      member.activeEquipmentSetIds !== undefined
        ? Object.freeze([...member.activeEquipmentSetIds])
        : statCalcResult?.layers.equipmentSetResolution
          ? Object.freeze(
              statCalcResult.layers.equipmentSetResolution.activeSets.map((s) => s.setId)
            )
          : undefined;
    const equipmentSetCombatModifiers = Object.freeze({
      defIgnore:
        member.equipmentSetCombatModifiers?.defIgnore ??
        statCalcResult?.layers.equipmentSetCombatModifiers.defIgnore ??
        0,
      lifesteal:
        member.equipmentSetCombatModifiers?.lifesteal ??
        statCalcResult?.layers.equipmentSetCombatModifiers.lifesteal ??
        0,
    });
    const resolvedSkillData: Readonly<Partial<Record<SkillSlotKey, ResolvedSkillData>>> = Object.freeze({
      basicAttack:
        resolveSkill(rider.id, 'basicAttack', {
          formId: resolvedForm?.formId ?? null,
          starLevel: resolvedStarLevel,
          skillLevel: resolvedSkillLevels.basicAttack ?? 1,
          gameMode: 'pve',
        }) ?? undefined,
      activeSkill:
        resolveSkill(rider.id, 'activeSkill', {
          formId: resolvedForm?.formId ?? null,
          starLevel: resolvedStarLevel,
          skillLevel: resolvedSkillLevels.activeSkill ?? 1,
          gameMode: 'pve',
        }) ?? undefined,
      ultimateSkill:
        resolveSkill(rider.id, 'ultimateSkill', {
          formId: resolvedForm?.formId ?? null,
          starLevel: resolvedStarLevel,
          skillLevel: resolvedSkillLevels.ultimateSkill ?? 1,
          gameMode: 'pve',
        }) ?? undefined,
      passiveSkill:
        resolveSkill(rider.id, 'passiveSkill', {
          formId: resolvedForm?.formId ?? null,
          starLevel: resolvedStarLevel,
          skillLevel: resolvedSkillLevels.passiveSkill ?? 1,
          gameMode: 'pve',
        }) ?? undefined,
    });

    const resolvedCardSnapshot =
      member.signatureCardSnapshot !== undefined
        ? member.signatureCardSnapshot
        : statCalcResult?.layers.signatureCardEffect
          ? Object.freeze({
              instanceId: statCalcResult.layers.signatureCardEffect.instanceId,
              cardId: statCalcResult.layers.signatureCardEffect.cardId,
              level: statCalcResult.layers.signatureCardEffect.level,
              rank: statCalcResult.layers.signatureCardEffect.rank,
              isSignatureActive: statCalcResult.layers.signatureCardEffect.isSignatureActive,
              basicAttackDmgPercent:
                statCalcResult.layers.signatureCardEffect.totalModifiers.basicAttackDmgPercent ?? 0,
              lowHpDmgReductionPercent:
                statCalcResult.layers.signatureCardEffect.totalModifiers.lowHpDmgReductionPercent ?? 0,
              highHpTargetDmgPercent:
                statCalcResult.layers.signatureCardEffect.totalModifiers.highHpTargetDmgPercent ?? 0,
              risingForceActiveDmgPercent:
                statCalcResult.layers.signatureCardEffect.totalModifiers.risingForceActiveDmgPercent ?? 0,
              highHpDmgReductionPercent:
                statCalcResult.layers.signatureCardEffect.totalModifiers.highHpDmgReductionPercent ?? 0,
              onDamagedDefUpPercent:
                statCalcResult.layers.signatureCardEffect.totalModifiers.onDamagedDefUpPercent ?? 0,
              lowHpOutgoingHealPercent:
                statCalcResult.layers.signatureCardEffect.totalModifiers.lowHpOutgoingHealPercent ?? 0,
              tacticalLinkAllyDefUpPercent:
                statCalcResult.layers.signatureCardEffect.totalModifiers.tacticalLinkAllyDefUpPercent ?? 0,
              lowHpTargetDmgPercent:
                statCalcResult.layers.signatureCardEffect.totalModifiers.lowHpTargetDmgPercent ?? 0,
              firstAttackDmgReductionPercent:
                statCalcResult.layers.signatureCardEffect.totalModifiers.firstAttackDmgReductionPercent ?? 0,
              activeSkillSelfDefUpPercent:
                statCalcResult.layers.signatureCardEffect.totalModifiers.activeSkillSelfDefUpPercent ?? 0,
              lowHpHealAllyDefUpPercent:
                statCalcResult.layers.signatureCardEffect.totalModifiers.lowHpHealAllyDefUpPercent ?? 0,
              battleSymphonyAllyAtkUpPercent:
                statCalcResult.layers.signatureCardEffect.totalModifiers.battleSymphonyAllyAtkUpPercent ?? 0,
            })
          : null;
    const sacredProtectionPct = resolvedCardSnapshot?.firstAttackDmgReductionPercent ?? 0;
    const initialStatuses: CombatStatusEffect[] =
      sacredProtectionPct > 0
        ? [
            {
              instanceId: `card_sp_${battleUnitId}`,
              statusId: 'CARD_SACRED_PROTECTION',
              sourceBattleUnitId: battleUnitId,
              targetBattleUnitId: battleUnitId,
              sourceEffectKey: `card_sacred_protection:init:${battleUnitId}`,
              displayName: 'Sacred Protection',
              description: `Reduces incoming damage from the first enemy attack by ${sacredProtectionPct}%.`,
              category: 'BUFF',
              effectKind: 'STAT_MODIFIER',
              modifierStat: null,
              modifierUnit: 'PERCENT_POINTS',
              magnitude: sacredProtectionPct,
              durationMode: 'BATTLE_LONG',
              remainingDurationSeconds: null,
              durationMs: null,
              remainingActions: null,
              stacks: 1,
              maxStacks: 1,
              stackingRule: 'UNIQUE',
              refreshRule: 'REFRESH_DURATION',
              removable: false,
              appliedAtMs: 0,
              metadata: {
                sourceCardId: resolvedCardSnapshot?.cardId ?? 'card_ssr_gen_def_001',
                available: true,
                activeActionId: '',
              },
            },
          ]
        : [];

    playerUnits.push({
      battleUnitId,
      riderId: rider.id,
      riderIdentityId: identityId,
      formId: resolvedForm?.formId ?? null,
      formName: resolvedForm?.formName ?? rider.baseForm,
      displayName: rider.name,
      side: 'player',
      position: getCombatPositionForSlot(slotId),
      slotId,
      level: resolvedLevel,
      limitBreakStage: resolvedLimitBreakStage,
      starLevel: resolvedStarLevel,
      skillLevels: resolvedSkillLevels,
      awakeningAbilityIds,
      unlockedAwakeningIds,
      equippedItemIds,
      activeEquipmentSetIds,
      equipmentSetCombatModifiers,
      signatureCardSnapshot: resolvedCardSnapshot,
      resolvedSkillData,
      attribute: effectiveTraits.attribute,
      element: effectiveTraits.attribute,
      classId: effectiveTraits.riderClass,
      baseStats,
      effectiveStats,
      maxHp,
      currentHp: maxHp,
      currentShield: 0,
      lifeState: 'alive',
      actionTimer,
      actionTiming,
      skills,
      statusEffects: initialStatuses,
      assets: {
        battleSprite: resolvedSprite,
        portrait: resolvedPortrait ?? getRiderAssetOrFallback(null),
        fullArt: resolvedFullArt,
      },
      isTemporaryFixture: isDevFixtureSession,
    });
  });

  // Sort player units deterministically in canonical slot order (never forces Front)
  playerUnits.sort(
    (a, b) => PLAYER_SLOT_ORDER.indexOf(a.slotId as 'P1' | 'P2' | 'P3') -
      PLAYER_SLOT_ORDER.indexOf(b.slotId as 'P1' | 'P2' | 'P3')
  );

  // Initialize enemy Villain Rider Combat Units (same CombatUnit architecture)
  const waveList = options?.waves && options.waves.length > 0 ? options.waves : null;
  const firstWave = waveList ? waveList[0] : null;
  const remainingWaves: readonly CombatWaveRuntimeDefinition[] = waveList
    ? waveList.slice(1)
    : [];
  const enemyDefinitions = options?.enemies ?? firstWave?.enemies ?? STAGE_1_1_DEV_ENEMY_FIXTURE;
  const initialWaveNumber = options?.waveCurrent ?? firstWave?.waveNumber ?? stageMeta.waveCurrent;
  const resolvedWaveTotal = waveList ? waveList.length : stageMeta.waveTotal;
  const resolvedStageMeta = {
    ...stageMeta,
    waveCurrent: initialWaveNumber,
    waveTotal: resolvedWaveTotal,
  };
  const enemyBuild = buildEnemyCombatUnits(
    sessionId,
    enemyDefinitions,
    initialWaveNumber,
    0,
    diagnostics
  );
  const enemyUnits = enemyBuild.enemyUnits;

  const hasErrors = diagnostics.some((d) => d.severity === 'error');
  if (hasErrors) {
    return buildErrorSession(sessionId, snapshot, diagnostics, isDevFixtureSession, resolvedStageMeta);
  }

  const resolvedTargetingSeed =
    options?.targetingSeed !== undefined
      ? normalizeSeed(options.targetingSeed)
      : deriveSessionTargetingSeed(sessionId);

  const maxSkillReservations =
    typeof options?.maxSkillReservations === 'number' &&
    Number.isFinite(options.maxSkillReservations) &&
    options.maxSkillReservations >= 0
      ? Math.floor(options.maxSkillReservations)
      : DEFAULT_MAX_SKILL_RESERVATIONS;
  const initialReservations =
    options?.initialReservations && options.initialReservations.length > 0
      ? validateReservationsForUnits(
          playerUnits,
          options.initialReservations,
          maxSkillReservations
        ).sanitized
      : [];

  return {
    sessionId,
    stageId: snapshot.stageId,
    stageCode: resolvedStageMeta.stageCode,
    stageName: resolvedStageMeta.stageName,
    waveCurrent: resolvedStageMeta.waveCurrent,
    waveTotal: resolvedStageMeta.waveTotal,
    presetId: snapshot.presetId,
    presetName: snapshot.presetName,
    createdAt: Date.now(),
    status: 'READY',
    phase: 'initializing',
    elapsedSimulationTime: 0,
    simulationTimeMs: 0,
    openingRemainingMs: COMBAT_TIMING_CONFIG.openingDurationMs,
    openingCompleted: false,
    battleOutcome: null,
    terminalAtMs: null,
    battleSpeed: 1,
    isPaused: false,
    battleControlMode: 'MANUAL',
    actionController: {
      currentAction: null,
      isActionLocked: false,
    },
    activeAction: null,
    actionSequence: 0,
    eventSequence: 0,
    targetingSeed: resolvedTargetingSeed,
    targetingRngState: deriveTargetingStreamSeed(resolvedTargetingSeed),
    statusRngState: ((resolvedTargetingSeed ^ 0x51a7b3cd) >>> 0) || 1,
    statusInstanceSequence: 0,
    consumedStatusTickKeys: [],
    passiveInitialized: false,
    passiveSubscriptions: [],
    passiveStates: {},
    passiveStacks: {},
    passiveRngState: ((resolvedTargetingSeed ^ 0x2c9f1a77) >>> 0) || 1,
    consumedPassiveEventKeys: [],
    pendingCounterattacks: [],
    passiveChainMaxDepth: 8,
    passiveChainMaxEvents: 32,
    equipmentLifestealAccumulators: {},
    skillCooldowns: initializeSessionSkillCooldowns(playerUnits, enemyUnits, 0),
    skillReservations: initialReservations,
    maxSkillReservations,
    playerUnits,
    enemyUnits,
    remainingWaves,
    currentWaveIndex: 0,
    currentWaveIsBoss: Boolean(firstWave?.isBossWave || enemyUnits.some((u) => u.isBoss)),
    waveTransitionState: 'IDLE',
    waveTransitionRemainingMs: 0,
    waveTransitionDurationMs:
      options?.waveTransitionDurationMs ?? COMBAT_TIMING_CONFIG.waveTransitionDurationMs,
    waveTransitionCompletedLabel: null,
    waveTransitionNextLabel: null,
    waveTransitionNonce: 0,
    defeatedWaveEnemyHistory: [],
    bossPhaseTriggeredKeys: [],
    events: [],
    diagnostics,
    isDevFixtureSession,
  };
}

/**
 * Builds an isolated DEV-ONLY prototype BattleEntrySnapshot (never modifies player saves).
 * Used exclusively when entering Battle Preview directly from the dev shortcut without a preset.
 */
export function createDevPrototypeSnapshot(): BattleEntrySnapshot {
  const members: DeployedBattleMember[] = [];
  for (const slot of PROTOTYPE_PLAYER_TEAM) {
    const rider = slot.riderId ? RIDER_BY_ID[slot.riderId] : undefined;
    if (!rider) continue;
    const form = resolveMemberForm(rider.id, slot.formId ?? null);
    const effective = form
      ? resolveEffectiveFormTraits(rider, form)
      : {
          attribute: rider.attribute,
          element: rider.attribute,
          riderClass: rider.class,
          fullArt: rider.assets.fullArt,
          portrait: rider.assets.portrait,
        };
    const skills = resolveRiderSkills(rider, form);
    const sprite = resolveRiderBattleSprite(rider.id, form?.formId ?? null, 'idle');
    const placement = DEFAULT_FORMATION_SLOTS[slot.teamSlotId as BattleSlotId];

    members.push({
      teamSlotId: slot.teamSlotId as TeamPosition,
      riderId: rider.id,
      riderIdentityId: resolveRiderIdentityId(rider.id),
      formId: form?.formId ?? null,
      formName: form?.formName ?? rider.baseForm,
      level: 1,
      resolvedStats: resolveFormStats(rider, form),
      attribute: effective.attribute,
      element: effective.attribute,
      riderClass: effective.riderClass,
      battleSpriteAsset: sprite?.assetPath ?? null,
      fullArtAsset: effective.fullArt ?? null,
      portraitAsset: effective.portrait ?? effective.fullArt ?? null,
      skillIds: {
        basicAttack: skills.basicAttack?.skillId ?? null,
        activeSkill: skills.activeSkill?.skillId ?? null,
        ultimateSkill: skills.ultimateSkill?.skillId ?? null,
        passiveSkill: skills.passiveSkill?.skillId ?? null,
      },
      // Legacy field kept for BattleEntrySnapshot type compatibility; CombatSession ignores it!
      demoHpPercent: placement?.demoHpPercent ?? 100,
    });
  }

  return {
    stageId: BURNING_CHURCH_STAGE.stageId,
    presetId: 'dev_prototype_fixture',
    presetName: 'DEV Prototype',
    createdAt: Date.now(),
    members,
    teamSlots: PROTOTYPE_PLAYER_TEAM.map((s) => ({ ...s })),
  };
}

// =============================================================================
// PHASE 04.8-A: AUTHORITATIVE IMMUTABLE BATTLE RESULT SNAPSHOT & STATISTICS
// =============================================================================

export type BattleResultOutcome = 'victory' | 'defeat' | 'draw' | 'abandoned';

export const DEFAULT_SAVE_SLOT_ID = 'slot_1';

export interface BattleResultParticipantSnapshot {
  readonly battleUnitId: string;
  readonly slotId: BattleSlotId;
  readonly riderId: string;
  readonly formId: string | null;
  readonly displayName: string;
  readonly side: 'player' | 'enemy';
  readonly level: number;
  readonly finalHp: number;
  readonly maxHp: number;
  readonly lifeState: CombatUnit['lifeState'];
  readonly survived: boolean;
}

export interface BattleUnitStatistics {
  readonly battleUnitId: string;
  readonly displayName: string;
  readonly side: 'player' | 'enemy';
  readonly damageDealt: number;
  readonly actualHpLossDealt: number;
  readonly damageTaken: number;
  readonly actualHpLossTaken: number;
  readonly healingPerformed: number;
  readonly shieldsApplied: number;
  readonly shieldsAbsorbed: number;
  readonly skillsCommitted: number;
  readonly criticalHits: number;
}

export interface BattleCombatStatistics {
  readonly totalDamageDealt: number;
  readonly totalActualHpLossDealt: number;
  readonly totalDamageTaken: number;
  readonly totalActualHpLossTaken: number;
  readonly totalHealingPerformed: number;
  readonly totalShieldApplied: number;
  readonly totalShieldAbsorbed: number;
  readonly skillsCommitted: number;
  readonly criticalHits: number;
  readonly enemiesDefeated: number;
  readonly totalEnemies: number;
  readonly survivingAllies: number;
  readonly totalAllies: number;
  readonly simulationDurationMs: number;
  readonly perUnit: readonly BattleUnitStatistics[];
}

export interface BattleResultSnapshot {
  readonly attemptId: string;
  readonly sessionId: string;
  readonly saveSlotId: string;
  readonly stageId: string;
  readonly stageCode: string;
  readonly stageName: string;
  readonly outcome: BattleResultOutcome;
  readonly controlMode: BattleControlMode;
  readonly battleSpeed: BattleSpeedMode;
  readonly isDevFixtureSession: boolean;
  readonly isRewardEligible: boolean;
  readonly completedAtMs: number;
  readonly simulationDurationMs: number;
  readonly actionCount: number;
  readonly participants: readonly BattleResultParticipantSnapshot[];
  readonly statistics: BattleCombatStatistics;
}

/**
 * Generates a unique, stable battle attempt identity tied to the combat session
 * and monotonic attempt counter/timestamp. Retrying a stage creates a new ID.
 */
export function createBattleAttemptId(
  sessionId: string,
  attemptNonce: number = Date.now(),
  saveSlotId: string = DEFAULT_SAVE_SLOT_ID
): string {
  const safeSession = (sessionId || 'session').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeSlot = (saveSlotId || DEFAULT_SAVE_SLOT_ID).replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeNonce = Number.isFinite(attemptNonce) ? Math.floor(Math.abs(attemptNonce)) : 0;
  return `attempt_${safeSlot}_${safeSession}_${safeNonce}`;
}

/**
 * Aggregates real, deduplicated battle statistics strictly from authoritative
 * CombatEventRecord entries and unit states.
 *  - Deduplicates strictly by `eventId`.
 *  - Never fabricates missing statistics or counts presentation-only explosions.
 *  - Cleanly separates resolved damage (`displayDamage`) from actual HP loss (`actualHpLoss`).
 *  - Uses authoritative simulation time (`terminalAtMs ?? simulationTimeMs`).
 */
export function computeBattleCombatStatistics(
  session: CombatSession
): BattleCombatStatistics {
  const historicalEnemies = session.defeatedWaveEnemyHistory ?? [];
  const allEnemies = [...historicalEnemies, ...session.enemyUnits];
  const allUnits = [...session.playerUnits, ...allEnemies];
  const unitMap = new Map<string, CombatUnit>();
  const mutStats = new Map<
    string,
    {
      battleUnitId: string;
      displayName: string;
      side: 'player' | 'enemy';
      damageDealt: number;
      actualHpLossDealt: number;
      damageTaken: number;
      actualHpLossTaken: number;
      healingPerformed: number;
      shieldsApplied: number;
      shieldsAbsorbed: number;
      skillsCommitted: number;
      criticalHits: number;
    }
  >();

  for (const unit of allUnits) {
    unitMap.set(unit.battleUnitId, unit);
    mutStats.set(unit.battleUnitId, {
      battleUnitId: unit.battleUnitId,
      displayName: unit.displayName,
      side: unit.side,
      damageDealt: 0,
      actualHpLossDealt: 0,
      damageTaken: 0,
      actualHpLossTaken: 0,
      healingPerformed: 0,
      shieldsApplied: 0,
      shieldsAbsorbed: 0,
      skillsCommitted: 0,
      criticalHits: 0,
    });
  }

  let totalDamageDealt = 0;
  let totalActualHpLossDealt = 0;
  let totalDamageTaken = 0;
  let totalActualHpLossTaken = 0;
  let totalHealingPerformed = 0;
  let totalShieldApplied = 0;
  let totalShieldAbsorbed = 0;
  let skillsCommitted = 0;
  let criticalHits = 0;

  const seenEventIds = new Set<string>();
  const seenSkillExecutionIds = new Set<string>();

  for (const evt of session.events) {
    if (!evt || !evt.eventId || seenEventIds.has(evt.eventId)) {
      continue;
    }
    seenEventIds.add(evt.eventId);

    if (evt.type === 'DAMAGE_APPLIED' && evt.damageResult) {
      const dmg = evt.damageResult;
      const dispDmg = Math.max(0, Math.floor(dmg.displayDamage || 0));
      const hpLoss = Math.max(0, Math.floor(dmg.actualHpLoss || 0));
      const shieldAbs = Math.max(0, Math.floor(dmg.shieldAbsorbed || 0));
      const attackerStats = mutStats.get(dmg.attackerBattleUnitId);
      const targetStats = mutStats.get(dmg.targetBattleUnitId);

      if (attackerStats) {
        attackerStats.damageDealt += dispDmg;
        attackerStats.actualHpLossDealt += hpLoss;
        if (dmg.isCritical) {
          attackerStats.criticalHits += 1;
        }
        if (attackerStats.side === 'player') {
          totalDamageDealt += dispDmg;
          totalActualHpLossDealt += hpLoss;
          if (dmg.isCritical) {
            criticalHits += 1;
          }
        }
      }

      if (targetStats) {
        targetStats.damageTaken += dispDmg;
        targetStats.actualHpLossTaken += hpLoss;
        targetStats.shieldsAbsorbed += shieldAbs;
        if (targetStats.side === 'player') {
          totalDamageTaken += dispDmg;
          totalActualHpLossTaken += hpLoss;
          totalShieldAbsorbed += shieldAbs;
        }
      }
    } else if (evt.type === 'HEAL_APPLIED' && evt.healResult) {
      const heal = evt.healResult;
      const restored = Math.max(0, Math.floor(heal.actualHpRestored || 0));
      const casterStats = mutStats.get(heal.casterBattleUnitId);
      if (casterStats) {
        casterStats.healingPerformed += restored;
        if (casterStats.side === 'player') {
          totalHealingPerformed += restored;
        }
      }
    } else if (evt.type === 'SHIELD_APPLIED' && evt.shieldResult) {
      const sh = evt.shieldResult;
      const applied = Math.max(0, Math.floor(sh.amountApplied || 0));
      const sourceId = sh.sourceBattleUnitId ?? sh.targetBattleUnitId;
      const sourceStats = sourceId ? mutStats.get(sourceId) : undefined;
      if (sourceStats) {
        sourceStats.shieldsApplied += applied;
        if (sourceStats.side === 'player') {
          totalShieldApplied += applied;
        }
      }
    } else if (evt.type === 'SKILL_EXECUTION_COMPLETED') {
      const dedupeKey = evt.actionId ?? evt.eventId;
      if (!seenSkillExecutionIds.has(dedupeKey)) {
        seenSkillExecutionIds.add(dedupeKey);
        const actor = evt.actorBattleUnitId ? unitMap.get(evt.actorBattleUnitId) : undefined;
        const actorStats = evt.actorBattleUnitId ? mutStats.get(evt.actorBattleUnitId) : undefined;
        if (actorStats) {
          actorStats.skillsCommitted += 1;
        }
        if (actor?.side === 'player') {
          skillsCommitted += 1;
        }
      }
    }
  }

  const allWaveEnemies = [...(session.defeatedWaveEnemyHistory ?? []), ...session.enemyUnits];
  const enemiesDefeated = allWaveEnemies.filter(
    (u) => u.lifeState === 'defeated' || u.currentHp <= 0
  ).length;
  const survivingAllies = session.playerUnits.filter(
    (u) => u.lifeState !== 'defeated' && u.currentHp > 0
  ).length;
  const simulationDurationMs = Math.max(
    0,
    session.terminalAtMs !== null ? session.terminalAtMs : session.simulationTimeMs
  );

  const perUnit: BattleUnitStatistics[] = Array.from(mutStats.values()).map((entry) =>
    Object.freeze({ ...entry })
  );

  return Object.freeze({
    totalDamageDealt,
    totalActualHpLossDealt,
    totalDamageTaken,
    totalActualHpLossTaken,
    totalHealingPerformed,
    totalShieldApplied,
    totalShieldAbsorbed,
    skillsCommitted,
    criticalHits,
    enemiesDefeated,
    totalEnemies: allWaveEnemies.length,
    survivingAllies,
    totalAllies: session.playerUnits.length,
    simulationDurationMs,
    perUnit: Object.freeze(perUnit),
  });
}

export interface CreateBattleResultSnapshotOptions {
  readonly attemptId?: string;
  readonly saveSlotId?: string;
  readonly outcomeOverride?: BattleResultOutcome;
  readonly completedAtMs?: number;
}

/**
 * Constructs an immutable, deeply frozen BattleResultSnapshot strictly from
 * an authoritative terminal or aborted CombatSession.
 * Never determines victory from UI state, animations, or displayed HP alone.
 */
export function createImmutableBattleResultSnapshot(
  session: CombatSession,
  options?: CreateBattleResultSnapshotOptions
): BattleResultSnapshot | null {
  if (!session || session.status === 'ERROR') {
    return null;
  }

  let outcome: BattleResultOutcome | null = null;
  if (session.battleOutcome !== null) {
    outcome = session.battleOutcome;
  } else if (options?.outcomeOverride === 'abandoned' || session.status === 'ABORTED') {
    outcome = 'abandoned';
  }

  if (!outcome) {
    return null;
  }

  const saveSlotId = options?.saveSlotId ?? DEFAULT_SAVE_SLOT_ID;
  const attemptId =
    options?.attemptId && options.attemptId.trim().length > 0
      ? options.attemptId.trim()
      : createBattleAttemptId(session.sessionId, session.createdAt, saveSlotId);

  const participants: BattleResultParticipantSnapshot[] = [
    ...session.playerUnits,
    ...session.enemyUnits,
  ].map((u) =>
    Object.freeze({
      battleUnitId: u.battleUnitId,
      slotId: u.slotId,
      riderId: u.riderId,
      formId: u.formId ?? null,
      displayName: u.displayName,
      side: u.side,
      level: u.level,
      finalHp: Math.max(0, Math.floor(u.currentHp)),
      maxHp: Math.max(1, Math.floor(u.maxHp)),
      lifeState: u.lifeState,
      survived: u.lifeState !== 'defeated' && u.currentHp > 0,
    })
  );

  const statistics = computeBattleCombatStatistics(session);
  const isDevFixtureSession = Boolean(session.isDevFixtureSession);
  const isRewardEligible = !isDevFixtureSession && outcome !== 'abandoned';

  return Object.freeze({
    attemptId,
    sessionId: session.sessionId,
    saveSlotId,
    stageId: session.stageId,
    stageCode: session.stageCode,
    stageName: session.stageName,
    outcome,
    controlMode: selectBattleControlMode(session),
    battleSpeed: session.battleSpeed,
    isDevFixtureSession,
    isRewardEligible,
    completedAtMs:
      typeof options?.completedAtMs === 'number' && Number.isFinite(options.completedAtMs)
        ? options.completedAtMs
        : Date.now(),
    simulationDurationMs: statistics.simulationDurationMs,
    actionCount: session.actionSequence,
    participants: Object.freeze(participants),
    statistics,
  });
}
