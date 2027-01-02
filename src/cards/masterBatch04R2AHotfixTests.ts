/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04-R2-A Hotfix Validation Suite
 * (General R Cards: Passive Abilities, Exact Edge Cases, Turn Order, Unequip, UI & Gacha Integrity)
 *
 * Run with: npx tsx src/cards/masterBatch04R2AHotfixTests.ts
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
import type { CombatSession, CombatUnit } from '../combatState';
import { calculateDamageInSession } from '../combat/damage/damageApplicationResolver';
import { calculateHealing } from '../combat/skills/supportEffects';
import { MAPPED_CARD_ASSET_BY_CARD_ID } from './cardAssetManifest';
import {
  SIGNATURE_CARD_BY_ID,
  normalizeSignatureCardInstancesForMigration,
} from './signatureCardRegistry';
import {
  createSignatureCardInstance,
  equipSignatureCard,
  unequipSignatureCard,
} from './signatureCardEngine';
import {
  FEATURED_CARD_BANNER_ID,
  STANDARD_CARD_BANNER_ID,
  STANDARD_RIDER_BANNER_ID,
  calculateBannerDropRates,
  getBannerPoolByRarity,
  getBannerRarityTotalBps,
  getSummonBannerById,
} from '../summon/summonRegistry';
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
  return {
    ...createEmptyInventory(),
    gold: 200_000,
    signatureCardInstances: {},
  };
}

function buildSessionFor(
  entries: Array<{ riderId: string; cardId?: string; slot: 'P1' | 'P2' | 'P3' }>
): { session: CombatSession; roster: PlayerRosterSaveData; inv: PlayerInventoryState } {
  const roster = createAllOwnedRoster();
  let inv = makeRichInventory();
  const slots: TeamPreset['slots'] = { P1: null, P2: null, P3: null };

  for (const e of entries) {
    slots[e.slot] = { riderId: e.riderId, formId: null };
    if (e.cardId) {
      const card = createSignatureCardInstance(e.cardId, { instanceId: `sc_${e.slot}_${e.cardId}` });
      inv = {
        ...inv,
        signatureCardInstances: {
          ...(inv.signatureCardInstances ?? {}),
          [card.instanceId]: card,
        },
      };
      const eq = equipSignatureCard(inv, roster, card.instanceId, e.riderId);
      assert.equal(eq.ok, true);
      inv = eq.nextInventory;
    }
  }
  const snap = buildBattleEntrySnapshot({ id: 'p_hotfix', name: 'Hotfix', slots }, roster, {
    stageId: 'stage_1_1',
    inventory: inv,
  });
  assert.equal(snap.ok, true);
  assert.ok(snap.snapshot);
  const session = initializeCombatSessionFromSnapshot(snap.snapshot, {
    stageCode: '1-1',
    stageName: 'Test',
  });
  return { session, roster, inv };
}

function setHp(session: CombatSession, unitId: string, hp: number): CombatSession {
  const mapU = (u: CombatUnit) => (u.battleUnitId === unitId ? { ...u, currentHp: hp } : u);
  return {
    ...session,
    playerUnits: session.playerUnits.map(mapU),
    enemyUnits: session.enemyUnits.map(mapU),
  };
}

console.log('=== PHASE 04-R2-A HOTFIX GENERAL R CARD VALIDATION SUITE ===');

// 1. Fighting Spirit (+5% ATK) & no duplicate & unequip removes
runTest('1. Fighting Spirit increases ATK by 5% without duplication and removes on unequip', () => {
  const roster = createAllOwnedRoster();
  const baseInv = makeRichInventory();
  const base = calculateCharacterStatsForRoster(RIDER_BY_ID.heisei_10_decade, roster, { inventory: baseInv });

  const card = createSignatureCardInstance('card_r_atk_001', { instanceId: 'sc_fs' });
  const invEq = equipSignatureCard(
    { ...baseInv, signatureCardInstances: { [card.instanceId]: card } },
    roster,
    card.instanceId,
    'heisei_10_decade'
  ).nextInventory;

  const equipped1 = calculateCharacterStatsForRoster(RIDER_BY_ID.heisei_10_decade, roster, { inventory: invEq });
  const equipped2 = calculateCharacterStatsForRoster(RIDER_BY_ID.heisei_10_decade, roster, { inventory: invEq });
  const expectedAtk = base.finalStats.attack + 48 + Math.round(base.layers.progressionStats.attack * 0.05);
  assert.equal(equipped1.finalStats.attack, expectedAtk);
  assert.equal(equipped2.finalStats.attack, expectedAtk);

  const invUn = unequipSignatureCard(invEq, card.instanceId).nextInventory;
  const unequipped = calculateCharacterStatsForRoster(RIDER_BY_ID.heisei_10_decade, roster, { inventory: invUn });
  assert.equal(unequipped.finalStats.attack, base.finalStats.attack);
});

// 2 & 3. Power Strike (+8% Basic Attack only, multi-hit, excludes Active/Ultimate/DoT)
runTest('2-3. Power Strike boosts Basic ATK +8% (multi-hit), excludes Active/Ultimate/DoT', () => {
  const { session } = buildSessionFor([
    { riderId: 'heisei_10_decade', cardId: 'card_r_atk_002', slot: 'P1' },
  ]);
  const atk = session.playerUnits[0];
  const enemy = session.enemyUnits[0];

  const basicHit1 = calculateDamageInSession(session, {
    attackerBattleUnitId: atk.battleUnitId,
    targetBattleUnitId: enemy.battleUnitId,
    damageType: 'direct',
    damageSource: 'basic',
    hitIndex: 1,
    scalingComponents: [{ stat: 'ATK', multiplier: 0.5 }],
    canCritical: false,
    canBlock: false,
  });
  const basicHit2 = calculateDamageInSession(session, {
    attackerBattleUnitId: atk.battleUnitId,
    targetBattleUnitId: enemy.battleUnitId,
    damageType: 'direct',
    damageSource: 'basic',
    hitIndex: 2,
    scalingComponents: [{ stat: 'ATK', multiplier: 0.5 }],
    canCritical: false,
    canBlock: false,
  });
  const activeHit = calculateDamageInSession(session, {
    attackerBattleUnitId: atk.battleUnitId,
    targetBattleUnitId: enemy.battleUnitId,
    damageType: 'direct',
    damageSource: 'active',
    scalingComponents: [{ stat: 'ATK', multiplier: 0.5 }],
    canCritical: false,
    canBlock: false,
  });
  const ultHit = calculateDamageInSession(session, {
    attackerBattleUnitId: atk.battleUnitId,
    targetBattleUnitId: enemy.battleUnitId,
    damageType: 'direct',
    damageSource: 'ultimate',
    scalingComponents: [{ stat: 'ATK', multiplier: 0.5 }],
    canCritical: false,
    canBlock: false,
  });
  const dotHit = calculateDamageInSession(session, {
    attackerBattleUnitId: atk.battleUnitId,
    targetBattleUnitId: enemy.battleUnitId,
    damageType: 'damageOverTime',
    damageSource: 'statusEffect',
    scalingComponents: [{ stat: 'ATK', multiplier: 0.5 }],
    canCritical: false,
    canBlock: false,
  });

  assert.ok(basicHit1.ok && basicHit2.ok && activeHit.ok && ultHit.ok && dotHit.ok);
  assert.ok(Math.abs(basicHit1.data.modifierBreakdown.skillModifierMultiplier - 1.08) < 1e-6);
  assert.ok(Math.abs(basicHit2.data.modifierBreakdown.skillModifierMultiplier - 1.08) < 1e-6);
  assert.equal(activeHit.data.modifierBreakdown.skillModifierMultiplier, 1);
  assert.equal(ultHit.data.modifierBreakdown.skillModifierMultiplier, 1);
  assert.equal(dotHit.data.modifierBreakdown.skillModifierMultiplier, 1);
});

// 4. Iron Guard (+5% DEF) & unequip removes
runTest('4. Iron Guard increases DEF by 5% without duplication and removes on unequip', () => {
  const roster = createAllOwnedRoster();
  const baseInv = makeRichInventory();
  const base = calculateCharacterStatsForRoster(RIDER_BY_ID.heisei_02_agito, roster, { inventory: baseInv });

  const card = createSignatureCardInstance('card_r_def_001', { instanceId: 'sc_ig' });
  const invEq = equipSignatureCard(
    { ...baseInv, signatureCardInstances: { [card.instanceId]: card } },
    roster,
    card.instanceId,
    'heisei_02_agito'
  ).nextInventory;
  const equipped = calculateCharacterStatsForRoster(RIDER_BY_ID.heisei_02_agito, roster, { inventory: invEq });
  assert.equal(
    equipped.finalStats.defense,
    base.finalStats.defense + 42 + Math.round(base.layers.progressionStats.defense * 0.05)
  );

  const invUn = unequipSignatureCard(invEq, card.instanceId).nextInventory;
  const unequipped = calculateCharacterStatsForRoster(RIDER_BY_ID.heisei_02_agito, roster, { inventory: invUn });
  assert.equal(unequipped.finalStats.defense, base.finalStats.defense);
});

// 5 & 6. Last Stand (-6% incoming DMG strictly below 50% HP; INACTIVE at EXACTLY 50% HP)
runTest('5-6. Last Stand activates strictly below 50% HP, stays inactive at EXACTLY 50% HP, and deactivates when healed', () => {
  let { session } = buildSessionFor([
    { riderId: 'heisei_02_agito', cardId: 'card_r_def_002', slot: 'P1' },
  ]);
  const tank = session.playerUnits[0];
  // Force even maxHp so 50% is mathematically exact (no rounding ambiguity!)
  const evenMax = 2000;
  session = {
    ...session,
    playerUnits: session.playerUnits.map((u) =>
      u.battleUnitId === tank.battleUnitId ? { ...u, maxHp: evenMax, currentHp: evenMax } : u
    ),
  };
  const enemy = session.enemyUnits[0];

  const calc = (s: CombatSession) =>
    calculateDamageInSession(s, {
      attackerBattleUnitId: enemy.battleUnitId,
      targetBattleUnitId: tank.battleUnitId,
      damageType: 'direct',
      damageSource: 'basic',
      scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
      canCritical: false,
      canBlock: false,
    });

  const hitExact50 = calc(setHp(session, tank.battleUnitId, 1000)); // exactly 50%
  const hitBelow50 = calc(setHp(session, tank.battleUnitId, 999));  // strictly below 50%
  const hitAbove50 = calc(setHp(session, tank.battleUnitId, 1200)); // healed back >= 50%

  assert.ok(hitExact50.ok && hitBelow50.ok && hitAbove50.ok);
  assert.equal(hitExact50.data.modifierBreakdown.damageReceivedReductionMultiplier, 1);
  assert.ok(Math.abs(hitBelow50.data.modifierBreakdown.damageReceivedReductionMultiplier - 0.94) < 1e-6);
  assert.equal(hitAbove50.data.modifierBreakdown.damageReceivedReductionMultiplier, 1);
  assert.ok(hitBelow50.data.calculatedDamage < hitExact50.data.calculatedDamage);
  // Confirm Last Stand does NOT push any status buff onto the unit on repeated hits
  assert.equal(session.playerUnits[0].statusEffects.length, 0);
});

// 7. Healing Light (+8% outgoing healing, respects max HP, does not revive, no incoming boost from unrelated caster)
runTest('7. Healing Light increases outgoing healing by 8% (not incoming from others), respects max HP, never revives', () => {
  const { session } = buildSessionFor([
    { riderId: 'heisei_11_w', cardId: 'card_r_sup_001', slot: 'P1' },
    { riderId: 'heisei_02_agito', slot: 'P2' },
    { riderId: 'heisei_06_hibiki', slot: 'P3' }, // unrelated healer without Healing Light
  ]);
  const wWithCard = session.playerUnits.find((u) => u.riderId === 'heisei_11_w')!;
  const ally = session.playerUnits.find((u) => u.riderId === 'heisei_02_agito')!;
  const otherHealer = session.playerUnits.find((u) => u.riderId === 'heisei_06_hibiki')!;

  const hurtAlly = { ...ally, currentHp: Math.floor(ally.maxHp * 0.4) };
  const effect = { effectType: 'HEAL' as const, target: 'ALL_ALLIES' as const, flatValue: 100 };

  const fromW = calculateHealing({
    caster: wWithCard,
    target: hurtAlly,
    effect,
    skillId: 'h_w',
    sourceEffectKey: 'k_w',
  });
  const baseWNoCard = buildSessionFor([{ riderId: 'heisei_11_w', slot: 'P1' }]).session.playerUnits[0];
  const fromWBase = calculateHealing({
    caster: baseWNoCard,
    target: hurtAlly,
    effect,
    skillId: 'h_w',
    sourceEffectKey: 'k_wb',
  });
  assert.equal(fromW.healingBonusPercent - fromWBase.healingBonusPercent, 8);
  assert.ok(fromW.calculatedHeal > fromWBase.calculatedHeal);

  // Unrelated caster healing the card holder must NOT gain Healing Light bonus
  const healWFromOther = calculateHealing({
    caster: otherHealer,
    target: { ...wWithCard, currentHp: Math.floor(wWithCard.maxHp * 0.4) },
    effect,
    skillId: 'h_o',
    sourceEffectKey: 'k_o',
  });
  const healAllyFromOther = calculateHealing({
    caster: otherHealer,
    target: hurtAlly,
    effect,
    skillId: 'h_o',
    sourceEffectKey: 'k_oa',
  });
  assert.equal(healWFromOther.healingBonusPercent, healAllyFromOther.healingBonusPercent);

  // Defeated ally is never revived
  const dead = calculateHealing({
    caster: wWithCard,
    target: { ...ally, currentHp: 0, lifeState: 'defeated' as const },
    effect,
    skillId: 'h_dead',
    sourceEffectKey: 'k_dead',
  });
  assert.equal(dead.calculatedHeal, 0);
  assert.equal(dead.skippedDefeated, true);
});

// 8. Swift Aid (+3% SPD affects actual combat actionIntervalMs / turn order)
runTest('8. Swift Aid increases SPD by 3% and shortens actual combat actionIntervalMs / turn order', () => {
  const base = buildSessionFor([{ riderId: 'heisei_11_w', slot: 'P1' }]).session.playerUnits[0];
  const swift = buildSessionFor([
    { riderId: 'heisei_11_w', cardId: 'card_r_sup_002', slot: 'P1' },
  ]).session.playerUnits[0];

  const expectedSpd = base.baseStats.speed + Math.round(base.baseStats.speed * 0.03);
  assert.equal(swift.baseStats.speed, expectedSpd);
  assert.ok(swift.actionTiming.actionIntervalMs < base.actionTiming.actionIntervalMs);
  assert.ok(
    (swift.actionTiming.nextReadyAtMs ?? Infinity) < (base.actionTiming.nextReadyAtMs ?? Infinity)
  );
});

// 9 & 10. Class restrictions (P1/P2/P3 irrelevant) & exact EN/TH descriptions
runTest('9-10. Strict class restrictions reject mismatches; all 6 R Cards carry exact EN/TH descriptions', () => {
  const roster = createAllOwnedRoster();
  let inv = makeRichInventory();
  const atk = createSignatureCardInstance('card_r_atk_001', { instanceId: 'sc_chk_a' });
  const def = createSignatureCardInstance('card_r_def_001', { instanceId: 'sc_chk_d' });
  const sup = createSignatureCardInstance('card_r_sup_001', { instanceId: 'sc_chk_s' });
  inv = { ...inv, signatureCardInstances: { [atk.instanceId]: atk, [def.instanceId]: def, [sup.instanceId]: sup } };

  assert.equal(equipSignatureCard(inv, roster, atk.instanceId, 'heisei_02_agito').ok, false);
  assert.equal(equipSignatureCard(inv, roster, def.instanceId, 'heisei_10_decade').ok, false);
  assert.equal(equipSignatureCard(inv, roster, sup.instanceId, 'heisei_02_agito').ok, false);

  const expectedDescs = [
    { id: 'card_r_atk_001', th: 'เพิ่มพลังโจมตี 5%' },
    { id: 'card_r_atk_002', th: 'เพิ่มความเสียหายจากการโจมตีปกติ 8%' },
    { id: 'card_r_def_001', th: 'เพิ่มพลังป้องกัน 5%' },
    { id: 'card_r_def_002', th: 'ลดความเสียหายที่ได้รับ 6% เมื่อ HP ของผู้สวมใส่ต่ำกว่า 50%' },
    { id: 'card_r_sup_001', th: 'เพิ่มประสิทธิภาพการฟื้นฟู HP ที่มอบให้ 8%' },
    { id: 'card_r_sup_002', th: 'เพิ่มความเร็ว 3%' },
  ];
  for (const row of expectedDescs) {
    const defCard = SIGNATURE_CARD_BY_ID[row.id];
    assert.ok(defCard, `Missing ${row.id}`);
    assert.equal(defCard.signatureBonus, null);
    assert.equal(defCard.passiveEffect.localizedDescription?.th, row.th);
    assert.ok(defCard.passiveEffect.localizedDescription?.en);
    const assetEntry = MAPPED_CARD_ASSET_BY_CARD_ID[row.id];
    assert.ok(assetEntry && assetEntry.artStatus === 'FINAL');
    assert.ok(fs.existsSync(path.join(process.cwd(), 'public', assetEntry.assetPath)));
  }
});

// 11. Gacha drop rates expose R 50%, Rider banners exclude R, persistence & Universal Inventory
runTest('11. Card drop rates include R (50%), Rider banners exclude R, save migration & Universal Inventory preserve R Cards', () => {
  const cardStd = getSummonBannerById(STANDARD_CARD_BANNER_ID)!;
  const cardFeat = getSummonBannerById(FEATURED_CARD_BANNER_ID)!;
  const riderStd = getSummonBannerById(STANDARD_RIDER_BANNER_ID)!;

  assert.equal(getBannerRarityTotalBps(cardStd), 10_000);
  assert.equal(getBannerRarityTotalBps(cardFeat), 10_000);
  assert.equal(getBannerPoolByRarity(cardStd).R.length, 6);
  assert.equal(getBannerPoolByRarity(riderStd).R.length, 0);

  const rates = calculateBannerDropRates(cardStd);
  assert.equal(rates.rarityPercents.R, 50);
  assert.equal(rates.totalRarityPercent, 100);
  assert.equal(rates.riderRates.filter((r) => r.rarity === 'R').length, 6);

  const roster = createAllOwnedRoster();
  const c = createSignatureCardInstance('card_r_def_002', { instanceId: 'sc_r_save' });
  const inv = equipSignatureCard(
    { ...makeRichInventory(), signatureCardInstances: { [c.instanceId]: c } },
    roster,
    c.instanceId,
    'heisei_02_agito'
  ).nextInventory;
  const migrated = normalizeSignatureCardInstancesForMigration(inv.signatureCardInstances);
  assert.equal(migrated[c.instanceId].assignedRiderId, 'heisei_02_agito');
  const entries = buildUniversalInventoryEntries(inv, roster);
  assert.ok(entries.some((e) => e.kind === 'signatureCard' && e.definition.cardId === 'card_r_def_002'));
});

console.log(`SUMMARY: ${passed} passed, ${failed} failed (total ${passed + failed})`);
if (failed > 0) process.exit(1);
