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
import {
  RARITIES,
  RIDER_DATABASE,
  resolveCanonicalRiderId,
} from '../riderDatabase';
import type { RarityId, RiderDefinition } from '../riderDatabase';
import {
  EQUIPMENT_INVENTORY_CAPACITY_CONFIG,
  extractRetiredExclusiveEquipmentRecords,
  normalizeEquipmentInstancesForMigration,
} from './equipmentDatabase';
import type {
  CommittedEquipmentEnhancementTxRecord,
  CommittedEquipmentManagementTxRecord,
  DungeonProgressRecord,
  DungeonRewardReceipt,
  EquipmentFarmingPersistenceState,
  EquipmentInstance,
  ResourceDungeonId,
  RetiredExclusiveEquipmentRecord,
} from './equipmentDatabase';
import {
  CARD_EXP_MATERIAL_ORDER,
  normalizeSignatureCardInstancesForMigration,
} from '../cards/signatureCardRegistry';
import type { CardExpMaterialId, SignatureCardInstance } from '../cards/signatureCardRegistry';

import type {
  SummonPersistenceState,
  SummonTicketItemId,
} from '../summon/summonTypes';
import {
  createEmptySummonState,
  normalizeSummonPersistenceState,
} from '../summon/summonTypes';

export type ItemCategory =
  | 'CURRENCY'
  | 'EXP_MATERIAL'
  | 'LIMIT_BREAK_MATERIAL'
  | 'EVOLUTION_MATERIAL'
  | 'SKILL_MATERIAL'
  | 'EQUIPMENT_MATERIAL'
  | 'CARD_MATERIAL'
  | 'SUMMON_TICKET'
  | 'RIDER_CARD'
  | 'UNIVERSAL_RIDER_CARD';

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

export type SkillMaterialId =
  | 'skill_manual_basic'
  | 'skill_manual_advanced'
  | 'skill_manual_master'
  | 'skill_mastery_core';

export type EquipmentEnhancementStoneId =
  | 'enhancement_stone_basic'
  | 'enhancement_stone_advanced'
  | 'enhancement_stone_master';

export type EquipmentEnhancementMaterialId =
  | EquipmentEnhancementStoneId
  | 'equipment_exp_credit';

export type ProgressionItemId =
  | ExpMaterialId
  | 'rider_core'
  | AttributeCrystalId
  | EvolutionCoreId
  | SkillMaterialId
  | EquipmentEnhancementMaterialId
  | CardExpMaterialId;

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
  /** Linked canonical collectible Rider ID (only set on RIDER_CARD items). */
  readonly collectibleId?: string;
  /** Immutable Original Rarity reference for Rider Cards (never changes with Rarity Upgrade). */
  readonly originalRarity?: RarityId | null;
  /** Existing non-chibi Full Art reference reused by the Dynamic Rider Card Template. */
  readonly fullArtAsset?: string | null;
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
    | 'evolution_core_ur'
    | 'summon_ticket_standard'
    | 'summon_ticket_featured'
    | 'rider_card'
    | 'universal_rider_card';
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

export const SKILL_MATERIAL_ITEM_ID = {
  BASIC: 'skill_manual_basic',
  ADVANCED: 'skill_manual_advanced',
  MASTER: 'skill_manual_master',
  MASTERY_CORE: 'skill_mastery_core',
} as const satisfies Record<string, SkillMaterialId>;

export const SKILL_MATERIAL_ORDER: readonly SkillMaterialId[] = [
  'skill_manual_basic',
  'skill_manual_advanced',
  'skill_manual_master',
  'skill_mastery_core',
];

export const EQUIPMENT_ENHANCEMENT_STONE_ITEM_ID = Object.freeze({
  BASIC: 'enhancement_stone_basic' as const,
  ADVANCED: 'enhancement_stone_advanced' as const,
  MASTER: 'enhancement_stone_master' as const,
});

export const EQUIPMENT_EXP_CREDIT_RESOURCE_ID = 'equipment_exp_credit' as const;

export const EQUIPMENT_ENHANCEMENT_STONE_ORDER: readonly EquipmentEnhancementStoneId[] =
  Object.freeze([
    'enhancement_stone_basic',
    'enhancement_stone_advanced',
    'enhancement_stone_master',
  ]);

export const EQUIPMENT_ENHANCEMENT_MATERIAL_ORDER: readonly EquipmentEnhancementMaterialId[] =
  Object.freeze([
    'enhancement_stone_basic',
    'enhancement_stone_advanced',
    'enhancement_stone_master',
    'equipment_exp_credit',
  ]);

export const SUMMON_TICKET_ITEM_ID = Object.freeze({
  STANDARD: 'summon_ticket_standard' as const,
  FEATURED: 'summon_ticket_featured' as const,
});

export const SUMMON_TICKET_ORDER: readonly SummonTicketItemId[] = Object.freeze([
  'summon_ticket_standard',
  'summon_ticket_featured',
]);

export const ENHANCEMENT_FORGE_DUNGEON_ID = 'enhancement_forge' as const;

/**
 * Dedicated Equipment Enhancement material dungeon metadata (active in Phase 03.5.5-G).
 */
export const ENHANCEMENT_FORGE_DUNGEON_CONFIG = Object.freeze({
  active: true,
  dungeonId: ENHANCEMENT_FORGE_DUNGEON_ID,
  dungeonName: 'Enhancement Forge',
  dungeonType: 'MATERIAL_DUNGEON' as const,
  dungeonTypeLabel: 'Material Dungeon',
  sharedSourceLabel: 'Enhancement Forge (enhancement_forge)',
});

export const SKILL_TRAINING_DUNGEON_ID = 'skill_training' as const;

export type SkillTrainingDifficultyId =
  | 'EASY'
  | 'NORMAL'
  | 'HARD'
  | 'EXPERT'
  | 'MASTER';

export interface SkillTrainingDifficultyMetadata {
  readonly id: SkillTrainingDifficultyId;
  readonly name: string;
  readonly possibleMaterials: readonly SkillMaterialId[];
  readonly includesMasteryCoreChance: boolean;
  readonly masteryCoreChanceTier: 'NONE' | 'BASE' | 'HIGHER';
}

/**
 * Unified future acquisition-source metadata for all four Skill Upgrade materials.
 * Metadata only — no dungeon gameplay, drop rates, entry costs, or reward tables yet.
 */
export const SKILL_TRAINING_DUNGEON_CONFIG = Object.freeze({
  dungeonId: SKILL_TRAINING_DUNGEON_ID,
  dungeonName: 'Skill Training',
  dungeonType: 'MATERIAL_DUNGEON' as const,
  dungeonTypeLabel: 'Material Dungeon',
  sharedSourceLabel: 'Skill Training (skill_training)',
  difficulties: Object.freeze([
    Object.freeze({
      id: 'EASY' as const,
      name: 'Easy',
      possibleMaterials: Object.freeze(['skill_manual_basic'] as const),
      includesMasteryCoreChance: false,
      masteryCoreChanceTier: 'NONE' as const,
    }),
    Object.freeze({
      id: 'NORMAL' as const,
      name: 'Normal',
      possibleMaterials: Object.freeze([
        'skill_manual_basic',
        'skill_manual_advanced',
      ] as const),
      includesMasteryCoreChance: false,
      masteryCoreChanceTier: 'NONE' as const,
    }),
    Object.freeze({
      id: 'HARD' as const,
      name: 'Hard',
      possibleMaterials: Object.freeze([
        'skill_manual_basic',
        'skill_manual_advanced',
        'skill_manual_master',
      ] as const),
      includesMasteryCoreChance: false,
      masteryCoreChanceTier: 'NONE' as const,
    }),
    Object.freeze({
      id: 'EXPERT' as const,
      name: 'Expert',
      possibleMaterials: Object.freeze([
        'skill_manual_basic',
        'skill_manual_advanced',
        'skill_manual_master',
        'skill_mastery_core',
      ] as const),
      includesMasteryCoreChance: true,
      masteryCoreChanceTier: 'BASE' as const,
    }),
    Object.freeze({
      id: 'MASTER' as const,
      name: 'Master',
      possibleMaterials: Object.freeze([
        'skill_manual_basic',
        'skill_manual_advanced',
        'skill_manual_master',
        'skill_mastery_core',
      ] as const),
      includesMasteryCoreChance: true,
      masteryCoreChanceTier: 'HIGHER' as const,
    }),
  ] satisfies readonly SkillTrainingDifficultyMetadata[]),
});

export const RIDER_CARD_ITEM_PREFIX = 'rider_card_' as const;
export const UNIVERSAL_RIDER_CARD_ID = 'universal_rider_card' as const;
export const UNIVERSAL_RIDER_CARD_ASSET_PATH =
  '/assets/ui/items/universal_rider_card.png' as const;

export type UniversalRiderCardId = typeof UNIVERSAL_RIDER_CARD_ID;
export type RiderCardItemId = `${typeof RIDER_CARD_ITEM_PREFIX}${string}`;

/**
 * Generates the stable inventory item ID for a collectible Rider's Rider Card.
 * Convention: `rider_card_[canonicalCollectibleId]`
 */
export function getRiderCardItemId(collectibleId: string): RiderCardItemId {
  const canonicalId = resolveCanonicalRiderId(collectibleId);
  return `${RIDER_CARD_ITEM_PREFIX}${canonicalId}`;
}

/**
 * Generates Rider Card ItemDefinitions dynamically from the centralized Rider Database.
 * Always references the Rider's immutable Original Rarity and existing Full Art asset.
 * Never duplicates artwork files and never uses Battle Chibi sprites.
 */
export function buildRiderCardDefinitions(
  riders: readonly RiderDefinition[] = RIDER_DATABASE
): readonly ItemDefinition[] {
  return riders.map((rider, index) => {
    const originalRarity = rider.rarity;
    const rarityMeta = originalRarity ? RARITIES[originalRarity] : null;
    const cardId = getRiderCardItemId(rider.id);
    return {
      id: cardId,
      name: `${rider.name} Rider Card`,
      shortName: `${rider.name} Card`,
      category: 'RIDER_CARD' as const,
      description: `Duplicate character card for ${rider.fullName}. Used for Star Enhancement.`,
      color: rarityMeta?.primaryColor ?? '#659BCD',
      accentColor: rarityMeta?.highlightColor ?? '#A8C6E4',
      iconAsset: rider.assets.fullArt ?? '',
      collectibleId: rider.id,
      originalRarity,
      fullArtAsset: rider.assets.fullArt ?? null,
      plannedGameplaySources: ['Duplicate Rider Acquisition (Future Summon System)'],
      iconKey: 'rider_card' as const,
      sortOrder: 100 + index,
    };
  });
}

export const RIDER_CARD_ITEMS: readonly ItemDefinition[] =
  buildRiderCardDefinitions(RIDER_DATABASE);

export const RIDER_CARD_ITEM_IDS: readonly RiderCardItemId[] =
  RIDER_CARD_ITEMS.map((item) => item.id as RiderCardItemId);

export const UNIVERSAL_RIDER_CARD_ITEM: ItemDefinition = {
  id: UNIVERSAL_RIDER_CARD_ID,
  name: 'Universal Rider Card',
  shortName: 'Universal Card',
  category: 'UNIVERSAL_RIDER_CARD',
  description:
    'Shared substitute card for Star Enhancement (5 Universal Cards = 1 Rider Card). Supports SR–UR Riders.',
  color: '#D4B477',
  accentColor: '#FFF0B2',
  iconAsset: UNIVERSAL_RIDER_CARD_ASSET_PATH,
  plannedGameplaySources: [
    'Future Gameplay Rewards',
    'Future Event Rewards',
    'Future Challenge Rewards',
  ],
  iconKey: 'universal_rider_card',
  sortOrder: 90,
};

export const BASE_ITEM_DATABASE: readonly ItemDefinition[] = [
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
  {
    id: 'skill_manual_basic',
    name: 'Basic Skill Manual',
    shortName: 'Basic Manual',
    category: 'SKILL_MATERIAL',
    description:
      'Shared training manual used to upgrade any Rider skill from Level 1 to Level 4.',
    color: '#7EA2C7',
    accentColor: '#D6E6F5',
    iconAsset: '/assets/ui/items/skill_manual_basic.png',
    plannedGameplaySources: [SKILL_TRAINING_DUNGEON_CONFIG.sharedSourceLabel],
    iconKey: 'memory_basic',
    sortOrder: 50,
  },
  {
    id: 'skill_manual_advanced',
    name: 'Advanced Skill Manual',
    shortName: 'Adv. Manual',
    category: 'SKILL_MATERIAL',
    description:
      'Shared training manual used to upgrade any Rider skill from Level 4 to Level 7.',
    color: '#3B82F6',
    accentColor: '#BFDBFE',
    iconAsset: '/assets/ui/items/skill_manual_advanced.png',
    plannedGameplaySources: [SKILL_TRAINING_DUNGEON_CONFIG.sharedSourceLabel],
    iconKey: 'memory_advanced',
    sortOrder: 51,
  },
  {
    id: 'skill_manual_master',
    name: 'Master Skill Manual',
    shortName: 'Master Manual',
    category: 'SKILL_MATERIAL',
    description:
      'Shared training manual used to upgrade any Rider skill from Level 7 to Level 10.',
    color: '#D4B477',
    accentColor: '#FFF0B2',
    iconAsset: '/assets/ui/items/skill_manual_master.png',
    plannedGameplaySources: [SKILL_TRAINING_DUNGEON_CONFIG.sharedSourceLabel],
    iconKey: 'memory_premium',
    sortOrder: 52,
  },
  {
    id: 'skill_mastery_core',
    name: 'Skill Mastery Core',
    shortName: 'Mastery Core',
    category: 'SKILL_MATERIAL',
    description:
      'Rare mastery core required to upgrade any Rider skill from Level 9 to Level 10.',
    color: '#D4A43F',
    accentColor: '#FFF0B2',
    iconAsset: '/assets/ui/items/skill_mastery_core.png',
    plannedGameplaySources: [SKILL_TRAINING_DUNGEON_CONFIG.sharedSourceLabel],
    iconKey: 'rider_core',
    sortOrder: 53,
  },
  {
    id: 'enhancement_stone_basic',
    name: 'Basic Enhancement Stone',
    shortName: 'Basic Stone',
    category: 'EQUIPMENT_MATERIAL',
    description:
      'Universal Enhancement Stone granting 100 Equipment EXP for standard Equipment.',
    color: '#64748B',
    accentColor: '#CBD5E1',
    iconAsset: '/assets/ui/items/enhancement_stone_basic.png',
    expValue: 100,
    plannedGameplaySources: [ENHANCEMENT_FORGE_DUNGEON_CONFIG.sharedSourceLabel],
    iconKey: 'memory_basic',
    sortOrder: 60,
  },
  {
    id: 'enhancement_stone_advanced',
    name: 'Advanced Enhancement Stone',
    shortName: 'Adv. Stone',
    category: 'EQUIPMENT_MATERIAL',
    description:
      'Universal Enhancement Stone granting 500 Equipment EXP for standard Equipment.',
    color: '#3B82F6',
    accentColor: '#BFDBFE',
    iconAsset: '/assets/ui/items/enhancement_stone_advanced.png',
    expValue: 500,
    plannedGameplaySources: [ENHANCEMENT_FORGE_DUNGEON_CONFIG.sharedSourceLabel],
    iconKey: 'memory_advanced',
    sortOrder: 61,
  },
  {
    id: 'enhancement_stone_master',
    name: 'Master Enhancement Stone',
    shortName: 'Master Stone',
    category: 'EQUIPMENT_MATERIAL',
    description:
      'Universal Enhancement Stone granting 2,000 Equipment EXP for standard Equipment.',
    color: '#D4A43F',
    accentColor: '#FFF0B2',
    iconAsset: '/assets/ui/items/enhancement_stone_master.png',
    expValue: 2000,
    plannedGameplaySources: [ENHANCEMENT_FORGE_DUNGEON_CONFIG.sharedSourceLabel],
    iconKey: 'memory_premium',
    sortOrder: 62,
  },
  {
    id: 'equipment_exp_credit',
    name: 'Equipment EXP Credit',
    shortName: 'EXP Credit',
    category: 'EQUIPMENT_MATERIAL',
    description:
      'Non-expiring, non-sellable refunded Equipment EXP credit worth 1 Equipment EXP. Cannot be used for Rider EXP.',
    color: '#10B981',
    accentColor: '#A7F3D0',
    iconAsset: '/assets/ui/items/equipment_exp_credit.png',
    expValue: 1,
    plannedGameplaySources: ['Excess Consumed Enhancement Stone Refunds'],
    iconKey: 'rider_core',
    sortOrder: 63,
  },
  {
    id: 'summon_ticket_standard',
    name: 'Standard Summon Ticket',
    shortName: 'Std. Ticket',
    category: 'SUMMON_TICKET',
    description: 'Used to recruit Riders from the permanent Standard Summon banner.',
    color: '#659BCD',
    accentColor: '#E8F2FF',
    iconAsset: '',
    iconKey: 'summon_ticket_standard',
    sortOrder: 70,
  },
  {
    id: 'summon_ticket_featured',
    name: 'Featured Summon Ticket',
    shortName: 'Feat. Ticket',
    category: 'SUMMON_TICKET',
    description: 'Used to recruit Featured Riders and Featured Signature Cards (1 or 10 per draw).',
    color: '#C9A353',
    accentColor: '#FFF0B2',
    iconAsset: '',
    iconKey: 'summon_ticket_featured',
    sortOrder: 71,
  },
  {
    id: 'card_data_basic',
    name: 'Basic Card Data',
    shortName: 'Basic Data',
    category: 'CARD_MATERIAL',
    description: 'Grants 150 EXP to an owned Signature Card.',
    color: '#7EA2C7',
    accentColor: '#D6E6F5',
    iconAsset: '',
    expValue: 150,
    iconKey: 'memory_basic',
    sortOrder: 80,
  },
  {
    id: 'card_data_advanced',
    name: 'Advanced Card Data',
    shortName: 'Adv. Data',
    category: 'CARD_MATERIAL',
    description: 'Grants 600 EXP to an owned Signature Card.',
    color: '#3B82F6',
    accentColor: '#BFDBFE',
    iconAsset: '',
    expValue: 600,
    iconKey: 'memory_advanced',
    sortOrder: 81,
  },
  {
    id: 'card_data_premium',
    name: 'Premium Card Data',
    shortName: 'Prem. Data',
    category: 'CARD_MATERIAL',
    description: 'Grants 2,400 EXP to an owned Signature Card.',
    color: '#C9A353',
    accentColor: '#FFF0B2',
    iconAsset: '',
    expValue: 2400,
    iconKey: 'memory_premium',
    sortOrder: 82,
  },
];

export const ITEM_DATABASE: readonly ItemDefinition[] = [
  ...BASE_ITEM_DATABASE,
  UNIVERSAL_RIDER_CARD_ITEM,
  ...RIDER_CARD_ITEMS,
];

export const ITEM_BY_ID: Readonly<Record<string, ItemDefinition>> =
  Object.fromEntries(ITEM_DATABASE.map((item) => [item.id, item]));

export const ALL_PROGRESSION_ITEM_IDS: readonly ProgressionItemId[] = [
  ...EXP_MATERIAL_ORDER,
  RIDER_CORE_ITEM_ID,
  ...ATTRIBUTE_CRYSTAL_ORDER,
  ...EVOLUTION_CORE_ORDER,
  ...SKILL_MATERIAL_ORDER,
  ...EQUIPMENT_ENHANCEMENT_MATERIAL_ORDER,
  ...CARD_EXP_MATERIAL_ORDER,
];

export const ALL_CARD_ITEM_IDS: readonly string[] = [
  UNIVERSAL_RIDER_CARD_ID,
  ...RIDER_CARD_ITEM_IDS,
];

export const ALL_INVENTORY_ITEM_IDS: readonly string[] = [
  ...ALL_PROGRESSION_ITEM_IDS,
  ...SUMMON_TICKET_ORDER,
  ...ALL_CARD_ITEM_IDS,
];

export function getItemById(id: string): ItemDefinition | undefined {
  return ITEM_BY_ID[id];
}

export function getRiderCardByRiderId(
  collectibleId: string
): ItemDefinition | undefined {
  return ITEM_BY_ID[getRiderCardItemId(collectibleId)];
}

export function getExpMaterialValue(id: ExpMaterialId): number {
  const def = ITEM_BY_ID[id];
  return typeof def?.expValue === 'number' && Number.isFinite(def.expValue)
    ? def.expValue
    : 0;
}

export function getEquipmentEnhancementMaterialExpValue(
  id: EquipmentEnhancementMaterialId
): number {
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
export const MAX_EQUIPMENT_ENHANCEMENT_TX_RECORDS = 100;
export const MAX_EQUIPMENT_MANAGEMENT_TX_RECORDS = 100;
export const MAX_DUNGEON_REWARD_RECEIPTS = 100;
export const MAX_BATTLE_REWARD_RECEIPTS = 100;

export type BattleRewardOutcome = 'victory' | 'defeat' | 'draw' | 'abandoned';
export type BattleSettlementStatus = 'PENDING' | 'PROCESSING' | 'SAVED' | 'SAVE_FAILED';

export interface BattleCharacterProgressionReceipt {
  readonly riderId: string;
  readonly displayName: string;
  readonly previousLevel: number;
  readonly previousExp: number;
  readonly grantedExp: number;
  readonly newLevel: number;
  readonly remainingExp: number;
  readonly addedPendingBattleExp: number;
  readonly discardedAtMaxLevel: number;
  readonly atMaxLevel: boolean;
  readonly leveledUp: boolean;
}

export interface BattleItemGrantRecord {
  readonly itemId: string;
  readonly quantity: number;
}

export interface BattleRewardReceipt {
  readonly attemptId: string;
  readonly sessionId: string;
  readonly saveSlotId: string;
  readonly stageId: string;
  readonly stageCode: string;
  readonly stageName: string;
  readonly outcome: BattleRewardOutcome;
  readonly isFirstClear: boolean;
  readonly rewardConfigStatus: 'configured' | 'unconfigured';
  readonly goldGranted: number;
  readonly expGranted: number;
  readonly itemsGranted: readonly BattleItemGrantRecord[];
  /** Immutable snapshots of Equipment Instances granted by this battle settlement (if any). */
  readonly equipmentGranted?: readonly EquipmentInstance[];
  /** Number of rolled Equipment drops blocked because inventory capacity was full. */
  readonly equipmentDropsBlockedByCapacity?: number;
  readonly dungeonUnlocksGranted: readonly string[];
  readonly characterProgressions: readonly BattleCharacterProgressionReceipt[];
  readonly clearedStageRecorded: boolean;
  readonly settlementStatus: 'SAVED';
  readonly settledAt: number;
}

export interface PendingBattleRewardSettlement {
  readonly attemptId: string;
  readonly sessionId: string;
  readonly saveSlotId: string;
  readonly stageId: string;
  readonly outcome: BattleRewardOutcome;
  readonly createdAt: number;
  readonly lastError: string | null;
}

export interface PlayerInventoryState {
  version: number;
  gold: number;
  /** Exact non-negative integer EXP refunded from unavoidable material overshoot. */
  expCredit: number;
  /** Item quantities keyed by stable item ID (includes Rider Cards & Universal Rider Card). */
  items: Record<ProgressionItemId, number> & Record<string, number>;
  /** Unique non-stackable owned Equipment Instances indexed by instanceId (Phase 03.5.5-A). */
  equipmentInstances: Record<string, EquipmentInstance>;
  /** Completed battle session IDs that have already granted Battle EXP. */
  claimedBattleSessionIds: string[];
  /** Bounded committed Equipment Enhancement tx records for idempotent replay (Phase 03.5.5-C3). */
  equipmentEnhancementTxRecords?: Record<string, CommittedEquipmentEnhancementTxRecord>;
  /** Persistent standard Equipment Inventory capacity (Phase 03.5.5-E; default 300, max 2000). */
  equipmentInventoryCapacity?: number;
  /** Bounded committed Equipment Management tx records for idempotent replay (Phase 03.5.5-E). */
  equipmentManagementTxRecords?: Record<string, CommittedEquipmentManagementTxRecord>;
  /** Persistent Equipment Farming progress, Master Pity (0..19), pending rewards, and receipts (Phase 03.5.5-G). */
  equipmentFarmingState?: EquipmentFarmingPersistenceState;
  /** Persistent cleared Adventure stage IDs for authoritative first-clear vs repeat-clear checks (Phase 04.8-C). */
  clearedStageIds?: string[];
  /** Bounded persistent Battle Reward Receipts keyed by attemptId for exactly-once replay safety (Phase 04.8-B). */
  battleRewardReceipts?: Record<string, BattleRewardReceipt>;
  /** Recoverable failed/interrupted Adventure settlement marker (Phase 04.8-E). */
  pendingBattleSettlement?: PendingBattleRewardSettlement | null;
  /** Persistent Summon pity counters, bounded history, and committed tx receipts (Batch 04-R1). */
  summonState?: SummonPersistenceState;
  /** Unique non-stackable owned Signature Card instances indexed by instanceId (Batch 04-R1). */
  signatureCardInstances?: Record<string, SignatureCardInstance>;
  /** Recoverable historical archive of retired Exclusive Equipment items (Batch 04-R1). */
  retiredExclusiveEquipmentArchive?: RetiredExclusiveEquipmentRecord[];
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

/** Safe non-negative integer inventory quantity reader for any item ID (including cards). */
export function getInventoryItemCount(
  inventory: PlayerInventoryState | null | undefined,
  itemId: string
): number {
  if (!inventory?.items) {
    return 0;
  }
  return toSafeNonNegativeInt(inventory.items[itemId]);
}

/**
 * Creates a clean zero-resource starting inventory.
 * Intentionally does NOT grant unlimited production resources or free Rider Cards.
 */
export function createEmptyInventory(): PlayerInventoryState {
  const items: Record<ProgressionItemId, number> & Record<string, number> = {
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
    skill_manual_basic: 0,
    skill_manual_advanced: 0,
    skill_manual_master: 0,
    skill_mastery_core: 0,
    enhancement_stone_basic: 0,
    enhancement_stone_advanced: 0,
    enhancement_stone_master: 0,
    equipment_exp_credit: 0,
    card_data_basic: 0,
    card_data_advanced: 0,
    card_data_premium: 0,
    summon_ticket_standard: 0,
    summon_ticket_featured: 0,
    [UNIVERSAL_RIDER_CARD_ID]: 0,
  };
  for (const cardId of RIDER_CARD_ITEM_IDS) {
    items[cardId] = 0;
  }
  return {
    version: 4,
    gold: 0,
    expCredit: 0,
    items,
    equipmentInstances: {},
    claimedBattleSessionIds: [],
    equipmentEnhancementTxRecords: {},
    equipmentInventoryCapacity: EQUIPMENT_INVENTORY_CAPACITY_CONFIG.startingCapacity,
    equipmentManagementTxRecords: {},
    equipmentFarmingState: {
      masterPityCounter: 0,
      progressByDungeon: {},
      activeSessions: {},
      pendingRewards: {},
      committedReceipts: {},
    },
    clearedStageIds: [],
    battleRewardReceipts: {},
    pendingBattleSettlement: null,
    summonState: createEmptySummonState(),
    signatureCardInstances: {},
    retiredExclusiveEquipmentArchive: [],
  };
}

/**
 * Pure, backward-compatible, idempotent inventory normalizer & migrator.
 * Running this repeatedly on an already-migrated state produces an identical result.
 * Preserves legitimate existing card quantities and initializes missing ones to 0.
 */
export function migratePlayerInventory(raw: unknown): PlayerInventoryState {
  const base = createEmptyInventory();
  if (!raw || typeof raw !== 'object') {
    return base;
  }
  const src = raw as Partial<PlayerInventoryState> & {
    items?: Record<string, unknown>;
  };

  const items: Record<ProgressionItemId, number> & Record<string, number> = {
    ...base.items,
  };
  if (src.items && typeof src.items === 'object') {
    for (const id of ALL_INVENTORY_ITEM_IDS) {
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

  const rawTxRecords = src.equipmentEnhancementTxRecords;
  const equipmentEnhancementTxRecords: Record<string, CommittedEquipmentEnhancementTxRecord> = {};
  if (rawTxRecords && typeof rawTxRecords === 'object' && !Array.isArray(rawTxRecords)) {
    const entries = Object.entries(rawTxRecords).filter(
      ([k, v]) => k.length > 0 && v && typeof v === 'object' && typeof v.transactionId === 'string'
    );
    const trimmed =
      entries.length > MAX_EQUIPMENT_ENHANCEMENT_TX_RECORDS
        ? entries.slice(-MAX_EQUIPMENT_ENHANCEMENT_TX_RECORDS)
        : entries;
    for (const [k, v] of trimmed) {
      equipmentEnhancementTxRecords[k] = v;
    }
  }

  const rawMgmtTxRecords = src.equipmentManagementTxRecords;
  const equipmentManagementTxRecords: Record<string, CommittedEquipmentManagementTxRecord> = {};
  if (rawMgmtTxRecords && typeof rawMgmtTxRecords === 'object' && !Array.isArray(rawMgmtTxRecords)) {
    const entries = Object.entries(rawMgmtTxRecords).filter(
      ([k, v]) =>
        k.length > 0 &&
        v &&
        typeof v === 'object' &&
        typeof v.transactionId === 'string' &&
        (v.action === 'EXPAND_CAPACITY' || v.action === 'SET_LOCK' || v.action === 'SELL')
    );
    const trimmed =
      entries.length > MAX_EQUIPMENT_MANAGEMENT_TX_RECORDS
        ? entries.slice(-MAX_EQUIPMENT_MANAGEMENT_TX_RECORDS)
        : entries;
    for (const [k, v] of trimmed) {
      equipmentManagementTxRecords[k] = v;
    }
  }

  let equipmentInventoryCapacity: number = EQUIPMENT_INVENTORY_CAPACITY_CONFIG.startingCapacity;
  if (
    typeof src.equipmentInventoryCapacity === 'number' &&
    Number.isFinite(src.equipmentInventoryCapacity)
  ) {
    const floored = Math.floor(src.equipmentInventoryCapacity);
    equipmentInventoryCapacity = Math.min(
      EQUIPMENT_INVENTORY_CAPACITY_CONFIG.maxCapacity,
      Math.max(EQUIPMENT_INVENTORY_CAPACITY_CONFIG.startingCapacity, floored)
    );
  }

  const rawFarming = src.equipmentFarmingState;
  const normalizedReceipts: Record<string, DungeonRewardReceipt> = {};
  if (rawFarming?.committedReceipts && typeof rawFarming.committedReceipts === 'object' && !Array.isArray(rawFarming.committedReceipts)) {
    const entries = Object.entries(rawFarming.committedReceipts).filter(
      ([k, v]) => k.length > 0 && v && typeof v === 'object' && typeof v.battleSessionId === 'string'
    );
    const trimmed =
      entries.length > MAX_DUNGEON_REWARD_RECEIPTS
        ? entries.slice(-MAX_DUNGEON_REWARD_RECEIPTS)
        : entries;
    for (const [k, v] of trimmed) {
      normalizedReceipts[k] = v;
    }
  }
  const normalizedProgress: Partial<Record<ResourceDungeonId, DungeonProgressRecord>> = {};
  if (rawFarming?.progressByDungeon && typeof rawFarming.progressByDungeon === 'object') {
    for (const [dungeonId, rec] of Object.entries(rawFarming.progressByDungeon)) {
      if (rec && typeof rec === 'object') {
        normalizedProgress[dungeonId as ResourceDungeonId] = {
          unlockedDifficulties: Array.isArray(rec.unlockedDifficulties)
            ? [...new Set(rec.unlockedDifficulties)]
            : [],
          clearedDifficulties: Array.isArray(rec.clearedDifficulties)
            ? [...new Set(rec.clearedDifficulties)]
            : [],
        };
      }
    }
  }
  const rawPity = rawFarming?.masterPityCounter;
  const masterPityCounter =
    typeof rawPity === 'number' && Number.isSafeInteger(rawPity)
      ? Math.max(0, Math.min(19, rawPity))
      : 0;
  const equipmentFarmingState: EquipmentFarmingPersistenceState = {
    masterPityCounter,
    progressByDungeon: normalizedProgress,
    activeSessions:
      rawFarming?.activeSessions && typeof rawFarming.activeSessions === 'object' && !Array.isArray(rawFarming.activeSessions)
        ? { ...rawFarming.activeSessions }
        : {},
    pendingRewards:
      rawFarming?.pendingRewards && typeof rawFarming.pendingRewards === 'object' && !Array.isArray(rawFarming.pendingRewards)
        ? { ...rawFarming.pendingRewards }
        : {},
    committedReceipts: normalizedReceipts,
  };

  const clearedStageSet = new Set<string>();
  const clearedStageIds: string[] = [];
  if (Array.isArray(src.clearedStageIds)) {
    for (const id of src.clearedStageIds) {
      if (typeof id === 'string' && id.trim().length > 0 && !clearedStageSet.has(id)) {
        clearedStageSet.add(id);
        clearedStageIds.push(id);
      }
    }
  }

  const battleRewardReceipts: Record<string, BattleRewardReceipt> = {};
  if (
    src.battleRewardReceipts &&
    typeof src.battleRewardReceipts === 'object' &&
    !Array.isArray(src.battleRewardReceipts)
  ) {
    const entries = Object.entries(src.battleRewardReceipts).filter(
      ([k, v]) =>
        k.length > 0 &&
        v &&
        typeof v === 'object' &&
        typeof v.attemptId === 'string' &&
        typeof v.sessionId === 'string' &&
        typeof v.stageId === 'string' &&
        v.settlementStatus === 'SAVED'
    );
    const trimmed =
      entries.length > MAX_BATTLE_REWARD_RECEIPTS
        ? entries.slice(-MAX_BATTLE_REWARD_RECEIPTS)
        : entries;
    for (const [k, v] of trimmed) {
      battleRewardReceipts[k] = v;
    }
  }

  const rawPendingBattle = src.pendingBattleSettlement;
  const pendingBattleSettlement: PendingBattleRewardSettlement | null =
    rawPendingBattle &&
    typeof rawPendingBattle === 'object' &&
    typeof rawPendingBattle.attemptId === 'string' &&
    typeof rawPendingBattle.sessionId === 'string' &&
    typeof rawPendingBattle.stageId === 'string'
      ? {
          attemptId: rawPendingBattle.attemptId,
          sessionId: rawPendingBattle.sessionId,
          saveSlotId:
            typeof rawPendingBattle.saveSlotId === 'string'
              ? rawPendingBattle.saveSlotId
              : 'slot_1',
          stageId: rawPendingBattle.stageId,
          outcome: rawPendingBattle.outcome,
          createdAt:
            typeof rawPendingBattle.createdAt === 'number' &&
            Number.isFinite(rawPendingBattle.createdAt)
              ? rawPendingBattle.createdAt
              : 0,
          lastError:
            typeof rawPendingBattle.lastError === 'string'
              ? rawPendingBattle.lastError
              : null,
        }
      : null;

  const retiredExclusiveEquipmentArchive = extractRetiredExclusiveEquipmentRecords(
    src.equipmentInstances,
    {
      existingArchive: src.retiredExclusiveEquipmentArchive,
    }
  );

  return {
    version: 4,
    gold: toSafeNonNegativeInt(src.gold),
    expCredit: toSafeNonNegativeInt(src.expCredit),
    items,
    equipmentInstances: normalizeEquipmentInstancesForMigration(src.equipmentInstances),
    claimedBattleSessionIds: trimmedSessions,
    equipmentEnhancementTxRecords,
    equipmentInventoryCapacity,
    equipmentManagementTxRecords,
    equipmentFarmingState,
    clearedStageIds,
    battleRewardReceipts,
    pendingBattleSettlement,
    summonState: normalizeSummonPersistenceState(src.summonState),
    signatureCardInstances: normalizeSignatureCardInstancesForMigration(src.signatureCardInstances),
    retiredExclusiveEquipmentArchive,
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
