/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Authoritative Summon Banner & Rate Registry (Batch 04)
 *
 * Centralizes all active banners, rarity probability tables (summing strictly
 * to 10,000 bps = 100.00%), featured pools, guarantee thresholds, and exact
 * per-Rider analytical drop rate calculations.
 *
 * Note on existing Rider rarities (audit verified):
 *  - UR:     2 Riders (Decade, Zi-O)
 *  - SSR:   12 Riders (Kuuga, Agito, Faiz, Kabuto, Den-O, W, OOO, Wizard, Gaim, Drive, Ex-Aid, Build)
 *  - SR:     6 Riders (Ryuki, Blade, Hibiki, Kiva, Fourze, Ghost)
 *  - R:      0 base Riders currently defined
 *  - SECRET: 0 base Riders currently defined
 *
 * Only populated, combat-ready rarity tiers receive probability weight so random
 * selection can never pick an empty pool.
 */

import { RIDER_DATABASE } from '../riderDatabase';
import type { RarityId, RiderDefinition } from '../riderDatabase';
import { SKILL_DATABASE } from '../skillDatabase';
import { SUMMON_TICKET_ITEM_ID } from '../progression/itemDatabase';
import type { SummonBannerType, SummonTicketItemId } from './summonTypes';

export interface SummonGuaranteeConfig {
  /** Guaranteed SSR-or-higher every N consecutive pulls without SSR/UR (0 = disabled). */
  readonly ssrGuaranteeThreshold: number;
  /** Guaranteed UR every N consecutive pulls without UR (0 = disabled). */
  readonly urHardPityThreshold: number;
  /** Whether pulling an off-banner UR guarantees the next UR is featured. */
  readonly enableFeaturedUrGuarantee: boolean;
}

export interface SummonRarityProbabilityTable {
  /** Probability weights in basis points (100 bps = 1.00%). Total MUST equal 10,000. */
  readonly basisPoints: Readonly<Partial<Record<RarityId, number>>>;
}

export interface SummonBannerDefinition {
  readonly bannerId: string;
  readonly type: SummonBannerType;
  readonly localizedName: Readonly<{ en: string; th: string }>;
  readonly localizedSubtitle: Readonly<{ en: string; th: string }>;
  readonly localizedDescription: Readonly<{ en: string; th: string }>;
  readonly ticketItemId: SummonTicketItemId;
  readonly singleCost: number;
  readonly multiCost: number;
  readonly featuredUrRiderIds: readonly string[];
  readonly featuredSsrRiderIds: readonly string[];
  /** Share of UR probability reserved for featured UR Riders (0..1). */
  readonly featuredUrShare: number;
  /** Share of SSR probability reserved for featured SSR Riders (0..1). */
  readonly featuredSsrShare: number;
  /** Explicit showcase Rider IDs displayed on banner hero artwork. */
  readonly showcaseRiderIds: readonly string[];
  readonly eligibleRiderIds: readonly string[];
  readonly rarityTable: SummonRarityProbabilityTable;
  readonly guarantee: SummonGuaranteeConfig;
  readonly available: boolean;
  /** Accent hex color matching palette/featured theme. */
  readonly accentColor: string;
}

/** Checks that a Rider has full art, combat sprite, and 4 registered combat skills. */
export function isRiderCombatReadyForSummon(rider: RiderDefinition): boolean {
  const hasArt = Boolean(rider.assets.fullArt);
  const hasSprite = Boolean(rider.assets.battleSprite);
  const skillCount = SKILL_DATABASE.filter((s) => s.riderId === rider.id).length;
  return hasArt && hasSprite && skillCount >= 4 && Boolean(rider.rarity);
}

/** All audited combat-ready collectible Rider IDs (20/20 pass). */
export const COMBAT_READY_SUMMON_RIDER_IDS: readonly string[] = Object.freeze(
  RIDER_DATABASE.filter(isRiderCombatReadyForSummon).map((r) => r.id)
);

export const STANDARD_BANNER_ID = 'standard_heisei' as const;
export const FEATURED_BANNER_ID = 'featured_decade_zio' as const;

export const SUMMON_BANNERS: readonly SummonBannerDefinition[] = Object.freeze([
  Object.freeze({
    bannerId: STANDARD_BANNER_ID,
    type: 'STANDARD',
    localizedName: Object.freeze({
      en: 'Heisei Chronicles',
      th: 'พงศาวดารเฮเซ',
    }),
    localizedSubtitle: Object.freeze({
      en: 'Standard Permanent Recruit',
      th: 'ตู้อัญเชิญมาตรฐานถาวร',
    }),
    localizedDescription: Object.freeze({
      en: 'Permanent pool featuring all 20 combat-ready Heisei Riders with balanced rates and transparent guarantees.',
      th: 'ตู้อัญเชิญถาวรรวมไรเดอร์เฮเซที่พร้อมรบครบ 20 ตัว พร้อมเรตและระบบการันตีที่โปร่งใส',
    }),
    ticketItemId: SUMMON_TICKET_ITEM_ID.STANDARD,
    singleCost: 1,
    multiCost: 10,
    featuredUrRiderIds: Object.freeze([] as const),
    featuredSsrRiderIds: Object.freeze([] as const),
    featuredUrShare: 0,
    featuredSsrShare: 0,
    showcaseRiderIds: Object.freeze(['heisei_01_kuuga', 'heisei_10_decade', 'heisei_11_w'] as const),
    eligibleRiderIds: COMBAT_READY_SUMMON_RIDER_IDS,
    rarityTable: Object.freeze({
      basisPoints: Object.freeze({
        UR: 200,   // 2.00%
        SSR: 1800, // 18.00%
        SR: 8000,  // 80.00%
      }),
    }),
    guarantee: Object.freeze({
      ssrGuaranteeThreshold: 10,
      urHardPityThreshold: 50,
      enableFeaturedUrGuarantee: false,
    }),
    available: true,
    accentColor: '#659BCD',
  }),
  Object.freeze({
    bannerId: FEATURED_BANNER_ID,
    type: 'FEATURED',
    localizedName: Object.freeze({
      en: 'King of Time',
      th: 'ราชันย์แห่งกาลเวลา',
    }),
    localizedSubtitle: Object.freeze({
      en: 'Featured Rate-Up Recruit',
      th: 'ตู้อัญเชิญพิเศษเพิ่มอัตราออก',
    }),
    localizedDescription: Object.freeze({
      en: 'Featured UR Zi-O (70% of UR pool; Decade 30% off-banner) with next-UR guarantee, plus SSR rate-up for Kuuga, Agito & Faiz (50% of SSR pool).',
      th: 'เรตอัป UR Zi-O (70% ของกลุ่ม UR; Decade 30% นอกตู้) พร้อมการันตี UR ถัดไป และเพิ่มเรต SSR Kuuga, Agito, Faiz (50% ของกลุ่ม SSR)',
    }),
    ticketItemId: SUMMON_TICKET_ITEM_ID.FEATURED,
    singleCost: 1,
    multiCost: 10,
    featuredUrRiderIds: Object.freeze(['heisei_20_zi_o'] as const),
    featuredSsrRiderIds: Object.freeze(['heisei_01_kuuga', 'heisei_02_agito', 'heisei_04_faiz'] as const),
    featuredUrShare: 0.7,
    featuredSsrShare: 0.5,
    showcaseRiderIds: Object.freeze(['heisei_20_zi_o', 'heisei_01_kuuga', 'heisei_02_agito'] as const),
    eligibleRiderIds: COMBAT_READY_SUMMON_RIDER_IDS,
    rarityTable: Object.freeze({
      basisPoints: Object.freeze({
        UR: 300,   // 3.00%
        SSR: 2200, // 22.00%
        SR: 7500,  // 75.00%
      }),
    }),
    guarantee: Object.freeze({
      ssrGuaranteeThreshold: 10,
      urHardPityThreshold: 50,
      enableFeaturedUrGuarantee: true,
    }),
    available: true,
    accentColor: '#C9A353',
  }),
]);

export const SUMMON_BANNER_BY_ID: Readonly<Record<string, SummonBannerDefinition>> =
  Object.freeze(Object.fromEntries(SUMMON_BANNERS.map((b) => [b.bannerId, b])));

export function getActiveSummonBanners(): readonly SummonBannerDefinition[] {
  return SUMMON_BANNERS.filter((b) => b.available && b.eligibleRiderIds.length > 0);
}

export function getSummonBannerById(bannerId: string): SummonBannerDefinition | undefined {
  return SUMMON_BANNER_BY_ID[bannerId];
}

export function getBannerRarityTotalBps(banner: SummonBannerDefinition): number {
  let total = 0;
  for (const bps of Object.values(banner.rarityTable.basisPoints)) {
    if (typeof bps === 'number' && Number.isFinite(bps) && bps > 0) {
      total += bps;
    }
  }
  return total;
}

export interface BannerEligiblePoolByRarity {
  readonly UR: readonly string[];
  readonly SSR: readonly string[];
  readonly SR: readonly string[];
  readonly R: readonly string[];
  readonly SECRET: readonly string[];
}

export function getBannerPoolByRarity(
  banner: SummonBannerDefinition
): BannerEligiblePoolByRarity {
  const byId = new Map(RIDER_DATABASE.map((r) => [r.id, r]));
  const buckets: Record<RarityId, string[]> = {
    SECRET: [],
    UR: [],
    SSR: [],
    SR: [],
    R: [],
  };
  for (const id of banner.eligibleRiderIds) {
    const rider = byId.get(id);
    if (!rider || !rider.rarity || !isRiderCombatReadyForSummon(rider)) continue;
    buckets[rider.rarity].push(rider.id);
  }
  return buckets;
}

export interface CalculatedRiderDropRate {
  readonly riderId: string;
  readonly riderName: string;
  readonly fullName: string;
  readonly rarity: RarityId;
  readonly isFeatured: boolean;
  /** Exact probability percentage (0..100). */
  readonly ratePercent: number;
}

/**
 * Analytically computes every eligible Rider's exact base drop rate percentage
 * so the Drop Rates screen ALWAYS matches the authoritative draw engine.
 */
export function calculateBannerDropRates(
  banner: SummonBannerDefinition
): {
  readonly totalRarityPercent: number;
  readonly rarityPercents: Readonly<Partial<Record<RarityId, number>>>;
  readonly riderRates: readonly CalculatedRiderDropRate[];
} {
  const pools = getBannerPoolByRarity(banner);
  const byId = new Map(RIDER_DATABASE.map((r) => [r.id, r]));
  const rarityPercents: Partial<Record<RarityId, number>> = {};
  const riderRates: CalculatedRiderDropRate[] = [];
  let totalRarityBps = 0;

  const tiers: readonly RarityId[] = ['SECRET', 'UR', 'SSR', 'SR', 'R'];
  for (const rarity of tiers) {
    const bps = banner.rarityTable.basisPoints[rarity] ?? 0;
    if (bps <= 0) continue;
    const pool = pools[rarity];
    if (pool.length === 0) continue;
    totalRarityBps += bps;
    const tierPct = bps / 100;
    rarityPercents[rarity] = tierPct;

    const featuredSet = new Set(
      rarity === 'UR'
        ? banner.featuredUrRiderIds.filter((id) => pool.includes(id))
        : rarity === 'SSR'
          ? banner.featuredSsrRiderIds.filter((id) => pool.includes(id))
          : []
    );
    const featuredIds = pool.filter((id) => featuredSet.has(id));
    const nonFeaturedIds = pool.filter((id) => !featuredSet.has(id));
    const share =
      rarity === 'UR'
        ? banner.featuredUrShare
        : rarity === 'SSR'
          ? banner.featuredSsrShare
          : 0;

    if (featuredIds.length > 0 && nonFeaturedIds.length > 0 && share > 0 && share < 1) {
      const featEach = (tierPct * share) / featuredIds.length;
      const otherEach = (tierPct * (1 - share)) / nonFeaturedIds.length;
      for (const id of featuredIds) {
        const r = byId.get(id)!;
        riderRates.push({
          riderId: id,
          riderName: r.name,
          fullName: r.fullName,
          rarity,
          isFeatured: true,
          ratePercent: featEach,
        });
      }
      for (const id of nonFeaturedIds) {
        const r = byId.get(id)!;
        riderRates.push({
          riderId: id,
          riderName: r.name,
          fullName: r.fullName,
          rarity,
          isFeatured: false,
          ratePercent: otherEach,
        });
      }
    } else {
      const each = tierPct / pool.length;
      for (const id of pool) {
        const r = byId.get(id)!;
        riderRates.push({
          riderId: id,
          riderName: r.name,
          fullName: r.fullName,
          rarity,
          isFeatured: featuredSet.has(id),
          ratePercent: each,
        });
      }
    }
  }

  return {
    totalRarityPercent: totalRarityBps / 100,
    rarityPercents,
    riderRates,
  };
}
