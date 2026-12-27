/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Bilingual EN/TH localization helpers for Phase 03.5.5-F Equipment UI.
 * Reads Set names/descriptions and Stat labels exclusively from the
 * authoritative Phase A–D registries (zero duplicated definitions).
 */

import type { Language } from '../i18n';
import type {
  EquipmentSetId,
  EquipmentSlot,
  EquipmentStatId,
  SubStatRollQuality,
} from '../progression/equipmentDatabase';
import {
  EQUIPMENT_SET_REGISTRY,
  EQUIPMENT_STAT_REGISTRY,
} from '../progression/equipmentDatabase';
import type { RiderStatKey } from '../riderDatabase';

export const EQUIPMENT_SLOT_LABELS: Readonly<
  Record<EquipmentSlot, Readonly<{ en: string; th: string }>>
> = Object.freeze({
  weapon: { en: 'Weapon', th: 'อาวุธ' },
  armor: { en: 'Armor', th: 'เกราะ' },
  accessory: { en: 'Accessory', th: 'เครื่องประดับ' },
  boots: { en: 'Boots', th: 'รองเท้า' },
  exclusive: { en: 'Exclusive', th: 'เฉพาะตัว' },
});

export const ROLL_QUALITY_LABELS: Readonly<
  Record<SubStatRollQuality, Readonly<{ en: string; th: string; color: string }>>
> = Object.freeze({
  minimum: { en: 'Min', th: 'ต่ำสุด', color: '#9299A6' },
  low: { en: 'Low', th: 'ต่ำ', color: '#A8C6E4' },
  standard: { en: 'Standard', th: 'มาตรฐาน', color: '#E8E9ED' },
  high: { en: 'High', th: 'สูง', color: '#D4B477' },
  perfect: { en: 'Perfect', th: 'สมบูรณ์', color: '#FFF0B2' },
});

export const RIDER_STAT_LABELS_EQ: Readonly<
  Record<RiderStatKey, Readonly<{ en: string; th: string }>>
> = Object.freeze({
  hp: { en: 'HP', th: 'HP' },
  attack: { en: 'ATK', th: 'ATK' },
  defense: { en: 'DEF', th: 'DEF' },
  speed: { en: 'SPD', th: 'SPD' },
  criticalRate: { en: 'CRIT Rate', th: 'อัตราคริ' },
  criticalDamage: { en: 'CRIT DMG', th: 'ความแรงคริ' },
  effectHitRate: { en: 'Effect Hit', th: 'แม่นยำเอฟเฟกต์' },
  effectResistance: { en: 'Effect RES', th: 'ต้านเอฟเฟกต์' },
  blockRate: { en: 'Block Rate', th: 'อัตราบล็อก' },
  healingBonus: { en: 'Healing Bonus', th: 'โบนัสฟื้นฟู' },
});

export function getLocalizedSlotLabel(slot: EquipmentSlot, lang: Language): string {
  return EQUIPMENT_SLOT_LABELS[slot][lang];
}

export function getLocalizedStatLabel(statId: EquipmentStatId, lang: Language): string {
  return EQUIPMENT_STAT_REGISTRY[statId].localizedName[lang];
}

export function getLocalizedSetName(setId: EquipmentSetId, lang: Language): string {
  return EQUIPMENT_SET_REGISTRY[setId].localizedName[lang];
}

export function getLocalizedSetDesc(setId: EquipmentSetId, lang: Language): string {
  return EQUIPMENT_SET_REGISTRY[setId].localizedDescription[lang];
}

export function getLocalizedRiderStatLabel(key: RiderStatKey, lang: Language): string {
  return RIDER_STAT_LABELS_EQ[key][lang];
}

export interface EquipmentUiText {
  readonly openInventory: string;
  readonly inventoryTitle: string;
  readonly allTab: string;
  readonly projectedBuildStats: string;
  readonly previewOnlyBadge: string;
  readonly setBonuses: string;
  readonly noActiveSets: string;
  readonly specialEffects: string;
  readonly defIgnore: string;
  readonly lifesteal: string;
  readonly specialEffectInactive: string;
  readonly exclusivePlaceholder: string;
  readonly exclusivePhaseNote: string;
  readonly unownedReadOnly: string;
  readonly sharedFormLoadout: string;
  readonly independentFormLoadout: string;
  readonly emptySlot: string;
  readonly capacity: string;
  readonly expand: string;
  readonly maxCapacity: string;
  readonly overCapacityWarning: string;
  readonly multiSelect: string;
  readonly doneSelecting: string;
  readonly quickSelect: string;
  readonly sellSelected: string;
  readonly filters: string;
  readonly setInfo: string;
  readonly resetFilters: string;
  readonly sortBy: string;
  readonly sortStat: string;
  readonly sortAsc: string;
  readonly sortDesc: string;
  readonly noEquipment: string;
  readonly noMatchingItems: string;
  readonly selectItemPrompt: string;
  readonly mainStat: string;
  readonly subStats: string;
  readonly noSubStats: string;
  readonly rollHistory: string;
  readonly legacyHistoryIncomplete: string;
  readonly enhancementLevel: string;
  readonly equippedBy: string;
  readonly unequipped: string;
  readonly locked: string;
  readonly unlocked: string;
  readonly equip: string;
  readonly replace: string;
  readonly unequip: string;
  readonly transfer: string;
  readonly compare: string;
  readonly enhance: string;
  readonly lock: string;
  readonly unlock: string;
  readonly sell: string;
  readonly unsellableSecret: string;
  readonly unsellableExclusive: string;
  readonly unsellableLocked: string;
  readonly unsellableEquipped: string;
  readonly itemComparison: string;
  readonly setBonusImpact: string;
  readonly buildComparison: string;
  readonly current: string;
  readonly projected: string;
  readonly diff: string;
  readonly activated: string;
  readonly deactivated: string;
  readonly retained: string;
  readonly incomplete: string;
  readonly noBuildChange: string;
  readonly cancel: string;
  readonly confirm: string;
  readonly close: string;
  readonly skip: string;
  readonly apply: string;
  readonly transferTitle: string;
  readonly transferSource: string;
  readonly transferTarget: string;
  readonly transferDisplaced: string;
  readonly sellTitle: string;
  readonly sellCount: string;
  readonly goldProceeds: string;
  readonly recoveredExpCredit: string;
  readonly sellNoGoldRefundNote: string;
  readonly expandTitle: string;
  readonly expandCost: string;
  readonly expandGain: string;
  readonly expandRemaining: string;
  readonly insufficientGold: string;
  readonly enhanceTitle: string;
  readonly modeManual: string;
  readonly modeAuto: string;
  readonly modeMax: string;
  readonly resetSelection: string;
  readonly targetLevel: string;
  readonly owned: string;
  readonly selected: string;
  readonly consumed: string;
  readonly unused: string;
  readonly acceptedExp: string;
  readonly refundedCredit: string;
  readonly goldCost: string;
  readonly milestones: string;
  readonly newUnlocks: string;
  readonly existingUpgrades: string;
  readonly maxLevelReached: string;
  readonly enhancementResult: string;
  readonly noMilestonesCrossed: string;
  readonly previewNoRngNote: string;
  readonly enhancing: string;
  readonly doubleTwoPiece: string;
  readonly mixedTwoPiece: string;
  readonly activeFourPiece: string;
  readonly rollSourceInitial: string;
  readonly rollSourceMilestone: string;
  readonly invalidSelection: string;
  readonly missingAsset: string;
}

export const EQUIPMENT_UI_TEXT: Readonly<Record<Language, EquipmentUiText>> = Object.freeze({
  en: {
    openInventory: 'Inventory',
    inventoryTitle: 'Equipment Inventory',
    allTab: 'ALL',
    projectedBuildStats: 'Projected Build Stats',
    previewOnlyBadge: 'Preview Only — Not Applied to Combat',
    setBonuses: 'Set Bonuses',
    noActiveSets: 'No active or partial sets equipped.',
    specialEffects: 'Special Effects',
    defIgnore: 'DEF Ignore',
    lifesteal: 'Lifesteal',
    specialEffectInactive: 'Declarative preview (inactive in combat)',
    exclusivePlaceholder: 'Exclusive',
    exclusivePhaseNote: 'Reserved for Phase I',
    unownedReadOnly: 'Unowned Rider — Read-Only View',
    sharedFormLoadout: 'Shared with parent Rider loadout',
    independentFormLoadout: 'Independent Variant loadout',
    emptySlot: 'Empty',
    capacity: 'Capacity',
    expand: 'Expand',
    maxCapacity: 'MAX',
    overCapacityWarning: 'Over capacity — existing items kept, new standard drops blocked.',
    multiSelect: 'Select',
    doneSelecting: 'Done',
    quickSelect: 'Quick R/SR +0',
    sellSelected: 'Sell Selected',
    filters: 'Filters',
    setInfo: 'Sets',
    resetFilters: 'Reset',
    sortBy: 'Sort',
    sortStat: 'Stat',
    sortAsc: 'ASC',
    sortDesc: 'DESC',
    noEquipment: 'No Equipment in inventory yet.',
    noMatchingItems: 'No Equipment matches current filters.',
    selectItemPrompt: 'Select an item to view details and actions.',
    mainStat: 'Main Stat',
    subStats: 'Sub Stats',
    noSubStats: 'No Sub Stats unlocked yet.',
    rollHistory: 'Roll History',
    legacyHistoryIncomplete: 'Legacy roll history incomplete — actual stat values preserved.',
    enhancementLevel: 'Enhancement',
    equippedBy: 'Equipped by',
    unequipped: 'Unequipped',
    locked: 'Locked',
    unlocked: 'Unlocked',
    equip: 'Equip',
    replace: 'Replace',
    unequip: 'Unequip',
    transfer: 'Transfer',
    compare: 'Compare',
    enhance: 'Enhance',
    lock: 'Lock',
    unlock: 'Unlock',
    sell: 'Sell',
    unsellableSecret: 'SECRET cannot be sold',
    unsellableExclusive: 'Exclusive cannot be sold',
    unsellableLocked: 'Unlock to sell',
    unsellableEquipped: 'Unequip to sell',
    itemComparison: 'Item Comparison',
    setBonusImpact: 'Set Bonus Impact',
    buildComparison: 'Projected Build Comparison',
    current: 'Current',
    projected: 'Projected',
    diff: 'Diff',
    activated: 'Activated',
    deactivated: 'Deactivated',
    retained: 'Retained',
    incomplete: 'Incomplete',
    noBuildChange: 'No projected change',
    cancel: 'Cancel',
    confirm: 'Confirm',
    close: 'Close',
    skip: 'Skip',
    apply: 'Apply',
    transferTitle: 'Confirm Transfer',
    transferSource: 'From',
    transferTarget: 'To',
    transferDisplaced: 'Replaced (returned to inventory)',
    sellTitle: 'Confirm Sale',
    sellCount: 'Items',
    goldProceeds: 'Gold Proceeds',
    recoveredExpCredit: 'EXP Credit Recovered (50%)',
    sellNoGoldRefundNote: 'Enhancement Gold is not refunded.',
    expandTitle: 'Expand Inventory',
    expandCost: 'Gold Cost',
    expandGain: 'Slots Added',
    expandRemaining: 'Expansions Left',
    insufficientGold: 'Insufficient Gold',
    enhanceTitle: 'Enhance Equipment',
    modeManual: 'MANUAL',
    modeAuto: 'AUTO',
    modeMax: 'MAX',
    resetSelection: 'RESET',
    targetLevel: 'Target Level',
    owned: 'Owned',
    selected: 'Selected',
    consumed: 'Used',
    unused: 'Kept',
    acceptedExp: 'Accepted EXP',
    refundedCredit: 'Refunded EXP Credit',
    goldCost: 'Gold Cost',
    milestones: 'Milestones',
    newUnlocks: 'New Unlocks',
    existingUpgrades: 'Upgrades',
    maxLevelReached: 'MAX LEVEL (+15)',
    enhancementResult: 'Enhancement Committed',
    noMilestonesCrossed: 'No Sub Stat milestone crossed.',
    previewNoRngNote: 'Random Sub Stat types & quality are rolled only on commit.',
    enhancing: 'Committing...',
    doubleTwoPiece: 'Double 2-Piece',
    mixedTwoPiece: 'Mixed 2-Piece',
    activeFourPiece: '4-Piece Active',
    rollSourceInitial: 'Initial',
    rollSourceMilestone: 'Milestone',
    invalidSelection: 'Selected item is no longer available.',
    missingAsset: 'No icon',
  },
  th: {
    openInventory: 'คลังอุปกรณ์',
    inventoryTitle: 'คลังอุปกรณ์',
    allTab: 'ทั้งหมด',
    projectedBuildStats: 'ค่าสถานะคาดการณ์',
    previewOnlyBadge: 'ตัวอย่างเท่านั้น — ยังไม่นำไปใช้ในการต่อสู้',
    setBonuses: 'โบนัสเซ็ต',
    noActiveSets: 'ยังไม่มีเซ็ตที่ใช้งานหรือกำลังสะสม',
    specialEffects: 'เอฟเฟกต์พิเศษ',
    defIgnore: 'เจาะเกราะ',
    lifesteal: 'ดูดเลือด',
    specialEffectInactive: 'ตัวอย่างคุณสมบัติ (ยังไม่ทำงานในคอมแบต)',
    exclusivePlaceholder: 'เฉพาะตัว',
    exclusivePhaseNote: 'เตรียมไว้สำหรับเฟส I',
    unownedReadOnly: 'ยังไม่ได้ครอบครอง — ดูได้อย่างเดียว',
    sharedFormLoadout: 'ใช้ชุดอุปกรณ์ร่วมกับร่างหลัก',
    independentFormLoadout: 'ใช้ชุดอุปกรณ์แยกร่างอิสระ',
    emptySlot: 'ว่าง',
    capacity: 'ความจุ',
    expand: 'ขยาย',
    maxCapacity: 'เต็ม',
    overCapacityWarning: 'เกินความจุ — เก็บของเดิมไว้ครบ แต่รับของมาตรฐานเพิ่มไม่ได้',
    multiSelect: 'เลือกหลายชิ้น',
    doneSelecting: 'เสร็จสิ้น',
    quickSelect: 'เลือก R/SR +0',
    sellSelected: 'ขายที่เลือก',
    filters: 'ตัวกรอง',
    setInfo: 'ข้อมูลเซ็ต',
    resetFilters: 'รีเซ็ต',
    sortBy: 'เรียงตาม',
    sortStat: 'ค่าสถานะ',
    sortAsc: 'น้อย→มาก',
    sortDesc: 'มาก→น้อย',
    noEquipment: 'ยังไม่มีอุปกรณ์ในคลัง',
    noMatchingItems: 'ไม่พบอุปกรณ์ตามเงื่อนไขที่กรอง',
    selectItemPrompt: 'เลือกอุปกรณ์เพื่อดูรายละเอียดและจัดการ',
    mainStat: 'ค่าสถานะหลัก',
    subStats: 'ค่าสถานะรอง',
    noSubStats: 'ยังไม่มีค่าสถานะรอง',
    rollHistory: 'ประวัติการสุ่ม',
    legacyHistoryIncomplete: 'ประวัติเดิมไม่สมบูรณ์ — ยังคงค่าสถานะจริงไว้ครบ',
    enhancementLevel: 'ระดับเสริมพลัง',
    equippedBy: 'สวมใส่โดย',
    unequipped: 'ไม่ได้สวมใส่',
    locked: 'ล็อกอยู่',
    unlocked: 'ไม่ได้ล็อก',
    equip: 'สวมใส่',
    replace: 'แทนที่',
    unequip: 'ถอดออก',
    transfer: 'ย้ายอุปกรณ์',
    compare: 'เปรียบเทียบ',
    enhance: 'เสริมพลัง',
    lock: 'ล็อก',
    unlock: 'ปลดล็อก',
    sell: 'ขาย',
    unsellableSecret: 'ระดับ SECRET ขายไม่ได้',
    unsellableExclusive: 'อุปกรณ์เฉพาะตัวขายไม่ได้',
    unsellableLocked: 'ต้องปลดล็อกก่อนขาย',
    unsellableEquipped: 'ต้องถอดออกก่อนขาย',
    itemComparison: 'เทียบอุปกรณ์',
    setBonusImpact: 'ผลกระทบโบนัสเซ็ต',
    buildComparison: 'เทียบค่าสถานะคาดการณ์',
    current: 'ปัจจุบัน',
    projected: 'คาดการณ์',
    diff: 'ผลต่าง',
    activated: 'เปิดใช้งาน',
    deactivated: 'ถูกปิด',
    retained: 'คงอยู่',
    incomplete: 'ไม่ครบเซ็ต',
    noBuildChange: 'ค่าสถานะไม่เปลี่ยนแปลง',
    cancel: 'ยกเลิก',
    confirm: 'ยืนยัน',
    close: 'ปิด',
    skip: 'ข้าม',
    apply: 'ใช้งาน',
    transferTitle: 'ยืนยันการย้ายอุปกรณ์',
    transferSource: 'จาก',
    transferTarget: 'ไปยัง',
    transferDisplaced: 'ถูกแทนที่ (กลับเข้าคลัง)',
    sellTitle: 'ยืนยันการขาย',
    sellCount: 'จำนวนชิ้น',
    goldProceeds: 'Gold ที่ได้รับ',
    recoveredExpCredit: 'EXP Credit ที่คืน (50%)',
    sellNoGoldRefundNote: 'ไม่คืน Gold ที่ใช้เสริมพลัง',
    expandTitle: 'ขยายคลังอุปกรณ์',
    expandCost: 'ใช้ Gold',
    expandGain: 'เพิ่มช่อง',
    expandRemaining: 'สิทธิ์ขยายที่เหลือ',
    insufficientGold: 'Gold ไม่เพียงพอ',
    enhanceTitle: 'เสริมพลังอุปกรณ์',
    modeManual: 'เลือกเอง',
    modeAuto: 'อัตโนมัติ',
    modeMax: 'สูงสุด',
    resetSelection: 'รีเซ็ต',
    targetLevel: 'เลเวลเป้าหมาย',
    owned: 'ที่มี',
    selected: 'เลือก',
    consumed: 'ใช้จริง',
    unused: 'คงเหลือ',
    acceptedExp: 'EXP ที่รับ',
    refundedCredit: 'EXP Credit คืน',
    goldCost: 'ค่า Gold',
    milestones: 'ไมล์สโตน',
    newUnlocks: 'ปลดใหม่',
    existingUpgrades: 'อัปเกรด',
    maxLevelReached: 'เลเวลสูงสุด (+15)',
    enhancementResult: 'เสริมพลังสำเร็จ',
    noMilestonesCrossed: 'ไม่ข้ามไมล์สโตนค่าสถานะรอง',
    previewNoRngNote: 'ชนิดและคุณภาพสุ่มจะเกิดขึ้นเมื่อกดยืนยันเท่านั้น',
    enhancing: 'กำลังดำเนินการ...',
    doubleTwoPiece: 'เซ็ต 2 ชิ้นคู่',
    mixedTwoPiece: 'เซ็ต 2 ชิ้นผสม',
    activeFourPiece: 'เซ็ต 4 ชิ้นทำงาน',
    rollSourceInitial: 'เริ่มต้น',
    rollSourceMilestone: 'ไมล์สโตน',
    invalidSelection: 'อุปกรณ์ที่เลือกไม่อยู่ในคลังแล้ว',
    missingAsset: 'ไม่มีไอคอน',
  },
});
