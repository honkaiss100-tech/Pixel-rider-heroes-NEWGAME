/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Centralized visual asset & presentation registry for Game Modes and Resource Dungeons.
 *
 * Asset IDs match the approved stable contract:
 *  - dungeon_cover_assault_training_grounds
 *  - dungeon_cover_guardian_fortress
 *  - dungeon_cover_temporal_laboratory
 *  - dungeon_cover_abyssal_reactor
 *  - dungeon_cover_enhancement_forge
 *
 * Visual presentation metadata only — all gameplay rules, unlock states, stamina costs,
 * drop tables, set assignments, and pity counters are read strictly from authoritative
 * Phase 03.5.5-G registries (`equipmentFarming.ts`, `equipmentDatabase.ts`, `itemDatabase.ts`).
 *
 * Note: Assets are NOT imported statically as blobs and are NOT stored in player save data.
 * Components lazy-load images only when the Game Mode or Dungeon screens are opened.
 */

import {
  EQUIPMENT_SET_ORDER,
  STANDARD_EQUIPMENT_SLOTS,
  isStandardEquipmentSlot,
  isValidEquipmentSetId,
} from '../progression/equipmentDatabase';
import type {
  EquipmentSetId,
  EquipmentSlot,
  ResourceDungeonId,
  StandardEquipmentSlot,
} from '../progression/equipmentDatabase';

export type DungeonCoverAssetId =
  | 'dungeon_cover_assault_training_grounds'
  | 'dungeon_cover_guardian_fortress'
  | 'dungeon_cover_temporal_laboratory'
  | 'dungeon_cover_abyssal_reactor'
  | 'dungeon_cover_enhancement_forge';

export interface DungeonCoverAssetEntry {
  readonly assetId: DungeonCoverAssetId;
  readonly dungeonId: ResourceDungeonId;
  readonly src: string | null;
  readonly aspectRatio: '16:9';
  readonly accentHex: string;
  readonly accentSoftHex: string;
  readonly accentBorderHex: string;
  readonly fallbackGradient: string;
  readonly localizedTheme: Readonly<{ en: string; th: string }>;
  readonly localizedLandmark: Readonly<{ en: string; th: string }>;
}

/**
 * Single source of truth for the five Dungeon environment covers.
 * Replacing an asset later requires updating only the `src` field here.
 */
export const DUNGEON_COVER_ASSET_REGISTRY: Readonly<
  Record<DungeonCoverAssetId, DungeonCoverAssetEntry>
> = Object.freeze({
  dungeon_cover_assault_training_grounds: Object.freeze({
    assetId: 'dungeon_cover_assault_training_grounds',
    dungeonId: 'assault_training_grounds',
    src: '/src/assets/images/dungeon_cover_assault_training_grounds_1798366624494.jpg',
    aspectRatio: '16:9',
    accentHex: '#EF4444',
    accentSoftHex: 'rgba(239, 68, 68, 0.16)',
    accentBorderHex: 'rgba(239, 68, 68, 0.58)',
    fallbackGradient: 'linear-gradient(180deg, #1b1114 0%, #2b1418 52%, #0c0e12 100%)',
    localizedTheme: Object.freeze({
      en: 'Industrial Testing Facility',
      th: 'ศูนย์ทดสอบยุทโธปกรณ์อุตสาหกรรม',
    }),
    localizedLandmark: Object.freeze({
      en: 'Mechanical Testing Gate & Robotic Gantries',
      th: 'ประตูทดสอบเครื่องจักรและแขนกลประกอบ',
    }),
  }),
  dungeon_cover_guardian_fortress: Object.freeze({
    assetId: 'dungeon_cover_guardian_fortress',
    dungeonId: 'guardian_fortress',
    src: '/src/assets/images/dungeon_cover_guardian_fortress_1798366625482.jpg',
    aspectRatio: '16:9',
    accentHex: '#D4B477',
    accentSoftHex: 'rgba(212, 180, 119, 0.16)',
    accentBorderHex: 'rgba(212, 180, 119, 0.62)',
    fallbackGradient: 'linear-gradient(180deg, #191713 0%, #2b2419 52%, #0c0e12 100%)',
    localizedTheme: Object.freeze({
      en: 'Fortified Command Citadel',
      th: 'ป้อมบัญชาการเสริมเกราะ',
    }),
    localizedLandmark: Object.freeze({
      en: 'Reinforced Bastion Gate & Defensive Towers',
      th: 'ประตูเกราะขนาดมหึมาและหอคอยป้องกัน',
    }),
  }),
  dungeon_cover_temporal_laboratory: Object.freeze({
    assetId: 'dungeon_cover_temporal_laboratory',
    dungeonId: 'temporal_laboratory',
    src: '/src/assets/images/dungeon_cover_temporal_laboratory_1798366626076.jpg',
    aspectRatio: '16:9',
    accentHex: '#38BDF8',
    accentSoftHex: 'rgba(56, 189, 248, 0.16)',
    accentBorderHex: 'rgba(56, 189, 248, 0.58)',
    fallbackGradient: 'linear-gradient(180deg, #0e1821 0%, #142736 52%, #0c0e12 100%)',
    localizedTheme: Object.freeze({
      en: 'Temporal Research Chamber',
      th: 'ห้องทดลองวิจัยกาลเวลา',
    }),
    localizedLandmark: Object.freeze({
      en: 'Interlocking Mechanical Time Rings',
      th: 'วงแหวนจักรกลกาลเวลาซ้อนชั้น',
    }),
  }),
  dungeon_cover_abyssal_reactor: Object.freeze({
    assetId: 'dungeon_cover_abyssal_reactor',
    dungeonId: 'abyssal_reactor',
    src: '/src/assets/images/dungeon_cover_abyssal_reactor_1798366626673.jpg',
    aspectRatio: '16:9',
    accentHex: '#D946EF',
    accentSoftHex: 'rgba(217, 70, 239, 0.16)',
    accentBorderHex: 'rgba(217, 70, 239, 0.58)',
    fallbackGradient: 'linear-gradient(180deg, #1b1020 0%, #2a1333 52%, #0c0e12 100%)',
    localizedTheme: Object.freeze({
      en: 'Interdimensional Mirror Reactor',
      th: 'เตาปฏิกรณ์กระจกข้ามมิติ',
    }),
    localizedLandmark: Object.freeze({
      en: 'Fractured Dimensional Gateway & Mirror Shards',
      th: 'ประตูมิติแตกร้าวและเศษกระจกลอยตัว',
    }),
  }),
  dungeon_cover_enhancement_forge: Object.freeze({
    assetId: 'dungeon_cover_enhancement_forge',
    dungeonId: 'enhancement_forge',
    src: '/src/assets/images/dungeon_cover_enhancement_forge_1798366628421.jpg',
    aspectRatio: '16:9',
    accentHex: '#F59E0B',
    accentSoftHex: 'rgba(245, 158, 11, 0.16)',
    accentBorderHex: 'rgba(245, 158, 11, 0.6)',
    fallbackGradient: 'linear-gradient(180deg, #1c1610 0%, #2f2112 52%, #0c0e12 100%)',
    localizedTheme: Object.freeze({
      en: 'Energy Refinement Laboratory',
      th: 'ห้องปฏิบัติการหลอมสกัดพลังงาน',
    }),
    localizedLandmark: Object.freeze({
      en: 'Amber Core Reactor & Containment Chambers',
      th: 'เตาปฏิกรณ์แกนอำพันและหลอดกักเก็บคริสตัล',
    }),
  }),
});

export const DUNGEON_COVER_ID_BY_DUNGEON: Readonly<Record<ResourceDungeonId, DungeonCoverAssetId>> =
  Object.freeze({
    assault_training_grounds: 'dungeon_cover_assault_training_grounds',
    guardian_fortress: 'dungeon_cover_guardian_fortress',
    temporal_laboratory: 'dungeon_cover_temporal_laboratory',
    abyssal_reactor: 'dungeon_cover_abyssal_reactor',
    enhancement_forge: 'dungeon_cover_enhancement_forge',
  });

export function getDungeonCoverAsset(dungeonId: ResourceDungeonId): DungeonCoverAssetEntry {
  const assetId = DUNGEON_COVER_ID_BY_DUNGEON[dungeonId];
  return DUNGEON_COVER_ASSET_REGISTRY[assetId];
}

/**
 * Reused existing environment artwork for Game Mode destination cards.
 * Adventure reuses the existing Burning Church pixel battle background;
 * Resource Dungeons reuses the Assault Training Grounds cover asset.
 */
export const GAME_MODE_COVER_ASSETS = Object.freeze({
  adventure: '/src/assets/images/burning_church_battle_bg_1798158504692.jpg',
  resourceDungeons: DUNGEON_COVER_ASSET_REGISTRY.dungeon_cover_assault_training_grounds.src,
  teamFormation: DUNGEON_COVER_ASSET_REGISTRY.dungeon_cover_guardian_fortress.src,
  skillTraining: null as string | null,
  arena: null as string | null,
});

// =============================================================================
// PHASE 03.5.5-H8-A — STANDARD EQUIPMENT ICONS & SET EMBLEMS FOUNDATION
// =============================================================================
// Scope: 48 standard equipment icons (12 sets × 4 standard slots) + 12 set emblems
//        = 60 expected visual asset identities.
// Status: Foundation only — ZERO physical equipment/emblem image files imported yet.
//         `src` remains `null` for all 60 entries until subsequent H8 batches import
//         validated runtime assets. Never register nonexistent files as available.
// =============================================================================

export type EquipmentIconAssetId = `equipment_${EquipmentSetId}_${StandardEquipmentSlot}`;
export type EquipmentSetEmblemAssetId = `equipment_set_emblem_${EquipmentSetId}`;

export interface EquipmentIconAssetEntry {
  readonly assetId: EquipmentIconAssetId;
  readonly setId: EquipmentSetId;
  readonly slot: StandardEquipmentSlot;
  /** Physical runtime image URL when imported; `null` while awaiting H8 batch import. */
  readonly src: string | null;
  readonly targetRuntimeResolution: '256x256';
  readonly batchId: 'H8-B1' | 'H8-B2' | 'H8-B3' | 'H8-B4';
  readonly sheetRow: 1 | 2 | 3;
  readonly sheetCol: 1 | 2 | 3 | 4;
}

export interface EquipmentSetEmblemAssetEntry {
  readonly assetId: EquipmentSetEmblemAssetId;
  readonly setId: EquipmentSetId;
  /** Physical runtime image URL when imported; `null` while awaiting H8 emblem batch. */
  readonly src: string | null;
  readonly targetRuntimeResolution: '256x256';
  readonly batchId: 'H8-E1';
  readonly sheetRow: 1 | 2 | 3;
  readonly sheetCol: 1 | 2 | 3 | 4;
}

export interface ResolvedEquipmentIconAsset {
  readonly assetId: EquipmentIconAssetId | null;
  readonly setId: EquipmentSetId | null;
  readonly slot: StandardEquipmentSlot | null;
  readonly src: string | null;
  readonly isAvailable: boolean;
  readonly fallbackType: 'slot_glyph';
  readonly fallbackSlot: EquipmentSlot;
}

export interface ResolvedEquipmentSetEmblemAsset {
  readonly assetId: EquipmentSetEmblemAssetId | null;
  readonly setId: EquipmentSetId | null;
  readonly src: string | null;
  readonly isAvailable: boolean;
  readonly fallbackType: 'set_glyph';
}

export interface EquipmentAssetImportSheetSpec {
  readonly batchId: 'H8-B1' | 'H8-B2' | 'H8-B3' | 'H8-B4';
  readonly dungeonName: string;
  readonly columns: 4;
  readonly rows: 3;
  readonly iconCount: 12;
  readonly targetMasterResolution: '2048x1536';
  readonly targetCellResolution: '512x512';
  readonly columnOrder: readonly StandardEquipmentSlot[];
  readonly rowSetOrder: readonly [EquipmentSetId, EquipmentSetId, EquipmentSetId];
}

export interface EquipmentSetEmblemSheetSpec {
  readonly batchId: 'H8-E1';
  readonly columns: 4;
  readonly rows: 3;
  readonly emblemCount: 12;
  readonly targetMasterResolution: '1024x768';
  readonly targetCellResolution: '256x256';
  readonly gridOrder: readonly EquipmentSetId[];
}

/**
 * Planned H8 batch preparation contract (target specifications only; actual uploaded
 * image dimensions must be inspected prior to offline extraction).
 * Source master sheets are NEVER imported or bundled in production.
 */
export const EQUIPMENT_ASSET_IMPORT_CONTRACT = Object.freeze({
  equipmentRuntimeResolution: '256x256' as const,
  emblemRuntimeResolution: '256x256' as const,
  scalingMode: 'nearest-neighbor' as const,
  alphaPreparation: 'offline-edge-aware-preserving-white-silver-surfaces' as const,
  equipmentSheets: Object.freeze<readonly EquipmentAssetImportSheetSpec[]>([
    Object.freeze({
      batchId: 'H8-B1',
      dungeonName: 'Assault Training Grounds',
      columns: 4,
      rows: 3,
      iconCount: 12,
      targetMasterResolution: '2048x1536',
      targetCellResolution: '512x512',
      columnOrder: STANDARD_EQUIPMENT_SLOTS,
      rowSetOrder: Object.freeze(['assault', 'precision', 'destruction'] as const),
    }),
    Object.freeze({
      batchId: 'H8-B2',
      dungeonName: 'Guardian Fortress',
      columns: 4,
      rows: 3,
      iconCount: 12,
      targetMasterResolution: '2048x1536',
      targetCellResolution: '512x512',
      columnOrder: STANDARD_EQUIPMENT_SLOTS,
      rowSetOrder: Object.freeze(['guardian', 'vitality', 'fortress'] as const),
    }),
    Object.freeze({
      batchId: 'H8-B3',
      dungeonName: 'Temporal Laboratory',
      columns: 4,
      rows: 3,
      iconCount: 12,
      targetMasterResolution: '2048x1536',
      targetCellResolution: '512x512',
      columnOrder: STANDARD_EQUIPMENT_SLOTS,
      rowSetOrder: Object.freeze(['velocity', 'focus', 'resistance'] as const),
    }),
    Object.freeze({
      batchId: 'H8-B4',
      dungeonName: 'Abyssal Reactor',
      columns: 4,
      rows: 3,
      iconCount: 12,
      targetMasterResolution: '2048x1536',
      targetCellResolution: '512x512',
      columnOrder: STANDARD_EQUIPMENT_SLOTS,
      rowSetOrder: Object.freeze(['penetration', 'immortal', 'recovery'] as const),
    }),
  ]),
  setEmblemSheet: Object.freeze<EquipmentSetEmblemSheetSpec>({
    batchId: 'H8-E1',
    columns: 4,
    rows: 3,
    emblemCount: 12,
    targetMasterResolution: '1024x768',
    targetCellResolution: '256x256',
    gridOrder: Object.freeze([
      'assault',
      'precision',
      'destruction',
      'guardian',
      'vitality',
      'fortress',
      'velocity',
      'focus',
      'resistance',
      'penetration',
      'immortal',
      'recovery',
    ] as const),
  }),
});

export function getExpectedEquipmentIconAssetId(
  setId: EquipmentSetId,
  slot: StandardEquipmentSlot
): EquipmentIconAssetId {
  return `equipment_${setId}_${slot}`;
}

export function getExpectedEquipmentSetEmblemAssetId(
  setId: EquipmentSetId
): EquipmentSetEmblemAssetId {
  return `equipment_set_emblem_${setId}`;
}

// Runtime src overrides populated ONLY when physical assets are imported & verified.
// Never put nonexistent paths here.
const IMPORTED_EQUIPMENT_ICON_SRCS: Readonly<Partial<Record<EquipmentIconAssetId, string>>> =
  Object.freeze({
    // Phase 03.5.5-H8-B1 — Assault Training Grounds (Batch 01: 12 icons)
    equipment_assault_weapon: '/assets/equipment/icons/assault/weapon.png',
    equipment_assault_armor: '/assets/equipment/icons/assault/armor.png',
    equipment_assault_accessory: '/assets/equipment/icons/assault/accessory.png',
    equipment_assault_boots: '/assets/equipment/icons/assault/boots.png',
    equipment_precision_weapon: '/assets/equipment/icons/precision/weapon.png',
    equipment_precision_armor: '/assets/equipment/icons/precision/armor.png',
    equipment_precision_accessory: '/assets/equipment/icons/precision/accessory.png',
    equipment_precision_boots: '/assets/equipment/icons/precision/boots.png',
    equipment_destruction_weapon: '/assets/equipment/icons/destruction/weapon.png',
    equipment_destruction_armor: '/assets/equipment/icons/destruction/armor.png',
    equipment_destruction_accessory: '/assets/equipment/icons/destruction/accessory.png',
    equipment_destruction_boots: '/assets/equipment/icons/destruction/boots.png',
    // Phase 03.5.5-H8-B2 — Guardian Fortress (Batch 02: 12 icons)
    equipment_guardian_weapon: '/assets/equipment/icons/guardian/weapon.png',
    equipment_guardian_armor: '/assets/equipment/icons/guardian/armor.png',
    equipment_guardian_accessory: '/assets/equipment/icons/guardian/accessory.png',
    equipment_guardian_boots: '/assets/equipment/icons/guardian/boots.png',
    equipment_vitality_weapon: '/assets/equipment/icons/vitality/weapon.png',
    equipment_vitality_armor: '/assets/equipment/icons/vitality/armor.png',
    equipment_vitality_accessory: '/assets/equipment/icons/vitality/accessory.png',
    equipment_vitality_boots: '/assets/equipment/icons/vitality/boots.png',
    equipment_fortress_weapon: '/assets/equipment/icons/fortress/weapon.png',
    equipment_fortress_armor: '/assets/equipment/icons/fortress/armor.png',
    equipment_fortress_accessory: '/assets/equipment/icons/fortress/accessory.png',
    equipment_fortress_boots: '/assets/equipment/icons/fortress/boots.png',
    // Phase 03.5.5-H8-B3 — Temporal Laboratory (Batch 03: 12 icons)
    equipment_velocity_weapon: '/assets/equipment/icons/velocity/weapon.png',
    equipment_velocity_armor: '/assets/equipment/icons/velocity/armor.png',
    equipment_velocity_accessory: '/assets/equipment/icons/velocity/accessory.png',
    equipment_velocity_boots: '/assets/equipment/icons/velocity/boots.png',
    equipment_focus_weapon: '/assets/equipment/icons/focus/weapon.png',
    equipment_focus_armor: '/assets/equipment/icons/focus/armor.png',
    equipment_focus_accessory: '/assets/equipment/icons/focus/accessory.png',
    equipment_focus_boots: '/assets/equipment/icons/focus/boots.png',
    equipment_resistance_weapon: '/assets/equipment/icons/resistance/weapon.png',
    equipment_resistance_armor: '/assets/equipment/icons/resistance/armor.png',
    equipment_resistance_accessory: '/assets/equipment/icons/resistance/accessory.png',
    equipment_resistance_boots: '/assets/equipment/icons/resistance/boots.png',
    // Phase 03.5.5-H8-B4 — Abyssal Reactor (Batch 04: 12 icons)
    equipment_penetration_weapon: '/assets/equipment/icons/penetration/weapon.png',
    equipment_penetration_armor: '/assets/equipment/icons/penetration/armor.png',
    equipment_penetration_accessory: '/assets/equipment/icons/penetration/accessory.png',
    equipment_penetration_boots: '/assets/equipment/icons/penetration/boots.png',
    equipment_immortal_weapon: '/assets/equipment/icons/immortal/weapon.png',
    equipment_immortal_armor: '/assets/equipment/icons/immortal/armor.png',
    equipment_immortal_accessory: '/assets/equipment/icons/immortal/accessory.png',
    equipment_immortal_boots: '/assets/equipment/icons/immortal/boots.png',
    equipment_recovery_weapon: '/assets/equipment/icons/recovery/weapon.png',
    equipment_recovery_armor: '/assets/equipment/icons/recovery/armor.png',
    equipment_recovery_accessory: '/assets/equipment/icons/recovery/accessory.png',
    equipment_recovery_boots: '/assets/equipment/icons/recovery/boots.png',
  });

const IMPORTED_EQUIPMENT_SET_EMBLEM_SRCS: Readonly<
  Partial<Record<EquipmentSetEmblemAssetId, string>>
> = Object.freeze({});

function findEquipmentSheetPlacement(setId: EquipmentSetId): {
  batchId: 'H8-B1' | 'H8-B2' | 'H8-B3' | 'H8-B4';
  sheetRow: 1 | 2 | 3;
} {
  for (const sheet of EQUIPMENT_ASSET_IMPORT_CONTRACT.equipmentSheets) {
    const rowIdx = sheet.rowSetOrder.indexOf(setId);
    if (rowIdx !== -1) {
      return { batchId: sheet.batchId, sheetRow: (rowIdx + 1) as 1 | 2 | 3 };
    }
  }
  return { batchId: 'H8-B1', sheetRow: 1 };
}

function buildEquipmentIconRegistry(): {
  byId: Readonly<Record<EquipmentIconAssetId, EquipmentIconAssetEntry>>;
  byCompositeKey: Readonly<Record<string, EquipmentIconAssetEntry>>;
  expectedIds: readonly EquipmentIconAssetId[];
} {
  const byId = {} as Record<EquipmentIconAssetId, EquipmentIconAssetEntry>;
  const byCompositeKey: Record<string, EquipmentIconAssetEntry> = {};
  const expectedIds: EquipmentIconAssetId[] = [];

  for (const setId of EQUIPMENT_SET_ORDER) {
    const placement = findEquipmentSheetPlacement(setId);
    for (let colIdx = 0; colIdx < STANDARD_EQUIPMENT_SLOTS.length; colIdx += 1) {
      const slot = STANDARD_EQUIPMENT_SLOTS[colIdx];
      const assetId = getExpectedEquipmentIconAssetId(setId, slot);
      const importedSrc = IMPORTED_EQUIPMENT_ICON_SRCS[assetId] ?? null;
      const entry: EquipmentIconAssetEntry = Object.freeze({
        assetId,
        setId,
        slot,
        src: importedSrc,
        targetRuntimeResolution: '256x256',
        batchId: placement.batchId,
        sheetRow: placement.sheetRow,
        sheetCol: (colIdx + 1) as 1 | 2 | 3 | 4,
      });
      byId[assetId] = entry;
      byCompositeKey[`${setId}:${slot}`] = entry;
      expectedIds.push(assetId);
    }
  }

  return {
    byId: Object.freeze(byId),
    byCompositeKey: Object.freeze(byCompositeKey),
    expectedIds: Object.freeze(expectedIds),
  };
}

function buildEquipmentSetEmblemRegistry(): {
  byId: Readonly<Record<EquipmentSetEmblemAssetId, EquipmentSetEmblemAssetEntry>>;
  bySetId: Readonly<Record<EquipmentSetId, EquipmentSetEmblemAssetEntry>>;
  expectedIds: readonly EquipmentSetEmblemAssetId[];
} {
  const byId = {} as Record<EquipmentSetEmblemAssetId, EquipmentSetEmblemAssetEntry>;
  const bySetId = {} as Record<EquipmentSetId, EquipmentSetEmblemAssetEntry>;
  const expectedIds: EquipmentSetEmblemAssetId[] = [];
  const gridOrder = EQUIPMENT_ASSET_IMPORT_CONTRACT.setEmblemSheet.gridOrder;

  for (const setId of EQUIPMENT_SET_ORDER) {
    const assetId = getExpectedEquipmentSetEmblemAssetId(setId);
    const gridIdx = Math.max(0, gridOrder.indexOf(setId));
    const sheetRow = (Math.floor(gridIdx / 4) + 1) as 1 | 2 | 3;
    const sheetCol = ((gridIdx % 4) + 1) as 1 | 2 | 3 | 4;
    const importedSrc = IMPORTED_EQUIPMENT_SET_EMBLEM_SRCS[assetId] ?? null;
    const entry: EquipmentSetEmblemAssetEntry = Object.freeze({
      assetId,
      setId,
      src: importedSrc,
      targetRuntimeResolution: '256x256',
      batchId: 'H8-E1',
      sheetRow,
      sheetCol,
    });
    byId[assetId] = entry;
    bySetId[setId] = entry;
    expectedIds.push(assetId);
  }

  return {
    byId: Object.freeze(byId),
    bySetId: Object.freeze(bySetId),
    expectedIds: Object.freeze(expectedIds),
  };
}

const BUILT_EQUIPMENT_ICONS = buildEquipmentIconRegistry();
const BUILT_EQUIPMENT_EMBLEMS = buildEquipmentSetEmblemRegistry();

export const EXPECTED_EQUIPMENT_ICON_ASSET_IDS: readonly EquipmentIconAssetId[] =
  BUILT_EQUIPMENT_ICONS.expectedIds;
export const EXPECTED_EQUIPMENT_SET_EMBLEM_ASSET_IDS: readonly EquipmentSetEmblemAssetId[] =
  BUILT_EQUIPMENT_EMBLEMS.expectedIds;

export const EQUIPMENT_ICON_ASSET_REGISTRY: Readonly<
  Record<EquipmentIconAssetId, EquipmentIconAssetEntry>
> = BUILT_EQUIPMENT_ICONS.byId;

export const EQUIPMENT_SET_EMBLEM_ASSET_REGISTRY: Readonly<
  Record<EquipmentSetEmblemAssetId, EquipmentSetEmblemAssetEntry>
> = BUILT_EQUIPMENT_EMBLEMS.byId;

// Cached O(1) fallback objects for invalid/exclusive combinations (zero allocations per render)
const FALLBACK_EXCLUSIVE_ICON_RESULT: ResolvedEquipmentIconAsset = Object.freeze({
  assetId: null,
  setId: null,
  slot: null,
  src: null,
  isAvailable: false,
  fallbackType: 'slot_glyph',
  fallbackSlot: 'exclusive',
});

const FALLBACK_INVALID_ICON_BY_SLOT: Readonly<Record<StandardEquipmentSlot, ResolvedEquipmentIconAsset>> =
  Object.freeze({
    weapon: Object.freeze({
      assetId: null,
      setId: null,
      slot: 'weapon',
      src: null,
      isAvailable: false,
      fallbackType: 'slot_glyph',
      fallbackSlot: 'weapon',
    }),
    armor: Object.freeze({
      assetId: null,
      setId: null,
      slot: 'armor',
      src: null,
      isAvailable: false,
      fallbackType: 'slot_glyph',
      fallbackSlot: 'armor',
    }),
    accessory: Object.freeze({
      assetId: null,
      setId: null,
      slot: 'accessory',
      src: null,
      isAvailable: false,
      fallbackType: 'slot_glyph',
      fallbackSlot: 'accessory',
    }),
    boots: Object.freeze({
      assetId: null,
      setId: null,
      slot: 'boots',
      src: null,
      isAvailable: false,
      fallbackType: 'slot_glyph',
      fallbackSlot: 'boots',
    }),
  });

const FALLBACK_INVALID_EMBLEM_RESULT: ResolvedEquipmentSetEmblemAsset = Object.freeze({
  assetId: null,
  setId: null,
  src: null,
  isAvailable: false,
  fallbackType: 'set_glyph',
});

// Prebuilt immutable O(1) resolver result objects so all instances sharing (setId, slot)
// or (setId) return the EXACT same object reference (zero per-render allocations).
const RESOLVED_ICON_CACHE: Readonly<Record<string, ResolvedEquipmentIconAsset>> = (() => {
  const cache: Record<string, ResolvedEquipmentIconAsset> = {};
  for (const key of Object.keys(BUILT_EQUIPMENT_ICONS.byCompositeKey)) {
    const entry = BUILT_EQUIPMENT_ICONS.byCompositeKey[key];
    cache[key] = Object.freeze({
      assetId: entry.assetId,
      setId: entry.setId,
      slot: entry.slot,
      src: entry.src,
      isAvailable: Boolean(entry.src),
      fallbackType: 'slot_glyph',
      fallbackSlot: entry.slot,
    });
  }
  return Object.freeze(cache);
})();

const RESOLVED_EMBLEM_CACHE: Readonly<Record<EquipmentSetId, ResolvedEquipmentSetEmblemAsset>> =
  (() => {
    const cache = {} as Record<EquipmentSetId, ResolvedEquipmentSetEmblemAsset>;
    for (const setId of EQUIPMENT_SET_ORDER) {
      const entry = BUILT_EQUIPMENT_EMBLEMS.bySetId[setId];
      cache[setId] = Object.freeze({
        assetId: entry.assetId,
        setId: entry.setId,
        src: entry.src,
        isAvailable: Boolean(entry.src),
        fallbackType: 'set_glyph',
      });
    }
    return Object.freeze(cache);
  })();

/**
 * Shared O(1) Equipment Icon Resolver.
 * Depends STRICTLY on canonical `setId` and standard `slot`.
 * Independent of instanceId, rarity, enhancementLevel, stats, rollHistory, owner, or lock state.
 * Invalid combinations or `'exclusive'` resolve safely to shared fallback without borrowing another set's icon.
 */
export function resolveEquipmentIconAsset(
  setId: string | null | undefined,
  slot: string | null | undefined
): ResolvedEquipmentIconAsset {
  if (!slot || slot === 'exclusive' || !isStandardEquipmentSlot(slot)) {
    return FALLBACK_EXCLUSIVE_ICON_RESULT;
  }
  if (!setId || !isValidEquipmentSetId(setId)) {
    return FALLBACK_INVALID_ICON_BY_SLOT[slot];
  }
  return RESOLVED_ICON_CACHE[`${setId}:${slot}`] ?? FALLBACK_INVALID_ICON_BY_SLOT[slot];
}

/**
 * Shared O(1) Equipment Set Emblem Resolver.
 * Depends STRICTLY on canonical `setId`.
 * Independent of rarity, active/inactive, partial, 2-piece, or 4-piece state.
 * Does NOT calculate or modify gameplay set bonuses.
 */
export function resolveEquipmentSetEmblemAsset(
  setId: string | null | undefined
): ResolvedEquipmentSetEmblemAsset {
  if (!setId || !isValidEquipmentSetId(setId)) {
    return FALLBACK_INVALID_EMBLEM_RESULT;
  }
  return RESOLVED_EMBLEM_CACHE[setId] ?? FALLBACK_INVALID_EMBLEM_RESULT;
}

// Dev-only deduplicated asset-load failure logger (never spams every render or in production)
const WARNED_FAILED_EQUIPMENT_ASSET_IDS = new Set<string>();

export function warnEquipmentAssetLoadFailureOnce(
  assetId: string | null | undefined,
  src: string
): void {
  if (typeof import.meta === 'undefined' || !import.meta.env?.DEV) {
    return;
  }
  const key = assetId ?? src;
  if (WARNED_FAILED_EQUIPMENT_ASSET_IDS.has(key)) {
    return;
  }
  WARNED_FAILED_EQUIPMENT_ASSET_IDS.add(key);
  console.warn(`[H8 Asset] Failed to load equipment asset "${key}" from "${src}"; using shared fallback.`);
}

export interface EquipmentAssetRegistryValidationReport {
  readonly expectedEquipmentIconCount: number;
  readonly expectedSetEmblemCount: number;
  readonly expectedTotalCount: number;
  readonly availableEquipmentIconCount: number;
  readonly availableSetEmblemCount: number;
  readonly availableTotalCount: number;
  readonly duplicateIds: readonly string[];
  readonly isValid: boolean;
}

/**
 * Verifies canonical registry counts (48 icons + 12 emblems = 60 expected),
 * identifier uniqueness, and distinguishes expected IDs from physically available files.
 */
export function validateEquipmentAssetRegistry(): EquipmentAssetRegistryValidationReport {
  const seen = new Set<string>();
  const duplicateIds: string[] = [];

  for (const id of EXPECTED_EQUIPMENT_ICON_ASSET_IDS) {
    if (seen.has(id)) duplicateIds.push(id);
    seen.add(id);
  }
  for (const id of EXPECTED_EQUIPMENT_SET_EMBLEM_ASSET_IDS) {
    if (seen.has(id)) duplicateIds.push(id);
    seen.add(id);
  }

  const availableEquipmentIconCount = EXPECTED_EQUIPMENT_ICON_ASSET_IDS.filter(
    (id) => Boolean(EQUIPMENT_ICON_ASSET_REGISTRY[id]?.src)
  ).length;
  const availableSetEmblemCount = EXPECTED_EQUIPMENT_SET_EMBLEM_ASSET_IDS.filter(
    (id) => Boolean(EQUIPMENT_SET_EMBLEM_ASSET_REGISTRY[id]?.src)
  ).length;

  const expectedEquipmentIconCount = EXPECTED_EQUIPMENT_ICON_ASSET_IDS.length;
  const expectedSetEmblemCount = EXPECTED_EQUIPMENT_SET_EMBLEM_ASSET_IDS.length;
  const expectedTotalCount = expectedEquipmentIconCount + expectedSetEmblemCount;
  const availableTotalCount = availableEquipmentIconCount + availableSetEmblemCount;

  const isValid =
    expectedEquipmentIconCount === 48 &&
    expectedSetEmblemCount === 12 &&
    expectedTotalCount === 60 &&
    duplicateIds.length === 0;

  return Object.freeze({
    expectedEquipmentIconCount,
    expectedSetEmblemCount,
    expectedTotalCount,
    availableEquipmentIconCount,
    availableSetEmblemCount,
    availableTotalCount,
    duplicateIds: Object.freeze(duplicateIds),
    isValid,
  });
}
