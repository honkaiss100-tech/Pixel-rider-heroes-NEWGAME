/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 03.5.1 Item & Resource Database
 *
 * Single authoritative registry for progression materials and currencies:
 *  - Gold (currency)
 *  - 3 Rider Memory EXP materials (Basic / Advanced / Premium)
 *  - Rider Core (Limit Break material)
 *  - 5 Attribute Crystals matching Rider Attribute System V1.0
 *
 * Includes a minimal, backward-compatible, idempotent persistent inventory
 * store under `prh_inventory_v1` (zero unlimited production resources granted).
 */

import { ATTRIBUTES, ATTRIBUTE_ORDER } from '../attributeSystem';
import type { RiderAttribute } from '../attributeSystem';

export type ItemCategory =
  | 'CURRENCY'
  | 'EXP_MATERIAL'
  | 'LIMIT_BREAK_MATERIAL'
  | 'EVOLUTION_MATERIAL';

export type ExpMaterialId =
  | 'rider_memory_basic'
  | 'rider_memory_advanced'
  | 'rider_memory_premium';

export type AttributeCrystalId =
  | 'crystal_force'
  | 'crystal_tech'
  | 'crystal_nature'
  | 'crystal_cosmic'
  | 'crystal_mystic';

export type EvolutionCoreId =
  | 'evolution_core_sr'
  | 'evolution_core_ssr'
  | 'evolution_core_ur';

export type ProgressionItemId =
  | ExpMaterialId
  | 'rider_core'
  | AttributeCrystalId
  | EvolutionCoreId;

export interface ItemDefinition {
  readonly id: string;
  readonly name: string;
  readonly shortName: string;
  readonly category: ItemCategory;
  readonly description: string;
  /** Primary display tint (matches Attribute System V1.0 for Attribute Crystals). */
  readonly color: string;
  /** Secondary highlight tint for fallback pixel SVG icons. */
  readonly accentColor: string;
  /** Authoritative 512x512 transparent PNG asset path. */
  readonly iconAsset: string;
  /** EXP value granted per unit (only set on EXP_MATERIAL items). */
  readonly expValue?: number;
  /** Linked official RiderAttribute (only set on Attribute Crystals). */
  readonly attribute?: RiderAttribute;
  /** Target Rarity tier (only set on Evolution Core materials). */
  readonly targetRarity?: 'SR' | 'SSR' | 'UR';
  /** Planned future gameplay acquisition sources (metadata only; no drop economy yet). */
  readonly plannedGameplaySources?: readonly string[];
  readonly iconKey:
    | 'gold'
    | 'memory_basic'
    | 'memory_advanced'
    | 'memory_premium'
    | 'rider_core'
    | 'crystal'
    | 'evolution_core_sr'
    | 'evolution_core_ssr'
    | 'evolution_core_ur';
  readonly sortOrder: number;
}

export const GOLD_ITEM_ID = 'gold' as const;
export const RIDER_CORE_ITEM_ID = 'rider_core' as const;

export const EXP_MATERIAL_ORDER: readonly ExpMaterialId[] = [
  'rider_memory_basic',
  'rider_memory_advanced',
  'rider_memory_premium',
];

export const ATTRIBUTE_CRYSTAL_ITEM_ID: Readonly<
  Record<RiderAttribute, AttributeCrystalId>
> = {
  FORCE: 'crystal_force',
  TECH: 'crystal_tech',
  NATURE: 'crystal_nature',
  COSMIC: 'crystal_cosmic',
  MYSTIC: 'crystal_mystic',
};

export const ATTRIBUTE_CRYSTAL_ORDER: readonly AttributeCrystalId[] =
  ATTRIBUTE_ORDER.map((attr) => ATTRIBUTE_CRYSTAL_ITEM_ID[attr]);

export const EVOLUTION_CORE_ITEM_ID = {
  SR: 'evolution_core_sr',
  SSR: 'evolution_core_ssr',
  UR: 'evolution_core_ur',
} as const;

export const EVOLUTION_CORE_ORDER: readonly EvolutionCoreId[] = [
  'evolution_core_sr',
  'evolution_core_ssr',
  'evolution_core_ur',
];

export const ITEM_DATABASE: readonly ItemDefinition[] = [
  {
    id: GOLD_ITEM_ID,
    name: 'Gold',
    shortName: 'Gold',
    category: 'CURRENCY',
    description: 'Standard currency required for material EXP upgrades and Rider Limit Break.',
    color: '#D4B477',
    accentColor: '#FFF0B2',
    iconAsset: '/assets/ui/items/gold.png',
    iconKey: 'gold',
    sortOrder: 0,
  },
  {
    id: 'rider_memory_basic',
    name: 'Basic Rider Memory',
    shortName: 'Basic Memory',
    category: 'EXP_MATERIAL',
    description: 'Grants 100 EXP to an owned Rider.',
    color: '#7EA2C7',
    accentColor: '#D6E6F5',
    iconAsset: '/assets/ui/items/rider_memory_basic.png',
    expValue: 100,
    iconKey: 'memory_basic',
    sortOrder: 10,
  },
  {
    id: 'rider_memory_advanced',
    name: 'Advanced Rider Memory',
    shortName: 'Adv. Memory',
    category: 'EXP_MATERIAL',
    description: 'Grants 500 EXP to an owned Rider.',
    color: '#3B82F6',
    accentColor: '#BFDBFE',
    iconAsset: '/assets/ui/items/rider_memory_advanced.png',
    expValue: 500,
    iconKey: 'memory_advanced',
    sortOrder: 11,
  },
  {
    id: 'rider_memory_premium',
    name: 'Premium Rider Memory',
    shortName: 'Prem. Memory',
    category: 'EXP_MATERIAL',
    description: 'Grants 2,000 EXP to an owned Rider.',
    color: '#D4B477',
    accentColor: '#FFF0B2',
    iconAsset: '/assets/ui/items/rider_memory_premium.png',
    expValue: 2000,
    iconKey: 'memory_premium',
    sortOrder: 12,
  },
  {
    id: RIDER_CORE_ITEM_ID,
    name: 'Rider Core',
    shortName: 'Rider Core',
    category: 'LIMIT_BREAK_MATERIAL',
    description: 'Universal energy core required to break a Rider’s Level Cap.',
    color: '#D4B477',
    accentColor: '#F4F7FF',
    iconAsset: '/assets/ui/items/rider_core.png',
    iconKey: 'rider_core',
    sortOrder: 20,
  },
  {
    id: 'crystal_force',
    name: 'Force Crystal',
    shortName: 'Force Crystal',
    category: 'LIMIT_BREAK_MATERIAL',
    description: 'Attribute crystal required to Limit Break FORCE Riders.',
    color: ATTRIBUTES.FORCE.color,
    accentColor: '#FCA5A5',
    iconAsset: '/assets/ui/items/crystal_force.png',
    attribute: 'FORCE',
    iconKey: 'crystal',
    sortOrder: 30,
  },
  {
    id: 'crystal_tech',
    name: 'Tech Crystal',
    shortName: 'Tech Crystal',
    category: 'LIMIT_BREAK_MATERIAL',
    description: 'Attribute crystal required to Limit Break TECH Riders.',
    color: ATTRIBUTES.TECH.color,
    accentColor: '#93C5FD',
    iconAsset: '/assets/ui/items/crystal_tech.png',
    attribute: 'TECH',
    iconKey: 'crystal',
    sortOrder: 31,
  },
  {
    id: 'crystal_nature',
    name: 'Nature Crystal',
    shortName: 'Nature Crystal',
    category: 'LIMIT_BREAK_MATERIAL',
    description: 'Attribute crystal required to Limit Break NATURE Riders.',
    color: ATTRIBUTES.NATURE.color,
    accentColor: '#86EFAC',
    iconAsset: '/assets/ui/items/crystal_nature.png',
    attribute: 'NATURE',
    iconKey: 'crystal',
    sortOrder: 32,
  },
  {
    id: 'crystal_cosmic',
    name: 'Cosmic Crystal',
    shortName: 'Cosmic Crystal',
    category: 'LIMIT_BREAK_MATERIAL',
    description: 'Attribute crystal required to Limit Break COSMIC Riders.',
    color: ATTRIBUTES.COSMIC.color,
    accentColor: '#FEF08A',
    iconAsset: '/assets/ui/items/crystal_cosmic.png',
    attribute: 'COSMIC',
    iconKey: 'crystal',
    sortOrder: 33,
  },
  {
    id: 'crystal_mystic',
    name: 'Mystic Crystal',
    shortName: 'Mystic Crystal',
    category: 'LIMIT_BREAK_MATERIAL',
    description: 'Attribute crystal required to Limit Break MYSTIC Riders.',
    color: ATTRIBUTES.MYSTIC.color,
    accentColor: '#D8B4FE',
    iconAsset: '/assets/ui/items/crystal_mystic.png',
    attribute: 'MYSTIC',
    iconKey: 'crystal',
    sortOrder: 34,
  },
  {
    id: 'evolution_core_sr',
    name: 'SR Evolution Core',
    shortName: 'SR Evo Core',
    category: 'EVOLUTION_MATERIAL',
    description: 'Universal evolution core required to upgrade an owned Rider from R to SR.',
    color: '#9967D5',
    accentColor: '#DCC9FF',
    iconAsset: '/assets/ui/items/evolution_core_sr.png',
    targetRarity: 'SR',
    plannedGameplaySources: [
      'Evolution Dungeon I',
      'Gameplay Missions',
      'Challenge Rewards',
      'Event Rewards',
    ],
    iconKey: 'evolution_core_sr',
    sortOrder: 40,
  },
  {
    id: 'evolution_core_ssr',
    name: 'SSR Evolution Core',
    shortName: 'SSR Evo Core',
    category: 'EVOLUTION_MATERIAL',
    description: 'Universal evolution core required to upgrade an owned Rider from SR to SSR.',
    color: '#D4A43F',
    accentColor: '#FFF0B2',
    iconAsset: '/assets/ui/items/evolution_core_ssr.png',
    targetRarity: 'SSR',
    plannedGameplaySources: [
      'Evolution Dungeon II',
      'Gameplay Missions',
      'Challenge Rewards',
      'Event Rewards',
    ],
    iconKey: 'evolution_core_ssr',
    sortOrder: 41,
  },
  {
    id: 'evolution_core_ur',
    name: 'UR Evolution Core',
    shortName: 'UR Evo Core',
    category: 'EVOLUTION_MATERIAL',
    description: 'Universal evolution core required to upgrade an owned Rider from SSR to UR.',
    color: '#B91C32',
    accentColor: '#FFE4A1',
    iconAsset: '/assets/ui/items/evolution_core_ur.png',
    targetRarity: 'UR',
    plannedGameplaySources: [
      'Evolution Dungeon III',
      'Gameplay Missions',
      'Challenge Rewards',
      'Event Rewards',
    ],
    iconKey: 'evolution_core_ur',
    sortOrder: 42,
  },
];

export const ITEM_BY_ID: Readonly<Record<string, ItemDefinition>> =
  Object.fromEntries(ITEM_DATABASE.map((item) => [item.id, item]));

export const ALL_PROGRESSION_ITEM_IDS: readonly ProgressionItemId[] = [
  ...EXP_MATERIAL_ORDER,
  RIDER_CORE_ITEM_ID,
  ...ATTRIBUTE_CRYSTAL_ORDER,
  ...EVOLUTION_CORE_ORDER,
];

export function getItemById(id: string): ItemDefinition | undefined {
  return ITEM_BY_ID[id];
}

export function getExpMaterialValue(id: ExpMaterialId): number {
  const def = ITEM_BY_ID[id];
  return typeof def?.expValue === 'number' && Number.isFinite(def.expValue)
    ? def.expValue
    : 0;
}

export function getAttributeCrystalItemId(
  attribute: RiderAttribute
): AttributeCrystalId {
  return ATTRIBUTE_CRYSTAL_ITEM_ID[attribute];
}

// =============================================================================
// MINIMAL PERSISTENT INVENTORY & CURRENCY FOUNDATION
// =============================================================================

export const PLAYER_INVENTORY_STORAGE_KEY = 'prh_inventory_v1';
export const MAX_CLAIMED_BATTLE_SESSIONS = 200;

export interface PlayerInventoryState {
  version: number;
  gold: number;
  /** Exact non-negative integer EXP refunded from unavoidable material overshoot. */
  expCredit: number;
  /** Item quantities keyed by stable item ID. */
  items: Record<ProgressionItemId, number>;
  /** Completed battle session IDs that have already granted Battle EXP. */
  claimedBattleSessionIds: string[];
}

export interface InventorySaveResult {
  ok: boolean;
  error?: string;
}

function toSafeNonNegativeInt(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.floor(value);
}

/**
 * Creates a clean zero-resource starting inventory.
 * Intentionally does NOT grant unlimited production resources.
 */
export function createEmptyInventory(): PlayerInventoryState {
  return {
    version: 1,
    gold: 0,
    expCredit: 0,
    items: {
      rider_memory_basic: 0,
      rider_memory_advanced: 0,
      rider_memory_premium: 0,
      rider_core: 0,
      crystal_force: 0,
      crystal_tech: 0,
      crystal_nature: 0,
      crystal_cosmic: 0,
      crystal_mystic: 0,
      evolution_core_sr: 0,
      evolution_core_ssr: 0,
      evolution_core_ur: 0,
    },
    claimedBattleSessionIds: [],
  };
}

/**
 * Pure, backward-compatible, idempotent inventory normalizer & migrator.
 * Running this repeatedly on an already-migrated state produces an identical result.
 */
export function migratePlayerInventory(raw: unknown): PlayerInventoryState {
  const base = createEmptyInventory();
  if (!raw || typeof raw !== 'object') {
    return base;
  }
  const src = raw as Partial<PlayerInventoryState> & {
    items?: Record<string, unknown>;
  };

  const items: Record<ProgressionItemId, number> = { ...base.items };
  if (src.items && typeof src.items === 'object') {
    for (const id of ALL_PROGRESSION_ITEM_IDS) {
      items[id] = toSafeNonNegativeInt(src.items[id]);
    }
  }

  const claimedSet = new Set<string>();
  const claimedBattleSessionIds: string[] = [];
  if (Array.isArray(src.claimedBattleSessionIds)) {
    for (const entry of src.claimedBattleSessionIds) {
      if (typeof entry === 'string' && entry.length > 0 && !claimedSet.has(entry)) {
        claimedSet.add(entry);
        claimedBattleSessionIds.push(entry);
      }
    }
  }
  // Keep bounded history without discarding the most recent sessions
  const trimmedSessions =
    claimedBattleSessionIds.length > MAX_CLAIMED_BATTLE_SESSIONS
      ? claimedBattleSessionIds.slice(-MAX_CLAIMED_BATTLE_SESSIONS)
      : claimedBattleSessionIds;

  return {
    version: 1,
    gold: toSafeNonNegativeInt(src.gold),
    expCredit: toSafeNonNegativeInt(src.expCredit),
    items,
    claimedBattleSessionIds: trimmedSessions,
  };
}

export function loadPlayerInventory(): PlayerInventoryState {
  if (typeof window === 'undefined') {
    return createEmptyInventory();
  }
  try {
    const raw = window.localStorage.getItem(PLAYER_INVENTORY_STORAGE_KEY);
    if (!raw) {
      return createEmptyInventory();
    }
    const parsed = JSON.parse(raw) as unknown;
    return migratePlayerInventory(parsed);
  } catch {
    return createEmptyInventory();
  }
}

export function savePlayerInventory(
  inventory: PlayerInventoryState
): InventorySaveResult {
  if (typeof window === 'undefined') {
    return { ok: true };
  }
  try {
    const normalized = migratePlayerInventory(inventory);
    window.localStorage.setItem(
      PLAYER_INVENTORY_STORAGE_KEY,
      JSON.stringify(normalized)
    );
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to save inventory.',
    };
  }
}
