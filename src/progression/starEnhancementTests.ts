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
  AWAKENING_BATCH_02,
  AWAKENING_BATCH_02_PVP_BALANCE_WATCHLIST,
  AWAKENING_BATCH_03,
  AWAKENING_BATCH_03_PVP_BALANCE_WATCHLIST,
  AWAKENING_BATCH_04,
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
  getAwakeningTargetSkillIds,
  getAwakeningTierStates,
  getNextStarEnhancementStep,
  getTotalStarEnhancementCost,
  isStarEnhancementEligibleRarity,
  previewStarEnhancement,
  resolveAwakeningParameters,
  resolveEligibleAwakeningAbilitiesForBattle,
} from './starEnhancement';
import type { AwakeningAbilityDefinition } from './starEnhancement';
import {
  BATCH_01_SKILL_IDS,
  BATCH_02_SKILL_IDS,
  BATCH_03_SKILL_IDS,
  BATCH_04_SKILL_IDS,
  COMBAT_RESOURCES,
  SKILL_BY_ID,
  STATUS_EFFECT_BY_ID,
} from '../skillDatabase';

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
  test('T34', 'Phase 03.5.3-C1–C4 registers 100 DEFINED abilities across all 20 Riders while battle hook returns []', () => {
    assertEqual(AWAKENING_REGISTRY.length, 100, 'Registry must contain exactly 100 combined definitions');
    assertEqual(AWAKENING_BATCH_01.length, 25, 'AWAKENING_BATCH_01 must contain 25 definitions');
    assertEqual(AWAKENING_BATCH_02.length, 25, 'AWAKENING_BATCH_02 must contain 25 definitions');
    assertEqual(AWAKENING_BATCH_03.length, 25, 'AWAKENING_BATCH_03 must contain 25 definitions');
    assertEqual(AWAKENING_BATCH_04.length, 25, 'AWAKENING_BATCH_04 must contain 25 definitions');

    const definedRiderIds = [
      'heisei_01_kuuga',
      'heisei_02_agito',
      'heisei_03_ryuki',
      'heisei_04_faiz',
      'heisei_05_blade',
      'heisei_06_hibiki',
      'heisei_07_kabuto',
      'heisei_08_den_o',
      'heisei_09_kiva',
      'heisei_10_decade',
      'heisei_11_w',
      'heisei_12_ooo',
      'heisei_13_fourze',
      'heisei_14_wizard',
      'heisei_15_gaim',
      'heisei_16_drive',
      'heisei_17_ghost',
      'heisei_18_ex_aid',
      'heisei_19_build',
      'heisei_20_zi_o',
    ];
    for (const riderId of definedRiderIds) {
      const tiers = getAwakeningTierStates(riderId, 5);
      assertEqual(tiers.length, 5, `${riderId} must expose 5 Awakening tiers`);
      for (const tier of tiers) {
        assert(tier.starRequirementMet, `${riderId} tier ${tier.requiredStar} starRequirementMet must be true at 5★`);
        assert(tier.definitionAvailable, `${riderId} tier ${tier.requiredStar} must have a definition`);
        assert(!tier.effectImplemented, `${riderId} tier ${tier.requiredStar} must NOT be implemented yet`);
        assertEqual(tier.statusLabel, AWAKENING_COMBAT_PENDING_LABEL, 'Defined status must be COMBAT IMPLEMENTATION PENDING');
      }
      assertEqual(
        resolveEligibleAwakeningAbilitiesForBattle(riderId, 5).length,
        0,
        `${riderId} battle hook must return [] until combat implementation phase`
      );
    }

    // Empty registry slots must still safely expose 5 COMING SOON tiers
    const comingSoonTiers = getAwakeningTierStates('heisei_20_zi_o', 5, []);
    assertEqual(comingSoonTiers.length, 5, 'Rider with empty registry must still expose 5 tier slots');
    for (const tier of comingSoonTiers) {
      assert(!tier.definitionAvailable, 'Empty registry must have no Awakening definition');
      assert(!tier.effectImplemented, 'Empty registry must have no implemented effect');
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

  // ---------------------------------------------------------------------------
  // 47-53: Phase 03.5.3-C2 Batch 02 Awakening Data Validation Suite
  // ---------------------------------------------------------------------------
  test('T47', 'Batch 02 has 25 unique declarative records (100 total with Batches 01+03+04) covering Stars 1–5', () => {
    assertEqual(AWAKENING_BATCH_02.length, 25, 'Exactly 25 Batch 02 definitions');
    assertEqual(AWAKENING_REGISTRY.length, 100, 'Exactly 100 combined definitions');

    const seenCombinedIds = new Set<string>();
    for (const def of AWAKENING_REGISTRY) {
      assert(!seenCombinedIds.has(def.awakeningId), `Duplicate awakeningId across registry: ${def.awakeningId}`);
      seenCombinedIds.add(def.awakeningId);
    }

    const countsByRider: Record<string, number[]> = {};
    for (const def of AWAKENING_BATCH_02) {
      assertEqual(def.implementationStatus, 'DEFINED', `${def.awakeningId} must be DEFINED`);
      assertEqual(def.awakeningRulesVersion, AWAKENING_RULES_VERSION, 'Rules version mismatch');
      assertEqual(def.awakeningTier, def.requiredStar, `${def.awakeningId} tier must match requiredStar`);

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
      'heisei_06_hibiki',
      'heisei_07_kabuto',
      'heisei_08_den_o',
      'heisei_09_kiva',
      'heisei_10_decade',
    ];
    assertEqual(Object.keys(countsByRider).length, 5, 'Exactly 5 Riders in Batch 02');
    for (const riderId of expectedRiders) {
      const stars = (countsByRider[riderId] ?? []).slice().sort((a, b) => a - b);
      assertEqual(stars.join(','), '1,2,3,4,5', `${riderId} must have exactly Stars 1,2,3,4,5`);
      assert(
        Boolean(AWAKENING_BATCH_02_PVP_BALANCE_WATCHLIST[riderId]?.length),
        `${riderId} must have PvP balance watchlist metadata`
      );
    }
  });

  test('T48', 'All Batch 02 collectibleId and target skill references (incl. multi-target Kiva 3★) resolve cleanly', () => {
    for (const def of AWAKENING_BATCH_02) {
      const rider = RIDER_BY_ID[def.collectibleId];
      assert(Boolean(rider), `Missing RIDER_BY_ID entry for ${def.collectibleId}`);
      const targetIds = getAwakeningTargetSkillIds(def);
      assert(targetIds.length >= 1, `${def.awakeningId} must reference at least one skill`);
      for (const skillId of targetIds) {
        const skill = SKILL_BY_ID[skillId];
        assert(Boolean(skill), `Missing SKILL_BY_ID entry for ${skillId}`);
        assertEqual(
          skill?.riderId,
          def.collectibleId,
          `Skill ${skillId} does not belong to ${def.collectibleId}`
        );
      }
    }

    const kiva3 = getAwakeningAbilitiesForRider('heisei_09_kiva').find((d) => d.requiredStar === 3);
    assert(Boolean(kiva3), 'Kiva 3★ definition missing');
    const kiva3Skills = getAwakeningTargetSkillIds(kiva3!);
    assertEqual(kiva3Skills.length, 2, 'Kiva Vampire’s Curse must reference 2 skills in one definition');
    assert(kiva3Skills.includes(BATCH_02_SKILL_IDS.kiva.activeSkill), 'Kiva 3★ must target Vampire Assault');
    assert(kiva3Skills.includes(BATCH_02_SKILL_IDS.kiva.passiveSkill), 'Kiva 3★ must target Fangire Blood');
  });

  test('T49', 'Every Batch 02 Rider unlocks 0/1/2/3/4/5 tiers cumulatively with 0 implemented combat effects', () => {
    const batch02Riders = [
      'heisei_06_hibiki',
      'heisei_07_kabuto',
      'heisei_08_den_o',
      'heisei_09_kiva',
      'heisei_10_decade',
    ];
    for (const riderId of batch02Riders) {
      for (let star = 0; star <= 5; star++) {
        const tiers = getAwakeningTierStates(riderId, star);
        assertEqual(tiers.filter((t) => t.starRequirementMet).length, star, `${riderId} at ${star}★ unlocked count`);
        assertEqual(tiers.filter((t) => t.effectImplemented).length, 0, `${riderId} at ${star}★ implemented count`);
        assertEqual(resolveEligibleAwakeningAbilitiesForBattle(riderId, star).length, 0, `${riderId} at ${star}★ battle hook`);
      }
    }
  });

  test('T50', 'Batch 02 resolved declarative values match exact specification for Hibiki, Kabuto, Den-O, Kiva, Decade', () => {
    const byKey = (riderId: string, star: number) => {
      const def = getAwakeningAbilitiesForRider(riderId).find((d) => d.requiredStar === star);
      assert(Boolean(def), `Missing Awakening for ${riderId} ${star}★`);
      return resolveAwakeningParameters(def!, 'pve').effectParameters;
    };

    // Hibiki
    assertEqual(byKey('heisei_06_hibiki', 1).scalingMultiplier, 1.15, 'Hibiki 1★ Basic 115% ATK');
    assertEqual(byKey('heisei_06_hibiki', 2).healMaxHpPercent, 18, 'Hibiki 2★ Heal 18% Max HP');
    assertEqual(byKey('heisei_06_hibiki', 3).healingBonusPoints, 25, 'Hibiki 3★ +25 pp Healing Bonus');
    assertEqual(byKey('heisei_06_hibiki', 4).defBonusPercent, 30, 'Hibiki 4★ +30% team DEF');
    assertEqual(byKey('heisei_06_hibiki', 5).additionalLowHpHealMaxHpPercent, 5, 'Hibiki 5★ +5% low-HP bonus');
    assertEqual(byKey('heisei_06_hibiki', 5).totalLowHpBaseHealMaxHpPercent, 23, 'Hibiki 5★ 23% total low-HP heal');

    // Kabuto
    assertEqual(byKey('heisei_07_kabuto', 1).scalingMultiplier, 1.1, 'Kabuto 1★ Basic 110% ATK');
    assertEqual(byKey('heisei_07_kabuto', 2).spdBonusPercent, 40, 'Kabuto 2★ SPD bonus unchanged 40%');
    assertEqual(byKey('heisei_07_kabuto', 2).durationSeconds, 10, 'Kabuto 2★ Clock Up 10s duration');
    assertEqual(byKey('heisei_07_kabuto', 3).conditionalDamageBonusPercent, 25, 'Kabuto 3★ 25% vs slower');
    assertEqual(byKey('heisei_07_kabuto', 4).actionAdvancePercent, 35, 'Kabuto 4★ 35% Action Advance');
    assertEqual(byKey('heisei_07_kabuto', 4).actionAdvanceFraction, 0.35, 'Kabuto 4★ 0.35 Action Advance');
    assertEqual(byKey('heisei_07_kabuto', 5).directDamageBonusPercent, 10, 'Kabuto 5★ +10% Direct DMG during Clock Up');

    // Den-O
    assertEqual(byKey('heisei_08_den_o', 1).scalingMultiplier, 1.1, 'Den-O 1★ Basic 110% ATK');
    assertEqual(byKey('heisei_08_den_o', 2).atkBonusPercent, 30, 'Den-O 2★ +30% team ATK');
    assertEqual(byKey('heisei_08_den_o', 3).durationSeconds, 12, 'Den-O 3★ 12s ATK buff duration');
    assertEqual(byKey('heisei_08_den_o', 4).bonusCritRatePoints, 25, 'Den-O 4★ +25 pp team CRIT Rate');
    assertEqual(byKey('heisei_08_den_o', 5).damageDealtBonusPercent, 15, 'Den-O 5★ +15% team DMG Dealt aura');

    // Kiva
    assertEqual(byKey('heisei_09_kiva', 1).scalingMultiplier, 1.15, 'Kiva 1★ Basic 115% ATK');
    assertEqual(byKey('heisei_09_kiva', 2).activationProbability, 65, 'Kiva 2★ 65% Bleed chance');
    assertEqual(byKey('heisei_09_kiva', 3).durationSeconds, 12, 'Kiva 3★ 12s Bleed duration');
    assertEqual(byKey('heisei_09_kiva', 3).stackLimit, 5, 'Kiva 3★ max stacks unchanged 5');
    assertEqual(byKey('heisei_09_kiva', 4).perStackBonusFactor, 0.1, 'Kiva 4★ +10%/stack');
    assertEqual(byKey('heisei_09_kiva', 4).maxStackPercentAt5, 630, 'Kiva 4★ 630% ATK at 5 stacks');
    assertEqual(byKey('heisei_09_kiva', 5).directDamageBonusPercent, 15, 'Kiva 5★ +15% conditional bonus');
    assertEqual(byKey('heisei_09_kiva', 5).equivalentPercentAt5Stacks, 724.5, 'Kiva 5★ 724.5% isolated max coeff');

    // Decade
    assertEqual(byKey('heisei_10_decade', 1).scalingMultiplier, 1.1, 'Decade 1★ Basic 110% ATK');
    assertEqual(byKey('heisei_10_decade', 2).scalingMultiplier, 3.0, 'Decade 2★ Active 300% ATK');
    assertEqual(byKey('heisei_10_decade', 3).stackLimit, 4, 'Decade 3★ max 4 combat Rider Card stacks');
    assertEqual(byKey('heisei_10_decade', 4).defIgnorePercent, 35, 'Decade 4★ 35% DEF pen');
    assertEqual(byKey('heisei_10_decade', 4).perStackBonusFactor, 0.1, 'Decade 4★ +10%/stack unchanged');
    assertEqual(byKey('heisei_10_decade', 4).maxStackPercentAt4, 770, 'Decade 4★ 770% ATK at 4 stacks');
    assertEqual(byKey('heisei_10_decade', 5).directDamageBonusPercent, 15, 'Decade 5★ +15% conditional bonus');
    assertEqual(byKey('heisei_10_decade', 5).equivalentPercentAt4Stacks, 885.5, 'Decade 5★ 885.5% isolated max coeff');
  });

  test('T51', 'Batch 02 PvP parameter overrides resolve cleanly without mutation or duplication', () => {
    const decadeUltDef = getAwakeningAbilitiesForRider('heisei_10_decade').find((d) => d.requiredStar === 4)!;
    const defaultRes = resolveAwakeningParameters(decadeUltDef, 'pvp');
    assertEqual(defaultRes.overrideApplied, false, 'Batch 02 ships with zero active PvP overrides');
    assertEqual(defaultRes.effectParameters.defIgnorePercent, 35, 'PvP inherits default 35% DEF pen');

    const isolatedOverride: AwakeningAbilityDefinition = {
      ...decadeUltDef,
      optionalModeOverrides: {
        fair_arena: {
          effectParameters: {
            defIgnorePercent: 25,
          },
        },
      },
    };
    const fairRes = resolveAwakeningParameters(isolatedOverride, 'fair_arena');
    assertEqual(fairRes.overrideApplied, true, 'Fair Arena override applied');
    assertEqual(fairRes.effectParameters.defIgnorePercent, 25, 'Override replaces key without stacking');
    assertEqual(fairRes.effectParameters.baseScalingMultiplier, 5.5, 'Unoverridden keys inherited');
    assertEqual(decadeUltDef.effectParameters?.defIgnorePercent, 35, 'Base Batch 02 record unmutated');
  });

  test('T52', 'Original Batch 02 SKILL_DATABASE, global BLEED duration, and DECADE_RIDER_CARD remain untouched', () => {
    assertEqual(SKILL_BY_ID[BATCH_02_SKILL_IDS.hibiki.basicAttack]?.effects[0]?.scalingMultiplier, 1.0, 'Hibiki Basic base 1.0');
    assertEqual(SKILL_BY_ID[BATCH_02_SKILL_IDS.hibiki.activeSkill]?.effects[0]?.scalingMultiplier, 0.15, 'Hibiki Active heal base 0.15');
    assertEqual(SKILL_BY_ID[BATCH_02_SKILL_IDS.hibiki.passiveSkill]?.effects[0]?.healingBonusPoints, 20, 'Hibiki Passive base +20 pp');
    assertEqual(SKILL_BY_ID[BATCH_02_SKILL_IDS.hibiki.ultimateSkill]?.effects[1]?.flatValue, 25, 'Hibiki Ult DEF base 25%');

    assertEqual(SKILL_BY_ID[BATCH_02_SKILL_IDS.kabuto.basicAttack]?.effects[0]?.scalingMultiplier, 1.0, 'Kabuto Basic base 1.0');
    assertEqual(SKILL_BY_ID[BATCH_02_SKILL_IDS.kabuto.activeSkill]?.effects[1]?.durationSeconds, 8, 'Kabuto Clock Up base 8s');
    assertEqual(SKILL_BY_ID[BATCH_02_SKILL_IDS.kabuto.activeSkill]?.effects[1]?.flatValue, 40, 'Kabuto Clock Up base +40% SPD');
    assertEqual(SKILL_BY_ID[BATCH_02_SKILL_IDS.kabuto.ultimateSkill]?.effects[1]?.actionAdvanceFraction, 0.3, 'Kabuto Ult AA base 0.3');

    assertEqual(SKILL_BY_ID[BATCH_02_SKILL_IDS.denO.basicAttack]?.effects[0]?.scalingMultiplier, 1.0, 'Den-O Basic base 1.0');
    assertEqual(SKILL_BY_ID[BATCH_02_SKILL_IDS.denO.activeSkill]?.effects[0]?.flatValue, 25, 'Den-O Active ATK base 25%');
    assertEqual(SKILL_BY_ID[BATCH_02_SKILL_IDS.denO.activeSkill]?.effects[0]?.durationSeconds, 10, 'Den-O Active duration base 10s');
    assertEqual(SKILL_BY_ID[BATCH_02_SKILL_IDS.denO.ultimateSkill]?.effects[1]?.bonusCritRatePoints, 20, 'Den-O Ult CRIT Rate base +20 pp');
    assertEqual(SKILL_BY_ID[BATCH_02_SKILL_IDS.denO.passiveSkill]?.effects[0]?.damageDealtBonusPoints, 10, 'Den-O Aura base 10%');

    assertEqual(SKILL_BY_ID[BATCH_02_SKILL_IDS.kiva.basicAttack]?.effects[0]?.scalingMultiplier, 1.0, 'Kiva Basic base 1.0');
    assertEqual(SKILL_BY_ID[BATCH_02_SKILL_IDS.kiva.passiveSkill]?.effects[0]?.activationProbability, 50, 'Kiva Passive Bleed base 50%');
    assertEqual(SKILL_BY_ID[BATCH_02_SKILL_IDS.kiva.ultimateSkill]?.effects[0]?.perStackBonusFactor, 0.08, 'Kiva Ult Bleed bonus base 0.08');
    assertEqual(STATUS_EFFECT_BY_ID.BLEED.duration, 10, 'Global BLEED duration stays 10s');
    assertEqual(STATUS_EFFECT_BY_ID.BLEED.stackLimit, 5, 'Global BLEED max stacks stays 5');

    assertEqual(SKILL_BY_ID[BATCH_02_SKILL_IDS.decade.basicAttack]?.effects[0]?.scalingMultiplier, 1.0, 'Decade Basic base 1.0');
    assertEqual(SKILL_BY_ID[BATCH_02_SKILL_IDS.decade.activeSkill]?.effects[0]?.scalingMultiplier, 2.8, 'Decade Active base 2.8');
    assertEqual(SKILL_BY_ID[BATCH_02_SKILL_IDS.decade.activeSkill]?.effects[0]?.attributeResolution?.mode, 'ADVANTAGE_AGAINST_LOCKED_TARGET', 'Decade adaptive attribute preserved');
    assertEqual(SKILL_BY_ID[BATCH_02_SKILL_IDS.decade.ultimateSkill]?.effects[0]?.defIgnorePercent, 30, 'Decade Ult DEF pen base 30%');
    assertEqual(COMBAT_RESOURCES.DECADE_RIDER_CARD.maxValue, 3, 'Combat Rider Card base max stays 3');
    assertEqual(COMBAT_RESOURCES.DECADE_RIDER_CARD.persistentInPlayerSave, false, 'Combat Rider Card never persisted in save');
  });

  // ---------------------------------------------------------------------------
  // 54-60: Phase 03.5.3-C3 Batch 03 Awakening Data Validation Suite
  // ---------------------------------------------------------------------------
  test('T54', 'Batch 03 has 25 unique declarative records (100 total with Batch 04) covering Stars 1–5 with watchlist metadata', () => {
    assertEqual(AWAKENING_BATCH_03.length, 25, 'Exactly 25 Batch 03 definitions');
    assertEqual(AWAKENING_REGISTRY.length, 100, 'Exactly 100 combined definitions');

    const seenCombinedIds = new Set<string>();
    for (const def of AWAKENING_REGISTRY) {
      assert(!seenCombinedIds.has(def.awakeningId), `Duplicate awakeningId across registry: ${def.awakeningId}`);
      seenCombinedIds.add(def.awakeningId);
    }

    const countsByRider: Record<string, number[]> = {};
    for (const def of AWAKENING_BATCH_03) {
      assertEqual(def.implementationStatus, 'DEFINED', `${def.awakeningId} must be DEFINED (pending combat execution)`);
      assertEqual(def.awakeningRulesVersion, AWAKENING_RULES_VERSION, 'Rules version mismatch');
      assertEqual(def.awakeningTier, def.requiredStar, `${def.awakeningId} tier must match requiredStar`);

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
      'heisei_11_w',
      'heisei_12_ooo',
      'heisei_13_fourze',
      'heisei_14_wizard',
      'heisei_15_gaim',
    ];
    assertEqual(Object.keys(countsByRider).length, 5, 'Exactly 5 Riders in Batch 03');
    for (const riderId of expectedRiders) {
      const stars = (countsByRider[riderId] ?? []).slice().sort((a, b) => a - b);
      assertEqual(stars.join(','), '1,2,3,4,5', `${riderId} must have exactly Stars 1,2,3,4,5`);
      assert(
        Boolean(AWAKENING_BATCH_03_PVP_BALANCE_WATCHLIST[riderId]?.length),
        `${riderId} must have PvP balance watchlist metadata`
      );
      const tiers = getAwakeningTierStates(riderId, 5);
      for (const tier of tiers) {
        assert(tier.definitionAvailable, `${riderId} tier ${tier.requiredStar} must have a definition`);
        assert(!tier.effectImplemented, `${riderId} tier ${tier.requiredStar} must NOT be implemented`);
        assertEqual(tier.statusLabel, AWAKENING_COMBAT_PENDING_LABEL, 'Defined status must be COMBAT IMPLEMENTATION PENDING');
      }
      for (let star = 0; star <= 5; star++) {
        const starTiers = getAwakeningTierStates(riderId, star);
        assertEqual(starTiers.filter((t) => t.starRequirementMet).length, star, `${riderId} at ${star}★ unlocked count`);
        assertEqual(
          resolveEligibleAwakeningAbilitiesForBattle(riderId, star).length,
          0,
          `${riderId} at ${star}★ battle hook must return []`
        );
      }
    }
  });

  test('T55', 'All Batch 03 collectibleId and target skill references resolve to the owning Rider', () => {
    for (const def of AWAKENING_BATCH_03) {
      const rider = RIDER_BY_ID[def.collectibleId];
      assert(Boolean(rider), `Missing RIDER_BY_ID entry for ${def.collectibleId}`);
      const targetIds = getAwakeningTargetSkillIds(def);
      assert(targetIds.length >= 1, `${def.awakeningId} must reference at least one skill`);
      for (const skillId of targetIds) {
        const skill = SKILL_BY_ID[skillId];
        assert(Boolean(skill), `Missing SKILL_BY_ID entry for ${skillId}`);
        assertEqual(skill?.riderId, def.collectibleId, `Skill ${skillId} does not belong to ${def.collectibleId}`);
      }
    }
  });

  test('T56', 'Batch 03 resolved declarative values match exact specification (W, OOO)', () => {
    const byKey = (riderId: string, star: number) => {
      const def = getAwakeningAbilitiesForRider(riderId).find((d) => d.requiredStar === star);
      assert(Boolean(def), `Missing Awakening for ${riderId} ${star}★`);
      return resolveAwakeningParameters(def!, 'pve').effectParameters;
    };

    // W (Section D)
    assertEqual(byKey('heisei_11_w', 1).scalingMultiplier, 1.1, 'W 1★ Basic 110% ATK');
    assertEqual(byKey('heisei_11_w', 2).spdBonusPercent, 25, 'W 2★ SPD bonus unchanged 25%');
    assertEqual(byKey('heisei_11_w', 2).durationSeconds, 10, 'W 2★ buff duration 10s');
    assertEqual(byKey('heisei_11_w', 3).effectHitRateBonusPoints, 25, 'W 3★ EHR aura +25 pp');
    assertEqual(byKey('heisei_11_w', 3).originalEffectHitRateBonusPoints, 20, 'W 3★ replaces original +20 pp');
    assertEqual(byKey('heisei_11_w', 4).defReductionPercent, 35, 'W 4★ 35% DEF reduction');
    assertEqual(byKey('heisei_11_w', 5).atkBonusPercent, 10, 'W 5★ +10% ATK via Cyclone Acceleration');

    // OOO (Section D)
    assertEqual(byKey('heisei_12_ooo', 1).scalingMultiplier, 1.1, 'OOO 1★ Basic 110% ATK');
    assertEqual(byKey('heisei_12_ooo', 2).perHitScalingMultiplier, 1.0, 'OOO 2★ 3 × 100% ATK');
    assertEqual(byKey('heisei_12_ooo', 2).totalIsolatedPercent, 300, 'OOO 2★ 300% isolated total');
    assertEqual(byKey('heisei_12_ooo', 3).stackLimit, 4, 'OOO 3★ max 4 Core Medal stacks');
    assertEqual(byKey('heisei_12_ooo', 4).critDmgPointsPerStack, 20, 'OOO 4★ +20 pp CRIT DMG/stack');
    assertEqual(byKey('heisei_12_ooo', 4).maxStackCritDmgPointsAt4, 80, 'OOO 4★ +80 pp at 4 stacks');
    assertEqual(byKey('heisei_12_ooo', 4).isolatedResolvedCritDmgPercentAt4, 240, 'OOO 4★ resolved CRIT DMG 240%');
    assertEqual(byKey('heisei_12_ooo', 5).bonusCritRatePoints, 25, 'OOO 5★ +25 pp max-stack CRIT Rate');
    assertEqual(byKey('heisei_12_ooo', 5).isolatedResolvedCritRatePercentAt4Stacks, 40, 'OOO 5★ resolved CRIT Rate 40%');
    assertEqual(byKey('heisei_12_ooo', 5).isolatedCriticalPercentAt4Stacks, 1080, 'OOO 5★ isolated critical 1080% ATK');
  });

  test('T57', 'Batch 03 resolved declarative values match exact specification (Fourze, Wizard, Gaim)', () => {
    const byKey = (riderId: string, star: number) => {
      const def = getAwakeningAbilitiesForRider(riderId).find((d) => d.requiredStar === star);
      assert(Boolean(def), `Missing Awakening for ${riderId} ${star}★`);
      return resolveAwakeningParameters(def!, 'pve').effectParameters;
    };

    // Fourze (Section E)
    assertEqual(byKey('heisei_13_fourze', 1).scalingMultiplier, 1.15, 'Fourze 1★ Basic 115% ATK');
    assertEqual(byKey('heisei_13_fourze', 2).shieldMaxHpPercent, 18, 'Fourze 2★ 18% Max HP shield');
    assertEqual(byKey('heisei_13_fourze', 2).scalingSource, 'CASTER_MAX_HP', 'Fourze 2★ shield sourced from Fourze Max HP');
    assertEqual(byKey('heisei_13_fourze', 3).durationSeconds, 10, 'Fourze 3★ shield duration 10s');
    assertEqual(byKey('heisei_13_fourze', 4).scalingMultiplier, 4.0, 'Fourze 4★ 400% DEF');
    assertEqual(byKey('heisei_13_fourze', 4).scalingStat, 'DEF', 'Fourze 4★ DEF-scaling');
    assertEqual(byKey('heisei_13_fourze', 5).defBonusPercent, 20, 'Fourze 5★ +20% team DEF aura');

    // Wizard (Section F)
    assertEqual(byKey('heisei_14_wizard', 1).scalingMultiplier, 1.1, 'Wizard 1★ Basic 110% ATK');
    assertEqual(byKey('heisei_14_wizard', 2).healMaxHpPercent, 15, 'Wizard 2★ heal 15% Max HP');
    assertEqual(byKey('heisei_14_wizard', 2).scalingSource, 'CASTER_MAX_HP', 'Wizard 2★ heal sourced from Wizard Max HP');
    assertEqual(byKey('heisei_14_wizard', 3).effectResistanceBonusPoints, 35, 'Wizard 3★ Effect Resistance +35 pp');
    assertEqual(byKey('heisei_14_wizard', 4).cleanseLimitPerAlly, 2, 'Wizard 4★ max 2 cleansed debuffs');
    assertEqual(byKey('heisei_14_wizard', 5).recoveryMaxHpPercent, 25, 'Wizard 5★ recovery 25% recipient Max HP');
    assertEqual(byKey('heisei_14_wizard', 5).scalingSource, 'RECIPIENT_MAX_HP', 'Wizard 5★ recovery uses recipient Max HP');

    const wiz5 = getAwakeningAbilitiesForRider('heisei_14_wizard').find((d) => d.requiredStar === 5)!;
    assertEqual(
      wiz5.conditionParameters?.maxActivationsPerTeamPerBattle,
      1,
      'Wizard Death Prevention allowance stays 1 per team per battle'
    );

    // Gaim (Section G)
    assertEqual(byKey('heisei_15_gaim', 1).scalingMultiplier, 1.1, 'Gaim 1★ Basic 110% ATK');
    assertEqual(byKey('heisei_15_gaim', 2).defBonusPercent, 40, 'Gaim 2★ +40% self DEF');
    assertEqual(byKey('heisei_15_gaim', 3).blockRateBonusPoints, 30, 'Gaim 3★ +30 pp Block Rate');
    assertEqual(byKey('heisei_15_gaim', 4).stackLimit, 6, 'Gaim 4★ max 6 Armor stacks');
    assertEqual(byKey('heisei_15_gaim', 4).maxDefBonusPercent, 30, 'Gaim 4★ max +30% passive DEF');
    assertEqual(byKey('heisei_15_gaim', 5).directDamageBonusPercent, 15, 'Gaim 5★ +15% conditional bonus');
    assertEqual(byKey('heisei_15_gaim', 5).combinedMaxPercentAt6Stacks, 460, 'Gaim 5★ 460% isolated max coefficient');
  });

  test('T58', 'Original Batch 03 SKILL_DATABASE values and combat resources remain untouched by Awakening data', () => {
    assertEqual(SKILL_BY_ID[BATCH_03_SKILL_IDS.w.basicAttack]?.effects[0]?.scalingMultiplier, 1.0, 'W Basic base 1.0');
    assertEqual(SKILL_BY_ID[BATCH_03_SKILL_IDS.w.activeSkill]?.effects[0]?.flatValue, 25, 'W Active SPD buff base +25%');
    assertEqual(SKILL_BY_ID[BATCH_03_SKILL_IDS.w.activeSkill]?.effects[0]?.durationSeconds, 8, 'W Active SPD buff base 8s');
    assertEqual(SKILL_BY_ID[BATCH_03_SKILL_IDS.w.passiveSkill]?.effects[0]?.effectHitRateBonusPoints, 20, 'W Gaia Library base +20 pp');
    assertEqual(SKILL_BY_ID[BATCH_03_SKILL_IDS.w.ultimateSkill]?.effects[1]?.flatValue, 30, 'W Ult DEF reduction base 30%');

    assertEqual(SKILL_BY_ID[BATCH_03_SKILL_IDS.ooo.basicAttack]?.effects[0]?.scalingMultiplier, 1.0, 'OOO Basic base 1.0');
    assertEqual(SKILL_BY_ID[BATCH_03_SKILL_IDS.ooo.ultimateSkill]?.effects[0]?.scalingMultiplier, 4.5, 'OOO Ult base 450% ATK');
    assertEqual(COMBAT_RESOURCES.OOO_CORE_MEDAL.maxValue, 3, 'OOO Core Medal base max stays 3');
    assertEqual(COMBAT_RESOURCES.OOO_CORE_MEDAL.persistentInPlayerSave, false, 'Core Medals never persisted in save');

    assertEqual(SKILL_BY_ID[BATCH_03_SKILL_IDS.fourze.basicAttack]?.effects[0]?.scalingMultiplier, 1.0, 'Fourze Basic base 1.0');
    assertEqual(SKILL_BY_ID[BATCH_03_SKILL_IDS.fourze.activeSkill]?.effects[0]?.scalingMultiplier, 0.15, 'Fourze shield base 0.15');

    assertEqual(SKILL_BY_ID[BATCH_03_SKILL_IDS.wizard.activeSkill]?.effects[0]?.scalingMultiplier, 0.12, 'Wizard heal base 0.12');
    assertEqual(SKILL_BY_ID[BATCH_03_SKILL_IDS.wizard.ultimateSkill]?.effects[1]?.effectResistanceBonusPoints, 30, 'Wizard Effect Resistance base +30 pp');

    assertEqual(SKILL_BY_ID[BATCH_03_SKILL_IDS.gaim.basicAttack]?.effects[0]?.scalingMultiplier, 1.0, 'Gaim Basic base 1.0');
    assertEqual(COMBAT_RESOURCES.GAIM_ARMOR_STACK.maxValue, 5, 'Gaim Armor base max stays 5');
    assertEqual(COMBAT_RESOURCES.GAIM_ARMOR_STACK.persistentInPlayerSave, false, 'Armor stacks never persisted in save');
  });

  test('T59', 'Batch 03 mode overrides remain representable and resolve without mutation or duplication', () => {
    const wizardHealDef = getAwakeningAbilitiesForRider('heisei_14_wizard').find((d) => d.requiredStar === 2)!;
    const defaultRes = resolveAwakeningParameters(wizardHealDef, 'pvp');
    assertEqual(defaultRes.overrideApplied, false, 'Batch 03 ships with zero active mode overrides');
    assertEqual(defaultRes.effectParameters.healMaxHpPercent, 15, 'PvP inherits default 15% heal');

    const isolatedOverride: AwakeningAbilityDefinition = {
      ...wizardHealDef,
      optionalModeOverrides: {
        fair_arena: {
          effectParameters: {
            healMaxHpPercent: 12,
          },
        },
      },
    };
    const fairRes = resolveAwakeningParameters(isolatedOverride, 'fair_arena');
    assertEqual(fairRes.overrideApplied, true, 'Fair Arena override applied');
    assertEqual(fairRes.effectParameters.healMaxHpPercent, 12, 'Override replaces key without stacking');
    assertEqual(fairRes.effectParameters.scalingMultiplier, 0.15, 'Unoverridden keys inherited');
    assertEqual(wizardHealDef.effectParameters?.healMaxHpPercent, 15, 'Base Batch 03 record unmutated');
    assertEqual(
      wizardHealDef.optionalModeOverrides,
      undefined,
      'Batch 03 records ship without stored overrides (no duplicated mode values)'
    );
  });

  test('T60', 'Batch 03 temporary combat resources stay isolated from persistent progression', () => {
    assertEqual(COMBAT_RESOURCES.OOO_CORE_MEDAL.persistentBetweenBattles, false, 'Core Medals reset per battle');
    assertEqual(COMBAT_RESOURCES.OOO_CORE_MEDAL.resetOnNewBattle, true, 'Core Medals reset on new battle');
    assertEqual(COMBAT_RESOURCES.GAIM_ARMOR_STACK.persistentBetweenBattles, false, 'Armor stacks reset per battle');
    assertEqual(COMBAT_RESOURCES.GAIM_ARMOR_STACK.resetOnNewBattle, true, 'Armor stacks reset on new battle');
    // Wizard Death Prevention allowance is battle state, not a persistent resource or inventory item
    assert(!('WIZARD_DEATH_PREVENTION' in COMBAT_RESOURCES), 'Death Prevention allowance must not be a persistent resource');
  });

  // ---------------------------------------------------------------------------
  // 61-68: Phase 03.5.3-C4 Complete Batch 04 & Full 100-Record Database Audit
  // ---------------------------------------------------------------------------
  test('T61', 'Batch 04 has 25 unique declarative records (Drive, Ghost, Ex-Aid, Build, Zi-O) with valid skill links', () => {
    assertEqual(AWAKENING_BATCH_04.length, 25, 'Exactly 25 Batch 04 definitions');
    assertEqual(AWAKENING_REGISTRY.length, 100, 'Exactly 100 combined definitions');

    const seenCombinedIds = new Set<string>();
    for (const def of AWAKENING_REGISTRY) {
      assert(!seenCombinedIds.has(def.awakeningId), `Duplicate awakeningId across registry: ${def.awakeningId}`);
      seenCombinedIds.add(def.awakeningId);
    }

    const byRider: Record<string, number[]> = {};
    for (const def of AWAKENING_BATCH_04) {
      assertEqual(def.implementationStatus, 'DEFINED', `${def.awakeningId} must be DEFINED`);
      assertEqual(def.awakeningRulesVersion, AWAKENING_RULES_VERSION, 'Rules version mismatch');
      assertEqual(def.awakeningTier, def.requiredStar, `${def.awakeningId} tier must match requiredStar`);
      assertEqual(def.optionalModeOverrides, undefined, `${def.awakeningId} must have no active mode overrides`);

      for (const value of Object.values(def)) {
        assert(typeof value !== 'function', `${def.awakeningId} must not contain functions`);
      }

      const targetIds = getAwakeningTargetSkillIds(def);
      assert(targetIds.length >= 1, `${def.awakeningId} must target at least one skill`);
      for (const skillId of targetIds) {
        const skill = SKILL_BY_ID[skillId];
        assert(Boolean(skill), `${def.awakeningId} references unknown skillId: ${skillId}`);
        assertEqual(skill.riderId, def.collectibleId, `${def.awakeningId} skill owner mismatch`);
      }

      if (!byRider[def.collectibleId]) {
        byRider[def.collectibleId] = [];
      }
      byRider[def.collectibleId].push(def.requiredStar);
    }

    assertEqual(Object.keys(byRider).length, 5, 'Batch 04 must cover Drive, Ghost, Ex-Aid, Build, and Zi-O');
    assertEqual(byRider.heisei_16_drive.sort().join(','), '1,2,3,4,5', 'Drive must have Stars 1-5');
    assertEqual(byRider.heisei_17_ghost.sort().join(','), '1,2,3,4,5', 'Ghost must have Stars 1-5');
    assertEqual(byRider.heisei_18_ex_aid.sort().join(','), '1,2,3,4,5', 'Ex-Aid must have Stars 1-5');
    assertEqual(byRider.heisei_19_build.sort().join(','), '1,2,3,4,5', 'Build must have Stars 1-5');
    assertEqual(byRider.heisei_20_zi_o.sort().join(','), '1,2,3,4,5', 'Zi-O must have Stars 1-5');
  });

  test('T62', 'Drive and Ghost Awakening parameter values match specification', () => {
    const byKey = (riderId: string, star: number) =>
      getAwakeningAbilitiesForRider(riderId).find((d) => d.requiredStar === star)?.effectParameters ?? {};

    assertEqual(byKey('heisei_16_drive', 1).scalingMultiplier, 1.1, 'Drive 1★ 110% ATK');
    assertEqual(byKey('heisei_16_drive', 2).spdReductionPercent, 35, 'Drive 2★ -35% SPD');
    assertEqual(byKey('heisei_16_drive', 2).durationSeconds, 8, 'Drive 2★ 8s duration');
    assertEqual(byKey('heisei_16_drive', 3).stackLimit, 6, 'Drive 3★ max 6 Gear Stacks');
    assertEqual(byKey('heisei_16_drive', 3).maxSpdBonusPercent, 30, 'Drive 3★ +30% max SPD');
    assertEqual(byKey('heisei_16_drive', 4).conditionalDamageBonusPercent, 35, 'Drive 4★ +35% vs SLOW');
    assertEqual(byKey('heisei_16_drive', 4).conditionalMultiplierPercent, 648, 'Drive 4★ 648% ATK');
    assertEqual(byKey('heisei_16_drive', 5).directDamageBonusPercent, 10, 'Drive 5★ +10% direct DMG');
    assertEqual(byKey('heisei_16_drive', 5).maxConditionalUltimatePercent, 712.8, 'Drive 5★ 712.8% Ult');

    assertEqual(byKey('heisei_17_ghost', 1).scalingMultiplier, 1.1, 'Ghost 1★ 110% ATK');
    assertEqual(byKey('heisei_17_ghost', 2).healMaxHpPercent, 15, 'Ghost 2★ 15% Max HP heal');
    assertEqual(byKey('heisei_17_ghost', 3).effectResistanceBonusPoints, 25, 'Ghost 3★ +25 pp ERES');
    assertEqual(byKey('heisei_17_ghost', 3).durationSeconds, 8, 'Ghost 3★ 8s duration');
    assertEqual(byKey('heisei_17_ghost', 4).healMaxHpPercent, 25, 'Ghost 4★ 25% Max HP heal');
    assertEqual(byKey('heisei_17_ghost', 5).reviveMaxHpPercent, 45, 'Ghost 5★ 45% Max HP self-revive');
  });

  test('T63', 'Original Drive and Ghost SKILL_DATABASE values and DRIVE_GEAR_STACK remain immutable', () => {
    assertEqual(SKILL_BY_ID[BATCH_04_SKILL_IDS.drive.basicAttack]?.effects[0]?.scalingMultiplier, 1.0, 'Drive Basic base 1.0');
    assertEqual(SKILL_BY_ID[BATCH_04_SKILL_IDS.drive.activeSkill]?.effects[1]?.flatValue, 30, 'Drive Active SLOW base 30%');
    assertEqual(SKILL_BY_ID[BATCH_04_SKILL_IDS.drive.activeSkill]?.effects[1]?.durationSeconds, 8, 'Drive Active SLOW base 8s');
    assertEqual(SKILL_BY_ID[BATCH_04_SKILL_IDS.drive.ultimateSkill]?.effects[0]?.scalingMultiplier, 4.8, 'Drive Ult base 480% ATK');
    assertEqual(COMBAT_RESOURCES.DRIVE_GEAR_STACK.maxValue, 5, 'Drive Gear Stack base max stays 5');
    assertEqual(COMBAT_RESOURCES.DRIVE_GEAR_STACK.persistentInPlayerSave, false, 'Gear Stacks never persisted in save');

    assertEqual(SKILL_BY_ID[BATCH_04_SKILL_IDS.ghost.basicAttack]?.effects[0]?.scalingMultiplier, 1.0, 'Ghost Basic base 1.0');
    assertEqual(SKILL_BY_ID[BATCH_04_SKILL_IDS.ghost.activeSkill]?.effects[0]?.scalingMultiplier, 0.12, 'Ghost Active heal base 0.12');
    assertEqual(SKILL_BY_ID[BATCH_04_SKILL_IDS.ghost.activeSkill]?.effects[1]?.effectResistanceBonusPoints, 20, 'Ghost Active ERES base +20 pp');
    assertEqual(SKILL_BY_ID[BATCH_04_SKILL_IDS.ghost.ultimateSkill]?.effects[1]?.scalingMultiplier, 0.2, 'Ghost Ult heal base 0.20');
    assertEqual(SKILL_BY_ID[BATCH_04_SKILL_IDS.ghost.passiveSkill]?.effects[0]?.scalingMultiplier, 0.3, 'Ghost Passive revive base 0.30');
  });

  test('T64', 'Ex-Aid and Build Awakening parameter values match specification', () => {
    const byKey = (riderId: string, star: number) =>
      getAwakeningAbilitiesForRider(riderId).find((d) => d.requiredStar === star)?.effectParameters ?? {};

    assertEqual(byKey('heisei_18_ex_aid', 1).scalingMultiplier, 1.1, 'Ex-Aid 1★ 110% ATK');
    assertEqual(byKey('heisei_18_ex_aid', 2).healMaxHpPercent, 22, 'Ex-Aid 2★ 22% Max HP heal');
    assertEqual(byKey('heisei_18_ex_aid', 3).healingBonusPoints, 20, 'Ex-Aid 3★ +20 pp Healing Bonus');
    assertEqual(byKey('heisei_18_ex_aid', 4).scalingMultiplier, 4.6, 'Ex-Aid 4★ 460% ATK');
    assertEqual(byKey('heisei_18_ex_aid', 5).cooldownReductionSeconds, 7, 'Ex-Aid 5★ -7s Active CD');

    assertEqual(byKey('heisei_19_build', 1).scalingMultiplier, 1.1, 'Build 1★ 110% ATK');
    assertEqual(byKey('heisei_19_build', 2).shieldMaxHpPercent, 30, 'Build 2★ 30% self-shield');
    assertEqual(byKey('heisei_19_build', 2).durationSeconds, 10, 'Build 2★ 10s shield duration');
    assertEqual(byKey('heisei_19_build', 3).stackLimit, 6, 'Build 3★ max 6 Analysis Stacks');
    assertEqual(byKey('heisei_19_build', 3).maxDamageReductionPercent, 24, 'Build 3★ 24% max DR');
    assertEqual(byKey('heisei_19_build', 4).scalingMultiplier, 4.5, 'Build 4★ 450% DEF');
    assertEqual(byKey('heisei_19_build', 5).shieldMultiplier, 1.2, 'Build 5★ ×1.20 shield multiplier');
    assertEqual(byKey('heisei_19_build', 5).tankDefenseSelfShieldPercentAt6Stacks, 36, 'Build 5★ 36% self-shield');
    assertEqual(byKey('heisei_19_build', 5).vortexFinishTeamShieldPercentAt6Stacks, 12, 'Build 5★ 12% team shield');
  });

  test('T65', 'Original Ex-Aid and Build SKILL_DATABASE values and BUILD_ANALYSIS_STACK remain immutable', () => {
    assertEqual(SKILL_BY_ID[BATCH_04_SKILL_IDS.exAid.basicAttack]?.effects[0]?.scalingMultiplier, 1.0, 'Ex-Aid Basic base 1.0');
    assertEqual(SKILL_BY_ID[BATCH_04_SKILL_IDS.exAid.activeSkill]?.effects[0]?.scalingMultiplier, 0.18, 'Ex-Aid Active heal base 0.18');
    assertEqual(SKILL_BY_ID[BATCH_04_SKILL_IDS.exAid.passiveSkill]?.effects[0]?.healingBonusPoints, 15, 'Ex-Aid Passive aura base +15 pp');
    assertEqual(SKILL_BY_ID[BATCH_04_SKILL_IDS.exAid.ultimateSkill]?.effects[0]?.scalingMultiplier, 4.2, 'Ex-Aid Ult base 420% ATK');
    assertEqual(SKILL_BY_ID[BATCH_04_SKILL_IDS.exAid.ultimateSkill]?.effects[1]?.cooldownReductionSeconds, 5, 'Ex-Aid Ult CD reduction base 5s');

    assertEqual(SKILL_BY_ID[BATCH_04_SKILL_IDS.build.basicAttack]?.effects[0]?.scalingMultiplier, 1.0, 'Build Basic base 1.0');
    assertEqual(SKILL_BY_ID[BATCH_04_SKILL_IDS.build.activeSkill]?.effects[0]?.scalingMultiplier, 0.25, 'Build Active shield base 0.25');
    assertEqual(SKILL_BY_ID[BATCH_04_SKILL_IDS.build.activeSkill]?.effects[0]?.durationSeconds, 10, 'Build Active shield duration base 10s');
    assertEqual(SKILL_BY_ID[BATCH_04_SKILL_IDS.build.activeSkill]?.effects[1]?.durationSeconds, 5, 'Build Active Taunt duration base 5s');
    assertEqual(SKILL_BY_ID[BATCH_04_SKILL_IDS.build.ultimateSkill]?.effects[0]?.scalingMultiplier, 4.0, 'Build Ult base 400% DEF');
    assertEqual(SKILL_BY_ID[BATCH_04_SKILL_IDS.build.ultimateSkill]?.effects[1]?.scalingMultiplier, 0.1, 'Build Ult team shield base 0.10');
    assertEqual(COMBAT_RESOURCES.BUILD_ANALYSIS_STACK.maxValue, 5, 'Build Analysis Stack base max stays 5');
    assertEqual(COMBAT_RESOURCES.BUILD_ANALYSIS_STACK.persistentInPlayerSave, false, 'Analysis Stacks never persisted in save');
  });

  test('T66', 'Zi-O Awakening parameter values match specification', () => {
    const byKey = (star: number) =>
      getAwakeningAbilitiesForRider('heisei_20_zi_o').find((d) => d.requiredStar === star)?.effectParameters ?? {};

    assertEqual(byKey(1).scalingMultiplier, 1.1, 'Zi-O 1★ 110% ATK');
    assertEqual(byKey(2).damageReductionPercent, 20, 'Zi-O 2★ 20% DMG reduction');
    assertEqual(byKey(2).durationSeconds, 8, 'Zi-O 2★ 8s duration');
    assertEqual(byKey(3).stackLimit, 6, 'Zi-O 3★ max 6 Time Stacks');
    assertEqual(byKey(3).maxDefBonusPercent, 48, 'Zi-O 3★ +48% max DEF');
    assertEqual(byKey(4).scalingMultiplier, 3.6, 'Zi-O 4★ 360% DEF');
    assertEqual(byKey(5).directDamageBonusPercent, 15, 'Zi-O 5★ +15% direct DMG');
    assertEqual(byKey(5).combinedMaxPercentAt6Stacks, 414, 'Zi-O 5★ 414% effective DEF');
  });

  test('T67', 'Original Zi-O SKILL_DATABASE values and ZIO_TIME_STACK remain immutable', () => {
    assertEqual(SKILL_BY_ID[BATCH_04_SKILL_IDS.ziO.basicAttack]?.effects[0]?.scalingMultiplier, 1.0, 'Zi-O Basic base 1.0');
    assertEqual(SKILL_BY_ID[BATCH_04_SKILL_IDS.ziO.activeSkill]?.effects[0]?.actionDelayFraction, 0.25, 'Zi-O Active delay base 25%');
    assertEqual(SKILL_BY_ID[BATCH_04_SKILL_IDS.ziO.activeSkill]?.effects[1]?.flatValue, 15, 'Zi-O Active DMG reduction base 15%');
    assertEqual(SKILL_BY_ID[BATCH_04_SKILL_IDS.ziO.activeSkill]?.effects[1]?.durationSeconds, 8, 'Zi-O Active duration base 8s');
    assertEqual(SKILL_BY_ID[BATCH_04_SKILL_IDS.ziO.ultimateSkill]?.effects[0]?.scalingMultiplier, 3.2, 'Zi-O Ult base 320% DEF');
    assertEqual(SKILL_BY_ID[BATCH_04_SKILL_IDS.ziO.ultimateSkill]?.effects[1]?.actionDelayFraction, 0.3, 'Zi-O Ult delay base 30%');
    assertEqual(COMBAT_RESOURCES.ZIO_TIME_STACK.maxValue, 5, 'Zi-O Time Stack base max stays 5');
    assertEqual(COMBAT_RESOURCES.ZIO_TIME_STACK.persistentInPlayerSave, false, 'Time Stacks never persisted in save');
  });

  test('T68', 'Complete 20-Rider × 5-tier (100 unique records) Awakening database integrity audit', () => {
    assertEqual(AWAKENING_BATCH_01.length, 25, 'Batch 01 = 25');
    assertEqual(AWAKENING_BATCH_02.length, 25, 'Batch 02 = 25');
    assertEqual(AWAKENING_BATCH_03.length, 25, 'Batch 03 = 25');
    assertEqual(AWAKENING_BATCH_04.length, 25, 'Batch 04 = 25');
    assertEqual(AWAKENING_REGISTRY.length, 100, 'Total registry = 100');

    const uniqueIds = new Set(AWAKENING_REGISTRY.map((d) => d.awakeningId));
    assertEqual(uniqueIds.size, 100, 'Zero duplicate awakeningIds');

    const uniqueRiders = new Set(AWAKENING_REGISTRY.map((d) => d.collectibleId));
    assertEqual(uniqueRiders.size, 20, 'Exactly 20 unique Riders');

    for (const def of AWAKENING_REGISTRY) {
      assertEqual(def.implementationStatus, 'DEFINED', `${def.awakeningId} must remain DEFINED`);
      assertEqual(def.optionalModeOverrides, undefined, `${def.awakeningId} must have no active overrides`);
      for (const skillId of getAwakeningTargetSkillIds(def)) {
        const skill = SKILL_BY_ID[skillId];
        assert(Boolean(skill), `${def.awakeningId} references missing skillId: ${skillId}`);
        assertEqual(skill.riderId, def.collectibleId, `${def.awakeningId} owner mismatch for ${skillId}`);
      }
    }
  });

  const passed = results.filter((r) => r.passed).length;
  return {
    total: results.length,
    passed,
    failed: results.length - passed,
    results,
  };
}
