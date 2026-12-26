/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Heisei Rider Batch 03 Validation Suite (Phase 03.4.4)
 *
 * Covers all 25 required checks from Section 43 against the actual centralized
 * Rider Database, Skill Database, Status Effect Database, and Combat Resource
 * definitions. Pure data validation — zero runtime combat handlers added.
 */

import {
  RIDER_BY_ID,
  RIDER_DATABASE,
  RIDER_FORMS,
  TEMPORARY_CLASS_BASE_STATS,
  createDefaultStarterRoster,
  getRiderBaseForm,
  validateHybridForms,
  validateRiderDatabase,
} from '../riderDatabase';
import type { RarityId, RiderAttribute, RiderClassId } from '../riderDatabase';
import {
  BATCH_01_SKILL_IDS,
  BATCH_02_SKILL_IDS,
  BATCH_03_FUTURE_ASSET_REFERENCES,
  BATCH_03_SKILL_IDS,
  COMBAT_RESOURCES,
  SKILL_BY_ID,
  SKILL_DATABASE,
  validateSkillDatabase,
  validateStatusEffectDatabase,
} from '../skillDatabase';
import { SKILL_DESCRIPTION_TH } from '../i18n';

export interface Batch03TestResult {
  readonly id: string;
  readonly name: string;
  readonly passed: boolean;
  readonly detail: string;
}

export interface Batch03TestSuiteReport {
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
  readonly results: readonly Batch03TestResult[];
}

function assert(condition: unknown, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

function assertEq<T>(actual: T, expected: T, label: string): void {
  if (!Object.is(actual, expected)) {
    throw new Error(`${label}: expected ${String(expected)}, received ${String(actual)}`);
  }
}

function assertClose(actual: number, expected: number, label: string, eps = 1e-6): void {
  if (Math.abs(actual - expected) > eps) {
    throw new Error(`${label}: expected ${expected}, received ${actual}`);
  }
}

function runTest(id: string, name: string, fn: () => string): Batch03TestResult {
  try {
    return { id, name, passed: true, detail: fn() };
  } catch (err) {
    return {
      id,
      name,
      passed: false,
      detail: err instanceof Error ? err.message : String(err),
    };
  }
}

interface ExpectedBatch03RiderSpec {
  readonly id: string;
  readonly name: string;
  readonly eraIndex: number;
  readonly formId: string;
  readonly formName: string;
  readonly attribute: RiderAttribute;
  readonly class: RiderClassId;
  readonly rarity: RarityId;
  readonly role: string;
  readonly hp: number;
  readonly atk: number;
  readonly def: number;
  readonly spd: number;
  readonly crit: number;
  readonly cdmg: number;
  readonly activeCd: number;
  readonly ultimateCd: number;
  readonly skills: {
    readonly basicAttack: string;
    readonly activeSkill: string;
    readonly ultimateSkill: string;
    readonly passiveSkill: string;
  };
}

const EXPECTED_BATCH_03: readonly ExpectedBatch03RiderSpec[] = [
  {
    id: 'heisei_11_w',
    name: 'W',
    eraIndex: 11,
    formId: 'form_heisei_11_w_base',
    formName: 'CycloneJoker',
    attribute: 'NATURE',
    class: 'SUPPORT',
    rarity: 'SSR',
    role: 'Tactical Support',
    hp: 1350,
    atk: 230,
    def: 145,
    spd: 115,
    crit: 10,
    cdmg: 150,
    activeCd: 25,
    ultimateCd: 65,
    skills: BATCH_03_SKILL_IDS.w,
  },
  {
    id: 'heisei_12_ooo',
    name: 'OOO',
    eraIndex: 12,
    formId: 'form_heisei_12_ooo_base',
    formName: 'TaToBa Combo',
    attribute: 'NATURE',
    class: 'DPS',
    rarity: 'SSR',
    role: 'Medal Striker',
    hp: 1400,
    atk: 320,
    def: 120,
    spd: 110,
    crit: 15,
    cdmg: 160,
    activeCd: 22,
    ultimateCd: 65,
    skills: BATCH_03_SKILL_IDS.ooo,
  },
  {
    id: 'heisei_13_fourze',
    name: 'Fourze',
    eraIndex: 13,
    formId: 'form_heisei_13_fourze_base',
    formName: 'Base States',
    attribute: 'TECH',
    class: 'TANK',
    rarity: 'SR',
    role: 'Friendship Guardian',
    hp: 1750,
    atk: 180,
    def: 200,
    spd: 90,
    crit: 5,
    cdmg: 150,
    activeCd: 25,
    ultimateCd: 70,
    skills: BATCH_03_SKILL_IDS.fourze,
  },
  {
    id: 'heisei_14_wizard',
    name: 'Wizard',
    eraIndex: 14,
    formId: 'form_heisei_14_wizard_base',
    formName: 'Flame Style',
    attribute: 'FORCE',
    class: 'SUPPORT',
    rarity: 'SSR',
    role: 'Hope Magician',
    hp: 1300,
    atk: 250,
    def: 135,
    spd: 105,
    crit: 10,
    cdmg: 150,
    activeCd: 25,
    ultimateCd: 70,
    skills: BATCH_03_SKILL_IDS.wizard,
  },
  {
    id: 'heisei_15_gaim',
    name: 'Gaim',
    eraIndex: 15,
    formId: 'form_heisei_15_gaim_base',
    formName: 'Orange Arms',
    attribute: 'NATURE',
    class: 'TANK',
    rarity: 'SSR',
    role: 'Armored Samurai',
    hp: 1850,
    atk: 210,
    def: 220,
    spd: 95,
    crit: 5,
    cdmg: 150,
    activeCd: 25,
    ultimateCd: 70,
    skills: BATCH_03_SKILL_IDS.gaim,
  },
];

export function runAllBatch03Tests(): Batch03TestSuiteReport {
  const results: Batch03TestResult[] = [
    runTest('B03-01', 'Database integrity validators pass & roster order preserved', () => {
      const riderReport = validateRiderDatabase();
      assert(riderReport.valid, `Rider DB errors: ${riderReport.errors.join('; ')}`);
      const formReport = validateHybridForms();
      assert(formReport.valid, `Hybrid Form errors: ${formReport.errors.join('; ')}`);
      const skillReport = validateSkillDatabase();
      assert(skillReport.valid, `Skill DB errors: ${skillReport.errors.join('; ')}`);
      const statusReport = validateStatusEffectDatabase();
      assert(statusReport.valid, `Status DB errors: ${statusReport.errors.join('; ')}`);
      assertEq(statusReport.buffs, 10, 'Status DB Buffs');
      assertEq(statusReport.debuffs, 11, 'Status DB Debuffs');
      assertEq(RIDER_DATABASE.length, 20, 'Total Heisei Riders');
      assert(SKILL_DATABASE.length >= 60, `Expected at least 60 skills (B01+B02+B03), found ${SKILL_DATABASE.length}`);
      for (let i = 0; i < RIDER_DATABASE.length; i++) {
        assertEq(RIDER_DATABASE[i].eraIndex, i + 1, `Roster order index ${i}`);
      }
      return `20 Riders in exact Heisei order, ${SKILL_DATABASE.length} Skills (>=60 B01–B03), 10 Buffs, 11 Debuffs valid`;
    }),

    runTest('B03-02', 'Batch 03 identities, Forms, Rarities, Attributes, Classes & Lv.1 stats', () => {
      for (const spec of EXPECTED_BATCH_03) {
        const rider = RIDER_BY_ID[spec.id];
        assert(Boolean(rider), `Missing rider ${spec.id}`);
        assertEq(rider.name, spec.name, `${spec.id} name`);
        assertEq(rider.eraIndex, spec.eraIndex, `${spec.id} eraIndex`);
        assertEq(rider.attribute, spec.attribute, `${spec.id} attribute`);
        assertEq(rider.class, spec.class, `${spec.id} class`);
        assertEq(rider.rarity, spec.rarity, `${spec.id} rarity`);
        assertEq(rider.combatIdentity, spec.role, `${spec.id} combatIdentity`);
        assertEq(rider.baseStats.hp, spec.hp, `${spec.id} HP`);
        assertEq(rider.baseStats.attack, spec.atk, `${spec.id} ATK`);
        assertEq(rider.baseStats.defense, spec.def, `${spec.id} DEF`);
        assertEq(rider.baseStats.speed, spec.spd, `${spec.id} SPD`);
        assertEq(rider.baseStats.criticalRate, spec.crit, `${spec.id} CRIT`);
        assertEq(rider.baseStats.criticalDamage, spec.cdmg, `${spec.id} CDMG`);

        const classDefaults = TEMPORARY_CLASS_BASE_STATS[spec.class];
        assertEq(rider.baseStats.effectHitRate, classDefaults.effectHitRate, `${spec.id} EHR`);
        assertEq(rider.baseStats.effectResistance, classDefaults.effectResistance, `${spec.id} ERES`);
        assertEq(rider.baseStats.blockRate, classDefaults.blockRate, `${spec.id} BLK`);
        assertEq(rider.baseStats.healingBonus, classDefaults.healingBonus, `${spec.id} HEAL`);

        const baseForm = getRiderBaseForm(spec.id);
        assertEq(baseForm?.formId, spec.formId, `${spec.id} baseForm ID`);
        assertEq(baseForm?.formName, spec.formName, `${spec.id} baseForm name`);
        assert(RIDER_FORMS.some((f) => f.formId === spec.formId), `RIDER_FORMS contains ${spec.formId}`);
      }
      return 'All 5 Batch 03 Riders match approved identity, rarity, attribute, class & Lv.1 stats';
    }),

    runTest('B03-03', 'Four skill slots, 20 unique stable IDs, cooldowns & Thai copy', () => {
      const seen = new Set<string>();
      for (const spec of EXPECTED_BATCH_03) {
        const rider = RIDER_BY_ID[spec.id];
        const slots = [
          { key: 'basicAttack', id: rider.skills.basicAttack, expected: spec.skills.basicAttack, type: 'BASIC_ATTACK', cd: null },
          { key: 'activeSkill', id: rider.skills.activeSkill, expected: spec.skills.activeSkill, type: 'ACTIVE_SKILL', cd: spec.activeCd },
          { key: 'ultimateSkill', id: rider.skills.ultimateSkill, expected: spec.skills.ultimateSkill, type: 'ULTIMATE_SKILL', cd: spec.ultimateCd },
          { key: 'passiveSkill', id: rider.skills.passiveSkill, expected: spec.skills.passiveSkill, type: 'PASSIVE_SKILL', cd: null },
        ] as const;

        for (const s of slots) {
          assertEq(s.id, s.expected, `${spec.id}.${s.key}`);
          assert(typeof s.id === 'string' && s.id.length > 0, `${spec.id}.${s.key} must be non-null string`);
          const skillId = s.id as string;
          assert(!seen.has(skillId), `Duplicate Batch 03 skillId ${skillId}`);
          seen.add(skillId);
          const def = SKILL_BY_ID[skillId];
          assert(Boolean(def), `Missing SKILL_BY_ID[${skillId}]`);
          assertEq(def.riderId, spec.id, `${skillId} riderId`);
          assertEq(def.formId, spec.formId, `${skillId} formId`);
          assertEq(def.skillType, s.type, `${skillId} skillType`);
          assertEq(def.cooldownSeconds, s.cd, `${skillId} cooldownSeconds`);
          const expectedIconFilename =
            BATCH_03_FUTURE_ASSET_REFERENCES.skillIcons[
              skillId as keyof typeof BATCH_03_FUTURE_ASSET_REFERENCES.skillIcons
            ];
          assertEq(
            def.iconAsset,
            `/assets/skills/${expectedIconFilename}`,
            `${skillId} integrated iconAsset path`
          );
          assert(Boolean(SKILL_DESCRIPTION_TH[skillId]), `Missing Thai description for ${skillId}`);
        }
        assert(
          typeof rider.assets.battleSprite === 'string' &&
            rider.assets.battleSprite.startsWith('/assets/riders/') &&
            rider.assets.battleSprite.endsWith('/battle/idle.png'),
          `${spec.id} integrated battleSprite path invalid: ${String(rider.assets.battleSprite)}`
        );
      }
      assertEq(seen.size, 20, 'Unique Batch 03 skill IDs');
      return '20 unique Batch 03 skill IDs, cooldowns, Thai copy & integrated Phase 03.4.4-C assets verified';
    }),

    runTest('B03-04', 'W — Cyclone Acceleration (SPD +25%, 8s), Joker Extreme (DEF Down -30%, 10s), Gaia Library (EHR +20 pp)', () => {
      const active = SKILL_BY_ID[BATCH_03_SKILL_IDS.w.activeSkill];
      assertEq(active.targetType, 'ALL_ALLIES', 'W Active target');
      assertEq(active.effects.length, 1, 'W Active effect count (non-damaging)');
      assertEq(active.effects[0].statusEffectId, 'SPD_UP', 'W Active status');
      assertEq(active.effects[0].flatValue, 25, 'W Active SPD%');
      assertEq(active.effects[0].durationSeconds, 8, 'W Active duration');
      assertEq(active.effects[0].includeCaster, true, 'W Active includes caster');

      const ult = SKILL_BY_ID[BATCH_03_SKILL_IDS.w.ultimateSkill];
      assertEq(ult.effects[0].scalingMultiplier, 4.2, 'W Ultimate ATK multiplier');
      assertEq(ult.effects[1].statusEffectId, 'DEF_DOWN', 'W Ultimate debuff');
      assertEq(ult.effects[1].flatValue, 30, 'W Ultimate DEF Down%');
      assertEq(ult.effects[1].durationSeconds, 10, 'W Ultimate debuff duration');
      assertEq(ult.effects[1].activationProbability, 100, 'W Ultimate base chance');
      assertEq(ult.effects[1].appliesAfterDamage, true, 'W Ultimate applies after damage');

      const passive = SKILL_BY_ID[BATCH_03_SKILL_IDS.w.passiveSkill];
      assertEq(passive.passiveTrigger, 'WHILE_SOURCE_ALIVE', 'W Passive trigger');
      assertEq(passive.effects[0].effectType, 'TEAM_AURA', 'W Passive effectType');
      assertEq(passive.effects[0].effectHitRateBonusPoints, 20, 'W Passive EHR bonus pp');
      assertEq(passive.effects[0].auraSourceBound, true, 'W Passive aura source bound');
      return 'W kit metadata verified';
    }),

    runTest('B03-05', 'OOO — 3-hit Active, 3 Core Medals max, +45 pp CRIT DMG max (160/175/190/205%)', () => {
      const medal = COMBAT_RESOURCES.OOO_CORE_MEDAL;
      assertEq(medal.maxValue, 3, 'Core Medal maxValue');
      assertEq(medal.initialValue, 0, 'Core Medal initialValue');
      assertEq(medal.persistentBetweenBattles, false, 'Core Medal non-persistent between battles');
      assertEq(medal.persistentInPlayerSave, false, 'Core Medal non-persistent in save');
      assertEq(medal.maxGainPerExecution, 1, 'Core Medal max gain per execution');
      assertEq(medal.generatedBySkillId, BATCH_03_SKILL_IDS.ooo.activeSkill, 'Generated by Active');
      assert(
        medal.additionalGeneratedBySkillIds?.includes(BATCH_03_SKILL_IDS.ooo.basicAttack),
        'Also generated by Basic'
      );

      const active = SKILL_BY_ID[BATCH_03_SKILL_IDS.ooo.activeSkill];
      const dmg = active.effects[0];
      assertEq(dmg.hitCount, 3, 'OOO Active hitCount');
      assertClose(dmg.scalingMultiplier ?? 0, 0.9, 'OOO Active per-hit scaling');
      assertClose((dmg.hitCount ?? 0) * (dmg.scalingMultiplier ?? 0), 2.7, 'OOO Active total scaling');

      const ult = SKILL_BY_ID[BATCH_03_SKILL_IDS.ooo.ultimateSkill];
      const ultDmg = ult.effects[0];
      const baseCdmg = RIDER_BY_ID.heisei_12_ooo.baseStats.criticalDamage;
      const bonusPerMedal = ultDmg.bonusCritDamagePointsPerStack ?? 0;
      const maxStacks = ultDmg.maxConditionalStacks ?? 0;
      assertEq(ultDmg.scalingMultiplier, 4.5, 'OOO Ultimate ATK scaling');
      assertEq(bonusPerMedal, 15, 'OOO bonus CRIT DMG per Medal');
      assertEq(maxStacks, 3, 'OOO max Medals for Ultimate');
      assertEq(bonusPerMedal * maxStacks, 45, 'OOO max bonus CRIT DMG pp');
      assertEq(baseCdmg + 0 * bonusPerMedal, 160, '0 Medals CRIT DMG');
      assertEq(baseCdmg + 1 * bonusPerMedal, 175, '1 Medal CRIT DMG');
      assertEq(baseCdmg + 2 * bonusPerMedal, 190, '2 Medals CRIT DMG');
      assertEq(baseCdmg + 3 * bonusPerMedal, 205, '3 Medals CRIT DMG');
      assertEq(ultDmg.consumesStacks, true, 'OOO Ultimate consumes Medals');
      return 'OOO 3-hit Active, 0..3 Core Medals & 160/175/190/205% CRIT DMG verified';
    }),

    runTest('B03-06', 'Fourze — Shield 15% of Fourze Max HP (262.5) & separate Ultimate targets', () => {
      const fourze = RIDER_BY_ID.heisei_13_fourze;
      const active = SKILL_BY_ID[BATCH_03_SKILL_IDS.fourze.activeSkill];
      const shield = active.effects[0];
      assertEq(shield.effectType, 'SHIELD', 'Fourze Active effectType');
      assertEq(shield.scalingSource, 'CASTER_MAX_HP', 'Fourze Shield scaling owner');
      assertEq(shield.scalingStat, 'HP', 'Fourze Shield scalingStat');
      assertClose(shield.scalingMultiplier ?? 0, 0.15, 'Fourze Shield multiplier');
      assertClose(fourze.baseStats.hp * (shield.scalingMultiplier ?? 0), 262.5, 'Fourze raw Shield');
      assertEq(shield.durationSeconds, 8, 'Fourze Shield duration');
      assertEq(shield.includeCaster, true, 'Fourze Shield includes caster');

      const ult = SKILL_BY_ID[BATCH_03_SKILL_IDS.fourze.ultimateSkill];
      assertEq(ult.targetType, 'SINGLE_ENEMY', 'Fourze Ult damage target');
      assertEq(ult.secondaryTargetType, 'ALL_ENEMIES', 'Fourze Ult Taunt target');
      assertEq(ult.effects[0].target, 'SINGLE_ENEMY', 'Fourze Ult effect 0 target');
      assertEq(ult.effects[0].scalingStat, 'DEF', 'Fourze Ult scalingStat');
      assertEq(ult.effects[0].scalingMultiplier, 3.5, 'Fourze Ult scalingMultiplier');
      assertEq(ult.effects[1].target, 'ALL_ENEMIES', 'Fourze Ult effect 1 target');
      assertEq(ult.effects[1].statusEffectId, 'TAUNT', 'Fourze Ult Taunt');
      assertEq(ult.effects[1].durationSeconds, 5, 'Fourze Ult Taunt duration');
      assertEq(ult.effects[1].activationProbability, 100, 'Fourze Ult Taunt base chance');

      const passive = SKILL_BY_ID[BATCH_03_SKILL_IDS.fourze.passiveSkill];
      assertEq(passive.effects[0].flatValue, 15, 'Fourze Aura DEF%');
      assertClose(fourze.baseStats.defense * 1.15, 230, 'Fourze DEF with aura');
      return 'Fourze raw Shield 262.5, separate Ult targets & DEF aura (200→230) verified';
    }),

    runTest('B03-07', 'Wizard — Heal 12% Wizard Max HP (156), Cleanse 1 & The Last Hope recipient Max HP', () => {
      const wizard = RIDER_BY_ID.heisei_14_wizard;
      const active = SKILL_BY_ID[BATCH_03_SKILL_IDS.wizard.activeSkill];
      const heal = active.effects[0];
      const cleanse = active.effects[1];
      assertEq(heal.effectType, 'HEAL', 'Wizard Heal effectType');
      assertEq(heal.scalingSource, 'CASTER_MAX_HP', 'Wizard Heal scalingSource');
      assertClose(heal.scalingMultiplier ?? 0, 0.12, 'Wizard Heal multiplier');
      assertClose(wizard.baseStats.hp * (heal.scalingMultiplier ?? 0), 156, 'Wizard raw Heal');
      assertEq(heal.noRevive, true, 'Wizard Heal no revive');
      assertEq(cleanse.effectType, 'CLEANSE', 'Wizard Cleanse effectType');
      assertEq(cleanse.cleanseCount, 1, 'Wizard Cleanse count');
      assertEq(cleanse.cleansePriority, 'OLDEST_FIRST', 'Wizard Cleanse priority');

      const ult = SKILL_BY_ID[BATCH_03_SKILL_IDS.wizard.ultimateSkill];
      assertEq(ult.targetType, 'SINGLE_ENEMY', 'Wizard Ult damage target');
      assertEq(ult.secondaryTargetType, 'ALL_ALLIES', 'Wizard Ult buff target');
      assertEq(ult.effects[0].scalingMultiplier, 4.0, 'Wizard Ult ATK multiplier');
      assertEq(ult.effects[1].effectResistanceBonusPoints, 30, 'Wizard Ult ERES pp');
      assertEq(ult.effects[1].durationSeconds, 10, 'Wizard Ult ERES duration');

      const passive = SKILL_BY_ID[BATCH_03_SKILL_IDS.wizard.passiveSkill];
      const dp = passive.effects[0].deathPreventionRules;
      assert(Boolean(dp), 'Missing deathPreventionRules');
      assertEq(passive.maximumActivations, 1, 'The Last Hope maxActivations');
      assertEq(dp!.sharedTeamScope, true, 'Shared team scope');
      assertEq(dp!.maxActivationsPerBattle, 1, '1 activation per battle');
      assertEq(dp!.initialAvailable, true, 'Initial available');
      assertEq(dp!.resetsOnNewBattle, true, 'Resets on new battle');
      assertEq(dp!.persistentInPlayerSave, false, 'Not persisted in player save');
      assertEq(dp!.requiresSourceAlive, true, 'Wizard must be alive');
      assertEq(dp!.protectsCaster, true, 'Protects Wizard too');
      assertEq(dp!.evaluationStage, 'AFTER_SHIELD_BEFORE_DEFEAT', 'Eval stage');
      assertEq(dp!.healScalingSource, 'RECIPIENT_MAX_HP', 'Scales from recipient Max HP');
      assertEq(dp!.grantsInvincibility, false, 'No invincibility');
      assertEq(dp!.grantsStatusImmunity, false, 'No immunity');
      assertEq(dp!.isRevive, false, 'Not revive');

      // Spec formula example: 1000 max HP, 300 HP, 500 dmg -> saved at 1 + 15% of 1000 = 151
      const recipientMaxHp = 1000;
      const savedHp = dp!.minimumHpOnSave + recipientMaxHp * dp!.postSaveHealMaxHpFraction;
      assertClose(savedHp, 151, 'The Last Hope example HP');
      return 'Wizard Heal 156, Cleanse 1, Ult ERES +30pp & Last Hope (1+150=151) verified';
    }),

    runTest('B03-08', 'Gaim — 5 Armor Stacks (+25% DEF max), Orange Charge 250–375% DEF examples', () => {
      const gaim = RIDER_BY_ID.heisei_15_gaim;
      const armor = COMBAT_RESOURCES.GAIM_ARMOR_STACK;
      assertEq(armor.maxValue, 5, 'Armor Stack maxValue');
      assertEq(armor.initialValue, 0, 'Armor Stack initialValue');
      assertEq(armor.perStackDefBonusPoints, 5, 'Armor Stack DEF bonus per stack');
      assertEq(armor.maxValue * (armor.perStackDefBonusPoints ?? 0), 25, 'Max Armor Stack DEF%');
      assertEq(armor.persistentBetweenBattles, false, 'Armor Stack non-persistent');
      assertEq(armor.persistentInPlayerSave, false, 'Armor Stack not saved');

      const active = SKILL_BY_ID[BATCH_03_SKILL_IDS.gaim.activeSkill];
      assertEq(active.targetType, 'SELF', 'Gaim Active target');
      assertEq(active.effects[0].statusEffectId, 'DEF_UP', 'Gaim Active DEF_UP');
      assertEq(active.effects[0].flatValue, 35, 'Gaim Active DEF +35%');
      assertEq(active.effects[0].durationSeconds, 10, 'Gaim Active DEF duration');
      assertEq(active.effects[1].blockRateBonusPoints, 25, 'Gaim Active Block Rate +25 pp');
      assertEq(active.effects[1].durationSeconds, 10, 'Gaim Active Block duration');

      const ult = SKILL_BY_ID[BATCH_03_SKILL_IDS.gaim.ultimateSkill];
      const dmg = ult.effects[0];
      assertEq(ult.targetType, 'ALL_ENEMIES', 'Gaim Ult AoE target');
      assertEq(dmg.scalingStat, 'DEF', 'Gaim Ult scalingStat');
      assertClose(dmg.scalingMultiplier ?? 0, 2.5, 'Gaim Ult base mult');
      assertClose(dmg.perStackScalingMultiplier ?? 0, 0.25, 'Gaim Ult per-stack mult');
      assertEq(dmg.maxConditionalStacks, 5, 'Gaim Ult max stacks');
      assertClose(dmg.maxAdditionalScalingMultiplier ?? 0, 1.25, 'Gaim Ult max bonus mult');
      assertClose((dmg.scalingMultiplier ?? 0) + (dmg.maxAdditionalScalingMultiplier ?? 0), 3.75, 'Gaim Ult max total mult');
      assertEq(dmg.snapshotExecution, true, 'Gaim Ult snapshots execution');
      assertEq(dmg.consumesStacks, true, 'Gaim Ult consumes stacks');

      // Spec raw damage examples with base DEF 220
      const baseDef = gaim.baseStats.defense;
      assertClose(baseDef * 2.5, 550, 'Gaim raw dmg 0 stacks');
      assertClose(baseDef * 1.25 * 3.75, 1031.25, 'Gaim raw dmg 5 stacks (no guard)');
      assertClose(baseDef * 1.6 * 3.75, 1320, 'Gaim raw dmg 5 stacks + Guard');
      return 'Gaim 5 stacks (+25% DEF), 250–375% DEF & raw dmg 550/1031.25/1320 verified';
    }),

    runTest('B03-09', 'Batch 01 & 02 untouched, ASCII asset filenames & save compatibility', () => {
      const b01Ids = Object.values(BATCH_01_SKILL_IDS).flatMap((bundle) => Object.values(bundle));
      const b02Ids = Object.values(BATCH_02_SKILL_IDS).flatMap((bundle) => Object.values(bundle));
      assertEq(b01Ids.length, 20, 'Batch 01 skill count');
      assertEq(b02Ids.length, 20, 'Batch 02 skill count');
      for (const id of [...b01Ids, ...b02Ids]) {
        const skill = SKILL_BY_ID[id];
        assert(Boolean(skill), `Batch 01/02 skill missing: ${id}`);
        assert(Boolean(skill.iconAsset), `Batch 01/02 skill lost iconAsset: ${id}`);
      }

      // ASCII-only future filenames (no invisible soft-hyphen \u00ad)
      const allFutureNames = [
        ...Object.values(BATCH_03_FUTURE_ASSET_REFERENCES.skillIcons),
        ...Object.values(BATCH_03_FUTURE_ASSET_REFERENCES.battleSprites),
      ];
      for (const filename of allFutureNames) {
        assert(/^[a-z0-9_]+\.png$/.test(filename), `Non-ASCII or invalid future filename: ${JSON.stringify(filename)}`);
      }
      assertEq(
        BATCH_03_FUTURE_ASSET_REFERENCES.skillIcons[BATCH_03_SKILL_IDS.gaim.basicAttack],
        'gaim_daidaimaru_slash.png',
        'Normalized Daidaimaru filename'
      );

      // Save compatibility: starter roster still Kuuga only, Batch 03 not auto-granted
      const initialSave = createDefaultStarterRoster();
      const ownedIds = Object.keys(initialSave.ownedRiders);
      assertEq(ownedIds.length, 1, 'Starter roster count');
      assertEq(ownedIds[0], 'heisei_01_kuuga', 'Starter Rider is Kuuga only');
      for (const spec of EXPECTED_BATCH_03) {
        assert(!(spec.id in initialSave.ownedRiders), `Batch 03 Rider ${spec.id} must not be auto-granted`);
      }

      return 'Batch 01/02 intact, 25 ASCII future filenames clean & save compatibility preserved';
    }),
  ];

  const passed = results.filter((r) => r.passed).length;
  return {
    total: results.length,
    passed,
    failed: results.length - passed,
    results,
  };
}
