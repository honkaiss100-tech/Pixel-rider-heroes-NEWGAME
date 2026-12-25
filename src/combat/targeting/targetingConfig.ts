/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.3.3-A Centralized Targeting Configuration
 *
 * Single source of truth for position-based base weights, default rules,
 * and deterministic targeting RNG stream helpers.
 * Do NOT hardcode position weights inside Rider, Enemy, Skill, or UI files.
 */

export type TargetingPosition = 'front' | 'rearUpper' | 'rearLower';

export const STABLE_POSITION_ORDER: readonly TargetingPosition[] = [
  'front',
  'rearUpper',
  'rearLower',
];

export const TARGETING_CONFIG = {
  positionWeights: {
    front: 300,
    rearUpper: 100,
    rearLower: 100,
  } as Readonly<Record<TargetingPosition, number>>,
  defaultTargetRule: 'weighted_random' as const,
  classBasedAggroEnabled: false as const,
  tauntMode: 'forced' as const,
  allowDuplicateTargets: false as const,
  defaultFallbackEnabled: true as const,
  lockTargetsPerAction: true as const,
  maxTeamSize: 3 as const,
  defaultAggroMultiplier: 1.0 as const,
  defaultMarkWeightMultiplier: 1.0 as const,
  /** Stream salts used to isolate TARGET_SELECTION_RNG from Damage Engine RNGs. */
  rngStreamSalts: {
    targetSelection: 0x54415247, // 'TARG'
    damageCritical: 0x43524954,  // 'CRIT'
    damageBlock: 0x424c4f43,     // 'BLOC'
  } as const,
  defaultSeed: 40331001,
  tieEpsilon: 1e-9,
} as const;

export function isValidTargetWeight(weight: unknown): weight is number {
  return typeof weight === 'number' && Number.isFinite(weight) && weight >= 0;
}

export function isValidRandomUnitValue(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < 1;
}

export function isValidPosition(position: unknown): position is TargetingPosition {
  return position === 'front' || position === 'rearUpper' || position === 'rearLower';
}

export function getBasePositionWeight(
  position: TargetingPosition | string | null | undefined,
  overrides?: Readonly<Partial<Record<TargetingPosition, number>>>
): number | null {
  if (!isValidPosition(position)) return null;
  const candidate = overrides?.[position] ?? TARGETING_CONFIG.positionWeights[position];
  if (!isValidTargetWeight(candidate)) return null;
  return candidate;
}

/**
 * Normalizes any numeric seed into a non-zero uint32 for Mulberry32.
 */
export function normalizeSeed(seed: number): number {
  if (!Number.isFinite(seed)) return TARGETING_CONFIG.defaultSeed >>> 0;
  return (Math.floor(seed) >>> 0) || TARGETING_CONFIG.defaultSeed >>> 0;
}

/**
 * Derives an isolated uint32 stream seed from a base session seed + stream salt.
 */
export function deriveTargetingStreamSeed(
  sessionSeed: number,
  salt: number = TARGETING_CONFIG.rngStreamSalts.targetSelection
): number {
  let h = (normalizeSeed(sessionSeed) ^ (salt >>> 0)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h || 1;
}

/**
 * Pure single-step Mulberry32 advance so CombatSession stays 100% immutable
 * and UI rerenders / previews can never mutate production RNG state.
 */
export function stepSeededRng(state: number): { value: number; nextState: number } {
  const s0 = (Math.floor(Number.isFinite(state) ? state : 1) >>> 0) || 1;
  const nextState = (s0 + 0x6d2b79f5) >>> 0;
  let t = Math.imul(nextState ^ (nextState >>> 15), 1 | nextState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { value, nextState };
}

/**
 * Creates a lightweight stateful RNG wrapper starting at the given uint32 state.
 */
export function createStatefulSeededRng(initialState: number): {
  next: () => number;
  getState: () => number;
} {
  let state = normalizeSeed(initialState);
  return {
    next: () => {
      const step = stepSeededRng(state);
      state = step.nextState;
      return step.value;
    },
    getState: () => state,
  };
}
