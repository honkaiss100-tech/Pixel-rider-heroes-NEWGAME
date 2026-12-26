/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 03.5.3-B
 * Rider Card, Star Enhancement (0★ -> 5★), Duplicate Acquisition Foundation,
 * and Lightweight Hybrid Rider Awakening Data Architecture.
 *
 * Strictly separates:
 *  - Rarity Upgrade (R -> SR -> SSR -> UR via Evolution Cores + Gold)
 *  - Star Enhancement (0★ -> 5★ via Rider Cards / Universal Rider Cards + Gold)
 *  - Rider Awakening (Phase 03.5.3-C ability registry; pending implementation here)
 *
 * Zero executable code in Awakening data records, zero fabricated abilities,
 * zero duplicate Stat Calculators or Inventories.
 */

import {
  MAX_STAR_LEVEL,
  MIN_STAR_LEVEL,
  RIDER_BY_ID,
  STAR_BONUS_PERCENT_PER_STAR,
  getRiderById,
  getStarBonusPercent,
  isValidRarity,
  normalizeCurrentRarity,
  normalizeStarLevelValue,
  resolveCanonicalRiderId,
} from '../riderDatabase';
import type {
  PlayerRiderRecord,
  PlayerRosterSaveData,
  RarityId,
  RiderDefinition,
  RiderFormDefinition,
} from '../riderDatabase';
import type { PassiveTriggerType, SkillEffectType } from '../skillDatabase';
import {
  UNIVERSAL_RIDER_CARD_ID,
  getInventoryItemCount,
  getRiderCardItemId,
} from './itemDatabase';
import type { PlayerInventoryState, RiderCardItemId } from './itemDatabase';
import { resolveProgressionRiderId } from './progressionConfig';
import { isNormalRarity } from './rarityUpgradeConfig';
import { calculateCharacterStats, compareCharacterStats } from './statCalculator';
import type { GrowthStatDelta } from './statCalculator';

export {
  MAX_STAR_LEVEL,
  MIN_STAR_LEVEL,
  STAR_BONUS_PERCENT_PER_STAR,
  getStarBonusPercent,
  normalizeStarLevelValue,
};

// =============================================================================
// CENTRALIZED STAR ENHANCEMENT CONFIGURATION
// =============================================================================

export interface StarEnhancementStepConfig {
  readonly fromStar: 0 | 1 | 2 | 3 | 4;
  readonly toStar: 1 | 2 | 3 | 4 | 5;
  readonly requiredCards: number;
  readonly goldCost: number;
  /** Integer percentage points added additively to HP / ATK / DEF (always 3). */
  readonly additionalStatBonusPercent: number;
  /** Deterministic success rate percentage (always 100 in V1.0). */
  readonly successRatePercent: 100;
}

export const STAR_ENHANCEMENT_CONFIG = {
  minStarLevel: MIN_STAR_LEVEL,
  maxStarLevel: MAX_STAR_LEVEL,
  statBonusPercentPerStar: STAR_BONUS_PERCENT_PER_STAR,
  maxTotalStatBonusPercent: MAX_STAR_LEVEL * STAR_BONUS_PERCENT_PER_STAR,
  /** 5 Universal Rider Cards substitute for 1 missing Rider-specific card. */
  universalCardsPerMissingCard: 5 as const,
  /** 1 Duplicate Rider converts into exactly 1 corresponding Rider Card. */
  riderCardsPerDuplicate: 1 as const,
  eligibleRarities: ['R', 'SR', 'SSR', 'UR'] as readonly RarityId[],
  secretEnhancementEnabled: false as const,
  steps: [
    {
      fromStar: 0,
      toStar: 1,
      requiredCards: 1,
      goldCost: 5000,
      additionalStatBonusPercent: STAR_BONUS_PERCENT_PER_STAR,
      successRatePercent: 100,
    },
    {
      fromStar: 1,
      toStar: 2,
      requiredCards: 2,
      goldCost: 10000,
      additionalStatBonusPercent: STAR_BONUS_PERCENT_PER_STAR,
      successRatePercent: 100,
    },
    {
      fromStar: 2,
      toStar: 3,
      requiredCards: 3,
      goldCost: 20000,
      additionalStatBonusPercent: STAR_BONUS_PERCENT_PER_STAR,
      successRatePercent: 100,
    },
    {
      fromStar: 3,
      toStar: 4,
      requiredCards: 4,
      goldCost: 40000,
      additionalStatBonusPercent: STAR_BONUS_PERCENT_PER_STAR,
      successRatePercent: 100,
    },
    {
      fromStar: 4,
      toStar: 5,
      requiredCards: 5,
      goldCost: 80000,
      additionalStatBonusPercent: STAR_BONUS_PERCENT_PER_STAR,
      successRatePercent: 100,
    },
  ] as readonly StarEnhancementStepConfig[],
} as const;

export function isStarEnhancementEligibleRarity(
  rarity: RarityId | null | undefined
): boolean {
  if (!rarity || !isValidRarity(rarity)) {
    return false;
  }
  return isNormalRarity(rarity);
}

/**
 * Returns the single next sequential Star Enhancement step from `currentStar`,
 * or `null` at Max Star (5) or invalid values.
 */
export function getNextStarEnhancementStep(
  currentStar: number
): StarEnhancementStepConfig | null {
  if (
    typeof currentStar !== 'number' ||
    !Number.isFinite(currentStar) ||
    !Number.isInteger(currentStar)
  ) {
    return null;
  }
  if (currentStar < MIN_STAR_LEVEL || currentStar >= MAX_STAR_LEVEL) {
    return null;
  }
  return (
    STAR_ENHANCEMENT_CONFIG.steps.find((step) => step.fromStar === currentStar) ??
    null
  );
}

export interface TotalStarEnhancementCostSummary {
  readonly requiredCards: number;
  readonly universalCardsIfAllSubstituted: number;
  readonly goldCost: number;
}

/**
 * Computes total remaining Star Enhancement cost from `fromStar` to `targetStar` (default 5).
 */
export function getTotalStarEnhancementCost(
  fromStar: number = 0,
  targetStar: number = MAX_STAR_LEVEL
): TotalStarEnhancementCostSummary {
  const safeFrom = normalizeStarLevelValue(fromStar);
  const safeTo = normalizeStarLevelValue(targetStar);
  let requiredCards = 0;
  let goldCost = 0;
  for (const step of STAR_ENHANCEMENT_CONFIG.steps) {
    if (step.fromStar >= safeFrom && step.toStar <= safeTo) {
      requiredCards += step.requiredCards;
      goldCost += step.goldCost;
    }
  }
  return {
    requiredCards,
    universalCardsIfAllSubstituted:
      requiredCards * STAR_ENHANCEMENT_CONFIG.universalCardsPerMissingCard,
    goldCost,
  };
}

export interface UniversalCardSubstitutionBreakdown {
  readonly requiredCards: number;
  readonly ownedSpecificCards: number;
  readonly ownedUniversalCards: number;
  readonly specificCardsUsed: number;
  readonly missingSpecificCards: number;
  readonly universalCardsRequired: number;
  readonly universalCardsShortfall: number;
  readonly usesUniversalSubstitution: boolean;
  readonly meetsCardRequirement: boolean;
}

/**
 * Authoritative 5:1 Universal Rider Card substitution formula:
 *   specificCardsUsed = min(ownedSpecificCards, requiredCards)
 *   missingSpecificCards = requiredCards - specificCardsUsed
 *   universalCardsRequired = missingSpecificCards * 5
 * Always consumes Rider-specific cards first.
 */
export function calculateUniversalCardSubstitution(
  requiredCards: number,
  ownedSpecificCards: number,
  ownedUniversalCards: number
): UniversalCardSubstitutionBreakdown {
  const safeReq = Math.max(0, Math.floor(requiredCards));
  const safeSpecific = Math.max(0, Math.floor(ownedSpecificCards));
  const safeUniversal = Math.max(0, Math.floor(ownedUniversalCards));

  const specificCardsUsed = Math.min(safeSpecific, safeReq);
  const missingSpecificCards = safeReq - specificCardsUsed;
  const universalCardsRequired =
    missingSpecificCards * STAR_ENHANCEMENT_CONFIG.universalCardsPerMissingCard;
  const universalCardsShortfall = Math.max(0, universalCardsRequired - safeUniversal);
  const usesUniversalSubstitution = universalCardsRequired > 0;
  const meetsCardRequirement = safeUniversal >= universalCardsRequired;

  return {
    requiredCards: safeReq,
    ownedSpecificCards: safeSpecific,
    ownedUniversalCards: safeUniversal,
    specificCardsUsed,
    missingSpecificCards,
    universalCardsRequired,
    universalCardsShortfall,
    usesUniversalSubstitution,
    meetsCardRequirement,
  };
}

// =============================================================================
// LIGHTWEIGHT HYBRID RIDER AWAKENING DATA ARCHITECTURE
// =============================================================================

export const AWAKENING_PENDING_LABEL =
  'AWAKENING ABILITY — PENDING IMPLEMENTATION' as const;

export type AwakeningCategory =
  | 'SKILL_MODIFIER'
  | 'PASSIVE_MODIFIER'
  | 'CONDITIONAL_EFFECT'
  | 'STACK_MODIFIER'
  | 'STATUS_MODIFIER'
  | 'HEALING_MODIFIER'
  | 'SHIELD_MODIFIER'
  | 'COOLDOWN_MODIFIER'
  | 'ACTION_TIMING_MODIFIER'
  | 'STAT_MODIFIER';

export type AwakeningImplementationStatus =
  | 'PENDING'
  | 'DEFINED'
  | 'IMPLEMENTED';

export interface AwakeningTierMeta {
  readonly requiredStar: 1 | 2 | 3 | 4 | 5;
  readonly displayName: string;
  readonly shortLabel: string;
}

export const AWAKENING_TIER_META: readonly AwakeningTierMeta[] = [
  { requiredStar: 1, displayName: 'Awakening I', shortLabel: 'AWK I' },
  { requiredStar: 2, displayName: 'Awakening II', shortLabel: 'AWK II' },
  { requiredStar: 3, displayName: 'Awakening III', shortLabel: 'AWK III' },
  { requiredStar: 4, displayName: 'Awakening IV', shortLabel: 'AWK IV' },
  { requiredStar: 5, displayName: 'True Awakening', shortLabel: 'TRUE' },
] as const;

/**
 * Pure declarative Awakening definition schema for Phase 03.5.3-C.
 * Strictly data-only (NO executable functions or per-Rider scripts).
 */
export interface AwakeningAbilityDefinition {
  readonly awakeningId: string;
  readonly collectibleId: string;
  readonly requiredStar: 1 | 2 | 3 | 4 | 5;
  readonly displayName: string;
  readonly description: string;
  readonly awakeningCategory: AwakeningCategory;
  /** Optional explicit Form scope for future Form-specific Awakening enhancements. */
  readonly formId?: string | null;
  readonly targetSkillId?: string | null;
  readonly triggerType?: PassiveTriggerType | null;
  readonly effectType?: SkillEffectType | null;
  readonly conditionParameters?: Readonly<Record<string, string | number | boolean | null>>;
  readonly effectParameters?: Readonly<Record<string, string | number | boolean | null>>;
  readonly implementationStatus: AwakeningImplementationStatus;
}

/**
 * Centralized Awakening Ability Registry (empty during Phase 03.5.3-B).
 * The 100 Rider-specific Awakening abilities will be populated in Phase 03.5.3-C.
 */
export const AWAKENING_REGISTRY: readonly AwakeningAbilityDefinition[] = Object.freeze([]);

/**
 * Lazy-safe lookup helper returning all registered Awakening definitions for a collectible Rider.
 */
export function getAwakeningAbilitiesForRider(
  collectibleId: string,
  registry: readonly AwakeningAbilityDefinition[] = AWAKENING_REGISTRY,
  formId?: string | null
): readonly AwakeningAbilityDefinition[] {
  const canonicalId = resolveCanonicalRiderId(collectibleId);
  return registry.filter(
    (entry) =>
      entry.collectibleId === canonicalId &&
      (entry.formId === undefined || entry.formId === null || entry.formId === formId)
  );
}

export interface AwakeningTierState {
  readonly requiredStar: 1 | 2 | 3 | 4 | 5;
  readonly tierName: string;
  readonly shortLabel: string;
  /** True when the Rider's current Star Level satisfies this tier's requirement. */
  readonly starRequirementMet: boolean;
  /** True only when a declarative Awakening definition exists in the registry. */
  readonly definitionAvailable: boolean;
  /** True only when the definition is marked IMPLEMENTED. */
  readonly effectImplemented: boolean;
  readonly definition: AwakeningAbilityDefinition | null;
  readonly statusLabel: string;
}

/**
 * Resolves the 5 sequential Awakening tiers for UI display and eligibility checks.
 * Clearly distinguishes:
 *  - Star requirement satisfied
 *  - Awakening definition available
 *  - Awakening effect implemented
 */
export function getAwakeningTierStates(
  collectibleId: string,
  starLevel: number,
  registry: readonly AwakeningAbilityDefinition[] = AWAKENING_REGISTRY,
  formId?: string | null
): readonly AwakeningTierState[] {
  const safeStar = normalizeStarLevelValue(starLevel);
  const defs = getAwakeningAbilitiesForRider(collectibleId, registry, formId);
  return AWAKENING_TIER_META.map((tier) => {
    const def = defs.find((d) => d.requiredStar === tier.requiredStar) ?? null;
    const starRequirementMet = safeStar >= tier.requiredStar;
    const definitionAvailable = def !== null;
    const effectImplemented = def?.implementationStatus === 'IMPLEMENTED';
    const statusLabel = !definitionAvailable
      ? AWAKENING_PENDING_LABEL
      : effectImplemented
        ? 'IMPLEMENTED'
        : 'DEFINED — NOT YET ACTIVE';
    return {
      requiredStar: tier.requiredStar,
      tierName: tier.displayName,
      shortLabel: tier.shortLabel,
      starRequirementMet,
      definitionAvailable,
      effectImplemented,
      definition: def,
      statusLabel,
    };
  });
}

export function getNextAwakeningTierMeta(currentStar: number): AwakeningTierMeta | null {
  const nextStep = getNextStarEnhancementStep(currentStar);
  if (!nextStep) {
    return null;
  }
  return (
    AWAKENING_TIER_META.find((t) => t.requiredStar === nextStep.toStar) ?? null
  );
}

/**
 * Future Battle Session initializer hook.
 * Strictly returns ONLY Awakening abilities whose Star requirement is satisfied
 * AND whose `implementationStatus === 'IMPLEMENTED'`.
 * Returns an empty array in Phase 03.5.3-B so undefined abilities NEVER execute.
 */
export function resolveEligibleAwakeningAbilitiesForBattle(
  collectibleId: string,
  starLevel: number,
  formId?: string | null,
  registry: readonly AwakeningAbilityDefinition[] = AWAKENING_REGISTRY
): readonly AwakeningAbilityDefinition[] {
  const safeStar = normalizeStarLevelValue(starLevel);
  if (safeStar <= 0 || registry.length === 0) {
    return [];
  }
  return getAwakeningAbilitiesForRider(collectibleId, registry, formId).filter(
    (entry) =>
      safeStar >= entry.requiredStar && entry.implementationStatus === 'IMPLEMENTED'
  );
}

// =============================================================================
// DUPLICATE RIDER ACQUISITION FOUNDATION (FUTURE SUMMON INTEGRATION)
// =============================================================================

export interface RiderAcquisitionOutcome {
  readonly ok: boolean;
  readonly error?: string;
  readonly inputRiderId: string;
  readonly collectibleId: string | null;
  readonly kind: 'FIRST_ACQUISITION' | 'DUPLICATE_CONVERSION' | 'INVALID';
  readonly grantedCardItemId: RiderCardItemId | null;
  readonly grantedCardQuantity: number;
}

export interface RiderAcquisitionResult {
  readonly ok: boolean;
  readonly error?: string;
  readonly outcome: RiderAcquisitionOutcome;
  readonly nextRoster: PlayerRosterSaveData;
  readonly nextInventory: PlayerInventoryState;
}

export interface BatchRiderAcquisitionResult {
  readonly ok: boolean;
  readonly outcomes: readonly RiderAcquisitionOutcome[];
  readonly nextRoster: PlayerRosterSaveData;
  readonly nextInventory: PlayerInventoryState;
}

function isFiniteNonNegativeInt(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value >= 0
  );
}

/**
 * Atomic single-Rider acquisition handler:
 *  - First Acquisition: unlocks Rider, initializes Level 1 / EXP 0 / LB 0 / Star 0 /
 *    Current Rarity = Original Rarity, grants NO duplicate Rider Card.
 *  - Duplicate Acquisition: preserves ALL existing progression & ownership records,
 *    grants EXACTLY 1 corresponding Rider Card (`rider_card_[canonicalCollectibleId]`).
 *
 * Uses collectible identity (never display name).
 */
export function acquireRider(
  roster: PlayerRosterSaveData,
  inventory: PlayerInventoryState,
  rawRiderId: string
): RiderAcquisitionResult {
  const trimmedId = typeof rawRiderId === 'string' ? rawRiderId.trim() : '';
  const riderDef = trimmedId ? getRiderById(trimmedId) : undefined;

  if (!riderDef) {
    return {
      ok: false,
      error: `Invalid collectible Rider ID "${String(rawRiderId)}".`,
      outcome: {
        ok: false,
        error: `Invalid collectible Rider ID "${String(rawRiderId)}".`,
        inputRiderId: String(rawRiderId ?? ''),
        collectibleId: null,
        kind: 'INVALID',
        grantedCardItemId: null,
        grantedCardQuantity: 0,
      },
      nextRoster: roster,
      nextInventory: inventory,
    };
  }

  const collectibleId = riderDef.id;
  const existing = roster.ownedRiders[collectibleId];
  const isAlreadyOwned = existing?.ownershipStatus === 'OWNED';

  if (!isAlreadyOwned) {
    const newRecord: PlayerRiderRecord = {
      riderId: collectibleId,
      ownershipStatus: 'OWNED',
      level: 1,
      currentExp: 0,
      limitBreakStage: 0,
      pendingBattleExp: 0,
      currentRarity: normalizeCurrentRarity(riderDef.rarity, riderDef.rarity),
      starLevel: 0,
      unlockedForms: [riderDef.baseForm],
    };

    const nextRoster: PlayerRosterSaveData = {
      ...roster,
      ownedRiders: {
        ...roster.ownedRiders,
        [collectibleId]: newRecord,
      },
    };

    return {
      ok: true,
      outcome: {
        ok: true,
        inputRiderId: rawRiderId,
        collectibleId,
        kind: 'FIRST_ACQUISITION',
        grantedCardItemId: null,
        grantedCardQuantity: 0,
      },
      nextRoster,
      nextInventory: inventory,
    };
  }

  // Duplicate acquisition -> preserve ALL character progression, grant exactly 1 Rider Card
  const cardItemId = getRiderCardItemId(collectibleId);
  const currentCardCount = getInventoryItemCount(inventory, cardItemId);
  const grantedQty = STAR_ENHANCEMENT_CONFIG.riderCardsPerDuplicate;

  const nextInventory: PlayerInventoryState = {
    ...inventory,
    items: {
      ...inventory.items,
      [cardItemId]: currentCardCount + grantedQty,
    },
  };

  return {
    ok: true,
    outcome: {
      ok: true,
      inputRiderId: rawRiderId,
      collectibleId,
      kind: 'DUPLICATE_CONVERSION',
      grantedCardItemId: cardItemId,
      grantedCardQuantity: grantedQty,
    },
    nextRoster: roster,
    nextInventory,
  };
}

/**
 * Atomic sequential batch acquisition handler (e.g., future multi-summon results).
 * If any ID in the batch is invalid, rolls back all changes cleanly.
 * Handles repeated IDs within the same batch correctly (first unlocks, subsequent convert to cards).
 */
export function acquireRidersBatch(
  roster: PlayerRosterSaveData,
  inventory: PlayerInventoryState,
  riderIds: readonly string[]
): BatchRiderAcquisitionResult {
  if (!Array.isArray(riderIds)) {
    return {
      ok: false,
      outcomes: [],
      nextRoster: roster,
      nextInventory: inventory,
    };
  }

  let workingRoster = roster;
  let workingInventory = inventory;
  const outcomes: RiderAcquisitionOutcome[] = [];

  for (const id of riderIds) {
    const step = acquireRider(workingRoster, workingInventory, id);
    if (!step.ok) {
      return {
        ok: false,
        outcomes: [...outcomes, step.outcome],
        nextRoster: roster,
        nextInventory: inventory,
      };
    }
    workingRoster = step.nextRoster;
    workingInventory = step.nextInventory;
    outcomes.push(step.outcome);
  }

  return {
    ok: true,
    outcomes,
    nextRoster: workingRoster,
    nextInventory: workingInventory,
  };
}

// =============================================================================
// STAR ENHANCEMENT PREVIEW & ATOMIC TRANSACTION ENGINE
// =============================================================================

export type StarEnhancementStatus =
  | 'ELIGIBLE'
  | 'BLOCKED'
  | 'MAX_STAR'
  | 'UNAVAILABLE_SECRET'
  | 'UNOWNED'
  | 'UNASSIGNED';

export interface StarEnhancementSnapshot {
  readonly riderId: string;
  readonly originalRarity: RarityId | null;
  readonly currentRarity: RarityId | null;
  readonly starLevel: number;
  readonly level: number;
  readonly limitBreakStage: number;
  readonly specificCardCount: number;
  readonly universalCardCount: number;
  readonly gold: number;
}

export interface StarEnhancementInput {
  readonly riderId: string;
  readonly form?: RiderFormDefinition | null;
  /** Optional snapshot from preview to reject stale transactions. */
  readonly expectedSnapshot?: StarEnhancementSnapshot | null;
  /** Optional explicit expected current star to block replays. */
  readonly expectedCurrentStar?: number | null;
  /** Optional explicit expected target star to prevent star skipping. */
  readonly expectedTargetStar?: number | null;
  /** Optional explicit card item ID check to prevent using unrelated Rider Cards. */
  readonly suppliedCardItemId?: string | null;
}

export interface ExecuteStarEnhancementInput extends StarEnhancementInput {
  /** Explicit player confirmation flag required before consuming any resources. */
  readonly confirmed: boolean;
  /** Explicit confirmation flag required whenever Universal Rider Cards will be consumed. */
  readonly confirmUniversalSubstitution?: boolean;
}

export interface StarEnhancementPreview {
  readonly valid: boolean;
  readonly status: StarEnhancementStatus;
  readonly errors: readonly string[];
  readonly riderId: string;
  readonly progressionRiderId: string;
  readonly formId: string | null;
  readonly originalRarity: RarityId | null;
  readonly currentRarity: RarityId | null;
  readonly currentStar: number;
  readonly targetStar: number | null;
  readonly stepConfig: StarEnhancementStepConfig | null;
  readonly snapshot: StarEnhancementSnapshot | null;
  readonly cardItemId: RiderCardItemId | null;
  readonly universalCardItemId: typeof UNIVERSAL_RIDER_CARD_ID;
  readonly substitution: UniversalCardSubstitutionBreakdown;
  readonly requiredGold: number;
  readonly availableGold: number;
  readonly missingGold: number;
  readonly meetsGold: boolean;
  readonly successRatePercent: 100;
  readonly currentStarBonusPercent: number;
  readonly projectedStarBonusPercent: number;
  readonly currentRarityBonusPercent: number;
  readonly currentTotalBonusPercent: number;
  readonly projectedTotalBonusPercent: number;
  readonly currentStats: {
    readonly hp: number;
    readonly attack: number;
    readonly defense: number;
    readonly speed: number;
  };
  readonly projectedStats: {
    readonly hp: number;
    readonly attack: number;
    readonly defense: number;
    readonly speed: number;
  };
  readonly statDeltas: GrowthStatDelta;
  readonly nextAwakeningTier: AwakeningTierMeta | null;
  readonly awakeningTiers: readonly AwakeningTierState[];
}

export interface StarEnhancementTransactionResult {
  readonly ok: boolean;
  readonly error?: string;
  readonly nextRoster: PlayerRosterSaveData;
  readonly nextInventory: PlayerInventoryState;
  readonly summary: StarEnhancementPreview | null;
}

export function starSnapshotsMatch(
  a: StarEnhancementSnapshot | null | undefined,
  b: StarEnhancementSnapshot | null | undefined
): boolean {
  if (!a || !b) return false;
  return (
    a.riderId === b.riderId &&
    a.originalRarity === b.originalRarity &&
    a.currentRarity === b.currentRarity &&
    a.starLevel === b.starLevel &&
    a.level === b.level &&
    a.limitBreakStage === b.limitBreakStage &&
    a.specificCardCount === b.specificCardCount &&
    a.universalCardCount === b.universalCardCount &&
    a.gold === b.gold
  );
}

/**
 * Pure preview resolver for Star Enhancement UI and atomic commit validation.
 * Uses the single authoritative Stat Calculator so previewed HP/ATK/DEF ALWAYS
 * match committed post-enhancement stats identically.
 */
export function previewStarEnhancement(
  roster: PlayerRosterSaveData,
  inventory: PlayerInventoryState,
  input: StarEnhancementInput
): StarEnhancementPreview {
  const errors: string[] = [];
  const progressionRiderId = resolveProgressionRiderId(input.riderId, input.form);
  const riderDef: RiderDefinition | undefined =
    input.form?.formType === 'INDEPENDENT_VARIANT' &&
    input.form.independentRiderId &&
    RIDER_BY_ID[input.form.independentRiderId]
      ? RIDER_BY_ID[input.form.independentRiderId]
      : RIDER_BY_ID[progressionRiderId] ?? RIDER_BY_ID[input.riderId];

  const zeroDeltas: GrowthStatDelta = { hp: 0, attack: 0, defense: 0 };
  const emptySub: UniversalCardSubstitutionBreakdown = {
    requiredCards: 0,
    ownedSpecificCards: 0,
    ownedUniversalCards: 0,
    specificCardsUsed: 0,
    missingSpecificCards: 0,
    universalCardsRequired: 0,
    universalCardsShortfall: 0,
    usesUniversalSubstitution: false,
    meetsCardRequirement: false,
  };
  const baseStatsFallback = {
    hp: riderDef?.baseStats.hp ?? 0,
    attack: riderDef?.baseStats.attack ?? 0,
    defense: riderDef?.baseStats.defense ?? 0,
    speed: riderDef?.baseStats.speed ?? 0,
  };
  const rawGold = inventory.gold;
  const goldValid = isFiniteNonNegativeInt(rawGold);
  const availableGold = goldValid ? rawGold : 0;

  if (!riderDef) {
    return {
      valid: false,
      status: 'UNASSIGNED',
      errors: ['Rider definition not found.'],
      riderId: input.riderId,
      progressionRiderId,
      formId: input.form?.formId ?? null,
      originalRarity: null,
      currentRarity: null,
      currentStar: 0,
      targetStar: null,
      stepConfig: null,
      snapshot: null,
      cardItemId: null,
      universalCardItemId: UNIVERSAL_RIDER_CARD_ID,
      substitution: emptySub,
      requiredGold: 0,
      availableGold,
      missingGold: 0,
      meetsGold: false,
      successRatePercent: 100,
      currentStarBonusPercent: 0,
      projectedStarBonusPercent: 0,
      currentRarityBonusPercent: 0,
      currentTotalBonusPercent: 0,
      projectedTotalBonusPercent: 0,
      currentStats: baseStatsFallback,
      projectedStats: baseStatsFallback,
      statDeltas: zeroDeltas,
      nextAwakeningTier: null,
      awakeningTiers: [],
    };
  }

  const originalRarity = riderDef.rarity;
  const cardItemId = getRiderCardItemId(progressionRiderId);
  const statRider =
    input.form?.formType === 'INDEPENDENT_VARIANT'
      ? riderDef
      : RIDER_BY_ID[progressionRiderId] ?? riderDef;
  const statForm = input.form?.formType === 'INDEPENDENT_VARIANT' ? null : input.form;

  const rawSpecific = inventory.items[cardItemId];
  const rawUniversal = inventory.items[UNIVERSAL_RIDER_CARD_ID];
  const specificValid = rawSpecific === undefined || isFiniteNonNegativeInt(rawSpecific);
  const universalValid = rawUniversal === undefined || isFiniteNonNegativeInt(rawUniversal);
  const ownedSpecificCards = specificValid ? (rawSpecific ?? 0) : 0;
  const ownedUniversalCards = universalValid ? (rawUniversal ?? 0) : 0;

  if (!originalRarity || !isValidRarity(originalRarity)) {
    return {
      valid: false,
      status: 'UNASSIGNED',
      errors: ['Rider Rarity is not assigned.'],
      riderId: riderDef.id,
      progressionRiderId,
      formId: input.form?.formId ?? null,
      originalRarity: null,
      currentRarity: null,
      currentStar: 0,
      targetStar: null,
      stepConfig: null,
      snapshot: null,
      cardItemId,
      universalCardItemId: UNIVERSAL_RIDER_CARD_ID,
      substitution: {
        ...emptySub,
        ownedSpecificCards,
        ownedUniversalCards,
      },
      requiredGold: 0,
      availableGold,
      missingGold: 0,
      meetsGold: false,
      successRatePercent: 100,
      currentStarBonusPercent: 0,
      projectedStarBonusPercent: 0,
      currentRarityBonusPercent: 0,
      currentTotalBonusPercent: 0,
      projectedTotalBonusPercent: 0,
      currentStats: baseStatsFallback,
      projectedStats: baseStatsFallback,
      statDeltas: zeroDeltas,
      nextAwakeningTier: null,
      awakeningTiers: getAwakeningTierStates(progressionRiderId, 0, AWAKENING_REGISTRY, input.form?.formId),
    };
  }

  const record = roster.ownedRiders[progressionRiderId];
  const isOwned = record?.ownershipStatus === 'OWNED';

  if (!isOwned || !record) {
    const baseCalc = calculateCharacterStats(statRider, {
      form: statForm,
      level: 1,
      limitBreakStage: 0,
      originalRarity,
      currentRarity: originalRarity,
      starLevel: 0,
    });
    const baseView = {
      hp: baseCalc.finalStats.hp,
      attack: baseCalc.finalStats.attack,
      defense: baseCalc.finalStats.defense,
      speed: baseCalc.finalStats.speed,
    };
    return {
      valid: false,
      status: 'UNOWNED',
      errors: ['Only owned Riders can undergo Star Enhancement.'],
      riderId: riderDef.id,
      progressionRiderId,
      formId: input.form?.formId ?? null,
      originalRarity,
      currentRarity: originalRarity,
      currentStar: 0,
      targetStar: null,
      stepConfig: null,
      snapshot: null,
      cardItemId,
      universalCardItemId: UNIVERSAL_RIDER_CARD_ID,
      substitution: {
        ...emptySub,
        ownedSpecificCards,
        ownedUniversalCards,
      },
      requiredGold: 0,
      availableGold,
      missingGold: 0,
      meetsGold: false,
      successRatePercent: 100,
      currentStarBonusPercent: 0,
      projectedStarBonusPercent: 0,
      currentRarityBonusPercent: 0,
      currentTotalBonusPercent: 0,
      projectedTotalBonusPercent: 0,
      currentStats: baseView,
      projectedStats: baseView,
      statDeltas: zeroDeltas,
      nextAwakeningTier: null,
      awakeningTiers: getAwakeningTierStates(progressionRiderId, 0, AWAKENING_REGISTRY, input.form?.formId),
    };
  }

  const rawStar = record.starLevel;
  const starValid =
    rawStar === undefined ||
    (typeof rawStar === 'number' &&
      Number.isFinite(rawStar) &&
      Number.isInteger(rawStar) &&
      rawStar >= MIN_STAR_LEVEL &&
      rawStar <= MAX_STAR_LEVEL);
  const currentStar = normalizeStarLevelValue(rawStar);
  const currentLevel =
    typeof record.level === 'number' && Number.isFinite(record.level)
      ? Math.max(1, Math.min(100, Math.floor(record.level)))
      : 1;
  const rawStage = record.limitBreakStage ?? record.ascensionStage ?? 0;
  const currentLimitBreakStage =
    typeof rawStage === 'number' && Number.isFinite(rawStage)
      ? Math.max(0, Math.min(4, Math.floor(rawStage)))
      : 0;
  const currentRarity =
    normalizeCurrentRarity(originalRarity, record.currentRarity) ?? originalRarity;

  const snapshot: StarEnhancementSnapshot = {
    riderId: progressionRiderId,
    originalRarity,
    currentRarity,
    starLevel: currentStar,
    level: currentLevel,
    limitBreakStage: currentLimitBreakStage,
    specificCardCount: ownedSpecificCards,
    universalCardCount: ownedUniversalCards,
    gold: availableGold,
  };

  const currentCalc = calculateCharacterStats(statRider, {
    form: statForm,
    level: currentLevel,
    limitBreakStage: currentLimitBreakStage,
    originalRarity,
    currentRarity,
    starLevel: currentStar,
  });
  const currentView = {
    hp: currentCalc.finalStats.hp,
    attack: currentCalc.finalStats.attack,
    defense: currentCalc.finalStats.defense,
    speed: currentCalc.finalStats.speed,
  };
  const awakeningTiers = getAwakeningTierStates(
    progressionRiderId,
    currentStar,
    AWAKENING_REGISTRY,
    input.form?.formId
  );

  // SECRET Star Enhancement is explicitly unavailable in Phase 03.5.3-B
  if (!isStarEnhancementEligibleRarity(originalRarity)) {
    return {
      valid: false,
      status: 'UNAVAILABLE_SECRET',
      errors: ['STAR ENHANCEMENT UNAVAILABLE'],
      riderId: riderDef.id,
      progressionRiderId,
      formId: input.form?.formId ?? null,
      originalRarity,
      currentRarity,
      currentStar,
      targetStar: null,
      stepConfig: null,
      snapshot,
      cardItemId,
      universalCardItemId: UNIVERSAL_RIDER_CARD_ID,
      substitution: {
        ...emptySub,
        ownedSpecificCards,
        ownedUniversalCards,
      },
      requiredGold: 0,
      availableGold,
      missingGold: 0,
      meetsGold: false,
      successRatePercent: 100,
      currentStarBonusPercent: currentCalc.starBonusPercent,
      projectedStarBonusPercent: currentCalc.starBonusPercent,
      currentRarityBonusPercent: currentCalc.rarityBonusPercent,
      currentTotalBonusPercent: currentCalc.totalProgressionBonusPercent,
      projectedTotalBonusPercent: currentCalc.totalProgressionBonusPercent,
      currentStats: currentView,
      projectedStats: currentView,
      statDeltas: zeroDeltas,
      nextAwakeningTier: null,
      awakeningTiers,
    };
  }

  const nextStep = getNextStarEnhancementStep(currentStar);
  if (!nextStep) {
    return {
      valid: false,
      status: 'MAX_STAR',
      errors: ['MAX STAR LEVEL'],
      riderId: riderDef.id,
      progressionRiderId,
      formId: input.form?.formId ?? null,
      originalRarity,
      currentRarity,
      currentStar,
      targetStar: null,
      stepConfig: null,
      snapshot,
      cardItemId,
      universalCardItemId: UNIVERSAL_RIDER_CARD_ID,
      substitution: {
        ...emptySub,
        ownedSpecificCards,
        ownedUniversalCards,
      },
      requiredGold: 0,
      availableGold,
      missingGold: 0,
      meetsGold: false,
      successRatePercent: 100,
      currentStarBonusPercent: currentCalc.starBonusPercent,
      projectedStarBonusPercent: currentCalc.starBonusPercent,
      currentRarityBonusPercent: currentCalc.rarityBonusPercent,
      currentTotalBonusPercent: currentCalc.totalProgressionBonusPercent,
      projectedTotalBonusPercent: currentCalc.totalProgressionBonusPercent,
      currentStats: currentView,
      projectedStats: currentView,
      statDeltas: zeroDeltas,
      nextAwakeningTier: null,
      awakeningTiers,
    };
  }

  if (!starValid) {
    errors.push('Invalid Star Level state detected.');
  }
  if (!goldValid) {
    errors.push('Invalid Gold balance detected.');
  }
  if (!specificValid) {
    errors.push(`Invalid ${cardItemId} balance detected.`);
  }
  if (!universalValid) {
    errors.push(`Invalid ${UNIVERSAL_RIDER_CARD_ID} balance detected.`);
  }
  if (input.expectedSnapshot && !starSnapshotsMatch(snapshot, input.expectedSnapshot)) {
    errors.push('Preview is stale — progression or inventory has changed.');
  }
  if (
    input.expectedCurrentStar !== undefined &&
    input.expectedCurrentStar !== null &&
    input.expectedCurrentStar !== currentStar
  ) {
    errors.push('Star Level mismatch — please refresh before enhancing.');
  }
  if (
    input.expectedTargetStar !== undefined &&
    input.expectedTargetStar !== null &&
    input.expectedTargetStar !== nextStep.toStar
  ) {
    errors.push(
      `Invalid target Star Level (${input.expectedTargetStar}). Only sequential enhancement ${currentStar}★ → ${nextStep.toStar}★ is allowed.`
    );
  }
  if (
    input.suppliedCardItemId !== undefined &&
    input.suppliedCardItemId !== null &&
    input.suppliedCardItemId !== cardItemId
  ) {
    errors.push(
      `Invalid Rider Card supplied. This Rider requires ${cardItemId}.`
    );
  }

  const substitution = calculateUniversalCardSubstitution(
    nextStep.requiredCards,
    ownedSpecificCards,
    ownedUniversalCards
  );
  const meetsGold = goldValid && availableGold >= nextStep.goldCost;
  const missingGold = Math.max(0, nextStep.goldCost - availableGold);

  if (!substitution.meetsCardRequirement) {
    errors.push(
      `Insufficient Rider Cards (short ${substitution.missingSpecificCards} Rider Card / ${substitution.universalCardsShortfall} Universal Rider Cards).`
    );
  }
  if (!meetsGold) {
    errors.push(
      `Insufficient Gold (need ${nextStep.goldCost.toLocaleString()}, own ${availableGold.toLocaleString()}).`
    );
  }

  const projectedCalc = calculateCharacterStats(statRider, {
    form: statForm,
    level: currentLevel,
    limitBreakStage: currentLimitBreakStage,
    originalRarity,
    currentRarity,
    starLevel: nextStep.toStar,
  });
  const comparison = compareCharacterStats(currentCalc, projectedCalc);

  return {
    valid: errors.length === 0,
    status: errors.length === 0 ? 'ELIGIBLE' : 'BLOCKED',
    errors,
    riderId: riderDef.id,
    progressionRiderId,
    formId: input.form?.formId ?? null,
    originalRarity,
    currentRarity,
    currentStar,
    targetStar: nextStep.toStar,
    stepConfig: nextStep,
    snapshot,
    cardItemId,
    universalCardItemId: UNIVERSAL_RIDER_CARD_ID,
    substitution,
    requiredGold: nextStep.goldCost,
    availableGold,
    missingGold,
    meetsGold,
    successRatePercent: nextStep.successRatePercent,
    currentStarBonusPercent: currentCalc.starBonusPercent,
    projectedStarBonusPercent: projectedCalc.starBonusPercent,
    currentRarityBonusPercent: currentCalc.rarityBonusPercent,
    currentTotalBonusPercent: currentCalc.totalProgressionBonusPercent,
    projectedTotalBonusPercent: projectedCalc.totalProgressionBonusPercent,
    currentStats: currentView,
    projectedStats: {
      hp: projectedCalc.finalStats.hp,
      attack: projectedCalc.finalStats.attack,
      defense: projectedCalc.finalStats.defense,
      speed: projectedCalc.finalStats.speed,
    },
    statDeltas: comparison.deltas,
    nextAwakeningTier: getNextAwakeningTierMeta(currentStar),
    awakeningTiers,
  };
}

/**
 * Atomically executes a sequential Star Enhancement transaction (0★ -> 1★ ... -> 5★).
 * Guarantees:
 *  - Explicit confirmation required before consuming any resources.
 *  - Explicit Universal Card substitution confirmation required when Universal Cards > 0.
 *  - Consumes Rider-specific cards first, then exact missing * 5 Universal Cards.
 *  - Never skips Star Levels, downgrades, or modifies Rarity / Level / EXP / LB.
 *  - On any failure, returns the EXACT original roster & inventory unchanged.
 */
export function executeStarEnhancement(
  roster: PlayerRosterSaveData,
  inventory: PlayerInventoryState,
  input: ExecuteStarEnhancementInput
): StarEnhancementTransactionResult {
  if (!input.confirmed) {
    return {
      ok: false,
      error: 'Confirmation is required before consuming Rider Cards and Gold.',
      nextRoster: roster,
      nextInventory: inventory,
      summary: null,
    };
  }

  const preview = previewStarEnhancement(roster, inventory, input);
  if (
    !preview.valid ||
    !preview.stepConfig ||
    preview.targetStar === null ||
    !preview.cardItemId ||
    !preview.snapshot
  ) {
    return {
      ok: false,
      error: preview.errors[0] ?? 'Star Enhancement requirements not met.',
      nextRoster: roster,
      nextInventory: inventory,
      summary: null,
    };
  }

  // Never silently consume Universal Rider Cards
  if (
    preview.substitution.usesUniversalSubstitution &&
    !input.confirmUniversalSubstitution
  ) {
    return {
      ok: false,
      error:
        'Explicit confirmation is required before consuming Universal Rider Cards.',
      nextRoster: roster,
      nextInventory: inventory,
      summary: null,
    };
  }

  const prevRecord = roster.ownedRiders[preview.progressionRiderId];
  if (!prevRecord || prevRecord.ownershipStatus !== 'OWNED') {
    return {
      ok: false,
      error: 'Only owned Riders can undergo Star Enhancement.',
      nextRoster: roster,
      nextInventory: inventory,
      summary: null,
    };
  }

  const currentSpecificQty = getInventoryItemCount(inventory, preview.cardItemId);
  const currentUniversalQty = getInventoryItemCount(
    inventory,
    UNIVERSAL_RIDER_CARD_ID
  );
  const currentGold = inventory.gold;

  const nextSpecificQty =
    currentSpecificQty - preview.substitution.specificCardsUsed;
  const nextUniversalQty =
    currentUniversalQty - preview.substitution.universalCardsRequired;
  const nextGold = currentGold - preview.requiredGold;

  if (nextSpecificQty < 0 || nextUniversalQty < 0 || nextGold < 0) {
    return {
      ok: false,
      error: 'Insufficient resources — negative balance prevented.',
      nextRoster: roster,
      nextInventory: inventory,
      summary: null,
    };
  }

  const nextItems = {
    ...inventory.items,
    [preview.cardItemId]: nextSpecificQty,
    [UNIVERSAL_RIDER_CARD_ID]: nextUniversalQty,
  };

  const nextInventory: PlayerInventoryState = {
    ...inventory,
    gold: nextGold,
    items: nextItems,
  };

  // Update ONLY starLevel — preserve Original/Current Rarity, Level, EXP,
  // Pending Battle EXP, Limit Break Stage, skills, forms, and ownership.
  const nextRecord: PlayerRiderRecord = {
    ...prevRecord,
    starLevel: preview.targetStar,
  };

  const nextRoster: PlayerRosterSaveData = {
    ...roster,
    ownedRiders: {
      ...roster.ownedRiders,
      [preview.progressionRiderId]: nextRecord,
    },
  };

  return {
    ok: true,
    nextRoster,
    nextInventory,
    summary: preview,
  };
}
