/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.3.2 Critical, Block & Injectable RNG Resolver
 *
 * - Critical Hit and Block are completely independent rolls & flags.
 * - A single Hit may be Normal, Critical, Blocked, or Critical + Blocked.
 * - DoT and True Damage NEVER critically hit and are NEVER blocked.
 * - Supports injectable standard, seeded, fixed, and dev-override randomness.
 */

import { DAMAGE_CONFIG, clampNumber, isValidFiniteNumber } from './damageConfig';
import type { CombatRandomSource, DamageType } from './damageTypes';

export function createSystemRandomSource(): CombatRandomSource {
  return {
    next: () => Math.random(),
  };
}

/**
 * Deterministic Mulberry32 PRNG for reproducible Damage Lab and unit tests.
 */
export function createSeededRandomSource(seed: number): CombatRandomSource {
  let state = (Math.floor(Number.isFinite(seed) ? seed : 1) >>> 0) || 1;
  return {
    next: () => {
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
  };
}

/**
 * Deterministic sequence or constant random source for exact isolated tests.
 */
export function createFixedRandomSource(
  values: number | readonly number[]
): CombatRandomSource {
  const list = Array.isArray(values) ? values : [values];
  let index = 0;
  return {
    next: () => {
      if (list.length === 0) return 0.5;
      const val = list[Math.min(index, list.length - 1)];
      index += 1;
      return val;
    },
  };
}

export interface CriticalBlockInput {
  readonly damageType: DamageType;
  /** Normalized decimal CRIT Rate (e.g., 0.25 = 25%). */
  readonly baseCritRate: number;
  /** Normalized decimal CRIT Rate bonus in percentage points (e.g., 0.25 = +25 pts). */
  readonly criticalRateBonus?: number;
  /** Normalized decimal CRIT DMG multiplier (e.g., 1.50 = 150%). */
  readonly baseCritDamage: number;
  /** Normalized decimal CRIT DMG bonus (e.g., 0.25 = +25%). */
  readonly criticalDamageBonus?: number;
  /** Normalized decimal target Block Rate (e.g., 0.20 = 20%). */
  readonly targetBlockRate: number;
  readonly canCritical?: boolean;
  readonly canBlock?: boolean;
  readonly forceCritical?: boolean;
  readonly forceBlock?: boolean;
  readonly randomSource?: CombatRandomSource;
}

export interface CriticalBlockResolution {
  readonly ok: true;
  readonly effectiveCritRate: number;
  readonly effectiveCritDamage: number;
  readonly isCritical: boolean;
  readonly criticalMultiplier: number;
  readonly effectiveBlockRate: number;
  readonly isBlocked: boolean;
  readonly blockMultiplier: number;
}

export interface CriticalBlockError {
  readonly ok: false;
  readonly message: string;
}

function readValidRandomValue(source: CombatRandomSource): number | null {
  const value = source.next();
  if (!isValidFiniteNumber(value) || value < 0 || value >= 1) {
    return null;
  }
  return value;
}

export function resolveCriticalAndBlock(
  input: CriticalBlockInput
): CriticalBlockResolution | CriticalBlockError {
  const critBonus = input.criticalRateBonus ?? 0;
  const critDmgBonus = input.criticalDamageBonus ?? 0;

  if (
    !isValidFiniteNumber(input.baseCritRate) ||
    !isValidFiniteNumber(critBonus) ||
    !isValidFiniteNumber(input.baseCritDamage) ||
    !isValidFiniteNumber(critDmgBonus) ||
    !isValidFiniteNumber(input.targetBlockRate)
  ) {
    return {
      ok: false,
      message: 'Critical or Block statistics contain non-finite values.',
    };
  }

  const effectiveCritRate = clampNumber(input.baseCritRate + critBonus, 0, 1);
  const effectiveCritDamage = Math.max(
    DAMAGE_CONFIG.minimumValidCriticalDamageMultiplier,
    input.baseCritDamage + critDmgBonus
  );
  const effectiveBlockRate = clampNumber(input.targetBlockRate, 0, 1);

  const critAllowed =
    input.damageType === 'direct' && input.canCritical !== false;
  const blockAllowed =
    input.damageType === 'direct' && input.canBlock !== false;

  const rng = input.randomSource ?? createSystemRandomSource();

  // Independent Critical Hit resolution (strictly forbidden for DoT / True Damage)
  let isCritical = false;
  if (critAllowed) {
    if (typeof input.forceCritical === 'boolean') {
      isCritical = input.forceCritical;
    } else {
      const critRoll = readValidRandomValue(rng);
      if (critRoll === null) {
        return {
          ok: false,
          message: 'Random source returned an invalid value outside [0, 1) for Critical roll.',
        };
      }
      isCritical = critRoll < effectiveCritRate;
    }
  }

  // Independent Block resolution (strictly forbidden for DoT / True Damage)
  let isBlocked = false;
  if (blockAllowed) {
    if (typeof input.forceBlock === 'boolean') {
      isBlocked = input.forceBlock;
    } else {
      const blockRoll = readValidRandomValue(rng);
      if (blockRoll === null) {
        return {
          ok: false,
          message: 'Random source returned an invalid value outside [0, 1) for Block roll.',
        };
      }
      isBlocked = blockRoll < effectiveBlockRate;
    }
  }

  return {
    ok: true,
    effectiveCritRate,
    effectiveCritDamage,
    isCritical,
    criticalMultiplier: isCritical ? effectiveCritDamage : 1,
    effectiveBlockRate,
    isBlocked,
    blockMultiplier: isBlocked ? DAMAGE_CONFIG.blockMultiplier : 1,
  };
}
