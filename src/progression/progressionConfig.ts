/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 03.5.1 Centralized Progression Configuration
 *
 * Single editable source of truth for:
 *  - Level bounds & initial cap (1..100, initial cap 20)
 *  - EXP growth formula: 100 + 20 * (Level - 1) + 2 * (Level - 1)^2
 *  - Material-based Gold cost (2 Gold per 1 EXP actually accepted)
 *  - Four sequential Rider Limit Break stages (20 -> 40 -> 60 -> 80 -> 100)
 *  - Hybrid Form vs Independent Variant progression & Crystal Attribute resolution
 *
 * Prepared for Phase 03.5.2 (Stat Growth System) without adding stat bonuses here.
 */

import type { RiderAttribute } from '../attributeSystem';
import {
  RIDER_BY_ID,
  RIDER_FORMS,
  resolveCanonicalRiderId,
} from '../riderDatabase';
import type { RiderFormDefinition } from '../riderDatabase';
import { EXP_MATERIAL_ORDER, getAttributeCrystalItemId } from './itemDatabase';
import type { AttributeCrystalId, ExpMaterialId } from './itemDatabase';

export interface LimitBreakStageConfig {
  /** Target stage index (1..4). */
  readonly stage: 1 | 2 | 3 | 4;
  /** Roman numeral label (I..IV). */
  readonly roman: 'I' | 'II' | 'III' | 'IV';
  /** Current level required to unlock this stage. */
  readonly requiredLevel: number;
  /** New maximum level unlocked after completing this stage. */
  readonly newLevelCap: number;
  /** Universal Rider Core cost. */
  readonly riderCoreCost: number;
  /** Attribute Crystal cost (canonical parent Rider base Attribute). */
  readonly attributeCrystalCost: number;
  /** Gold cost. */
  readonly goldCost: number;
}

export const PROGRESSION_CONFIG = {
  startingLevel: 1,
  maxLevel: 100,
  initialLevelCap: 20,
  maxLimitBreakStage: 4,
  /** Gold charged per 1 EXP actually accepted from material or EXP Credit upgrades. */
  goldPerMaterialExp: 2,
  /** Formula: base + linear * (level - 1) + quadratic * (level - 1)^2 */
  expFormula: {
    base: 100,
    linear: 20,
    quadratic: 2,
  },
  expMaterialOrder: EXP_MATERIAL_ORDER,
  limitBreakStages: [
    {
      stage: 1,
      roman: 'I',
      requiredLevel: 20,
      newLevelCap: 40,
      riderCoreCost: 5,
      attributeCrystalCost: 10,
      goldCost: 5000,
    },
    {
      stage: 2,
      roman: 'II',
      requiredLevel: 40,
      newLevelCap: 60,
      riderCoreCost: 10,
      attributeCrystalCost: 20,
      goldCost: 15000,
    },
    {
      stage: 3,
      roman: 'III',
      requiredLevel: 60,
      newLevelCap: 80,
      riderCoreCost: 20,
      attributeCrystalCost: 40,
      goldCost: 40000,
    },
    {
      stage: 4,
      roman: 'IV',
      requiredLevel: 80,
      newLevelCap: 100,
      riderCoreCost: 40,
      attributeCrystalCost: 80,
      goldCost: 100000,
    },
  ] as readonly LimitBreakStageConfig[],
} as const;

export function getLimitBreakRomanLabel(stage: number): string {
  const clamped = Math.max(0, Math.min(PROGRESSION_CONFIG.maxLimitBreakStage, Math.floor(stage)));
  if (clamped === 0) return '0';
  const cfg = PROGRESSION_CONFIG.limitBreakStages.find((s) => s.stage === clamped);
  return cfg ? cfg.roman : String(clamped);
}

/**
 * EXP required to advance from `level` to `level + 1`.
 * Returns `null` at Level 100 (maximum level) or for invalid levels.
 * Formula: 100 + 20 * (Level - 1) + 2 * (Level - 1)^2
 */
export function getExpRequiredForNextLevel(level: number): number | null {
  if (!Number.isInteger(level) || level < PROGRESSION_CONFIG.startingLevel) {
    return null;
  }
  if (level >= PROGRESSION_CONFIG.maxLevel) {
    return null;
  }
  const offset = level - 1;
  const { base, linear, quadratic } = PROGRESSION_CONFIG.expFormula;
  return base + linear * offset + quadratic * offset * offset;
}

/**
 * Total cumulative EXP needed from `(level, currentExp)` to reach `targetCap`.
 * Never exceeds Level 100 or returns negative values.
 */
export function getExpRoomToCap(
  level: number,
  currentExp: number,
  levelCap: number
): number {
  const safeCap = Math.min(PROGRESSION_CONFIG.maxLevel, Math.max(PROGRESSION_CONFIG.startingLevel, Math.floor(levelCap)));
  if (!Number.isInteger(level) || level >= safeCap) {
    return 0;
  }
  const safeCurrentExp =
    typeof currentExp === 'number' && Number.isFinite(currentExp) && currentExp > 0
      ? Math.floor(currentExp)
      : 0;

  let room = 0;
  for (let lv = level; lv < safeCap; lv++) {
    const req = getExpRequiredForNextLevel(lv);
    if (req === null) break;
    if (lv === level) {
      room += Math.max(0, req - safeCurrentExp);
    } else {
      room += req;
    }
  }
  return Math.max(0, room);
}

/**
 * Derives the current unlocked Level Cap from `limitBreakStage`.
 * Single authoritative derivation — never store redundant levelCap in saves.
 */
export function getLevelCapForLimitBreakStage(stage: number): number {
  if (typeof stage !== 'number' || !Number.isFinite(stage)) {
    return PROGRESSION_CONFIG.initialLevelCap;
  }
  const clamped = Math.max(
    0,
    Math.min(PROGRESSION_CONFIG.maxLimitBreakStage, Math.floor(stage))
  );
  if (clamped === 0) {
    return PROGRESSION_CONFIG.initialLevelCap;
  }
  const cfg = PROGRESSION_CONFIG.limitBreakStages.find((s) => s.stage === clamped);
  return cfg ? cfg.newLevelCap : PROGRESSION_CONFIG.initialLevelCap;
}

/**
 * Derives the minimum compatible Limit Break stage for a given Level.
 * Used during backward-compatible migration of legacy saves above Level 20.
 */
export function deriveMinLimitBreakStageForLevel(level: number): number {
  if (typeof level !== 'number' || !Number.isFinite(level) || level <= PROGRESSION_CONFIG.initialLevelCap) {
    return 0;
  }
  for (const cfg of PROGRESSION_CONFIG.limitBreakStages) {
    if (level <= cfg.newLevelCap) {
      return cfg.stage;
    }
  }
  return PROGRESSION_CONFIG.maxLimitBreakStage;
}

/**
 * Returns the next sequential Limit Break stage configuration, or `null` at stage 4.
 */
export function getNextLimitBreakStageConfig(
  currentStage: number
): LimitBreakStageConfig | null {
  if (typeof currentStage !== 'number' || !Number.isFinite(currentStage)) {
    return PROGRESSION_CONFIG.limitBreakStages[0];
  }
  const safeStage = Math.max(0, Math.floor(currentStage));
  if (safeStage >= PROGRESSION_CONFIG.maxLimitBreakStage) {
    return null;
  }
  return (
    PROGRESSION_CONFIG.limitBreakStages.find((s) => s.stage === safeStage + 1) ??
    null
  );
}

/**
 * Resolves the authoritative Rider ID whose progression record applies:
 *  - BASE_FORM & UNLOCKABLE_FORM (Hybrid Forms) share their parent Rider's progression.
 *  - INDEPENDENT_VARIANT maintains separate progression via `independentRiderId`.
 */
export function resolveProgressionRiderId(
  riderId: string,
  form?: RiderFormDefinition | string | null,
  forms: readonly RiderFormDefinition[] = RIDER_FORMS
): string {
  const formDef =
    typeof form === 'string'
      ? forms.find((f) => f.formId === form) ?? null
      : form ?? null;

  if (formDef) {
    if (
      formDef.formType === 'INDEPENDENT_VARIANT' &&
      formDef.independentRiderId &&
      RIDER_BY_ID[formDef.independentRiderId]
    ) {
      return formDef.independentRiderId;
    }
    return resolveCanonicalRiderId(formDef.parentRiderId);
  }
  return resolveCanonicalRiderId(riderId);
}

/**
 * Resolves the Attribute Crystal type required for Limit Break:
 *  - Hybrid Forms (BASE_FORM / UNLOCKABLE_FORM) ALWAYS use the canonical parent
 *    Rider's base Attribute, even if the form has an `attributeOverride`.
 *  - Independent Variants use their own linked Rider's base Attribute.
 */
export function resolveLimitBreakCrystalAttribute(
  riderId: string,
  form?: RiderFormDefinition | string | null,
  forms: readonly RiderFormDefinition[] = RIDER_FORMS
): RiderAttribute {
  const progressionRiderId = resolveProgressionRiderId(riderId, form, forms);
  const targetRider = RIDER_BY_ID[progressionRiderId];
  return targetRider ? targetRider.attribute : 'FORCE';
}

export function resolveLimitBreakCrystalItemId(
  riderId: string,
  form?: RiderFormDefinition | string | null,
  forms: readonly RiderFormDefinition[] = RIDER_FORMS
): AttributeCrystalId {
  return getAttributeCrystalItemId(
    resolveLimitBreakCrystalAttribute(riderId, form, forms)
  );
}

export type MaterialSelection = Readonly<Partial<Record<ExpMaterialId, number>>>;

export interface CompleteMaterialSelection {
  rider_memory_basic: number;
  rider_memory_advanced: number;
  rider_memory_premium: number;
}

export function normalizeEmptyMaterialSelection(): CompleteMaterialSelection {
  return {
    rider_memory_basic: 0,
    rider_memory_advanced: 0,
    rider_memory_premium: 0,
  };
}
