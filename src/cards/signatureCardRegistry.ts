/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Authoritative 38-Card Registry (Master Batch 04-R2)
 *
 * Target Collection Structure:
 *  - 20 Signature Rider Cards (1 per existing Heisei Rider)
 *  - 6 General R Cards (complete, Batch 04-R2 approved abilities)
 *  - 6 General SR Cards (integration-ready slots pending approved spec & art)
 *  - 6 General SSR Cards (integration-ready slots pending approved spec & art)
 *
 * Completely independent from:
 *  - Standard 4-slot Equipment (`equipmentInstances`)
 *  - Duplicate Rider Star Enhancement Cards (`RIDER_CARD` stackables)
 *  - Reserved Crest/Emblem System (`crestReferences`)
 *
 * IMPORTANT:
 *  - R rarity is allowed ONLY for General Cards; Riders remain SR–UR minimum.
 *  - Only cards with `available: true` (implemented abilities & valid artwork)
 *    are eligible for active gacha pools.
 */

import type { RiderClassId } from '../riderDatabase';
import { getMappedCardAssetPath } from './cardAssetManifest';

export type SignatureCardRarity = 'R' | 'SR' | 'SSR' | 'UR';
export type CardKind = 'SIGNATURE' | 'GENERAL';
export type CardAbilityStatus = 'IMPLEMENTED' | 'PENDING_SPEC';
export type CardArtStatus = 'FINAL' | 'PROCEDURAL_PIXEL_TEMP' | 'MISSING';

export const SIGNATURE_CARD_RARITY_ORDER: readonly SignatureCardRarity[] = Object.freeze([
  'UR',
  'SSR',
  'SR',
  'R',
]);

export const CARD_CLASS_DISPLAY_LABELS: Readonly<
  Record<RiderClassId, { readonly en: string; readonly th: string; readonly shortEn: string }>
> = Object.freeze({
  DPS: Object.freeze({ en: 'Attacker (DPS)', th: 'โจมตี (DPS)', shortEn: 'ATK' }),
  TANK: Object.freeze({ en: 'Defender (TANK)', th: 'ป้องกัน (TANK)', shortEn: 'DEF' }),
  SUPPORT: Object.freeze({ en: 'Supporter (SUPPORT)', th: 'สนับสนุน (SUPPORT)', shortEn: 'SUP' }),
});

/** Single authoritative progression cap & cost config for Cards. */
export const CARD_PROGRESSION_CONFIG = Object.freeze({
  minLevel: 1,
  maxLevel: 60,
  minRank: 1,
  maxRank: 5,
  /** Card EXP required to advance from level `L` to `L + 1`: base + (L - 1) * step */
  expBasePerLevel: 120,
  expStepPerLevel: 45,
  /** Gold cost per 1 Card EXP consumed. */
  goldPerExp: 2,
  /** Safe combat stacking caps for combined Equipment + Card modifiers. */
  maxTotalDefIgnore: 1.0,
  maxTotalLifesteal: 0.35,
  maxTotalIncomingDmgReduction: 0.65,
});

export const CARD_EXP_MATERIAL_ID = Object.freeze({
  BASIC: 'card_data_basic' as const,
  ADVANCED: 'card_data_advanced' as const,
  PREMIUM: 'card_data_premium' as const,
});

export type CardExpMaterialId =
  | typeof CARD_EXP_MATERIAL_ID.BASIC
  | typeof CARD_EXP_MATERIAL_ID.ADVANCED
  | typeof CARD_EXP_MATERIAL_ID.PREMIUM;

export const CARD_EXP_MATERIAL_ORDER: readonly CardExpMaterialId[] = Object.freeze([
  CARD_EXP_MATERIAL_ID.BASIC,
  CARD_EXP_MATERIAL_ID.ADVANCED,
  CARD_EXP_MATERIAL_ID.PREMIUM,
]);

export interface SignatureCardStatVector {
  readonly hp: number;
  readonly attack: number;
  readonly defense: number;
  readonly speed?: number;
  readonly criticalRate?: number;
  readonly criticalDamage?: number;
  readonly effectHitRate?: number;
  readonly effectResistance?: number;
  readonly blockRate?: number;
  readonly healingBonus?: number;
}

/**
 * Implemented percentage / secondary / combat modifiers provided by a Card
 * passive or Signature Bonus. Every key here is actively wired in `statCalculator.ts`
 * and/or the authoritative combat damage runtime.
 */
export interface SignatureCardModifierValues {
  /** Additive % of Rider progressionStats HP (e.g. 8 = +8%). */
  readonly hpPercent?: number;
  /** Additive % of Rider progressionStats ATK (e.g. 5 = +5%). */
  readonly atkPercent?: number;
  /** Additive % of Rider progressionStats DEF (e.g. 5 = +5%). */
  readonly defPercent?: number;
  /** Additive % of Rider progressionStats SPD (e.g. 3 = +3%). */
  readonly spdPercent?: number;
  /** Flat Speed bonus. */
  readonly speedFlat?: number;
  /** Percentage-point Critical Rate bonus (e.g. 6 = +6pp). */
  readonly criticalRate?: number;
  /** Percentage-point Critical Damage bonus (e.g. 12 = +12pp). */
  readonly criticalDamage?: number;
  /** Percentage-point Effect Hit Rate bonus. */
  readonly effectHitRate?: number;
  /** Percentage-point Effect Resistance bonus. */
  readonly effectResistance?: number;
  /** Percentage-point Block Rate bonus. */
  readonly blockRate?: number;
  /** Percentage-point outgoing Healing Bonus (e.g. 8 = +8%). */
  readonly healingBonus?: number;
  /** Decimal DEF Ignore ratio for direct attacks (e.g. 0.06 = 6%). */
  readonly defIgnore?: number;
  /** Decimal Lifesteal ratio for direct attacks (e.g. 0.05 = 5%). */
  readonly lifesteal?: number;
  /** Percentage Basic Attack damage increase (e.g. 8 = +8%). Wired in combat damage pipeline. */
  readonly basicAttackDmgPercent?: number;
  /** Percentage incoming damage reduction while current HP < 50% (e.g. 6 = -6%). Wired in combat damage pipeline. */
  readonly lowHpDmgReductionPercent?: number;
  /** Phase 04-R2-B (SR-ATK-001 Opening Edge): +X% outgoing direct attack DMG vs enemies with HP >= 70%. */
  readonly highHpTargetDmgPercent?: number;
  /** Phase 04-R2-B (SR-ATK-002 Crimson Momentum): After Basic Attack, next Active Skill deals +X% direct DMG. */
  readonly risingForceActiveDmgPercent?: number;
  /** Phase 04-R2-B (SR-DEF-001 Unbroken Fortress): -X% incoming DMG while wearer's HP >= 70%. */
  readonly highHpDmgReductionPercent?: number;
  /** Phase 04-R2-B (SR-DEF-002 Guardian's Resolve): After surviving actual HP loss, +X% DEF until end of next wearer turn. */
  readonly onDamagedDefUpPercent?: number;
  /** Phase 04-R2-B (SR-SUP-001 Merciful Light): +X% outgoing HP recovery when target's HP < 50%. */
  readonly lowHpOutgoingHealPercent?: number;
  /** Phase 04-R2-B (SR-SUP-002 Tactical Link): After Active Skill supports allies, lowest HP% affected living ally gets +X% DEF. */
  readonly tacticalLinkAllyDefUpPercent?: number;
  /** Phase 04-R2-C (SSR-ATK-001 Final Verdict): +X% outgoing direct attack DMG vs enemies with HP <= 40%. */
  readonly lowHpTargetDmgPercent?: number;
  /** Phase 04-R2-C (SSR-DEF-001 Eternal Aegis): -X% incoming DMG on first enemy attack action between wearer turns. */
  readonly firstAttackDmgReductionPercent?: number;
  /** Phase 04-R2-C (SSR-DEF-002 Titan's Will): After valid Active Skill, +X% DEF for next 2 wearer turns. */
  readonly activeSkillSelfDefUpPercent?: number;
  /** Phase 04-R2-C (SSR-SUP-001 Radiant Covenant): After healing ally whose pre-heal HP < 50%, grant +X% DEF for 1 target turn (max 1/wearer turn). */
  readonly lowHpHealAllyDefUpPercent?: number;
  /** Phase 04-R2-C (SSR-SUP-002 Battle Symphony): After Active Skill supports allies, highest-ATK affected living ally excl. wearer gets +X% ATK for 1 target turn. */
  readonly battleSymphonyAllyAtkUpPercent?: number;
}

export interface SignatureCardEffectDefinition {
  readonly effectId: string;
  readonly localizedName: Readonly<{ en: string; th: string }>;
  /** Optional full EN/TH passive description for Card Management, Inventory, and Summon screens. */
  readonly localizedDescription?: Readonly<{ en: string; th: string }>;
  /** Rank 1..5 modifier arrays — index = rank - 1. */
  readonly valuesByRank: readonly [
    SignatureCardModifierValues,
    SignatureCardModifierValues,
    SignatureCardModifierValues,
    SignatureCardModifierValues,
    SignatureCardModifierValues,
  ];
}

export type SignatureCardMotifId =
  | 'dimensional_portal'
  | 'chrono_gear'
  | 'ancient_seal'
  | 'swift_chevron'
  | 'photon_ring'
  | 'radiant_shield'
  | 'formula_prism'
  | 'twin_archive'
  | 'hope_diamond'
  | 'mirror_fang'
  | 'royal_blade'
  | 'orbital_plate'
  | 'nocturne_crescent'
  | 'resonant_drum'
  | 'ethereal_lantern'
  | 'climax_ticket'
  | 'medal_triad'
  | 'golden_fruit'
  | 'shift_wheel'
  | 'pixel_heart'
  | 'spirit_fist'
  | 'power_strike'
  | 'iron_guard'
  | 'last_stand'
  | 'healing_light'
  | 'swift_aid'
  | 'archive_blank';

export interface SignatureCardArtworkConfig {
  readonly primaryColor: string;
  readonly secondaryColor: string;
  readonly accentColor: string;
  readonly bgColor: string;
  readonly motif: SignatureCardMotifId;
  readonly artStatus: CardArtStatus;
  readonly assetPath: string | null;
}

export interface SignatureCardDefinition {
  readonly cardId: string;
  /** Optional reference code (e.g. `R-ATK-001` for General R Cards). */
  readonly referenceCode?: string;
  readonly cardKind: CardKind;
  readonly localizedName: Readonly<{ en: string; th: string }>;
  readonly localizedSubtitle: Readonly<{ en: string; th: string }>;
  readonly rarity: SignatureCardRarity;
  /** Strict Combat Class compatibility (`DPS` | `TANK` | `SUPPORT`). */
  readonly requiredClass: RiderClassId;
  /** Associated Rider ID whose Signature Bonus activates when equipped (`null` for General Cards). */
  readonly signatureRiderId: string | null;
  readonly artwork: SignatureCardArtworkConfig;
  readonly baseStats: Readonly<SignatureCardStatVector>;
  readonly levelGrowthPerLevel: Readonly<{ readonly hp: number; readonly attack: number; readonly defense: number }>;
  readonly abilityStatus: CardAbilityStatus;
  readonly passiveEffect: SignatureCardEffectDefinition;
  readonly signatureBonus: SignatureCardEffectDefinition | null;
  readonly acquisitionSources: readonly string[];
  /** Only `true` when ability is implemented and card has valid artwork (FINAL or approved procedural temp). */
  readonly available: boolean;
}

export interface SignatureCardInstance {
  readonly instanceId: string;
  readonly cardId: string;
  readonly level: number;
  readonly currentExp: number;
  readonly rank: number;
  readonly assignedRiderId: string | null;
  readonly locked: boolean;
  readonly acquiredAt: number;
  readonly acquisitionSource: string;
}

export const DECADE_SIGNATURE_CARD_ID = 'card_ur_decade_dimensional_legacy' as const;

function resolveCardArt(
  cardId: string,
  fallback: Omit<SignatureCardArtworkConfig, 'artStatus' | 'assetPath'>,
  fallbackStatus: CardArtStatus = 'PROCEDURAL_PIXEL_TEMP'
): SignatureCardArtworkConfig {
  const mappedPath = getMappedCardAssetPath(cardId);
  if (mappedPath) {
    return Object.freeze({
      ...fallback,
      artStatus: 'FINAL' as const,
      assetPath: mappedPath,
    });
  }
  return Object.freeze({
    ...fallback,
    artStatus: fallbackStatus,
    assetPath: null,
  });
}

const ZERO_RANK_VALUES: SignatureCardEffectDefinition['valuesByRank'] = Object.freeze([
  {},
  {},
  {},
  {},
  {},
]) as SignatureCardEffectDefinition['valuesByRank'];

function makePendingGeneralCard(params: {
  cardId: string;
  referenceCode: string;
  rarity: 'SR' | 'SSR';
  requiredClass: RiderClassId;
  nameEn: string;
  nameTh: string;
  primaryColor: string;
  secondaryColor: string;
}): SignatureCardDefinition {
  const classEn = params.requiredClass === 'DPS' ? 'Attacker' : params.requiredClass === 'TANK' ? 'Defender' : 'Supporter';
  const classTh = params.requiredClass === 'DPS' ? 'สายโจมตี' : params.requiredClass === 'TANK' ? 'สายป้องกัน' : 'สายสนับสนุน';
  return Object.freeze({
    cardId: params.cardId,
    referenceCode: params.referenceCode,
    cardKind: 'GENERAL',
    localizedName: Object.freeze({ en: params.nameEn, th: params.nameTh }),
    localizedSubtitle: Object.freeze({
      en: `${params.rarity} General ${classEn} Card (Pending Spec)`,
      th: `การ์ดทั่วไประดับ ${params.rarity} ${classTh} (รอข้อมูลสกิลและอาร์ต)`,
    }),
    rarity: params.rarity,
    requiredClass: params.requiredClass,
    signatureRiderId: null,
    artwork: resolveCardArt(
      params.cardId,
      {
        primaryColor: params.primaryColor,
        secondaryColor: params.secondaryColor,
        accentColor: '#9299A6',
        bgColor: '#101218',
        motif: 'archive_blank',
      },
      'MISSING'
    ),
    baseStats: Object.freeze({ hp: 0, attack: 0, defense: 0 }),
    levelGrowthPerLevel: Object.freeze({ hp: 0, attack: 0, defense: 0 }),
    abilityStatus: 'PENDING_SPEC',
    passiveEffect: Object.freeze({
      effectId: `${params.cardId}_pending`,
      localizedName: Object.freeze({ en: 'Pending Specification', th: 'รอการกำหนดความสามารถ' }),
      valuesByRank: ZERO_RANK_VALUES,
    }),
    signatureBonus: null,
    acquisitionSources: Object.freeze([] as const),
    available: false,
  });
}

export const SIGNATURE_CARD_DATABASE: readonly SignatureCardDefinition[] = Object.freeze([
  // ===========================================================================
  // I. SIGNATURE RIDER CARDS (20 — 1 per Heisei Rider)
  //    Active & Implemented: 17 (5 FINAL supplied art + 12 PROCEDURAL_PIXEL_TEMP)
  //    Pending Art/Spec: 3 (Gaim, Drive, Ex-Aid — excluded from active pools)
  // ===========================================================================
  Object.freeze({
    cardId: DECADE_SIGNATURE_CARD_ID,
    cardKind: 'SIGNATURE',
    localizedName: Object.freeze({ en: 'Dimensional Legacy', th: 'มรดกแห่งมิติ' }),
    localizedSubtitle: Object.freeze({ en: 'UR Attacker Signature Card', th: 'การ์ดประจำตัวระดับ UR สายโจมตี' }),
    rarity: 'UR',
    requiredClass: 'DPS',
    signatureRiderId: 'heisei_10_decade',
    artwork: resolveCardArt(DECADE_SIGNATURE_CARD_ID, {
      primaryColor: '#E01E7A',
      secondaryColor: '#F3E6C9',
      accentColor: '#CBD5E1',
      bgColor: '#120C14',
      motif: 'dimensional_portal',
    }),
    baseStats: Object.freeze({ hp: 420, attack: 118, defense: 48 }),
    levelGrowthPerLevel: Object.freeze({ hp: 16, attack: 5, defense: 2 }),
    abilityStatus: 'IMPLEMENTED',
    passiveEffect: Object.freeze({
      effectId: 'dimensional_edge',
      localizedName: Object.freeze({ en: 'Dimensional Edge', th: 'คมตัดมิติ' }),
      valuesByRank: Object.freeze([
        { criticalDamage: 12, defIgnore: 0.06 },
        { criticalDamage: 14, defIgnore: 0.07 },
        { criticalDamage: 16, defIgnore: 0.08 },
        { criticalDamage: 18, defIgnore: 0.09 },
        { criticalDamage: 20, defIgnore: 0.1 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    signatureBonus: Object.freeze({
      effectId: 'travelers_resonance',
      localizedName: Object.freeze({ en: "Traveler's Resonance", th: 'เสียงสะท้อนผู้ท่องมิติ' }),
      valuesByRank: Object.freeze([
        { atkPercent: 8, criticalRate: 4 },
        { atkPercent: 10, criticalRate: 5 },
        { atkPercent: 12, criticalRate: 6 },
        { atkPercent: 14, criticalRate: 7 },
        { atkPercent: 16, criticalRate: 8 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    acquisitionSources: Object.freeze(['featured_card_decade', 'standard_card'] as const),
    available: true,
  }),
  Object.freeze({
    cardId: 'card_ur_zio_sovereign_chrono',
    cardKind: 'SIGNATURE',
    localizedName: Object.freeze({ en: 'Chrono Sovereign', th: 'ราชันย์เหนือกาลเวลา' }),
    localizedSubtitle: Object.freeze({ en: 'UR Defender Signature Card', th: 'การ์ดประจำตัวระดับ UR สายป้องกัน' }),
    rarity: 'UR',
    requiredClass: 'TANK',
    signatureRiderId: 'heisei_20_zi_o',
    artwork: resolveCardArt('card_ur_zio_sovereign_chrono', {
      primaryColor: '#D4A43F',
      secondaryColor: '#F3E6C9',
      accentColor: '#B91C32',
      bgColor: '#141218',
      motif: 'chrono_gear',
    }),
    baseStats: Object.freeze({ hp: 580, attack: 72, defense: 96 }),
    levelGrowthPerLevel: Object.freeze({ hp: 22, attack: 3, defense: 4 }),
    abilityStatus: 'IMPLEMENTED',
    passiveEffect: Object.freeze({
      effectId: 'tempered_aegis',
      localizedName: Object.freeze({ en: 'Tempered Aegis', th: 'โล่กาลนิรันดร์' }),
      valuesByRank: Object.freeze([
        { defPercent: 10, blockRate: 6 },
        { defPercent: 12, blockRate: 7 },
        { defPercent: 14, blockRate: 8 },
        { defPercent: 16, blockRate: 9 },
        { defPercent: 18, blockRate: 10 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    signatureBonus: Object.freeze({
      effectId: 'kings_decree',
      localizedName: Object.freeze({ en: "King's Decree", th: 'ราชโองการแห่งกาล' }),
      valuesByRank: Object.freeze([
        { hpPercent: 8, effectResistance: 4 },
        { hpPercent: 10, effectResistance: 5 },
        { hpPercent: 12, effectResistance: 6 },
        { hpPercent: 14, effectResistance: 7 },
        { hpPercent: 16, effectResistance: 8 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    acquisitionSources: Object.freeze(['standard_card', 'featured_card_decade'] as const),
    available: true,
  }),
  Object.freeze({
    cardId: 'card_ur_kuuga_ancient_vow',
    cardKind: 'SIGNATURE',
    localizedName: Object.freeze({ en: 'Ancient Vow', th: 'คำสัตย์โบราณ' }),
    localizedSubtitle: Object.freeze({ en: 'UR Attacker Signature Card', th: 'การ์ดประจำตัวระดับ UR สายโจมตี' }),
    rarity: 'UR',
    requiredClass: 'DPS',
    signatureRiderId: 'heisei_01_kuuga',
    artwork: resolveCardArt('card_ur_kuuga_ancient_vow', {
      primaryColor: '#DC2626',
      secondaryColor: '#D4A43F',
      accentColor: '#FFF0B2',
      bgColor: '#160E0E',
      motif: 'ancient_seal',
    }),
    baseStats: Object.freeze({ hp: 460, attack: 112, defense: 56 }),
    levelGrowthPerLevel: Object.freeze({ hp: 18, attack: 5, defense: 2 }),
    abilityStatus: 'IMPLEMENTED',
    passiveEffect: Object.freeze({
      effectId: 'crimson_determination',
      localizedName: Object.freeze({ en: 'Crimson Determination', th: 'ปณิธานสีชาด' }),
      valuesByRank: Object.freeze([
        { atkPercent: 8, criticalRate: 4 },
        { atkPercent: 10, criticalRate: 5 },
        { atkPercent: 12, criticalRate: 6 },
        { atkPercent: 14, criticalRate: 7 },
        { atkPercent: 16, criticalRate: 8 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    signatureBonus: Object.freeze({
      effectId: 'mighty_seal',
      localizedName: Object.freeze({ en: 'Mighty Seal', th: 'ตราผนึกไมตี้' }),
      valuesByRank: Object.freeze([
        { criticalDamage: 10, lifesteal: 0.05 },
        { criticalDamage: 12, lifesteal: 0.06 },
        { criticalDamage: 14, lifesteal: 0.07 },
        { criticalDamage: 16, lifesteal: 0.08 },
        { criticalDamage: 18, lifesteal: 0.09 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    acquisitionSources: Object.freeze(['standard_card', 'featured_card_decade'] as const),
    available: true,
  }),
  Object.freeze({
    cardId: 'card_ssr_kabuto_swift_horizon',
    cardKind: 'SIGNATURE',
    localizedName: Object.freeze({ en: 'Swift Horizon', th: 'ขอบฟ้าความเร็วแสง' }),
    localizedSubtitle: Object.freeze({ en: 'SSR Attacker Card', th: 'การ์ดระดับ SSR สายโจมตี' }),
    rarity: 'SSR',
    requiredClass: 'DPS',
    signatureRiderId: 'heisei_07_kabuto',
    artwork: resolveCardArt('card_ssr_kabuto_swift_horizon', {
      primaryColor: '#EF4444',
      secondaryColor: '#38BDF8',
      accentColor: '#E2E8F0',
      bgColor: '#10141C',
      motif: 'swift_chevron',
    }),
    baseStats: Object.freeze({ hp: 330, attack: 96, defense: 38 }),
    levelGrowthPerLevel: Object.freeze({ hp: 13, attack: 4, defense: 2 }),
    abilityStatus: 'IMPLEMENTED',
    passiveEffect: Object.freeze({
      effectId: 'overclock_focus',
      localizedName: Object.freeze({ en: 'Overclock Focus', th: 'โฟกัสเร่งความเร็ว' }),
      valuesByRank: Object.freeze([
        { criticalRate: 6 },
        { criticalRate: 7.5 },
        { criticalRate: 9 },
        { criticalRate: 10.5 },
        { criticalRate: 12 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    signatureBonus: Object.freeze({
      effectId: 'heaven_stride',
      localizedName: Object.freeze({ en: 'Path of Heaven', th: 'วิถีแห่งสวรรค์' }),
      valuesByRank: Object.freeze([
        { atkPercent: 6 },
        { atkPercent: 7.5 },
        { atkPercent: 9 },
        { atkPercent: 10.5 },
        { atkPercent: 12 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    acquisitionSources: Object.freeze(['featured_card_decade', 'standard_card'] as const),
    available: true,
  }),
  Object.freeze({
    cardId: 'card_ssr_faiz_photon_pulse',
    cardKind: 'SIGNATURE',
    localizedName: Object.freeze({ en: 'Photon Pulse', th: 'คลื่นโฟตอน' }),
    localizedSubtitle: Object.freeze({ en: 'SSR Attacker Card', th: 'การ์ดระดับ SSR สายโจมตี' }),
    rarity: 'SSR',
    requiredClass: 'DPS',
    signatureRiderId: 'heisei_04_faiz',
    artwork: resolveCardArt('card_ssr_faiz_photon_pulse', {
      primaryColor: '#F43F5E',
      secondaryColor: '#94A3B8',
      accentColor: '#FFE4E6',
      bgColor: '#121216',
      motif: 'photon_ring',
    }),
    baseStats: Object.freeze({ hp: 340, attack: 94, defense: 40 }),
    levelGrowthPerLevel: Object.freeze({ hp: 13, attack: 4, defense: 2 }),
    abilityStatus: 'IMPLEMENTED',
    passiveEffect: Object.freeze({
      effectId: 'stream_pierce',
      localizedName: Object.freeze({ en: 'Stream Pierce', th: 'ทะลวงโฟตอน' }),
      valuesByRank: Object.freeze([
        { defIgnore: 0.05 },
        { defIgnore: 0.06 },
        { defIgnore: 0.075 },
        { defIgnore: 0.09 },
        { defIgnore: 0.1 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    signatureBonus: Object.freeze({
      effectId: 'crimson_smash_echo',
      localizedName: Object.freeze({ en: 'Photon Echo', th: 'ประกายโฟตอน' }),
      valuesByRank: Object.freeze([
        { criticalDamage: 10 },
        { criticalDamage: 12 },
        { criticalDamage: 14 },
        { criticalDamage: 16 },
        { criticalDamage: 18 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    acquisitionSources: Object.freeze(['featured_card_decade', 'standard_card'] as const),
    available: true,
  }),
  Object.freeze({
    cardId: 'card_ssr_agito_radiant_bastion',
    cardKind: 'SIGNATURE',
    localizedName: Object.freeze({ en: 'Radiant Bastion', th: 'ปราการแสงสุริยัน' }),
    localizedSubtitle: Object.freeze({ en: 'SSR Defender Card', th: 'การ์ดระดับ SSR สายป้องกัน' }),
    rarity: 'SSR',
    requiredClass: 'TANK',
    signatureRiderId: 'heisei_02_agito',
    artwork: resolveCardArt('card_ssr_agito_radiant_bastion', {
      primaryColor: '#EAB308',
      secondaryColor: '#F8FAFC',
      accentColor: '#92400E',
      bgColor: '#171410',
      motif: 'radiant_shield',
    }),
    baseStats: Object.freeze({ hp: 470, attack: 58, defense: 78 }),
    levelGrowthPerLevel: Object.freeze({ hp: 18, attack: 2, defense: 3 }),
    abilityStatus: 'IMPLEMENTED',
    passiveEffect: Object.freeze({
      effectId: 'golden_fortitude',
      localizedName: Object.freeze({ en: 'Golden Fortitude', th: 'ความทรหดสีทอง' }),
      valuesByRank: Object.freeze([
        { hpPercent: 8 },
        { hpPercent: 9.5 },
        { hpPercent: 11 },
        { hpPercent: 12.5 },
        { hpPercent: 14 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    signatureBonus: Object.freeze({
      effectId: 'evolving_guard',
      localizedName: Object.freeze({ en: 'Evolving Guard', th: 'เกราะวิวัฒน์' }),
      valuesByRank: Object.freeze([
        { defPercent: 6 },
        { defPercent: 7.5 },
        { defPercent: 9 },
        { defPercent: 10.5 },
        { defPercent: 12 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    acquisitionSources: Object.freeze(['featured_card_decade', 'standard_card'] as const),
    available: true,
  }),
  Object.freeze({
    cardId: 'card_ssr_build_formula_shell',
    cardKind: 'SIGNATURE',
    localizedName: Object.freeze({ en: 'Formula Shell', th: 'เกราะสมการ' }),
    localizedSubtitle: Object.freeze({ en: 'SSR Defender Signature Card', th: 'การ์ดประจำตัวระดับ SSR สายป้องกัน' }),
    rarity: 'SSR',
    requiredClass: 'TANK',
    signatureRiderId: 'heisei_19_build',
    artwork: resolveCardArt('card_ssr_build_formula_shell', {
      primaryColor: '#3B82F6',
      secondaryColor: '#EF4444',
      accentColor: '#E2E8F0',
      bgColor: '#10141C',
      motif: 'formula_prism',
    }),
    baseStats: Object.freeze({ hp: 460, attack: 60, defense: 76 }),
    levelGrowthPerLevel: Object.freeze({ hp: 17, attack: 2, defense: 3 }),
    abilityStatus: 'IMPLEMENTED',
    passiveEffect: Object.freeze({
      effectId: 'calculated_parry',
      localizedName: Object.freeze({ en: 'Calculated Parry', th: 'ปัดป้องคำนวณ' }),
      valuesByRank: Object.freeze([
        { blockRate: 6 },
        { blockRate: 7.5 },
        { blockRate: 9 },
        { blockRate: 10.5 },
        { blockRate: 12 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    signatureBonus: Object.freeze({
      effectId: 'best_match_frame',
      localizedName: Object.freeze({ en: 'Best Match Frame', th: 'โครงสร้างเบสต์แมตช์' }),
      valuesByRank: Object.freeze([
        { effectResistance: 8 },
        { effectResistance: 9.5 },
        { effectResistance: 11 },
        { effectResistance: 12.5 },
        { effectResistance: 14 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    acquisitionSources: Object.freeze(['featured_card_decade', 'standard_card'] as const),
    available: true,
  }),
  Object.freeze({
    cardId: 'card_ssr_w_twin_archive',
    cardKind: 'SIGNATURE',
    localizedName: Object.freeze({ en: 'Twin Archive', th: 'หอสมุดทวินเมมโมรี' }),
    localizedSubtitle: Object.freeze({ en: 'SSR Supporter Signature Card', th: 'การ์ดประจำตัวระดับ SSR สายสนับสนุน' }),
    rarity: 'SSR',
    requiredClass: 'SUPPORT',
    signatureRiderId: 'heisei_11_w',
    artwork: resolveCardArt('card_ssr_w_twin_archive', {
      primaryColor: '#22C55E',
      secondaryColor: '#A855F7',
      accentColor: '#F3E6C9',
      bgColor: '#101614',
      motif: 'twin_archive',
    }),
    baseStats: Object.freeze({ hp: 410, attack: 72, defense: 58 }),
    levelGrowthPerLevel: Object.freeze({ hp: 16, attack: 3, defense: 2 }),
    abilityStatus: 'IMPLEMENTED',
    passiveEffect: Object.freeze({
      effectId: 'memory_mend',
      localizedName: Object.freeze({ en: 'Memory Mend', th: 'ฟื้นฟูความทรงจำ' }),
      valuesByRank: Object.freeze([
        { healingBonus: 8 },
        { healingBonus: 10 },
        { healingBonus: 12 },
        { healingBonus: 14 },
        { healingBonus: 16 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    signatureBonus: Object.freeze({
      effectId: 'two_in_one_vitality',
      localizedName: Object.freeze({ en: 'Two-in-One Resolve', th: 'พลังรวมหนึ่ง' }),
      valuesByRank: Object.freeze([
        { hpPercent: 6 },
        { hpPercent: 7.5 },
        { hpPercent: 9 },
        { hpPercent: 10.5 },
        { hpPercent: 12 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    acquisitionSources: Object.freeze(['featured_card_decade', 'standard_card'] as const),
    available: true,
  }),
  Object.freeze({
    cardId: 'card_ssr_wizard_hope_prism',
    cardKind: 'SIGNATURE',
    localizedName: Object.freeze({ en: 'Prism of Hope', th: 'ปริซึมแห่งความหวัง' }),
    localizedSubtitle: Object.freeze({ en: 'SSR Supporter Card', th: 'การ์ดระดับ SSR สายสนับสนุน' }),
    rarity: 'SSR',
    requiredClass: 'SUPPORT',
    signatureRiderId: 'heisei_14_wizard',
    artwork: resolveCardArt('card_ssr_wizard_hope_prism', {
      primaryColor: '#F97316',
      secondaryColor: '#FDE047',
      accentColor: '#F8FAFC',
      bgColor: '#181010',
      motif: 'hope_diamond',
    }),
    baseStats: Object.freeze({ hp: 400, attack: 74, defense: 56 }),
    levelGrowthPerLevel: Object.freeze({ hp: 15, attack: 3, defense: 2 }),
    abilityStatus: 'IMPLEMENTED',
    passiveEffect: Object.freeze({
      effectId: 'ward_ring',
      localizedName: Object.freeze({ en: 'Ward Ring', th: 'วงแหวนคุ้มกัน' }),
      valuesByRank: Object.freeze([
        { effectResistance: 8 },
        { effectResistance: 9.5 },
        { effectResistance: 11 },
        { effectResistance: 12.5 },
        { effectResistance: 14 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    signatureBonus: Object.freeze({
      effectId: 'last_hope_blessing',
      localizedName: Object.freeze({ en: 'Last Hope Blessing', th: 'พรแห่งความหวังสุดท้าย' }),
      valuesByRank: Object.freeze([
        { healingBonus: 8 },
        { healingBonus: 10 },
        { healingBonus: 12 },
        { healingBonus: 14 },
        { healingBonus: 16 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    acquisitionSources: Object.freeze(['featured_card_decade', 'standard_card'] as const),
    available: true,
  }),
  // Newly wired with supplied artwork (Batch 04-R2)
  Object.freeze({
    cardId: 'card_ssr_den_o_climax_ticket',
    cardKind: 'SIGNATURE',
    localizedName: Object.freeze({ en: 'Climax Break', th: 'พักเบรกไคลแมกซ์' }),
    localizedSubtitle: Object.freeze({ en: 'SSR Supporter Signature Card', th: 'การ์ดประจำตัวระดับ SSR สายสนับสนุน' }),
    rarity: 'SSR',
    requiredClass: 'SUPPORT',
    signatureRiderId: 'heisei_08_den_o',
    artwork: resolveCardArt('card_ssr_den_o_climax_ticket', {
      primaryColor: '#DC2626',
      secondaryColor: '#FBBF24',
      accentColor: '#F8FAFC',
      bgColor: '#181010',
      motif: 'climax_ticket',
    }),
    baseStats: Object.freeze({ hp: 410, attack: 70, defense: 58 }),
    levelGrowthPerLevel: Object.freeze({ hp: 16, attack: 3, defense: 2 }),
    abilityStatus: 'IMPLEMENTED',
    passiveEffect: Object.freeze({
      effectId: 'liner_tempo',
      localizedName: Object.freeze({ en: 'Liner Tempo', th: 'จังหวะเดนไลเนอร์' }),
      valuesByRank: Object.freeze([
        { spdPercent: 4, healingBonus: 6 },
        { spdPercent: 5, healingBonus: 7.5 },
        { spdPercent: 6, healingBonus: 9 },
        { spdPercent: 7, healingBonus: 10.5 },
        { spdPercent: 8, healingBonus: 12 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    signatureBonus: Object.freeze({
      effectId: 'ore_sanjou_spirit',
      localizedName: Object.freeze({ en: 'Climax Momentum', th: 'แรงส่งไคลแมกซ์' }),
      valuesByRank: Object.freeze([
        { atkPercent: 6, effectResistance: 6 },
        { atkPercent: 7.5, effectResistance: 7.5 },
        { atkPercent: 9, effectResistance: 9 },
        { atkPercent: 10.5, effectResistance: 10.5 },
        { atkPercent: 12, effectResistance: 12 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    acquisitionSources: Object.freeze(['featured_card_decade', 'standard_card'] as const),
    available: true,
  }),
  Object.freeze({
    cardId: 'card_ssr_ooo_ride_vendor_rush',
    cardKind: 'SIGNATURE',
    localizedName: Object.freeze({ en: 'Ride Vendor Rush', th: 'ซิ่งไรด์เวนเดอร์' }),
    localizedSubtitle: Object.freeze({ en: 'SSR Attacker Signature Card', th: 'การ์ดประจำตัวระดับ SSR สายโจมตี' }),
    rarity: 'SSR',
    requiredClass: 'DPS',
    signatureRiderId: 'heisei_12_ooo',
    artwork: resolveCardArt('card_ssr_ooo_ride_vendor_rush', {
      primaryColor: '#EF4444',
      secondaryColor: '#22C55E',
      accentColor: '#FACC15',
      bgColor: '#121412',
      motif: 'medal_triad',
    }),
    baseStats: Object.freeze({ hp: 345, attack: 95, defense: 40 }),
    levelGrowthPerLevel: Object.freeze({ hp: 13, attack: 4, defense: 2 }),
    abilityStatus: 'IMPLEMENTED',
    passiveEffect: Object.freeze({
      effectId: 'combo_momentum',
      localizedName: Object.freeze({ en: 'Combo Momentum', th: 'แรงส่งคอมโบ' }),
      valuesByRank: Object.freeze([
        { atkPercent: 6, spdPercent: 3 },
        { atkPercent: 7.5, spdPercent: 4 },
        { atkPercent: 9, spdPercent: 5 },
        { atkPercent: 10.5, spdPercent: 6 },
        { atkPercent: 12, spdPercent: 7 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    signatureBonus: Object.freeze({
      effectId: 'medal_surge',
      localizedName: Object.freeze({ en: 'Triad Medal Surge', th: 'พลังคอร์เมดัล' }),
      valuesByRank: Object.freeze([
        { criticalRate: 5, criticalDamage: 8 },
        { criticalRate: 6, criticalDamage: 10 },
        { criticalRate: 7, criticalDamage: 12 },
        { criticalRate: 8, criticalDamage: 14 },
        { criticalRate: 9, criticalDamage: 16 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    acquisitionSources: Object.freeze(['featured_card_decade', 'standard_card'] as const),
    available: true,
  }),
  // 6 Existing SR Signature Cards
  Object.freeze({
    cardId: 'card_sr_ryuki_mirror_fang',
    cardKind: 'SIGNATURE',
    localizedName: Object.freeze({ en: 'Mirror Fang', th: 'เขี้ยวกระจก' }),
    localizedSubtitle: Object.freeze({ en: 'SR Attacker Card', th: 'การ์ดระดับ SR สายโจมตี' }),
    rarity: 'SR',
    requiredClass: 'DPS',
    signatureRiderId: 'heisei_03_ryuki',
    artwork: resolveCardArt('card_sr_ryuki_mirror_fang', {
      primaryColor: '#B91C1C',
      secondaryColor: '#94A3B8',
      accentColor: '#FDE68A',
      bgColor: '#161018',
      motif: 'mirror_fang',
    }),
    baseStats: Object.freeze({ hp: 250, attack: 72, defense: 28 }),
    levelGrowthPerLevel: Object.freeze({ hp: 10, attack: 3, defense: 1 }),
    abilityStatus: 'IMPLEMENTED',
    passiveEffect: Object.freeze({
      effectId: 'mirror_strike',
      localizedName: Object.freeze({ en: 'Mirror Strike', th: 'คมกระจกสะท้อน' }),
      valuesByRank: Object.freeze([
        { atkPercent: 5 },
        { atkPercent: 6.2 },
        { atkPercent: 7.5 },
        { atkPercent: 8.8 },
        { atkPercent: 10 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    signatureBonus: Object.freeze({
      effectId: 'dragon_focus',
      localizedName: Object.freeze({ en: 'Dragon Focus', th: 'สมาธิมังกรเพลิง' }),
      valuesByRank: Object.freeze([
        { criticalRate: 4 },
        { criticalRate: 5 },
        { criticalRate: 6 },
        { criticalRate: 7 },
        { criticalRate: 8 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    acquisitionSources: Object.freeze(['featured_card_decade', 'standard_card'] as const),
    available: true,
  }),
  Object.freeze({
    cardId: 'card_sr_blade_royal_edge',
    cardKind: 'SIGNATURE',
    localizedName: Object.freeze({ en: 'Royal Spade Edge', th: 'คมดาบโพดำหลวง' }),
    localizedSubtitle: Object.freeze({ en: 'SR Attacker Card', th: 'การ์ดระดับ SR สายโจมตี' }),
    rarity: 'SR',
    requiredClass: 'DPS',
    signatureRiderId: 'heisei_05_blade',
    artwork: resolveCardArt('card_sr_blade_royal_edge', {
      primaryColor: '#6366F1',
      secondaryColor: '#D4A43F',
      accentColor: '#E0E7FF',
      bgColor: '#10121E',
      motif: 'royal_blade',
    }),
    baseStats: Object.freeze({ hp: 255, attack: 70, defense: 30 }),
    levelGrowthPerLevel: Object.freeze({ hp: 10, attack: 3, defense: 1 }),
    abilityStatus: 'IMPLEMENTED',
    passiveEffect: Object.freeze({
      effectId: 'suit_precision',
      localizedName: Object.freeze({ en: 'Suit Precision', th: 'คมแม่นยำโพดำ' }),
      valuesByRank: Object.freeze([
        { criticalDamage: 8 },
        { criticalDamage: 10 },
        { criticalDamage: 12 },
        { criticalDamage: 14 },
        { criticalDamage: 16 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    signatureBonus: Object.freeze({
      effectId: 'spade_break',
      localizedName: Object.freeze({ en: 'Spade Break', th: 'ทะลวงโพดำ' }),
      valuesByRank: Object.freeze([
        { defIgnore: 0.04 },
        { defIgnore: 0.05 },
        { defIgnore: 0.06 },
        { defIgnore: 0.07 },
        { defIgnore: 0.08 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    acquisitionSources: Object.freeze(['featured_card_decade', 'standard_card'] as const),
    available: true,
  }),
  Object.freeze({
    cardId: 'card_sr_kiva_nocturne_guard',
    cardKind: 'SIGNATURE',
    localizedName: Object.freeze({ en: 'Nocturne Crest', th: 'ตรารัตติกาล' }),
    localizedSubtitle: Object.freeze({ en: 'SR Attacker Card', th: 'การ์ดระดับ SR สายโจมตี' }),
    rarity: 'SR',
    requiredClass: 'DPS',
    signatureRiderId: 'heisei_09_kiva',
    artwork: resolveCardArt('card_sr_kiva_nocturne_guard', {
      primaryColor: '#A855F7',
      secondaryColor: '#DC2626',
      accentColor: '#FDE047',
      bgColor: '#140E1A',
      motif: 'nocturne_crescent',
    }),
    baseStats: Object.freeze({ hp: 265, attack: 68, defense: 30 }),
    levelGrowthPerLevel: Object.freeze({ hp: 10, attack: 3, defense: 1 }),
    abilityStatus: 'IMPLEMENTED',
    passiveEffect: Object.freeze({
      effectId: 'crimson_siphon',
      localizedName: Object.freeze({ en: 'Crimson Siphon', th: 'ดูดซับโลหิตจันทรา' }),
      valuesByRank: Object.freeze([
        { lifesteal: 0.03 },
        { lifesteal: 0.04 },
        { lifesteal: 0.05 },
        { lifesteal: 0.06 },
        { lifesteal: 0.07 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    signatureBonus: Object.freeze({
      effectId: 'moonlight_surge',
      localizedName: Object.freeze({ en: 'Moonlight Surge', th: 'คลื่นจันทร์สีชาด' }),
      valuesByRank: Object.freeze([
        { atkPercent: 5 },
        { atkPercent: 6.2 },
        { atkPercent: 7.5 },
        { atkPercent: 8.8 },
        { atkPercent: 10 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    acquisitionSources: Object.freeze(['featured_card_decade', 'standard_card'] as const),
    available: true,
  }),
  Object.freeze({
    cardId: 'card_sr_fourze_orbital_plate',
    cardKind: 'SIGNATURE',
    localizedName: Object.freeze({ en: 'Orbital Plate', th: 'เกราะวงโคจร' }),
    localizedSubtitle: Object.freeze({ en: 'SR Defender Card', th: 'การ์ดระดับ SR สายป้องกัน' }),
    rarity: 'SR',
    requiredClass: 'TANK',
    signatureRiderId: 'heisei_13_fourze',
    artwork: resolveCardArt('card_sr_fourze_orbital_plate', {
      primaryColor: '#E2E8F0',
      secondaryColor: '#F97316',
      accentColor: '#38BDF8',
      bgColor: '#121620',
      motif: 'orbital_plate',
    }),
    baseStats: Object.freeze({ hp: 360, attack: 44, defense: 58 }),
    levelGrowthPerLevel: Object.freeze({ hp: 14, attack: 2, defense: 2 }),
    abilityStatus: 'IMPLEMENTED',
    passiveEffect: Object.freeze({
      effectId: 'hull_reinforce',
      localizedName: Object.freeze({ en: 'Hull Reinforce', th: 'เสริมโครงสร้างยาน' }),
      valuesByRank: Object.freeze([
        { hpPercent: 6 },
        { hpPercent: 7.5 },
        { hpPercent: 9 },
        { hpPercent: 10.5 },
        { hpPercent: 12 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    signatureBonus: Object.freeze({
      effectId: 'shield_module_sync',
      localizedName: Object.freeze({ en: 'Module Sync', th: 'ประสานโมดูลโล่' }),
      valuesByRank: Object.freeze([
        { blockRate: 4 },
        { blockRate: 5 },
        { blockRate: 6 },
        { blockRate: 7 },
        { blockRate: 8 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    acquisitionSources: Object.freeze(['featured_card_decade', 'standard_card'] as const),
    available: true,
  }),
  Object.freeze({
    cardId: 'card_sr_hibiki_resonant_beat',
    cardKind: 'SIGNATURE',
    localizedName: Object.freeze({ en: 'Resonant Beat', th: 'จังหวะกังวาน' }),
    localizedSubtitle: Object.freeze({ en: 'SR Supporter Card', th: 'การ์ดระดับ SR สายสนับสนุน' }),
    rarity: 'SR',
    requiredClass: 'SUPPORT',
    signatureRiderId: 'heisei_06_hibiki',
    artwork: resolveCardArt('card_sr_hibiki_resonant_beat', {
      primaryColor: '#8B5CF6',
      secondaryColor: '#F59E0B',
      accentColor: '#DDD6FE',
      bgColor: '#14101C',
      motif: 'resonant_drum',
    }),
    baseStats: Object.freeze({ hp: 310, attack: 54, defense: 42 }),
    levelGrowthPerLevel: Object.freeze({ hp: 12, attack: 2, defense: 2 }),
    abilityStatus: 'IMPLEMENTED',
    passiveEffect: Object.freeze({
      effectId: 'purifying_cadence',
      localizedName: Object.freeze({ en: 'Purifying Cadence', th: 'ทำนองชำระล้าง' }),
      valuesByRank: Object.freeze([
        { healingBonus: 6 },
        { healingBonus: 7.5 },
        { healingBonus: 9 },
        { healingBonus: 10.5 },
        { healingBonus: 12 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    signatureBonus: Object.freeze({
      effectId: 'tempo_rise',
      localizedName: Object.freeze({ en: 'Tempo Rise', th: 'จังหวะเร่งความเร็ว' }),
      valuesByRank: Object.freeze([
        { speedFlat: 4 },
        { speedFlat: 5 },
        { speedFlat: 6 },
        { speedFlat: 7 },
        { speedFlat: 8 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    acquisitionSources: Object.freeze(['featured_card_decade', 'standard_card'] as const),
    available: true,
  }),
  Object.freeze({
    cardId: 'card_sr_ghost_ethereal_lantern',
    cardKind: 'SIGNATURE',
    localizedName: Object.freeze({ en: 'Ethereal Lantern', th: 'โคมวิญญาณ' }),
    localizedSubtitle: Object.freeze({ en: 'SR Supporter Card', th: 'การ์ดระดับ SR สายสนับสนุน' }),
    rarity: 'SR',
    requiredClass: 'SUPPORT',
    signatureRiderId: 'heisei_17_ghost',
    artwork: resolveCardArt('card_sr_ghost_ethereal_lantern', {
      primaryColor: '#F97316',
      secondaryColor: '#38BDF8',
      accentColor: '#FEF3C7',
      bgColor: '#121218',
      motif: 'ethereal_lantern',
    }),
    baseStats: Object.freeze({ hp: 300, attack: 56, defense: 40 }),
    levelGrowthPerLevel: Object.freeze({ hp: 11, attack: 2, defense: 2 }),
    abilityStatus: 'IMPLEMENTED',
    passiveEffect: Object.freeze({
      effectId: 'spirit_channel',
      localizedName: Object.freeze({ en: 'Spirit Channel', th: 'สื่อจิตวิญญาณ' }),
      valuesByRank: Object.freeze([
        { effectHitRate: 6 },
        { effectHitRate: 7.5 },
        { effectHitRate: 9 },
        { effectHitRate: 10.5 },
        { effectHitRate: 12 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    signatureBonus: Object.freeze({
      effectId: 'undying_light',
      localizedName: Object.freeze({ en: 'Undying Light', th: 'แสงนิรันดร์' }),
      valuesByRank: Object.freeze([
        { healingBonus: 6 },
        { healingBonus: 7.5 },
        { healingBonus: 9 },
        { healingBonus: 10.5 },
        { healingBonus: 12 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    acquisitionSources: Object.freeze(['featured_card_decade', 'standard_card'] as const),
    available: true,
  }),
  // 3 Integration-Ready Signature Card Definitions (Pending Artwork & Approved Spec — NOT in gacha pools)
  Object.freeze({
    cardId: 'card_ssr_gaim_golden_fruit_ward',
    cardKind: 'SIGNATURE',
    localizedName: Object.freeze({ en: 'Sovereign Orchard', th: 'สวนผลไม้ทองคำ' }),
    localizedSubtitle: Object.freeze({ en: 'SSR Defender Signature (Pending Art/Spec)', th: 'การ์ดประจำตัว SSR สายป้องกัน (รอภาพและสกิล)' }),
    rarity: 'SSR',
    requiredClass: 'TANK',
    signatureRiderId: 'heisei_15_gaim',
    artwork: resolveCardArt(
      'card_ssr_gaim_golden_fruit_ward',
      {
        primaryColor: '#F97316',
        secondaryColor: '#D4A43F',
        accentColor: '#38BDF8',
        bgColor: '#141210',
        motif: 'golden_fruit',
      },
      'MISSING'
    ),
    baseStats: Object.freeze({ hp: 0, attack: 0, defense: 0 }),
    levelGrowthPerLevel: Object.freeze({ hp: 0, attack: 0, defense: 0 }),
    abilityStatus: 'PENDING_SPEC',
    passiveEffect: Object.freeze({
      effectId: 'gaim_pending_passive',
      localizedName: Object.freeze({ en: 'Pending Specification', th: 'รอการกำหนดความสามารถ' }),
      valuesByRank: ZERO_RANK_VALUES,
    }),
    signatureBonus: null,
    acquisitionSources: Object.freeze([] as const),
    available: false,
  }),
  Object.freeze({
    cardId: 'card_ssr_drive_shift_velocity',
    cardKind: 'SIGNATURE',
    localizedName: Object.freeze({ en: 'Shift Velocity', th: 'เกียร์ความเร็ว' }),
    localizedSubtitle: Object.freeze({ en: 'SSR Attacker Signature (Pending Art/Spec)', th: 'การ์ดประจำตัว SSR สายโจมตี (รอภาพและสกิล)' }),
    rarity: 'SSR',
    requiredClass: 'DPS',
    signatureRiderId: 'heisei_16_drive',
    artwork: resolveCardArt(
      'card_ssr_drive_shift_velocity',
      {
        primaryColor: '#DC2626',
        secondaryColor: '#94A3B8',
        accentColor: '#E2E8F0',
        bgColor: '#141014',
        motif: 'shift_wheel',
      },
      'MISSING'
    ),
    baseStats: Object.freeze({ hp: 0, attack: 0, defense: 0 }),
    levelGrowthPerLevel: Object.freeze({ hp: 0, attack: 0, defense: 0 }),
    abilityStatus: 'PENDING_SPEC',
    passiveEffect: Object.freeze({
      effectId: 'drive_pending_passive',
      localizedName: Object.freeze({ en: 'Pending Specification', th: 'รอการกำหนดความสามารถ' }),
      valuesByRank: ZERO_RANK_VALUES,
    }),
    signatureBonus: null,
    acquisitionSources: Object.freeze([] as const),
    available: false,
  }),
  Object.freeze({
    cardId: 'card_ssr_ex_aid_mighty_continue',
    cardKind: 'SIGNATURE',
    localizedName: Object.freeze({ en: 'Mighty Continue', th: 'คอนทินิวไร้พ่าย' }),
    localizedSubtitle: Object.freeze({ en: 'SSR Supporter Signature (Pending Art/Spec)', th: 'การ์ดประจำตัว SSR สายสนับสนุน (รอภาพและสกิล)' }),
    rarity: 'SSR',
    requiredClass: 'SUPPORT',
    signatureRiderId: 'heisei_18_ex_aid',
    artwork: resolveCardArt(
      'card_ssr_ex_aid_mighty_continue',
      {
        primaryColor: '#EC4899',
        secondaryColor: '#22C55E',
        accentColor: '#FDE047',
        bgColor: '#14101A',
        motif: 'pixel_heart',
      },
      'MISSING'
    ),
    baseStats: Object.freeze({ hp: 0, attack: 0, defense: 0 }),
    levelGrowthPerLevel: Object.freeze({ hp: 0, attack: 0, defense: 0 }),
    abilityStatus: 'PENDING_SPEC',
    passiveEffect: Object.freeze({
      effectId: 'ex_aid_pending_passive',
      localizedName: Object.freeze({ en: 'Pending Specification', th: 'รอการกำหนดความสามารถ' }),
      valuesByRank: ZERO_RANK_VALUES,
    }),
    signatureBonus: null,
    acquisitionSources: Object.freeze([] as const),
    available: false,
  }),

  // ===========================================================================
  // II. GENERAL R CARDS (6 — Approved Batch 04-R2 Initial Ability Definitions)
  //     NO exclusive Rider Signature Bonuses. Available in Card gacha pools.
  // ===========================================================================
  Object.freeze({
    cardId: 'card_r_atk_001',
    referenceCode: 'R-ATK-001',
    cardKind: 'GENERAL',
    localizedName: Object.freeze({ en: 'Fighting Spirit', th: 'จิตวิญญาณนักสู้' }),
    localizedSubtitle: Object.freeze({ en: 'R General Attacker Card', th: 'การ์ดทั่วไประดับ R สายโจมตี' }),
    rarity: 'R',
    requiredClass: 'DPS',
    signatureRiderId: null,
    artwork: resolveCardArt('card_r_atk_001', {
      primaryColor: '#6088AD',
      secondaryColor: '#CBD5E1',
      accentColor: '#F87171',
      bgColor: '#101620',
      motif: 'spirit_fist',
    }),
    baseStats: Object.freeze({ hp: 160, attack: 48, defense: 20 }),
    levelGrowthPerLevel: Object.freeze({ hp: 6, attack: 2, defense: 1 }),
    abilityStatus: 'IMPLEMENTED',
    passiveEffect: Object.freeze({
      effectId: 'r_fighting_spirit',
      localizedName: Object.freeze({ en: 'Fighting Spirit', th: 'จิตวิญญาณนักสู้' }),
      localizedDescription: Object.freeze({
        en: 'Increase the wearer’s ATK by 5%.',
        th: 'เพิ่มพลังโจมตี 5%',
      }),
      valuesByRank: Object.freeze([
        { atkPercent: 5 },
        { atkPercent: 6 },
        { atkPercent: 7 },
        { atkPercent: 8 },
        { atkPercent: 9 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    signatureBonus: null,
    acquisitionSources: Object.freeze(['featured_card_decade', 'standard_card'] as const),
    available: true,
  }),
  Object.freeze({
    cardId: 'card_r_atk_002',
    referenceCode: 'R-ATK-002',
    cardKind: 'GENERAL',
    localizedName: Object.freeze({ en: 'Power Strike', th: 'โจมตีทรงพลัง' }),
    localizedSubtitle: Object.freeze({ en: 'R General Attacker Card', th: 'การ์ดทั่วไประดับ R สายโจมตี' }),
    rarity: 'R',
    requiredClass: 'DPS',
    signatureRiderId: null,
    artwork: resolveCardArt('card_r_atk_002', {
      primaryColor: '#6088AD',
      secondaryColor: '#E2E8F0',
      accentColor: '#F59E0B',
      bgColor: '#101620',
      motif: 'power_strike',
    }),
    baseStats: Object.freeze({ hp: 155, attack: 50, defense: 18 }),
    levelGrowthPerLevel: Object.freeze({ hp: 6, attack: 2, defense: 1 }),
    abilityStatus: 'IMPLEMENTED',
    passiveEffect: Object.freeze({
      effectId: 'r_power_strike',
      localizedName: Object.freeze({ en: 'Power Strike', th: 'โจมตีทรงพลัง' }),
      localizedDescription: Object.freeze({
        en: 'Increase Basic Attack damage by 8%.',
        th: 'เพิ่มความเสียหายจากการโจมตีปกติ 8%',
      }),
      valuesByRank: Object.freeze([
        { basicAttackDmgPercent: 8 },
        { basicAttackDmgPercent: 10 },
        { basicAttackDmgPercent: 12 },
        { basicAttackDmgPercent: 14 },
        { basicAttackDmgPercent: 16 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    signatureBonus: null,
    acquisitionSources: Object.freeze(['featured_card_decade', 'standard_card'] as const),
    available: true,
  }),
  Object.freeze({
    cardId: 'card_r_def_001',
    referenceCode: 'R-DEF-001',
    cardKind: 'GENERAL',
    localizedName: Object.freeze({ en: 'Iron Guard', th: 'การ์ดเหล็กกล้า' }),
    localizedSubtitle: Object.freeze({ en: 'R General Defender Card', th: 'การ์ดทั่วไประดับ R สายป้องกัน' }),
    rarity: 'R',
    requiredClass: 'TANK',
    signatureRiderId: null,
    artwork: resolveCardArt('card_r_def_001', {
      primaryColor: '#6088AD',
      secondaryColor: '#94A3B8',
      accentColor: '#E2E8F0',
      bgColor: '#0F151E',
      motif: 'iron_guard',
    }),
    baseStats: Object.freeze({ hp: 230, attack: 30, defense: 42 }),
    levelGrowthPerLevel: Object.freeze({ hp: 9, attack: 1, defense: 2 }),
    abilityStatus: 'IMPLEMENTED',
    passiveEffect: Object.freeze({
      effectId: 'r_iron_guard',
      localizedName: Object.freeze({ en: 'Iron Guard', th: 'การ์ดเหล็กกล้า' }),
      localizedDescription: Object.freeze({
        en: 'Increase the wearer’s DEF by 5%.',
        th: 'เพิ่มพลังป้องกัน 5%',
      }),
      valuesByRank: Object.freeze([
        { defPercent: 5 },
        { defPercent: 6 },
        { defPercent: 7 },
        { defPercent: 8 },
        { defPercent: 9 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    signatureBonus: null,
    acquisitionSources: Object.freeze(['featured_card_decade', 'standard_card'] as const),
    available: true,
  }),
  Object.freeze({
    cardId: 'card_r_def_002',
    referenceCode: 'R-DEF-002',
    cardKind: 'GENERAL',
    localizedName: Object.freeze({ en: 'Last Stand', th: 'ปราการสุดท้าย' }),
    localizedSubtitle: Object.freeze({ en: 'R General Defender Card', th: 'การ์ดทั่วไประดับ R สายป้องกัน' }),
    rarity: 'R',
    requiredClass: 'TANK',
    signatureRiderId: null,
    artwork: resolveCardArt('card_r_def_002', {
      primaryColor: '#6088AD',
      secondaryColor: '#CBD5E1',
      accentColor: '#38BDF8',
      bgColor: '#0F151E',
      motif: 'last_stand',
    }),
    baseStats: Object.freeze({ hp: 240, attack: 28, defense: 40 }),
    levelGrowthPerLevel: Object.freeze({ hp: 10, attack: 1, defense: 2 }),
    abilityStatus: 'IMPLEMENTED',
    passiveEffect: Object.freeze({
      effectId: 'r_last_stand',
      localizedName: Object.freeze({ en: 'Last Stand', th: 'ปราการสุดท้าย' }),
      localizedDescription: Object.freeze({
        en: 'Reduce incoming damage by 6% while current HP is below 50% of maximum HP.',
        th: 'ลดความเสียหายที่ได้รับ 6% เมื่อ HP ของผู้สวมใส่ต่ำกว่า 50%',
      }),
      valuesByRank: Object.freeze([
        { lowHpDmgReductionPercent: 6 },
        { lowHpDmgReductionPercent: 7.5 },
        { lowHpDmgReductionPercent: 9 },
        { lowHpDmgReductionPercent: 10.5 },
        { lowHpDmgReductionPercent: 12 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    signatureBonus: null,
    acquisitionSources: Object.freeze(['featured_card_decade', 'standard_card'] as const),
    available: true,
  }),
  Object.freeze({
    cardId: 'card_r_sup_001',
    referenceCode: 'R-SUP-001',
    cardKind: 'GENERAL',
    localizedName: Object.freeze({ en: 'Healing Light', th: 'แสงแห่งการเยียวยา' }),
    localizedSubtitle: Object.freeze({ en: 'R General Supporter Card', th: 'การ์ดทั่วไประดับ R สายสนับสนุน' }),
    rarity: 'R',
    requiredClass: 'SUPPORT',
    signatureRiderId: null,
    artwork: resolveCardArt('card_r_sup_001', {
      primaryColor: '#6088AD',
      secondaryColor: '#86EFAC',
      accentColor: '#FEF3C7',
      bgColor: '#10181C',
      motif: 'healing_light',
    }),
    baseStats: Object.freeze({ hp: 205, attack: 36, defense: 30 }),
    levelGrowthPerLevel: Object.freeze({ hp: 8, attack: 1, defense: 1 }),
    abilityStatus: 'IMPLEMENTED',
    passiveEffect: Object.freeze({
      effectId: 'r_healing_light',
      localizedName: Object.freeze({ en: 'Healing Light', th: 'แสงแห่งการเยียวยา' }),
      localizedDescription: Object.freeze({
        en: 'Increase outgoing HP recovery effectiveness by 8%.',
        th: 'เพิ่มประสิทธิภาพการฟื้นฟู HP ที่มอบให้ 8%',
      }),
      valuesByRank: Object.freeze([
        { healingBonus: 8 },
        { healingBonus: 10 },
        { healingBonus: 12 },
        { healingBonus: 14 },
        { healingBonus: 16 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    signatureBonus: null,
    acquisitionSources: Object.freeze(['featured_card_decade', 'standard_card'] as const),
    available: true,
  }),
  Object.freeze({
    cardId: 'card_r_sup_002',
    referenceCode: 'R-SUP-002',
    cardKind: 'GENERAL',
    localizedName: Object.freeze({ en: 'Swift Aid', th: 'สนับสนุนฉับไว' }),
    localizedSubtitle: Object.freeze({ en: 'R General Supporter Card', th: 'การ์ดทั่วไประดับ R สายสนับสนุน' }),
    rarity: 'R',
    requiredClass: 'SUPPORT',
    signatureRiderId: null,
    artwork: resolveCardArt('card_r_sup_002', {
      primaryColor: '#6088AD',
      secondaryColor: '#7DD3FC',
      accentColor: '#E0F2FE',
      bgColor: '#10181C',
      motif: 'swift_aid',
    }),
    baseStats: Object.freeze({ hp: 200, attack: 38, defense: 28 }),
    levelGrowthPerLevel: Object.freeze({ hp: 8, attack: 1, defense: 1 }),
    abilityStatus: 'IMPLEMENTED',
    passiveEffect: Object.freeze({
      effectId: 'r_swift_aid',
      localizedName: Object.freeze({ en: 'Swift Aid', th: 'สนับสนุนฉับไว' }),
      localizedDescription: Object.freeze({
        en: 'Increase the wearer’s SPD by 3%.',
        th: 'เพิ่มความเร็ว 3%',
      }),
      valuesByRank: Object.freeze([
        { spdPercent: 3 },
        { spdPercent: 4 },
        { spdPercent: 5 },
        { spdPercent: 6 },
        { spdPercent: 7 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    signatureBonus: null,
    acquisitionSources: Object.freeze(['featured_card_decade', 'standard_card'] as const),
    available: true,
  }),

  // ===========================================================================
  // III. GENERAL SR CARDS (6 — Finalized Phase 04-R2-B Definitions & Art)
  //      NO exclusive Rider Signature Bonuses. Available in Card gacha pools.
  //      Rank 1 approved passive values are held flat across R1–R5 pending
  //      approved rank-scaling balance specification.
  // ===========================================================================
  Object.freeze({
    cardId: 'card_sr_gen_atk_001',
    referenceCode: 'SR-ATK-001',
    cardKind: 'GENERAL',
    localizedName: Object.freeze({ en: 'Opening Edge', th: 'คมดาบเปิดฉาก' }),
    localizedSubtitle: Object.freeze({ en: 'SR General Attacker Card', th: 'การ์ดทั่วไประดับ SR สายโจมตี' }),
    rarity: 'SR',
    requiredClass: 'DPS',
    signatureRiderId: null,
    artwork: resolveCardArt('card_sr_gen_atk_001', {
      primaryColor: '#9967D5',
      secondaryColor: '#3B82F6',
      accentColor: '#E4D4FF',
      bgColor: '#121024',
      motif: 'power_strike',
    }),
    baseStats: Object.freeze({ hp: 230, attack: 64, defense: 26 }),
    levelGrowthPerLevel: Object.freeze({ hp: 9, attack: 3, defense: 1 }),
    abilityStatus: 'IMPLEMENTED',
    passiveEffect: Object.freeze({
      effectId: 'sr_first_pressure',
      localizedName: Object.freeze({ en: 'First Pressure', th: 'แรงกดดันแรก' }),
      localizedDescription: Object.freeze({
        en: 'Increase outgoing attack damage by 12% against enemies whose current HP is at least 70% of max HP.',
        th: 'เพิ่มความเสียหาย 12% เมื่อโจมตีศัตรูที่มี HP ตั้งแต่ 70% ขึ้นไป',
      }),
      valuesByRank: Object.freeze([
        { highHpTargetDmgPercent: 12 },
        { highHpTargetDmgPercent: 12 },
        { highHpTargetDmgPercent: 12 },
        { highHpTargetDmgPercent: 12 },
        { highHpTargetDmgPercent: 12 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    signatureBonus: null,
    acquisitionSources: Object.freeze(['featured_card_decade', 'standard_card'] as const),
    available: true,
  }),
  Object.freeze({
    cardId: 'card_sr_gen_atk_002',
    referenceCode: 'SR-ATK-002',
    cardKind: 'GENERAL',
    localizedName: Object.freeze({ en: 'Crimson Momentum', th: 'โมเมนตัมสีชาด' }),
    localizedSubtitle: Object.freeze({ en: 'SR General Attacker Card', th: 'การ์ดทั่วไประดับ SR สายโจมตี' }),
    rarity: 'SR',
    requiredClass: 'DPS',
    signatureRiderId: null,
    artwork: resolveCardArt('card_sr_gen_atk_002', {
      primaryColor: '#9967D5',
      secondaryColor: '#E2E8F0',
      accentColor: '#EF4444',
      bgColor: '#12101A',
      motif: 'spirit_fist',
    }),
    baseStats: Object.freeze({ hp: 225, attack: 66, defense: 24 }),
    levelGrowthPerLevel: Object.freeze({ hp: 9, attack: 3, defense: 1 }),
    abilityStatus: 'IMPLEMENTED',
    passiveEffect: Object.freeze({
      effectId: 'sr_rising_force',
      localizedName: Object.freeze({ en: 'Rising Force', th: 'พลังทะยานขึ้น' }),
      localizedDescription: Object.freeze({
        en: 'After completing a Basic Attack, gain Rising Force: next Active Skill deals +15% damage (does not stack; expires at end of wearer’s next turn; excludes Ultimate).',
        th: 'หลังใช้การโจมตีปกติ เพิ่มความเสียหายของ Active Skill ครั้งถัดไป 15% โดยไม่สะสม และหมดอายุเมื่อจบเทิร์นถัดไปของผู้สวมใส่',
      }),
      valuesByRank: Object.freeze([
        { risingForceActiveDmgPercent: 15 },
        { risingForceActiveDmgPercent: 15 },
        { risingForceActiveDmgPercent: 15 },
        { risingForceActiveDmgPercent: 15 },
        { risingForceActiveDmgPercent: 15 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    signatureBonus: null,
    acquisitionSources: Object.freeze(['featured_card_decade', 'standard_card'] as const),
    available: true,
  }),
  Object.freeze({
    cardId: 'card_sr_gen_def_001',
    referenceCode: 'SR-DEF-001',
    cardKind: 'GENERAL',
    localizedName: Object.freeze({ en: 'Unbroken Fortress', th: 'ปราการไร้พ่าย' }),
    localizedSubtitle: Object.freeze({ en: 'SR General Defender Card', th: 'การ์ดทั่วไประดับ SR สายป้องกัน' }),
    rarity: 'SR',
    requiredClass: 'TANK',
    signatureRiderId: null,
    artwork: resolveCardArt('card_sr_gen_def_001', {
      primaryColor: '#9967D5',
      secondaryColor: '#EF4444',
      accentColor: '#E4D4FF',
      bgColor: '#12101C',
      motif: 'iron_guard',
    }),
    baseStats: Object.freeze({ hp: 330, attack: 40, defense: 54 }),
    levelGrowthPerLevel: Object.freeze({ hp: 13, attack: 2, defense: 2 }),
    abilityStatus: 'IMPLEMENTED',
    passiveEffect: Object.freeze({
      effectId: 'sr_fortress_guard',
      localizedName: Object.freeze({ en: 'Fortress Guard', th: 'การ์ดปราการ' }),
      localizedDescription: Object.freeze({
        en: 'Reduce incoming damage by 9% while the wearer’s current HP is at least 70% of max HP.',
        th: 'ลดความเสียหายที่ได้รับ 9% ขณะที่ HP ของผู้สวมใส่ตั้งแต่ 70% ขึ้นไป',
      }),
      valuesByRank: Object.freeze([
        { highHpDmgReductionPercent: 9 },
        { highHpDmgReductionPercent: 9 },
        { highHpDmgReductionPercent: 9 },
        { highHpDmgReductionPercent: 9 },
        { highHpDmgReductionPercent: 9 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    signatureBonus: null,
    acquisitionSources: Object.freeze(['featured_card_decade', 'standard_card'] as const),
    available: true,
  }),
  Object.freeze({
    cardId: 'card_sr_gen_def_002',
    referenceCode: 'SR-DEF-002',
    cardKind: 'GENERAL',
    localizedName: Object.freeze({ en: 'Guardian’s Resolve', th: 'ปณิธานผู้พิทักษ์' }),
    localizedSubtitle: Object.freeze({ en: 'SR General Defender Card', th: 'การ์ดทั่วไประดับ SR สายป้องกัน' }),
    rarity: 'SR',
    requiredClass: 'TANK',
    signatureRiderId: null,
    artwork: resolveCardArt('card_sr_gen_def_002', {
      primaryColor: '#9967D5',
      secondaryColor: '#60A5FA',
      accentColor: '#FDE047',
      bgColor: '#101424',
      motif: 'last_stand',
    }),
    baseStats: Object.freeze({ hp: 340, attack: 38, defense: 52 }),
    levelGrowthPerLevel: Object.freeze({ hp: 13, attack: 2, defense: 2 }),
    abilityStatus: 'IMPLEMENTED',
    passiveEffect: Object.freeze({
      effectId: 'sr_endurance',
      localizedName: Object.freeze({ en: 'Endurance', th: 'ความทรหด' }),
      localizedDescription: Object.freeze({
        en: 'After receiving actual damage while surviving, increase DEF by 10% until the end of the wearer’s next turn (refreshes without stacking).',
        th: 'เมื่อได้รับความเสียหาย เพิ่ม DEF 10% จนจบเทิร์นถัดไปของผู้สวมใส่ โดยโบนัสไม่สะสมซ้ำ',
      }),
      valuesByRank: Object.freeze([
        { onDamagedDefUpPercent: 10 },
        { onDamagedDefUpPercent: 10 },
        { onDamagedDefUpPercent: 10 },
        { onDamagedDefUpPercent: 10 },
        { onDamagedDefUpPercent: 10 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    signatureBonus: null,
    acquisitionSources: Object.freeze(['featured_card_decade', 'standard_card'] as const),
    available: true,
  }),
  Object.freeze({
    cardId: 'card_sr_gen_sup_001',
    referenceCode: 'SR-SUP-001',
    cardKind: 'GENERAL',
    localizedName: Object.freeze({ en: 'Merciful Light', th: 'แสงแห่งความเมตตา' }),
    localizedSubtitle: Object.freeze({ en: 'SR General Supporter Card', th: 'การ์ดทั่วไประดับ SR สายสนับสนุน' }),
    rarity: 'SR',
    requiredClass: 'SUPPORT',
    signatureRiderId: null,
    artwork: resolveCardArt('card_sr_gen_sup_001', {
      primaryColor: '#9967D5',
      secondaryColor: '#38BDF8',
      accentColor: '#E4D4FF',
      bgColor: '#0E1426',
      motif: 'healing_light',
    }),
    baseStats: Object.freeze({ hp: 285, attack: 50, defense: 38 }),
    levelGrowthPerLevel: Object.freeze({ hp: 11, attack: 2, defense: 2 }),
    abilityStatus: 'IMPLEMENTED',
    passiveEffect: Object.freeze({
      effectId: 'sr_emergency_recovery',
      localizedName: Object.freeze({ en: 'Emergency Recovery', th: 'ฟื้นฟูฉุกเฉิน' }),
      localizedDescription: Object.freeze({
        en: 'Increase outgoing HP recovery effectiveness by 15% when healing a target whose current HP is below 50% of max HP.',
        th: 'เพิ่มประสิทธิภาพการฟื้นฟู HP 15% เมื่อรักษาเป้าหมายที่มี HP ต่ำกว่า 50%',
      }),
      valuesByRank: Object.freeze([
        { lowHpOutgoingHealPercent: 15 },
        { lowHpOutgoingHealPercent: 15 },
        { lowHpOutgoingHealPercent: 15 },
        { lowHpOutgoingHealPercent: 15 },
        { lowHpOutgoingHealPercent: 15 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    signatureBonus: null,
    acquisitionSources: Object.freeze(['featured_card_decade', 'standard_card'] as const),
    available: true,
  }),
  Object.freeze({
    cardId: 'card_sr_gen_sup_002',
    referenceCode: 'SR-SUP-002',
    cardKind: 'GENERAL',
    localizedName: Object.freeze({ en: 'Tactical Link', th: 'สายสัมพันธ์ยุทธวิธี' }),
    localizedSubtitle: Object.freeze({ en: 'SR General Supporter Card', th: 'การ์ดทั่วไประดับ SR สายสนับสนุน' }),
    rarity: 'SR',
    requiredClass: 'SUPPORT',
    signatureRiderId: null,
    artwork: resolveCardArt('card_sr_gen_sup_002', {
      primaryColor: '#9967D5',
      secondaryColor: '#EC4899',
      accentColor: '#4ADE80',
      bgColor: '#161022',
      motif: 'swift_aid',
    }),
    baseStats: Object.freeze({ hp: 280, attack: 52, defense: 36 }),
    levelGrowthPerLevel: Object.freeze({ hp: 11, attack: 2, defense: 2 }),
    abilityStatus: 'IMPLEMENTED',
    passiveEffect: Object.freeze({
      effectId: 'sr_protective_support',
      localizedName: Object.freeze({ en: 'Protective Support', th: 'สนับสนุนคุ้มกัน' }),
      localizedDescription: Object.freeze({
        en: 'After completing an Active Skill that supports allies, increase DEF by 8% for the affected living ally with the lowest HP% (excluding wearer) until end of that target’s next turn. Once per wearer turn; does not stack.',
        th: 'หลังใช้ Active Skill สนับสนุนเพื่อนร่วมทีม เพิ่ม DEF 8% ให้เพื่อนที่ได้รับผลจากสกิลและมีเปอร์เซ็นต์ HP ต่ำที่สุด เป็นเวลา 1 เทิร์นของเป้าหมาย ทำงานได้หนึ่งครั้งต่อเทิร์นของผู้สวมใส่และไม่สะสมโบนัสซ้ำ',
      }),
      valuesByRank: Object.freeze([
        { tacticalLinkAllyDefUpPercent: 8 },
        { tacticalLinkAllyDefUpPercent: 8 },
        { tacticalLinkAllyDefUpPercent: 8 },
        { tacticalLinkAllyDefUpPercent: 8 },
        { tacticalLinkAllyDefUpPercent: 8 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    signatureBonus: null,
    acquisitionSources: Object.freeze(['featured_card_decade', 'standard_card'] as const),
    available: true,
  }),

  // ===========================================================================
  // IV. GENERAL SSR CARDS (6 — Finalized Phase 04-R2-C Definitions & Art)
  //     NO exclusive Rider Signature Bonuses. Available in Card gacha pools.
  //     Rank 1 approved passive values held flat across R1–R5 pending
  //     finalized SSR rank-scaling balance specification.
  // ===========================================================================
  Object.freeze({
    cardId: 'card_ssr_gen_atk_001',
    referenceCode: 'SSR-ATK-001',
    cardKind: 'GENERAL',
    localizedName: Object.freeze({ en: 'Final Verdict', th: 'คำพิพากษาสุดท้าย' }),
    localizedSubtitle: Object.freeze({ en: 'SSR General Attacker Card', th: 'การ์ดทั่วไประดับ SSR สายโจมตี' }),
    rarity: 'SSR',
    requiredClass: 'DPS',
    signatureRiderId: null,
    artwork: resolveCardArt('card_ssr_gen_atk_001', {
      primaryColor: '#D4A43F',
      secondaryColor: '#22C55E',
      accentColor: '#FFF0B2',
      bgColor: '#0E1410',
      motif: 'chrono_gear',
    }),
    baseStats: Object.freeze({ hp: 315, attack: 88, defense: 36 }),
    levelGrowthPerLevel: Object.freeze({ hp: 12, attack: 4, defense: 2 }),
    abilityStatus: 'IMPLEMENTED',
    passiveEffect: Object.freeze({
      effectId: 'ssr_execution',
      localizedName: Object.freeze({ en: 'Execution', th: 'ประหาร' }),
      localizedDescription: Object.freeze({
        en: 'Increase outgoing attack damage by 18% against enemies whose current HP is at or below 40% of maximum HP.',
        th: 'เพิ่มความเสียหายจากการโจมตี 18% ต่อศัตรูที่มี HP ไม่เกิน 40%',
      }),
      valuesByRank: Object.freeze([
        { lowHpTargetDmgPercent: 18 },
        { lowHpTargetDmgPercent: 18 },
        { lowHpTargetDmgPercent: 18 },
        { lowHpTargetDmgPercent: 18 },
        { lowHpTargetDmgPercent: 18 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    signatureBonus: null,
    acquisitionSources: Object.freeze(['featured_card_decade', 'standard_card'] as const),
    available: true,
  }),
  Object.freeze({
    cardId: 'card_ssr_gen_atk_002',
    referenceCode: 'SSR-ATK-002',
    cardKind: 'GENERAL',
    localizedName: Object.freeze({ en: 'Absolute Precision', th: 'ความแม่นยำสมบูรณ์แบบ' }),
    localizedSubtitle: Object.freeze({ en: 'SSR General Attacker Card', th: 'การ์ดทั่วไประดับ SSR สายโจมตี' }),
    rarity: 'SSR',
    requiredClass: 'DPS',
    signatureRiderId: null,
    artwork: resolveCardArt('card_ssr_gen_atk_002', {
      primaryColor: '#D4A43F',
      secondaryColor: '#FACC15',
      accentColor: '#FFF0B2',
      bgColor: '#141310',
      motif: 'royal_blade',
    }),
    baseStats: Object.freeze({ hp: 310, attack: 90, defense: 34 }),
    levelGrowthPerLevel: Object.freeze({ hp: 12, attack: 4, defense: 2 }),
    abilityStatus: 'IMPLEMENTED',
    passiveEffect: Object.freeze({
      effectId: 'ssr_perfect_focus',
      localizedName: Object.freeze({ en: 'Perfect Focus', th: 'สมาธิสมบูรณ์' }),
      localizedDescription: Object.freeze({
        en: 'Increase CRIT Rate by 8 percentage points and CRIT DMG by 15 percentage points.',
        th: 'เพิ่มอัตราคริติคอล 8 จุดเปอร์เซ็นต์ และความเสียหายคริติคอล 15 จุดเปอร์เซ็นต์',
      }),
      valuesByRank: Object.freeze([
        { criticalRate: 8, criticalDamage: 15 },
        { criticalRate: 8, criticalDamage: 15 },
        { criticalRate: 8, criticalDamage: 15 },
        { criticalRate: 8, criticalDamage: 15 },
        { criticalRate: 8, criticalDamage: 15 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    signatureBonus: null,
    acquisitionSources: Object.freeze(['featured_card_decade', 'standard_card'] as const),
    available: true,
  }),
  Object.freeze({
    cardId: 'card_ssr_gen_def_001',
    referenceCode: 'SSR-DEF-001',
    cardKind: 'GENERAL',
    localizedName: Object.freeze({ en: 'Eternal Aegis', th: 'โล่นิรันดร์' }),
    localizedSubtitle: Object.freeze({ en: 'SSR General Defender Card', th: 'การ์ดทั่วไประดับ SSR สายป้องกัน' }),
    rarity: 'SSR',
    requiredClass: 'TANK',
    signatureRiderId: null,
    artwork: resolveCardArt('card_ssr_gen_def_001', {
      primaryColor: '#D4A43F',
      secondaryColor: '#A855F7',
      accentColor: '#FFF0B2',
      bgColor: '#14101A',
      motif: 'radiant_shield',
    }),
    baseStats: Object.freeze({ hp: 445, attack: 54, defense: 72 }),
    levelGrowthPerLevel: Object.freeze({ hp: 17, attack: 2, defense: 3 }),
    abilityStatus: 'IMPLEMENTED',
    passiveEffect: Object.freeze({
      effectId: 'ssr_sacred_protection',
      localizedName: Object.freeze({ en: 'Sacred Protection', th: 'คุ้มกันศักดิ์สิทธิ์' }),
      localizedDescription: Object.freeze({
        en: 'Reduce incoming damage from the first eligible enemy attack action by 18% between the wearer’s turns; restores at the start of each wearer turn.',
        th: 'ลดความเสียหายจากการโจมตีแรกที่ได้รับ 18% โดยฟื้นสิทธิ์การป้องกันเมื่อเริ่มเทิร์นของตนเอง',
      }),
      valuesByRank: Object.freeze([
        { firstAttackDmgReductionPercent: 18 },
        { firstAttackDmgReductionPercent: 18 },
        { firstAttackDmgReductionPercent: 18 },
        { firstAttackDmgReductionPercent: 18 },
        { firstAttackDmgReductionPercent: 18 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    signatureBonus: null,
    acquisitionSources: Object.freeze(['featured_card_decade', 'standard_card'] as const),
    available: true,
  }),
  Object.freeze({
    cardId: 'card_ssr_gen_def_002',
    referenceCode: 'SSR-DEF-002',
    cardKind: 'GENERAL',
    localizedName: Object.freeze({ en: 'Titan’s Will', th: 'เจตจำนงไททัน' }),
    localizedSubtitle: Object.freeze({ en: 'SSR General Defender Card', th: 'การ์ดทั่วไประดับ SSR สายป้องกัน' }),
    rarity: 'SSR',
    requiredClass: 'TANK',
    signatureRiderId: null,
    artwork: resolveCardArt('card_ssr_gen_def_002', {
      primaryColor: '#D4A43F',
      secondaryColor: '#06B6D4',
      accentColor: '#FFF0B2',
      bgColor: '#121016',
      motif: 'orbital_plate',
    }),
    baseStats: Object.freeze({ hp: 460, attack: 52, defense: 70 }),
    levelGrowthPerLevel: Object.freeze({ hp: 18, attack: 2, defense: 3 }),
    abilityStatus: 'IMPLEMENTED',
    passiveEffect: Object.freeze({
      effectId: 'ssr_iron_dominion',
      localizedName: Object.freeze({ en: 'Iron Dominion', th: 'อำนาจเหล็กกล้า' }),
      localizedDescription: Object.freeze({
        en: 'Increase maximum HP by 10%. After completing a valid Active Skill, increase DEF by 15% for the next 2 wearer turns (refreshes without stacking).',
        th: 'เพิ่ม HP สูงสุด 10% และหลังใช้ Active Skill เพิ่ม DEF 15% เป็นเวลา 2 เทิร์นของผู้สวมใส่ โดยโบนัส DEF ไม่สะสมซ้ำ',
      }),
      valuesByRank: Object.freeze([
        { hpPercent: 10, activeSkillSelfDefUpPercent: 15 },
        { hpPercent: 10, activeSkillSelfDefUpPercent: 15 },
        { hpPercent: 10, activeSkillSelfDefUpPercent: 15 },
        { hpPercent: 10, activeSkillSelfDefUpPercent: 15 },
        { hpPercent: 10, activeSkillSelfDefUpPercent: 15 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    signatureBonus: null,
    acquisitionSources: Object.freeze(['featured_card_decade', 'standard_card'] as const),
    available: true,
  }),
  Object.freeze({
    cardId: 'card_ssr_gen_sup_001',
    referenceCode: 'SSR-SUP-001',
    cardKind: 'GENERAL',
    localizedName: Object.freeze({ en: 'Radiant Covenant', th: 'พันธสัญญาแสง' }),
    localizedSubtitle: Object.freeze({ en: 'SSR General Supporter Card', th: 'การ์ดทั่วไประดับ SSR สายสนับสนุน' }),
    rarity: 'SSR',
    requiredClass: 'SUPPORT',
    signatureRiderId: null,
    artwork: resolveCardArt('card_ssr_gen_sup_001', {
      primaryColor: '#D4A43F',
      secondaryColor: '#38BDF8',
      accentColor: '#FFF0B2',
      bgColor: '#12151B',
      motif: 'hope_diamond',
    }),
    baseStats: Object.freeze({ hp: 385, attack: 68, defense: 52 }),
    levelGrowthPerLevel: Object.freeze({ hp: 15, attack: 3, defense: 2 }),
    abilityStatus: 'IMPLEMENTED',
    passiveEffect: Object.freeze({
      effectId: 'ssr_divine_grace',
      localizedName: Object.freeze({ en: 'Divine Grace', th: 'พระคุณแห่งแสง' }),
      localizedDescription: Object.freeze({
        en: 'Increase outgoing HP recovery effectiveness by 12%. After healing an ally whose pre-healing HP was below 50%, grant that ally DEF +10% for 1 target turn (once per wearer turn).',
        th: 'เพิ่มประสิทธิภาพการฟื้นฟู HP 12% และเมื่อรักษาเพื่อนร่วมทีมที่มี HP ก่อนรักษาต่ำกว่า 50% มอบ DEF +10% เป็นเวลา 1 เทิร์นของเป้าหมาย ทำงานได้หนึ่งครั้งต่อเทิร์นของผู้สวมใส่',
      }),
      valuesByRank: Object.freeze([
        { healingBonus: 12, lowHpHealAllyDefUpPercent: 10 },
        { healingBonus: 12, lowHpHealAllyDefUpPercent: 10 },
        { healingBonus: 12, lowHpHealAllyDefUpPercent: 10 },
        { healingBonus: 12, lowHpHealAllyDefUpPercent: 10 },
        { healingBonus: 12, lowHpHealAllyDefUpPercent: 10 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    signatureBonus: null,
    acquisitionSources: Object.freeze(['featured_card_decade', 'standard_card'] as const),
    available: true,
  }),
  Object.freeze({
    cardId: 'card_ssr_gen_sup_002',
    referenceCode: 'SSR-SUP-002',
    cardKind: 'GENERAL',
    localizedName: Object.freeze({ en: 'Battle Symphony', th: 'ซิมโฟนีแห่งศึก' }),
    localizedSubtitle: Object.freeze({ en: 'SSR General Supporter Card', th: 'การ์ดทั่วไประดับ SSR สายสนับสนุน' }),
    rarity: 'SSR',
    requiredClass: 'SUPPORT',
    signatureRiderId: null,
    artwork: resolveCardArt('card_ssr_gen_sup_002', {
      primaryColor: '#D4A43F',
      secondaryColor: '#22C55E',
      accentColor: '#FFF0B2',
      bgColor: '#121614',
      motif: 'resonant_drum',
    }),
    baseStats: Object.freeze({ hp: 380, attack: 70, defense: 50 }),
    levelGrowthPerLevel: Object.freeze({ hp: 15, attack: 3, defense: 2 }),
    abilityStatus: 'IMPLEMENTED',
    passiveEffect: Object.freeze({
      effectId: 'ssr_commander',
      localizedName: Object.freeze({ en: 'Commander', th: 'ผู้บัญชาการ' }),
      localizedDescription: Object.freeze({
        en: 'After completing an Active Skill that supports allies, increase ATK by 10% for the affected living ally with the highest current ATK (excluding wearer) until end of that target’s next turn (once per turn; does not stack).',
        th: 'หลังใช้ Active Skill สนับสนุนทีม เพิ่ม ATK 10% ให้เพื่อนที่ได้รับผลจากสกิลและมี ATK สูงที่สุด เป็นเวลา 1 เทิร์นของเป้าหมาย ทำงานหนึ่งครั้งต่อเทิร์นและไม่สะสมซ้ำ',
      }),
      valuesByRank: Object.freeze([
        { battleSymphonyAllyAtkUpPercent: 10 },
        { battleSymphonyAllyAtkUpPercent: 10 },
        { battleSymphonyAllyAtkUpPercent: 10 },
        { battleSymphonyAllyAtkUpPercent: 10 },
        { battleSymphonyAllyAtkUpPercent: 10 },
      ]) as SignatureCardEffectDefinition['valuesByRank'],
    }),
    signatureBonus: null,
    acquisitionSources: Object.freeze(['featured_card_decade', 'standard_card'] as const),
    available: true,
  }),
]);

export const SIGNATURE_CARD_BY_ID: Readonly<Record<string, SignatureCardDefinition>> =
  Object.freeze(Object.fromEntries(SIGNATURE_CARD_DATABASE.map((c) => [c.cardId, c])));

export function getSignatureCardById(cardId: string | null | undefined): SignatureCardDefinition | null {
  if (!cardId) return null;
  return SIGNATURE_CARD_BY_ID[cardId] ?? null;
}

export function getAllAvailableSignatureCards(): readonly SignatureCardDefinition[] {
  return SIGNATURE_CARD_DATABASE.filter(
    (c) => c.available && c.abilityStatus === 'IMPLEMENTED' && c.artwork.artStatus !== 'MISSING'
  );
}

export function getCardCollectionSummary() {
  const signatureCards = SIGNATURE_CARD_DATABASE.filter((c) => c.cardKind === 'SIGNATURE');
  const generalR = SIGNATURE_CARD_DATABASE.filter((c) => c.cardKind === 'GENERAL' && c.rarity === 'R');
  const generalSr = SIGNATURE_CARD_DATABASE.filter((c) => c.cardKind === 'GENERAL' && c.rarity === 'SR');
  const generalSsr = SIGNATURE_CARD_DATABASE.filter((c) => c.cardKind === 'GENERAL' && c.rarity === 'SSR');
  return {
    totalRegistered: SIGNATURE_CARD_DATABASE.length,
    signatureTotal: signatureCards.length,
    generalRTotal: generalR.length,
    generalSrTotal: generalSr.length,
    generalSsrTotal: generalSsr.length,
    availableCount: getAllAvailableSignatureCards().length,
    finalArtCount: SIGNATURE_CARD_DATABASE.filter((c) => c.artwork.artStatus === 'FINAL').length,
    proceduralArtCount: SIGNATURE_CARD_DATABASE.filter((c) => c.artwork.artStatus === 'PROCEDURAL_PIXEL_TEMP').length,
    missingArtCount: SIGNATURE_CARD_DATABASE.filter((c) => c.artwork.artStatus === 'MISSING').length,
    implementedPassivesCount: SIGNATURE_CARD_DATABASE.filter((c) => c.abilityStatus === 'IMPLEMENTED').length,
    implementedSignatureBonusesCount: SIGNATURE_CARD_DATABASE.filter(
      (c) => c.abilityStatus === 'IMPLEMENTED' && c.signatureBonus !== null
    ).length,
    pendingSpecCount: SIGNATURE_CARD_DATABASE.filter((c) => c.abilityStatus === 'PENDING_SPEC').length,
  };
}

export function normalizeSignatureCardLevel(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return CARD_PROGRESSION_CONFIG.minLevel;
  return Math.max(
    CARD_PROGRESSION_CONFIG.minLevel,
    Math.min(CARD_PROGRESSION_CONFIG.maxLevel, Math.floor(raw))
  );
}

export function normalizeSignatureCardRank(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return CARD_PROGRESSION_CONFIG.minRank;
  return Math.max(
    CARD_PROGRESSION_CONFIG.minRank,
    Math.min(CARD_PROGRESSION_CONFIG.maxRank, Math.floor(raw))
  );
}

/**
 * Pure idempotent migrator for persisted `signatureCardInstances` inside `prh_inventory_v1`.
 * Enforces unique instance ownership, valid card references, and safe bounds.
 */
export function normalizeSignatureCardInstancesForMigration(
  raw: unknown
): Record<string, SignatureCardInstance> {
  const result: Record<string, SignatureCardInstance> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return result;
  }
  const seenRiderOwner = new Set<string>();

  for (const [key, entry] of Object.entries(raw as Record<string, unknown>)) {
    if (!key || !entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const src = entry as Partial<SignatureCardInstance>;
    const instanceId =
      typeof src.instanceId === 'string' && src.instanceId.length > 0 ? src.instanceId : key;
    const cardId = typeof src.cardId === 'string' ? src.cardId : '';
    if (!SIGNATURE_CARD_BY_ID[cardId]) continue;

    let assignedRiderId =
      typeof src.assignedRiderId === 'string' && src.assignedRiderId.length > 0
        ? src.assignedRiderId
        : null;
    // Defensive invariant: max 1 Card per Rider.
    if (assignedRiderId) {
      if (seenRiderOwner.has(assignedRiderId)) {
        assignedRiderId = null;
      } else {
        seenRiderOwner.add(assignedRiderId);
      }
    }

    const level = normalizeSignatureCardLevel(src.level);
    const currentExp =
      level >= CARD_PROGRESSION_CONFIG.maxLevel
        ? 0
        : typeof src.currentExp === 'number' && Number.isFinite(src.currentExp) && src.currentExp > 0
          ? Math.floor(src.currentExp)
          : 0;

    result[instanceId] = {
      instanceId,
      cardId,
      level,
      currentExp,
      rank: normalizeSignatureCardRank(src.rank),
      assignedRiderId,
      locked: Boolean(src.locked),
      acquiredAt:
        typeof src.acquiredAt === 'number' && Number.isFinite(src.acquiredAt) && src.acquiredAt >= 0
          ? Math.floor(src.acquiredAt)
          : 0,
      acquisitionSource:
        typeof src.acquisitionSource === 'string' && src.acquisitionSource.length > 0
          ? src.acquisitionSource
          : 'unknown',
    };
  }
  return result;
}
