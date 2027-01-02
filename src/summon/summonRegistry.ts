/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Authoritative Four-Banner Summon Registry (Master Batch 04-R1)
 *
 * Launch banners (EXACTLY 4 functional banners across 4 independent pity families):
 *  1. featured_rider_decade  — Featured Rider: UR Decade (50/50 + next UR guarantee, UR 80, SSR+ 10)
 *  2. featured_card_decade   — Featured Card: UR Dimensional Legacy (75/25 + next UR guarantee, UR 70, SSR+ 10)
 *  3. standard_rider         — Standard Rider Pool (independent pity, UR 80, SSR+ 10, no featured guarantee)
 *  4. standard_card          — Standard Signature Card Pool (independent pity, UR 70, SSR+ 10, no featured guarantee)
 *
 * Every active rarity probability table sums strictly to 10,000 bps (100.00%).
 * SECRET is excluded from all active probability tables because no populated SECRET pool exists.
 * Riders can NEVER drop from Card-only banners, and Cards can NEVER drop from Rider-only banners.
 */

import { RIDER_DATABASE } from '../riderDatabase';
import type { RarityId, RiderClassId, RiderDefinition } from '../riderDatabase';
import { SKILL_DATABASE } from '../skillDatabase';
import { SUMMON_TICKET_ITEM_ID } from '../progression/itemDatabase';
import {
  DECADE_SIGNATURE_CARD_ID,
  SIGNATURE_CARD_DATABASE,
  getAllAvailableSignatureCards,
} from '../cards/signatureCardRegistry';
import type {
  SummonBannerFamily,
  SummonBannerType,
  SummonRewardKind,
  SummonTicketItemId,
} from './summonTypes';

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
  readonly family: SummonBannerFamily;
  readonly rewardKind: SummonRewardKind;
  readonly type: SummonBannerType;
  readonly localizedName: Readonly<{ en: string; th: string }>;
  readonly localizedSubtitle: Readonly<{ en: string; th: string }>;
  readonly localizedDescription: Readonly<{ en: string; th: string }>;
  readonly ticketItemId: SummonTicketItemId;
  readonly singleCost: number;
  readonly multiCost: number;
  /** Featured Rider IDs (populated ONLY for RIDER banners). */
  readonly featuredUrRiderIds: readonly string[];
  readonly featuredSsrRiderIds: readonly string[];
  /** Featured Signature Card IDs (populated ONLY for SIGNATURE_CARD banners). */
  readonly featuredUrCardIds: readonly string[];
  readonly featuredSsrCardIds: readonly string[];
  /** Share of UR probability reserved for featured UR rewards (0..1). */
  readonly featuredUrShare: number;
  /** Share of SSR probability reserved for featured SSR rewards (0..1). */
  readonly featuredSsrShare: number;
  /** Showcase Rider IDs (for RIDER banners). */
  readonly showcaseRiderIds: readonly string[];
  /** Showcase Card IDs (for SIGNATURE_CARD banners). */
  readonly showcaseCardIds: readonly string[];
  /** Eligible Rider pool (strictly empty for SIGNATURE_CARD banners). */
  readonly eligibleRiderIds: readonly string[];
  /** Eligible Card pool (strictly empty for RIDER banners). */
  readonly eligibleCardIds: readonly string[];
  readonly rarityTable: SummonRarityProbabilityTable;
  readonly guarantee: SummonGuaranteeConfig;
  readonly available: boolean;
  readonly accentColor: string;
}

/** Checks that a Rider has full art, combat sprite, 4 registered skills, and >= SR rarity. */
export function isRiderCombatReadyForSummon(rider: RiderDefinition): boolean {
  const hasArt = Boolean(rider.assets.fullArt);
  const hasSprite = Boolean(rider.assets.battleSprite);
  const skillCount = SKILL_DATABASE.filter((s) => s.riderId === rider.id).length;
  // Active Rider pool minimum rarity is SR (R and lower excluded).
  const hasValidRarity = rider.rarity === 'SR' || rider.rarity === 'SSR' || rider.rarity === 'UR';
  return hasArt && hasSprite && skillCount >= 4 && hasValidRarity;
}

export const COMBAT_READY_SUMMON_RIDER_IDS: readonly string[] = Object.freeze(
  RIDER_DATABASE.filter(isRiderCombatReadyForSummon).map((r) => r.id)
);

export const AVAILABLE_SUMMON_CARD_IDS: readonly string[] = Object.freeze(
  getAllAvailableSignatureCards().map((c) => c.cardId)
);

// Canonical Launch Banner IDs (Batch 04-R1)
export const FEATURED_RIDER_BANNER_ID = 'featured_rider_decade' as const;
export const FEATURED_CARD_BANNER_ID = 'featured_card_decade' as const;
export const STANDARD_RIDER_BANNER_ID = 'standard_rider' as const;
export const STANDARD_CARD_BANNER_ID = 'standard_card' as const;

/** Shared configurable baseline probability tables (every table sums strictly to 10,000 bps = 100.00%). */
export const RIDER_BASE_RARITY_TABLE: SummonRarityProbabilityTable = Object.freeze({
  basisPoints: Object.freeze({
    UR: 200,   // 2.00%
    SSR: 1300, // 13.00%
    SR: 8500,  // 85.00%
  }),
});

/**
 * Batch 04-R2 Card probability table supporting General R Cards (sums to 10,000 bps = 100.00%).
 * NOTE: Subject to final balance approval. Rider banners remain strictly SR–UR.
 */
export const CARD_BASE_RARITY_TABLE: SummonRarityProbabilityTable = Object.freeze({
  basisPoints: Object.freeze({
    UR: 200,   // 2.00%
    SSR: 1500, // 15.00%
    SR: 3300,  // 33.00%
    R: 5000,   // 50.00% (General R Cards only)
  }),
});

export const SUMMON_BANNERS: readonly SummonBannerDefinition[] = Object.freeze([
  // 01. FEATURED RIDER SUMMON — UR DECADE
  Object.freeze({
    bannerId: FEATURED_RIDER_BANNER_ID,
    family: 'FEATURED_RIDER',
    rewardKind: 'RIDER',
    type: 'FEATURED',
    localizedName: Object.freeze({
      en: 'Dimensional Traveler',
      th: 'ผู้ท่องมิติ',
    }),
    localizedSubtitle: Object.freeze({
      en: 'Featured Rider Summon',
      th: 'ตู้อัญเชิญไรเดอร์พิเศษ',
    }),
    localizedDescription: Object.freeze({
      en: 'Featured UR Decade (50% of UR pool; next UR guaranteed featured if off-banner). Riders only — guaranteed SSR+ in 10 and UR in 80.',
      th: 'เรตอัป UR Decade (50% ของกลุ่ม UR และหากหลุดเรต UR ครั้งถัดไปการันตีแน่นอน) เฉพาะไรเดอร์เท่านั้น — การันตี SSR+ ใน 10 และ UR ใน 80',
    }),
    ticketItemId: SUMMON_TICKET_ITEM_ID.FEATURED,
    singleCost: 1,
    multiCost: 10,
    featuredUrRiderIds: Object.freeze(['heisei_10_decade'] as const),
    featuredSsrRiderIds: Object.freeze([] as const),
    featuredUrCardIds: Object.freeze([] as const),
    featuredSsrCardIds: Object.freeze([] as const),
    featuredUrShare: 0.5,
    featuredSsrShare: 0,
    showcaseRiderIds: Object.freeze(['heisei_10_decade', 'heisei_20_zi_o', 'heisei_01_kuuga'] as const),
    showcaseCardIds: Object.freeze([] as const),
    eligibleRiderIds: COMBAT_READY_SUMMON_RIDER_IDS,
    eligibleCardIds: Object.freeze([] as const),
    rarityTable: RIDER_BASE_RARITY_TABLE,
    guarantee: Object.freeze({
      ssrGuaranteeThreshold: 10,
      urHardPityThreshold: 80,
      enableFeaturedUrGuarantee: true,
    }),
    available: true,
    accentColor: '#E01E7A',
  }),

  // 02. FEATURED SIGNATURE CARD SUMMON — UR DIMENSIONAL LEGACY
  Object.freeze({
    bannerId: FEATURED_CARD_BANNER_ID,
    family: 'FEATURED_CARD',
    rewardKind: 'SIGNATURE_CARD',
    type: 'FEATURED',
    localizedName: Object.freeze({
      en: 'Dimensional Legacy',
      th: 'มรดกแห่งมิติ',
    }),
    localizedSubtitle: Object.freeze({
      en: 'Featured Signature Card',
      th: 'ตู้อัญเชิญการ์ดประจำตัวพิเศษ',
    }),
    localizedDescription: Object.freeze({
      en: 'Featured UR Card "Dimensional Legacy" for Decade (75% of UR pool; next UR guaranteed featured if off-banner). Signature Cards only — guaranteed SSR+ in 10 and UR in 70.',
      th: 'เรตอัปการ์ด UR "มรดกแห่งมิติ" ประจำตัว Decade (75% ของกลุ่ม UR และหากหลุดเรต UR ครั้งถัดไปการันตีแน่นอน) เฉพาะการ์ดเท่านั้น — การันตี SSR+ ใน 10 และ UR ใน 70',
    }),
    ticketItemId: SUMMON_TICKET_ITEM_ID.FEATURED,
    singleCost: 1,
    multiCost: 10,
    featuredUrRiderIds: Object.freeze([] as const),
    featuredSsrRiderIds: Object.freeze([] as const),
    featuredUrCardIds: Object.freeze([DECADE_SIGNATURE_CARD_ID] as const),
    featuredSsrCardIds: Object.freeze([] as const),
    featuredUrShare: 0.75,
    featuredSsrShare: 0,
    showcaseRiderIds: Object.freeze([] as const),
    showcaseCardIds: Object.freeze([
      DECADE_SIGNATURE_CARD_ID,
      'card_ur_zio_sovereign_chrono',
      'card_ur_kuuga_ancient_vow',
    ] as const),
    eligibleRiderIds: Object.freeze([] as const),
    eligibleCardIds: AVAILABLE_SUMMON_CARD_IDS,
    rarityTable: CARD_BASE_RARITY_TABLE,
    guarantee: Object.freeze({
      ssrGuaranteeThreshold: 10,
      urHardPityThreshold: 70,
      enableFeaturedUrGuarantee: true,
    }),
    available: true,
    accentColor: '#C9A353',
  }),

  // 03. STANDARD RIDER SUMMON — PERMANENT
  Object.freeze({
    bannerId: STANDARD_RIDER_BANNER_ID,
    family: 'STANDARD_RIDER',
    rewardKind: 'RIDER',
    type: 'STANDARD',
    localizedName: Object.freeze({
      en: 'Heisei Chronicles',
      th: 'พงศาวดารเฮเซ',
    }),
    localizedSubtitle: Object.freeze({
      en: 'Standard Rider Summon',
      th: 'ตู้อัญเชิญไรเดอร์มาตรฐาน',
    }),
    localizedDescription: Object.freeze({
      en: 'Permanent Rider pool featuring all 20 combat-ready Heisei Riders (SR, SSR, UR). Independent pity — guaranteed SSR+ in 10 and UR in 80.',
      th: 'ตู้อัญเชิญถาวรรวมไรเดอร์เฮเซที่พร้อมรบครบ 20 ตัว (SR, SSR, UR) แยกตัวนับการันตีอิสระ — การันตี SSR+ ใน 10 และ UR ใน 80',
    }),
    ticketItemId: SUMMON_TICKET_ITEM_ID.STANDARD,
    singleCost: 1,
    multiCost: 10,
    featuredUrRiderIds: Object.freeze([] as const),
    featuredSsrRiderIds: Object.freeze([] as const),
    featuredUrCardIds: Object.freeze([] as const),
    featuredSsrCardIds: Object.freeze([] as const),
    featuredUrShare: 0,
    featuredSsrShare: 0,
    showcaseRiderIds: Object.freeze(['heisei_01_kuuga', 'heisei_10_decade', 'heisei_11_w'] as const),
    showcaseCardIds: Object.freeze([] as const),
    eligibleRiderIds: COMBAT_READY_SUMMON_RIDER_IDS,
    eligibleCardIds: Object.freeze([] as const),
    rarityTable: RIDER_BASE_RARITY_TABLE,
    guarantee: Object.freeze({
      ssrGuaranteeThreshold: 10,
      urHardPityThreshold: 80,
      enableFeaturedUrGuarantee: false,
    }),
    available: true,
    accentColor: '#659BCD',
  }),

  // 04. STANDARD SIGNATURE CARD SUMMON — PERMANENT
  Object.freeze({
    bannerId: STANDARD_CARD_BANNER_ID,
    family: 'STANDARD_CARD',
    rewardKind: 'SIGNATURE_CARD',
    type: 'STANDARD',
    localizedName: Object.freeze({
      en: 'Archive Records',
      th: 'หอจดหมายเหตุการ์ด',
    }),
    localizedSubtitle: Object.freeze({
      en: 'Standard Signature Card',
      th: 'ตู้อัญเชิญการ์ดประจำตัวมาตรฐาน',
    }),
    localizedDescription: Object.freeze({
      en: 'Permanent Card pool featuring eligible General (R) and Signature Cards (SR, SSR, UR) across all Combat Classes. Independent pity — guaranteed SSR+ in 10 and UR in 70.',
      th: 'ตู้อัญเชิญการ์ดถาวรรวมการ์ดทั่วไป (R) และการ์ดประจำตัว (SR, SSR, UR) ครบทุกสาย แยกตัวนับการันตีอิสระ — การันตี SSR+ ใน 10 และ UR ใน 70',
    }),
    ticketItemId: SUMMON_TICKET_ITEM_ID.STANDARD,
    singleCost: 1,
    multiCost: 10,
    featuredUrRiderIds: Object.freeze([] as const),
    featuredSsrRiderIds: Object.freeze([] as const),
    featuredUrCardIds: Object.freeze([] as const),
    featuredSsrCardIds: Object.freeze([] as const),
    featuredUrShare: 0,
    featuredSsrShare: 0,
    showcaseRiderIds: Object.freeze([] as const),
    showcaseCardIds: Object.freeze([
      'card_ur_kuuga_ancient_vow',
      'card_ssr_w_twin_archive',
      'card_ssr_agito_radiant_bastion',
    ] as const),
    eligibleRiderIds: Object.freeze([] as const),
    eligibleCardIds: AVAILABLE_SUMMON_CARD_IDS,
    rarityTable: CARD_BASE_RARITY_TABLE,
    guarantee: Object.freeze({
      ssrGuaranteeThreshold: 10,
      urHardPityThreshold: 70,
      enableFeaturedUrGuarantee: false,
    }),
    available: true,
    accentColor: '#9967D5',
  }),
]);

export const SUMMON_BANNER_BY_ID: Readonly<Record<string, SummonBannerDefinition>> =
  Object.freeze(Object.fromEntries(SUMMON_BANNERS.map((b) => [b.bannerId, b])));

export function getActiveSummonBanners(): readonly SummonBannerDefinition[] {
  return SUMMON_BANNERS.filter((b) =>
    b.available &&
    (b.rewardKind === 'RIDER' ? b.eligibleRiderIds.length > 0 : b.eligibleCardIds.length > 0)
  );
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
  const buckets: Record<RarityId, string[]> = {
    SECRET: [],
    UR: [],
    SSR: [],
    SR: [],
    R: [],
  };

  if (banner.rewardKind === 'SIGNATURE_CARD') {
    const byId = new Map(SIGNATURE_CARD_DATABASE.map((c) => [c.cardId, c]));
    for (const id of banner.eligibleCardIds) {
      const card = byId.get(id);
      if (!card || !card.available) continue;
      buckets[card.rarity].push(card.cardId);
    }
    return buckets;
  }

  const byId = new Map(RIDER_DATABASE.map((r) => [r.id, r]));
  for (const id of banner.eligibleRiderIds) {
    const rider = byId.get(id);
    if (!rider || !rider.rarity || !isRiderCombatReadyForSummon(rider)) continue;
    buckets[rider.rarity].push(rider.id);
  }
  return buckets;
}

export interface CalculatedRiderDropRate {
  readonly rewardKind: SummonRewardKind;
  readonly riderId: string;
  readonly riderName: string;
  readonly fullName: string;
  readonly requiredClass?: RiderClassId;
  readonly rarity: RarityId;
  readonly isFeatured: boolean;
  /** Exact probability percentage (0..100). */
  readonly ratePercent: number;
}

/**
 * Analytically computes every eligible reward's exact base drop rate percentage
 * (Rider OR Signature Card) so the Drop Rates screen ALWAYS matches runtime.
 */
export function calculateBannerDropRates(
  banner: SummonBannerDefinition
): {
  readonly totalRarityPercent: number;
  readonly rarityPercents: Readonly<Partial<Record<RarityId, number>>>;
  readonly riderRates: readonly CalculatedRiderDropRate[];
} {
  const pools = getBannerPoolByRarity(banner);
  const riderById = new Map(RIDER_DATABASE.map((r) => [r.id, r]));
  const cardById = new Map(SIGNATURE_CARD_DATABASE.map((c) => [c.cardId, c]));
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

    const featuredSource =
      banner.rewardKind === 'SIGNATURE_CARD'
        ? rarity === 'UR'
          ? banner.featuredUrCardIds
          : rarity === 'SSR'
            ? banner.featuredSsrCardIds
            : []
        : rarity === 'UR'
          ? banner.featuredUrRiderIds
          : rarity === 'SSR'
            ? banner.featuredSsrRiderIds
            : [];

    const featuredSet = new Set(featuredSource.filter((id) => pool.includes(id)));
    const featuredIds = pool.filter((id) => featuredSet.has(id));
    const nonFeaturedIds = pool.filter((id) => !featuredSet.has(id));
    const share =
      rarity === 'UR'
        ? banner.featuredUrShare
        : rarity === 'SSR'
          ? banner.featuredSsrShare
          : 0;

    const pushEntry = (id: string, isFeatured: boolean, ratePercent: number) => {
      if (banner.rewardKind === 'SIGNATURE_CARD') {
        const c = cardById.get(id);
        if (!c) return;
        riderRates.push({
          rewardKind: 'SIGNATURE_CARD',
          riderId: c.cardId,
          riderName: c.localizedName.en,
          fullName: c.localizedName.en,
          requiredClass: c.requiredClass,
          rarity,
          isFeatured,
          ratePercent,
        });
      } else {
        const r = riderById.get(id);
        if (!r) return;
        riderRates.push({
          rewardKind: 'RIDER',
          riderId: r.id,
          riderName: r.name,
          fullName: r.fullName,
          requiredClass: r.class,
          rarity,
          isFeatured,
          ratePercent,
        });
      }
    };

    if (featuredIds.length > 0 && nonFeaturedIds.length > 0 && share > 0 && share < 1) {
      const featEach = (tierPct * share) / featuredIds.length;
      const otherEach = (tierPct * (1 - share)) / nonFeaturedIds.length;
      for (const id of featuredIds) pushEntry(id, true, featEach);
      for (const id of nonFeaturedIds) pushEntry(id, false, otherEach);
    } else {
      const each = tierPct / pool.length;
      for (const id of pool) pushEntry(id, featuredSet.has(id), each);
    }
  }

  return {
    totalRarityPercent: totalRarityBps / 100,
    rarityPercents,
    riderRates,
  };
}
