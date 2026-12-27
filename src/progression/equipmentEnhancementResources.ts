/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 03.5.5-C2
 * Equipment Enhancement Materials, Costs, Allocation & Transaction Preparation (V1.0).
 *
 * Strict scope:
 *  - Gold cost resolver (`GoldCost = AcceptedEXP * 2`).
 *  - Bounded O(1) denomination-based Material Allocation for Manual, Auto, and MAX modes.
 *  - Credit-first usage, whole Stone preservation, and exact EXP Credit refund calculation.
 *  - Read-only Resource Preview combining C1 Enhancement Core and B1 Main Stat Resolver.
 *  - Inactive future atomic Enhancement Transaction preparation & stale/duplicate validation.
 *  - ZERO resource mutation, ZERO inventory grants, ZERO RNG, ZERO C3 milestone execution,
 *    ZERO Equipment Sale, ZERO UI, ZERO Combat Engine changes.
 */

import {
  EQUIPMENT_ENHANCEMENT_MAX_LEVEL,
  EQUIPMENT_ENHANCEMENT_MILESTONES,
  EQUIPMENT_ENHANCEMENT_RULES_VERSION,
  MAX_EQUIPMENT_SUB_STATS,
  auditEquipmentSubStatHistory,
  calculateEquipmentEnhancement,
  generateSubStatRoll,
  getEquipmentEnhancementRemainingCapacity,
  isSafeNonNegativeIntegerExp,
  isValidEquipmentEnhancementLevel,
  isValidEquipmentStatId,
  previewEquipmentEnhancement,
  selectNewSubStatType,
  sumSubStatRollValues,
  validateEquipmentEnhancementState,
  validateEquipmentInstance,
} from './equipmentDatabase';
import type {
  CommittedEquipmentEnhancementTxRecord,
  EnhancementCalculationErrorCode,
  EquipmentInstance,
  EquipmentModifierKind,
  EquipmentRarity,
  EquipmentRngInput,
  EquipmentStatId,
  EquipmentSubStatEntry,
  ExecutedSubStatMilestoneRoll,
  StandardEquipmentSlot,
} from './equipmentDatabase';
import {
  EQUIPMENT_ENHANCEMENT_MATERIAL_ORDER,
  EQUIPMENT_ENHANCEMENT_STONE_ITEM_ID,
  EQUIPMENT_EXP_CREDIT_RESOURCE_ID,
  MAX_EQUIPMENT_ENHANCEMENT_TX_RECORDS,
  getEquipmentEnhancementMaterialExpValue,
  getInventoryItemCount,
  savePlayerInventory,
} from './itemDatabase';
import type {
  EquipmentEnhancementMaterialId,
  InventorySaveResult,
  PlayerInventoryState,
} from './itemDatabase';

// =============================================================================
// 1. CONSTANTS & RESOURCE RULES (V1.0)
// =============================================================================

export const EQUIPMENT_ENHANCEMENT_RESOURCE_RULES_VERSION = '1.0.0' as const;
export const EQUIPMENT_ENHANCEMENT_GOLD_PER_EXP = 2 as const;

export type EquipmentEnhancementSelectionMode = 'MANUAL' | 'AUTO' | 'MAX';

export const EQUIPMENT_ENHANCEMENT_RESOURCE_POLICY = Object.freeze({
  rulesVersion: EQUIPMENT_ENHANCEMENT_RESOURCE_RULES_VERSION,
  goldPerAcceptedExp: EQUIPMENT_ENHANCEMENT_GOLD_PER_EXP,
  universalAcrossStandardSlotsAndRarities: true,
  expiring: false,
  usableForRiderExp: false,
  creditSellable: false,
  creditExchangeableForStones: false,
  exclusiveEquipmentAllowed: false,
  enhancementTransactionActive: true,
});

export interface EquipmentEnhancementMaterialCounts {
  readonly enhancement_stone_basic: number;
  readonly enhancement_stone_advanced: number;
  readonly enhancement_stone_master: number;
  readonly equipment_exp_credit: number;
}

export type PartialEquipmentEnhancementMaterialCounts = Partial<
  Record<EquipmentEnhancementMaterialId, number>
>;

export function createZeroEnhancementMaterialCounts(): EquipmentEnhancementMaterialCounts {
  return {
    enhancement_stone_basic: 0,
    enhancement_stone_advanced: 0,
    enhancement_stone_master: 0,
    equipment_exp_credit: 0,
  };
}

// =============================================================================
// 2. SAFE ARITHMETIC & ERROR TYPES
// =============================================================================

export type EnhancementResourceErrorCode =
  | EnhancementCalculationErrorCode
  | 'INVALID_SELECTION_MODE'
  | 'INVALID_MATERIAL_ID'
  | 'INVALID_MATERIAL_QUANTITY'
  | 'INVALID_GOLD_BALANCE'
  | 'ARITHMETIC_OVERFLOW'
  | 'SELECTION_EXCEEDS_INVENTORY'
  | 'INSUFFICIENT_GOLD'
  | 'INSUFFICIENT_MATERIALS'
  | 'RESOURCE_CONSERVATION_FAILED'
  | 'MISSING_INSTANCE_ID'
  | 'TRANSACTION_INACTIVE'
  | 'INVALID_TRANSACTION_ID'
  | 'EQUIPMENT_NOT_FOUND'
  | 'STALE_EQUIPMENT_STATE'
  | 'STALE_RESOURCE_STATE'
  | 'MILESTONE_ALREADY_EXECUTED'
  | 'INVALID_MILESTONE'
  | 'INCOMPLETE_LEGACY_ROLL_HISTORY'
  | 'INVALID_RNG_VALUE'
  | 'NO_ELIGIBLE_CANDIDATES'
  | 'INVALID_STAT_ID'
  | 'PERSISTENCE_FAILED'
  | 'VALIDATION_FAILED';

export interface EnhancementResourceFailure {
  readonly ok: false;
  readonly code: EnhancementResourceErrorCode;
  readonly message: string;
}

function safeAdd(a: number, b: number): number | null {
  if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || a < 0 || b < 0) {
    return null;
  }
  if (a > Number.MAX_SAFE_INTEGER - b) {
    return null;
  }
  return a + b;
}

function safeMul(a: number, b: number): number | null {
  if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || a < 0 || b < 0) {
    return null;
  }
  if (a === 0 || b === 0) {
    return 0;
  }
  if (a > Math.floor(Number.MAX_SAFE_INTEGER / b)) {
    return null;
  }
  return a * b;
}

function getMaterialUnitExp() {
  const basic = getEquipmentEnhancementMaterialExpValue(EQUIPMENT_ENHANCEMENT_STONE_ITEM_ID.BASIC);
  const advanced = getEquipmentEnhancementMaterialExpValue(
    EQUIPMENT_ENHANCEMENT_STONE_ITEM_ID.ADVANCED
  );
  const master = getEquipmentEnhancementMaterialExpValue(EQUIPMENT_ENHANCEMENT_STONE_ITEM_ID.MASTER);
  const credit = getEquipmentEnhancementMaterialExpValue(EQUIPMENT_EXP_CREDIT_RESOURCE_ID);
  return { basic, advanced, master, credit };
}

const VALID_MATERIAL_SET: ReadonlySet<string> = new Set(EQUIPMENT_ENHANCEMENT_MATERIAL_ORDER);

export function normalizeEnhancementMaterialCounts(
  raw: PartialEquipmentEnhancementMaterialCounts | undefined
):
  | { readonly ok: true; readonly counts: EquipmentEnhancementMaterialCounts }
  | EnhancementResourceFailure {
  const counts: Record<EquipmentEnhancementMaterialId, number> = {
    enhancement_stone_basic: 0,
    enhancement_stone_advanced: 0,
    enhancement_stone_master: 0,
    equipment_exp_credit: 0,
  };
  if (!raw) {
    return { ok: true, counts };
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      ok: false,
      code: 'INVALID_MATERIAL_QUANTITY',
      message: 'Material selection must be an object mapping material IDs to quantities.',
    };
  }
  for (const [key, value] of Object.entries(raw)) {
    if (!VALID_MATERIAL_SET.has(key)) {
      return {
        ok: false,
        code: 'INVALID_MATERIAL_ID',
        message: `Unknown Equipment Enhancement material ID "${key}".`,
      };
    }
    if (value === undefined) {
      continue;
    }
    if (!isSafeNonNegativeIntegerExp(value)) {
      return {
        ok: false,
        code: 'INVALID_MATERIAL_QUANTITY',
        message: `Quantity for "${key}" must be a non-negative safe integer (got ${String(value)}).`,
      };
    }
    counts[key as EquipmentEnhancementMaterialId] = value;
  }
  return { ok: true, counts };
}

export function getAvailableEnhancementMaterials(
  inventory: Pick<PlayerInventoryState, 'items'> | null | undefined
): EquipmentEnhancementMaterialCounts {
  return {
    enhancement_stone_basic: getInventoryItemCount(
      inventory as PlayerInventoryState,
      EQUIPMENT_ENHANCEMENT_STONE_ITEM_ID.BASIC
    ),
    enhancement_stone_advanced: getInventoryItemCount(
      inventory as PlayerInventoryState,
      EQUIPMENT_ENHANCEMENT_STONE_ITEM_ID.ADVANCED
    ),
    enhancement_stone_master: getInventoryItemCount(
      inventory as PlayerInventoryState,
      EQUIPMENT_ENHANCEMENT_STONE_ITEM_ID.MASTER
    ),
    equipment_exp_credit: getInventoryItemCount(
      inventory as PlayerInventoryState,
      EQUIPMENT_EXP_CREDIT_RESOURCE_ID
    ),
  };
}

export function sumEnhancementMaterialExp(
  counts: EquipmentEnhancementMaterialCounts
): { readonly ok: true; readonly totalExp: number } | EnhancementResourceFailure {
  const unit = getMaterialUnitExp();
  const bExp = safeMul(counts.enhancement_stone_basic, unit.basic);
  const aExp = safeMul(counts.enhancement_stone_advanced, unit.advanced);
  const mExp = safeMul(counts.enhancement_stone_master, unit.master);
  const cExp = safeMul(counts.equipment_exp_credit, unit.credit);
  if (bExp === null || aExp === null || mExp === null || cExp === null) {
    return {
      ok: false,
      code: 'ARITHMETIC_OVERFLOW',
      message: 'Enhancement material EXP calculation exceeded safe integer range.',
    };
  }
  const s1 = safeAdd(bExp, aExp);
  const s2 = s1 === null ? null : safeAdd(s1, mExp);
  const total = s2 === null ? null : safeAdd(s2, cExp);
  if (total === null) {
    return {
      ok: false,
      code: 'ARITHMETIC_OVERFLOW',
      message: 'Total Enhancement material EXP exceeded safe integer range.',
    };
  }
  return { ok: true, totalExp: total };
}

// =============================================================================
// 3. GOLD COST RESOLVER
// =============================================================================

export type EquipmentEnhancementGoldCostResult =
  | {
      readonly ok: true;
      readonly acceptedExp: number;
      readonly goldPerExp: number;
      readonly goldCost: number;
    }
  | EnhancementResourceFailure;

/**
 * Pure Gold Cost Resolver:
 *   GoldCost = AcceptedEXP * 2
 * Charges Gold strictly for newly accepted EXP (including partial EXP).
 */
export function calculateEquipmentEnhancementGoldCost(
  acceptedExp: number
): EquipmentEnhancementGoldCostResult {
  if (!isSafeNonNegativeIntegerExp(acceptedExp)) {
    return {
      ok: false,
      code: 'INVALID_OFFERED_EXP',
      message: `Accepted EXP must be a non-negative safe integer (got ${String(acceptedExp)}).`,
    };
  }
  const goldCost = safeMul(acceptedExp, EQUIPMENT_ENHANCEMENT_GOLD_PER_EXP);
  if (goldCost === null) {
    return {
      ok: false,
      code: 'ARITHMETIC_OVERFLOW',
      message: 'Enhancement Gold cost exceeded safe integer range.',
    };
  }
  return {
    ok: true,
    acceptedExp,
    goldPerExp: EQUIPMENT_ENHANCEMENT_GOLD_PER_EXP,
    goldCost,
  };
}

// =============================================================================
// 4. BOUNDED O(1) CREDIT-FIRST OPTIMAL STONE ALLOCATOR
// =============================================================================

/**
 * Solves exact optimal Stone consumption in O(1) bounded arithmetic (zero unit loops).
 * Canonical ratios: Basic = 100 (1u), Advanced = 500 (5u), Master = 2000 (20u).
 * Guarantees:
 *  1. `consumedExp >= stoneNeed` (guaranteed feasible when total available >= stoneNeed).
 *  2. Globally minimizes excess EXP (`consumedExp - stoneNeed`).
 *  3. Among minimum-excess allocations, globally minimizes total Stone count (`m + a + b`).
 *  4. Deterministic tie-breaking (prefers larger denominations).
 */
function allocateOptimalStones(
  stoneNeedExp: number,
  availBasic: number,
  availAdvanced: number,
  availMaster: number
): {
  readonly basic: number;
  readonly advanced: number;
  readonly master: number;
} {
  if (stoneNeedExp <= 0) {
    return { basic: 0, advanced: 0, master: 0 };
  }

  // Convert to 100-EXP units (gcd of 100, 500, 2000 is 100)
  const unit = getMaterialUnitExp();
  const baseUnit = unit.basic; // 100
  const advRatio = unit.advanced / baseUnit; // 5
  const masterRatio = unit.master / baseUnit; // 20
  const masterPerAdv = unit.master / unit.advanced; // 4

  const k0 = Math.ceil(stoneNeedExp / baseUnit);

  // Step 1: Try exact match for k0 using largest denominations first (canonical -> min stones)
  const m0 = Math.min(availMaster, Math.floor(k0 / masterRatio));
  const remAfterM0 = k0 - m0 * masterRatio;
  const a0 = Math.min(availAdvanced, Math.floor(remAfterM0 / advRatio));
  const remAfterA0 = remAfterM0 - a0 * advRatio;
  const b0 = Math.min(availBasic, remAfterA0);

  if (m0 * masterRatio + a0 * advRatio + b0 === k0) {
    return { basic: b0, advanced: a0, master: m0 };
  }

  // Step 2: Basic stones alone cannot bridge the remainder to k0.
  // Any minimal overshoot above k0 must use strictly `q = 4*m + a >= ceil(max(0, k0 - availBasic) / 5)`.
  // Minimizing `q` strictly minimizes `k = max(k0, 5 * q)` and thus excess EXP.
  const needAboveBasic = Math.max(0, k0 - availBasic);
  const needQ = Math.ceil(needAboveBasic / advRatio);

  // Candidate A: exact q = needQ using maximum Masters
  const m1 = Math.min(availMaster, Math.floor(needQ / masterPerAdv));
  const a1 = needQ - m1 * masterPerAdv;
  if (a1 <= availAdvanced) {
    const kAchieved = m1 * masterRatio + a1 * advRatio;
    const b1 = Math.max(0, k0 - kAchieved);
    return { basic: b1, advanced: a1, master: m1 };
  }

  // Candidate B: insufficient Advanced stones for exact needQ -> bump Master by 1 (smallest feasible q > needQ)
  const m2 = m1 + 1;
  const a2 = 0;
  const kAchieved2 = m2 * masterRatio;
  const b2 = Math.max(0, k0 - kAchieved2);
  return { basic: b2, advanced: a2, master: m2 };
}

function subtractMaterialCounts(
  from: EquipmentEnhancementMaterialCounts,
  used: EquipmentEnhancementMaterialCounts
): EquipmentEnhancementMaterialCounts {
  return {
    enhancement_stone_basic: from.enhancement_stone_basic - used.enhancement_stone_basic,
    enhancement_stone_advanced: from.enhancement_stone_advanced - used.enhancement_stone_advanced,
    enhancement_stone_master: from.enhancement_stone_master - used.enhancement_stone_master,
    equipment_exp_credit: from.equipment_exp_credit - used.equipment_exp_credit,
  };
}

// =============================================================================
// 5. SHARED READ-ONLY RESOURCE PREVIEW
// =============================================================================

export type EnhancementResourceValidationStatus =
  | 'READY'
  | 'ALREADY_MAX'
  | 'NO_CHANGE'
  | 'INSUFFICIENT_GOLD'
  | 'INSUFFICIENT_MATERIALS';

export interface EquipmentEnhancementResourcePreviewInput {
  readonly instance: Pick<
    EquipmentInstance,
    'instanceId' | 'slot' | 'rarity' | 'enhancementLevel' | 'enhancementExp' | 'mainStat'
  > & { readonly subStats?: readonly EquipmentSubStatEntry[] };
  readonly mode: EquipmentEnhancementSelectionMode;
  readonly availableGold: number;
  readonly availableMaterials: PartialEquipmentEnhancementMaterialCounts;
  /** Only used in `MANUAL` mode — restricts consumption strictly to player-selected pool. */
  readonly selectedMaterials?: PartialEquipmentEnhancementMaterialCounts;
  /** Target Enhancement Level ceiling. Defaults to +15 (MAX mode always uses +15). */
  readonly targetLevel?: number;
}

export interface EquipmentEnhancementResourcePreviewSuccess {
  readonly ok: true;
  readonly rulesVersion: typeof EQUIPMENT_ENHANCEMENT_RESOURCE_RULES_VERSION;
  readonly coreRulesVersion: typeof EQUIPMENT_ENHANCEMENT_RULES_VERSION;
  readonly instanceId: string;
  readonly slot: StandardEquipmentSlot;
  readonly rarity: EquipmentRarity;
  readonly mode: EquipmentEnhancementSelectionMode;
  readonly targetLevel: number;
  readonly selectedMaterials: EquipmentEnhancementMaterialCounts;
  readonly consumedMaterials: EquipmentEnhancementMaterialCounts;
  readonly unconsumedMaterials: EquipmentEnhancementMaterialCounts;
  readonly selectedResourceExp: number;
  readonly consumedResourceExp: number;
  readonly unconsumedResourceExp: number;
  readonly offeredExp: number;
  readonly acceptedExp: number;
  readonly refundedCredit: number;
  readonly goldCost: number;
  readonly availableGold: number;
  readonly remainingGold: number;
  readonly currentLevel: number;
  readonly projectedLevel: number;
  readonly levelsGained: number;
  readonly currentStoredExp: number;
  readonly projectedStoredExp: number;
  readonly remainingCapacityToTarget: number;
  readonly remainingCapacityToMax: number;
  readonly isMaxLevel: boolean;
  readonly nextLevelRequiredExp: number | null;
  readonly mainStatId: EquipmentStatId;
  readonly mainStatModifierType: EquipmentModifierKind;
  readonly mainStatUnit: 'FLAT' | 'PERCENT_POINTS';
  readonly currentMainStatValue: number;
  readonly projectedMainStatValue: number;
  readonly mainStatDelta: number;
  readonly crossedMilestones: readonly number[];
  readonly pendingSubStatRollCount: number;
  readonly pendingUnlockCount: number;
  readonly pendingUpgradeCount: number;
  readonly validationStatus: EnhancementResourceValidationStatus;
}

export type EquipmentEnhancementResourcePreviewResult =
  | EquipmentEnhancementResourcePreviewSuccess
  | EnhancementResourceFailure;

/**
 * Pure read-only Enhancement Resource Preview supporting Manual, Auto, and MAX modes.
 * Enforces strict conservation:
 *   SelectedResourceEXP = AcceptedEXP + RefundedCredit + UnconsumedResourceEXP
 *   ConsumedResourceEXP = AcceptedEXP + RefundedCredit
 *   GoldCost            = AcceptedEXP * 2
 * Never mutates state, invokes RNG, consumes resources, or writes save data.
 */
export function previewEquipmentEnhancementResources(
  input: EquipmentEnhancementResourcePreviewInput
): EquipmentEnhancementResourcePreviewResult {
  const { instance, mode, availableGold } = input;

  if (!instance || typeof instance.instanceId !== 'string' || instance.instanceId.length === 0) {
    return {
      ok: false,
      code: 'MISSING_INSTANCE_ID',
      message: 'Equipment instance must have a non-empty instanceId.',
    };
  }
  if (mode !== 'MANUAL' && mode !== 'AUTO' && mode !== 'MAX') {
    return {
      ok: false,
      code: 'INVALID_SELECTION_MODE',
      message: `Invalid Enhancement selection mode "${String(mode)}".`,
    };
  }
  if (!isSafeNonNegativeIntegerExp(availableGold)) {
    return {
      ok: false,
      code: 'INVALID_GOLD_BALANCE',
      message: `Available Gold must be a non-negative safe integer (got ${String(availableGold)}).`,
    };
  }
  if (!instance.mainStat || !isValidEquipmentStatId(instance.mainStat.statId)) {
    return {
      ok: false,
      code: 'INVALID_MAIN_STAT',
      message: 'Equipment instance has an invalid or missing mainStat.',
    };
  }

  const stateError = validateEquipmentEnhancementState(
    instance.slot,
    instance.rarity,
    instance.enhancementLevel,
    instance.enhancementExp
  );
  if (stateError) {
    return stateError;
  }

  const targetLevel =
    mode === 'MAX'
      ? EQUIPMENT_ENHANCEMENT_MAX_LEVEL
      : (input.targetLevel ?? EQUIPMENT_ENHANCEMENT_MAX_LEVEL);
  if (!isValidEquipmentEnhancementLevel(targetLevel)) {
    return {
      ok: false,
      code: 'INVALID_TARGET_LEVEL',
      message: `Target level must be an integer 0..15 (got ${String(targetLevel)}).`,
    };
  }
  if (targetLevel < instance.enhancementLevel) {
    return {
      ok: false,
      code: 'TARGET_BELOW_CURRENT_LEVEL',
      message: `Target level (+${targetLevel}) cannot be below current level (+${instance.enhancementLevel}).`,
    };
  }

  const availNorm = normalizeEnhancementMaterialCounts(input.availableMaterials);
  if (!availNorm.ok) {
    return availNorm;
  }
  const available = availNorm.counts;

  let selected: EquipmentEnhancementMaterialCounts;
  if (mode === 'MANUAL') {
    const selNorm = normalizeEnhancementMaterialCounts(input.selectedMaterials);
    if (!selNorm.ok) {
      return selNorm;
    }
    selected = selNorm.counts;
    for (const id of EQUIPMENT_ENHANCEMENT_MATERIAL_ORDER) {
      if (selected[id] > available[id]) {
        return {
          ok: false,
          code: 'SELECTION_EXCEEDS_INVENTORY',
          message: `Selected quantity for "${id}" (${selected[id]}) exceeds available balance (${available[id]}).`,
        };
      }
    }
  } else {
    selected = { ...available };
  }

  const selectedExpRes = sumEnhancementMaterialExp(selected);
  if (!selectedExpRes.ok) {
    return selectedExpRes;
  }
  const selectedResourceExp = selectedExpRes.totalExp;

  const capRes = getEquipmentEnhancementRemainingCapacity(
    instance.enhancementLevel,
    instance.enhancementExp,
    instance.rarity,
    targetLevel,
    instance.slot
  );
  if (!capRes.ok) {
    return capRes;
  }
  const targetRemainingCapacity = capRes.remainingCapacity;
  const maxAffordableExp = Math.floor(availableGold / EQUIPMENT_ENHANCEMENT_GOLD_PER_EXP);

  const acceptedExp = Math.min(targetRemainingCapacity, selectedResourceExp, maxAffordableExp);

  // Credit-first allocation within the selected pool (never consumes unnecessary whole Stones)
  const creditUsed = Math.min(selected.equipment_exp_credit, acceptedExp);
  const stoneNeedExp = acceptedExp - creditUsed;
  const stoneAlloc = allocateOptimalStones(
    stoneNeedExp,
    selected.enhancement_stone_basic,
    selected.enhancement_stone_advanced,
    selected.enhancement_stone_master
  );

  const consumedMaterials: EquipmentEnhancementMaterialCounts = {
    enhancement_stone_basic: stoneAlloc.basic,
    enhancement_stone_advanced: stoneAlloc.advanced,
    enhancement_stone_master: stoneAlloc.master,
    equipment_exp_credit: creditUsed,
  };
  const unconsumedMaterials = subtractMaterialCounts(selected, consumedMaterials);

  const consumedExpRes = sumEnhancementMaterialExp(consumedMaterials);
  if (!consumedExpRes.ok) {
    return consumedExpRes;
  }
  const unconsumedExpRes = sumEnhancementMaterialExp(unconsumedMaterials);
  if (!unconsumedExpRes.ok) {
    return unconsumedExpRes;
  }

  const consumedResourceExp = consumedExpRes.totalExp;
  const unconsumedResourceExp = unconsumedExpRes.totalExp;
  const refundedCredit = consumedResourceExp - acceptedExp;

  const goldRes = calculateEquipmentEnhancementGoldCost(acceptedExp);
  if (!goldRes.ok) {
    return goldRes;
  }
  const goldCost = goldRes.goldCost;
  const remainingGold = availableGold - goldCost;

  // Strict conservation invariants
  if (
    refundedCredit < 0 ||
    selectedResourceExp !== acceptedExp + refundedCredit + unconsumedResourceExp ||
    consumedResourceExp !== acceptedExp + refundedCredit ||
    goldCost !== acceptedExp * EQUIPMENT_ENHANCEMENT_GOLD_PER_EXP
  ) {
    return {
      ok: false,
      code: 'RESOURCE_CONSERVATION_FAILED',
      message: 'Enhancement resource conservation invariant failed.',
    };
  }

  // Delegate progression & Main Stat preview to Phase 03.5.5-C1 + B1
  const preview = previewEquipmentEnhancement(instance, acceptedExp, { targetLevel });
  if (!preview.ok) {
    return preview;
  }

  let validationStatus: EnhancementResourceValidationStatus;
  if (instance.enhancementLevel === EQUIPMENT_ENHANCEMENT_MAX_LEVEL) {
    validationStatus = 'ALREADY_MAX';
  } else if (targetLevel === instance.enhancementLevel) {
    validationStatus = 'NO_CHANGE';
  } else if (acceptedExp > 0) {
    validationStatus = 'READY';
  } else if (maxAffordableExp === 0) {
    validationStatus = 'INSUFFICIENT_GOLD';
  } else {
    validationStatus = 'INSUFFICIENT_MATERIALS';
  }

  let pendingUnlockCount = 0;
  let pendingUpgradeCount = 0;
  if (Array.isArray(instance.subStats)) {
    let projectedSubStatCount = Math.min(MAX_EQUIPMENT_SUB_STATS, instance.subStats.length);
    for (let i = 0; i < preview.crossedMilestones.length; i += 1) {
      if (projectedSubStatCount < MAX_EQUIPMENT_SUB_STATS) {
        pendingUnlockCount += 1;
        projectedSubStatCount += 1;
      } else {
        pendingUpgradeCount += 1;
      }
    }
  }

  return {
    ok: true,
    rulesVersion: EQUIPMENT_ENHANCEMENT_RESOURCE_RULES_VERSION,
    coreRulesVersion: EQUIPMENT_ENHANCEMENT_RULES_VERSION,
    instanceId: instance.instanceId,
    slot: preview.slot,
    rarity: preview.rarity,
    mode,
    targetLevel,
    selectedMaterials: Object.freeze({ ...selected }),
    consumedMaterials: Object.freeze({ ...consumedMaterials }),
    unconsumedMaterials: Object.freeze({ ...unconsumedMaterials }),
    selectedResourceExp,
    consumedResourceExp,
    unconsumedResourceExp,
    offeredExp: selectedResourceExp,
    acceptedExp,
    refundedCredit,
    goldCost,
    availableGold,
    remainingGold,
    currentLevel: preview.currentLevel,
    projectedLevel: preview.projectedLevel,
    levelsGained: preview.levelsGained,
    currentStoredExp: preview.currentStoredExp,
    projectedStoredExp: preview.remainingStoredExp,
    remainingCapacityToTarget: preview.remainingCapacityToTarget,
    remainingCapacityToMax: preview.remainingCapacityToMax,
    isMaxLevel: preview.isMaxLevel,
    nextLevelRequiredExp: preview.nextLevelRequiredExp,
    mainStatId: preview.mainStatId,
    mainStatModifierType: preview.mainStatModifierType,
    mainStatUnit: preview.mainStatUnit,
    currentMainStatValue: preview.currentMainStatValue,
    projectedMainStatValue: preview.projectedMainStatValue,
    mainStatDelta: preview.mainStatDelta,
    crossedMilestones: preview.crossedMilestones,
    pendingSubStatRollCount: preview.pendingSubStatRollCount,
    pendingUnlockCount,
    pendingUpgradeCount,
    validationStatus,
  };
}

/**
 * Convenience read-only helper reading available Gold & Enhancement materials
 * directly from `PlayerInventoryState`. Never mutates the inventory.
 */
export function previewEquipmentEnhancementFromInventory(
  instance: EquipmentInstance,
  inventory: Pick<PlayerInventoryState, 'gold' | 'items'>,
  mode: EquipmentEnhancementSelectionMode,
  options?: {
    readonly selectedMaterials?: PartialEquipmentEnhancementMaterialCounts;
    readonly targetLevel?: number;
  }
): EquipmentEnhancementResourcePreviewResult {
  return previewEquipmentEnhancementResources({
    instance,
    mode,
    availableGold: inventory.gold,
    availableMaterials: getAvailableEnhancementMaterials(inventory),
    selectedMaterials: options?.selectedMaterials,
    targetLevel: options?.targetLevel,
  });
}

// =============================================================================
// 6. FUTURE ATOMIC TRANSACTION PREPARATION CONTRACT (INACTIVE UNTIL C3)
// =============================================================================

export interface PreparedEnhancementEquipmentSnapshot {
  readonly instanceId: string;
  readonly slot: StandardEquipmentSlot;
  readonly rarity: EquipmentRarity;
  readonly enhancementLevel: number;
  readonly enhancementExp: number;
  readonly mainStatId: EquipmentStatId;
}

export interface PreparedEnhancementResourceSnapshot {
  readonly gold: number;
  readonly materials: EquipmentEnhancementMaterialCounts;
}

export interface PreparedEquipmentEnhancementTransaction {
  readonly active: true;
  readonly executionAllowed: true;
  readonly rulesVersion: typeof EQUIPMENT_ENHANCEMENT_RESOURCE_RULES_VERSION;
  readonly transactionId: string;
  readonly equipmentSnapshot: PreparedEnhancementEquipmentSnapshot;
  readonly resourceSnapshot: PreparedEnhancementResourceSnapshot;
  readonly preview: EquipmentEnhancementResourcePreviewSuccess;
  /** Actual accepted EXP to be recorded independently as eligible sale investment in C3+. */
  readonly eligibleInvestmentDelta: number;
  readonly pendingMilestonesForC3: readonly number[];
  readonly requiresRollbackOnFailure: true;
}

export type PrepareEnhancementTransactionResult =
  | {
      readonly ok: true;
      readonly transaction: PreparedEquipmentEnhancementTransaction;
    }
  | EnhancementResourceFailure;

/**
 * Prepares an immutable future atomic Enhancement transaction descriptor.
 * INACTIVE in Phase 03.5.5-C2: does NOT execute, mutate state, consume resources,
 * grant EXP Credits, or trigger Sub Stat Milestone Rolls.
 */
export function prepareEquipmentEnhancementTransaction(
  transactionId: string,
  instance: EquipmentInstance,
  inventory: Pick<PlayerInventoryState, 'gold' | 'items'>,
  mode: EquipmentEnhancementSelectionMode,
  options?: {
    readonly selectedMaterials?: PartialEquipmentEnhancementMaterialCounts;
    readonly targetLevel?: number;
  }
): PrepareEnhancementTransactionResult {
  if (typeof transactionId !== 'string' || transactionId.trim().length === 0) {
    return {
      ok: false,
      code: 'INVALID_SELECTION_MODE',
      message: 'Transaction ID must be a non-empty string.',
    };
  }

  const availableMaterials = getAvailableEnhancementMaterials(inventory);
  const preview = previewEquipmentEnhancementResources({
    instance,
    mode,
    availableGold: inventory.gold,
    availableMaterials,
    selectedMaterials: options?.selectedMaterials,
    targetLevel: options?.targetLevel,
  });
  if (!preview.ok) {
    return preview;
  }

  if (preview.validationStatus === 'INSUFFICIENT_GOLD') {
    return {
      ok: false,
      code: 'INSUFFICIENT_GOLD',
      message: 'Insufficient Gold for Enhancement.',
    };
  }
  if (preview.validationStatus === 'INSUFFICIENT_MATERIALS') {
    return {
      ok: false,
      code: 'INSUFFICIENT_MATERIALS',
      message: 'Insufficient Enhancement materials.',
    };
  }

  const transaction: PreparedEquipmentEnhancementTransaction = Object.freeze({
    active: true,
    executionAllowed: true,
    rulesVersion: EQUIPMENT_ENHANCEMENT_RESOURCE_RULES_VERSION,
    transactionId,
    equipmentSnapshot: Object.freeze({
      instanceId: instance.instanceId,
      slot: preview.slot,
      rarity: preview.rarity,
      enhancementLevel: instance.enhancementLevel,
      enhancementExp: instance.enhancementExp,
      mainStatId: preview.mainStatId,
    }),
    resourceSnapshot: Object.freeze({
      gold: inventory.gold,
      materials: Object.freeze({ ...availableMaterials }),
    }),
    preview: Object.freeze(preview),
    eligibleInvestmentDelta: preview.acceptedExp,
    pendingMilestonesForC3: preview.crossedMilestones,
    requiresRollbackOnFailure: true,
  });

  return { ok: true, transaction };
}

export type PreparedEnhancementValidationIssueCode =
  | 'TRANSACTION_INACTIVE'
  | 'DUPLICATE_TRANSACTION'
  | 'STALE_EQUIPMENT_STATE'
  | 'STALE_RESOURCE_STATE'
  | 'INSUFFICIENT_GOLD'
  | 'INSUFFICIENT_MATERIAL';

export interface PreparedEnhancementValidationIssue {
  readonly code: PreparedEnhancementValidationIssueCode;
  readonly message: string;
}

export interface PreparedEnhancementValidationResult {
  readonly valid: boolean;
  readonly issues: readonly PreparedEnhancementValidationIssue[];
}

/**
 * Pure read-only guard validating whether a prepared transaction is still fresh
 * and non-duplicate before any future C3 execution engine attempts to commit it.
 */
export function validatePreparedEnhancementTransaction(
  prepared: PreparedEquipmentEnhancementTransaction,
  currentInstance: EquipmentInstance | null | undefined,
  currentInventory: Pick<PlayerInventoryState, 'gold' | 'items'> | null | undefined,
  processedTransactionIds?: ReadonlySet<string> | readonly string[]
): PreparedEnhancementValidationResult {
  const issues: PreparedEnhancementValidationIssue[] = [];

  if (!prepared.executionAllowed) {
    issues.push({
      code: 'TRANSACTION_INACTIVE',
      message: 'Enhancement transaction execution is disabled until Phase 03.5.5-C3.',
    });
  }

  const alreadyProcessed = Array.isArray(processedTransactionIds)
    ? processedTransactionIds.includes(prepared.transactionId)
    : processedTransactionIds instanceof Set
      ? processedTransactionIds.has(prepared.transactionId)
      : false;
  if (alreadyProcessed) {
    issues.push({
      code: 'DUPLICATE_TRANSACTION',
      message: `Transaction "${prepared.transactionId}" has already been processed.`,
    });
  }

  const eqSnap = prepared.equipmentSnapshot;
  if (
    !currentInstance ||
    currentInstance.instanceId !== eqSnap.instanceId ||
    currentInstance.slot !== eqSnap.slot ||
    currentInstance.rarity !== eqSnap.rarity ||
    currentInstance.enhancementLevel !== eqSnap.enhancementLevel ||
    currentInstance.enhancementExp !== eqSnap.enhancementExp ||
    currentInstance.mainStat?.statId !== eqSnap.mainStatId
  ) {
    issues.push({
      code: 'STALE_EQUIPMENT_STATE',
      message: 'Equipment state has changed since this transaction was prepared.',
    });
  }

  if (!currentInventory) {
    issues.push({
      code: 'STALE_RESOURCE_STATE',
      message: 'Inventory state is missing.',
    });
  } else {
    if (currentInventory.gold !== prepared.resourceSnapshot.gold) {
      issues.push({
        code: 'STALE_RESOURCE_STATE',
        message: 'Gold balance has changed since this transaction was prepared.',
      });
    }
    if (currentInventory.gold < prepared.preview.goldCost) {
      issues.push({
        code: 'INSUFFICIENT_GOLD',
        message: `Current Gold (${currentInventory.gold}) is below required Gold (${prepared.preview.goldCost}).`,
      });
    }
    const curMats = getAvailableEnhancementMaterials(currentInventory);
    for (const id of EQUIPMENT_ENHANCEMENT_MATERIAL_ORDER) {
      if (curMats[id] !== prepared.resourceSnapshot.materials[id]) {
        issues.push({
          code: 'STALE_RESOURCE_STATE',
          message: `Balance for "${id}" has changed since this transaction was prepared.`,
        });
      }
      if (curMats[id] < prepared.preview.consumedMaterials[id]) {
        issues.push({
          code: 'INSUFFICIENT_MATERIAL',
          message: `Current "${id}" (${curMats[id]}) is below required (${prepared.preview.consumedMaterials[id]}).`,
        });
      }
    }
  }

  return {
    valid: issues.length === 0,
    issues: Object.freeze(issues),
  };
}

// =============================================================================
// 7. PHASE 03.5.5-C3 — SUB STAT MILESTONE ROLLS & ATOMIC ENHANCEMENT SERVICE
// =============================================================================

function drawValidatedUnitRandom(rng?: EquipmentRngInput): number | null {
  const u = typeof rng === 'function' ? rng() : rng ? rng.next() : Math.random();
  if (typeof u !== 'number' || !Number.isFinite(u) || u < 0 || u >= 1) {
    return null;
  }
  return u;
}

function cloneSubStats(subStats: readonly EquipmentSubStatEntry[]): EquipmentSubStatEntry[] {
  return subStats.map((entry) => ({
    statId: entry.statId,
    value: entry.value,
    ...(Array.isArray(entry.rolls)
      ? {
          rolls: entry.rolls.map((r) => ({
            source: r.source,
            enhancementLevel: r.enhancementLevel,
            qualityId: r.qualityId,
            value: r.value,
          })),
        }
      : {}),
  }));
}

function cloneEquipmentInstance(instance: EquipmentInstance): EquipmentInstance {
  return {
    ...instance,
    mainStat: { statId: instance.mainStat.statId, value: instance.mainStat.value },
    subStats: cloneSubStats(instance.subStats),
  };
}

function cloneInventoryForEnhancement(
  inventory: PlayerInventoryState
): PlayerInventoryState {
  return {
    ...inventory,
    items: { ...inventory.items },
    equipmentInstances: { ...inventory.equipmentInstances },
    claimedBattleSessionIds: [...inventory.claimedBattleSessionIds],
    equipmentEnhancementTxRecords: inventory.equipmentEnhancementTxRecords
      ? { ...inventory.equipmentEnhancementTxRecords }
      : {},
  };
}

function hasMilestoneAlreadyExecuted(
  subStats: readonly EquipmentSubStatEntry[],
  milestone: number
): boolean {
  for (const sub of subStats) {
    if (!Array.isArray(sub.rolls)) {
      continue;
    }
    for (const roll of sub.rolls) {
      if (roll.source === 'milestone' && roll.enhancementLevel === milestone) {
        return true;
      }
    }
  }
  return false;
}

export type SubStatMilestoneRollExecutionResult =
  | {
      readonly ok: true;
      readonly executed: ExecutedSubStatMilestoneRoll;
      readonly nextSubStats: EquipmentSubStatEntry[];
    }
  | EnhancementResourceFailure;

/**
 * Pure single-milestone Sub Stat Roll executor reusing B2 V1.1 rules & RNG:
 *  - If `< 4` Sub Stats: unlocks 1 new eligible Sub Stat uniformly (excludes Main Stat & existing).
 *  - If `4` Sub Stats: upgrades 1 existing Sub Stat uniformly (25% equal probability each).
 *  - Adds individually rounded Roll value without multiplying historical values.
 *  - Preserves fractional SPD and refuses to fabricate missing legacy Roll History.
 */
export function executeSubStatMilestoneRoll(
  milestone: number,
  rarity: EquipmentRarity,
  mainStatId: EquipmentStatId,
  currentSubStats: readonly EquipmentSubStatEntry[],
  rng?: EquipmentRngInput
): SubStatMilestoneRollExecutionResult {
  if (!EQUIPMENT_ENHANCEMENT_MILESTONES.includes(milestone)) {
    return {
      ok: false,
      code: 'INVALID_MILESTONE',
      message: `Level +${String(milestone)} is not an approved Enhancement milestone.`,
    };
  }
  if (!Array.isArray(currentSubStats)) {
    return {
      ok: false,
      code: 'VALIDATION_FAILED',
      message: 'Sub stats must be an array.',
    };
  }
  if (hasMilestoneAlreadyExecuted(currentSubStats, milestone)) {
    return {
      ok: false,
      code: 'MILESTONE_ALREADY_EXECUTED',
      message: `Milestone +${milestone} has already been executed on this Equipment Instance.`,
    };
  }

  // Require complete Roll History before modifying existing stats (never fabricate legacy rolls)
  for (const sub of currentSubStats) {
    if (!Array.isArray(sub.rolls) || sub.rolls.length === 0) {
      return {
        ok: false,
        code: 'INCOMPLETE_LEGACY_ROLL_HISTORY',
        message: `Sub stat "${sub.statId}" is missing Roll History; refusing to fabricate historical rolls.`,
      };
    }
  }

  const working = cloneSubStats(currentSubStats);

  if (working.length < MAX_EQUIPMENT_SUB_STATS) {
    const existingIds = working.map((s) => s.statId);
    const picked = selectNewSubStatType(mainStatId, existingIds, rng);
    if (!picked.ok) {
      return {
        ok: false,
        code:
          picked.code === 'NO_ELIGIBLE_CANDIDATES'
            ? 'NO_ELIGIBLE_CANDIDATES'
            : picked.code === 'INVALID_MAIN_STAT'
              ? 'INVALID_MAIN_STAT'
              : 'INVALID_RNG_VALUE',
        message: picked.message,
      };
    }
    const roll = generateSubStatRoll(picked.statId, rarity, rng);
    if (!roll.ok) {
      return {
        ok: false,
        code:
          roll.code === 'INVALID_RNG_VALUE'
            ? 'INVALID_RNG_VALUE'
            : roll.code === 'INVALID_RARITY'
              ? 'INVALID_RARITY'
              : 'INVALID_STAT_ID',
        message: roll.message,
      };
    }

    const newEntry: EquipmentSubStatEntry = {
      statId: picked.statId,
      value: roll.value,
      rolls: [
        {
          source: 'milestone',
          enhancementLevel: milestone,
          qualityId: roll.qualityId,
          value: roll.value,
        },
      ],
    };
    working.push(newEntry);

    return {
      ok: true,
      nextSubStats: working,
      executed: Object.freeze({
        milestone,
        action: 'UNLOCK',
        statId: picked.statId,
        qualityId: roll.qualityId,
        value: roll.value,
        resultingSubStatValue: roll.value,
        rollCountForStat: 1,
      }),
    };
  }

  // Uniform 25% upgrade selection among the 4 existing Sub Stats
  const u = drawValidatedUnitRandom(rng);
  if (u === null) {
    return {
      ok: false,
      code: 'INVALID_RNG_VALUE',
      message: 'RNG source returned an out-of-range value while selecting upgrade Sub Stat.',
    };
  }
  const targetIndex = Math.floor(u * working.length);
  const target = working[targetIndex];

  const roll = generateSubStatRoll(target.statId, rarity, rng);
  if (!roll.ok) {
    return {
      ok: false,
      code:
        roll.code === 'INVALID_RNG_VALUE'
          ? 'INVALID_RNG_VALUE'
          : roll.code === 'INVALID_RARITY'
            ? 'INVALID_RARITY'
            : 'INVALID_STAT_ID',
      message: roll.message,
    };
  }

  const nextRolls = [
    ...target.rolls!,
    {
      source: 'milestone' as const,
      enhancementLevel: milestone,
      qualityId: roll.qualityId,
      value: roll.value,
    },
  ];
  const nextValue = sumSubStatRollValues(target.statId, nextRolls);
  working[targetIndex] = {
    statId: target.statId,
    value: nextValue,
    rolls: nextRolls,
  };

  return {
    ok: true,
    nextSubStats: working,
    executed: Object.freeze({
      milestone,
      action: 'UPGRADE',
      statId: target.statId,
      qualityId: roll.qualityId,
      value: roll.value,
      resultingSubStatValue: nextValue,
      rollCountForStat: nextRolls.length,
    }),
  };
}

export interface ExecuteEquipmentEnhancementTransactionInput {
  readonly transactionId: string;
  readonly instanceId: string;
  readonly inventory: PlayerInventoryState;
  readonly mode: EquipmentEnhancementSelectionMode;
  readonly selectedMaterials?: PartialEquipmentEnhancementMaterialCounts;
  readonly targetLevel?: number;
  /** Optional prepared transaction for strict stale/duplicate confirmation protection. */
  readonly preparedTransaction?: PreparedEquipmentEnhancementTransaction;
  /** Injectable RNG for deterministic testing (never invoked on previews or replays). */
  readonly rng?: EquipmentRngInput;
  /** Injectable persistence callback (defaults to `savePlayerInventory`). */
  readonly persistFn?: (nextInventory: PlayerInventoryState) => InventorySaveResult;
  /** Optional timestamp override for deterministic replay records. */
  readonly now?: number;
}

export interface ExecuteEquipmentEnhancementTransactionSuccess {
  readonly ok: true;
  readonly idempotentReplay: boolean;
  readonly noOp: boolean;
  readonly transactionId: string;
  readonly inventory: PlayerInventoryState;
  readonly instance: EquipmentInstance;
  readonly record: CommittedEquipmentEnhancementTxRecord;
  readonly preview?: EquipmentEnhancementResourcePreviewSuccess;
}

export type ExecuteEquipmentEnhancementTransactionResult =
  | ExecuteEquipmentEnhancementTransactionSuccess
  | EnhancementResourceFailure;

/**
 * Single authoritative atomic Equipment Enhancement transaction service
 * integrating Phase 03.5.5-C1 (EXP Core), C2 (Materials/Gold/Credit), and C3 (Milestones).
 *
 * Persistence note: Uses single-key `localStorage.setItem` via `savePlayerInventory`,
 * which is atomic per write within one tab/origin but does not prevent external
 * client-side save manipulation or multi-tab race conditions.
 */
export function executeEquipmentEnhancementTransaction(
  input: ExecuteEquipmentEnhancementTransactionInput
): ExecuteEquipmentEnhancementTransactionResult {
  const { transactionId, instanceId, inventory, mode } = input;
  if (typeof transactionId !== 'string' || transactionId.trim().length === 0) {
    return {
      ok: false,
      code: 'INVALID_TRANSACTION_ID',
      message: 'Transaction ID must be a non-empty string.',
    };
  }

  // 1. Idempotent replay check BEFORE any RNG, validation mutation, or resource consumption
  const existingRecord = inventory.equipmentEnhancementTxRecords?.[transactionId];
  if (existingRecord) {
    const existingInst = inventory.equipmentInstances[existingRecord.instanceId];
    return {
      ok: true,
      idempotentReplay: true,
      noOp: false,
      transactionId,
      inventory,
      instance: existingInst,
      record: existingRecord,
    };
  }

  // 2. Validate Equipment presence
  const currentInstance = inventory.equipmentInstances?.[instanceId];
  if (!currentInstance) {
    return {
      ok: false,
      code: 'EQUIPMENT_NOT_FOUND',
      message: `Equipment instance "${instanceId}" was not found in inventory.`,
    };
  }

  // 3. Optional prepared transaction stale confirmation guard
  if (input.preparedTransaction) {
    const prepCheck = validatePreparedEnhancementTransaction(
      input.preparedTransaction,
      currentInstance,
      inventory,
      Object.keys(inventory.equipmentEnhancementTxRecords ?? {})
    );
    if (!prepCheck.valid) {
      const first = prepCheck.issues[0];
      return {
        ok: false,
        code:
          first.code === 'STALE_EQUIPMENT_STATE'
            ? 'STALE_EQUIPMENT_STATE'
            : first.code === 'STALE_RESOURCE_STATE'
              ? 'STALE_RESOURCE_STATE'
              : first.code === 'INSUFFICIENT_GOLD'
                ? 'INSUFFICIENT_GOLD'
                : first.code === 'INSUFFICIENT_MATERIAL'
                  ? 'INSUFFICIENT_MATERIALS'
                  : 'TRANSACTION_INACTIVE',
        message: first.message,
      };
    }
  }

  // 4. Recalculate C1/C2 preview (pure, zero RNG)
  const preview = previewEquipmentEnhancementFromInventory(currentInstance, inventory, mode, {
    selectedMaterials: input.selectedMaterials,
    targetLevel: input.targetLevel,
  });
  if (!preview.ok) {
    return preview;
  }

  if (preview.validationStatus === 'INSUFFICIENT_GOLD') {
    return {
      ok: false,
      code: 'INSUFFICIENT_GOLD',
      message: 'Insufficient Gold for Enhancement.',
    };
  }
  if (preview.validationStatus === 'INSUFFICIENT_MATERIALS') {
    return {
      ok: false,
      code: 'INSUFFICIENT_MATERIALS',
      message: 'Insufficient Enhancement materials.',
    };
  }
  if (
    preview.validationStatus === 'ALREADY_MAX' ||
    preview.validationStatus === 'NO_CHANGE' ||
    preview.acceptedExp === 0
  ) {
    const noOpRecord: CommittedEquipmentEnhancementTxRecord = Object.freeze({
      transactionId,
      instanceId,
      mode,
      targetLevel: preview.targetLevel,
      previousLevel: currentInstance.enhancementLevel,
      projectedLevel: currentInstance.enhancementLevel,
      previousStoredExp: currentInstance.enhancementExp,
      projectedStoredExp: currentInstance.enhancementExp,
      acceptedExp: 0,
      goldCost: 0,
      refundedCredit: 0,
      eligibleInvestmentDelta: 0,
      unverifiedLegacyInvestment: false,
      executedMilestones: Object.freeze([]),
      committedAt: input.now ?? Date.now(),
    });
    return {
      ok: true,
      idempotentReplay: false,
      noOp: true,
      transactionId,
      inventory,
      instance: currentInstance,
      record: noOpRecord,
      preview,
    };
  }

  // 5. Refuse to fabricate missing legacy Roll History when milestones must execute
  if (preview.crossedMilestones.length > 0) {
    const historyAudit = auditEquipmentSubStatHistory(currentInstance);
    if (!historyAudit.hasCompleteHistory) {
      return {
        ok: false,
        code: 'INCOMPLETE_LEGACY_ROLL_HISTORY',
        message: `Equipment "${instanceId}" has incomplete legacy Roll History; refusing to execute milestones without fabricating historical rolls.`,
      };
    }
  }

  // 6. Prepare isolated working state (never mutates caller objects)
  const workingInstance = cloneEquipmentInstance(currentInstance);
  const workingInventory = cloneInventoryForEnhancement(inventory);

  // 7. Execute crossed milestones sequentially in ascending order (max 5)
  const executedMilestones: ExecutedSubStatMilestoneRoll[] = [];
  for (const milestone of preview.crossedMilestones) {
    const rollRes = executeSubStatMilestoneRoll(
      milestone,
      preview.rarity,
      preview.mainStatId,
      workingInstance.subStats,
      input.rng
    );
    if (!rollRes.ok) {
      return rollRes;
    }
    workingInstance.subStats = rollRes.nextSubStats;
    executedMilestones.push(rollRes.executed);
  }

  // 8. Apply projected Enhancement Level, partial EXP, Main Stat
  workingInstance.enhancementLevel = preview.projectedLevel;
  workingInstance.enhancementExp = preview.projectedStoredExp;
  workingInstance.mainStat = {
    statId: preview.mainStatId,
    value: preview.projectedMainStatValue,
  };

  // 9. Track actual eligible invested EXP independently without fabricating legacy history
  let unverifiedLegacyInvestment = false;
  if (workingInstance.eligibleInvestedExp !== undefined) {
    workingInstance.eligibleInvestedExp += preview.acceptedExp;
  } else if (
    currentInstance.enhancementLevel === 0 &&
    currentInstance.enhancementExp === 0
  ) {
    workingInstance.eligibleInvestedExp = preview.acceptedExp;
  } else {
    unverifiedLegacyInvestment = true;
  }

  // 10. Validate final working Equipment Instance before touching balances
  const instanceCheck = validateEquipmentInstance(workingInstance);
  if (!instanceCheck.valid) {
    return {
      ok: false,
      code: 'VALIDATION_FAILED',
      message: instanceCheck.issues.map((i) => i.message).join('; '),
    };
  }

  // 11. Consume calculated materials, deduct exact Gold, grant exact Credit refund
  for (const id of EQUIPMENT_ENHANCEMENT_MATERIAL_ORDER) {
    const consumed = preview.consumedMaterials[id];
    const currentCount = getInventoryItemCount(workingInventory, id);
    if (currentCount < consumed) {
      return {
        ok: false,
        code: 'INSUFFICIENT_MATERIALS',
        message: `Insufficient "${id}" during commit.`,
      };
    }
    workingInventory.items[id] = currentCount - consumed;
  }
  if (workingInventory.gold < preview.goldCost) {
    return {
      ok: false,
      code: 'INSUFFICIENT_GOLD',
      message: 'Insufficient Gold during commit.',
    };
  }
  workingInventory.gold -= preview.goldCost;
  workingInventory.items[EQUIPMENT_EXP_CREDIT_RESOURCE_ID] =
    getInventoryItemCount(workingInventory, EQUIPMENT_EXP_CREDIT_RESOURCE_ID) +
    preview.refundedCredit;

  workingInventory.equipmentInstances[instanceId] = workingInstance;

  // 12. Record bounded persistent transaction record for idempotent replay
  const committedRecord: CommittedEquipmentEnhancementTxRecord = Object.freeze({
    transactionId,
    instanceId,
    mode,
    targetLevel: preview.targetLevel,
    previousLevel: currentInstance.enhancementLevel,
    projectedLevel: workingInstance.enhancementLevel,
    previousStoredExp: currentInstance.enhancementExp,
    projectedStoredExp: workingInstance.enhancementExp,
    acceptedExp: preview.acceptedExp,
    goldCost: preview.goldCost,
    refundedCredit: preview.refundedCredit,
    eligibleInvestmentDelta: preview.acceptedExp,
    unverifiedLegacyInvestment,
    executedMilestones: Object.freeze(executedMilestones),
    committedAt: input.now ?? Date.now(),
  });

  const nextTxRecords: Record<string, CommittedEquipmentEnhancementTxRecord> = {
    ...(workingInventory.equipmentEnhancementTxRecords ?? {}),
    [transactionId]: committedRecord,
  };
  const txEntries = Object.entries(nextTxRecords);
  if (txEntries.length > MAX_EQUIPMENT_ENHANCEMENT_TX_RECORDS) {
    const trimmed = txEntries.slice(-MAX_EQUIPMENT_ENHANCEMENT_TX_RECORDS);
    workingInventory.equipmentEnhancementTxRecords = Object.fromEntries(trimmed);
  } else {
    workingInventory.equipmentEnhancementTxRecords = nextTxRecords;
  }

  // 13. Persist atomically; rollback cleanly if persistence fails or throws
  const persist = input.persistFn ?? savePlayerInventory;
  try {
    const saveRes = persist(workingInventory);
    if (!saveRes.ok) {
      return {
        ok: false,
        code: 'PERSISTENCE_FAILED',
        message: saveRes.error ?? 'Failed to persist Enhancement transaction.',
      };
    }
  } catch (err) {
    return {
      ok: false,
      code: 'PERSISTENCE_FAILED',
      message: err instanceof Error ? err.message : 'Persistence threw during Enhancement commit.',
    };
  }

  return {
    ok: true,
    idempotentReplay: false,
    noOp: false,
    transactionId,
    inventory: workingInventory,
    instance: workingInstance,
    record: committedRecord,
    preview,
  };
}

// Re-export C1 helper for convenience in C2/C3 consumers
export { calculateEquipmentEnhancement };
