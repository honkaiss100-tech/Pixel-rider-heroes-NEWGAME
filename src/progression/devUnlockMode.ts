/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Dev Unlock All Mode
 *
 * Non-destructive testing helper that unlocks all Riders, forms, Campaign stages,
 * Resource Dungeons (all 5 difficulties), max currencies, all progression items,
 * and a full showcase set of UR/SECRET Equipment across all 12 sets × 4 slots.
 *
 * Before mutating `localStorage` for the first time, snapshots the player's
 * original roster and inventory under `DEV_SAVE_BACKUP_KEY` so the player can
 * restore their pre-Dev save at any time.
 */

import {
  MAX_STAR_LEVEL,
  RIDER_DATABASE,
  RIDER_FORMS,
  createDevAllRidersRoster,
  savePlayerRoster,
} from '../riderDatabase';
import type { PlayerRiderRecord, PlayerRosterSaveData } from '../riderDatabase';
import { STAGE_REWARD_TABLES } from '../battleData';
import {
  ALL_INVENTORY_ITEM_IDS,
  savePlayerInventory,
} from './itemDatabase';
import type { PlayerInventoryState } from './itemDatabase';
import {
  EQUIPMENT_INVENTORY_CAPACITY_CONFIG,
  EQUIPMENT_SET_ORDER,
  STANDARD_EQUIPMENT_SLOTS,
  createEquipmentSeededRng,
  generateInitialSubStats,
  resolveEquipmentMainStat,
  selectMainStatType,
  validateEquipmentInstance,
} from './equipmentDatabase';
import type {
  DungeonDifficultyId,
  DungeonProgressRecord,
  EquipmentInstance,
  EquipmentSetId,
  ResourceDungeonId,
} from './equipmentDatabase';
import {
  DUNGEON_DIFFICULTY_ORDER,
  RESOURCE_DUNGEON_ORDER,
  createInitialEquipmentFarmingState,
} from './equipmentFarming';
import { PROGRESSION_CONFIG } from './progressionConfig';

export const DEV_SAVE_BACKUP_KEY = 'prh_dev_original_save_backup_v1' as const;
export const DEV_GOLD_AMOUNT = 99_999_999 as const;
export const DEV_EXP_CREDIT_AMOUNT = 9_999_999 as const;
export const DEV_ITEM_QUANTITY = 9_999 as const;
export const DEV_MAX_SKILL_LEVEL = 10 as const;

export interface DevSaveBackupPayload {
  readonly savedAt: number;
  readonly roster: PlayerRosterSaveData;
  readonly inventory: PlayerInventoryState;
}

export interface DevUnlockOptions {
  readonly maxAllRiders: boolean;
  readonly now?: number;
}

export interface DevUnlockSummary {
  readonly ridersUnlocked: number;
  readonly formsUnlocked: number;
  readonly stagesUnlocked: number;
  readonly dungeonsUnlocked: number;
  readonly itemsSetCount: number;
  readonly equipmentAdded: number;
  readonly equipmentTotal: number;
  readonly maxedRiders: boolean;
}

export interface DevUnlockResult {
  readonly ok: boolean;
  readonly roster: PlayerRosterSaveData;
  readonly inventory: PlayerInventoryState;
  readonly summary: DevUnlockSummary;
  readonly backupCreated: boolean;
  readonly error?: string;
}

function buildFormsByRiderMap(): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const form of RIDER_FORMS) {
    const ownerId = form.parentRiderId;
    if (!ownerId) continue;
    const list = map.get(ownerId) ?? [];
    if (!list.includes(form.formId)) {
      list.push(form.formId);
    }
    map.set(ownerId, list);
  }
  return map;
}

/**
 * Pure builder: returns a new roster with every Rider OWNED and all forms unlocked.
 * When `maxAllRiders` is true, also sets Lv.100, LB4, 5★, UR (preserving SECRET), and Skill Lv.10.
 */
export function buildDevUnlockedRoster(
  baseRoster: PlayerRosterSaveData,
  options: { readonly maxAllRiders: boolean }
): { readonly roster: PlayerRosterSaveData; readonly formsUnlocked: number } {
  const allOwned = createDevAllRidersRoster(baseRoster);
  const formsByRider = buildFormsByRiderMap();
  const nextOwned: Record<string, PlayerRiderRecord> = { ...allOwned.ownedRiders };
  let formsUnlocked = 0;

  for (const rider of RIDER_DATABASE) {
    const cur = nextOwned[rider.id];
    const allRiderForms = formsByRider.get(rider.id) ?? [];
    const mergedForms = Array.from(
      new Set([rider.baseForm, ...(cur?.unlockedForms ?? []), ...allRiderForms])
    );
    formsUnlocked += mergedForms.length;

    const targetRarity = rider.rarity === 'SECRET' ? 'SECRET' : 'UR';

    if (options.maxAllRiders) {
      nextOwned[rider.id] = {
        ...cur,
        riderId: rider.id,
        ownershipStatus: 'OWNED',
        level: PROGRESSION_CONFIG.maxLevel,
        currentExp: 0,
        limitBreakStage: PROGRESSION_CONFIG.maxLimitBreakStage,
        pendingBattleExp: 0,
        currentRarity: targetRarity,
        starLevel: MAX_STAR_LEVEL,
        skillLevels: {
          basicAttack: DEV_MAX_SKILL_LEVEL,
          activeSkill: DEV_MAX_SKILL_LEVEL,
          ultimateSkill: DEV_MAX_SKILL_LEVEL,
          passiveSkill: DEV_MAX_SKILL_LEVEL,
        },
        unlockedForms: mergedForms,
      };
    } else {
      nextOwned[rider.id] = {
        ...cur,
        riderId: rider.id,
        ownershipStatus: 'OWNED',
        unlockedForms: mergedForms,
      };
    }
  }

  return {
    roster: {
      ...allOwned,
      ownedRiders: nextOwned,
    },
    formsUnlocked,
  };
}

function buildDevEquipmentSet(
  existingInstances: Record<string, EquipmentInstance>,
  now: number
): {
  readonly equipmentInstances: Record<string, EquipmentInstance>;
  readonly addedCount: number;
} {
  const next: Record<string, EquipmentInstance> = { ...existingInstances };
  const rng = createEquipmentSeededRng(20270101);
  let addedCount = 0;

  // Full 12 sets × 4 standard slots at UR +0 (idempotent fixed IDs)
  for (const setId of EQUIPMENT_SET_ORDER) {
    for (const slot of STANDARD_EQUIPMENT_SLOTS) {
      const id = `dev_eq_ur_${setId}_${slot}`;
      if (next[id]) continue;
      const mainPick = selectMainStatType(slot, rng);
      if (!mainPick.ok) continue;
      const mainRes = resolveEquipmentMainStat(slot, mainPick.statId, 'UR', 0);
      if (!mainRes.ok) continue;
      const subRes = generateInitialSubStats(slot, 'UR', mainPick.statId, rng);
      if (!subRes.ok) continue;

      const piece: EquipmentInstance = {
        instanceId: id,
        definitionId: `dev_${setId}_${slot}`,
        slot,
        rarity: 'UR',
        setId,
        enhancementLevel: 0,
        enhancementExp: 0,
        eligibleInvestedExp: 0,
        mainStat: { statId: mainPick.statId, value: mainRes.value },
        subStats: subRes.subStats.map((s) => ({
          statId: s.statId,
          value: s.value,
          rolls: s.rolls ? s.rolls.map((r) => ({ ...r })) : undefined,
        })),
        locked: false,
        acquiredAt: now,
      };
      if (validateEquipmentInstance(piece).valid) {
        next[id] = piece;
        addedCount += 1;
      }
    }
  }

  // 4 bonus SECRET showcase weapons (locked by default? Keep unlocked for free testing except rule check)
  const secretSets: readonly EquipmentSetId[] = [
    'assault',
    'velocity',
    'penetration',
    'immortal',
  ];
  for (const setId of secretSets) {
    const id = `dev_eq_secret_${setId}_weapon`;
    if (next[id]) continue;
    const mainPick = selectMainStatType('weapon', rng);
    if (!mainPick.ok) continue;
    const mainRes = resolveEquipmentMainStat('weapon', mainPick.statId, 'SECRET', 0);
    if (!mainRes.ok) continue;
    const subRes = generateInitialSubStats('weapon', 'SECRET', mainPick.statId, rng);
    if (!subRes.ok) continue;

    const piece: EquipmentInstance = {
      instanceId: id,
      definitionId: `dev_secret_${setId}_weapon`,
      slot: 'weapon',
      rarity: 'SECRET',
      setId,
      enhancementLevel: 0,
      enhancementExp: 0,
      eligibleInvestedExp: 0,
      mainStat: { statId: mainPick.statId, value: mainRes.value },
      subStats: subRes.subStats.map((s) => ({
        statId: s.statId,
        value: s.value,
        rolls: s.rolls ? s.rolls.map((r) => ({ ...r })) : undefined,
      })),
      locked: true,
      acquiredAt: now,
    };
    if (validateEquipmentInstance(piece).valid) {
      next[id] = piece;
      addedCount += 1;
    }
  }

  return { equipmentInstances: next, addedCount };
}

/**
 * Pure builder: returns a new inventory with max currencies, all items ×9,999,
 * all Campaign stages cleared, all 5 Resource Dungeons × 5 difficulties unlocked/cleared,
 * 2,000 inventory capacity, and 48 UR + 4 SECRET Equipment instances.
 */
export function buildDevUnlockedInventory(
  baseInventory: PlayerInventoryState,
  now: number = Date.now()
): {
  readonly inventory: PlayerInventoryState;
  readonly stagesUnlocked: number;
  readonly dungeonsUnlocked: number;
  readonly itemsSetCount: number;
  readonly equipmentAdded: number;
} {
  const nextItems: Record<string, number> = { ...baseInventory.items };
  for (const itemId of ALL_INVENTORY_ITEM_IDS) {
    const existing =
      typeof nextItems[itemId] === 'number' && Number.isFinite(nextItems[itemId])
        ? nextItems[itemId]
        : 0;
    nextItems[itemId] = Math.max(existing, DEV_ITEM_QUANTITY);
  }

  const allStageIds = Object.keys(STAGE_REWARD_TABLES);
  const clearedStageIds = Array.from(
    new Set([...(baseInventory.clearedStageIds ?? []), ...allStageIds])
  );

  const existingFarming =
    baseInventory.equipmentFarmingState ?? createInitialEquipmentFarmingState();
  const nextProgress: Partial<Record<ResourceDungeonId, DungeonProgressRecord>> = {
    ...existingFarming.progressByDungeon,
  };
  for (const dungeonId of RESOURCE_DUNGEON_ORDER) {
    nextProgress[dungeonId] = {
      unlockedDifficulties: [...DUNGEON_DIFFICULTY_ORDER] as DungeonDifficultyId[],
      clearedDifficulties: [...DUNGEON_DIFFICULTY_ORDER] as DungeonDifficultyId[],
    };
  }

  const { equipmentInstances, addedCount } = buildDevEquipmentSet(
    baseInventory.equipmentInstances ?? {},
    now
  );

  return {
    inventory: {
      ...baseInventory,
      gold: Math.max(baseInventory.gold, DEV_GOLD_AMOUNT),
      expCredit: Math.max(baseInventory.expCredit, DEV_EXP_CREDIT_AMOUNT),
      items: nextItems as PlayerInventoryState['items'],
      equipmentInstances,
      equipmentInventoryCapacity: Math.max(
        baseInventory.equipmentInventoryCapacity ?? EQUIPMENT_INVENTORY_CAPACITY_CONFIG.startingCapacity,
        EQUIPMENT_INVENTORY_CAPACITY_CONFIG.maxCapacity
      ),
      clearedStageIds,
      equipmentFarmingState: {
        ...existingFarming,
        progressByDungeon: nextProgress,
      },
    },
    stagesUnlocked: allStageIds.length,
    dungeonsUnlocked: RESOURCE_DUNGEON_ORDER.length * DUNGEON_DIFFICULTY_ORDER.length,
    itemsSetCount: ALL_INVENTORY_ITEM_IDS.length,
    equipmentAdded: addedCount,
  };
}

export function hasDevSaveBackup(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Boolean(window.localStorage.getItem(DEV_SAVE_BACKUP_KEY));
  } catch {
    return false;
  }
}

function saveDevBackupIfAbsent(
  roster: PlayerRosterSaveData,
  inventory: PlayerInventoryState,
  now: number
): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.localStorage.getItem(DEV_SAVE_BACKUP_KEY)) {
      return false;
    }
    const payload: DevSaveBackupPayload = { savedAt: now, roster, inventory };
    window.localStorage.setItem(DEV_SAVE_BACKUP_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function applyDevUnlockAll(
  currentRoster: PlayerRosterSaveData,
  currentInventory: PlayerInventoryState,
  options: DevUnlockOptions
): DevUnlockResult {
  const now = typeof options.now === 'number' && Number.isFinite(options.now) ? options.now : Date.now();
  const backupCreated = saveDevBackupIfAbsent(currentRoster, currentInventory, now);

  const rosterRes = buildDevUnlockedRoster(currentRoster, { maxAllRiders: options.maxAllRiders });
  const invRes = buildDevUnlockedInventory(currentInventory, now);

  const rosterSave = savePlayerRoster(rosterRes.roster);
  if (!rosterSave.ok) {
    return {
      ok: false,
      roster: currentRoster,
      inventory: currentInventory,
      backupCreated,
      error: rosterSave.error ?? 'Failed to save Dev roster.',
      summary: {
        ridersUnlocked: 0,
        formsUnlocked: 0,
        stagesUnlocked: 0,
        dungeonsUnlocked: 0,
        itemsSetCount: 0,
        equipmentAdded: 0,
        equipmentTotal: Object.keys(currentInventory.equipmentInstances ?? {}).length,
        maxedRiders: options.maxAllRiders,
      },
    };
  }

  const invSave = savePlayerInventory(invRes.inventory);
  if (!invSave.ok) {
    return {
      ok: false,
      roster: rosterRes.roster,
      inventory: currentInventory,
      backupCreated,
      error: invSave.error ?? 'Failed to save Dev inventory.',
      summary: {
        ridersUnlocked: Object.keys(rosterRes.roster.ownedRiders).length,
        formsUnlocked: rosterRes.formsUnlocked,
        stagesUnlocked: 0,
        dungeonsUnlocked: 0,
        itemsSetCount: 0,
        equipmentAdded: 0,
        equipmentTotal: Object.keys(currentInventory.equipmentInstances ?? {}).length,
        maxedRiders: options.maxAllRiders,
      },
    };
  }

  return {
    ok: true,
    roster: rosterRes.roster,
    inventory: invRes.inventory,
    backupCreated,
    summary: {
      ridersUnlocked: Object.keys(rosterRes.roster.ownedRiders).length,
      formsUnlocked: rosterRes.formsUnlocked,
      stagesUnlocked: invRes.stagesUnlocked,
      dungeonsUnlocked: invRes.dungeonsUnlocked,
      itemsSetCount: invRes.itemsSetCount,
      equipmentAdded: invRes.equipmentAdded,
      equipmentTotal: Object.keys(invRes.inventory.equipmentInstances ?? {}).length,
      maxedRiders: options.maxAllRiders,
    },
  };
}

export function restoreDevOriginalSave(): {
  readonly ok: boolean;
  readonly roster?: PlayerRosterSaveData;
  readonly inventory?: PlayerInventoryState;
  readonly error?: string;
} {
  if (typeof window === 'undefined') {
    return { ok: false, error: 'Storage unavailable.' };
  }
  try {
    const raw = window.localStorage.getItem(DEV_SAVE_BACKUP_KEY);
    if (!raw) {
      return { ok: false, error: 'No pre-Dev save backup found.' };
    }
    const parsed = JSON.parse(raw) as Partial<DevSaveBackupPayload>;
    if (!parsed?.roster || !parsed?.inventory) {
      return { ok: false, error: 'Backup save data is corrupted.' };
    }
    const rSave = savePlayerRoster(parsed.roster);
    if (!rSave.ok) {
      return { ok: false, error: rSave.error ?? 'Failed to restore roster.' };
    }
    const iSave = savePlayerInventory(parsed.inventory);
    if (!iSave.ok) {
      return { ok: false, error: iSave.error ?? 'Failed to restore inventory.' };
    }
    window.localStorage.removeItem(DEV_SAVE_BACKUP_KEY);
    return { ok: true, roster: parsed.roster, inventory: parsed.inventory };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to restore backup.',
    };
  }
}
