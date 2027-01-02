/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Universal Inventory Registry (Batch 03-H1 Revised)
 *
 * Single data-driven category, subcategory, normalization, filtering, sorting,
 * and acquisition-source registry wrapping the existing authoritative
 * `itemDatabase.ts`, `equipmentDatabase.ts`, `battleData.ts`, and
 * `equipmentFarming.ts` registries.
 *
 * Guarantees:
 *  - ZERO fake items or fake ownership quantities.
 *  - Currency (`gold`) is excluded from grid entries (displayed in header wallet).
 *  - Only real, verifiable acquisition sources from STAGE_REWARD_TABLES,
 *    RESOURCE_DUNGEON_REGISTRY, and ENHANCEMENT_FORGE_REWARDS are navigable.
 *  - Unimplemented categories (Consumables / Summon / Special) are extensible
 *    metadata only and never inject placeholder items.
 */

import {
  CAMPAIGN_STAGES,
  STAGE_REWARD_TABLES,
  isStageEnterable,
} from '../battleData';
import type { Language } from '../i18n';
import { RIDER_BY_ID } from '../riderDatabase';
import type { PlayerRosterSaveData, RarityId } from '../riderDatabase';
import {
  EQUIPMENT_DEFINITION_REGISTRY,
  EXCLUSIVE_EQUIPMENT_SLOT,
  STANDARD_EQUIPMENT_SLOTS,
  resolveEquipmentAssignmentMap,
} from '../progression/equipmentDatabase';
import type {
  EquipmentInstance,
  EquipmentRarity,
  EquipmentSetId,
  StandardEquipmentSlot,
} from '../progression/equipmentDatabase';
import {
  ENHANCEMENT_FORGE_REWARDS,
  RESOURCE_DUNGEON_ORDER,
  RESOURCE_DUNGEON_REGISTRY,
  isDungeonDifficultyUnlocked,
} from '../progression/equipmentFarming';
import {
  ENHANCEMENT_FORGE_DUNGEON_ID,
  ITEM_DATABASE,
  UNIVERSAL_RIDER_CARD_ID,
  getInventoryItemCount,
} from '../progression/itemDatabase';
import type {
  ItemCategory,
  ItemDefinition,
  PlayerInventoryState,
} from '../progression/itemDatabase';
import { getLocalizedSetName, getLocalizedSlotLabel } from '../equipment/equipmentI18n';
import {
  CARD_CLASS_DISPLAY_LABELS,
  getSignatureCardById,
} from '../cards/signatureCardRegistry';
import type {
  SignatureCardDefinition,
  SignatureCardInstance,
  SignatureCardRarity,
} from '../cards/signatureCardRegistry';
import type { RiderClassId } from '../riderDatabase';

export type UniversalCategoryId =
  | 'ALL'
  | 'EQUIPMENT'
  | 'SIGNATURE_CARDS'
  | 'MATERIALS'
  | 'CONSUMABLES'
  | 'SUMMON'
  | 'FRAGMENTS'
  | 'SPECIAL';

export type EquipmentSubcategoryId = 'ALL' | StandardEquipmentSlot;

export type MaterialSubcategoryId =
  | 'ALL'
  | 'RIDER_EXP'
  | 'ASCENSION'
  | 'SKILL_UPGRADE'
  | 'EQUIPMENT_ENHANCEMENT'
  | 'CARD_ENHANCEMENT'
  | 'OTHER';

export type SignatureCardSubcategoryId = 'ALL' | RiderClassId;

export type FragmentSubcategoryId = 'ALL' | 'RIDER_FRAGMENTS';

export type GenericSubcategoryId = 'ALL';

export type UniversalSubcategoryId =
  | EquipmentSubcategoryId
  | SignatureCardSubcategoryId
  | MaterialSubcategoryId
  | FragmentSubcategoryId
  | GenericSubcategoryId;

export interface SubcategoryMeta {
  readonly id: string;
  readonly label: Readonly<{ en: string; th: string }>;
}

export interface UniversalCategoryMeta {
  readonly id: UniversalCategoryId;
  readonly label: Readonly<{ en: string; th: string }>;
  readonly shortLabel: Readonly<{ en: string; th: string }>;
  /** Whether the game currently defines real items in this category. */
  readonly implemented: boolean;
  readonly subcategories: readonly SubcategoryMeta[];
}

export const UNIVERSAL_CATEGORY_ORDER: readonly UniversalCategoryId[] = Object.freeze([
  'ALL',
  'EQUIPMENT',
  'SIGNATURE_CARDS',
  'MATERIALS',
  'CONSUMABLES',
  'SUMMON',
  'FRAGMENTS',
  'SPECIAL',
]);

export const UNIVERSAL_CATEGORY_REGISTRY: Readonly<
  Record<UniversalCategoryId, UniversalCategoryMeta>
> = Object.freeze({
  ALL: {
    id: 'ALL',
    label: { en: 'All Items', th: 'ทั้งหมด' },
    shortLabel: { en: 'All', th: 'ทั้งหมด' },
    implemented: true,
    subcategories: [{ id: 'ALL', label: { en: 'All', th: 'ทั้งหมด' } }],
  },
  EQUIPMENT: {
    id: 'EQUIPMENT',
    label: { en: 'Equipment', th: 'อุปกรณ์' },
    shortLabel: { en: 'Gear', th: 'อุปกรณ์' },
    implemented: true,
    subcategories: [
      { id: 'ALL', label: { en: 'All Equipment', th: 'อุปกรณ์ทั้งหมด' } },
      { id: 'weapon', label: { en: 'Weapon', th: 'อาวุธ' } },
      { id: 'armor', label: { en: 'Armor', th: 'เกราะ' } },
      { id: 'accessory', label: { en: 'Accessory', th: 'เครื่องประดับ' } },
      { id: 'boots', label: { en: 'Boots', th: 'รองเท้า' } },
    ],
  },
  SIGNATURE_CARDS: {
    id: 'SIGNATURE_CARDS',
    label: { en: 'Signature Cards', th: 'การ์ดประจำตัว' },
    shortLabel: { en: 'Sig.Card', th: 'การ์ด' },
    implemented: true,
    subcategories: [
      { id: 'ALL', label: { en: 'All Cards', th: 'การ์ดทั้งหมด' } },
      { id: 'DPS', label: { en: 'Vanguard (DPS)', th: 'โจมตี (DPS)' } },
      { id: 'TANK', label: { en: 'Bastion (Tank)', th: 'ป้องกัน (Tank)' } },
      { id: 'SUPPORT', label: { en: 'Tactician (Support)', th: 'สนับสนุน (Support)' } },
    ],
  },
  MATERIALS: {
    id: 'MATERIALS',
    label: { en: 'Materials', th: 'วัสดุ' },
    shortLabel: { en: 'Mats', th: 'วัสดุ' },
    implemented: true,
    subcategories: [
      { id: 'ALL', label: { en: 'All Materials', th: 'วัสดุทั้งหมด' } },
      { id: 'RIDER_EXP', label: { en: 'Rider EXP', th: 'EXP ไรเดอร์' } },
      { id: 'ASCENSION', label: { en: 'Ascension', th: 'เลื่อนขั้น / วิวัฒนาการ' } },
      { id: 'SKILL_UPGRADE', label: { en: 'Skill Upgrade', th: 'อัปเกรดสกิล' } },
      {
        id: 'EQUIPMENT_ENHANCEMENT',
        label: { en: 'Equipment Enhancement', th: 'เสริมพลังอุปกรณ์' },
      },
      {
        id: 'CARD_ENHANCEMENT',
        label: { en: 'Card Enhancement', th: 'เสริมพลังการ์ด' },
      },
      { id: 'OTHER', label: { en: 'Other', th: 'อื่นๆ' } },
    ],
  },
  CONSUMABLES: {
    id: 'CONSUMABLES',
    label: { en: 'Consumables', th: 'ของใช้' },
    shortLabel: { en: 'Use', th: 'ของใช้' },
    implemented: false,
    subcategories: [{ id: 'ALL', label: { en: 'All Consumables', th: 'ของใช้ทั้งหมด' } }],
  },
  SUMMON: {
    id: 'SUMMON',
    label: { en: 'Summon Items', th: 'ไอเทมอัญเชิญ' },
    shortLabel: { en: 'Summon', th: 'อัญเชิญ' },
    implemented: true,
    subcategories: [
      { id: 'ALL', label: { en: 'All Summon Items', th: 'ทั้งหมด' } },
      { id: 'SUMMON_TICKETS', label: { en: 'Summon Tickets', th: 'ตั๋วอัญเชิญ' } },
    ],
  },
  FRAGMENTS: {
    id: 'FRAGMENTS',
    label: { en: 'Fragments', th: 'การ์ด / ชิ้นส่วน' },
    shortLabel: { en: 'Cards', th: 'การ์ด' },
    implemented: true,
    subcategories: [
      { id: 'ALL', label: { en: 'All Fragments', th: 'ทั้งหมด' } },
      { id: 'RIDER_FRAGMENTS', label: { en: 'Rider Cards', th: 'การ์ดไรเดอร์' } },
    ],
  },
  SPECIAL: {
    id: 'SPECIAL',
    label: { en: 'Special Items', th: 'ไอเทมพิเศษ' },
    shortLabel: { en: 'Special', th: 'พิเศษ' },
    implemented: false,
    subcategories: [{ id: 'ALL', label: { en: 'All Special', th: 'ทั้งหมด' } }],
  },
});

/**
 * Authoritative mapping from `ItemDefinition.category` to Universal Inventory
 * main category and subcategory. `CURRENCY` intentionally returns `null`
 * because currencies live in the header wallet bar.
 */
export function mapItemCategoryToUniversal(
  category: ItemCategory
): {
  category: Exclude<UniversalCategoryId, 'ALL' | 'EQUIPMENT' | 'SIGNATURE_CARDS'>;
  subcategory: string;
} | null {
  switch (category) {
    case 'CURRENCY':
      return null;
    case 'EXP_MATERIAL':
      return { category: 'MATERIALS', subcategory: 'RIDER_EXP' };
    case 'LIMIT_BREAK_MATERIAL':
    case 'EVOLUTION_MATERIAL':
      return { category: 'MATERIALS', subcategory: 'ASCENSION' };
    case 'SKILL_MATERIAL':
      return { category: 'MATERIALS', subcategory: 'SKILL_UPGRADE' };
    case 'EQUIPMENT_MATERIAL':
      return { category: 'MATERIALS', subcategory: 'EQUIPMENT_ENHANCEMENT' };
    case 'CARD_MATERIAL':
      return { category: 'MATERIALS', subcategory: 'CARD_ENHANCEMENT' };
    case 'SUMMON_TICKET':
      return { category: 'SUMMON', subcategory: 'SUMMON_TICKETS' };
    case 'RIDER_CARD':
    case 'UNIVERSAL_RIDER_CARD':
      return { category: 'FRAGMENTS', subcategory: 'RIDER_FRAGMENTS' };
  }
}

export type UniversalRarityRank = 0 | 1 | 2 | 3 | 4 | 5;

const RARITY_RANK_MAP: Readonly<Record<string, UniversalRarityRank>> = Object.freeze({
  COMMON: 0,
  R: 1,
  SR: 2,
  SSR: 3,
  UR: 4,
  SECRET: 5,
});

export function getUniversalRarityRank(rarity: EquipmentRarity | RarityId | null): UniversalRarityRank {
  if (!rarity) return 0;
  return RARITY_RANK_MAP[rarity] ?? 0;
}

/**
 * Resolves a truthful display rarity frame for stackable items based ONLY on
 * existing item metadata (never fabricating fake rarities).
 */
export function resolveStackableDisplayRarity(def: ItemDefinition): RarityId | null {
  if (def.originalRarity) return def.originalRarity;
  if (def.targetRarity) return def.targetRarity;
  if (def.id === UNIVERSAL_RIDER_CARD_ID) return 'UR';
  if (def.id === 'summon_ticket_featured') return 'UR';
  if (def.id === 'summon_ticket_standard') return 'SSR';
  if (
    def.id === 'rider_memory_premium' ||
    def.id === 'skill_manual_master' ||
    def.id === 'skill_mastery_core' ||
    def.id === 'enhancement_stone_master' ||
    def.id === 'card_data_premium' ||
    def.id === 'rider_core'
  ) {
    return 'SSR';
  }
  if (
    def.id === 'rider_memory_advanced' ||
    def.id === 'skill_manual_advanced' ||
    def.id === 'enhancement_stone_advanced' ||
    def.id === 'card_data_advanced' ||
    def.category === 'LIMIT_BREAK_MATERIAL'
  ) {
    return 'SR';
  }
  if (
    def.id === 'rider_memory_basic' ||
    def.id === 'skill_manual_basic' ||
    def.id === 'enhancement_stone_basic' ||
    def.id === 'card_data_basic' ||
    def.id === 'equipment_exp_credit'
  ) {
    return 'R';
  }
  return null;
}

export interface UniversalEquipmentEntry {
  readonly kind: 'equipment';
  readonly entryKey: string;
  readonly category: 'EQUIPMENT';
  readonly subcategory: StandardEquipmentSlot | typeof EXCLUSIVE_EQUIPMENT_SLOT;
  readonly nameEn: string;
  readonly nameTh: string;
  readonly rarity: EquipmentRarity;
  readonly rarityRank: UniversalRarityRank;
  readonly acquiredAt: number;
  readonly sortOrder: number;
  readonly instance: EquipmentInstance;
  readonly equippedRiderId: string | null;
}

export interface UniversalSignatureCardEntry {
  readonly kind: 'signatureCard';
  readonly entryKey: string;
  readonly category: 'SIGNATURE_CARDS';
  readonly subcategory: RiderClassId;
  readonly nameEn: string;
  readonly nameTh: string;
  readonly rarity: SignatureCardRarity;
  readonly rarityRank: UniversalRarityRank;
  readonly acquiredAt: number;
  readonly sortOrder: number;
  readonly instance: SignatureCardInstance;
  readonly definition: SignatureCardDefinition;
  readonly equippedRiderId: string | null;
}

export interface UniversalStackableEntry {
  readonly kind: 'stackable';
  readonly entryKey: string;
  readonly category: Exclude<UniversalCategoryId, 'ALL' | 'EQUIPMENT' | 'SIGNATURE_CARDS'>;
  readonly subcategory: string;
  readonly itemId: string;
  readonly nameEn: string;
  readonly nameTh: string;
  readonly shortName: string;
  readonly descriptionEn: string;
  readonly rarity: RarityId | null;
  readonly rarityRank: UniversalRarityRank;
  readonly quantity: number;
  readonly sortOrder: number;
  readonly itemDef: ItemDefinition;
  readonly linkedRiderId: string | null;
}

export type UniversalInventoryEntry =
  | UniversalEquipmentEntry
  | UniversalSignatureCardEntry
  | UniversalStackableEntry;

export function getUniversalEntryKey(entry: UniversalInventoryEntry): string {
  return entry.entryKey;
}

/**
 * Thai localized display names for the real stackable items in `itemDatabase.ts`.
 * Falls back cleanly to canonical English name when no override exists.
 */
const STACKABLE_THAI_NAMES: Readonly<Record<string, string>> = Object.freeze({
  rider_memory_basic: 'ความทรงจำไรเดอร์ (พื้นฐาน)',
  rider_memory_advanced: 'ความทรงจำไรเดอร์ (ขั้นสูง)',
  rider_memory_premium: 'ความทรงจำไรเดอร์ (พรีเมียม)',
  rider_core: 'ไรเดอร์คอร์',
  crystal_force: 'คริสตัลพลัง (Force)',
  crystal_tech: 'คริสตัลเทคโนโลยี (Tech)',
  crystal_nature: 'คริสตัลธรรมชาติ (Nature)',
  crystal_cosmic: 'คริสตัลคอสมิก (Cosmic)',
  crystal_mystic: 'คริสตัลลึกลับ (Mystic)',
  evolution_core_sr: 'คอร์วิวัฒนาการ SR',
  evolution_core_ssr: 'คอร์วิวัฒนาการ SSR',
  evolution_core_ur: 'คอร์วิวัฒนาการ UR',
  skill_manual_basic: 'ตำราสกิล (พื้นฐาน)',
  skill_manual_advanced: 'ตำราสกิล (ขั้นสูง)',
  skill_manual_master: 'ตำราสกิล (ปรมาจารย์)',
  skill_mastery_core: 'คอร์ความชำนาญสกิล',
  enhancement_stone_basic: 'หินเสริมพลัง (พื้นฐาน)',
  enhancement_stone_advanced: 'หินเสริมพลัง (ขั้นสูง)',
  enhancement_stone_master: 'หินเสริมพลัง (ปรมาจารย์)',
  equipment_exp_credit: 'เครดิต EXP อุปกรณ์',
  card_data_basic: 'ข้อมูลการ์ด (พื้นฐาน)',
  card_data_advanced: 'ข้อมูลการ์ด (ขั้นสูง)',
  card_data_premium: 'ข้อมูลการ์ด (พรีเมียม)',
  summon_ticket_standard: 'ตั๋วอัญเชิญมาตรฐาน',
  summon_ticket_featured: 'ตั๋วอัญเชิญพิเศษ',
  universal_rider_card: 'การ์ดไรเดอร์อเนกประสงค์',
});

export function getLocalizedStackableName(def: ItemDefinition, lang: Language): string {
  if (lang === 'en') return def.name;
  const direct = STACKABLE_THAI_NAMES[def.id];
  if (direct) return direct;
  if (def.category === 'RIDER_CARD' && def.collectibleId) {
    const rider = RIDER_BY_ID[def.collectibleId];
    if (rider) return `การ์ดไรเดอร์ ${rider.name}`;
  }
  return def.name;
}

/**
 * Normalizes ALL truly owned items (Equipment Instances + stackable items with quantity > 0)
 * from the existing authoritative `inventory` and `roster` state.
 */
export function buildUniversalInventoryEntries(
  inventory: PlayerInventoryState,
  roster: PlayerRosterSaveData
): UniversalInventoryEntry[] {
  const assignmentMap = resolveEquipmentAssignmentMap(roster);
  const entries: UniversalInventoryEntry[] = [];

  // 1. Owned Equipment Instances (unique, non-stackable)
  for (const instance of Object.values(inventory.equipmentInstances ?? {})) {
    const def = EQUIPMENT_DEFINITION_REGISTRY[instance.definitionId];
    const nameEn =
      def?.localizedName.en ??
      `${getLocalizedSetName(instance.setId, 'en')} ${getLocalizedSlotLabel(instance.slot, 'en')}`;
    const nameTh =
      def?.localizedName.th ??
      `${getLocalizedSetName(instance.setId, 'th')} ${getLocalizedSlotLabel(instance.slot, 'th')}`;
    entries.push({
      kind: 'equipment',
      entryKey: `eq:${instance.instanceId}`,
      category: 'EQUIPMENT',
      subcategory: instance.slot,
      nameEn,
      nameTh,
      rarity: instance.rarity,
      rarityRank: getUniversalRarityRank(instance.rarity),
      acquiredAt: instance.acquiredAt ?? 0,
      sortOrder: 0,
      instance,
      equippedRiderId: assignmentMap[instance.instanceId]?.[0]?.collectibleId ?? null,
    });
  }

  // 1b. Owned Signature Card Instances (unique, non-stackable, separate from Equipment & Rider Cards)
  for (const instance of Object.values(inventory.signatureCardInstances ?? {})) {
    const def = getSignatureCardById(instance.cardId);
    if (!def) continue;
    entries.push({
      kind: 'signatureCard',
      entryKey: `card:${instance.instanceId}`,
      category: 'SIGNATURE_CARDS',
      subcategory: def.requiredClass,
      nameEn: def.localizedName.en,
      nameTh: def.localizedName.th,
      rarity: def.rarity,
      rarityRank: getUniversalRarityRank(def.rarity),
      acquiredAt: instance.acquiredAt ?? 0,
      sortOrder: 0,
      instance,
      definition: def,
      equippedRiderId: instance.assignedRiderId ?? null,
    });
  }

  // 2. Owned Stackable Items (quantity > 0 ONLY — excludes currency `gold`)
  for (const def of ITEM_DATABASE) {
    const mapped = mapItemCategoryToUniversal(def.category);
    if (!mapped) continue;
    const qty = getInventoryItemCount(inventory, def.id);
    if (qty <= 0) continue;
    const displayRarity = resolveStackableDisplayRarity(def);
    entries.push({
      kind: 'stackable',
      entryKey: `item:${def.id}`,
      category: mapped.category,
      subcategory: mapped.subcategory,
      itemId: def.id,
      nameEn: def.name,
      nameTh: getLocalizedStackableName(def, 'th'),
      shortName: def.shortName,
      descriptionEn: def.description,
      rarity: displayRarity,
      rarityRank: getUniversalRarityRank(displayRarity),
      quantity: qty,
      sortOrder: def.sortOrder,
      itemDef: def,
      linkedRiderId: def.collectibleId ?? null,
    });
  }

  return entries;
}

export function countEntriesByCategory(
  entries: readonly UniversalInventoryEntry[]
): Record<UniversalCategoryId, number> {
  const counts: Record<UniversalCategoryId, number> = {
    ALL: entries.length,
    EQUIPMENT: 0,
    SIGNATURE_CARDS: 0,
    MATERIALS: 0,
    CONSUMABLES: 0,
    SUMMON: 0,
    FRAGMENTS: 0,
    SPECIAL: 0,
  };
  for (const e of entries) {
    counts[e.category] += 1;
  }
  return counts;
}

export type UniversalSortField =
  | 'DEFAULT'
  | 'RARITY'
  | 'QUANTITY'
  | 'NAME'
  | 'ENHANCEMENT_LEVEL';

export type UniversalSortDirection = 'ASC' | 'DESC';

export function getAvailableUniversalSortFields(
  category: UniversalCategoryId
): readonly UniversalSortField[] {
  if (category === 'EQUIPMENT') {
    return ['DEFAULT', 'RARITY', 'ENHANCEMENT_LEVEL', 'NAME'];
  }
  if (category === 'ALL') {
    return ['DEFAULT', 'RARITY', 'QUANTITY', 'NAME'];
  }
  return ['DEFAULT', 'RARITY', 'QUANTITY', 'NAME'];
}

export interface UniversalFilterState {
  readonly searchQuery: string;
  readonly rarities: readonly string[];
  readonly lockedOnly?: boolean;
  readonly equippedState?: 'ALL' | 'EQUIPPED' | 'UNEQUIPPED';
  readonly setIds?: readonly EquipmentSetId[];
}

export const EMPTY_UNIVERSAL_FILTERS: UniversalFilterState = Object.freeze({
  searchQuery: '',
  rarities: [],
  lockedOnly: false,
  equippedState: 'ALL',
  setIds: [],
});

export function hasActiveUniversalFilters(
  category: UniversalCategoryId,
  filters: UniversalFilterState
): boolean {
  if (filters.searchQuery.trim().length > 0) return true;
  if (filters.rarities.length > 0) return true;
  if (category === 'EQUIPMENT') {
    if (filters.lockedOnly) return true;
    if (filters.equippedState && filters.equippedState !== 'ALL') return true;
    if (filters.setIds && filters.setIds.length > 0) return true;
  }
  return false;
}

/**
 * Pure filtering & sorting strictly honoring active category so stale
 * Equipment-specific filters never hide Materials or Fragments.
 */
export function filterAndSortUniversalEntries(
  entries: readonly UniversalInventoryEntry[],
  options: {
    readonly category: UniversalCategoryId;
    readonly subcategory: string;
    readonly filters: UniversalFilterState;
    readonly sortBy: UniversalSortField;
    readonly sortDirection: UniversalSortDirection;
    readonly lang: Language;
  }
): UniversalInventoryEntry[] {
  const { category, subcategory, filters, sortBy, sortDirection, lang } = options;
  const q = filters.searchQuery.trim().toLowerCase();
  const raritySet = new Set(filters.rarities);
  const setIdSet = new Set(filters.setIds ?? []);
  const applyEqFilters = category === 'EQUIPMENT';

  const filtered = entries.filter((entry) => {
    if (category !== 'ALL' && entry.category !== category) return false;
    if (subcategory !== 'ALL' && entry.subcategory !== subcategory) return false;

    if (raritySet.size > 0) {
      if (!entry.rarity || !raritySet.has(entry.rarity)) return false;
    }

    if (applyEqFilters && entry.kind === 'equipment') {
      if (filters.lockedOnly && !entry.instance.locked) return false;
      if (filters.equippedState === 'EQUIPPED' && !entry.equippedRiderId) return false;
      if (filters.equippedState === 'UNEQUIPPED' && entry.equippedRiderId) return false;
      if (setIdSet.size > 0 && !setIdSet.has(entry.instance.setId)) return false;
    }

    if (q.length > 0) {
      const hay = [entry.nameEn, entry.nameTh, entry.entryKey]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }

    return true;
  });

  const dir = sortDirection === 'ASC' ? 1 : -1;
  return [...filtered].sort((a, b) => {
    switch (sortBy) {
      case 'RARITY': {
        if (a.rarityRank !== b.rarityRank) return (a.rarityRank - b.rarityRank) * dir;
        break;
      }
      case 'QUANTITY': {
        const qa = a.kind === 'stackable' ? a.quantity : 1;
        const qb = b.kind === 'stackable' ? b.quantity : 1;
        if (qa !== qb) return (qa - qb) * dir;
        break;
      }
      case 'ENHANCEMENT_LEVEL': {
        const la = a.kind === 'equipment' ? a.instance.enhancementLevel : -1;
        const lb = b.kind === 'equipment' ? b.instance.enhancementLevel : -1;
        if (la !== lb) return (la - lb) * dir;
        break;
      }
      case 'NAME': {
        const na = lang === 'th' ? a.nameTh : a.nameEn;
        const nb = lang === 'th' ? b.nameTh : b.nameEn;
        const cmp = na.localeCompare(nb);
        if (cmp !== 0) return cmp * dir;
        break;
      }
      case 'DEFAULT':
      default: {
        const catRank = (e: UniversalInventoryEntry) =>
          e.category === 'EQUIPMENT'
            ? 0
            : e.category === 'SIGNATURE_CARDS'
              ? 1
              : e.category === 'MATERIALS'
                ? 2
                : 3;
        const ca = catRank(a);
        const cb = catRank(b);
        if (ca !== cb) return ca - cb;
        if (a.kind === 'equipment' && b.kind === 'equipment') {
          if (a.rarityRank !== b.rarityRank) return (b.rarityRank - a.rarityRank);
          if (a.acquiredAt !== b.acquiredAt) return (b.acquiredAt - a.acquiredAt) * -dir;
        }
        if (a.kind === 'signatureCard' && b.kind === 'signatureCard') {
          if (a.rarityRank !== b.rarityRank) return b.rarityRank - a.rarityRank;
          if (a.instance.level !== b.instance.level) return b.instance.level - a.instance.level;
          if (a.instance.rank !== b.instance.rank) return b.instance.rank - a.instance.rank;
        }
        if (a.kind === 'stackable' && b.kind === 'stackable') {
          if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
        }
        break;
      }
    }
    const na = lang === 'th' ? a.nameTh : a.nameEn;
    const nb = lang === 'th' ? b.nameTh : b.nameEn;
    return na.localeCompare(nb) || a.entryKey.localeCompare(b.entryKey);
  });
}

// =============================================================================
// REAL ACQUISITION SOURCE RESOLVER (NO FABRICATED SOURCES)
// =============================================================================

export interface ItemAcquisitionSource {
  readonly kind: 'stage' | 'dungeon' | 'planned';
  readonly targetId?: string;
  readonly labelEn: string;
  readonly labelTh: string;
  readonly detailEn: string;
  readonly detailTh: string;
  readonly unlocked: boolean;
  readonly lockReasonEn?: string;
  readonly lockReasonTh?: string;
}

const STAGE_META_BY_ID = Object.freeze(
  Object.fromEntries(CAMPAIGN_STAGES.map((s) => [s.stageId, s]))
);

/**
 * Resolves ONLY authentic, game-backed acquisition sources for an Equipment
 * or Stackable item entry, with real unlock state against `inventory`.
 */
export function resolveItemAcquisitionSources(
  entry: UniversalInventoryEntry,
  inventory: PlayerInventoryState
): ItemAcquisitionSource[] {
  const clearedStages = inventory.clearedStageIds ?? [];
  const sources: ItemAcquisitionSource[] = [];

  if (entry.kind === 'equipment') {
    const setId = entry.instance.setId;
    // 1. Campaign Chapter 01 stages whose drop pool contains this set
    for (const table of Object.values(STAGE_REWARD_TABLES)) {
      const pool = table.equipmentDrop?.setPool ?? [];
      if (!pool.includes(setId)) continue;
      const meta = STAGE_META_BY_ID[table.stageId];
      const unlocked = isStageEnterable(table.stageId, clearedStages);
      const code = meta?.stageCode ?? table.stageId;
      const name = meta?.stageName ?? code;
      sources.push({
        kind: 'stage',
        targetId: table.stageId,
        labelEn: `${code} · ${name}`,
        labelTh: `${code} · ${name}`,
        detailEn: 'Adventure Stage Drop',
        detailTh: 'ดรอปจากด่านผจญภัย',
        unlocked,
        lockReasonEn: unlocked ? undefined : 'Clear previous stage to unlock',
        lockReasonTh: unlocked ? undefined : 'ผ่านด่านก่อนหน้าเพื่อปลดล็อก',
      });
    }

    // 2. Equipment Resource Dungeons dropping this set
    for (const dungeonId of RESOURCE_DUNGEON_ORDER) {
      const d = RESOURCE_DUNGEON_REGISTRY[dungeonId];
      if (d.dungeonType !== 'EQUIPMENT_DUNGEON' || !d.setIds.includes(setId)) continue;
      const unlocked = isDungeonDifficultyUnlocked(inventory, dungeonId, 'EASY');
      sources.push({
        kind: 'dungeon',
        targetId: dungeonId,
        labelEn: d.localizedName.en,
        labelTh: d.localizedName.th,
        detailEn: 'Resource Dungeon (Target Farming)',
        detailTh: 'ดันเจี้ยนทรัพยากร',
        unlocked,
        lockReasonEn: unlocked ? undefined : 'Clear Stage 1-1 to unlock EASY',
        lockReasonTh: unlocked ? undefined : 'ผ่านด่าน 1-1 เพื่อปลดล็อกระดับ EASY',
      });
    }

    return sources;
  }

  if (entry.kind === 'signatureCard') {
    for (const srcId of entry.definition.acquisitionSources) {
      if (srcId === 'featured_card_decade') {
        sources.push({
          kind: 'planned',
          labelEn: 'Featured Card Summon — Decade',
          labelTh: 'ตู้อัญเชิญการ์ดพิเศษ — Decade',
          detailEn: 'Signature Card Banner (Summon)',
          detailTh: 'ตู้อัญเชิญการ์ดประจำตัว (อัญเชิญ)',
          unlocked: false,
        });
      } else if (srcId === 'standard_card') {
        sources.push({
          kind: 'planned',
          labelEn: 'Standard Card Summon',
          labelTh: 'ตู้อัญเชิญการ์ดมาตรฐาน',
          detailEn: 'Permanent Card Pool (Summon)',
          detailTh: 'ตู้การ์ดถาวร (อัญเชิญ)',
          unlocked: false,
        });
      }
    }
    return sources;
  }

  // Stackable items
  const itemId = entry.itemId;

  // 1. Campaign Chapter 01 item drops (repeat + first-clear milestones)
  for (const table of Object.values(STAGE_REWARD_TABLES)) {
    const match = table.items.find((it) => it.itemId === itemId);
    const firstMatch = table.firstClearItems?.find((it) => it.itemId === itemId);
    if (!match && !firstMatch) continue;
    const meta = STAGE_META_BY_ID[table.stageId];
    const unlocked = isStageEnterable(table.stageId, clearedStages);
    const code = meta?.stageCode ?? table.stageId;
    const name = meta?.stageName ?? code;
    if (match) {
      sources.push({
        kind: 'stage',
        targetId: table.stageId,
        labelEn: `${code} · ${name}`,
        labelTh: `${code} · ${name}`,
        detailEn: `Guaranteed ×${match.quantity}`,
        detailTh: `การันตี ×${match.quantity}`,
        unlocked,
        lockReasonEn: unlocked ? undefined : 'Clear previous stage to unlock',
        lockReasonTh: unlocked ? undefined : 'ผ่านด่านก่อนหน้าเพื่อปลดล็อก',
      });
    }
    if (firstMatch) {
      const alreadyCleared = clearedStages.includes(table.stageId);
      sources.push({
        kind: 'stage',
        targetId: table.stageId,
        labelEn: `${code} · ${name}`,
        labelTh: `${code} · ${name}`,
        detailEn: alreadyCleared
          ? `First Clear ×${firstMatch.quantity} (Claimed)`
          : `First Clear ×${firstMatch.quantity}`,
        detailTh: alreadyCleared
          ? `รางวัลผ่านครั้งแรก ×${firstMatch.quantity} (รับแล้ว)`
          : `รางวัลผ่านครั้งแรก ×${firstMatch.quantity}`,
        unlocked: unlocked && !alreadyCleared,
        lockReasonEn: alreadyCleared
          ? 'Already claimed on first clear'
          : 'Clear previous stage to unlock',
        lockReasonTh: alreadyCleared
          ? 'รับรางวัลผ่านครั้งแรกแล้ว'
          : 'ผ่านด่านก่อนหน้าเพื่อปลดล็อก',
      });
    }
  }

  // 2. Enhancement Forge dungeon drops
  const forgeTiers = Object.values(ENHANCEMENT_FORGE_REWARDS);
  const dropsInForge =
    (itemId === 'enhancement_stone_basic' && forgeTiers.some((r) => r.basicStones > 0)) ||
    (itemId === 'enhancement_stone_advanced' && forgeTiers.some((r) => r.advancedStones > 0)) ||
    (itemId === 'enhancement_stone_master' && forgeTiers.some((r) => r.masterStoneChance > 0));

  if (dropsInForge) {
    const forge = RESOURCE_DUNGEON_REGISTRY[ENHANCEMENT_FORGE_DUNGEON_ID];
    const unlocked = isDungeonDifficultyUnlocked(inventory, ENHANCEMENT_FORGE_DUNGEON_ID, 'EASY');
    sources.push({
      kind: 'dungeon',
      targetId: ENHANCEMENT_FORGE_DUNGEON_ID,
      labelEn: forge.localizedName.en,
      labelTh: forge.localizedName.th,
      detailEn: 'Material Dungeon',
      detailTh: 'ดันเจี้ยนวัสดุเสริมพลัง',
      unlocked,
      lockReasonEn: unlocked ? undefined : 'Clear Stage 1-1 to unlock EASY',
      lockReasonTh: unlocked ? undefined : 'ผ่านด่าน 1-1 เพื่อปลดล็อกระดับ EASY',
    });
  }

  // 3. Planned/non-navigable metadata sources (honestly labeled, never fake buttons)
  const planned = entry.itemDef.plannedGameplaySources ?? [];
  for (const label of planned) {
    if (dropsInForge && label.includes('enhancement_forge')) continue;
    sources.push({
      kind: 'planned',
      labelEn: label,
      labelTh: label,
      detailEn: 'Planned / Not yet open',
      detailTh: 'ยังไม่เปิดให้บริการในแพตช์นี้',
      unlocked: false,
    });
  }

  if (sources.length === 0) {
    // Truthful fallback for items without open farming stages yet (e.g. Memory / Crystals)
    const fallbackNote =
      itemId === 'equipment_exp_credit'
        ? {
            en: 'Refunded from excess Enhancement Stones',
            th: 'คืนค่าจากหินเสริมพลังส่วนเกิน',
          }
        : {
            en: 'No open farming stage yet',
            th: 'ยังไม่มีด่านฟาร์มที่เปิดให้บริการ',
          };
    sources.push({
      kind: 'planned',
      labelEn: fallbackNote.en,
      labelTh: fallbackNote.th,
      detailEn: itemId === 'equipment_exp_credit' ? 'Automatic Refund' : 'Future Content',
      detailTh: itemId === 'equipment_exp_credit' ? 'คืนค่าอัตโนมัติ' : 'ระบบในอนาคต',
      unlocked: false,
    });
  }

  return sources;
}

export interface ItemUsageMeta {
  readonly systemEn: string;
  readonly systemTh: string;
  readonly summaryEn: string;
  readonly summaryTh: string;
}

export function getStackableUsageMeta(def: ItemDefinition): ItemUsageMeta {
  switch (def.category) {
    case 'EXP_MATERIAL':
      return {
        systemEn: 'Rider Leveling',
        systemTh: 'อัปเลเวลไรเดอร์',
        summaryEn: `Grants +${(def.expValue ?? 0).toLocaleString()} Rider EXP per unit.`,
        summaryTh: `มอบ EXP ไรเดอร์ +${(def.expValue ?? 0).toLocaleString()} ต่อชิ้น`,
      };
    case 'LIMIT_BREAK_MATERIAL':
      return {
        systemEn: 'Rider Limit Break',
        systemTh: 'ทะลวงขีดจำกัดไรเดอร์',
        summaryEn: def.attribute
          ? `Breaks the level cap for ${def.attribute} Riders.`
          : 'Universal core required to break Rider level caps.',
        summaryTh: def.attribute
          ? `ใช้ทะลวงขีดจำกัดเลเวลไรเดอร์ธาตุ ${def.attribute}`
          : 'คอร์กลางสำหรับทะลวงขีดจำกัดเลเวลไรเดอร์',
      };
    case 'EVOLUTION_MATERIAL':
      return {
        systemEn: 'Rarity Evolution',
        systemTh: 'วิวัฒนาการระดับความหายาก',
        summaryEn: def.targetRarity
          ? `Upgrades eligible Riders to ${def.targetRarity} rarity.`
          : 'Used to evolve Rider rarity.',
        summaryTh: def.targetRarity
          ? `ใช้อัปเกรดระดับความหายากไรเดอร์เป็น ${def.targetRarity}`
          : 'ใช้วิวัฒนาการระดับความหายากไรเดอร์',
      };
    case 'SKILL_MATERIAL':
      return {
        systemEn: 'Skill Upgrade',
        systemTh: 'อัปเกรดสกิล',
        summaryEn: def.description,
        summaryTh:
          def.id === 'skill_mastery_core'
            ? 'ใช้อัปเกรดสกิลไรเดอร์จาก Lv.9 ไป Lv.10'
            : def.id === 'skill_manual_master'
              ? 'ใช้อัปเกรดสกิลไรเดอร์ช่วง Lv.7–10'
              : def.id === 'skill_manual_advanced'
                ? 'ใช้อัปเกรดสกิลไรเดอร์ช่วง Lv.4–7'
                : 'ใช้อัปเกรดสกิลไรเดอร์ช่วง Lv.1–4',
      };
    case 'EQUIPMENT_MATERIAL':
      return {
        systemEn: 'Equipment Enhancement',
        systemTh: 'เสริมพลังอุปกรณ์',
        summaryEn: `Grants +${(def.expValue ?? 0).toLocaleString()} Equipment EXP (non-Rider).`,
        summaryTh: `มอบ EXP อุปกรณ์ +${(def.expValue ?? 0).toLocaleString()} ต่อชิ้น`,
      };
    case 'CARD_MATERIAL':
      return {
        systemEn: 'Signature Card Enhancement',
        systemTh: 'อัปเลเวลการ์ดประจำตัว',
        summaryEn: `Grants +${(def.expValue ?? 0).toLocaleString()} EXP to an owned Signature Card.`,
        summaryTh: `มอบ EXP +${(def.expValue ?? 0).toLocaleString()} ให้การ์ดประจำตัว`,
      };
    case 'SUMMON_TICKET':
      return {
        systemEn: 'Summon Recruitment',
        systemTh: 'ระบบอัญเชิญ',
        summaryEn:
          def.id === 'summon_ticket_featured'
            ? 'Used on Featured Rider & Card Summon banners (1 or 10 per draw).'
            : 'Used on permanent Standard Rider & Card Summon banners (1 or 10 per draw).',
        summaryTh:
          def.id === 'summon_ticket_featured'
            ? 'ใช้สำหรับตู้อัญเชิญพิเศษแบบเพิ่มเรต (1 หรือ 10 ใบต่อครั้ง)'
            : 'ใช้สำหรับตู้อัญเชิญมาตรฐานถาวร (1 หรือ 10 ใบต่อครั้ง)',
      };
    case 'UNIVERSAL_RIDER_CARD':
      return {
        systemEn: 'Star Enhancement',
        systemTh: 'เสริมดาวไรเดอร์',
        summaryEn: '5 Universal Cards substitute for 1 Rider Card (SR–UR Riders).',
        summaryTh: 'ใช้ 5 ใบแทนการ์ดไรเดอร์เฉพาะตัว 1 ใบ (รองรับระดับ SR–UR)',
      };
    case 'RIDER_CARD': {
      const rider = def.collectibleId ? RIDER_BY_ID[def.collectibleId] : null;
      return {
        systemEn: 'Star Enhancement',
        systemTh: 'เสริมดาวไรเดอร์',
        summaryEn: rider
          ? `Character card linked to ${rider.fullName} (${rider.rarity}).`
          : def.description,
        summaryTh: rider
          ? `การ์ดเฉพาะตัวสำหรับเสริมดาวให้ ${rider.fullName} (${rider.rarity})`
          : def.description,
      };
    }
    case 'CURRENCY':
    default:
      return {
        systemEn: 'General',
        systemTh: 'ทั่วไป',
        summaryEn: def.description,
        summaryTh: def.description,
      };
  }
}

export const UNIVERSAL_INVENTORY_TEXT: Readonly<
  Record<
    Language,
    {
      title: string;
      riderPickerTitle: string;
      searchPlaceholder: string;
      ownedQty: string;
      itemType: string;
      rarity: string;
      description: string;
      usedInSystem: string;
      acquisitionSources: string;
      go: string;
      lockedTag: string;
      plannedTag: string;
      emptyCategory: string;
      emptyNotImplemented: string;
      emptyFiltered: string;
      resetFilters: string;
      selectItemPrompt: string;
      closeDetails: string;
      itemsShown: string;
      equipmentSlots: string;
      sortLabels: Readonly<Record<UniversalSortField, string>>;
      linkedRider: string;
      universalRatioNote: string;
      noSourcesYet: string;
      filtersLabel: string;
      allRarities: string;
      lockedOnly: string;
      detailsTitle: string;
      globalModeHint: string;
    }
  >
> = Object.freeze({
  en: {
    title: 'INVENTORY',
    riderPickerTitle: 'EQUIPMENT',
    searchPlaceholder: 'Search items...',
    ownedQty: 'Owned',
    itemType: 'Type',
    rarity: 'Rarity',
    description: 'Description',
    usedInSystem: 'Upgrade System',
    acquisitionSources: 'Acquisition Sources',
    go: 'GO',
    lockedTag: 'LOCKED',
    plannedTag: 'PLANNED',
    emptyCategory: 'No items owned in this category yet.',
    emptyNotImplemented: 'This category is reserved for upcoming items.',
    emptyFiltered: 'No items match the current filters.',
    resetFilters: 'Reset Filters',
    selectItemPrompt: 'Select an item to inspect details, quantity, and sources.',
    closeDetails: 'Close',
    itemsShown: 'Items',
    equipmentSlots: 'Gear',
    sortLabels: {
      DEFAULT: 'Recommended',
      RARITY: 'Rarity',
      QUANTITY: 'Quantity',
      NAME: 'Name',
      ENHANCEMENT_LEVEL: 'Enhancement',
    },
    linkedRider: 'Linked Rider',
    universalRatioNote: 'Exchange ratio: 5 Universal = 1 Rider Card',
    noSourcesYet: 'No active drop sources configured.',
    filtersLabel: 'Filters',
    allRarities: 'All',
    lockedOnly: 'Locked Only',
    detailsTitle: 'ITEM DETAILS',
    globalModeHint: 'Global Bag',
  },
  th: {
    title: 'กระเป๋าไอเทม',
    riderPickerTitle: 'อุปกรณ์สวมใส่',
    searchPlaceholder: 'ค้นหาไอเทม...',
    ownedQty: 'จำนวนที่มี',
    itemType: 'ประเภท',
    rarity: 'ระดับความหายาก',
    description: 'รายละเอียด',
    usedInSystem: 'ระบบที่ใช้งาน',
    acquisitionSources: 'แหล่งที่มาของไอเทม',
    go: 'ไปที่ด่าน',
    lockedTag: 'ล็อกอยู่',
    plannedTag: 'เร็วๆ นี้',
    emptyCategory: 'ยังไม่มีไอเทมในหมวดนี้',
    emptyNotImplemented: 'หมวดนี้รองรับไอเทมในอัปเดตถัดไป',
    emptyFiltered: 'ไม่พบไอเทมที่ตรงกับตัวกรอง',
    resetFilters: 'ล้างตัวกรอง',
    selectItemPrompt: 'เลือกไอเทมเพื่อดูรายละเอียด จำนวน และแหล่งที่มา',
    closeDetails: 'ปิด',
    itemsShown: 'รายการ',
    equipmentSlots: 'อุปกรณ์',
    sortLabels: {
      DEFAULT: 'แนะนำ',
      RARITY: 'ความหายาก',
      QUANTITY: 'จำนวน',
      NAME: 'ชื่อ',
      ENHANCEMENT_LEVEL: 'ระดับเสริมพลัง',
    },
    linkedRider: 'ไรเดอร์ที่เชื่อมโยง',
    universalRatioNote: 'อัตราแลกใช้: การ์ดอเนกประสงค์ 5 ใบ = การ์ดไรเดอร์ 1 ใบ',
    noSourcesYet: 'ยังไม่มีด่านที่ดรอปไอเทมนี้',
    filtersLabel: 'ตัวกรอง',
    allRarities: 'ทั้งหมด',
    lockedOnly: 'เฉพาะที่ล็อก',
    detailsTitle: 'รายละเอียดไอเทม',
    globalModeHint: 'กระเป๋ารวม',
  },
});

export function getSubcategoryLabel(
  category: UniversalCategoryId,
  subcategoryId: string,
  lang: Language
): string {
  const cat = UNIVERSAL_CATEGORY_REGISTRY[category];
  const found = cat.subcategories.find((s) => s.id === subcategoryId);
  return found ? found.label[lang] : subcategoryId;
}

export function getEntrySubcategoryLabel(
  entry: UniversalInventoryEntry,
  lang: Language
): string {
  if (entry.kind === 'equipment') {
    return getLocalizedSlotLabel(entry.instance.slot, lang);
  }
  if (entry.kind === 'signatureCard') {
    return CARD_CLASS_DISPLAY_LABELS[entry.definition.requiredClass][lang];
  }
  return getSubcategoryLabel(entry.category, entry.subcategory, lang);
}

/** Ensures caller only sees standard slots in equipment subcategory chips. */
export const EQUIPMENT_SUBCATEGORY_SLOTS: readonly StandardEquipmentSlot[] =
  STANDARD_EQUIPMENT_SLOTS;
