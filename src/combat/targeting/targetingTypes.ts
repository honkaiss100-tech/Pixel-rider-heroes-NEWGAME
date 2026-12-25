/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.3.3-A Advanced Targeting Types
 *
 * Reusable targeting metadata, override references, probability previews,
 * and structured resolution result types.
 * Strictly decoupled from Damage Engine, Skill execution, and permanent saves.
 */

import type { CombatRandomSource } from '../damage/damageTypes';
import type { TargetingPosition } from './targetingConfig';

export type TargetSide = 'enemy' | 'ally' | 'self';

export type TargetCount = number | 'all';

export type TargetScope = 'any' | 'front' | 'rear';

export type TargetScopeMode = 'strict' | 'preferred';

export type TargetRule =
  | 'weighted_random'
  | 'pure_random'
  | 'highest_atk'
  | 'highest_def'
  | 'highest_spd'
  | 'lowest_hp'
  | 'lowest_hp_ratio'
  | 'highest_max_hp'
  | 'marked_target'
  | 'front_priority'
  | 'rear_priority';

export interface TargetingConfig {
  readonly targetSide: TargetSide;
  readonly targetCount: TargetCount;
  readonly targetScope: TargetScope;
  readonly scopeMode: TargetScopeMode;
  readonly targetRule: TargetRule;
  readonly ignoreTaunt: boolean;
  readonly allowDuplicateTargets: boolean;
  readonly fallbackToDefault: boolean;
  /** Explicit flag for ally-targeting effects. Never assumed implicitly. */
  readonly includeSelfInAllyTarget?: boolean;
  /** Optional explicit unit IDs to exclude (e.g. primary target in splash resolution). */
  readonly excludeBattleUnitIds?: readonly string[];
  /** Optional custom position weight override (isolated tests / future balancing). */
  readonly positionWeightOverrides?: Readonly<Partial<Record<TargetingPosition, number>>>;
  /** Optional flag preventing uniform fallback when all valid candidates have weight 0. */
  readonly disallowZeroWeightFallback?: boolean;
}

export const DEFAULT_BASIC_ATTACK_TARGETING_CONFIG: TargetingConfig = {
  targetSide: 'enemy',
  targetCount: 1,
  targetScope: 'any',
  scopeMode: 'preferred',
  targetRule: 'weighted_random',
  ignoreTaunt: false,
  allowDuplicateTargets: false,
  fallbackToDefault: true,
};

/**
 * Taunt targeting reference foundation (Phase 04.3.3-A).
 * Production combat does NOT apply Taunt yet; used by resolver & dev fixtures.
 */
export interface TauntTargetingReference {
  readonly statusInstanceId: string;
  readonly affectedBattleUnitId: string;
  readonly sourceBattleUnitId: string;
  readonly appliedAtMs: number;
  readonly applicationSequence: number;
  /** Optional explicit validity flag for isolated invalidation tests. Default: true. */
  readonly isValid?: boolean;
  /** Optional combat session guard. */
  readonly combatSessionId?: string;
}

/**
 * Focus Target reference foundation (lower priority than Taunt).
 */
export interface FocusTargetReference {
  readonly affectedBattleUnitId: string;
  readonly focusedBattleUnitId: string;
  readonly sourceEffectId: string;
  /** Optional explicit validity flag for isolated invalidation tests. Default: true. */
  readonly isValid?: boolean;
  /** Optional combat session guard. */
  readonly combatSessionId?: string;
}

/**
 * Target Mark foundation — distinct from forced Taunt/Focus overrides.
 * Supports weight multiplier and/or explicit `marked_target` skill rule.
 */
export interface TargetMarkReference {
  readonly statusInstanceId: string;
  readonly markedBattleUnitId: string;
  readonly sourceBattleUnitId?: string;
  /** Optional weight multiplier applied ONLY when explicitly requested. */
  readonly weightMultiplier?: number;
  readonly isValid?: boolean;
  readonly combatSessionId?: string;
}

/**
 * Future incoming Aggro modifier foundation.
 * Formula: effectiveTargetWeight = basePositionWeight * resolvedAggroMultiplier.
 */
export interface AggroModifierReference {
  readonly sourceId: string;
  readonly targetBattleUnitId: string;
  readonly kind: 'bonus_percent' | 'multiplier';
  /** For `bonus_percent`: +1.0 = +100% (x2), -0.5 = -50% (x0.5). For `multiplier`: direct factor. */
  readonly value: number;
}

/**
 * Future outgoing equipment targeting rule modifier foundation.
 * Never overrides strict scope or valid Taunt unless explicitly authorized.
 */
export interface EquipmentTargetingRuleModifier {
  readonly sourceId: string;
  readonly targetRule?: TargetRule;
  readonly targetScope?: TargetScope;
  readonly scopeMode?: TargetScopeMode;
  readonly overrideExplicitSkillRule?: boolean;
  readonly ignoreTauntAuthorized?: boolean;
}

/**
 * Lightweight unit shape accepted by the pure Target Resolver.
 * Satisfied directly by `CombatUnit` and by isolated Targeting Lab fixtures.
 */
export interface TargetingUnitSnapshot {
  readonly battleUnitId: string;
  readonly combatSessionId?: string;
  readonly side: 'player' | 'enemy';
  readonly position: TargetingPosition | string;
  readonly slotId: string;
  readonly displayName?: string;
  readonly classId?: string;
  readonly lifeState: 'alive' | 'defeated';
  readonly currentHp: number;
  readonly maxHp: number;
  readonly effectiveStats: {
    readonly attack: number;
    readonly defense: number;
    readonly speed: number;
  };
  readonly disposed?: boolean;
  /** Optional read-only status list compatible with CombatStatusEffect. */
  readonly statusEffects?: readonly {
    readonly instanceId: string;
    readonly statusId: string;
    readonly sourceBattleUnitId: string | null;
    readonly metadata?: Readonly<Record<string, number | string | boolean>>;
  }[];
}

export interface ReadonlyTargetingCombatState {
  readonly sessionId: string;
  readonly phase?: 'initializing' | 'opening' | 'running' | 'finished' | 'disposed';
  readonly playerUnits: readonly TargetingUnitSnapshot[];
  readonly enemyUnits: readonly TargetingUnitSnapshot[];
}

export interface TargetResolutionRequest {
  readonly combatSessionId: string;
  readonly actorBattleUnitId: string;
  readonly skillId: string;
  readonly targetingConfig: TargetingConfig;
  readonly combatState: ReadonlyTargetingCombatState;
  readonly actionId?: string;
  readonly randomSource?: CombatRandomSource;
  /** Optional explicit targeting references (otherwise extracted from unit status metadata). */
  readonly tauntReferences?: readonly TauntTargetingReference[];
  readonly focusTargetReferences?: readonly FocusTargetReference[];
  readonly targetMarkReferences?: readonly TargetMarkReference[];
  /** Whether Target Mark modifiers multiply candidate effective weight. Default: false. */
  readonly applyMarkWeightMultiplier?: boolean;
  readonly aggroModifiers?: readonly AggroModifierReference[];
  readonly equipmentRuleModifier?: EquipmentTargetingRuleModifier | null;
}

export type TargetOverrideSource =
  | 'TAUNT'
  | 'FOCUS_TARGET'
  | 'EQUIPMENT_RULE'
  | 'ZERO_WEIGHT_UNIFORM_FALLBACK';

export interface TargetCandidateInspection {
  readonly battleUnitId: string;
  readonly slotId: string;
  readonly displayName: string;
  readonly side: 'player' | 'enemy';
  readonly position: TargetingPosition | string;
  readonly lifeState: 'alive' | 'defeated';
  readonly baseWeight: number;
  readonly aggroMultiplier: number;
  readonly markMultiplier: number;
  readonly effectiveWeight: number;
  readonly isMarked: boolean;
  readonly eligible: boolean;
  readonly ineligibleReason?: string;
  readonly firstSelectionProbability: number;
  readonly inclusionProbability: number;
}

export type TargetResolutionFailureReason =
  | 'INVALID_SESSION'
  | 'SESSION_DISPOSED'
  | 'INVALID_ACTOR'
  | 'ACTOR_INELIGIBLE'
  | 'INVALID_TARGET_COUNT'
  | 'INVALID_WEIGHT'
  | 'INVALID_RNG_VALUE'
  | 'NO_VALID_TARGETS'
  | 'NO_MATCHING_RULE_TARGET'
  | 'ALL_WEIGHTS_ZERO';

export interface TargetResolutionResult {
  readonly success: boolean;
  readonly primaryTargetId: string | null;
  readonly targetIds: readonly string[];
  readonly appliedTargetRule: string;
  readonly overrideSource?: TargetOverrideSource;
  readonly overrideDetail?: string;
  readonly fallbackUsed: boolean;
  readonly failureReason?: TargetResolutionFailureReason;
  readonly failureDetail?: string;
  readonly candidateIds: readonly string[];
  readonly candidateWeights: readonly number[];
  readonly candidates: readonly TargetCandidateInspection[];
  readonly consumedRngRolls: number;
}

export interface LockedActionTargets {
  readonly primaryTargetId: string | null;
  readonly targetIds: readonly string[];
  readonly appliedTargetRule: string;
  readonly overrideSource?: TargetOverrideSource;
  readonly overrideDetail?: string;
  readonly fallbackUsed: boolean;
  readonly resolvedAtMs: number;
}

export interface SplashTargetResolutionResult {
  readonly primary: TargetResolutionResult;
  readonly secondary: TargetResolutionResult;
}

export interface LockedTargetHitValidation {
  readonly valid: boolean;
  readonly reason?:
    | 'INVALID_SESSION'
    | 'INVALID_ACTION'
    | 'INVALID_ACTOR'
    | 'ACTOR_INELIGIBLE'
    | 'INVALID_TARGET'
    | 'TARGET_DEFEATED'
    | 'INVALID_TARGET_SIDE'
    | 'TARGET_DISPOSED';
}
