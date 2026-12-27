/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 03.5.4-A
 * Skill Level Core & Database (Strict Core Data & Validation Scope).
 *
 * Architectural guarantees:
 *  - Pure read-only config, lookup, migration audit, and eligibility checks.
 *  - Supports all 4 skill slots (basicAttack, activeSkill, ultimateSkill, passiveSkill)
 *    across all 20 Heisei Riders and 80 skills (and future Riders using the same schema).
 *  - Skill Level range: 1 (default) .. 10 (max).
 *  - Skill Level Cap is derived dynamically from Rider Level (never stored in save data).
 *  - Hybrid Form compatible: UNLOCKABLE_FORM / BASE_FORM share parent collectible levels;
 *    INDEPENDENT_VARIANT uses its own collectible identity (`independentRiderId`).
 *  - Hybrid Scaling Config is prepared but strictly INACTIVE (`active: false`) until 03.5.4-D.
 *  - ZERO resource consumption, upgrade costs, materials, UI, or Combat Engine changes.
 */

import {
  RIDER_BY_ID,
  RIDER_DATABASE,
  RIDER_FORMS,
  getRiderBaseForm,
  resolveCanonicalRiderId,
  resolveRiderSkills,
} from '../riderDatabase';
import type {
  PlayerRiderRecord,
  PlayerRosterSaveData,
  RiderFormDefinition,
} from '../riderDatabase';
import { SKILL_BY_ID, SKILL_DATABASE } from '../skillDatabase';
import type { SkillSlotKey, SkillType } from '../skillDatabase';

export const SKILL_LEVEL_RULES_VERSION = '1.0.0' as const;

export const DEFAULT_SKILL_LEVEL = 1 as const;
export const MAX_SKILL_LEVEL = 10 as const;

export const SKILL_LEVEL_SLOTS: readonly SkillSlotKey[] = Object.freeze([
  'basicAttack',
  'activeSkill',
  'ultimateSkill',
  'passiveSkill',
]);

export const SLOT_TO_SKILL_TYPE: Readonly<Record<SkillSlotKey, SkillType>> = Object.freeze({
  basicAttack: 'BASIC_ATTACK',
  activeSkill: 'ACTIVE_SKILL',
  ultimateSkill: 'ULTIMATE_SKILL',
  passiveSkill: 'PASSIVE_SKILL',
});

export interface SkillLevelCapBracket {
  readonly minRiderLevel: number;
  readonly maxRiderLevel: number;
  readonly skillLevelCap: number;
}

export const SKILL_LEVEL_CAP_BRACKETS: readonly SkillLevelCapBracket[] = Object.freeze([
  Object.freeze({ minRiderLevel: 1, maxRiderLevel: 19, skillLevelCap: 2 }),
  Object.freeze({ minRiderLevel: 20, maxRiderLevel: 39, skillLevelCap: 4 }),
  Object.freeze({ minRiderLevel: 40, maxRiderLevel: 59, skillLevelCap: 6 }),
  Object.freeze({ minRiderLevel: 60, maxRiderLevel: 79, skillLevelCap: 8 }),
  Object.freeze({ minRiderLevel: 80, maxRiderLevel: 99, skillLevelCap: 9 }),
  Object.freeze({ minRiderLevel: 100, maxRiderLevel: 100, skillLevelCap: 10 }),
]);

export const SKILL_LEVEL_CONFIG = Object.freeze({
  rulesVersion: SKILL_LEVEL_RULES_VERSION,
  defaultLevel: DEFAULT_SKILL_LEVEL,
  maxLevel: MAX_SKILL_LEVEL,
  minRiderLevel: 1,
  maxRiderLevel: 100,
  requiresRarityUpgrade: false,
  requiresStarEnhancement: false,
  requiresLimitBreak: false,
  requiresAttributeMatch: false,
  autoLevelWithRider: false,
  capBrackets: SKILL_LEVEL_CAP_BRACKETS,
});

// =============================================================================
// HYBRID SCALING CONFIGURATION (PREPARED — STRICTLY INACTIVE IN PHASE 03.5.4-A)
// =============================================================================

/**
 * Parameters strictly protected from automatic Skill Level Scaling.
 * Even when scaling activates in Phase 03.5.4-D, these keys must never scale automatically.
 */
export const PROTECTED_SKILL_PARAMETERS: readonly string[] = Object.freeze([
  'cooldownSeconds',
  'initialCooldownSeconds',
  'durationSeconds',
  'spdBonus',
  'spdBonusPercent',
  'spdBonusPercentPerStack',
  'actionAdvanceFraction',
  'actionDelayFraction',
  'stackLimit',
  'maxConditionalStacks',
  'activationProbability',
  'cooldownReductionSeconds',
  'revivalCount',
  'maxActivationsPerBattle',
  'deathPreventionCount',
  'maxActivationsPerTeamPerBattle',
  'targetCount',
  'hitCount',
]);

const PROTECTED_SKILL_PARAMETER_SET: ReadonlySet<string> = new Set(
  PROTECTED_SKILL_PARAMETERS
);

export interface SkillScalingOverrideEntry {
  readonly growthRateOverride?: number;
  readonly scalableParameters?: readonly string[];
  readonly nonScalableParameters?: readonly string[];
}

export interface HybridSkillScalingConfig {
  /** Strictly false in Phase 03.5.4-A. Activated in Phase 03.5.4-D. */
  readonly active: boolean;
  readonly mode: 'LINEAR';
  /** Linear growth rate per level above Level 1: Awakened × [1 + rate × (level - 1)]. */
  readonly growthRatePerLevelAboveBase: Readonly<Record<SkillSlotKey, number>>;
  /** Formula reference string (documentation only). */
  readonly formulaReference: string;
  /** Default policy for any parameter not explicitly listed as scalable. */
  readonly defaultUnconfiguredPolicy: 'NON_SCALABLE';
  readonly protectedParameters: readonly string[];
  /** Explicit per-skill scalable parameter definitions (empty until Phase 03.5.4-D). */
  readonly explicitScalableParameters: Readonly<Record<string, readonly string[]>>;
  /** Optional per-skill scaling overrides (empty until Phase 03.5.4-D). */
  readonly perSkillScalingOverrides: Readonly<Record<string, SkillScalingOverrideEntry>>;
}

export const HYBRID_SKILL_SCALING_CONFIG: HybridSkillScalingConfig = Object.freeze({
  active: false,
  mode: 'LINEAR',
  growthRatePerLevelAboveBase: Object.freeze({
    basicAttack: 0.03,
    activeSkill: 0.04,
    ultimateSkill: 0.05,
    passiveSkill: 0.02,
  }),
  formulaReference: 'Resolved Value = Awakened Value × [1 + Growth Rate × (Skill Level − 1)]',
  defaultUnconfiguredPolicy: 'NON_SCALABLE',
  protectedParameters: PROTECTED_SKILL_PARAMETERS,
  explicitScalableParameters: Object.freeze({}),
  perSkillScalingOverrides: Object.freeze({}),
});

export function isParameterProtectedFromSkillScaling(paramKey: string): boolean {
  return PROTECTED_SKILL_PARAMETER_SET.has(paramKey);
}

/**
 * Checks whether a specific parameter on a specific skill is explicitly configured as scalable.
 * Defaults unconfigured parameters to false (non-scalable) and always blocks protected keys.
 */
export function isParameterScalableForSkill(
  skillId: string,
  paramKey: string,
  config: HybridSkillScalingConfig = HYBRID_SKILL_SCALING_CONFIG
): boolean {
  if (!config.active || isParameterProtectedFromSkillScaling(paramKey)) {
    return false;
  }
  const override = config.perSkillScalingOverrides[skillId];
  if (override?.nonScalableParameters?.includes(paramKey)) {
    return false;
  }
  if (override?.scalableParameters?.includes(paramKey)) {
    return true;
  }
  const explicit = config.explicitScalableParameters[skillId];
  return Boolean(explicit?.includes(paramKey));
}

// =============================================================================
// SKILL LEVEL DATA TYPES & PURE HELPERS
// =============================================================================

export type SkillLevelMap = Record<SkillSlotKey, number>;

export function createDefaultSkillLevels(): SkillLevelMap {
  return {
    basicAttack: DEFAULT_SKILL_LEVEL,
    activeSkill: DEFAULT_SKILL_LEVEL,
    ultimateSkill: DEFAULT_SKILL_LEVEL,
    passiveSkill: DEFAULT_SKILL_LEVEL,
  };
}

export function isValidSkillLevel(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value >= DEFAULT_SKILL_LEVEL &&
    value <= MAX_SKILL_LEVEL
  );
}

/**
 * Dynamically derives the maximum available Skill Level from the Rider's current level.
 * Never stored in save data.
 *
 *  Rider Level 1–19  → Cap 2
 *  Rider Level 20–39 → Cap 4
 *  Rider Level 40–59 → Cap 6
 *  Rider Level 60–79 → Cap 8
 *  Rider Level 80–99 → Cap 9
 *  Rider Level 100   → Cap 10
 */
export function getSkillLevelCapForRiderLevel(riderLevel: number): number {
  const safeLevel = Number.isFinite(riderLevel)
    ? Math.max(1, Math.min(100, Math.floor(riderLevel)))
    : 1;
  for (const bracket of SKILL_LEVEL_CAP_BRACKETS) {
    if (safeLevel >= bracket.minRiderLevel && safeLevel <= bracket.maxRiderLevel) {
      return bracket.skillLevelCap;
    }
  }
  return safeLevel >= 100 ? MAX_SKILL_LEVEL : 2;
}

export interface SkillLevelOwnerResolution {
  readonly inputRiderId: string;
  readonly collectibleId: string;
  readonly form: RiderFormDefinition | null;
  readonly isIndependentVariant: boolean;
  readonly inheritsFromParent: boolean;
}

/**
 * Resolves the authoritative collectible ID holding Skill Levels for a Rider / Form pair.
 *  - BASE_FORM / UNLOCKABLE_FORM (Hybrid Forms): share parent collectible Skill Levels.
 *  - INDEPENDENT_VARIANT: uses its own `independentRiderId` collectible record.
 */
export function resolveSkillLevelOwner(
  riderId: string,
  formId?: string | null
): SkillLevelOwnerResolution | null {
  if (!riderId || !RIDER_BY_ID[riderId]) {
    const canonical = riderId ? resolveCanonicalRiderId(riderId) : '';
    if (!canonical || !RIDER_BY_ID[canonical] || !riderId) {
      return null;
    }
  }
  const baseId = RIDER_BY_ID[riderId] ? riderId : resolveCanonicalRiderId(riderId);
  const form = formId
    ? RIDER_FORMS.find((f) => f.formId === formId && f.parentRiderId === baseId) ?? null
    : getRiderBaseForm(baseId) ?? null;

  if (
    form?.formType === 'INDEPENDENT_VARIANT' &&
    form.independentRiderId &&
    RIDER_BY_ID[form.independentRiderId]
  ) {
    return {
      inputRiderId: riderId,
      collectibleId: form.independentRiderId,
      form,
      isIndependentVariant: true,
      inheritsFromParent: false,
    };
  }

  return {
    inputRiderId: riderId,
    collectibleId: baseId,
    form,
    isIndependentVariant: false,
    inheritsFromParent: form?.formType === 'UNLOCKABLE_FORM',
  };
}

function normalizeReadOnlySkillLevels(
  record: PlayerRiderRecord | undefined
): SkillLevelMap {
  const raw = record?.skillLevels;
  const result = createDefaultSkillLevels();
  if (!raw || typeof raw !== 'object') {
    return result;
  }
  for (const slot of SKILL_LEVEL_SLOTS) {
    const value = raw[slot];
    if (isValidSkillLevel(value)) {
      result[slot] = value;
    }
  }
  return result;
}

/**
 * Reads all four Skill Levels for an owned Rider (or Hybrid/Independent Form).
 * Returns null if the authoritative collectible Rider is not owned or invalid.
 * Never mutates save data or grants upgrades.
 */
export function getRiderSkillLevels(
  roster: PlayerRosterSaveData,
  riderId: string,
  formId?: string | null
): SkillLevelMap | null {
  const owner = resolveSkillLevelOwner(riderId, formId);
  if (!owner) {
    return null;
  }
  const record = roster.ownedRiders[owner.collectibleId];
  if (!record || record.ownershipStatus !== 'OWNED') {
    return null;
  }
  return normalizeReadOnlySkillLevels(record);
}

/**
 * Reads a single Skill Level (1..10) for an owned Rider / Form slot.
 * Returns null if unowned or invalid.
 */
export function getSkillLevel(
  roster: PlayerRosterSaveData,
  riderId: string,
  slotKey: SkillSlotKey,
  formId?: string | null
): number | null {
  if (!SKILL_LEVEL_SLOTS.includes(slotKey)) {
    return null;
  }
  const levels = getRiderSkillLevels(roster, riderId, formId);
  return levels ? levels[slotKey] : null;
}

export interface ResolvedSkillLevelInfo {
  readonly collectibleId: string;
  readonly formId: string | null;
  readonly inheritsFromParent: boolean;
  readonly isIndependentVariant: boolean;
  readonly slotKey: SkillSlotKey;
  readonly skillType: SkillType;
  readonly skillId: string | null;
  readonly riderLevel: number;
  readonly currentLevel: number;
  readonly derivedCap: number;
  readonly maxLevel: number;
  readonly isMaxLevel: boolean;
  readonly isAtLevelCap: boolean;
  readonly exceedsLevelCap: boolean;
}

/**
 * Returns full read-only Skill Level resolution info for a Rider / Form slot,
 * including resolved skillId (honoring Hybrid Form overrides while sharing parent Skill Level).
 */
export function getSkillLevelInfo(
  roster: PlayerRosterSaveData,
  riderId: string,
  slotKey: SkillSlotKey,
  formId?: string | null
): ResolvedSkillLevelInfo | null {
  if (!SKILL_LEVEL_SLOTS.includes(slotKey)) {
    return null;
  }
  const owner = resolveSkillLevelOwner(riderId, formId);
  if (!owner) {
    return null;
  }
  const record = roster.ownedRiders[owner.collectibleId];
  if (!record || record.ownershipStatus !== 'OWNED') {
    return null;
  }
  const riderDef = RIDER_BY_ID[owner.collectibleId];
  if (!riderDef) {
    return null;
  }

  const levels = normalizeReadOnlySkillLevels(record);
  const currentLevel = levels[slotKey];
  const derivedCap = getSkillLevelCapForRiderLevel(record.level);
  const resolvedSkills = resolveRiderSkills(
    RIDER_BY_ID[resolveCanonicalRiderId(riderId)] ?? riderDef,
    owner.form
  );

  return {
    collectibleId: owner.collectibleId,
    formId: owner.form?.formId ?? null,
    inheritsFromParent: owner.inheritsFromParent,
    isIndependentVariant: owner.isIndependentVariant,
    slotKey,
    skillType: SLOT_TO_SKILL_TYPE[slotKey],
    skillId: resolvedSkills[slotKey]?.skillId ?? null,
    riderLevel: record.level,
    currentLevel,
    derivedCap,
    maxLevel: MAX_SKILL_LEVEL,
    isMaxLevel: currentLevel >= MAX_SKILL_LEVEL,
    isAtLevelCap: currentLevel >= derivedCap,
    exceedsLevelCap: currentLevel > derivedCap,
  };
}

export function isSkillAtMaxLevel(
  roster: PlayerRosterSaveData,
  riderId: string,
  slotKey: SkillSlotKey,
  formId?: string | null
): boolean {
  const level = getSkillLevel(roster, riderId, slotKey, formId);
  return level !== null && level >= MAX_SKILL_LEVEL;
}

export type SkillLevelEligibilityReason =
  | 'ELIGIBLE'
  | 'INVALID_RIDER'
  | 'INVALID_SLOT'
  | 'INVALID_SKILL_REFERENCE'
  | 'NOT_OWNED'
  | 'INVALID_TARGET_LEVEL'
  | 'TARGET_NOT_ABOVE_CURRENT'
  | 'ALREADY_MAX_LEVEL'
  | 'EXCEEDS_RIDER_LEVEL_CAP';

export interface SkillLevelEligibilityResult {
  readonly eligible: boolean;
  readonly reason: SkillLevelEligibilityReason;
  readonly collectibleId: string | null;
  readonly slotKey: SkillSlotKey;
  readonly skillId: string | null;
  readonly currentLevel: number | null;
  readonly targetLevel: number;
  readonly derivedCap: number | null;
  readonly maxLevel: number;
  readonly isMaxLevel: boolean;
}

/**
 * Pure validation helper checking whether a requested target Skill Level is eligible.
 * Does NOT consume resources or mutate any progression state.
 */
export function checkSkillLevelEligibility(
  roster: PlayerRosterSaveData,
  riderId: string,
  slotKey: SkillSlotKey,
  targetLevel: number,
  formId?: string | null
): SkillLevelEligibilityResult {
  if (!SKILL_LEVEL_SLOTS.includes(slotKey)) {
    return {
      eligible: false,
      reason: 'INVALID_SLOT',
      collectibleId: null,
      slotKey,
      skillId: null,
      currentLevel: null,
      targetLevel,
      derivedCap: null,
      maxLevel: MAX_SKILL_LEVEL,
      isMaxLevel: false,
    };
  }

  const owner = resolveSkillLevelOwner(riderId, formId);
  if (!owner) {
    return {
      eligible: false,
      reason: 'INVALID_RIDER',
      collectibleId: null,
      slotKey,
      skillId: null,
      currentLevel: null,
      targetLevel,
      derivedCap: null,
      maxLevel: MAX_SKILL_LEVEL,
      isMaxLevel: false,
    };
  }

  const record = roster.ownedRiders[owner.collectibleId];
  if (!record || record.ownershipStatus !== 'OWNED') {
    return {
      eligible: false,
      reason: 'NOT_OWNED',
      collectibleId: owner.collectibleId,
      slotKey,
      skillId: null,
      currentLevel: null,
      targetLevel,
      derivedCap: null,
      maxLevel: MAX_SKILL_LEVEL,
      isMaxLevel: false,
    };
  }

  const info = getSkillLevelInfo(roster, riderId, slotKey, formId);
  if (!info || !info.skillId || !SKILL_BY_ID[info.skillId]) {
    return {
      eligible: false,
      reason: 'INVALID_SKILL_REFERENCE',
      collectibleId: owner.collectibleId,
      slotKey,
      skillId: info?.skillId ?? null,
      currentLevel: info?.currentLevel ?? null,
      targetLevel,
      derivedCap: info?.derivedCap ?? null,
      maxLevel: MAX_SKILL_LEVEL,
      isMaxLevel: info?.isMaxLevel ?? false,
    };
  }

  if (info.isMaxLevel) {
    return {
      eligible: false,
      reason: 'ALREADY_MAX_LEVEL',
      collectibleId: info.collectibleId,
      slotKey,
      skillId: info.skillId,
      currentLevel: info.currentLevel,
      targetLevel,
      derivedCap: info.derivedCap,
      maxLevel: MAX_SKILL_LEVEL,
      isMaxLevel: true,
    };
  }

  if (!isValidSkillLevel(targetLevel)) {
    return {
      eligible: false,
      reason: 'INVALID_TARGET_LEVEL',
      collectibleId: info.collectibleId,
      slotKey,
      skillId: info.skillId,
      currentLevel: info.currentLevel,
      targetLevel,
      derivedCap: info.derivedCap,
      maxLevel: MAX_SKILL_LEVEL,
      isMaxLevel: false,
    };
  }

  if (targetLevel <= info.currentLevel) {
    return {
      eligible: false,
      reason: 'TARGET_NOT_ABOVE_CURRENT',
      collectibleId: info.collectibleId,
      slotKey,
      skillId: info.skillId,
      currentLevel: info.currentLevel,
      targetLevel,
      derivedCap: info.derivedCap,
      maxLevel: MAX_SKILL_LEVEL,
      isMaxLevel: false,
    };
  }

  if (targetLevel > info.derivedCap) {
    return {
      eligible: false,
      reason: 'EXCEEDS_RIDER_LEVEL_CAP',
      collectibleId: info.collectibleId,
      slotKey,
      skillId: info.skillId,
      currentLevel: info.currentLevel,
      targetLevel,
      derivedCap: info.derivedCap,
      maxLevel: MAX_SKILL_LEVEL,
      isMaxLevel: false,
    };
  }

  return {
    eligible: true,
    reason: 'ELIGIBLE',
    collectibleId: info.collectibleId,
    slotKey,
    skillId: info.skillId,
    currentLevel: info.currentLevel,
    targetLevel,
    derivedCap: info.derivedCap,
    maxLevel: MAX_SKILL_LEVEL,
    isMaxLevel: false,
  };
}

// =============================================================================
// SAVE DATA CONSISTENCY AUDIT & DATABASE COVERAGE VALIDATION
// =============================================================================

export interface SkillLevelInconsistencyReport {
  readonly riderId: string;
  readonly slotKey: SkillSlotKey;
  readonly storedLevel: unknown;
  readonly riderLevel: number;
  readonly derivedCap: number;
  readonly reason: 'INVALID_VALUE' | 'EXCEEDS_RIDER_LEVEL_CAP';
}

/**
 * Reports Skill Level inconsistencies (invalid values or valid levels exceeding derived Rider Level cap)
 * without mutating or silently downgrading existing player save data.
 */
export function auditRosterSkillLevelConsistency(
  roster: PlayerRosterSaveData
): readonly SkillLevelInconsistencyReport[] {
  const reports: SkillLevelInconsistencyReport[] = [];
  for (const [riderId, record] of Object.entries(roster.ownedRiders)) {
    if (!record || record.ownershipStatus !== 'OWNED' || !RIDER_BY_ID[riderId]) {
      continue;
    }
    const derivedCap = getSkillLevelCapForRiderLevel(record.level);
    const levels = record.skillLevels;
    if (!levels || typeof levels !== 'object') {
      continue;
    }
    for (const slot of SKILL_LEVEL_SLOTS) {
      const value = levels[slot];
      if (value === undefined) {
        continue;
      }
      if (!isValidSkillLevel(value)) {
        reports.push({
          riderId,
          slotKey: slot,
          storedLevel: value,
          riderLevel: record.level,
          derivedCap,
          reason: 'INVALID_VALUE',
        });
      } else if (value > derivedCap) {
        reports.push({
          riderId,
          slotKey: slot,
          storedLevel: value,
          riderLevel: record.level,
          derivedCap,
          reason: 'EXCEEDS_RIDER_LEVEL_CAP',
        });
      }
    }
  }
  return reports;
}

export interface SkillLevelCoverageReport {
  readonly valid: boolean;
  readonly totalRiders: number;
  readonly totalSkills: number;
  readonly supportedSkills: number;
  readonly issues: readonly string[];
}

export function validateSkillLevelDatabaseCoverage(): SkillLevelCoverageReport {
  const issues: string[] = [];
  let supportedSkills = 0;

  for (const rider of RIDER_DATABASE) {
    for (const slot of SKILL_LEVEL_SLOTS) {
      const skillId = rider.skills[slot];
      const skill = skillId ? SKILL_BY_ID[skillId] : undefined;
      if (!skill) {
        issues.push(`Rider ${rider.id} slot ${slot} references missing skillId: ${skillId}`);
      } else if (skill.riderId !== rider.id) {
        issues.push(`Rider ${rider.id} slot ${slot} skillId ${skillId} belongs to ${skill.riderId}`);
      } else {
        supportedSkills += 1;
      }
    }
  }

  return {
    valid: issues.length === 0 && supportedSkills === SKILL_DATABASE.length,
    totalRiders: RIDER_DATABASE.length,
    totalSkills: SKILL_DATABASE.length,
    supportedSkills,
    issues,
  };
}
