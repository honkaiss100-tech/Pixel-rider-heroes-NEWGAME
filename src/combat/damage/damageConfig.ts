/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.3.2 Centralized Damage Configuration & Normalization
 *
 * Single authoritative source for combat damage balance constants and
 * explicit percentage normalization rules.
 *
 * Internal normalized decimal contract:
 *   - 100% = 1.00
 *   - 25%  = 0.25
 *   - 500% = 5.00
 *   - 150% CRIT DMG = 1.50
 */

import type { CombatStats } from '../../combatState';

/**
 * Provisional combat balance configuration (centralized for easy tuning).
 */
export const DAMAGE_CONFIG = {
  /** Provisional diminishing-returns Defense Constant (DEF 100 = 50% damage received). */
  defenseConstant: 100,
  attributeAdvantage: 1.20,
  attributeNeutral: 1.00,
  attributeDisadvantage: 0.90,
  /** Compatibility aliases synchronized with attribute* multipliers. */
  elementalAdvantage: 1.20,
  elementalNeutral: 1.00,
  elementalDisadvantage: 0.90,
  /** Successful Block reduces eligible incoming damage by 50% (multiplier = 0.50). */
  blockMultiplier: 0.50,
  /** Minimum final damage for any valid positive damage effect before Shield absorption. */
  minimumPositiveDamage: 1,
  /** Minimum valid Critical Damage multiplier (100% = 1.00x). */
  minimumValidCriticalDamageMultiplier: 1.00,
  /** Fixed damage calculation — random raw damage variance is disabled. */
  randomVarianceEnabled: false,
  /** Ordinary Damage Dealt / Received modifiers do not affect True Damage unless explicitly opted in. */
  ordinaryModifiersAffectTrueDamage: false,
} as const;

export function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function isValidFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Explicit adapter: converts percentage-point values (e.g., 25 -> 0.25, 150 -> 1.50)
 * to internal decimal multipliers. Never guesses format from magnitude.
 */
export function percentPointsToDecimal(percentPoints: number): number {
  if (!Number.isFinite(percentPoints)) {
    return NaN;
  }
  return percentPoints / 100;
}

/**
 * Explicit adapter: converts internal decimal multipliers (e.g., 0.25 -> 25, 1.50 -> 150)
 * to percentage-point numbers for display.
 */
export function decimalToPercentPoints(decimal: number): number {
  if (!Number.isFinite(decimal)) {
    return NaN;
  }
  return decimal * 100;
}

export interface NormalizedUnitCombatRatios {
  readonly criticalRate: number;
  readonly criticalDamage: number;
  readonly blockRate: number;
}

/**
 * Normalizes RiderStats / CombatStats (stored in percentage points in riderDatabase.ts)
 * into internal decimal ratios using explicit conversion rules.
 */
export function normalizeCombatStatsToRatios(
  stats: CombatStats
): NormalizedUnitCombatRatios {
  return {
    criticalRate: percentPointsToDecimal(stats.criticalRate),
    criticalDamage: percentPointsToDecimal(stats.criticalDamage),
    blockRate: percentPointsToDecimal(stats.blockRate),
  };
}
