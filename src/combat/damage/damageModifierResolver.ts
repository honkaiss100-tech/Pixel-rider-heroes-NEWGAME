/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.3.2 Damage Modifier Resolver
 *
 * Stacking rules:
 *   - Modifiers within the SAME category stack ADDITIVELY.
 *   - DIFFERENT modifier categories stack MULTIPLICATIVELY.
 *   - Reduction categories clamp at 0.00 minimum (never negative damage).
 *   - DoT and True Damage do NOT inherit direct-attack-only modifiers
 *     unless explicitly marked compatible.
 */

import { DAMAGE_CONFIG, isValidFiniteNumber } from './damageConfig';
import type {
  DamageModifier,
  DamageModifierBreakdown,
  DamageModifierCategory,
  DamageType,
} from './damageTypes';

const VALID_MODIFIER_CATEGORIES = new Set<DamageModifierCategory>([
  'damageDealtIncrease',
  'damageDealtReduction',
  'damageReceivedIncrease',
  'damageReceivedReduction',
  'skillModifier',
  'conditionalModifier',
]);

export interface DamageModifierResolutionSuccess {
  readonly ok: true;
  readonly breakdown: DamageModifierBreakdown;
}

export interface DamageModifierResolutionError {
  readonly ok: false;
  readonly message: string;
}

export function isModifierApplicableToDamageType(
  modifier: DamageModifier,
  damageType: DamageType
): boolean {
  if (damageType === 'direct') {
    return modifier.appliesToDirect !== false;
  }
  if (damageType === 'damageOverTime') {
    return modifier.appliesToDot === true;
  }
  // True Damage: ordinary Damage Dealt / Damage Received modifiers do not affect
  // True Damage unless explicitly marked compatible (or global config enables it).
  return (
    modifier.appliesToTrueDamage === true ||
    DAMAGE_CONFIG.ordinaryModifiersAffectTrueDamage
  );
}

export function resolveDamageModifiers(
  modifiers: readonly DamageModifier[] | undefined,
  damageType: DamageType
): DamageModifierResolutionSuccess | DamageModifierResolutionError {
  let dealtIncreaseSum = 0;
  let dealtReductionSum = 0;
  let receivedIncreaseSum = 0;
  let receivedReductionSum = 0;
  let skillModifierSum = 0;
  let conditionalModifierSum = 0;
  const appliedModifierLabels: string[] = [];

  if (modifiers) {
    for (let i = 0; i < modifiers.length; i += 1) {
      const mod = modifiers[i];
      if (!mod || typeof mod !== 'object') {
        return {
          ok: false,
          message: `Modifier at index ${i} is missing or invalid.`,
        };
      }
      if (!VALID_MODIFIER_CATEGORIES.has(mod.category)) {
        return {
          ok: false,
          message: `Unknown damage modifier category "${String(mod.category)}".`,
        };
      }
      if (!isValidFiniteNumber(mod.value)) {
        return {
          ok: false,
          message: `Modifier "${mod.label ?? mod.id ?? i}" has non-finite value.`,
        };
      }
      if (!isModifierApplicableToDamageType(mod, damageType)) {
        continue;
      }

      if (mod.label) {
        appliedModifierLabels.push(mod.label);
      }

      switch (mod.category) {
        case 'damageDealtIncrease':
          dealtIncreaseSum += mod.value;
          break;
        case 'damageDealtReduction':
          dealtReductionSum += mod.value;
          break;
        case 'damageReceivedIncrease':
          receivedIncreaseSum += mod.value;
          break;
        case 'damageReceivedReduction':
          receivedReductionSum += mod.value;
          break;
        case 'skillModifier':
          skillModifierSum += mod.value;
          break;
        case 'conditionalModifier':
          conditionalModifierSum += mod.value;
          break;
      }
    }
  }

  const damageDealtIncreaseMultiplier = Math.max(0, 1 + dealtIncreaseSum);
  const damageDealtReductionMultiplier = Math.max(0, 1 - dealtReductionSum);
  const damageReceivedIncreaseMultiplier = Math.max(0, 1 + receivedIncreaseSum);
  const damageReceivedReductionMultiplier = Math.max(0, 1 - receivedReductionSum);
  const skillModifierMultiplier = Math.max(0, 1 + skillModifierSum);
  const conditionalModifierMultiplier = Math.max(0, 1 + conditionalModifierSum);

  const combinedMultiplier =
    damageDealtIncreaseMultiplier *
    damageDealtReductionMultiplier *
    damageReceivedIncreaseMultiplier *
    damageReceivedReductionMultiplier *
    skillModifierMultiplier *
    conditionalModifierMultiplier;

  return {
    ok: true,
    breakdown: {
      damageDealtIncreaseMultiplier,
      damageDealtReductionMultiplier,
      damageReceivedIncreaseMultiplier,
      damageReceivedReductionMultiplier,
      skillModifierMultiplier,
      conditionalModifierMultiplier,
      combinedMultiplier,
      appliedModifierLabels,
    },
  };
}
