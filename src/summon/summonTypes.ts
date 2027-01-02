/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Shared pure types for the Authoritative Summon System (Master Batch 04-R1).
 * Supports 4 independent banner families (Riders & Signature Cards; Featured & Standard)
 * with zero circular imports between `itemDatabase.ts` and `summonEngine.ts`.
 */

import type { RarityId } from '../riderDatabase';

export type SummonBannerType = 'STANDARD' | 'FEATURED';

export type SummonRewardKind = 'RIDER' | 'SIGNATURE_CARD';

export type SummonBannerFamily =
  | 'FEATURED_RIDER'
  | 'FEATURED_CARD'
  | 'STANDARD_RIDER'
  | 'STANDARD_CARD';

export const SUMMON_BANNER_FAMILY_ORDER: readonly SummonBannerFamily[] = Object.freeze([
  'FEATURED_RIDER',
  'FEATURED_CARD',
  'STANDARD_RIDER',
  'STANDARD_CARD',
]);

export type SummonTicketItemId =
  | 'summon_ticket_standard'
  | 'summon_ticket_featured';

export interface BannerPityState {
  /** Consecutive pulls since last SSR or higher (guarantees SSR+ on 10th pull). */
  pullsSinceSsr: number;
  /** Consecutive pulls since last UR (guarantees UR at banner family hard pity threshold). */
  pullsSinceUr: number;
  /** Total lifetime pulls executed within this banner family. */
  totalPulls: number;
  /** Featured families only: when true, next UR is guaranteed to be Featured. */
  urFeaturedGuaranteed: boolean;
}

export interface SummonPullItemResult {
  readonly drawIndex: number;
  readonly rewardKind: SummonRewardKind;
  /** Populated for `RIDER` rewards (empty string for `SIGNATURE_CARD` rewards). */
  readonly riderId: string;
  /** Populated for `SIGNATURE_CARD` rewards. */
  readonly cardId?: string;
  /** Unique persistent instance ID created for `SIGNATURE_CARD` rewards. */
  readonly cardInstanceId?: string;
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
  readonly bannerFamily: SummonBannerFamily;
  readonly rewardKind: SummonRewardKind;
  readonly drawIndex: number;
  readonly riderId: string;
  readonly cardId?: string;
  readonly cardInstanceId?: string;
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
  readonly bannerFamily: SummonBannerFamily;
  readonly rewardKind: SummonRewardKind;
  readonly ticketItemId: SummonTicketItemId;
  readonly quantity: 1 | 10;
  readonly costPaid: number;
  readonly results: readonly SummonPullItemResult[];
  readonly pityBefore: BannerPityState;
  readonly pityAfter: BannerPityState;
  readonly committedAt: number;
}

export interface SummonPersistenceState {
  /** Authoritative independent pity state keyed by `SummonBannerFamily` (carry-over across same family). */
  pityByFamily: Record<SummonBannerFamily, BannerPityState>;
  /** Legacy banner-keyed pity map retained read-only for backward migration safety. */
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

export function createEmptyPityByFamily(): Record<SummonBannerFamily, BannerPityState> {
  return {
    FEATURED_RIDER: createEmptyBannerPityState(),
    FEATURED_CARD: createEmptyBannerPityState(),
    STANDARD_RIDER: createEmptyBannerPityState(),
    STANDARD_CARD: createEmptyBannerPityState(),
  };
}

export function createEmptySummonState(): SummonPersistenceState {
  return {
    pityByFamily: createEmptyPityByFamily(),
    pityByBanner: {},
    history: [],
    committedTransactions: {},
  };
}

function toSafeInt(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return 0;
  return Math.floor(v);
}

function normalizePityRecord(raw: unknown): BannerPityState {
  if (!raw || typeof raw !== 'object') return createEmptyBannerPityState();
  const src = raw as Partial<BannerPityState>;
  return {
    pullsSinceSsr: toSafeInt(src.pullsSinceSsr),
    pullsSinceUr: toSafeInt(src.pullsSinceUr),
    totalPulls: toSafeInt(src.totalPulls),
    urFeaturedGuaranteed: Boolean(src.urFeaturedGuaranteed),
  };
}

function inferFamilyFromLegacyBannerId(bannerId: string): SummonBannerFamily {
  if (bannerId.includes('card')) {
    return bannerId.includes('featured') ? 'FEATURED_CARD' : 'STANDARD_CARD';
  }
  return bannerId.includes('featured') ? 'FEATURED_RIDER' : 'STANDARD_RIDER';
}

/**
 * Pure idempotent migrator for persisted summon state inside `prh_inventory_v1`.
 * Preserves legacy `pityByBanner` counts by mapping them into their compatible
 * independent `pityByFamily` buckets without losing player pity progress.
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
      pityByBanner[bannerId] = normalizePityRecord(pity);
    }
  }

  const pityByFamily = createEmptyPityByFamily();
  if (src.pityByFamily && typeof src.pityByFamily === 'object' && !Array.isArray(src.pityByFamily)) {
    for (const family of SUMMON_BANNER_FAMILY_ORDER) {
      if (src.pityByFamily[family]) {
        pityByFamily[family] = normalizePityRecord(src.pityByFamily[family]);
      }
    }
  } else {
    // One-time legacy carry-over from Batch 04 banner-keyed pity (`standard_heisei` / `featured_decade_zio`)
    if (pityByBanner['standard_heisei']) {
      pityByFamily.STANDARD_RIDER = { ...pityByBanner['standard_heisei'] };
    }
    if (pityByBanner['featured_decade_zio']) {
      pityByFamily.FEATURED_RIDER = {
        ...pityByBanner['featured_decade_zio'],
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
        typeof entry.rarity === 'string'
      ) {
        const rewardKind: SummonRewardKind =
          entry.rewardKind === 'SIGNATURE_CARD' || Boolean(entry.cardId)
            ? 'SIGNATURE_CARD'
            : 'RIDER';
        const bannerFamily: SummonBannerFamily =
          entry.bannerFamily && SUMMON_BANNER_FAMILY_ORDER.includes(entry.bannerFamily)
            ? entry.bannerFamily
            : inferFamilyFromLegacyBannerId(entry.bannerId);
        history.push({
          ...entry,
          bannerFamily,
          rewardKind,
          riderId: typeof entry.riderId === 'string' ? entry.riderId : '',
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
      const rewardKind: SummonRewardKind =
        v.rewardKind === 'SIGNATURE_CARD' ? 'SIGNATURE_CARD' : 'RIDER';
      const bannerFamily: SummonBannerFamily =
        v.bannerFamily && SUMMON_BANNER_FAMILY_ORDER.includes(v.bannerFamily)
          ? v.bannerFamily
          : inferFamilyFromLegacyBannerId(v.bannerId);
      committedTransactions[k] = {
        ...v,
        bannerFamily,
        rewardKind,
      };
    }
  }

  return {
    pityByFamily,
    pityByBanner,
    history: trimmedHistory,
    committedTransactions,
  };
}
