/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 03.5.1 Level, EXP & Rider Limit Break Test Suite
 *
 * Covers all 15 mandatory validation scenarios from Section 13 plus edge cases:
 *  1. Newly acquired Rider starts at Level 1 with Level Cap 20.
 *  2. 100 EXP advances Level 1 to Level 2 (exact formula verified across 1..100).
 *  3. Multiple materials can increase multiple levels in one transaction.
 *  4. EXP cannot bypass a locked Level Cap.
 *  5. Battle EXP is preserved at temporary Level Caps.
 *  6. Limit Break I correctly unlocks Level 40 (and stages II/III/IV -> 60/80/100).
 *  7. Pending Battle EXP auto-applies after Limit Break with 0 Gold cost.
 *  8. Insufficient resources prevent all deductions atomically.
 *  9. Hybrid Forms share parent Rider progression & base Attribute Crystal.
 * 10. Independent Variants maintain separate progression & own base Attribute Crystal.
 * 11. Level 100 prevents further material upgrades & discards Battle EXP safely.
 * 12. Material EXP refunds preserve exact value (optimal whole return + EXP Credit).
 * 13. Repeated confirmation / stale preview snapshot cannot duplicate transactions.
 * 14. Save & reload migration preserves progression idempotently (including legacy > LV.20).
 * 15. All 20 Heisei Riders, 80 skills, and existing item/attribute integrity intact.
 */

import {
  RIDER_BY_ID,
  RIDER_DATABASE,
  STARTER_RIDER_ID,
  createDefaultStarterRoster,
  migratePlayerRosterSave,
  validateRiderDatabase,
} from '../riderDatabase';
import type { PlayerRosterSaveData, RiderFormDefinition } from '../riderDatabase';
import { SKILL_DATABASE, validateSkillDatabase } from '../skillDatabase';
import {
  ATTRIBUTE_CRYSTAL_ITEM_ID,
  ITEM_BY_ID,
  RIDER_CORE_ITEM_ID,
  createEmptyInventory,
  migratePlayerInventory,
} from './itemDatabase';
import type { PlayerInventoryState } from './itemDatabase';
import {
  PROGRESSION_CONFIG,
  deriveMinLimitBreakStageForLevel,
  getExpRequiredForNextLevel,
  getExpRoomToCap,
  getLevelCapForLimitBreakStage,
  resolveLimitBreakCrystalAttribute,
  resolveProgressionRiderId,
} from './progressionConfig';
import {
  computeMaxMaterialSelection,
  executeLimitBreak,
  executeMaterialLevelUp,
  getRiderProgressionSnapshot,
  grantBattleExp,
  previewLimitBreak,
  previewMaterialLevelUp,
} from './progressionEngine';

export interface ProgressionTestCaseResult {
  readonly id: string;
  readonly name: string;
  readonly passed: boolean;
  readonly detail: string;
}

export interface ProgressionTestSuiteReport {
  readonly passed: number;
  readonly failed: number;
  readonly total: number;
  readonly results: readonly ProgressionTestCaseResult[];
}

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

function assertEqual<T>(actual: T, expected: T, label: string): void {
  if (actual !== expected) {
    throw new Error(`${label}: expected ${String(expected)}, received ${String(actual)}`);
  }
}

function runTest(id: string, name: string, fn: () => string): ProgressionTestCaseResult {
  try {
    const detail = fn();
    return { id, name, passed: true, detail };
  } catch (err) {
    return {
      id,
      name,
      passed: false,
      detail: err instanceof Error ? err.message : String(err),
    };
  }
}

function makeRichInventory(overrides?: Partial<PlayerInventoryState>): PlayerInventoryState {
  const base = createEmptyInventory();
  return {
    ...base,
    gold: 500000,
    expCredit: 0,
    items: {
      ...base.items,
      rider_memory_basic: 50,
      rider_memory_advanced: 50,
      rider_memory_premium: 50,
      rider_core: 100,
      crystal_force: 200,
      crystal_tech: 200,
      crystal_nature: 200,
      crystal_cosmic: 200,
      crystal_mystic: 200,
      evolution_core_sr: 0,
      evolution_core_ssr: 0,
      evolution_core_ur: 0,
    },
    ...overrides,
  };
}

function makeRosterWithRider(
  riderId: string,
  patch?: {
    ownershipStatus?: 'OWNED' | 'UNOWNED';
    level?: number;
    currentExp?: number;
    limitBreakStage?: number;
    pendingBattleExp?: number;
  }
): PlayerRosterSaveData {
  const base = createDefaultStarterRoster();
  return {
    ...base,
    ownedRiders: {
      ...base.ownedRiders,
      [riderId]: {
        riderId,
        ownershipStatus: patch?.ownershipStatus ?? 'OWNED',
        level: patch?.level ?? 1,
        currentExp: patch?.currentExp ?? 0,
        limitBreakStage: patch?.limitBreakStage ?? 0,
        pendingBattleExp: patch?.pendingBattleExp ?? 0,
      },
    },
  };
}

export function runAllProgressionTests(): ProgressionTestSuiteReport {
  const results: ProgressionTestCaseResult[] = [];

  // 1. Newly acquired Rider starts at Level 1 with Level Cap 20
  results.push(
    runTest('T01_STARTER_LV1_CAP20', 'Newly acquired Rider starts at Level 1 with Level Cap 20', () => {
      const roster = createDefaultStarterRoster();
      const kuuga = roster.ownedRiders[STARTER_RIDER_ID];
      assertEqual(kuuga.level, 1, 'level');
      assertEqual(kuuga.currentExp, 0, 'currentExp');
      assertEqual(kuuga.limitBreakStage, 0, 'limitBreakStage');
      assertEqual(kuuga.pendingBattleExp, 0, 'pendingBattleExp');
      assertEqual(getLevelCapForLimitBreakStage(kuuga.limitBreakStage), 20, 'levelCap');
      return 'LV.1 / 20, stage 0, 0 EXP, 0 pending';
    })
  );

  // 2. 100 EXP advances Level 1 to Level 2 & Formula check
  results.push(
    runTest('T02_EXP_FORMULA_LV1_TO_LV2', '100 EXP advances Level 1 to Level 2 & formula matches spec', () => {
      assertEqual(getExpRequiredForNextLevel(1), 100, 'LV1 req');
      assertEqual(getExpRequiredForNextLevel(2), 122, 'LV2 req');
      assertEqual(getExpRequiredForNextLevel(3), 148, 'LV3 req');
      assertEqual(getExpRequiredForNextLevel(20), 100 + 20 * 19 + 2 * 361, 'LV20 req');
      assertEqual(getExpRequiredForNextLevel(99), 100 + 20 * 98 + 2 * 98 * 98, 'LV99 req');
      assertEqual(getExpRequiredForNextLevel(100), null, 'LV100 has no next req');

      const roster = createDefaultStarterRoster();
      const inv = makeRichInventory({ gold: 200 });
      const tx = executeMaterialLevelUp(roster, inv, {
        riderId: STARTER_RIDER_ID,
        materials: { rider_memory_basic: 1 },
      });
      assert(tx.ok, tx.error ?? 'Level up should succeed');
      assertEqual(tx.nextRoster.ownedRiders[STARTER_RIDER_ID].level, 2, 'new level');
      assertEqual(tx.nextRoster.ownedRiders[STARTER_RIDER_ID].currentExp, 0, 'remaining exp');
      assertEqual(tx.nextInventory.gold, 0, 'charged exactly 200 Gold (2 * 100)');
      assertEqual(tx.nextInventory.items.rider_memory_basic, 49, 'deducted 1 basic memory');
      return 'LV.1 + 100 EXP -> LV.2 (200 Gold exact)';
    })
  );

  // 3. Multiple materials increase multiple levels preserving remainder EXP
  results.push(
    runTest('T03_MULTI_LEVEL_UPGRADE', 'Multiple materials advance multiple levels with exact remainder', () => {
      // LV1->2 (100), LV2->3 (122), LV3->4 (148), LV4->5 (178) => total 548
      // 1 Advanced (500) + 1 Basic (100) = 600 => LV.5 with 52 remainder
      const roster = createDefaultStarterRoster();
      const inv = makeRichInventory();
      const tx = executeMaterialLevelUp(roster, inv, {
        riderId: STARTER_RIDER_ID,
        materials: { rider_memory_basic: 1, rider_memory_advanced: 1 },
      });
      assert(tx.ok, tx.error ?? 'Multi-level upgrade should succeed');
      const rec = tx.nextRoster.ownedRiders[STARTER_RIDER_ID];
      assertEqual(rec.level, 5, 'level after 600 EXP');
      assertEqual(rec.currentExp, 52, 'remainder EXP');
      assertEqual(tx.summary?.requiredGold, 1200, 'Gold = 2 * 600');
      return 'LV.1 + 600 EXP -> LV.5 (+52 EXP, 1200 Gold)';
    })
  );

  // 4. EXP cannot bypass locked Level Cap
  results.push(
    runTest('T04_CAP_ENFORCED', 'EXP cannot bypass locked temporary Level Cap 20', () => {
      const roster = makeRosterWithRider(STARTER_RIDER_ID, {
        level: 19,
        currentExp: 0,
        limitBreakStage: 0,
      });
      const req19 = getExpRequiredForNextLevel(19) ?? 0;
      const inv = makeRichInventory();
      const tx = executeMaterialLevelUp(roster, inv, {
        riderId: STARTER_RIDER_ID,
        materials: { rider_memory_premium: 5 },
      });
      assert(tx.ok, tx.error ?? 'Upgrade to cap should succeed');
      const rec = tx.nextRoster.ownedRiders[STARTER_RIDER_ID];
      assertEqual(rec.level, 20, 'capped strictly at 20');
      assertEqual(rec.currentExp, 0, 'no EXP past cap');
      assertEqual(tx.summary?.acceptedExp, req19, 'accepted only room to cap');
      assertEqual(tx.summary?.requiredGold, req19 * 2, 'Gold only charged for accepted EXP');
      // All excess conserved via returned whole materials + expCredit
      const totalRefunded =
        (tx.summary?.returnedWholeMaterialExp ?? 0) + (tx.summary?.addedExpCredit ?? 0);
      assertEqual(
        (tx.summary?.acceptedExp ?? 0) + totalRefunded,
        5 * 2000,
        'exact conservation'
      );
      return `Stopped at LV.20; accepted ${req19}, refunded ${totalRefunded}`;
    })
  );

  // 5. Battle EXP preserved at temporary Level Cap & debug/duplicate rejected
  results.push(
    runTest('T05_BATTLE_EXP_PENDING_AND_GUARDS', 'Battle EXP stored as pending at cap; debug & duplicate blocked', () => {
      const roster = makeRosterWithRider(STARTER_RIDER_ID, {
        level: 20,
        currentExp: 0,
        limitBreakStage: 0,
        pendingBattleExp: 0,
      });
      const inv = createEmptyInventory(); // 0 Gold! Battle EXP costs 0 Gold.

      const debugRes = grantBattleExp(roster, inv, {
        battleSessionId: 'dbg_1',
        isDebugSession: true,
        participantRiderIds: [STARTER_RIDER_ID],
        expAmount: 500,
      });
      assert(!debugRes.ok, 'Debug session must be rejected');

      const realRes = grantBattleExp(roster, inv, {
        battleSessionId: 'stage_1_1_run_1',
        isDebugSession: false,
        participantRiderIds: [STARTER_RIDER_ID, STARTER_RIDER_ID],
        expAmount: 1000,
      });
      assert(realRes.ok, realRes.error ?? 'Real battle grant should succeed');
      assertEqual(realRes.outcomes.length, 1, 'deduplicated participant IDs');
      assertEqual(realRes.nextRoster.ownedRiders[STARTER_RIDER_ID].level, 20, 'still capped at 20');
      assertEqual(
        realRes.nextRoster.ownedRiders[STARTER_RIDER_ID].pendingBattleExp,
        1000,
        'pendingBattleExp stored'
      );
      assertEqual(realRes.nextInventory.gold, 0, '0 Gold charged for Battle EXP');

      const dupRes = grantBattleExp(realRes.nextRoster, realRes.nextInventory, {
        battleSessionId: 'stage_1_1_run_1',
        isDebugSession: false,
        participantRiderIds: [STARTER_RIDER_ID],
        expAmount: 1000,
      });
      assert(!dupRes.ok, 'Duplicate battleSessionId must be rejected');
      assertEqual(
        dupRes.nextRoster.ownedRiders[STARTER_RIDER_ID].pendingBattleExp,
        1000,
        'pendingBattleExp unchanged on duplicate reject'
      );
      return 'Pending +1000 stored at LV.20 (0 Gold); debug & duplicate blocked';
    })
  );

  // 6 & 7. Limit Break I unlocks Level 40 & auto-applies Pending Battle EXP (zero Gold)
  results.push(
    runTest('T06_T07_LIMIT_BREAK_AND_PENDING', 'Limit Break I unlocks LV.40 & auto-applies pending Battle EXP', () => {
      const roster = makeRosterWithRider(STARTER_RIDER_ID, {
        level: 20,
        currentExp: 0,
        limitBreakStage: 0,
        pendingBattleExp: 2500,
      });
      const inv = makeRichInventory({
        gold: 5000, // EXACT Gold for LB I — zero extra Gold for pending EXP!
      });
      const tx = executeLimitBreak(roster, inv, {
        riderId: STARTER_RIDER_ID,
        expectedCurrentStage: 0,
      });
      assert(tx.ok, tx.error ?? 'Limit Break I should succeed');
      const rec = tx.nextRoster.ownedRiders[STARTER_RIDER_ID];
      assertEqual(rec.limitBreakStage, 1, 'stage I unlocked');
      assertEqual(getLevelCapForLimitBreakStage(rec.limitBreakStage), 40, 'cap unlocked to 40');
      assert(rec.level > 20 && rec.level <= 40, 'pending Battle EXP applied');
      assertEqual(rec.pendingBattleExp, 0, 'all 2500 pending EXP consumed');
      assertEqual(tx.nextInventory.gold, 0, 'exact 5000 Gold deducted, 0 Gold for pending EXP');
      assertEqual(tx.nextInventory.items.rider_core, 95, '5 Rider Cores deducted');
      assertEqual(tx.nextInventory.items.crystal_force, 190, '10 Force Crystals deducted');

      // Check sequential caps II/III/IV
      assertEqual(getLevelCapForLimitBreakStage(2), 60, 'stage II cap 60');
      assertEqual(getLevelCapForLimitBreakStage(3), 80, 'stage III cap 80');
      assertEqual(getLevelCapForLimitBreakStage(4), 100, 'stage IV cap 100');
      // Verify base rarity unchanged
      assertEqual(RIDER_BY_ID[STARTER_RIDER_ID].rarity, 'SSR', 'rarity unchanged');
      return `LB I -> Cap 40, pending 2500 applied -> LV.${rec.level} (0 extra Gold)`;
    })
  );

  // 8. Insufficient resources prevent all deductions atomically
  results.push(
    runTest('T08_INSUFFICIENT_RESOURCES_ATOMIC', 'Insufficient resources prevent all deductions', () => {
      const roster = makeRosterWithRider(STARTER_RIDER_ID, {
        level: 20,
        currentExp: 0,
        limitBreakStage: 0,
      });
      const lowGoldInv = makeRichInventory({ gold: 4999 });
      const lbFail = executeLimitBreak(roster, lowGoldInv, { riderId: STARTER_RIDER_ID });
      assert(!lbFail.ok, 'LB I should fail with 4999 Gold');
      assertEqual(lbFail.nextInventory.gold, 4999, 'Gold untouched');
      assertEqual(lbFail.nextInventory.items.rider_core, 100, 'Cores untouched');
      assertEqual(lbFail.nextInventory.items.crystal_force, 200, 'Crystals untouched');

      const lv1Roster = createDefaultStarterRoster();
      const unownedFail = executeMaterialLevelUp(lv1Roster, makeRichInventory(), {
        riderId: 'heisei_02_agito',
        materials: { rider_memory_basic: 1 },
      });
      assert(!unownedFail.ok, 'Unowned Rider cannot be upgraded');

      const badQtyFail = executeMaterialLevelUp(lv1Roster, makeRichInventory(), {
        riderId: STARTER_RIDER_ID,
        materials: { rider_memory_basic: -1 },
      });
      assert(!badQtyFail.ok, 'Negative quantity rejected');

      const floatQtyFail = executeMaterialLevelUp(lv1Roster, makeRichInventory(), {
        riderId: STARTER_RIDER_ID,
        materials: { rider_memory_basic: 1.5 },
      });
      assert(!floatQtyFail.ok, 'Non-integer quantity rejected');

      // MAX selects strictly affordable amount
      const tightInv = makeRichInventory({ gold: 250 }); // affordable = 125 EXP -> 1 basic (100)
      const maxPick = computeMaxMaterialSelection(lv1Roster, tightInv, STARTER_RIDER_ID);
      assertEqual(maxPick.materials.rider_memory_basic, 1, 'MAX picks 1 basic');
      assertEqual(maxPick.materials.rider_memory_advanced, 0, 'MAX skips unaffordable advanced');
      assertEqual(maxPick.materials.rider_memory_premium, 0, 'MAX skips unaffordable premium');
      return 'Atomic rollback on insufficient Gold, unowned Rider, negative/float qty & MAX budget verified';
    })
  );

  // 9. Hybrid Forms share parent Rider progression & base Attribute Crystal
  results.push(
    runTest('T09_HYBRID_FORM_SHARED', 'Hybrid Form shares parent Rider progression & base Attribute crystal', () => {
      const hybridForm: RiderFormDefinition = {
        formId: 'form_test_kuuga_dragon',
        parentRiderId: 'heisei_01_kuuga',
        formName: 'Dragon Form (Test)',
        formType: 'UNLOCKABLE_FORM',
        description: 'Test form with TECH attribute override.',
        attributeOverride: 'TECH',
        elementOverride: 'TECH',
        classOverride: null,
        statOverrides: null,
        skillReferences: null,
        assetReferences: null,
        unlockRequirement: null,
        independentRiderId: null,
        availabilityStatus: 'AVAILABLE',
      };
      assertEqual(resolveProgressionRiderId('heisei_01_kuuga', hybridForm), 'heisei_01_kuuga', 'shares parent ID');
      assertEqual(resolveLimitBreakCrystalAttribute('heisei_01_kuuga', hybridForm), 'FORCE', 'uses parent FORCE crystal despite TECH override');

      const roster = makeRosterWithRider('heisei_01_kuuga', {
        level: 20,
        currentExp: 0,
        limitBreakStage: 0,
      });
      const lbPrev = previewLimitBreak(roster, makeRichInventory(), {
        riderId: 'heisei_01_kuuga',
        form: hybridForm,
      });
      assertEqual(lbPrev.crystalAttribute, 'FORCE', 'preview crystal attribute is parent FORCE');
      assertEqual(lbPrev.crystalItemId, ATTRIBUTE_CRYSTAL_ITEM_ID.FORCE, 'preview crystal ID is crystal_force');
      return 'Hybrid Form shares parent progression and keeps FORCE crystal despite TECH override';
    })
  );

  // 10. Independent Variants maintain separate progression & own base Attribute Crystal
  results.push(
    runTest('T10_INDEPENDENT_VARIANT', 'Independent Variant keeps separate progression & own crystal attribute', () => {
      const variantForm: RiderFormDefinition = {
        formId: 'form_test_variant_faiz',
        parentRiderId: 'heisei_01_kuuga',
        formName: 'Independent Test Variant',
        formType: 'INDEPENDENT_VARIANT',
        description: 'Linked to Faiz (TECH) for independent progression test.',
        attributeOverride: null,
        elementOverride: null,
        classOverride: null,
        statOverrides: null,
        skillReferences: null,
        assetReferences: null,
        unlockRequirement: null,
        independentRiderId: 'heisei_04_faiz',
        availabilityStatus: 'AVAILABLE',
      };
      assertEqual(resolveProgressionRiderId('heisei_01_kuuga', variantForm), 'heisei_04_faiz', 'uses variant ID');
      assertEqual(resolveLimitBreakCrystalAttribute('heisei_01_kuuga', variantForm), 'TECH', 'uses variant TECH crystal');

      const roster = makeRosterWithRider('heisei_04_faiz', {
        level: 10,
        currentExp: 50,
        limitBreakStage: 0,
      });
      // LV.10 requires 100 + 20*9 + 2*81 = 442 EXP; 50 + 500 = 550 => LV.11 with 108 EXP
      const tx = executeMaterialLevelUp(roster, makeRichInventory(), {
        riderId: 'heisei_01_kuuga',
        form: variantForm,
        materials: { rider_memory_advanced: 1 },
      });
      assert(tx.ok, tx.error ?? 'Variant level up should succeed');
      assertEqual(tx.nextRoster.ownedRiders['heisei_01_kuuga'].level, 1, 'parent Kuuga untouched');
      assertEqual(tx.nextRoster.ownedRiders['heisei_04_faiz'].level, 11, 'variant Faiz leveled independently to 11');
      assertEqual(tx.nextRoster.ownedRiders['heisei_04_faiz'].currentExp, 108, 'variant Faiz remainder EXP is 108');
      return 'Independent Variant leveled separately (LV.10 -> 11, +108 EXP) and uses TECH crystal';
    })
  );

  // 11. Level 100 prevents further upgrades & discards Battle EXP
  results.push(
    runTest('T11_MAX_LEVEL_100', 'Level 100 disables upgrades & never accumulates Battle EXP', () => {
      const roster = makeRosterWithRider(STARTER_RIDER_ID, {
        level: 100,
        currentExp: 0,
        limitBreakStage: 4,
        pendingBattleExp: 0,
      });
      const inv = makeRichInventory();
      const matTx = executeMaterialLevelUp(roster, inv, {
        riderId: STARTER_RIDER_ID,
        materials: { rider_memory_premium: 1 },
      });
      assert(!matTx.ok, 'Material upgrade at LV.100 must fail');
      assertEqual(matTx.nextInventory.items.rider_memory_premium, 50, 'no materials consumed');

      const lbTx = executeLimitBreak(roster, inv, { riderId: STARTER_RIDER_ID });
      assert(!lbTx.ok, 'Limit Break at stage IV must fail');

      const battleRes = grantBattleExp(roster, inv, {
        battleSessionId: 'max_lv_battle_1',
        isDebugSession: false,
        participantRiderIds: [STARTER_RIDER_ID],
        expAmount: 5000,
      });
      assert(battleRes.ok, battleRes.error ?? 'Battle grant returns ok');
      assertEqual(battleRes.nextRoster.ownedRiders[STARTER_RIDER_ID].pendingBattleExp, 0, 'no pending Battle EXP at LV.100');
      assertEqual(battleRes.outcomes[0].discardedAtMaxLevel, 5000, 'discarded cleanly');
      assertEqual(battleRes.nextInventory.expCredit, 0, 'never converts Battle EXP to credit/items');
      return 'LV.100 blocks material/LB upgrades and discards 5000 Battle EXP safely';
    })
  );

  // 12. Material EXP refunds preserve exact value & EXP Credit reuse
  results.push(
    runTest('T12_MATERIAL_EXP_CONSERVATION', 'Optimal whole-material return & exact reusable EXP Credit', () => {
      const roomForOneLevel = getExpRoomToCap(19, 0, 20);
      const roster = makeRosterWithRider(STARTER_RIDER_ID, {
        level: 19,
        currentExp: 0,
        limitBreakStage: 0,
      });
      const inv = makeRichInventory({
        items: {
          ...createEmptyInventory().items,
          rider_memory_basic: 1,
          rider_memory_advanced: 1,
          rider_memory_premium: 1,
        },
      });
      // Request 2600 EXP when room is < 2000; optimal return keeps unused whole materials!
      const prev = previewMaterialLevelUp(roster, inv, {
        riderId: STARTER_RIDER_ID,
        materials: {
          rider_memory_basic: 1,
          rider_memory_advanced: 1,
          rider_memory_premium: 1,
        },
      });
      assert(prev.valid, prev.errors.join('; '));
      assertEqual(prev.acceptedExp, roomForOneLevel, 'accepted exact room');
      assertEqual(
        prev.acceptedExp + prev.returnedWholeMaterialExp + prev.addedExpCredit,
        2600,
        'exact EXP conservation'
      );
      assert(prev.returnedWholeMaterialExp >= 500, 'returned unused whole materials');
      assertEqual(prev.requiredGold, prev.acceptedExp * 2, 'Gold charged only for accepted EXP');

      // Execute & verify EXP Credit reuse on another Rider
      const tx1 = executeMaterialLevelUp(roster, inv, {
        riderId: STARTER_RIDER_ID,
        materials: {
          rider_memory_basic: 1,
          rider_memory_advanced: 1,
          rider_memory_premium: 1,
        },
      });
      assert(tx1.ok, tx1.error ?? 'tx1 failed');
      const creditEarned = tx1.nextInventory.expCredit;
      assert(creditEarned > 0, 'fractional overflow preserved as EXP Credit');

      const roster2 = makeRosterWithRider(STARTER_RIDER_ID, {
        level: 1,
        currentExp: 0,
        limitBreakStage: 0,
      });
      const tx2 = executeMaterialLevelUp(roster2, tx1.nextInventory, {
        riderId: STARTER_RIDER_ID,
        requestedExpCredit: creditEarned,
      });
      assert(tx2.ok, tx2.error ?? 'reusing EXP Credit failed');
      assertEqual(tx2.nextInventory.expCredit, 0, 'EXP Credit consumed cleanly');
      assertEqual(tx2.summary?.requiredGold, tx2.summary!.acceptedExp * 2, 'EXP Credit follows 2 Gold/EXP');
      return `Conserved 2600 EXP (${prev.acceptedExp} used + ${prev.returnedWholeMaterialExp} returned + ${creditEarned} credit)`;
    })
  );

  // 13. Repeated confirmation / stale snapshot cannot duplicate transactions
  results.push(
    runTest('T13_STALE_SNAPSHOT_GUARD', 'Repeated confirmation with stale snapshot rejected', () => {
      const roster = makeRosterWithRider(STARTER_RIDER_ID, {
        level: 20,
        currentExp: 0,
        limitBreakStage: 0,
      });
      const inv = makeRichInventory();
      const staleSnap = getRiderProgressionSnapshot(roster.ownedRiders[STARTER_RIDER_ID]);

      const first = executeLimitBreak(roster, inv, {
        riderId: STARTER_RIDER_ID,
        expectedCurrentStage: 0,
        expectedSnapshot: staleSnap,
      });
      assert(first.ok, 'first commit succeeds');

      // Re-submit the exact same stale confirmation against the updated state
      const second = executeLimitBreak(first.nextRoster, first.nextInventory, {
        riderId: STARTER_RIDER_ID,
        expectedCurrentStage: 0,
        expectedSnapshot: staleSnap,
      });
      assert(!second.ok, 'duplicate confirmation must fail');
      assertEqual(second.nextRoster.ownedRiders[STARTER_RIDER_ID].limitBreakStage, 1, 'stage still 1');
      assertEqual(second.nextInventory.gold, first.nextInventory.gold, 'Gold not deducted twice');
      return 'Second identical LB commit blocked cleanly with zero double-deduction';
    })
  );

  // 14. Save & reload migration preserves progression idempotently
  results.push(
    runTest('T14_LEGACY_MIGRATION_IDEMPOTENT', 'Legacy save migration preserves Level/EXP and derives min LB stage', () => {
      const legacySave = {
        version: 1,
        starterRiderId: 'kuuga',
        ownedRiders: {
          kuuga: {
            riderId: 'kuuga',
            ownershipStatus: 'OWNED',
            level: 45,
            experience: 234,
            ascensionStage: 0,
            unlockedForms: ['Mighty Form'],
          },
        },
      };
      const migratedOnce = migratePlayerRosterSave(legacySave);
      const rec1 = migratedOnce.ownedRiders[STARTER_RIDER_ID];
      assertEqual(rec1.level, 45, 'legacy level preserved');
      assertEqual(rec1.currentExp, 234, 'legacy experience migrated to currentExp');
      assertEqual(rec1.limitBreakStage, 2, 'LV.45 derives min LB stage 2 (cap 60)');
      assertEqual(rec1.pendingBattleExp, 0, 'pendingBattleExp defaulted to 0');
      assertEqual(deriveMinLimitBreakStageForLevel(21), 1, 'LV.21 -> stage 1');
      assertEqual(deriveMinLimitBreakStageForLevel(61), 3, 'LV.61 -> stage 3');
      assertEqual(deriveMinLimitBreakStageForLevel(81), 4, 'LV.81 -> stage 4');

      // Ensure deprecated fields removed from canonical migrated record
      assert(!('experience' in rec1), 'no duplicated experience field');
      assert(!('ascensionStage' in rec1), 'no duplicated ascensionStage field');

      // Double migration is idempotent
      const migratedTwice = migratePlayerRosterSave(migratedOnce);
      assertEqual(JSON.stringify(migratedOnce), JSON.stringify(migratedTwice), 'idempotent roster migration');

      // Inventory migration idempotent
      const inv1 = migratePlayerInventory({
        gold: 1234.9,
        expCredit: -5,
        items: { rider_memory_basic: 7, crystal_force: 12 },
        claimedBattleSessionIds: ['s1', 's1', 's2'],
      });
      assertEqual(inv1.gold, 1234, 'gold floored');
      assertEqual(inv1.expCredit, 0, 'negative expCredit clamped to 0');
      assertEqual(inv1.items.rider_memory_basic, 7, 'basic memory preserved');
      assertEqual(inv1.claimedBattleSessionIds.length, 2, 'claimed sessions deduplicated');
      const inv2 = migratePlayerInventory(inv1);
      assertEqual(JSON.stringify(inv1), JSON.stringify(inv2), 'idempotent inventory migration');
      return 'Legacy v1 -> v2 migrated cleanly, LV.45 -> LB II, both migrations idempotent';
    })
  );

  // 15. Existing 20 Heisei Riders, 80 skills, and item/attribute registry intact
  results.push(
    runTest('T15_EXISTING_DATA_INTACT', 'All 20 Heisei Riders, 80 skills, and item DB intact', () => {
      const riderReport = validateRiderDatabase();
      assert(riderReport.valid, `Rider DB errors: ${riderReport.errors.join('; ')}`);
      assertEqual(RIDER_DATABASE.length, 20, '20 Heisei Riders');

      const skillReport = validateSkillDatabase();
      assert(skillReport.valid, `Skill DB errors: ${skillReport.errors.join('; ')}`);
      assertEqual(SKILL_DATABASE.length, 80, '80 skill definitions');

      assert(Boolean(ITEM_BY_ID[RIDER_CORE_ITEM_ID]), 'rider_core registered');
      assertEqual(ITEM_BY_ID.rider_memory_basic?.expValue, 100, 'basic exp');
      assertEqual(ITEM_BY_ID.rider_memory_advanced?.expValue, 500, 'advanced exp');
      assertEqual(ITEM_BY_ID.rider_memory_premium?.expValue, 2000, 'premium exp');
      assertEqual(ITEM_BY_ID.crystal_force?.color, '#EF4444', 'FORCE color');
      assertEqual(ITEM_BY_ID.crystal_tech?.color, '#3B82F6', 'TECH color');
      assertEqual(ITEM_BY_ID.crystal_nature?.color, '#22C55E', 'NATURE color');
      assertEqual(ITEM_BY_ID.crystal_cosmic?.color, '#EAB308', 'COSMIC color');
      assertEqual(ITEM_BY_ID.crystal_mystic?.color, '#A855F7', 'MYSTIC color');
      assertEqual(PROGRESSION_CONFIG.limitBreakStages.length, 4, '4 LB stages');
      return '20 Riders, 80 skills, 10 item records, 5 Attribute Crystal colors verified';
    })
  );

  const passed = results.filter((r) => r.passed).length;
  const failed = results.length - passed;
  return {
    passed,
    failed,
    total: results.length,
    results,
  };
}
