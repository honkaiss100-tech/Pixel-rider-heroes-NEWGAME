/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 03.5.3-A Rarity Upgrade System V4.3
 * Comprehensive Automated Verification Suite (All 28 Required Tests + Examples A/B/C)
 *
 * Pure, isolated tests — never mutates production RIDER_DATABASE, RIDER_FORMS,
 * or player localStorage saves.
 */

import {
  RIDER_BY_ID,
  RIDER_DATABASE,
  createDefaultStarterRoster,
  migratePlayerRosterSave,
  normalizeCurrentRarity,
  resolveRiderCurrentRarity,
} from '../riderDatabase';
import type {
  PlayerRiderRecord,
  PlayerRosterSaveData,
  RarityId,
  RiderDefinition,
  RiderFormDefinition,
} from '../riderDatabase';
import { SKILL_DATABASE } from '../skillDatabase';
import {
  DEFAULT_ARCHIVE_STATE,
  filterAndSortRiders,
  resolveDisplayRarity,
} from '../HeroesScreen';
import {
  assignMemberToSlot,
  buildBattleEntrySnapshot,
  createDefaultTeamFormationState,
  getActivePreset,
} from '../teamFormation';
import { initializeCombatSessionFromSnapshot } from '../combatState';
import {
  EVOLUTION_CORE_ORDER,
  ITEM_BY_ID,
  createEmptyInventory,
  migratePlayerInventory,
} from './itemDatabase';
import type { PlayerInventoryState } from './itemDatabase';
import {
  RARITY_UPGRADE_CONFIG,
  getAccumulatedRarityBonusPercent,
  getNextRarityUpgradeStep,
  getTotalRarityUpgradeCost,
} from './rarityUpgradeConfig';
import {
  executeRarityUpgrade,
  previewRarityUpgrade,
} from './rarityUpgradeEngine';
import {
  applyRarityBonusToStat,
  calculateCharacterStats,
  calculateCharacterStatsForRoster,
} from './statCalculator';

export interface RarityUpgradeTestCaseResult {
  id: string;
  name: string;
  passed: boolean;
  error?: string;
}

export interface RarityUpgradeTestSuiteResult {
  total: number;
  passed: number;
  failed: number;
  results: RarityUpgradeTestCaseResult[];
}

function assert(condition: unknown, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

function assertEqual<T>(actual: T, expected: T, label: string): void {
  if (actual !== expected) {
    throw new Error(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function makeRichInventory(overrides?: Partial<PlayerInventoryState>): PlayerInventoryState {
  const base = createEmptyInventory();
  return {
    ...base,
    gold: 500_000,
    expCredit: 0,
    items: {
      ...base.items,
      rider_memory_basic: 20,
      rider_memory_advanced: 20,
      rider_memory_premium: 20,
      rider_core: 50,
      crystal_force: 50,
      crystal_tech: 50,
      crystal_nature: 50,
      crystal_cosmic: 50,
      crystal_mystic: 50,
      evolution_core_sr: 100,
      evolution_core_ssr: 100,
      evolution_core_ur: 100,
    },
    ...overrides,
  };
}

function makeRosterWithRider(
  riderId: string,
  patch: Partial<PlayerRiderRecord> & { ownershipStatus?: 'OWNED' | 'UNOWNED' }
): PlayerRosterSaveData {
  const base = createDefaultStarterRoster();
  const prev = base.ownedRiders[riderId] ?? {
    riderId,
    ownershipStatus: 'OWNED' as const,
    level: 1,
    currentExp: 0,
    limitBreakStage: 0,
    pendingBattleExp: 0,
    unlockedForms: [],
    skillLevels: {
      basicAttack: 1,
      activeSkill: 1,
      ultimateSkill: 1,
      passiveSkill: 1,
    },
  };
  return {
    ...base,
    ownedRiders: {
      ...base.ownedRiders,
      [riderId]: {
        ...prev,
        ownershipStatus: patch.ownershipStatus ?? 'OWNED',
        ...patch,
      },
    },
  };
}

function withTempRiders<T>(
  tempRiders: Record<string, RiderDefinition>,
  fn: () => T
): T {
  const mutable = RIDER_BY_ID as Record<string, RiderDefinition>;
  const keys = Object.keys(tempRiders);
  const backups: Record<string, RiderDefinition | undefined> = {};
  for (const key of keys) {
    backups[key] = mutable[key];
    mutable[key] = tempRiders[key];
  }
  try {
    return fn();
  } finally {
    for (const key of keys) {
      if (backups[key] === undefined) {
        delete mutable[key];
      } else {
        mutable[key] = backups[key];
      }
    }
  }
}

function makeTempRider(id: string, rarity: RarityId): RiderDefinition {
  const template = RIDER_BY_ID.heisei_07_kabuto;
  return {
    ...template,
    id,
    name: `TEST_${id}`,
    fullName: `Kamen Rider TEST_${id}`,
    rarity,
    baseStats: {
      ...template.baseStats,
      hp: 1000,
      attack: 200,
      defense: 100,
      speed: 115,
    },
  };
}

export function runAllRarityUpgradeTests(): RarityUpgradeTestSuiteResult {
  const tests: { id: string; name: string; fn: () => void }[] = [
    {
      id: 'RU01_R_TO_SR_COST',
      name: 'R → SR consumes exact 20 SR Evolution Cores + 10,000 Gold',
      fn: () => {
        const temp = makeTempRider('__test_ru_r', 'R');
        withTempRiders({ [temp.id]: temp }, () => {
          const roster = makeRosterWithRider(temp.id, {
            level: 20,
            limitBreakStage: 0,
            currentRarity: 'R',
          });
          const inv = makeRichInventory();
          const preview = previewRarityUpgrade(roster, inv, { riderId: temp.id });
          assertEqual(preview.valid, true, 'preview.valid');
          assertEqual(preview.targetRarity, 'SR', 'targetRarity');
          assertEqual(preview.requiredCoreItemId, 'evolution_core_sr', 'core ID');
          assertEqual(preview.requiredCoreAmount, 20, 'core cost');
          assertEqual(preview.requiredGold, 10_000, 'gold cost');
          const tx = executeRarityUpgrade(roster, inv, {
            riderId: temp.id,
            confirmed: true,
            expectedCurrentRarity: 'R',
            expectedTargetRarity: 'SR',
            suppliedEvolutionCoreItemId: 'evolution_core_sr',
            expectedSnapshot: preview.snapshot,
          });
          assertEqual(tx.ok, true, 'tx.ok');
          assertEqual(tx.nextRoster.ownedRiders[temp.id].currentRarity, 'SR', 'new currentRarity');
          assertEqual(tx.nextInventory.items.evolution_core_sr, 80, 'remaining SR cores');
          assertEqual(tx.nextInventory.gold, 490_000, 'remaining Gold');
        });
      },
    },
    {
      id: 'RU02_SR_TO_SSR_COST',
      name: 'SR → SSR consumes exact 40 SSR Evolution Cores + 30,000 Gold',
      fn: () => {
        const roster = makeRosterWithRider('heisei_03_ryuki', {
          level: 40,
          limitBreakStage: 1,
          currentRarity: 'SR',
        });
        const inv = makeRichInventory();
        const preview = previewRarityUpgrade(roster, inv, { riderId: 'heisei_03_ryuki' });
        assertEqual(preview.valid, true, 'preview.valid');
        assertEqual(preview.requiredCoreItemId, 'evolution_core_ssr', 'core ID');
        const tx = executeRarityUpgrade(roster, inv, {
          riderId: 'heisei_03_ryuki',
          confirmed: true,
          expectedCurrentRarity: 'SR',
          expectedTargetRarity: 'SSR',
          suppliedEvolutionCoreItemId: 'evolution_core_ssr',
          expectedSnapshot: preview.snapshot,
        });
        assertEqual(tx.ok, true, 'tx.ok');
        assertEqual(tx.nextRoster.ownedRiders.heisei_03_ryuki.currentRarity, 'SSR', 'new currentRarity');
        assertEqual(tx.nextInventory.items.evolution_core_ssr, 60, 'remaining SSR cores');
        assertEqual(tx.nextInventory.gold, 470_000, 'remaining Gold');
      },
    },
    {
      id: 'RU03_SSR_TO_UR_COST',
      name: 'SSR → UR consumes exact 60 UR Evolution Cores + 100,000 Gold',
      fn: () => {
        const roster = makeRosterWithRider('heisei_07_kabuto', {
          level: 60,
          limitBreakStage: 2,
          currentRarity: 'SSR',
        });
        const inv = makeRichInventory();
        const preview = previewRarityUpgrade(roster, inv, { riderId: 'heisei_07_kabuto' });
        assertEqual(preview.valid, true, 'preview.valid');
        assertEqual(preview.requiredCoreItemId, 'evolution_core_ur', 'core ID');
        const tx = executeRarityUpgrade(roster, inv, {
          riderId: 'heisei_07_kabuto',
          confirmed: true,
          expectedCurrentRarity: 'SSR',
          expectedTargetRarity: 'UR',
          suppliedEvolutionCoreItemId: 'evolution_core_ur',
          expectedSnapshot: preview.snapshot,
        });
        assertEqual(tx.ok, true, 'tx.ok');
        assertEqual(tx.nextRoster.ownedRiders.heisei_07_kabuto.currentRarity, 'UR', 'new currentRarity');
        assertEqual(tx.nextInventory.items.evolution_core_ur, 40, 'remaining UR cores');
        assertEqual(tx.nextInventory.gold, 400_000, 'remaining Gold');
      },
    },
    {
      id: 'RU04_UNRELATED_CORES_UNCHANGED',
      name: 'Upgrading consumes only the target-tier core; unrelated cores & materials unchanged',
      fn: () => {
        const roster = makeRosterWithRider('heisei_03_ryuki', {
          level: 40,
          limitBreakStage: 1,
          currentRarity: 'SR',
        });
        const inv = makeRichInventory();
        const tx = executeRarityUpgrade(roster, inv, {
          riderId: 'heisei_03_ryuki',
          confirmed: true,
        });
        assertEqual(tx.ok, true, 'tx.ok');
        assertEqual(tx.nextInventory.items.evolution_core_sr, 100, 'SR cores untouched');
        assertEqual(tx.nextInventory.items.evolution_core_ur, 100, 'UR cores untouched');
        assertEqual(tx.nextInventory.items.rider_core, 50, 'rider_core untouched');
        assertEqual(tx.nextInventory.items.crystal_force, 50, 'crystal_force untouched');
        assertEqual(tx.nextInventory.items.rider_memory_basic, 20, 'memory untouched');
      },
    },
    {
      id: 'RU05_WRONG_CORE_TYPE_REJECTED',
      name: 'Wrong Evolution Core substitution is rejected',
      fn: () => {
        const roster = makeRosterWithRider('heisei_03_ryuki', {
          level: 40,
          limitBreakStage: 1,
          currentRarity: 'SR',
        });
        const inv = makeRichInventory();
        const txWrongLow = executeRarityUpgrade(roster, inv, {
          riderId: 'heisei_03_ryuki',
          confirmed: true,
          suppliedEvolutionCoreItemId: 'evolution_core_sr',
        });
        const txWrongHigh = executeRarityUpgrade(roster, inv, {
          riderId: 'heisei_03_ryuki',
          confirmed: true,
          suppliedEvolutionCoreItemId: 'evolution_core_ur',
        });
        const txRiderCore = executeRarityUpgrade(roster, inv, {
          riderId: 'heisei_03_ryuki',
          confirmed: true,
          suppliedEvolutionCoreItemId: 'rider_core',
        });
        assertEqual(txWrongLow.ok, false, 'lower core rejected');
        assertEqual(txWrongHigh.ok, false, 'higher core rejected');
        assertEqual(txRiderCore.ok, false, 'rider_core rejected');
        assertEqual(txWrongLow.nextInventory, inv, 'inventory unchanged');
      },
    },
    {
      id: 'RU06_INSUFFICIENT_MATERIALS',
      name: 'Insufficient Evolution Cores prevent upgrade',
      fn: () => {
        const roster = makeRosterWithRider('heisei_03_ryuki', {
          level: 40,
          limitBreakStage: 1,
          currentRarity: 'SR',
        });
        const base = makeRichInventory();
        const inv: PlayerInventoryState = {
          ...base,
          items: { ...base.items, evolution_core_ssr: 39 },
        };
        const tx = executeRarityUpgrade(roster, inv, {
          riderId: 'heisei_03_ryuki',
          confirmed: true,
        });
        assertEqual(tx.ok, false, 'tx.ok');
        assertEqual(tx.nextInventory.items.evolution_core_ssr, 39, 'cores preserved');
        assertEqual(tx.nextInventory.gold, 500_000, 'gold preserved');
      },
    },
    {
      id: 'RU07_INSUFFICIENT_GOLD',
      name: 'Insufficient Gold prevents upgrade',
      fn: () => {
        const roster = makeRosterWithRider('heisei_03_ryuki', {
          level: 40,
          limitBreakStage: 1,
          currentRarity: 'SR',
        });
        const inv = makeRichInventory({ gold: 29_999 });
        const tx = executeRarityUpgrade(roster, inv, {
          riderId: 'heisei_03_ryuki',
          confirmed: true,
        });
        assertEqual(tx.ok, false, 'tx.ok');
        assertEqual(tx.nextInventory.gold, 29_999, 'gold preserved');
        assertEqual(tx.nextInventory.items.evolution_core_ssr, 100, 'cores preserved');
      },
    },
    {
      id: 'RU08_INSUFFICIENT_LEVEL',
      name: 'Insufficient Level prevents upgrade',
      fn: () => {
        const roster = makeRosterWithRider('heisei_03_ryuki', {
          level: 39,
          limitBreakStage: 1,
          currentRarity: 'SR',
        });
        const inv = makeRichInventory();
        const preview = previewRarityUpgrade(roster, inv, { riderId: 'heisei_03_ryuki' });
        assertEqual(preview.meetsLevel, false, 'meetsLevel');
        const tx = executeRarityUpgrade(roster, inv, {
          riderId: 'heisei_03_ryuki',
          confirmed: true,
        });
        assertEqual(tx.ok, false, 'tx.ok');
      },
    },
    {
      id: 'RU09_INSUFFICIENT_LIMIT_BREAK',
      name: 'Insufficient Limit Break stage prevents upgrade',
      fn: () => {
        const roster = makeRosterWithRider('heisei_07_kabuto', {
          level: 60,
          limitBreakStage: 1,
          currentRarity: 'SSR',
        });
        const inv = makeRichInventory();
        const preview = previewRarityUpgrade(roster, inv, { riderId: 'heisei_07_kabuto' });
        assertEqual(preview.meetsLimitBreak, false, 'meetsLimitBreak');
        const tx = executeRarityUpgrade(roster, inv, {
          riderId: 'heisei_07_kabuto',
          confirmed: true,
        });
        assertEqual(tx.ok, false, 'tx.ok');
      },
    },
    {
      id: 'RU10_UNOWNED_RIDER_BLOCKED',
      name: 'Unowned Rider cannot be upgraded',
      fn: () => {
        const roster = makeRosterWithRider('heisei_03_ryuki', {
          ownershipStatus: 'UNOWNED',
          level: 60,
          limitBreakStage: 2,
        });
        const inv = makeRichInventory();
        const preview = previewRarityUpgrade(roster, inv, { riderId: 'heisei_03_ryuki' });
        assertEqual(preview.status, 'UNOWNED', 'status');
        assertEqual(preview.valid, false, 'valid');
        const tx = executeRarityUpgrade(roster, inv, {
          riderId: 'heisei_03_ryuki',
          confirmed: true,
        });
        assertEqual(tx.ok, false, 'tx.ok');
      },
    },
    {
      id: 'RU11_TIER_SKIPPING_REJECTED',
      name: 'Tier skipping (R → SSR, R → UR, SR → UR) is rejected',
      fn: () => {
        const temp = makeTempRider('__test_ru_skip', 'R');
        withTempRiders({ [temp.id]: temp }, () => {
          const rosterR = makeRosterWithRider(temp.id, {
            level: 100,
            limitBreakStage: 4,
            currentRarity: 'R',
          });
          const inv = makeRichInventory();
          assertEqual(
            executeRarityUpgrade(rosterR, inv, {
              riderId: temp.id,
              confirmed: true,
              expectedTargetRarity: 'SSR',
            }).ok,
            false,
            'R->SSR rejected'
          );
          assertEqual(
            executeRarityUpgrade(rosterR, inv, {
              riderId: temp.id,
              confirmed: true,
              expectedTargetRarity: 'UR',
            }).ok,
            false,
            'R->UR rejected'
          );
        });
        const rosterSR = makeRosterWithRider('heisei_03_ryuki', {
          level: 100,
          limitBreakStage: 4,
          currentRarity: 'SR',
        });
        const inv = makeRichInventory();
        assertEqual(
          executeRarityUpgrade(rosterSR, inv, {
            riderId: 'heisei_03_ryuki',
            confirmed: true,
            expectedTargetRarity: 'UR',
          }).ok,
          false,
          'SR->UR rejected'
        );
      },
    },
    {
      id: 'RU12_UR_TO_SECRET_AND_SECRET_BLOCKED',
      name: 'UR cannot upgrade to SECRET and SECRET Riders cannot use normal Rarity Upgrade',
      fn: () => {
        const inv = makeRichInventory();
        const rosterUR = makeRosterWithRider('heisei_10_decade', {
          level: 100,
          limitBreakStage: 4,
          currentRarity: 'UR',
        });
        const previewUR = previewRarityUpgrade(rosterUR, inv, { riderId: 'heisei_10_decade' });
        assertEqual(previewUR.status, 'MAX_RARITY', 'UR status');
        assertEqual(previewUR.targetRarity, null, 'UR targetRarity');
        assertEqual(getNextRarityUpgradeStep('UR'), null, 'next step from UR');
        assertEqual(
          executeRarityUpgrade(rosterUR, inv, {
            riderId: 'heisei_10_decade',
            confirmed: true,
          }).ok,
          false,
          'UR upgrade rejected'
        );

        const tempSecret = makeTempRider('__test_ru_secret', 'SECRET');
        withTempRiders({ [tempSecret.id]: tempSecret }, () => {
          const rosterSecret = makeRosterWithRider(tempSecret.id, {
            level: 100,
            limitBreakStage: 4,
            currentRarity: 'SECRET',
          });
          const previewSec = previewRarityUpgrade(rosterSecret, inv, {
            riderId: tempSecret.id,
          });
          assertEqual(previewSec.status, 'EXCLUSIVE_RARITY', 'SECRET status');
          assertEqual(previewSec.targetRarity, null, 'SECRET targetRarity');
          assertEqual(
            executeRarityUpgrade(rosterSecret, inv, {
              riderId: tempSecret.id,
              confirmed: true,
            }).ok,
            false,
            'SECRET upgrade rejected'
          );
        });
      },
    },
    {
      id: 'RU13_ORIGINAL_RARITY_IMMUTABLE',
      name: 'Original Rarity in RIDER_DATABASE remains immutable after upgrades',
      fn: () => {
        const origBefore = RIDER_BY_ID.heisei_03_ryuki.rarity;
        assertEqual(origBefore, 'SR', 'Ryuki original SR');
        const roster1 = makeRosterWithRider('heisei_03_ryuki', {
          level: 60,
          limitBreakStage: 2,
          currentRarity: 'SR',
        });
        const inv = makeRichInventory();
        const tx1 = executeRarityUpgrade(roster1, inv, {
          riderId: 'heisei_03_ryuki',
          confirmed: true,
        });
        const tx2 = executeRarityUpgrade(tx1.nextRoster, tx1.nextInventory, {
          riderId: 'heisei_03_ryuki',
          confirmed: true,
        });
        assertEqual(tx2.ok, true, 'SR->SSR->UR ok');
        assertEqual(tx2.nextRoster.ownedRiders.heisei_03_ryuki.currentRarity, 'UR', 'currentRarity UR');
        assertEqual(RIDER_BY_ID.heisei_03_ryuki.rarity, 'SR', 'database originalRarity still SR');
      },
    },
    {
      id: 'RU14_PERSISTENCE_ROUNDTRIP',
      name: 'Current Rarity persists accurately across save serialization and migration',
      fn: () => {
        const roster = makeRosterWithRider('heisei_03_ryuki', {
          level: 60,
          limitBreakStage: 2,
          currentRarity: 'SR',
        });
        const tx = executeRarityUpgrade(roster, makeRichInventory(), {
          riderId: 'heisei_03_ryuki',
          confirmed: true,
        });
        const raw = JSON.parse(JSON.stringify(tx.nextRoster));
        const reloaded = migratePlayerRosterSave(raw);
        assertEqual(reloaded.ownedRiders.heisei_03_ryuki.currentRarity, 'SSR', 'reloaded currentRarity');
      },
    },
    {
      id: 'RU15_ADDITIVE_BONUS_AND_EXAMPLES_A_B',
      name: 'Additive bonuses verified (R: 0/5/15/30, SR: 0/10/25 + Example B 1000→1100→1250, SSR: 0/15 + Example A Kabuto 5951/1783/423)',
      fn: () => {
        assertEqual(getAccumulatedRarityBonusPercent('R', 'R'), 0, 'R->R');
        assertEqual(getAccumulatedRarityBonusPercent('R', 'SR'), 5, 'R->SR');
        assertEqual(getAccumulatedRarityBonusPercent('R', 'SSR'), 15, 'R->SSR');
        assertEqual(getAccumulatedRarityBonusPercent('R', 'UR'), 30, 'R->UR');
        assertEqual(getAccumulatedRarityBonusPercent('SR', 'SR'), 0, 'SR->SR');
        assertEqual(getAccumulatedRarityBonusPercent('SR', 'SSR'), 10, 'SR->SSR');
        assertEqual(getAccumulatedRarityBonusPercent('SR', 'UR'), 25, 'SR->UR');
        assertEqual(getAccumulatedRarityBonusPercent('SSR', 'SSR'), 0, 'SSR->SSR');
        assertEqual(getAccumulatedRarityBonusPercent('SSR', 'UR'), 15, 'SSR->UR');
        assertEqual(getAccumulatedRarityBonusPercent('UR', 'UR'), 0, 'UR->UR');

        // Example B: Original SR with normalized Growth Stat 1,000
        assertEqual(applyRarityBonusToStat(1000, getAccumulatedRarityBonusPercent('SR', 'SSR')), 1100, 'SR->SSR 1000->1100');
        assertEqual(applyRarityBonusToStat(1000, getAccumulatedRarityBonusPercent('SR', 'UR')), 1250, 'SR->UR 1000->1250 (NOT 1265)');

        // Example A: Kabuto LV100 LB IV, Growth HP 5175 / ATK 1550 / DEF 368 / SPD 130, SSR -> UR (+15%)
        const kabuto = RIDER_BY_ID.heisei_07_kabuto;
        const growth = calculateCharacterStats(kabuto, {
          level: 100,
          limitBreakStage: 4,
          originalRarity: 'SSR',
          currentRarity: 'SSR',
        });
        assertEqual(growth.finalStats.hp, 5175, 'Kabuto growth HP');
        assertEqual(growth.finalStats.attack, 1550, 'Kabuto growth ATK');
        assertEqual(growth.finalStats.defense, 368, 'Kabuto growth DEF');
        assertEqual(growth.finalStats.speed, 130, 'Kabuto growth SPD');

        const upgraded = calculateCharacterStats(kabuto, {
          level: 100,
          limitBreakStage: 4,
          originalRarity: 'SSR',
          currentRarity: 'UR',
        });
        assertEqual(upgraded.finalStats.hp, 5951, 'Kabuto UR HP 5951');
        assertEqual(upgraded.finalStats.attack, 1783, 'Kabuto UR ATK 1783');
        assertEqual(upgraded.finalStats.defense, 423, 'Kabuto UR DEF 423');
        assertEqual(upgraded.finalStats.speed, 130, 'Kabuto UR SPD 130');
        assertEqual(upgraded.rarityBonusPercent, 15, 'Kabuto bonus percent');
      },
    },
    {
      id: 'RU16_EXAMPLE_C_ORIGINAL_UR_ZERO_BONUS',
      name: 'Example C: Original UR receives 0% Rarity Upgrade bonus',
      fn: () => {
        const decade = RIDER_BY_ID.heisei_10_decade;
        const calc = calculateCharacterStats(decade, {
          level: 100,
          limitBreakStage: 4,
          originalRarity: 'UR',
          currentRarity: 'UR',
        });
        assertEqual(calc.rarityBonusPercent, 0, 'UR bonus 0%');
        assertEqual(calc.layers.rarityBonus.hp, 0, 'UR rarityBonus.hp');
        assertEqual(calc.layers.rarityBonus.attack, 0, 'UR rarityBonus.attack');
        assertEqual(calc.layers.rarityBonus.defense, 0, 'UR rarityBonus.defense');
      },
    },
    {
      id: 'RU17_SPD_AND_ADVANCED_STATS_UNCHANGED',
      name: 'SPD and all Advanced Stats remain untouched by Rarity Upgrade',
      fn: () => {
        const ryuki = RIDER_BY_ID.heisei_03_ryuki;
        const before = calculateCharacterStats(ryuki, {
          level: 60,
          limitBreakStage: 2,
          originalRarity: 'SR',
          currentRarity: 'SR',
        }).finalStats;
        const after = calculateCharacterStats(ryuki, {
          level: 60,
          limitBreakStage: 2,
          originalRarity: 'SR',
          currentRarity: 'UR',
        }).finalStats;
        assert(after.hp > before.hp, 'HP increased');
        assert(after.attack > before.attack, 'ATK increased');
        assert(after.defense > before.defense, 'DEF increased');
        assertEqual(after.speed, before.speed, 'SPD unchanged');
        assertEqual(after.criticalRate, before.criticalRate, 'critRate unchanged');
        assertEqual(after.criticalDamage, before.criticalDamage, 'critDamage unchanged');
        assertEqual(after.effectHitRate, before.effectHitRate, 'effectHitRate unchanged');
        assertEqual(after.effectResistance, before.effectResistance, 'effectResistance unchanged');
        assertEqual(after.blockRate, before.blockRate, 'blockRate unchanged');
        assertEqual(after.healingBonus, before.healingBonus, 'healingBonus unchanged');
      },
    },
    {
      id: 'RU18_EXISTING_PROGRESSION_PRESERVED',
      name: 'Level, EXP, Pending Battle EXP, Limit Break, skills, refs, and unlockedForms remain unchanged',
      fn: () => {
        const roster = makeRosterWithRider('heisei_03_ryuki', {
          level: 45,
          currentExp: 1234,
          pendingBattleExp: 567,
          limitBreakStage: 2,
          currentRarity: 'SR',
          unlockedForms: ['form_mock_survive'],
          skillLevels: {
            basicAttack: 2,
            activeSkill: 3,
            ultimateSkill: 4,
            passiveSkill: 1,
          },
        });
        const tx = executeRarityUpgrade(roster, makeRichInventory(), {
          riderId: 'heisei_03_ryuki',
          confirmed: true,
        });
        const rec = tx.nextRoster.ownedRiders.heisei_03_ryuki;
        assertEqual(rec.level, 45, 'level preserved');
        assertEqual(rec.currentExp, 1234, 'currentExp preserved');
        assertEqual(rec.pendingBattleExp, 567, 'pendingBattleExp preserved');
        assertEqual(rec.limitBreakStage, 2, 'limitBreakStage preserved');
        assertEqual((rec.unlockedForms ?? []).join(','), 'form_mock_survive', 'unlockedForms preserved');
        assertEqual(rec.skillLevels?.activeSkill, 3, 'skillLevels preserved');
      },
    },
    {
      id: 'RU19_HYBRID_FORM_SHARED_PROGRESSION',
      name: 'Shared Hybrid Forms inherit parent Current Rarity and apply bonus to form overrides',
      fn: () => {
        const ryuki = RIDER_BY_ID.heisei_03_ryuki;
        const hybridForm: RiderFormDefinition = {
          formId: 'form_test_ryuki_survive',
          parentRiderId: ryuki.id,
          formName: 'Survive (Test)',
          formType: 'UNLOCKABLE_FORM',
          description: 'Isolated test form',
          attributeOverride: null,
          elementOverride: null,
          classOverride: null,
          statOverrides: { hp: 2000, attack: 400, defense: 180 },
          skillReferences: null,
          assetReferences: null,
          unlockRequirement: 'TEST',
          independentRiderId: null,
          availabilityStatus: 'UNLOCKED',
        };
        const roster = makeRosterWithRider(ryuki.id, {
          level: 60,
          limitBreakStage: 2,
          currentRarity: 'UR',
        });
        assertEqual(resolveRiderCurrentRarity(ryuki, roster, hybridForm), 'UR', 'hybrid inherits parent UR');
        const formStatsSR = calculateCharacterStats(ryuki, {
          form: hybridForm,
          level: 60,
          limitBreakStage: 2,
          originalRarity: 'SR',
          currentRarity: 'SR',
        });
        const formStatsUR = calculateCharacterStatsForRoster(ryuki, roster, {
          form: hybridForm,
        });
        assertEqual(
          formStatsUR.finalStats.hp,
          applyRarityBonusToStat(formStatsSR.finalStats.hp, 25),
          'hybrid form HP gets +25% bonus'
        );
      },
    },
    {
      id: 'RU20_INDEPENDENT_VARIANT_SEPARATED',
      name: 'Independent Variants keep independent Original/Current Rarity and progression',
      fn: () => {
        const parent = RIDER_BY_ID.heisei_03_ryuki;
        const variant = makeTempRider('__test_variant_indep', 'SSR');
        const variantForm: RiderFormDefinition = {
          formId: 'form_test_variant_indep',
          parentRiderId: parent.id,
          formName: 'Variant (Test)',
          formType: 'INDEPENDENT_VARIANT',
          description: 'Isolated variant test',
          attributeOverride: null,
          elementOverride: null,
          classOverride: null,
          statOverrides: null,
          skillReferences: null,
          assetReferences: null,
          unlockRequirement: 'TEST',
          independentRiderId: variant.id,
          availabilityStatus: 'UNLOCKED',
        };
        withTempRiders({ [variant.id]: variant }, () => {
          const rosterBase = makeRosterWithRider(parent.id, {
            level: 60,
            limitBreakStage: 2,
            currentRarity: 'UR',
          });
          const roster: PlayerRosterSaveData = {
            ...rosterBase,
            ownedRiders: {
              ...rosterBase.ownedRiders,
              [variant.id]: {
                riderId: variant.id,
                ownershipStatus: 'OWNED',
                level: 60,
                currentExp: 0,
                limitBreakStage: 2,
                currentRarity: 'SSR',
                pendingBattleExp: 0,
                unlockedForms: [],
              },
            },
          };
          assertEqual(resolveRiderCurrentRarity(parent, roster), 'UR', 'parent is UR');
          assertEqual(resolveRiderCurrentRarity(parent, roster, variantForm), 'SSR', 'variant stays SSR');
          const tx = executeRarityUpgrade(roster, makeRichInventory(), {
            riderId: parent.id,
            form: variantForm,
            confirmed: true,
          });
          assertEqual(tx.ok, true, 'variant upgrade ok');
          assertEqual(tx.nextRoster.ownedRiders[variant.id].currentRarity, 'UR', 'variant upgraded to UR');
          assertEqual(tx.nextRoster.ownedRiders[parent.id].currentRarity, 'UR', 'parent unchanged');
          assertEqual(tx.nextInventory.items.evolution_core_ur, 40, 'charged UR core cost for SSR->UR');
        });
      },
    },
    {
      id: 'RU21_PREVIEW_MATCHES_COMMITTED_STATS',
      name: 'Upgrade preview stats match committed post-upgrade stats exactly',
      fn: () => {
        const roster = makeRosterWithRider('heisei_07_kabuto', {
          level: 75,
          limitBreakStage: 3,
          currentRarity: 'SSR',
        });
        const inv = makeRichInventory();
        const preview = previewRarityUpgrade(roster, inv, { riderId: 'heisei_07_kabuto' });
        const tx = executeRarityUpgrade(roster, inv, {
          riderId: 'heisei_07_kabuto',
          confirmed: true,
          expectedSnapshot: preview.snapshot,
        });
        const committed = calculateCharacterStatsForRoster(
          RIDER_BY_ID.heisei_07_kabuto,
          tx.nextRoster
        );
        assertEqual(committed.finalStats.hp, preview.projectedStats.hp, 'HP matches preview');
        assertEqual(committed.finalStats.attack, preview.projectedStats.attack, 'ATK matches preview');
        assertEqual(committed.finalStats.defense, preview.projectedStats.defense, 'DEF matches preview');
      },
    },
    {
      id: 'RU22_FAILED_TX_ATOMIC_AND_CONFIRM_REQUIRED',
      name: 'Unconfirmed or failed transactions leave roster & inventory completely unchanged',
      fn: () => {
        const roster = makeRosterWithRider('heisei_03_ryuki', {
          level: 40,
          limitBreakStage: 1,
          currentRarity: 'SR',
        });
        const inv = makeRichInventory();
        const unconfirmed = executeRarityUpgrade(roster, inv, {
          riderId: 'heisei_03_ryuki',
          confirmed: false,
        });
        assertEqual(unconfirmed.ok, false, 'unconfirmed rejected');
        assertEqual(unconfirmed.nextRoster, roster, 'roster reference unchanged');
        assertEqual(unconfirmed.nextInventory, inv, 'inventory reference unchanged');
      },
    },
    {
      id: 'RU23_REPLAY_AND_DOUBLE_CONFIRM_BLOCKED',
      name: 'Replaying a confirmed transaction snapshot cannot consume materials twice',
      fn: () => {
        const roster = makeRosterWithRider('heisei_03_ryuki', {
          level: 60,
          limitBreakStage: 2,
          currentRarity: 'SR',
        });
        const inv = makeRichInventory();
        const preview = previewRarityUpgrade(roster, inv, { riderId: 'heisei_03_ryuki' });
        const first = executeRarityUpgrade(roster, inv, {
          riderId: 'heisei_03_ryuki',
          confirmed: true,
          expectedCurrentRarity: preview.currentRarity,
          expectedTargetRarity: preview.targetRarity,
          suppliedEvolutionCoreItemId: preview.requiredCoreItemId,
          expectedSnapshot: preview.snapshot,
        });
        assertEqual(first.ok, true, 'first ok');
        const replay = executeRarityUpgrade(first.nextRoster, first.nextInventory, {
          riderId: 'heisei_03_ryuki',
          confirmed: true,
          expectedCurrentRarity: preview.currentRarity,
          expectedTargetRarity: preview.targetRarity,
          suppliedEvolutionCoreItemId: preview.requiredCoreItemId,
          expectedSnapshot: preview.snapshot,
        });
        assertEqual(replay.ok, false, 'replay rejected');
        assertEqual(replay.nextInventory.items.evolution_core_ssr, 60, 'SSR cores not double-spent');
        assertEqual(replay.nextInventory.gold, 470_000, 'Gold not double-spent');
      },
    },
    {
      id: 'RU24_HEROES_COLLECTION_CURRENT_RARITY',
      name: 'Heroes Collection display, filter, and sort reflect Current Rarity',
      fn: () => {
        const roster = makeRosterWithRider('heisei_03_ryuki', {
          level: 60,
          limitBreakStage: 2,
          currentRarity: 'UR',
        });
        const ryuki = RIDER_BY_ID.heisei_03_ryuki;
        assertEqual(resolveDisplayRarity(ryuki, false, roster), 'UR', 'display rarity is UR');
        const urOnly = filterAndSortRiders(RIDER_DATABASE, roster, {
          ...DEFAULT_ARCHIVE_STATE,
          rarityFilter: 'UR',
        });
        assert(urOnly.some((r) => r.id === 'heisei_03_ryuki'), 'Ryuki appears under UR filter');
        const srOnly = filterAndSortRiders(RIDER_DATABASE, roster, {
          ...DEFAULT_ARCHIVE_STATE,
          rarityFilter: 'SR',
        });
        assert(!srOnly.some((r) => r.id === 'heisei_03_ryuki'), 'Ryuki no longer under SR filter');
      },
    },
    {
      id: 'RU25_TEAM_FORMATION_PRESERVED',
      name: 'Team Formation preserves existing presets and reflects upgraded Current Rarity',
      fn: () => {
        const rosterBefore = makeRosterWithRider('heisei_03_ryuki', {
          level: 40,
          limitBreakStage: 1,
          currentRarity: 'SR',
        });
        let teamState = createDefaultTeamFormationState();
        const preset0 = getActivePreset(teamState);
        const assignRes = assignMemberToSlot(preset0, 'P1', 'heisei_03_ryuki', null, rosterBefore);
        assertEqual(assignRes.status, 'ASSIGNED', 'Ryuki assigned to P1');
        teamState = {
          ...teamState,
          presets: [assignRes.preset, ...teamState.presets.slice(1)],
        };
        const tx = executeRarityUpgrade(rosterBefore, makeRichInventory(), {
          riderId: 'heisei_03_ryuki',
          confirmed: true,
        });
        assertEqual(teamState.presets[0].slots.P1?.riderId, 'heisei_03_ryuki', 'P1 assignment intact');
        assertEqual(
          resolveRiderCurrentRarity(RIDER_BY_ID.heisei_03_ryuki, tx.nextRoster),
          'SSR',
          'upgraded rarity resolved for team slot'
        );
      },
    },
    {
      id: 'RU26_BATTLE_SNAPSHOT_AND_SESSION_ISOLATION',
      name: 'New Battle Entry Snapshot & CombatSession receive Rarity-Adjusted Stats and stay isolated',
      fn: () => {
        const rosterSSR = makeRosterWithRider('heisei_07_kabuto', {
          level: 100,
          limitBreakStage: 4,
          currentRarity: 'SSR',
        });
        const rosterUR = makeRosterWithRider('heisei_07_kabuto', {
          level: 100,
          limitBreakStage: 4,
          currentRarity: 'UR',
        });
        const basePreset = createDefaultTeamFormationState().presets[0];
        const assign = assignMemberToSlot(basePreset, 'P1', 'heisei_07_kabuto', null, rosterSSR);
        const snapResSSR = buildBattleEntrySnapshot(assign.preset, rosterSSR);
        assertEqual(snapResSSR.ok, true, 'SSR snapshot ok');
        const sessionSSR = initializeCombatSessionFromSnapshot(snapResSSR.snapshot!, {
          roster: rosterSSR,
        });
        assertEqual(sessionSSR.playerUnits[0].baseStats.hp, 5175, 'SSR session HP 5175');

        const snapResUR = buildBattleEntrySnapshot(assign.preset, rosterUR);
        assertEqual(snapResUR.ok, true, 'UR snapshot ok');
        const sessionUR = initializeCombatSessionFromSnapshot(snapResUR.snapshot!, {
          roster: rosterUR,
        });
        assertEqual(sessionUR.playerUnits[0].baseStats.hp, 5951, 'UR session HP 5951');
        assertEqual(sessionUR.playerUnits[0].baseStats.attack, 1783, 'UR session ATK 1783');
        assertEqual(sessionUR.playerUnits[0].baseStats.defense, 423, 'UR session DEF 423');
        assertEqual(sessionUR.playerUnits[0].baseStats.speed, 130, 'UR session SPD 130');
        // Earlier session remains isolated
        assertEqual(sessionSSR.playerUnits[0].baseStats.hp, 5175, 'earlier session isolated');
      },
    },
    {
      id: 'RU27_SAVE_MIGRATION_IDEMPOTENT_ZERO_FREE_CORES',
      name: 'Existing saves migrate safely & idempotently with zero free Evolution Cores and invalid rarity clamped',
      fn: () => {
        const legacyRosterRaw = {
          version: 1,
          ownedRiders: {
            heisei_03_ryuki: {
              riderId: 'heisei_03_ryuki',
              ownershipStatus: 'OWNED',
              level: 30,
              currentExp: 0,
              limitBreakStage: 1,
              pendingBattleExp: 0,
              unlockedForms: [],
              currentRarity: 'R', // invalid downgrade
            },
            heisei_07_kabuto: {
              riderId: 'heisei_07_kabuto',
              ownershipStatus: 'OWNED',
              level: 50,
              currentExp: 0,
              limitBreakStage: 2,
              pendingBattleExp: 0,
              unlockedForms: [],
              currentRarity: 'SECRET', // unauthorized SECRET
            },
          },
        };
        const migrated1 = migratePlayerRosterSave(legacyRosterRaw);
        const migrated2 = migratePlayerRosterSave(JSON.parse(JSON.stringify(migrated1)));
        assertEqual(migrated1.ownedRiders.heisei_03_ryuki.currentRarity, 'SR', 'downgrade clamped to original SR');
        assertEqual(migrated1.ownedRiders.heisei_07_kabuto.currentRarity, 'SSR', 'unauthorized SECRET clamped to SSR');
        assertEqual(migrated2.ownedRiders.heisei_03_ryuki.currentRarity, 'SR', 'migration idempotent');
        assertEqual(normalizeCurrentRarity('SR', 'R'), 'SR', 'normalize prevents downgrade');
        assertEqual(normalizeCurrentRarity('SSR', 'SECRET'), 'SSR', 'normalize prevents SECRET');

        const invMigrated = migratePlayerInventory({ version: 1, gold: 500, items: {} });
        for (const coreId of EVOLUTION_CORE_ORDER) {
          assertEqual(invMigrated.items[coreId], 0, `${coreId} defaults to 0 (no free grant)`);
          assert(Boolean(ITEM_BY_ID[coreId]), `${coreId} exists in ITEM_BY_ID`);
        }
        const totalR = getTotalRarityUpgradeCost('R', 'UR');
        assertEqual(totalR.evolution_core_sr, 20, 'total R->UR SR core');
        assertEqual(totalR.evolution_core_ssr, 40, 'total R->UR SSR core');
        assertEqual(totalR.evolution_core_ur, 60, 'total R->UR UR core');
        assertEqual(totalR.gold, 140_000, 'total R->UR gold');
        assertEqual(RARITY_UPGRADE_CONFIG.steps.length, 3, 'exactly 3 upgrade steps');
      },
    },
    {
      id: 'RU28_ASSETS_AND_SKILLS_INTACT',
      name: 'All 20 Heisei Riders and Skill Database remain intact',
      fn: () => {
        assertEqual(RIDER_DATABASE.length, 20, '20 Heisei Riders present');
        assert(Object.keys(SKILL_DATABASE).length > 0, 'SKILL_DATABASE populated');
        for (const r of RIDER_DATABASE) {
          assert(Boolean(r.rarity), `${r.id} has Original Rarity`);
          assert(Boolean(r.skills.basicAttack), `${r.id} has basicAttack`);
        }
      },
    },
  ];

  const results: RarityUpgradeTestCaseResult[] = [];
  let passed = 0;
  let failed = 0;

  for (const t of tests) {
    try {
      t.fn();
      passed++;
      results.push({ id: t.id, name: t.name, passed: true });
    } catch (err) {
      failed++;
      results.push({
        id: t.id,
        name: t.name,
        passed: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return { total: tests.length, passed, failed, results };
}
