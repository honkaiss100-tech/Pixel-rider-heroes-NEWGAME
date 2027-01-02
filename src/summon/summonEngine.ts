/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Authoritative Summon Transaction Engine (Master Batch 04-R1)
 *
 * Pure, atomic, idempotent summon transaction processor supporting:
 *  - 4 independent banner families (`FEATURED_RIDER`, `FEATURED_CARD`, `STANDARD_RIDER`, `STANDARD_CARD`)
 *  - Strict pool separation (Riders ONLY on Rider banners; Signature Cards ONLY on Card banners)
 *  - Independent pity carry-over per family (UR 80 for Riders, UR 70 for Cards, SSR+ 10 for all)
 *  - Featured UR 50/50 (Rider) and 75/25 (Card) with next-UR guarantee after off-banner UR
 *  - Summon ×1 and Summon ×10 using identical sequential draw & pity logic
 *  - Unique persistent `SignatureCardInstance` creation for EVERY pulled card (no auto-merge)
 *  - Existing `acquireRider(...)` reuse for Rider unlocks, duplicate Rider Cards & 5★ overflow
 *  - Idempotent replay by `transactionId` preventing double charge or duplicate rewards
 */

import { MAX_STAR_LEVEL } from '../riderDatabase';
import type { PlayerRosterSaveData, RarityId } from '../riderDatabase';
import {
  UNIVERSAL_RIDER_CARD_ID,
  getInventoryItemCount,
} from '../progression/itemDatabase';
import type { PlayerInventoryState } from '../progression/itemDatabase';
import { acquireRider } from '../progression/starEnhancement';
import { createSignatureCardInstance } from '../cards/signatureCardEngine';
import type { SignatureCardInstance } from '../cards/signatureCardRegistry';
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
  SummonBannerFamily,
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

/** Reads independent pity state for a banner family (NEVER shared across Rider/Card or Featured/Standard). */
export function getFamilyPityState(
  inventory: PlayerInventoryState,
  family: SummonBannerFamily
): BannerPityState {
  const existing = inventory.summonState?.pityByFamily?.[family];
  if (!existing) return createEmptyBannerPityState();
  return {
    pullsSinceSsr: existing.pullsSinceSsr,
    pullsSinceUr: existing.pullsSinceUr,
    totalPulls: existing.totalPulls,
    urFeaturedGuaranteed: Boolean(existing.urFeaturedGuaranteed),
  };
}

/** Convenience wrapper reading family pity via banner ID. */
export function getBannerPityState(
  inventory: PlayerInventoryState,
  bannerId: string
): BannerPityState {
  const banner = getSummonBannerById(bannerId);
  if (!banner) return createEmptyBannerPityState();
  return getFamilyPityState(inventory, banner.family);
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
  const rPool = pools.R;
  const urBps = banner.rarityTable.basisPoints.UR ?? 0;
  const ssrBps = banner.rarityTable.basisPoints.SSR ?? 0;
  const srBps = banner.rarityTable.basisPoints.SR ?? 0;
  const rBps = banner.rarityTable.basisPoints.R ?? 0;

  // 1. Hard UR Pity check (satisfies BOTH UR and SSR+ guarantees)
  if (
    banner.guarantee.urHardPityThreshold > 0 &&
    urPool.length > 0 &&
    pity.pullsSinceUr + 1 >= banner.guarantee.urHardPityThreshold
  ) {
    return { rarity: 'UR', pityTriggered: 'UR_GUARANTEE' };
  }

  // 2. Roll base table (10,000 bps = 100.00%)
  const rollBps = clampRng(rng) * 10000;
  let naturalRarity: RarityId = rPool.length > 0 && rBps > 0 ? 'R' : 'SR';
  if (rollBps < urBps && urPool.length > 0) {
    naturalRarity = 'UR';
  } else if (rollBps < urBps + ssrBps && ssrPool.length > 0) {
    naturalRarity = 'SSR';
  } else if (rollBps < urBps + ssrBps + srBps && srPool.length > 0 && srBps > 0) {
    naturalRarity = 'SR';
  } else if (rPool.length > 0 && rBps > 0) {
    naturalRarity = 'R';
  } else if (srPool.length > 0) {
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

function pickRewardIdForRarity(
  banner: SummonBannerDefinition,
  pools: ReturnType<typeof getBannerPoolByRarity>,
  rarity: RarityId,
  pity: BannerPityState,
  rng: () => number
): { rewardId: string; isFeatured: boolean; usedFeaturedGuarantee: boolean } {
  const pool = pools[rarity];
  if (rarity === 'UR') {
    const featuredSource =
      banner.rewardKind === 'SIGNATURE_CARD'
        ? banner.featuredUrCardIds
        : banner.featuredUrRiderIds;
    const featuredIds = featuredSource.filter((id) => pool.includes(id));
    const nonFeaturedIds = pool.filter((id) => !featuredIds.includes(id));
    if (featuredIds.length > 0) {
      if (banner.guarantee.enableFeaturedUrGuarantee && pity.urFeaturedGuaranteed) {
        return {
          rewardId: pickFromArray(featuredIds, rng),
          isFeatured: true,
          usedFeaturedGuarantee: true,
        };
      }
      if (nonFeaturedIds.length === 0 || clampRng(rng) < banner.featuredUrShare) {
        return {
          rewardId: pickFromArray(featuredIds, rng),
          isFeatured: true,
          usedFeaturedGuarantee: false,
        };
      }
      return {
        rewardId: pickFromArray(nonFeaturedIds, rng),
        isFeatured: false,
        usedFeaturedGuarantee: false,
      };
    }
  }

  if (rarity === 'SSR') {
    const featuredSource =
      banner.rewardKind === 'SIGNATURE_CARD'
        ? banner.featuredSsrCardIds
        : banner.featuredSsrRiderIds;
    const featuredIds = featuredSource.filter((id) => pool.includes(id));
    const nonFeaturedIds = pool.filter((id) => !featuredIds.includes(id));
    if (featuredIds.length > 0 && nonFeaturedIds.length > 0 && banner.featuredSsrShare > 0) {
      if (clampRng(rng) < banner.featuredSsrShare) {
        return {
          rewardId: pickFromArray(featuredIds, rng),
          isFeatured: true,
          usedFeaturedGuarantee: false,
        };
      }
      return {
        rewardId: pickFromArray(nonFeaturedIds, rng),
        isFeatured: false,
        usedFeaturedGuarantee: false,
      };
    }
    if (featuredIds.length > 0 && nonFeaturedIds.length === 0) {
      return {
        rewardId: pickFromArray(featuredIds, rng),
        isFeatured: true,
        usedFeaturedGuarantee: false,
      };
    }
  }

  return {
    rewardId: pickFromArray(pool, rng),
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
      message: `Banner "${banner.bannerId}" has no eligible rewards.`,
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
  const pityBefore: BannerPityState = {
    ...(currentSummonState.pityByFamily[banner.family] ?? createEmptyBannerPityState()),
  };
  let pity: BannerPityState = { ...pityBefore };

  // Deduct tickets first on working inventory copy
  let workingRoster = roster;
  const workingCards: Record<string, SignatureCardInstance> = {
    ...(inventory.signatureCardInstances ?? {}),
  };
  let workingInventory: PlayerInventoryState = {
    ...inventory,
    items: {
      ...inventory.items,
      [banner.ticketItemId]: ownedTickets - cost,
    },
    signatureCardInstances: workingCards,
  };

  // Track owned card IDs BEFORE this pull sequence to label NEW vs DUP accurately
  const seenCardIds = new Set(Object.values(workingCards).map((c) => c.cardId));

  const results: SummonPullItemResult[] = [];
  const newHistoryEntries: SummonHistoryEntry[] = [];

  for (let i = 0; i < input.quantity; i += 1) {
    const rolled = rollSingleRarity(banner, pools, pity, rng);
    const chosen = pickRewardIdForRarity(banner, pools, rolled.rarity, pity, rng);

    let itemResult: SummonPullItemResult;

    if (banner.rewardKind === 'SIGNATURE_CARD') {
      // Create a unique persistent Signature Card instance — NEVER auto-merge/destroy duplicates
      const isNew = !seenCardIds.has(chosen.rewardId);
      seenCardIds.add(chosen.rewardId);
      const instance = createSignatureCardInstance(chosen.rewardId, {
        instanceId: `sc_${txId}_${i}`,
        acquiredAt: committedAt,
        acquisitionSource: banner.bannerId,
        seqHint: i,
      });
      workingCards[instance.instanceId] = instance;

      const pityTriggered =
        rolled.rarity === 'UR' && chosen.usedFeaturedGuarantee
          ? 'FEATURED_UR_GUARANTEE'
          : rolled.pityTriggered;

      itemResult = {
        drawIndex: i,
        rewardKind: 'SIGNATURE_CARD',
        riderId: '',
        cardId: chosen.rewardId,
        cardInstanceId: instance.instanceId,
        rarity: rolled.rarity,
        isFeatured: chosen.isFeatured,
        isNew,
        pityTriggered,
        duplicateCardItemId: null,
        duplicateCardQuantity: 0,
        overflowUniversalCardQuantity: 0,
      };
    } else {
      // Rider banner — strictly delegates to existing acquireRider(...)
      const prevRec = workingRoster.ownedRiders[chosen.rewardId];
      const wasOwned = prevRec?.ownershipStatus === 'OWNED';
      const wasMaxStar = wasOwned && (prevRec?.starLevel ?? 0) >= MAX_STAR_LEVEL;

      const acq = acquireRider(workingRoster, workingInventory, chosen.rewardId);
      if (!acq.ok) {
        return {
          ok: false,
          code: 'ACQUISITION_FAILED',
          message: acq.error ?? `Failed to acquire Rider "${chosen.rewardId}".`,
          nextRoster: roster,
          nextInventory: inventory,
        };
      }
      workingRoster = acq.nextRoster;
      workingInventory = {
        ...acq.nextInventory,
        signatureCardInstances: workingCards,
      };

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

      const pityTriggered =
        rolled.rarity === 'UR' && chosen.usedFeaturedGuarantee
          ? 'FEATURED_UR_GUARANTEE'
          : rolled.pityTriggered;

      itemResult = {
        drawIndex: i,
        rewardKind: 'RIDER',
        riderId: chosen.rewardId,
        rarity: rolled.rarity,
        isFeatured: chosen.isFeatured,
        isNew: acq.outcome.kind === 'FIRST_ACQUISITION',
        pityTriggered,
        duplicateCardItemId: acq.outcome.grantedCardItemId,
        duplicateCardQuantity: acq.outcome.grantedCardQuantity,
        overflowUniversalCardQuantity: overflowUniversalQty,
      };
    }

    // Update independent family pity counters sequentially (UR resets BOTH UR and SSR+)
    if (rolled.rarity === 'UR') {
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

    results.push(itemResult);
    newHistoryEntries.push({
      entryId: `${txId}_${i}`,
      transactionId: txId,
      bannerId: banner.bannerId,
      bannerFamily: banner.family,
      rewardKind: itemResult.rewardKind,
      drawIndex: i,
      riderId: itemResult.riderId,
      ...(itemResult.cardId ? { cardId: itemResult.cardId } : {}),
      ...(itemResult.cardInstanceId ? { cardInstanceId: itemResult.cardInstanceId } : {}),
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
    bannerFamily: banner.family,
    rewardKind: banner.rewardKind,
    ticketItemId: banner.ticketItemId,
    quantity: input.quantity,
    costPaid: cost,
    results,
    pityBefore,
    pityAfter: pity,
    committedAt,
  };

  // Persist bounded history + committed receipt map + independent family pity
  const nextHistory = [...currentSummonState.history, ...newHistoryEntries].slice(
    -MAX_SUMMON_HISTORY_ENTRIES
  );
  const nextCommittedEntries = Object.entries({
    ...currentSummonState.committedTransactions,
    [txId]: receipt,
  }).slice(-MAX_COMMITTED_SUMMON_TXS);

  const nextSummonState = {
    ...createEmptySummonState(),
    pityByFamily: {
      ...currentSummonState.pityByFamily,
      [banner.family]: pity,
    },
    pityByBanner: {
      ...currentSummonState.pityByBanner,
    },
    history: nextHistory,
    committedTransactions: Object.fromEntries(nextCommittedEntries),
  };

  workingInventory = {
    ...workingInventory,
    signatureCardInstances: workingCards,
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
