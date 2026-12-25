/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 03.4.2-C Attribute Resolver
 *
 * Uses the centralized 5×5 ATTRIBUTE_ADVANTAGE_MATRIX exclusively:
 *   FORCE  > NATURE > TECH > FORCE  (1.20x advantage / 0.90x disadvantage)
 *   COSMIC <-> MYSTIC               (1.20x mutual advantage)
 *   Same-attribute or null/neutral  (1.00x neutral)
 *
 * True Damage always resolves to 1.00 neutral.
 * Damage Over Time resolves to 1.00 neutral unless explicitly opted in.
 *
 * Legacy `resolveElementRelationship` / `isValidElementOrNull` exports remain
 * as thin compatibility delegates to the canonical Attribute resolver.
 */

import {
  getAttributeMultiplier,
  isValidAttribute,
} from '../../attributeSystem';
import type { RiderAttribute } from '../../attributeSystem';
import { DAMAGE_CONFIG } from './damageConfig';
import type { AttributeRelationship, DamageType } from './damageTypes';

export interface AttributeResolution {
  readonly attributeMultiplier: number;
  readonly attributeRelationship: AttributeRelationship;
  /** Compatibility aliases synchronized with attribute* fields. */
  readonly elementMultiplier: number;
  readonly elementRelationship: AttributeRelationship;
}

/** Compatibility alias for AttributeResolution. */
export type ElementResolution = AttributeResolution;

export function isValidAttributeOrNull(
  value: unknown
): value is RiderAttribute | null | undefined {
  if (value === null || value === undefined) {
    return true;
  }
  return isValidAttribute(value);
}

/** Compatibility alias for isValidAttributeOrNull. */
export const isValidElementOrNull = isValidAttributeOrNull;

export function resolveAttributeRelationship(
  attackerAttribute: RiderAttribute | null | undefined,
  targetAttribute: RiderAttribute | null | undefined,
  damageType: DamageType = 'direct',
  options?: {
    readonly enableAttributeForDot?: boolean;
    readonly enableElementForDot?: boolean;
  }
): AttributeResolution {
  const neutral: AttributeResolution = {
    attributeMultiplier: DAMAGE_CONFIG.attributeNeutral,
    attributeRelationship: 'neutral',
    elementMultiplier: DAMAGE_CONFIG.attributeNeutral,
    elementRelationship: 'neutral',
  };

  // True Damage always bypasses Attribute advantage and disadvantage.
  if (damageType === 'true') {
    return neutral;
  }

  // Damage Over Time stays neutral unless explicitly opted in by status effect definition.
  const dotEnabled =
    options?.enableAttributeForDot ?? options?.enableElementForDot ?? false;
  if (damageType === 'damageOverTime' && !dotEnabled) {
    return neutral;
  }

  if (!attackerAttribute || !targetAttribute) {
    return neutral;
  }

  const multiplier = getAttributeMultiplier(attackerAttribute, targetAttribute);
  let relationship: AttributeRelationship = 'neutral';
  if (multiplier > DAMAGE_CONFIG.attributeNeutral) {
    relationship = 'advantage';
  } else if (multiplier < DAMAGE_CONFIG.attributeNeutral) {
    relationship = 'disadvantage';
  }

  return {
    attributeMultiplier: multiplier,
    attributeRelationship: relationship,
    elementMultiplier: multiplier,
    elementRelationship: relationship,
  };
}

/** Compatibility alias delegating straight to resolveAttributeRelationship. */
export const resolveElementRelationship = resolveAttributeRelationship;
