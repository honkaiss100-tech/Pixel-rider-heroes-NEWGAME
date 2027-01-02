/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 03.5.2 Authoritative Character Stat Calculator
 *
 * Pure, deterministic, UI-free stat calculation pipeline organized in explicit layers:
 *   1. Resolved Base Stats (Level 1 Rider or Form/Variant overrides)
 *   2. Level Growth (Class-Based: HP / ATK / DEF only)
 *   3. Limit Break Bonus (+5% Base HP/ATK/DEF per unlocked stage 0..4, non-compounding)
 *   4. Rarity Upgrade Bonus (Phase 03.5.3-A: additive % applied only to HP/ATK/DEF)
 *   5. Future Equipment Bonus (strictly zero)
 *   6. Future Crest Bonus (strictly zero)
 *   7. Future Potential Bonus (strictly zero)
 *   8. Final Character Stats (Growth Stat rounded once, then Rarity Bonus rounded once)
 *   9. Effective Battle Stats (isolated copy ready for runtime Buff/Debuff/Passive layer)
 *
 * Never mutates base definitions, never infers Limit Break Stage from Level,
 * and never persists derived stats into player saves.
 */

import {
  RIDER_BY_ID,
  getStarBonusPercent,
  normalizeCurrentRarity,
  normalizeStarLevelValue,
  resolveEffectiveFormTraits,
  resolveRiderCurrentRarity,
  resolveRiderStarLevel,
} from '../riderDatabase';
import type {
  PlayerRosterSaveData,
  RarityId,
  RiderClassId,
  RiderDefinition,
  RiderFormDefinition,
  RiderStats,
} from '../riderDatabase';
import { resolveProgressionRiderId } from './progressionConfig';
import { getAccumulatedRarityBonusPercent } from './rarityUpgradeConfig';
import {
  STAT_GROWTH_CONFIG,
  getClassGrowthCoefficients,
} from './statGrowthConfig';
import type { ClassGrowthCoefficients, GrowingStatKey } from './statGrowthConfig';
import {
  getRiderEquipmentLoadout,
  resolveEquipmentLoadoutOwner,
  resolveEquipmentSetBonusesFromLoadout,
} from './equipmentDatabase';
import type {
  EquipmentLoadout,
  EquipmentSetBonusResolution,
} from './equipmentDatabase';
import {
  aggregateEquipmentLoadoutModifiers,
  computeProjectedBuildStats,
} from './equipmentPreview';
import type { AggregatedEquipmentItemModifiers } from './equipmentPreview';
import type { PlayerInventoryState } from './itemDatabase';
import {
  getAssignedSignatureCardForRider,
  resolveSignatureCardContribution,
} from '../cards/signatureCardEngine';
import type { ResolvedSignatureCardEffect } from '../cards/signatureCardEngine';
import { CARD_PROGRESSION_CONFIG } from '../cards/signatureCardRegistry';
import type { SignatureCardInstance } from '../cards/signatureCardRegistry';

export interface DeclarativeEquipmentCombatModifiers {
  /** Penetration set 4pc DEF Ignore decimal ratio (0.15 = 15%). Declarative only until Phase 04.4. */
  readonly defIgnore: number;
  /** Immortal set 4pc Lifesteal decimal ratio (0.10 = 10%). Declarative only until Phase 04.4. */
  readonly lifesteal: number;
}

export const ZERO_DECLARATIVE_EQUIPMENT_COMBAT_MODIFIERS: DeclarativeEquipmentCombatModifiers =
  Object.freeze({
    defIgnore: 0,
    lifesteal: 0,
  });

function resolveEquipmentSetBonusesAndBuildStats(
  progressionStats: RiderStats,
  itemMods: AggregatedEquipmentItemModifiers,
  loadout: EquipmentLoadout,
  inventory: Pick<PlayerInventoryState, 'equipmentInstances'>,
  collectibleId: string | null
): {
  readonly buildStats: RiderStats;
  readonly setResolution: EquipmentSetBonusResolution;
  readonly combatModifiers: DeclarativeEquipmentCombatModifiers;
} {
  const setResolution = resolveEquipmentSetBonusesFromLoadout(loadout, inventory, {
    collectibleId,
  });
  const buildStats = computeProjectedBuildStats(progressionStats, itemMods, setResolution);
  const defIgnore = setResolution.modifiers.specialEffects.def_ignore;
  const lifesteal = setResolution.modifiers.specialEffects.lifesteal;
  const combatModifiers: DeclarativeEquipmentCombatModifiers =
    defIgnore !== 0 || lifesteal !== 0
      ? Object.freeze({ defIgnore, lifesteal })
      : ZERO_DECLARATIVE_EQUIPMENT_COMBAT_MODIFIERS;
  return { buildStats, setResolution, combatModifiers };
}

export interface GrowthStatDelta {
  readonly hp: number;
  readonly attack: number;
  readonly defense: number;
}

/** Placeholder flat bonus structure reserved for Phases 03.5.3+ (zero during 03.5.2). */
export interface FutureStatBonusLayer {
  readonly hp: number;
  readonly attack: number;
  readonly defense: number;
}

export const ZERO_FUTURE_STAT_BONUS: FutureStatBonusLayer = Object.freeze({
  hp: 0,
  attack: 0,
  defense: 0,
});

export interface CharacterStatLayers {
  /** Layer 1: Resolved Level 1 Base Stats (with Form/Variant overrides applied). */
  readonly resolvedBaseStats: RiderStats;
  /** Layer 2: Unrounded Level Growth contribution (Base * Coeff * (Level - 1) / 99). */
  readonly levelGrowthRaw: GrowthStatDelta;
  /** Layer 3: Unrounded Limit Break contribution (Base * 0.05 * LimitBreakStage). */
  readonly limitBreakBonusRaw: GrowthStatDelta;
  /** Layer 4: Phase 03.5.3-A Rarity Upgrade bonus applied additively to HP/ATK/DEF only. */
  readonly rarityBonus: FutureStatBonusLayer;
  /** Layer 5: Phase 03.5.3-B Star Enhancement bonus (+3% per Star) applied additively with Rarity Bonus. */
  readonly starBonus: FutureStatBonusLayer;
  /** Layer 5b: Authoritative Progression Stats P (Growth + Rarity + Star, BEFORE Equipment & Set Bonuses). */
  readonly progressionStats: RiderStats;
  /** Layer 6: Standard Equipment Main/Sub Stats + Set Bonus net delta (HP/ATK/DEF); zero when omitted. */
  readonly equipmentBonus: FutureStatBonusLayer;
  /** Aggregated equipped standard item modifiers (null when equipment context is omitted). */
  readonly equipmentItemModifiers: AggregatedEquipmentItemModifiers | null;
  /** Resolved equipment set bonuses (null when equipment context is omitted). */
  readonly equipmentSetResolution: EquipmentSetBonusResolution | null;
  /** Declarative-only set + Signature Card combat modifiers (DEF Ignore, Lifesteal). */
  readonly equipmentSetCombatModifiers: DeclarativeEquipmentCombatModifiers;
  /** Layer 6b: Independent Signature Card flat + passive + Signature Bonus delta (Batch 04-R1). */
  readonly signatureCardBonus: FutureStatBonusLayer;
  /** Resolved Signature Card contribution snapshot (null when unassigned or class-incompatible). */
  readonly signatureCardEffect: ResolvedSignatureCardEffect | null;
  /** Layer 7: Reserved for Crest/Emblem System (strictly zero; preserved untouched). */
  readonly crestBonus: FutureStatBonusLayer;
  /** Layer 8: Reserved for Potential System (strictly zero). */
  readonly potentialBonus: FutureStatBonusLayer;
  /** Layer 9: Authoritative Final Character Stats (Progression + Equipment + Signature Card). */
  readonly finalStats: RiderStats;
  /** Layer 10: Isolated battle-entry Effective Stats clone (base for Buff/Debuff/Passive runtime). */
  readonly effectiveBattleStats: RiderStats;
}

export interface CharacterStatCalculationResult {
  readonly riderId: string;
  readonly progressionRiderId: string;
  readonly formId: string | null;
  readonly effectiveClass: RiderClassId;
  readonly level: number;
  readonly limitBreakStage: number;
  readonly originalRarity: RarityId | null;
  readonly currentRarity: RarityId | null;
  readonly rarityBonusPercent: number;
  readonly starLevel: number;
  readonly starBonusPercent: number;
  readonly totalProgressionBonusPercent: number;
  readonly growthCoefficients: ClassGrowthCoefficients;
  /** Convenience alias matching layers.finalStats. */
  readonly finalStats: RiderStats;
  /** Convenience alias matching layers.resolvedBaseStats. */
  readonly baseStats: RiderStats;
  readonly layers: CharacterStatLayers;
}

export interface CalculateCharacterStatsOptions {
  /** Optional Hybrid Form or Independent Variant being resolved. */
  readonly form?: RiderFormDefinition | null;
  /** Current character level (clamped safely to integer 1..100). */
  readonly level?: number;
  /** Actual unlocked Limit Break stage (clamped safely to integer 0..4; NEVER inferred from level). */
  readonly limitBreakStage?: number;
  /** Optional immutable Original Rarity override (defaults to source Rider database rarity). */
  readonly originalRarity?: RarityId | null;
  /** Optional Current upgraded Rarity (normalized safely against Original Rarity; defaults to Original). */
  readonly currentRarity?: RarityId | null;
  /** Optional Star Enhancement level (clamped safely to integer 0..5; defaults to 0). */
  readonly starLevel?: number;
  /** Optional authoritative standard Equipment loadout (Phase 03.5.5-J). Exclusive slot is excluded. */
  readonly equipmentLoadout?: EquipmentLoadout | null;
  /** Optional inventory snapshot providing owned `equipmentInstances` and `signatureCardInstances`. */
  readonly inventory?: Pick<PlayerInventoryState, 'equipmentInstances' | 'signatureCardInstances'> | null;
  /** Optional explicit Signature Card instance override (used for UI comparison previews). */
  readonly signatureCardInstance?: SignatureCardInstance | null;
  /** Optional canonical collectible owner ID for set bonus diagnostics. */
  readonly collectibleId?: string | null;
}

export interface StatComparisonDelta {
  readonly before: RiderStats;
  readonly after: RiderStats;
  readonly levelDelta: number;
  readonly limitBreakDelta: number;
  readonly deltas: GrowthStatDelta;
  readonly hasAnyIncrease: boolean;
}

function cloneStats(stats: RiderStats): RiderStats {
  return {
    hp: stats.hp,
    attack: stats.attack,
    defense: stats.defense,
    speed: stats.speed,
    criticalRate: stats.criticalRate,
    criticalDamage: stats.criticalDamage,
    effectHitRate: stats.effectHitRate,
    effectResistance: stats.effectResistance,
    blockRate: stats.blockRate,
    healingBonus: stats.healingBonus,
  };
}

/**
 * Safely normalizes an external level input to integer [1, 100].
 * Defaults invalid values (NaN, Infinity, non-number) to starting Level 1.
 */
export function normalizeStatCalcLevel(rawLevel: unknown): number {
  if (typeof rawLevel !== 'number' || !Number.isFinite(rawLevel)) {
    return STAT_GROWTH_CONFIG.minLevel;
  }
  const floored = Math.floor(rawLevel);
  return Math.max(
    STAT_GROWTH_CONFIG.minLevel,
    Math.min(STAT_GROWTH_CONFIG.maxLevel, floored)
  );
}

/**
 * Safely normalizes an external Limit Break stage input to integer [0, 4].
 * Defaults invalid values to stage 0. NEVER infers stage from Level.
 */
export function normalizeStatCalcLimitBreakStage(rawStage: unknown): number {
  if (typeof rawStage !== 'number' || !Number.isFinite(rawStage)) {
    return STAT_GROWTH_CONFIG.minLimitBreakStage;
  }
  const floored = Math.floor(rawStage);
  return Math.max(
    STAT_GROWTH_CONFIG.minLimitBreakStage,
    Math.min(STAT_GROWTH_CONFIG.maxLimitBreakStage, floored)
  );
}

/**
 * Layer 1 resolver: resolves Level 1 Base Stats for a Rider + optional Form.
 *  - Independent Variant uses its linked Rider's Base Stats (+ any form.statOverrides).
 *  - Hybrid Form uses parent Rider's Base Stats + form.statOverrides (if any).
 */
export function resolveBaseStatsForForm(
  rider: RiderDefinition,
  form?: RiderFormDefinition | null
): RiderStats {
  const sourceRider =
    form?.formType === 'INDEPENDENT_VARIANT' &&
    form.independentRiderId &&
    RIDER_BY_ID[form.independentRiderId]
      ? RIDER_BY_ID[form.independentRiderId]
      : rider;

  if (!form?.statOverrides) {
    return cloneStats(sourceRider.baseStats);
  }
  return cloneStats({
    ...sourceRider.baseStats,
    ...form.statOverrides,
  });
}

/**
 * Resolves the effective Rider Class for Stat Growth coefficient lookup.
 * Uses Hybrid Form classOverride or Independent Variant's own class when present.
 */
export function resolveEffectiveClassForForm(
  rider: RiderDefinition,
  form?: RiderFormDefinition | null
): RiderClassId {
  if (!form) {
    return rider.class;
  }
  return resolveEffectiveFormTraits(rider, form).riderClass;
}

/**
 * Single authoritative growth formula for one growing stat (HP, ATK, or DEF):
 *   Final = round(Base * [1 + Coeff * (Level - 1) / 99 + 0.05 * LimitBreakStage])
 * Rounded strictly ONCE after the complete calculation.
 */
export function computeGrowthStatValue(
  baseStat: number,
  growthCoefficient: number,
  level: number,
  limitBreakStage: number
): number {
  const safeBase = typeof baseStat === 'number' && Number.isFinite(baseStat) && baseStat >= 0 ? baseStat : 0;
  const safeCoeff = typeof growthCoefficient === 'number' && Number.isFinite(growthCoefficient) ? growthCoefficient : 0;
  const safeLevel = normalizeStatCalcLevel(level);
  const safeStage = normalizeStatCalcLimitBreakStage(limitBreakStage);

  const levelRatio =
    (safeLevel - STAT_GROWTH_CONFIG.minLevel) / STAT_GROWTH_CONFIG.levelSpan;
  const totalMultiplier =
    1 +
    safeCoeff * levelRatio +
    STAT_GROWTH_CONFIG.limitBreakBonusPerStage * safeStage;

  return Math.round(safeBase * totalMultiplier);
}

/**
 * Authoritative combined Phase 03.5.3-A + 03.5.3-B additive stat adjustment formula:
 *   Final Stat = round(Growth Stat * (100 + Rarity Bonus Percent + Star Bonus Percent) / 100)
 * Uses integer numerator arithmetic to prevent IEEE 754 drift (e.g., 1550 * 130 / 100 -> 2015).
 * Never compounds Rarity and Star bonuses.
 */
export function applyProgressionBonusesToStat(
  growthStat: number,
  rarityBonusPercent: number,
  starBonusPercent: number = 0
): number {
  const safeGrowth =
    typeof growthStat === 'number' && Number.isFinite(growthStat) && growthStat >= 0
      ? growthStat
      : 0;
  const safeRarity =
    typeof rarityBonusPercent === 'number' &&
    Number.isFinite(rarityBonusPercent) &&
    rarityBonusPercent > 0
      ? rarityBonusPercent
      : 0;
  const safeStar =
    typeof starBonusPercent === 'number' &&
    Number.isFinite(starBonusPercent) &&
    starBonusPercent > 0
      ? starBonusPercent
      : 0;
  const totalBonus = safeRarity + safeStar;
  if (totalBonus === 0) {
    return Math.round(safeGrowth);
  }
  return Math.round((safeGrowth * (100 + totalBonus)) / 100);
}

/**
 * Phase 03.5.3-A Rarity Upgrade stat adjustment formula (backward-compatible helper):
 *   Rarity-Adjusted Stat = round(Growth Stat * (100 + Rarity Bonus Percent) / 100)
 */
export function applyRarityBonusToStat(growthStat: number, bonusPercent: number): number {
  return applyProgressionBonusesToStat(growthStat, bonusPercent, 0);
}

/**
 * Calculates all 9 layered Character Stats for a Rider + optional Form + explicit
 * `(level, limitBreakStage, currentRarity)`. Identical Class Growth rules apply to every Rarity.
 */
export function calculateCharacterStats(
  rider: RiderDefinition,
  options?: CalculateCharacterStatsOptions
): CharacterStatCalculationResult {
  const form = options?.form ?? null;
  const level = normalizeStatCalcLevel(options?.level);
  const limitBreakStage = normalizeStatCalcLimitBreakStage(options?.limitBreakStage);
  const progressionRiderId = resolveProgressionRiderId(rider.id, form);
  const effectiveClass = resolveEffectiveClassForForm(rider, form);
  const growthCoefficients = getClassGrowthCoefficients(effectiveClass);

  const sourceRider =
    form?.formType === 'INDEPENDENT_VARIANT' &&
    form.independentRiderId &&
    RIDER_BY_ID[form.independentRiderId]
      ? RIDER_BY_ID[form.independentRiderId]
      : rider;
  const originalRarity: RarityId | null = options?.originalRarity ?? sourceRider.rarity;
  const currentRarity: RarityId | null = normalizeCurrentRarity(
    originalRarity,
    options?.currentRarity ?? originalRarity
  );
  const rarityBonusPercent = getAccumulatedRarityBonusPercent(originalRarity, currentRarity);
  const starLevel = normalizeStarLevelValue(options?.starLevel);
  const starBonusPercent = getStarBonusPercent(starLevel);
  const totalProgressionBonusPercent = rarityBonusPercent + starBonusPercent;

  // Layer 1: Resolved Base Stats (Level 1)
  const resolvedBaseStats = resolveBaseStatsForForm(rider, form);

  // Layer 2 & 3: Unrounded deltas for breakdown inspection (never summed after rounding)
  const levelRatio =
    (level - STAT_GROWTH_CONFIG.minLevel) / STAT_GROWTH_CONFIG.levelSpan;
  const lbRatio = STAT_GROWTH_CONFIG.limitBreakBonusPerStage * limitBreakStage;

  const levelGrowthRaw: GrowthStatDelta = {
    hp: resolvedBaseStats.hp * growthCoefficients.hp * levelRatio,
    attack: resolvedBaseStats.attack * growthCoefficients.attack * levelRatio,
    defense: resolvedBaseStats.defense * growthCoefficients.defense * levelRatio,
  };
  const limitBreakBonusRaw: GrowthStatDelta = {
    hp: resolvedBaseStats.hp * lbRatio,
    attack: resolvedBaseStats.attack * lbRatio,
    defense: resolvedBaseStats.defense * lbRatio,
  };

  // Growth Stats (Base + Class Level Growth + Limit Break, rounded once)
  const growthHp = computeGrowthStatValue(resolvedBaseStats.hp, growthCoefficients.hp, level, limitBreakStage);
  const growthAttack = computeGrowthStatValue(resolvedBaseStats.attack, growthCoefficients.attack, level, limitBreakStage);
  const growthDefense = computeGrowthStatValue(resolvedBaseStats.defense, growthCoefficients.defense, level, limitBreakStage);

  // Layer 4 & 5: Additive Rarity Upgrade + Star Enhancement Bonuses (HP, ATK, DEF only)
  // Combined formula: round(Growth * (100 + RarityBonusPercent + StarBonusPercent) / 100)
  // At starLevel = 0, matches Phase 03.5.3-A identically.
  const rarityOnlyHp = applyProgressionBonusesToStat(growthHp, rarityBonusPercent, 0);
  const rarityOnlyAttack = applyProgressionBonusesToStat(growthAttack, rarityBonusPercent, 0);
  const rarityOnlyDefense = applyProgressionBonusesToStat(growthDefense, rarityBonusPercent, 0);

  const finalHp = applyProgressionBonusesToStat(growthHp, rarityBonusPercent, starBonusPercent);
  const finalAttack = applyProgressionBonusesToStat(growthAttack, rarityBonusPercent, starBonusPercent);
  const finalDefense = applyProgressionBonusesToStat(growthDefense, rarityBonusPercent, starBonusPercent);

  const rarityBonus: FutureStatBonusLayer =
    rarityBonusPercent > 0
      ? {
          hp: rarityOnlyHp - growthHp,
          attack: rarityOnlyAttack - growthAttack,
          defense: rarityOnlyDefense - growthDefense,
        }
      : ZERO_FUTURE_STAT_BONUS;

  const starBonus: FutureStatBonusLayer =
    starBonusPercent > 0
      ? {
          hp: finalHp - rarityOnlyHp,
          attack: finalAttack - rarityOnlyAttack,
          defense: finalDefense - rarityOnlyDefense,
        }
      : ZERO_FUTURE_STAT_BONUS;

  // Progression Stats P (after Level, Limit Break, Rarity Upgrade, Star Enhancement; BEFORE Equipment)
  const progressionStats: RiderStats = {
    hp: finalHp,
    attack: finalAttack,
    defense: finalDefense,
    speed: resolvedBaseStats.speed,
    criticalRate: resolvedBaseStats.criticalRate,
    criticalDamage: resolvedBaseStats.criticalDamage,
    effectHitRate: resolvedBaseStats.effectHitRate,
    effectResistance: resolvedBaseStats.effectResistance,
    blockRate: resolvedBaseStats.blockRate,
    healingBonus: resolvedBaseStats.healingBonus,
  };

  // Layer 6: Equipped Standard Equipment Main/Sub Stats + Set Bonuses (Phase 03.5.5-J)
  // Exclusive Equipment, Crest, and Potential remain strictly zero/excluded.
  let equipmentBonus: FutureStatBonusLayer = ZERO_FUTURE_STAT_BONUS;
  let equipmentItemModifiers: AggregatedEquipmentItemModifiers | null = null;
  let equipmentSetResolution: EquipmentSetBonusResolution | null = null;
  let equipmentSetCombatModifiers: DeclarativeEquipmentCombatModifiers =
    ZERO_DECLARATIVE_EQUIPMENT_COMBAT_MODIFIERS;
  let finalStats: RiderStats = progressionStats;

  if (options?.equipmentLoadout && options?.inventory) {
    const itemMods = aggregateEquipmentLoadoutModifiers(
      options.equipmentLoadout,
      options.inventory
    );
    const previewRes = resolveEquipmentSetBonusesAndBuildStats(
      progressionStats,
      itemMods,
      options.equipmentLoadout,
      options.inventory,
      options.collectibleId ?? progressionRiderId
    );
    equipmentItemModifiers = itemMods;
    equipmentSetResolution = previewRes.setResolution;
    equipmentSetCombatModifiers = previewRes.combatModifiers;
    finalStats = previewRes.buildStats;
    const hpDelta = finalStats.hp - progressionStats.hp;
    const atkDelta = finalStats.attack - progressionStats.attack;
    const defDelta = finalStats.defense - progressionStats.defense;
    equipmentBonus =
      hpDelta !== 0 || atkDelta !== 0 || defDelta !== 0
        ? { hp: hpDelta, attack: atkDelta, defense: defDelta }
        : ZERO_FUTURE_STAT_BONUS;
  }

  // Layer 6b: Independent Signature Card Contribution (Batch 04-R1)
  // Enforces strict Combat Class match; additive % applied to Progression Stats P
  // (non-compounding with Equipment sets to avoid excessive stacking).
  const resolvedCardOwnerId = options?.collectibleId ?? progressionRiderId;
  const candidateCardInstance =
    options?.signatureCardInstance !== undefined
      ? options.signatureCardInstance
      : options?.inventory
        ? getAssignedSignatureCardForRider(options.inventory, resolvedCardOwnerId)
        : null;
  const signatureCardEffect = resolveSignatureCardContribution(
    candidateCardInstance,
    resolvedCardOwnerId
  );
  let signatureCardBonus: FutureStatBonusLayer = ZERO_FUTURE_STAT_BONUS;

  if (signatureCardEffect) {
    const mods = signatureCardEffect.totalModifiers;
    const base = signatureCardEffect.baseStats;
    const hpPctBonus = Math.round((progressionStats.hp * (mods.hpPercent ?? 0)) / 100);
    const atkPctBonus = Math.round((progressionStats.attack * (mods.atkPercent ?? 0)) / 100);
    const defPctBonus = Math.round((progressionStats.defense * (mods.defPercent ?? 0)) / 100);
    const spdPctBonus = Math.round((progressionStats.speed * (mods.spdPercent ?? 0)) / 100);
    const hpAdd = Math.round(base.hp + hpPctBonus);
    const atkAdd = Math.round(base.attack + atkPctBonus);
    const defAdd = Math.round(base.defense + defPctBonus);

    finalStats = {
      hp: Math.round(finalStats.hp + hpAdd),
      attack: Math.round(finalStats.attack + atkAdd),
      defense: Math.round(finalStats.defense + defAdd),
      speed: Math.round(finalStats.speed + (base.speed ?? 0) + (mods.speedFlat ?? 0) + spdPctBonus),
      criticalRate: Math.round((finalStats.criticalRate + (base.criticalRate ?? 0) + (mods.criticalRate ?? 0)) * 100) / 100,
      criticalDamage: Math.round((finalStats.criticalDamage + (base.criticalDamage ?? 0) + (mods.criticalDamage ?? 0)) * 100) / 100,
      effectHitRate: Math.round((finalStats.effectHitRate + (base.effectHitRate ?? 0) + (mods.effectHitRate ?? 0)) * 100) / 100,
      effectResistance: Math.round((finalStats.effectResistance + (base.effectResistance ?? 0) + (mods.effectResistance ?? 0)) * 100) / 100,
      blockRate: Math.round((finalStats.blockRate + (base.blockRate ?? 0) + (mods.blockRate ?? 0)) * 100) / 100,
      healingBonus: Math.round((finalStats.healingBonus + (base.healingBonus ?? 0) + (mods.healingBonus ?? 0)) * 100) / 100,
    };

    signatureCardBonus = {
      hp: hpAdd,
      attack: atkAdd,
      defense: defAdd,
    };

    const cardDefIgnore = mods.defIgnore ?? 0;
    const cardLifesteal = mods.lifesteal ?? 0;
    if (cardDefIgnore !== 0 || cardLifesteal !== 0) {
      equipmentSetCombatModifiers = Object.freeze({
        defIgnore: Math.min(
          CARD_PROGRESSION_CONFIG.maxTotalDefIgnore,
          Math.max(0, equipmentSetCombatModifiers.defIgnore + cardDefIgnore)
        ),
        lifesteal: Math.min(
          CARD_PROGRESSION_CONFIG.maxTotalLifesteal,
          Math.max(0, equipmentSetCombatModifiers.lifesteal + cardLifesteal)
        ),
      });
    }
  }

  // Layers 7–8: Explicitly zero placeholders for Crest (Emblem) and Potential systems
  const crestBonus = ZERO_FUTURE_STAT_BONUS;
  const potentialBonus = ZERO_FUTURE_STAT_BONUS;

  // Layer 10: Isolated Effective Battle Stats snapshot (ready for runtime Buff/Debuff/Passive layer)
  const effectiveBattleStats = cloneStats(finalStats);

  const layers: CharacterStatLayers = {
    resolvedBaseStats,
    levelGrowthRaw,
    limitBreakBonusRaw,
    rarityBonus,
    starBonus,
    progressionStats,
    equipmentBonus,
    equipmentItemModifiers,
    equipmentSetResolution,
    equipmentSetCombatModifiers,
    signatureCardBonus,
    signatureCardEffect,
    crestBonus,
    potentialBonus,
    finalStats,
    effectiveBattleStats,
  };

  return {
    riderId: rider.id,
    progressionRiderId,
    formId: form?.formId ?? null,
    effectiveClass,
    level,
    limitBreakStage,
    originalRarity,
    currentRarity,
    rarityBonusPercent,
    starLevel,
    starBonusPercent,
    totalProgressionBonusPercent,
    growthCoefficients,
    finalStats,
    baseStats: resolvedBaseStats,
    layers,
  };
}

/**
 * Roster-aware convenience helper:
 *  - Resolves Hybrid Form shared parent progression or Independent Variant progression.
 *  - Uses Level 1 / LB Stage 0 / Original Rarity for unowned Riders (read-only preview).
 *  - Reads actual stored `level`, `limitBreakStage`, and `currentRarity` (NEVER infers LB from level).
 */
export function calculateCharacterStatsForRoster(
  rider: RiderDefinition,
  roster: PlayerRosterSaveData,
  options?: {
    readonly form?: RiderFormDefinition | null;
    readonly overrideLevel?: number;
    readonly overrideLimitBreakStage?: number;
    readonly overrideCurrentRarity?: RarityId | null;
    readonly overrideStarLevel?: number;
    /** Optional inventory snapshot enabling standard Equipment + Signature Card stats. */
    readonly inventory?: Pick<PlayerInventoryState, 'equipmentInstances' | 'signatureCardInstances'> | null;
    /** Optional explicit Signature Card override for comparison previews. */
    readonly signatureCardInstance?: SignatureCardInstance | null;
  }
): CharacterStatCalculationResult {
  const form = options?.form ?? null;
  const progressionRiderId = resolveProgressionRiderId(rider.id, form);
  const record = roster.ownedRiders[progressionRiderId];
  const isOwned = record?.ownershipStatus === 'OWNED';

  const sourceRider =
    form?.formType === 'INDEPENDENT_VARIANT' &&
    form.independentRiderId &&
    RIDER_BY_ID[form.independentRiderId]
      ? RIDER_BY_ID[form.independentRiderId]
      : rider;
  const originalRarity: RarityId | null = sourceRider.rarity;

  const level =
    options?.overrideLevel !== undefined
      ? options.overrideLevel
      : isOwned
        ? record?.level
        : STAT_GROWTH_CONFIG.minLevel;

  const limitBreakStage =
    options?.overrideLimitBreakStage !== undefined
      ? options.overrideLimitBreakStage
      : isOwned
        ? record?.limitBreakStage
        : STAT_GROWTH_CONFIG.minLimitBreakStage;

  const currentRarity: RarityId | null =
    options?.overrideCurrentRarity !== undefined && options?.overrideCurrentRarity !== null
      ? normalizeCurrentRarity(originalRarity, options.overrideCurrentRarity)
      : isOwned
        ? resolveRiderCurrentRarity(rider, roster, form)
        : originalRarity;

  const starLevel =
    options?.overrideStarLevel !== undefined
      ? normalizeStarLevelValue(options.overrideStarLevel)
      : isOwned
        ? resolveRiderStarLevel(rider, roster, form)
        : 0;

  const inventory = options?.inventory ?? null;
  const equipmentOwner = inventory
    ? resolveEquipmentLoadoutOwner(rider.id, form?.formId ?? null)
    : null;
  const equipmentLoadout = inventory
    ? getRiderEquipmentLoadout(roster, rider.id, form?.formId ?? null)
    : null;

  return calculateCharacterStats(rider, {
    form,
    level,
    limitBreakStage,
    originalRarity,
    currentRarity,
    starLevel,
    equipmentLoadout,
    inventory,
    signatureCardInstance: options?.signatureCardInstance,
    collectibleId: equipmentOwner?.collectibleId ?? progressionRiderId,
  });
}

/**
 * Computes exact stat deltas between two calculation results for Level Up / Limit Break previews.
 */
export function compareCharacterStats(
  beforeResult: CharacterStatCalculationResult,
  afterResult: CharacterStatCalculationResult
): StatComparisonDelta {
  const deltas: GrowthStatDelta = {
    hp: afterResult.finalStats.hp - beforeResult.finalStats.hp,
    attack: afterResult.finalStats.attack - beforeResult.finalStats.attack,
    defense: afterResult.finalStats.defense - beforeResult.finalStats.defense,
  };
  return {
    before: beforeResult.finalStats,
    after: afterResult.finalStats,
    levelDelta: afterResult.level - beforeResult.level,
    limitBreakDelta: afterResult.limitBreakStage - beforeResult.limitBreakStage,
    deltas,
    hasAnyIncrease: deltas.hp > 0 || deltas.attack > 0 || deltas.defense > 0,
  };
}

export function getGrowingStatKeys(): readonly GrowingStatKey[] {
  return STAT_GROWTH_CONFIG.growingStats;
}
