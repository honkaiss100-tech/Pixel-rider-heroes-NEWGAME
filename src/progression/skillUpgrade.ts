/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 03.5.4-B
 * Skill Upgrade Materials, Cost Configuration & Atomic Upgrade Transactions.
 *
 * Architectural guarantees:
 *  - Reuses existing Item Database, Inventory System, Gold currency, Character Progression,
 *    and Skill Level Core (Phase 03.5.4-A).
 *  - Single authoritative cost table shared across all Riders, Attributes, Rarities, and skill slots.
 *  - 100% upgrade success rate, no failure, no downgrade, no material substitution, no discounts.
 *  - Dynamically reuses `getSkillLevelCapForRiderLevel` from `./skillLevel` (never duplicated).
 *  - Read-only Single & MAX Upgrade previews with sequential evaluation (max 9 steps, no skipping).
 *  - Shared atomic transaction executor for both Single (+1) and confirmed MAX upgrades:
 *      * Full revalidation at confirmation (ownership, skill/form ref, cap, costs, balances).
 *      * Stale preview rejection (never silently reduces a confirmed target level).
 *      * Duplicate / rapid repeat confirmation prevention (`transactionId` + in-flight guard).
 *      * Strict rejection of negative, fractional, NaN, or non-finite resource quantities.
 *      * Atomic rollback on any failure including persistence failure.
 *  - Hybrid Form compatible (`UNLOCKABLE_FORM` shares parent collectible; `INDEPENDENT_VARIANT`
 *    uses its own `independentRiderId` collectible record).
 *  - ZERO UI changes, ZERO Skill Scaling activation, ZERO Combat Engine / Dungeon gameplay changes.
 */

import {
  RIDER_BY_ID,
  RIDER_FORMS,
  getRiderBaseForm,
  getRiderById,
  resolveRiderSkills,
} from '../riderDatabase';
import type {
  PlayerRiderRecord,
  PlayerRosterSaveData,
  RiderFormDefinition,
} from '../riderDatabase';
import { SKILL_BY_ID } from '../skillDatabase';
import type { SkillSlotKey, SkillType } from '../skillDatabase';
import {
  SKILL_MATERIAL_ORDER,
  SKILL_TRAINING_DUNGEON_CONFIG,
  SKILL_TRAINING_DUNGEON_ID,
} from './itemDatabase';
import type { PlayerInventoryState, SkillMaterialId } from './itemDatabase';
import {
  DEFAULT_SKILL_LEVEL,
  MAX_SKILL_LEVEL,
  SKILL_LEVEL_SLOTS,
  SLOT_TO_SKILL_TYPE,
  createDefaultSkillLevels,
  getSkillLevelCapForRiderLevel,
  isValidSkillLevel,
} from './skillLevel';
import type { SkillLevelMap } from './skillLevel';

export { SKILL_TRAINING_DUNGEON_CONFIG, SKILL_TRAINING_DUNGEON_ID };

// =============================================================================
// CENTRALIZED UPGRADE COST CONFIGURATION (LEVELS 1→2 THROUGH 9→10)
// =============================================================================

export interface SkillUpgradeCostBreakdown {
  readonly materials: Readonly<Record<SkillMaterialId, number>>;
  readonly gold: number;
}

export interface SkillUpgradeStepCost extends SkillUpgradeCostBreakdown {
  readonly fromLevel: number;
  readonly toLevel: number;
}

export interface SkillUpgradeResourceBalances {
  readonly materials: Readonly<Record<SkillMaterialId, number>>;
  readonly gold: number;
}

const ZERO_MATERIALS: Readonly<Record<SkillMaterialId, number>> = Object.freeze({
  skill_manual_basic: 0,
  skill_manual_advanced: 0,
  skill_manual_master: 0,
  skill_mastery_core: 0,
});

function freezeCostStep(
  fromLevel: number,
  materials: Partial<Record<SkillMaterialId, number>>,
  gold: number
): SkillUpgradeStepCost {
  return Object.freeze({
    fromLevel,
    toLevel: fromLevel + 1,
    materials: Object.freeze({
      skill_manual_basic: materials.skill_manual_basic ?? 0,
      skill_manual_advanced: materials.skill_manual_advanced ?? 0,
      skill_manual_master: materials.skill_manual_master ?? 0,
      skill_mastery_core: materials.skill_mastery_core ?? 0,
    }),
    gold,
  });
}

/**
 * Authoritative Skill Upgrade Cost Table.
 * Identical for Basic Attack, Active Skill, Ultimate Skill, and Passive Skill.
 * Every intermediate level is paid explicitly; no level skipping or discounts.
 *
 * Total 1→10 per skill:
 *   Basic Skill Manual:    16 (3 + 5 + 8)
 *   Advanced Skill Manual: 16 (3 + 5 + 8)
 *   Master Skill Manual:   16 (3 + 5 + 8)
 *   Skill Mastery Core:     1
 *   Gold:             163,000 (1k + 2k + 4k + 6k + 10k + 15k + 25k + 40k + 60k)
 */
export const SKILL_UPGRADE_COST_TABLE: readonly SkillUpgradeStepCost[] = Object.freeze([
  freezeCostStep(1, { skill_manual_basic: 3 }, 1000),
  freezeCostStep(2, { skill_manual_basic: 5 }, 2000),
  freezeCostStep(3, { skill_manual_basic: 8 }, 4000),
  freezeCostStep(4, { skill_manual_advanced: 3 }, 6000),
  freezeCostStep(5, { skill_manual_advanced: 5 }, 10000),
  freezeCostStep(6, { skill_manual_advanced: 8 }, 15000),
  freezeCostStep(7, { skill_manual_master: 3 }, 25000),
  freezeCostStep(8, { skill_manual_master: 5 }, 40000),
  freezeCostStep(9, { skill_manual_master: 8, skill_mastery_core: 1 }, 60000),
]);

const SKILL_UPGRADE_STEP_BY_FROM_LEVEL: Readonly<Record<number, SkillUpgradeStepCost>> =
  Object.freeze(
    Object.fromEntries(SKILL_UPGRADE_COST_TABLE.map((step) => [step.fromLevel, step]))
  );

export const SKILL_UPGRADE_RULES = Object.freeze({
  minLevel: DEFAULT_SKILL_LEVEL,
  maxLevel: MAX_SKILL_LEVEL,
  maxSequentialSteps: MAX_SKILL_LEVEL - DEFAULT_SKILL_LEVEL,
  successRate: 1,
  allowMaterialSubstitution: false,
  allowLevelSkipping: false,
  allowPartialTargetDowngrade: false,
  requiresConfirmation: true,
  costAppliesUniformlyAcrossSlots: true,
  costAppliesUniformlyAcrossRiders: true,
  acquisitionSourceDungeonId: SKILL_TRAINING_DUNGEON_ID,
});

export function createEmptySkillUpgradeCost(): SkillUpgradeCostBreakdown {
  return {
    materials: { ...ZERO_MATERIALS },
    gold: 0,
  };
}

function addCost(
  base: SkillUpgradeCostBreakdown,
  step: SkillUpgradeCostBreakdown
): SkillUpgradeCostBreakdown {
  return {
    materials: {
      skill_manual_basic:
        base.materials.skill_manual_basic + step.materials.skill_manual_basic,
      skill_manual_advanced:
        base.materials.skill_manual_advanced + step.materials.skill_manual_advanced,
      skill_manual_master:
        base.materials.skill_manual_master + step.materials.skill_manual_master,
      skill_mastery_core:
        base.materials.skill_mastery_core + step.materials.skill_mastery_core,
    },
    gold: base.gold + step.gold,
  };
}

function subtractCostFromBalances(
  balances: SkillUpgradeResourceBalances,
  cost: SkillUpgradeCostBreakdown
): SkillUpgradeResourceBalances {
  return {
    materials: {
      skill_manual_basic:
        balances.materials.skill_manual_basic - cost.materials.skill_manual_basic,
      skill_manual_advanced:
        balances.materials.skill_manual_advanced - cost.materials.skill_manual_advanced,
      skill_manual_master:
        balances.materials.skill_manual_master - cost.materials.skill_manual_master,
      skill_mastery_core:
        balances.materials.skill_mastery_core - cost.materials.skill_mastery_core,
    },
    gold: balances.gold - cost.gold,
  };
}

function computeMissingResources(
  balances: SkillUpgradeResourceBalances,
  cost: SkillUpgradeCostBreakdown
): SkillUpgradeCostBreakdown {
  return {
    materials: {
      skill_manual_basic: Math.max(
        0,
        cost.materials.skill_manual_basic - balances.materials.skill_manual_basic
      ),
      skill_manual_advanced: Math.max(
        0,
        cost.materials.skill_manual_advanced - balances.materials.skill_manual_advanced
      ),
      skill_manual_master: Math.max(
        0,
        cost.materials.skill_manual_master - balances.materials.skill_manual_master
      ),
      skill_mastery_core: Math.max(
        0,
        cost.materials.skill_mastery_core - balances.materials.skill_mastery_core
      ),
    },
    gold: Math.max(0, cost.gold - balances.gold),
  };
}

function hasAnyMissingMaterial(missing: SkillUpgradeCostBreakdown): boolean {
  return SKILL_MATERIAL_ORDER.some((id) => missing.materials[id] > 0);
}

function hasAnyNegativeBalance(balances: SkillUpgradeResourceBalances): boolean {
  if (balances.gold < 0) {
    return true;
  }
  return SKILL_MATERIAL_ORDER.some((id) => balances.materials[id] < 0);
}

function freezeCost(cost: SkillUpgradeCostBreakdown): SkillUpgradeCostBreakdown {
  return Object.freeze({
    materials: Object.freeze({
      skill_manual_basic: cost.materials.skill_manual_basic,
      skill_manual_advanced: cost.materials.skill_manual_advanced,
      skill_manual_master: cost.materials.skill_manual_master,
      skill_mastery_core: cost.materials.skill_mastery_core,
    }),
    gold: cost.gold,
  });
}

function freezeBalances(
  balances: SkillUpgradeResourceBalances
): SkillUpgradeResourceBalances {
  return freezeCost(balances);
}

/**
 * Returns the exact cost for a single step (`fromLevel` → `fromLevel + 1`),
 * or `null` if `fromLevel` is outside `1..9` or non-integer.
 */
export function getSkillUpgradeStepCost(fromLevel: number): SkillUpgradeStepCost | null {
  if (
    typeof fromLevel !== 'number' ||
    !Number.isFinite(fromLevel) ||
    !Number.isInteger(fromLevel) ||
    fromLevel < DEFAULT_SKILL_LEVEL ||
    fromLevel >= MAX_SKILL_LEVEL
  ) {
    return null;
  }
  return SKILL_UPGRADE_STEP_BY_FROM_LEVEL[fromLevel] ?? null;
}

/**
 * Computes the cumulative cost across every intermediate step from `fromLevel` to `toLevel`.
 * Returns `null` if either level is invalid or `toLevel <= fromLevel`.
 */
export function getCumulativeSkillUpgradeCost(
  fromLevel: number,
  toLevel: number
): SkillUpgradeCostBreakdown | null {
  if (!isValidSkillLevel(fromLevel) || !isValidSkillLevel(toLevel) || toLevel <= fromLevel) {
    return null;
  }
  let total = createEmptySkillUpgradeCost();
  for (let level = fromLevel; level < toLevel; level += 1) {
    const step = getSkillUpgradeStepCost(level);
    if (!step) {
      return null;
    }
    total = addCost(total, step);
  }
  return freezeCost(total);
}

/** Total 1→10 cost per skill derived directly from `SKILL_UPGRADE_COST_TABLE`. */
export function getTotalSkillUpgradeCostFrom1To10(): SkillUpgradeCostBreakdown {
  return (
    getCumulativeSkillUpgradeCost(DEFAULT_SKILL_LEVEL, MAX_SKILL_LEVEL) ??
    freezeCost(createEmptySkillUpgradeCost())
  );
}

// =============================================================================
// STRICT QUANTITY & OWNERSHIP / FORM VALIDATION
// =============================================================================

export function isValidNonNegativeIntegerQuantity(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Number.isSafeInteger(value) &&
    value >= 0
  );
}

export interface ValidatedBalancesResult {
  readonly ok: boolean;
  readonly balances: SkillUpgradeResourceBalances | null;
  readonly invalidKeys: readonly string[];
  readonly error?: string;
}

/**
 * Strictly validates Gold and all 4 Skill Upgrade material balances.
 *  - Missing (`undefined`) material entries safely default to `0` for older save compatibility.
 *  - Negative, fractional, NaN, Infinity, or non-numeric values are strictly REJECTED.
 */
export function readValidatedSkillUpgradeBalances(
  inventory: PlayerInventoryState | null | undefined
): ValidatedBalancesResult {
  if (!inventory || typeof inventory !== 'object') {
    return {
      ok: false,
      balances: null,
      invalidKeys: ['inventory'],
      error: 'Inventory state is missing or invalid.',
    };
  }

  const invalidKeys: string[] = [];

  const rawGold: unknown = inventory.gold;
  if (!isValidNonNegativeIntegerQuantity(rawGold)) {
    invalidKeys.push('gold');
  }

  const itemsObj =
    inventory.items && typeof inventory.items === 'object'
      ? (inventory.items as Record<string, unknown>)
      : null;

  if (!itemsObj) {
    invalidKeys.push('items');
  }

  const materials: Record<SkillMaterialId, number> = {
    skill_manual_basic: 0,
    skill_manual_advanced: 0,
    skill_manual_master: 0,
    skill_mastery_core: 0,
  };

  if (itemsObj) {
    for (const matId of SKILL_MATERIAL_ORDER) {
      const rawQty = itemsObj[matId];
      if (rawQty === undefined) {
        materials[matId] = 0;
      } else if (isValidNonNegativeIntegerQuantity(rawQty)) {
        materials[matId] = rawQty;
      } else {
        invalidKeys.push(matId);
      }
    }
  }

  if (invalidKeys.length > 0) {
    return {
      ok: false,
      balances: null,
      invalidKeys: Object.freeze(invalidKeys),
      error: `Invalid resource quantity detected for: ${invalidKeys.join(', ')}.`,
    };
  }

  return {
    ok: true,
    balances: freezeBalances({
      materials,
      gold: rawGold as number,
    }),
    invalidKeys: Object.freeze([]),
  };
}

interface StrictOwnerResolution {
  readonly inputRiderId: string;
  readonly baseRiderId: string;
  readonly collectibleId: string;
  readonly form: RiderFormDefinition | null;
  readonly isIndependentVariant: boolean;
  readonly inheritsFromParent: boolean;
}

/**
 * Strictly resolves the authoritative collectible Rider record for Skill Upgrade.
 * Unlike `resolveCanonicalRiderId`, unknown Rider IDs and mismatched Form IDs are REJECTED
 * (never silently defaulted to Kuuga).
 */
function resolveStrictSkillUpgradeOwner(
  riderId: string,
  formId?: string | null
): { ok: true; owner: StrictOwnerResolution } | { ok: false; reason: 'INVALID_RIDER' | 'INVALID_FORM'; error: string } {
  if (typeof riderId !== 'string' || riderId.trim().length === 0) {
    return {
      ok: false,
      reason: 'INVALID_RIDER',
      error: 'Rider ID is missing or invalid.',
    };
  }

  const baseRider = getRiderById(riderId);
  if (!baseRider) {
    return {
      ok: false,
      reason: 'INVALID_RIDER',
      error: `Unknown Rider ID: "${riderId}".`,
    };
  }

  let form: RiderFormDefinition | null = null;
  if (formId !== undefined && formId !== null && formId !== '') {
    const matched = RIDER_FORMS.find(
      (entry) => entry.formId === formId && entry.parentRiderId === baseRider.id
    );
    if (!matched) {
      return {
        ok: false,
        reason: 'INVALID_FORM',
        error: `Form "${formId}" does not belong to Rider "${baseRider.id}".`,
      };
    }
    form = matched;
  } else {
    form = getRiderBaseForm(baseRider.id) ?? null;
  }

  if (
    form?.formType === 'INDEPENDENT_VARIANT' &&
    form.independentRiderId &&
    RIDER_BY_ID[form.independentRiderId]
  ) {
    return {
      ok: true,
      owner: {
        inputRiderId: riderId,
        baseRiderId: baseRider.id,
        collectibleId: form.independentRiderId,
        form,
        isIndependentVariant: true,
        inheritsFromParent: false,
      },
    };
  }

  return {
    ok: true,
    owner: {
      inputRiderId: riderId,
      baseRiderId: baseRider.id,
      collectibleId: baseRider.id,
      form,
      isIndependentVariant: false,
      inheritsFromParent: form?.formType === 'UNLOCKABLE_FORM',
    },
  };
}

function validateAndReadSkillLevels(
  record: PlayerRiderRecord
): { ok: true; levels: SkillLevelMap } | { ok: false; error: string } {
  const raw = record.skillLevels;
  const levels = createDefaultSkillLevels();
  if (!raw || typeof raw !== 'object') {
    return { ok: true, levels };
  }
  for (const slot of SKILL_LEVEL_SLOTS) {
    const val = raw[slot];
    if (val === undefined) {
      levels[slot] = DEFAULT_SKILL_LEVEL;
    } else if (isValidSkillLevel(val)) {
      levels[slot] = val;
    } else {
      return {
        ok: false,
        error: `Stored Skill Level for slot "${slot}" is invalid (${String(val)}).`,
      };
    }
  }
  return { ok: true, levels };
}

function validateRiderLevel(
  record: PlayerRiderRecord
): { ok: true; level: number } | { ok: false; error: string } {
  if (
    typeof record.level !== 'number' ||
    !Number.isFinite(record.level) ||
    !Number.isInteger(record.level) ||
    record.level < 1 ||
    record.level > 100
  ) {
    return {
      ok: false,
      error: `Stored Rider Level is invalid (${String(record.level)}).`,
    };
  }
  return { ok: true, level: record.level };
}

// =============================================================================
// PREVIEW & SNAPSHOT TYPES (READ-ONLY)
// =============================================================================

export type SkillUpgradeMode = 'SINGLE' | 'MAX';

export type SkillUpgradeReason =
  | 'ELIGIBLE'
  | 'INVALID_RIDER'
  | 'INVALID_FORM'
  | 'INVALID_SLOT'
  | 'INVALID_SKILL_REFERENCE'
  | 'INVALID_SAVE_DATA'
  | 'INVALID_RESOURCE_QUANTITY'
  | 'INVALID_TARGET_LEVEL'
  | 'NOT_OWNED'
  | 'MAX_LEVEL_REACHED'
  | 'RIDER_LEVEL_CAP'
  | 'INSUFFICIENT_MATERIALS'
  | 'INSUFFICIENT_GOLD'
  | 'INSUFFICIENT_RESOURCES'
  | 'CONFIRMATION_REQUIRED'
  | 'STALE_PREVIEW'
  | 'TARGET_MISMATCH'
  | 'DUPLICATE_TRANSACTION'
  | 'PERSISTENCE_FAILED'
  | 'NEGATIVE_BALANCE_PREVENTED';

export interface SkillUpgradeSnapshot {
  readonly mode: SkillUpgradeMode;
  readonly collectibleId: string;
  readonly formId: string | null;
  readonly slotKey: SkillSlotKey;
  readonly skillId: string;
  readonly riderLevel: number;
  readonly derivedCap: number;
  readonly currentLevel: number;
  readonly targetLevel: number;
  readonly requiredCost: SkillUpgradeCostBreakdown;
  readonly balances: SkillUpgradeResourceBalances;
}

export interface SkillUpgradePreview {
  readonly mode: SkillUpgradeMode;
  readonly eligible: boolean;
  readonly reason: SkillUpgradeReason;
  /** For MAX previews, identifies why sequential evaluation stopped (or null on invalid setup). */
  readonly limitingReason: SkillUpgradeReason | null;
  readonly collectibleId: string | null;
  readonly formId: string | null;
  readonly inheritsFromParent: boolean;
  readonly isIndependentVariant: boolean;
  readonly slotKey: SkillSlotKey;
  readonly skillType: SkillType | null;
  readonly skillId: string | null;
  readonly riderLevel: number | null;
  readonly derivedCap: number | null;
  readonly currentLevel: number | null;
  readonly projectedLevel: number | null;
  readonly levelsGained: number;
  readonly maxLevel: number;
  readonly steps: readonly SkillUpgradeStepCost[];
  readonly requiredCost: SkillUpgradeCostBreakdown;
  readonly currentBalances: SkillUpgradeResourceBalances | null;
  readonly remainingBalances: SkillUpgradeResourceBalances | null;
  /** Shortfall for the next blocked step (for SINGLE: the single step; for MAX: the stopping step). */
  readonly missingResources: SkillUpgradeCostBreakdown;
  readonly snapshot: SkillUpgradeSnapshot | null;
  readonly error?: string;
}

function costsMatch(a: SkillUpgradeCostBreakdown, b: SkillUpgradeCostBreakdown): boolean {
  if (a.gold !== b.gold) {
    return false;
  }
  return SKILL_MATERIAL_ORDER.every((id) => a.materials[id] === b.materials[id]);
}

export function skillUpgradeSnapshotsMatch(
  a: SkillUpgradeSnapshot | null | undefined,
  b: SkillUpgradeSnapshot | null | undefined
): boolean {
  if (!a || !b) {
    return false;
  }
  return (
    a.mode === b.mode &&
    a.collectibleId === b.collectibleId &&
    a.formId === b.formId &&
    a.slotKey === b.slotKey &&
    a.skillId === b.skillId &&
    a.riderLevel === b.riderLevel &&
    a.derivedCap === b.derivedCap &&
    a.currentLevel === b.currentLevel &&
    a.targetLevel === b.targetLevel &&
    costsMatch(a.requiredCost, b.requiredCost) &&
    costsMatch(a.balances, b.balances)
  );
}

interface ResolvedUpgradeContext {
  readonly owner: StrictOwnerResolution;
  readonly record: PlayerRiderRecord;
  readonly riderLevel: number;
  readonly derivedCap: number;
  readonly skillLevels: SkillLevelMap;
  readonly currentLevel: number;
  readonly skillId: string;
  readonly balances: SkillUpgradeResourceBalances;
}

function buildRejectedPreview(
  mode: SkillUpgradeMode,
  slotKey: SkillSlotKey,
  reason: SkillUpgradeReason,
  error: string,
  partial?: {
    collectibleId?: string | null;
    formId?: string | null;
    inheritsFromParent?: boolean;
    isIndependentVariant?: boolean;
    skillId?: string | null;
    riderLevel?: number | null;
    derivedCap?: number | null;
    currentLevel?: number | null;
    currentBalances?: SkillUpgradeResourceBalances | null;
    missingResources?: SkillUpgradeCostBreakdown;
  }
): SkillUpgradePreview {
  const emptyCost = freezeCost(createEmptySkillUpgradeCost());
  return {
    mode,
    eligible: false,
    reason,
    limitingReason: reason,
    collectibleId: partial?.collectibleId ?? null,
    formId: partial?.formId ?? null,
    inheritsFromParent: partial?.inheritsFromParent ?? false,
    isIndependentVariant: partial?.isIndependentVariant ?? false,
    slotKey,
    skillType: SKILL_LEVEL_SLOTS.includes(slotKey) ? SLOT_TO_SKILL_TYPE[slotKey] : null,
    skillId: partial?.skillId ?? null,
    riderLevel: partial?.riderLevel ?? null,
    derivedCap: partial?.derivedCap ?? null,
    currentLevel: partial?.currentLevel ?? null,
    projectedLevel: partial?.currentLevel ?? null,
    levelsGained: 0,
    maxLevel: MAX_SKILL_LEVEL,
    steps: Object.freeze([]),
    requiredCost: emptyCost,
    currentBalances: partial?.currentBalances ?? null,
    remainingBalances: partial?.currentBalances ?? null,
    missingResources: partial?.missingResources ?? emptyCost,
    snapshot: null,
    error,
  };
}

function resolveUpgradeContext(
  mode: SkillUpgradeMode,
  roster: PlayerRosterSaveData,
  inventory: PlayerInventoryState,
  riderId: string,
  slotKey: SkillSlotKey,
  formId?: string | null
):
  | { ok: true; ctx: ResolvedUpgradeContext }
  | { ok: false; preview: SkillUpgradePreview } {
  if (!SKILL_LEVEL_SLOTS.includes(slotKey)) {
    return {
      ok: false,
      preview: buildRejectedPreview(
        mode,
        slotKey,
        'INVALID_SLOT',
        `Invalid skill slot: "${String(slotKey)}".`
      ),
    };
  }

  const ownerRes = resolveStrictSkillUpgradeOwner(riderId, formId);
  if (!ownerRes.ok) {
    return {
      ok: false,
      preview: buildRejectedPreview(mode, slotKey, ownerRes.reason, ownerRes.error),
    };
  }
  const { owner } = ownerRes;

  const basePartial = {
    collectibleId: owner.collectibleId,
    formId: owner.form?.formId ?? null,
    inheritsFromParent: owner.inheritsFromParent,
    isIndependentVariant: owner.isIndependentVariant,
  };

  if (!roster || typeof roster !== 'object' || !roster.ownedRiders) {
    return {
      ok: false,
      preview: buildRejectedPreview(
        mode,
        slotKey,
        'INVALID_SAVE_DATA',
        'Roster save data is missing or invalid.',
        basePartial
      ),
    };
  }

  const record = roster.ownedRiders[owner.collectibleId];
  if (!record || record.ownershipStatus !== 'OWNED') {
    return {
      ok: false,
      preview: buildRejectedPreview(
        mode,
        slotKey,
        'NOT_OWNED',
        `Rider "${owner.collectibleId}" is not owned.`,
        basePartial
      ),
    };
  }

  const baseRiderDef = RIDER_BY_ID[owner.baseRiderId];
  const collectibleDef = RIDER_BY_ID[owner.collectibleId];
  if (!baseRiderDef || !collectibleDef) {
    return {
      ok: false,
      preview: buildRejectedPreview(
        mode,
        slotKey,
        'INVALID_RIDER',
        `Rider definition missing for "${owner.collectibleId}".`,
        basePartial
      ),
    };
  }

  const resolvedSkills = resolveRiderSkills(baseRiderDef, owner.form);
  const skillId = resolvedSkills[slotKey]?.skillId ?? null;
  if (!skillId || !SKILL_BY_ID[skillId]) {
    return {
      ok: false,
      preview: buildRejectedPreview(
        mode,
        slotKey,
        'INVALID_SKILL_REFERENCE',
        `Invalid skill reference for "${owner.collectibleId}" slot "${slotKey}".`,
        { ...basePartial, skillId }
      ),
    };
  }

  const levelCheck = validateRiderLevel(record);
  if (!levelCheck.ok) {
    return {
      ok: false,
      preview: buildRejectedPreview(mode, slotKey, 'INVALID_SAVE_DATA', levelCheck.error, {
        ...basePartial,
        skillId,
      }),
    };
  }

  const skillLevelsCheck = validateAndReadSkillLevels(record);
  if (!skillLevelsCheck.ok) {
    return {
      ok: false,
      preview: buildRejectedPreview(
        mode,
        slotKey,
        'INVALID_SAVE_DATA',
        skillLevelsCheck.error,
        {
          ...basePartial,
          skillId,
          riderLevel: levelCheck.level,
          derivedCap: getSkillLevelCapForRiderLevel(levelCheck.level),
        }
      ),
    };
  }

  const currentLevel = skillLevelsCheck.levels[slotKey];
  const derivedCap = getSkillLevelCapForRiderLevel(levelCheck.level);

  const balancesRes = readValidatedSkillUpgradeBalances(inventory);
  if (!balancesRes.ok || !balancesRes.balances) {
    return {
      ok: false,
      preview: buildRejectedPreview(
        mode,
        slotKey,
        'INVALID_RESOURCE_QUANTITY',
        balancesRes.error ?? 'Invalid inventory balances.',
        {
          ...basePartial,
          skillId,
          riderLevel: levelCheck.level,
          derivedCap,
          currentLevel,
        }
      ),
    };
  }

  return {
    ok: true,
    ctx: {
      owner,
      record,
      riderLevel: levelCheck.level,
      derivedCap,
      skillLevels: skillLevelsCheck.levels,
      currentLevel,
      skillId,
      balances: balancesRes.balances,
    },
  };
}

function classifyAffordabilityFailure(
  missing: SkillUpgradeCostBreakdown
): 'INSUFFICIENT_MATERIALS' | 'INSUFFICIENT_GOLD' | 'INSUFFICIENT_RESOURCES' {
  const missingMat = hasAnyMissingMaterial(missing);
  const missingGold = missing.gold > 0;
  if (missingMat && missingGold) {
    return 'INSUFFICIENT_RESOURCES';
  }
  if (missingMat) {
    return 'INSUFFICIENT_MATERIALS';
  }
  return 'INSUFFICIENT_GOLD';
}

function buildAffordabilityError(
  reason: 'INSUFFICIENT_MATERIALS' | 'INSUFFICIENT_GOLD' | 'INSUFFICIENT_RESOURCES',
  nextLevel: number
): string {
  switch (reason) {
    case 'INSUFFICIENT_MATERIALS':
      return `Insufficient skill upgrade materials for Level ${nextLevel}.`;
    case 'INSUFFICIENT_GOLD':
      return `Insufficient Gold for Level ${nextLevel}.`;
    default:
      return `Insufficient materials and Gold for Level ${nextLevel}.`;
  }
}

/**
 * Read-only preview for upgrading a single selected skill by +1 level.
 * Does NOT consume materials or Gold and never mutates input state.
 */
export function previewSingleSkillUpgrade(
  roster: PlayerRosterSaveData,
  inventory: PlayerInventoryState,
  riderId: string,
  slotKey: SkillSlotKey,
  formId?: string | null
): SkillUpgradePreview {
  const resolved = resolveUpgradeContext('SINGLE', roster, inventory, riderId, slotKey, formId);
  if (!resolved.ok) {
    return resolved.preview;
  }

  const { ctx } = resolved;
  const emptyCost = freezeCost(createEmptySkillUpgradeCost());
  const basePartial = {
    collectibleId: ctx.owner.collectibleId,
    formId: ctx.owner.form?.formId ?? null,
    inheritsFromParent: ctx.owner.inheritsFromParent,
    isIndependentVariant: ctx.owner.isIndependentVariant,
    skillId: ctx.skillId,
    riderLevel: ctx.riderLevel,
    derivedCap: ctx.derivedCap,
    currentLevel: ctx.currentLevel,
    currentBalances: ctx.balances,
  };

  if (ctx.currentLevel >= MAX_SKILL_LEVEL) {
    return buildRejectedPreview(
      'SINGLE',
      slotKey,
      'MAX_LEVEL_REACHED',
      'Skill is already at maximum Level 10.',
      basePartial
    );
  }

  const targetLevel = ctx.currentLevel + 1;
  if (targetLevel > ctx.derivedCap) {
    return buildRejectedPreview(
      'SINGLE',
      slotKey,
      'RIDER_LEVEL_CAP',
      `Skill Level ${targetLevel} exceeds Rider Level Cap (${ctx.derivedCap}) for Rider Lv.${ctx.riderLevel}.`,
      basePartial
    );
  }

  const step = getSkillUpgradeStepCost(ctx.currentLevel);
  if (!step) {
    return buildRejectedPreview(
      'SINGLE',
      slotKey,
      'INVALID_TARGET_LEVEL',
      `No upgrade cost defined for Level ${ctx.currentLevel} → ${targetLevel}.`,
      basePartial
    );
  }

  const missing = freezeCost(computeMissingResources(ctx.balances, step));
  if (hasAnyMissingMaterial(missing) || missing.gold > 0) {
    const reason = classifyAffordabilityFailure(missing);
    return buildRejectedPreview(
      'SINGLE',
      slotKey,
      reason,
      buildAffordabilityError(reason, targetLevel),
      { ...basePartial, missingResources: missing }
    );
  }

  const remaining = freezeBalances(subtractCostFromBalances(ctx.balances, step));
  const requiredCost = freezeCost(step);
  const snapshot: SkillUpgradeSnapshot = Object.freeze({
    mode: 'SINGLE',
    collectibleId: ctx.owner.collectibleId,
    formId: ctx.owner.form?.formId ?? null,
    slotKey,
    skillId: ctx.skillId,
    riderLevel: ctx.riderLevel,
    derivedCap: ctx.derivedCap,
    currentLevel: ctx.currentLevel,
    targetLevel,
    requiredCost,
    balances: ctx.balances,
  });

  return {
    mode: 'SINGLE',
    eligible: true,
    reason: 'ELIGIBLE',
    limitingReason: null,
    collectibleId: ctx.owner.collectibleId,
    formId: ctx.owner.form?.formId ?? null,
    inheritsFromParent: ctx.owner.inheritsFromParent,
    isIndependentVariant: ctx.owner.isIndependentVariant,
    slotKey,
    skillType: SLOT_TO_SKILL_TYPE[slotKey],
    skillId: ctx.skillId,
    riderLevel: ctx.riderLevel,
    derivedCap: ctx.derivedCap,
    currentLevel: ctx.currentLevel,
    projectedLevel: targetLevel,
    levelsGained: 1,
    maxLevel: MAX_SKILL_LEVEL,
    steps: Object.freeze([step]),
    requiredCost,
    currentBalances: ctx.balances,
    remainingBalances: remaining,
    missingResources: emptyCost,
    snapshot,
  };
}

/**
 * Read-only MAX Upgrade preview.
 * Sequentially evaluates at most 9 steps (`1→2` ... `9→10`), stopping immediately
 * at the first step blocked by Max Level, Rider Level Cap, materials, or Gold.
 * Never skips unaffordable levels and never consumes resources during preview.
 */
export function previewMaxSkillUpgrade(
  roster: PlayerRosterSaveData,
  inventory: PlayerInventoryState,
  riderId: string,
  slotKey: SkillSlotKey,
  formId?: string | null
): SkillUpgradePreview {
  const resolved = resolveUpgradeContext('MAX', roster, inventory, riderId, slotKey, formId);
  if (!resolved.ok) {
    return resolved.preview;
  }

  const { ctx } = resolved;
  const emptyCost = freezeCost(createEmptySkillUpgradeCost());
  const basePartial = {
    collectibleId: ctx.owner.collectibleId,
    formId: ctx.owner.form?.formId ?? null,
    inheritsFromParent: ctx.owner.inheritsFromParent,
    isIndependentVariant: ctx.owner.isIndependentVariant,
    skillId: ctx.skillId,
    riderLevel: ctx.riderLevel,
    derivedCap: ctx.derivedCap,
    currentLevel: ctx.currentLevel,
    currentBalances: ctx.balances,
  };

  if (ctx.currentLevel >= MAX_SKILL_LEVEL) {
    return buildRejectedPreview(
      'MAX',
      slotKey,
      'MAX_LEVEL_REACHED',
      'Skill is already at maximum Level 10.',
      basePartial
    );
  }

  let simulatedLevel = ctx.currentLevel;
  let runningBalances: SkillUpgradeResourceBalances = ctx.balances;
  let cumulativeCost: SkillUpgradeCostBreakdown = createEmptySkillUpgradeCost();
  const affordableSteps: SkillUpgradeStepCost[] = [];
  let limitingReason: SkillUpgradeReason = 'MAX_LEVEL_REACHED';
  let missingNextStep: SkillUpgradeCostBreakdown = emptyCost;

  for (let iter = 0; iter < SKILL_UPGRADE_RULES.maxSequentialSteps; iter += 1) {
    if (simulatedLevel >= MAX_SKILL_LEVEL) {
      limitingReason = 'MAX_LEVEL_REACHED';
      break;
    }

    const nextLevel = simulatedLevel + 1;
    if (nextLevel > ctx.derivedCap) {
      limitingReason = 'RIDER_LEVEL_CAP';
      break;
    }

    const step = getSkillUpgradeStepCost(simulatedLevel);
    if (!step) {
      limitingReason = 'INVALID_TARGET_LEVEL';
      break;
    }

    const missing = freezeCost(computeMissingResources(runningBalances, step));
    if (hasAnyMissingMaterial(missing) || missing.gold > 0) {
      limitingReason = classifyAffordabilityFailure(missing);
      missingNextStep = missing;
      break;
    }

    runningBalances = subtractCostFromBalances(runningBalances, step);
    cumulativeCost = addCost(cumulativeCost, step);
    affordableSteps.push(step);
    simulatedLevel = nextLevel;
  }

  if (affordableSteps.length === 0) {
    const nextLevel = ctx.currentLevel + 1;
    const error =
      limitingReason === 'RIDER_LEVEL_CAP'
        ? `Skill Level ${nextLevel} exceeds Rider Level Cap (${ctx.derivedCap}) for Rider Lv.${ctx.riderLevel}.`
        : limitingReason === 'MAX_LEVEL_REACHED'
          ? 'Skill is already at maximum Level 10.'
          : limitingReason === 'INSUFFICIENT_MATERIALS' ||
              limitingReason === 'INSUFFICIENT_GOLD' ||
              limitingReason === 'INSUFFICIENT_RESOURCES'
            ? buildAffordabilityError(limitingReason, nextLevel)
            : 'Skill is not eligible for upgrade.';

    return buildRejectedPreview('MAX', slotKey, limitingReason, error, {
      ...basePartial,
      missingResources: missingNextStep,
    });
  }

  const requiredCost = freezeCost(cumulativeCost);
  const remainingBalances = freezeBalances(runningBalances);
  const snapshot: SkillUpgradeSnapshot = Object.freeze({
    mode: 'MAX',
    collectibleId: ctx.owner.collectibleId,
    formId: ctx.owner.form?.formId ?? null,
    slotKey,
    skillId: ctx.skillId,
    riderLevel: ctx.riderLevel,
    derivedCap: ctx.derivedCap,
    currentLevel: ctx.currentLevel,
    targetLevel: simulatedLevel,
    requiredCost,
    balances: ctx.balances,
  });

  return {
    mode: 'MAX',
    eligible: true,
    reason: 'ELIGIBLE',
    limitingReason,
    collectibleId: ctx.owner.collectibleId,
    formId: ctx.owner.form?.formId ?? null,
    inheritsFromParent: ctx.owner.inheritsFromParent,
    isIndependentVariant: ctx.owner.isIndependentVariant,
    slotKey,
    skillType: SLOT_TO_SKILL_TYPE[slotKey],
    skillId: ctx.skillId,
    riderLevel: ctx.riderLevel,
    derivedCap: ctx.derivedCap,
    currentLevel: ctx.currentLevel,
    projectedLevel: simulatedLevel,
    levelsGained: affordableSteps.length,
    maxLevel: MAX_SKILL_LEVEL,
    steps: Object.freeze(affordableSteps),
    requiredCost,
    currentBalances: ctx.balances,
    remainingBalances,
    missingResources: missingNextStep,
    snapshot,
  };
}

// =============================================================================
// DUPLICATE EXECUTION GUARD & ATOMIC TRANSACTION SERVICE
// =============================================================================

const MAX_TRACKED_TRANSACTION_IDS = 500;

export interface SkillUpgradeTransactionGuard {
  readonly processedTransactionIds: Set<string>;
  readonly inFlightKeys: Set<string>;
}

export function createSkillUpgradeTransactionGuard(): SkillUpgradeTransactionGuard {
  return {
    processedTransactionIds: new Set<string>(),
    inFlightKeys: new Set<string>(),
  };
}

const DEFAULT_TRANSACTION_GUARD = createSkillUpgradeTransactionGuard();

function recordProcessedTransactionId(
  guard: SkillUpgradeTransactionGuard,
  transactionId: string
): void {
  if (guard.processedTransactionIds.size >= MAX_TRACKED_TRANSACTION_IDS) {
    const oldest = guard.processedTransactionIds.values().next().value;
    if (oldest !== undefined) {
      guard.processedTransactionIds.delete(oldest);
    }
  }
  guard.processedTransactionIds.add(transactionId);
}

export interface SkillUpgradeTransactionRequest {
  readonly mode: SkillUpgradeMode;
  readonly riderId: string;
  readonly slotKey: SkillSlotKey;
  readonly formId?: string | null;
  readonly confirmed: boolean;
  /** Exact target level the player confirmed (must match re-evaluated target; never silently reduced). */
  readonly expectedTargetLevel: number;
  /** Optional preview snapshot for strict staleness rejection. */
  readonly expectedSnapshot?: SkillUpgradeSnapshot | null;
  /** Optional unique confirmation ID to prevent duplicate execution / replay. */
  readonly transactionId?: string;
}

export interface SkillUpgradePersistResult {
  readonly ok: boolean;
  readonly error?: string;
}

export interface SkillUpgradeTransactionOptions {
  /** Optional caller-scoped duplicate / in-flight transaction guard. */
  readonly guard?: SkillUpgradeTransactionGuard;
  /**
   * Optional atomic persistence hook invoked after validation & state construction.
   * If it returns `{ ok: false }` or throws, the transaction rolls back and returns
   * the exact original `roster` and `inventory` unchanged.
   */
  readonly persist?: (
    nextRoster: PlayerRosterSaveData,
    nextInventory: PlayerInventoryState
  ) => SkillUpgradePersistResult;
}

export interface SkillUpgradeTransactionResult {
  readonly ok: boolean;
  readonly reason: SkillUpgradeReason;
  readonly error?: string;
  readonly mode: SkillUpgradeMode;
  readonly previousLevel: number | null;
  readonly newLevel: number | null;
  readonly levelsGained: number;
  readonly consumedCost: SkillUpgradeCostBreakdown | null;
  readonly nextRoster: PlayerRosterSaveData;
  readonly nextInventory: PlayerInventoryState;
  readonly preview: SkillUpgradePreview | null;
}

function buildFailedTransaction(
  roster: PlayerRosterSaveData,
  inventory: PlayerInventoryState,
  mode: SkillUpgradeMode,
  reason: SkillUpgradeReason,
  error: string,
  preview: SkillUpgradePreview | null = null
): SkillUpgradeTransactionResult {
  return {
    ok: false,
    reason,
    error,
    mode,
    previousLevel: preview?.currentLevel ?? null,
    newLevel: preview?.currentLevel ?? null,
    levelsGained: 0,
    consumedCost: null,
    nextRoster: roster,
    nextInventory: inventory,
    preview,
  };
}

/**
 * Shared atomic transaction service for both Single (+1) and confirmed MAX Skill Upgrades.
 *
 * Guarantees:
 *  1. Requires explicit `confirmed: true`.
 *  2. Blocks duplicate `transactionId` and concurrent in-flight upgrades on the same slot.
 *  3. Revalidates ownership, Rider/Form/Skill references, Rider Level Cap, costs, and
 *     strict non-negative integer resource balances against the LIVE state.
 *  4. Rejects stale previews and refuses to silently reduce `expectedTargetLevel`.
 *  5. Deducts exact materials and Gold and updates ONLY the selected skill slot on the
 *     authoritative collectible record (parent for Hybrid Forms, independent ID for Variants).
 *  6. Invokes optional `persist` hook and rolls back cleanly to original inputs on failure.
 */
export function executeSkillUpgrade(
  roster: PlayerRosterSaveData,
  inventory: PlayerInventoryState,
  request: SkillUpgradeTransactionRequest,
  options?: SkillUpgradeTransactionOptions
): SkillUpgradeTransactionResult {
  const mode: SkillUpgradeMode = request?.mode === 'MAX' ? 'MAX' : 'SINGLE';
  const guard = options?.guard ?? DEFAULT_TRANSACTION_GUARD;

  if (!request || typeof request !== 'object') {
    return buildFailedTransaction(
      roster,
      inventory,
      mode,
      'INVALID_SAVE_DATA',
      'Upgrade request is missing or invalid.'
    );
  }

  if (request.confirmed !== true) {
    return buildFailedTransaction(
      roster,
      inventory,
      mode,
      'CONFIRMATION_REQUIRED',
      'Explicit confirmation is required before consuming Skill Upgrade materials and Gold.'
    );
  }

  const txId =
    typeof request.transactionId === 'string' && request.transactionId.trim().length > 0
      ? request.transactionId.trim()
      : null;

  if (txId && guard.processedTransactionIds.has(txId)) {
    return buildFailedTransaction(
      roster,
      inventory,
      mode,
      'DUPLICATE_TRANSACTION',
      `Duplicate transaction rejected: "${txId}" has already been processed.`
    );
  }

  // Validate expectedTargetLevel strictly before computing upgrade
  if (!isValidSkillLevel(request.expectedTargetLevel)) {
    return buildFailedTransaction(
      roster,
      inventory,
      mode,
      'INVALID_TARGET_LEVEL',
      `Invalid target Skill Level: ${String(request.expectedTargetLevel)}.`
    );
  }

  // Re-evaluate live preview against current roster & inventory
  const livePreview =
    mode === 'MAX'
      ? previewMaxSkillUpgrade(roster, inventory, request.riderId, request.slotKey, request.formId)
      : previewSingleSkillUpgrade(
          roster,
          inventory,
          request.riderId,
          request.slotKey,
          request.formId
        );

  if (!livePreview.eligible || !livePreview.snapshot || !livePreview.collectibleId) {
    return buildFailedTransaction(
      roster,
      inventory,
      mode,
      livePreview.reason,
      livePreview.error ?? 'Skill Upgrade requirements not met.',
      livePreview
    );
  }

  const inFlightKey = `${livePreview.collectibleId}:${request.slotKey}`;
  if (guard.inFlightKeys.has(inFlightKey)) {
    return buildFailedTransaction(
      roster,
      inventory,
      mode,
      'DUPLICATE_TRANSACTION',
      `Another upgrade transaction is already in progress for "${inFlightKey}".`,
      livePreview
    );
  }

  guard.inFlightKeys.add(inFlightKey);
  try {
    // Reject stale snapshot if caller supplied one
    if (request.expectedSnapshot !== undefined && request.expectedSnapshot !== null) {
      if (!skillUpgradeSnapshotsMatch(request.expectedSnapshot, livePreview.snapshot)) {
        return buildFailedTransaction(
          roster,
          inventory,
          mode,
          'STALE_PREVIEW',
          'Skill Upgrade preview is stale because Rider state, level, or resource balances changed.',
          livePreview
        );
      }
    }

    // Never silently reduce or alter the confirmed target level
    if (livePreview.projectedLevel !== request.expectedTargetLevel) {
      return buildFailedTransaction(
        roster,
        inventory,
        mode,
        'TARGET_MISMATCH',
        `Confirmed target Level ${request.expectedTargetLevel} does not match current eligible target Level ${livePreview.projectedLevel}.`,
        livePreview
      );
    }

    const collectibleId = livePreview.collectibleId;
    const prevRecord = roster.ownedRiders[collectibleId];
    if (!prevRecord || prevRecord.ownershipStatus !== 'OWNED') {
      return buildFailedTransaction(
        roster,
        inventory,
        mode,
        'NOT_OWNED',
        `Rider "${collectibleId}" is not owned.`,
        livePreview
      );
    }

    const currentLevel = livePreview.snapshot.currentLevel;
    const targetLevel = livePreview.snapshot.targetLevel;
    const requiredCost = livePreview.requiredCost;

    // Independently recompute cumulative step cost to prevent tampered snapshots
    const authoritativeCost = getCumulativeSkillUpgradeCost(currentLevel, targetLevel);
    if (!authoritativeCost || !costsMatch(authoritativeCost, requiredCost)) {
      return buildFailedTransaction(
        roster,
        inventory,
        mode,
        'STALE_PREVIEW',
        'Computed upgrade cost failed integrity validation.',
        livePreview
      );
    }

    // Final negative-balance safety check
    const nextBalances = subtractCostFromBalances(
      livePreview.snapshot.balances,
      authoritativeCost
    );
    if (hasAnyNegativeBalance(nextBalances)) {
      return buildFailedTransaction(
        roster,
        inventory,
        mode,
        'NEGATIVE_BALANCE_PREVENTED',
        'Insufficient resources — negative balance prevented.',
        livePreview
      );
    }

    // Build next inventory preserving ALL unrelated items, cards, EXP credit, and session history
    const nextItems: PlayerInventoryState['items'] = {
      ...inventory.items,
      skill_manual_basic: nextBalances.materials.skill_manual_basic,
      skill_manual_advanced: nextBalances.materials.skill_manual_advanced,
      skill_manual_master: nextBalances.materials.skill_manual_master,
      skill_mastery_core: nextBalances.materials.skill_mastery_core,
    };

    const nextInventory: PlayerInventoryState = {
      ...inventory,
      gold: nextBalances.gold,
      items: nextItems,
    };

    // Build next roster updating ONLY the selected skill slot on the authoritative collectible
    const existingLevels = validateAndReadSkillLevels(prevRecord);
    if (!existingLevels.ok) {
      return buildFailedTransaction(
        roster,
        inventory,
        mode,
        'INVALID_SAVE_DATA',
        existingLevels.error,
        livePreview
      );
    }

    const nextSkillLevels: SkillLevelMap = {
      ...existingLevels.levels,
      [request.slotKey]: targetLevel,
    };

    const nextRecord: PlayerRiderRecord = {
      ...prevRecord,
      skillLevels: nextSkillLevels,
    };

    const nextRoster: PlayerRosterSaveData = {
      ...roster,
      ownedRiders: {
        ...roster.ownedRiders,
        [collectibleId]: nextRecord,
      },
    };

    // Optional atomic persistence commit with rollback on failure or thrown exception
    if (options?.persist) {
      try {
        const persistResult = options.persist(nextRoster, nextInventory);
        if (!persistResult || !persistResult.ok) {
          return buildFailedTransaction(
            roster,
            inventory,
            mode,
            'PERSISTENCE_FAILED',
            persistResult?.error ?? 'Failed to persist Skill Upgrade transaction; changes rolled back.',
            livePreview
          );
        }
      } catch (err) {
        return buildFailedTransaction(
          roster,
          inventory,
          mode,
          'PERSISTENCE_FAILED',
          err instanceof Error
            ? `Persistence error: ${err.message}; changes rolled back.`
            : 'Persistence error; changes rolled back.',
          livePreview
        );
      }
    }

    if (txId) {
      recordProcessedTransactionId(guard, txId);
    }

    return {
      ok: true,
      reason: 'ELIGIBLE',
      mode,
      previousLevel: currentLevel,
      newLevel: targetLevel,
      levelsGained: targetLevel - currentLevel,
      consumedCost: authoritativeCost,
      nextRoster,
      nextInventory,
      preview: livePreview,
    };
  } finally {
    guard.inFlightKeys.delete(inFlightKey);
  }
}

/** Convenience wrapper executing a single (+1) upgrade through the shared atomic executor. */
export function executeSingleSkillUpgrade(
  roster: PlayerRosterSaveData,
  inventory: PlayerInventoryState,
  request: Omit<SkillUpgradeTransactionRequest, 'mode'>,
  options?: SkillUpgradeTransactionOptions
): SkillUpgradeTransactionResult {
  return executeSkillUpgrade(roster, inventory, { ...request, mode: 'SINGLE' }, options);
}

/** Convenience wrapper executing a confirmed MAX upgrade through the shared atomic executor. */
export function executeMaxSkillUpgrade(
  roster: PlayerRosterSaveData,
  inventory: PlayerInventoryState,
  request: Omit<SkillUpgradeTransactionRequest, 'mode'>,
  options?: SkillUpgradeTransactionOptions
): SkillUpgradeTransactionResult {
  return executeSkillUpgrade(roster, inventory, { ...request, mode: 'MAX' }, options);
}
