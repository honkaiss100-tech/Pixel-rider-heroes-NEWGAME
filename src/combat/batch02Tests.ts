/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 03.4.3 Heisei Batch 02 Validation Suite
 *
 * Pure declarative & isolated mathematical validation tests covering:
 *  - DATA_VALIDATION: 5 Batch 02 Riders, IDs, Form IDs, Attributes, Classes,
 *    Rarities, Level 1 Stats, 20 Batch 02 Skills (40 total), Batch 01 intact,
 *    no SECRET rarity, Skill Reservation compatibility, zero Energy/AP/Skill Copy
 *  - HIBIKI_A_E: Heal formula, Pure Sound +20 pp, missing HP clamp, no revive,
 *    Ultimate dual targets (ALL_ENEMIES damage + ALL_ALLIES DEF Up)
 *  - KABUTO_A_F: Base SPD 130 AV, Clock Up 182 AV, SPD comparison strict >,
 *    Action Advance 0.30 with noExtraAction
 *  - DEN_O_A_E: ATK Up +25%, CRIT Rate +20 pp, Team Aura +10% DMG Dealt,
 *    source-bound alive check, zero DAMAGE effects on Ore, Sanjou!
 *  - KIVA_A_J: Canonical Bleeding DoT rules, stack limit 5, 2s/10s ticks,
 *    no crit/block/attribute/DEF pen, real calculateDamage DoT math (101/tick,
 *    505 for 5 ticks), Ultimate coeff scaling 420%..588%, keeps target stacks
 *  - DECADE_A_N: All 5 Advantage resolution mappings (1.20x), canonical COSMIC
 *    attribute unchanged, DECADE_RIDER_CARD resource rules (0..3, non-persistent),
 *    Ultimate 550%..715% + 30% DEF Pen, usable at 0 Cards, zero Skill Copy
 */

import {
  RIDER_BY_ID,
  RIDER_DATABASE,
  RIDER_FORMS,
  getRiderBaseForm,
  validateHybridForms,
  validateRiderDatabase,
} from '../riderDatabase';
import type { RiderAttribute, RiderClassId, RarityId } from '../riderDatabase';
import {
  BATCH_01_SKILL_IDS,
  BATCH_02_SKILL_IDS,
  COMBAT_RESOURCES,
  SKILL_BY_ID,
  SKILL_DATABASE,
  STATUS_EFFECT_BY_ID,
  STATUS_EFFECT_DATABASE,
  getStatusEffectById,
  validateSkillDatabase,
  validateSkillReservations,
  validateStatusEffectDatabase,
} from '../skillDatabase';
import type { TeamFormationSlot } from '../skillDatabase';
import {
  getAttributeMultiplier,
  resolveAdvantageousAttributeAgainst,
} from '../attributeSystem';
import { calculateInitialActionValue } from './actionOrder';
import { calculateDamage } from './damage/damageCalculator';
import type { DamageUnitSnapshot } from './damage/damageTypes';

export interface Batch02TestResult {
  readonly id: string;
  readonly group:
    | 'DATA_VALIDATION'
    | 'HIBIKI_A_E'
    | 'KABUTO_A_F'
    | 'DEN_O_A_E'
    | 'KIVA_A_J'
    | 'DECADE_A_N';
  readonly name: string;
  readonly passed: boolean;
  readonly detail: string;
}

export interface Batch02TestSuiteReport {
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
  readonly results: readonly Batch02TestResult[];
}

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

function assertEq<T>(actual: T, expected: T, label: string): void {
  if (actual !== expected) {
    throw new Error(`${label}: expected ${String(expected)}, got ${String(actual)}`);
  }
}

function assertNear(actual: number, expected: number, eps: number, label: string): void {
  if (!Number.isFinite(actual) || Math.abs(actual - expected) > eps) {
    throw new Error(`${label}: expected ~${expected}, got ${actual}`);
  }
}

function runTest(
  id: string,
  group: Batch02TestResult['group'],
  name: string,
  fn: () => string
): Batch02TestResult {
  try {
    const detail = fn();
    return { id, group, name, passed: true, detail };
  } catch (err) {
    return {
      id,
      group,
      name,
      passed: false,
      detail: err instanceof Error ? err.message : String(err),
    };
  }
}

function makeSnapshot(
  id: string,
  side: 'player' | 'enemy',
  attribute: RiderAttribute,
  overrides: {
    hp?: number;
    attack?: number;
    defense?: number;
    speed?: number;
    criticalRate?: number;
    criticalDamage?: number;
    blockRate?: number;
  }
): DamageUnitSnapshot {
  const hp = overrides.hp ?? 1000;
  return {
    battleUnitId: id,
    side,
    attribute,
    element: attribute,
    effectiveStats: {
      hp,
      attack: overrides.attack ?? 100,
      defense: overrides.defense ?? 100,
      speed: overrides.speed ?? 100,
      criticalRate: overrides.criticalRate ?? 0,
      criticalDamage: overrides.criticalDamage ?? 150,
      effectHitRate: 0,
      effectResistance: 0,
      blockRate: overrides.blockRate ?? 0,
      healingBonus: 0,
    },
    maxHp: hp,
    currentHp: hp,
    currentShield: 0,
    lifeState: 'alive',
  };
}

interface ExpectedRiderSpec {
  id: string;
  formId: string;
  formName: string;
  attribute: RiderAttribute;
  class: RiderClassId;
  rarity: RarityId;
  role: string;
  hp: number;
  atk: number;
  def: number;
  spd: number;
  crit: number;
  cdmg: number;
  activeCd: number;
  ultimateCd: number;
  skillBundle: {
    basicAttack: string;
    activeSkill: string;
    ultimateSkill: string;
    passiveSkill: string;
  };
}

const EXPECTED_BATCH_02_SPECS: readonly ExpectedRiderSpec[] = [
  {
    id: 'heisei_06_hibiki',
    formId: 'form_heisei_06_hibiki_base',
    formName: 'Base Form',
    attribute: 'MYSTIC',
    class: 'SUPPORT',
    rarity: 'SR',
    role: 'Resonance Healer',
    hp: 1250,
    atk: 190,
    def: 140,
    spd: 95,
    crit: 5,
    cdmg: 150,
    activeCd: 25,
    ultimateCd: 70,
    skillBundle: BATCH_02_SKILL_IDS.hibiki,
  },
  {
    id: 'heisei_07_kabuto',
    formId: 'form_heisei_07_kabuto_base',
    formName: 'Rider Form',
    attribute: 'NATURE',
    class: 'DPS',
    rarity: 'SSR',
    role: 'Speed Assassin',
    hp: 1150,
    atk: 310,
    def: 105,
    spd: 130,
    crit: 15,
    cdmg: 160,
    activeCd: 25,
    ultimateCd: 65,
    skillBundle: BATCH_02_SKILL_IDS.kabuto,
  },
  {
    id: 'heisei_08_den_o',
    formId: 'form_heisei_08_den_o_base',
    formName: 'Sword Form',
    attribute: 'FORCE',
    class: 'SUPPORT',
    rarity: 'SSR',
    role: 'Offensive Support',
    hp: 1400,
    atk: 240,
    def: 150,
    spd: 105,
    crit: 10,
    cdmg: 150,
    activeCd: 25,
    ultimateCd: 70,
    skillBundle: BATCH_02_SKILL_IDS.denO,
  },
  {
    id: 'heisei_09_kiva',
    formId: 'form_heisei_09_kiva_base',
    formName: 'Kiva Form',
    attribute: 'MYSTIC',
    class: 'DPS',
    rarity: 'SR',
    role: 'Blood Hunter',
    hp: 1250,
    atk: 270,
    def: 115,
    spd: 110,
    crit: 10,
    cdmg: 150,
    activeCd: 22,
    ultimateCd: 65,
    skillBundle: BATCH_02_SKILL_IDS.kiva,
  },
  {
    id: 'heisei_10_decade',
    formId: 'form_heisei_10_decade_base',
    formName: 'Base Form',
    attribute: 'COSMIC',
    class: 'DPS',
    rarity: 'UR',
    role: 'Master of Rider Cards',
    hp: 1500,
    atk: 350,
    def: 145,
    spd: 115,
    crit: 15,
    cdmg: 170,
    activeCd: 22,
    ultimateCd: 75,
    skillBundle: BATCH_02_SKILL_IDS.decade,
  },
];

export function runAllBatch02Tests(): Batch02TestSuiteReport {
  const results: Batch02TestResult[] = [];

  // ---------------------------------------------------------------------------
  // 1. DATA VALIDATION
  // ---------------------------------------------------------------------------
  results.push(
    runTest('B02-D01', 'DATA_VALIDATION', 'Database integrity validators pass', () => {
      const riderReport = validateRiderDatabase();
      assert(riderReport.valid, `Rider DB errors: ${riderReport.errors.join('; ')}`);
      const formReport = validateHybridForms();
      assert(formReport.valid, `Hybrid Form errors: ${formReport.errors.join('; ')}`);
      const skillReport = validateSkillDatabase();
      assert(skillReport.valid, `Skill DB errors: ${skillReport.errors.join('; ')}`);
      const statusReport = validateStatusEffectDatabase();
      assert(statusReport.valid, `Status DB errors: ${statusReport.errors.join('; ')}`);
      assertEq(statusReport.buffs, 10, 'Buff count');
      assertEq(statusReport.debuffs, 11, 'Debuff count');
      assertEq(RIDER_DATABASE.length, 20, 'Total Heisei Riders');
      assert(SKILL_DATABASE.length >= 40, `Expected at least 40 skills (20 B01 + 20 B02), found ${SKILL_DATABASE.length}`);
      return `20 Riders, ${SKILL_DATABASE.length} Skills (>=40 B01+B02), 10 Buffs, 11 Debuffs valid`;
    }),
    runTest('B02-D02', 'DATA_VALIDATION', 'Authoritative identities, Form IDs, rarities & Level 1 stats', () => {
      for (const spec of EXPECTED_BATCH_02_SPECS) {
        const rider = RIDER_BY_ID[spec.id];
        assert(Boolean(rider), `Missing rider ${spec.id}`);
        assertEq(rider.attribute, spec.attribute, `${spec.id} attribute`);
        assertEq(rider.class, spec.class, `${spec.id} class`);
        assertEq(rider.rarity, spec.rarity, `${spec.id} rarity`);
        assert(rider.rarity !== 'SECRET', `${spec.id} must not be SECRET`);
        assertEq(rider.combatIdentity, spec.role, `${spec.id} role`);
        assertEq(rider.baseStats.hp, spec.hp, `${spec.id} HP`);
        assertEq(rider.baseStats.attack, spec.atk, `${spec.id} ATK`);
        assertEq(rider.baseStats.defense, spec.def, `${spec.id} DEF`);
        assertEq(rider.baseStats.speed, spec.spd, `${spec.id} SPD`);
        assertEq(rider.baseStats.criticalRate, spec.crit, `${spec.id} CRIT`);
        assertEq(rider.baseStats.criticalDamage, spec.cdmg, `${spec.id} CDMG`);

        const baseForm = getRiderBaseForm(spec.id);
        assert(Boolean(baseForm), `Missing baseForm for ${spec.id}`);
        assertEq(baseForm?.formId, spec.formId, `${spec.id} formId`);
        assertEq(baseForm?.formName, spec.formName, `${spec.id} formName`);
        assert(
          RIDER_FORMS.some((f) => f.formId === spec.formId),
          `RIDER_FORMS contains ${spec.formId}`
        );

        const active = SKILL_BY_ID[spec.skillBundle.activeSkill];
        const ult = SKILL_BY_ID[spec.skillBundle.ultimateSkill];
        assertEq(active?.cooldownSeconds, spec.activeCd, `${spec.id} active CD`);
        assertEq(ult?.cooldownSeconds, spec.ultimateCd, `${spec.id} ultimate CD`);
      }
      // Verify Den-O is strictly FORCE and Decade is strictly UR
      assertEq(RIDER_BY_ID.heisei_08_den_o.attribute, 'FORCE', 'Den-O FORCE');
      assertEq(RIDER_BY_ID.heisei_10_decade.rarity, 'UR', 'Decade UR');
      return 'All 5 Batch 02 Riders, Form IDs, stats, cooldowns match spec';
    }),
    runTest('B02-D03', 'DATA_VALIDATION', 'Batch 01 skills untouched & no Energy/AP/Skill Copy', () => {
      const b1Ids = Object.values(BATCH_01_SKILL_IDS).flatMap((b) => Object.values(b));
      assertEq(b1Ids.length, 20, 'Batch 01 skill count');
      for (const id of b1Ids) {
        assert(Boolean(SKILL_BY_ID[id]), `Batch 01 skill missing: ${id}`);
      }
      const b2Ids = Object.values(BATCH_02_SKILL_IDS).flatMap((b) => Object.values(b));
      assertEq(b2Ids.length, 20, 'Batch 02 skill count');
      for (const skill of SKILL_DATABASE) {
        const serialized = JSON.stringify(skill).toLowerCase();
        assert(!serialized.includes('energycost'), `${skill.skillId} has energyCost`);
        assert(!serialized.includes('apcost'), `${skill.skillId} has apCost`);
        assert(!serialized.includes('skillcopy'), `${skill.skillId} has skillCopy`);
        assert(!serialized.includes('copyskill'), `${skill.skillId} has copySkill`);
        assert(!serialized.includes('copiedskillid'), `${skill.skillId} has copiedSkillId`);
      }
      return '20 Batch 01 + 20 Batch 02 skills clean (no Energy/AP/Skill Copy)';
    }),
    runTest('B02-D04', 'DATA_VALIDATION', 'Skill Reservation compatibility (2 reservable/Rider)', () => {
      for (const spec of EXPECTED_BATCH_02_SPECS) {
        const team: TeamFormationSlot[] = [
          {
            teamSlotId: 'slot_1',
            riderId: spec.id,
            formId: spec.formId,
          },
        ];
        const validCheck = validateSkillReservations(
          [
            {
              teamSlotId: 'slot_1',
              riderId: spec.id,
              skillId: spec.skillBundle.activeSkill,
              reservationOrder: 1,
            },
            {
              teamSlotId: 'slot_1',
              riderId: spec.id,
              skillId: spec.skillBundle.ultimateSkill,
              reservationOrder: 2,
            },
          ],
          team
        );
        assert(validCheck.valid, `${spec.id} Active+Ultimate should be reservable`);
        const basicCheck = validateSkillReservations(
          [
            {
              teamSlotId: 'slot_1',
              riderId: spec.id,
              skillId: spec.skillBundle.basicAttack,
              reservationOrder: 1,
            },
          ],
          team
        );
        assert(!basicCheck.valid, `${spec.id} Basic must be rejected`);
        const passiveCheck = validateSkillReservations(
          [
            {
              teamSlotId: 'slot_1',
              riderId: spec.id,
              skillId: spec.skillBundle.passiveSkill,
              reservationOrder: 1,
            },
          ],
          team
        );
        assert(!passiveCheck.valid, `${spec.id} Passive must be rejected`);
      }
      return 'Active + Ultimate reservable; Basic + Passive rejected for all 5 Riders';
    })
  );

  // ---------------------------------------------------------------------------
  // 2. HIBIKI (A–E)
  // ---------------------------------------------------------------------------
  results.push(
    runTest('B02-H01', 'HIBIKI_A_E', 'Hibiki base & Pure Sound healing baseline (187.5 -> 225 HP)', () => {
      const hibiki = RIDER_BY_ID.heisei_06_hibiki;
      const active = SKILL_BY_ID[BATCH_02_SKILL_IDS.hibiki.activeSkill];
      const passive = SKILL_BY_ID[BATCH_02_SKILL_IDS.hibiki.passiveSkill];
      const healEff = active.effects.find((e) => e.effectType === 'HEAL');
      const bonusEff = passive.effects.find((e) => typeof e.healingBonusPoints === 'number');
      assert(Boolean(healEff), 'Hibiki Active missing HEAL effect');
      assert(Boolean(bonusEff), 'Hibiki Passive missing healingBonusPoints');
      assertEq(hibiki.baseStats.healingBonus, 0, 'Hibiki base healingBonus kept at 0');
      assertEq(healEff?.scalingStat, 'HP', 'Hibiki heal scalingStat (Max HP)');
      assertEq(healEff?.scalingMultiplier, 0.15, 'Hibiki heal scalingMultiplier');
      assertEq(bonusEff?.healingBonusPoints, 20, 'Pure Sound healingBonusPoints');

      const baseHeal = hibiki.baseStats.hp * (healEff?.scalingMultiplier ?? 0);
      assertNear(baseHeal, 187.5, 1e-6, 'Base heal 1250*0.15');
      const enhancedHeal = baseHeal * (1 + (bonusEff?.healingBonusPoints ?? 0) / 100);
      assertNear(enhancedHeal, 225, 1e-6, 'Enhanced heal with Pure Sound');
      const missingHp = 100;
      const clampedHeal = Math.min(enhancedHeal, missingHp);
      assertEq(clampedHeal, 100, 'Overheal clamped to missing HP');
      return 'Base 187.5 HP, Pure Sound 225 HP, missing HP clamp 100 HP';
    }),
    runTest('B02-H02', 'HIBIKI_A_E', 'Hibiki living-only / no-revive & Ultimate dual targets', () => {
      const active = SKILL_BY_ID[BATCH_02_SKILL_IDS.hibiki.activeSkill];
      const healEff = active.effects.find((e) => e.effectType === 'HEAL');
      assertEq(healEff?.livingTargetsOnly, true, 'Heal livingTargetsOnly');
      assertEq(healEff?.noRevive, true, 'Heal noRevive');
      assertEq(healEff?.includeCaster, true, 'Heal includeCaster');

      const ult = SKILL_BY_ID[BATCH_02_SKILL_IDS.hibiki.ultimateSkill];
      const dmgEff = ult.effects.find((e) => e.effectType === 'DAMAGE');
      const defEff = ult.effects.find((e) => e.statusEffectId === 'DEF_UP');
      assertEq(dmgEff?.target, 'ALL_ENEMIES', 'Ultimate damage target');
      assertEq(dmgEff?.scalingMultiplier, 2.0, 'Ultimate damage coeff');
      assertEq(defEff?.target, 'ALL_ALLIES', 'Ultimate DEF Up target');
      assertEq(defEff?.flatValue, 25, 'Ultimate DEF Up value');
      assertEq(defEff?.durationSeconds, 10, 'Ultimate DEF Up duration');
      return 'Heal no-revive + Ultimate 200% ALL_ENEMIES & +25% DEF ALL_ALLIES (10s)';
    })
  );

  // ---------------------------------------------------------------------------
  // 3. KABUTO (A–F)
  // ---------------------------------------------------------------------------
  results.push(
    runTest('B02-K01', 'KABUTO_A_F', 'Kabuto Base AV (77) & Clock Up AV (55)', () => {
      const kabuto = RIDER_BY_ID.heisei_07_kabuto;
      const active = SKILL_BY_ID[BATCH_02_SKILL_IDS.kabuto.activeSkill];
      const spdBuff = active.effects.find((e) => e.statusEffectId === 'SPD_UP');
      assertEq(kabuto.baseStats.speed, 130, 'Kabuto base SPD');
      assertEq(spdBuff?.flatValue, 40, 'Clock Up SPD_UP percent');
      assertEq(spdBuff?.durationSeconds, 8, 'Clock Up duration');
      const baseAv = calculateInitialActionValue(kabuto.baseStats.speed);
      const clockUpSpd = kabuto.baseStats.speed * (1 + (spdBuff?.flatValue ?? 0) / 100);
      const clockUpAv = calculateInitialActionValue(clockUpSpd);
      assertEq(baseAv, 77, 'Base AV ceil(10000/130)');
      assertEq(clockUpSpd, 182, 'Clock Up SPD 130*1.40');
      assertEq(clockUpAv, 55, 'Clock Up AV ceil(10000/182)');
      return 'SPD 130 -> AV 77; Clock Up SPD 182 -> AV 55';
    }),
    runTest('B02-K02', 'KABUTO_A_F', 'Kabuto Fastest Alive strict > & Action Advance 0.30', () => {
      const passive = SKILL_BY_ID[BATCH_02_SKILL_IDS.kabuto.passiveSkill];
      const condEff = passive.effects.find((e) => typeof e.damageDealtBonusPoints === 'number');
      assertEq(condEff?.damageDealtBonusPoints, 20, 'Passive bonus points');
      assertEq(condEff?.excludesDamageOverTime, true, 'Passive excludes DoT');
      const evalBonus = (actorSpd: number, targetSpd: number) =>
        actorSpd > targetSpd ? (condEff?.damageDealtBonusPoints ?? 0) : 0;
      assertEq(evalBonus(130, 100), 20, '130 > 100 -> +20%');
      assertEq(evalBonus(130, 130), 0, '130 == 130 -> 0%');
      assertEq(evalBonus(130, 150), 0, '130 < 150 -> 0%');

      const ult = SKILL_BY_ID[BATCH_02_SKILL_IDS.kabuto.ultimateSkill];
      const dmgEff = ult.effects.find((e) => e.effectType === 'DAMAGE');
      const advEff = ult.effects.find((e) => e.effectType === 'ACTION_ADVANCE');
      assertEq(dmgEff?.scalingMultiplier, 4.8, 'Kabuto Ultimate coeff');
      assertEq(advEff?.actionAdvanceFraction, 0.3, 'Action Advance fraction');
      assertEq(advEff?.noExtraAction, true, 'Action Advance noExtraAction');
      assertEq(advEff?.appliesAfterDamage, true, 'Action Advance appliesAfterDamage');
      return 'Strict > check (20/0/0) & +30% Action Advance noExtraAction verified';
    })
  );

  // ---------------------------------------------------------------------------
  // 4. DEN-O (A–E)
  // ---------------------------------------------------------------------------
  results.push(
    runTest('B02-DO1', 'DEN_O_A_E', 'Den-O Ore, Sanjou! ATK buff & Extreme Slash CRIT buff', () => {
      const active = SKILL_BY_ID[BATCH_02_SKILL_IDS.denO.activeSkill];
      const dmgEffects = active.effects.filter((e) => e.effectType === 'DAMAGE');
      assertEq(dmgEffects.length, 0, 'Ore, Sanjou! must have zero DAMAGE effects');
      const atkEff = active.effects.find((e) => e.statusEffectId === 'ATK_UP');
      assertEq(atkEff?.flatValue, 25, 'ATK Up value');
      assertEq(atkEff?.durationSeconds, 10, 'ATK Up duration');

      const ult = SKILL_BY_ID[BATCH_02_SKILL_IDS.denO.ultimateSkill];
      const ultDmg = ult.effects.find((e) => e.effectType === 'DAMAGE');
      const critEff = ult.effects.find((e) => e.statusEffectId === 'CRIT_RATE_UP');
      assertEq(ultDmg?.scalingMultiplier, 4.0, 'Extreme Slash damage coeff 400%');
      assertEq(critEff?.flatValue, 20, 'CRIT Rate Up value');
      assertEq(critEff?.durationSeconds, 10, 'CRIT Rate Up duration');
      assertEq(critEff?.appliesAfterDamage, true, 'CRIT Rate Up applies after damage');

      const buffedAtk = 300 * (1 + (atkEff?.flatValue ?? 0) / 100);
      const buffedCrit = 15 + (critEff?.flatValue ?? 0);
      assertEq(buffedAtk, 375, '300 * 1.25 = 375');
      assertEq(buffedCrit, 35, '15 + 20 = 35%');
      return 'Zero DAMAGE on Active, 300->375 ATK, Ult 400% + 15%->35% CRIT Rate (10s, after damage)';
    }),
    runTest('B02-DO2', 'DEN_O_A_E', 'Den-O Climax Spirit aura source-bound alive rule', () => {
      const passive = SKILL_BY_ID[BATCH_02_SKILL_IDS.denO.passiveSkill];
      const auraEff = passive.effects.find((e) => e.effectType === 'TEAM_AURA');
      assert(Boolean(auraEff), 'Den-O Passive missing TEAM_AURA');
      assertEq(passive.passiveTrigger, 'WHILE_SOURCE_ALIVE', 'Aura passiveTrigger');
      assertEq(auraEff?.damageDealtBonusPoints, 10, 'Aura +10% DMG Dealt');
      assertEq(auraEff?.auraSourceBound, true, 'auraSourceBound');
      assertEq(auraEff?.livingTargetsOnly, true, 'livingTargetsOnly');
      assertEq(auraEff?.includeCaster, true, 'includeCaster');
      const isAuraActive = (sourceAlive: boolean) =>
        sourceAlive && auraEff?.auraSourceBound === true;
      assertEq(isAuraActive(true), true, 'Aura active while alive');
      assertEq(isAuraActive(false), false, 'Aura inactive when defeated');
      return 'TEAM_AURA +10% DMG Dealt active only while Den-O is alive';
    })
  );

  // ---------------------------------------------------------------------------
  // 5. KIVA (A–J + Bleeding DoT Math)
  // ---------------------------------------------------------------------------
  results.push(
    runTest('B02-KV1', 'KIVA_A_J', 'Canonical BLEED status & BLEEDING alias rules', () => {
      const bleed = STATUS_EFFECT_BY_ID.BLEED;
      const alias = getStatusEffectById('BLEEDING');
      assert(alias === bleed, 'BLEEDING alias resolves to canonical BLEED');
      assertEq(bleed.statusCategory, 'DEBUFF', 'BLEED is DEBUFF');
      assertEq(bleed.effectKind, 'DAMAGE_OVER_TIME', 'BLEED is DAMAGE_OVER_TIME');
      assertEq(bleed.duration, 10, 'BLEED duration 10s');
      assertEq(bleed.tickIntervalSeconds, 2, 'BLEED tick interval 2s');
      assertEq(bleed.stackLimit, 5, 'BLEED max stacks 5');
      assertEq(bleed.stackingRule, 'STACK', 'BLEED stackingRule');
      assertEq(bleed.refreshRule, 'REFRESH_DURATION', 'BLEED refreshRule');
      assertEq(bleed.preservePerStackSource, true, 'preservePerStackSource');
      assertEq(bleed.replacesSourceOnRefresh, false, 'replacesSourceOnRefresh');
      assertEq(bleed.dotRules?.criticalEligible, false, 'No crit');
      assertEq(bleed.dotRules?.blockEligible, false, 'No block');
      assertEq(bleed.dotRules?.usesDefenseCalculation, true, 'Uses DEF');
      assertEq(bleed.dotRules?.attributeAdvantageEnabled, false, 'No Attribute adv');
      assertEq(bleed.dotRules?.defensePenetrationEnabled, false, 'No DEF pen');
      assertEq(bleed.dotRules?.initialTickImmediate, false, 'No immediate tick');
      assertEq(bleed.dotRules?.finalTickBeforeExpiration, true, 'Final tick before expiry');
      assertEq(bleed.dotRules?.sourceDefeatRemovesStatus, false, 'Survives source defeat');
      assertEq(bleed.dotRules?.targetDefeatRemovesStatus, true, 'Removed on target defeat');
      return `BLEED (${STATUS_EFFECT_DATABASE.length} statuses) matches all Section 14 DoT rules`;
    }),
    runTest('B02-KV2', 'KIVA_A_J', 'Kiva Bleeding DoT math via calculateDamage (101/tick, 505/5 ticks)', () => {
      const kiva = RIDER_BY_ID.heisei_09_kiva;
      const attacker = makeSnapshot('kiva_test', 'player', 'MYSTIC', {
        attack: kiva.baseStats.attack, // 270
        criticalRate: 100, // prove DoT still cannot crit
        criticalDamage: 200,
      });
      const target = makeSnapshot('enemy_test', 'enemy', 'COSMIC', {
        hp: 5000,
        defense: 100,
        blockRate: 100, // prove DoT still cannot block
      });
      const stacks = 5;
      const perStackMult = (STATUS_EFFECT_BY_ID.BLEED.effectModifiers[0]?.value ?? 15) / 100;
      const outcome = calculateDamage(attacker, target, {
        attackerBattleUnitId: attacker.battleUnitId,
        targetBattleUnitId: target.battleUnitId,
        damageType: 'damageOverTime',
        damageSource: 'statusEffect',
        scalingComponents: [{ stat: 'ATK', multiplier: perStackMult * stacks }],
        canCritical: false,
        canBlock: false,
        enableAttributeForDot: false,
        defensePenetration: 0,
      });
      assert(outcome.ok, `DoT calculation failed: ${outcome.ok ? '' : outcome.message}`);
      if (!outcome.ok) return '';
      assertNear(outcome.data.unroundedDamage, 101.25, 1e-6, 'Unrounded DoT damage');
      assertEq(outcome.data.calculatedDamage, 101, 'Rounded DoT tick damage');
      assertEq(outcome.data.isCritical, false, 'DoT did not crit');
      assertEq(outcome.data.isBlocked, false, 'DoT did not block');
      assertEq(outcome.data.attributeMultiplier, 1, 'DoT neutral attribute');
      assertEq(outcome.data.calculatedDamage * 5, 505, '5 ticks over 10s = 505');
      return '270 ATK × 75% (5 stacks) vs 100 DEF -> 101.25 (101/tick, 505 over 5 ticks)';
    }),
    runTest('B02-KV3', 'KIVA_A_J', 'Kiva Ultimate conditional scaling (420%..588%) & keeps Bleeding', () => {
      const active = SKILL_BY_ID[BATCH_02_SKILL_IDS.kiva.activeSkill];
      const applyEff = active.effects.find((e) => e.statusEffectId === 'BLEED');
      assertEq(applyEff?.stackCountApplied, 2, 'Kiva Active applies 2 Bleeding stacks');

      const ult = SKILL_BY_ID[BATCH_02_SKILL_IDS.kiva.ultimateSkill];
      const dmgEff = ult.effects.find((e) => e.effectType === 'DAMAGE');
      assertEq(dmgEff?.scalingMultiplier, 4.2, 'Kiva Ultimate base coeff 420%');
      assertEq(dmgEff?.perStackBonusFactor, 0.08, 'Kiva Ultimate +8%/stack');
      assertEq(dmgEff?.maxConditionalStacks, 5, 'Kiva Ultimate max 5 stacks');
      assertEq(dmgEff?.doesNotConsumeTargetStatus, true, 'Does not consume Bleeding');
      assertEq(dmgEff?.doesNotResetTargetStatusDuration, true, 'Does not reset duration');

      const expected = [420, 453.6, 487.2, 520.8, 554.4, 588];
      for (let s = 0; s <= 5; s += 1) {
        const pct = (dmgEff?.scalingMultiplier ?? 0) * 100 * (1 + s * (dmgEff?.perStackBonusFactor ?? 0));
        assertNear(pct, expected[s], 1e-6, `Kiva Ult coeff at ${s} stacks`);
      }
      return '420% / 453.6% / 487.2% / 520.8% / 554.4% / 588%, keeps Bleeding stacks';
    })
  );

  // ---------------------------------------------------------------------------
  // 6. DECADE (A–N)
  // ---------------------------------------------------------------------------
  results.push(
    runTest('B02-DC1', 'DECADE_A_N', 'Decade Dimension Slash resolves 1.20x Advantage vs all 5 Attributes', () => {
      const expectedPairs: readonly [RiderAttribute, RiderAttribute][] = [
        ['FORCE', 'TECH'],
        ['TECH', 'NATURE'],
        ['NATURE', 'FORCE'],
        ['COSMIC', 'MYSTIC'],
        ['MYSTIC', 'COSMIC'],
      ];
      for (const [defender, expectedAttacker] of expectedPairs) {
        const resolved = resolveAdvantageousAttributeAgainst(defender);
        assertEq(resolved, expectedAttacker, `Advantage vs ${defender}`);
        const mult = resolved ? getAttributeMultiplier(resolved, defender) : 1;
        assertEq(mult, 1.2, `Multiplier ${resolved} -> ${defender}`);
      }
      assertEq(RIDER_BY_ID.heisei_10_decade.attribute, 'COSMIC', 'Canonical Decade Attribute remains COSMIC');
      const active = SKILL_BY_ID[BATCH_02_SKILL_IDS.decade.activeSkill];
      const dmgEff = active.effects.find((e) => e.effectType === 'DAMAGE');
      assertEq(
        dmgEff?.attributeResolution?.mode,
        'ADVANTAGE_AGAINST_LOCKED_TARGET',
        'Dimension Slash attributeResolution mode'
      );
      assertEq(
        dmgEff?.attributeResolution?.scope,
        'CURRENT_DAMAGE_EFFECT_ONLY',
        'Dimension Slash scope'
      );
      return 'All 5 Attribute counters verified at 1.20×; Decade stays COSMIC';
    }),
    runTest('B02-DC2', 'DECADE_A_N', 'DECADE_RIDER_CARD resource & Ultimate scaling (550%..715%, 30% DEF Pen)', () => {
      const res = COMBAT_RESOURCES.DECADE_RIDER_CARD;
      assert(Boolean(res), 'DECADE_RIDER_CARD resource registered');
      assertEq(res.initialValue, 0, 'Initial 0 Cards');
      assertEq(res.minValue, 0, 'Min 0 Cards');
      assertEq(res.maxValue, 3, 'Max 3 Cards');
      assertEq(res.persistentBetweenBattles, false, 'Not persistent between battles');
      assertEq(res.persistentInPlayerSave, false, 'Not persistent in player save');
      assertEq(res.maxGainPerExecution, 1, 'Max +1 Card per execution');
      assertEq(res.countsShieldAbsorbedHit, true, 'Shield-absorbed hit grants Card');

      const ult = SKILL_BY_ID[BATCH_02_SKILL_IDS.decade.ultimateSkill];
      const dmgEff = ult.effects.find((e) => e.effectType === 'DAMAGE');
      const consumeEff = ult.effects.find((e) => e.effectType === 'RESOURCE_CONSUME');
      assertEq(dmgEff?.scalingMultiplier, 5.5, 'Base coeff 550%');
      assertEq(dmgEff?.perStackBonusFactor, 0.1, '+10%/Card');
      assertEq(dmgEff?.maxConditionalStacks, 3, 'Max 3 Cards');
      assertEq(dmgEff?.defIgnorePercent, 30, '30% DEF Pen');
      assertEq(consumeEff?.resourceId, 'DECADE_RIDER_CARD', 'Consumes DECADE_RIDER_CARD');
      assertEq(consumeEff?.consumesStacks, true, 'consumesStacks true');

      const expected = [550, 605, 660, 715];
      for (let c = 0; c <= 3; c += 1) {
        const pct = (dmgEff?.scalingMultiplier ?? 0) * 100 * (1 + c * (dmgEff?.perStackBonusFactor ?? 0));
        assertNear(pct, expected[c], 1e-6, `Decade Ult coeff at ${c} Cards`);
      }
      return 'Cards 0..3 non-persistent; Ult 550%/605%/660%/715% + 30% DEF Pen, usable at 0';
    }),
    runTest('B02-DC3', 'DECADE_A_N', 'Decade strictly excludes rejected Skill Copy mechanic', () => {
      const ids = Object.values(BATCH_02_SKILL_IDS.decade);
      for (const id of ids) {
        const skill = SKILL_BY_ID[id];
        const blob = `${skill.skillName} ${skill.description}`.toLowerCase();
        assert(!blob.includes('copy'), `${id} mentions copy`);
      }
      return 'Zero Skill Copy references across all 4 Decade skills';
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
