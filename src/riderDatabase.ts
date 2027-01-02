/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Centralized Rider Database (Phase 03.1)
 *
 * Single authoritative source of truth for:
 *  - 5 Primary Elements & configurable advantage matrix
 *  - 3 Provisional Rider Classes (DPS / TANK / SUPPORT)
 *  - Core & Advanced Stat definitions (consistent internal units)
 *  - Immutable definitions for all 20 Heisei Kamen Riders
 *  - Mutable player-owned progression record schema (kept strictly separate)
 *  - Safe backward-compatible ID & skill-key migration for existing saves
 */

import {
  BATCH_01_SKILL_IDS,
  BATCH_02_SKILL_IDS,
  BATCH_03_SKILL_IDS,
  BATCH_04_SKILL_IDS,
  getSkillById,
} from './skillDatabase';
import type { SkillDefinition, SkillSlotKey } from './skillDatabase';
import {
  ATTRIBUTES,
  ATTRIBUTE_ADVANTAGE_CONFIG,
  ATTRIBUTE_ADVANTAGE_MATRIX,
  ATTRIBUTE_MULTIPLIERS,
  ATTRIBUTE_ORDER,
  ATTRIBUTE_TO_LEGACY_ELEMENT,
  LEGACY_ELEMENT_TO_ATTRIBUTE,
  getAttributeColor,
  getAttributeDisplayName,
  getAttributeMultiplier,
  isLegacyElementId,
  isValidAttribute,
  isValidAttributeOrLegacyElement,
  migrateAttributeFilter,
  migrateLegacyAttributeValue,
} from './attributeSystem';
import type {
  AttributeDefinition,
  AttributeMigrationOutcome,
  LegacyElementId,
  RiderAttribute,
} from './attributeSystem';

export {
  ATTRIBUTES,
  ATTRIBUTE_ADVANTAGE_CONFIG,
  ATTRIBUTE_ADVANTAGE_MATRIX,
  ATTRIBUTE_MULTIPLIERS,
  ATTRIBUTE_ORDER,
  ATTRIBUTE_TO_LEGACY_ELEMENT,
  LEGACY_ELEMENT_TO_ATTRIBUTE,
  getAttributeColor,
  getAttributeDisplayName,
  getAttributeMultiplier,
  isLegacyElementId,
  isValidAttribute,
  isValidAttributeOrLegacyElement,
  migrateAttributeFilter,
  migrateLegacyAttributeValue,
};
export type {
  AttributeDefinition,
  AttributeMigrationOutcome,
  LegacyElementId,
  RiderAttribute,
};

/** Compatibility alias: ElementId now resolves to the official RiderAttribute union. */
export type ElementId = RiderAttribute;
export type RiderClassId = 'DPS' | 'TANK' | 'SUPPORT';
export type RarityId = 'SECRET' | 'UR' | 'SSR' | 'SR' | 'R';
export type RarityEffectKey =
  | 'prismatic_cosmic'
  | 'crimson_flame'
  | 'golden_radiance'
  | 'violet_pulse'
  | 'steel_shine';
export type OwnershipStatus = 'OWNED' | 'UNOWNED';

export interface RarityMetadata {
  readonly id: RarityId;
  readonly displayName: string;
  readonly themeLabel: string;
  readonly sortPriority: number;
  readonly primaryColor: string;
  readonly secondaryColor: string;
  readonly accentColor: string;
  readonly shadowColor: string;
  readonly highlightColor: string;
  readonly frameAsset: string | null;
  readonly emblemAsset: string | null;
  readonly effectKey: RarityEffectKey;
  /** Relative visual complexity indicator (NOT summon rate or power multiplier) */
  readonly animationIntensity: number;
  readonly description: string;
}

/** Compatibility alias pointing to the official AttributeDefinition metadata. */
export type ElementMetadata = AttributeDefinition;

export interface RiderClassMetadata {
  readonly id: RiderClassId;
  readonly displayName: string;
  readonly role: string;
  readonly focus: readonly string[];
  readonly iconKey: 'pixel_crossed_swords' | 'pixel_shield' | 'pixel_support_cross';
  readonly description: string;
}

/**
 * Stat internal unit contract:
 *  - Flat integer values: hp, attack, defense, speed
 *  - Percentage-point numbers (NOT 0..1 decimals): criticalRate (e.g. 15 = 15%),
 *    criticalDamage (e.g. 150 = 150%), effectHitRate, effectResistance,
 *    blockRate, healingBonus
 *  - Energy Recovery has been removed under the revised cooldown-only combat rules.
 */
export interface RiderStats {
  readonly hp: number;
  readonly attack: number;
  readonly defense: number;
  readonly speed: number;
  readonly criticalRate: number;
  readonly criticalDamage: number;
  readonly effectHitRate: number;
  readonly effectResistance: number;
  readonly blockRate: number;
  readonly healingBonus: number;
}

export type RiderStatKey = keyof RiderStats;

export interface StatMetadata {
  readonly key: RiderStatKey;
  readonly label: string;
  readonly shortLabel: string;
  readonly category: 'CORE' | 'ADVANCED';
  readonly unit: 'FLAT' | 'PERCENT_POINTS';
}

export interface RiderStatGrowth {
  readonly hpGrowth: number;
  readonly attackGrowth: number;
  readonly defenseGrowth: number;
  readonly speedGrowth: number;
}

/**
 * Exactly four skill slots per Rider (Phase 03.4.1).
 * The former second Active Skill slot has been removed.
 */
export interface RiderSkillReferences {
  readonly basicAttack: string | null;
  readonly activeSkill: string | null;
  readonly ultimateSkill: string | null;
  readonly passiveSkill: string | null;
}

export type BattleAnimationState =
  | 'idle'
  | 'run'
  | 'basicAttack'
  | 'activeSkill'
  | 'ultimate'
  | 'hit'
  | 'guard'
  | 'defeat'
  | 'victory';

export type BattleFacingDirection = 'right' | 'left';

export interface BattleSpriteBounds {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface BattleSpriteMetadata {
  readonly assetPath: string;
  readonly width: number;
  readonly height: number;
  readonly nativeReferenceWidth: number;
  readonly nativeReferenceHeight: number;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly baselineY: number;
  readonly contentBounds: BattleSpriteBounds;
  readonly facing: BattleFacingDirection;
  readonly view: 'three-quarter';
  readonly style: 'battle-chibi';
  readonly frameCount: number;
  readonly animated: boolean;
  readonly mirrorAllowed: boolean;
  readonly sourceNotes: string;
}

export type BattleSpriteAnimationMap = Readonly<
  Partial<Record<BattleAnimationState, BattleSpriteMetadata>>
>;

export interface RiderAssetReferences {
  /** Transparent non-chibi Full Art PNG/WebP for Home Lobby & Character Details */
  readonly fullArt: string | null;
  /** Consistent portrait card art for Collection, Selection, Team Formation */
  readonly portrait: string | null;
  /** Transparent Chibi Pixel Art battle idle sprite path reserved for future Combat */
  readonly battleSprite: string | null;
  /** Extensible per-animation Battle Chibi sprite metadata (only 'idle' active in Phase 03.4.2-B) */
  readonly battleSprites?: BattleSpriteAnimationMap;
  /** Optional skill icon references keyed by skill slot */
  readonly skillIcons: Readonly<Record<string, string | null>>;
  /** Iconic series location background asset path */
  readonly lobbyBackground: string | null;
  /** Native metadata for layout preservation */
  readonly fullArtWidth: number | null;
  readonly fullArtHeight: number | null;
}

export interface RiderFutureConfigReferences {
  readonly equipment: string | null;
  readonly crest: string | null;
  readonly potential: string | null;
  readonly alternateForms: readonly string[];
}

export interface RiderDefinition {
  // Identity
  readonly id: string;
  readonly name: string;
  readonly fullName: string;
  readonly era: 'HEISEI';
  readonly eraIndex: number;
  readonly series: string;
  readonly baseForm: string;
  readonly description: string;
  /** Optional character title & combat identity (Phase 03.4.2+) */
  readonly title?: string;
  readonly combatIdentity?: string;
  // Classification
  /** Official Phase 03.4.2-C Rider Attribute (authoritative). */
  readonly attribute: RiderAttribute;
  /** Compatibility alias synchronized with `attribute`. */
  readonly element: RiderAttribute;
  readonly class: RiderClassId;
  /** Provisional / unassigned until permanent rarity assignments are confirmed */
  readonly rarity: RarityId | null;
  // Base Stats & Growth (provisional centralized defaults in Phase 03.1)
  readonly baseStats: RiderStats;
  readonly statGrowth: RiderStatGrowth;
  readonly isTemporaryBalance: boolean;
  // Future References
  readonly skills: RiderSkillReferences;
  readonly assets: RiderAssetReferences;
  readonly futureConfig: RiderFutureConfigReferences;
  // Metadata helpers for future UI contracts
  readonly locationId: string;
  readonly locationName: string;
  readonly isStarterRider: boolean;
}

// =============================================================================
// HYBRID FORM SYSTEM — CORE DATA FOUNDATION (PHASE 03.3)
// =============================================================================

export type FormType = 'BASE_FORM' | 'UNLOCKABLE_FORM' | 'INDEPENDENT_VARIANT';

export type FormAvailabilityStatus =
  | 'AVAILABLE'
  | 'COMING_SOON'
  | 'LOCKED'
  | 'UNLOCKED'
  | 'EQUIPPED';

/**
 * Lightweight Form definition referencing parentRiderId by stable ID.
 *  - BASE_FORM: Primary canonical form of an existing Rider.
 *  - UNLOCKABLE_FORM: Shares parent Rider ownership, level, XP, rarity, equipment,
 *    crest, and potential. Overrides are optional (null inherits parent).
 *  - INDEPENDENT_VARIANT: Separate collectible Rider entry linked via
 *    independentRiderId with its own ownership and progression record.
 */
export interface RiderFormDefinition {
  readonly formId: string;
  readonly parentRiderId: string;
  readonly formName: string;
  readonly formType: FormType;
  readonly description: string;
  /** Official Hybrid Form Attribute override (null inherits parent Rider's Attribute). */
  readonly attributeOverride: RiderAttribute | null;
  /** Compatibility alias synchronized with `attributeOverride`. */
  readonly elementOverride: RiderAttribute | null;
  readonly classOverride: RiderClassId | null;
  readonly statOverrides: Partial<RiderStats> | null;
  readonly skillReferences: Partial<RiderSkillReferences> | null;
  readonly assetReferences: Partial<RiderAssetReferences> | null;
  readonly unlockRequirement: string | null;
  readonly independentRiderId: string | null;
  readonly availabilityStatus: FormAvailabilityStatus;
}

/**
 * Mutable per-player progression state.
 * Kept strictly separate from immutable RiderDefinition records.
 */
export interface PlayerRiderRecord {
  riderId: string;
  ownershipStatus: OwnershipStatus;
  level: number;
  /** Authoritative EXP within the current level (Phase 03.5.1). */
  currentExp: number;
  /** Authoritative Rider Limit Break stage 0..4 (Phase 03.5.1). */
  limitBreakStage: number;
  /** Pending Battle EXP earned at a temporary Level Cap (zero-Gold on unlock). */
  pendingBattleExp: number;
  /** @deprecated Legacy v1 save read-compat only — omitted after migration. */
  experience?: number;
  /** @deprecated Legacy v1 save read-compat only — omitted after migration. */
  ascensionStage?: number;
  /** Player's current upgraded Rarity (Phase 03.5.3-A). Immutable Original Rarity stays in RIDER_DATABASE. */
  currentRarity?: RarityId | null;
  /** Authoritative Star Enhancement level 0..5 (Phase 03.5.3-B). Derived bonuses are never stored here. */
  starLevel?: number;
  skillLevels?: Partial<Record<keyof RiderSkillReferences, number>>;
  equipmentReferences?: Readonly<Record<string, string | null>>;
  /** Recoverable record of any legacy retired Exclusive Equipment slot references. */
  retiredExclusiveEquipmentRefs?: string[];
  crestReferences?: Readonly<Record<string, string | null>>;
  potentialProgress?: Readonly<Record<string, number>>;
  unlockedForms?: string[];
}

export interface PlayerRosterSaveData {
  version: number;
  starterRiderId: string;
  ownedRiders: Record<string, PlayerRiderRecord>;
}

/** Shared lightweight fallback marker for missing artwork (never Base64 or broken URLs) */
export const MISSING_ARTWORK_FALLBACK = '/assets/aistudio/IMG_2827_68b68638.png';
export const RIDER_SAVE_STORAGE_KEY = 'prh_roster_save_v1';

// =============================================================================
// FIVE OFFICIAL RIDER ATTRIBUTES (COMPATIBILITY RE-EXPORTS)
// =============================================================================

/** @deprecated Use ATTRIBUTES from attributeSystem.ts */
export const ELEMENTS: Readonly<Record<RiderAttribute, AttributeDefinition>> = ATTRIBUTES;

/** @deprecated Use ATTRIBUTE_ORDER from attributeSystem.ts */
export const ELEMENT_ORDER: readonly RiderAttribute[] = ATTRIBUTE_ORDER;

/** @deprecated Use ATTRIBUTE_ADVANTAGE_CONFIG from attributeSystem.ts */
export const ELEMENT_ADVANTAGE_CONFIG = ATTRIBUTE_ADVANTAGE_CONFIG;

/** @deprecated Use getAttributeMultiplier from attributeSystem.ts */
export function getProvisionalElementMultiplier(
  attacker: RiderAttribute,
  defender: RiderAttribute
): number {
  return getAttributeMultiplier(attacker, defender);
}

// =============================================================================
// THREE PROVISIONAL RIDER CLASSES
// =============================================================================

export const RIDER_CLASSES: Readonly<Record<RiderClassId, RiderClassMetadata>> = {
  DPS: {
    id: 'DPS',
    displayName: 'DPS',
    role: 'Damage Dealer',
    focus: ['Direct damage', 'Critical attacks', 'Offensive abilities', 'Finishing attacks'],
    iconKey: 'pixel_crossed_swords',
    description: 'Primary offensive specialist focused on high-impact strikes and finishers.',
  },
  TANK: {
    id: 'TANK',
    displayName: 'Tank',
    role: 'Defender',
    focus: ['Damage mitigation', 'Protection', 'Defensive abilities', 'Team survival'],
    iconKey: 'pixel_shield',
    description: 'Frontline protector built to endure hits and safeguard the squad.',
  },
  SUPPORT: {
    id: 'SUPPORT',
    displayName: 'Support',
    role: 'Team Support',
    focus: ['Healing', 'Buffs', 'Debuffs', 'Utility abilities'],
    iconKey: 'pixel_support_cross',
    description: 'Tactical ally providing healing, enhancements, debuffs, and utility.',
  },
};

export const CLASS_ORDER: readonly RiderClassId[] = ['DPS', 'TANK', 'SUPPORT'];

// =============================================================================
// FIVE-TIER RARITY SYSTEM METADATA (PHASE 03.2)
// =============================================================================

export const RARITY_ORDER: readonly RarityId[] = ['SECRET', 'UR', 'SSR', 'SR', 'R'];

/**
 * Authoritative five-tier Rarity definitions.
 * Note: animationIntensity represents relative visual complexity only —
 * NOT summon rates, combat multipliers, or character power values.
 */
export const RARITIES: Readonly<Record<RarityId, RarityMetadata>> = {
  SECRET: {
    id: 'SECRET',
    displayName: 'SECRET',
    themeLabel: 'Prismatic Cosmic',
    sortPriority: 5,
    primaryColor: '#C7B6FF',
    secondaryColor: '#A6F4EF',
    accentColor: '#F5B8DE',
    shadowColor: '#3A2E5C',
    highlightColor: '#F5E7FF',
    frameAsset: null,
    emblemAsset: null,
    effectKey: 'prismatic_cosmic',
    animationIntensity: 100,
    description: 'Iridescent rainbow and cosmic crystal frame with gentle prismatic shimmer.',
  },
  UR: {
    id: 'UR',
    displayName: 'UR',
    themeLabel: 'Crimson Flame',
    sortPriority: 4,
    primaryColor: '#B91C32',
    secondaryColor: '#EBC16B',
    accentColor: '#EF5364',
    shadowColor: '#4F0D18',
    highlightColor: '#FFE4A1',
    frameAsset: null,
    emblemAsset: null,
    effectKey: 'crimson_flame',
    animationIntensity: 80,
    description: 'Radiant crimson metallic frame with fiery gold corners and subtle embers.',
  },
  SSR: {
    id: 'SSR',
    displayName: 'SSR',
    themeLabel: 'Golden Radiance',
    sortPriority: 3,
    primaryColor: '#D4A43F',
    secondaryColor: '#F0BE59',
    accentColor: '#FFF0B2',
    shadowColor: '#76511F',
    highlightColor: '#FFF0B2',
    frameAsset: null,
    emblemAsset: null,
    effectKey: 'golden_radiance',
    animationIntensity: 60,
    description: 'Layered golden amber border with warm sunrise diagonal light sweep.',
  },
  SR: {
    id: 'SR',
    displayName: 'SR',
    themeLabel: 'Violet Pulse',
    sortPriority: 2,
    primaryColor: '#9967D5',
    secondaryColor: '#BFC7D8',
    accentColor: '#DCC9FF',
    shadowColor: '#6D3FA5',
    highlightColor: '#DCC9FF',
    frameAsset: null,
    emblemAsset: null,
    effectKey: 'violet_pulse',
    animationIntensity: 30,
    description: 'Royal purple and silver metallic frame with gentle edge pulse.',
  },
  R: {
    id: 'R',
    displayName: 'R',
    themeLabel: 'Steel Shine',
    sortPriority: 1,
    primaryColor: '#659BCD',
    secondaryColor: '#AC8564',
    accentColor: '#A8C6E4',
    shadowColor: '#294762',
    highlightColor: '#A8C6E4',
    frameAsset: null,
    emblemAsset: null,
    effectKey: 'steel_shine',
    animationIntensity: 10,
    description: 'Steel-blue metallic border with bronze corner plates and subtle sheen.',
  },
};

export function isValidRarity(value: unknown): value is RarityId {
  return typeof value === 'string' && value in RARITIES;
}

export function getRaritySortPriority(rarity: RarityId | null | undefined): number {
  if (!rarity || !isValidRarity(rarity)) {
    return 0;
  }
  return RARITIES[rarity].sortPriority;
}

export const MINIMUM_ACTIVE_RIDER_RARITY: RarityId = 'SR';
export const ACTIVE_RIDER_RARITIES: readonly RarityId[] = Object.freeze(['SR', 'SSR', 'UR']);

/**
 * Batch 04-R1 Rider rarity rebalance helper:
 * Upgrades any legacy R (or lower) Rider rarity to at least SR.
 * Preserves SR, SSR, UR, and existing SECRET verbatim.
 * Never affects Equipment rarity hierarchy.
 */
export function upgradeLegacyRiderRarity(rarity: RarityId | null | undefined): RarityId | null {
  if (!rarity || !isValidRarity(rarity)) {
    return null;
  }
  if (rarity === 'R') {
    return MINIMUM_ACTIVE_RIDER_RARITY;
  }
  return rarity;
}

/**
 * Normalizes a candidate Current Rarity against an immutable Original Rarity.
 *  - Original SECRET stays SECRET (cannot be upgraded/downgraded via normal path).
 *  - Active Rider Rarities are enforced at minimum SR (legacy R migrates to SR).
 *  - Normal Rarities (SR/SSR/UR) never downgrade below effective Original Rarity and never become SECRET.
 *  - Unassigned/invalid values safely fall back to effective Original Rarity.
 */
export function normalizeCurrentRarity(
  originalRarity: RarityId | null | undefined,
  candidateRarity: unknown
): RarityId | null {
  const effectiveOriginal = upgradeLegacyRiderRarity(originalRarity);
  if (!effectiveOriginal) {
    return null;
  }
  if (effectiveOriginal === 'SECRET') {
    return 'SECRET';
  }
  if (!isValidRarity(candidateRarity) || candidateRarity === 'SECRET') {
    return effectiveOriginal;
  }
  const effectiveCandidate = upgradeLegacyRiderRarity(candidateRarity) ?? effectiveOriginal;
  if (RARITIES[effectiveCandidate].sortPriority < RARITIES[effectiveOriginal].sortPriority) {
    return effectiveOriginal;
  }
  return effectiveCandidate;
}

/**
 * Resolves the authoritative Current Rarity for a Rider (optionally via Hybrid Form / Variant):
 *  - Owned Rider (or shared-progression parent / independent variant owner): normalized `record.currentRarity`.
 *  - Unowned Rider: immutable Original Rarity from RIDER_DATABASE.
 */
export function resolveRiderCurrentRarity(
  rider: RiderDefinition,
  roster: PlayerRosterSaveData | null | undefined,
  form?: RiderFormDefinition | null
): RarityId | null {
  const sourceRider =
    form?.formType === 'INDEPENDENT_VARIANT' &&
    form.independentRiderId &&
    RIDER_BY_ID[form.independentRiderId]
      ? RIDER_BY_ID[form.independentRiderId]
      : rider;
  const originalRarity = sourceRider.rarity;
  if (!roster || !originalRarity) {
    return originalRarity ?? null;
  }
  const progressionId =
    form?.formType === 'INDEPENDENT_VARIANT' &&
    form.independentRiderId &&
    RIDER_BY_ID[form.independentRiderId]
      ? form.independentRiderId
      : form
        ? resolveCanonicalRiderId(form.parentRiderId)
        : resolveCanonicalRiderId(rider.id);
  const record = roster.ownedRiders[progressionId];
  if (!record || record.ownershipStatus !== 'OWNED') {
    return originalRarity;
  }
  return normalizeCurrentRarity(originalRarity, record.currentRarity);
}

// =============================================================================
// STAR ENHANCEMENT LEVEL HELPERS (PHASE 03.5.3-B)
// =============================================================================

export const MIN_STAR_LEVEL = 0 as const;
export const MAX_STAR_LEVEL = 5 as const;
export const STAR_BONUS_PERCENT_PER_STAR = 3 as const;

/**
 * Safely normalizes any raw starLevel input to an integer in [0, 5].
 * Invalid, non-finite, or negative values safely default to 0.
 * Non-integer values (e.g. 2.7) are rejected to 0 when strict, or floored otherwise.
 */
export function normalizeStarLevelValue(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return MIN_STAR_LEVEL;
  }
  const floored = Math.floor(raw);
  if (floored < MIN_STAR_LEVEL) {
    return MIN_STAR_LEVEL;
  }
  if (floored > MAX_STAR_LEVEL) {
    return MAX_STAR_LEVEL;
  }
  return floored;
}

/**
 * Derives total additive Star Stat Bonus in integer percentage points (0..15).
 * Single source of truth used by both Stat Calculator and Star Enhancement config.
 */
export function getStarBonusPercent(starLevel: unknown): number {
  return normalizeStarLevelValue(starLevel) * STAR_BONUS_PERCENT_PER_STAR;
}

/**
 * Resolves the authoritative Star Level (0..5) for a Rider (optionally via Hybrid Form / Variant):
 *  - Shared-progression Forms (BASE_FORM / UNLOCKABLE_FORM) inherit the parent Rider's Star Level.
 *  - Independent Variants resolve their own linked Rider's Star Level.
 *  - Unowned Riders always resolve to 0 (no fabricated Star progression).
 */
export function resolveRiderStarLevel(
  rider: RiderDefinition,
  roster: PlayerRosterSaveData | null | undefined,
  form?: RiderFormDefinition | null
): number {
  if (!roster) {
    return MIN_STAR_LEVEL;
  }
  const progressionId =
    form?.formType === 'INDEPENDENT_VARIANT' &&
    form.independentRiderId &&
    RIDER_BY_ID[form.independentRiderId]
      ? form.independentRiderId
      : form
        ? resolveCanonicalRiderId(form.parentRiderId)
        : resolveCanonicalRiderId(rider.id);
  const record = roster.ownedRiders[progressionId];
  if (!record || record.ownershipStatus !== 'OWNED') {
    return MIN_STAR_LEVEL;
  }
  return normalizeStarLevelValue(record.starLevel);
}

// =============================================================================
// STAT SYSTEM FOUNDATION & TEMPORARY DEVELOPMENT DEFAULTS
// =============================================================================

export const STAT_METADATA: readonly StatMetadata[] = [
  { key: 'hp', label: 'HP', shortLabel: 'HP', category: 'CORE', unit: 'FLAT' },
  { key: 'attack', label: 'Attack', shortLabel: 'ATK', category: 'CORE', unit: 'FLAT' },
  { key: 'defense', label: 'Defense', shortLabel: 'DEF', category: 'CORE', unit: 'FLAT' },
  { key: 'speed', label: 'Speed', shortLabel: 'SPD', category: 'CORE', unit: 'FLAT' },
  { key: 'criticalRate', label: 'CRIT Rate', shortLabel: 'CRIT%', category: 'CORE', unit: 'PERCENT_POINTS' },
  { key: 'criticalDamage', label: 'CRIT DMG', shortLabel: 'CDMG%', category: 'CORE', unit: 'PERCENT_POINTS' },
  { key: 'effectHitRate', label: 'Effect Hit Rate', shortLabel: 'EHR%', category: 'ADVANCED', unit: 'PERCENT_POINTS' },
  { key: 'effectResistance', label: 'Effect Resistance', shortLabel: 'ERES%', category: 'ADVANCED', unit: 'PERCENT_POINTS' },
  { key: 'blockRate', label: 'Block Rate', shortLabel: 'BLK%', category: 'ADVANCED', unit: 'PERCENT_POINTS' },
  { key: 'healingBonus', label: 'Healing Bonus', shortLabel: 'HEAL%', category: 'ADVANCED', unit: 'PERCENT_POINTS' },
];

/**
 * TEMPORARY development default stats by Class.
 * Final individual Rider balance is intentionally deferred to a later phase.
 */
export const TEMPORARY_CLASS_BASE_STATS: Readonly<Record<RiderClassId, RiderStats>> = {
  DPS: {
    hp: 950,
    attack: 160,
    defense: 75,
    speed: 108,
    criticalRate: 15,
    criticalDamage: 150,
    effectHitRate: 0,
    effectResistance: 0,
    blockRate: 0,
    healingBonus: 0,
  },
  TANK: {
    hp: 1350,
    attack: 105,
    defense: 130,
    speed: 96,
    criticalRate: 8,
    criticalDamage: 140,
    effectHitRate: 10,
    effectResistance: 15,
    blockRate: 20,
    healingBonus: 0,
  },
  SUPPORT: {
    hp: 1080,
    attack: 115,
    defense: 95,
    speed: 112,
    criticalRate: 10,
    criticalDamage: 140,
    effectHitRate: 15,
    effectResistance: 10,
    blockRate: 5,
    healingBonus: 15,
  },
};

export const TEMPORARY_CLASS_STAT_GROWTH: Readonly<Record<RiderClassId, RiderStatGrowth>> = {
  DPS: { hpGrowth: 68, attackGrowth: 14, defenseGrowth: 6, speedGrowth: 1 },
  TANK: { hpGrowth: 104, attackGrowth: 9, defenseGrowth: 12, speedGrowth: 1 },
  SUPPORT: { hpGrowth: 82, attackGrowth: 10, defenseGrowth: 8, speedGrowth: 1 },
};

const EMPTY_SKILLS: RiderSkillReferences = {
  basicAttack: null,
  activeSkill: null,
  ultimateSkill: null,
  passiveSkill: null,
};

const EMPTY_FUTURE_CONFIG: RiderFutureConfigReferences = {
  equipment: null,
  crest: null,
  potential: null,
  alternateForms: [],
};

function createRider(seed: {
  id: string;
  name: string;
  fullName: string;
  eraIndex: number;
  series: string;
  baseForm: string;
  attribute: RiderAttribute;
  class: RiderClassId;
  rarity?: RarityId | null;
  baseStats?: RiderStats;
  title?: string;
  combatIdentity?: string;
  locationId: string;
  locationName: string;
  description?: string;
  skills?: Partial<RiderSkillReferences>;
  assets?: Partial<RiderAssetReferences>;
  isStarterRider?: boolean;
}): RiderDefinition {
  return {
    id: seed.id,
    name: seed.name,
    fullName: seed.fullName,
    era: 'HEISEI',
    eraIndex: seed.eraIndex,
    series: seed.series,
    baseForm: seed.baseForm,
    description: seed.description ?? '',
    title: seed.title,
    combatIdentity: seed.combatIdentity,
    attribute: seed.attribute,
    element: seed.attribute,
    class: seed.class,
    rarity: seed.rarity ?? null,
    baseStats: seed.baseStats ? { ...seed.baseStats } : { ...TEMPORARY_CLASS_BASE_STATS[seed.class] },
    statGrowth: { ...TEMPORARY_CLASS_STAT_GROWTH[seed.class] },
    isTemporaryBalance: true,
    skills: seed.skills ? { ...EMPTY_SKILLS, ...seed.skills } : EMPTY_SKILLS,
    assets: {
      fullArt: seed.assets?.fullArt ?? null,
      portrait: seed.assets?.portrait ?? null,
      battleSprite: seed.assets?.battleSprite ?? null,
      battleSprites: seed.assets?.battleSprites,
      skillIcons: seed.assets?.skillIcons ?? {},
      lobbyBackground: seed.assets?.lobbyBackground ?? null,
      fullArtWidth: seed.assets?.fullArtWidth ?? null,
      fullArtHeight: seed.assets?.fullArtHeight ?? null,
    },
    futureConfig: EMPTY_FUTURE_CONFIG,
    locationId: seed.locationId,
    locationName: seed.locationName,
    isStarterRider: seed.isStarterRider ?? false,
  };
}

// =============================================================================
// BATTLE CHIBI SPRITE STANDARD & BATCH 01 METADATA (PHASE 03.4.2-B)
// =============================================================================

export const BATTLE_ANIMATION_STATES: readonly BattleAnimationState[] = [
  'idle',
  'run',
  'basicAttack',
  'activeSkill',
  'ultimate',
  'hit',
  'guard',
  'defeat',
  'victory',
];

/**
 * Shared scale standard for all humanoid Riders (playable, rival, villain, boss).
 * Tank class, rarity tier, HP, ATK, and boss difficulty must NOT auto-scale sprites larger.
 */
export const BATTLE_SPRITE_SCALE_POLICY = {
  nativeReferenceWidth: 128,
  nativeReferenceHeight: 128,
  nativeBaselineY: 116,
  exportWidth: 512,
  exportHeight: 512,
  exportBaselineY: 464,
  anchorX: 0.5,
  anchorY: 0.90625,
  defaultFacing: 'right' as BattleFacingDirection,
  uniformHumanoidScale: true,
  bossAutoScaleEnabled: false,
  tankAutoScaleEnabled: false,
} as const;

export const BATCH_01_BATTLE_RIDER_IDS = [
  'heisei_01_kuuga',
  'heisei_02_agito',
  'heisei_03_ryuki',
  'heisei_04_faiz',
  'heisei_05_blade',
] as const;

/**
 * Verified Phase 03.4.2-B Battle Chibi idle sprite metadata.
 * Source assets were verified 1024x1024 RGBA PNGs with non-uniform HD pixel detail
 * (avg horizontal color runs 1.24px-2.80px). Retained at 512x512 lossless RGBA PNG
 * to preserve armor, compound eye, belt, and weapon clarity without destructive downscaling.
 */
export const HEISEI_BATCH_01_BATTLE_SPRITES: Readonly<
  Record<(typeof BATCH_01_BATTLE_RIDER_IDS)[number], BattleSpriteAnimationMap>
> = {
  heisei_01_kuuga: {
    idle: {
      assetPath: '/assets/riders/kuuga/mighty/battle/idle.png',
      width: 512,
      height: 512,
      nativeReferenceWidth: 128,
      nativeReferenceHeight: 128,
      anchorX: 0.5,
      anchorY: 0.90625,
      baselineY: 464,
      contentBounds: { x: 142, y: 62, width: 252, height: 403 },
      facing: 'right',
      view: 'three-quarter',
      style: 'battle-chibi',
      frameCount: 1,
      animated: false,
      mirrorAllowed: true,
      sourceNotes: 'Master reference. Processed from 1024x1024 RGBA PNG (scale 0.4452, eye->foot 322px).',
    },
  },
  heisei_02_agito: {
    idle: {
      assetPath: '/assets/riders/agito/ground/battle/idle.png',
      width: 512,
      height: 512,
      nativeReferenceWidth: 128,
      nativeReferenceHeight: 128,
      anchorX: 0.5,
      anchorY: 0.90625,
      baselineY: 464,
      contentBounds: { x: 129, y: 37, width: 271, height: 428 },
      facing: 'right',
      view: 'three-quarter',
      style: 'battle-chibi',
      frameCount: 1,
      animated: false,
      mirrorAllowed: true,
      sourceNotes: 'Processed from 1024x1024 RGBA PNG (scale 0.4507, horn clearance 37px top).',
    },
  },
  heisei_03_ryuki: {
    idle: {
      assetPath: '/assets/riders/ryuki/base/battle/idle.png',
      width: 512,
      height: 512,
      nativeReferenceWidth: 128,
      nativeReferenceHeight: 128,
      anchorX: 0.5,
      anchorY: 0.90625,
      baselineY: 464,
      contentBounds: { x: 110, y: 70, width: 312, height: 395 },
      facing: 'right',
      view: 'three-quarter',
      style: 'battle-chibi',
      frameCount: 1,
      animated: false,
      mirrorAllowed: false,
      sourceNotes: 'Asymmetric Dragvisor/Drag Saber; dedicated left-facing variant recommended later.',
    },
  },
  heisei_04_faiz: {
    idle: {
      assetPath: '/assets/riders/faiz/base/battle/idle.png',
      width: 512,
      height: 512,
      nativeReferenceWidth: 128,
      nativeReferenceHeight: 128,
      anchorX: 0.5,
      anchorY: 0.90625,
      baselineY: 464,
      contentBounds: { x: 32, y: 66, width: 348, height: 399 },
      facing: 'right',
      view: 'three-quarter',
      style: 'battle-chibi',
      frameCount: 1,
      animated: false,
      mirrorAllowed: false,
      sourceNotes: 'Asymmetric Faiz Edge & Driver belt; weapon clearance 32px left.',
    },
  },
  heisei_05_blade: {
    idle: {
      assetPath: '/assets/riders/blade/base/battle/idle.png',
      width: 512,
      height: 512,
      nativeReferenceWidth: 128,
      nativeReferenceHeight: 128,
      anchorX: 0.5,
      anchorY: 0.90625,
      baselineY: 464,
      contentBounds: { x: 134, y: 57, width: 274, height: 408 },
      facing: 'right',
      view: 'three-quarter',
      style: 'battle-chibi',
      frameCount: 1,
      animated: false,
      mirrorAllowed: false,
      sourceNotes: 'Asymmetric Blay Rouzer; dedicated left-facing variant recommended later.',
    },
  },
};

export const BATCH_02_BATTLE_RIDER_IDS = [
  'heisei_06_hibiki',
  'heisei_07_kabuto',
  'heisei_08_den_o',
  'heisei_09_kiva',
  'heisei_10_decade',
] as const;

/**
 * Verified Phase 03.4.3-C Battle Chibi idle sprite metadata.
 * Processed from 1024x1024 transparent RGBA PNGs at uniform scale 0.460 to match
 * Batch 01 proportions, pixel density, and exact foot baseline (0.5, 0.90625).
 */
export const HEISEI_BATCH_02_BATTLE_SPRITES: Readonly<
  Record<(typeof BATCH_02_BATTLE_RIDER_IDS)[number], BattleSpriteAnimationMap>
> = {
  heisei_06_hibiki: {
    idle: {
      assetPath: '/assets/riders/hibiki/base/battle/idle.png',
      width: 512,
      height: 512,
      nativeReferenceWidth: 128,
      nativeReferenceHeight: 128,
      anchorX: 0.5,
      anchorY: 0.90625,
      baselineY: 464,
      contentBounds: { x: 103, y: 62, width: 342, height: 403 },
      facing: 'right',
      view: 'three-quarter',
      style: 'battle-chibi',
      frameCount: 1,
      animated: false,
      mirrorAllowed: false,
      sourceNotes: 'Processed from 1024x1024 RGBA PNG (scale 0.460, Ongekibou sticks; footY 464).',
    },
  },
  heisei_07_kabuto: {
    idle: {
      assetPath: '/assets/riders/kabuto/rider/battle/idle.png',
      width: 512,
      height: 512,
      nativeReferenceWidth: 128,
      nativeReferenceHeight: 128,
      anchorX: 0.5,
      anchorY: 0.90625,
      baselineY: 464,
      contentBounds: { x: 147, y: 47, width: 204, height: 418 },
      facing: 'right',
      view: 'three-quarter',
      style: 'battle-chibi',
      frameCount: 1,
      animated: false,
      mirrorAllowed: false,
      sourceNotes: 'Iconic upward-pointing Rider Form pose; scale 0.460, footY 464.',
    },
  },
  heisei_08_den_o: {
    idle: {
      assetPath: '/assets/riders/den_o/sword/battle/idle.png',
      width: 512,
      height: 512,
      nativeReferenceWidth: 128,
      nativeReferenceHeight: 128,
      anchorX: 0.5,
      anchorY: 0.90625,
      baselineY: 464,
      contentBounds: { x: 101, y: 52, width: 298, height: 413 },
      facing: 'right',
      view: 'three-quarter',
      style: 'battle-chibi',
      frameCount: 1,
      animated: false,
      mirrorAllowed: false,
      sourceNotes: 'Asymmetric DenGasher Sword Mode; scale 0.460, footY 464.',
    },
  },
  heisei_09_kiva: {
    idle: {
      assetPath: '/assets/riders/kiva/kiva/battle/idle.png',
      width: 512,
      height: 512,
      nativeReferenceWidth: 128,
      nativeReferenceHeight: 128,
      anchorX: 0.5,
      anchorY: 0.90625,
      baselineY: 464,
      contentBounds: { x: 73, y: 62, width: 363, height: 403 },
      facing: 'right',
      view: 'three-quarter',
      style: 'battle-chibi',
      frameCount: 1,
      animated: false,
      mirrorAllowed: false,
      sourceNotes: 'Asymmetric Hell’s Gate leg chain & Kivat belt; scale 0.460, footY 464.',
    },
  },
  heisei_10_decade: {
    idle: {
      assetPath: '/assets/riders/decade/base/battle/idle.png',
      width: 512,
      height: 512,
      nativeReferenceWidth: 128,
      nativeReferenceHeight: 128,
      anchorX: 0.5,
      anchorY: 0.90625,
      baselineY: 464,
      contentBounds: { x: 102, y: 57, width: 284, height: 408 },
      facing: 'right',
      view: 'three-quarter',
      style: 'battle-chibi',
      frameCount: 1,
      animated: false,
      mirrorAllowed: false,
      sourceNotes: 'Asymmetric Ride Booker sword & Decadriver; scale 0.460, footY 464.',
    },
  },
};

export const BATCH_03_BATTLE_RIDER_IDS = [
  'heisei_11_w',
  'heisei_12_ooo',
  'heisei_13_fourze',
  'heisei_14_wizard',
  'heisei_15_gaim',
] as const;

/**
 * Verified Phase 03.4.4-C Battle Chibi idle sprite metadata.
 * Processed from individual transparent RGBA PNGs (1024x1024 for W, OOO, Fourze,
 * Wizard at scale 0.432; 512x512 for Gaim at scale 0.900) to match Batch 01/02
 * proportions, pixel clarity, and exact foot anchor (0.5, 0.90625, baselineY 464).
 */
export const HEISEI_BATCH_03_BATTLE_SPRITES: Readonly<
  Record<(typeof BATCH_03_BATTLE_RIDER_IDS)[number], BattleSpriteAnimationMap>
> = {
  heisei_11_w: {
    idle: {
      assetPath: '/assets/riders/w/cyclonejoker/battle/idle.png',
      width: 512,
      height: 512,
      nativeReferenceWidth: 128,
      nativeReferenceHeight: 128,
      anchorX: 0.5,
      anchorY: 0.90625,
      baselineY: 464,
      contentBounds: { x: 58, y: 70, width: 350, height: 395 },
      facing: 'right',
      view: 'three-quarter',
      style: 'battle-chibi',
      frameCount: 1,
      animated: false,
      mirrorAllowed: false,
      sourceNotes: 'Asymmetric CycloneJoker split armor & wind scarf; processed from 1024x1024 RGBA PNG (scale 0.432, footY 464).',
    },
  },
  heisei_12_ooo: {
    idle: {
      assetPath: '/assets/riders/ooo/tatoba/battle/idle.png',
      width: 512,
      height: 512,
      nativeReferenceWidth: 128,
      nativeReferenceHeight: 128,
      anchorX: 0.5,
      anchorY: 0.90625,
      baselineY: 464,
      contentBounds: { x: 102, y: 60, width: 336, height: 405 },
      facing: 'right',
      view: 'three-quarter',
      style: 'battle-chibi',
      frameCount: 1,
      animated: false,
      mirrorAllowed: false,
      sourceNotes: 'Updated 3/4 right-facing TaToBa model with Tora Claws & OOO Driver Core Medals; processed from IMG_3530 1024x1024 RGBA PNG (scale 0.432, footY 464).',
    },
  },
  heisei_13_fourze: {
    idle: {
      assetPath: '/assets/riders/fourze/base/battle/idle.png',
      width: 512,
      height: 512,
      nativeReferenceWidth: 128,
      nativeReferenceHeight: 128,
      anchorX: 0.5,
      anchorY: 0.90625,
      baselineY: 464,
      contentBounds: { x: 141, y: 67, width: 227, height: 398 },
      facing: 'right',
      view: 'three-quarter',
      style: 'battle-chibi',
      frameCount: 1,
      animated: false,
      mirrorAllowed: false,
      sourceNotes: 'Verified unarmed Base States (no Rocket/Drill/Shield/Astro Modules) & Fourze Driver switches; scale 0.432, footY 464.',
    },
  },
  heisei_14_wizard: {
    idle: {
      assetPath: '/assets/riders/wizard/flame/battle/idle.png',
      width: 512,
      height: 512,
      nativeReferenceWidth: 128,
      nativeReferenceHeight: 128,
      anchorX: 0.5,
      anchorY: 0.90625,
      baselineY: 464,
      contentBounds: { x: 7, y: 56, width: 376, height: 409 },
      facing: 'right',
      view: 'three-quarter',
      style: 'battle-chibi',
      frameCount: 1,
      animated: false,
      mirrorAllowed: false,
      sourceNotes: 'Asymmetric WizardSwordGun & ring hand; processed from 1024x1024 RGBA PNG (scale 0.432, footY 464).',
    },
  },
  heisei_15_gaim: {
    idle: {
      assetPath: '/assets/riders/gaim/orange/battle/idle.png',
      width: 512,
      height: 512,
      nativeReferenceWidth: 128,
      nativeReferenceHeight: 128,
      anchorX: 0.5,
      anchorY: 0.90625,
      baselineY: 464,
      contentBounds: { x: 108, y: 48, width: 268, height: 417 },
      facing: 'right',
      view: 'three-quarter',
      style: 'battle-chibi',
      frameCount: 1,
      animated: false,
      mirrorAllowed: false,
      sourceNotes: 'Asymmetric Daidaimaru, helmet horn & Sengoku Driver; processed from 512x512 RGBA PNG (scale 0.900, footY 464).',
    },
  },
};

export const BATCH_04_BATTLE_RIDER_IDS = [
  'heisei_16_drive',
  'heisei_17_ghost',
  'heisei_18_ex_aid',
  'heisei_19_build',
  'heisei_20_zi_o',
] as const;

/**
 * Verified Phase 03.4.5-C Battle Chibi idle sprite metadata.
 * Processed from individual transparent 1024x1024 RGBA PNGs (scale 0.460)
 * to match Batch 01–03 proportions, pixel clarity, and exact foot anchor
 * (0.5, 0.90625, baselineY 464).
 */
export const HEISEI_BATCH_04_BATTLE_SPRITES: Readonly<
  Record<(typeof BATCH_04_BATTLE_RIDER_IDS)[number], BattleSpriteAnimationMap>
> = {
  heisei_16_drive: {
    idle: {
      assetPath: '/assets/riders/drive/type_speed/battle/idle.png',
      width: 512,
      height: 512,
      nativeReferenceWidth: 128,
      nativeReferenceHeight: 128,
      anchorX: 0.5,
      anchorY: 0.90625,
      baselineY: 464,
      contentBounds: { x: 110, y: 61, width: 299, height: 404 },
      facing: 'right',
      view: 'three-quarter',
      style: 'battle-chibi',
      frameCount: 1,
      animated: false,
      mirrorAllowed: false,
      sourceNotes: 'Type Speed tire sash, rear spoiler, Drive Driver & Shift Car; processed from 1024x1024 RGBA PNG (scale 0.460, footY 464).',
    },
  },
  heisei_17_ghost: {
    idle: {
      assetPath: '/assets/riders/ghost/ore/battle/idle.png',
      width: 512,
      height: 512,
      nativeReferenceWidth: 128,
      nativeReferenceHeight: 128,
      anchorX: 0.5,
      anchorY: 0.90625,
      baselineY: 464,
      contentBounds: { x: 112, y: 57, width: 277, height: 408 },
      facing: 'right',
      view: 'three-quarter',
      style: 'battle-chibi',
      frameCount: 1,
      animated: false,
      mirrorAllowed: false,
      sourceNotes: 'Ore Damashii parka, Ghost Driver & Gan Gun Saber; processed from 1024x1024 RGBA PNG (scale 0.460, footY 464).',
    },
  },
  heisei_18_ex_aid: {
    idle: {
      assetPath: '/assets/riders/ex_aid/action_gamer_lv2/battle/idle.png',
      width: 512,
      height: 512,
      nativeReferenceWidth: 128,
      nativeReferenceHeight: 128,
      anchorX: 0.5,
      anchorY: 0.90625,
      baselineY: 464,
      contentBounds: { x: 61, y: 44, width: 339, height: 421 },
      facing: 'right',
      view: 'three-quarter',
      style: 'battle-chibi',
      frameCount: 1,
      animated: false,
      mirrorAllowed: false,
      sourceNotes: 'Action Gamer Level 2 visor, chest controller, Gamer Driver & Gashacon Breaker; processed from 1024x1024 RGBA PNG (scale 0.460, footY 464).',
    },
  },
  heisei_19_build: {
    idle: {
      assetPath: '/assets/riders/build/rabbittank/battle/idle.png',
      width: 512,
      height: 512,
      nativeReferenceWidth: 128,
      nativeReferenceHeight: 128,
      anchorX: 0.5,
      anchorY: 0.90625,
      baselineY: 464,
      contentBounds: { x: 80, y: 61, width: 321, height: 404 },
      facing: 'right',
      view: 'three-quarter',
      style: 'battle-chibi',
      frameCount: 1,
      animated: false,
      mirrorAllowed: false,
      sourceNotes: 'Asymmetric RabbitTank armor, Build Driver & Drill Crusher; processed from 1024x1024 RGBA PNG (scale 0.460, footY 464).',
    },
  },
  heisei_20_zi_o: {
    idle: {
      assetPath: '/assets/riders/zi_o/base/battle/idle.png',
      width: 512,
      height: 512,
      nativeReferenceWidth: 128,
      nativeReferenceHeight: 128,
      anchorX: 0.5,
      anchorY: 0.90625,
      baselineY: 464,
      contentBounds: { x: 118, y: 63, width: 269, height: 402 },
      facing: 'right',
      view: 'three-quarter',
      style: 'battle-chibi',
      frameCount: 1,
      animated: false,
      mirrorAllowed: false,
      sourceNotes: 'Zi-O Base Form katakana visor, Ziku-Driver & Zikan Girade; processed from 1024x1024 RGBA PNG (scale 0.460, footY 464).',
    },
  },
};

// =============================================================================
// AUTHORITATIVE 20 HEISEI KAMEN RIDERS DATABASE
// =============================================================================

export const RIDER_DATABASE: readonly RiderDefinition[] = [
  createRider({
    id: 'heisei_01_kuuga',
    name: 'Kuuga',
    fullName: 'Kamen Rider Kuuga',
    eraIndex: 1,
    series: 'Kamen Rider Kuuga',
    baseForm: 'Mighty Form',
    title: 'The Ancient Warrior',
    combatIdentity: 'Sustained Single-Target Damage',
    attribute: 'FORCE',
    class: 'DPS',
    rarity: 'SSR',
    baseStats: {
      hp: 1350,
      attack: 155,
      defense: 105,
      speed: 100,
      criticalRate: 15,
      criticalDamage: 150,
      effectHitRate: 10,
      effectResistance: 10,
      blockRate: 5,
      healingBonus: 0,
    },
    locationId: 'kuuga-burning-church',
    locationName: 'Burning Church',
    description: 'The warrior of ancient flames fighting to protect smiles.',
    isStarterRider: true,
    skills: BATCH_01_SKILL_IDS.kuuga,
    assets: {
      fullArt: '/assets/kuuga_mighty_transparent.png',
      portrait: '/assets/kuuga_mighty_transparent.png',
      battleSprite: HEISEI_BATCH_01_BATTLE_SPRITES.heisei_01_kuuga.idle?.assetPath ?? null,
      battleSprites: HEISEI_BATCH_01_BATTLE_SPRITES.heisei_01_kuuga,
      lobbyBackground: '/src/assets/images/kuuga_burning_church_bg_1798126402455.jpg',
      fullArtWidth: 690,
      fullArtHeight: 1118,
    },
  }),
  createRider({
    id: 'heisei_02_agito',
    name: 'Agito',
    fullName: 'Kamen Rider Agito',
    eraIndex: 2,
    series: 'Kamen Rider Agito',
    baseForm: 'Ground Form',
    title: 'The Evolving Light',
    combatIdentity: 'Protection Tank',
    attribute: 'COSMIC',
    class: 'TANK',
    rarity: 'SSR',
    baseStats: {
      hp: 1850,
      attack: 105,
      defense: 165,
      speed: 85,
      criticalRate: 5,
      criticalDamage: 150,
      effectHitRate: 5,
      effectResistance: 25,
      blockRate: 20,
      healingBonus: 0,
    },
    skills: BATCH_01_SKILL_IDS.agito,
    assets: {
      fullArt: '/assets/agito_ground_transparent.png',
      battleSprite: HEISEI_BATCH_01_BATTLE_SPRITES.heisei_02_agito.idle?.assetPath ?? null,
      battleSprites: HEISEI_BATCH_01_BATTLE_SPRITES.heisei_02_agito,
      fullArtWidth: 619,
      fullArtHeight: 1171,
    },
    locationId: 'shoichis-house',
    locationName: "Shoichi's House",
  }),
  createRider({
    id: 'heisei_03_ryuki',
    name: 'Ryuki',
    fullName: 'Kamen Rider Ryuki',
    eraIndex: 3,
    series: 'Kamen Rider Ryuki',
    baseForm: 'Base Form',
    title: 'The Crimson Dragon',
    combatIdentity: 'AoE Burn Damage',
    attribute: 'FORCE',
    class: 'DPS',
    rarity: 'SR',
    baseStats: {
      hp: 1180,
      attack: 140,
      defense: 85,
      speed: 95,
      criticalRate: 10,
      criticalDamage: 150,
      effectHitRate: 20,
      effectResistance: 5,
      blockRate: 5,
      healingBonus: 0,
    },
    skills: BATCH_01_SKILL_IDS.ryuki,
    assets: {
      fullArt: '/assets/ryuki_base_transparent.png',
      battleSprite: HEISEI_BATCH_01_BATTLE_SPRITES.heisei_03_ryuki.idle?.assetPath ?? null,
      battleSprites: HEISEI_BATCH_01_BATTLE_SPRITES.heisei_03_ryuki,
      fullArtWidth: 579,
      fullArtHeight: 1344,
    },
    locationId: 'mirror-world',
    locationName: 'Mirror World',
  }),
  createRider({
    id: 'heisei_04_faiz',
    name: 'Faiz',
    fullName: 'Kamen Rider Faiz',
    eraIndex: 4,
    series: 'Kamen Rider 555',
    baseForm: 'Base Form',
    title: 'The Photon Striker',
    combatIdentity: 'Critical Burst Damage',
    attribute: 'TECH',
    class: 'DPS',
    rarity: 'SSR',
    baseStats: {
      hp: 1150,
      attack: 165,
      defense: 80,
      speed: 120,
      criticalRate: 25,
      criticalDamage: 175,
      effectHitRate: 5,
      effectResistance: 5,
      blockRate: 0,
      healingBonus: 0,
    },
    skills: BATCH_01_SKILL_IDS.faiz,
    assets: {
      fullArt: '/assets/faiz_base_transparent.png',
      battleSprite: HEISEI_BATCH_01_BATTLE_SPRITES.heisei_04_faiz.idle?.assetPath ?? null,
      battleSprites: HEISEI_BATCH_01_BATTLE_SPRITES.heisei_04_faiz,
      fullArtWidth: 603,
      fullArtHeight: 1343,
    },
    locationId: 'kikuchi-cleaning',
    locationName: 'Kikuchi Cleaning',
  }),
  createRider({
    id: 'heisei_05_blade',
    name: 'Blade',
    fullName: 'Kamen Rider Blade',
    eraIndex: 5,
    series: 'Kamen Rider Blade',
    baseForm: 'Base Form',
    title: 'The Undead Swordsman',
    combatIdentity: 'Stack-Based Combo Damage',
    attribute: 'TECH',
    class: 'DPS',
    rarity: 'SR',
    baseStats: {
      hp: 1250,
      attack: 145,
      defense: 100,
      speed: 105,
      criticalRate: 15,
      criticalDamage: 150,
      effectHitRate: 15,
      effectResistance: 10,
      blockRate: 10,
      healingBonus: 0,
    },
    skills: BATCH_01_SKILL_IDS.blade,
    assets: {
      fullArt: '/assets/blade_base_transparent.png',
      battleSprite: HEISEI_BATCH_01_BATTLE_SPRITES.heisei_05_blade.idle?.assetPath ?? null,
      battleSprites: HEISEI_BATCH_01_BATTLE_SPRITES.heisei_05_blade,
      fullArtWidth: 698,
      fullArtHeight: 1171,
    },
    locationId: 'board-laboratory',
    locationName: 'BOARD Laboratory',
  }),
  createRider({
    id: 'heisei_06_hibiki',
    name: 'Hibiki',
    fullName: 'Kamen Rider Hibiki',
    eraIndex: 6,
    series: 'Kamen Rider Hibiki',
    baseForm: 'Base Form',
    title: 'The Resonance Ongeki',
    combatIdentity: 'Resonance Healer',
    attribute: 'MYSTIC',
    class: 'SUPPORT',
    rarity: 'SR',
    baseStats: {
      hp: 1250,
      attack: 190,
      defense: 140,
      speed: 95,
      criticalRate: 5,
      criticalDamage: 150,
      effectHitRate: 15,
      effectResistance: 10,
      blockRate: 5,
      // Kept at 0 so Pure Sound passive (+20 pp) yields exact 1250 * 0.15 * 1.20 = 225 HP baseline
      healingBonus: 0,
    },
    description: 'A disciplined Oni warrior who purifies darkness with resonant sound.',
    skills: BATCH_02_SKILL_IDS.hibiki,
    assets: {
      fullArt: '/assets/hibiki_base_transparent.png',
      battleSprite: HEISEI_BATCH_02_BATTLE_SPRITES.heisei_06_hibiki.idle?.assetPath ?? null,
      battleSprites: HEISEI_BATCH_02_BATTLE_SPRITES.heisei_06_hibiki,
      fullArtWidth: 790,
      fullArtHeight: 1141,
    },
    locationId: 'tachibana',
    locationName: 'Tachibana',
  }),
  createRider({
    id: 'heisei_07_kabuto',
    name: 'Kabuto',
    fullName: 'Kamen Rider Kabuto',
    eraIndex: 7,
    series: 'Kamen Rider Kabuto',
    baseForm: 'Rider Form',
    title: 'Walking the Path of Heaven',
    combatIdentity: 'Speed Assassin',
    attribute: 'NATURE',
    class: 'DPS',
    rarity: 'SSR',
    baseStats: {
      hp: 1150,
      attack: 310,
      defense: 105,
      speed: 130,
      criticalRate: 15,
      criticalDamage: 160,
      effectHitRate: 0,
      effectResistance: 0,
      blockRate: 0,
      healingBonus: 0,
    },
    description: 'A peerless speedster who overwhelms foes through Clock Up.',
    skills: BATCH_02_SKILL_IDS.kabuto,
    assets: {
      fullArt: '/assets/kabuto_rider_transparent.png',
      battleSprite: HEISEI_BATCH_02_BATTLE_SPRITES.heisei_07_kabuto.idle?.assetPath ?? null,
      battleSprites: HEISEI_BATCH_02_BATTLE_SPRITES.heisei_07_kabuto,
      fullArtWidth: 604,
      fullArtHeight: 1163,
    },
    locationId: 'bistro-la-salle',
    locationName: 'Bistro La Salle',
  }),
  createRider({
    id: 'heisei_08_den_o',
    name: 'Den-O',
    fullName: 'Kamen Rider Den-O',
    eraIndex: 8,
    series: 'Kamen Rider Den-O',
    baseForm: 'Sword Form',
    title: 'At Full Climax',
    combatIdentity: 'Offensive Support',
    attribute: 'FORCE',
    class: 'SUPPORT',
    rarity: 'SSR',
    baseStats: {
      hp: 1400,
      attack: 240,
      defense: 150,
      speed: 105,
      criticalRate: 10,
      criticalDamage: 150,
      effectHitRate: 15,
      effectResistance: 10,
      blockRate: 5,
      healingBonus: 15,
    },
    description: 'An energetic time-traveling Rider who rallies allies to climax.',
    skills: BATCH_02_SKILL_IDS.denO,
    assets: {
      fullArt: '/assets/den_o_sword_transparent.png',
      battleSprite: HEISEI_BATCH_02_BATTLE_SPRITES.heisei_08_den_o.idle?.assetPath ?? null,
      battleSprites: HEISEI_BATCH_02_BATTLE_SPRITES.heisei_08_den_o,
      fullArtWidth: 705,
      fullArtHeight: 1324,
    },
    locationId: 'denliner',
    locationName: 'DenLiner',
  }),
  createRider({
    id: 'heisei_09_kiva',
    name: 'Kiva',
    fullName: 'Kamen Rider Kiva',
    eraIndex: 9,
    series: 'Kamen Rider Kiva',
    baseForm: 'Kiva Form',
    title: 'The Fangire Hunter',
    combatIdentity: 'Blood Hunter',
    attribute: 'MYSTIC',
    class: 'DPS',
    rarity: 'SR',
    baseStats: {
      hp: 1250,
      attack: 270,
      defense: 115,
      speed: 110,
      criticalRate: 10,
      criticalDamage: 150,
      effectHitRate: 0,
      effectResistance: 0,
      blockRate: 0,
      healingBonus: 0,
    },
    description: 'A relentless hunter whose strikes inflict stackable Bleeding.',
    skills: BATCH_02_SKILL_IDS.kiva,
    assets: {
      fullArt: '/assets/kiva_base_transparent.png',
      battleSprite: HEISEI_BATCH_02_BATTLE_SPRITES.heisei_09_kiva.idle?.assetPath ?? null,
      battleSprites: HEISEI_BATCH_02_BATTLE_SPRITES.heisei_09_kiva,
      fullArtWidth: 615,
      fullArtHeight: 1150,
    },
    locationId: 'castle-doran',
    locationName: 'Castle Doran',
  }),
  createRider({
    id: 'heisei_10_decade',
    name: 'Decade',
    fullName: 'Kamen Rider Decade',
    eraIndex: 10,
    series: 'Kamen Rider Decade',
    baseForm: 'Base Form',
    title: 'Master of Rider Cards',
    combatIdentity: 'Master of Rider Cards',
    attribute: 'COSMIC',
    class: 'DPS',
    rarity: 'UR',
    baseStats: {
      hp: 1500,
      attack: 350,
      defense: 145,
      speed: 115,
      criticalRate: 15,
      criticalDamage: 170,
      effectHitRate: 0,
      effectResistance: 0,
      blockRate: 0,
      healingBonus: 0,
    },
    description: 'A passing-through Rider who pierces any defense with Rider Cards.',
    skills: BATCH_02_SKILL_IDS.decade,
    assets: {
      fullArt: '/assets/decade_base_transparent.png',
      battleSprite: HEISEI_BATCH_02_BATTLE_SPRITES.heisei_10_decade.idle?.assetPath ?? null,
      battleSprites: HEISEI_BATCH_02_BATTLE_SPRITES.heisei_10_decade,
      fullArtWidth: 512,
      fullArtHeight: 1171,
    },
    locationId: 'hikari-photo-studio',
    locationName: 'Hikari Photo Studio',
  }),
  createRider({
    id: 'heisei_11_w',
    name: 'W',
    fullName: 'Kamen Rider W',
    eraIndex: 11,
    series: 'Kamen Rider W',
    baseForm: 'CycloneJoker',
    title: 'Tactical Support',
    combatIdentity: 'Tactical Support',
    attribute: 'NATURE',
    class: 'SUPPORT',
    rarity: 'SSR',
    baseStats: {
      hp: 1350,
      attack: 230,
      defense: 145,
      speed: 115,
      criticalRate: 10,
      criticalDamage: 150,
      effectHitRate: 15,
      effectResistance: 10,
      blockRate: 5,
      healingBonus: 15,
    },
    description:
      'A two-in-one detective Rider who accelerates allies and weakens enemy defenses with tactical precision.',
    skills: BATCH_03_SKILL_IDS.w,
    assets: {
      fullArt: '/assets/w_cyclonejoker_transparent.png',
      portrait: '/assets/w_cyclonejoker_portrait.png',
      battleSprite: HEISEI_BATCH_03_BATTLE_SPRITES.heisei_11_w.idle?.assetPath ?? null,
      battleSprites: HEISEI_BATCH_03_BATTLE_SPRITES.heisei_11_w,
      fullArtWidth: 864,
      fullArtHeight: 1117,
    },
    locationId: 'fuuto-city',
    locationName: 'Fuuto City',
  }),
  createRider({
    id: 'heisei_12_ooo',
    name: 'OOO',
    fullName: 'Kamen Rider OOO',
    eraIndex: 12,
    series: 'Kamen Rider OOO',
    baseForm: 'TaToBa Combo',
    title: 'Medal Striker',
    combatIdentity: 'Medal Striker',
    attribute: 'NATURE',
    class: 'DPS',
    rarity: 'SSR',
    baseStats: {
      hp: 1400,
      attack: 320,
      defense: 120,
      speed: 110,
      criticalRate: 15,
      criticalDamage: 160,
      effectHitRate: 0,
      effectResistance: 0,
      blockRate: 0,
      healingBonus: 0,
    },
    description:
      'An agile striker who collects Core Medals through Basic and Active attacks to empower Critical Finishing Hits.',
    skills: BATCH_03_SKILL_IDS.ooo,
    assets: {
      fullArt: '/assets/ooo_tatoba_transparent.png',
      battleSprite: HEISEI_BATCH_03_BATTLE_SPRITES.heisei_12_ooo.idle?.assetPath ?? null,
      battleSprites: HEISEI_BATCH_03_BATTLE_SPRITES.heisei_12_ooo,
      fullArtWidth: 730,
      fullArtHeight: 1094,
    },
    locationId: 'cous-coussier',
    locationName: 'Cous Coussier',
  }),
  createRider({
    id: 'heisei_13_fourze',
    name: 'Fourze',
    fullName: 'Kamen Rider Fourze',
    eraIndex: 13,
    series: 'Kamen Rider Fourze',
    baseForm: 'Base States',
    title: 'Friendship Guardian',
    combatIdentity: 'Friendship Guardian',
    attribute: 'TECH',
    class: 'TANK',
    rarity: 'SR',
    baseStats: {
      hp: 1750,
      attack: 180,
      defense: 200,
      speed: 90,
      criticalRate: 5,
      criticalDamage: 150,
      effectHitRate: 10,
      effectResistance: 15,
      blockRate: 20,
      healingBonus: 0,
    },
    description:
      'A steadfast space-themed guardian who protects the whole team with Shields, Taunt, and a DEF aura.',
    skills: BATCH_03_SKILL_IDS.fourze,
    assets: {
      fullArt: '/assets/fourze_base_transparent.png',
      battleSprite: HEISEI_BATCH_03_BATTLE_SPRITES.heisei_13_fourze.idle?.assetPath ?? null,
      battleSprites: HEISEI_BATCH_03_BATTLE_SPRITES.heisei_13_fourze,
      fullArtWidth: 700,
      fullArtHeight: 1152,
    },
    locationId: 'rabbit-hatch',
    locationName: 'Rabbit Hatch',
  }),
  createRider({
    id: 'heisei_14_wizard',
    name: 'Wizard',
    fullName: 'Kamen Rider Wizard',
    eraIndex: 14,
    series: 'Kamen Rider Wizard',
    baseForm: 'Flame Style',
    title: 'Hope Magician',
    combatIdentity: 'Hope Magician',
    attribute: 'FORCE',
    class: 'SUPPORT',
    rarity: 'SSR',
    baseStats: {
      hp: 1300,
      attack: 250,
      defense: 135,
      speed: 105,
      criticalRate: 10,
      criticalDamage: 150,
      effectHitRate: 15,
      effectResistance: 10,
      blockRate: 5,
      healingBonus: 15,
    },
    description:
      'A ring-bearing mage who restores allies, cleanses debuffs, boosts resistance, and guards the team with The Last Hope.',
    skills: BATCH_03_SKILL_IDS.wizard,
    assets: {
      fullArt: '/assets/wizard_flame_transparent.png',
      battleSprite: HEISEI_BATCH_03_BATTLE_SPRITES.heisei_14_wizard.idle?.assetPath ?? null,
      battleSprites: HEISEI_BATCH_03_BATTLE_SPRITES.heisei_14_wizard,
      fullArtWidth: 660,
      fullArtHeight: 1137,
    },
    locationId: 'omokagedo',
    locationName: 'Omokagedo',
  }),
  createRider({
    id: 'heisei_15_gaim',
    name: 'Gaim',
    fullName: 'Kamen Rider Gaim',
    eraIndex: 15,
    series: 'Kamen Rider Gaim',
    baseForm: 'Orange Arms',
    title: 'Armored Samurai',
    combatIdentity: 'Armored Samurai',
    attribute: 'NATURE',
    class: 'TANK',
    rarity: 'SSR',
    baseStats: {
      hp: 1850,
      attack: 210,
      defense: 220,
      speed: 95,
      criticalRate: 5,
      criticalDamage: 150,
      effectHitRate: 10,
      effectResistance: 15,
      blockRate: 20,
      healingBonus: 0,
    },
    description:
      'A resolute Armored Rider who builds Armor Stacks under fire and unleashes DEF-scaling area strikes.',
    skills: BATCH_03_SKILL_IDS.gaim,
    assets: {
      fullArt: '/assets/gaim_orange_transparent.png',
      battleSprite: HEISEI_BATCH_03_BATTLE_SPRITES.heisei_15_gaim.idle?.assetPath ?? null,
      battleSprites: HEISEI_BATCH_03_BATTLE_SPRITES.heisei_15_gaim,
      fullArtWidth: 698,
      fullArtHeight: 1144,
    },
    locationId: 'helheim-forest',
    locationName: 'Helheim Forest',
  }),
  createRider({
    id: 'heisei_16_drive',
    name: 'Drive',
    fullName: 'Kamen Rider Drive',
    eraIndex: 16,
    series: 'Kamen Rider Drive',
    baseForm: 'Type Speed',
    title: 'Acceleration Striker',
    combatIdentity: 'Acceleration Striker',
    attribute: 'TECH',
    class: 'DPS',
    rarity: 'SSR',
    baseStats: {
      hp: 1300,
      attack: 310,
      defense: 115,
      speed: 125,
      criticalRate: 15,
      criticalDamage: 160,
      effectHitRate: 0,
      effectResistance: 0,
      blockRate: 0,
      healingBonus: 0,
    },
    description:
      'A high-speed striker who slows targets with Speed Overdrive, builds Gear Stacks for up to +25% SPD, and finishes slowed foes with Speed Drop.',
    skills: BATCH_04_SKILL_IDS.drive,
    assets: {
      fullArt: '/assets/drive_type_speed_transparent.png',
      battleSprite: HEISEI_BATCH_04_BATTLE_SPRITES.heisei_16_drive.idle?.assetPath ?? null,
      battleSprites: HEISEI_BATCH_04_BATTLE_SPRITES.heisei_16_drive,
    },
    locationId: 'drive-pit',
    locationName: 'Drive Pit',
  }),
  createRider({
    id: 'heisei_17_ghost',
    name: 'Ghost',
    fullName: 'Kamen Rider Ghost',
    eraIndex: 17,
    series: 'Kamen Rider Ghost',
    baseForm: 'Ore Damashii',
    title: 'Immortal Soul',
    combatIdentity: 'Immortal Soul',
    attribute: 'FORCE',
    class: 'SUPPORT',
    rarity: 'SR',
    baseStats: {
      hp: 1350,
      attack: 210,
      defense: 145,
      speed: 100,
      criticalRate: 5,
      criticalDamage: 150,
      effectHitRate: 15,
      effectResistance: 10,
      blockRate: 5,
      healingBonus: 15,
    },
    description:
      'A spectral support who heals allies, boosts Effect Resistance, and revives himself once per battle with Undying Soul (Self-Revive only).',
    skills: BATCH_04_SKILL_IDS.ghost,
    assets: {
      fullArt: '/assets/ghost_ore_transparent.png',
      battleSprite: HEISEI_BATCH_04_BATTLE_SPRITES.heisei_17_ghost.idle?.assetPath ?? null,
      battleSprites: HEISEI_BATCH_04_BATTLE_SPRITES.heisei_17_ghost,
    },
    locationId: 'daitenku-temple',
    locationName: 'Daitenku Temple',
  }),
  createRider({
    id: 'heisei_18_ex_aid',
    name: 'Ex-Aid',
    fullName: 'Kamen Rider Ex-Aid',
    eraIndex: 18,
    series: 'Kamen Rider Ex-Aid',
    baseForm: 'Action Gamer Level 2',
    title: 'Game Master Healer',
    combatIdentity: 'Game Master Healer',
    attribute: 'TECH',
    class: 'SUPPORT',
    rarity: 'SSR',
    baseStats: {
      hp: 1400,
      attack: 230,
      defense: 140,
      speed: 110,
      criticalRate: 10,
      criticalDamage: 150,
      effectHitRate: 15,
      effectResistance: 10,
      blockRate: 5,
      healingBonus: 15,
    },
    description:
      'A brilliant gamer doctor who restores the team with Recovery Item, shortens allies’ Active Skill cooldowns, and grants a +15 pp Healing Bonus aura.',
    skills: BATCH_04_SKILL_IDS.exAid,
    assets: {
      fullArt: '/assets/ex_aid_action_gamer_transparent.png',
      battleSprite: HEISEI_BATCH_04_BATTLE_SPRITES.heisei_18_ex_aid.idle?.assetPath ?? null,
      battleSprites: HEISEI_BATCH_04_BATTLE_SPRITES.heisei_18_ex_aid,
    },
    locationId: 'cr-center',
    locationName: 'CR Center',
  }),
  createRider({
    id: 'heisei_19_build',
    name: 'Build',
    fullName: 'Kamen Rider Build',
    eraIndex: 19,
    series: 'Kamen Rider Build',
    baseForm: 'RabbitTank',
    title: 'Adaptive Defender',
    combatIdentity: 'Adaptive Defender',
    attribute: 'TECH',
    class: 'TANK',
    rarity: 'SSR',
    baseStats: {
      hp: 1800,
      attack: 220,
      defense: 210,
      speed: 100,
      criticalRate: 5,
      criticalDamage: 150,
      effectHitRate: 10,
      effectResistance: 15,
      blockRate: 20,
      healingBonus: 0,
    },
    description:
      'A calculating defender who shields himself and taunts enemies, unleashes DEF-scaling Vortex Finish with team Shields, and builds Analysis Stacks to reduce incoming damage.',
    skills: BATCH_04_SKILL_IDS.build,
    assets: {
      fullArt: '/assets/build_rabbittank_transparent.png',
      battleSprite: HEISEI_BATCH_04_BATTLE_SPRITES.heisei_19_build.idle?.assetPath ?? null,
      battleSprites: HEISEI_BATCH_04_BATTLE_SPRITES.heisei_19_build,
    },
    locationId: 'nascita-laboratory',
    locationName: 'Nascita Laboratory',
  }),
  createRider({
    id: 'heisei_20_zi_o',
    name: 'Zi-O',
    fullName: 'Kamen Rider Zi-O',
    eraIndex: 20,
    series: 'Kamen Rider Zi-O',
    baseForm: 'Zi-O Base Form',
    title: 'Guardian of Time',
    combatIdentity: 'Guardian of Time',
    attribute: 'MYSTIC',
    class: 'TANK',
    rarity: 'UR',
    baseStats: {
      hp: 2000,
      attack: 260,
      defense: 235,
      speed: 105,
      criticalRate: 10,
      criticalDamage: 160,
      effectHitRate: 10,
      effectResistance: 15,
      blockRate: 20,
      healingBonus: 0,
    },
    description:
      'The sovereign of time who delays enemy Action Timers, shields allies with damage reduction, scales AoE DEF damage with Time Break, and stacks up to +40% DEF.',
    skills: BATCH_04_SKILL_IDS.ziO,
    assets: {
      fullArt: '/assets/zi_o_base_transparent.png',
      battleSprite: HEISEI_BATCH_04_BATTLE_SPRITES.heisei_20_zi_o.idle?.assetPath ?? null,
      battleSprites: HEISEI_BATCH_04_BATTLE_SPRITES.heisei_20_zi_o,
    },
    locationId: 'kujigojido',
    locationName: 'Kujigojido',
  }),
];

/** Fast O(1) lookup table keyed by stable Rider ID */
export const RIDER_BY_ID: Readonly<Record<string, RiderDefinition>> = Object.fromEntries(
  RIDER_DATABASE.map((rider) => [rider.id, rider])
);

/** Legacy ID migration map preserving compatibility with Phase 02 saves */
const LEGACY_RIDER_ID_MAP: Readonly<Record<string, string>> = {
  kuuga: 'heisei_01_kuuga',
};

export function resolveCanonicalRiderId(id: string | undefined | null): string {
  if (!id) {
    return 'heisei_01_kuuga';
  }
  if (RIDER_BY_ID[id]) {
    return id;
  }
  return LEGACY_RIDER_ID_MAP[id] ?? 'heisei_01_kuuga';
}

export function getRiderById(id: string | undefined | null): RiderDefinition | undefined {
  if (!id) {
    return undefined;
  }
  const canonical = LEGACY_RIDER_ID_MAP[id] ?? id;
  return RIDER_BY_ID[canonical];
}

export function getRiderAssetOrFallback(
  path: string | null | undefined
): string {
  return path && path.trim().length > 0 ? path : MISSING_ARTWORK_FALLBACK;
}

// =============================================================================
// PLAYER-OWNED RIDER SAVE HELPERS (STARTER: KUUGA ONLY)
// =============================================================================

export const STARTER_RIDER_ID = 'heisei_01_kuuga';

function createDefaultSkillLevelsRecord(): Record<SkillSlotKey, number> {
  return {
    basicAttack: 1,
    activeSkill: 1,
    ultimateSkill: 1,
    passiveSkill: 1,
  };
}

function normalizeSkillLevelValueForMigration(raw: unknown): number {
  if (
    typeof raw === 'number' &&
    Number.isFinite(raw) &&
    Number.isInteger(raw) &&
    raw >= 1 &&
    raw <= 10
  ) {
    return raw;
  }
  return 1;
}

export function createDefaultStarterRoster(): PlayerRosterSaveData {
  return {
    version: 2,
    starterRiderId: STARTER_RIDER_ID,
    ownedRiders: {
      [STARTER_RIDER_ID]: {
        riderId: STARTER_RIDER_ID,
        ownershipStatus: 'OWNED',
        level: 1,
        currentExp: 0,
        limitBreakStage: 0,
        pendingBattleExp: 0,
        currentRarity: RIDER_BY_ID[STARTER_RIDER_ID]?.rarity ?? null,
        starLevel: 0,
        skillLevels: createDefaultSkillLevelsRecord(),
        unlockedForms: ['Mighty Form'],
      },
    },
  };
}

/**
 * Derives the minimum compatible Limit Break stage (0..4) for a legacy Rider level.
 * Mirrors PROGRESSION_CONFIG thresholds (20 / 40 / 60 / 80 / 100) without circular imports.
 */
function deriveMinLimitBreakStageForMigration(level: number): number {
  if (!Number.isFinite(level) || level <= 20) return 0;
  if (level <= 40) return 1;
  if (level <= 60) return 2;
  if (level <= 80) return 3;
  return 4;
}

/**
 * Pure, backward-compatible, idempotent roster save migrator (v1 -> v2).
 *  - Maps legacy `experience` -> `currentExp` and `ascensionStage` -> `limitBreakStage`
 *  - Omits deprecated duplicate fields from canonical migrated records
 *  - Preserves existing valid Level & EXP values
 *  - For legacy Riders above Level 20, derives the minimum compatible Limit Break stage
 */
export function migratePlayerRosterSave(raw: unknown): PlayerRosterSaveData {
  if (!raw || typeof raw !== 'object') {
    return createDefaultStarterRoster();
  }
  const parsed = raw as Partial<PlayerRosterSaveData>;
  const migrated: Record<string, PlayerRiderRecord> = {};

  if (parsed.ownedRiders && typeof parsed.ownedRiders === 'object') {
    for (const [key, record] of Object.entries(parsed.ownedRiders)) {
      const canonicalId = resolveCanonicalRiderId(record?.riderId ?? key);
      if (!RIDER_BY_ID[canonicalId]) {
        continue;
      }

      const rawSkillLevels = record?.skillLevels as Record<string, unknown> | undefined;
      const migratedSkillLevels: Record<SkillSlotKey, number> = createDefaultSkillLevelsRecord();
      if (rawSkillLevels && typeof rawSkillLevels === 'object') {
        migratedSkillLevels.basicAttack = normalizeSkillLevelValueForMigration(
          rawSkillLevels.basicAttack
        );
        const activeLvl =
          rawSkillLevels.activeSkill !== undefined
            ? rawSkillLevels.activeSkill
            : rawSkillLevels.activeSkill1;
        migratedSkillLevels.activeSkill = normalizeSkillLevelValueForMigration(activeLvl);
        const ultLvl =
          rawSkillLevels.ultimateSkill !== undefined
            ? rawSkillLevels.ultimateSkill
            : rawSkillLevels.ultimate;
        migratedSkillLevels.ultimateSkill = normalizeSkillLevelValueForMigration(ultLvl);
        migratedSkillLevels.passiveSkill = normalizeSkillLevelValueForMigration(
          rawSkillLevels.passiveSkill
        );
      }

      const rawLevel =
        typeof record?.level === 'number' && Number.isFinite(record.level)
          ? Math.floor(record.level)
          : 1;
      const level = Math.max(1, Math.min(100, rawLevel));

      const rawExpCandidate =
        typeof record?.currentExp === 'number' && Number.isFinite(record.currentExp)
          ? record.currentExp
          : typeof record?.experience === 'number' && Number.isFinite(record.experience)
            ? record.experience
            : 0;
      const safeExp = Math.max(0, Math.floor(rawExpCandidate));

      const rawStageCandidate =
        typeof record?.limitBreakStage === 'number' && Number.isFinite(record.limitBreakStage)
          ? record.limitBreakStage
          : typeof record?.ascensionStage === 'number' && Number.isFinite(record.ascensionStage)
            ? record.ascensionStage
            : 0;
      const clampedStage = Math.max(0, Math.min(4, Math.floor(rawStageCandidate)));
      const minStage = deriveMinLimitBreakStageForMigration(level);
      const limitBreakStage = level >= 100 ? 4 : Math.max(clampedStage, minStage);

      const safePending =
        typeof record?.pendingBattleExp === 'number' &&
        Number.isFinite(record.pendingBattleExp) &&
        record.pendingBattleExp > 0
          ? Math.floor(record.pendingBattleExp)
          : 0;

      const originalRarity = RIDER_BY_ID[canonicalId]?.rarity ?? null;
      const safeCurrentRarity = normalizeCurrentRarity(
        originalRarity,
        record?.currentRarity
      );
      const safeStarLevel = normalizeStarLevelValue(record?.starLevel);

      const rawEquipmentRefs = record?.equipmentReferences;
      const migratedEquipmentReferences: Record<string, string | null> = {
        weapon: null,
        armor: null,
        accessory: null,
        boots: null,
        exclusive: null,
      };
      const retiredExclusiveRefs = new Set<string>();
      if (Array.isArray(record?.retiredExclusiveEquipmentRefs)) {
        for (const refId of record.retiredExclusiveEquipmentRefs) {
          if (typeof refId === 'string' && refId.length > 0) {
            retiredExclusiveRefs.add(refId);
          }
        }
      }
      if (rawEquipmentRefs && typeof rawEquipmentRefs === 'object' && !Array.isArray(rawEquipmentRefs)) {
        for (const [slotKey, refVal] of Object.entries(rawEquipmentRefs)) {
          const cleanRef = typeof refVal === 'string' && refVal.length > 0 ? refVal : null;
          if (slotKey === 'exclusive') {
            // Batch 04-R1: Archive retired exclusive slot assignment cleanly without corrupting standard slots.
            if (cleanRef) {
              retiredExclusiveRefs.add(cleanRef);
            }
            migratedEquipmentReferences.exclusive = null;
          } else {
            migratedEquipmentReferences[slotKey] = cleanRef;
          }
        }
      }

      migrated[canonicalId] = {
        riderId: canonicalId,
        ownershipStatus: record?.ownershipStatus === 'OWNED' ? 'OWNED' : 'UNOWNED',
        level,
        currentExp: level >= 100 ? 0 : safeExp,
        limitBreakStage,
        pendingBattleExp: level >= 100 ? 0 : safePending,
        currentRarity: safeCurrentRarity,
        starLevel: safeStarLevel,
        skillLevels: migratedSkillLevels,
        equipmentReferences: migratedEquipmentReferences,
        ...(retiredExclusiveRefs.size > 0
          ? { retiredExclusiveEquipmentRefs: Array.from(retiredExclusiveRefs) }
          : {}),
        crestReferences: record?.crestReferences,
        potentialProgress: record?.potentialProgress,
        unlockedForms: Array.isArray(record?.unlockedForms) ? record.unlockedForms : undefined,
      };
    }
  }

  if (!migrated[STARTER_RIDER_ID]) {
    migrated[STARTER_RIDER_ID] = createDefaultStarterRoster().ownedRiders[STARTER_RIDER_ID];
  }

  return {
    version: 2,
    starterRiderId: STARTER_RIDER_ID,
    ownedRiders: migrated,
  };
}

/**
 * Non-destructive backward-compatible save loader.
 * Preserves existing owned Riders and maps legacy IDs without granting all 20 Riders.
 */
export function loadPlayerRoster(): PlayerRosterSaveData {
  if (typeof window === 'undefined') {
    return createDefaultStarterRoster();
  }
  try {
    const raw = window.localStorage.getItem(RIDER_SAVE_STORAGE_KEY);
    if (!raw) {
      return createDefaultStarterRoster();
    }
    const parsed = JSON.parse(raw) as unknown;
    return migratePlayerRosterSave(parsed);
  } catch {
    return createDefaultStarterRoster();
  }
}

export interface RosterSaveResult {
  ok: boolean;
  error?: string;
}

/**
 * Persists player roster save data through the existing localStorage save slot.
 */
export function savePlayerRoster(roster: PlayerRosterSaveData): RosterSaveResult {
  if (typeof window === 'undefined') {
    return { ok: true };
  }
  try {
    const normalized = migratePlayerRosterSave(roster);
    window.localStorage.setItem(RIDER_SAVE_STORAGE_KEY, JSON.stringify(normalized));
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to save roster.',
    };
  }
}

/**
 * Dev-only in-memory roster overlay granting ownership of all 20 Heisei Riders
 * while preserving existing player save records and leaving localStorage untouched.
 */
export function createDevAllRidersRoster(
  baseRoster: PlayerRosterSaveData
): PlayerRosterSaveData {
  const ownedRiders: Record<string, PlayerRiderRecord> = {
    ...baseRoster.ownedRiders,
  };
  for (const rider of RIDER_DATABASE) {
    const existing = ownedRiders[rider.id];
    if (existing && existing.ownershipStatus === 'OWNED') {
      continue;
    }
    const level =
      existing?.level && Number.isFinite(existing.level) && existing.level >= 1
        ? Math.floor(existing.level)
        : 1;
    const minStage = deriveMinLimitBreakStageForMigration(level);
    const rawStage =
      existing?.limitBreakStage ?? existing?.ascensionStage ?? 0;
    ownedRiders[rider.id] = {
      ...(existing ?? {}),
      riderId: rider.id,
      ownershipStatus: 'OWNED',
      level,
      currentExp:
        typeof existing?.currentExp === 'number' && existing.currentExp >= 0
          ? existing.currentExp
          : typeof existing?.experience === 'number' && existing.experience >= 0
            ? existing.experience
            : 0,
      limitBreakStage: level >= 100 ? 4 : Math.max(minStage, rawStage >= 0 ? rawStage : 0),
      pendingBattleExp:
        typeof existing?.pendingBattleExp === 'number' && existing.pendingBattleExp >= 0
          ? existing.pendingBattleExp
          : 0,
      currentRarity: normalizeCurrentRarity(rider.rarity, existing?.currentRarity),
      starLevel: normalizeStarLevelValue(existing?.starLevel),
      skillLevels: {
        basicAttack: normalizeSkillLevelValueForMigration(existing?.skillLevels?.basicAttack),
        activeSkill: normalizeSkillLevelValueForMigration(existing?.skillLevels?.activeSkill),
        ultimateSkill: normalizeSkillLevelValueForMigration(existing?.skillLevels?.ultimateSkill),
        passiveSkill: normalizeSkillLevelValueForMigration(existing?.skillLevels?.passiveSkill),
      },
      unlockedForms: existing?.unlockedForms?.includes(rider.baseForm)
        ? existing.unlockedForms
        : [...(existing?.unlockedForms ?? []), rider.baseForm],
    };
  }
  return {
    version: baseRoster.version,
    starterRiderId: baseRoster.starterRiderId,
    ownedRiders,
  };
}

// =============================================================================
// VALIDATION UTILITIES
// =============================================================================

export function validateRiderStats(stats: RiderStats): string[] {
  const errors: string[] = [];
  for (const meta of STAT_METADATA) {
    const value = stats[meta.key];
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      errors.push(`Invalid non-finite stat ${meta.key}`);
      continue;
    }
    if (value < 0) {
      errors.push(`Negative stat ${meta.key}: ${value}`);
    }
  }
  return errors;
}

/** Authoritative Phase 03.4.2-C 20-Rider Attribute assignment map. */
export const AUTHORITATIVE_RIDER_ATTRIBUTES: Readonly<Record<string, RiderAttribute>> = {
  heisei_01_kuuga: 'FORCE',
  heisei_02_agito: 'COSMIC',
  heisei_03_ryuki: 'FORCE',
  heisei_04_faiz: 'TECH',
  heisei_05_blade: 'TECH',
  heisei_06_hibiki: 'MYSTIC',
  heisei_07_kabuto: 'NATURE',
  heisei_08_den_o: 'FORCE',
  heisei_09_kiva: 'MYSTIC',
  heisei_10_decade: 'COSMIC',
  heisei_11_w: 'NATURE',
  heisei_12_ooo: 'NATURE',
  heisei_13_fourze: 'TECH',
  heisei_14_wizard: 'FORCE',
  heisei_15_gaim: 'NATURE',
  heisei_16_drive: 'TECH',
  heisei_17_ghost: 'FORCE',
  heisei_18_ex_aid: 'TECH',
  heisei_19_build: 'TECH',
  heisei_20_zi_o: 'MYSTIC',
};

export interface DatabaseValidationReport {
  valid: boolean;
  totalRiders: number;
  attributeCounts: Record<RiderAttribute, number>;
  /** Compatibility alias synchronized with attributeCounts. */
  elementCounts: Record<RiderAttribute, number>;
  classCounts: Record<RiderClassId, number>;
  errors: string[];
}

export function validateRiderDatabase(): DatabaseValidationReport {
  const errors: string[] = [];
  const seenIds = new Set<string>();
  const attributeCounts: Record<RiderAttribute, number> = {
    FORCE: 0,
    TECH: 0,
    NATURE: 0,
    COSMIC: 0,
    MYSTIC: 0,
  };
  const classCounts: Record<RiderClassId, number> = {
    DPS: 0,
    TANK: 0,
    SUPPORT: 0,
  };

  for (const rider of RIDER_DATABASE) {
    if (seenIds.has(rider.id)) {
      errors.push(`Duplicate Rider ID: ${rider.id}`);
    }
    seenIds.add(rider.id);

    if (!isValidAttribute(rider.attribute)) {
      errors.push(`Invalid Attribute "${rider.attribute}" on ${rider.id}`);
    } else {
      attributeCounts[rider.attribute]++;
    }

    if (rider.element !== rider.attribute) {
      errors.push(`Attribute/Element alias mismatch on ${rider.id}: ${rider.attribute} vs ${rider.element}`);
    }

    const expectedAttr = AUTHORITATIVE_RIDER_ATTRIBUTES[rider.id];
    if (expectedAttr && rider.attribute !== expectedAttr) {
      errors.push(`${rider.id} must be ${expectedAttr}, found ${rider.attribute}`);
    }

    if (!(rider.class in RIDER_CLASSES)) {
      errors.push(`Invalid Class "${rider.class}" on ${rider.id}`);
    } else {
      classCounts[rider.class]++;
    }

    if (rider.rarity !== null && !isValidRarity(rider.rarity)) {
      errors.push(`Invalid Rarity "${String(rider.rarity)}" on ${rider.id}`);
    }

    for (const statError of validateRiderStats(rider.baseStats)) {
      errors.push(`${rider.id}: ${statError}`);
    }

    const growthValues = Object.values(rider.statGrowth);
    if (growthValues.some((v) => !Number.isFinite(v) || v < 0)) {
      errors.push(`${rider.id}: invalid statGrowth value`);
    }
  }

  if (RIDER_DATABASE.length !== 20) {
    errors.push(`Expected 20 Heisei Riders, found ${RIDER_DATABASE.length}`);
  }
  const expectedAttributes: Record<RiderAttribute, number> = {
    FORCE: 5,
    TECH: 6,
    NATURE: 4,
    COSMIC: 2,
    MYSTIC: 3,
  };
  for (const attr of ATTRIBUTE_ORDER) {
    if (attributeCounts[attr] !== expectedAttributes[attr]) {
      errors.push(
        `Expected ${expectedAttributes[attr]} ${attr} Riders, found ${attributeCounts[attr]}`
      );
    }
  }
  if (classCounts.DPS !== 9) errors.push(`Expected 9 DPS Riders, found ${classCounts.DPS}`);
  if (classCounts.TANK !== 5) errors.push(`Expected 5 TANK Riders, found ${classCounts.TANK}`);
  if (classCounts.SUPPORT !== 6) errors.push(`Expected 6 SUPPORT Riders, found ${classCounts.SUPPORT}`);

  return {
    valid: errors.length === 0,
    totalRiders: RIDER_DATABASE.length,
    attributeCounts,
    elementCounts: attributeCounts,
    classCounts,
    errors,
  };
}

// =============================================================================
// HYBRID FORM REGISTRY, STAT DESCRIPTIONS & VALIDATION (PHASE 03.3)
// =============================================================================

export const ADVANCED_STAT_DESCRIPTIONS: Readonly<
  Record<
    'effectHitRate' | 'effectResistance' | 'blockRate' | 'healingBonus',
    string
  >
> = {
  effectHitRate: 'Improves chance to land debuffs and status effects when skills apply them.',
  effectResistance: 'Reduces chance of being afflicted by enemy debuffs and status effects.',
  blockRate: 'Chance to reduce incoming damage with a defensive guard.',
  healingBonus: 'Increases HP restored by healing skills performed by this Rider.',
};

/**
 * Derived registry containing only confirmed BASE_FORM records for the 20
 * existing Heisei Riders. No unconfirmed Unlockable Forms or Independent
 * Rider Variants are registered as playable entries in Phase 03.3.
 */
export const RIDER_FORMS: readonly RiderFormDefinition[] = RIDER_DATABASE.map(
  (rider) => ({
    formId: `form_${rider.id}_base`,
    parentRiderId: rider.id,
    formName: rider.baseForm,
    formType: 'BASE_FORM',
    description: rider.description,
    attributeOverride: null,
    elementOverride: null,
    classOverride: null,
    statOverrides: null,
    skillReferences: null,
    assetReferences: null,
    unlockRequirement: null,
    independentRiderId: null,
    availabilityStatus: 'AVAILABLE',
  })
);

export function getRiderForms(
  riderId: string,
  forms: readonly RiderFormDefinition[] = RIDER_FORMS
): RiderFormDefinition[] {
  return forms.filter((f) => f.parentRiderId === riderId);
}

export function getRiderBaseForm(
  riderId: string,
  forms: readonly RiderFormDefinition[] = RIDER_FORMS
): RiderFormDefinition | undefined {
  return forms.find(
    (f) => f.parentRiderId === riderId && f.formType === 'BASE_FORM'
  );
}

export function getRiderUnlockableForms(
  riderId: string,
  forms: readonly RiderFormDefinition[] = RIDER_FORMS
): RiderFormDefinition[] {
  return forms.filter(
    (f) => f.parentRiderId === riderId && f.formType === 'UNLOCKABLE_FORM'
  );
}

export function getRiderIndependentVariants(
  riderId: string,
  forms: readonly RiderFormDefinition[] = RIDER_FORMS
): RiderFormDefinition[] {
  return forms.filter(
    (f) => f.parentRiderId === riderId && f.formType === 'INDEPENDENT_VARIANT'
  );
}

/**
 * Resolves effective display & combat traits for a Form.
 * UNLOCKABLE_FORM / BASE_FORM inherit parent Rider Attribute/Class when override is null.
 * Checks `attributeOverride` first, then backward-compatible `elementOverride`.
 * INDEPENDENT_VARIANT reads its own linked Rider entry when available.
 */
export function resolveEffectiveFormTraits(
  parentRider: RiderDefinition,
  form: RiderFormDefinition
): {
  attribute: RiderAttribute;
  /** Compatibility alias synchronized with `attribute`. */
  element: RiderAttribute;
  riderClass: RiderClassId;
  fullArt: string | null;
  portrait: string | null;
} {
  if (
    form.formType === 'INDEPENDENT_VARIANT' &&
    form.independentRiderId &&
    RIDER_BY_ID[form.independentRiderId]
  ) {
    const variant = RIDER_BY_ID[form.independentRiderId];
    const resolvedAttribute = variant.attribute;
    return {
      attribute: resolvedAttribute,
      element: resolvedAttribute,
      riderClass: variant.class,
      fullArt: form.assetReferences?.fullArt ?? variant.assets.fullArt,
      portrait: form.assetReferences?.portrait ?? variant.assets.portrait,
    };
  }
  const rawOverride = form.attributeOverride ?? form.elementOverride;
  const resolvedAttribute =
    rawOverride !== null && rawOverride !== undefined
      ? migrateLegacyAttributeValue(rawOverride).attribute ?? parentRider.attribute
      : parentRider.attribute;
  return {
    attribute: resolvedAttribute,
    element: resolvedAttribute,
    riderClass: form.classOverride ?? parentRider.class,
    fullArt: form.assetReferences?.fullArt ?? parentRider.assets.fullArt,
    portrait: form.assetReferences?.portrait ?? parentRider.assets.portrait,
  };
}

/**
 * Resolves the Battle Chibi sprite metadata for a given Rider ID, optional Form ID,
 * and requested animation state. Hybrid Form System compatible:
 *  - UNLOCKABLE_FORM / BASE_FORM check form.assetReferences?.battleSprites first,
 *    then inherit parent Rider battleSprites.
 *  - INDEPENDENT_VARIANT resolves against its linked independentRiderId record.
 * Only 'idle' is available in Phase 03.4.2-B; other states return null unless
 * allowIdleFallback is explicitly requested (e.g. developer preview).
 */
export function resolveRiderBattleSprite(
  riderId: string,
  formId?: string | null,
  state: BattleAnimationState = 'idle',
  options?: { allowIdleFallback?: boolean }
): BattleSpriteMetadata | null {
  const rider = getRiderById(riderId);
  if (!rider) {
    return null;
  }

  const form = formId
    ? RIDER_FORMS.find((f) => f.formId === formId && f.parentRiderId === rider.id) ?? null
    : getRiderBaseForm(rider.id) ?? null;

  const sourceRider =
    form?.formType === 'INDEPENDENT_VARIANT' &&
    form.independentRiderId &&
    RIDER_BY_ID[form.independentRiderId]
      ? RIDER_BY_ID[form.independentRiderId]
      : rider;

  const formSprites = form?.assetReferences?.battleSprites;
  const riderSprites = sourceRider.assets.battleSprites;

  const direct = formSprites?.[state] ?? riderSprites?.[state] ?? null;
  if (direct) {
    return direct;
  }

  if (options?.allowIdleFallback && state !== 'idle') {
    return formSprites?.idle ?? riderSprites?.idle ?? null;
  }

  return null;
}

/**
 * Resolves the four Skill slots (IDs + definitions) for a Rider and optional active Form.
 *  - UNLOCKABLE_FORM: inherits parent Rider skill slots unless overridden by form.skillReferences.
 *  - INDEPENDENT_VARIANT: resolves against the linked independent Rider definition.
 */
export function resolveRiderSkills(
  parentRider: RiderDefinition,
  form?: RiderFormDefinition | null
): Record<SkillSlotKey, SkillDefinition | null> {
  const sourceRider =
    form?.formType === 'INDEPENDENT_VARIANT' &&
    form.independentRiderId &&
    RIDER_BY_ID[form.independentRiderId]
      ? RIDER_BY_ID[form.independentRiderId]
      : parentRider;
  const overrides = form?.skillReferences ?? null;
  const basicId = overrides?.basicAttack ?? sourceRider.skills.basicAttack;
  const activeId = overrides?.activeSkill ?? sourceRider.skills.activeSkill;
  const ultimateId = overrides?.ultimateSkill ?? sourceRider.skills.ultimateSkill;
  const passiveId = overrides?.passiveSkill ?? sourceRider.skills.passiveSkill;

  return {
    basicAttack: getSkillById(basicId) ?? null,
    activeSkill: getSkillById(activeId) ?? null,
    ultimateSkill: getSkillById(ultimateId) ?? null,
    passiveSkill: getSkillById(passiveId) ?? null,
  };
}

export interface HybridFormValidationReport {
  valid: boolean;
  totalForms: number;
  baseForms: number;
  unlockableForms: number;
  independentVariants: number;
  errors: string[];
}

/**
 * Validates Hybrid Form definitions against:
 *  - Duplicate formId
 *  - Missing / invalid parentRiderId
 *  - Circular independentRiderId <-> parentRiderId references
 *  - Invalid elementOverride or classOverride values
 *  - Missing independentRiderId on INDEPENDENT_VARIANT
 *  - Self-referencing independent variants (prevents incorrect ownership inheritance)
 */
export function validateHybridForms(
  forms: readonly RiderFormDefinition[] = RIDER_FORMS,
  ridersById: Readonly<Record<string, RiderDefinition>> = RIDER_BY_ID
): HybridFormValidationReport {
  const errors: string[] = [];
  const seenFormIds = new Set<string>();
  const variantLinks = new Map<string, string>();
  let baseForms = 0;
  let unlockableForms = 0;
  let independentVariants = 0;

  for (const form of forms) {
    if (seenFormIds.has(form.formId)) {
      errors.push(`Duplicate formId: ${form.formId}`);
    }
    seenFormIds.add(form.formId);

    if (!ridersById[form.parentRiderId]) {
      errors.push(`Form ${form.formId}: invalid parentRiderId "${form.parentRiderId}"`);
    }

    if (form.attributeOverride !== null && !isValidAttribute(form.attributeOverride)) {
      errors.push(`Form ${form.formId}: invalid attributeOverride "${String(form.attributeOverride)}"`);
    }

    if (form.elementOverride !== null && !isValidAttribute(form.elementOverride)) {
      errors.push(`Form ${form.formId}: invalid elementOverride "${String(form.elementOverride)}"`);
    }

    if (form.classOverride !== null && !(form.classOverride in RIDER_CLASSES)) {
      errors.push(`Form ${form.formId}: invalid classOverride "${form.classOverride}"`);
    }

    if (form.formType === 'BASE_FORM') {
      baseForms++;
      if (form.independentRiderId !== null) {
        errors.push(`BASE_FORM ${form.formId} must not reference independentRiderId`);
      }
    } else if (form.formType === 'UNLOCKABLE_FORM') {
      unlockableForms++;
      if (form.independentRiderId !== null) {
        errors.push(`UNLOCKABLE_FORM ${form.formId} must share parent Rider and not set independentRiderId`);
      }
    } else if (form.formType === 'INDEPENDENT_VARIANT') {
      independentVariants++;
      if (!form.independentRiderId) {
        errors.push(`INDEPENDENT_VARIANT ${form.formId} requires independentRiderId`);
      } else if (form.independentRiderId === form.parentRiderId) {
        errors.push(`INDEPENDENT_VARIANT ${form.formId} cannot reference its own parentRiderId`);
      } else if (!ridersById[form.independentRiderId]) {
        errors.push(
          `INDEPENDENT_VARIANT ${form.formId}: invalid independentRiderId "${form.independentRiderId}"`
        );
      } else {
        variantLinks.set(form.independentRiderId, form.parentRiderId);
      }
    }
  }

  // Detect circular parent <-> independent variant chains
  for (const startId of variantLinks.keys()) {
    const visited = new Set<string>();
    let current: string | undefined = startId;
    while (current) {
      if (visited.has(current)) {
        errors.push(`Circular Rider variant reference detected involving "${current}"`);
        break;
      }
      visited.add(current);
      current = variantLinks.get(current);
    }
  }

  return {
    valid: errors.length === 0,
    totalForms: forms.length,
    baseForms,
    unlockableForms,
    independentVariants,
    errors,
  };
}

