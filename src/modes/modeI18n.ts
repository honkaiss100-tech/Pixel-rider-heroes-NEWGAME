/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Bilingual EN/TH copy for Game Mode selection, Dungeon destination cards,
 * and Dungeon detail presentation.
 */

import type { Language } from '../i18n';
import type { DungeonDifficultyId } from '../progression/equipmentDatabase';

export const DIFFICULTY_LABELS: Readonly<
  Record<DungeonDifficultyId, Readonly<{ en: string; th: string }>>
> = Object.freeze({
  EASY: { en: 'Easy', th: 'ง่าย' },
  NORMAL: { en: 'Normal', th: 'ปกติ' },
  HARD: { en: 'Hard', th: 'ยาก' },
  EXPERT: { en: 'Expert', th: 'ผู้เชี่ยวชาญ' },
  MASTER: { en: 'Master', th: 'มาสเตอร์' },
});

export interface ModeUiText {
  readonly back: string;
  readonly home: string;
  readonly scrollLeft: string;
  readonly scrollRight: string;
  readonly gameModesTitle: string;
  readonly gameModesSubtitle: string;
  readonly dungeonsTitle: string;
  readonly dungeonsSubtitle: string;
  readonly selectDestination: string;
  readonly open: string;
  readonly enter: string;
  readonly viewDetails: string;
  readonly locked: string;
  readonly comingSoon: string;
  readonly available: string;
  readonly activeCount: string;
  readonly modeAdventureTitle: string;
  readonly modeAdventureDesc: string;
  readonly modeAdventureStatus: string;
  readonly modeDungeonTitle: string;
  readonly modeDungeonDesc: string;
  readonly modeDungeonStatus: string;
  readonly modeTeamTitle: string;
  readonly modeTeamDesc: string;
  readonly modeTeamStatus: string;
  readonly modeSkillTitle: string;
  readonly modeSkillDesc: string;
  readonly modeSkillStatus: string;
  readonly modeArenaTitle: string;
  readonly modeArenaDesc: string;
  readonly modeArenaStatus: string;
  readonly equipmentDungeonType: string;
  readonly materialDungeonType: string;
  readonly possibleRewards: string;
  readonly setBonuses: string;
  readonly unlockedProgress: string;
  readonly clearedProgress: string;
  readonly notUnlockedYet: string;
  readonly unlockViaAdventure: string;
  readonly unlockPreviousClear: string;
  readonly recommendedLevel: string;
  readonly staminaCost: string;
  readonly equipmentDrops: string;
  readonly goldReward: string;
  readonly dropRates: string;
  readonly expectedExp: string;
  readonly masterChance: string;
  readonly guaranteedStones: string;
  readonly pieceUnit: string;
  readonly twoPiece: string;
  readonly fourPiece: string;
  readonly targetSetTitle: string;
  readonly targetSetHint: string;
  readonly noTargetSet: string;
  readonly targetRateLabel: string;
  readonly masterPityTitle: string;
  readonly masterPityHint: string;
  readonly secretNote: string;
  readonly teamPrep: string;
  readonly startBattleUnavailable: string;
  readonly missingCombatDep: string;
  readonly missingStaminaDep: string;
  readonly missingStoneIconsNote: string;
  readonly dungeonCountLabel: string;
  readonly difficultyLabel: string;
  readonly previewNote: string;
  readonly fallbackArt: string;
  readonly noExpCreditDropNote: string;
  readonly adventureTitle: string;
  readonly adventureSubtitle: string;
  readonly chapterClearedBadge: string;
  readonly stageClearedBadge: string;
  readonly stageUnlockedBadge: string;
  readonly stageLockedBadge: string;
  readonly stageUnavailableBadge: string;
  readonly wavesLabel: string;
  readonly waveSingularLabel: string;
  readonly bossBadge: string;
  readonly miniBossBadge: string;
  readonly chapterBossBadge: string;
  readonly encounterNormal: string;
  readonly encounterElite: string;
  readonly encounterMiniBoss: string;
  readonly encounterPreBoss: string;
  readonly encounterChapterBoss: string;
  readonly difficultyTargetLabel: string;
  readonly teamSizeLabel: string;
  readonly prereqPrefix: string;
  readonly rewardsUnconfiguredNote: string;
  readonly rewardsSectionTitle: string;
  readonly chapterProgressLabel: string;
  readonly prepareTeamCta: string;
  readonly difficultyLockedNote: string;
  readonly unlocksDungeonsNote: string;
  readonly chapterCompleteNote: string;
}

export const MODE_UI_TEXT: Readonly<Record<Language, ModeUiText>> = Object.freeze({
  en: {
    back: 'Back',
    home: 'Home',
    scrollLeft: 'Scroll left',
    scrollRight: 'Scroll right',
    gameModesTitle: 'Game Modes',
    gameModesSubtitle: 'Select an operation destination',
    dungeonsTitle: 'Resource Dungeons',
    dungeonsSubtitle: 'Equipment & Enhancement Material facilities',
    selectDestination: 'Select',
    open: 'Open',
    enter: 'Enter',
    viewDetails: 'View Details',
    locked: 'Locked',
    comingSoon: 'Coming Soon',
    available: 'Available',
    activeCount: 'unlocked',
    modeAdventureTitle: 'Adventure',
    modeAdventureDesc: 'Story stages and pre-battle team deployment.',
    modeAdventureStatus: 'Pre-battle ready',
    modeDungeonTitle: 'Resource Dungeons',
    modeDungeonDesc: 'Five specialized facilities for Equipment Sets and Enhancement Stones.',
    modeDungeonStatus: '5 Facilities',
    modeTeamTitle: 'Team Formation',
    modeTeamDesc: 'Configure Rider squads, leader order, and skill reservations.',
    modeTeamStatus: 'Available',
    modeSkillTitle: 'Skill Training',
    modeSkillDesc: 'Dedicated material stages for Rider Skill Manuals.',
    modeSkillStatus: 'Not yet implemented',
    modeArenaTitle: 'Tactical Arena',
    modeArenaDesc: 'Competitive squad battles reserved for a future update.',
    modeArenaStatus: 'Future phase',
    equipmentDungeonType: 'Equipment Dungeon',
    materialDungeonType: 'Material Dungeon',
    possibleRewards: 'Possible Rewards',
    setBonuses: 'Equipment Sets',
    unlockedProgress: 'Unlocked',
    clearedProgress: 'Cleared',
    notUnlockedYet: 'Locked',
    unlockViaAdventure: 'Unlocks via Adventure progression',
    unlockPreviousClear: 'Clear previous difficulty to unlock',
    recommendedLevel: 'Recommended Level',
    staminaCost: 'Stamina Cost',
    equipmentDrops: 'Equipment Drops',
    goldReward: 'Gold Reward',
    dropRates: 'Base Rarity Drop Rates',
    expectedExp: 'Expected EXP',
    masterChance: 'Master Stone Chance',
    guaranteedStones: 'Guaranteed Stones',
    pieceUnit: 'pc',
    twoPiece: '2-Piece',
    fourPiece: '4-Piece',
    targetSetTitle: 'Master Target Set',
    targetSetHint: 'Preview selection for Master runs (60% target / 20% each other set).',
    noTargetSet: 'Balanced (33.3% each)',
    targetRateLabel: '60% Rate',
    masterPityTitle: 'Shared Master UR Pity',
    masterPityHint: 'Shared across all 4 Equipment Dungeons. Guaranteed UR on the 20th eligible drop after 19 consecutive SSR drops.',
    secretNote: 'SECRET (0.1%) rolls independently and is never suppressed by UR Pity.',
    teamPrep: 'Prepare Team',
    startBattleUnavailable: 'Battle Entry Unavailable',
    missingCombatDep: 'Dungeon combat encounters are not implemented yet.',
    missingStaminaDep: 'Global Stamina system is not connected yet.',
    missingStoneIconsNote: 'Using fallback pixel icons until Enhancement Stone PNGs are added.',
    dungeonCountLabel: '5 Dungeons',
    difficultyLabel: 'Difficulty',
    previewNote: 'Read-only data from authoritative dungeon definitions',
    fallbackArt: 'Environment preview unavailable',
    noExpCreditDropNote: 'Enhancement Stones only — no Equipment, Gold, Rider EXP, or EXP Credit.',
    adventureTitle: 'Adventure Campaign',
    adventureSubtitle: 'Select a chapter stage and prepare your squad',
    chapterClearedBadge: 'Chapter Cleared',
    stageClearedBadge: 'Cleared',
    stageUnlockedBadge: 'Ready',
    stageLockedBadge: 'Locked',
    stageUnavailableBadge: 'Unavailable',
    wavesLabel: 'Waves',
    waveSingularLabel: 'Wave',
    bossBadge: 'BOSS',
    miniBossBadge: 'MINI BOSS',
    chapterBossBadge: 'CHAPTER BOSS',
    encounterNormal: 'Normal',
    encounterElite: 'Elite',
    encounterMiniBoss: 'Mini Boss',
    encounterPreBoss: 'Pre-Boss',
    encounterChapterBoss: 'Chapter Boss',
    difficultyTargetLabel: 'Difficulty',
    teamSizeLabel: 'Squad',
    prereqPrefix: 'Clear first:',
    rewardsUnconfiguredNote: 'Gold / EXP / item drop table not configured yet.',
    rewardsSectionTitle: 'Stage Rewards',
    chapterProgressLabel: 'Cleared',
    prepareTeamCta: 'Prepare Team',
    difficultyLockedNote: 'Not configured yet',
    unlocksDungeonsNote: 'First clear unlocks Resource Dungeons (EASY).',
    chapterCompleteNote: 'All Chapter 01 stages cleared.',
  },
  th: {
    back: 'ย้อนกลับ',
    home: 'หน้าหลัก',
    scrollLeft: 'เลื่อนซ้าย',
    scrollRight: 'เลื่อนขวา',
    gameModesTitle: 'โหมดเกม',
    gameModesSubtitle: 'เลือกสถานที่ปฏิบัติการ',
    dungeonsTitle: 'ดันเจี้ยนทรัพยากร',
    dungeonsSubtitle: 'สถานที่ฟาร์มอุปกรณ์และหินเสริมพลัง',
    selectDestination: 'เลือก',
    open: 'เปิด',
    enter: 'เข้าสู่พื้นที่',
    viewDetails: 'ดูรายละเอียด',
    locked: 'ล็อกอยู่',
    comingSoon: 'เร็วๆ นี้',
    available: 'เปิดใช้งาน',
    activeCount: 'ปลดล็อก',
    modeAdventureTitle: 'ผจญภัย',
    modeAdventureDesc: 'ด่านเนื้อเรื่องและการเตรียมทีมก่อนออกรบ',
    modeAdventureStatus: 'พร้อมเตรียมทีม',
    modeDungeonTitle: 'ดันเจี้ยนทรัพยากร',
    modeDungeonDesc: '5 สถานที่เฉพาะทางสำหรับเซ็ตอุปกรณ์และหินเสริมพลัง',
    modeDungeonStatus: '5 ดันเจี้ยน',
    modeTeamTitle: 'จัดทีม',
    modeTeamDesc: 'จัดตำแหน่งไรเดอร์ ลำดับทีม และการจองสกิล',
    modeTeamStatus: 'เปิดใช้งาน',
    modeSkillTitle: 'ฝึกฝนสกิล',
    modeSkillDesc: 'ด่านหาวัตถุดิบคู่มือสกิลสำหรับไรเดอร์',
    modeSkillStatus: 'ยังไม่เปิดใช้งาน',
    modeArenaTitle: 'อารีน่ากลยุทธ์',
    modeArenaDesc: 'โหมดต่อสู้จัดอันดับที่สงวนไว้สำหรับเฟสถัดไป',
    modeArenaStatus: 'เฟสอนาคต',
    equipmentDungeonType: 'ดันเจี้ยนอุปกรณ์',
    materialDungeonType: 'ดันเจี้ยนวัตถุดิบ',
    possibleRewards: 'รางวัลที่อาจได้รับ',
    setBonuses: 'เซ็ตอุปกรณ์',
    unlockedProgress: 'ปลดล็อก',
    clearedProgress: 'ผ่านแล้ว',
    notUnlockedYet: 'ล็อกอยู่',
    unlockViaAdventure: 'ปลดล็อกผ่านความคืบหน้าโหมดผจญภัย',
    unlockPreviousClear: 'ผ่านระดับก่อนหน้าเพื่อปลดล็อก',
    recommendedLevel: 'เลเวลแนะนำ',
    staminaCost: 'ใช้พลังงาน (Stamina)',
    equipmentDrops: 'จำนวนอุปกรณ์',
    goldReward: 'รางวัล Gold',
    dropRates: 'อัตราการดรอประดับพื้นฐาน',
    expectedExp: 'EXP เฉลี่ยที่คาดหวัง',
    masterChance: 'โอกาสได้ Master Stone',
    guaranteedStones: 'หินที่การันตี',
    pieceUnit: 'ชิ้น',
    twoPiece: '2 ชิ้น',
    fourPiece: '4 ชิ้น',
    targetSetTitle: 'เลือกเซ็ตเป้าหมาย (Master)',
    targetSetHint: 'ตัวอย่างการเลือกสำหรับระดับ Master (เป้าหมาย 60% / เซ็ตอื่นอย่างละ 20%)',
    noTargetSet: 'สมดุล (อย่างละ 33.3%)',
    targetRateLabel: 'โอกาส 60%',
    masterPityTitle: 'การันตี UR ร่วม (Master)',
    masterPityHint: 'นับรวมทั้ง 4 ดันเจี้ยนอุปกรณ์ การันตี UR ในชิ้นที่ 20 หลังได้ SSR ต่อเนื่อง 19 ครั้ง',
    secretNote: 'ระดับ SECRET (0.1%) สุ่มแยกอิสระและไม่ถูกทับด้วยการันตี UR',
    teamPrep: 'เตรียมทีม',
    startBattleUnavailable: 'ยังไม่เปิดให้เข้าต่อสู้',
    missingCombatDep: 'ยังไม่ได้พัฒนาระบบการต่อสู้ของดันเจี้ยน',
    missingStaminaDep: 'ยังไม่ได้เชื่อมต่อระบบ Stamina ส่วนกลาง',
    missingStoneIconsNote: 'แสดงไอคอนพิกเซลสำรองจนกว่าจะเพิ่มไฟล์ PNG หินเสริมพลัง',
    dungeonCountLabel: '5 ดันเจี้ยน',
    difficultyLabel: 'ระดับความยาก',
    previewNote: 'ข้อมูลอ่านอย่างเดียวจากฐานข้อมูลดันเจี้ยนหลัก',
    fallbackArt: 'ไม่พบภาพพื้นหลัง',
    noExpCreditDropNote: 'ได้รับเฉพาะหินเสริมพลัง — ไม่มีอุปกรณ์, Gold, Rider EXP หรือ EXP Credit',
    adventureTitle: 'แคมเปญผจญภัย',
    adventureSubtitle: 'เลือกด่านในบทและเตรียมทีมก่อนเข้าสู่การต่อสู้',
    chapterClearedBadge: 'ผ่านทั้งบทแล้ว',
    stageClearedBadge: 'ผ่านแล้ว',
    stageUnlockedBadge: 'พร้อมรบ',
    stageLockedBadge: 'ล็อกอยู่',
    stageUnavailableBadge: 'ยังไม่เปิด',
    wavesLabel: 'ระลอก',
    waveSingularLabel: 'ระลอก',
    bossBadge: 'BOSS',
    miniBossBadge: 'MINI BOSS',
    chapterBossBadge: 'CHAPTER BOSS',
    encounterNormal: 'ปกติ',
    encounterElite: 'ชั้นยอด',
    encounterMiniBoss: 'มินิบอส',
    encounterPreBoss: 'ก่อนบอส',
    encounterChapterBoss: 'บอสประจำบท',
    difficultyTargetLabel: 'ความยาก',
    teamSizeLabel: 'ขนาดทีม',
    prereqPrefix: 'ต้องผ่านด่าน:',
    rewardsUnconfiguredNote: 'ยังไม่ได้ตั้งค่ารางวัล Gold / EXP / ไอเทมสำหรับด่านนี้',
    rewardsSectionTitle: 'รางวัลด่าน',
    chapterProgressLabel: 'ผ่านแล้ว',
    prepareTeamCta: 'เตรียมทีม',
    difficultyLockedNote: 'ยังไม่เปิดใช้งาน',
    unlocksDungeonsNote: 'ผ่านครั้งแรกปลดล็อกดันเจี้ยนทรัพยากร (EASY)',
    chapterCompleteNote: 'ผ่านครบทุกด่านในบทที่ 01 แล้ว',
  },
});
