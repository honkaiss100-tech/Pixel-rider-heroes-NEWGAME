/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 03.5.1 Atomic Progression & Limit Break Engine
 *
 * Pure, deterministic, validated progression engine handling:
 *  - Multi-level EXP application bounded strictly by current Level Cap & 100
 *  - Optimal whole-material return & exact EXP Credit preservation
 *  - Material EXP Gold cost: 2 Gold per 1 EXP actually accepted (0 for refunded/Battle EXP)
 *  - Affordable MAX material selector
 *  - Sequential 4-stage Rider Limit Break using parent Rider base Attribute
 *  - Automatic zero-Gold pending Battle EXP application after Limit Break
 *  - Reusable Battle EXP grant interface (debug-blocked & session-deduplicated)
 *  - Snapshot guards preventing stale previews and duplicate transactions
 */

import type { RiderAttribute } from '../attributeSystem';
import type {
  PlayerRiderRecord,
  PlayerRosterSaveData,
  RiderFormDefinition,
} from '../riderDatabase';
import {
  EXP_MATERIAL_ORDER,
  RIDER_CORE_ITEM_ID,
  getAttributeCrystalItemId,
  getExpMaterialValue,
} from './itemDatabase';
import type {
  AttributeCrystalId,
  ExpMaterialId,
  PlayerInventoryState,
} from './itemDatabase';
import {
  PROGRESSION_CONFIG,
  deriveMinLimitBreakStageForLevel,
  getExpRequiredForNextLevel,
  getExpRoomToCap,
  getLevelCapForLimitBreakStage,
  getNextLimitBreakStageConfig,
  normalizeEmptyMaterialSelection,
  resolveLimitBreakCrystalAttribute,
  resolveProgressionRiderId,
} from './progressionConfig';
import type {
  CompleteMaterialSelection,
  LimitBreakStageConfig,
  MaterialSelection,
} from './progressionConfig';

export interface RiderProgressionSnapshot {
  readonly riderId: string;
  readonly level: number;
  readonly currentExp: number;
  readonly limitBreakStage: number;
  readonly pendingBattleExp: number;
}

export interface ExpApplicationResult {
  readonly startLevel: number;
  readonly startExp: number;
  readonly endLevel: number;
  readonly endExp: number;
  readonly levelCap: number;
  readonly levelsGained: number;
  readonly acceptedExp: number;
  readonly overflowExp: number;
  readonly reachedLevelCap: boolean;
  readonly reachedMaxLevel: boolean;
}

export interface MaterialLevelUpPreview {
  readonly valid: boolean;
  readonly errors: readonly string[];
  readonly riderId: string;
  readonly snapshot: RiderProgressionSnapshot | null;
  readonly startLevel: number;
  readonly projectedLevel: number;
  readonly startExp: number;
  readonly projectedExp: number;
  readonly levelCap: number;
  readonly expRoom: number;
  readonly requestedMaterials: CompleteMaterialSelection;
  readonly consumedMaterials: CompleteMaterialSelection;
  readonly returnedMaterials: CompleteMaterialSelection;
  readonly requestedExpCredit: number;
  readonly consumedExpCredit: number;
  readonly totalRequestedMaterialExp: number;
  readonly totalConsumedMaterialExp: number;
  readonly acceptedExp: number;
  /** Exact EXP refunded as whole returned materials (never charged Gold). */
  readonly returnedWholeMaterialExp: number;
  /** Exact unavoidable fractional overshoot stored as reusable EXP Credit. */
  readonly addedExpCredit: number;
  /** Total refunded value (returnedWholeMaterialExp + addedExpCredit). */
  readonly totalRefundedExp: number;
  /** Gold cost = 2 * acceptedExp (never charged for refunded EXP). */
  readonly requiredGold: number;
  readonly availableGold: number;
  readonly projectedExpCredit: number;
  readonly isAtMaxLevel: boolean;
  readonly isAtTempLevelCap: boolean;
}

export interface ProgressionTransactionResult<TSummary> {
  readonly ok: boolean;
  readonly error?: string;
  readonly nextRoster: PlayerRosterSaveData;
  readonly nextInventory: PlayerInventoryState;
  readonly summary: TSummary | null;
}

export interface LimitBreakPreview {
  readonly valid: boolean;
  readonly errors: readonly string[];
  readonly riderId: string;
  readonly crystalAttribute: RiderAttribute;
  readonly crystalItemId: AttributeCrystalId;
  readonly snapshot: RiderProgressionSnapshot | null;
  readonly currentStage: number;
  readonly targetStage: number | null;
  readonly stageConfig: LimitBreakStageConfig | null;
  readonly currentLevel: number;
  readonly currentExp: number;
  readonly currentLevelCap: number;
  readonly nextLevelCap: number | null;
  readonly requiredRiderCore: number;
  readonly ownedRiderCore: number;
  readonly requiredCrystal: number;
  readonly ownedCrystal: number;
  readonly requiredGold: number;
  readonly availableGold: number;
  readonly pendingBattleExp: number;
  readonly projectedLevelAfterPending: number;
  readonly projectedExpAfterPending: number;
  readonly projectedPendingBattleExpRemaining: number;
  readonly appliedPendingBattleExp: number;
}

export interface BattleExpGrantInput {
  readonly battleSessionId: string;
  readonly isDebugSession: boolean;
  readonly participantRiderIds: readonly string[];
  readonly expAmount: number;
}

export interface RiderBattleExpGrantOutcome {
  readonly riderId: string;
  readonly startLevel: number;
  readonly endLevel: number;
  readonly appliedExp: number;
  readonly addedPendingBattleExp: number;
  readonly discardedAtMaxLevel: number;
  readonly skippedUnowned: boolean;
}

export interface BattleExpGrantResult {
  readonly ok: boolean;
  readonly error?: string;
  readonly nextRoster: PlayerRosterSaveData;
  readonly nextInventory: PlayerInventoryState;
  readonly outcomes: readonly RiderBattleExpGrantOutcome[];
}

// =============================================================================
// INTERNAL VALIDATION HELPERS
// =============================================================================

function isNonNegativeSafeInt(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value >= 0
  );
}

function toSafeInt(value: unknown, fallback = 0): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.floor(value);
}

export function normalizeMaterialSelection(
  raw?: MaterialSelection | null
): { selection: CompleteMaterialSelection; invalidReason: string | null } {
  const result = normalizeEmptyMaterialSelection();
  if (!raw) {
    return { selection: result, invalidReason: null };
  }
  for (const id of EXP_MATERIAL_ORDER) {
    const qty = raw[id];
    if (qty === undefined || qty === 0) {
      result[id] = 0;
      continue;
    }
    if (!isNonNegativeSafeInt(qty)) {
      return {
        selection: normalizeEmptyMaterialSelection(),
        invalidReason: `Invalid quantity for ${id}: must be a non-negative integer.`,
      };
    }
    result[id] = qty;
  }
  return { selection: result, invalidReason: null };
}

/**
 * Extracts a safe normalized progression snapshot from a player record.
 * Never mutates the input record.
 */
export function getRiderProgressionSnapshot(
  record: PlayerRiderRecord
): RiderProgressionSnapshot {
  const rawLevel = toSafeInt(record.level, PROGRESSION_CONFIG.startingLevel);
  const level = Math.max(
    PROGRESSION_CONFIG.startingLevel,
    Math.min(PROGRESSION_CONFIG.maxLevel, rawLevel)
  );
  const rawStage = Math.max(
    0,
    Math.min(
      PROGRESSION_CONFIG.maxLimitBreakStage,
      toSafeInt(record.limitBreakStage ?? record.ascensionStage, 0)
    )
  );
  const limitBreakStage =
    level >= PROGRESSION_CONFIG.maxLevel
      ? PROGRESSION_CONFIG.maxLimitBreakStage
      : Math.max(rawStage, deriveMinLimitBreakStageForLevel(level));

  const levelCap = getLevelCapForLimitBreakStage(limitBreakStage);
  const rawExp = Math.max(
    0,
    toSafeInt(record.currentExp ?? record.experience, 0)
  );
  const rawPending = Math.max(0, toSafeInt(record.pendingBattleExp, 0));

  if (level >= PROGRESSION_CONFIG.maxLevel) {
    return {
      riderId: record.riderId,
      level: PROGRESSION_CONFIG.maxLevel,
      currentExp: 0,
      limitBreakStage: PROGRESSION_CONFIG.maxLimitBreakStage,
      pendingBattleExp: 0,
    };
  }

  // Clamp EXP safely if a Rider is at a temporary cap (remainder shouldn't exceed cap).
  const reqForNext = getExpRequiredForNextLevel(level) ?? 0;
  const currentExp =
    level >= levelCap ? 0 : Math.min(rawExp, Math.max(0, reqForNext - 1));

  return {
    riderId: record.riderId,
    level,
    currentExp,
    limitBreakStage,
    pendingBattleExp: rawPending,
  };
}

export function snapshotsMatch(
  a: RiderProgressionSnapshot | null | undefined,
  b: RiderProgressionSnapshot | null | undefined
): boolean {
  if (!a || !b) return false;
  return (
    a.riderId === b.riderId &&
    a.level === b.level &&
    a.currentExp === b.currentExp &&
    a.limitBreakStage === b.limitBreakStage &&
    a.pendingBattleExp === b.pendingBattleExp
  );
}

/**
 * Pure helper normalizing a legacy or current PlayerRiderRecord progression fields
 * idempotently without lowering existing valid Level or EXP values.
 */
export function normalizeLegacyRiderProgression(input: {
  level?: unknown;
  currentExp?: unknown;
  experience?: unknown;
  limitBreakStage?: unknown;
  ascensionStage?: unknown;
  pendingBattleExp?: unknown;
}): {
  level: number;
  currentExp: number;
  limitBreakStage: number;
  pendingBattleExp: number;
} {
  const rawLevel =
    typeof input.level === 'number' && Number.isFinite(input.level)
      ? Math.floor(input.level)
      : PROGRESSION_CONFIG.startingLevel;
  const level = Math.max(
    PROGRESSION_CONFIG.startingLevel,
    Math.min(PROGRESSION_CONFIG.maxLevel, rawLevel)
  );

  const rawExpCandidate =
    typeof input.currentExp === 'number' && Number.isFinite(input.currentExp)
      ? input.currentExp
      : typeof input.experience === 'number' && Number.isFinite(input.experience)
        ? input.experience
        : 0;
  const safeExp = Math.max(0, Math.floor(rawExpCandidate));

  const rawStageCandidate =
    typeof input.limitBreakStage === 'number' &&
    Number.isFinite(input.limitBreakStage)
      ? input.limitBreakStage
      : typeof input.ascensionStage === 'number' &&
          Number.isFinite(input.ascensionStage)
        ? input.ascensionStage
        : 0;
  const clampedStage = Math.max(
    0,
    Math.min(PROGRESSION_CONFIG.maxLimitBreakStage, Math.floor(rawStageCandidate))
  );
  const minStage = deriveMinLimitBreakStageForLevel(level);
  const limitBreakStage =
    level >= PROGRESSION_CONFIG.maxLevel
      ? PROGRESSION_CONFIG.maxLimitBreakStage
      : Math.max(clampedStage, minStage);

  const safePending =
    typeof input.pendingBattleExp === 'number' &&
    Number.isFinite(input.pendingBattleExp) &&
    input.pendingBattleExp > 0
      ? Math.floor(input.pendingBattleExp)
      : 0;

  if (level >= PROGRESSION_CONFIG.maxLevel) {
    return {
      level: PROGRESSION_CONFIG.maxLevel,
      currentExp: 0,
      limitBreakStage: PROGRESSION_CONFIG.maxLimitBreakStage,
      pendingBattleExp: 0,
    };
  }

  return {
    level,
    currentExp: safeExp,
    limitBreakStage,
    pendingBattleExp: safePending,
  };
}

// =============================================================================
// CORE EXP APPLICATION (PURE)
// =============================================================================

/**
 * Applies integer EXP strictly up to `levelCap` (and never above Level 100).
 * Supports multi-level increases in one step while preserving remainder EXP.
 */
export function applyExpWithinCap(
  startLevel: number,
  startExp: number,
  expToApply: number,
  levelCap: number
): ExpApplicationResult {
  const safeCap = Math.max(
    PROGRESSION_CONFIG.startingLevel,
    Math.min(PROGRESSION_CONFIG.maxLevel, Math.floor(levelCap))
  );
  let level = Math.max(
    PROGRESSION_CONFIG.startingLevel,
    Math.min(safeCap, Math.floor(startLevel))
  );
  let exp = Math.max(0, Math.floor(startExp));
  const incoming = Math.max(0, Math.floor(expToApply));

  if (level >= safeCap) {
    return {
      startLevel: level,
      startExp: level >= PROGRESSION_CONFIG.maxLevel ? 0 : exp,
      endLevel: level,
      endExp: level >= PROGRESSION_CONFIG.maxLevel ? 0 : exp,
      levelCap: safeCap,
      levelsGained: 0,
      acceptedExp: 0,
      overflowExp: incoming,
      reachedLevelCap: true,
      reachedMaxLevel: level >= PROGRESSION_CONFIG.maxLevel,
    };
  }

  let remaining = incoming;
  let acceptedExp = 0;

  while (remaining > 0 && level < safeCap) {
    const req = getExpRequiredForNextLevel(level);
    if (req === null) {
      break;
    }
    const neededForNext = Math.max(0, req - exp);
    if (remaining >= neededForNext) {
      remaining -= neededForNext;
      acceptedExp += neededForNext;
      level += 1;
      exp = 0;
    } else {
      exp += remaining;
      acceptedExp += remaining;
      remaining = 0;
    }
  }

  if (level >= PROGRESSION_CONFIG.maxLevel) {
    level = PROGRESSION_CONFIG.maxLevel;
    exp = 0;
  }

  return {
    startLevel,
    startExp,
    endLevel: level,
    endExp: exp,
    levelCap: safeCap,
    levelsGained: Math.max(0, level - startLevel),
    acceptedExp,
    overflowExp: remaining,
    reachedLevelCap: level >= safeCap,
    reachedMaxLevel: level >= PROGRESSION_CONFIG.maxLevel,
  };
}

// =============================================================================
// OPTIMAL WHOLE-MATERIAL RETURN & EXP CONSERVATION
// =============================================================================

/**
 * Given requested Rider Memories and the remaining EXP needed to hit Level Cap,
 * selects the subset of whole materials that satisfies `need` with MINIMUM
 * overshoot, returning all unused whole materials directly to inventory.
 *
 * Strictly optimal for the divisible tier ladder (100 | 500 | 2000).
 */
export function resolveOptimalMaterialConsumption(
  requested: CompleteMaterialSelection,
  targetExp: number
): {
  consumed: CompleteMaterialSelection;
  returned: CompleteMaterialSelection;
  consumedExp: number;
  returnedWholeExp: number;
  acceptedFromMaterials: number;
  addedExpCredit: number;
} {
  const safeTarget = Math.max(0, Math.floor(targetExp));
  const vals: Record<ExpMaterialId, number> = {
    rider_memory_basic: getExpMaterialValue('rider_memory_basic'),
    rider_memory_advanced: getExpMaterialValue('rider_memory_advanced'),
    rider_memory_premium: getExpMaterialValue('rider_memory_premium'),
  };

  const totalRequestedExp =
    requested.rider_memory_basic * vals.rider_memory_basic +
    requested.rider_memory_advanced * vals.rider_memory_advanced +
    requested.rider_memory_premium * vals.rider_memory_premium;

  if (safeTarget === 0 || totalRequestedExp === 0) {
    return {
      consumed: normalizeEmptyMaterialSelection(),
      returned: { ...requested },
      consumedExp: 0,
      returnedWholeExp: totalRequestedExp,
      acceptedFromMaterials: 0,
      addedExpCredit: 0,
    };
  }

  // If total requested does not exceed targetExp, consume every requested material exactly.
  if (totalRequestedExp <= safeTarget) {
    return {
      consumed: { ...requested },
      returned: normalizeEmptyMaterialSelection(),
      consumedExp: totalRequestedExp,
      returnedWholeExp: 0,
      acceptedFromMaterials: totalRequestedExp,
      addedExpCredit: 0,
    };
  }

  // Step 1: Greedy fill largest -> smallest without exceeding targetExp
  const descending: readonly ExpMaterialId[] = [
    'rider_memory_premium',
    'rider_memory_advanced',
    'rider_memory_basic',
  ];
  const used = normalizeEmptyMaterialSelection();
  let remaining = safeTarget;

  for (const id of descending) {
    const val = vals[id];
    const take = Math.min(requested[id], Math.floor(remaining / val));
    used[id] = take;
    remaining -= take * val;
  }

  // Step 2: If targetExp isn't fully covered yet, add one smallest available unused material
  if (remaining > 0) {
    const ascending: readonly ExpMaterialId[] = [
      'rider_memory_basic',
      'rider_memory_advanced',
      'rider_memory_premium',
    ];
    for (const id of ascending) {
      if (used[id] < requested[id]) {
        used[id] += 1;
        remaining -= vals[id];
        break;
      }
    }
  }

  // Step 3: Prune redundant whole materials largest -> smallest to minimize overshoot
  let consumedExp =
    used.rider_memory_basic * vals.rider_memory_basic +
    used.rider_memory_advanced * vals.rider_memory_advanced +
    used.rider_memory_premium * vals.rider_memory_premium;
  let overshoot = Math.max(0, consumedExp - safeTarget);

  for (const id of descending) {
    const val = vals[id];
    while (used[id] > 0 && overshoot >= val) {
      used[id] -= 1;
      consumedExp -= val;
      overshoot -= val;
    }
  }

  const returned: CompleteMaterialSelection = {
    rider_memory_basic: requested.rider_memory_basic - used.rider_memory_basic,
    rider_memory_advanced: requested.rider_memory_advanced - used.rider_memory_advanced,
    rider_memory_premium: requested.rider_memory_premium - used.rider_memory_premium,
  };
  const returnedWholeExp = totalRequestedExp - consumedExp;
  const acceptedFromMaterials = Math.min(consumedExp, safeTarget);
  const addedExpCredit = consumedExp - acceptedFromMaterials;

  return {
    consumed: used,
    returned,
    consumedExp,
    returnedWholeExp,
    acceptedFromMaterials,
    addedExpCredit,
  };
}

// =============================================================================
// MAX MATERIAL SELECTOR (AFFORDABLE & USEFUL ONLY)
// =============================================================================

export function computeMaxMaterialSelection(
  roster: PlayerRosterSaveData,
  inventory: PlayerInventoryState,
  riderId: string,
  options?: {
    form?: RiderFormDefinition | string | null;
    useExpCredit?: boolean;
  }
): {
  materials: CompleteMaterialSelection;
  expCreditToUse: number;
} {
  const empty = {
    materials: normalizeEmptyMaterialSelection(),
    expCreditToUse: 0,
  };
  const targetRiderId = resolveProgressionRiderId(riderId, options?.form);
  const record = roster.ownedRiders[targetRiderId];
  if (!record || record.ownershipStatus !== 'OWNED') {
    return empty;
  }

  const snap = getRiderProgressionSnapshot(record);
  const levelCap = getLevelCapForLimitBreakStage(snap.limitBreakStage);
  if (snap.level >= PROGRESSION_CONFIG.maxLevel || snap.level >= levelCap) {
    return empty;
  }

  const expRoom = getExpRoomToCap(snap.level, snap.currentExp, levelCap);
  const availableGold = isNonNegativeSafeInt(inventory.gold) ? inventory.gold : 0;
  const maxAffordableExp = Math.floor(
    availableGold / PROGRESSION_CONFIG.goldPerMaterialExp
  );
  const budgetExp = Math.min(expRoom, maxAffordableExp);

  if (budgetExp <= 0) {
    return empty;
  }

  const availableCredit = isNonNegativeSafeInt(inventory.expCredit)
    ? inventory.expCredit
    : 0;
  const useCredit = options?.useExpCredit !== false;
  const expCreditToUse = useCredit ? Math.min(availableCredit, budgetExp) : 0;
  let remaining = budgetExp - expCreditToUse;

  const selected = normalizeEmptyMaterialSelection();
  const descending: readonly ExpMaterialId[] = [
    'rider_memory_premium',
    'rider_memory_advanced',
    'rider_memory_basic',
  ];

  for (const id of descending) {
    const ownedQty = isNonNegativeSafeInt(inventory.items[id])
      ? inventory.items[id]
      : 0;
    const val = getExpMaterialValue(id);
    if (ownedQty <= 0 || val <= 0 || remaining <= 0) continue;
    const take = Math.min(ownedQty, Math.floor(remaining / val));
    selected[id] = take;
    remaining -= take * val;
  }

  // Only round up with one smallest remaining material when the Level Cap (NOT Gold)
  // is the limiting factor — so MAX is always 100% affordable and reaches cap cleanly.
  if (remaining > 0 && expRoom <= maxAffordableExp) {
    const ascending: readonly ExpMaterialId[] = [
      'rider_memory_basic',
      'rider_memory_advanced',
      'rider_memory_premium',
    ];
    for (const id of ascending) {
      const ownedQty = isNonNegativeSafeInt(inventory.items[id])
        ? inventory.items[id]
        : 0;
      if (selected[id] < ownedQty) {
        selected[id] += 1;
        break;
      }
    }
  }

  return {
    materials: selected,
    expCreditToUse,
  };
}

// =============================================================================
// MATERIAL LEVEL UP PREVIEW & ATOMIC TRANSACTION
// =============================================================================

export interface MaterialLevelUpInput {
  readonly riderId: string;
  readonly form?: RiderFormDefinition | string | null;
  readonly materials?: MaterialSelection | null;
  readonly requestedExpCredit?: number;
  /** Optional snapshot captured at preview time to reject stale confirmations. */
  readonly expectedSnapshot?: RiderProgressionSnapshot | null;
}

export function previewMaterialLevelUp(
  roster: PlayerRosterSaveData,
  inventory: PlayerInventoryState,
  input: MaterialLevelUpInput
): MaterialLevelUpPreview {
  const errors: string[] = [];
  const targetRiderId = resolveProgressionRiderId(input.riderId, input.form);
  const { selection: requestedMaterials, invalidReason } =
    normalizeMaterialSelection(input.materials);

  if (invalidReason) {
    errors.push(invalidReason);
  }

  const rawRequestedCredit = input.requestedExpCredit ?? 0;
  if (!isNonNegativeSafeInt(rawRequestedCredit)) {
    errors.push('Invalid EXP Credit quantity: must be a non-negative integer.');
  }
  const requestedExpCredit = isNonNegativeSafeInt(rawRequestedCredit)
    ? rawRequestedCredit
    : 0;

  const availableGold = isNonNegativeSafeInt(inventory.gold) ? inventory.gold : 0;
  const availableCredit = isNonNegativeSafeInt(inventory.expCredit)
    ? inventory.expCredit
    : 0;

  const totalRequestedMaterialExp =
    requestedMaterials.rider_memory_basic * getExpMaterialValue('rider_memory_basic') +
    requestedMaterials.rider_memory_advanced *
      getExpMaterialValue('rider_memory_advanced') +
    requestedMaterials.rider_memory_premium *
      getExpMaterialValue('rider_memory_premium');

  const record = roster.ownedRiders[targetRiderId];
  if (!record || record.ownershipStatus !== 'OWNED') {
    errors.push('Only owned Riders can be upgraded.');
    return {
      valid: false,
      errors,
      riderId: targetRiderId,
      snapshot: null,
      startLevel: 1,
      projectedLevel: 1,
      startExp: 0,
      projectedExp: 0,
      levelCap: PROGRESSION_CONFIG.initialLevelCap,
      expRoom: 0,
      requestedMaterials,
      consumedMaterials: normalizeEmptyMaterialSelection(),
      returnedMaterials: requestedMaterials,
      requestedExpCredit,
      consumedExpCredit: 0,
      totalRequestedMaterialExp,
      totalConsumedMaterialExp: 0,
      acceptedExp: 0,
      returnedWholeMaterialExp: totalRequestedMaterialExp,
      addedExpCredit: 0,
      totalRefundedExp: totalRequestedMaterialExp,
      requiredGold: 0,
      availableGold,
      projectedExpCredit: availableCredit,
      isAtMaxLevel: false,
      isAtTempLevelCap: false,
    };
  }

  const snapshot = getRiderProgressionSnapshot(record);
  const levelCap = getLevelCapForLimitBreakStage(snapshot.limitBreakStage);
  const isAtMaxLevel = snapshot.level >= PROGRESSION_CONFIG.maxLevel;
  const isAtTempLevelCap = !isAtMaxLevel && snapshot.level >= levelCap;
  const expRoom = getExpRoomToCap(snapshot.level, snapshot.currentExp, levelCap);

  if (input.expectedSnapshot && !snapshotsMatch(snapshot, input.expectedSnapshot)) {
    errors.push('Preview is stale — Rider progression has changed.');
  }

  if (isAtMaxLevel) {
    errors.push('Rider is already at Maximum Level 100.');
  } else if (isAtTempLevelCap) {
    errors.push(`Rider reached Level Cap ${levelCap}. Limit Break required.`);
  }

  // Validate material ownership
  for (const id of EXP_MATERIAL_ORDER) {
    const owned = isNonNegativeSafeInt(inventory.items[id])
      ? inventory.items[id]
      : 0;
    if (requestedMaterials[id] > owned) {
      errors.push(`Insufficient ${id} (need ${requestedMaterials[id]}, own ${owned}).`);
    }
  }

  if (requestedExpCredit > availableCredit) {
    errors.push(
      `Insufficient EXP Credit (need ${requestedExpCredit}, own ${availableCredit}).`
    );
  }

  // Apply requested EXP Credit first (so fewer whole materials are consumed)
  const consumedExpCredit = Math.min(requestedExpCredit, availableCredit, expRoom);
  const remainingRoomAfterCredit = Math.max(0, expRoom - consumedExpCredit);

  const consumption = resolveOptimalMaterialConsumption(
    requestedMaterials,
    remainingRoomAfterCredit
  );

  const acceptedExp = consumedExpCredit + consumption.acceptedFromMaterials;
  const requiredGold = acceptedExp * PROGRESSION_CONFIG.goldPerMaterialExp;
  const projectedExpCredit =
    availableCredit - consumedExpCredit + consumption.addedExpCredit;

  if (acceptedExp <= 0 && !isAtMaxLevel && !isAtTempLevelCap) {
    errors.push('Select at least one Rider Memory or EXP Credit.');
  }

  if (requiredGold > availableGold) {
    errors.push(
      `Insufficient Gold (need ${requiredGold.toLocaleString()}, own ${availableGold.toLocaleString()}).`
    );
  }

  // Strict conservation invariant check
  const totalInput = totalRequestedMaterialExp + consumedExpCredit;
  const totalAccounted =
    acceptedExp + consumption.returnedWholeExp + consumption.addedExpCredit;
  if (totalInput !== totalAccounted) {
    errors.push('Internal EXP conservation mismatch detected.');
  }

  const applied = applyExpWithinCap(
    snapshot.level,
    snapshot.currentExp,
    acceptedExp,
    levelCap
  );

  return {
    valid: errors.length === 0,
    errors,
    riderId: targetRiderId,
    snapshot,
    startLevel: snapshot.level,
    projectedLevel: applied.endLevel,
    startExp: snapshot.currentExp,
    projectedExp: applied.endExp,
    levelCap,
    expRoom,
    requestedMaterials,
    consumedMaterials: consumption.consumed,
    returnedMaterials: consumption.returned,
    requestedExpCredit,
    consumedExpCredit,
    totalRequestedMaterialExp,
    totalConsumedMaterialExp: consumption.consumedExp,
    acceptedExp,
    returnedWholeMaterialExp: consumption.returnedWholeExp,
    addedExpCredit: consumption.addedExpCredit,
    totalRefundedExp: consumption.returnedWholeExp + consumption.addedExpCredit,
    requiredGold,
    availableGold,
    projectedExpCredit,
    isAtMaxLevel,
    isAtTempLevelCap,
  };
}

/**
 * Atomically executes a material-based Level Up transaction.
 * Failed validation returns the EXACT original roster & inventory unchanged.
 */
export function executeMaterialLevelUp(
  roster: PlayerRosterSaveData,
  inventory: PlayerInventoryState,
  input: MaterialLevelUpInput
): ProgressionTransactionResult<MaterialLevelUpPreview> {
  const preview = previewMaterialLevelUp(roster, inventory, input);
  if (!preview.valid || !preview.snapshot) {
    return {
      ok: false,
      error: preview.errors[0] ?? 'Level Up requirements not met.',
      nextRoster: roster,
      nextInventory: inventory,
      summary: null,
    };
  }

  const prevRecord = roster.ownedRiders[preview.riderId];
  if (!prevRecord) {
    return {
      ok: false,
      error: 'Rider record not found.',
      nextRoster: roster,
      nextInventory: inventory,
      summary: null,
    };
  }

  const nextItems = { ...inventory.items };
  for (const id of EXP_MATERIAL_ORDER) {
    const deduct = preview.consumedMaterials[id];
    const current = nextItems[id] ?? 0;
    if (deduct > current || current - deduct < 0) {
      return {
        ok: false,
        error: `Insufficient ${id} during commit.`,
        nextRoster: roster,
        nextInventory: inventory,
        summary: null,
      };
    }
    nextItems[id] = current - deduct;
  }

  const nextGold = inventory.gold - preview.requiredGold;
  const nextExpCredit =
    inventory.expCredit - preview.consumedExpCredit + preview.addedExpCredit;
  if (nextGold < 0 || nextExpCredit < 0) {
    return {
      ok: false,
      error: 'Invalid negative resource balance prevented.',
      nextRoster: roster,
      nextInventory: inventory,
      summary: null,
    };
  }

  const nextRecord: PlayerRiderRecord = {
    ...prevRecord,
    level: preview.projectedLevel,
    currentExp: preview.projectedExp,
    limitBreakStage:
      preview.projectedLevel >= PROGRESSION_CONFIG.maxLevel
        ? PROGRESSION_CONFIG.maxLimitBreakStage
        : preview.snapshot.limitBreakStage,
    pendingBattleExp:
      preview.projectedLevel >= PROGRESSION_CONFIG.maxLevel
        ? 0
        : preview.snapshot.pendingBattleExp,
  };

  const nextRoster: PlayerRosterSaveData = {
    ...roster,
    ownedRiders: {
      ...roster.ownedRiders,
      [preview.riderId]: nextRecord,
    },
  };

  const nextInventory: PlayerInventoryState = {
    ...inventory,
    gold: nextGold,
    expCredit: nextExpCredit,
    items: nextItems,
  };

  return {
    ok: true,
    nextRoster,
    nextInventory,
    summary: preview,
  };
}

// =============================================================================
// RIDER LIMIT BREAK PREVIEW & ATOMIC TRANSACTION
// =============================================================================

export interface LimitBreakInput {
  readonly riderId: string;
  readonly form?: RiderFormDefinition | string | null;
  /** Optional explicit expected stage to prevent duplicate sequential breaks. */
  readonly expectedCurrentStage?: number;
  readonly expectedSnapshot?: RiderProgressionSnapshot | null;
}

export function previewLimitBreak(
  roster: PlayerRosterSaveData,
  inventory: PlayerInventoryState,
  input: LimitBreakInput
): LimitBreakPreview {
  const errors: string[] = [];
  const targetRiderId = resolveProgressionRiderId(input.riderId, input.form);
  // Crystal type strictly derived from canonical parent Rider base Attribute
  // (or Independent Variant's own base Attribute).
  const crystalAttribute = resolveLimitBreakCrystalAttribute(
    input.riderId,
    input.form
  );
  const crystalItemId = getAttributeCrystalItemId(crystalAttribute);

  const ownedRiderCore = isNonNegativeSafeInt(inventory.items[RIDER_CORE_ITEM_ID])
    ? inventory.items[RIDER_CORE_ITEM_ID]
    : 0;
  const ownedCrystal = isNonNegativeSafeInt(inventory.items[crystalItemId])
    ? inventory.items[crystalItemId]
    : 0;
  const availableGold = isNonNegativeSafeInt(inventory.gold) ? inventory.gold : 0;

  const record = roster.ownedRiders[targetRiderId];
  if (!record || record.ownershipStatus !== 'OWNED') {
    errors.push('Only owned Riders can undergo Limit Break.');
    return {
      valid: false,
      errors,
      riderId: targetRiderId,
      crystalAttribute,
      crystalItemId,
      snapshot: null,
      currentStage: 0,
      targetStage: null,
      stageConfig: null,
      currentLevel: 1,
      currentExp: 0,
      currentLevelCap: PROGRESSION_CONFIG.initialLevelCap,
      nextLevelCap: null,
      requiredRiderCore: 0,
      ownedRiderCore,
      requiredCrystal: 0,
      ownedCrystal,
      requiredGold: 0,
      availableGold,
      pendingBattleExp: 0,
      projectedLevelAfterPending: 1,
      projectedExpAfterPending: 0,
      projectedPendingBattleExpRemaining: 0,
      appliedPendingBattleExp: 0,
    };
  }

  const snapshot = getRiderProgressionSnapshot(record);
  const currentLevelCap = getLevelCapForLimitBreakStage(snapshot.limitBreakStage);
  const nextStageConfig = getNextLimitBreakStageConfig(snapshot.limitBreakStage);

  if (input.expectedSnapshot && !snapshotsMatch(snapshot, input.expectedSnapshot)) {
    errors.push('Preview is stale — Rider progression has changed.');
  }
  if (
    input.expectedCurrentStage !== undefined &&
    input.expectedCurrentStage !== snapshot.limitBreakStage
  ) {
    errors.push('Limit Break stage mismatch — please refresh.');
  }

  if (!nextStageConfig) {
    errors.push('Maximum Limit Break stage (IV) already completed.');
    return {
      valid: false,
      errors,
      riderId: targetRiderId,
      crystalAttribute,
      crystalItemId,
      snapshot,
      currentStage: snapshot.limitBreakStage,
      targetStage: null,
      stageConfig: null,
      currentLevel: snapshot.level,
      currentExp: snapshot.currentExp,
      currentLevelCap,
      nextLevelCap: null,
      requiredRiderCore: 0,
      ownedRiderCore,
      requiredCrystal: 0,
      ownedCrystal,
      requiredGold: 0,
      availableGold,
      pendingBattleExp: snapshot.pendingBattleExp,
      projectedLevelAfterPending: snapshot.level,
      projectedExpAfterPending: snapshot.currentExp,
      projectedPendingBattleExpRemaining: snapshot.pendingBattleExp,
      appliedPendingBattleExp: 0,
    };
  }

  if (snapshot.level < nextStageConfig.requiredLevel) {
    errors.push(
      `Rider must reach Level ${nextStageConfig.requiredLevel} for Limit Break ${nextStageConfig.roman}.`
    );
  }
  if (ownedRiderCore < nextStageConfig.riderCoreCost) {
    errors.push(
      `Insufficient Rider Core (need ${nextStageConfig.riderCoreCost}, own ${ownedRiderCore}).`
    );
  }
  if (ownedCrystal < nextStageConfig.attributeCrystalCost) {
    errors.push(
      `Insufficient ${crystalAttribute} Crystal (need ${nextStageConfig.attributeCrystalCost}, own ${ownedCrystal}).`
    );
  }
  if (availableGold < nextStageConfig.goldCost) {
    errors.push(
      `Insufficient Gold (need ${nextStageConfig.goldCost.toLocaleString()}, own ${availableGold.toLocaleString()}).`
    );
  }

  // Project automatic zero-Gold pending Battle EXP application after unlocking new cap
  const pendingResult = applyExpWithinCap(
    snapshot.level,
    snapshot.currentExp,
    snapshot.pendingBattleExp,
    nextStageConfig.newLevelCap
  );
  const projectedPendingBattleExpRemaining = pendingResult.reachedMaxLevel
    ? 0
    : pendingResult.overflowExp;

  return {
    valid: errors.length === 0,
    errors,
    riderId: targetRiderId,
    crystalAttribute,
    crystalItemId,
    snapshot,
    currentStage: snapshot.limitBreakStage,
    targetStage: nextStageConfig.stage,
    stageConfig: nextStageConfig,
    currentLevel: snapshot.level,
    currentExp: snapshot.currentExp,
    currentLevelCap,
    nextLevelCap: nextStageConfig.newLevelCap,
    requiredRiderCore: nextStageConfig.riderCoreCost,
    ownedRiderCore,
    requiredCrystal: nextStageConfig.attributeCrystalCost,
    ownedCrystal,
    requiredGold: nextStageConfig.goldCost,
    availableGold,
    pendingBattleExp: snapshot.pendingBattleExp,
    projectedLevelAfterPending: pendingResult.endLevel,
    projectedExpAfterPending: pendingResult.endExp,
    projectedPendingBattleExpRemaining,
    appliedPendingBattleExp: pendingResult.acceptedExp,
  };
}

/**
 * Atomically executes a sequential Rider Limit Break transaction.
 * Preserves Level & EXP, increases Level Cap, deducts costs exactly once,
 * and automatically applies pending Battle EXP at zero Gold cost.
 */
export function executeLimitBreak(
  roster: PlayerRosterSaveData,
  inventory: PlayerInventoryState,
  input: LimitBreakInput
): ProgressionTransactionResult<LimitBreakPreview> {
  const preview = previewLimitBreak(roster, inventory, input);
  if (!preview.valid || !preview.snapshot || !preview.stageConfig || preview.targetStage === null) {
    return {
      ok: false,
      error: preview.errors[0] ?? 'Limit Break requirements not met.',
      nextRoster: roster,
      nextInventory: inventory,
      summary: null,
    };
  }

  const prevRecord = roster.ownedRiders[preview.riderId];
  if (!prevRecord) {
    return {
      ok: false,
      error: 'Rider record not found.',
      nextRoster: roster,
      nextInventory: inventory,
      summary: null,
    };
  }

  const nextRiderCore =
    (inventory.items[RIDER_CORE_ITEM_ID] ?? 0) - preview.requiredRiderCore;
  const nextCrystal =
    (inventory.items[preview.crystalItemId] ?? 0) - preview.requiredCrystal;
  const nextGold = inventory.gold - preview.requiredGold;

  if (nextRiderCore < 0 || nextCrystal < 0 || nextGold < 0) {
    return {
      ok: false,
      error: 'Invalid negative resource balance prevented.',
      nextRoster: roster,
      nextInventory: inventory,
      summary: null,
    };
  }

  const nextInventory: PlayerInventoryState = {
    ...inventory,
    gold: nextGold,
    items: {
      ...inventory.items,
      [RIDER_CORE_ITEM_ID]: nextRiderCore,
      [preview.crystalItemId]: nextCrystal,
    },
  };

  const nextRecord: PlayerRiderRecord = {
    ...prevRecord,
    level: preview.projectedLevelAfterPending,
    currentExp: preview.projectedExpAfterPending,
    limitBreakStage: preview.targetStage,
    pendingBattleExp: preview.projectedPendingBattleExpRemaining,
  };

  const nextRoster: PlayerRosterSaveData = {
    ...roster,
    ownedRiders: {
      ...roster.ownedRiders,
      [preview.riderId]: nextRecord,
    },
  };

  return {
    ok: true,
    nextRoster,
    nextInventory,
    summary: preview,
  };
}

// =============================================================================
// REUSABLE BATTLE EXP GRANT INTERFACE
// =============================================================================

/**
 * Grants Battle EXP from a completed non-debug combat session.
 *  - Rejects debug sessions.
 *  - Rejects duplicate battleSessionId (idempotent replay safety).
 *  - Zero Gold cost.
 *  - Stores overflow EXP as `pendingBattleExp` at temporary Level Caps.
 *  - Never accumulates Battle EXP or creates refund items at Level 100.
 */
export function grantBattleExp(
  roster: PlayerRosterSaveData,
  inventory: PlayerInventoryState,
  input: BattleExpGrantInput
): BattleExpGrantResult {
  if (input.isDebugSession) {
    return {
      ok: false,
      error: 'Battle EXP cannot be granted from debug battle sessions.',
      nextRoster: roster,
      nextInventory: inventory,
      outcomes: [],
    };
  }

  const sessionId =
    typeof input.battleSessionId === 'string' ? input.battleSessionId.trim() : '';
  if (!sessionId) {
    return {
      ok: false,
      error: 'A valid battleSessionId is required to grant Battle EXP.',
      nextRoster: roster,
      nextInventory: inventory,
      outcomes: [],
    };
  }

  if (inventory.claimedBattleSessionIds.includes(sessionId)) {
    return {
      ok: false,
      error: `Battle EXP already claimed for session "${sessionId}".`,
      nextRoster: roster,
      nextInventory: inventory,
      outcomes: [],
    };
  }

  if (!isNonNegativeSafeInt(input.expAmount)) {
    return {
      ok: false,
      error: 'Battle EXP amount must be a finite non-negative integer.',
      nextRoster: roster,
      nextInventory: inventory,
      outcomes: [],
    };
  }

  const nextOwnedRiders = { ...roster.ownedRiders };
  const outcomes: RiderBattleExpGrantOutcome[] = [];
  const processedIds = new Set<string>();

  for (const rawId of input.participantRiderIds) {
    const canonicalId = resolveProgressionRiderId(rawId);
    if (processedIds.has(canonicalId)) {
      continue;
    }
    processedIds.add(canonicalId);

    const record = nextOwnedRiders[canonicalId];
    if (!record || record.ownershipStatus !== 'OWNED') {
      outcomes.push({
        riderId: canonicalId,
        startLevel: 1,
        endLevel: 1,
        appliedExp: 0,
        addedPendingBattleExp: 0,
        discardedAtMaxLevel: 0,
        skippedUnowned: true,
      });
      continue;
    }

    const snap = getRiderProgressionSnapshot(record);
    if (snap.level >= PROGRESSION_CONFIG.maxLevel) {
      // Never accumulate Battle EXP at Level 100 or convert to farmable materials
      outcomes.push({
        riderId: canonicalId,
        startLevel: snap.level,
        endLevel: snap.level,
        appliedExp: 0,
        addedPendingBattleExp: 0,
        discardedAtMaxLevel: input.expAmount,
        skippedUnowned: false,
      });
      continue;
    }

    const levelCap = getLevelCapForLimitBreakStage(snap.limitBreakStage);
    const applied = applyExpWithinCap(
      snap.level,
      snap.currentExp,
      input.expAmount,
      levelCap
    );

    const addedPending = applied.reachedMaxLevel ? 0 : applied.overflowExp;
    const discarded = applied.reachedMaxLevel ? applied.overflowExp : 0;
    const nextPending = applied.reachedMaxLevel
      ? 0
      : snap.pendingBattleExp + addedPending;

    nextOwnedRiders[canonicalId] = {
      ...record,
      level: applied.endLevel,
      currentExp: applied.endExp,
      limitBreakStage: applied.reachedMaxLevel
        ? PROGRESSION_CONFIG.maxLimitBreakStage
        : snap.limitBreakStage,
      pendingBattleExp: nextPending,
    };

    outcomes.push({
      riderId: canonicalId,
      startLevel: snap.level,
      endLevel: applied.endLevel,
      appliedExp: applied.acceptedExp,
      addedPendingBattleExp: addedPending,
      discardedAtMaxLevel: discarded,
      skippedUnowned: false,
    });
  }

  const nextRoster: PlayerRosterSaveData = {
    ...roster,
    ownedRiders: nextOwnedRiders,
  };

  const nextInventory: PlayerInventoryState = {
    ...inventory,
    claimedBattleSessionIds: [...inventory.claimedBattleSessionIds, sessionId],
  };

  return {
    ok: true,
    nextRoster,
    nextInventory,
    outcomes,
  };
}
