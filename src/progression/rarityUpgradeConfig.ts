/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 03.5.3-A Rarity Upgrade System V4.3 Configuration
 *
 * Single authoritative balance configuration for gameplay-earned sequential Rarity Upgrades:
 *   R -> SR -> SSR -> UR
 *
 * Rules:
 *  - One tier at a time (no tier skipping, no downgrades, no UR -> SECRET).
 *  - SECRET characters cannot use normal Rarity Upgrade.
 *  - Exactly one tier-specific Evolution Core + Gold per upgrade step.
 *  - Bonuses (+5% / +10% / +15%) accumulate additively from Original Rarity to Current Rarity.
 *  - Applies ONLY to HP, ATK, and DEF (never SPD or Advanced Stats).
 */

import { isValidRarity } from '../riderDatabase';
import type { RarityId } from '../riderDatabase';
import { EVOLUTION_CORE_ITEM_ID } from './itemDatabase';
import type { EvolutionCoreId } from './itemDatabase';

export type NormalRarityId = 'R' | 'SR' | 'SSR' | 'UR';
export type UpgradableTargetRarityId = 'SR' | 'SSR' | 'UR';

export interface RarityUpgradeStepConfig {
  readonly fromRarity: Exclude<NormalRarityId, 'UR'>;
  readonly toRarity: UpgradableTargetRarityId;
  readonly evolutionCoreItemId: EvolutionCoreId;
  readonly evolutionCoreCost: number;
  readonly goldCost: number;
  readonly requiredLevel: number;
  readonly requiredLimitBreakStage: number;
  /** Integer percentage points added to HP/ATK/DEF bonus (e.g., 5 = +5%). */
  readonly statBonusPercent: number;
  /** Deterministic success rate percentage (always 100 in V4.3). */
  readonly successRatePercent: 100;
}

export const RARITY_UPGRADE_CONFIG = {
  normalProgressionPath: ['R', 'SR', 'SSR', 'UR'] as readonly NormalRarityId[],
  maxNormalRarity: 'UR' as const,
  exclusiveRarity: 'SECRET' as const,
  steps: [
    {
      fromRarity: 'R',
      toRarity: 'SR',
      evolutionCoreItemId: EVOLUTION_CORE_ITEM_ID.SR,
      evolutionCoreCost: 20,
      goldCost: 10000,
      requiredLevel: 20,
      requiredLimitBreakStage: 0,
      statBonusPercent: 5,
      successRatePercent: 100,
    },
    {
      fromRarity: 'SR',
      toRarity: 'SSR',
      evolutionCoreItemId: EVOLUTION_CORE_ITEM_ID.SSR,
      evolutionCoreCost: 40,
      goldCost: 30000,
      requiredLevel: 40,
      requiredLimitBreakStage: 1,
      statBonusPercent: 10,
      successRatePercent: 100,
    },
    {
      fromRarity: 'SSR',
      toRarity: 'UR',
      evolutionCoreItemId: EVOLUTION_CORE_ITEM_ID.UR,
      evolutionCoreCost: 60,
      goldCost: 100000,
      requiredLevel: 60,
      requiredLimitBreakStage: 2,
      statBonusPercent: 15,
      successRatePercent: 100,
    },
  ] as readonly RarityUpgradeStepConfig[],
} as const;

export function isNormalRarity(rarity: RarityId | null | undefined): rarity is NormalRarityId {
  return (
    rarity === 'R' ||
    rarity === 'SR' ||
    rarity === 'SSR' ||
    rarity === 'UR'
  );
}

export function getNormalRarityIndex(rarity: RarityId | null | undefined): number {
  if (!rarity || !isNormalRarity(rarity)) {
    return -1;
  }
  return RARITY_UPGRADE_CONFIG.normalProgressionPath.indexOf(rarity);
}

/**
 * Returns the single next sequential upgrade step config from `currentRarity`,
 * or `null` for UR (MAX RARITY), SECRET (EXCLUSIVE RARITY), or invalid values.
 */
export function getNextRarityUpgradeStep(
  currentRarity: RarityId | null | undefined
): RarityUpgradeStepConfig | null {
  if (!currentRarity || !isValidRarity(currentRarity) || !isNormalRarity(currentRarity)) {
    return null;
  }
  return (
    RARITY_UPGRADE_CONFIG.steps.find((step) => step.fromRarity === currentRarity) ??
    null
  );
}

/**
 * Returns all completed upgrade steps strictly above `originalRarity` up to
 * and including `currentRarity`. Returns empty array for invalid or SECRET tiers.
 */
export function getCompletedRarityUpgradeSteps(
  originalRarity: RarityId | null | undefined,
  currentRarity: RarityId | null | undefined
): readonly RarityUpgradeStepConfig[] {
  const startIdx = getNormalRarityIndex(originalRarity);
  const endIdx = getNormalRarityIndex(currentRarity);
  if (startIdx < 0 || endIdx < 0 || endIdx <= startIdx) {
    return [];
  }
  return RARITY_UPGRADE_CONFIG.steps.slice(startIdx, endIdx);
}

/**
 * Calculates total ADDITIVE Rarity Upgrade stat bonus in integer percentage points
 * (e.g., Original R at UR => 5 + 10 + 15 = 30; Original SR at UR => 10 + 15 = 25;
 * Original SSR at UR => 15; Original UR at UR => 0).
 *
 * Never grants retroactive bonuses below Original Rarity and never compounds.
 */
export function getAccumulatedRarityBonusPercent(
  originalRarity: RarityId | null | undefined,
  currentRarity: RarityId | null | undefined
): number {
  const completed = getCompletedRarityUpgradeSteps(originalRarity, currentRarity);
  let total = 0;
  for (const step of completed) {
    total += step.statBonusPercent;
  }
  return total;
}

/**
 * Convenience decimal ratio helper (e.g., 15 => 0.15).
 */
export function getAccumulatedRarityBonusRatio(
  originalRarity: RarityId | null | undefined,
  currentRarity: RarityId | null | undefined
): number {
  return getAccumulatedRarityBonusPercent(originalRarity, currentRarity) / 100;
}

export interface TotalRarityUpgradeCostSummary {
  readonly evolution_core_sr: number;
  readonly evolution_core_ssr: number;
  readonly evolution_core_ur: number;
  readonly gold: number;
}

/**
 * Computes total remaining Evolution Core & Gold cost to upgrade from `fromRarity`
 * to `targetRarity` (default: UR) without charging for tiers already possessed.
 */
export function getTotalRarityUpgradeCost(
  fromRarity: RarityId | null | undefined,
  targetRarity: NormalRarityId = 'UR'
): TotalRarityUpgradeCostSummary {
  const summary = {
    evolution_core_sr: 0,
    evolution_core_ssr: 0,
    evolution_core_ur: 0,
    gold: 0,
  };
  const steps = getCompletedRarityUpgradeSteps(fromRarity, targetRarity);
  for (const step of steps) {
    summary[step.evolutionCoreItemId] += step.evolutionCoreCost;
    summary.gold += step.goldCost;
  }
  return summary;
}
