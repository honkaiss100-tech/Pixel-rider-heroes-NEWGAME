/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 03.5.5-G: Equipment Farming & Rewards Foundation
 *
 * Approved Final Design V1.1:
 *  - 5 Resource Dungeons (4 Equipment + Enhancement Forge) × 5 Difficulties (25 total)
 *  - Sequential difficulty unlocks (no automatic unlocking)
 *  - Compatible Stamina Adapter interface (no invented economy/regen/free grants)
 *  - Master Target Set Farming (60% / 20% / 20%) captured & locked at entry
 *  - Shared persistent Master Pity Counter (0..19) across all 4 Equipment Dungeons
 *  - Exact SECRET order: independent 0.001 roll -> UR Pity (19) -> conditional UR (200/999) -> SSR
 *  - Enhancement Forge materials only (expected EXP: 400 / 800 / 1400 / 2400 / 4000)
 *  - Authorized victory-only settlement with pending reward recovery (never rerolls)
 *  - Bounded receipts, serialized Master settlements, single-key inventory persistence
 *
 * Persistence note: Client-side `localStorage` writes are atomic per single key
 * within one tab/origin, and do NOT prevent external manipulation or multi-tab races.
 */

import { RIDER_BY_ID, savePlayerRoster } from '../riderDatabase';
import type { PlayerRosterSaveData, RosterSaveResult } from '../riderDatabase';
import type { BattleResultSnapshot } from '../combatState';
import { getStageRewardTable, resolveNextStageDestination } from '../battleData';
import type {
  BattleStageEquipmentDropRule,
  BattleStageNextDestination,
  BattleStageRewardTable,
  CampaignEquipmentRarityTier,
} from '../battleData';
import { PROGRESSION_CONFIG } from './progressionConfig';
import { getRiderProgressionSnapshot, grantBattleExp } from './progressionEngine';
import {
  STANDARD_EQUIPMENT_SLOTS,
  createEquipmentSeededRng,
  generateInitialSubStats,
  resolveEquipmentMainStat,
  selectMainStatType,
  shouldAutoLockNewEquipment,
  validateEquipmentInstance,
} from './equipmentDatabase';
import type {
  ActiveDungeonSessionRecord,
  DungeonDifficultyId,
  DungeonMaterialRewardAmounts,
  DungeonPendingRewardRecord,
  DungeonProgressRecord,
  DungeonRewardPayload,
  DungeonRewardReceipt,
  EquipmentFarmingPersistenceState,
  EquipmentInstance,
  EquipmentRarity,
  EquipmentRngInput,
  EquipmentSetId,
  ResourceDungeonId,
  StandardEquipmentSlot,
} from './equipmentDatabase';
import { canAcquireStandardEquipment } from './equipmentManagement';
import {
  ENHANCEMENT_FORGE_DUNGEON_ID,
  MAX_BATTLE_REWARD_RECEIPTS,
  MAX_DUNGEON_REWARD_RECEIPTS,
  getInventoryItemCount,
  savePlayerInventory,
} from './itemDatabase';
import type {
  BattleCharacterProgressionReceipt,
  BattleItemGrantRecord,
  BattleRewardReceipt,
  BattleSettlementStatus,
  InventorySaveResult,
  PendingBattleRewardSettlement,
  PlayerInventoryState,
} from './itemDatabase';

// =============================================================================
// 1. CENTRALIZED IMMUTABLE DUNGEON & DIFFICULTY REGISTRIES
// =============================================================================

export const MASTER_PITY_THRESHOLD = 19 as const;
export const MASTER_PITY_GUARANTEE_DROP_NUMBER = 20 as const;
export const MASTER_SECRET_PROBABILITY = 0.001 as const;
export const MASTER_UR_CONDITIONAL_PROBABILITY = 200 / 999;
export const TARGET_SET_PROBABILITY = 0.6 as const;
export const NON_TARGET_SET_PROBABILITY = 0.2 as const;

export const DUNGEON_DIFFICULTY_ORDER: readonly DungeonDifficultyId[] = Object.freeze([
  'EASY',
  'NORMAL',
  'HARD',
  'EXPERT',
  'MASTER',
]);

export type ResourceDungeonType = 'EQUIPMENT_DUNGEON' | 'MATERIAL_DUNGEON';

export interface ResourceDungeonDefinition {
  readonly dungeonId: ResourceDungeonId;
  readonly dungeonType: ResourceDungeonType;
  readonly localizedName: Readonly<{ en: string; th: string }>;
  readonly setIds: readonly EquipmentSetId[];
  readonly supportsTargetFarming: boolean;
  readonly contributesToMasterPity: boolean;
}

export const RESOURCE_DUNGEON_ORDER: readonly ResourceDungeonId[] = Object.freeze([
  'assault_training_grounds',
  'guardian_fortress',
  'temporal_laboratory',
  'abyssal_reactor',
  ENHANCEMENT_FORGE_DUNGEON_ID,
]);

export const RESOURCE_DUNGEON_REGISTRY: Readonly<
  Record<ResourceDungeonId, ResourceDungeonDefinition>
> = Object.freeze({
  assault_training_grounds: Object.freeze({
    dungeonId: 'assault_training_grounds',
    dungeonType: 'EQUIPMENT_DUNGEON',
    localizedName: Object.freeze({ en: 'Assault Training Grounds', th: 'ลานฝึกจู่โจม' }),
    setIds: Object.freeze(['assault', 'precision', 'destruction'] as const),
    supportsTargetFarming: true,
    contributesToMasterPity: true,
  }),
  guardian_fortress: Object.freeze({
    dungeonId: 'guardian_fortress',
    dungeonType: 'EQUIPMENT_DUNGEON',
    localizedName: Object.freeze({ en: 'Guardian Fortress', th: 'ป้อมปราการผู้พิทักษ์' }),
    setIds: Object.freeze(['guardian', 'vitality', 'fortress'] as const),
    supportsTargetFarming: true,
    contributesToMasterPity: true,
  }),
  temporal_laboratory: Object.freeze({
    dungeonId: 'temporal_laboratory',
    dungeonType: 'EQUIPMENT_DUNGEON',
    localizedName: Object.freeze({ en: 'Temporal Laboratory', th: 'ห้องทดลองกาลเวลา' }),
    setIds: Object.freeze(['velocity', 'focus', 'resistance'] as const),
    supportsTargetFarming: true,
    contributesToMasterPity: true,
  }),
  abyssal_reactor: Object.freeze({
    dungeonId: 'abyssal_reactor',
    dungeonType: 'EQUIPMENT_DUNGEON',
    localizedName: Object.freeze({ en: 'Abyssal Reactor', th: 'เตาปฏิกรณ์ห้วงลึก' }),
    setIds: Object.freeze(['penetration', 'immortal', 'recovery'] as const),
    supportsTargetFarming: true,
    contributesToMasterPity: true,
  }),
  enhancement_forge: Object.freeze({
    dungeonId: 'enhancement_forge',
    dungeonType: 'MATERIAL_DUNGEON',
    localizedName: Object.freeze({ en: 'Enhancement Forge', th: 'โรงหลอมเสริมพลัง' }),
    setIds: Object.freeze([] as const),
    supportsTargetFarming: false,
    contributesToMasterPity: false,
  }),
});

export interface EquipmentRarityDropTable {
  readonly R: number;
  readonly SR: number;
  readonly SSR: number;
  readonly UR: number;
  readonly SECRET: number;
}

export interface DungeonDifficultyConfig {
  readonly difficulty: DungeonDifficultyId;
  readonly recommendedRiderLevel: number;
  readonly staminaCost: number;
  readonly equipmentDropCount: number;
  readonly goldReward: number;
  readonly rarityDropTable: EquipmentRarityDropTable;
}

export const DUNGEON_DIFFICULTY_CONFIG: Readonly<
  Record<DungeonDifficultyId, DungeonDifficultyConfig>
> = Object.freeze({
  EASY: Object.freeze({
    difficulty: 'EASY',
    recommendedRiderLevel: 10,
    staminaCost: 8,
    equipmentDropCount: 2,
    goldReward: 200,
    rarityDropTable: Object.freeze({ R: 0.8, SR: 0.2, SSR: 0, UR: 0, SECRET: 0 }),
  }),
  NORMAL: Object.freeze({
    difficulty: 'NORMAL',
    recommendedRiderLevel: 25,
    staminaCost: 10,
    equipmentDropCount: 2,
    goldReward: 350,
    rarityDropTable: Object.freeze({ R: 0.4, SR: 0.5, SSR: 0.1, UR: 0, SECRET: 0 }),
  }),
  HARD: Object.freeze({
    difficulty: 'HARD',
    recommendedRiderLevel: 45,
    staminaCost: 12,
    equipmentDropCount: 3,
    goldReward: 600,
    rarityDropTable: Object.freeze({ R: 0, SR: 0.65, SSR: 0.32, UR: 0.03, SECRET: 0 }),
  }),
  EXPERT: Object.freeze({
    difficulty: 'EXPERT',
    recommendedRiderLevel: 70,
    staminaCost: 15,
    equipmentDropCount: 3,
    goldReward: 900,
    rarityDropTable: Object.freeze({ R: 0, SR: 0.25, SSR: 0.65, UR: 0.1, SECRET: 0 }),
  }),
  MASTER: Object.freeze({
    difficulty: 'MASTER',
    recommendedRiderLevel: 90,
    staminaCost: 20,
    equipmentDropCount: 4,
    goldReward: 1400,
    rarityDropTable: Object.freeze({ R: 0, SR: 0, SSR: 0.799, UR: 0.2, SECRET: 0.001 }),
  }),
});

export interface EnhancementForgeRewardConfig {
  readonly difficulty: DungeonDifficultyId;
  readonly basicStones: number;
  readonly advancedStones: number;
  readonly masterStoneChance: number;
  readonly expectedEquipmentExp: number;
}

export const ENHANCEMENT_FORGE_REWARDS: Readonly<
  Record<DungeonDifficultyId, EnhancementForgeRewardConfig>
> = Object.freeze({
  EASY: Object.freeze({
    difficulty: 'EASY',
    basicStones: 4,
    advancedStones: 0,
    masterStoneChance: 0,
    expectedEquipmentExp: 400,
  }),
  NORMAL: Object.freeze({
    difficulty: 'NORMAL',
    basicStones: 3,
    advancedStones: 1,
    masterStoneChance: 0,
    expectedEquipmentExp: 800,
  }),
  HARD: Object.freeze({
    difficulty: 'HARD',
    basicStones: 4,
    advancedStones: 2,
    masterStoneChance: 0,
    expectedEquipmentExp: 1400,
  }),
  EXPERT: Object.freeze({
    difficulty: 'EXPERT',
    basicStones: 0,
    advancedStones: 4,
    masterStoneChance: 0.2,
    expectedEquipmentExp: 2400,
  }),
  MASTER: Object.freeze({
    difficulty: 'MASTER',
    basicStones: 0,
    advancedStones: 6,
    masterStoneChance: 0.5,
    expectedEquipmentExp: 4000,
  }),
});

// =============================================================================
// 2. COMPATIBLE STAMINA INTERFACE (NO SEPARATE ECONOMY / REGEN / FREE GRANTS)
// =============================================================================

export interface DungeonStaminaResult {
  readonly ok: boolean;
  readonly error?: string;
}

/**
 * Integration interface for the future global shared Stamina system.
 * Phase G intentionally does NOT implement regeneration, caps, or free grants.
 */
export interface DungeonStaminaAdapter {
  getAvailableStamina(): number;
  deductStamina(amount: number, battleSessionId: string): DungeonStaminaResult;
  refundStamina?(amount: number, battleSessionId: string): void;
}

// =============================================================================
// 3. ERRORS, RNG, & STATE HELPERS
// =============================================================================

export type EquipmentFarmingErrorCode =
  | 'INVALID_DUNGEON'
  | 'INVALID_DIFFICULTY'
  | 'DIFFICULTY_LOCKED'
  | 'INVALID_TEAM'
  | 'INVALID_TARGET_SET'
  | 'TARGET_SET_NOT_SUPPORTED'
  | 'INSUFFICIENT_STAMINA'
  | 'INSUFFICIENT_CAPACITY'
  | 'INVALID_SESSION_ID'
  | 'SESSION_ALREADY_ACTIVE'
  | 'SESSION_NOT_FOUND'
  | 'UNAUTHORIZED_VICTORY'
  | 'OUTCOME_MISMATCH'
  | 'MASTER_SETTLEMENT_PENDING'
  | 'PENDING_REWARD_NOT_FOUND'
  | 'STAMINA_DEDUCTION_FAILED'
  | 'GENERATION_FAILED'
  | 'PERSISTENCE_FAILED'
  | 'TRANSACTION_ABORTED';

export interface EquipmentFarmingFailure {
  readonly ok: false;
  readonly code: EquipmentFarmingErrorCode;
  readonly message: string;
  readonly details?: Readonly<Record<string, unknown>>;
}

export function createInitialEquipmentFarmingState(): EquipmentFarmingPersistenceState {
  return {
    masterPityCounter: 0,
    progressByDungeon: {},
    activeSessions: {},
    pendingRewards: {},
    committedReceipts: {},
  };
}

function getFarmingState(
  inventory: Pick<PlayerInventoryState, 'equipmentFarmingState'>
): EquipmentFarmingPersistenceState {
  return inventory.equipmentFarmingState ?? createInitialEquipmentFarmingState();
}

function nextRandomUnit(rng?: EquipmentRngInput): number {
  const fn =
    typeof rng === 'function'
      ? rng
      : rng && typeof rng === 'object' && 'next' in rng && typeof rng.next === 'function'
        ? () => rng.next()
        : () => Math.random();
  const val = fn();
  if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || val >= 1) {
    throw new Error(`Invalid RNG value (${String(val)}); expected [0, 1).`);
  }
  return val;
}

function sumReservedSlots(state: EquipmentFarmingPersistenceState, excludeSessionId?: string): number {
  let total = 0;
  for (const s of Object.values(state.activeSessions)) {
    if (s.battleSessionId !== excludeSessionId) total += s.reservedSlots;
  }
  for (const p of Object.values(state.pendingRewards)) {
    if (p.battleSessionId !== excludeSessionId) total += p.reservedSlots;
  }
  return total;
}

function sumReservedStamina(state: EquipmentFarmingPersistenceState, excludeSessionId?: string): number {
  let total = 0;
  for (const s of Object.values(state.activeSessions)) {
    if (s.battleSessionId !== excludeSessionId) total += s.reservedStamina;
  }
  for (const p of Object.values(state.pendingRewards)) {
    if (p.battleSessionId !== excludeSessionId) total += p.reservedStamina;
  }
  return total;
}

function hasUnresolvedMasterSettlement(
  state: EquipmentFarmingPersistenceState,
  excludeSessionId?: string
): boolean {
  for (const p of Object.values(state.pendingRewards)) {
    if (
      p.battleSessionId !== excludeSessionId &&
      p.payload.difficulty === 'MASTER' &&
      RESOURCE_DUNGEON_REGISTRY[p.payload.dungeonId].contributesToMasterPity
    ) {
      return true;
    }
  }
  return false;
}

function getNextDifficulty(difficulty: DungeonDifficultyId): DungeonDifficultyId | null {
  const idx = DUNGEON_DIFFICULTY_ORDER.indexOf(difficulty);
  if (idx < 0 || idx >= DUNGEON_DIFFICULTY_ORDER.length - 1) {
    return null;
  }
  return DUNGEON_DIFFICULTY_ORDER[idx + 1];
}

function isValidDungeonId(value: unknown): value is ResourceDungeonId {
  return typeof value === 'string' && value in RESOURCE_DUNGEON_REGISTRY;
}

function isValidDifficultyId(value: unknown): value is DungeonDifficultyId {
  return typeof value === 'string' && value in DUNGEON_DIFFICULTY_CONFIG;
}

function isValidTargetSetForDungeon(
  dungeonId: ResourceDungeonId,
  difficulty: DungeonDifficultyId,
  targetSetId: EquipmentSetId | null | undefined
): { ok: true; normalized: EquipmentSetId | null } | EquipmentFarmingFailure {
  if (targetSetId === null || targetSetId === undefined) {
    return { ok: true, normalized: null };
  }
  const def = RESOURCE_DUNGEON_REGISTRY[dungeonId];
  if (!def.supportsTargetFarming || difficulty !== 'MASTER') {
    return {
      ok: false,
      code: 'TARGET_SET_NOT_SUPPORTED',
      message: `Target Set selection is supported only in Master Equipment Dungeons.`,
    };
  }
  if (!def.setIds.includes(targetSetId)) {
    return {
      ok: false,
      code: 'INVALID_TARGET_SET',
      message: `Set "${targetSetId}" does not belong to dungeon "${dungeonId}".`,
    };
  }
  return { ok: true, normalized: targetSetId };
}

function validateTeamContext(
  roster: PlayerRosterSaveData,
  teamRiderIds: readonly string[]
): { ok: true } | EquipmentFarmingFailure {
  if (!Array.isArray(teamRiderIds) || teamRiderIds.length === 0) {
    return {
      ok: false,
      code: 'INVALID_TEAM',
      message: 'At least one owned Rider is required to enter a Dungeon.',
    };
  }
  const seen = new Set<string>();
  for (const id of teamRiderIds) {
    if (typeof id !== 'string' || !RIDER_BY_ID[id]) {
      return {
        ok: false,
        code: 'INVALID_TEAM',
        message: `Unknown Rider ID "${String(id)}" in team context.`,
      };
    }
    if (seen.has(id)) {
      return {
        ok: false,
        code: 'INVALID_TEAM',
        message: `Duplicate Rider ID "${id}" in team context.`,
      };
    }
    if (roster.ownedRiders[id]?.ownershipStatus !== 'OWNED') {
      return {
        ok: false,
        code: 'INVALID_TEAM',
        message: `Rider "${id}" is not owned.`,
      };
    }
    seen.add(id);
  }
  return { ok: true };
}

function boundedReceipts(
  existing: Readonly<Record<string, DungeonRewardReceipt>>,
  receipt: DungeonRewardReceipt
): Record<string, DungeonRewardReceipt> {
  const next: Record<string, DungeonRewardReceipt> = {
    ...existing,
    [receipt.battleSessionId]: receipt,
  };
  const entries = Object.entries(next);
  if (entries.length <= MAX_DUNGEON_REWARD_RECEIPTS) {
    return next;
  }
  const trimmed: Record<string, DungeonRewardReceipt> = {};
  for (const [k, v] of entries.slice(-MAX_DUNGEON_REWARD_RECEIPTS)) {
    trimmed[k] = v;
  }
  return trimmed;
}

// =============================================================================
// 4. DUNGEON UNLOCKS & PROGRESS
// =============================================================================

export function isDungeonDifficultyUnlocked(
  inventory: Pick<PlayerInventoryState, 'equipmentFarmingState'>,
  dungeonId: ResourceDungeonId,
  difficulty: DungeonDifficultyId
): boolean {
  const state = getFarmingState(inventory);
  const progress = state.progressByDungeon[dungeonId];
  return Boolean(progress?.unlockedDifficulties.includes(difficulty));
}

/**
 * Integration hook for the future Adventure Resource Dungeon unlock event.
 * Unlocks EASY only for the specified Dungeon (never unlocks higher difficulties).
 */
export function unlockDungeonEasyFromAdventure(
  inventory: PlayerInventoryState,
  dungeonId: ResourceDungeonId,
  persistInventoryFn: (next: PlayerInventoryState) => InventorySaveResult = savePlayerInventory
): { readonly ok: true; readonly inventory: PlayerInventoryState } | EquipmentFarmingFailure {
  if (!isValidDungeonId(dungeonId)) {
    return { ok: false, code: 'INVALID_DUNGEON', message: `Unknown dungeon "${String(dungeonId)}".` };
  }
  const state = getFarmingState(inventory);
  const cur = state.progressByDungeon[dungeonId] ?? { unlockedDifficulties: [], clearedDifficulties: [] };
  if (cur.unlockedDifficulties.includes('EASY')) {
    return { ok: true, inventory };
  }
  const nextInventory: PlayerInventoryState = {
    ...inventory,
    equipmentFarmingState: {
      ...state,
      progressByDungeon: {
        ...state.progressByDungeon,
        [dungeonId]: {
          unlockedDifficulties: ['EASY', ...cur.unlockedDifficulties],
          clearedDifficulties: [...cur.clearedDifficulties],
        },
      },
    },
  };
  const res = persistInventoryFn(nextInventory);
  if (!res.ok) {
    return { ok: false, code: 'PERSISTENCE_FAILED', message: res.error ?? 'Failed to save unlock.' };
  }
  return { ok: true, inventory: nextInventory };
}

// =============================================================================
// 5. ENTRY VALIDATION & SESSION RESERVATION
// =============================================================================

export interface DungeonEntryRequest {
  readonly battleSessionId: string;
  readonly dungeonId: ResourceDungeonId;
  readonly difficulty: DungeonDifficultyId;
  readonly teamRiderIds: readonly string[];
  readonly targetSetId?: EquipmentSetId | null;
  readonly staminaAdapter: DungeonStaminaAdapter;
  readonly now?: number;
}

export interface DungeonEntryValidationSuccess {
  readonly ok: true;
  readonly dungeonId: ResourceDungeonId;
  readonly difficulty: DungeonDifficultyId;
  readonly targetSetId: EquipmentSetId | null;
  readonly requiredStamina: number;
  readonly requiredInventorySlots: number;
}

export function validateDungeonEntry(
  inventory: PlayerInventoryState,
  roster: PlayerRosterSaveData,
  request: Omit<DungeonEntryRequest, 'battleSessionId' | 'now'> & { readonly battleSessionId?: string }
): DungeonEntryValidationSuccess | EquipmentFarmingFailure {
  if (!isValidDungeonId(request.dungeonId)) {
    return { ok: false, code: 'INVALID_DUNGEON', message: `Unknown dungeon "${String(request.dungeonId)}".` };
  }
  if (!isValidDifficultyId(request.difficulty)) {
    return { ok: false, code: 'INVALID_DIFFICULTY', message: `Unknown difficulty "${String(request.difficulty)}".` };
  }
  if (!isDungeonDifficultyUnlocked(inventory, request.dungeonId, request.difficulty)) {
    return {
      ok: false,
      code: 'DIFFICULTY_LOCKED',
      message: `Difficulty ${request.difficulty} in ${request.dungeonId} is locked.`,
    };
  }
  const teamCheck = validateTeamContext(roster, request.teamRiderIds);
  if (!teamCheck.ok) return teamCheck;

  const targetCheck = isValidTargetSetForDungeon(
    request.dungeonId,
    request.difficulty,
    request.targetSetId
  );
  if (!targetCheck.ok) return targetCheck;

  const def = RESOURCE_DUNGEON_REGISTRY[request.dungeonId];
  const cfg = DUNGEON_DIFFICULTY_CONFIG[request.difficulty];
  const state = getFarmingState(inventory);

  const reservedStamina = sumReservedStamina(state, request.battleSessionId);
  const availableStamina = request.staminaAdapter.getAvailableStamina() - reservedStamina;
  if (availableStamina < cfg.staminaCost) {
    return {
      ok: false,
      code: 'INSUFFICIENT_STAMINA',
      message: `Need ${cfg.staminaCost} Stamina (available after reservations: ${Math.max(0, availableStamina)}).`,
      details: { required: cfg.staminaCost, available: availableStamina, reservedStamina },
    };
  }

  const requiredSlots = def.dungeonType === 'EQUIPMENT_DUNGEON' ? cfg.equipmentDropCount : 0;
  if (requiredSlots > 0) {
    const reservedSlots = sumReservedSlots(state, request.battleSessionId);
    const capCheck = canAcquireStandardEquipment(inventory, requiredSlots + reservedSlots, 'weapon');
    if (!capCheck.allowed) {
      return {
        ok: false,
        code: 'INSUFFICIENT_CAPACITY',
        message: `Need ${requiredSlots} free Equipment slots (plus ${reservedSlots} reserved).`,
        details: {
          requiredSlots,
          reservedSlots,
          capacity: capCheck.capacity,
          countAfter: capCheck.countAfterAcquisition,
        },
      };
    }
  }

  return {
    ok: true,
    dungeonId: request.dungeonId,
    difficulty: request.difficulty,
    targetSetId: targetCheck.normalized,
    requiredStamina: cfg.staminaCost,
    requiredInventorySlots: requiredSlots,
  };
}

export function createDungeonBattleSession(
  inventory: PlayerInventoryState,
  roster: PlayerRosterSaveData,
  request: DungeonEntryRequest,
  persistInventoryFn: (next: PlayerInventoryState) => InventorySaveResult = savePlayerInventory
):
  | { readonly ok: true; readonly session: ActiveDungeonSessionRecord; readonly inventory: PlayerInventoryState }
  | EquipmentFarmingFailure {
  if (typeof request.battleSessionId !== 'string' || request.battleSessionId.trim().length === 0) {
    return { ok: false, code: 'INVALID_SESSION_ID', message: 'battleSessionId must be a non-empty string.' };
  }
  const sessionId = request.battleSessionId.trim();
  const state = getFarmingState(inventory);
  if (state.activeSessions[sessionId] || state.pendingRewards[sessionId] || state.committedReceipts[sessionId]) {
    return {
      ok: false,
      code: 'SESSION_ALREADY_ACTIVE',
      message: `Battle session "${sessionId}" already exists.`,
    };
  }

  const entryCheck = validateDungeonEntry(inventory, roster, request);
  if (!entryCheck.ok) return entryCheck;

  const session: ActiveDungeonSessionRecord = {
    battleSessionId: sessionId,
    dungeonId: entryCheck.dungeonId,
    difficulty: entryCheck.difficulty,
    targetSetId: entryCheck.targetSetId,
    teamRiderIds: [...request.teamRiderIds],
    reservedStamina: entryCheck.requiredStamina,
    reservedSlots: entryCheck.requiredInventorySlots,
    startedAt: typeof request.now === 'number' && Number.isFinite(request.now) ? request.now : Date.now(),
  };

  const nextInventory: PlayerInventoryState = {
    ...inventory,
    equipmentFarmingState: {
      ...state,
      activeSessions: {
        ...state.activeSessions,
        [sessionId]: session,
      },
    },
  };
  const res = persistInventoryFn(nextInventory);
  if (!res.ok) {
    return { ok: false, code: 'PERSISTENCE_FAILED', message: res.error ?? 'Failed to persist session.' };
  }
  return { ok: true, session, inventory: nextInventory };
}

/**
 * Safely closes a defeated, retreated, or abandoned uncommitted session.
 * Grants ZERO rewards, deducts ZERO Stamina, and releases all reservations.
 */
export function abortDungeonBattleSession(
  inventory: PlayerInventoryState,
  battleSessionId: string,
  persistInventoryFn: (next: PlayerInventoryState) => InventorySaveResult = savePlayerInventory
): { readonly ok: true; readonly released: boolean; readonly inventory: PlayerInventoryState } | EquipmentFarmingFailure {
  const state = getFarmingState(inventory);
  if (!state.activeSessions[battleSessionId]) {
    return { ok: true, released: false, inventory };
  }
  const nextActive = { ...state.activeSessions };
  delete nextActive[battleSessionId];
  const nextInventory: PlayerInventoryState = {
    ...inventory,
    equipmentFarmingState: {
      ...state,
      activeSessions: nextActive,
    },
  };
  const res = persistInventoryFn(nextInventory);
  if (!res.ok) {
    return { ok: false, code: 'PERSISTENCE_FAILED', message: res.error ?? 'Failed to release session.' };
  }
  return { ok: true, released: true, inventory: nextInventory };
}

// =============================================================================
// 6. REWARD GENERATION (EXACT PHASE B1/B2/D/E + SECRET + MASTER PITY)
// =============================================================================

/**
 * Exact approved Master Equipment Dungeon drop resolution order:
 *  1. Independently roll SECRET at 0.001.
 *  2. If hit, award SECRET and reset Pity Counter to 0.
 *  3. Else if Pity Counter === 19, guarantee UR and reset to 0.
 *  4. Else roll UR at conditional probability 200/999.
 *  5. If hit, reset Pity Counter to 0.
 *  6. Else award SSR and increment Pity Counter by +1.
 */
export function resolveMasterDropRarity(
  pityCounter: number,
  rng?: EquipmentRngInput
): { readonly rarity: 'SSR' | 'UR' | 'SECRET'; readonly nextPityCounter: number } {
  const clampedPity = Math.max(0, Math.min(MASTER_PITY_THRESHOLD, Math.floor(pityCounter)));

  // Step 1 & 2: Independent SECRET roll — never suppressed by UR Pity!
  if (nextRandomUnit(rng) < MASTER_SECRET_PROBABILITY) {
    return { rarity: 'SECRET', nextPityCounter: 0 };
  }
  // Step 3: Pity guarantee on 20th consecutive eligible drop
  if (clampedPity >= MASTER_PITY_THRESHOLD) {
    return { rarity: 'UR', nextPityCounter: 0 };
  }
  // Step 4 & 5: Conditional UR roll (200 / 999 preserves 20% overall UR base rate)
  if (nextRandomUnit(rng) < MASTER_UR_CONDITIONAL_PROBABILITY) {
    return { rarity: 'UR', nextPityCounter: 0 };
  }
  // Step 6: SSR & increment Pity
  return { rarity: 'SSR', nextPityCounter: clampedPity + 1 };
}

export function resolveNonMasterDropRarity(
  difficulty: Exclude<DungeonDifficultyId, 'MASTER'>,
  rng?: EquipmentRngInput
): EquipmentRarity {
  const table = DUNGEON_DIFFICULTY_CONFIG[difficulty].rarityDropTable;
  const u = nextRandomUnit(rng);
  let acc = table.R;
  if (u < acc) return 'R';
  acc += table.SR;
  if (u < acc) return 'SR';
  acc += table.SSR;
  if (u < acc) return 'SSR';
  return 'UR';
}

export function resolveDropSetId(
  dungeonId: ResourceDungeonId,
  targetSetId: EquipmentSetId | null,
  rng?: EquipmentRngInput
): EquipmentSetId {
  const sets = RESOURCE_DUNGEON_REGISTRY[dungeonId].setIds;
  const u = nextRandomUnit(rng);
  if (targetSetId && sets.includes(targetSetId)) {
    if (u < TARGET_SET_PROBABILITY) {
      return targetSetId;
    }
    const others = sets.filter((s) => s !== targetSetId);
    return u < TARGET_SET_PROBABILITY + NON_TARGET_SET_PROBABILITY ? others[0] : others[1];
  }
  const idx = Math.floor(u * sets.length);
  return sets[Math.min(sets.length - 1, idx)];
}

export function resolveDropSlot(rng?: EquipmentRngInput): StandardEquipmentSlot {
  const u = nextRandomUnit(rng);
  const idx = Math.floor(u * STANDARD_EQUIPMENT_SLOTS.length);
  return STANDARD_EQUIPMENT_SLOTS[Math.min(STANDARD_EQUIPMENT_SLOTS.length - 1, idx)];
}

function generateSingleEquipmentInstance(params: {
  battleSessionId: string;
  dropIndex: number;
  dungeonId: string;
  rarity: EquipmentRarity;
  setId: EquipmentSetId;
  slot: StandardEquipmentSlot;
  acquiredAt: number;
  existingIds: Set<string>;
  rng?: EquipmentRngInput;
}): EquipmentInstance {
  const { battleSessionId, dropIndex, dungeonId, rarity, setId, slot, acquiredAt, existingIds, rng } = params;

  const mainPick = selectMainStatType(slot, rng);
  if (!mainPick.ok) throw new Error(mainPick.message);
  const mainStatRes = resolveEquipmentMainStat(slot, mainPick.statId, rarity, 0);
  if (!mainStatRes.ok) throw new Error(mainStatRes.message);
  const subStatsRes = generateInitialSubStats(slot, rarity, mainPick.statId, rng);
  if (!subStatsRes.ok) throw new Error(subStatsRes.message);

  let instanceId = `eq_${battleSessionId}_${dropIndex}`;
  let suffix = 0;
  while (existingIds.has(instanceId)) {
    suffix += 1;
    instanceId = `eq_${battleSessionId}_${dropIndex}_${suffix}`;
  }
  existingIds.add(instanceId);

  const instance: EquipmentInstance = {
    instanceId,
    definitionId: `${dungeonId}_${setId}_${slot}`,
    slot,
    rarity,
    setId,
    enhancementLevel: 0,
    enhancementExp: 0,
    eligibleInvestedExp: 0,
    mainStat: {
      statId: mainPick.statId,
      value: mainStatRes.value,
    },
    subStats: subStatsRes.subStats.map((s) => ({
      statId: s.statId,
      value: s.value,
      rolls: s.rolls ? s.rolls.map((r) => ({ ...r })) : undefined,
    })),
    locked: shouldAutoLockNewEquipment(rarity),
    acquiredAt,
  };

  const valid = validateEquipmentInstance(instance);
  if (!valid.valid) {
    throw new Error(`Generated equipment failed validation: ${valid.issues.map((i) => i.message).join('; ')}`);
  }
  return instance;
}

export function generateDungeonRewardPayload(params: {
  session: ActiveDungeonSessionRecord;
  masterPityBefore: number;
  existingInstanceIds?: readonly string[];
  now?: number;
  rng?: EquipmentRngInput;
}): DungeonRewardPayload {
  const { session, masterPityBefore, now, rng } = params;
  const generatedAt = typeof now === 'number' && Number.isFinite(now) ? now : Date.now();
  const def = RESOURCE_DUNGEON_REGISTRY[session.dungeonId];
  const cfg = DUNGEON_DIFFICULTY_CONFIG[session.difficulty];

  if (def.dungeonType === 'MATERIAL_DUNGEON') {
    const forgeCfg = ENHANCEMENT_FORGE_REWARDS[session.difficulty];
    const masterDropped =
      forgeCfg.masterStoneChance > 0 && nextRandomUnit(rng) < forgeCfg.masterStoneChance ? 1 : 0;
    return {
      battleSessionId: session.battleSessionId,
      dungeonId: session.dungeonId,
      difficulty: session.difficulty,
      targetSetId: null,
      staminaCost: cfg.staminaCost,
      goldGranted: 0,
      equipmentInstances: [],
      materialsGranted: {
        enhancement_stone_basic: forgeCfg.basicStones,
        enhancement_stone_advanced: forgeCfg.advancedStones,
        enhancement_stone_master: masterDropped,
      },
      masterPityBefore,
      masterPityAfter: masterPityBefore,
      generatedAt,
    };
  }

  let pity = Math.max(0, Math.min(MASTER_PITY_THRESHOLD, Math.floor(masterPityBefore)));
  const existingIds = new Set<string>(params.existingInstanceIds ?? []);
  const equipmentInstances: EquipmentInstance[] = [];

  for (let i = 0; i < cfg.equipmentDropCount; i += 1) {
    let rarity: EquipmentRarity;
    if (session.difficulty === 'MASTER') {
      const rolled = resolveMasterDropRarity(pity, rng);
      rarity = rolled.rarity;
      pity = rolled.nextPityCounter;
    } else {
      rarity = resolveNonMasterDropRarity(session.difficulty, rng);
    }
    const setId = resolveDropSetId(session.dungeonId, session.targetSetId, rng);
    const slot = resolveDropSlot(rng);
    equipmentInstances.push(
      generateSingleEquipmentInstance({
        battleSessionId: session.battleSessionId,
        dropIndex: i,
        dungeonId: session.dungeonId,
        rarity,
        setId,
        slot,
        acquiredAt: generatedAt + i,
        existingIds,
        rng,
      })
    );
  }

  return {
    battleSessionId: session.battleSessionId,
    dungeonId: session.dungeonId,
    difficulty: session.difficulty,
    targetSetId: session.targetSetId,
    staminaCost: cfg.staminaCost,
    goldGranted: cfg.goldReward,
    equipmentInstances,
    materialsGranted: {
      enhancement_stone_basic: 0,
      enhancement_stone_advanced: 0,
      enhancement_stone_master: 0,
    },
    masterPityBefore,
    masterPityAfter: session.difficulty === 'MASTER' ? pity : masterPityBefore,
    generatedAt,
  };
}

// =============================================================================
// 7. AUTHORIZED VICTORY SETTLEMENT & PENDING REWARD RECOVERY
// =============================================================================

/**
 * Authorized victory contract from the Combat Engine.
 * Arbitrary UI victory flags MUST NOT construct this.
 */
export interface AuthorizedDungeonVictoryResult {
  readonly source: 'COMBAT_ENGINE';
  readonly outcome: 'VICTORY';
  readonly battleSessionId: string;
  readonly completedAt: number;
}

export interface SettleDungeonVictorySuccess {
  readonly ok: true;
  readonly replayed: boolean;
  readonly receipt: DungeonRewardReceipt;
  readonly equipmentInstances: readonly EquipmentInstance[];
  readonly inventory: PlayerInventoryState;
}

function commitPendingPayload(params: {
  inventory: PlayerInventoryState;
  pending: DungeonPendingRewardRecord;
  staminaAdapter: DungeonStaminaAdapter;
  now: number;
  persistInventoryFn: (next: PlayerInventoryState) => InventorySaveResult;
}): SettleDungeonVictorySuccess | EquipmentFarmingFailure {
  const { inventory, pending, staminaAdapter, now, persistInventoryFn } = params;
  const payload = pending.payload;
  const state = getFarmingState(inventory);

  // Revalidate capacity BEFORE committing (never delete, reroll, partially grant, or auto-sell!)
  if (payload.equipmentInstances.length > 0) {
    const capCheck = canAcquireStandardEquipment(inventory, payload.equipmentInstances.length, 'weapon');
    if (!capCheck.allowed) {
      const blocked: DungeonPendingRewardRecord = {
        ...pending,
        status: 'BLOCKED_CAPACITY',
        lastErrorCode: 'INSUFFICIENT_CAPACITY',
        updatedAt: now,
      };
      const savedInv: PlayerInventoryState = {
        ...inventory,
        equipmentFarmingState: {
          ...state,
          pendingRewards: { ...state.pendingRewards, [payload.battleSessionId]: blocked },
        },
      };
      persistInventoryFn(savedInv);
      return {
        ok: false,
        code: 'INSUFFICIENT_CAPACITY',
        message: 'Pending reward preserved until enough Equipment Inventory slots are available.',
        details: { battleSessionId: payload.battleSessionId, required: payload.equipmentInstances.length },
      };
    }
  }

  // Revalidate & deduct Stamina strictly upon victory commit
  if (staminaAdapter.getAvailableStamina() < payload.staminaCost) {
    const blocked: DungeonPendingRewardRecord = {
      ...pending,
      status: 'BLOCKED_STAMINA',
      lastErrorCode: 'INSUFFICIENT_STAMINA',
      updatedAt: now,
    };
    const savedInv: PlayerInventoryState = {
      ...inventory,
      equipmentFarmingState: {
        ...state,
        pendingRewards: { ...state.pendingRewards, [payload.battleSessionId]: blocked },
      },
    };
    persistInventoryFn(savedInv);
    return {
      ok: false,
      code: 'INSUFFICIENT_STAMINA',
      message: 'Pending reward preserved until enough Stamina is available.',
    };
  }

  const staminaDeduct = staminaAdapter.deductStamina(payload.staminaCost, payload.battleSessionId);
  if (!staminaDeduct.ok) {
    return {
      ok: false,
      code: 'STAMINA_DEDUCTION_FAILED',
      message: staminaDeduct.error ?? 'Failed to deduct Stamina.',
    };
  }

  // Build next inventory state
  const nextEquipmentInstances: Record<string, EquipmentInstance> = {
    ...inventory.equipmentInstances,
  };
  const secretDropInstanceIds: string[] = [];
  for (const inst of payload.equipmentInstances) {
    nextEquipmentInstances[inst.instanceId] = inst;
    if (inst.rarity === 'SECRET') {
      secretDropInstanceIds.push(inst.instanceId);
    }
  }

  const curProg: DungeonProgressRecord = state.progressByDungeon[payload.dungeonId] ?? {
    unlockedDifficulties: [],
    clearedDifficulties: [],
  };
  const clearedSet = new Set<DungeonDifficultyId>([...curProg.clearedDifficulties, payload.difficulty]);
  const unlockedSet = new Set<DungeonDifficultyId>(curProg.unlockedDifficulties);
  const nextDiff = getNextDifficulty(payload.difficulty);
  let unlockedNextDifficulty: DungeonDifficultyId | null = null;
  if (nextDiff && !unlockedSet.has(nextDiff)) {
    unlockedSet.add(nextDiff);
    unlockedNextDifficulty = nextDiff;
  }

  const receipt: DungeonRewardReceipt = {
    battleSessionId: payload.battleSessionId,
    dungeonId: payload.dungeonId,
    difficulty: payload.difficulty,
    targetSetId: payload.targetSetId,
    staminaDeducted: payload.staminaCost,
    goldGranted: payload.goldGranted,
    equipmentInstanceIds: payload.equipmentInstances.map((e) => e.instanceId),
    secretDropInstanceIds,
    materialsGranted: payload.materialsGranted,
    masterPityBefore: payload.masterPityBefore,
    masterPityAfter: payload.masterPityAfter,
    unlockedNextDifficulty,
    committedAt: now,
  };

  const nextActive = { ...state.activeSessions };
  delete nextActive[payload.battleSessionId];
  const nextPending = { ...state.pendingRewards };
  delete nextPending[payload.battleSessionId];

  const nextInventory: PlayerInventoryState = {
    ...inventory,
    gold: inventory.gold + payload.goldGranted,
    items: {
      ...inventory.items,
      enhancement_stone_basic:
        getInventoryItemCount(inventory, 'enhancement_stone_basic') +
        payload.materialsGranted.enhancement_stone_basic,
      enhancement_stone_advanced:
        getInventoryItemCount(inventory, 'enhancement_stone_advanced') +
        payload.materialsGranted.enhancement_stone_advanced,
      enhancement_stone_master:
        getInventoryItemCount(inventory, 'enhancement_stone_master') +
        payload.materialsGranted.enhancement_stone_master,
    },
    equipmentInstances: nextEquipmentInstances,
    equipmentFarmingState: {
      masterPityCounter: payload.masterPityAfter,
      progressByDungeon: {
        ...state.progressByDungeon,
        [payload.dungeonId]: {
          unlockedDifficulties: [...unlockedSet],
          clearedDifficulties: [...clearedSet],
        },
      },
      activeSessions: nextActive,
      pendingRewards: nextPending,
      committedReceipts: boundedReceipts(state.committedReceipts, receipt),
    },
  };

  try {
    const saveRes = persistInventoryFn(nextInventory);
    if (!saveRes.ok) {
      staminaAdapter.refundStamina?.(payload.staminaCost, payload.battleSessionId);
      return {
        ok: false,
        code: 'PERSISTENCE_FAILED',
        message: saveRes.error ?? 'Failed to commit Dungeon reward receipt.',
      };
    }
  } catch (err) {
    staminaAdapter.refundStamina?.(payload.staminaCost, payload.battleSessionId);
    return {
      ok: false,
      code: 'TRANSACTION_ABORTED',
      message: err instanceof Error ? err.message : 'Reward settlement aborted.',
    };
  }

  return {
    ok: true,
    replayed: false,
    receipt,
    equipmentInstances: payload.equipmentInstances,
    inventory: nextInventory,
  };
}

export function settleAuthorizedDungeonVictory(params: {
  inventory: PlayerInventoryState;
  victoryResult: AuthorizedDungeonVictoryResult;
  staminaAdapter: DungeonStaminaAdapter;
  rng?: EquipmentRngInput;
  now?: number;
  persistInventoryFn?: (next: PlayerInventoryState) => InventorySaveResult;
}): SettleDungeonVictorySuccess | EquipmentFarmingFailure {
  const { inventory, victoryResult, staminaAdapter, rng } = params;
  const persistInventoryFn = params.persistInventoryFn ?? savePlayerInventory;
  const now = typeof params.now === 'number' && Number.isFinite(params.now) ? params.now : Date.now();

  if (
    !victoryResult ||
    victoryResult.source !== 'COMBAT_ENGINE' ||
    victoryResult.outcome !== 'VICTORY'
  ) {
    return {
      ok: false,
      code: 'UNAUTHORIZED_VICTORY',
      message: 'Only authorized COMBAT_ENGINE victory results may settle Dungeon rewards.',
    };
  }

  const sessionId = victoryResult.battleSessionId;
  const state = getFarmingState(inventory);

  // Idempotent replay of already-committed receipt
  const existingReceipt = state.committedReceipts[sessionId];
  if (existingReceipt) {
    return {
      ok: true,
      replayed: true,
      receipt: existingReceipt,
      equipmentInstances: existingReceipt.equipmentInstanceIds
        .map((id) => inventory.equipmentInstances[id])
        .filter((e): e is EquipmentInstance => Boolean(e)),
      inventory,
    };
  }

  // Recover existing pending payload WITHOUT rerolling
  const existingPending = state.pendingRewards[sessionId];
  if (existingPending) {
    return commitPendingPayload({
      inventory,
      pending: existingPending,
      staminaAdapter,
      now,
      persistInventoryFn,
    });
  }

  const session = state.activeSessions[sessionId];
  if (!session) {
    return {
      ok: false,
      code: 'SESSION_NOT_FOUND',
      message: `No active Dungeon session found for "${sessionId}".`,
    };
  }

  // Serialize unresolved Master settlements to prevent stale Pity counter
  if (
    session.difficulty === 'MASTER' &&
    RESOURCE_DUNGEON_REGISTRY[session.dungeonId].contributesToMasterPity &&
    hasUnresolvedMasterSettlement(state, sessionId)
  ) {
    return {
      ok: false,
      code: 'MASTER_SETTLEMENT_PENDING',
      message: 'Another Master Equipment reward settlement is pending. Resolve it first.',
    };
  }

  let payload: DungeonRewardPayload;
  try {
    payload = generateDungeonRewardPayload({
      session,
      masterPityBefore: state.masterPityCounter,
      existingInstanceIds: Object.keys(inventory.equipmentInstances),
      now,
      rng,
    });
  } catch (err) {
    return {
      ok: false,
      code: 'GENERATION_FAILED',
      message: err instanceof Error ? err.message : 'Reward generation failed.',
    };
  }

  // Persist pending reward BEFORE attempting commit so retries never reroll
  const pending: DungeonPendingRewardRecord = {
    battleSessionId: sessionId,
    status: 'PENDING_SETTLEMENT',
    payload,
    reservedSlots: session.reservedSlots,
    reservedStamina: session.reservedStamina,
    createdAt: now,
    updatedAt: now,
  };
  const nextActive = { ...state.activeSessions };
  delete nextActive[sessionId];
  const pendingInv: PlayerInventoryState = {
    ...inventory,
    equipmentFarmingState: {
      ...state,
      activeSessions: nextActive,
      pendingRewards: {
        ...state.pendingRewards,
        [sessionId]: pending,
      },
    },
  };
  const pendingSave = persistInventoryFn(pendingInv);
  if (!pendingSave.ok) {
    return {
      ok: false,
      code: 'PERSISTENCE_FAILED',
      message: pendingSave.error ?? 'Failed to persist pending reward payload.',
    };
  }

  return commitPendingPayload({
    inventory: pendingInv,
    pending,
    staminaAdapter,
    now,
    persistInventoryFn,
  });
}

export function retryPendingDungeonReward(params: {
  inventory: PlayerInventoryState;
  battleSessionId: string;
  staminaAdapter: DungeonStaminaAdapter;
  now?: number;
  persistInventoryFn?: (next: PlayerInventoryState) => InventorySaveResult;
}): SettleDungeonVictorySuccess | EquipmentFarmingFailure {
  const state = getFarmingState(params.inventory);
  const pending = state.pendingRewards[params.battleSessionId];
  if (!pending) {
    return {
      ok: false,
      code: 'PENDING_REWARD_NOT_FOUND',
      message: `No pending reward found for session "${params.battleSessionId}".`,
    };
  }
  return commitPendingPayload({
    inventory: params.inventory,
    pending,
    staminaAdapter: params.staminaAdapter,
    now: typeof params.now === 'number' && Number.isFinite(params.now) ? params.now : Date.now(),
    persistInventoryFn: params.persistInventoryFn ?? savePlayerInventory,
  });
}

// =============================================================================
// 8. REUSABLE READ-ONLY METADATA INTERFACES (FOR FUTURE UI)
// =============================================================================

export interface DungeonDifficultyCatalogEntry {
  readonly difficulty: DungeonDifficultyId;
  readonly unlocked: boolean;
  readonly cleared: boolean;
  readonly recommendedRiderLevel: number;
  readonly staminaCost: number;
  readonly equipmentDropCount: number;
  readonly goldReward: number;
  readonly rarityDropTable: EquipmentRarityDropTable;
  readonly forgeRewards?: EnhancementForgeRewardConfig;
}

export interface DungeonCatalogEntry {
  readonly definition: ResourceDungeonDefinition;
  readonly difficulties: readonly DungeonDifficultyCatalogEntry[];
  readonly masterPityCounter: number;
  readonly masterPityThreshold: number;
}

export function getDungeonCatalogMetadata(
  inventory: Pick<PlayerInventoryState, 'equipmentFarmingState'>
): readonly DungeonCatalogEntry[] {
  const state = getFarmingState(inventory);
  return RESOURCE_DUNGEON_ORDER.map((dungeonId) => {
    const def = RESOURCE_DUNGEON_REGISTRY[dungeonId];
    const progress = state.progressByDungeon[dungeonId];
    const difficulties: DungeonDifficultyCatalogEntry[] = DUNGEON_DIFFICULTY_ORDER.map((diff) => {
      const cfg = DUNGEON_DIFFICULTY_CONFIG[diff];
      return {
        difficulty: diff,
        unlocked: Boolean(progress?.unlockedDifficulties.includes(diff)),
        cleared: Boolean(progress?.clearedDifficulties.includes(diff)),
        recommendedRiderLevel: cfg.recommendedRiderLevel,
        staminaCost: cfg.staminaCost,
        equipmentDropCount: def.dungeonType === 'EQUIPMENT_DUNGEON' ? cfg.equipmentDropCount : 0,
        goldReward: def.dungeonType === 'EQUIPMENT_DUNGEON' ? cfg.goldReward : 0,
        rarityDropTable: cfg.rarityDropTable,
        forgeRewards:
          def.dungeonType === 'MATERIAL_DUNGEON' ? ENHANCEMENT_FORGE_REWARDS[diff] : undefined,
      };
    });
    return {
      definition: def,
      difficulties,
      masterPityCounter: state.masterPityCounter,
      masterPityThreshold: MASTER_PITY_THRESHOLD,
    };
  });
}

// =============================================================================
// 9. PHASE 04.8-B / 04.8-C / 04.8-E: AUTHORITATIVE BATTLE RESULT SETTLEMENT
// =============================================================================

export interface BattleSettlementOutcome {
  readonly ok: boolean;
  readonly settlementStatus: BattleSettlementStatus;
  readonly replayed: boolean;
  readonly rewardEligible: boolean;
  readonly receipt: BattleRewardReceipt | null;
  readonly inventory: PlayerInventoryState;
  readonly roster: PlayerRosterSaveData;
  readonly nextDestination: BattleStageNextDestination | null;
  readonly message: string;
  readonly error?: string;
}

export interface SettleBattleResultParams {
  readonly resultSnapshot: BattleResultSnapshot;
  readonly inventory: PlayerInventoryState;
  readonly roster: PlayerRosterSaveData;
  readonly saveSlotId?: string;
  readonly stageTableOverride?: BattleStageRewardTable | null;
  readonly now?: number;
  readonly persistInventoryFn?: (next: PlayerInventoryState) => InventorySaveResult;
  readonly persistRosterFn?: (next: PlayerRosterSaveData) => RosterSaveResult;
}

function boundedBattleReceipts(
  existing: Readonly<Record<string, BattleRewardReceipt>> | undefined,
  receipt: BattleRewardReceipt
): Record<string, BattleRewardReceipt> {
  const next: Record<string, BattleRewardReceipt> = {
    ...(existing ?? {}),
    [receipt.attemptId]: receipt,
  };
  const entries = Object.entries(next);
  if (entries.length <= MAX_BATTLE_REWARD_RECEIPTS) {
    return next;
  }
  const trimmed: Record<string, BattleRewardReceipt> = {};
  for (const [k, v] of entries.slice(-MAX_BATTLE_REWARD_RECEIPTS)) {
    trimmed[k] = v;
  }
  return trimmed;
}

export function countUnlockedResourceDungeonsEasy(
  inventory: Pick<PlayerInventoryState, 'equipmentFarmingState'>
): number {
  const state = getFarmingState(inventory);
  let count = 0;
  for (const dungeonId of RESOURCE_DUNGEON_ORDER) {
    if (state.progressByDungeon[dungeonId]?.unlockedDifficulties.includes('EASY')) {
      count += 1;
    }
  }
  return count;
}

function buildSettlementSummaryMessage(
  receipt: BattleRewardReceipt,
  replayed: boolean
): string {
  if (receipt.outcome === 'defeat') {
    return receipt.goldGranted > 0 || receipt.expGranted > 0
      ? 'Defeat rewards settled.'
      : 'No player progress or currency was deducted.';
  }
  if (receipt.outcome === 'draw') {
    return receipt.goldGranted > 0 || receipt.expGranted > 0
      ? 'Draw rewards settled.'
      : 'Draw — no player progress or currency was deducted.';
  }
  if (receipt.outcome === 'abandoned') {
    return 'Battle abandoned — no rewards granted.';
  }

  const parts: string[] = [];
  if (receipt.dungeonUnlocksGranted.length > 0) {
    parts.push(`Resource Dungeons (EASY) Unlocked (${receipt.dungeonUnlocksGranted.length})`);
  }
  if (receipt.goldGranted > 0) {
    parts.push(`+${receipt.goldGranted.toLocaleString()} Gold`);
  }
  if (receipt.expGranted > 0) {
    parts.push(`+${receipt.expGranted.toLocaleString()} EXP`);
  }
  if (receipt.itemsGranted.length > 0) {
    const totalQty = receipt.itemsGranted.reduce((sum, i) => sum + i.quantity, 0);
    parts.push(`+${totalQty} Item${totalQty === 1 ? '' : 's'}`);
  }
  if (receipt.equipmentGranted && receipt.equipmentGranted.length > 0) {
    const eqCount = receipt.equipmentGranted.length;
    parts.push(`+${eqCount} Equipment`);
  }
  if (receipt.equipmentDropsBlockedByCapacity && receipt.equipmentDropsBlockedByCapacity > 0) {
    parts.push(
      `Inventory full — ${receipt.equipmentDropsBlockedByCapacity} Equipment drop${
        receipt.equipmentDropsBlockedByCapacity === 1 ? '' : 's'
      } blocked`
    );
  }
  if (receipt.rewardConfigStatus === 'unconfigured') {
    parts.push(
      receipt.isFirstClear
        ? 'Stage 1-1 Gold/EXP drop table not yet configured.'
        : 'Repeat clear saved (Gold/EXP drop table not yet configured).'
    );
  } else if (parts.length === 0) {
    parts.push(replayed ? 'Settlement already saved.' : 'Stage cleared and saved.');
  }
  return parts.join(' · ');
}

const CAMPAIGN_RARITY_ORDER: readonly CampaignEquipmentRarityTier[] = Object.freeze([
  'R',
  'SR',
  'SSR',
  'UR',
]);

function deriveAttemptSeed(attemptId: string): number {
  let hash = 2166136261;
  for (let i = 0; i < attemptId.length; i += 1) {
    hash ^= attemptId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) || 1;
}

function pickWeightedCampaignRarity(
  rule: BattleStageEquipmentDropRule,
  minRarity: CampaignEquipmentRarityTier | undefined,
  rng: EquipmentRngInput
): EquipmentRarity {
  const minRank = minRarity ? CAMPAIGN_RARITY_ORDER.indexOf(minRarity) : 0;
  const entries: { rarity: CampaignEquipmentRarityTier; weight: number }[] = [];
  for (const rarity of CAMPAIGN_RARITY_ORDER) {
    if (CAMPAIGN_RARITY_ORDER.indexOf(rarity) < minRank) continue;
    const w = rule.rarityWeights[rarity] ?? 0;
    if (w > 0 && Number.isFinite(w)) {
      entries.push({ rarity, weight: w });
    }
  }
  if (entries.length === 0) {
    return minRarity ?? 'R';
  }
  const total = entries.reduce((sum, e) => sum + e.weight, 0);
  let cursor = nextRandomUnit(rng) * total;
  for (const entry of entries) {
    cursor -= entry.weight;
    if (cursor < 0) return entry.rarity;
  }
  return entries[entries.length - 1].rarity;
}

function rollCampaignEquipmentDrops(params: {
  attemptId: string;
  stageId: string;
  rule: BattleStageEquipmentDropRule;
  isFirstClear: boolean;
  existingIds: Set<string>;
  acquiredAt: number;
}): EquipmentInstance[] {
  const { attemptId, stageId, rule, isFirstClear, existingIds, acquiredAt } = params;
  if (!rule.setPool || rule.setPool.length === 0 || rule.maxDrops <= 0) {
    return [];
  }

  const rng = createEquipmentSeededRng(deriveAttemptSeed(`${attemptId}:${stageId}`));
  const plannedRarities: EquipmentRarity[] = [];

  if (isFirstClear && rule.firstClearGuaranteedCount > 0) {
    const guaranteedCount = Math.min(rule.firstClearGuaranteedCount, rule.maxDrops);
    for (let i = 0; i < guaranteedCount; i += 1) {
      plannedRarities.push(pickWeightedCampaignRarity(rule, rule.firstClearMinRarity, rng));
    }
  }

  if (plannedRarities.length < rule.maxDrops && rule.dropChance > 0) {
    const chance = Math.min(1, rule.dropChance);
    if (nextRandomUnit(rng) < chance) {
      plannedRarities.push(pickWeightedCampaignRarity(rule, undefined, rng));
    }
  }

  const drops: EquipmentInstance[] = [];
  for (let i = 0; i < plannedRarities.length; i += 1) {
    const setIdx = Math.min(
      rule.setPool.length - 1,
      Math.floor(nextRandomUnit(rng) * rule.setPool.length)
    );
    const setId = rule.setPool[setIdx];
    const slot = resolveDropSlot(rng);
    drops.push(
      generateSingleEquipmentInstance({
        battleSessionId: `camp_${attemptId}`,
        dropIndex: i,
        dungeonId: `campaign_${stageId}`,
        rarity: plannedRarities[i],
        setId,
        slot,
        acquiredAt,
        existingIds,
        rng,
      })
    );
  }
  return drops;
}

/**
 * Single authoritative, idempotent Adventure battle reward settlement pathway.
 *
 * Exact lifecycle:
 *   FINAL RESULT -> VALIDATE ATTEMPT -> CHECK EXISTING RECEIPT ->
 *   CALCULATE REWARD PAYLOAD -> VALIDATE SAVE MUTATIONS ->
 *   COMMIT -> STORE RECEIPT -> PUBLISH SETTLEMENT RESULT
 *
 * Persistence note: Client-side `localStorage` is atomic per single key within
 * one tab/origin. All Adventure unlocks, cleared stages, currencies, items, and
 * receipts commit inside ONE single `prh_inventory_v1` write; when EXP also
 * modifies `prh_roster_v1`, we attempt rollback of `roster` if `inventory` save
 * fails, though cross-key crash atomicity is not natively supported by localStorage.
 */
export function settleAuthorizedBattleResult(
  params: SettleBattleResultParams
): BattleSettlementOutcome {
  const { resultSnapshot, inventory, roster } = params;
  const persistInventoryFn = params.persistInventoryFn ?? savePlayerInventory;
  const persistRosterFn = params.persistRosterFn ?? savePlayerRoster;
  const now =
    typeof params.now === 'number' && Number.isFinite(params.now) ? params.now : Date.now();
  const expectedSlotId = params.saveSlotId ?? resultSnapshot?.saveSlotId ?? 'slot_1';

  // 1. Validate snapshot & attempt identity
  if (!resultSnapshot || typeof resultSnapshot.attemptId !== 'string' || !resultSnapshot.attemptId.trim()) {
    return {
      ok: false,
      settlementStatus: 'SAVE_FAILED',
      replayed: false,
      rewardEligible: false,
      receipt: null,
      inventory,
      roster,
      nextDestination: null,
      message: 'Invalid battle result snapshot — settlement rejected.',
      error: 'INVALID_ATTEMPT_ID',
    };
  }

  if (resultSnapshot.saveSlotId !== expectedSlotId) {
    return {
      ok: false,
      settlementStatus: 'SAVE_FAILED',
      replayed: false,
      rewardEligible: false,
      receipt: null,
      inventory,
      roster,
      nextDestination: null,
      message: 'Battle result save slot mismatch — settlement rejected.',
      error: 'SAVE_SLOT_MISMATCH',
    };
  }

  // Prototype / dev fixture battles never grant production rewards or receipts
  if (resultSnapshot.isDevFixtureSession) {
    return {
      ok: true,
      settlementStatus: 'SAVED',
      replayed: false,
      rewardEligible: false,
      receipt: null,
      inventory,
      roster,
      nextDestination: null,
      message: 'Prototype battle complete (no rewards applied).',
    };
  }

  const attemptId = resultSnapshot.attemptId.trim();

  // 2. Check existing persistent receipt BEFORE calculating any mutations
  const existingReceipt = inventory.battleRewardReceipts?.[attemptId];
  if (existingReceipt) {
    return {
      ok: true,
      settlementStatus: 'SAVED',
      replayed: true,
      rewardEligible: existingReceipt.outcome === 'victory',
      receipt: existingReceipt,
      inventory,
      roster,
      nextDestination: resolveNextStageDestination(
        existingReceipt.stageId,
        countUnlockedResourceDungeonsEasy(inventory),
        inventory.clearedStageIds
      ),
      message: buildSettlementSummaryMessage(existingReceipt, true),
    };
  }

  // 3. Abandoned battles never grant rewards or overwrite progression
  if (resultSnapshot.outcome === 'abandoned') {
    return {
      ok: true,
      settlementStatus: 'SAVED',
      replayed: false,
      rewardEligible: false,
      receipt: null,
      inventory,
      roster,
      nextDestination: null,
      message: 'Battle abandoned — no rewards or progression deducted.',
    };
  }

  // 4. Resolve stage reward table strictly from existing definitions
  const table =
    params.stageTableOverride !== undefined
      ? params.stageTableOverride
      : getStageRewardTable(resultSnapshot.stageId);

  if (!table) {
    return {
      ok: false,
      settlementStatus: 'SAVE_FAILED',
      replayed: false,
      rewardEligible: false,
      receipt: null,
      inventory,
      roster,
      nextDestination: null,
      message: `Stage reward rules for "${resultSnapshot.stageId}" are not configured.`,
      error: 'MISSING_STAGE_REWARD_TABLE',
    };
  }

  // 5. Outcome-based reward eligibility
  const grantTableRewards =
    resultSnapshot.outcome === 'victory'
      ? true
      : resultSnapshot.outcome === 'defeat'
        ? table.defeatRewardsAllowed
        : table.drawRewardsAllowed;

  if (resultSnapshot.outcome !== 'victory' && !grantTableRewards) {
    return {
      ok: true,
      settlementStatus: 'SAVED',
      replayed: false,
      rewardEligible: false,
      receipt: null,
      inventory,
      roster,
      nextDestination: null,
      message:
        resultSnapshot.outcome === 'defeat'
          ? 'No player progress or currency was deducted.'
          : 'Draw — no player progress or currency was deducted.',
    };
  }

  // Validate reward values before building mutations (reject negative or non-integer config)
  if (
    !Number.isSafeInteger(table.goldReward) ||
    table.goldReward < 0 ||
    (table.firstClearGoldReward !== undefined &&
      (!Number.isSafeInteger(table.firstClearGoldReward) || table.firstClearGoldReward < 0)) ||
    !Number.isSafeInteger(table.characterExpReward) ||
    table.characterExpReward < 0
  ) {
    return {
      ok: false,
      settlementStatus: 'SAVE_FAILED',
      replayed: false,
      rewardEligible: false,
      receipt: null,
      inventory,
      roster,
      nextDestination: null,
      message: 'Stage reward definition contains invalid values — settlement aborted.',
      error: 'INVALID_REWARD_DEFINITION',
    };
  }
  for (const itemEntry of [...table.items, ...(table.firstClearItems ?? [])]) {
    if (!itemEntry.itemId || !Number.isSafeInteger(itemEntry.quantity) || itemEntry.quantity < 0) {
      return {
        ok: false,
        settlementStatus: 'SAVE_FAILED',
        replayed: false,
        rewardEligible: false,
        receipt: null,
        inventory,
        roster,
        nextDestination: null,
        message: 'Stage item reward definition is invalid — settlement aborted.',
        error: 'INVALID_ITEM_REWARD_DEFINITION',
      };
    }
  }

  const prevClearedStages = Array.isArray(inventory.clearedStageIds)
    ? inventory.clearedStageIds
    : [];
  const isVictory = resultSnapshot.outcome === 'victory';
  const isFirstClear = isVictory && !prevClearedStages.includes(resultSnapshot.stageId);

  // 6. Compute single atomic inventory mutation (unlocks + gold + items + clearedStageIds)
  let nextInventory: PlayerInventoryState = inventory;
  let nextRoster: PlayerRosterSaveData = roster;
  const dungeonUnlocksGranted: string[] = [];

  if (isVictory && table.firstClearUnlocksResourceDungeonsEasy) {
    const farming = getFarmingState(nextInventory);
    const nextProgress = { ...farming.progressByDungeon };
    for (const dungeonId of RESOURCE_DUNGEON_ORDER) {
      const cur = nextProgress[dungeonId] ?? {
        unlockedDifficulties: [],
        clearedDifficulties: [],
      };
      if (!cur.unlockedDifficulties.includes('EASY')) {
        nextProgress[dungeonId] = {
          unlockedDifficulties: ['EASY', ...cur.unlockedDifficulties],
          clearedDifficulties: [...cur.clearedDifficulties],
        };
        dungeonUnlocksGranted.push(dungeonId);
      }
    }
    if (dungeonUnlocksGranted.length > 0) {
      nextInventory = {
        ...nextInventory,
        equipmentFarmingState: {
          ...farming,
          progressByDungeon: nextProgress,
        },
      };
    }
  }

  // Apply Gold & explicitly defined items
  const goldGranted = grantTableRewards
    ? isFirstClear
      ? (table.firstClearGoldReward ?? table.goldReward)
      : table.goldReward
    : 0;
  const itemsGranted: BattleItemGrantRecord[] = [];
  const entriesToGrant = [
    ...table.items,
    ...(isFirstClear ? (table.firstClearItems ?? []) : []),
  ];
  if (grantTableRewards && entriesToGrant.length > 0) {
    const nextItems = { ...nextInventory.items };
    for (const itemEntry of entriesToGrant) {
      if (itemEntry.quantity > 0) {
        nextItems[itemEntry.itemId] =
          (nextItems[itemEntry.itemId] ?? getInventoryItemCount(nextInventory, itemEntry.itemId)) +
          itemEntry.quantity;
        itemsGranted.push({ itemId: itemEntry.itemId, quantity: itemEntry.quantity });
      }
    }
    nextInventory = {
      ...nextInventory,
      items: nextItems,
    };
  }
  if (goldGranted > 0) {
    nextInventory = {
      ...nextInventory,
      gold: nextInventory.gold + goldGranted,
    };
  }

  // Apply authoritative deterministic Campaign equipment drops (if configured)
  const equipmentGranted: EquipmentInstance[] = [];
  let equipmentDropsBlockedByCapacity = 0;
  if (isVictory && grantTableRewards && table.equipmentDrop) {
    const existingIds = new Set(Object.keys(nextInventory.equipmentInstances ?? {}));
    const rolled = rollCampaignEquipmentDrops({
      attemptId,
      stageId: resultSnapshot.stageId,
      rule: table.equipmentDrop,
      isFirstClear,
      existingIds,
      acquiredAt: now,
    });
    if (rolled.length > 0) {
      const nextEquipmentInstances = { ...nextInventory.equipmentInstances };
      let addedCount = 0;
      for (const piece of rolled) {
        if (canAcquireStandardEquipment(nextInventory, addedCount + 1, piece.slot).allowed) {
          nextEquipmentInstances[piece.instanceId] = piece;
          equipmentGranted.push(piece);
          addedCount += 1;
        } else {
          equipmentDropsBlockedByCapacity += 1;
        }
      }
      if (addedCount > 0) {
        nextInventory = {
          ...nextInventory,
          equipmentInstances: nextEquipmentInstances,
        };
      }
    }
  }

  // 7. Apply Character EXP via EXISTING grantBattleExp (no replacement formula!)
  let expGranted = 0;
  const characterProgressions: BattleCharacterProgressionReceipt[] = [];
  let rosterModified = false;

  if (grantTableRewards && table.characterExpReward > 0) {
    const playerParticipants = resultSnapshot.participants.filter((p) => p.side === 'player');
    const participantRiderIds = playerParticipants.map((p) => p.riderId);

    // Snapshot pre-grant progression values per participant
    const preSnapByRider = new Map<
      string,
      { level: number; currentExp: number; displayName: string }
    >();
    for (const p of playerParticipants) {
      const rec = roster.ownedRiders[p.riderId];
      if (rec && rec.ownershipStatus === 'OWNED') {
        const snap = getRiderProgressionSnapshot(rec);
        preSnapByRider.set(p.riderId, {
          level: snap.level,
          currentExp: snap.currentExp,
          displayName: p.displayName,
        });
      }
    }

    const expRes = grantBattleExp(nextRoster, nextInventory, {
      battleSessionId: attemptId,
      isDebugSession: resultSnapshot.isDevFixtureSession,
      participantRiderIds,
      expAmount: table.characterExpReward,
    });

    if (!expRes.ok) {
      return {
        ok: false,
        settlementStatus: 'SAVE_FAILED',
        replayed: false,
        rewardEligible: true,
        receipt: null,
        inventory,
        roster,
        nextDestination: resolveNextStageDestination(
          resultSnapshot.stageId,
          countUnlockedResourceDungeonsEasy(inventory)
        ),
        message: expRes.error ?? 'Failed to calculate Battle EXP progression.',
        error: expRes.error ?? 'BATTLE_EXP_FAILED',
      };
    }

    nextRoster = expRes.nextRoster;
    nextInventory = expRes.nextInventory;
    expGranted = table.characterExpReward;
    rosterModified = true;

    for (const outcome of expRes.outcomes) {
      if (outcome.skippedUnowned) continue;
      const pre = preSnapByRider.get(outcome.riderId);
      const afterRec = nextRoster.ownedRiders[outcome.riderId];
      const afterSnap = afterRec ? getRiderProgressionSnapshot(afterRec) : null;
      const newLevel = afterSnap?.level ?? outcome.endLevel;
      characterProgressions.push({
        riderId: outcome.riderId,
        displayName: pre?.displayName ?? RIDER_BY_ID[outcome.riderId]?.name ?? outcome.riderId,
        previousLevel: outcome.startLevel,
        previousExp: pre?.currentExp ?? 0,
        grantedExp: outcome.appliedExp,
        newLevel,
        remainingExp: afterSnap?.currentExp ?? 0,
        addedPendingBattleExp: outcome.addedPendingBattleExp,
        discardedAtMaxLevel: outcome.discardedAtMaxLevel,
        atMaxLevel: newLevel >= PROGRESSION_CONFIG.maxLevel,
        leveledUp: newLevel > outcome.startLevel,
      });
    }
  }

  // Record stage completion for authoritative first-clear tracking
  const nextClearedStages =
    isVictory && !prevClearedStages.includes(resultSnapshot.stageId)
      ? [...prevClearedStages, resultSnapshot.stageId]
      : [...prevClearedStages];

  const receipt: BattleRewardReceipt = {
    attemptId,
    sessionId: resultSnapshot.sessionId,
    saveSlotId: expectedSlotId,
    stageId: resultSnapshot.stageId,
    stageCode: resultSnapshot.stageCode,
    stageName: resultSnapshot.stageName,
    outcome: resultSnapshot.outcome,
    isFirstClear,
    rewardConfigStatus: table.rewardsConfigured ? 'configured' : 'unconfigured',
    goldGranted,
    expGranted,
    itemsGranted,
    ...(equipmentGranted.length > 0 ? { equipmentGranted } : {}),
    ...(equipmentDropsBlockedByCapacity > 0 ? { equipmentDropsBlockedByCapacity } : {}),
    dungeonUnlocksGranted,
    characterProgressions,
    clearedStageRecorded: isVictory,
    settlementStatus: 'SAVED',
    settledAt: now,
  };

  nextInventory = {
    ...nextInventory,
    clearedStageIds: nextClearedStages,
    battleRewardReceipts: boundedBattleReceipts(inventory.battleRewardReceipts, receipt),
    pendingBattleSettlement:
      inventory.pendingBattleSettlement?.attemptId === attemptId
        ? null
        : (inventory.pendingBattleSettlement ?? null),
  };

  // 8. Commit safely with rollback on failure
  if (rosterModified) {
    let rosterSave: RosterSaveResult;
    try {
      rosterSave = persistRosterFn(nextRoster);
    } catch (err) {
      return {
        ok: false,
        settlementStatus: 'SAVE_FAILED',
        replayed: false,
        rewardEligible: true,
        receipt: null,
        inventory,
        roster,
        nextDestination: resolveNextStageDestination(
          resultSnapshot.stageId,
          countUnlockedResourceDungeonsEasy(inventory)
        ),
        message: 'Failed to save Rider EXP progression. Tap Retry Save to try again.',
        error: err instanceof Error ? err.message : 'ROSTER_SAVE_FAILED',
      };
    }
    if (!rosterSave.ok) {
      return {
        ok: false,
        settlementStatus: 'SAVE_FAILED',
        replayed: false,
        rewardEligible: true,
        receipt: null,
        inventory,
        roster,
        nextDestination: resolveNextStageDestination(
          resultSnapshot.stageId,
          countUnlockedResourceDungeonsEasy(inventory)
        ),
        message: rosterSave.error ?? 'Failed to save Rider EXP progression.',
        error: rosterSave.error ?? 'ROSTER_SAVE_FAILED',
      };
    }
  }

  let invSave: InventorySaveResult;
  try {
    invSave = persistInventoryFn(nextInventory);
  } catch (err) {
    if (rosterModified) {
      try {
        persistRosterFn(roster);
      } catch {
        // Best-effort rollback only; localStorage cannot guarantee multi-key crash atomicity.
      }
    }
    return {
      ok: false,
      settlementStatus: 'SAVE_FAILED',
      replayed: false,
      rewardEligible: true,
      receipt: null,
      inventory,
      roster,
      nextDestination: resolveNextStageDestination(
        resultSnapshot.stageId,
        countUnlockedResourceDungeonsEasy(inventory)
      ),
      message: 'Failed to save battle rewards. No success recorded — please Retry Save.',
      error: err instanceof Error ? err.message : 'INVENTORY_SAVE_FAILED',
    };
  }

  if (!invSave.ok) {
    if (rosterModified) {
      try {
        persistRosterFn(roster);
      } catch {
        // Best-effort rollback only; localStorage cannot guarantee multi-key crash atomicity.
      }
    }
    const pendingMarker: PendingBattleRewardSettlement = {
      attemptId,
      sessionId: resultSnapshot.sessionId,
      saveSlotId: expectedSlotId,
      stageId: resultSnapshot.stageId,
      outcome: resultSnapshot.outcome,
      createdAt: now,
      lastError: invSave.error ?? 'Failed to save battle rewards.',
    };
    return {
      ok: false,
      settlementStatus: 'SAVE_FAILED',
      replayed: false,
      rewardEligible: true,
      receipt: null,
      inventory: {
        ...inventory,
        pendingBattleSettlement: pendingMarker,
      },
      roster,
      nextDestination: resolveNextStageDestination(
        resultSnapshot.stageId,
        countUnlockedResourceDungeonsEasy(inventory)
      ),
      message: invSave.error ?? 'Failed to save battle rewards. Please Retry Save.',
      error: invSave.error ?? 'INVENTORY_SAVE_FAILED',
    };
  }

  // 9. Publish confirmed saved result
  return {
    ok: true,
    settlementStatus: 'SAVED',
    replayed: false,
    rewardEligible: true,
    receipt,
    inventory: nextInventory,
    roster: nextRoster,
    nextDestination: resolveNextStageDestination(
      resultSnapshot.stageId,
      countUnlockedResourceDungeonsEasy(nextInventory),
      nextInventory.clearedStageIds
    ),
    message: buildSettlementSummaryMessage(receipt, false),
  };
}

/**
 * Safely retries a failed battle settlement after rechecking existing receipts
 * and persisted state. Never double-grants rewards or skips receipt validation.
 */
export function retryPendingBattleSettlement(
  params: SettleBattleResultParams
): BattleSettlementOutcome {
  return settleAuthorizedBattleResult(params);
}
