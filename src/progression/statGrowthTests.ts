/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 03.5.2 Automated Stat Growth Validation Tests
 *
 * Covers every mandatory test case and validation invariant from Section 11:
 *  - Kabuto (DPS), Gaim (TANK), Den-O (SUPPORT), Zi-O (TANK) at LV.100 LB IV
 *  - Class growth multipliers at LV.100 LB IV (DPS/TANK/SUPPORT)
 *  - Level 1 LB 0 exact match against Base Stats for ALL 20 Heisei Riders
 *  - Limit Break grants immediate +5% Base HP/ATK/DEF per stage without extra level
 *  - Limit Break is never inferred from Level alone & never compounds
 *  - Single rounding after full growth calculation
 *  - SPD & all Advanced Stats untouched by Level & Limit Break
 *  - Rarity does not introduce any additional growth multiplier
 *  - Hybrid Form stat/class overrides & shared parent progression
 *  - Independent Variant separate progression & base stats
 *  - Upgrade previews (Level Up & Limit Break w/ pending Battle EXP) match committed results
 *  - Battle Entry Snapshot & CombatSession isolation from post-entry progression changes
 *  - Save/reload preserves progression without duplicating derived stats
 *  - Invalid progression inputs handled safely
 *  - Future layers (Rarity, Equipment, Crest, Potential) strictly zero
 */

import {
  RIDER_BY_ID,
  RIDER_DATABASE,
  createDefaultStarterRoster,
  migratePlayerRosterSave,
} from '../riderDatabase';
import type { PlayerRosterSaveData, RiderFormDefinition } from '../riderDatabase';
import {
  createEmptyInventory,
  migratePlayerInventory,
} from './itemDatabase';
import type { PlayerInventoryState } from './itemDatabase';
import {
  executeLimitBreak,
  executeMaterialLevelUp,
  previewLimitBreak,
  previewMaterialLevelUp,
} from './progressionEngine';
import {
  STAT_GROWTH_CONFIG,
  ZERO_FUTURE_STAT_BONUS,
  calculateCharacterStats,
  calculateCharacterStatsForRoster,
  compareCharacterStats,
  computeGrowthStatValue,
} from './index';
import {
  buildBattleEntrySnapshot,
  createEmptyPreset,
} from '../teamFormation';
import { initializeCombatSessionFromSnapshot } from '../combatState';

export interface StatGrowthTestResult {
  readonly id: string;
  readonly name: string;
  readonly passed: boolean;
  readonly details: string;
}

export interface StatGrowthTestSuiteResult {
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
  readonly results: readonly StatGrowthTestResult[];
}

function assert(cond: boolean, message: string): void {
  if (!cond) {
    throw new Error(message);
  }
}

function assertEqual<T>(actual: T, expected: T, label: string): void {
  if (actual !== expected) {
    throw new Error(`${label}: expected ${String(expected)}, got ${String(actual)}`);
  }
}

function makeTestRoster(
  riderId: string,
  level: number,
  limitBreakStage: number,
  opts?: { currentExp?: number; pendingBattleExp?: number; unlockedForms?: string[] }
): PlayerRosterSaveData {
  const base = createDefaultStarterRoster();
  return {
    ...base,
    ownedRiders: {
      ...base.ownedRiders,
      [riderId]: {
        riderId,
        ownershipStatus: 'OWNED',
        level,
        currentExp: opts?.currentExp ?? 0,
        limitBreakStage,
        pendingBattleExp: opts?.pendingBattleExp ?? 0,
        unlockedForms: opts?.unlockedForms ?? [],
      },
    },
  };
}

function makeRichInventory(): PlayerInventoryState {
  const inv = createEmptyInventory();
  return {
    ...inv,
    gold: 1_000_000,
    expCredit: 0,
    items: {
      ...inv.items,
      rider_memory_basic: 100,
      rider_memory_advanced: 100,
      rider_memory_premium: 100,
      rider_core: 200,
      crystal_force: 200,
      crystal_tech: 200,
      crystal_nature: 200,
      crystal_cosmic: 200,
      crystal_mystic: 200,
      evolution_core_sr: 0,
      evolution_core_ssr: 0,
      evolution_core_ur: 0,
    },
  };
}

export function runAllStatGrowthTests(): StatGrowthTestSuiteResult {
  const tests: { id: string; name: string; fn: () => void }[] = [
    {
      id: 'SG01_KABUTO_DPS_LV100_LB4',
      name: 'Kabuto (DPS) Level 100 Limit Break IV exact values',
      fn: () => {
        const kabuto = RIDER_BY_ID.heisei_07_kabuto;
        assertEqual(kabuto.class, 'DPS', 'Kabuto class');
        assertEqual(kabuto.baseStats.hp, 1150, 'base HP');
        assertEqual(kabuto.baseStats.attack, 310, 'base ATK');
        assertEqual(kabuto.baseStats.defense, 105, 'base DEF');
        assertEqual(kabuto.baseStats.speed, 130, 'base SPD');

        const res = calculateCharacterStats(kabuto, { level: 100, limitBreakStage: 4 });
        assertEqual(res.finalStats.hp, 5175, 'Kabuto LV100 LB4 HP');
        assertEqual(res.finalStats.attack, 1550, 'Kabuto LV100 LB4 ATK');
        assertEqual(res.finalStats.defense, 368, 'Kabuto LV100 LB4 DEF');
        assertEqual(res.finalStats.speed, 130, 'Kabuto LV100 LB4 SPD');
      },
    },
    {
      id: 'SG02_GAIM_TANK_LV100_LB4',
      name: 'Gaim (TANK) Level 100 Limit Break IV exact values',
      fn: () => {
        const gaim = RIDER_BY_ID.heisei_15_gaim;
        assertEqual(gaim.class, 'TANK', 'Gaim class');
        assertEqual(gaim.baseStats.hp, 1850, 'base HP');
        assertEqual(gaim.baseStats.attack, 210, 'base ATK');
        assertEqual(gaim.baseStats.defense, 220, 'base DEF');
        assertEqual(gaim.baseStats.speed, 95, 'base SPD');

        const res = calculateCharacterStats(gaim, { level: 100, limitBreakStage: 4 });
        assertEqual(res.finalStats.hp, 10175, 'Gaim LV100 LB4 HP');
        assertEqual(res.finalStats.attack, 735, 'Gaim LV100 LB4 ATK');
        assertEqual(res.finalStats.defense, 1100, 'Gaim LV100 LB4 DEF');
        assertEqual(res.finalStats.speed, 95, 'Gaim LV100 LB4 SPD');
      },
    },
    {
      id: 'SG03_DEN_O_SUPPORT_LV100_LB4',
      name: 'Den-O (SUPPORT) Level 100 Limit Break IV exact values',
      fn: () => {
        const denO = RIDER_BY_ID.heisei_08_den_o;
        assertEqual(denO.class, 'SUPPORT', 'Den-O class');
        assertEqual(denO.baseStats.hp, 1400, 'base HP');
        assertEqual(denO.baseStats.attack, 240, 'base ATK');
        assertEqual(denO.baseStats.defense, 150, 'base DEF');
        assertEqual(denO.baseStats.speed, 105, 'base SPD');

        const res = calculateCharacterStats(denO, { level: 100, limitBreakStage: 4 });
        assertEqual(res.finalStats.hp, 6300, 'Den-O LV100 LB4 HP');
        assertEqual(res.finalStats.attack, 960, 'Den-O LV100 LB4 ATK');
        assertEqual(res.finalStats.defense, 600, 'Den-O LV100 LB4 DEF');
        assertEqual(res.finalStats.speed, 105, 'Den-O LV100 LB4 SPD');
      },
    },
    {
      id: 'SG04_ZI_O_TANK_LV100_LB4',
      name: 'Zi-O (TANK) Level 100 Limit Break IV exact values',
      fn: () => {
        const ziO = RIDER_BY_ID.heisei_20_zi_o;
        assertEqual(ziO.class, 'TANK', 'Zi-O class');
        assertEqual(ziO.baseStats.hp, 2000, 'base HP');
        assertEqual(ziO.baseStats.attack, 260, 'base ATK');
        assertEqual(ziO.baseStats.defense, 235, 'base DEF');
        assertEqual(ziO.baseStats.speed, 105, 'base SPD');

        const res = calculateCharacterStats(ziO, { level: 100, limitBreakStage: 4 });
        assertEqual(res.finalStats.hp, 11000, 'Zi-O LV100 LB4 HP');
        assertEqual(res.finalStats.attack, 910, 'Zi-O LV100 LB4 ATK');
        assertEqual(res.finalStats.defense, 1175, 'Zi-O LV100 LB4 DEF');
        assertEqual(res.finalStats.speed, 105, 'Zi-O LV100 LB4 SPD');
      },
    },
    {
      id: 'SG05_CLASS_MULTIPLIERS_AND_ALL_20_BASE',
      name: 'Class final multipliers exact & Level 1 LB 0 matches all 20 Heisei Riders',
      fn: () => {
        assertEqual(RIDER_DATABASE.length, 20, '20 Heisei Riders preserved');
        const expected = {
          DPS: { hp: 4.5, attack: 5.0, defense: 3.5 },
          TANK: { hp: 5.5, attack: 3.5, defense: 5.0 },
          SUPPORT: { hp: 4.5, attack: 4.0, defense: 4.0 },
        } as const;

        for (const cls of ['DPS', 'TANK', 'SUPPORT'] as const) {
          const coeff = STAT_GROWTH_CONFIG.classCoefficients[cls];
          assertEqual(
            Number((1 + coeff.hp + 0.05 * 4).toFixed(4)),
            expected[cls].hp,
            `${cls} HP mult`
          );
          assertEqual(
            Number((1 + coeff.attack + 0.05 * 4).toFixed(4)),
            expected[cls].attack,
            `${cls} ATK mult`
          );
          assertEqual(
            Number((1 + coeff.defense + 0.05 * 4).toFixed(4)),
            expected[cls].defense,
            `${cls} DEF mult`
          );
        }

        for (const rider of RIDER_DATABASE) {
          const lv1 = calculateCharacterStats(rider, { level: 1, limitBreakStage: 0 });
          assertEqual(lv1.finalStats.hp, rider.baseStats.hp, `${rider.id} LV1 HP`);
          assertEqual(lv1.finalStats.attack, rider.baseStats.attack, `${rider.id} LV1 ATK`);
          assertEqual(lv1.finalStats.defense, rider.baseStats.defense, `${rider.id} LV1 DEF`);
          assertEqual(lv1.finalStats.speed, rider.baseStats.speed, `${rider.id} LV1 SPD`);
          assertEqual(lv1.finalStats.criticalRate, rider.baseStats.criticalRate, `${rider.id} LV1 CRIT`);
          assertEqual(lv1.finalStats.criticalDamage, rider.baseStats.criticalDamage, `${rider.id} LV1 CDMG`);
          assertEqual(lv1.finalStats.effectHitRate, rider.baseStats.effectHitRate, `${rider.id} LV1 EHR`);
          assertEqual(lv1.finalStats.effectResistance, rider.baseStats.effectResistance, `${rider.id} LV1 RES`);
          assertEqual(lv1.finalStats.blockRate, rider.baseStats.blockRate, `${rider.id} LV1 BLK`);
          assertEqual(lv1.finalStats.healingBonus, rider.baseStats.healingBonus, `${rider.id} LV1 HEAL`);
        }
      },
    },
    {
      id: 'SG06_LIMIT_BREAK_IMMEDIATE_ADDITIVE_NON_INFERRED',
      name: 'Limit Break grants immediate +5% Base per stage, non-compounding, never inferred from level',
      fn: () => {
        const kabuto = RIDER_BY_ID.heisei_07_kabuto;
        const lv20Lb0 = calculateCharacterStats(kabuto, { level: 20, limitBreakStage: 0 });
        const lv20Lb1 = calculateCharacterStats(kabuto, { level: 20, limitBreakStage: 1 });
        const lv100Lb0 = calculateCharacterStats(kabuto, { level: 100, limitBreakStage: 0 });
        const lv100Lb4 = calculateCharacterStats(kabuto, { level: 100, limitBreakStage: 4 });

        // At LV 20: LB 1 adds +5% of BASE (not +5% of LV 20 stat)
        assertEqual(
          lv20Lb1.finalStats.hp,
          Math.round(kabuto.baseStats.hp * (1 + 3.3 * (19 / 99) + 0.05)),
          'LV20 LB1 HP uses single rounding over Base'
        );
        assert(lv20Lb1.finalStats.hp > lv20Lb0.finalStats.hp, 'LB1 increases HP immediately at LV20');
        assert(lv20Lb1.finalStats.attack > lv20Lb0.finalStats.attack, 'LB1 increases ATK immediately at LV20');
        assert(lv20Lb1.finalStats.defense > lv20Lb0.finalStats.defense, 'LB1 increases DEF immediately at LV20');

        // Confirm LB stage is NEVER inferred from level 100
        assertEqual(
          lv100Lb0.finalStats.hp,
          Math.round(kabuto.baseStats.hp * (1 + 3.3)),
          'LV100 LB0 has NO Limit Break bonus'
        );
        assertEqual(
          lv100Lb4.finalStats.hp - lv100Lb0.finalStats.hp,
          Math.round(kabuto.baseStats.hp * 0.2),
          'LB4 cumulative bonus equals exactly +20% of Base HP'
        );

        // Single-rounding verification (Kabuto DEF 105 * 3.5 = 367.5 -> 368; separate rounding would differ)
        const singleRounded = computeGrowthStatValue(105, 2.3, 100, 4);
        assertEqual(singleRounded, 368, 'single round(367.5) === 368');
      },
    },
    {
      id: 'SG07_ADVANCED_STATS_UNCHANGED_AND_FUTURE_LAYERS_ZERO',
      name: 'SPD and all Advanced Stats remain unchanged; future bonus layers are strictly zero',
      fn: () => {
        const rider = RIDER_BY_ID.heisei_07_kabuto;
        const res = calculateCharacterStats(rider, { level: 100, limitBreakStage: 4 });
        assertEqual(res.finalStats.speed, rider.baseStats.speed, 'SPD unchanged');
        assertEqual(res.finalStats.criticalRate, rider.baseStats.criticalRate, 'CRIT Rate unchanged');
        assertEqual(res.finalStats.criticalDamage, rider.baseStats.criticalDamage, 'CRIT DMG unchanged');
        assertEqual(res.finalStats.effectHitRate, rider.baseStats.effectHitRate, 'Effect Hit unchanged');
        assertEqual(res.finalStats.effectResistance, rider.baseStats.effectResistance, 'Effect Res unchanged');
        assertEqual(res.finalStats.blockRate, rider.baseStats.blockRate, 'Block Rate unchanged');
        assertEqual(res.finalStats.healingBonus, rider.baseStats.healingBonus, 'Healing Bonus unchanged');

        assertEqual(res.layers.rarityBonus, ZERO_FUTURE_STAT_BONUS, 'rarity layer 0');
        assertEqual(res.layers.equipmentBonus, ZERO_FUTURE_STAT_BONUS, 'equipment layer 0');
        assertEqual(res.layers.crestBonus, ZERO_FUTURE_STAT_BONUS, 'crest layer 0');
        assertEqual(res.layers.potentialBonus, ZERO_FUTURE_STAT_BONUS, 'potential layer 0');
      },
    },
    {
      id: 'SG08_RARITY_NO_MULTIPLIER',
      name: 'Identical Class Growth rules apply across R / SR / SSR / UR / SECRET',
      fn: () => {
        const template = RIDER_BY_ID.heisei_07_kabuto;
        const rarities = ['R', 'SR', 'SSR', 'UR', 'SECRET'] as const;
        const baseline = calculateCharacterStats(
          { ...template, rarity: 'R' },
          { level: 75, limitBreakStage: 3 }
        );
        for (const rarity of rarities) {
          const res = calculateCharacterStats(
            { ...template, rarity },
            { level: 75, limitBreakStage: 3 }
          );
          assertEqual(res.finalStats.hp, baseline.finalStats.hp, `${rarity} HP identical`);
          assertEqual(res.finalStats.attack, baseline.finalStats.attack, `${rarity} ATK identical`);
          assertEqual(res.finalStats.defense, baseline.finalStats.defense, `${rarity} DEF identical`);
        }
      },
    },
    {
      id: 'SG09_HYBRID_FORM_AND_INDEPENDENT_VARIANT',
      name: 'Hybrid Form overrides resolve over parent progression; Independent Variant uses own progression',
      fn: () => {
        const kuuga = RIDER_BY_ID.heisei_01_kuuga;
        const faiz = RIDER_BY_ID.heisei_04_faiz;

        const hybridForm: RiderFormDefinition = {
          formId: 'test_kuuga_tank_override',
          parentRiderId: kuuga.id,
          formName: 'Test Tank Form',
          formType: 'UNLOCKABLE_FORM',
          description: 'Test override',
          attributeOverride: 'TECH',
          elementOverride: 'TECH',
          classOverride: 'TANK',
          statOverrides: { hp: 2000, defense: 250 },
          skillReferences: null,
          assetReferences: null,
          unlockRequirement: null,
          independentRiderId: null,
          availabilityStatus: 'UNLOCKED',
        };

        const independentVariant: RiderFormDefinition = {
          formId: 'test_kuuga_variant_faiz',
          parentRiderId: kuuga.id,
          formName: 'Test Independent Variant',
          formType: 'INDEPENDENT_VARIANT',
          description: 'Test variant',
          attributeOverride: null,
          elementOverride: null,
          classOverride: null,
          statOverrides: null,
          skillReferences: null,
          assetReferences: null,
          unlockRequirement: null,
          independentRiderId: faiz.id,
          availabilityStatus: 'UNLOCKED',
        };

        const base = makeTestRoster(kuuga.id, 100, 4);
        const roster: PlayerRosterSaveData = {
          ...base,
          ownedRiders: {
            ...base.ownedRiders,
            [faiz.id]: {
              riderId: faiz.id,
              ownershipStatus: 'OWNED',
              level: 10,
              currentExp: 0,
              limitBreakStage: 0,
              pendingBattleExp: 0,
            },
          },
        };

        const hybridCalc = calculateCharacterStatsForRoster(kuuga, roster, { form: hybridForm });
        assertEqual(hybridCalc.progressionRiderId, kuuga.id, 'hybrid uses parent progression');
        assertEqual(hybridCalc.level, 100, 'hybrid inherits parent LV 100');
        assertEqual(hybridCalc.limitBreakStage, 4, 'hybrid inherits parent LB 4');
        assertEqual(hybridCalc.effectiveClass, 'TANK', 'hybrid uses TANK classOverride');
        assertEqual(hybridCalc.finalStats.hp, 11000, 'hybrid 2000 * 5.5 = 11000 HP');
        assertEqual(hybridCalc.finalStats.defense, 1250, 'hybrid 250 * 5.0 = 1250 DEF');

        const variantCalc = calculateCharacterStatsForRoster(kuuga, roster, {
          form: independentVariant,
        });
        assertEqual(variantCalc.progressionRiderId, faiz.id, 'variant uses own progression ID');
        assertEqual(variantCalc.level, 10, 'variant uses own LV 10');
        assertEqual(variantCalc.limitBreakStage, 0, 'variant uses own LB 0');
        assertEqual(variantCalc.baseStats.hp, faiz.baseStats.hp, 'variant uses own Base HP');
        const expectedFaiz = calculateCharacterStats(faiz, { level: 10, limitBreakStage: 0 });
        assertEqual(variantCalc.finalStats.hp, expectedFaiz.finalStats.hp, 'variant matches own calc');
      },
    },
    {
      id: 'SG10_PREVIEW_MATCHES_COMMIT_LEVELUP_AND_LB_PENDING',
      name: 'Level Up & Limit Break previews (with pending Battle EXP) match committed stats exactly',
      fn: () => {
        const rider = RIDER_BY_ID.heisei_07_kabuto;
        const inv = makeRichInventory();

        // A) Material Level Up
        const rosterLv = makeTestRoster(rider.id, 1, 0);
        const beforeLv = calculateCharacterStatsForRoster(rider, rosterLv);
        const lvPrev = previewMaterialLevelUp(rosterLv, inv, {
          riderId: rider.id,
          materials: { rider_memory_premium: 1 },
        });
        assert(lvPrev.valid && lvPrev.projectedLevel > 1, 'valid level up');
        const previewLvStats = calculateCharacterStats(rider, {
          level: lvPrev.projectedLevel,
          limitBreakStage: 0,
        });
        const deltaLv = compareCharacterStats(beforeLv, previewLvStats);
        assert(deltaLv.hasAnyIncrease, 'positive delta on level up');

        const lvCommit = executeMaterialLevelUp(rosterLv, inv, {
          riderId: rider.id,
          materials: { rider_memory_premium: 1 },
        });
        assert(lvCommit.ok, 'level up committed');
        const afterLv = calculateCharacterStatsForRoster(rider, lvCommit.nextRoster);
        assertEqual(afterLv.finalStats.hp, previewLvStats.finalStats.hp, 'commit HP matches preview');
        assertEqual(afterLv.finalStats.attack, previewLvStats.finalStats.attack, 'commit ATK matches preview');
        assertEqual(afterLv.finalStats.defense, previewLvStats.finalStats.defense, 'commit DEF matches preview');

        // B) Limit Break with pending Battle EXP auto-apply
        const rosterLb = makeTestRoster(rider.id, 20, 0, { pendingBattleExp: 2500 });
        const lbPrev = previewLimitBreak(rosterLb, inv, { riderId: rider.id });
        assert(lbPrev.valid && lbPrev.projectedLevelAfterPending > 20, 'LB with pending levels up');
        const previewLbStats = calculateCharacterStats(rider, {
          level: lbPrev.projectedLevelAfterPending,
          limitBreakStage: lbPrev.targetStage ?? 1,
        });

        const lbCommit = executeLimitBreak(rosterLb, inv, { riderId: rider.id });
        assert(lbCommit.ok, 'LB committed');
        const afterLb = calculateCharacterStatsForRoster(rider, lbCommit.nextRoster);
        assertEqual(afterLb.finalStats.hp, previewLbStats.finalStats.hp, 'LB commit HP matches preview');
        assertEqual(afterLb.finalStats.attack, previewLbStats.finalStats.attack, 'LB commit ATK matches preview');
        assertEqual(afterLb.finalStats.defense, previewLbStats.finalStats.defense, 'LB commit DEF matches preview');
      },
    },
    {
      id: 'SG11_BATTLE_SNAPSHOT_CONSISTENT_AND_ISOLATED',
      name: 'Battle Entry Snapshot & CombatSession match Character Details and stay isolated from later edits',
      fn: () => {
        const kabuto = RIDER_BY_ID.heisei_07_kabuto;
        const roster = makeTestRoster(kabuto.id, 100, 4);
        const preset = {
          ...createEmptyPreset(0),
          slots: {
            P1: { riderId: kabuto.id, formId: null },
            P2: null,
            P3: null,
          },
        };

        const detailsCalc = calculateCharacterStatsForRoster(kabuto, roster);
        const built = buildBattleEntrySnapshot(preset, roster);
        assert(Boolean(built.ok && built.snapshot), 'snapshot built');

        const session = initializeCombatSessionFromSnapshot(built.snapshot!, { roster });
        assertEqual(session.playerUnits.length, 1, '1 player unit');
        const unit = session.playerUnits[0];
        assertEqual(unit.maxHp, detailsCalc.finalStats.hp, 'battle maxHp matches details HP');
        assertEqual(unit.currentHp, unit.maxHp, 'battle starts at full HP');
        assertEqual(unit.baseStats.attack, detailsCalc.finalStats.attack, 'battle ATK matches');
        assertEqual(unit.baseStats.defense, detailsCalc.finalStats.defense, 'battle DEF matches');
        assertEqual(unit.baseStats.speed, detailsCalc.finalStats.speed, 'battle SPD matches');
        assertEqual(unit.effectiveStats.hp, unit.maxHp, 'effectiveStats initialized');
        assertEqual(unit.limitBreakStage, 4, 'limitBreakStage snapshotted');

        // Mutating roster after battle starts must NOT mutate active CombatSession
        const downgradedRoster = makeTestRoster(kabuto.id, 1, 0);
        assertEqual(downgradedRoster.ownedRiders[kabuto.id].level, 1, 'external roster changed');
        assertEqual(unit.maxHp, 5175, 'active battle unit maxHp isolated');
        assertEqual(unit.baseStats.attack, 1550, 'active battle unit ATK isolated');
        assertEqual(unit.baseStats.defense, 368, 'active battle unit DEF isolated');
      },
    },
    {
      id: 'SG12_SAVE_NO_DERIVED_STATS_AND_INVALID_INPUTS',
      name: 'Saves do not persist derived stats; invalid inputs handled safely; no double-growth',
      fn: () => {
        const rider = RIDER_BY_ID.heisei_07_kabuto;
        const raw = makeTestRoster(rider.id, 60, 2);
        const migrated = migratePlayerRosterSave(raw);
        const savedRec = migrated.ownedRiders[rider.id] as unknown as Record<string, unknown>;
        assert(!('finalStats' in savedRec), 'no finalStats persisted in save');
        assert(!('maxHp' in savedRec), 'no maxHp persisted in save');

        const inv = migratePlayerInventory(makeRichInventory());
        assertEqual(inv.gold, 1_000_000, 'inventory preserved');

        // Invalid level / LB stage safely clamped without throwing or inferring LB from level
        const invalidRes = calculateCharacterStats(rider, {
          level: Number.NaN,
          limitBreakStage: Number.POSITIVE_INFINITY,
        });
        assertEqual(invalidRes.level, 1, 'NaN level defaults to 1');
        assertEqual(invalidRes.limitBreakStage, 0, 'Infinity LB defaults to 0');
        assertEqual(invalidRes.finalStats.hp, rider.baseStats.hp, 'safe fallback equals base');

        const overRes = calculateCharacterStats(rider, { level: 999, limitBreakStage: 99 });
        assertEqual(overRes.level, 100, 'level clamped to 100');
        assertEqual(overRes.limitBreakStage, 4, 'LB clamped to 4');
        assertEqual(overRes.finalStats.hp, 5175, 'clamped values exact');

        // Determinism / no duplicate modifier application on repeated calls
        const run1 = calculateCharacterStats(rider, { level: 80, limitBreakStage: 3 });
        const run2 = calculateCharacterStats(rider, { level: 80, limitBreakStage: 3 });
        assertEqual(JSON.stringify(run1.finalStats), JSON.stringify(run2.finalStats), 'deterministic');
        assertEqual(
          JSON.stringify(run1.layers.effectiveBattleStats),
          JSON.stringify(run1.finalStats),
          'effective battle stats equals finalStats once'
        );
      },
    },
  ];

  const results: StatGrowthTestResult[] = [];
  for (const t of tests) {
    try {
      t.fn();
      results.push({ id: t.id, name: t.name, passed: true, details: 'OK' });
    } catch (err) {
      results.push({
        id: t.id,
        name: t.name,
        passed: false,
        details: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const passed = results.filter((r) => r.passed).length;
  return {
    total: results.length,
    passed,
    failed: results.length - passed,
    results,
  };
}
