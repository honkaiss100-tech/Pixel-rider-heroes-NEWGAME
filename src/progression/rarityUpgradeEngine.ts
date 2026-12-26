/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 03.5.3-A Atomic Rarity Upgrade Engine
 *
 * Pure, deterministic, validated transaction engine for sequential Rarity Upgrades:
 *   R -> SR -> SSR -> UR
 *
 * Security & Transaction Integrity:
 *  - Validates ownership, canonical identity, Original/Current Rarity, next tier,
 *    Level, Limit Break stage, exact target-tier Evolution Core ID & balance, Gold balance,
 *    finite non-negative integer balances, confirmation flag, and snapshot freshness.
 *  - Rejects tier skipping, downgrades, UR -> SECRET, SECRET upgrades, unowned upgrades,
 *    wrong Evolution Core substitution, stale previews, and replay confirmations.
 *  - Preserves Level, currentExp, pendingBattleExp, Limit Break stage, ownership,
 *    skill definitions/levels, equipment/crest/potential refs, unlocked forms, and team membership.
 */

import {
  RARITIES,
  RIDER_BY_ID,
  isValidRarity,
  normalizeCurrentRarity,
  normalizeStarLevelValue,
} from '../riderDatabase';
import type {
  PlayerRiderRecord,
  PlayerRosterSaveData,
  RarityId,
  RiderFormDefinition,
} from '../riderDatabase';
import { ITEM_BY_ID } from './itemDatabase';
import type { EvolutionCoreId, PlayerInventoryState } from './itemDatabase';
import { getLimitBreakRomanLabel, resolveProgressionRiderId } from './progressionConfig';
import { getRiderProgressionSnapshot } from './progressionEngine';
import {
  getAccumulatedRarityBonusPercent,
  getNextRarityUpgradeStep,
  isNormalRarity,
} from './rarityUpgradeConfig';
import type {
  RarityUpgradeStepConfig,
  UpgradableTargetRarityId,
} from './rarityUpgradeConfig';
import { calculateCharacterStats, compareCharacterStats } from './statCalculator';
import type { GrowthStatDelta } from './statCalculator';

export type RarityUpgradeStatus =
  | 'ELIGIBLE'
  | 'BLOCKED'
  | 'MAX_RARITY'
  | 'EXCLUSIVE_RARITY'
  | 'UNOWNED'
  | 'UNASSIGNED';

export interface RarityUpgradeSnapshot {
  readonly riderId: string;
  readonly originalRarity: RarityId | null;
  readonly currentRarity: RarityId | null;
  readonly level: number;
  readonly limitBreakStage: number;
}

export interface RarityUpgradeInput {
  readonly riderId: string;
  readonly form?: RiderFormDefinition | null;
  /** Optional explicit snapshot from preview to reject stale confirmations. */
  readonly expectedSnapshot?: RarityUpgradeSnapshot | null;
  /** Optional explicit target tier validation to prevent tier skipping / double upgrades. */
  readonly expectedTargetRarity?: UpgradableTargetRarityId | null;
  /** Optional explicit current rarity validation to block replay transactions. */
  readonly expectedCurrentRarity?: RarityId | null;
  /** Optional explicit Evolution Core item ID check (rejects wrong/mixed-tier substitution). */
  readonly suppliedEvolutionCoreItemId?: string | null;
}

export interface ExecuteRarityUpgradeInput extends RarityUpgradeInput {
  /** Explicit user confirmation flag required before consuming any resources. */
  readonly confirmed: boolean;
}

export interface RarityUpgradePreview {
  readonly valid: boolean;
  readonly status: RarityUpgradeStatus;
  readonly errors: readonly string[];
  readonly riderId: string;
  readonly progressionRiderId: string;
  readonly formId: string | null;
  readonly originalRarity: RarityId | null;
  readonly currentRarity: RarityId | null;
  readonly targetRarity: UpgradableTargetRarityId | null;
  readonly stepConfig: RarityUpgradeStepConfig | null;
  readonly snapshot: RarityUpgradeSnapshot | null;
  readonly currentLevel: number;
  readonly requiredLevel: number;
  readonly meetsLevel: boolean;
  readonly currentLimitBreakStage: number;
  readonly requiredLimitBreakStage: number;
  readonly meetsLimitBreak: boolean;
  readonly requiredCoreItemId: EvolutionCoreId | null;
  readonly requiredCoreAmount: number;
  readonly ownedCoreAmount: number;
  readonly meetsCore: boolean;
  readonly requiredGold: number;
  readonly availableGold: number;
  readonly meetsGold: boolean;
  readonly successRatePercent: number;
  readonly currentBonusPercent: number;
  readonly projectedBonusPercent: number;
  readonly additionalBonusPercent: number;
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
}

export interface RarityUpgradeTransactionResult {
  readonly ok: boolean;
  readonly error?: string;
  readonly nextRoster: PlayerRosterSaveData;
  readonly nextInventory: PlayerInventoryState;
  readonly summary: RarityUpgradePreview | null;
}

function isFiniteNonNegativeInt(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Number.isInteger(value) &&
    value >= 0
  );
}

export function raritySnapshotsMatch(
  a: RarityUpgradeSnapshot | null | undefined,
  b: RarityUpgradeSnapshot | null | undefined
): boolean {
  if (!a || !b) return false;
  return (
    a.riderId === b.riderId &&
    a.originalRarity === b.originalRarity &&
    a.currentRarity === b.currentRarity &&
    a.level === b.level &&
    a.limitBreakStage === b.limitBreakStage
  );
}

/**
 * Pure preview resolver for the Rarity Upgrade UI and atomic commit validation.
 * Uses the single authoritative Stat Calculator so previewed HP/ATK/DEF ALWAYS
 * match committed post-upgrade stats exactly.
 */
export function previewRarityUpgrade(
  roster: PlayerRosterSaveData,
  inventory: PlayerInventoryState,
  input: RarityUpgradeInput
): RarityUpgradePreview {
  const errors: string[] = [];
  const progressionRiderId = resolveProgressionRiderId(input.riderId, input.form);
  const riderDef =
    input.form?.formType === 'INDEPENDENT_VARIANT' &&
    input.form.independentRiderId &&
    RIDER_BY_ID[input.form.independentRiderId]
      ? RIDER_BY_ID[input.form.independentRiderId]
      : RIDER_BY_ID[progressionRiderId] ?? RIDER_BY_ID[input.riderId];

  const baseStatsFallback = {
    hp: riderDef?.baseStats.hp ?? 0,
    attack: riderDef?.baseStats.attack ?? 0,
    defense: riderDef?.baseStats.defense ?? 0,
    speed: riderDef?.baseStats.speed ?? 0,
  };
  const zeroDeltas: GrowthStatDelta = { hp: 0, attack: 0, defense: 0 };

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
      targetRarity: null,
      stepConfig: null,
      snapshot: null,
      currentLevel: 1,
      requiredLevel: 0,
      meetsLevel: false,
      currentLimitBreakStage: 0,
      requiredLimitBreakStage: 0,
      meetsLimitBreak: false,
      requiredCoreItemId: null,
      requiredCoreAmount: 0,
      ownedCoreAmount: 0,
      meetsCore: false,
      requiredGold: 0,
      availableGold: isFiniteNonNegativeInt(inventory.gold) ? inventory.gold : 0,
      meetsGold: false,
      successRatePercent: 100,
      currentBonusPercent: 0,
      projectedBonusPercent: 0,
      additionalBonusPercent: 0,
      currentStats: baseStatsFallback,
      projectedStats: baseStatsFallback,
      statDeltas: zeroDeltas,
    };
  }

  const originalRarity = riderDef.rarity;
  const rawGold = inventory.gold;
  const goldValid = isFiniteNonNegativeInt(rawGold);
  const availableGold = goldValid ? rawGold : 0;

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
      targetRarity: null,
      stepConfig: null,
      snapshot: null,
      currentLevel: 1,
      requiredLevel: 0,
      meetsLevel: false,
      currentLimitBreakStage: 0,
      requiredLimitBreakStage: 0,
      meetsLimitBreak: false,
      requiredCoreItemId: null,
      requiredCoreAmount: 0,
      ownedCoreAmount: 0,
      meetsCore: false,
      requiredGold: 0,
      availableGold,
      meetsGold: false,
      successRatePercent: 100,
      currentBonusPercent: 0,
      projectedBonusPercent: 0,
      additionalBonusPercent: 0,
      currentStats: baseStatsFallback,
      projectedStats: baseStatsFallback,
      statDeltas: zeroDeltas,
    };
  }

  const record = roster.ownedRiders[progressionRiderId];
  const isOwned = record?.ownershipStatus === 'OWNED';

  if (!isOwned || !record) {
    const baseCalc = calculateCharacterStats(riderDef, {
      form: input.form?.formType === 'INDEPENDENT_VARIANT' ? null : input.form,
      level: 1,
      limitBreakStage: 0,
      originalRarity,
      currentRarity: originalRarity,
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
      errors: ['Only owned Riders can undergo Rarity Upgrade.'],
      riderId: riderDef.id,
      progressionRiderId,
      formId: input.form?.formId ?? null,
      originalRarity,
      currentRarity: originalRarity,
      targetRarity: null,
      stepConfig: null,
      snapshot: null,
      currentLevel: 1,
      requiredLevel: 0,
      meetsLevel: false,
      currentLimitBreakStage: 0,
      requiredLimitBreakStage: 0,
      meetsLimitBreak: false,
      requiredCoreItemId: null,
      requiredCoreAmount: 0,
      ownedCoreAmount: 0,
      meetsCore: false,
      requiredGold: 0,
      availableGold,
      meetsGold: false,
      successRatePercent: 100,
      currentBonusPercent: 0,
      projectedBonusPercent: 0,
      additionalBonusPercent: 0,
      currentStats: baseView,
      projectedStats: baseView,
      statDeltas: zeroDeltas,
    };
  }

  const progSnap = getRiderProgressionSnapshot(record);
  const rawStoredStage = record.limitBreakStage ?? record.ascensionStage ?? 0;
  const actualLimitBreakStage =
    typeof rawStoredStage === 'number' && Number.isFinite(rawStoredStage)
      ? Math.max(0, Math.min(4, Math.floor(rawStoredStage)))
      : 0;
  const currentRarity = normalizeCurrentRarity(originalRarity, record.currentRarity) ?? originalRarity;
  const snapshot: RarityUpgradeSnapshot = {
    riderId: progressionRiderId,
    originalRarity,
    currentRarity,
    level: progSnap.level,
    limitBreakStage: actualLimitBreakStage,
  };

  // Validate against corrupt raw currentRarity state (e.g., downgrade or unauthorized SECRET)
  if (record.currentRarity !== undefined && record.currentRarity !== null) {
    if (!isValidRarity(record.currentRarity)) {
      errors.push('Invalid Current Rarity state detected.');
    } else if (originalRarity !== 'SECRET' && record.currentRarity === 'SECRET') {
      errors.push('Unauthorized SECRET Rarity state detected.');
    } else if (
      RARITIES[record.currentRarity].sortPriority < RARITIES[originalRarity].sortPriority
    ) {
      errors.push('Current Rarity cannot be below Original Rarity.');
    }
  }

  // Use input.form for stat resolution so Hybrid Form overrides receive the bonus
  const statRider =
    input.form?.formType === 'INDEPENDENT_VARIANT' ? riderDef : (RIDER_BY_ID[progressionRiderId] ?? riderDef);
  const statForm =
    input.form?.formType === 'INDEPENDENT_VARIANT' ? null : input.form;

  const currentStarLevel = normalizeStarLevelValue(record.starLevel);
  const currentCalc = calculateCharacterStats(statRider, {
    form: statForm,
    level: progSnap.level,
    limitBreakStage: actualLimitBreakStage,
    originalRarity,
    currentRarity,
    starLevel: currentStarLevel,
  });
  const currentView = {
    hp: currentCalc.finalStats.hp,
    attack: currentCalc.finalStats.attack,
    defense: currentCalc.finalStats.defense,
    speed: currentCalc.finalStats.speed,
  };
  const currentBonusPercent = getAccumulatedRarityBonusPercent(originalRarity, currentRarity);

  if (originalRarity === 'SECRET') {
    return {
      valid: false,
      status: 'EXCLUSIVE_RARITY',
      errors: ['SECRET Riders have exclusive Rarity and cannot use normal Rarity Upgrade.'],
      riderId: riderDef.id,
      progressionRiderId,
      formId: input.form?.formId ?? null,
      originalRarity,
      currentRarity: 'SECRET',
      targetRarity: null,
      stepConfig: null,
      snapshot,
      currentLevel: progSnap.level,
      requiredLevel: 0,
      meetsLevel: false,
      currentLimitBreakStage: actualLimitBreakStage,
      requiredLimitBreakStage: 0,
      meetsLimitBreak: false,
      requiredCoreItemId: null,
      requiredCoreAmount: 0,
      ownedCoreAmount: 0,
      meetsCore: false,
      requiredGold: 0,
      availableGold,
      meetsGold: false,
      successRatePercent: 100,
      currentBonusPercent: 0,
      projectedBonusPercent: 0,
      additionalBonusPercent: 0,
      currentStats: currentView,
      projectedStats: currentView,
      statDeltas: zeroDeltas,
    };
  }

  const nextStep = getNextRarityUpgradeStep(currentRarity);
  if (!nextStep || !isNormalRarity(currentRarity) || currentRarity === 'UR') {
    return {
      valid: false,
      status: 'MAX_RARITY',
      errors: ['Maximum normal Rarity (UR) reached.'],
      riderId: riderDef.id,
      progressionRiderId,
      formId: input.form?.formId ?? null,
      originalRarity,
      currentRarity,
      targetRarity: null,
      stepConfig: null,
      snapshot,
      currentLevel: progSnap.level,
      requiredLevel: 0,
      meetsLevel: false,
      currentLimitBreakStage: actualLimitBreakStage,
      requiredLimitBreakStage: 0,
      meetsLimitBreak: false,
      requiredCoreItemId: null,
      requiredCoreAmount: 0,
      ownedCoreAmount: 0,
      meetsCore: false,
      requiredGold: 0,
      availableGold,
      meetsGold: false,
      successRatePercent: 100,
      currentBonusPercent,
      projectedBonusPercent: currentBonusPercent,
      additionalBonusPercent: 0,
      currentStats: currentView,
      projectedStats: currentView,
      statDeltas: zeroDeltas,
    };
  }

  if (input.expectedSnapshot && !raritySnapshotsMatch(snapshot, input.expectedSnapshot)) {
    errors.push('Preview is stale — Rider progression or Rarity has changed.');
  }
  if (
    input.expectedCurrentRarity !== undefined &&
    input.expectedCurrentRarity !== null &&
    input.expectedCurrentRarity !== currentRarity
  ) {
    errors.push('Current Rarity mismatch — please refresh before upgrading.');
  }
  if (
    input.expectedTargetRarity !== undefined &&
    input.expectedTargetRarity !== null &&
    input.expectedTargetRarity !== nextStep.toRarity
  ) {
    errors.push(
      `Invalid target Rarity "${input.expectedTargetRarity}". Only sequential upgrade ${currentRarity} → ${nextStep.toRarity} is allowed.`
    );
  }
  if (
    input.suppliedEvolutionCoreItemId !== undefined &&
    input.suppliedEvolutionCoreItemId !== null &&
    input.suppliedEvolutionCoreItemId !== nextStep.evolutionCoreItemId
  ) {
    const expectedName = ITEM_BY_ID[nextStep.evolutionCoreItemId]?.name ?? nextStep.evolutionCoreItemId;
    errors.push(
      `Invalid Evolution Core supplied. ${currentRarity} → ${nextStep.toRarity} requires ${expectedName} only.`
    );
  }

  if (!goldValid) {
    errors.push('Invalid Gold balance detected.');
  }

  const rawCoreQty = inventory.items[nextStep.evolutionCoreItemId];
  const coreValid = isFiniteNonNegativeInt(rawCoreQty);
  const ownedCoreAmount = coreValid ? rawCoreQty : 0;
  if (!coreValid) {
    errors.push(`Invalid ${nextStep.evolutionCoreItemId} balance detected.`);
  }

  const meetsLevel = progSnap.level >= nextStep.requiredLevel;
  const meetsLimitBreak = actualLimitBreakStage >= nextStep.requiredLimitBreakStage;
  const meetsCore = coreValid && ownedCoreAmount >= nextStep.evolutionCoreCost;
  const meetsGold = goldValid && availableGold >= nextStep.goldCost;

  if (!meetsLevel) {
    errors.push(`Requires Level ${nextStep.requiredLevel} (current Level ${progSnap.level}).`);
  }
  if (!meetsLimitBreak) {
    const reqRoman =
      nextStep.requiredLimitBreakStage === 0
        ? '0'
        : getLimitBreakRomanLabel(nextStep.requiredLimitBreakStage);
    const curRoman = getLimitBreakRomanLabel(actualLimitBreakStage);
    errors.push(`Requires Limit Break Stage ${reqRoman} (current ${curRoman}).`);
  }
  if (!meetsCore) {
    const coreName = ITEM_BY_ID[nextStep.evolutionCoreItemId]?.name ?? nextStep.evolutionCoreItemId;
    errors.push(
      `Insufficient ${coreName} (need ${nextStep.evolutionCoreCost}, own ${ownedCoreAmount}).`
    );
  }
  if (!meetsGold) {
    errors.push(
      `Insufficient Gold (need ${nextStep.goldCost.toLocaleString()}, own ${availableGold.toLocaleString()}).`
    );
  }

  const projectedCalc = calculateCharacterStats(statRider, {
    form: statForm,
    level: progSnap.level,
    limitBreakStage: actualLimitBreakStage,
    originalRarity,
    currentRarity: nextStep.toRarity,
    starLevel: currentStarLevel,
  });
  const comparison = compareCharacterStats(currentCalc, projectedCalc);
  const projectedBonusPercent = getAccumulatedRarityBonusPercent(
    originalRarity,
    nextStep.toRarity
  );

  return {
    valid: errors.length === 0,
    status: errors.length === 0 ? 'ELIGIBLE' : 'BLOCKED',
    errors,
    riderId: riderDef.id,
    progressionRiderId,
    formId: input.form?.formId ?? null,
    originalRarity,
    currentRarity,
    targetRarity: nextStep.toRarity,
    stepConfig: nextStep,
    snapshot,
    currentLevel: progSnap.level,
    requiredLevel: nextStep.requiredLevel,
    meetsLevel,
    currentLimitBreakStage: actualLimitBreakStage,
    requiredLimitBreakStage: nextStep.requiredLimitBreakStage,
    meetsLimitBreak,
    requiredCoreItemId: nextStep.evolutionCoreItemId,
    requiredCoreAmount: nextStep.evolutionCoreCost,
    ownedCoreAmount,
    meetsCore,
    requiredGold: nextStep.goldCost,
    availableGold,
    meetsGold,
    successRatePercent: nextStep.successRatePercent,
    currentBonusPercent,
    projectedBonusPercent,
    additionalBonusPercent: nextStep.statBonusPercent,
    currentStats: currentView,
    projectedStats: {
      hp: projectedCalc.finalStats.hp,
      attack: projectedCalc.finalStats.attack,
      defense: projectedCalc.finalStats.defense,
      speed: projectedCalc.finalStats.speed,
    },
    statDeltas: comparison.deltas,
  };
}

/**
 * Atomically executes a sequential Rarity Upgrade transaction.
 * If ANY validation fails (including missing confirmation), returns the EXACT
 * original roster & inventory unchanged.
 */
export function executeRarityUpgrade(
  roster: PlayerRosterSaveData,
  inventory: PlayerInventoryState,
  input: ExecuteRarityUpgradeInput
): RarityUpgradeTransactionResult {
  if (!input.confirmed) {
    return {
      ok: false,
      error: 'Confirmation is required before consuming Evolution Cores and Gold.',
      nextRoster: roster,
      nextInventory: inventory,
      summary: null,
    };
  }

  const preview = previewRarityUpgrade(roster, inventory, input);
  if (
    !preview.valid ||
    !preview.stepConfig ||
    !preview.targetRarity ||
    !preview.requiredCoreItemId ||
    !preview.snapshot
  ) {
    return {
      ok: false,
      error: preview.errors[0] ?? 'Rarity Upgrade requirements not met.',
      nextRoster: roster,
      nextInventory: inventory,
      summary: null,
    };
  }

  const prevRecord = roster.ownedRiders[preview.progressionRiderId];
  if (!prevRecord || prevRecord.ownershipStatus !== 'OWNED') {
    return {
      ok: false,
      error: 'Only owned Riders can undergo Rarity Upgrade.',
      nextRoster: roster,
      nextInventory: inventory,
      summary: null,
    };
  }

  const coreId = preview.requiredCoreItemId;
  const currentCoreQty = inventory.items[coreId];
  const currentGold = inventory.gold;
  if (!isFiniteNonNegativeInt(currentCoreQty) || !isFiniteNonNegativeInt(currentGold)) {
    return {
      ok: false,
      error: 'Invalid resource balance detected.',
      nextRoster: roster,
      nextInventory: inventory,
      summary: null,
    };
  }

  const nextCoreQty = currentCoreQty - preview.requiredCoreAmount;
  const nextGold = currentGold - preview.requiredGold;
  if (nextCoreQty < 0 || nextGold < 0) {
    return {
      ok: false,
      error: 'Insufficient resources — negative balance prevented.',
      nextRoster: roster,
      nextInventory: inventory,
      summary: null,
    };
  }

  // Consume ONLY the single tier-specific Evolution Core and Gold.
  // Leave every other item, crystal, memory, and Evolution Core untouched.
  const nextInventory: PlayerInventoryState = {
    ...inventory,
    gold: nextGold,
    items: {
      ...inventory.items,
      [coreId]: nextCoreQty,
    },
  };

  // Update ONLY currentRarity — preserve Level, EXP, Pending Battle EXP, Limit Break,
  // skills, equipment/crest/potential refs, unlockedForms, and ownership unchanged.
  const nextRecord: PlayerRiderRecord = {
    ...prevRecord,
    currentRarity: preview.targetRarity,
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
