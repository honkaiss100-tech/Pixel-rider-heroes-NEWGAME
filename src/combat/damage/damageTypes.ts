/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.3.2 Damage Calculation Engine Data Models
 */

import type { CombatStats } from '../../combatState';
import type { RiderAttribute } from '../../riderDatabase';

export type DamageType = 'direct' | 'damageOverTime' | 'true';

export type DamageSource =
  | 'basic'
  | 'active'
  | 'ultimate'
  | 'passive'
  | 'statusEffect';

export type ScalingStatSource = 'ATK' | 'DEF' | 'MAX_HP';

export interface ScalingComponent {
  readonly stat: ScalingStatSource;
  /** Internal decimal multiplier (e.g. 5.00 = 500%, 0.20 = 20%). */
  readonly multiplier: number;
  readonly label?: string;
}

export type AttributeRelationship = 'advantage' | 'neutral' | 'disadvantage';
/** Compatibility alias for AttributeRelationship. */
export type ElementRelationship = AttributeRelationship;

export type DamageModifierCategory =
  | 'damageDealtIncrease'
  | 'damageDealtReduction'
  | 'damageReceivedIncrease'
  | 'damageReceivedReduction'
  | 'skillModifier'
  | 'conditionalModifier';

export interface DamageModifier {
  readonly id?: string;
  readonly label?: string;
  readonly category: DamageModifierCategory;
  /**
   * Internal decimal magnitude (e.g., 0.20 = 20%).
   * For reduction categories, positive 0.20 means 20% reduction (multiplier 0.80).
   */
  readonly value: number;
  /** Applies to Direct Damage (default: true). */
  readonly appliesToDirect?: boolean;
  /** Applies to Damage Over Time (default: false; must be explicitly opted in). */
  readonly appliesToDot?: boolean;
  /** Applies to True Damage (default: false; must be explicitly opted in). */
  readonly appliesToTrueDamage?: boolean;
}

export interface CombatRandomSource {
  /** Returns a finite number in [0, 1). */
  next(): number;
}

export type CombatFeedbackCategory =
  | 'NORMAL_DAMAGE'
  | 'CRITICAL_HIT'
  | 'BLOCK'
  | 'CRITICAL_AND_BLOCK'
  | 'ATTRIBUTE_ADVANTAGE'
  | 'ATTRIBUTE_DISADVANTAGE'
  | 'ELEMENT_ADVANTAGE'
  | 'ELEMENT_DISADVANTAGE'
  | 'TRUE_DAMAGE'
  | 'DAMAGE_OVER_TIME'
  | 'SHIELD_ABSORPTION'
  | 'DEFEATED';

export interface DamageModifierBreakdown {
  readonly damageDealtIncreaseMultiplier: number;
  readonly damageDealtReductionMultiplier: number;
  readonly damageReceivedIncreaseMultiplier: number;
  readonly damageReceivedReductionMultiplier: number;
  readonly skillModifierMultiplier: number;
  readonly conditionalModifierMultiplier: number;
  readonly combinedMultiplier: number;
  readonly appliedModifierLabels: readonly string[];
}

export interface DamageRequest {
  readonly attackerBattleUnitId: string;
  readonly targetBattleUnitId: string;
  readonly skillId?: string;
  readonly abilityExecutionId?: string;
  readonly damageType: DamageType;
  readonly damageSource: DamageSource;
  readonly scalingComponents: readonly ScalingComponent[];
  readonly flatDamage?: number;
  /** Normalized decimal in 0..1 (e.g. 0.25 = ignore 25% target DEF). */
  readonly defensePenetration?: number;
  /** Normalized decimal percentage points (e.g. 0.25 = +25 percentage points CRIT Rate). */
  readonly criticalRateBonus?: number;
  /** Normalized decimal CRIT DMG bonus (e.g. 0.25 = +25% CRIT DMG). */
  readonly criticalDamageBonus?: number;
  readonly canCritical?: boolean;
  readonly canBlock?: boolean;
  /** Status effect opt-in: enables Attribute multiplier for Damage Over Time. */
  readonly enableAttributeForDot?: boolean;
  /** Compatibility alias for enableAttributeForDot. */
  readonly enableElementForDot?: boolean;
  /** Status effect opt-in: enables defense penetration for Damage Over Time. */
  readonly enableDefPenForDot?: boolean;
  readonly modifiers?: readonly DamageModifier[];
  readonly hitIndex?: number;
  /** Developer-only override (still ignored for DoT, True Damage, or canCritical=false). */
  readonly forceCritical?: boolean;
  /** Developer-only override (still ignored for DoT, True Damage, or canBlock=false). */
  readonly forceBlock?: boolean;
}

export interface DamageUnitSnapshot {
  readonly battleUnitId: string;
  readonly side?: 'player' | 'enemy';
  /** Official resolved Phase 03.4.2-C Attribute snapshot (null for neutral units). */
  readonly attribute?: RiderAttribute | null;
  /** Compatibility alias synchronized with `attribute`. */
  readonly element: RiderAttribute | null;
  readonly effectiveStats: CombatStats;
  readonly maxHp: number;
  readonly currentHp: number;
  readonly currentShield: number;
  readonly lifeState?: 'alive' | 'defeated';
}

export interface DamageResult {
  readonly calculationId: string;
  readonly attackerBattleUnitId: string;
  readonly targetBattleUnitId: string;
  readonly abilityExecutionId?: string;
  readonly skillId?: string;
  readonly damageType: DamageType;
  readonly damageSource: DamageSource;
  readonly hitIndex: number;
  readonly rawDamage: number;
  readonly targetDefense: number;
  readonly defensePenetration: number;
  readonly effectiveDefense: number;
  readonly defenseMultiplier: number;
  readonly attackerAttribute: RiderAttribute | null;
  readonly targetAttribute: RiderAttribute | null;
  readonly attributeMultiplier: number;
  readonly attributeRelationship: AttributeRelationship;
  /** Compatibility aliases synchronized with attribute* fields. */
  readonly attackerElement: RiderAttribute | null;
  readonly targetElement: RiderAttribute | null;
  readonly elementMultiplier: number;
  readonly elementRelationship: ElementRelationship;
  readonly effectiveCritRate: number;
  readonly effectiveCritDamage: number;
  readonly isCritical: boolean;
  readonly criticalMultiplier: number;
  readonly effectiveBlockRate: number;
  readonly isBlocked: boolean;
  readonly blockMultiplier: number;
  readonly damageModifierMultiplier: number;
  readonly modifierBreakdown: DamageModifierBreakdown;
  readonly unroundedDamage: number;
  readonly calculatedDamage: number;
  readonly displayDamage: number;
  readonly shieldBefore: number;
  readonly shieldAbsorbed: number;
  readonly shieldAfter: number;
  readonly hpBefore: number;
  readonly actualHpLoss: number;
  readonly hpAfter: number;
  readonly overkillDamage: number;
  readonly targetDefeated: boolean;
  readonly feedbackCategories: readonly CombatFeedbackCategory[];
}

export interface MultiHitDamageRequest {
  readonly attackerBattleUnitId: string;
  readonly targetBattleUnitId: string;
  readonly skillId?: string;
  readonly abilityExecutionId?: string;
  readonly damageSource: DamageSource;
  readonly hits: readonly Omit<
    DamageRequest,
    'attackerBattleUnitId' | 'targetBattleUnitId' | 'skillId' | 'abilityExecutionId' | 'damageSource' | 'hitIndex'
  >[];
}

export interface MultiHitDamageResult {
  readonly abilityExecutionId: string;
  readonly attackerBattleUnitId: string;
  readonly targetBattleUnitId: string;
  readonly skillId?: string;
  readonly hits: readonly DamageResult[];
  readonly skippedHits: number;
  readonly totalCalculatedDamage: number;
  readonly totalDisplayDamage: number;
  readonly totalShieldAbsorbed: number;
  readonly totalActualHpLoss: number;
  readonly totalOverkillDamage: number;
  readonly shieldBefore: number;
  readonly shieldAfter: number;
  readonly hpBefore: number;
  readonly hpAfter: number;
  readonly targetDefeated: boolean;
}

export type DamageEngineErrorCode =
  | 'INVALID_SESSION'
  | 'MISSING_ATTACKER'
  | 'MISSING_TARGET'
  | 'TARGET_DEFEATED'
  | 'FRIENDLY_FIRE_BLOCKED'
  | 'INVALID_DAMAGE_TYPE'
  | 'INVALID_DAMAGE_SOURCE'
  | 'INVALID_ATTRIBUTE'
  | 'INVALID_ELEMENT'
  | 'INVALID_STAT'
  | 'INVALID_HP'
  | 'INVALID_SHIELD'
  | 'INVALID_SCALING'
  | 'INVALID_PERCENTAGE'
  | 'INVALID_MODIFIER'
  | 'INVALID_RANDOM_VALUE'
  | 'INVALID_HIT_COUNT'
  | 'DUPLICATE_DAMAGE_APPLICATION'
  | 'STALE_TARGET_STATE';

export type DamageEngineOutcome<T> =
  | { readonly ok: true; readonly data: T }
  | {
      readonly ok: false;
      readonly errorCode: DamageEngineErrorCode;
      readonly message: string;
    };
