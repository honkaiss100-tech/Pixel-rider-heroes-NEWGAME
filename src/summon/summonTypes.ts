/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Shared pure types for the Authoritative Summon System (Master Batch 04).
 * Isolated here to prevent circular imports between `itemDatabase.ts` and
 * `summonEngine.ts`.
 */

import type { RarityId } from '../riderDatabase';

export type SummonBannerType = 'STANDARD' | 'FEATURED';

export type SummonTicketItemId =
  | 'summon_ticket_standard'
  | 'summon_ticket_featured';

export interface BannerPityState {
  /** Consecutive pulls since last SSR or higher (guarantees SSR+ on 10th pull). */
  pullsSinceSsr: number;
  /** Consecutive pulls since last UR (guarantees UR at banner hard pity threshold). */
  pullsSinceUr: number;
  /** Total lifetime pulls executed on this banner. */
  totalPulls: number;
  /** Featured banners only: when true, next UR is guaranteed to be a Featured UR. */
  urFeaturedGuaranteed: boolean;
}

export interface SummonPullItemResult {
  readonly drawIndex: number;
  readonly riderId: string;
  readonly rarity: RarityId;
  readonly isFeatured: boolean;
  readonly isNew: boolean;
  readonly pityTriggered: 'NONE' | 'SSR_GUARANTEE' | 'UR_GUARANTEE' | 'FEATURED_UR_GUARANTEE';
  readonly duplicateCardItemId: string | null;
  readonly duplicateCardQuantity: number;
  /** Bonus Universal Rider Card granted when duplicate Rider is already at Max Star (5★). */
  readonly overflowUniversalCardQuantity: number;
}

export interface SummonHistoryEntry {
  readonly entryId: string;
  readonly transactionId: string;
  readonly bannerId: string;
  readonly drawIndex: number;
  readonly riderId: string;
  readonly rarity: RarityId;
  readonly isFeatured: boolean;
  readonly isNew: boolean;
  readonly pityTriggered: SummonPullItemResult['pityTriggered'];
  readonly duplicateCardItemId: string | null;
  readonly duplicateCardQuantity: number;
  readonly overflowUniversalCardQuantity: number;
  readonly pulledAt: number;
}

export interface SummonReceipt {
  readonly transactionId: string;
  readonly bannerId: string;
  readonly ticketItemId: SummonTicketItemId;
  readonly quantity: 1 | 10;
  readonly costPaid: number;
  readonly results: readonly SummonPullItemResult[];
  readonly pityBefore: BannerPityState;
  readonly pityAfter: BannerPityState;
  readonly committedAt: number;
}

export interface SummonPersistenceState {
  /** Banner-specific pity counters keyed by `bannerId`. */
  pityByBanner: Record<string, BannerPityState>;
  /** Bounded read-only history (newest entries at the end). */
  history: SummonHistoryEntry[];
  /** Bounded committed receipts keyed by `transactionId` for replay/double-click safety. */
  committedTransactions: Record<string, SummonReceipt>;
}

export const MAX_SUMMON_HISTORY_ENTRIES = 200;
export const MAX_COMMITTED_SUMMON_TXS = 50;

export function createEmptyBannerPityState(): BannerPityState {
  return {
    pullsSinceSsr: 0,
    pullsSinceUr: 0,
    totalPulls: 0,
    urFeaturedGuaranteed: false,
  };
}

export function createEmptySummonState(): SummonPersistenceState {
  return {
    pityByBanner: {},
    history: [],
    committedTransactions: {},
  };
}

function toSafeInt(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return 0;
  return Math.floor(v);
}

/**
 * Pure idempotent migrator for persisted summon state inside `prh_inventory_v1`.
 */
export function normalizeSummonPersistenceState(raw: unknown): SummonPersistenceState {
  const base = createEmptySummonState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return base;
  }
  const src = raw as Partial<SummonPersistenceState>;

  const pityByBanner: Record<string, BannerPityState> = {};
  if (src.pityByBanner && typeof src.pityByBanner === 'object' && !Array.isArray(src.pityByBanner)) {
    for (const [bannerId, pity] of Object.entries(src.pityByBanner)) {
      if (!bannerId || !pity || typeof pity !== 'object') continue;
      pityByBanner[bannerId] = {
        pullsSinceSsr: toSafeInt((pity as BannerPityState).pullsSinceSsr),
        pullsSinceUr: toSafeInt((pity as BannerPityState).pullsSinceUr),
        totalPulls: toSafeInt((pity as BannerPityState).totalPulls),
        urFeaturedGuaranteed: Boolean((pity as BannerPityState).urFeaturedGuaranteed),
      };
    }
  }

  const history: SummonHistoryEntry[] = [];
  if (Array.isArray(src.history)) {
    for (const entry of src.history) {
      if (
        entry &&
        typeof entry === 'object' &&
        typeof entry.entryId === 'string' &&
        typeof entry.transactionId === 'string' &&
        typeof entry.bannerId === 'string' &&
        typeof entry.riderId === 'string' &&
        typeof entry.rarity === 'string'
      ) {
        history.push({
          ...entry,
          drawIndex: toSafeInt(entry.drawIndex),
          duplicateCardQuantity: toSafeInt(entry.duplicateCardQuantity),
          overflowUniversalCardQuantity: toSafeInt(entry.overflowUniversalCardQuantity),
          pulledAt: toSafeInt(entry.pulledAt),
        });
      }
    }
  }
  const trimmedHistory =
    history.length > MAX_SUMMON_HISTORY_ENTRIES
      ? history.slice(-MAX_SUMMON_HISTORY_ENTRIES)
      : history;

  const committedTransactions: Record<string, SummonReceipt> = {};
  if (
    src.committedTransactions &&
    typeof src.committedTransactions === 'object' &&
    !Array.isArray(src.committedTransactions)
  ) {
    const validEntries = Object.entries(src.committedTransactions).filter(
      ([k, v]) =>
        k.length > 0 &&
        v &&
        typeof v === 'object' &&
        typeof v.transactionId === 'string' &&
        typeof v.bannerId === 'string' &&
        Array.isArray(v.results)
    );
    const trimmed =
      validEntries.length > MAX_COMMITTED_SUMMON_TXS
        ? validEntries.slice(-MAX_COMMITTED_SUMMON_TXS)
        : validEntries;
    for (const [k, v] of trimmed) {
      committedTransactions[k] = v;
    }
  }

  return {
    pityByBanner,
    history: trimmedHistory,
    committedTransactions,
  };
}
