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
 *   4. Future Rarity Bonus (Phase 03.5.3 — strictly zero in Phase 03.5.2)
 *   5. Future Equipment Bonus (strictly zero in Phase 03.5.2)
 *   6. Future Crest Bonus (strictly zero in Phase 03.5.2)
 *   7. Future Potential Bonus (strictly zero in Phase 03.5.2)
 *   8. Final Character Stats (rounded ONCE after complete growth calculation)
 *   9. Effective Battle Stats (isolated copy ready for runtime Buff/Debuff/Passive layer)
 *
 * Never mutates base definitions, never infers Limit Break Stage from Level,
 * and never persists derived stats into player saves.
 */

import {
  RIDER_BY_ID,
  resolveEffectiveFormTraits,
} from '../riderDatabase';
import type {
  PlayerRosterSaveData,
  RiderClassId,
  RiderDefinition,
  RiderFormDefinition,
  RiderStats,
} from '../riderDatabase';
import { resolveProgressionRiderId } from './progressionConfig';
import {
  STAT_GROWTH_CONFIG,
  getClassGrowthCoefficients,
} from './statGrowthConfig';
import type { ClassGrowthCoefficients, GrowingStatKey } from './statGrowthConfig';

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
  /** Layer 4: Reserved for Phase 03.5.3 Rarity Upgrade System (0 in 03.5.2). */
  readonly rarityBonus: FutureStatBonusLayer;
  /** Layer 5: Reserved for Equipment System (0 in 03.5.2). */
  readonly equipmentBonus: FutureStatBonusLayer;
  /** Layer 6: Reserved for Crest System (0 in 03.5.2). */
  readonly crestBonus: FutureStatBonusLayer;
  /** Layer 7: Reserved for Potential System (0 in 03.5.2). */
  readonly potentialBonus: FutureStatBonusLayer;
  /** Layer 8: Authoritative Final Character Stats (rounded once after full calculation). */
  readonly finalStats: RiderStats;
  /** Layer 9: Isolated battle-entry Effective Stats clone (base for Buff/Debuff/Passive runtime). */
  readonly effectiveBattleStats: RiderStats;
}

export interface CharacterStatCalculationResult {
  readonly riderId: string;
  readonly progressionRiderId: string;
  readonly formId: string | null;
  readonly effectiveClass: RiderClassId;
  readonly level: number;
  readonly limitBreakStage: number;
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
 * Calculates all 9 layered Character Stats for a Rider + optional Form + explicit
 * `(level, limitBreakStage)`. Identical Class Growth rules apply to every Rarity.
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

  // Layers 4–7: Explicitly zero placeholders for future progression systems
  const rarityBonus = ZERO_FUTURE_STAT_BONUS;
  const equipmentBonus = ZERO_FUTURE_STAT_BONUS;
  const crestBonus = ZERO_FUTURE_STAT_BONUS;
  const potentialBonus = ZERO_FUTURE_STAT_BONUS;

  // Layer 8: Final Character Stats — rounded ONCE after complete formula
  // Non-growing stats (SPD + all Advanced Stats) are preserved unchanged.
  const finalStats: RiderStats = {
    hp: computeGrowthStatValue(resolvedBaseStats.hp, growthCoefficients.hp, level, limitBreakStage),
    attack: computeGrowthStatValue(resolvedBaseStats.attack, growthCoefficients.attack, level, limitBreakStage),
    defense: computeGrowthStatValue(resolvedBaseStats.defense, growthCoefficients.defense, level, limitBreakStage),
    speed: resolvedBaseStats.speed,
    criticalRate: resolvedBaseStats.criticalRate,
    criticalDamage: resolvedBaseStats.criticalDamage,
    effectHitRate: resolvedBaseStats.effectHitRate,
    effectResistance: resolvedBaseStats.effectResistance,
    blockRate: resolvedBaseStats.blockRate,
    healingBonus: resolvedBaseStats.healingBonus,
  };

  // Layer 9: Isolated Effective Battle Stats snapshot (ready for runtime Buff/Debuff/Passive layer)
  const effectiveBattleStats = cloneStats(finalStats);

  const layers: CharacterStatLayers = {
    resolvedBaseStats,
    levelGrowthRaw,
    limitBreakBonusRaw,
    rarityBonus,
    equipmentBonus,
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
    growthCoefficients,
    finalStats,
    baseStats: resolvedBaseStats,
    layers,
  };
}

/**
 * Roster-aware convenience helper:
 *  - Resolves Hybrid Form shared parent progression or Independent Variant progression.
 *  - Uses Level 1 / LB Stage 0 for unowned Riders (read-only preview).
 *  - Reads actual stored `level` and `limitBreakStage` (NEVER infers LB from level).
 */
export function calculateCharacterStatsForRoster(
  rider: RiderDefinition,
  roster: PlayerRosterSaveData,
  options?: {
    readonly form?: RiderFormDefinition | null;
    readonly overrideLevel?: number;
    readonly overrideLimitBreakStage?: number;
  }
): CharacterStatCalculationResult {
  const form = options?.form ?? null;
  const progressionRiderId = resolveProgressionRiderId(rider.id, form);
  const record = roster.ownedRiders[progressionRiderId];
  const isOwned = record?.ownershipStatus === 'OWNED';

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

  return calculateCharacterStats(rider, {
    form,
    level,
    limitBreakStage,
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
