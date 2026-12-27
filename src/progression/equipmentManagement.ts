/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 03.5.5-E: Inventory & Equipment Management Service
 *
 * Extends Phase 03.5.5-A through D with:
 *  1. Inventory Capacity & Atomic Expansion (300 -> 2000, +100 / 10,000 Gold, 17 max)
 *  2. Free Equipment Assignment (Equip, Unequip, Replace, Transfer + Set preview)
 *  3. Persistent Lock / Unlock & Auto-Lock on new acquisition (UR / SECRET only)
 *  4. Fixed Gold Selling & 50% Eligible EXP Recovery (equipment_exp_credit only)
 *  5. Composable, Deterministic, Pagination-Ready Inventory Query Service
 *
 * Architectural notes:
 *  - `ownedRiders[id].equipmentReferences` remains the sole authoritative loadout store.
 *  - Ownership lookup is always derived via `resolveEquipmentAssignmentMap` (never duplicated).
 *  - Each mutation touches only ONE persistence key (`prh_inventory_v1` OR `RIDER_SAVE_STORAGE_KEY`).
 *  - Client-side `localStorage` writes are atomic per single write within one tab/origin,
 *    and do NOT prevent external save manipulation or multi-tab race conditions.
 */

import { savePlayerRoster } from '../riderDatabase';
import type { PlayerRosterSaveData, RosterSaveResult } from '../riderDatabase';
import {
  EQUIPMENT_DEFINITION_REGISTRY,
  EQUIPMENT_EXP_CREDIT_ITEM_ID,
  EQUIPMENT_INVENTORY_CAPACITY_CONFIG,
  EQUIPMENT_RARITY_RANK,
  EQUIPMENT_SALE_PRICE_BY_RARITY,
  EQUIPMENT_SALE_RECOVERY_CONTRACT,
  EQUIPMENT_STAT_REGISTRY,
  EXCLUSIVE_EQUIPMENT_SLOT,
  createEmptyEquipmentLoadout,
  getOwnedEquipmentInstance,
  getRiderEquipmentLoadout,
  isStandardEquipmentSlot,
  isValidEquipmentRarity,
  isValidEquipmentSetId,
  isValidEquipmentSlot,
  isValidEquipmentStatId,
  previewEquipmentSetBonusChange,
  resolveEquipmentAssignmentMap,
  resolveEquipmentLoadoutOwner,
  resolveEquipmentMainStat,
  resolveRiderEquipmentSetBonuses,
  shouldAutoLockNewEquipment,
  validateEquipmentInstance,
} from './equipmentDatabase';
import type {
  CommittedEquipmentManagementTxRecord,
  EquipmentAssignmentEntry,
  EquipmentInstance,
  EquipmentLoadout,
  EquipmentRarity,
  EquipmentSetBonusChangePreview,
  EquipmentSetBonusResolution,
  EquipmentSetId,
  EquipmentSlot,
  EquipmentStatId,
  StandardEquipmentSlot,
} from './equipmentDatabase';
import {
  MAX_EQUIPMENT_MANAGEMENT_TX_RECORDS,
  getInventoryItemCount,
  savePlayerInventory,
} from './itemDatabase';
import type { InventorySaveResult, PlayerInventoryState } from './itemDatabase';

// =============================================================================
// 1. COMMON TYPES & INTERNAL HELPERS
// =============================================================================

export type EquipmentManagementErrorCode =
  | 'INVALID_TRANSACTION_ID'
  | 'INVALID_CAPACITY_DELTA'
  | 'MAX_CAPACITY_REACHED'
  | 'INSUFFICIENT_GOLD'
  | 'CAPACITY_EXCEEDED'
  | 'INVALID_RIDER'
  | 'RIDER_NOT_OWNED'
  | 'INVALID_SLOT'
  | 'EXCLUSIVE_SLOT_RESTRICTED'
  | 'INVALID_INSTANCE'
  | 'INSTANCE_NOT_FOUND'
  | 'SLOT_MISMATCH'
  | 'INSTANCE_EQUIPPED_ON_OTHER_RIDER'
  | 'DUPLICATE_ASSIGNMENT_CONFLICT'
  | 'CONFIRMATION_REQUIRED'
  | 'INVALID_LOCK_STATE'
  | 'EMPTY_SALE_BATCH'
  | 'DUPLICATE_INSTANCE_IN_BATCH'
  | 'SALE_ITEM_LOCKED'
  | 'SALE_ITEM_EQUIPPED'
  | 'SALE_ITEM_SECRET_UNSELLABLE'
  | 'SALE_ITEM_EXCLUSIVE_UNSELLABLE'
  | 'SALE_STALE_SNAPSHOT'
  | 'INVALID_SORT_STAT'
  | 'PERSISTENCE_FAILED'
  | 'TRANSACTION_ABORTED';

export interface EquipmentManagementFailure {
  readonly ok: false;
  readonly code: EquipmentManagementErrorCode;
  readonly message: string;
  readonly details?: Readonly<Record<string, unknown>>;
}

export type InventoryPersistFn = (inventory: PlayerInventoryState) => InventorySaveResult;
export type RosterPersistFn = (roster: PlayerRosterSaveData) => RosterSaveResult;

function isValidTransactionId(txId: unknown): txId is string {
  return typeof txId === 'string' && txId.trim().length > 0;
}

function toSafeNonNegativeInt(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.floor(value);
}

function normalizeCapacity(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return EQUIPMENT_INVENTORY_CAPACITY_CONFIG.startingCapacity;
  }
  const floored = Math.floor(raw);
  return Math.min(
    EQUIPMENT_INVENTORY_CAPACITY_CONFIG.maxCapacity,
    Math.max(EQUIPMENT_INVENTORY_CAPACITY_CONFIG.startingCapacity, floored)
  );
}

function recordManagementTxBounded(
  existing: Readonly<Record<string, CommittedEquipmentManagementTxRecord>> | undefined,
  record: CommittedEquipmentManagementTxRecord
): Record<string, CommittedEquipmentManagementTxRecord> {
  const next: Record<string, CommittedEquipmentManagementTxRecord> = {};
  if (existing && typeof existing === 'object') {
    for (const [k, v] of Object.entries(existing)) {
      next[k] = v;
    }
  }
  next[record.transactionId] = record;
  const entries = Object.entries(next);
  if (entries.length <= MAX_EQUIPMENT_MANAGEMENT_TX_RECORDS) {
    return next;
  }
  const bounded: Record<string, CommittedEquipmentManagementTxRecord> = {};
  for (const [k, v] of entries.slice(-MAX_EQUIPMENT_MANAGEMENT_TX_RECORDS)) {
    bounded[k] = v;
  }
  return bounded;
}

function cloneInventoryShallowWithRecords(
  inventory: PlayerInventoryState,
  overrides: Partial<PlayerInventoryState>
): PlayerInventoryState {
  return {
    ...inventory,
    ...overrides,
  };
}

function cloneLoadout(loadout: EquipmentLoadout): EquipmentLoadout {
  return {
    weapon: loadout.weapon,
    armor: loadout.armor,
    accessory: loadout.accessory,
    boots: loadout.boots,
    exclusive: loadout.exclusive,
  };
}

function withUpdatedRiderLoadout(
  roster: PlayerRosterSaveData,
  collectibleId: string,
  loadout: EquipmentLoadout
): PlayerRosterSaveData {
  const existingRecord = roster.ownedRiders[collectibleId];
  return {
    ...roster,
    ownedRiders: {
      ...roster.ownedRiders,
      [collectibleId]: {
        ...existingRecord,
        equipmentReferences: { ...cloneLoadout(loadout) } as Readonly<Record<string, string | null>>,
      },
    },
  };
}

function getEligibleInvestedExpOrZero(instance: EquipmentInstance): {
  readonly eligibleInvestedExp: number;
  readonly hasVerifiedInvestment: boolean;
} {
  const raw = instance.eligibleInvestedExp;
  if (typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 0) {
    return { eligibleInvestedExp: raw, hasVerifiedInvestment: true };
  }
  // Never infer or fabricate invested EXP from Enhancement Level or formula.
  return { eligibleInvestedExp: 0, hasVerifiedInvestment: false };
}

function computeRecoveredExpCredit(eligibleInvestedExp: number): number {
  return Math.floor(eligibleInvestedExp * EQUIPMENT_SALE_RECOVERY_CONTRACT.recoveryRate);
}

/**
 * Resolves the authoritative Equipment Lock state for a newly acquired instance.
 * Only invoke during new acquisition initialization — never during save migration/load.
 */
export function initializeEquipmentAutoLock(rarity: EquipmentRarity): boolean {
  return shouldAutoLockNewEquipment(rarity);
}

// =============================================================================
// 2. INVENTORY CAPACITY & ATOMIC EXPANSION
// =============================================================================

export interface EquipmentInventoryCapacityStatus {
  readonly currentCount: number;
  readonly capacity: number;
  readonly remainingSlots: number;
  readonly isFull: boolean;
  readonly isOverCapacity: boolean;
  readonly overCapacityCount: number;
  readonly maxCapacity: number;
  readonly expansionSize: number;
  readonly expansionCostGold: number;
  readonly expansionsCompleted: number;
  readonly expansionsRemaining: number;
  readonly canExpandMore: boolean;
  readonly excludedExclusiveCount: number;
}

/**
 * Counts all owned standard Equipment Instances (equipped and unequipped).
 * Excludes materials, Gold, Equipment EXP Credit, and Exclusive Equipment.
 */
export function countOwnedStandardEquipment(
  inventory: Pick<PlayerInventoryState, 'equipmentInstances'> | null | undefined
): number {
  const instances = inventory?.equipmentInstances;
  if (!instances || typeof instances !== 'object') {
    return 0;
  }
  let count = 0;
  for (const instance of Object.values(instances)) {
    if (instance && typeof instance === 'object' && isStandardEquipmentSlot(instance.slot)) {
      count += 1;
    }
  }
  return count;
}

export function getEquipmentInventoryCapacityStatus(
  inventory: Pick<
    PlayerInventoryState,
    'equipmentInstances' | 'equipmentInventoryCapacity'
  > | null | undefined
): EquipmentInventoryCapacityStatus {
  const cfg = EQUIPMENT_INVENTORY_CAPACITY_CONFIG;
  const capacity = normalizeCapacity(inventory?.equipmentInventoryCapacity);
  const instances = inventory?.equipmentInstances ?? {};
  let currentCount = 0;
  let excludedExclusiveCount = 0;
  for (const instance of Object.values(instances)) {
    if (!instance || typeof instance !== 'object') continue;
    if (isStandardEquipmentSlot(instance.slot)) {
      currentCount += 1;
    } else if (instance.slot === EXCLUSIVE_EQUIPMENT_SLOT) {
      excludedExclusiveCount += 1;
    }
  }
  const remainingSlots = Math.max(0, capacity - currentCount);
  const overCapacityCount = Math.max(0, currentCount - capacity);
  const expansionsCompleted = Math.min(
    cfg.maxExpansions,
    Math.max(0, Math.floor((capacity - cfg.startingCapacity) / cfg.expansionSize))
  );
  const expansionsRemaining = Math.max(0, cfg.maxExpansions - expansionsCompleted);
  return {
    currentCount,
    capacity,
    remainingSlots,
    isFull: currentCount >= capacity,
    isOverCapacity: currentCount > capacity,
    overCapacityCount,
    maxCapacity: cfg.maxCapacity,
    expansionSize: cfg.expansionSize,
    expansionCostGold: cfg.expansionCostGold,
    expansionsCompleted,
    expansionsRemaining,
    canExpandMore: capacity < cfg.maxCapacity,
    excludedExclusiveCount,
  };
}

export interface AcquisitionEligibilityResult {
  readonly allowed: boolean;
  readonly slot: EquipmentSlot;
  readonly countAfterAcquisition: number;
  readonly capacity: number;
  readonly remainingAfterAcquisition: number;
  readonly reason?: 'CAPACITY_EXCEEDED' | 'INVALID_SLOT' | 'INVALID_COUNT';
}

/**
 * Read-only check verifying whether `count` new Equipment items can be added.
 * Exclusive Equipment does NOT consume standard inventory capacity.
 * Legacy over-capacity inventories preserve items while blocking new standard additions.
 */
export function canAcquireStandardEquipment(
  inventory: Pick<
    PlayerInventoryState,
    'equipmentInstances' | 'equipmentInventoryCapacity'
  > | null | undefined,
  count: number = 1,
  slot: EquipmentSlot = 'weapon'
): AcquisitionEligibilityResult {
  const status = getEquipmentInventoryCapacityStatus(inventory);
  if (!isValidEquipmentSlot(slot)) {
    return {
      allowed: false,
      slot,
      countAfterAcquisition: status.currentCount,
      capacity: status.capacity,
      remainingAfterAcquisition: status.remainingSlots,
      reason: 'INVALID_SLOT',
    };
  }
  if (!Number.isSafeInteger(count) || count < 0) {
    return {
      allowed: false,
      slot,
      countAfterAcquisition: status.currentCount,
      capacity: status.capacity,
      remainingAfterAcquisition: status.remainingSlots,
      reason: 'INVALID_COUNT',
    };
  }
  if (slot === EXCLUSIVE_EQUIPMENT_SLOT || count === 0) {
    return {
      allowed: true,
      slot,
      countAfterAcquisition: status.currentCount,
      capacity: status.capacity,
      remainingAfterAcquisition: status.remainingSlots,
    };
  }
  const after = status.currentCount + count;
  const allowed = after <= status.capacity;
  return {
    allowed,
    slot,
    countAfterAcquisition: after,
    capacity: status.capacity,
    remainingAfterAcquisition: Math.max(0, status.capacity - after),
    reason: allowed ? undefined : 'CAPACITY_EXCEEDED',
  };
}

export interface ExpandEquipmentCapacityRequest {
  readonly transactionId: string;
  readonly now?: number;
  readonly persistInventoryFn?: InventoryPersistFn;
}

export interface ExpandEquipmentCapacitySuccess {
  readonly ok: true;
  readonly replayed: boolean;
  readonly transactionId: string;
  readonly previousCapacity: number;
  readonly newCapacity: number;
  readonly goldSpent: number;
  readonly inventory: PlayerInventoryState;
}

export function expandEquipmentInventoryCapacity(
  inventory: PlayerInventoryState,
  request: ExpandEquipmentCapacityRequest
): ExpandEquipmentCapacitySuccess | EquipmentManagementFailure {
  if (!isValidTransactionId(request.transactionId)) {
    return {
      ok: false,
      code: 'INVALID_TRANSACTION_ID',
      message: 'Expansion transactionId must be a non-empty string.',
    };
  }
  const txId = request.transactionId.trim();
  const existingTx = inventory.equipmentManagementTxRecords?.[txId];
  if (existingTx) {
    if (existingTx.action !== 'EXPAND_CAPACITY') {
      return {
        ok: false,
        code: 'INVALID_TRANSACTION_ID',
        message: `Transaction ID "${txId}" was already used for action "${existingTx.action}".`,
      };
    }
    return {
      ok: true,
      replayed: true,
      transactionId: txId,
      previousCapacity: existingTx.previousCapacity ?? normalizeCapacity(inventory.equipmentInventoryCapacity),
      newCapacity: existingTx.newCapacity ?? normalizeCapacity(inventory.equipmentInventoryCapacity),
      goldSpent: existingTx.goldSpent ?? 0,
      inventory,
    };
  }

  const cfg = EQUIPMENT_INVENTORY_CAPACITY_CONFIG;
  const currentCapacity = normalizeCapacity(inventory.equipmentInventoryCapacity);
  if (currentCapacity >= cfg.maxCapacity) {
    return {
      ok: false,
      code: 'MAX_CAPACITY_REACHED',
      message: `Equipment Inventory is already at maximum capacity (${cfg.maxCapacity}).`,
      details: { currentCapacity, maxCapacity: cfg.maxCapacity },
    };
  }

  const currentGold = toSafeNonNegativeInt(inventory.gold);
  if (currentGold < cfg.expansionCostGold) {
    return {
      ok: false,
      code: 'INSUFFICIENT_GOLD',
      message: `Need ${cfg.expansionCostGold} Gold to expand capacity (available: ${currentGold}).`,
      details: { requiredGold: cfg.expansionCostGold, availableGold: currentGold },
    };
  }

  const newCapacity = Math.min(cfg.maxCapacity, currentCapacity + cfg.expansionSize);
  const committedAt = typeof request.now === 'number' && Number.isFinite(request.now) ? request.now : Date.now();
  const txRecord: CommittedEquipmentManagementTxRecord = {
    transactionId: txId,
    action: 'EXPAND_CAPACITY',
    committedAt,
    previousCapacity: currentCapacity,
    newCapacity,
    goldSpent: cfg.expansionCostGold,
  };

  const nextInventory = cloneInventoryShallowWithRecords(inventory, {
    gold: currentGold - cfg.expansionCostGold,
    equipmentInventoryCapacity: newCapacity,
    equipmentManagementTxRecords: recordManagementTxBounded(
      inventory.equipmentManagementTxRecords,
      txRecord
    ),
  });

  const persistFn = request.persistInventoryFn ?? savePlayerInventory;
  try {
    const saveResult = persistFn(nextInventory);
    if (!saveResult.ok) {
      return {
        ok: false,
        code: 'PERSISTENCE_FAILED',
        message: saveResult.error ?? 'Failed to persist capacity expansion.',
      };
    }
  } catch (err) {
    return {
      ok: false,
      code: 'TRANSACTION_ABORTED',
      message: err instanceof Error ? err.message : 'Capacity expansion aborted during persistence.',
    };
  }

  return {
    ok: true,
    replayed: false,
    transactionId: txId,
    previousCapacity: currentCapacity,
    newCapacity,
    goldSpent: cfg.expansionCostGold,
    inventory: nextInventory,
  };
}

// =============================================================================
// 3. EQUIPMENT ASSIGNMENT (EQUIP, UNEQUIP, REPLACE, TRANSFER + PREVIEW)
// =============================================================================

export interface EquipmentTransferPreview {
  readonly ok: true;
  readonly instanceId: string;
  readonly slot: EquipmentSlot;
  readonly isNoOp: boolean;
  readonly sourceRiderId: string | null;
  readonly targetRiderId: string;
  readonly displacedInstanceId: string | null;
  readonly sourceSetBonusPreview: EquipmentSetBonusChangePreview | null;
  readonly targetSetBonusPreview: EquipmentSetBonusChangePreview;
  readonly sourceCurrentSetBonuses: EquipmentSetBonusResolution | null;
  readonly targetCurrentSetBonuses: EquipmentSetBonusResolution;
}

function validateOwnedRider(
  roster: PlayerRosterSaveData,
  riderId: string,
  formId?: string | null
):
  | { readonly ok: true; readonly collectibleId: string; readonly loadout: EquipmentLoadout }
  | EquipmentManagementFailure {
  const owner = resolveEquipmentLoadoutOwner(riderId, formId);
  if (!owner) {
    return {
      ok: false,
      code: 'INVALID_RIDER',
      message: `Unknown Rider ID "${String(riderId)}".`,
    };
  }
  if (!roster.ownedRiders || !roster.ownedRiders[owner.collectibleId]) {
    return {
      ok: false,
      code: 'RIDER_NOT_OWNED',
      message: `Rider "${owner.collectibleId}" is not owned in roster.`,
    };
  }
  return {
    ok: true,
    collectibleId: owner.collectibleId,
    loadout: getRiderEquipmentLoadout(roster, riderId, formId),
  };
}

function validateSingleAssignment(
  roster: PlayerRosterSaveData,
  instanceId: string
):
  | { readonly ok: true; readonly assignment: EquipmentAssignmentEntry | null }
  | EquipmentManagementFailure {
  const map = resolveEquipmentAssignmentMap(roster);
  const entries = map[instanceId] ?? [];
  if (entries.length > 1) {
    return {
      ok: false,
      code: 'DUPLICATE_ASSIGNMENT_CONFLICT',
      message: `Equipment "${instanceId}" is duplicated across multiple loadout slots.`,
      details: { instanceId, assignments: entries },
    };
  }
  return { ok: true, assignment: entries[0] ?? null };
}

/**
 * Pure read-only preview for equipping/transferring an Equipment Instance to a target Rider.
 * Uses Phase D Set Bonus Resolver to surface activated/deactivated sets & modifier deltas.
 */
export function previewEquipmentTransfer(
  roster: PlayerRosterSaveData,
  inventory: Pick<PlayerInventoryState, 'equipmentInstances'>,
  instanceId: string,
  targetRiderId: string,
  targetFormId?: string | null
): EquipmentTransferPreview | EquipmentManagementFailure {
  const instance = getOwnedEquipmentInstance(inventory, instanceId);
  if (!instance) {
    return {
      ok: false,
      code: 'INSTANCE_NOT_FOUND',
      message: `Equipment instance "${String(instanceId)}" is not owned.`,
    };
  }
  const validation = validateEquipmentInstance(instance);
  if (!validation.valid) {
    return {
      ok: false,
      code: 'INVALID_INSTANCE',
      message: `Equipment instance "${instanceId}" failed validation.`,
      details: { issues: validation.issues },
    };
  }
  const target = validateOwnedRider(roster, targetRiderId, targetFormId);
  if (!target.ok) return target;

  const assignmentCheck = validateSingleAssignment(roster, instanceId);
  if (!assignmentCheck.ok) return assignmentCheck;
  const currentOwner = assignmentCheck.assignment;
  const slot = instance.slot;
  const isNoOp = currentOwner?.collectibleId === target.collectibleId && currentOwner.slot === slot;

  const sourceRiderId = currentOwner?.collectibleId ?? null;
  const displacedInstanceId =
    !isNoOp && target.loadout[slot] && target.loadout[slot] !== instanceId
      ? target.loadout[slot]
      : null;

  const targetProjected = cloneLoadout(target.loadout);
  targetProjected[slot] = instanceId;
  const targetCurrentSetBonuses = resolveRiderEquipmentSetBonuses(
    roster,
    inventory,
    targetRiderId,
    targetFormId
  );
  const targetSetBonusPreview = previewEquipmentSetBonusChange(
    target.loadout,
    targetProjected,
    inventory,
    { collectibleId: target.collectibleId }
  );

  let sourceCurrentSetBonuses: EquipmentSetBonusResolution | null = null;
  let sourceSetBonusPreview: EquipmentSetBonusChangePreview | null = null;
  if (sourceRiderId && sourceRiderId !== target.collectibleId) {
    const sourceLoadout = getRiderEquipmentLoadout(roster, sourceRiderId);
    const sourceProjected = cloneLoadout(sourceLoadout);
    if (sourceProjected[currentOwner!.slot] === instanceId) {
      sourceProjected[currentOwner!.slot] = null;
    }
    sourceCurrentSetBonuses = resolveRiderEquipmentSetBonuses(roster, inventory, sourceRiderId);
    sourceSetBonusPreview = previewEquipmentSetBonusChange(
      sourceLoadout,
      sourceProjected,
      inventory,
      { collectibleId: sourceRiderId }
    );
  }

  return {
    ok: true,
    instanceId,
    slot,
    isNoOp,
    sourceRiderId,
    targetRiderId: target.collectibleId,
    displacedInstanceId,
    sourceSetBonusPreview,
    targetSetBonusPreview,
    sourceCurrentSetBonuses,
    targetCurrentSetBonuses,
  };
}

export interface EquipEquipmentRequest {
  readonly riderId: string;
  readonly formId?: string | null;
  readonly instanceId: string;
  readonly slot?: EquipmentSlot;
  readonly persistRosterFn?: RosterPersistFn;
}

export interface EquipmentAssignmentMutationSuccess {
  readonly ok: true;
  readonly noOp: boolean;
  readonly instanceId: string;
  readonly slot: EquipmentSlot;
  readonly targetRiderId: string;
  readonly sourceRiderId: string | null;
  readonly displacedInstanceId: string | null;
  readonly roster: PlayerRosterSaveData;
}

/**
 * Equips or replaces an unequipped Equipment Instance on a Rider (single-key roster write).
 * Locked items can still be freely equipped/replaced.
 * Rejects items currently equipped on a different Rider (use `transferEquipmentInstance`).
 */
export function equipEquipmentInstance(
  roster: PlayerRosterSaveData,
  inventory: Pick<PlayerInventoryState, 'equipmentInstances'>,
  request: EquipEquipmentRequest
): EquipmentAssignmentMutationSuccess | EquipmentManagementFailure {
  const instance = getOwnedEquipmentInstance(inventory, request.instanceId);
  if (!instance) {
    return {
      ok: false,
      code: 'INSTANCE_NOT_FOUND',
      message: `Equipment instance "${String(request.instanceId)}" is not owned.`,
    };
  }
  const validation = validateEquipmentInstance(instance);
  if (!validation.valid) {
    return {
      ok: false,
      code: 'INVALID_INSTANCE',
      message: `Equipment instance "${instance.instanceId}" failed validation.`,
      details: { issues: validation.issues },
    };
  }
  if (request.slot !== undefined) {
    if (!isValidEquipmentSlot(request.slot)) {
      return {
        ok: false,
        code: 'INVALID_SLOT',
        message: `Unknown Equipment Slot "${String(request.slot)}".`,
      };
    }
    if (request.slot !== instance.slot) {
      return {
        ok: false,
        code: 'SLOT_MISMATCH',
        message: `Instance "${instance.instanceId}" belongs in slot "${instance.slot}", not "${request.slot}".`,
      };
    }
  }
  const target = validateOwnedRider(roster, request.riderId, request.formId);
  if (!target.ok) return target;

  const assignmentCheck = validateSingleAssignment(roster, instance.instanceId);
  if (!assignmentCheck.ok) return assignmentCheck;
  const currentOwner = assignmentCheck.assignment;
  const slot = instance.slot;

  if (currentOwner) {
    if (currentOwner.collectibleId === target.collectibleId && currentOwner.slot === slot) {
      return {
        ok: true,
        noOp: true,
        instanceId: instance.instanceId,
        slot,
        targetRiderId: target.collectibleId,
        sourceRiderId: target.collectibleId,
        displacedInstanceId: null,
        roster,
      };
    }
    return {
      ok: false,
      code: 'INSTANCE_EQUIPPED_ON_OTHER_RIDER',
      message: `Equipment "${instance.instanceId}" is currently equipped on "${currentOwner.collectibleId}" (${currentOwner.slot}). Use transfer with confirmation.`,
      details: { currentOwner },
    };
  }

  const displacedInstanceId = target.loadout[slot] ?? null;
  const nextLoadout = cloneLoadout(target.loadout);
  nextLoadout[slot] = instance.instanceId;
  const nextRoster = withUpdatedRiderLoadout(roster, target.collectibleId, nextLoadout);

  const persistFn = request.persistRosterFn ?? savePlayerRoster;
  try {
    const res = persistFn(nextRoster);
    if (!res.ok) {
      return {
        ok: false,
        code: 'PERSISTENCE_FAILED',
        message: res.error ?? 'Failed to persist Rider loadout.',
      };
    }
  } catch (err) {
    return {
      ok: false,
      code: 'TRANSACTION_ABORTED',
      message: err instanceof Error ? err.message : 'Equip aborted during persistence.',
    };
  }

  return {
    ok: true,
    noOp: false,
    instanceId: instance.instanceId,
    slot,
    targetRiderId: target.collectibleId,
    sourceRiderId: null,
    displacedInstanceId,
    roster: nextRoster,
  };
}

export interface UnequipSlotRequest {
  readonly riderId: string;
  readonly formId?: string | null;
  readonly slot: EquipmentSlot;
  readonly persistRosterFn?: RosterPersistFn;
}

export function unequipEquipmentSlot(
  roster: PlayerRosterSaveData,
  request: UnequipSlotRequest
): EquipmentAssignmentMutationSuccess | EquipmentManagementFailure {
  if (!isValidEquipmentSlot(request.slot)) {
    return {
      ok: false,
      code: 'INVALID_SLOT',
      message: `Unknown Equipment Slot "${String(request.slot)}".`,
    };
  }
  const target = validateOwnedRider(roster, request.riderId, request.formId);
  if (!target.ok) return target;

  const currentInstanceId = target.loadout[request.slot];
  if (!currentInstanceId) {
    return {
      ok: true,
      noOp: true,
      instanceId: '',
      slot: request.slot,
      targetRiderId: target.collectibleId,
      sourceRiderId: target.collectibleId,
      displacedInstanceId: null,
      roster,
    };
  }

  const nextLoadout = cloneLoadout(target.loadout);
  nextLoadout[request.slot] = null;
  const nextRoster = withUpdatedRiderLoadout(roster, target.collectibleId, nextLoadout);

  const persistFn = request.persistRosterFn ?? savePlayerRoster;
  try {
    const res = persistFn(nextRoster);
    if (!res.ok) {
      return {
        ok: false,
        code: 'PERSISTENCE_FAILED',
        message: res.error ?? 'Failed to persist Rider loadout.',
      };
    }
  } catch (err) {
    return {
      ok: false,
      code: 'TRANSACTION_ABORTED',
      message: err instanceof Error ? err.message : 'Unequip aborted during persistence.',
    };
  }

  return {
    ok: true,
    noOp: false,
    instanceId: currentInstanceId,
    slot: request.slot,
    targetRiderId: target.collectibleId,
    sourceRiderId: target.collectibleId,
    displacedInstanceId: currentInstanceId,
    roster: nextRoster,
  };
}

export interface TransferEquipmentRequest {
  readonly instanceId: string;
  readonly targetRiderId: string;
  readonly targetFormId?: string | null;
  readonly confirmed: boolean;
  readonly persistRosterFn?: RosterPersistFn;
}

/**
 * Atomically transfers an Equipment Instance from its current Rider to a target Rider.
 * Requires explicit `confirmed: true`. Displaced item on target returns to unequipped.
 * Locked items remain freely transferable.
 */
export function transferEquipmentInstance(
  roster: PlayerRosterSaveData,
  inventory: Pick<PlayerInventoryState, 'equipmentInstances'>,
  request: TransferEquipmentRequest
): EquipmentAssignmentMutationSuccess | EquipmentManagementFailure {
  const instance = getOwnedEquipmentInstance(inventory, request.instanceId);
  if (!instance) {
    return {
      ok: false,
      code: 'INSTANCE_NOT_FOUND',
      message: `Equipment instance "${String(request.instanceId)}" is not owned.`,
    };
  }
  const validation = validateEquipmentInstance(instance);
  if (!validation.valid) {
    return {
      ok: false,
      code: 'INVALID_INSTANCE',
      message: `Equipment instance "${instance.instanceId}" failed validation.`,
      details: { issues: validation.issues },
    };
  }
  const target = validateOwnedRider(roster, request.targetRiderId, request.targetFormId);
  if (!target.ok) return target;

  const assignmentCheck = validateSingleAssignment(roster, instance.instanceId);
  if (!assignmentCheck.ok) return assignmentCheck;
  const currentOwner = assignmentCheck.assignment;
  const slot = instance.slot;

  if (currentOwner?.collectibleId === target.collectibleId && currentOwner.slot === slot) {
    return {
      ok: true,
      noOp: true,
      instanceId: instance.instanceId,
      slot,
      targetRiderId: target.collectibleId,
      sourceRiderId: target.collectibleId,
      displacedInstanceId: null,
      roster,
    };
  }

  if (!request.confirmed) {
    return {
      ok: false,
      code: 'CONFIRMATION_REQUIRED',
      message: 'Explicit confirmation is required to transfer equipped items.',
    };
  }

  const displacedInstanceId = target.loadout[slot] ?? null;
  let nextRoster = roster;

  if (currentOwner) {
    const sourceLoadout = getRiderEquipmentLoadout(roster, currentOwner.collectibleId);
    const updatedSource = cloneLoadout(sourceLoadout);
    updatedSource[currentOwner.slot] = null;
    nextRoster = withUpdatedRiderLoadout(nextRoster, currentOwner.collectibleId, updatedSource);
  }

  const updatedTarget = cloneLoadout(target.loadout);
  updatedTarget[slot] = instance.instanceId;
  nextRoster = withUpdatedRiderLoadout(nextRoster, target.collectibleId, updatedTarget);

  const persistFn = request.persistRosterFn ?? savePlayerRoster;
  try {
    const res = persistFn(nextRoster);
    if (!res.ok) {
      return {
        ok: false,
        code: 'PERSISTENCE_FAILED',
        message: res.error ?? 'Failed to persist Equipment transfer.',
      };
    }
  } catch (err) {
    return {
      ok: false,
      code: 'TRANSACTION_ABORTED',
      message: err instanceof Error ? err.message : 'Equipment transfer aborted during persistence.',
    };
  }

  return {
    ok: true,
    noOp: false,
    instanceId: instance.instanceId,
    slot,
    targetRiderId: target.collectibleId,
    sourceRiderId: currentOwner?.collectibleId ?? null,
    displacedInstanceId,
    roster: nextRoster,
  };
}

// =============================================================================
// 4. PERSISTENT LOCK & UNLOCK
// =============================================================================

export interface SetEquipmentLockRequest {
  readonly transactionId: string;
  readonly instanceId: string;
  readonly locked: boolean;
  readonly now?: number;
  readonly persistInventoryFn?: InventoryPersistFn;
}

export interface SetEquipmentLockSuccess {
  readonly ok: true;
  readonly replayed: boolean;
  readonly noOp: boolean;
  readonly transactionId: string;
  readonly instanceId: string;
  readonly locked: boolean;
  readonly inventory: PlayerInventoryState;
}

export function setEquipmentLockState(
  inventory: PlayerInventoryState,
  request: SetEquipmentLockRequest
): SetEquipmentLockSuccess | EquipmentManagementFailure {
  if (!isValidTransactionId(request.transactionId)) {
    return {
      ok: false,
      code: 'INVALID_TRANSACTION_ID',
      message: 'Lock transactionId must be a non-empty string.',
    };
  }
  if (typeof request.locked !== 'boolean') {
    return {
      ok: false,
      code: 'INVALID_LOCK_STATE',
      message: 'Lock state must be a boolean.',
    };
  }

  const txId = request.transactionId.trim();
  const existingTx = inventory.equipmentManagementTxRecords?.[txId];
  if (existingTx) {
    if (existingTx.action !== 'SET_LOCK') {
      return {
        ok: false,
        code: 'INVALID_TRANSACTION_ID',
        message: `Transaction ID "${txId}" was already used for action "${existingTx.action}".`,
      };
    }
    return {
      ok: true,
      replayed: true,
      noOp: true,
      transactionId: txId,
      instanceId: existingTx.instanceId ?? request.instanceId,
      locked: existingTx.locked ?? request.locked,
      inventory,
    };
  }

  const instance = getOwnedEquipmentInstance(inventory, request.instanceId);
  if (!instance) {
    return {
      ok: false,
      code: 'INSTANCE_NOT_FOUND',
      message: `Equipment instance "${String(request.instanceId)}" is not owned.`,
    };
  }

  const committedAt = typeof request.now === 'number' && Number.isFinite(request.now) ? request.now : Date.now();
  const noOp = instance.locked === request.locked;
  const txRecord: CommittedEquipmentManagementTxRecord = {
    transactionId: txId,
    action: 'SET_LOCK',
    committedAt,
    instanceId: instance.instanceId,
    locked: request.locked,
  };

  const nextInstance: EquipmentInstance = noOp
    ? instance
    : {
        ...instance,
        locked: request.locked,
      };

  const nextInventory = cloneInventoryShallowWithRecords(inventory, {
    equipmentInstances: {
      ...inventory.equipmentInstances,
      [instance.instanceId]: nextInstance,
    },
    equipmentManagementTxRecords: recordManagementTxBounded(
      inventory.equipmentManagementTxRecords,
      txRecord
    ),
  });

  const persistFn = request.persistInventoryFn ?? savePlayerInventory;
  try {
    const res = persistFn(nextInventory);
    if (!res.ok) {
      return {
        ok: false,
        code: 'PERSISTENCE_FAILED',
        message: res.error ?? 'Failed to persist lock state.',
      };
    }
  } catch (err) {
    return {
      ok: false,
      code: 'TRANSACTION_ABORTED',
      message: err instanceof Error ? err.message : 'Lock state change aborted during persistence.',
    };
  }

  return {
    ok: true,
    replayed: false,
    noOp,
    transactionId: txId,
    instanceId: instance.instanceId,
    locked: request.locked,
    inventory: nextInventory,
  };
}

// =============================================================================
// 5. SELLING, SALE PROTECTION & EXP RECOVERY
// =============================================================================

export interface EquipmentSaleSnapshot {
  readonly enhancementLevel: number;
  readonly enhancementExp: number;
  readonly eligibleInvestedExp: number | null;
  readonly locked: boolean;
}

export interface EquipmentSaleEligibility {
  readonly instanceId: string;
  readonly sellable: boolean;
  readonly blockingCode?: EquipmentManagementErrorCode;
  readonly blockingReason?: string;
  readonly goldPrice: number;
  readonly eligibleInvestedExp: number;
  readonly hasVerifiedInvestment: boolean;
  readonly recoveredExpCredit: number;
  readonly snapshot: EquipmentSaleSnapshot | null;
}

export function evaluateEquipmentSaleEligibility(
  inventory: Pick<PlayerInventoryState, 'equipmentInstances'>,
  roster: PlayerRosterSaveData,
  instanceId: string,
  assignmentMap?: Readonly<Record<string, readonly EquipmentAssignmentEntry[]>>
): EquipmentSaleEligibility {
  const instance = getOwnedEquipmentInstance(inventory, instanceId);
  if (!instance) {
    return {
      instanceId,
      sellable: false,
      blockingCode: 'INSTANCE_NOT_FOUND',
      blockingReason: `Equipment instance "${String(instanceId)}" is not owned.`,
      goldPrice: 0,
      eligibleInvestedExp: 0,
      hasVerifiedInvestment: false,
      recoveredExpCredit: 0,
      snapshot: null,
    };
  }

  const validation = validateEquipmentInstance(instance);
  if (!validation.valid) {
    return {
      instanceId,
      sellable: false,
      blockingCode: 'INVALID_INSTANCE',
      blockingReason: `Equipment instance "${instanceId}" failed validation.`,
      goldPrice: 0,
      eligibleInvestedExp: 0,
      hasVerifiedInvestment: false,
      recoveredExpCredit: 0,
      snapshot: null,
    };
  }

  const snapshot: EquipmentSaleSnapshot = {
    enhancementLevel: instance.enhancementLevel,
    enhancementExp: instance.enhancementExp,
    eligibleInvestedExp:
      typeof instance.eligibleInvestedExp === 'number' && Number.isSafeInteger(instance.eligibleInvestedExp)
        ? instance.eligibleInvestedExp
        : null,
    locked: instance.locked,
  };

  if (instance.slot === EXCLUSIVE_EQUIPMENT_SLOT) {
    return {
      instanceId,
      sellable: false,
      blockingCode: 'SALE_ITEM_EXCLUSIVE_UNSELLABLE',
      blockingReason: 'Exclusive Equipment cannot be sold.',
      goldPrice: 0,
      eligibleInvestedExp: 0,
      hasVerifiedInvestment: false,
      recoveredExpCredit: 0,
      snapshot,
    };
  }

  const price = EQUIPMENT_SALE_PRICE_BY_RARITY[instance.rarity];
  if (price === null || instance.rarity === 'SECRET') {
    return {
      instanceId,
      sellable: false,
      blockingCode: 'SALE_ITEM_SECRET_UNSELLABLE',
      blockingReason: 'SECRET rarity Equipment cannot be sold (permanent protection).',
      goldPrice: 0,
      eligibleInvestedExp: 0,
      hasVerifiedInvestment: false,
      recoveredExpCredit: 0,
      snapshot,
    };
  }

  if (instance.locked) {
    return {
      instanceId,
      sellable: false,
      blockingCode: 'SALE_ITEM_LOCKED',
      blockingReason: 'Locked Equipment cannot be sold.',
      goldPrice: 0,
      eligibleInvestedExp: 0,
      hasVerifiedInvestment: false,
      recoveredExpCredit: 0,
      snapshot,
    };
  }

  const resolvedMap = assignmentMap ?? resolveEquipmentAssignmentMap(roster);
  const assigned = resolvedMap[instanceId];
  if (assigned && assigned.length > 0) {
    return {
      instanceId,
      sellable: false,
      blockingCode: 'SALE_ITEM_EQUIPPED',
      blockingReason: `Equipped items cannot be sold (currently equipped on "${assigned[0].collectibleId}").`,
      goldPrice: 0,
      eligibleInvestedExp: 0,
      hasVerifiedInvestment: false,
      recoveredExpCredit: 0,
      snapshot,
    };
  }

  const { eligibleInvestedExp, hasVerifiedInvestment } = getEligibleInvestedExpOrZero(instance);
  const recoveredExpCredit = computeRecoveredExpCredit(eligibleInvestedExp);

  return {
    instanceId,
    sellable: true,
    goldPrice: price,
    eligibleInvestedExp,
    hasVerifiedInvestment,
    recoveredExpCredit,
    snapshot,
  };
}

export interface EquipmentSalePreview {
  readonly allSellable: boolean;
  readonly items: readonly EquipmentSaleEligibility[];
  readonly totalGold: number;
  readonly totalRecoveredExpCredit: number;
  readonly invalidCount: number;
}

/**
 * Pure read-only preview for single or bulk Equipment sales.
 * Computes exact per-item Gold and recovered EXP Credit before summing totals.
 */
export function previewEquipmentSale(
  inventory: Pick<PlayerInventoryState, 'equipmentInstances'>,
  roster: PlayerRosterSaveData,
  instanceIds: readonly string[]
): EquipmentSalePreview {
  const map = resolveEquipmentAssignmentMap(roster);
  const items: EquipmentSaleEligibility[] = [];
  let totalGold = 0;
  let totalRecoveredExpCredit = 0;
  let invalidCount = 0;
  const seen = new Set<string>();

  for (const id of instanceIds) {
    if (seen.has(id)) {
      items.push({
        instanceId: id,
        sellable: false,
        blockingCode: 'DUPLICATE_INSTANCE_IN_BATCH',
        blockingReason: `Duplicate instance ID "${id}" in sale batch.`,
        goldPrice: 0,
        eligibleInvestedExp: 0,
        hasVerifiedInvestment: false,
        recoveredExpCredit: 0,
        snapshot: null,
      });
      invalidCount += 1;
      continue;
    }
    seen.add(id);
    const evalResult = evaluateEquipmentSaleEligibility(inventory, roster, id, map);
    items.push(evalResult);
    if (evalResult.sellable) {
      totalGold += evalResult.goldPrice;
      totalRecoveredExpCredit += evalResult.recoveredExpCredit;
    } else {
      invalidCount += 1;
    }
  }

  return {
    allSellable: items.length > 0 && invalidCount === 0,
    items,
    totalGold,
    totalRecoveredExpCredit,
    invalidCount,
  };
}

/**
 * Quick Select returns sellable R and SR Equipment at Enhancement Level +0 ONLY.
 */
export function getQuickSelectSellableEquipmentIds(
  inventory: Pick<PlayerInventoryState, 'equipmentInstances'>,
  roster: PlayerRosterSaveData
): string[] {
  const map = resolveEquipmentAssignmentMap(roster);
  const result: string[] = [];
  for (const instance of Object.values(inventory.equipmentInstances)) {
    if (!instance || typeof instance !== 'object') continue;
    if (instance.rarity !== 'R' && instance.rarity !== 'SR') continue;
    if (instance.enhancementLevel !== 0) continue;
    const elig = evaluateEquipmentSaleEligibility(inventory, roster, instance.instanceId, map);
    if (elig.sellable) {
      result.push(instance.instanceId);
    }
  }
  result.sort((a, b) => a.localeCompare(b));
  return result;
}

export interface ExecuteEquipmentSaleRequest {
  readonly transactionId: string;
  readonly instanceIds: readonly string[];
  readonly confirmed: boolean;
  /** Optional snapshots from preview to detect stale state (e.g. concurrent Enhancement/Lock). */
  readonly expectedSnapshots?: Readonly<Record<string, EquipmentSaleSnapshot>>;
  readonly now?: number;
  readonly persistInventoryFn?: InventoryPersistFn;
}

export interface ExecuteEquipmentSaleSuccess {
  readonly ok: true;
  readonly replayed: boolean;
  readonly transactionId: string;
  readonly soldInstanceIds: readonly string[];
  readonly totalGoldGranted: number;
  readonly totalRecoveredExpCredit: number;
  readonly inventory: PlayerInventoryState;
}

/**
 * Atomically executes single or bulk Equipment sales.
 * Rejects the ENTIRE batch if ANY item is invalid, locked, equipped, SECRET, exclusive,
 * missing, duplicated, or stale compared to `expectedSnapshots`.
 * Never modifies Rider `expCredit` — recovery is granted ONLY as `equipment_exp_credit`.
 */
export function executeEquipmentSale(
  inventory: PlayerInventoryState,
  roster: PlayerRosterSaveData,
  request: ExecuteEquipmentSaleRequest
): ExecuteEquipmentSaleSuccess | EquipmentManagementFailure {
  if (!isValidTransactionId(request.transactionId)) {
    return {
      ok: false,
      code: 'INVALID_TRANSACTION_ID',
      message: 'Sale transactionId must be a non-empty string.',
    };
  }
  const txId = request.transactionId.trim();
  const existingTx = inventory.equipmentManagementTxRecords?.[txId];
  if (existingTx) {
    if (existingTx.action !== 'SELL') {
      return {
        ok: false,
        code: 'INVALID_TRANSACTION_ID',
        message: `Transaction ID "${txId}" was already used for action "${existingTx.action}".`,
      };
    }
    return {
      ok: true,
      replayed: true,
      transactionId: txId,
      soldInstanceIds: existingTx.soldInstanceIds ?? [],
      totalGoldGranted: existingTx.totalGoldGranted ?? 0,
      totalRecoveredExpCredit: existingTx.totalRecoveredExpCredit ?? 0,
      inventory,
    };
  }

  if (!request.confirmed) {
    return {
      ok: false,
      code: 'CONFIRMATION_REQUIRED',
      message: 'Explicit sale confirmation is required.',
    };
  }
  if (!Array.isArray(request.instanceIds) || request.instanceIds.length === 0) {
    return {
      ok: false,
      code: 'EMPTY_SALE_BATCH',
      message: 'At least one Equipment instance must be selected to sell.',
    };
  }

  const seen = new Set<string>();
  for (const id of request.instanceIds) {
    if (typeof id !== 'string' || id.length === 0) {
      return {
        ok: false,
        code: 'INSTANCE_NOT_FOUND',
        message: 'Sale batch contains an empty or invalid instance ID.',
      };
    }
    if (seen.has(id)) {
      return {
        ok: false,
        code: 'DUPLICATE_INSTANCE_IN_BATCH',
        message: `Duplicate instance ID "${id}" in sale batch.`,
      };
    }
    seen.add(id);
  }

  const map = resolveEquipmentAssignmentMap(roster);
  let totalGoldGranted = 0;
  let totalRecoveredExpCredit = 0;

  for (const id of request.instanceIds) {
    const elig = evaluateEquipmentSaleEligibility(inventory, roster, id, map);
    if (!elig.sellable) {
      return {
        ok: false,
        code: elig.blockingCode ?? 'INVALID_INSTANCE',
        message: elig.blockingReason ?? `Equipment "${id}" cannot be sold.`,
        details: { instanceId: id },
      };
    }
    const expected = request.expectedSnapshots?.[id];
    if (expected && elig.snapshot) {
      if (
        expected.enhancementLevel !== elig.snapshot.enhancementLevel ||
        expected.enhancementExp !== elig.snapshot.enhancementExp ||
        expected.eligibleInvestedExp !== elig.snapshot.eligibleInvestedExp ||
        expected.locked !== elig.snapshot.locked
      ) {
        return {
          ok: false,
          code: 'SALE_STALE_SNAPSHOT',
          message: `Equipment "${id}" changed since sale preview. Re-preview before selling.`,
          details: { instanceId: id, expected, actual: elig.snapshot },
        };
      }
    }
    totalGoldGranted += elig.goldPrice;
    totalRecoveredExpCredit += elig.recoveredExpCredit;
  }

  const nextInstances: Record<string, EquipmentInstance> = { ...inventory.equipmentInstances };
  const soldInstanceIds: string[] = [];
  for (const id of request.instanceIds) {
    delete nextInstances[id];
    soldInstanceIds.push(id);
  }

  const currentGold = toSafeNonNegativeInt(inventory.gold);
  const currentEqExpCredit = getInventoryItemCount(inventory, EQUIPMENT_EXP_CREDIT_ITEM_ID);
  const committedAt = typeof request.now === 'number' && Number.isFinite(request.now) ? request.now : Date.now();

  const txRecord: CommittedEquipmentManagementTxRecord = {
    transactionId: txId,
    action: 'SELL',
    committedAt,
    soldInstanceIds,
    totalGoldGranted,
    totalRecoveredExpCredit,
  };

  const nextInventory = cloneInventoryShallowWithRecords(inventory, {
    gold: currentGold + totalGoldGranted,
    items: {
      ...inventory.items,
      [EQUIPMENT_EXP_CREDIT_ITEM_ID]: currentEqExpCredit + totalRecoveredExpCredit,
    },
    equipmentInstances: nextInstances,
    equipmentManagementTxRecords: recordManagementTxBounded(
      inventory.equipmentManagementTxRecords,
      txRecord
    ),
  });

  const persistFn = request.persistInventoryFn ?? savePlayerInventory;
  try {
    const res = persistFn(nextInventory);
    if (!res.ok) {
      return {
        ok: false,
        code: 'PERSISTENCE_FAILED',
        message: res.error ?? 'Failed to persist Equipment sale.',
      };
    }
  } catch (err) {
    return {
      ok: false,
      code: 'TRANSACTION_ABORTED',
      message: err instanceof Error ? err.message : 'Equipment sale aborted during persistence.',
    };
  }

  return {
    ok: true,
    replayed: false,
    transactionId: txId,
    soldInstanceIds,
    totalGoldGranted,
    totalRecoveredExpCredit,
    inventory: nextInventory,
  };
}

// =============================================================================
// 6. INVENTORY QUERY SERVICE (FILTERS, DETERMINISTIC SORT, PAGINATION)
// =============================================================================

export type EquipmentSortField =
  | 'RARITY'
  | 'ENHANCEMENT_LEVEL'
  | 'ACQUIRED_AT'
  | 'MAIN_STAT_VALUE'
  | 'SUB_STAT_VALUE'
  | 'SET_ID'
  | 'NAME';

export type SortDirection = 'ASC' | 'DESC';

export interface EquipmentInventoryFilters {
  readonly slots?: readonly EquipmentSlot[];
  readonly rarities?: readonly EquipmentRarity[];
  readonly setIds?: readonly EquipmentSetId[];
  readonly mainStatIds?: readonly EquipmentStatId[];
  readonly subStatIds?: readonly EquipmentStatId[];
  readonly enhancementLevelMin?: number;
  readonly enhancementLevelMax?: number;
  readonly equippedState?: 'ALL' | 'EQUIPPED' | 'UNEQUIPPED';
  readonly lockedState?: 'ALL' | 'LOCKED' | 'UNLOCKED';
  readonly sellableState?: 'ALL' | 'SELLABLE' | 'UNSELLABLE';
}

export interface EquipmentInventoryQueryOptions {
  readonly filters?: EquipmentInventoryFilters;
  readonly sortBy?: EquipmentSortField;
  readonly sortDirection?: SortDirection;
  /** Required when `sortBy` is `MAIN_STAT_VALUE` or `SUB_STAT_VALUE` (never compares unrelated units). */
  readonly sortStatId?: EquipmentStatId;
  /** 1-based page index (defaults to 1). */
  readonly page?: number;
  /** Page size (defaults to 50, clamped to >= 1). */
  readonly pageSize?: number;
}

export interface EquipmentInventoryQueryItem {
  readonly instance: EquipmentInstance;
  readonly displayName: string;
  readonly equippedRiderId: string | null;
  readonly equippedSlot: EquipmentSlot | null;
  readonly sellable: boolean;
  readonly saleGoldPrice: number;
  readonly recoveredExpCredit: number;
}

export interface EquipmentInventoryQueryResult {
  readonly ok: true;
  readonly items: readonly EquipmentInventoryQueryItem[];
  readonly totalMatching: number;
  readonly page: number;
  readonly pageSize: number;
  readonly totalPages: number;
}

function getInstanceDisplayName(instance: EquipmentInstance): string {
  const def = EQUIPMENT_DEFINITION_REGISTRY[instance.definitionId];
  return def?.localizedName.en ?? instance.definitionId;
}

function getMainStatComparableValue(
  instance: EquipmentInstance,
  statId: EquipmentStatId
): number | null {
  if (instance.mainStat.statId !== statId) {
    return null;
  }
  if (isStandardEquipmentSlot(instance.slot)) {
    const resolved = resolveEquipmentMainStat(
      instance.slot,
      instance.mainStat.statId,
      instance.rarity,
      instance.enhancementLevel
    );
    if (resolved.ok) {
      return resolved.value;
    }
  }
  return typeof instance.mainStat.value === 'number' && Number.isFinite(instance.mainStat.value)
    ? instance.mainStat.value
    : null;
}

function getSubStatComparableValue(
  instance: EquipmentInstance,
  statId: EquipmentStatId
): number | null {
  const entry = instance.subStats.find((s) => s.statId === statId);
  if (!entry || typeof entry.value !== 'number' || !Number.isFinite(entry.value)) {
    return null;
  }
  return entry.value;
}

/**
 * Pure read-only composable Inventory Query Service.
 * Supports AND filtering, deterministic sorting with `instanceId` final tie-breaker,
 * and pagination. Does NOT provide Power Scores, Auto Equip, or Build Recommendations.
 */
export function queryEquipmentInventory(
  inventory: Pick<PlayerInventoryState, 'equipmentInstances'>,
  roster: PlayerRosterSaveData,
  options: EquipmentInventoryQueryOptions = {}
): EquipmentInventoryQueryResult | EquipmentManagementFailure {
  const sortBy: EquipmentSortField = options.sortBy ?? 'ACQUIRED_AT';
  const sortDirection: SortDirection = options.sortDirection ?? 'DESC';
  const dir = sortDirection === 'ASC' ? 1 : -1;

  if (sortBy === 'MAIN_STAT_VALUE' || sortBy === 'SUB_STAT_VALUE') {
    if (!options.sortStatId || !isValidEquipmentStatId(options.sortStatId)) {
      return {
        ok: false,
        code: 'INVALID_SORT_STAT',
        message: `Sorting by ${sortBy} requires a valid sortStatId so unrelated stat units are never compared.`,
      };
    }
  }

  const filters = options.filters;
  const slotSet = filters?.slots?.length
    ? new Set(filters.slots.filter(isValidEquipmentSlot))
    : null;
  const raritySet = filters?.rarities?.length
    ? new Set(filters.rarities.filter(isValidEquipmentRarity))
    : null;
  const setIdSet = filters?.setIds?.length
    ? new Set(filters.setIds.filter(isValidEquipmentSetId))
    : null;
  const mainStatSet = filters?.mainStatIds?.length
    ? new Set(filters.mainStatIds.filter(isValidEquipmentStatId))
    : null;
  const subStatSet = filters?.subStatIds?.length
    ? new Set(filters.subStatIds.filter(isValidEquipmentStatId))
    : null;

  const minLevel =
    typeof filters?.enhancementLevelMin === 'number' && Number.isFinite(filters.enhancementLevelMin)
      ? Math.floor(filters.enhancementLevelMin)
      : null;
  const maxLevel =
    typeof filters?.enhancementLevelMax === 'number' && Number.isFinite(filters.enhancementLevelMax)
      ? Math.floor(filters.enhancementLevelMax)
      : null;

  const equippedState = filters?.equippedState ?? 'ALL';
  const lockedState = filters?.lockedState ?? 'ALL';
  const sellableState = filters?.sellableState ?? 'ALL';

  const assignmentMap = resolveEquipmentAssignmentMap(roster);
  const matched: EquipmentInventoryQueryItem[] = [];

  for (const instance of Object.values(inventory.equipmentInstances)) {
    if (!instance || typeof instance !== 'object') continue;
    if (slotSet && !slotSet.has(instance.slot)) continue;
    if (raritySet && !raritySet.has(instance.rarity)) continue;
    if (setIdSet && !setIdSet.has(instance.setId)) continue;
    if (mainStatSet && !mainStatSet.has(instance.mainStat.statId)) continue;
    if (subStatSet) {
      let hasAllSubStats = true;
      for (const reqStat of subStatSet) {
        if (!instance.subStats.some((s) => s.statId === reqStat)) {
          hasAllSubStats = false;
          break;
        }
      }
      if (!hasAllSubStats) continue;
    }
    if (minLevel !== null && instance.enhancementLevel < minLevel) continue;
    if (maxLevel !== null && instance.enhancementLevel > maxLevel) continue;

    const assigned = assignmentMap[instance.instanceId]?.[0] ?? null;
    const isEquipped = assigned !== null;
    if (equippedState === 'EQUIPPED' && !isEquipped) continue;
    if (equippedState === 'UNEQUIPPED' && isEquipped) continue;
    if (lockedState === 'LOCKED' && !instance.locked) continue;
    if (lockedState === 'UNLOCKED' && instance.locked) continue;

    const saleElig = evaluateEquipmentSaleEligibility(
      inventory,
      roster,
      instance.instanceId,
      assignmentMap
    );
    if (sellableState === 'SELLABLE' && !saleElig.sellable) continue;
    if (sellableState === 'UNSELLABLE' && saleElig.sellable) continue;

    matched.push({
      instance,
      displayName: getInstanceDisplayName(instance),
      equippedRiderId: assigned?.collectibleId ?? null,
      equippedSlot: assigned?.slot ?? null,
      sellable: saleElig.sellable,
      saleGoldPrice: saleElig.goldPrice,
      recoveredExpCredit: saleElig.recoveredExpCredit,
    });
  }

  const sortStatId = options.sortStatId;
  matched.sort((a, b) => {
    let cmp = 0;
    switch (sortBy) {
      case 'RARITY':
        cmp = (EQUIPMENT_RARITY_RANK[a.instance.rarity] - EQUIPMENT_RARITY_RANK[b.instance.rarity]) * dir;
        break;
      case 'ENHANCEMENT_LEVEL':
        cmp = (a.instance.enhancementLevel - b.instance.enhancementLevel) * dir;
        break;
      case 'ACQUIRED_AT':
        cmp = (a.instance.acquiredAt - b.instance.acquiredAt) * dir;
        break;
      case 'SET_ID':
        cmp = a.instance.setId.localeCompare(b.instance.setId) * dir;
        break;
      case 'NAME':
        cmp = a.displayName.localeCompare(b.displayName) * dir;
        break;
      case 'MAIN_STAT_VALUE': {
        const va = getMainStatComparableValue(a.instance, sortStatId!);
        const vb = getMainStatComparableValue(b.instance, sortStatId!);
        if (va === null && vb === null) cmp = 0;
        else if (va === null) return 1; // Always push non-matching stat items to end
        else if (vb === null) return -1;
        else cmp = (va - vb) * dir;
        break;
      }
      case 'SUB_STAT_VALUE': {
        const va = getSubStatComparableValue(a.instance, sortStatId!);
        const vb = getSubStatComparableValue(b.instance, sortStatId!);
        if (va === null && vb === null) cmp = 0;
        else if (va === null) return 1; // Always push non-matching stat items to end
        else if (vb === null) return -1;
        else cmp = (va - vb) * dir;
        break;
      }
    }
    if (cmp !== 0) {
      return cmp;
    }
    // Final deterministic tie-breaker
    return a.instance.instanceId.localeCompare(b.instance.instanceId);
  });

  const totalMatching = matched.length;
  const pageSize =
    typeof options.pageSize === 'number' && Number.isFinite(options.pageSize) && options.pageSize >= 1
      ? Math.floor(options.pageSize)
      : 50;
  const totalPages = Math.max(1, Math.ceil(totalMatching / pageSize));
  const rawPage =
    typeof options.page === 'number' && Number.isFinite(options.page) && options.page >= 1
      ? Math.floor(options.page)
      : 1;
  const page = Math.min(rawPage, totalPages);
  const start = (page - 1) * pageSize;

  return {
    ok: true,
    items: matched.slice(start, start + pageSize),
    totalMatching,
    page,
    pageSize,
    totalPages,
  };
}

/** Convenience helper returning metadata for a stat ID used in query sorting/filters. */
export function getEquipmentQueryStatMetadata(statId: EquipmentStatId) {
  return EQUIPMENT_STAT_REGISTRY[statId];
}
