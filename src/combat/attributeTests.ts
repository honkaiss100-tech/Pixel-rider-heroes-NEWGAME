/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 03.4.2-C Attribute Redesign Validation Suite
 *
 * Pure, deterministic, isolated verification covering:
 * - Centralized 5-Attribute Registry & 5×5 Advantage Matrix (all 25 pairs)
 * - Damage Engine integration (Tests A–L, 1,000 base damage -> 1200 / 1000 / 900)
 * - Authoritative 20 Heisei Rider Attribute Assignments & exact 5/6/4/2/3 distribution
 * - Form Attribute Resolution (Inheritance, attributeOverride, legacy elementOverride,
 *   INDEPENDENT_VARIANT, battle-entry snapshot immutability)
 * - Legacy Category Migration Safety & Idempotency + Player Save field preservation
 * - Invalid Attribute rejection (INVALID_ATTRIBUTE)
 *
 * Never mutates permanent databases, rosters, or player saves.
 */

import {
  ATTRIBUTES,
  ATTRIBUTE_ADVANTAGE_MATRIX,
  ATTRIBUTE_ORDER,
  LEGACY_ELEMENT_TO_ATTRIBUTE,
  getAttributeMultiplier,
  isLegacyElementId,
  isValidAttribute,
  migrateAttributeFilter,
  migrateLegacyAttributeValue,
} from '../attributeSystem';
import type { LegacyElementId, RiderAttribute } from '../attributeSystem';
import {
  AUTHORITATIVE_RIDER_ATTRIBUTES,
  RIDER_BY_ID,
  RIDER_DATABASE,
  getRiderBaseForm,
  loadPlayerRoster,
  resolveEffectiveFormTraits,
  validateHybridForms,
  validateRiderDatabase,
} from '../riderDatabase';
import type { RiderFormDefinition } from '../riderDatabase';
import {
  createDevPrototypeSnapshot,
  initializeCombatSessionFromSnapshot,
} from '../combatState';
import { calculateDamage, resolveAttributeRelationship } from './damage';
import type { CombatStats } from '../combatState';
import type { DamageUnitSnapshot } from './damage/damageTypes';

export interface AttributeTestCaseResult {
  readonly id: string;
  readonly name: string;
  readonly passed: boolean;
  readonly details: string;
}

export interface AttributeTestSuiteReport {
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
  readonly results: readonly AttributeTestCaseResult[];
}

function makeStats(overrides?: Partial<CombatStats>): CombatStats {
  return {
    hp: 3000,
    attack: 2000,
    defense: 100,
    speed: 100,
    criticalRate: 0,
    criticalDamage: 150,
    effectHitRate: 0,
    effectResistance: 0,
    blockRate: 0,
    healingBonus: 0,
    ...overrides,
  };
}

function makeUnit(
  battleUnitId: string,
  attribute: RiderAttribute | null,
  overrides?: Partial<Omit<DamageUnitSnapshot, 'battleUnitId' | 'effectiveStats'>> & {
    stats?: Partial<CombatStats>;
  }
): DamageUnitSnapshot {
  const stats = makeStats(overrides?.stats);
  return {
    battleUnitId,
    side: overrides?.side ?? (battleUnitId.startsWith('e') ? 'enemy' : 'player'),
    attribute,
    element: attribute,
    effectiveStats: stats,
    maxHp: overrides?.maxHp ?? stats.hp,
    currentHp: overrides?.currentHp ?? stats.hp,
    currentShield: overrides?.currentShield ?? 0,
    lifeState: overrides?.lifeState ?? 'alive',
  };
}

function assertEqual(actual: unknown, expected: unknown, label: string): void {
  if (actual !== expected) {
    throw new Error(`${label}: expected ${String(expected)}, got ${String(actual)}`);
  }
}

function assertClose(actual: number, expected: number, label: string, eps = 1e-6): void {
  if (!Number.isFinite(actual) || Math.abs(actual - expected) > eps) {
    throw new Error(`${label}: expected ${expected}, got ${actual}`);
  }
}

function assertTrue(condition: boolean, label: string): void {
  if (!condition) {
    throw new Error(`Assertion failed: ${label}`);
  }
}

function runTest(id: string, name: string, fn: () => string): AttributeTestCaseResult {
  try {
    return { id, name, passed: true, details: fn() };
  } catch (err) {
    return {
      id,
      name,
      passed: false,
      details: err instanceof Error ? err.message : String(err),
    };
  }
}

const EXPECTED_MATRIX: Readonly<Record<RiderAttribute, Readonly<Record<RiderAttribute, number>>>> = {
  FORCE: { FORCE: 1.0, TECH: 0.9, NATURE: 1.2, COSMIC: 1.0, MYSTIC: 1.0 },
  TECH: { FORCE: 1.2, TECH: 1.0, NATURE: 0.9, COSMIC: 1.0, MYSTIC: 1.0 },
  NATURE: { FORCE: 0.9, TECH: 1.2, NATURE: 1.0, COSMIC: 1.0, MYSTIC: 1.0 },
  COSMIC: { FORCE: 1.0, TECH: 1.0, NATURE: 1.0, COSMIC: 1.0, MYSTIC: 1.2 },
  MYSTIC: { FORCE: 1.0, TECH: 1.0, NATURE: 1.0, COSMIC: 1.2, MYSTIC: 1.0 },
};

const EXPECTED_RIDER_TABLE: readonly [string, RiderAttribute][] = [
  ['heisei_01_kuuga', 'FORCE'],
  ['heisei_02_agito', 'COSMIC'],
  ['heisei_03_ryuki', 'FORCE'],
  ['heisei_04_faiz', 'TECH'],
  ['heisei_05_blade', 'TECH'],
  ['heisei_06_hibiki', 'MYSTIC'],
  ['heisei_07_kabuto', 'NATURE'],
  ['heisei_08_den_o', 'FORCE'],
  ['heisei_09_kiva', 'MYSTIC'],
  ['heisei_10_decade', 'COSMIC'],
  ['heisei_11_w', 'NATURE'],
  ['heisei_12_ooo', 'NATURE'],
  ['heisei_13_fourze', 'TECH'],
  ['heisei_14_wizard', 'FORCE'],
  ['heisei_15_gaim', 'NATURE'],
  ['heisei_16_drive', 'TECH'],
  ['heisei_17_ghost', 'FORCE'],
  ['heisei_18_ex_aid', 'TECH'],
  ['heisei_19_build', 'TECH'],
  ['heisei_20_zi_o', 'MYSTIC'],
];

const EXPECTED_DISTRIBUTION: Readonly<Record<RiderAttribute, number>> = {
  FORCE: 5,
  TECH: 6,
  NATURE: 4,
  COSMIC: 2,
  MYSTIC: 3,
};

export function runAllAttributeTests(): AttributeTestSuiteReport {
  const results: AttributeTestCaseResult[] = [];

  // 1. Registry & Asset Paths
  results.push(
    runTest('ATTR_REGISTRY', 'Registry — 5 Official Attributes, Colors & Asset Paths', () => {
      assertEqual(ATTRIBUTE_ORDER.length, 5, 'ATTRIBUTE_ORDER length');
      const expectedColors: Record<RiderAttribute, string> = {
        FORCE: '#EF4444',
        TECH: '#3B82F6',
        NATURE: '#22C55E',
        COSMIC: '#EAB308',
        MYSTIC: '#A855F7',
      };
      for (const attr of ATTRIBUTE_ORDER) {
        const def = ATTRIBUTES[attr];
        assertEqual(def.id, attr, `${attr}.id`);
        assertEqual(def.color.toUpperCase(), expectedColors[attr], `${attr}.color`);
        assertEqual(
          def.iconAsset,
          `/assets/ui/attributes/attribute_${attr.toLowerCase()}.png`,
          `${attr}.iconAsset`
        );
      }
      return '5 Attributes registered with exact hex colors & canonical PNG icon paths';
    })
  );

  // 2. Full 5×5 Advantage Matrix via getAttributeMultiplier & resolveAttributeRelationship
  results.push(
    runTest('ATTR_MATRIX_25', 'Matrix — All 25 Advantage Pairs Verified', () => {
      let checked = 0;
      for (const atk of ATTRIBUTE_ORDER) {
        for (const def of ATTRIBUTE_ORDER) {
          const expected = EXPECTED_MATRIX[atk][def];
          assertClose(ATTRIBUTE_ADVANTAGE_MATRIX[atk][def], expected, `MATRIX[${atk}][${def}]`);
          assertClose(getAttributeMultiplier(atk, def), expected, `getAttributeMultiplier(${atk},${def})`);
          const rel = resolveAttributeRelationship(atk, def, 'direct');
          assertClose(rel.attributeMultiplier, expected, `resolveAttributeRelationship(${atk},${def})`);
          assertClose(rel.elementMultiplier, expected, `compat elementMultiplier(${atk},${def})`);
          const expectedRel =
            expected > 1 ? 'advantage' : expected < 1 ? 'disadvantage' : 'neutral';
          assertEqual(rel.attributeRelationship, expectedRel, `rel(${atk},${def})`);
          checked += 1;
        }
      }
      return `All ${checked}/25 matrix cells match 1.20 / 1.00 / 0.90 exactly`;
    })
  );

  // 3. Damage Engine Tests A–L (Base = 1000 via ATK 2000 vs DEF 100 -> 1200 / 1000 / 900)
  results.push(
    runTest('ATTR_DMG_A_L', 'Combat — Tests A–L (1,000 Base Damage Matrix + Bypass Rules)', () => {
      const pairChecks: readonly [string, RiderAttribute | null, RiderAttribute | null, number][] = [
        ['A: FORCE→NATURE', 'FORCE', 'NATURE', 1200],
        ['B: FORCE→TECH', 'FORCE', 'TECH', 900],
        ['C: TECH→FORCE', 'TECH', 'FORCE', 1200],
        ['D: TECH→NATURE', 'TECH', 'NATURE', 900],
        ['E: NATURE→TECH', 'NATURE', 'TECH', 1200],
        ['F: NATURE→FORCE', 'NATURE', 'FORCE', 900],
        ['G: COSMIC→MYSTIC', 'COSMIC', 'MYSTIC', 1200],
        ['H: MYSTIC→COSMIC', 'MYSTIC', 'COSMIC', 1200],
        ['I: FORCE→FORCE', 'FORCE', 'FORCE', 1000],
        ['I2: COSMIC→COSMIC', 'COSMIC', 'COSMIC', 1000],
        ['I3: MYSTIC→MYSTIC', 'MYSTIC', 'MYSTIC', 1000],
        ['J: NEUTRAL null', null, 'FORCE', 1000],
        ['J2: Target null', 'TECH', null, 1000],
      ];

      for (const [label, atkAttr, defAttr, expectedDmg] of pairChecks) {
        const res = calculateDamage(
          makeUnit('p1', atkAttr),
          makeUnit('e1', defAttr),
          {
            attackerBattleUnitId: 'p1',
            targetBattleUnitId: 'e1',
            damageType: 'direct',
            damageSource: 'basic',
            scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
            forceCritical: false,
            forceBlock: false,
          }
        );
        assertTrue(res.ok, `${label} ok`);
        if (res.ok) {
          assertEqual(res.data.calculatedDamage, expectedDmg, label);
          assertClose(res.data.attributeMultiplier, expectedDmg / 1000, `${label} mult`);
        }
      }

      // Test K: True Damage bypasses Attribute advantage
      const trueRes = calculateDamage(
        makeUnit('p1', 'FORCE'),
        makeUnit('e1', 'NATURE'),
        {
          attackerBattleUnitId: 'p1',
          targetBattleUnitId: 'e1',
          damageType: 'true',
          damageSource: 'active',
          scalingComponents: [],
          flatDamage: 1000,
          forceCritical: false,
          forceBlock: false,
        }
      );
      assertTrue(trueRes.ok, 'K: True Damage ok');
      if (trueRes.ok) {
        assertEqual(trueRes.data.calculatedDamage, 1000, 'K: True Damage ignores FORCE>NATURE');
        assertClose(trueRes.data.attributeMultiplier, 1.0, 'K: True mult 1.00');
      }

      // Test L: DoT stays neutral by default, applies matrix when opted in
      const dotDefault = calculateDamage(
        makeUnit('p1', 'FORCE'),
        makeUnit('e1', 'NATURE'),
        {
          attackerBattleUnitId: 'p1',
          targetBattleUnitId: 'e1',
          damageType: 'damageOverTime',
          damageSource: 'statusEffect',
          scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
        }
      );
      assertTrue(dotDefault.ok, 'L1: DoT default ok');
      if (dotDefault.ok) {
        assertEqual(dotDefault.data.calculatedDamage, 1000, 'L1: DoT default neutral');
        assertClose(dotDefault.data.attributeMultiplier, 1.0, 'L1: DoT default mult');
      }

      const dotOptIn = calculateDamage(
        makeUnit('p1', 'FORCE'),
        makeUnit('e1', 'NATURE'),
        {
          attackerBattleUnitId: 'p1',
          targetBattleUnitId: 'e1',
          damageType: 'damageOverTime',
          damageSource: 'statusEffect',
          scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
          enableAttributeForDot: true,
        }
      );
      assertTrue(dotOptIn.ok, 'L2: DoT opt-in ok');
      if (dotOptIn.ok) {
        assertEqual(dotOptIn.data.calculatedDamage, 1200, 'L2: DoT opt-in uses matrix');
        assertClose(dotOptIn.data.attributeMultiplier, 1.2, 'L2: DoT opt-in mult');
      }

      return 'Tests A–L passed (1200 Adv, 1000 Neut/True/DoT, 900 Disadv, DoT opt-in=1200)';
    })
  );

  // 4. Authoritative 20-Rider Assignments & Exact Distribution
  results.push(
    runTest('ATTR_RIDERS_20', 'Database — All 20 Heisei Rider Assignments & 5/6/4/2/3 Count', () => {
      assertEqual(RIDER_DATABASE.length, 20, '20 Heisei Riders');
      const counts: Record<RiderAttribute, number> = {
        FORCE: 0,
        TECH: 0,
        NATURE: 0,
        COSMIC: 0,
        MYSTIC: 0,
      };
      for (const [riderId, expectedAttr] of EXPECTED_RIDER_TABLE) {
        const rider = RIDER_BY_ID[riderId];
        assertTrue(Boolean(rider), `Rider ${riderId} exists`);
        assertEqual(AUTHORITATIVE_RIDER_ATTRIBUTES[riderId], expectedAttr, `${riderId} auth table`);
        assertEqual(rider.attribute, expectedAttr, `${riderId}.attribute`);
        assertEqual(rider.element, expectedAttr, `${riderId}.element alias synced`);
        counts[rider.attribute] += 1;
      }
      // Explicitly highlight Den-O = FORCE
      assertEqual(RIDER_BY_ID.heisei_08_den_o.attribute, 'FORCE', 'Den-O Sword Form MUST be FORCE');

      for (const attr of ATTRIBUTE_ORDER) {
        assertEqual(counts[attr], EXPECTED_DISTRIBUTION[attr], `Distribution ${attr}`);
      }

      const dbReport = validateRiderDatabase();
      assertTrue(dbReport.valid, `validateRiderDatabase failed: ${dbReport.errors.join('; ')}`);
      const formReport = validateHybridForms();
      assertTrue(formReport.valid, `validateHybridForms failed: ${formReport.errors.join('; ')}`);

      return 'FORCE=5, TECH=6, NATURE=4, COSMIC=2, MYSTIC=3 (TOTAL=20); Den-O=FORCE verified';
    })
  );

  // 5. Form Attribute Resolution Tests A–E (Isolated, never mutates RIDER_DATABASE)
  results.push(
    runTest('ATTR_FORMS_A_E', 'Forms — Inheritance, Overrides, Legacy Fallback & Snapshot Isolation', () => {
      const kuuga = RIDER_BY_ID.heisei_01_kuuga; // FORCE
      const baseForm = getRiderBaseForm(kuuga.id);
      assertTrue(Boolean(baseForm), 'Kuuga base form exists');
      if (!baseForm) return '';

      // A: Inherits parent Rider attribute when no override
      const inherited = resolveEffectiveFormTraits(kuuga, baseForm);
      assertEqual(inherited.attribute, 'FORCE', 'A: Base inherits FORCE');
      assertEqual(inherited.element, 'FORCE', 'A: Alias synced');

      // B: Explicit attributeOverride wins
      const syntheticAttrOverride: RiderFormDefinition = {
        formId: 'test_kuuga_rising_tech',
        parentRiderId: kuuga.id,
        formName: 'Test Tech Override',
        formType: 'UNLOCKABLE_FORM',
        description: 'Isolated test fixture for attributeOverride.',
        attributeOverride: 'TECH',
        elementOverride: 'TECH',
        classOverride: null,
        statOverrides: null,
        skillReferences: null,
        assetReferences: null,
        unlockRequirement: null,
        independentRiderId: null,
        availabilityStatus: 'COMING_SOON',
      };
      const overridden = resolveEffectiveFormTraits(kuuga, syntheticAttrOverride);
      assertEqual(overridden.attribute, 'TECH', 'B: attributeOverride=TECH');
      assertEqual(overridden.element, 'TECH', 'B: alias=TECH');

      // C: Legacy elementOverride fallback (raw legacy string mapped safely)
      const syntheticLegacyOverride: RiderFormDefinition = {
        ...syntheticAttrOverride,
        formId: 'test_kuuga_legacy_wind',
        attributeOverride: null,
        elementOverride: 'WIND' as unknown as RiderAttribute,
      };
      const legacyResolved = resolveEffectiveFormTraits(kuuga, syntheticLegacyOverride);
      assertEqual(legacyResolved.attribute, 'NATURE', 'C: legacy WIND override -> NATURE');

      // D: Return to Base keeps parent Rider clean
      const backToBase = resolveEffectiveFormTraits(kuuga, baseForm);
      assertEqual(backToBase.attribute, 'FORCE', 'D: Base form unmutated FORCE');
      assertEqual(kuuga.attribute, 'FORCE', 'D: Parent rider unmutated FORCE');

      // E: Battle Init snapshot preserves unit attribute independently
      const snap = createDevPrototypeSnapshot();
      const session = initializeCombatSessionFromSnapshot(snap, { isDevFixtureSession: true });
      const firstPlayer = session.playerUnits[0];
      assertTrue(Boolean(firstPlayer), 'E: player unit exists');
      const expectedFirstAttr = RIDER_BY_ID[firstPlayer.riderId]?.attribute ?? null;
      assertEqual(firstPlayer.attribute, expectedFirstAttr, 'E: snapshot attribute matches Rider');
      assertEqual(firstPlayer.element, expectedFirstAttr, 'E: snapshot element alias matches');
      for (const enemy of session.enemyUnits) {
        assertEqual(enemy.attribute ?? null, null, `E: neutral dev enemy ${enemy.slotId} stays null`);
      }

      return 'Forms A–E passed (inherit, attributeOverride, legacy WIND→NATURE, unmutated base, snapshot)';
    })
  );

  // 6. Legacy Migration Safety, Idempotency & Save Field Preservation
  results.push(
    runTest('ATTR_MIGRATION', 'Migration — Legacy Mapping, Idempotency, Unknown Safety & Saves', () => {
      const legacyPairs: readonly [LegacyElementId, RiderAttribute][] = [
        ['FIRE', 'FORCE'],
        ['WATER', 'TECH'],
        ['WIND', 'NATURE'],
        ['LIGHT', 'COSMIC'],
        ['DARK', 'MYSTIC'],
      ];
      for (const [oldVal, newVal] of legacyPairs) {
        assertTrue(isLegacyElementId(oldVal), `${oldVal} detected as legacy`);
        assertEqual(LEGACY_ELEMENT_TO_ATTRIBUTE[oldVal], newVal, `map ${oldVal} -> ${newVal}`);
        assertEqual(migrateLegacyAttributeValue(oldVal).attribute, newVal, `migrate ${oldVal}`);
        assertEqual(migrateLegacyAttributeValue(oldVal).migrated, true, `migrate flag ${oldVal}`);
        assertEqual(migrateAttributeFilter(oldVal), newVal, `filter ${oldVal}`);
      }

      // Idempotency on canonical values
      for (const attr of ATTRIBUTE_ORDER) {
        assertTrue(isValidAttribute(attr), `${attr} valid`);
        const once = migrateLegacyAttributeValue(attr);
        assertEqual(once.attribute, attr, `${attr} idempotent`);
        assertEqual(once.migrated, false, `${attr} not re-migrated`);
        assertEqual(migrateLegacyAttributeValue(once.attribute).attribute, attr, `${attr} double idempotent`);
        assertEqual(migrateAttributeFilter(attr), attr, `filter ${attr}`);
      }

      // Unknown values never guessed or corrupted
      assertEqual(migrateLegacyAttributeValue('PLASMA').attribute, null, 'unknown -> null');
      assertEqual(migrateLegacyAttributeValue('PLASMA').source, 'unknown', 'unknown source');
      assertEqual(migrateLegacyAttributeValue('').attribute, null, 'empty -> null');
      assertEqual(migrateLegacyAttributeValue(null).attribute, null, 'null -> null');
      assertEqual(migrateAttributeFilter('ALL'), 'ALL', 'ALL filter preserved');
      assertEqual(migrateAttributeFilter('UNKNOWN_X'), 'ALL', 'unknown filter safely falls back to ALL');

      // Player roster save integrity (ownership/level/EXP/ascension/skillLevels/equipment/crest/potential/forms)
      const roster = loadPlayerRoster();
      const ownedIds = Object.keys(roster.ownedRiders);
      assertTrue(ownedIds.length >= 1, 'Starter ownership preserved');
      const rec = roster.ownedRiders[ownedIds[0]];
      assertTrue(Boolean(rec), 'Sample owned rider record exists');
      assertTrue(rec.level >= 1, 'Level preserved');
      assertTrue(rec.currentExp >= 0, 'EXP preserved');
      assertTrue(rec.limitBreakStage >= 0, 'Limit Break stage preserved');
      assertEqual(rec.ownershipStatus, 'OWNED', 'Ownership status preserved');

      return '5 legacy maps, idempotency, unknown safety & player save fields verified';
    })
  );

  // 7. Invalid Attribute Rejection Guard
  results.push(
    runTest('ATTR_INVALID_GUARD', 'Safety — Reject Invalid Attribute Values with INVALID_ATTRIBUTE', () => {
      const badAttacker: DamageUnitSnapshot = {
        ...makeUnit('p_bad', 'FORCE'),
        attribute: 'INVALID_ATTR' as unknown as RiderAttribute,
        element: 'INVALID_ATTR' as unknown as RiderAttribute,
      };
      const res = calculateDamage(badAttacker, makeUnit('e1', 'NATURE'), {
        attackerBattleUnitId: 'p_bad',
        targetBattleUnitId: 'e1',
        damageType: 'direct',
        damageSource: 'basic',
        scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
      });
      assertTrue(!res.ok, 'Invalid attribute must fail');
      if (!res.ok) {
        assertEqual(res.errorCode, 'INVALID_ATTRIBUTE', 'Returns INVALID_ATTRIBUTE');
      }
      return 'Invalid Attribute rejected deterministically with INVALID_ATTRIBUTE';
    })
  );

  const passed = results.filter((r) => r.passed).length;
  return {
    total: results.length,
    passed,
    failed: results.length - passed,
    results,
  };
}
