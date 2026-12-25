/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 03.4.2-C Centralized Attribute System
 *
 * Single authoritative source of truth for:
 *  - 5 Official Rider Attributes (FORCE, TECH, NATURE, COSMIC, MYSTIC)
 *  - Official colors, icon asset paths, descriptions, sort order
 *  - Authoritative 5×5 Attribute Advantage Matrix (1.20 / 1.00 / 0.90)
 *  - Legacy Element category compatibility mapping (NOT for Rider re-assignment!)
 *  - Safe, deterministic, idempotent migration helpers for legacy filters/saves
 */

export type RiderAttribute = 'FORCE' | 'TECH' | 'NATURE' | 'COSMIC' | 'MYSTIC';

/** Legacy Element ID retained strictly for backward-compatible category/filter migration. */
export type LegacyElementId = 'FIRE' | 'WATER' | 'WIND' | 'LIGHT' | 'DARK';

export interface AttributeDefinition {
  readonly id: RiderAttribute;
  readonly displayName: string;
  readonly color: string;
  readonly description: string;
  readonly iconAsset: string;
  readonly iconKey:
    | 'pixel_flame'
    | 'pixel_microchip'
    | 'pixel_leaf'
    | 'pixel_cosmic_star'
    | 'pixel_arcane_gem';
  readonly sortOrder: number;
}

export const ATTRIBUTE_ORDER: readonly RiderAttribute[] = [
  'FORCE',
  'TECH',
  'NATURE',
  'COSMIC',
  'MYSTIC',
];

export const ATTRIBUTES: Readonly<Record<RiderAttribute, AttributeDefinition>> = {
  FORCE: {
    id: 'FORCE',
    displayName: 'Force',
    color: '#EF4444',
    description:
      'Raw destructive strength and kinetic power. Strong against Nature, weak against Tech.',
    iconAsset: '/assets/ui/attributes/attribute_force.png',
    iconKey: 'pixel_flame',
    sortOrder: 1,
  },
  TECH: {
    id: 'TECH',
    displayName: 'Tech',
    color: '#3B82F6',
    description:
      'Precision engineering, armor systems, and science. Strong against Force, weak against Nature.',
    iconAsset: '/assets/ui/attributes/attribute_tech.png',
    iconKey: 'pixel_microchip',
    sortOrder: 2,
  },
  NATURE: {
    id: 'NATURE',
    displayName: 'Nature',
    color: '#22C55E',
    description:
      'Organic instinct, wind, flora, and primal energy. Strong against Tech, weak against Force.',
    iconAsset: '/assets/ui/attributes/attribute_nature.png',
    iconKey: 'pixel_leaf',
    sortOrder: 3,
  },
  COSMIC: {
    id: 'COSMIC',
    displayName: 'Cosmic',
    color: '#EAB308',
    description:
      'Celestial, dimensional, and transcendent power. Mutually effective against Mystic.',
    iconAsset: '/assets/ui/attributes/attribute_cosmic.png',
    iconKey: 'pixel_cosmic_star',
    sortOrder: 4,
  },
  MYSTIC: {
    id: 'MYSTIC',
    displayName: 'Mystic',
    color: '#A855F7',
    description:
      'Arcane, spectral, and supernatural authority. Mutually effective against Cosmic.',
    iconAsset: '/assets/ui/attributes/attribute_mystic.png',
    iconKey: 'pixel_arcane_gem',
    sortOrder: 5,
  },
};

/**
 * Legacy Element -> Attribute category compatibility mapping.
 *
 * IMPORTANT: Used ONLY for migrating legacy filter preferences or legacy
 * category references. Individual Rider Attributes are NEVER derived from
 * this map — they come directly from the authoritative RIDER_DATABASE table.
 */
export const LEGACY_ELEMENT_TO_ATTRIBUTE: Readonly<
  Record<LegacyElementId, RiderAttribute>
> = {
  FIRE: 'FORCE',
  WATER: 'TECH',
  WIND: 'NATURE',
  LIGHT: 'COSMIC',
  DARK: 'MYSTIC',
};

export const ATTRIBUTE_TO_LEGACY_ELEMENT: Readonly<
  Record<RiderAttribute, LegacyElementId>
> = {
  FORCE: 'FIRE',
  TECH: 'WATER',
  NATURE: 'WIND',
  COSMIC: 'LIGHT',
  MYSTIC: 'DARK',
};

/**
 * Authoritative 5×5 Attribute Advantage Matrix.
 * Row = Attacker Attribute, Column = Defender Attribute.
 *
 *   FORCE  > NATURE > TECH > FORCE  (1.20x advantage / 0.90x disadvantage)
 *   COSMIC <-> MYSTIC               (1.20x mutual advantage)
 *   All other matchups              (1.00x neutral)
 */
export const ATTRIBUTE_ADVANTAGE_MATRIX: Readonly<
  Record<RiderAttribute, Readonly<Record<RiderAttribute, number>>>
> = {
  FORCE: {
    FORCE: 1.0,
    TECH: 0.9,
    NATURE: 1.2,
    COSMIC: 1.0,
    MYSTIC: 1.0,
  },
  TECH: {
    FORCE: 1.2,
    TECH: 1.0,
    NATURE: 0.9,
    COSMIC: 1.0,
    MYSTIC: 1.0,
  },
  NATURE: {
    FORCE: 0.9,
    TECH: 1.2,
    NATURE: 1.0,
    COSMIC: 1.0,
    MYSTIC: 1.0,
  },
  COSMIC: {
    FORCE: 1.0,
    TECH: 1.0,
    NATURE: 1.0,
    COSMIC: 1.0,
    MYSTIC: 1.2,
  },
  MYSTIC: {
    FORCE: 1.0,
    TECH: 1.0,
    NATURE: 1.0,
    COSMIC: 1.2,
    MYSTIC: 1.0,
  },
};

export const ATTRIBUTE_MULTIPLIERS = {
  advantage: 1.2,
  neutral: 1.0,
  disadvantage: 0.9,
} as const;

/**
 * Centralized derived configuration mirroring ATTRIBUTE_ADVANTAGE_MATRIX.
 */
export const ATTRIBUTE_ADVANTAGE_CONFIG = {
  multipliers: ATTRIBUTE_MULTIPLIERS,
  matrix: ATTRIBUTE_ADVANTAGE_MATRIX,
  strongAgainst: {
    FORCE: ['NATURE'],
    TECH: ['FORCE'],
    NATURE: ['TECH'],
    COSMIC: ['MYSTIC'],
    MYSTIC: ['COSMIC'],
  } as Readonly<Record<RiderAttribute, readonly RiderAttribute[]>>,
  weakAgainst: {
    FORCE: ['TECH'],
    TECH: ['NATURE'],
    NATURE: ['FORCE'],
    COSMIC: [],
    MYSTIC: [],
  } as Readonly<Record<RiderAttribute, readonly RiderAttribute[]>>,
} as const;

export function isValidAttribute(value: unknown): value is RiderAttribute {
  return typeof value === 'string' && value in ATTRIBUTES;
}

export function isLegacyElementId(value: unknown): value is LegacyElementId {
  return typeof value === 'string' && value in LEGACY_ELEMENT_TO_ATTRIBUTE;
}

export function isValidAttributeOrLegacyElement(
  value: unknown
): value is RiderAttribute | LegacyElementId {
  return isValidAttribute(value) || isLegacyElementId(value);
}

/**
 * Looks up the authoritative multiplier directly from the 5×5 matrix.
 */
export function getAttributeMultiplier(
  attacker: RiderAttribute,
  defender: RiderAttribute
): number {
  const row = ATTRIBUTE_ADVANTAGE_MATRIX[attacker];
  if (!row) return ATTRIBUTE_MULTIPLIERS.neutral;
  const value = row[defender];
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : ATTRIBUTE_MULTIPLIERS.neutral;
}

/**
 * Derives the attacking Attribute that has an advantage (> 1.00×) against the
 * specified defender Attribute directly from the centralized 5×5 matrix.
 * Used by Decade's Attack Ride: Dimension Slash (single-effect override only).
 */
export function resolveAdvantageousAttributeAgainst(
  defender: RiderAttribute | null | undefined
): RiderAttribute | null {
  if (!defender || !isValidAttribute(defender)) {
    return null;
  }
  for (const candidate of ATTRIBUTE_ORDER) {
    if (getAttributeMultiplier(candidate, defender) > ATTRIBUTE_MULTIPLIERS.neutral) {
      return candidate;
    }
  }
  return null;
}

export interface AttributeMigrationOutcome {
  readonly attribute: RiderAttribute | null;
  readonly migrated: boolean;
  readonly source: 'canonical' | 'legacy_mapped' | 'unknown' | 'empty';
  readonly rawValue: unknown;
}

/**
 * Safely and deterministically migrates an Attribute or legacy Element category
 * value without silently guessing unknown/corrupted strings.
 * Running this repeatedly on an already-migrated canonical value is idempotent.
 */
export function migrateLegacyAttributeValue(
  rawValue: unknown
): AttributeMigrationOutcome {
  if (rawValue === null || rawValue === undefined || rawValue === '') {
    return { attribute: null, migrated: false, source: 'empty', rawValue };
  }
  if (isValidAttribute(rawValue)) {
    return {
      attribute: rawValue,
      migrated: false,
      source: 'canonical',
      rawValue,
    };
  }
  if (isLegacyElementId(rawValue)) {
    return {
      attribute: LEGACY_ELEMENT_TO_ATTRIBUTE[rawValue],
      migrated: true,
      source: 'legacy_mapped',
      rawValue,
    };
  }
  return {
    attribute: null,
    migrated: false,
    source: 'unknown',
    rawValue,
  };
}

/**
 * Migrates a saved filter value ('ALL' | Attribute | LegacyElementId) safely.
 * Unknown values safely fall back to 'ALL' without throwing or corrupting state.
 */
export function migrateAttributeFilter(
  rawFilter: unknown
): 'ALL' | RiderAttribute {
  if (rawFilter === 'ALL' || rawFilter === null || rawFilter === undefined) {
    return 'ALL';
  }
  const outcome = migrateLegacyAttributeValue(rawFilter);
  return outcome.attribute ?? 'ALL';
}

export function getAttributeDisplayName(
  attribute: RiderAttribute | null | undefined
): string {
  if (!attribute || !isValidAttribute(attribute)) {
    return 'Neutral';
  }
  return ATTRIBUTES[attribute].displayName;
}

export function getAttributeColor(
  attribute: RiderAttribute | null | undefined
): string {
  if (!attribute || !isValidAttribute(attribute)) {
    return '#9299A6';
  }
  return ATTRIBUTES[attribute].color;
}
