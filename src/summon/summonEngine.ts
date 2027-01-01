/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Authoritative Summon Transaction Engine (Batch 04)
 *
 * Pure, atomic, idempotent summon transaction processor supporting:
 *  - Summon ×1 and Summon ×10 using identical sequential draw & pity logic.
 *  - Injectable RNG (`() => number`) for deterministic tests & statistical sims;
 *    cryptographically seeded `crypto.getRandomValues` in production.
 *  - Reuses existing `acquireRider(...)` from `starEnhancement.ts` — ZERO
 *    duplicate ownership or card conversion logic.
 *  - Overflow conversion when duplicate Rider is already at 5★ Max Star:
 *    grants 1 Rider Card + 1 bonus Universal Rider Card.
 *  - Idempotent replay by `transactionId` so double-clicks, reloads, or reopened
 *    result dialogs never deduct resources twice or grant duplicate rewards.
 */

import { MAX_STAR_LEVEL } from '../riderDatabase';
import type { PlayerRosterSaveData, RarityId } from '../riderDatabase';
import {
  UNIVERSAL_RIDER_CARD_ID,
  getInventoryItemCount,
} from '../progression/itemDatabase';
import type { PlayerInventoryState } from '../progression/itemDatabase';
import { acquireRider } from '../progression/starEnhancement';
import {
  getBannerPoolByRarity,
  getBannerRarityTotalBps,
  getSummonBannerById,
} from './summonRegistry';
import type { SummonBannerDefinition } from './summonRegistry';
import {
  MAX_COMMITTED_SUMMON_TXS,
  MAX_SUMMON_HISTORY_ENTRIES,
  createEmptyBannerPityState,
  createEmptySummonState,
  normalizeSummonPersistenceState,
} from './summonTypes';
import type {
  BannerPityState,
  SummonHistoryEntry,
  SummonPullItemResult,
  SummonReceipt,
} from './summonTypes';

export interface SummonTransactionInput {
  readonly transactionId: string;
  readonly bannerId: string;
  readonly quantity: 1 | 10;
  /** Optional injectable RNG returning [0, 1). Defaults to crypto-backed RNG. */
  readonly rng?: () => number;
  /** Optional deterministic timestamp for tests. Defaults to `Date.now()`. */
  readonly now?: number;
}

export interface SummonTransactionSuccess {
  readonly ok: true;
  readonly replayed: boolean;
  readonly receipt: SummonReceipt;
  readonly nextRoster: PlayerRosterSaveData;
  readonly nextInventory: PlayerInventoryState;
}

export interface SummonTransactionFailure {
  readonly ok: false;
  readonly code:
    | 'INVALID_TX_ID'
    | 'INVALID_BANNER'
    | 'INVALID_QUANTITY'
    | 'INVALID_POOL'
    | 'INVALID_PROBABILITY_TABLE'
    | 'INSUFFICIENT_TICKETS'
    | 'ACQUISITION_FAILED';
  readonly message: string;
  readonly nextRoster: PlayerRosterSaveData;
  readonly nextInventory: PlayerInventoryState;
}

export type SummonTransactionResult =
  | SummonTransactionSuccess
  | SummonTransactionFailure;

/** Production random source in [0, 1) using Web Crypto when available. */
export function defaultProductionRng(): number {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    const arr = new Uint32Array(1);
    globalThis.crypto.getRandomValues(arr);
    return arr[0] / 4294967296;
  }
  return Math.random();
}

export function getBannerPityState(
  inventory: PlayerInventoryState,
  bannerId: string
): BannerPityState {
  const existing = inventory.summonState?.pityByBanner?.[bannerId];
  if (!existing) return createEmptyBannerPityState();
  return {
    pullsSinceSsr: existing.pullsSinceSsr,
    pullsSinceUr: existing.pullsSinceUr,
    totalPulls: existing.totalPulls,
    urFeaturedGuaranteed: Boolean(existing.urFeaturedGuaranteed),
  };
}

export function generateSummonTransactionId(bannerId: string): string {
  const rand =
    typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues
      ? Array.from(globalThis.crypto.getRandomValues(new Uint8Array(6)))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('')
      : Math.random().toString(36).slice(2, 10);
  return `sum_${bannerId}_${Date.now()}_${rand}`;
}

function clampRng(rng: () => number): number {
  const v = rng();
  if (!Number.isFinite(v) || v < 0) return 0;
  if (v >= 1) return 0.999999999;
  return v;
}

function pickFromArray<T>(items: readonly T[], rng: () => number): T {
  const idx = Math.floor(clampRng(rng) * items.length);
  return items[Math.max(0, Math.min(items.length - 1, idx))];
}

function rollSingleRarity(
  banner: SummonBannerDefinition,
  pools: ReturnType<typeof getBannerPoolByRarity>,
  pity: BannerPityState,
  rng: () => number
): { rarity: RarityId; pityTriggered: SummonPullItemResult['pityTriggered'] } {
  const urPool = pools.UR;
  const ssrPool = pools.SSR;
  const srPool = pools.SR;
  const urBps = banner.rarityTable.basisPoints.UR ?? 0;
  const ssrBps = banner.rarityTable.basisPoints.SSR ?? 0;
  const srBps = banner.rarityTable.basisPoints.SR ?? 0;

  // 1. Hard UR Pity check
  if (
    banner.guarantee.urHardPityThreshold > 0 &&
    urPool.length > 0 &&
    pity.pullsSinceUr + 1 >= banner.guarantee.urHardPityThreshold
  ) {
    return { rarity: 'UR', pityTriggered: 'UR_GUARANTEE' };
  }

  // 2. Roll base table (10,000 bps = 100.00%)
  const rollBps = clampRng(rng) * 10000;
  let naturalRarity: RarityId = 'SR';
  if (rollBps < urBps && urPool.length > 0) {
    naturalRarity = 'UR';
  } else if (rollBps < urBps + ssrBps && ssrPool.length > 0) {
    naturalRarity = 'SSR';
  } else if (srPool.length > 0 && srBps > 0) {
    naturalRarity = 'SR';
  } else if (ssrPool.length > 0) {
    naturalRarity = 'SSR';
  } else if (urPool.length > 0) {
    naturalRarity = 'UR';
  }

  // 3. SSR+ Pity check (if natural roll was below SSR, upgrade to SSR)
  if (
    banner.guarantee.ssrGuaranteeThreshold > 0 &&
    pity.pullsSinceSsr + 1 >= banner.guarantee.ssrGuaranteeThreshold &&
    naturalRarity !== 'UR' &&
    naturalRarity !== 'SSR' &&
    ssrPool.length > 0
  ) {
    return { rarity: 'SSR', pityTriggered: 'SSR_GUARANTEE' };
  }

  return { rarity: naturalRarity, pityTriggered: 'NONE' };
}

function pickRiderForRarity(
  banner: SummonBannerDefinition,
  pools: ReturnType<typeof getBannerPoolByRarity>,
  rarity: RarityId,
  pity: BannerPityState,
  rng: () => number
): { riderId: string; isFeatured: boolean; usedFeaturedGuarantee: boolean } {
  const pool = pools[rarity];
  if (rarity === 'UR') {
    const featuredIds = banner.featuredUrRiderIds.filter((id) => pool.includes(id));
    const nonFeaturedIds = pool.filter((id) => !featuredIds.includes(id));
    if (featuredIds.length > 0) {
      if (banner.guarantee.enableFeaturedUrGuarantee && pity.urFeaturedGuaranteed) {
        return {
          riderId: pickFromArray(featuredIds, rng),
          isFeatured: true,
          usedFeaturedGuarantee: true,
        };
      }
      if (nonFeaturedIds.length === 0 || clampRng(rng) < banner.featuredUrShare) {
        return {
          riderId: pickFromArray(featuredIds, rng),
          isFeatured: true,
          usedFeaturedGuarantee: false,
        };
      }
      return {
        riderId: pickFromArray(nonFeaturedIds, rng),
        isFeatured: false,
        usedFeaturedGuarantee: false,
      };
    }
  }

  if (rarity === 'SSR') {
    const featuredIds = banner.featuredSsrRiderIds.filter((id) => pool.includes(id));
    const nonFeaturedIds = pool.filter((id) => !featuredIds.includes(id));
    if (featuredIds.length > 0 && nonFeaturedIds.length > 0 && banner.featuredSsrShare > 0) {
      if (clampRng(rng) < banner.featuredSsrShare) {
        return {
          riderId: pickFromArray(featuredIds, rng),
          isFeatured: true,
          usedFeaturedGuarantee: false,
        };
      }
      return {
        riderId: pickFromArray(nonFeaturedIds, rng),
        isFeatured: false,
        usedFeaturedGuarantee: false,
      };
    }
    if (featuredIds.length > 0 && nonFeaturedIds.length === 0) {
      return {
        riderId: pickFromArray(featuredIds, rng),
        isFeatured: true,
        usedFeaturedGuarantee: false,
      };
    }
  }

  return {
    riderId: pickFromArray(pool, rng),
    isFeatured: false,
    usedFeaturedGuarantee: false,
  };
}

/**
 * Pure atomic summon transaction.
 * Never mutates input `roster` or `inventory`.
 */
export function executeSummonTransaction(
  roster: PlayerRosterSaveData,
  inventory: PlayerInventoryState,
  input: SummonTransactionInput
): SummonTransactionResult {
  const txId = typeof input.transactionId === 'string' ? input.transactionId.trim() : '';
  if (!txId) {
    return {
      ok: false,
      code: 'INVALID_TX_ID',
      message: 'Missing summon transaction ID.',
      nextRoster: roster,
      nextInventory: inventory,
    };
  }

  const currentSummonState = normalizeSummonPersistenceState(inventory.summonState);

  // Idempotent replay protection: return cached committed receipt without charging again
  const existingReceipt = currentSummonState.committedTransactions[txId];
  if (existingReceipt) {
    return {
      ok: true,
      replayed: true,
      receipt: existingReceipt,
      nextRoster: roster,
      nextInventory: inventory,
    };
  }

  if (input.quantity !== 1 && input.quantity !== 10) {
    return {
      ok: false,
      code: 'INVALID_QUANTITY',
      message: `Unsupported summon quantity: ${String(input.quantity)}.`,
      nextRoster: roster,
      nextInventory: inventory,
    };
  }

  const banner = getSummonBannerById(input.bannerId);
  if (!banner || !banner.available) {
    return {
      ok: false,
      code: 'INVALID_BANNER',
      message: `Summon banner "${input.bannerId}" is unavailable.`,
      nextRoster: roster,
      nextInventory: inventory,
    };
  }

  const totalBps = getBannerRarityTotalBps(banner);
  if (totalBps !== 10000) {
    return {
      ok: false,
      code: 'INVALID_PROBABILITY_TABLE',
      message: `Banner "${banner.bannerId}" probabilities total ${totalBps / 100}% instead of 100%.`,
      nextRoster: roster,
      nextInventory: inventory,
    };
  }

  const pools = getBannerPoolByRarity(banner);
  const totalEligible =
    pools.SECRET.length +
    pools.UR.length +
    pools.SSR.length +
    pools.SR.length +
    pools.R.length;
  if (totalEligible === 0) {
    return {
      ok: false,
      code: 'INVALID_POOL',
      message: `Banner "${banner.bannerId}" has no eligible combat-ready Riders.`,
      nextRoster: roster,
      nextInventory: inventory,
    };
  }

  const cost = input.quantity === 10 ? banner.multiCost : banner.singleCost;
  const ownedTickets = getInventoryItemCount(inventory, banner.ticketItemId);
  if (ownedTickets < cost) {
    return {
      ok: false,
      code: 'INSUFFICIENT_TICKETS',
      message: `Requires ${cost} tickets (owned: ${ownedTickets}).`,
      nextRoster: roster,
      nextInventory: inventory,
    };
  }

  const rng = input.rng ?? defaultProductionRng;
  const committedAt = typeof input.now === 'number' ? input.now : Date.now();
  const pityBefore = getBannerPityState(inventory, banner.bannerId);
  let pity: BannerPityState = { ...pityBefore };

  // Deduct tickets first on working inventory copy
  let workingRoster = roster;
  let workingInventory: PlayerInventoryState = {
    ...inventory,
    items: {
      ...inventory.items,
      [banner.ticketItemId]: ownedTickets - cost,
    },
  };

  const results: SummonPullItemResult[] = [];
  const newHistoryEntries: SummonHistoryEntry[] = [];

  for (let i = 0; i < input.quantity; i += 1) {
    const rolled = rollSingleRarity(banner, pools, pity, rng);
    const chosen = pickRiderForRarity(banner, pools, rolled.rarity, pity, rng);

    // Check pre-acquisition star level to apply safe 5★ Max-Star overflow policy
    const prevRec = workingRoster.ownedRiders[chosen.riderId];
    const wasOwned = prevRec?.ownershipStatus === 'OWNED';
    const wasMaxStar = wasOwned && (prevRec?.starLevel ?? 0) >= MAX_STAR_LEVEL;

    const acq = acquireRider(workingRoster, workingInventory, chosen.riderId);
    if (!acq.ok) {
      return {
        ok: false,
        code: 'ACQUISITION_FAILED',
        message: acq.error ?? `Failed to acquire Rider "${chosen.riderId}".`,
        nextRoster: roster,
        nextInventory: inventory,
      };
    }
    workingRoster = acq.nextRoster;
    workingInventory = acq.nextInventory;

    // Max-Star duplicate overflow bonus: +1 Universal Rider Card
    let overflowUniversalQty = 0;
    if (acq.outcome.kind === 'DUPLICATE_CONVERSION' && wasMaxStar) {
      overflowUniversalQty = 1;
      const curUniv = getInventoryItemCount(workingInventory, UNIVERSAL_RIDER_CARD_ID);
      workingInventory = {
        ...workingInventory,
        items: {
          ...workingInventory.items,
          [UNIVERSAL_RIDER_CARD_ID]: curUniv + overflowUniversalQty,
        },
      };
    }

    // Update pity counters sequentially
    let pityTriggered = rolled.pityTriggered;
    if (rolled.rarity === 'UR') {
      if (chosen.usedFeaturedGuarantee) {
        pityTriggered = 'FEATURED_UR_GUARANTEE';
      }
      pity = {
        pullsSinceSsr: 0,
        pullsSinceUr: 0,
        totalPulls: pity.totalPulls + 1,
        urFeaturedGuaranteed: banner.guarantee.enableFeaturedUrGuarantee
          ? !chosen.isFeatured
          : false,
      };
    } else if (rolled.rarity === 'SSR') {
      pity = {
        pullsSinceSsr: 0,
        pullsSinceUr: pity.pullsSinceUr + 1,
        totalPulls: pity.totalPulls + 1,
        urFeaturedGuaranteed: pity.urFeaturedGuaranteed,
      };
    } else {
      pity = {
        pullsSinceSsr: pity.pullsSinceSsr + 1,
        pullsSinceUr: pity.pullsSinceUr + 1,
        totalPulls: pity.totalPulls + 1,
        urFeaturedGuaranteed: pity.urFeaturedGuaranteed,
      };
    }

    const itemResult: SummonPullItemResult = {
      drawIndex: i,
      riderId: chosen.riderId,
      rarity: rolled.rarity,
      isFeatured: chosen.isFeatured,
      isNew: acq.outcome.kind === 'FIRST_ACQUISITION',
      pityTriggered,
      duplicateCardItemId: acq.outcome.grantedCardItemId,
      duplicateCardQuantity: acq.outcome.grantedCardQuantity,
      overflowUniversalCardQuantity: overflowUniversalQty,
    };
    results.push(itemResult);
    newHistoryEntries.push({
      entryId: `${txId}_${i}`,
      transactionId: txId,
      bannerId: banner.bannerId,
      drawIndex: i,
      riderId: itemResult.riderId,
      rarity: itemResult.rarity,
      isFeatured: itemResult.isFeatured,
      isNew: itemResult.isNew,
      pityTriggered: itemResult.pityTriggered,
      duplicateCardItemId: itemResult.duplicateCardItemId,
      duplicateCardQuantity: itemResult.duplicateCardQuantity,
      overflowUniversalCardQuantity: itemResult.overflowUniversalCardQuantity,
      pulledAt: committedAt,
    });
  }

  const receipt: SummonReceipt = {
    transactionId: txId,
    bannerId: banner.bannerId,
    ticketItemId: banner.ticketItemId,
    quantity: input.quantity,
    costPaid: cost,
    results,
    pityBefore,
    pityAfter: pity,
    committedAt,
  };

  // Persist bounded history + committed receipt map
  const nextHistory = [...currentSummonState.history, ...newHistoryEntries].slice(
    -MAX_SUMMON_HISTORY_ENTRIES
  );
  const nextCommittedEntries = Object.entries({
    ...currentSummonState.committedTransactions,
    [txId]: receipt,
  }).slice(-MAX_COMMITTED_SUMMON_TXS);

  const nextSummonState = {
    ...createEmptySummonState(),
    pityByBanner: {
      ...currentSummonState.pityByBanner,
      [banner.bannerId]: pity,
    },
    history: nextHistory,
    committedTransactions: Object.fromEntries(nextCommittedEntries),
  };

  workingInventory = {
    ...workingInventory,
    summonState: nextSummonState,
  };

  return {
    ok: true,
    replayed: false,
    receipt,
    nextRoster: workingRoster,
    nextInventory: workingInventory,
  };
}
