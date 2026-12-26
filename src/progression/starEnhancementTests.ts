/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 03.5.3-B
 * Rider Card, Star Enhancement (0★ -> 5★), Duplicate Acquisition &
 * Hybrid Awakening Architecture — Automated Verification Suite.
 *
 * Pure, isolated tests — never mutates production RIDER_DATABASE, RIDER_FORMS,
 * or player localStorage saves.
 */

import {
  MAX_STAR_LEVEL,
  MIN_STAR_LEVEL,
  RIDER_BY_ID,
  RIDER_DATABASE,
  createDefaultStarterRoster,
  getStarBonusPercent,
  migratePlayerRosterSave,
  normalizeStarLevelValue,
  resolveRiderStarLevel,
} from '../riderDatabase';
import type {
  PlayerRiderRecord,
  PlayerRosterSaveData,
  RarityId,
  RiderFormDefinition,
} from '../riderDatabase';
import {
  assignMemberToSlot,
  buildBattleEntrySnapshot,
  createDefaultTeamFormationState,
  getActivePreset,
} from '../teamFormation';
import { initializeCombatSessionFromSnapshot } from '../combatState';
import {
  ITEM_BY_ID,
  RIDER_CARD_ITEMS,
  UNIVERSAL_RIDER_CARD_ID,
  UNIVERSAL_RIDER_CARD_ITEM,
  createEmptyInventory,
  getInventoryItemCount,
  getRiderCardByRiderId,
  getRiderCardItemId,
  migratePlayerInventory,
} from './itemDatabase';
import type { PlayerInventoryState } from './itemDatabase';
import { executeRarityUpgrade } from './rarityUpgradeEngine';
import {
  applyProgressionBonusesToStat,
  applyRarityBonusToStat,
  calculateCharacterStats,
  calculateCharacterStatsForRoster,
} from './statCalculator';
import {
  AWAKENING_BATCH_01,
  AWAKENING_COMING_SOON_LABEL,
  AWAKENING_COMBAT_PENDING_LABEL,
  AWAKENING_REGISTRY,
  AWAKENING_RULES_VERSION,
  STAR_ENHANCEMENT_CONFIG,
  acquireRider,
  acquireRidersBatch,
  calculateUniversalCardSubstitution,
  executeStarEnhancement,
  getAwakeningAbilitiesForRider,
  getAwakeningTierStates,
  getNextStarEnhancementStep,
  getTotalStarEnhancementCost,
  isStarEnhancementEligibleRarity,
  previewStarEnhancement,
  resolveAwakeningParameters,
  resolveEligibleAwakeningAbilitiesForBattle,
} from './starEnhancement';
import type { AwakeningAbilityDefinition } from './starEnhancement';
import { BATCH_01_SKILL_IDS, SKILL_BY_ID } from '../skillDatabase';

export interface StarEnhancementTestCaseResult {
  id: string;
  name: string;
  passed: boolean;
  error?: string;
}

export interface StarEnhancementTestSuiteResult {
  total: number;
  passed: number;
  failed: number;
  results: StarEnhancementTestCaseResult[];
}

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  if (actual !== expected) {
    throw new Error(`${message} (expected ${String(expected)}, got ${String(actual)})`);
  }
}

function makeRosterWithRider(
  riderId: string,
  overrides?: Partial<PlayerRiderRecord>
): PlayerRosterSaveData {
  const rider = RIDER_BY_ID[riderId];
  if (!rider) throw new Error(`Missing test rider: ${riderId}`);
  const base: PlayerRiderRecord = {
    riderId,
    ownershipStatus: 'OWNED',
    level: 1,
    currentExp: 0,
    limitBreakStage: 0,
    pendingBattleExp: 0,
    currentRarity: rider.rarity,
    starLevel: 0,
    unlockedForms: [rider.baseForm],
    ...overrides,
  };
  return {
    version: 1,
    starterRiderId: riderId,
    ownedRiders: {
      [riderId]: base,
    },
  };
}

function makeInventoryWith(
  gold: number,
  cards: Record<string, number> = {}
): PlayerInventoryState {
  const base = createEmptyInventory();
  return {
    ...base,
    gold,
    items: {
      ...base.items,
      ...cards,
    },
  };
}

export function runStarEnhancementTests(): StarEnhancementTestSuiteResult {
  const results: StarEnhancementTestCaseResult[] = [];

  const test = (id: string, name: string, fn: () => void) => {
    try {
      fn();
      results.push({ id, name, passed: true });
    } catch (err) {
      results.push({
        id,
        name,
        passed: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  };

  // Pick representative Riders dynamically from actual RIDER_DATABASE
  const kuuga = RIDER_BY_ID['heisei_01_kuuga'] ?? RIDER_DATABASE[0];
  const kabuto = RIDER_BY_ID['heisei_07_kabuto'] ?? RIDER_DATABASE[0];
  const sampleR = RIDER_DATABASE.find((r) => r.rarity === 'R') ?? kuuga;
  const sampleSR = RIDER_DATABASE.find((r) => r.rarity === 'SR') ?? kuuga;
  const sampleSSR = RIDER_DATABASE.find((r) => r.rarity === 'SSR') ?? kabuto;
  const sampleUR = RIDER_DATABASE.find((r) => r.rarity === 'UR') ?? RIDER_DATABASE[0];
  const sampleUnowned = RIDER_DATABASE.find((r) => r.id !== kuuga.id && r.rarity && r.rarity !== 'SECRET') ?? kabuto;

  // ---------------------------------------------------------------------------
  // 1-4: Data-Driven Rider Card Registry & Universal Rider Card
  // ---------------------------------------------------------------------------
  test('T01', 'All 20 Heisei Riders have unique data-driven Rider Card definitions', () => {
    assertEqual(RIDER_CARD_ITEMS.length, RIDER_DATABASE.length, 'Card count must match Rider count');
    assert(RIDER_CARD_ITEMS.length >= 20, 'Expected at least 20 Heisei Rider cards');
    const seen = new Set<string>();
    for (const rider of RIDER_DATABASE) {
      const cardId = getRiderCardItemId(rider.id);
      assert(!seen.has(cardId), `Duplicate card ID ${cardId}`);
      seen.add(cardId);
      const card = ITEM_BY_ID[cardId];
      assert(Boolean(card), `Missing ITEM_BY_ID entry for ${cardId}`);
      assertEqual(card?.collectibleId, rider.id, `collectibleId mismatch for ${cardId}`);
      assertEqual(card?.originalRarity, rider.rarity, `originalRarity mismatch for ${cardId}`);
      assertEqual(getRiderCardByRiderId(rider.id)?.id, cardId, 'getRiderCardByRiderId mismatch');
    }
  });

  test('T02', 'Rider Cards reuse existing non-chibi Full Art and never Battle Chibi', () => {
    for (const card of RIDER_CARD_ITEMS) {
      const rider = card.collectibleId ? RIDER_BY_ID[card.collectibleId] : undefined;
      assert(Boolean(rider), `Card ${card.id} must resolve to a Rider`);
      const expectedArt = rider?.assets.fullArt ?? rider?.assets.portrait ?? null;
      assertEqual(card.fullArtAsset ?? null, expectedArt, `Card ${card.id} must reuse Full Art`);
      assert(!(card.fullArtAsset ?? '').includes('/battle/'), `Card ${card.id} must not use Battle Chibi`);
    }
  });

  test('T03', 'Rider Card Original Rarity stays immutable after Rarity Upgrade', () => {
    const startRoster = makeRosterWithRider(sampleSR.id, {
      level: 60,
      limitBreakStage: 2,
      currentRarity: 'SR',
    });
    const inv = makeInventoryWith(1_000_000, { evolution_core_ssr: 40 });
    const up = executeRarityUpgrade(startRoster, inv, {
      riderId: sampleSR.id,
      confirmed: true,
    });
    assert(up.ok, `Rarity upgrade failed: ${up.error}`);
    const card = getRiderCardByRiderId(sampleSR.id);
    assertEqual(card?.originalRarity, sampleSR.rarity, 'Card Original Rarity must remain immutable');
  });

  test('T04', 'Universal Rider Card exists as single shared item with 5:1 config', () => {
    assertEqual(UNIVERSAL_RIDER_CARD_ID, 'universal_rider_card', 'ID mismatch');
    assertEqual(ITEM_BY_ID[UNIVERSAL_RIDER_CARD_ID]?.id, UNIVERSAL_RIDER_CARD_ID, 'Missing in ITEM_BY_ID');
    assertEqual(UNIVERSAL_RIDER_CARD_ITEM.category, 'UNIVERSAL_RIDER_CARD', 'Category mismatch');
    assertEqual(STAR_ENHANCEMENT_CONFIG.universalCardsPerMissingCard, 5, 'Ratio must be 5:1');
  });

  // ---------------------------------------------------------------------------
  // 5-9: Duplicate Rider Acquisition Foundation
  // ---------------------------------------------------------------------------
  test('T05', 'First acquisition unlocks Rider at Lv1 / LB0 / Star 0 with 0 Rider Cards', () => {
    const roster: PlayerRosterSaveData = { version: 1, starterRiderId: kuuga.id, ownedRiders: {} };
    const inv = createEmptyInventory();
    const res = acquireRider(roster, inv, sampleUnowned.id);
    assert(res.ok, 'First acquisition should succeed');
    assertEqual(res.outcome.kind, 'FIRST_ACQUISITION', 'Expected FIRST_ACQUISITION');
    assertEqual(res.outcome.grantedCardQuantity, 0, 'First acquisition must grant 0 cards');
    const rec = res.nextRoster.ownedRiders[sampleUnowned.id];
    assertEqual(rec?.ownershipStatus, 'OWNED', 'Must be OWNED');
    assertEqual(rec?.level, 1, 'Must start at Level 1');
    assertEqual(rec?.limitBreakStage, 0, 'Must start at LB 0');
    assertEqual(rec?.starLevel, 0, 'Must start at Star 0');
    assertEqual(rec?.currentRarity, sampleUnowned.rarity, 'Current rarity must equal Original');
    assertEqual(getInventoryItemCount(res.nextInventory, getRiderCardItemId(sampleUnowned.id)), 0, 'Inventory card count must be 0');
  });

  test('T06', 'Duplicate acquisition grants exactly 1 Rider Card without duplicate ownership', () => {
    const roster = makeRosterWithRider(sampleSSR.id, {
      level: 45,
      currentExp: 123,
      limitBreakStage: 2,
      starLevel: 3,
      currentRarity: 'UR',
    });
    const inv = createEmptyInventory();
    const res = acquireRider(roster, inv, sampleSSR.id);
    assert(res.ok, 'Duplicate acquisition should succeed');
    assertEqual(res.outcome.kind, 'DUPLICATE_CONVERSION', 'Expected DUPLICATE_CONVERSION');
    assertEqual(res.outcome.grantedCardQuantity, 1, 'Must grant exactly 1 Rider Card');
    assertEqual(res.outcome.grantedCardItemId, getRiderCardItemId(sampleSSR.id), 'Card item ID mismatch');
    assertEqual(Object.keys(res.nextRoster.ownedRiders).length, 1, 'No duplicate ownership record');
    const rec = res.nextRoster.ownedRiders[sampleSSR.id];
    assertEqual(rec?.level, 45, 'Level must be untouched');
    assertEqual(rec?.currentExp, 123, 'EXP must be untouched');
    assertEqual(rec?.limitBreakStage, 2, 'LB must be untouched');
    assertEqual(rec?.starLevel, 3, 'Star must be untouched');
    assertEqual(rec?.currentRarity, 'UR', 'Current rarity must be untouched');
    assertEqual(getInventoryItemCount(res.nextInventory, getRiderCardItemId(sampleSSR.id)), 1, 'Card count must be 1');
  });

  test('T07', 'Batch acquisition unlocks first occurrence and converts subsequent duplicates', () => {
    const roster: PlayerRosterSaveData = { version: 1, starterRiderId: kuuga.id, ownedRiders: {} };
    const inv = createEmptyInventory();
    const res = acquireRidersBatch(roster, inv, [kuuga.id, kuuga.id, kabuto.id, kuuga.id]);
    assert(res.ok, 'Batch acquisition should succeed');
    assertEqual(res.outcomes.filter((o) => o.kind === 'FIRST_ACQUISITION').length, 2, '2 first acquisitions');
    assertEqual(res.outcomes.filter((o) => o.kind === 'DUPLICATE_CONVERSION').length, 2, '2 duplicates');
    assertEqual(getInventoryItemCount(res.nextInventory, getRiderCardItemId(kuuga.id)), 2, 'Kuuga gets 2 cards');
    assertEqual(getInventoryItemCount(res.nextInventory, getRiderCardItemId(kabuto.id)), 0, 'Kabuto gets 0 cards');
  });

  test('T08', 'Batch acquisition rolls back atomically on invalid Rider ID', () => {
    const roster: PlayerRosterSaveData = { version: 1, starterRiderId: kuuga.id, ownedRiders: {} };
    const inv = createEmptyInventory();
    const res = acquireRidersBatch(roster, inv, [kuuga.id, 'non_existent_rider_xyz']);
    assert(!res.ok, 'Invalid batch must fail');
    assertEqual(Object.keys(res.nextRoster.ownedRiders).length, 0, 'Roster must roll back');
    assertEqual(res.nextInventory, inv, 'Inventory must stay unchanged');
  });

  test('T09', 'Duplicate acquisition works with canonical ID normalization', () => {
    const roster = makeRosterWithRider(kuuga.id);
    const inv = createEmptyInventory();
    const res = acquireRider(roster, inv, `  ${kuuga.id}  `);
    assert(res.ok && res.outcome.kind === 'DUPLICATE_CONVERSION', 'Trimmed canonical ID should convert duplicate');
    assertEqual(getInventoryItemCount(res.nextInventory, getRiderCardItemId(kuuga.id)), 1, 'Card granted');
  });

  // ---------------------------------------------------------------------------
  // 10-16: Star Enhancement Costs, Totals & Sequential Rules (0★ -> 5★)
  // ---------------------------------------------------------------------------
  test('T10', 'Step costs match exact table (1/2/3/4/5 cards; 5k/10k/20k/40k/80k Gold)', () => {
    const expectedCards = [1, 2, 3, 4, 5];
    const expectedGold = [5000, 10000, 20000, 40000, 80000];
    for (let s = 0; s < 5; s++) {
      const step = getNextStarEnhancementStep(s);
      assert(Boolean(step), `Missing step for ${s}★`);
      assertEqual(step?.toStar, s + 1, 'Sequential toStar');
      assertEqual(step?.requiredCards, expectedCards[s], `Card cost at ${s}★`);
      assertEqual(step?.goldCost, expectedGold[s], `Gold cost at ${s}★`);
      assertEqual(step?.successRatePercent, 100, 'Success rate must be 100%');
      assertEqual(step?.additionalStatBonusPercent, 3, '+3% per star');
    }
    assertEqual(getNextStarEnhancementStep(5), null, 'No step beyond 5★');
  });

  test('T11', 'Total 0★ -> 5★ costs equal 15 Rider Cards (or 75 Universal) and 155,000 Gold', () => {
    const total = getTotalStarEnhancementCost(0, 5);
    assertEqual(total.requiredCards, 15, 'Total cards must be 15');
    assertEqual(total.universalCardsIfAllSubstituted, 75, 'Total universal cards must be 75');
    assertEqual(total.goldCost, 155000, 'Total gold must be 155,000');
  });

  test('T12', 'Sequential Star Enhancement 0★ -> 1★ -> 2★ -> 3★ -> 4★ -> 5★ consumes exact resources', () => {
    const cardId = getRiderCardItemId(sampleR.id);
    let roster = makeRosterWithRider(sampleR.id, { level: 1, limitBreakStage: 0, starLevel: 0 });
    let inv = makeInventoryWith(155000, { [cardId]: 15 });
    for (let target = 1; target <= 5; target++) {
      const tx = executeStarEnhancement(roster, inv, {
        riderId: sampleR.id,
        confirmed: true,
        expectedTargetStar: target,
      });
      assert(tx.ok, `Enhancement to ${target}★ failed: ${tx.error}`);
      roster = tx.nextRoster;
      inv = tx.nextInventory;
      assertEqual(roster.ownedRiders[sampleR.id]?.starLevel, target, `Star should be ${target}`);
    }
    assertEqual(getInventoryItemCount(inv, cardId), 0, 'All 15 Rider Cards consumed');
    assertEqual(inv.gold, 0, 'All 155,000 Gold consumed');
  });

  test('T13', 'No minimum Level, Limit Break, or Current Rarity required for Star Enhancement', () => {
    const cardId = getRiderCardItemId(sampleR.id);
    const roster = makeRosterWithRider(sampleR.id, {
      level: 1,
      limitBreakStage: 0,
      currentRarity: 'R',
      starLevel: 0,
    });
    const inv = makeInventoryWith(5000, { [cardId]: 1 });
    const tx = executeStarEnhancement(roster, inv, { riderId: sampleR.id, confirmed: true });
    assert(tx.ok, 'Lv1 / LB0 / R Rider must be eligible for Star Enhancement');
  });

  test('T14', 'Star skipping, downgrade, and replay transactions are rejected', () => {
    const cardId = getRiderCardItemId(kuuga.id);
    const roster = makeRosterWithRider(kuuga.id, { starLevel: 1 });
    const inv = makeInventoryWith(500000, { [cardId]: 50 });

    const skip = executeStarEnhancement(roster, inv, {
      riderId: kuuga.id,
      confirmed: true,
      expectedTargetStar: 3,
    });
    assert(!skip.ok, 'Skipping 1★ -> 3★ must fail');

    const downgrade = executeStarEnhancement(roster, inv, {
      riderId: kuuga.id,
      confirmed: true,
      expectedTargetStar: 0,
    });
    assert(!downgrade.ok, 'Downgrading 1★ -> 0★ must fail');

    const preview = previewStarEnhancement(roster, inv, { riderId: kuuga.id });
    const first = executeStarEnhancement(roster, inv, {
      riderId: kuuga.id,
      confirmed: true,
      expectedSnapshot: preview.snapshot,
    });
    assert(first.ok, 'First commit should succeed');

    const replay = executeStarEnhancement(first.nextRoster, first.nextInventory, {
      riderId: kuuga.id,
      confirmed: true,
      expectedSnapshot: preview.snapshot,
    });
    assert(!replay.ok, 'Replay with stale snapshot must fail');
  });

  test('T15', 'Enhancement beyond 5★ is blocked with MAX_STAR status', () => {
    const cardId = getRiderCardItemId(kuuga.id);
    const roster = makeRosterWithRider(kuuga.id, { starLevel: 5 });
    const inv = makeInventoryWith(500000, { [cardId]: 50, [UNIVERSAL_RIDER_CARD_ID]: 500 });
    const preview = previewStarEnhancement(roster, inv, { riderId: kuuga.id });
    assertEqual(preview.status, 'MAX_STAR', 'Status should be MAX_STAR');
    assert(!preview.valid, 'Preview must not be valid');
    const tx = executeStarEnhancement(roster, inv, { riderId: kuuga.id, confirmed: true });
    assert(!tx.ok, 'Transaction beyond 5★ must fail');
  });

  test('T16', 'Unowned Riders cannot undergo Star Enhancement or be unlocked by Universal Cards', () => {
    const roster: PlayerRosterSaveData = { version: 1, starterRiderId: kuuga.id, ownedRiders: {} };
    const inv = makeInventoryWith(500000, {
      [getRiderCardItemId(sampleUnowned.id)]: 50,
      [UNIVERSAL_RIDER_CARD_ID]: 500,
    });
    const preview = previewStarEnhancement(roster, inv, { riderId: sampleUnowned.id });
    assertEqual(preview.status, 'UNOWNED', 'Must be UNOWNED');
    const tx = executeStarEnhancement(roster, inv, {
      riderId: sampleUnowned.id,
      confirmed: true,
      confirmUniversalSubstitution: true,
    });
    assert(!tx.ok, 'Must reject unowned enhancement');
    assertEqual(Object.keys(tx.nextRoster.ownedRiders).length, 0, 'Must not unlock Rider');
  });

  // ---------------------------------------------------------------------------
  // 17-22: Universal Rider Card 5:1 Substitution & Confirmation Safety
  // ---------------------------------------------------------------------------
  test('T17', 'Universal substitution formula consumes Rider-specific cards first', () => {
    const sub = calculateUniversalCardSubstitution(5, 2, 15);
    assertEqual(sub.specificCardsUsed, 2, 'Use 2 specific');
    assertEqual(sub.missingSpecificCards, 3, '3 missing');
    assertEqual(sub.universalCardsRequired, 15, 'Need 15 Universal');
    assert(sub.usesUniversalSubstitution, 'Flag must be true');
    assert(sub.meetsCardRequirement, '15 >= 15');
  });

  test('T18', 'Pure Universal Card substitution (0 specific, 5 Universal for 0★ -> 1★)', () => {
    const cardId = getRiderCardItemId(kuuga.id);
    const roster = makeRosterWithRider(kuuga.id, { starLevel: 0 });
    const inv = makeInventoryWith(5000, { [cardId]: 0, [UNIVERSAL_RIDER_CARD_ID]: 5 });
    const tx = executeStarEnhancement(roster, inv, {
      riderId: kuuga.id,
      confirmed: true,
      confirmUniversalSubstitution: true,
    });
    assert(tx.ok, `Pure universal enhance failed: ${tx.error}`);
    assertEqual(tx.nextRoster.ownedRiders[kuuga.id]?.starLevel, 1, 'Enhanced to 1★');
    assertEqual(getInventoryItemCount(tx.nextInventory, UNIVERSAL_RIDER_CARD_ID), 0, '5 Universal consumed');
  });

  test('T19', 'Universal Rider Cards are NEVER consumed silently without explicit confirmation', () => {
    const cardId = getRiderCardItemId(kuuga.id);
    const roster = makeRosterWithRider(kuuga.id, { starLevel: 1 });
    const inv = makeInventoryWith(10000, { [cardId]: 1, [UNIVERSAL_RIDER_CARD_ID]: 5 });
    const tx = executeStarEnhancement(roster, inv, {
      riderId: kuuga.id,
      confirmed: true,
      confirmUniversalSubstitution: false,
    });
    assert(!tx.ok, 'Must reject silent Universal consumption');
    assertEqual(tx.nextInventory, inv, 'Inventory untouched');
    assertEqual(tx.nextRoster, roster, 'Roster untouched');
  });

  test('T20', 'Mixed specific + universal cards consume exact shortfall once confirmed', () => {
    const cardId = getRiderCardItemId(kuuga.id);
    const roster = makeRosterWithRider(kuuga.id, { starLevel: 3 }); // needs 4
    const inv = makeInventoryWith(40000, { [cardId]: 1, [UNIVERSAL_RIDER_CARD_ID]: 20 });
    const tx = executeStarEnhancement(roster, inv, {
      riderId: kuuga.id,
      confirmed: true,
      confirmUniversalSubstitution: true,
    });
    assert(tx.ok, `Mixed enhance failed: ${tx.error}`);
    assertEqual(getInventoryItemCount(tx.nextInventory, cardId), 0, '1 specific consumed');
    assertEqual(getInventoryItemCount(tx.nextInventory, UNIVERSAL_RIDER_CARD_ID), 5, '15 universal consumed, 5 left');
  });

  test('T21', 'Insufficient Universal Cards or insufficient Gold block transaction atomically', () => {
    const cardId = getRiderCardItemId(kuuga.id);
    const roster = makeRosterWithRider(kuuga.id, { starLevel: 1 }); // needs 2 cards, 10k Gold
    const shortUniv = makeInventoryWith(10000, { [cardId]: 1, [UNIVERSAL_RIDER_CARD_ID]: 4 });
    assert(!executeStarEnhancement(roster, shortUniv, { riderId: kuuga.id, confirmed: true, confirmUniversalSubstitution: true }).ok, 'Short universal must fail');
    const shortGold = makeInventoryWith(9999, { [cardId]: 2 });
    assert(!executeStarEnhancement(roster, shortGold, { riderId: kuuga.id, confirmed: true }).ok, 'Short gold must fail');
  });

  test('T22', 'Wrong Rider Card ID supplied is rejected', () => {
    const wrongCardId = getRiderCardItemId(kabuto.id);
    const roster = makeRosterWithRider(kuuga.id, { starLevel: 0 });
    const inv = makeInventoryWith(50000, { [wrongCardId]: 20 });
    const tx = executeStarEnhancement(roster, inv, {
      riderId: kuuga.id,
      confirmed: true,
      suppliedCardItemId: wrongCardId,
    });
    assert(!tx.ok, 'Wrong Rider Card must be rejected');
    assertEqual(tx.nextInventory, inv, 'Wrong card not consumed');
  });

  // ---------------------------------------------------------------------------
  // 23-24: Confirmation Flag & SECRET Unavailability
  // ---------------------------------------------------------------------------
  test('T23', 'Missing confirmed flag aborts with zero mutation', () => {
    const cardId = getRiderCardItemId(kuuga.id);
    const roster = makeRosterWithRider(kuuga.id, { starLevel: 0 });
    const inv = makeInventoryWith(50000, { [cardId]: 10 });
    const tx = executeStarEnhancement(roster, inv, { riderId: kuuga.id, confirmed: false });
    assert(!tx.ok, 'Unconfirmed transaction must fail');
    assertEqual(tx.nextRoster, roster, 'Roster untouched');
    assertEqual(tx.nextInventory, inv, 'Inventory untouched');
  });

  test('T24', 'SECRET rarity is ineligible for Star Enhancement', () => {
    assert(!isStarEnhancementEligibleRarity('SECRET'), 'SECRET must be ineligible');
    assert(isStarEnhancementEligibleRarity('R'), 'R must be eligible');
    assert(isStarEnhancementEligibleRarity('SR'), 'SR must be eligible');
    assert(isStarEnhancementEligibleRarity('SSR'), 'SSR must be eligible');
    assert(isStarEnhancementEligibleRarity('UR'), 'UR must be eligible');
    assert(!isStarEnhancementEligibleRarity(null), 'null must be ineligible');
  });

  // ---------------------------------------------------------------------------
  // 25-29: Additive Stat Math & Examples A–E
  // ---------------------------------------------------------------------------
  test('T25', 'Star bonus percentages are strictly additive 0/3/6/9/12/15%', () => {
    for (let s = 0; s <= 5; s++) {
      assertEqual(getStarBonusPercent(s), s * 3, `Bonus for ${s}★`);
    }
  });

  test('T26', 'Example A (SSR->UR +15%, 5★ +15% = +30%): 1,000 -> 1,300', () => {
    assertEqual(applyProgressionBonusesToStat(1000, 15, 15), 1300, 'Example A');
  });

  test('T27', 'Example B (SR->UR +25%, 5★ +15% = +40%): 1,000 -> 1,400', () => {
    assertEqual(applyProgressionBonusesToStat(1000, 25, 15), 1400, 'Example B');
  });

  test('T28', 'Example C (R->UR +30%, 5★ +15% = +45%): 1,000 -> 1,450', () => {
    assertEqual(applyProgressionBonusesToStat(1000, 30, 15), 1450, 'Example C');
  });

  test('T29', 'Example D (UR->UR 0%, 5★ +15% = +15%): 1,000 -> 1,150', () => {
    assertEqual(applyProgressionBonusesToStat(1000, 0, 15), 1150, 'Example D');
  });

  test('T30', 'Example E (Kabuto Lv100 LB IV SSR->UR 5★): 5175/1550/368/130 -> 6728/2015/478/130', () => {
    const calc = calculateCharacterStats(kabuto, {
      level: 100,
      limitBreakStage: 4,
      originalRarity: 'SSR',
      currentRarity: 'UR',
      starLevel: 5,
    });
    assertEqual(calc.finalStats.hp, 6728, 'Kabuto HP');
    assertEqual(calc.finalStats.attack, 2015, 'Kabuto ATK');
    assertEqual(calc.finalStats.defense, 478, 'Kabuto DEF');
    assertEqual(calc.finalStats.speed, 130, 'Kabuto SPD must remain unchanged');
  });

  test('T31', 'Star 0 matches Phase 03.5.3-A stat calculation identically', () => {
    const calc = calculateCharacterStats(kabuto, {
      level: 100,
      limitBreakStage: 4,
      originalRarity: 'SSR',
      currentRarity: 'UR',
      starLevel: 0,
    });
    assertEqual(calc.finalStats.hp, applyRarityBonusToStat(5175, 15), 'Star 0 HP matches 03.5.3-A');
    assertEqual(calc.finalStats.attack, applyRarityBonusToStat(1550, 15), 'Star 0 ATK matches 03.5.3-A');
    assertEqual(calc.finalStats.defense, applyRarityBonusToStat(368, 15), 'Star 0 DEF matches 03.5.3-A');
    assertEqual(calc.starBonusPercent, 0, 'Star 0 bonus percent must be 0');
  });

  test('T32', 'SPD and all Advanced Stats remain untouched across 0★ -> 5★', () => {
    const s0 = calculateCharacterStats(sampleSSR, { level: 60, limitBreakStage: 2, starLevel: 0 }).finalStats;
    const s5 = calculateCharacterStats(sampleSSR, { level: 60, limitBreakStage: 2, starLevel: 5 }).finalStats;
    assertEqual(s5.speed, s0.speed, 'SPD unchanged');
    assertEqual(s5.criticalRate, s0.criticalRate, 'CRIT Rate unchanged');
    assertEqual(s5.criticalDamage, s0.criticalDamage, 'CRIT DMG unchanged');
    assertEqual(s5.effectHitRate, s0.effectHitRate, 'Effect Hit unchanged');
    assertEqual(s5.effectResistance, s0.effectResistance, 'Effect RES unchanged');
    assertEqual(s5.blockRate, s0.blockRate, 'Block Rate unchanged');
    assertEqual(s5.healingBonus, s0.healingBonus, 'Healing Bonus unchanged');
  });

  test('T33', 'Additive layer breakdown satisfies growth + rarityBonus + starBonus === finalStats', () => {
    const calc = calculateCharacterStats(kabuto, {
      level: 100,
      limitBreakStage: 4,
      originalRarity: 'SSR',
      currentRarity: 'UR',
      starLevel: 5,
    });
    const growthHp = 5175;
    assertEqual(
      growthHp + calc.layers.rarityBonus.hp + calc.layers.starBonus.hp,
      calc.finalStats.hp,
      'HP layers must sum identically'
    );
    assertEqual(calc.totalProgressionBonusPercent, 30, 'Total bonus % must be 30');
    assertEqual(calc.layers.equipmentBonus.hp, 0, 'Future Equipment bonus must be 0');
    assertEqual(calc.layers.crestBonus.hp, 0, 'Future Crest bonus must be 0');
    assertEqual(calc.layers.potentialBonus.hp, 0, 'Future Potential bonus must be 0');
  });

  // ---------------------------------------------------------------------------
  // 34-36: Awakening Declarative Architecture & Pending Safety
  // ---------------------------------------------------------------------------
  test('T34', 'Phase 03.5.3-C1 registers 25 DEFINED Batch 01 abilities while battle hook returns []', () => {
    assertEqual(AWAKENING_REGISTRY.length, 25, 'Registry must contain exactly 25 Batch 01 definitions');
    assertEqual(AWAKENING_BATCH_01.length, 25, 'AWAKENING_BATCH_01 must contain 25 definitions');

    const batch01Ids = [
      'heisei_01_kuuga',
      'heisei_02_agito',
      'heisei_03_ryuki',
      'heisei_04_faiz',
      'heisei_05_blade',
    ];
    for (const riderId of batch01Ids) {
      const tiers = getAwakeningTierStates(riderId, 5);
      assertEqual(tiers.length, 5, `${riderId} must expose 5 Awakening tiers`);
      for (const tier of tiers) {
        assert(tier.starRequirementMet, `${riderId} tier ${tier.requiredStar} starRequirementMet must be true at 5★`);
        assert(tier.definitionAvailable, `${riderId} tier ${tier.requiredStar} must have a definition`);
        assert(!tier.effectImplemented, `${riderId} tier ${tier.requiredStar} must NOT be implemented in C1`);
        assertEqual(tier.statusLabel, AWAKENING_COMBAT_PENDING_LABEL, 'Batch 01 status must be COMBAT IMPLEMENTATION PENDING');
      }
      assertEqual(
        resolveEligibleAwakeningAbilitiesForBattle(riderId, 5).length,
        0,
        `${riderId} battle hook must return [] until combat implementation phase`
      );
    }

    // Non-Batch-01 Riders must remain empty and show COMING SOON
    const hibikiTiers = getAwakeningTierStates('heisei_06_hibiki', 5);
    assertEqual(hibikiTiers.length, 5, 'Hibiki must still expose 5 tier slots');
    for (const tier of hibikiTiers) {
      assert(!tier.definitionAvailable, 'Hibiki must have no Awakening definition in Batch 01');
      assert(!tier.effectImplemented, 'Hibiki must have no implemented effect');
      assertEqual(tier.statusLabel, AWAKENING_COMING_SOON_LABEL, 'Undefined Rider status must be COMING SOON');
    }
  });

  test('T35', 'Declarative Awakening schema resolves IMPLEMENTED only via isolated test registry', () => {
    const mockRegistry: readonly AwakeningAbilityDefinition[] = [
      {
        awakeningId: 'test_awk_1',
        collectibleId: kuuga.id,
        requiredStar: 1,
        awakeningTier: 1,
        displayName: 'Test Awakening I',
        description: 'Defined only',
        awakeningCategory: 'STAT_MODIFIER',
        implementationStatus: 'DEFINED',
      },
      {
        awakeningId: 'test_awk_2',
        collectibleId: kuuga.id,
        requiredStar: 2,
        awakeningTier: 2,
        displayName: 'Test Awakening II',
        description: 'Implemented mock',
        awakeningCategory: 'PASSIVE_MODIFIER',
        implementationStatus: 'IMPLEMENTED',
      },
    ];
    assertEqual(getAwakeningAbilitiesForRider(kuuga.id, mockRegistry).length, 2, 'Should find 2 mock entries');
    const eligibleAt1 = resolveEligibleAwakeningAbilitiesForBattle(kuuga.id, 1, null, mockRegistry);
    assertEqual(eligibleAt1.length, 0, 'DEFINED must not execute');
    const eligibleAt2 = resolveEligibleAwakeningAbilitiesForBattle(kuuga.id, 2, null, mockRegistry);
    assertEqual(eligibleAt2.length, 1, 'Only IMPLEMENTED at <= starLevel returned');
    assertEqual(eligibleAt2[0]?.awakeningId, 'test_awk_2', 'Returned wrong Awakening ID');
  });

  // ---------------------------------------------------------------------------
  // 36-38: Save Migration & Normalization Safety
  // ---------------------------------------------------------------------------
  test('T36', 'Legacy roster save migration defaults missing starLevel to 0 and clamps invalid values', () => {
    const legacy = {
      version: 1,
      ownedRiders: {
        [kuuga.id]: {
          riderId: kuuga.id,
          ownershipStatus: 'OWNED',
          level: 10,
          currentExp: 0,
          limitBreakStage: 0,
          unlockedForms: [kuuga.baseForm],
        },
        [kabuto.id]: {
          riderId: kabuto.id,
          ownershipStatus: 'OWNED',
          level: 1,
          currentExp: 0,
          limitBreakStage: 0,
          starLevel: 99,
          unlockedForms: [kabuto.baseForm],
        },
      },
    };
    const migrated = migratePlayerRosterSave(legacy);
    assertEqual(migrated.ownedRiders[kuuga.id]?.starLevel, 0, 'Missing starLevel defaults to 0');
    assertEqual(migrated.ownedRiders[kabuto.id]?.starLevel, MAX_STAR_LEVEL, 'Excess starLevel clamped to 5');
    assertEqual(normalizeStarLevelValue(-5), MIN_STAR_LEVEL, 'Negative clamps to 0');
    assertEqual(normalizeStarLevelValue(Number.NaN), MIN_STAR_LEVEL, 'NaN defaults to 0');
    assertEqual(normalizeStarLevelValue(2.9), 2, 'Float floors safely');
  });

  test('T37', 'Inventory migration initializes all Rider Cards and Universal Card to 0 idempotently', () => {
    const migrated = migratePlayerInventory({ version: 1, gold: 500, items: {} });
    assertEqual(migrated.gold, 500, 'Gold preserved');
    assertEqual(getInventoryItemCount(migrated, UNIVERSAL_RIDER_CARD_ID), 0, 'Universal defaults to 0');
    for (const rider of RIDER_DATABASE) {
      assertEqual(getInventoryItemCount(migrated, getRiderCardItemId(rider.id)), 0, `Card for ${rider.id} defaults to 0`);
    }
    const secondPass = migratePlayerInventory(migrated);
    assertEqual(secondPass.gold, 500, 'Idempotent gold');
  });

  test('T38', 'Default starter roster initializes Kuuga at Star 0', () => {
    const starter = createDefaultStarterRoster();
    assertEqual(starter.ownedRiders[kuuga.id]?.starLevel, 0, 'Starter Kuuga must be Star 0');
  });

  // ---------------------------------------------------------------------------
  // 39-40: Hybrid Forms & Battle Snapshot Integration
  // ---------------------------------------------------------------------------
  test('T39', 'Shared-progression Hybrid Form inherits parent Star Level; Independent Variant uses own', () => {
    const roster: PlayerRosterSaveData = {
      version: 1,
      starterRiderId: kuuga.id,
      ownedRiders: {
        [kuuga.id]: {
          riderId: kuuga.id,
          ownershipStatus: 'OWNED',
          level: 50,
          currentExp: 0,
          limitBreakStage: 2,
          pendingBattleExp: 0,
          currentRarity: kuuga.rarity,
          starLevel: 4,
          unlockedForms: [kuuga.baseForm],
        },
        [kabuto.id]: {
          riderId: kabuto.id,
          ownershipStatus: 'OWNED',
          level: 20,
          currentExp: 0,
          limitBreakStage: 0,
          pendingBattleExp: 0,
          currentRarity: kabuto.rarity,
          starLevel: 1,
          unlockedForms: [kabuto.baseForm],
        },
      },
    };
    const sharedForm: RiderFormDefinition = {
      formId: 'test_shared_kuuga_form',
      parentRiderId: kuuga.id,
      formName: 'Test Shared Form',
      formType: 'UNLOCKABLE_FORM',
      description: 'Test shared form',
      attributeOverride: null,
      elementOverride: null,
      classOverride: null,
      statOverrides: null,
      skillReferences: null,
      assetReferences: null,
      unlockRequirement: null,
      independentRiderId: null,
      availabilityStatus: 'UNLOCKED',
    };
    const indVariant: RiderFormDefinition = {
      formId: 'test_ind_variant',
      parentRiderId: kuuga.id,
      formName: 'Test Independent Variant',
      formType: 'INDEPENDENT_VARIANT',
      description: 'Test independent variant',
      attributeOverride: null,
      elementOverride: null,
      classOverride: null,
      statOverrides: null,
      skillReferences: null,
      assetReferences: null,
      unlockRequirement: null,
      independentRiderId: kabuto.id,
      availabilityStatus: 'UNLOCKED',
    };
    assertEqual(resolveRiderStarLevel(kuuga, roster, sharedForm), 4, 'Shared form inherits parent starLevel');
    assertEqual(resolveRiderStarLevel(kuuga, roster, indVariant), 1, 'Independent variant keeps own starLevel');
    const sharedCalc = calculateCharacterStatsForRoster(kuuga, roster, { form: sharedForm });
    assertEqual(sharedCalc.starLevel, 4, 'Stat calc inherits star 4 for shared form');
  });

  test('T40', 'Battle Entry Snapshot & CombatUnit reflect Star-adjusted HP/ATK/DEF and starLevel snapshot', () => {
    const roster = makeRosterWithRider(kuuga.id, {
      level: 40,
      limitBreakStage: 1,
      starLevel: 5,
    });
    const tfState = createDefaultTeamFormationState();
    const emptyPreset = getActivePreset(tfState);
    const assigned = assignMemberToSlot(emptyPreset, 'P1', kuuga.id, null, roster);
    assert(
      assigned.status === 'ASSIGNED' || assigned.status === 'REPLACED',
      'Assigning Kuuga to P1 should succeed'
    );
    const preset = 'preset' in assigned ? assigned.preset : emptyPreset;
    const snapRes = buildBattleEntrySnapshot(preset, roster);
    assert(snapRes.ok && Boolean(snapRes.snapshot), 'Snapshot creation should succeed');
    const member = snapRes.snapshot!.members.find((m) => m.riderId === kuuga.id);
    assert(Boolean(member), 'Kuuga should be deployed');
    const expected = calculateCharacterStatsForRoster(kuuga, roster);
    assertEqual(member?.starLevel, 5, 'Snapshot starLevel must be 5');
    assertEqual(member?.resolvedStats.hp, expected.finalStats.hp, 'Snapshot HP mismatch');
    assertEqual(member?.resolvedStats.attack, expected.finalStats.attack, 'Snapshot ATK mismatch');
    assertEqual(member?.resolvedStats.defense, expected.finalStats.defense, 'Snapshot DEF mismatch');

    const session = initializeCombatSessionFromSnapshot(snapRes.snapshot!, { roster });
    assert(session.playerUnits.length > 0, 'Combat session should initialize player units');
    const unit = session.playerUnits.find((u) => u.riderId === kuuga.id);
    assertEqual(unit?.starLevel, 5, 'CombatUnit starLevel must be 5');
    assertEqual(unit?.maxHp, expected.finalStats.hp, 'CombatUnit maxHp mismatch');
    assertEqual(unit?.awakeningAbilityIds?.length ?? 0, 0, 'Awakening IDs must remain empty in C1');
  });

  // ---------------------------------------------------------------------------
  // 41-46: Phase 03.5.3-C1 Batch 01 Awakening Data Validation Suite
  // ---------------------------------------------------------------------------
  test('T41', 'All 25 Batch 01 Awakening IDs are unique, declarative, and cover Stars 1–5 per Rider', () => {
    const seenIds = new Set<string>();
    const countsByRider: Record<string, number[]> = {};

    for (const def of AWAKENING_BATCH_01) {
      assert(!seenIds.has(def.awakeningId), `Duplicate awakeningId: ${def.awakeningId}`);
      seenIds.add(def.awakeningId);
      assertEqual(def.implementationStatus, 'DEFINED', `${def.awakeningId} must be DEFINED`);
      assertEqual(def.awakeningRulesVersion, AWAKENING_RULES_VERSION, 'Rules version mismatch');
      assertEqual(def.awakeningTier, def.requiredStar, `${def.awakeningId} tier must match requiredStar`);

      // Ensure pure declarative data (no executable functions anywhere in top-level record or parameter maps)
      for (const value of Object.values(def)) {
        assert(typeof value !== 'function', `${def.awakeningId} must not contain functions`);
      }
      if (def.conditionParameters) {
        for (const value of Object.values(def.conditionParameters)) {
          assert(typeof value !== 'function', `${def.awakeningId} conditionParameters must be declarative`);
        }
      }
      if (def.effectParameters) {
        for (const value of Object.values(def.effectParameters)) {
          assert(typeof value !== 'function', `${def.awakeningId} effectParameters must be declarative`);
        }
      }

      const list = countsByRider[def.collectibleId] ?? [];
      list.push(def.requiredStar);
      countsByRider[def.collectibleId] = list;
    }

    const expectedRiders = [
      'heisei_01_kuuga',
      'heisei_02_agito',
      'heisei_03_ryuki',
      'heisei_04_faiz',
      'heisei_05_blade',
    ];
    assertEqual(Object.keys(countsByRider).length, 5, 'Exactly 5 Riders in Batch 01');
    for (const riderId of expectedRiders) {
      const stars = (countsByRider[riderId] ?? []).slice().sort((a, b) => a - b);
      assertEqual(stars.join(','), '1,2,3,4,5', `${riderId} must have exactly Stars 1,2,3,4,5`);
    }
  });

  test('T42', 'All Batch 01 collectibleId and targetSkillId references resolve accurately in existing databases', () => {
    for (const def of AWAKENING_BATCH_01) {
      const rider = RIDER_BY_ID[def.collectibleId];
      assert(Boolean(rider), `Missing RIDER_BY_ID entry for ${def.collectibleId}`);
      assert(Boolean(def.targetSkillId), `${def.awakeningId} must specify targetSkillId`);
      const skill = def.targetSkillId ? SKILL_BY_ID[def.targetSkillId] : undefined;
      assert(Boolean(skill), `Missing SKILL_BY_ID entry for ${def.targetSkillId}`);
      assertEqual(
        skill?.riderId,
        def.collectibleId,
        `Skill ${def.targetSkillId} does not belong to ${def.collectibleId}`
      );
    }
  });

  test('T43', 'Star Level 0–5 cumulative eligibility unlocks 0/1/2/3/4/5 tiers without combat activation', () => {
    for (let star = 0; star <= 5; star++) {
      const tiers = getAwakeningTierStates(kuuga.id, star);
      const unlockedCount = tiers.filter((t) => t.starRequirementMet).length;
      assertEqual(unlockedCount, star, `At ${star}★ exactly ${star} tiers should be unlocked`);
      assertEqual(
        tiers.filter((t) => t.effectImplemented).length,
        0,
        `At ${star}★ zero effects may be marked implemented in C1`
      );
      assertEqual(
        resolveEligibleAwakeningAbilitiesForBattle(kuuga.id, star).length,
        0,
        `Battle eligibility must remain [] at ${star}★ in C1`
      );
    }
  });

  test('T44', 'Batch 01 resolved declarative values match exact specification for all 5 Riders', () => {
    const byKey = (riderId: string, star: number) => {
      const def = getAwakeningAbilitiesForRider(riderId).find((d) => d.requiredStar === star);
      assert(Boolean(def), `Missing Awakening for ${riderId} ${star}★`);
      return resolveAwakeningParameters(def!, 'pve').effectParameters;
    };

    // Kuuga
    assertEqual(byKey('heisei_01_kuuga', 1).scalingMultiplier, 1.1, 'Kuuga 1★ Mighty Punch 110%');
    assertEqual(byKey('heisei_01_kuuga', 2).activationProbability, 75, 'Kuuga 2★ Burn 75%');
    assertEqual(byKey('heisei_01_kuuga', 3).stackLimit, 6, 'Kuuga 3★ 6 stacks');
    assertEqual(byKey('heisei_01_kuuga', 3).maxAtkBonusPercent, 30, 'Kuuga 3★ +30% max ATK');
    assertEqual(byKey('heisei_01_kuuga', 4).conditionalDamageBonusPercent, 30, 'Kuuga 4★ +30% vs Burn');
    assertEqual(byKey('heisei_01_kuuga', 5).directDamageBonusPercent, 10, 'Kuuga 5★ +10% Direct DMG');

    // Agito
    assertEqual(byKey('heisei_02_agito', 1).scalingMultiplier, 0.25, 'Agito 1★ 25% Max HP shield');
    assertEqual(byKey('heisei_02_agito', 2).durationSeconds, 6, 'Agito 2★ 6s Taunt');
    assertEqual(byKey('heisei_02_agito', 3).defBonusPercent, 35, 'Agito 3★ +35% DEF');
    assertEqual(byKey('heisei_02_agito', 4).damageReductionPercent, 25, 'Agito 4★ 25% DMG reduction');
    assertEqual(byKey('heisei_02_agito', 5).healMaxHpPercent, 25, 'Agito 5★ 25% heal');
    assertEqual(byKey('heisei_02_agito', 5).additionalShieldMaxHpPercent, 15, 'Agito 5★ 15% shield');
    assertEqual(byKey('heisei_02_agito', 5).additionalShieldDurationSeconds, 8, 'Agito 5★ 8s shield');

    // Ryuki
    assertEqual(byKey('heisei_03_ryuki', 1).scalingMultiplier, 1.15, 'Ryuki 1★ Drag Saber 115%');
    assertEqual(byKey('heisei_03_ryuki', 2).activationProbability, 85, 'Ryuki 2★ Burn 85%');
    assertEqual(byKey('heisei_03_ryuki', 3).durationSeconds, 8, 'Ryuki 3★ Burn 8s');
    assertEqual(byKey('heisei_03_ryuki', 4).secondaryScalingMultiplier, 1.8, 'Ryuki 4★ splash 180%');
    assertEqual(byKey('heisei_03_ryuki', 5).conditionalDamageBonusPercent, 30, 'Ryuki 5★ +30% vs Burn');

    // Faiz
    assertEqual(byKey('heisei_04_faiz', 1).scalingMultiplier, 1.1, 'Faiz 1★ Faiz Edge Slash 110%');
    assertEqual(byKey('heisei_04_faiz', 2).bonusCritRatePoints, 35, 'Faiz 2★ +35 CRIT Rate pts');
    assertEqual(byKey('heisei_04_faiz', 3).spdBonusPercent, 20, 'Faiz 3★ +20% SPD');
    assertEqual(byKey('heisei_04_faiz', 4).defIgnorePercent, 35, 'Faiz 4★ 35% DEF pen');
    assertEqual(byKey('heisei_04_faiz', 5).bonusCritDamagePoints, 25, 'Faiz 5★ +25 CRIT DMG pts');

    // Blade
    assertEqual(byKey('heisei_05_blade', 1).scalingMultiplier, 1.15, 'Blade 1★ Blay Rouzer 115%');
    assertEqual(byKey('heisei_05_blade', 2).activationProbability, 65, 'Blade 2★ Shock 65%');
    assertEqual(byKey('heisei_05_blade', 3).stackLimit, 6, 'Blade 3★ 6 Rouse stacks');
    assertEqual(byKey('heisei_05_blade', 4).perStackScalingMultiplier, 0.45, 'Blade 4★ +45%/stack');
    assertEqual(byKey('heisei_05_blade', 4).maxStackPercentAt6, 670, 'Blade 4★ 670% at 6 stacks');
    assertEqual(byKey('heisei_05_blade', 5).directDamageMultiplier, 1.15, 'Blade 5★ ×1.15');
    assertEqual(byKey('heisei_05_blade', 5).equivalentCoefficientAt6Stacks, 7.705, 'Blade 5★ 770.5% equiv');
  });

  test('T45', 'resolveAwakeningParameters inherits PvE defaults and replaces keys for PvP overrides without mutation', () => {
    const baseDef = AWAKENING_BATCH_01[0];
    const pveDefault = resolveAwakeningParameters(baseDef, 'pve');
    assertEqual(pveDefault.overrideApplied, false, 'No override on base Batch 01 record');
    assertEqual(pveDefault.effectParameters.scalingMultiplier, 1.1, 'Default PvE multiplier');

    const isolatedWithOverride: AwakeningAbilityDefinition = {
      ...baseDef,
      optionalModeOverrides: {
        ranked_arena: {
          effectParameters: {
            scalingMultiplier: 1.05,
            multiplierPercent: 105,
          },
        },
      },
    };
    const arenaResolved = resolveAwakeningParameters(isolatedWithOverride, 'ranked_arena');
    assertEqual(arenaResolved.overrideApplied, true, 'PvP override should apply');
    assertEqual(arenaResolved.effectParameters.scalingMultiplier, 1.05, 'Override must replace key (no stacking)');
    assertEqual(arenaResolved.effectParameters.scalingStat, 'ATK', 'Unoverridden keys must inherit');
    assertEqual(baseDef.effectParameters?.scalingMultiplier, 1.1, 'Base definition must remain unmutated');
  });

  test('T46', 'Original SKILL_DATABASE values and Star Enhancement additive bonus remain untouched', () => {
    const kuugaBasic = SKILL_BY_ID[BATCH_01_SKILL_IDS.kuuga.basicAttack];
    const kuugaActive = SKILL_BY_ID[BATCH_01_SKILL_IDS.kuuga.activeSkill];
    const agitoActive = SKILL_BY_ID[BATCH_01_SKILL_IDS.agito.activeSkill];
    const ryukiBasic = SKILL_BY_ID[BATCH_01_SKILL_IDS.ryuki.basicAttack];
    const faizBasic = SKILL_BY_ID[BATCH_01_SKILL_IDS.faiz.basicAttack];
    const bladeBasic = SKILL_BY_ID[BATCH_01_SKILL_IDS.blade.basicAttack];

    assertEqual(kuugaBasic?.effects[0]?.scalingMultiplier, 1.0, 'Kuuga Mighty Punch base stays 1.0');
    assertEqual(kuugaActive?.effects[1]?.activationProbability, 60, 'Kuuga Mighty Assault Burn base stays 60%');
    assertEqual(agitoActive?.effects[0]?.scalingMultiplier, 0.2, 'Agito Ground Guard shield base stays 0.2');
    assertEqual(ryukiBasic?.effects[0]?.scalingMultiplier, 1.0, 'Ryuki Drag Saber base stays 1.0');
    assertEqual(faizBasic?.effects[0]?.scalingMultiplier, 1.0, 'Faiz Edge Slash base stays 1.0');
    assertEqual(bladeBasic?.effects[0]?.scalingMultiplier, 1.0, 'Blade Blay Rouzer Slash base stays 1.0');
    assertEqual(STAR_ENHANCEMENT_CONFIG.statBonusPercentPerStar, 3, 'Star bonus remains +3% per star (not duplicated)');
  });

  const passed = results.filter((r) => r.passed).length;
  return {
    total: results.length,
    passed,
    failed: results.length - passed,
    results,
  };
}
