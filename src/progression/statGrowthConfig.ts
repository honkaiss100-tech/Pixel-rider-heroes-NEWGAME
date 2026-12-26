/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 03.5.2 Centralized Stat Growth Configuration
 *
 * Single editable source of truth for:
 *  - Hybrid Class-Based Stat Growth coefficients (DPS / TANK / SUPPORT)
 *  - Growing stats (HP, ATK, DEF only)
 *  - Non-growing stats (SPD + all CRIT/Advanced stats)
 *  - Limit Break bonus (+5% of Base HP/ATK/DEF per unlocked stage, max +20%)
 *  - Identical growth rules across all Rarities (R / SR / SSR / UR / SECRET)
 *
 * Formula (rounded once after full calculation):
 *   Final = round(Base * [1 + Coeff * (Level - 1) / 99 + 0.05 * LimitBreakStage])
 */

import type { RiderClassId, RiderStatKey } from '../riderDatabase';

export type GrowingStatKey = 'hp' | 'attack' | 'defense';

export interface ClassGrowthCoefficients {
  readonly hp: number;
  readonly attack: number;
  readonly defense: number;
}

export const STAT_GROWTH_CONFIG = {
  minLevel: 1,
  maxLevel: 100,
  /** Denominator (maxLevel - minLevel) used in linear growth interpolation. */
  levelSpan: 99,
  minLimitBreakStage: 0,
  maxLimitBreakStage: 4,
  /** Additive bonus applied to Base HP/ATK/DEF per unlocked Limit Break stage (0.05 = +5%). */
  limitBreakBonusPerStage: 0.05,
  /** Stats scaled by Level Growth and Limit Break bonuses. */
  growingStats: ['hp', 'attack', 'defense'] as readonly GrowingStatKey[],
  /** Stats that MUST NOT increase automatically through Level or Limit Break. */
  nonGrowingStats: [
    'speed',
    'criticalRate',
    'criticalDamage',
    'effectHitRate',
    'effectResistance',
    'blockRate',
    'healingBonus',
  ] as readonly RiderStatKey[],
  /**
   * Class-based growth coefficients.
   * Final multipliers at Level 100 & Limit Break IV (including +0.20 LB bonus):
   *  - DPS:     HP 4.5x | ATK 5.0x | DEF 3.5x
   *  - TANK:    HP 5.5x | ATK 3.5x | DEF 5.0x
   *  - SUPPORT: HP 4.5x | ATK 4.0x | DEF 4.0x
   */
  classCoefficients: {
    DPS: {
      hp: 3.3,
      attack: 3.8,
      defense: 2.3,
    },
    TANK: {
      hp: 4.3,
      attack: 2.3,
      defense: 3.8,
    },
    SUPPORT: {
      hp: 3.3,
      attack: 2.8,
      defense: 2.8,
    },
  } as Readonly<Record<RiderClassId, ClassGrowthCoefficients>>,
} as const;

export function getClassGrowthCoefficients(
  riderClass: RiderClassId
): ClassGrowthCoefficients {
  return STAT_GROWTH_CONFIG.classCoefficients[riderClass] ?? STAT_GROWTH_CONFIG.classCoefficients.DPS;
}
