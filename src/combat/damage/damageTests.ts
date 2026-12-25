/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.3.2 Damage Calculation Engine Validation Suite
 *
 * Covers Validation Tests A–K (Sections 39–49) and Additional Validation (Section 50).
 * Pure, deterministic, isolated test fixtures — never mutates permanent databases or saves.
 */

import {
  createDevPrototypeSnapshot,
  getCombatUnitById,
  getUnitCurrentHp,
  getUnitCurrentShield,
  initializeCombatSessionFromSnapshot,
  setUnitCurrentHp,
} from '../../combatState';
import type { CombatStats } from '../../combatState';
import {
  ATTRIBUTE_ORDER,
  RIDER_BY_ID,
  RIDER_DATABASE,
  validateRiderDatabase,
} from '../../riderDatabase';
import type { RiderAttribute } from '../../riderDatabase';
import {
  BATCH_01_SKILL_IDS,
  SKILL_DATABASE,
  getSkillById,
} from '../../skillDatabase';
import {
  DAMAGE_CONFIG,
  applyDamageResultToSession,
  buildDamageRequestsFromSkill,
  calculateAndApplyDamage,
  calculateAndApplyMultiHitDamage,
  calculateDamage,
  calculateMultiHitDamagePreview,
  createFixedRandomSource,
  createSeededRandomSource,
  decimalToPercentPoints,
  normalizeCombatStatsToRatios,
  percentPointsToDecimal,
  resolveAttributeRelationship,
} from './index';
import type { DamageUnitSnapshot } from './damageTypes';

export interface DamageTestCaseResult {
  readonly id: string;
  readonly name: string;
  readonly passed: boolean;
  readonly details: string;
}

export interface DamageTestSuiteReport {
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
  readonly results: readonly DamageTestCaseResult[];
}

function makeStats(overrides?: Partial<CombatStats>): CombatStats {
  return {
    hp: 2000,
    attack: 300,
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
  overrides?: Partial<Omit<DamageUnitSnapshot, 'battleUnitId' | 'effectiveStats'>> & {
    stats?: Partial<CombatStats>;
  }
): DamageUnitSnapshot {
  const stats = makeStats(overrides?.stats);
  const maxHp = overrides?.maxHp ?? stats.hp;
  return {
    battleUnitId,
    side: overrides?.side ?? (battleUnitId.startsWith('e') ? 'enemy' : 'player'),
    attribute: overrides?.attribute === undefined ? (overrides?.element === undefined ? 'FORCE' : overrides.element) : overrides.attribute,
    element: overrides?.element === undefined ? (overrides?.attribute === undefined ? 'FORCE' : overrides.attribute) : overrides.element,
    effectiveStats: stats,
    maxHp,
    currentHp: overrides?.currentHp ?? maxHp,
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

function runTest(id: string, name: string, fn: () => string): DamageTestCaseResult {
  try {
    const details = fn();
    return { id, name, passed: true, details };
  } catch (err) {
    return {
      id,
      name,
      passed: false,
      details: err instanceof Error ? err.message : String(err),
    };
  }
}

export function runAllDamageEngineTests(): DamageTestSuiteReport {
  const results: DamageTestCaseResult[] = [];

  // TEST A — BASIC DAMAGE
  results.push(
    runTest('TEST_A', 'Validation Test A — Basic Damage', () => {
      const attacker = makeUnit('p1', { attribute: 'FORCE', stats: { attack: 300 } });
      const target = makeUnit('e1', { attribute: 'FORCE', stats: { defense: 100 } });
      const out = calculateDamage(attacker, target, {
        attackerBattleUnitId: attacker.battleUnitId,
        targetBattleUnitId: target.battleUnitId,
        damageType: 'direct',
        damageSource: 'basic',
        scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
        forceCritical: false,
        forceBlock: false,
      });
      assertTrue(out.ok, 'Basic damage calculation succeeded');
      if (!out.ok) return '';
      assertEqual(out.data.rawDamage, 300, 'rawDamage');
      assertClose(out.data.defenseMultiplier, 0.5, 'defenseMultiplier');
      assertEqual(out.data.calculatedDamage, 150, 'calculatedDamage');
      return 'Raw=300, DefMult=0.50, Final=150';
    })
  );

  // TEST B — ATTRIBUTE ADVANTAGE (ALL 25 PAIRS + COSMIC/MYSTIC MUTUAL)
  results.push(
    runTest('TEST_B', 'Validation Test B — Attribute Advantage (All 25 Matrix Pairs)', () => {
      const expectedMatrix: Record<RiderAttribute, Record<RiderAttribute, number>> = {
        FORCE: { FORCE: 1.0, TECH: 0.9, NATURE: 1.2, COSMIC: 1.0, MYSTIC: 1.0 },
        TECH: { FORCE: 1.2, TECH: 1.0, NATURE: 0.9, COSMIC: 1.0, MYSTIC: 1.0 },
        NATURE: { FORCE: 0.9, TECH: 1.2, NATURE: 1.0, COSMIC: 1.0, MYSTIC: 1.0 },
        COSMIC: { FORCE: 1.0, TECH: 1.0, NATURE: 1.0, COSMIC: 1.0, MYSTIC: 1.2 },
        MYSTIC: { FORCE: 1.0, TECH: 1.0, NATURE: 1.0, COSMIC: 1.2, MYSTIC: 1.0 },
      };

      let checked = 0;
      for (const atkAttr of ATTRIBUTE_ORDER) {
        for (const defAttr of ATTRIBUTE_ORDER) {
          const rel = resolveAttributeRelationship(atkAttr, defAttr, 'direct');
          assertClose(
            rel.attributeMultiplier,
            expectedMatrix[atkAttr][defAttr],
            `${atkAttr} -> ${defAttr}`
          );
          assertClose(
            rel.elementMultiplier,
            expectedMatrix[atkAttr][defAttr],
            `${atkAttr} -> ${defAttr} (compat alias)`
          );
          checked += 1;
        }
      }

      // Verify actual Test A base numbers under Advantage (180), Disadvantage (135), Neutral (150)
      const atkTech = makeUnit('p_t', { attribute: 'TECH', stats: { attack: 300 } });
      const defForce = makeUnit('e_f', { attribute: 'FORCE', stats: { defense: 100 } });
      const defNature = makeUnit('e_n', { attribute: 'NATURE', stats: { defense: 100 } });
      const defTech = makeUnit('e_t', { attribute: 'TECH', stats: { defense: 100 } });

      const adv = calculateDamage(atkTech, defForce, {
        attackerBattleUnitId: 'p_t',
        targetBattleUnitId: 'e_f',
        damageType: 'direct',
        damageSource: 'basic',
        scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
        forceCritical: false,
        forceBlock: false,
      });
      const disadv = calculateDamage(atkTech, defNature, {
        attackerBattleUnitId: 'p_t',
        targetBattleUnitId: 'e_n',
        damageType: 'direct',
        damageSource: 'basic',
        scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
        forceCritical: false,
        forceBlock: false,
      });
      const neut = calculateDamage(atkTech, defTech, {
        attackerBattleUnitId: 'p_t',
        targetBattleUnitId: 'e_t',
        damageType: 'direct',
        damageSource: 'basic',
        scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
        forceCritical: false,
        forceBlock: false,
      });

      assertTrue(adv.ok && disadv.ok && neut.ok, 'Attribute damage cases ok');
      if (adv.ok && disadv.ok && neut.ok) {
        assertEqual(adv.data.calculatedDamage, 180, 'Advantage');
        assertEqual(disadv.data.calculatedDamage, 135, 'Disadvantage');
        assertEqual(neut.data.calculatedDamage, 150, 'Neutral');
      }

      return `Verified all ${checked} pairs; Adv=180, Disadv=135, Neutral=150, Cosmic<->Mystic=1.20`;
    })
  );

  // TEST C — DEFENSE PENETRATION
  results.push(
    runTest('TEST_C', 'Validation Test C — Defense Penetration (Permanent DEF Preserved)', () => {
      const attacker = makeUnit('p1', { attribute: 'FORCE', stats: { attack: 300 } });
      const target = makeUnit('e1', { attribute: 'FORCE', stats: { defense: 200 } });
      const out = calculateDamage(attacker, target, {
        attackerBattleUnitId: 'p1',
        targetBattleUnitId: 'e1',
        damageType: 'direct',
        damageSource: 'ultimate',
        scalingComponents: [{ stat: 'ATK', multiplier: 4.8 }],
        defensePenetration: 0.25,
        forceCritical: false,
        forceBlock: false,
      });
      assertTrue(out.ok, 'Def pen calculation ok');
      if (!out.ok) return '';
      assertEqual(out.data.rawDamage, 1440, 'rawDamage');
      assertEqual(out.data.effectiveDefense, 150, 'effectiveDefense');
      assertClose(out.data.defenseMultiplier, 0.4, 'defenseMultiplier');
      assertEqual(out.data.calculatedDamage, 576, 'calculatedDamage');
      assertEqual(target.effectiveStats.defense, 200, 'target permanent DEF unchanged');
      return 'Raw=1440, EffDEF=150, DefMult=0.40, Final=576, TargetDEF=200';
    })
  );

  // TEST D — CRITICAL AND BLOCK + PROBABILITY BOUNDARIES
  results.push(
    runTest('TEST_D', 'Validation Test D — Critical & Block Independence + Boundaries', () => {
      // Base before Crit/Block = 400 -> ATK 800 * 1.0 vs DEF 100 (0.5) = 400
      const attacker = makeUnit('p1', {
        attribute: 'FORCE',
        stats: { attack: 800, criticalRate: 50, criticalDamage: 150 },
      });
      const target = makeUnit('e1', {
        attribute: 'FORCE',
        stats: { defense: 100, blockRate: 50 },
      });

      const baseReq = {
        attackerBattleUnitId: 'p1',
        targetBattleUnitId: 'e1',
        damageType: 'direct' as const,
        damageSource: 'basic' as const,
        scalingComponents: [{ stat: 'ATK' as const, multiplier: 1.0 }],
      };

      const norm = calculateDamage(attacker, target, {
        ...baseReq,
        forceCritical: false,
        forceBlock: false,
      });
      const critOnly = calculateDamage(attacker, target, {
        ...baseReq,
        forceCritical: true,
        forceBlock: false,
      });
      const blockOnly = calculateDamage(attacker, target, {
        ...baseReq,
        forceCritical: false,
        forceBlock: true,
      });
      const both = calculateDamage(attacker, target, {
        ...baseReq,
        forceCritical: true,
        forceBlock: true,
      });

      assertTrue(norm.ok && critOnly.ok && blockOnly.ok && both.ok, 'All 4 states ok');
      if (norm.ok && critOnly.ok && blockOnly.ok && both.ok) {
        assertEqual(norm.data.calculatedDamage, 400, 'Normal');
        assertEqual(critOnly.data.calculatedDamage, 600, 'Crit 150%');
        assertEqual(blockOnly.data.calculatedDamage, 200, 'Block');
        assertEqual(both.data.calculatedDamage, 300, 'Crit + Block');
        assertTrue(both.data.isCritical && both.data.isBlocked, 'Both flags set independently');
      }

      // Probability boundaries: 0% and 100%
      const zeroAttacker = makeUnit('p0', { stats: { attack: 800, criticalRate: 0 } });
      const zeroTarget = makeUnit('e0', { stats: { defense: 100, blockRate: 0 } });
      const fullAttacker = makeUnit('p100', { stats: { attack: 800, criticalRate: 100 } });
      const fullTarget = makeUnit('e100', { stats: { defense: 100, blockRate: 100 } });

      const zeroBound = calculateDamage(
        zeroAttacker,
        zeroTarget,
        { ...baseReq, attackerBattleUnitId: 'p0', targetBattleUnitId: 'e0' },
        { randomSource: createFixedRandomSource(0) }
      );
      const fullBound = calculateDamage(
        fullAttacker,
        fullTarget,
        { ...baseReq, attackerBattleUnitId: 'p100', targetBattleUnitId: 'e100' },
        { randomSource: createFixedRandomSource(0.999999) }
      );

      assertTrue(zeroBound.ok && fullBound.ok, 'Boundary rolls ok');
      if (zeroBound.ok && fullBound.ok) {
        assertEqual(zeroBound.data.isCritical, false, '0% CRIT never crits');
        assertEqual(zeroBound.data.isBlocked, false, '0% Block never blocks');
        assertEqual(fullBound.data.isCritical, true, '100% CRIT always crits');
        assertEqual(fullBound.data.isBlocked, true, '100% Block always blocks');
      }

      return 'Normal=400, Crit=600, Block=200, Crit+Block=300; 0%/100% boundaries verified';
    })
  );

  // TEST E — MULTI-HIT + EARLY DEFEAT STOP
  results.push(
    runTest('TEST_E', 'Validation Test E — Multi-Hit Independent Rolls & Early Defeat', () => {
      const attacker = makeUnit('p1', {
        attribute: 'TECH',
        stats: { attack: 250, criticalRate: 50, criticalDamage: 150 },
      });
      const target = makeUnit('e1', {
        attribute: 'TECH',
        stats: { hp: 2000, defense: 100, blockRate: 0 },
      });

      const out = calculateMultiHitDamagePreview(attacker, target, {
        attackerBattleUnitId: 'p1',
        targetBattleUnitId: 'e1',
        skillId: BATCH_01_SKILL_IDS.blade.activeSkill,
        abilityExecutionId: 'exec_test_e',
        damageSource: 'active',
        hits: [
          {
            damageType: 'direct',
            scalingComponents: [{ stat: 'ATK', multiplier: 1.2 }],
            forceCritical: false,
            forceBlock: false,
          },
          {
            damageType: 'direct',
            scalingComponents: [{ stat: 'ATK', multiplier: 1.2 }],
            forceCritical: true,
            forceBlock: false,
          },
        ],
      });

      assertTrue(out.ok, 'Multi-Hit preview ok');
      if (!out.ok) return '';
      assertEqual(out.data.hits.length, 2, '2 hits executed');
      assertEqual(out.data.hits[0].calculatedDamage, 150, 'Hit 1 Normal');
      assertEqual(out.data.hits[1].calculatedDamage, 225, 'Hit 2 Critical');
      assertEqual(out.data.totalCalculatedDamage, 375, 'Total damage');
      assertEqual(out.data.hits[0].abilityExecutionId, 'exec_test_e', 'Execution ID Hit 1');
      assertEqual(out.data.hits[1].abilityExecutionId, 'exec_test_e', 'Execution ID Hit 2');

      // Early target defeat skips remaining hits
      const lowHpTarget = makeUnit('e_low', {
        attribute: 'TECH',
        currentHp: 120,
        stats: { hp: 2000, defense: 100, blockRate: 0 },
      });
      const earlyOut = calculateMultiHitDamagePreview(attacker, lowHpTarget, {
        attackerBattleUnitId: 'p1',
        targetBattleUnitId: 'e_low',
        abilityExecutionId: 'exec_early_stop',
        damageSource: 'active',
        hits: [
          {
            damageType: 'direct',
            scalingComponents: [{ stat: 'ATK', multiplier: 1.2 }],
            forceCritical: false,
            forceBlock: false,
          },
          {
            damageType: 'direct',
            scalingComponents: [{ stat: 'ATK', multiplier: 1.2 }],
            forceCritical: true,
            forceBlock: false,
          },
          {
            damageType: 'direct',
            scalingComponents: [{ stat: 'ATK', multiplier: 1.2 }],
            forceCritical: true,
            forceBlock: false,
          },
        ],
      });

      assertTrue(earlyOut.ok, 'Early defeat multi-hit ok');
      if (!earlyOut.ok) return '';
      assertEqual(earlyOut.data.hits.length, 1, 'Stopped after Hit 1 defeated target');
      assertEqual(earlyOut.data.skippedHits, 2, '2 remaining hits skipped');
      assertEqual(earlyOut.data.targetDefeated, true, 'Target defeated');

      return 'Hit1=150, Hit2=225, Total=375; early defeat skipped 2 remaining hits';
    })
  );

  // TEST F — DAMAGE OVER TIME
  results.push(
    runTest('TEST_F', 'Validation Test F — Damage Over Time (No Crit, No Block, Uses DEF)', () => {
      const attacker = makeUnit('p1', {
        attribute: 'TECH',
        stats: { attack: 1000, criticalRate: 100, criticalDamage: 200 },
      });
      const target = makeUnit('e1', {
        attribute: 'FORCE',
        stats: { defense: 100, blockRate: 100 },
      });
      const out = calculateDamage(attacker, target, {
        attackerBattleUnitId: 'p1',
        targetBattleUnitId: 'e1',
        damageType: 'damageOverTime',
        damageSource: 'statusEffect',
        scalingComponents: [{ stat: 'ATK', multiplier: 0.2 }], // 200 raw
        forceCritical: true, // Must be ignored for DoT!
        forceBlock: true, // Must be ignored for DoT!
      });
      assertTrue(out.ok, 'DoT ok');
      if (!out.ok) return '';
      assertClose(out.data.defenseMultiplier, 0.5, 'defenseMultiplier');
      assertClose(out.data.elementMultiplier, 1.0, 'neutral element for DoT');
      assertEqual(out.data.isCritical, false, 'DoT cannot crit');
      assertEqual(out.data.isBlocked, false, 'DoT cannot be blocked');
      assertEqual(out.data.calculatedDamage, 100, 'Final DoT damage');
      return 'Raw=200, DefMult=0.50, ElemMult=1.00, Crit=false, Block=false, Final=100';
    })
  );

  // TEST G — TRUE DAMAGE
  results.push(
    runTest('TEST_G', 'Validation Test G — True Damage (Ignores DEF/Elem/Crit/Block, Absorbed by Shield)', () => {
      const attacker = makeUnit('p1', {
        attribute: 'TECH',
        stats: { attack: 500, criticalRate: 100, criticalDamage: 250 },
      });
      const target = makeUnit('e1', {
        attribute: 'FORCE', // Normally TECH > FORCE 1.20x, must be ignored for True Damage
        currentHp: 1000,
        currentShield: 200,
        stats: { hp: 1000, defense: 1000, blockRate: 100 },
      });
      const out = calculateDamage(attacker, target, {
        attackerBattleUnitId: 'p1',
        targetBattleUnitId: 'e1',
        damageType: 'true',
        damageSource: 'active',
        scalingComponents: [],
        flatDamage: 500,
        forceCritical: true,
        forceBlock: true,
      });
      assertTrue(out.ok, 'True Damage ok');
      if (!out.ok) return '';
      assertEqual(out.data.calculatedDamage, 500, 'calculatedDamage');
      assertClose(out.data.defenseMultiplier, 1.0, 'DEF ignored');
      assertClose(out.data.elementMultiplier, 1.0, 'Element ignored');
      assertEqual(out.data.isCritical, false, 'True Damage cannot crit');
      assertEqual(out.data.isBlocked, false, 'True Damage cannot be blocked');
      assertEqual(out.data.shieldAbsorbed, 200, 'shieldAbsorbed');
      assertEqual(out.data.actualHpLoss, 300, 'actualHpLoss');
      assertEqual(out.data.hpAfter, 700, 'hpAfter');
      return 'Calc=500, Elem=1.00, Crit=false, Block=false, ShieldAbsorbed=200, HpLoss=300, RemHP=700';
    })
  );

  // TEST H — DAMAGE STACKING
  results.push(
    runTest('TEST_H', 'Validation Test H — Damage Modifier Stacking Rules', () => {
      // Base resolved damage = 1000 (ATK 2000 * 1.0 vs DEF 100 -> 1000)
      const attacker = makeUnit('p1', { attribute: 'FORCE', stats: { attack: 2000 } });
      const target = makeUnit('e1', { attribute: 'FORCE', stats: { defense: 100 } });
      const out = calculateDamage(attacker, target, {
        attackerBattleUnitId: 'p1',
        targetBattleUnitId: 'e1',
        damageType: 'direct',
        damageSource: 'active',
        scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
        forceCritical: false,
        forceBlock: false,
        modifiers: [
          { category: 'damageDealtIncrease', value: 0.2, label: 'Bonus A +20%' },
          { category: 'damageDealtIncrease', value: 0.15, label: 'Bonus B +15%' },
          { category: 'damageReceivedReduction', value: 0.2, label: 'DMG Reduction 20%' },
        ],
      });
      assertTrue(out.ok, 'Stacking calc ok');
      if (!out.ok) return '';
      assertClose(
        out.data.modifierBreakdown.damageDealtIncreaseMultiplier,
        1.35,
        'Dealt Increase additive'
      );
      assertClose(
        out.data.modifierBreakdown.damageReceivedReductionMultiplier,
        0.8,
        'Received Reduction'
      );
      assertClose(out.data.damageModifierMultiplier, 1.08, 'Cross-category multiplicative');
      assertEqual(out.data.calculatedDamage, 1080, 'Final Damage');
      return '1000 × (1 + 0.20 + 0.15) × (1 - 0.20) = 1080';
    })
  );

  // TEST I — SHIELD ABSORPTION
  results.push(
    runTest('TEST_I', 'Validation Test I — Shield Absorption Edge Cases', () => {
      const attacker = makeUnit('p1', { attribute: 'FORCE', stats: { attack: 1300 } });
      const req = {
        attackerBattleUnitId: 'p1',
        targetBattleUnitId: 'e1',
        damageType: 'direct' as const,
        damageSource: 'active' as const,
        scalingComponents: [{ stat: 'ATK' as const, multiplier: 1.0 }],
        forceCritical: false,
        forceBlock: false,
      };

      // 650 dmg vs 400 shield / 2000 HP
      const partial = calculateDamage(
        attacker,
        makeUnit('e1', {
          attribute: 'FORCE',
          currentHp: 2000,
          currentShield: 400,
          stats: { hp: 2000, defense: 100 },
        }),
        req
      );
      assertTrue(partial.ok, 'Partial shield ok');
      if (partial.ok) {
        assertEqual(partial.data.calculatedDamage, 650, 'calcDmg');
        assertEqual(partial.data.shieldAbsorbed, 400, 'shieldAbsorbed');
        assertEqual(partial.data.shieldAfter, 0, 'shieldAfter');
        assertEqual(partial.data.actualHpLoss, 250, 'actualHpLoss');
        assertEqual(partial.data.hpAfter, 1750, 'hpAfter');
      }

      // Shield > incoming damage -> 0 HP loss (not forced to 1 HP!)
      const fullAbsorb = calculateDamage(
        attacker,
        makeUnit('e1', {
          attribute: 'FORCE',
          currentHp: 2000,
          currentShield: 1000,
          stats: { hp: 2000, defense: 100 },
        }),
        req
      );
      assertTrue(fullAbsorb.ok, 'Full absorb ok');
      if (fullAbsorb.ok) {
        assertEqual(fullAbsorb.data.shieldAbsorbed, 650, 'full absorb shieldAbsorbed');
        assertEqual(fullAbsorb.data.shieldAfter, 350, 'full absorb shieldAfter');
        assertEqual(fullAbsorb.data.actualHpLoss, 0, 'full absorb 0 HP loss');
      }

      // Shield == incoming damage
      const exactAbsorb = calculateDamage(
        attacker,
        makeUnit('e1', {
          attribute: 'FORCE',
          currentHp: 2000,
          currentShield: 650,
          stats: { hp: 2000, defense: 100 },
        }),
        req
      );
      assertTrue(exactAbsorb.ok, 'Exact absorb ok');
      if (exactAbsorb.ok) {
        assertEqual(exactAbsorb.data.shieldAbsorbed, 650, 'exact absorb shieldAbsorbed');
        assertEqual(exactAbsorb.data.shieldAfter, 0, 'exact absorb shieldAfter');
        assertEqual(exactAbsorb.data.actualHpLoss, 0, 'exact absorb 0 HP loss');
      }

      // Zero Shield
      const zeroShield = calculateDamage(
        attacker,
        makeUnit('e1', {
          attribute: 'FORCE',
          currentHp: 2000,
          currentShield: 0,
          stats: { hp: 2000, defense: 100 },
        }),
        req
      );
      assertTrue(zeroShield.ok, 'Zero shield ok');
      if (zeroShield.ok) {
        assertEqual(zeroShield.data.shieldAbsorbed, 0, 'zero shield absorbed');
        assertEqual(zeroShield.data.actualHpLoss, 650, 'zero shield hp loss');
      }

      return 'Partial (400/250), Greater (650/0), Equal (650/0), Zero (0/650) verified';
    })
  );

  // TEST J — OVERKILL
  results.push(
    runTest('TEST_J', 'Validation Test J — Overkill & Non-Negative HP', () => {
      const attacker = makeUnit('p1', { attribute: 'FORCE', stats: { attack: 1000 } });
      const target = makeUnit('e1', {
        attribute: 'FORCE',
        currentHp: 100,
        currentShield: 0,
        stats: { hp: 1000, defense: 100 },
      });
      const out = calculateDamage(attacker, target, {
        attackerBattleUnitId: 'p1',
        targetBattleUnitId: 'e1',
        damageType: 'direct',
        damageSource: 'ultimate',
        scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
        forceCritical: false,
        forceBlock: false,
      });
      assertTrue(out.ok, 'Overkill calc ok');
      if (!out.ok) return '';
      assertEqual(out.data.displayDamage, 500, 'displayDamage');
      assertEqual(out.data.actualHpLoss, 100, 'actualHpLoss');
      assertEqual(out.data.overkillDamage, 400, 'overkillDamage');
      assertEqual(out.data.hpAfter, 0, 'hpAfter');
      assertEqual(out.data.targetDefeated, true, 'targetDefeated');
      return 'Display=500, HpLoss=100, Overkill=400, RemHP=0, Defeated=true';
    })
  );

  // TEST K — COMPLETE DAMAGE PIPELINE
  results.push(
    runTest('TEST_K', 'Validation Test K — Complete 15-Stage Damage Pipeline', () => {
      const attacker = makeUnit('p1', {
        attribute: 'FORCE',
        stats: { attack: 300, criticalRate: 100, criticalDamage: 150 },
      });
      const target = makeUnit('e1', {
        attribute: 'NATURE', // FORCE > NATURE = 1.20x
        currentHp: 500,
        currentShield: 200,
        stats: { hp: 1000, defense: 100, blockRate: 100 },
      });
      const out = calculateDamage(attacker, target, {
        attackerBattleUnitId: 'p1',
        targetBattleUnitId: 'e1',
        damageType: 'direct',
        damageSource: 'ultimate',
        scalingComponents: [{ stat: 'ATK', multiplier: 5.0 }],
        forceCritical: true,
        forceBlock: true,
        modifiers: [{ category: 'damageDealtIncrease', value: 0.2, label: '+20% Bonus' }],
      });
      assertTrue(out.ok, 'Complete pipeline ok');
      if (!out.ok) return '';
      assertEqual(out.data.rawDamage, 1500, 'rawDamage');
      assertClose(out.data.defenseMultiplier, 0.5, 'defenseMultiplier');
      assertClose(out.data.elementMultiplier, 1.2, 'elementMultiplier');
      assertClose(out.data.criticalMultiplier, 1.5, 'criticalMultiplier');
      assertClose(out.data.blockMultiplier, 0.5, 'blockMultiplier');
      assertClose(out.data.damageModifierMultiplier, 1.2, 'damageModifierMultiplier');
      assertEqual(out.data.calculatedDamage, 810, 'calculatedDamage');
      assertEqual(out.data.shieldAbsorbed, 200, 'shieldAbsorbed');
      assertEqual(out.data.actualHpLoss, 500, 'actualHpLoss');
      assertEqual(out.data.overkillDamage, 110, 'overkillDamage');
      assertEqual(out.data.hpAfter, 0, 'hpAfter');
      assertEqual(out.data.targetDefeated, true, 'targetDefeated');
      return 'Raw=1500 -> Calc=810, Shield=200, HpLoss=500, Overkill=110, RemHP=0, Defeated=true';
    })
  );

  // ADDITIONAL VALIDATION 1 — DEF, MAX HP, HYBRID SCALING & PERCENTAGE NORMALIZATION
  results.push(
    runTest('ADD_SCALING', 'Additional — DEF, Max HP, Hybrid Scaling & Normalization', () => {
      const attacker = makeUnit('p1', {
        attribute: 'COSMIC',
        stats: { hp: 2000, attack: 200, defense: 300, criticalRate: 25, criticalDamage: 150 },
      });
      const target = makeUnit('e1', {
        attribute: 'COSMIC',
        stats: { defense: 100 },
      });

      const ratios = normalizeCombatStatsToRatios(attacker.effectiveStats);
      assertClose(ratios.criticalRate, 0.25, '25% -> 0.25');
      assertClose(ratios.criticalDamage, 1.5, '150% -> 1.50');
      assertClose(percentPointsToDecimal(500), 5.0, '500% -> 5.00');
      assertClose(decimalToPercentPoints(0.25), 25, '0.25 -> 25%');

      const defScaled = calculateDamage(attacker, target, {
        attackerBattleUnitId: 'p1',
        targetBattleUnitId: 'e1',
        damageType: 'direct',
        damageSource: 'ultimate',
        scalingComponents: [{ stat: 'DEF', multiplier: 3.0 }], // Agito 300% DEF
        forceCritical: false,
        forceBlock: false,
      });
      const hpScaled = calculateDamage(attacker, target, {
        attackerBattleUnitId: 'p1',
        targetBattleUnitId: 'e1',
        damageType: 'direct',
        damageSource: 'active',
        scalingComponents: [{ stat: 'MAX_HP', multiplier: 0.2 }], // 20% Max HP
        forceCritical: false,
        forceBlock: false,
      });
      const hybrid = calculateDamage(attacker, target, {
        attackerBattleUnitId: 'p1',
        targetBattleUnitId: 'e1',
        damageType: 'direct',
        damageSource: 'active',
        scalingComponents: [
          { stat: 'ATK', multiplier: 1.5 }, // 300
          { stat: 'DEF', multiplier: 1.0 }, // 300
        ],
        forceCritical: false,
        forceBlock: false,
      });

      assertTrue(defScaled.ok && hpScaled.ok && hybrid.ok, 'All scaling modes ok');
      if (defScaled.ok && hpScaled.ok && hybrid.ok) {
        assertEqual(defScaled.data.calculatedDamage, 450, '300% DEF vs 100 DEF');
        assertEqual(hpScaled.data.calculatedDamage, 200, '20% MaxHP vs 100 DEF');
        assertEqual(hybrid.data.calculatedDamage, 300, '150% ATK + 100% DEF vs 100 DEF');
      }
      return 'DEF=450, MaxHP=200, Hybrid=300; percentage normalization exact';
    })
  );

  // ADDITIONAL VALIDATION 2 — DEF PEN 0%/100%, CRIT RATE PTS, ZERO / MIN DAMAGE / 100% REDUCTION
  results.push(
    runTest('ADD_EDGE', 'Additional — DefPen 0%/100%, CritPts, Zero/Min Damage, 100% Reduct', () => {
      const attacker = makeUnit('p1', {
        attribute: 'NATURE',
        stats: { attack: 100, criticalRate: 20, criticalDamage: 150 },
      });
      const target = makeUnit('e1', {
        attribute: 'NATURE',
        stats: { defense: 200 },
      });

      // Def Pen 0% and 100%
      const pen0 = calculateDamage(attacker, target, {
        attackerBattleUnitId: 'p1',
        targetBattleUnitId: 'e1',
        damageType: 'direct',
        damageSource: 'basic',
        scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
        defensePenetration: 0,
        forceCritical: false,
        forceBlock: false,
      });
      const pen100 = calculateDamage(attacker, target, {
        attackerBattleUnitId: 'p1',
        targetBattleUnitId: 'e1',
        damageType: 'direct',
        damageSource: 'basic',
        scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
        defensePenetration: 1.0,
        forceCritical: false,
        forceBlock: false,
      });
      assertTrue(pen0.ok && pen100.ok, 'Def pen boundaries ok');
      if (pen0.ok && pen100.ok) {
        assertEqual(pen0.data.effectiveDefense, 200, '0% pen');
        assertEqual(pen100.data.effectiveDefense, 0, '100% pen');
        assertEqual(pen100.data.calculatedDamage, 100, '100% pen full raw');
      }

      // Crit Rate bonus in percentage points: 20% + 25 pts = 45% (NOT 25%)
      const critPts = calculateDamage(
        attacker,
        target,
        {
          attackerBattleUnitId: 'p1',
          targetBattleUnitId: 'e1',
          damageType: 'direct',
          damageSource: 'active',
          scalingComponents: [{ stat: 'ATK', multiplier: 2.3 }],
          criticalRateBonus: 0.25,
          forceBlock: false,
        },
        { randomSource: createFixedRandomSource(0.44) }
      );
      assertTrue(critPts.ok, 'Crit rate pts ok');
      if (critPts.ok) {
        assertClose(critPts.data.effectiveCritRate, 0.45, '20% + 25pts = 45%');
        assertEqual(critPts.data.isCritical, true, 'Roll 0.44 < 0.45 crits');
      }

      // Explicit zero damage stays 0
      const zeroDmg = calculateDamage(attacker, target, {
        attackerBattleUnitId: 'p1',
        targetBattleUnitId: 'e1',
        damageType: 'direct',
        damageSource: 'active',
        scalingComponents: [{ stat: 'ATK', multiplier: 0 }],
        flatDamage: 0,
      });
      assertTrue(zeroDmg.ok, 'Zero dmg ok');
      if (zeroDmg.ok) assertEqual(zeroDmg.data.calculatedDamage, 0, 'Zero stays 0');

      // Explicit 100% damage reduction stays 0
      const fullReduct = calculateDamage(attacker, target, {
        attackerBattleUnitId: 'p1',
        targetBattleUnitId: 'e1',
        damageType: 'direct',
        damageSource: 'active',
        scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
        modifiers: [{ category: 'damageReceivedReduction', value: 1.0 }],
      });
      assertTrue(fullReduct.ok, '100% reduction ok');
      if (fullReduct.ok) assertEqual(fullReduct.data.calculatedDamage, 0, '100% reduct = 0');

      // Positive tiny damage rounds up to minimum 1
      const minPos = calculateDamage(
        makeUnit('p_tiny', { attribute: 'NATURE', stats: { attack: 1 } }),
        makeUnit('e_huge', { attribute: 'NATURE', stats: { defense: 10000 } }),
        {
          attackerBattleUnitId: 'p_tiny',
          targetBattleUnitId: 'e_huge',
          damageType: 'direct',
          damageSource: 'basic',
          scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
          forceCritical: false,
          forceBlock: false,
        }
      );
      assertTrue(minPos.ok, 'Minimum positive damage ok');
      if (minPos.ok) {
        assertEqual(
          minPos.data.calculatedDamage,
          DAMAGE_CONFIG.minimumPositiveDamage,
          'Minimum positive damage = 1'
        );
      }

      return '0%/100% DefPen, 45% CritPts, Zero=0, 100%Reduct=0, MinPos=1 verified';
    })
  );

  // ADDITIONAL VALIDATION 3 — INVALID INPUT SAFETY & MISSING SKILLS
  results.push(
    runTest('ADD_SAFETY', 'Additional — Invalid Data Safety & Missing Skill Check', () => {
      const validAttacker = makeUnit('p1');
      const validTarget = makeUnit('e1');

      const nanAtk = calculateDamage(
        makeUnit('p_nan', { stats: { attack: Number.NaN } }),
        validTarget,
        {
          attackerBattleUnitId: 'p_nan',
          targetBattleUnitId: 'e1',
          damageType: 'direct',
          damageSource: 'basic',
          scalingComponents: [{ stat: 'ATK', multiplier: 1 }],
        }
      );
      assertTrue(!nanAtk.ok && nanAtk.errorCode === 'INVALID_STAT', 'NaN stat rejected');

      const negDef = calculateDamage(
        validAttacker,
        makeUnit('e_neg', { stats: { defense: -50 } }),
        {
          attackerBattleUnitId: 'p1',
          targetBattleUnitId: 'e_neg',
          damageType: 'direct',
          damageSource: 'basic',
          scalingComponents: [{ stat: 'ATK', multiplier: 1 }],
        }
      );
      assertTrue(!negDef.ok && negDef.errorCode === 'INVALID_STAT', 'Negative DEF rejected');

      const badHp = calculateDamage(
        validAttacker,
        makeUnit('e_badhp', { currentHp: 5000, maxHp: 1000, stats: { hp: 1000 } }),
        {
          attackerBattleUnitId: 'p1',
          targetBattleUnitId: 'e_badhp',
          damageType: 'direct',
          damageSource: 'basic',
          scalingComponents: [{ stat: 'ATK', multiplier: 1 }],
        }
      );
      assertTrue(!badHp.ok && badHp.errorCode === 'INVALID_HP', 'Out-of-bounds HP rejected');

      const badReq = calculateDamage(validAttacker, validTarget, {
        attackerBattleUnitId: 'p1',
        targetBattleUnitId: 'e1',
        damageType: 'direct',
        damageSource: 'basic',
        scalingComponents: [],
      });
      assertTrue(!badReq.ok && badReq.errorCode === 'INVALID_SCALING', 'Empty request rejected');

      const missingSkill = getSkillById('skill_does_not_exist');
      assertEqual(missingSkill, undefined, 'Missing skill returns undefined safely');

      const faizUlt = getSkillById(BATCH_01_SKILL_IDS.faiz.ultimateSkill);
      assertTrue(Boolean(faizUlt), 'Faiz Crimson Smash found in Skill Database');
      if (faizUlt) {
        const adapted = buildDamageRequestsFromSkill(faizUlt, 'p1', 'e1');
        assertTrue(adapted.hasDamagingEffect && adapted.multiHitRequest !== null, 'Adapted ok');
        assertClose(
          adapted.multiHitRequest!.hits[0].defensePenetration ?? 0,
          0.25,
          'Faiz Crimson Smash 25% Def Pen'
        );
      }

      return 'NaN, negative DEF, invalid HP, empty scaling, missing skill, and Faiz DB adapter verified';
    })
  );

  // ADDITIONAL VALIDATION 4 — SEEDED RNG, IMMUTABILITY, DUPLICATE/STALE APPLICATION, SAVE PROTECTION
  results.push(
    runTest('ADD_STATE', 'Additional — Seeded RNG, Atomic Session Guards & Save Protection', () => {
      // Seeded RNG determinism
      const rng1 = createSeededRandomSource(1337);
      const rng2 = createSeededRandomSource(1337);
      for (let i = 0; i < 5; i += 1) {
        assertEqual(rng1.next(), rng2.next(), `Seeded step ${i}`);
      }

      // Initialize isolated Phase 04.3.1 CombatSession
      const snapshot = createDevPrototypeSnapshot();
      const session = initializeCombatSessionFromSnapshot(snapshot, {
        isDevFixtureSession: true,
      });
      assertEqual(session.status, 'READY', 'Session ready');
      const attacker = session.playerUnits[0];
      const target = session.enemyUnits[0];
      const initialTargetHp = getUnitCurrentHp(target);
      const initialTargetShield = getUnitCurrentShield(target);

      // Repeated calculation without mutating CombatSession
      const req = {
        attackerBattleUnitId: attacker.battleUnitId,
        targetBattleUnitId: target.battleUnitId,
        damageType: 'direct' as const,
        damageSource: 'basic' as const,
        scalingComponents: [{ stat: 'ATK' as const, multiplier: 1.0 }],
        forceCritical: false,
        forceBlock: false,
      };
      const calc1 = calculateDamageInSessionForTest(session, req);
      const calc2 = calculateDamageInSessionForTest(session, req);
      assertTrue(calc1.ok && calc2.ok, 'Repeated pure calculations ok');
      if (calc1.ok && calc2.ok) {
        assertEqual(calc1.data.calculatedDamage, calc2.data.calculatedDamage, 'Deterministic');
      }
      assertEqual(getUnitCurrentHp(getCombatUnitById(session, target.battleUnitId)!), initialTargetHp, 'Session HP unmutated');
      assertEqual(getUnitCurrentShield(getCombatUnitById(session, target.battleUnitId)!), initialTargetShield, 'Session Shield unmutated');

      // Apply once succeeds; duplicate application is blocked
      if (calc1.ok) {
        const firstApply = applyDamageResultToSession(session, calc1.data);
        assertTrue(firstApply.ok, 'First apply succeeds');
        const dupApply = applyDamageResultToSession(session, calc1.data);
        assertTrue(!dupApply.ok && dupApply.errorCode === 'DUPLICATE_DAMAGE_APPLICATION', 'Duplicate apply blocked');
      }

      // Stale application blocked if target HP changed before applying
      if (calc2.ok) {
        const modifiedSession = setUnitCurrentHp(session, target.battleUnitId, initialTargetHp - 10);
        const staleApply = applyDamageResultToSession(modifiedSession, calc2.data);
        assertTrue(!staleApply.ok && staleApply.errorCode === 'STALE_TARGET_STATE', 'Stale target state blocked');
      }

      // Atomic calculateAndApplyDamage + Friendly Fire block
      const ff = calculateAndApplyDamage(session, {
        attackerBattleUnitId: session.playerUnits[0].battleUnitId,
        targetBattleUnitId: session.playerUnits[1].battleUnitId,
        damageType: 'direct',
        damageSource: 'basic',
        scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
      });
      assertTrue(!ff.ok && ff.errorCode === 'FRIENDLY_FIRE_BLOCKED', 'Friendly fire blocked');

      // Multi-hit atomic commit on session
      const bladeSnap = RIDER_BY_ID.heisei_05_blade;
      assertTrue(Boolean(bladeSnap), 'Blade exists in RIDER_DATABASE');
      const multiCommit = calculateAndApplyMultiHitDamage(session, {
        attackerBattleUnitId: attacker.battleUnitId,
        targetBattleUnitId: target.battleUnitId,
        damageSource: 'active',
        hits: [
          { damageType: 'direct', scalingComponents: [{ stat: 'ATK', multiplier: 1.2 }], forceCritical: false, forceBlock: false },
          { damageType: 'direct', scalingComponents: [{ stat: 'ATK', multiplier: 1.2 }], forceCritical: true, forceBlock: false },
        ],
      });
      assertTrue(multiCommit.ok, 'Multi-hit atomic commit ok');

      // Permanent database integrity preserved
      const dbReport = validateRiderDatabase();
      assertTrue(dbReport.valid, 'RIDER_DATABASE intact');
      assertEqual(RIDER_DATABASE.length, 20, '20 Heisei Riders intact');
      assertTrue(SKILL_DATABASE.length >= 40, 'At least 40 skills (Batch 01 + Batch 02) intact');

      return 'Seeded RNG, pure immutability, duplicate/stale guards, FF block, DB integrity verified';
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

function calculateDamageInSessionForTest(
  session: ReturnType<typeof initializeCombatSessionFromSnapshot>,
  req: Parameters<typeof calculateAndApplyDamage>[1]
) {
  const attacker = getCombatUnitById(session, req.attackerBattleUnitId);
  const target = getCombatUnitById(session, req.targetBattleUnitId);
  if (!attacker || !target) {
    return {
      ok: false as const,
      errorCode: 'MISSING_TARGET' as const,
      message: 'Missing unit',
    };
  }
  return calculateDamage(
    {
      battleUnitId: attacker.battleUnitId,
      side: attacker.side,
      attribute: attacker.attribute ?? attacker.element,
      element: attacker.attribute ?? attacker.element,
      effectiveStats: attacker.effectiveStats,
      maxHp: attacker.maxHp,
      currentHp: getUnitCurrentHp(attacker),
      currentShield: getUnitCurrentShield(attacker),
      lifeState: attacker.lifeState,
    },
    {
      battleUnitId: target.battleUnitId,
      side: target.side,
      attribute: target.attribute ?? target.element,
      element: target.attribute ?? target.element,
      effectiveStats: target.effectiveStats,
      maxHp: target.maxHp,
      currentHp: getUnitCurrentHp(target),
      currentShield: getUnitCurrentShield(target),
      lifeState: target.lifeState,
    },
    req
  );
}
