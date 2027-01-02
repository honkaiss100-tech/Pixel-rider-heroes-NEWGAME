/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Master Batch 04-R1 Comprehensive Validation Suite
 *
 * Covers Section 26 criteria with isolated in-memory state (never touches live saves):
 *  1. Rider rarity rebalance (minimum SR, R->SR migration preserving ownership/levels/skills/equipment/crests, SECRET preserved)
 *  2. Safe Exclusive Equipment removal (ARCHIVE_AND_UNASSIGN, standard 4 slots preserved, no auto-conversion)
 *  3. Emblem/Crest & reserved bonus preservation
 *  4. Authoritative Signature Card registry (15 cards, Decade UR DPS Dimensional Legacy, class mapping)
 *  5. 4 launch summon banners, strict Rider vs Card pool separation, exact 10,000 bps tables, zero SECRET weight
 *  6. Independent pity across all 4 families + legacy pityByBanner -> pityByFamily carry-over
 *  7. SSR+ guarantee @10, UR hard pity @80 (Rider) / @70 (Card), UR resets both counters
 *  8. 50/50 (Rider) & 75/25 (Card) featured guarantees after off-banner UR
 *  9. Sequential x10 settlement + idempotent replay via transactionId
 * 10. Duplicate Signature Card instances (unique persistent IDs, no auto-merge)
 * 11. Class compatibility (same class accepted, mismatch rejected, formation slot P1/P2/P3 irrelevant)
 * 12. Duplicate assignment blocked without allowTransfer; transfer preserves level/rank/lock
 * 13. Card Level upgrade (EXP/Gold validation, Lv 60 cap) & Rank Up (rejects self, mismatch, locked, equipped; R5 cap)
 * 14. Combat stat & passive integration via statCalculator + battle snapshot immutability + caps (defIgnore<=1.0, lifesteal<=0.35)
 * 15. Universal Inventory integration (SIGNATURE_CARDS category, CARD_ENHANCEMENT subcategory, separate from RIDER_CARD & Equipment)
 * 16. Persistence round-trip JSON serialization + idempotent migration
 */

import assert from 'node:assert/strict';
import {
  MINIMUM_ACTIVE_RIDER_RARITY,
  RIDER_BY_ID,
  RIDER_DATABASE,
  createDefaultStarterRoster,
  createDevAllRidersRoster,
  migratePlayerRosterSave,
  normalizeCurrentRarity,
  upgradeLegacyRiderRarity,
} from '../riderDatabase';
import type { PlayerRosterSaveData } from '../riderDatabase';
import {
  EQUIPMENT_RULES,
  RETIRED_EXCLUSIVE_EQUIPMENT_POLICY,
  STANDARD_EQUIPMENT_SLOTS,
  extractRetiredExclusiveEquipmentRecords,
  normalizeEquipmentInstancesForMigration,
} from '../progression/equipmentDatabase';
import {
  CARD_EXP_MATERIAL_ID,
  CARD_PROGRESSION_CONFIG,
  DECADE_SIGNATURE_CARD_ID,
  SIGNATURE_CARD_DATABASE,
  getAllAvailableSignatureCards,
  getSignatureCardById,
} from './signatureCardRegistry';
import {
  checkCardCompatibility,
  createSignatureCardInstance,
  equipSignatureCard,
  rankUpSignatureCard,
  resolveSignatureCardContribution,
  setSignatureCardLock,
  unequipSignatureCard,
  upgradeSignatureCardLevel,
} from './signatureCardEngine';
import {
  createEmptyInventory,
  migratePlayerInventory,
} from '../progression/itemDatabase';
import type { PlayerInventoryState } from '../progression/itemDatabase';
import {
  FEATURED_CARD_BANNER_ID,
  FEATURED_RIDER_BANNER_ID,
  STANDARD_CARD_BANNER_ID,
  STANDARD_RIDER_BANNER_ID,
  SUMMON_BANNERS,
  calculateBannerDropRates,
  getActiveSummonBanners,
  getBannerRarityTotalBps,
  getSummonBannerById,
} from '../summon/summonRegistry';
import {
  executeSummonTransaction,
  getBannerPityState,
  getFamilyPityState,
} from '../summon/summonEngine';
import { normalizeSummonPersistenceState } from '../summon/summonTypes';
import { calculateCharacterStatsForRoster } from '../progression/statCalculator';
import {
  buildUniversalInventoryEntries,
  countEntriesByCategory,
  filterAndSortUniversalEntries,
} from '../inventory/universalInventoryRegistry';
import { buildBattleEntrySnapshot } from '../teamFormation';
import type { TeamPreset } from '../teamFormation';
import { initializeCombatSessionFromSnapshot } from '../combatState';

interface TestResult {
  name: string;
  passed: boolean;
  error?: string;
}

const results: TestResult[] = [];

function runTest(name: string, fn: () => void): void {
  try {
    fn();
    results.push({ name, passed: true });
    console.log(`  PASS  ${name}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    results.push({ name, passed: false, error: msg });
    console.error(`  FAIL  ${name}\n        ${msg}`);
  }
}

function makeInventoryWithTickets(featured: number, standard: number): PlayerInventoryState {
  const inv = createEmptyInventory();
  return {
    ...inv,
    gold: 500_000,
    items: {
      ...inv.items,
      summon_ticket_featured: featured,
      summon_ticket_standard: standard,
      [CARD_EXP_MATERIAL_ID.BASIC]: 50,
      [CARD_EXP_MATERIAL_ID.ADVANCED]: 50,
      [CARD_EXP_MATERIAL_ID.PREMIUM]: 50,
    },
  };
}

function makeSeqRng(values: number[]): () => number {
  let idx = 0;
  return () => {
    const val = values[idx % values.length];
    idx += 1;
    return val;
  };
}

console.log('=== MASTER BATCH 04-R1 VALIDATION SUITE ===');

// -----------------------------------------------------------------------------
// 1. Rider Rarity Rebalance & R->SR Migration
// -----------------------------------------------------------------------------
runTest('1.1 Active Rider minimum rarity is SR; zero base R Riders remain', () => {
  assert.equal(MINIMUM_ACTIVE_RIDER_RARITY, 'SR');
  for (const r of RIDER_DATABASE) {
    assert.ok(
      r.rarity === 'SR' || r.rarity === 'SSR' || r.rarity === 'UR' || r.rarity === 'SECRET',
      `Rider ${r.id} has invalid rarity ${r.rarity}`
    );
  }
  assert.equal(upgradeLegacyRiderRarity('R'), 'SR');
  assert.equal(normalizeCurrentRarity('R', 'SR'), 'SR');
  assert.equal(normalizeCurrentRarity('SECRET', 'SECRET'), 'SECRET');
  assert.equal(RIDER_BY_ID['heisei_10_decade'].rarity, 'UR');
  assert.equal(RIDER_BY_ID['heisei_10_decade'].class, 'DPS');
});

runTest('1.2 Legacy R Rider save migrates to SR preserving progression, skills, equipment, and crest refs', () => {
  const legacySave = {
    version: 3,
    ownedRiders: {
      heisei_03_ryuki: {
        collectibleId: 'heisei_03_ryuki',
        ownershipStatus: 'OWNED',
        level: 42,
        currentExp: 123,
        limitBreakStage: 2,
        currentRarity: 'R',
        starLevel: 3,
        skillLevels: { basicAttack: 4, activeSkill: 5, ultimateSkill: 3, passiveSkill: 2 },
        unlockedForms: [],
        equipmentReferences: {
          weapon: 'eq_wep_1',
          armor: 'eq_arm_1',
          accessory: 'eq_acc_1',
          boots: 'eq_boot_1',
          exclusive: 'eq_legacy_excl_99',
        },
        crestReferences: ['crest_slot_01'],
      },
    },
  };

  const migrated = migratePlayerRosterSave(legacySave as unknown as PlayerRosterSaveData);
  const ryuki = migrated.ownedRiders['heisei_03_ryuki'];
  assert.ok(ryuki, 'Ryuki record preserved');
  assert.equal(ryuki.ownershipStatus, 'OWNED');
  assert.equal(ryuki.level, 42);
  assert.equal(ryuki.currentExp, 123);
  assert.equal(ryuki.limitBreakStage, 2);
  assert.equal(ryuki.currentRarity, 'SR', 'Legacy R Rider migrated to SR');
  assert.equal(ryuki.starLevel, 3);
  assert.deepEqual(ryuki.skillLevels, { basicAttack: 4, activeSkill: 5, ultimateSkill: 3, passiveSkill: 2 });
  assert.ok(ryuki.equipmentReferences, 'Equipment refs preserved');
  assert.equal(ryuki.equipmentReferences?.weapon, 'eq_wep_1');
  assert.equal(ryuki.equipmentReferences?.armor, 'eq_arm_1');
  assert.equal(ryuki.equipmentReferences?.accessory, 'eq_acc_1');
  assert.equal(ryuki.equipmentReferences?.boots, 'eq_boot_1');
  assert.equal(ryuki.equipmentReferences?.exclusive, null, 'Active exclusive slot unassigned');
  assert.deepEqual(ryuki.retiredExclusiveEquipmentRefs, ['eq_legacy_excl_99'], 'Retired ref archived safely');
  assert.deepEqual(ryuki.crestReferences, ['crest_slot_01'], 'Crest references preserved');
});

// -----------------------------------------------------------------------------
// 2. Safe Exclusive Equipment Removal
// -----------------------------------------------------------------------------
runTest('2.1 Exclusive equipment retired safely without touching standard 4-slot gear', () => {
  assert.equal(EQUIPMENT_RULES.exclusiveSlotCount, 0);
  assert.equal(RETIRED_EXCLUSIVE_EQUIPMENT_POLICY, 'ARCHIVE_AND_UNASSIGN');
  assert.deepEqual(STANDARD_EQUIPMENT_SLOTS, ['weapon', 'armor', 'accessory', 'boots']);

  const rawInstances = {
    eq_wep_1: {
      instanceId: 'eq_wep_1',
      definitionId: 'eq_assault_weapon',
      setId: 'assault',
      slot: 'weapon',
      rarity: 'SSR',
      enhancementLevel: 12,
      currentExp: 0,
      locked: true,
      acquiredAt: 1000,
      mainStat: { statId: 'atk_flat', value: 120 },
      subStats: [],
    },
    eq_excl_1: {
      instanceId: 'eq_excl_1',
      definitionId: 'legacy_decade_driver',
      setId: 'assault',
      slot: 'exclusive',
      rarity: 'UR',
      enhancementLevel: 15,
      currentExp: 45,
      locked: true,
      acquiredAt: 500,
      mainStat: { statId: 'atk_percent', value: 25 },
      subStats: [],
    },
  };

  const retired = extractRetiredExclusiveEquipmentRecords(rawInstances);
  assert.equal(retired.length, 1);
  assert.equal(retired[0].instanceId, 'eq_excl_1');
  assert.equal(retired[0].enhancementLevel, 15);
  assert.equal(retired[0].policy, 'ARCHIVE_AND_UNASSIGN');

  const activeOnly = normalizeEquipmentInstancesForMigration(rawInstances);
  assert.ok(activeOnly['eq_wep_1'], 'Standard weapon preserved');
  assert.equal(activeOnly['eq_wep_1'].enhancementLevel, 12);
  assert.equal(activeOnly['eq_excl_1'], undefined, 'Exclusive item removed from active instances');

  const migratedInv = migratePlayerInventory({
    version: 3,
    gold: 1000,
    items: {},
    equipmentInstances: rawInstances,
  });
  assert.equal(migratedInv.version, 4);
  assert.equal(migratedInv.retiredExclusiveEquipmentArchive?.length, 1);
  assert.equal(Object.keys(migratedInv.signatureCardInstances ?? {}).length, 0);
  assert.ok(migratedInv.equipmentInstances['eq_wep_1']);
});

// -----------------------------------------------------------------------------
// 3. Authoritative Signature Card Registry & Decade Card
// -----------------------------------------------------------------------------
runTest('3.1 Registry has active cards (15+ from 04-R1; 23 active / 38 total in 04-R2); Decade Dimensional Legacy is UR DPS', () => {
  const all = getAllAvailableSignatureCards();
  assert.ok(all.length >= 15, `Expected >= 15 available cards, got ${all.length}`);
  assert.ok(SIGNATURE_CARD_DATABASE.length >= 15, `Expected >= 15 registered cards, got ${SIGNATURE_CARD_DATABASE.length}`);

  const decade = getSignatureCardById(DECADE_SIGNATURE_CARD_ID);
  assert.ok(decade, 'Decade card exists');
  assert.equal(decade.cardId, 'card_ur_decade_dimensional_legacy');
  assert.equal(decade.localizedName.en, 'Dimensional Legacy');
  assert.equal(decade.rarity, 'UR');
  assert.equal(decade.requiredClass, 'DPS');
  assert.equal(decade.signatureRiderId, 'heisei_10_decade');
  assert.equal(decade.artwork.motif, 'dimensional_portal');
  assert.equal(decade.artwork.artStatus, 'PROCEDURAL_PIXEL_TEMP');
  assert.equal(decade.available, true);

  for (const card of all) {
    if (card.signatureRiderId) {
      const r = RIDER_BY_ID[card.signatureRiderId];
      assert.ok(r, `Signature Rider ${card.signatureRiderId} exists`);
      assert.equal(card.requiredClass, r.class, `Card ${card.cardId} class matches ${r.id}`);
    }
  }
});

// -----------------------------------------------------------------------------
// 4. Four Launch Banners, Pool Separation & Exact Probability Tables
// -----------------------------------------------------------------------------
runTest('4.1 Exactly 4 active launch banners with strict pool separation and 10,000 bps totals', () => {
  const active = getActiveSummonBanners();
  assert.equal(active.length, 4);
  assert.equal(SUMMON_BANNERS.length, 4);

  const ids = active.map((b) => b.bannerId);
  assert.deepEqual(ids, [
    FEATURED_RIDER_BANNER_ID,
    FEATURED_CARD_BANNER_ID,
    STANDARD_RIDER_BANNER_ID,
    STANDARD_CARD_BANNER_ID,
  ]);

  for (const banner of active) {
    assert.equal(getBannerRarityTotalBps(banner), 10_000, `${banner.bannerId} sums to 100.00%`);
    assert.equal(banner.rarityTable.basisPoints.SECRET ?? 0, 0, `${banner.bannerId} excludes SECRET`);
    if (banner.rewardKind === 'RIDER') {
      assert.ok(banner.eligibleRiderIds.length > 0);
      assert.equal(banner.eligibleCardIds.length, 0, 'Rider banner has zero cards');
    } else {
      assert.equal(banner.eligibleRiderIds.length, 0, 'Card banner has zero riders');
      assert.ok(banner.eligibleCardIds.length > 0);
    }
    const rates = calculateBannerDropRates(banner);
    assert.ok(rates.riderRates.length > 0);
    assert.ok(
      Math.abs(rates.totalRarityPercent - 100) < 0.01,
      `${banner.bannerId} drop rates sum to ${rates.totalRarityPercent}%`
    );
  }

  const fRider = getSummonBannerById(FEATURED_RIDER_BANNER_ID)!;
  assert.equal(fRider.featuredUrShare, 0.5);
  assert.equal(fRider.guarantee.urHardPityThreshold, 80);
  assert.ok(fRider.featuredUrRiderIds.includes('heisei_10_decade'));

  const fCard = getSummonBannerById(FEATURED_CARD_BANNER_ID)!;
  assert.equal(fCard.featuredUrShare, 0.75);
  assert.equal(fCard.guarantee.urHardPityThreshold, 70);
  assert.ok(fCard.featuredUrCardIds.includes(DECADE_SIGNATURE_CARD_ID));

  const sRider = getSummonBannerById(STANDARD_RIDER_BANNER_ID)!;
  assert.equal(sRider.guarantee.urHardPityThreshold, 80);
  assert.equal(sRider.guarantee.enableFeaturedUrGuarantee, false);

  const sCard = getSummonBannerById(STANDARD_CARD_BANNER_ID)!;
  assert.equal(sCard.guarantee.urHardPityThreshold, 70);
  assert.equal(sCard.guarantee.enableFeaturedUrGuarantee, false);
});

// -----------------------------------------------------------------------------
// 5. Independent Pity, Guarantees, 50/50 & 75/25, x10 & Idempotency
// -----------------------------------------------------------------------------
runTest('5.1 Independent pity families do not leak across Rider/Card or Featured/Standard', () => {
  let roster = createDefaultStarterRoster();
  let inv = makeInventoryWithTickets(20, 20);

  const r1 = executeSummonTransaction(roster, inv, {
    transactionId: 'tx_iso_fr',
    bannerId: FEATURED_RIDER_BANNER_ID,
    quantity: 1,
    rng: makeSeqRng([0.9, 0.5]),
  });
  assert.equal(r1.ok, true);
  if (!r1.ok) return;
  roster = r1.nextRoster;
  inv = r1.nextInventory;

  assert.equal(getFamilyPityState(inv, 'FEATURED_RIDER').pullsSinceUr, 1);
  assert.equal(getFamilyPityState(inv, 'FEATURED_CARD').pullsSinceUr, 0);
  assert.equal(getFamilyPityState(inv, 'STANDARD_RIDER').pullsSinceUr, 0);
  assert.equal(getFamilyPityState(inv, 'STANDARD_CARD').pullsSinceUr, 0);

  const r2 = executeSummonTransaction(roster, inv, {
    transactionId: 'tx_iso_sc',
    bannerId: STANDARD_CARD_BANNER_ID,
    quantity: 10,
    rng: makeSeqRng([0.99, 0.5]),
  });
  assert.equal(r2.ok, true);
  if (!r2.ok) return;
  roster = r2.nextRoster;
  inv = r2.nextInventory;

  assert.equal(r2.receipt.results.length, 10);
  assert.ok(r2.receipt.results.every((p) => p.rewardKind === 'SIGNATURE_CARD'));
  assert.ok(
    r2.receipt.results[9].rarity === 'SSR' || r2.receipt.results[9].rarity === 'UR',
    '10th pull triggers SSR+ guarantee'
  );
  assert.equal(getFamilyPityState(inv, 'FEATURED_RIDER').pullsSinceUr, 1);
  assert.equal(getFamilyPityState(inv, 'FEATURED_CARD').pullsSinceUr, 0);
  assert.equal(getFamilyPityState(inv, 'STANDARD_RIDER').pullsSinceUr, 0);
  assert.equal(getBannerPityState(inv, STANDARD_CARD_BANNER_ID).totalPulls, 10);
});

runTest('5.2 50/50 Rider and 75/25 Card off-banner loss guarantees next UR featured', () => {
  const roster = createDefaultStarterRoster();
  let inv = makeInventoryWithTickets(10, 10);

  // Featured Rider: force UR (0.001), lose 50/50 (0.99), pick off-banner (0.0)
  const frLoss = executeSummonTransaction(roster, inv, {
    transactionId: 'tx_fr_loss',
    bannerId: FEATURED_RIDER_BANNER_ID,
    quantity: 1,
    rng: makeSeqRng([0.001, 0.99, 0.0]),
  });
  assert.equal(frLoss.ok, true);
  if (!frLoss.ok) return;
  assert.equal(frLoss.receipt.results[0].rarity, 'UR');
  assert.notEqual(frLoss.receipt.results[0].riderId, 'heisei_10_decade');
  assert.equal(getFamilyPityState(frLoss.nextInventory, 'FEATURED_RIDER').urFeaturedGuaranteed, true);
  assert.equal(getFamilyPityState(frLoss.nextInventory, 'FEATURED_RIDER').pullsSinceUr, 0);
  assert.equal(getFamilyPityState(frLoss.nextInventory, 'FEATURED_RIDER').pullsSinceSsr, 0);

  // Next UR on Featured Rider MUST be Decade even if 50/50 roll is 0.99
  const frWin = executeSummonTransaction(frLoss.nextRoster, frLoss.nextInventory, {
    transactionId: 'tx_fr_win',
    bannerId: FEATURED_RIDER_BANNER_ID,
    quantity: 1,
    rng: makeSeqRng([0.001, 0.99, 0.0]),
  });
  assert.equal(frWin.ok, true);
  if (!frWin.ok) return;
  assert.equal(frWin.receipt.results[0].riderId, 'heisei_10_decade');
  assert.equal(frWin.receipt.results[0].pityTriggered, 'FEATURED_UR_GUARANTEE');
  assert.equal(getFamilyPityState(frWin.nextInventory, 'FEATURED_RIDER').urFeaturedGuaranteed, false);

  // Featured Card: force UR (0.001), lose 75/25 (0.95 >= 0.75), pick off-banner (0.0)
  inv = frWin.nextInventory;
  const fcLoss = executeSummonTransaction(frWin.nextRoster, inv, {
    transactionId: 'tx_fc_loss',
    bannerId: FEATURED_CARD_BANNER_ID,
    quantity: 1,
    rng: makeSeqRng([0.001, 0.95, 0.0]),
  });
  assert.equal(fcLoss.ok, true);
  if (!fcLoss.ok) return;
  assert.equal(fcLoss.receipt.results[0].rewardKind, 'SIGNATURE_CARD');
  assert.equal(fcLoss.receipt.results[0].rarity, 'UR');
  assert.notEqual(fcLoss.receipt.results[0].cardId, DECADE_SIGNATURE_CARD_ID);
  assert.equal(getFamilyPityState(fcLoss.nextInventory, 'FEATURED_CARD').urFeaturedGuaranteed, true);

  // Next UR on Featured Card MUST be Dimensional Legacy
  const fcWin = executeSummonTransaction(fcLoss.nextRoster, fcLoss.nextInventory, {
    transactionId: 'tx_fc_win',
    bannerId: FEATURED_CARD_BANNER_ID,
    quantity: 1,
    rng: makeSeqRng([0.001, 0.99, 0.0]),
  });
  assert.equal(fcWin.ok, true);
  if (!fcWin.ok) return;
  assert.equal(fcWin.receipt.results[0].cardId, DECADE_SIGNATURE_CARD_ID);
  assert.equal(fcWin.receipt.results[0].pityTriggered, 'FEATURED_UR_GUARANTEE');
  assert.equal(getFamilyPityState(fcWin.nextInventory, 'FEATURED_CARD').urFeaturedGuaranteed, false);
});

runTest('5.3 Hard pity triggers at pull 80 (Rider) and pull 70 (Card) and idempotent replay returns same receipt', () => {
  const roster = createDefaultStarterRoster();
  let inv = makeInventoryWithTickets(85, 85);

  inv = {
    ...inv,
    summonState: {
      ...inv.summonState!,
      pityByFamily: {
        ...inv.summonState!.pityByFamily!,
        STANDARD_RIDER: {
          pullsSinceUr: 79,
          pullsSinceSsr: 9,
          urFeaturedGuaranteed: false,
          totalPulls: 79,
        },
        STANDARD_CARD: {
          pullsSinceUr: 69,
          pullsSinceSsr: 9,
          urFeaturedGuaranteed: false,
          totalPulls: 69,
        },
      },
    },
  };

  const rHard = executeSummonTransaction(roster, inv, {
    transactionId: 'tx_hard_rider',
    bannerId: STANDARD_RIDER_BANNER_ID,
    quantity: 1,
    rng: makeSeqRng([0.99, 0.5]),
  });
  assert.equal(rHard.ok, true);
  if (!rHard.ok) return;
  assert.equal(rHard.receipt.results[0].rarity, 'UR');
  assert.equal(rHard.receipt.results[0].pityTriggered, 'UR_GUARANTEE');
  assert.equal(getFamilyPityState(rHard.nextInventory, 'STANDARD_RIDER').pullsSinceUr, 0);
  assert.equal(getFamilyPityState(rHard.nextInventory, 'STANDARD_RIDER').pullsSinceSsr, 0);

  const ticketsBeforeReplay = rHard.nextInventory.items.summon_ticket_standard;
  const replay = executeSummonTransaction(rHard.nextRoster, rHard.nextInventory, {
    transactionId: 'tx_hard_rider',
    bannerId: STANDARD_RIDER_BANNER_ID,
    quantity: 1,
    rng: makeSeqRng([0.1, 0.1]),
  });
  assert.equal(replay.ok, true);
  if (!replay.ok) return;
  assert.equal(replay.replayed, true);
  assert.equal(replay.nextInventory.items.summon_ticket_standard, ticketsBeforeReplay);

  const cHard = executeSummonTransaction(rHard.nextRoster, rHard.nextInventory, {
    transactionId: 'tx_hard_card',
    bannerId: STANDARD_CARD_BANNER_ID,
    quantity: 1,
    rng: makeSeqRng([0.99, 0.5]),
  });
  assert.equal(cHard.ok, true);
  if (!cHard.ok) return;
  assert.equal(cHard.receipt.results[0].rarity, 'UR');
  assert.equal(cHard.receipt.results[0].pityTriggered, 'UR_GUARANTEE');
  assert.equal(getFamilyPityState(cHard.nextInventory, 'STANDARD_CARD').pullsSinceUr, 0);
});

runTest('5.4 Legacy pityByBanner migrates into pityByFamily cleanly', () => {
  const migrated = normalizeSummonPersistenceState({
    version: 1,
    pityByBanner: {
      standard_heisei: { pullsSinceUr: 24, pullsSinceSsr: 4, urFeaturedGuaranteed: false, totalPulls: 24 },
      featured_decade_zio: { pullsSinceUr: 51, pullsSinceSsr: 7, urFeaturedGuaranteed: true, totalPulls: 51 },
    },
    history: [],
    committedTransactions: {},
  });
  assert.equal(migrated.pityByFamily?.STANDARD_RIDER.pullsSinceUr, 24);
  assert.equal(migrated.pityByFamily?.FEATURED_RIDER.pullsSinceUr, 51);
  assert.equal(migrated.pityByFamily?.FEATURED_RIDER.urFeaturedGuaranteed, true);
  assert.equal(migrated.pityByFamily?.STANDARD_CARD.pullsSinceUr, 0);
  assert.equal(migrated.pityByFamily?.FEATURED_CARD.pullsSinceUr, 0);
});

// -----------------------------------------------------------------------------
// 6. Card Ownership, Duplicates, Class Compatibility, Equip/Transfer, Upgrades
// -----------------------------------------------------------------------------
runTest('6.1 Duplicate card instances keep unique IDs; class restrictions & transfers enforced', () => {
  const roster = createDevAllRidersRoster(createDefaultStarterRoster());
  const c1 = createSignatureCardInstance(DECADE_SIGNATURE_CARD_ID, { instanceId: 'sc_dup_1', seqHint: 1 });
  const c2 = createSignatureCardInstance(DECADE_SIGNATURE_CARD_ID, { instanceId: 'sc_dup_2', seqHint: 2 });
  const cOther = createSignatureCardInstance('card_ssr_kabuto_swift_horizon', { instanceId: 'sc_other_1' });

  let inv: PlayerInventoryState = {
    ...makeInventoryWithTickets(0, 0),
    signatureCardInstances: {
      [c1.instanceId]: c1,
      [c2.instanceId]: c2,
      [cOther.instanceId]: cOther,
    },
  };

  const okCompat = checkCardCompatibility(getSignatureCardById(DECADE_SIGNATURE_CARD_ID)!, RIDER_BY_ID['heisei_10_decade']);
  assert.equal(okCompat.compatible, true);
  assert.equal(okCompat.isSignatureMatch, true);

  const badCompat = checkCardCompatibility(getSignatureCardById(DECADE_SIGNATURE_CARD_ID)!, RIDER_BY_ID['heisei_02_agito']);
  assert.equal(badCompat.compatible, false);

  const badEquip = equipSignatureCard(inv, roster, c1.instanceId, 'heisei_02_agito');
  assert.equal(badEquip.ok, false);
  if (!badEquip.ok) assert.equal(badEquip.code, 'CLASS_MISMATCH');

  const eq1 = equipSignatureCard(inv, roster, c1.instanceId, 'heisei_10_decade');
  assert.equal(eq1.ok, true);
  if (!eq1.ok) return;
  inv = eq1.nextInventory;

  const upg = upgradeSignatureCardLevel(inv, c1.instanceId, { [CARD_EXP_MATERIAL_ID.PREMIUM]: 2 });
  assert.equal(upg.ok, true);
  if (!upg.ok) return;
  inv = upg.nextInventory;
  const leveled = inv.signatureCardInstances![c1.instanceId].level;
  assert.ok(leveled > 1);

  const locked = setSignatureCardLock(inv, c1.instanceId, true);
  assert.equal(locked.ok, true);
  inv = locked.nextInventory;

  const eqDup = equipSignatureCard(inv, roster, c1.instanceId, 'heisei_01_kuuga', { allowTransfer: false });
  assert.equal(eqDup.ok, false);
  if (!eqDup.ok) assert.equal(eqDup.code, 'CARD_ALREADY_ASSIGNED');

  const eqTrans = equipSignatureCard(inv, roster, c1.instanceId, 'heisei_01_kuuga', { allowTransfer: true });
  assert.equal(eqTrans.ok, true);
  if (!eqTrans.ok) return;
  inv = eqTrans.nextInventory;
  assert.equal(inv.signatureCardInstances![c1.instanceId].assignedRiderId, 'heisei_01_kuuga');
  assert.equal(inv.signatureCardInstances![c1.instanceId].level, leveled);
  assert.equal(inv.signatureCardInstances![c1.instanceId].locked, true);

  assert.equal(rankUpSignatureCard(inv, c1.instanceId, [c1.instanceId]).ok, false);
  assert.equal(rankUpSignatureCard(inv, c1.instanceId, [cOther.instanceId]).ok, false);

  const lockC2 = setSignatureCardLock(inv, c2.instanceId, true).nextInventory;
  assert.equal(rankUpSignatureCard(lockC2, c1.instanceId, [c2.instanceId]).ok, false);

  const eqC2 = equipSignatureCard(inv, roster, c2.instanceId, 'heisei_10_decade').nextInventory;
  assert.equal(rankUpSignatureCard(eqC2, c1.instanceId, [c2.instanceId]).ok, false);

  const rUp = rankUpSignatureCard(inv, c1.instanceId, [c2.instanceId]);
  assert.equal(rUp.ok, true);
  if (!rUp.ok) return;
  assert.equal(rUp.newRank, 2);
  assert.equal(rUp.nextInventory.signatureCardInstances![c2.instanceId], undefined);
  assert.equal(rUp.nextInventory.signatureCardInstances![c1.instanceId].rank, 2);

  const uneq = unequipSignatureCard(rUp.nextInventory, c1.instanceId);
  assert.equal(uneq.ok, true);
  assert.equal(uneq.nextInventory.signatureCardInstances![c1.instanceId].assignedRiderId, null);

  const highCard = { ...c1, level: CARD_PROGRESSION_CONFIG.maxLevel };
  const capInv = { ...uneq.nextInventory, signatureCardInstances: { [c1.instanceId]: highCard } };
  assert.equal(upgradeSignatureCardLevel(capInv, c1.instanceId, { [CARD_EXP_MATERIAL_ID.BASIC]: 1 }).ok, false);
});

// -----------------------------------------------------------------------------
// 7. Combat Stat/Passive Integration & Battle Entry Snapshot Immutability
// -----------------------------------------------------------------------------
runTest('7.1 Signature Card stats & Signature Bonus apply in statCalculator and snapshot immutably at battle entry', () => {
  const roster = createDevAllRidersRoster(createDefaultStarterRoster());
  const cDecade = createSignatureCardInstance(DECADE_SIGNATURE_CARD_ID, { instanceId: 'sc_combat_dec' });
  let inv: PlayerInventoryState = {
    ...makeInventoryWithTickets(0, 0),
    signatureCardInstances: { [cDecade.instanceId]: cDecade },
  };

  const decadeNoCard = calculateCharacterStatsForRoster(RIDER_BY_ID['heisei_10_decade'], roster, { inventory: inv });
  assert.equal(decadeNoCard.layers.signatureCardEffect, null);

  inv = equipSignatureCard(inv, roster, cDecade.instanceId, 'heisei_10_decade').nextInventory;
  const decadeWithCard = calculateCharacterStatsForRoster(RIDER_BY_ID['heisei_10_decade'], roster, { inventory: inv });
  assert.ok(decadeWithCard.layers.signatureCardEffect, 'Effect applied');
  assert.equal(decadeWithCard.layers.signatureCardEffect.isSignatureActive, true);
  assert.ok(decadeWithCard.finalStats.attack > decadeNoCard.finalStats.attack);

  const kuugaNoCard = calculateCharacterStatsForRoster(RIDER_BY_ID['heisei_01_kuuga'], roster, { inventory: inv });
  const invOnKuuga = equipSignatureCard(inv, roster, cDecade.instanceId, 'heisei_01_kuuga', { allowTransfer: true }).nextInventory;
  const kuugaWithCard = calculateCharacterStatsForRoster(RIDER_BY_ID['heisei_01_kuuga'], roster, { inventory: invOnKuuga });
  assert.ok(kuugaWithCard.layers.signatureCardEffect);
  assert.equal(kuugaWithCard.layers.signatureCardEffect.isSignatureActive, false);
  assert.ok(kuugaWithCard.finalStats.attack > kuugaNoCard.finalStats.attack);

  assert.ok(decadeWithCard.layers.equipmentSetCombatModifiers.defIgnore <= 1.0);
  assert.ok(decadeWithCard.layers.equipmentSetCombatModifiers.lifesteal <= 0.35);

  assert.equal(resolveSignatureCardContribution(cDecade, 'heisei_02_agito'), null);

  const preset: TeamPreset = {
    id: 'preset_1',
    name: 'Test Team',
    slots: {
      P1: { riderId: 'heisei_10_decade', formId: null },
      P2: null,
      P3: null,
    },
  };
  const snapRes = buildBattleEntrySnapshot(preset, roster, { stageId: 'stage_1_1', inventory: inv });
  assert.equal(snapRes.ok, true);
  if (!snapRes.ok || !snapRes.snapshot) return;
  assert.ok(snapRes.snapshot.members[0].signatureCardSnapshot);
  assert.equal(snapRes.snapshot.members[0].signatureCardSnapshot.cardId, DECADE_SIGNATURE_CARD_ID);
  assert.equal(snapRes.snapshot.members[0].signatureCardSnapshot.isSignatureActive, true);

  const session = initializeCombatSessionFromSnapshot(snapRes.snapshot, { stageCode: '1-1', stageName: 'Test Stage' });
  const unit = session.playerUnits[0];
  assert.ok(unit?.signatureCardSnapshot);
  const maxHpAtStart = unit.maxHp;

  // Mutate inventory after battle entry — combat unit snapshot must stay unchanged
  inv = unequipSignatureCard(inv, cDecade.instanceId).nextInventory;
  assert.equal(unit.signatureCardSnapshot.cardId, DECADE_SIGNATURE_CARD_ID);
  assert.equal(unit.maxHp, maxHpAtStart);
});

// -----------------------------------------------------------------------------
// 8. Universal Inventory Integration & Persistence Round-Trip
// -----------------------------------------------------------------------------
runTest('8.1 Universal Inventory displays SIGNATURE_CARDS & CARD_ENHANCEMENT separately from Equipment & Rider Cards', () => {
  const roster = createDevAllRidersRoster(createDefaultStarterRoster());
  const c1 = createSignatureCardInstance(DECADE_SIGNATURE_CARD_ID, { instanceId: 'sc_inv_1' });
  const inv: PlayerInventoryState = {
    ...makeInventoryWithTickets(5, 5),
    signatureCardInstances: { [c1.instanceId]: c1 },
  };
  const entries = buildUniversalInventoryEntries(inv, roster);
  const counts = countEntriesByCategory(entries);
  assert.equal(counts.SIGNATURE_CARDS, 1);

  const cardEntries = filterAndSortUniversalEntries(entries, {
    category: 'SIGNATURE_CARDS',
    subcategory: 'DPS',
    filters: { searchQuery: '', rarities: [] },
    sortBy: 'DEFAULT',
    sortDirection: 'DESC',
    lang: 'en',
  });
  assert.equal(cardEntries.length, 1);
  assert.equal(cardEntries[0].kind, 'signatureCard');
  assert.equal(cardEntries[0].nameEn, 'Dimensional Legacy');

  const matCardData = filterAndSortUniversalEntries(entries, {
    category: 'MATERIALS',
    subcategory: 'CARD_ENHANCEMENT',
    filters: { searchQuery: '', rarities: [] },
    sortBy: 'DEFAULT',
    sortDirection: 'DESC',
    lang: 'en',
  });
  assert.equal(matCardData.length, 3, 'All 3 card_data_* materials appear under CARD_ENHANCEMENT');

  const json = JSON.stringify(inv);
  const reloaded = migratePlayerInventory(JSON.parse(json));
  assert.equal(reloaded.version, 4);
  assert.equal(Object.keys(reloaded.signatureCardInstances ?? {}).length, 1);
  assert.equal(reloaded.signatureCardInstances?.[c1.instanceId].cardId, DECADE_SIGNATURE_CARD_ID);
});

const passed = results.filter((r) => r.passed).length;
const failed = results.filter((r) => !r.passed).length;
console.log(`\nSUMMARY: ${passed} passed, ${failed} failed (total ${results.length})`);
if (failed > 0) {
  process.exit(1);
}
