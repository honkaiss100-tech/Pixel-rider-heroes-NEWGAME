/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.3.2 Element Resolver
 *
 * Preserves the five-element system:
 *   FIRE > WIND > WATER > FIRE
 *   LIGHT <-> DARK (mutual advantage)
 *   Same-element or missing/null placeholder element = neutral (1.00)
 *
 * True Damage always resolves to 1.00 neutral.
 * Damage Over Time resolves to 1.00 neutral unless explicitly opted in.
 */

import { ELEMENTS, ELEMENT_ADVANTAGE_CONFIG } from '../../riderDatabase';
import type { ElementId } from '../../riderDatabase';
import { DAMAGE_CONFIG } from './damageConfig';
import type { DamageType, ElementRelationship } from './damageTypes';

export interface ElementResolution {
  readonly elementMultiplier: number;
  readonly elementRelationship: ElementRelationship;
}

export function isValidElementOrNull(value: unknown): value is ElementId | null | undefined {
  if (value === null || value === undefined) {
    return true;
  }
  return typeof value === 'string' && value in ELEMENTS;
}

export function resolveElementRelationship(
  attackerElement: ElementId | null | undefined,
  targetElement: ElementId | null | undefined,
  damageType: DamageType = 'direct',
  options?: { readonly enableElementForDot?: boolean }
): ElementResolution {
  // True Damage always bypasses elemental advantage and disadvantage.
  if (damageType === 'true') {
    return {
      elementMultiplier: DAMAGE_CONFIG.elementalNeutral,
      elementRelationship: 'neutral',
    };
  }

  // Damage Over Time uses neutral element unless explicitly enabled by status effect definition.
  if (damageType === 'damageOverTime' && !options?.enableElementForDot) {
    return {
      elementMultiplier: DAMAGE_CONFIG.elementalNeutral,
      elementRelationship: 'neutral',
    };
  }

  if (!attackerElement || !targetElement) {
    return {
      elementMultiplier: DAMAGE_CONFIG.elementalNeutral,
      elementRelationship: 'neutral',
    };
  }

  if (ELEMENT_ADVANTAGE_CONFIG.strongAgainst[attackerElement].includes(targetElement)) {
    return {
      elementMultiplier: DAMAGE_CONFIG.elementalAdvantage,
      elementRelationship: 'advantage',
    };
  }

  if (ELEMENT_ADVANTAGE_CONFIG.weakAgainst[attackerElement].includes(targetElement)) {
    return {
      elementMultiplier: DAMAGE_CONFIG.elementalDisadvantage,
      elementRelationship: 'disadvantage',
    };
  }

  return {
    elementMultiplier: DAMAGE_CONFIG.elementalNeutral,
    elementRelationship: 'neutral',
  };
}
