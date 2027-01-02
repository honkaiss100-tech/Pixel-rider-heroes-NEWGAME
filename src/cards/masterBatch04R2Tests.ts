/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Master Batch 04-R2 Automated Validation Suite
 *
 * Run with: npx tsx src/cards/masterBatch04R2Tests.ts
 * Pure, isolated in-memory tests — never modifies production saves or assets.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { RIDER_BY_ID, RIDER_DATABASE, createDefaultStarterRoster } from '../riderDatabase';
import type { PlayerRosterSaveData } from '../riderDatabase';
import { createEmptyInventory } from '../progression/itemDatabase';
import type { PlayerInventoryState } from '../progression/itemDatabase';
import { calculateCharacterStatsForRoster } from '../progression/statCalculator';
import { buildBattleEntrySnapshot } from '../teamFormation';
import type { TeamPreset } from '../teamFormation';
import { initializeCombatSessionFromSnapshot } from '../combatState';
import { calculateDamageInSession } from '../combat/damage/damageApplicationResolver';
import {
  CARD_ASSET_MANIFEST_STATS,
  MAPPED_CARD_ASSET_MANIFEST,
  UNASSIGNED_SUPPLIED_CARD_ART_MANIFEST,
} from './cardAssetManifest';
import {
  CARD_EXP_MATERIAL_ID,
  SIGNATURE_CARD_BY_ID,
  SIGNATURE_CARD_DATABASE,
  getAllAvailableSignatureCards,
  getCardCollectionSummary,
} from './signatureCardRegistry';
import {
  createSignatureCardInstance,
  equipSignatureCard,
  rankUpSignatureCard,
  setSignatureCardLock,
  upgradeSignatureCardLevel,
} from './signatureCardEngine';
import {
  FEATURED_CARD_BANNER_ID,
  FEATURED_RIDER_BANNER_ID,
  STANDARD_CARD_BANNER_ID,
  STANDARD_RIDER_BANNER_ID,
  getBannerPoolByRarity,
  getBannerRarityTotalBps,
  getSummonBannerById,
} from '../summon/summonRegistry';
import { executeSummonTransaction } from '../summon/summonEngine';
import { buildUniversalInventoryEntries } from '../inventory/universalInventoryRegistry';

let passed = 0;
let failed = 0;

function runTest(name: string, fn: () => void): void {
  try {
    fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err instanceof Error ? err.message : String(err)}`);
  }
}

function createAllOwnedRoster(): PlayerRosterSaveData {
  const base = createDefaultStarterRoster();
  const ownedRiders = { ...base.ownedRiders };
  for (const r of RIDER_DATABASE) {
    ownedRiders[r.id] = {
      ...(ownedRiders[r.id] ?? {
        riderId: r.id,
        level: 30,
        currentExp: 0,
        limitBreakStage: 1,
        pendingBattleExp: 0,
        unlockedForms: [],
        starLevel: 1,
      }),
      riderId: r.id,
      ownershipStatus: 'OWNED',
      level: 30,
      limitBreakStage: 1,
    };
  }
  return { ...base, ownedRiders };
}

function makeRichInventory(): PlayerInventoryState {
  const inv = createEmptyInventory();
  return {
    ...inv,
    gold: 500_000,
    items: {
      ...inv.items,
      summon_ticket_standard: 200,
      summon_ticket_featured: 200,
      [CARD_EXP_MATERIAL_ID.BASIC]: 50,
      [CARD_EXP_MATERIAL_ID.ADVANCED]: 50,
      [CARD_EXP_MATERIAL_ID.PREMIUM]: 50,
    },
    signatureCardInstances: {},
  };
}

function seqRng(values: number[]): () => number {
  let i = 0;
  return () => values[Math.min(i++, values.length - 1)];
}

console.log('=== MASTER BATCH 04-R2 VALIDATION SUITE ===');

// 1. 38-Card Collection Structure
runTest('1.1 Registry contains exactly 38 cards (20 Signature, 6 Gen R, 6 Gen SR, 6 Gen SSR)', () => {
  const summary = getCardCollectionSummary();
  assert.equal(summary.totalRegistered, 38);
  assert.equal(summary.signatureTotal, 20);
  assert.equal(summary.generalRTotal, 6);
  assert.equal(summary.generalSrTotal, 6);
  assert.equal(summary.generalSsrTotal, 6);
  assert.equal(summary.availableCount, 35); // 17 active Signature + 6 General R + 6 General SR + 6 General SSR
  assert.equal(summary.pendingSpecCount, 3); // 3 Signature pending
  assert.equal(summary.finalArtCount, 18); // 6 General R + 6 General SR + 6 General SSR supplied artworks
  assert.equal(summary.proceduralArtCount, 17); // 17 active Signature Cards
  assert.equal(summary.implementedPassivesCount, 35);
  assert.equal(summary.implementedSignatureBonusesCount, 17);

  // Every single one of the 20 Riders has exactly one Signature Card definition
  const sigRiderIds = new Set(
    SIGNATURE_CARD_DATABASE.filter((c) => c.cardKind === 'SIGNATURE').map((c) => c.signatureRiderId)
  );
  assert.equal(sigRiderIds.size, 20);
  for (const r of RIDER_DATABASE) {
    assert.ok(sigRiderIds.has(r.id), `Missing Signature Card definition for ${r.id}`);
  }
});

// 2. Verified Artwork Manifest & Files Exist on Disk
runTest('2.1 All 18 supplied artworks (6 R + 6 SR + 6 SSR) exist on disk and map cleanly', () => {
  assert.equal(CARD_ASSET_MANIFEST_STATS.totalSuppliedInBatch04R2, 6);
  assert.equal(CARD_ASSET_MANIFEST_STATS.totalSuppliedInBatch04R2B, 6);
  assert.equal(CARD_ASSET_MANIFEST_STATS.totalSuppliedInBatch04R2C, 6);
  assert.equal(CARD_ASSET_MANIFEST_STATS.successfullyImportedCount, 18);
  assert.equal(CARD_ASSET_MANIFEST_STATS.unassignedPendingCount, 0);

  for (const entry of MAPPED_CARD_ASSET_MANIFEST) {
    const def = SIGNATURE_CARD_BY_ID[entry.cardId];
    assert.ok(def, `Missing card definition for ${entry.cardId}`);
    assert.equal(def.cardKind, 'GENERAL');
    assert.ok(def.rarity === 'R' || def.rarity === 'SR' || def.rarity === 'SSR');
    assert.equal(def.referenceCode, entry.referenceCode);
    assert.equal(def.artwork.artStatus, 'FINAL');
    assert.equal(def.artwork.assetPath, entry.assetPath);
    const diskPath = path.join(process.cwd(), 'public', entry.assetPath);
    assert.ok(fs.existsSync(diskPath), `Asset file missing on disk: ${diskPath}`);
  }

  assert.equal(UNASSIGNED_SUPPLIED_CARD_ART_MANIFEST.length, 0);
});

// 3. All 6 General R Card Definitions & Zero Signature Bonus
runTest('3.1 All 6 General R Cards match approved Batch 04-R2 passives & have no Signature Bonus', () => {
  const expected = [
    { id: 'card_r_atk_001', code: 'R-ATK-001', name: 'Fighting Spirit', cls: 'DPS', key: 'atkPercent', val: 5 },
    { id: 'card_r_atk_002', code: 'R-ATK-002', name: 'Power Strike', cls: 'DPS', key: 'basicAttackDmgPercent', val: 8 },
    { id: 'card_r_def_001', code: 'R-DEF-001', name: 'Iron Guard', cls: 'TANK', key: 'defPercent', val: 5 },
    { id: 'card_r_def_002', code: 'R-DEF-002', name: 'Last Stand', cls: 'TANK', key: 'lowHpDmgReductionPercent', val: 6 },
    { id: 'card_r_sup_001', code: 'R-SUP-001', name: 'Healing Light', cls: 'SUPPORT', key: 'healingBonus', val: 8 },
    { id: 'card_r_sup_002', code: 'R-SUP-002', name: 'Swift Aid', cls: 'SUPPORT', key: 'spdPercent', val: 3 },
  ] as const;

  for (const spec of expected) {
    const def = SIGNATURE_CARD_BY_ID[spec.id];
    assert.ok(def, `Missing ${spec.id}`);
    assert.equal(def.cardKind, 'GENERAL');
    assert.equal(def.referenceCode, spec.code);
    assert.equal(def.localizedName.en, spec.name);
    assert.equal(def.rarity, 'R');
    assert.equal(def.requiredClass, spec.cls);
    assert.equal(def.signatureRiderId, null);
    assert.equal(def.signatureBonus, null);
    assert.equal((def.passiveEffect.valuesByRank[0] as Record<string, number>)[spec.key], spec.val);
  }
});

// 4. Stat Calculator Activation for General R Cards & New Signature Cards (Den-O, OOO)
runTest('4.1 Fighting Spirit, Iron Guard, Healing Light, Swift Aid & Den-O/OOO Signature Cards apply in statCalculator', () => {
  const roster = createAllOwnedRoster();
  const baseInv = makeRichInventory();

  // R-ATK-001: +5% ATK on Decade (DPS)
  const decadeBase = calculateCharacterStatsForRoster(RIDER_BY_ID.heisei_10_decade, roster, { inventory: baseInv });
  const cAtk = createSignatureCardInstance('card_r_atk_001', { instanceId: 'sc_r_atk1' });
  const invAtk = equipSignatureCard({ ...baseInv, signatureCardInstances: { [cAtk.instanceId]: cAtk } }, roster, cAtk.instanceId, 'heisei_10_decade').nextInventory;
  const decadeAtk = calculateCharacterStatsForRoster(RIDER_BY_ID.heisei_10_decade, roster, { inventory: invAtk });
  assert.equal(
    decadeAtk.finalStats.attack,
    decadeBase.finalStats.attack + cAtk.level * 0 + 48 + Math.round(decadeBase.layers.progressionStats.attack * 0.05)
  );

  // R-DEF-001: +5% DEF on Agito (TANK)
  const agitoBase = calculateCharacterStatsForRoster(RIDER_BY_ID.heisei_02_agito, roster, { inventory: baseInv });
  const cDef = createSignatureCardInstance('card_r_def_001', { instanceId: 'sc_r_def1' });
  const invDef = equipSignatureCard({ ...baseInv, signatureCardInstances: { [cDef.instanceId]: cDef } }, roster, cDef.instanceId, 'heisei_02_agito').nextInventory;
  const agitoDef = calculateCharacterStatsForRoster(RIDER_BY_ID.heisei_02_agito, roster, { inventory: invDef });
  assert.equal(
    agitoDef.finalStats.defense,
    agitoBase.finalStats.defense + 42 + Math.round(agitoBase.layers.progressionStats.defense * 0.05)
  );

  // R-SUP-001: +8 Healing Bonus on W (SUPPORT)
  const wBase = calculateCharacterStatsForRoster(RIDER_BY_ID.heisei_11_w, roster, { inventory: baseInv });
  const cHeal = createSignatureCardInstance('card_r_sup_001', { instanceId: 'sc_r_sup1' });
  const invHeal = equipSignatureCard({ ...baseInv, signatureCardInstances: { [cHeal.instanceId]: cHeal } }, roster, cHeal.instanceId, 'heisei_11_w').nextInventory;
  const wHeal = calculateCharacterStatsForRoster(RIDER_BY_ID.heisei_11_w, roster, { inventory: invHeal });
  assert.equal(wHeal.finalStats.healingBonus - wBase.finalStats.healingBonus, 8);

  // R-SUP-002: +3% SPD on W (SUPPORT)
  const cSpd = createSignatureCardInstance('card_r_sup_002', { instanceId: 'sc_r_sup2' });
  const invSpd = equipSignatureCard({ ...baseInv, signatureCardInstances: { [cSpd.instanceId]: cSpd } }, roster, cSpd.instanceId, 'heisei_11_w').nextInventory;
  const wSpd = calculateCharacterStatsForRoster(RIDER_BY_ID.heisei_11_w, roster, { inventory: invSpd });
  assert.equal(
    wSpd.finalStats.speed,
    wBase.finalStats.speed + Math.round(wBase.layers.progressionStats.speed * 0.03)
  );

  // Den-O Signature Card activates Signature Bonus ONLY on Den-O
  const cDenO = createSignatureCardInstance('card_ssr_den_o_climax_ticket', { instanceId: 'sc_deno' });
  const invDenO = equipSignatureCard({ ...baseInv, signatureCardInstances: { [cDenO.instanceId]: cDenO } }, roster, cDenO.instanceId, 'heisei_08_den_o').nextInventory;
  const denORes = calculateCharacterStatsForRoster(RIDER_BY_ID.heisei_08_den_o, roster, { inventory: invDenO });
  assert.equal(denORes.layers.signatureCardEffect?.isSignatureActive, true);
  assert.ok(denORes.finalStats.speed > calculateCharacterStatsForRoster(RIDER_BY_ID.heisei_08_den_o, roster, { inventory: baseInv }).finalStats.speed);

  // OOO Signature Card activates Signature Bonus on OOO
  const cOoo = createSignatureCardInstance('card_ssr_ooo_ride_vendor_rush', { instanceId: 'sc_ooo' });
  const invOoo = equipSignatureCard({ ...baseInv, signatureCardInstances: { [cOoo.instanceId]: cOoo } }, roster, cOoo.instanceId, 'heisei_12_ooo').nextInventory;
  const oooRes = calculateCharacterStatsForRoster(RIDER_BY_ID.heisei_12_ooo, roster, { inventory: invOoo });
  assert.equal(oooRes.layers.signatureCardEffect?.isSignatureActive, true);
});

// 5. Real Combat Runtime Verification for Power Strike (R-ATK-002) & Last Stand (R-DEF-002)
runTest('5.1 Power Strike boosts Basic ATK +8% only; Last Stand reduces incoming DMG -6% only when HP < 50%', () => {
  const roster = createAllOwnedRoster();
  const cBasic = createSignatureCardInstance('card_r_atk_002', { instanceId: 'sc_r_atk2' });
  const cStand = createSignatureCardInstance('card_r_def_002', { instanceId: 'sc_r_def2' });
  let inv: PlayerInventoryState = {
    ...makeRichInventory(),
    signatureCardInstances: {
      [cBasic.instanceId]: cBasic,
      [cStand.instanceId]: cStand,
    },
  };
  inv = equipSignatureCard(inv, roster, cBasic.instanceId, 'heisei_10_decade').nextInventory;
  inv = equipSignatureCard(inv, roster, cStand.instanceId, 'heisei_02_agito').nextInventory;

  const preset: TeamPreset = {
    id: 'p_04r2',
    name: 'Batch 04-R2 Test',
    slots: {
      P1: { riderId: 'heisei_10_decade', formId: null },
      P2: { riderId: 'heisei_02_agito', formId: null },
      P3: null,
    },
  };
  const snapRes = buildBattleEntrySnapshot(preset, roster, { stageId: 'stage_1_1', inventory: inv });
  assert.equal(snapRes.ok, true);
  if (!snapRes.ok || !snapRes.snapshot) return;

  const session = initializeCombatSessionFromSnapshot(snapRes.snapshot, { stageCode: '1-1', stageName: 'Test' });
  const attacker = session.playerUnits.find((u) => u.riderId === 'heisei_10_decade')!;
  const defender = session.playerUnits.find((u) => u.riderId === 'heisei_02_agito')!;
  const enemy = session.enemyUnits[0];
  assert.ok(attacker && defender && enemy);
  assert.equal(attacker.signatureCardSnapshot?.basicAttackDmgPercent, 8);
  assert.equal(defender.signatureCardSnapshot?.lowHpDmgReductionPercent, 6);

  // Power Strike: Basic direct attack gets +8% vs Active skill does NOT
  const basicHit = calculateDamageInSession(
    session,
    {
      attackerBattleUnitId: attacker.battleUnitId,
      targetBattleUnitId: enemy.battleUnitId,
      damageType: 'direct',
      damageSource: 'basic',
      scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
      canCritical: false,
      canBlock: false,
    }
  );
  const activeHit = calculateDamageInSession(
    session,
    {
      attackerBattleUnitId: attacker.battleUnitId,
      targetBattleUnitId: enemy.battleUnitId,
      damageType: 'direct',
      damageSource: 'active',
      scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
      canCritical: false,
      canBlock: false,
    }
  );
  assert.equal(basicHit.ok, true);
  assert.equal(activeHit.ok, true);
  if (basicHit.ok && activeHit.ok) {
    assert.ok(basicHit.data.calculatedDamage > activeHit.data.calculatedDamage, 'Power Strike must boost basic > active');
    assert.ok(basicHit.data.modifierBreakdown.skillModifierMultiplier > 1.07);
    assert.equal(activeHit.data.modifierBreakdown.skillModifierMultiplier, 1);
  }

  // Last Stand: Full HP gets 0% reduction; Low HP (<50%) gets -6% reduction
  const fullHpHit = calculateDamageInSession(session, {
    attackerBattleUnitId: enemy.battleUnitId,
    targetBattleUnitId: defender.battleUnitId,
    damageType: 'direct',
    damageSource: 'basic',
    scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
    canCritical: false,
    canBlock: false,
  });
  const lowHpSession = {
    ...session,
    playerUnits: session.playerUnits.map((u) =>
      u.battleUnitId === defender.battleUnitId
        ? { ...u, currentHp: Math.floor(u.maxHp * 0.4) }
        : u
    ),
  };
  const lowHpHit = calculateDamageInSession(lowHpSession, {
    attackerBattleUnitId: enemy.battleUnitId,
    targetBattleUnitId: defender.battleUnitId,
    damageType: 'direct',
    damageSource: 'basic',
    scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
    canCritical: false,
    canBlock: false,
  });
  assert.equal(fullHpHit.ok, true);
  assert.equal(lowHpHit.ok, true);
  if (fullHpHit.ok && lowHpHit.ok) {
    assert.equal(fullHpHit.data.modifierBreakdown.damageReceivedReductionMultiplier, 1);
    assert.ok(lowHpHit.data.modifierBreakdown.damageReceivedReductionMultiplier < 0.95);
    assert.ok(lowHpHit.data.calculatedDamage < fullHpHit.data.calculatedDamage);
  }
});

// 6. Gacha Pools, Normalized 10,000 bps & Unfinished Card Exclusion
runTest('6.1 Card banners support General R (10,000 bps), exclude pending cards, and Rider banners stay SR–UR', () => {
  const cardStd = getSummonBannerById(STANDARD_CARD_BANNER_ID)!;
  const cardFeat = getSummonBannerById(FEATURED_CARD_BANNER_ID)!;
  const riderStd = getSummonBannerById(STANDARD_RIDER_BANNER_ID)!;
  const riderFeat = getSummonBannerById(FEATURED_RIDER_BANNER_ID)!;

  assert.equal(getBannerRarityTotalBps(cardStd), 10_000);
  assert.equal(getBannerRarityTotalBps(cardFeat), 10_000);
  assert.equal(getBannerRarityTotalBps(riderStd), 10_000);
  assert.equal(getBannerRarityTotalBps(riderFeat), 10_000);

  const cardPool = getBannerPoolByRarity(cardStd);
  assert.equal(cardPool.R.length, 6);
  assert.equal(cardPool.UR.length, 3);
  const availIds = new Set(getAllAvailableSignatureCards().map((c) => c.cardId));
  for (const id of [...cardPool.R, ...cardPool.SR, ...cardPool.SSR, ...cardPool.UR]) {
    assert.ok(availIds.has(id), `Pool contains unavailable card: ${id}`);
  }
  assert.equal(cardPool.SSR.includes('card_ssr_gaim_golden_fruit_ward'), false);
  assert.equal(cardPool.SR.includes('card_sr_gen_atk_001'), true);
  assert.equal(cardPool.SR.length, 12);

  const riderPool = getBannerPoolByRarity(riderStd);
  assert.equal(riderPool.R.length, 0);

  // Pull a General R card cleanly using rng=0.90 (falls inside R 5000 bps band)
  const roster = createAllOwnedRoster();
  const inv = makeRichInventory();
  const res = executeSummonTransaction(roster, inv, {
    transactionId: 'tx_r_card_01',
    bannerId: STANDARD_CARD_BANNER_ID,
    quantity: 1,
    rng: seqRng([0.9, 0.0]),
  });
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.receipt.results[0].rarity, 'R');
    assert.equal(res.receipt.results[0].rewardKind, 'SIGNATURE_CARD');
    assert.ok(res.receipt.results[0].cardId?.startsWith('card_r_'));
  }
});

// 7. Class Restrictions, Upgrades, Rank Up & Inventory
runTest('7.1 General R Cards obey class restrictions, upgrade/rank-up rules, and Universal Inventory integration', () => {
  const roster = createAllOwnedRoster();
  const r1 = createSignatureCardInstance('card_r_atk_001', { instanceId: 'sc_r_u1' });
  const r2 = createSignatureCardInstance('card_r_atk_001', { instanceId: 'sc_r_u2' });
  let inv: PlayerInventoryState = {
    ...makeRichInventory(),
    signatureCardInstances: {
      [r1.instanceId]: r1,
      [r2.instanceId]: r2,
    },
  };

  // Mismatched class rejected
  assert.equal(equipSignatureCard(inv, roster, r1.instanceId, 'heisei_02_agito').ok, false);
  // Matched class accepted
  const eq = equipSignatureCard(inv, roster, r1.instanceId, 'heisei_10_decade');
  assert.equal(eq.ok, true);
  inv = eq.nextInventory;

  // Upgrade & Rank up
  const up = upgradeSignatureCardLevel(inv, r1.instanceId, { [CARD_EXP_MATERIAL_ID.BASIC]: 2 });
  assert.equal(up.ok, true);
  inv = up.nextInventory;
  assert.ok(inv.signatureCardInstances![r1.instanceId].level > 1);

  const locked = setSignatureCardLock(inv, r2.instanceId, true).nextInventory;
  assert.equal(rankUpSignatureCard(locked, r1.instanceId, [r2.instanceId]).ok, false);

  const ranked = rankUpSignatureCard(inv, r1.instanceId, [r2.instanceId]);
  assert.equal(ranked.ok, true);
  inv = ranked.nextInventory;
  assert.equal(inv.signatureCardInstances![r1.instanceId].rank, 2);

  // Universal Inventory exposes General R Card cleanly
  const entries = buildUniversalInventoryEntries(inv, roster);
  assert.ok(entries.some((e) => e.kind === 'signatureCard' && e.definition.cardId === 'card_r_atk_001'));
});

console.log(`SUMMARY: ${passed} passed, ${failed} failed (total ${passed + failed})`);
if (failed > 0) process.exit(1);
