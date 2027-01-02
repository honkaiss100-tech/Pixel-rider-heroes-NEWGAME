/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Master Validation Suite for Phase 04-R2-B
 * (Six General SR Cards: Art Import, Passive Integration, Combat Runtime, Gacha & Persistence)
 *
 * Run with: npx tsx src/cards/masterBatch04R2BTests.ts
 * Pure, isolated in-memory tests — never mutates production saves or assets.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { RIDER_DATABASE, createDefaultStarterRoster } from '../riderDatabase';
import type { PlayerRosterSaveData } from '../riderDatabase';
import { createEmptyInventory } from '../progression/itemDatabase';
import type { PlayerInventoryState } from '../progression/itemDatabase';
import { buildBattleEntrySnapshot } from '../teamFormation';
import type { TeamPreset } from '../teamFormation';
import { initializeCombatSessionFromSnapshot } from '../combatState';
import type { CombatSession, CombatUnit } from '../combatState';
import {
  calculateAndApplyDamage,
  calculateDamageInSession,
} from '../combat/damage/damageApplicationResolver';
import { calculateHealing } from '../combat/skills/supportEffects';
import {
  decrementActionCountStatuses,
  recalculateUnitStatsAndTiming,
} from '../combat/skills/statusEffects';
import {
  CARD_ENDURANCE_STATUS_ID,
  CARD_RISING_FORCE_STATUS_ID,
  CARD_TACTICAL_LINK_STATUS_ID,
  applyCardRisingForceAfterBasicAction,
  applyCardTacticalLinkAfterActiveSupport,
} from './cardCombatPassives';
import {
  CARD_ASSET_MANIFEST_STATS,
  MAPPED_CARD_ASSET_BY_CARD_ID,
  UNASSIGNED_SUPPLIED_CARD_ART_MANIFEST,
} from './cardAssetManifest';
import {
  CARD_EXP_MATERIAL_ID,
  SIGNATURE_CARD_BY_ID,
  getAllAvailableSignatureCards,
  getCardCollectionSummary,
  normalizeSignatureCardInstancesForMigration,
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

function buildTestSession(
  assignments: Array<{ riderId: string; cardId?: string; slot: 'P1' | 'P2' | 'P3' }>
): { session: CombatSession; roster: PlayerRosterSaveData; inv: PlayerInventoryState } {
  const roster = createAllOwnedRoster();
  let inv = makeRichInventory();
  const slots: TeamPreset['slots'] = { P1: null, P2: null, P3: null };

  for (const item of assignments) {
    slots[item.slot] = { riderId: item.riderId, formId: null };
    if (item.cardId) {
      const card = createSignatureCardInstance(item.cardId, { instanceId: `sc_${item.slot}_${item.cardId}` });
      inv = {
        ...inv,
        signatureCardInstances: {
          ...(inv.signatureCardInstances ?? {}),
          [card.instanceId]: card,
        },
      };
      const eq = equipSignatureCard(inv, roster, card.instanceId, item.riderId);
      assert.equal(eq.ok, true, `Failed to equip ${item.cardId} on ${item.riderId}: ${eq.ok ? '' : eq.message}`);
      inv = eq.nextInventory;
    }
  }

  const preset: TeamPreset = { id: 'p_04r2b', name: 'Phase 04-R2-B Test', slots };
  const snapRes = buildBattleEntrySnapshot(preset, roster, { stageId: 'stage_1_1', inventory: inv });
  assert.equal(snapRes.ok, true);
  assert.ok(snapRes.snapshot);
  const session = initializeCombatSessionFromSnapshot(snapRes.snapshot, {
    stageCode: '1-1',
    stageName: 'Test',
  });
  return { session, roster, inv };
}

function setUnitHp(session: CombatSession, battleUnitId: string, hp: number): CombatSession {
  const patch = (u: CombatUnit): CombatUnit =>
    u.battleUnitId === battleUnitId ? { ...u, currentHp: hp } : u;
  return {
    ...session,
    playerUnits: session.playerUnits.map(patch),
    enemyUnits: session.enemyUnits.map(patch),
  };
}

function cloneEnemies(session: CombatSession, count: number): CombatSession {
  if (session.enemyUnits.length >= count) return session;
  const base = session.enemyUnits[0];
  const extras: CombatUnit[] = [];
  for (let i = session.enemyUnits.length; i < count; i += 1) {
    extras.push({
      ...base,
      battleUnitId: `${base.battleUnitId}_clone_${i}`,
      slotId: `E${i + 1}` as CombatUnit['slotId'],
      displayName: `${base.displayName} ${i + 1}`,
    });
  }
  return { ...session, enemyUnits: [...session.enemyUnits, ...extras] };
}

function seqRng(values: number[]): () => number {
  let i = 0;
  return () => values[Math.min(i++, values.length - 1)];
}

console.log('=== PHASE 04-R2-B GENERAL SR CARD VALIDATION SUITE ===');

const SR_SPECS = [
  {
    cardId: 'card_sr_gen_atk_001',
    code: 'SR-ATK-001',
    nameEn: 'Opening Edge',
    cls: 'DPS',
    passiveName: 'First Pressure',
    key: 'highHpTargetDmgPercent',
    val: 12,
  },
  {
    cardId: 'card_sr_gen_atk_002',
    code: 'SR-ATK-002',
    nameEn: 'Crimson Momentum',
    cls: 'DPS',
    passiveName: 'Rising Force',
    key: 'risingForceActiveDmgPercent',
    val: 15,
  },
  {
    cardId: 'card_sr_gen_def_001',
    code: 'SR-DEF-001',
    nameEn: 'Unbroken Fortress',
    cls: 'TANK',
    passiveName: 'Fortress Guard',
    key: 'highHpDmgReductionPercent',
    val: 9,
  },
  {
    cardId: 'card_sr_gen_def_002',
    code: 'SR-DEF-002',
    nameEn: 'Guardian’s Resolve',
    cls: 'TANK',
    passiveName: 'Endurance',
    key: 'onDamagedDefUpPercent',
    val: 10,
  },
  {
    cardId: 'card_sr_gen_sup_001',
    code: 'SR-SUP-001',
    nameEn: 'Merciful Light',
    cls: 'SUPPORT',
    passiveName: 'Emergency Recovery',
    key: 'lowHpOutgoingHealPercent',
    val: 15,
  },
  {
    cardId: 'card_sr_gen_sup_002',
    code: 'SR-SUP-002',
    nameEn: 'Tactical Link',
    cls: 'SUPPORT',
    passiveName: 'Protective Support',
    key: 'tacticalLinkAllyDefUpPercent',
    val: 8,
  },
] as const;

// 1. Artwork manifest & disk verification
runTest('1. All 6 General SR artworks are mapped in manifest and exist on disk', () => {
  assert.equal(CARD_ASSET_MANIFEST_STATS.totalSuppliedInBatch04R2B, 6);
  assert.equal(CARD_ASSET_MANIFEST_STATS.totalSuppliedInBatch04R2C, 6);
  assert.equal(CARD_ASSET_MANIFEST_STATS.successfullyImportedCount, 18);
  assert.equal(UNASSIGNED_SUPPLIED_CARD_ART_MANIFEST.length, 0);

  for (const spec of SR_SPECS) {
    const entry = MAPPED_CARD_ASSET_BY_CARD_ID[spec.cardId];
    assert.ok(entry, `Missing manifest entry for ${spec.cardId}`);
    assert.equal(entry.artStatus, 'FINAL');
    assert.equal(entry.referenceCode, spec.code);
    const diskPath = path.join(process.cwd(), 'public', entry.assetPath);
    assert.ok(fs.existsSync(diskPath), `Missing image on disk: ${diskPath}`);
  }
});

// 2. Registry definitions & no Signature Bonus
runTest('2. All 6 General SR definitions match finalized specs with no Signature Bonus', () => {
  const summary = getCardCollectionSummary();
  assert.equal(summary.totalRegistered, 38);
  assert.equal(summary.generalSrTotal, 6);
  assert.equal(summary.availableCount, 35);
  assert.equal(summary.pendingSpecCount, 3);

  for (const spec of SR_SPECS) {
    const def = SIGNATURE_CARD_BY_ID[spec.cardId];
    assert.ok(def, `Missing def ${spec.cardId}`);
    assert.equal(def.cardKind, 'GENERAL');
    assert.equal(def.rarity, 'SR');
    assert.equal(def.requiredClass, spec.cls);
    assert.equal(def.localizedName.en, spec.nameEn);
    assert.equal(def.passiveEffect.localizedName.en, spec.passiveName);
    assert.ok(def.passiveEffect.localizedDescription?.en);
    assert.ok(def.passiveEffect.localizedDescription?.th);
    assert.equal(def.signatureRiderId, null);
    assert.equal(def.signatureBonus, null);
    assert.equal(def.abilityStatus, 'IMPLEMENTED');
    assert.equal(def.available, true);
    assert.equal((def.passiveEffect.valuesByRank[0] as Record<string, number>)[spec.key], spec.val);
  }
});

// 3. Strict Class Restrictions (position P1/P2/P3 irrelevant)
runTest('3. Strict class restriction blocks incompatible classes regardless of team position', () => {
  const roster = createAllOwnedRoster();
  let inv = makeRichInventory();
  const atk = createSignatureCardInstance('card_sr_gen_atk_001', { instanceId: 'sc_cls_atk' });
  const def = createSignatureCardInstance('card_sr_gen_def_001', { instanceId: 'sc_cls_def' });
  const sup = createSignatureCardInstance('card_sr_gen_sup_001', { instanceId: 'sc_cls_sup' });
  inv = { ...inv, signatureCardInstances: { [atk.instanceId]: atk, [def.instanceId]: def, [sup.instanceId]: sup } };

  // Decade (DPS), Agito (TANK), W (SUPPORT)
  assert.equal(equipSignatureCard(inv, roster, atk.instanceId, 'heisei_02_agito').ok, false);
  assert.equal(equipSignatureCard(inv, roster, atk.instanceId, 'heisei_11_w').ok, false);
  assert.equal(equipSignatureCard(inv, roster, def.instanceId, 'heisei_10_decade').ok, false);
  assert.equal(equipSignatureCard(inv, roster, sup.instanceId, 'heisei_10_decade').ok, false);

  // DPS works in P3, SUPPORT works in P1, TANK works in P2
  const { session } = buildTestSession([
    { riderId: 'heisei_11_w', cardId: 'card_sr_gen_sup_001', slot: 'P1' },
    { riderId: 'heisei_02_agito', cardId: 'card_sr_gen_def_001', slot: 'P2' },
    { riderId: 'heisei_10_decade', cardId: 'card_sr_gen_atk_001', slot: 'P3' },
  ]);
  assert.equal(session.playerUnits.find((u) => u.riderId === 'heisei_10_decade')?.signatureCardSnapshot?.highHpTargetDmgPercent, 12);
  assert.equal(session.playerUnits.find((u) => u.riderId === 'heisei_02_agito')?.signatureCardSnapshot?.highHpDmgReductionPercent, 9);
  assert.equal(session.playerUnits.find((u) => u.riderId === 'heisei_11_w')?.signatureCardSnapshot?.lowHpOutgoingHealPercent, 15);
});

// 4. SR-ATK-001 Opening Edge
runTest('4. Opening Edge grants +12% direct DMG vs HP>=70% per target independently and excludes DoT', () => {
  let { session } = buildTestSession([
    { riderId: 'heisei_10_decade', cardId: 'card_sr_gen_atk_001', slot: 'P1' },
  ]);
  session = cloneEnemies(session, 2);
  const attacker = session.playerUnits[0];
  const enemyHigh = session.enemyUnits[0];
  const enemyLow = session.enemyUnits[1];
  session = setUnitHp(session, enemyHigh.battleUnitId, Math.ceil(enemyHigh.maxHp * 0.7));
  session = setUnitHp(session, enemyLow.battleUnitId, Math.floor(enemyLow.maxHp * 0.69));

  const hitHigh = calculateDamageInSession(session, {
    attackerBattleUnitId: attacker.battleUnitId,
    targetBattleUnitId: enemyHigh.battleUnitId,
    damageType: 'direct',
    damageSource: 'active',
    scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
    canCritical: false,
    canBlock: false,
  });
  const hitLow = calculateDamageInSession(session, {
    attackerBattleUnitId: attacker.battleUnitId,
    targetBattleUnitId: enemyLow.battleUnitId,
    damageType: 'direct',
    damageSource: 'active',
    scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
    canCritical: false,
    canBlock: false,
  });
  const dotHigh = calculateDamageInSession(session, {
    attackerBattleUnitId: attacker.battleUnitId,
    targetBattleUnitId: enemyHigh.battleUnitId,
    damageType: 'damageOverTime',
    damageSource: 'statusEffect',
    scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
    canCritical: false,
    canBlock: false,
  });

  assert.ok(hitHigh.ok && hitLow.ok && dotHigh.ok);
  assert.ok(Math.abs(hitHigh.data.modifierBreakdown.skillModifierMultiplier - 1.12) < 1e-6);
  assert.equal(hitLow.data.modifierBreakdown.skillModifierMultiplier, 1);
  assert.equal(dotHigh.data.modifierBreakdown.skillModifierMultiplier, 1);
  assert.ok(hitHigh.data.calculatedDamage > hitLow.data.calculatedDamage);
});

// 5. SR-ATK-002 Crimson Momentum (Rising Force)
runTest('5. Rising Force boosts next Active Skill +15%, multi-hit, excludes Ultimate, refreshes without stacking, expires end of turn', () => {
  let { session } = buildTestSession([
    { riderId: 'heisei_10_decade', cardId: 'card_sr_gen_atk_002', slot: 'P1' },
  ]);
  const actor = session.playerUnits[0];
  const enemy = session.enemyUnits[0];

  // Baseline Active Skill without buff
  const baseActive = calculateDamageInSession(session, {
    attackerBattleUnitId: actor.battleUnitId,
    targetBattleUnitId: enemy.battleUnitId,
    damageType: 'direct',
    damageSource: 'active',
    scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
    canCritical: false,
    canBlock: false,
  });
  assert.ok(baseActive.ok);
  assert.equal(baseActive.data.modifierBreakdown.skillModifierMultiplier, 1);

  // Grant Rising Force after Basic Attack
  session = applyCardRisingForceAfterBasicAction(session, actor.battleUnitId, 'act_basic_1');
  // Repeat Basic Attack -> refreshes, must NOT stack
  session = applyCardRisingForceAfterBasicAction(session, actor.battleUnitId, 'act_basic_2');
  const rfList = session.playerUnits[0].statusEffects.filter((s) => s.statusId === CARD_RISING_FORCE_STATUS_ID);
  assert.equal(rfList.length, 1);
  assert.equal(rfList[0].stacks, 1);
  assert.equal(rfList[0].remainingActions, 1);

  // Active Skill gets +15% on EVERY hit of a multi-hit Active Skill
  const hit1 = calculateDamageInSession(session, {
    attackerBattleUnitId: actor.battleUnitId,
    targetBattleUnitId: enemy.battleUnitId,
    damageType: 'direct',
    damageSource: 'active',
    scalingComponents: [{ stat: 'ATK', multiplier: 0.6 }],
    canCritical: false,
    canBlock: false,
  });
  const hit2 = calculateDamageInSession(session, {
    attackerBattleUnitId: actor.battleUnitId,
    targetBattleUnitId: enemy.battleUnitId,
    damageType: 'direct',
    damageSource: 'active',
    scalingComponents: [{ stat: 'ATK', multiplier: 0.6 }],
    canCritical: false,
    canBlock: false,
  });
  assert.ok(hit1.ok && hit2.ok);
  assert.ok(Math.abs(hit1.data.modifierBreakdown.skillModifierMultiplier - 1.15) < 1e-6);
  assert.ok(Math.abs(hit2.data.modifierBreakdown.skillModifierMultiplier - 1.15) < 1e-6);

  // Ultimate skill MUST NOT receive Rising Force bonus
  const ultHit = calculateDamageInSession(session, {
    attackerBattleUnitId: actor.battleUnitId,
    targetBattleUnitId: enemy.battleUnitId,
    damageType: 'direct',
    damageSource: 'ultimate',
    scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
    canCritical: false,
    canBlock: false,
  });
  assert.ok(ultHit.ok);
  assert.equal(ultHit.data.modifierBreakdown.skillModifierMultiplier, 1);

  // End of wearer's next turn consumes / expires Rising Force ONCE
  session = decrementActionCountStatuses(session, actor.battleUnitId, []);
  assert.equal(
    session.playerUnits[0].statusEffects.some((s) => s.statusId === CARD_RISING_FORCE_STATUS_ID),
    false
  );

  // Subsequent Active Skill returns to normal multiplier
  const postExpire = calculateDamageInSession(session, {
    attackerBattleUnitId: actor.battleUnitId,
    targetBattleUnitId: enemy.battleUnitId,
    damageType: 'direct',
    damageSource: 'active',
    scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
    canCritical: false,
    canBlock: false,
  });
  assert.ok(postExpire.ok);
  assert.equal(postExpire.data.modifierBreakdown.skillModifierMultiplier, 1);
});

// 6. SR-DEF-001 Unbroken Fortress (Fortress Guard)
runTest('6. Unbroken Fortress reduces incoming DMG -9% at HP>=70%, deactivates below, reactivates when healed, respects cap', () => {
  let { session } = buildTestSession([
    { riderId: 'heisei_02_agito', cardId: 'card_sr_gen_def_001', slot: 'P1' },
  ]);
  const tank = session.playerUnits[0];
  const enemy = session.enemyUnits[0];

  // Exactly 70% HP -> active
  session = setUnitHp(session, tank.battleUnitId, Math.ceil(tank.maxHp * 0.7));
  const hit70 = calculateDamageInSession(session, {
    attackerBattleUnitId: enemy.battleUnitId,
    targetBattleUnitId: tank.battleUnitId,
    damageType: 'direct',
    damageSource: 'basic',
    scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
    canCritical: false,
    canBlock: false,
  });
  // Drop below 70% -> inactive
  session = setUnitHp(session, tank.battleUnitId, Math.floor(tank.maxHp * 0.65));
  const hit65 = calculateDamageInSession(session, {
    attackerBattleUnitId: enemy.battleUnitId,
    targetBattleUnitId: tank.battleUnitId,
    damageType: 'direct',
    damageSource: 'basic',
    scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
    canCritical: false,
    canBlock: false,
  });
  // Healed back to 80% -> reactivated
  session = setUnitHp(session, tank.battleUnitId, Math.floor(tank.maxHp * 0.8));
  const hit80 = calculateDamageInSession(session, {
    attackerBattleUnitId: enemy.battleUnitId,
    targetBattleUnitId: tank.battleUnitId,
    damageType: 'direct',
    damageSource: 'basic',
    scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
    canCritical: false,
    canBlock: false,
  });

  // Cap check with existing 60% reduction modifier -> total reduction must not exceed 65%
  const hitCapped = calculateDamageInSession(session, {
    attackerBattleUnitId: enemy.battleUnitId,
    targetBattleUnitId: tank.battleUnitId,
    damageType: 'direct',
    damageSource: 'basic',
    scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
    modifiers: [
      {
        id: 'test_heavy_dr',
        category: 'damageReceivedReduction',
        value: 0.6,
        label: 'Test DR',
        appliesToDirect: true,
        appliesToDot: false,
        appliesToTrueDamage: false,
      },
    ],
    canCritical: false,
    canBlock: false,
  });

  assert.ok(hit70.ok && hit65.ok && hit80.ok && hitCapped.ok);
  assert.ok(Math.abs(hit70.data.modifierBreakdown.damageReceivedReductionMultiplier - 0.91) < 1e-6);
  assert.equal(hit65.data.modifierBreakdown.damageReceivedReductionMultiplier, 1);
  assert.ok(Math.abs(hit80.data.modifierBreakdown.damageReceivedReductionMultiplier - 0.91) < 1e-6);
  assert.ok(hitCapped.data.modifierBreakdown.damageReceivedReductionMultiplier >= 0.35 - 1e-6);
});

// 7. SR-DEF-002 Guardian's Resolve (Endurance)
runTest('7. Guardian’s Resolve applies +10% DEF post-hit, no retroactive reduction, refreshes w/o stacking, expires, ignores lethal', () => {
  let { session } = buildTestSession([
    { riderId: 'heisei_02_agito', cardId: 'card_sr_gen_def_002', slot: 'P1' },
  ]);
  const tank = session.playerUnits[0];
  const enemy = session.enemyUnits[0];
  const baseDef = tank.effectiveStats.defense;

  // Trigger hit — must NOT reduce the triggering hit retroactively
  const preCalc = calculateDamageInSession(session, {
    attackerBattleUnitId: enemy.battleUnitId,
    targetBattleUnitId: tank.battleUnitId,
    damageType: 'direct',
    damageSource: 'basic',
    scalingComponents: [{ stat: 'ATK', multiplier: 0.25 }],
    canCritical: false,
    canBlock: false,
  });
  assert.ok(preCalc.ok);

  const hit1 = calculateAndApplyDamage(session, {
    attackerBattleUnitId: enemy.battleUnitId,
    targetBattleUnitId: tank.battleUnitId,
    damageType: 'direct',
    damageSource: 'basic',
    scalingComponents: [{ stat: 'ATK', multiplier: 0.25 }],
    canCritical: false,
    canBlock: false,
  });
  assert.ok(hit1.ok);
  assert.equal(hit1.data.result.calculatedDamage, preCalc.data.calculatedDamage);
  session = hit1.data.session;

  const tankAfter1 = session.playerUnits[0];
  assert.equal(tankAfter1.effectiveStats.defense, Math.round(tankAfter1.baseStats.defense * 1.1));
  assert.ok(tankAfter1.effectiveStats.defense > baseDef);
  assert.equal(tankAfter1.statusEffects.filter((s) => s.statusId === CARD_ENDURANCE_STATUS_ID).length, 1);

  // Second hit refreshes duration without stacking
  const hit2 = calculateAndApplyDamage(session, {
    attackerBattleUnitId: enemy.battleUnitId,
    targetBattleUnitId: tank.battleUnitId,
    damageType: 'direct',
    damageSource: 'basic',
    scalingComponents: [{ stat: 'ATK', multiplier: 0.25 }],
    canCritical: false,
    canBlock: false,
  });
  assert.ok(hit2.ok);
  session = hit2.data.session;
  const tankAfter2 = session.playerUnits[0];
  assert.equal(tankAfter2.statusEffects.filter((s) => s.statusId === CARD_ENDURANCE_STATUS_ID).length, 1);
  assert.equal(tankAfter2.effectiveStats.defense, Math.round(tankAfter2.baseStats.defense * 1.1));

  // Expires at end of wearer's next turn
  session = decrementActionCountStatuses(session, tank.battleUnitId, []);
  assert.equal(session.playerUnits[0].effectiveStats.defense, baseDef);
  assert.equal(session.playerUnits[0].statusEffects.some((s) => s.statusId === CARD_ENDURANCE_STATUS_ID), false);

  // Lethal hit must NOT apply Endurance
  session = setUnitHp(session, tank.battleUnitId, 1);
  const lethal = calculateAndApplyDamage(session, {
    attackerBattleUnitId: enemy.battleUnitId,
    targetBattleUnitId: tank.battleUnitId,
    damageType: 'direct',
    damageSource: 'ultimate',
    scalingComponents: [{ stat: 'ATK', multiplier: 10.0 }],
    canCritical: false,
    canBlock: false,
  });
  assert.ok(lethal.ok);
  assert.equal(lethal.data.result.hpAfter, 0);
  assert.equal(
    lethal.data.session.playerUnits[0].statusEffects.some((s) => s.statusId === CARD_ENDURANCE_STATUS_ID),
    false
  );
});

// 8. SR-SUP-001 Merciful Light (Emergency Recovery)
runTest('8. Merciful Light boosts outgoing heal +15% per target below 50% HP, respects max HP, never revives', () => {
  let { session } = buildTestSession([
    { riderId: 'heisei_11_w', cardId: 'card_sr_gen_sup_001', slot: 'P1' },
    { riderId: 'heisei_02_agito', slot: 'P2' },
    { riderId: 'heisei_10_decade', slot: 'P3' },
  ]);
  const healer = session.playerUnits.find((u) => u.riderId === 'heisei_11_w')!;
  const allyLow = session.playerUnits.find((u) => u.riderId === 'heisei_02_agito')!;
  const allyHigh = session.playerUnits.find((u) => u.riderId === 'heisei_10_decade')!;

  session = setUnitHp(session, allyLow.battleUnitId, Math.floor(allyLow.maxHp * 0.4));
  session = setUnitHp(session, allyHigh.battleUnitId, Math.floor(allyHigh.maxHp * 0.6));

  const healEffect = {
    effectType: 'HEAL' as const,
    target: 'ALL_ALLIES' as const,
    flatValue: 100,
  };

  const resLow = calculateHealing({
    caster: healer,
    target: session.playerUnits.find((u) => u.battleUnitId === allyLow.battleUnitId)!,
    effect: healEffect,
    skillId: 'test_heal',
    sourceEffectKey: 'k_low',
  });
  const resHigh = calculateHealing({
    caster: healer,
    target: session.playerUnits.find((u) => u.battleUnitId === allyHigh.battleUnitId)!,
    effect: healEffect,
    skillId: 'test_heal',
    sourceEffectKey: 'k_high',
  });
  const baseHealBonus = healer.effectiveStats.healingBonus ?? 0;
  assert.equal(resLow.calculatedHeal, Math.round(100 * (1 + (baseHealBonus + 15) / 100)));
  assert.equal(resHigh.calculatedHeal, Math.round(100 * (1 + baseHealBonus / 100)));
  assert.equal(resLow.healingBonusPercent - resHigh.healingBonusPercent, 15);

  // Respects max HP clamp
  const almostFull = { ...allyLow, currentHp: allyLow.maxHp - 20 };
  const resClamp = calculateHealing({
    caster: healer,
    target: almostFull,
    effect: healEffect,
    skillId: 'test_heal',
    sourceEffectKey: 'k_clamp',
  });
  assert.equal(resClamp.hpAfter, almostFull.maxHp);
  assert.equal(resClamp.actualHpRestored, 20);
  assert.ok(resClamp.overhealing > 0);

  // Never revives defeated unit
  const deadAlly = { ...allyLow, currentHp: 0, lifeState: 'defeated' as const };
  const resDead = calculateHealing({
    caster: healer,
    target: deadAlly,
    effect: healEffect,
    skillId: 'test_heal',
    sourceEffectKey: 'k_dead',
  });
  assert.equal(resDead.calculatedHeal, 0);
  assert.equal(resDead.skippedDefeated, true);
});

// 9. SR-SUP-002 Tactical Link (Protective Support)
runTest('9. Tactical Link buffs DEF +8% on lowest HP% affected living ally excl. wearer, tie-breaks deterministically, once/turn, refreshes', () => {
  let { session } = buildTestSession([
    { riderId: 'heisei_11_w', cardId: 'card_sr_gen_sup_002', slot: 'P1' },
    { riderId: 'heisei_02_agito', slot: 'P2' },
    { riderId: 'heisei_10_decade', slot: 'P3' },
  ]);
  const sup = session.playerUnits.find((u) => u.riderId === 'heisei_11_w')!;
  const a1 = session.playerUnits.find((u) => u.riderId === 'heisei_02_agito')!;
  const a2 = session.playerUnits.find((u) => u.riderId === 'heisei_10_decade')!;

  // Set equal HP% on a1 and a2 to verify deterministic tie-break (battleUnitId ascending)
  session = setUnitHp(session, a1.battleUnitId, Math.floor(a1.maxHp * 0.5));
  session = setUnitHp(session, a2.battleUnitId, Math.floor(a2.maxHp * 0.5));
  const expectedWinnerId = [a1.battleUnitId, a2.battleUnitId].sort((x, y) => x.localeCompare(y))[0];
  const expectedLoserId = expectedWinnerId === a1.battleUnitId ? a2.battleUnitId : a1.battleUnitId;

  // Trigger with self included — wearer must be excluded
  session = applyCardTacticalLinkAfterActiveSupport(
    session,
    sup.battleUnitId,
    [sup.battleUnitId, a1.battleUnitId, a2.battleUnitId],
    'act_tl_1',
    recalculateUnitStatsAndTiming
  );
  // Duplicate call with same actionId must be a no-op
  session = applyCardTacticalLinkAfterActiveSupport(
    session,
    sup.battleUnitId,
    [a1.battleUnitId, a2.battleUnitId],
    'act_tl_1',
    recalculateUnitStatsAndTiming
  );

  const winner = session.playerUnits.find((u) => u.battleUnitId === expectedWinnerId)!;
  const loser = session.playerUnits.find((u) => u.battleUnitId === expectedLoserId)!;
  const supAfter = session.playerUnits.find((u) => u.battleUnitId === sup.battleUnitId)!;

  assert.equal(winner.effectiveStats.defense, Math.round(winner.baseStats.defense * 1.08));
  assert.equal(winner.statusEffects.filter((s) => s.statusId === CARD_TACTICAL_LINK_STATUS_ID).length, 1);
  assert.equal(loser.statusEffects.some((s) => s.statusId === CARD_TACTICAL_LINK_STATUS_ID), false);
  assert.equal(supAfter.statusEffects.some((s) => s.statusId === CARD_TACTICAL_LINK_STATUS_ID), false);

  // Trigger again next turn -> refreshes without stacking
  session = applyCardTacticalLinkAfterActiveSupport(
    session,
    sup.battleUnitId,
    [winner.battleUnitId],
    'act_tl_2',
    recalculateUnitStatsAndTiming
  );
  const winnerRefreshed = session.playerUnits.find((u) => u.battleUnitId === expectedWinnerId)!;
  assert.equal(winnerRefreshed.statusEffects.filter((s) => s.statusId === CARD_TACTICAL_LINK_STATUS_ID).length, 1);
  assert.equal(winnerRefreshed.effectiveStats.defense, Math.round(winner.baseStats.defense * 1.08));

  // Expires at end of target's next turn
  session = decrementActionCountStatuses(session, expectedWinnerId, []);
  const winnerExpired = session.playerUnits.find((u) => u.battleUnitId === expectedWinnerId)!;
  assert.equal(winnerExpired.statusEffects.some((s) => s.statusId === CARD_TACTICAL_LINK_STATUS_ID), false);
  assert.equal(winnerExpired.effectiveStats.defense, winner.baseStats.defense);

  // Self-only support must NOT trigger
  session = applyCardTacticalLinkAfterActiveSupport(
    session,
    sup.battleUnitId,
    [sup.battleUnitId],
    'act_tl_self',
    recalculateUnitStatsAndTiming
  );
  assert.equal(
    session.playerUnits.some((u) => u.statusEffects.some((s) => s.statusId === CARD_TACTICAL_LINK_STATUS_ID)),
    false
  );
});

// 10. Summon Pool & Probability Integrity
runTest('10. Card banners include all 6 General SR Cards (12 SR total), keep 10,000 bps, exclude pending cards, Rider banners untouched', () => {
  const cardStd = getSummonBannerById(STANDARD_CARD_BANNER_ID)!;
  const cardFeat = getSummonBannerById(FEATURED_CARD_BANNER_ID)!;
  const riderStd = getSummonBannerById(STANDARD_RIDER_BANNER_ID)!;
  const riderFeat = getSummonBannerById(FEATURED_RIDER_BANNER_ID)!;

  assert.equal(getBannerRarityTotalBps(cardStd), 10_000);
  assert.equal(getBannerRarityTotalBps(cardFeat), 10_000);
  assert.equal(getBannerRarityTotalBps(riderStd), 10_000);
  assert.equal(getBannerRarityTotalBps(riderFeat), 10_000);

  const pool = getBannerPoolByRarity(cardStd);
  assert.equal(pool.R.length, 6);
  assert.equal(pool.SR.length, 12); // 6 Signature SR + 6 General SR
  const availIds = new Set(getAllAvailableSignatureCards().map((c) => c.cardId));
  for (const spec of SR_SPECS) {
    assert.ok(pool.SR.includes(spec.cardId), `Missing ${spec.cardId} in SR pool`);
    assert.ok(availIds.has(spec.cardId));
  }
  assert.equal(pool.SSR.includes('card_ssr_gen_atk_001'), true);
  assert.equal(pool.SSR.includes('card_ssr_gaim_golden_fruit_ward'), false);
  assert.equal(getBannerPoolByRarity(riderStd).R.length, 0);

  // Pull an SR card cleanly (rng=0.35 falls inside SR 33% band: UR 0.02 + SSR 0.15 = 0.17..0.50)
  const roster = createAllOwnedRoster();
  const inv = makeRichInventory();
  const pullRes = executeSummonTransaction(roster, inv, {
    transactionId: 'tx_sr_card_01',
    bannerId: STANDARD_CARD_BANNER_ID,
    quantity: 1,
    rng: seqRng([0.35, 0.99]),
  });
  assert.equal(pullRes.ok, true);
  if (pullRes.ok) {
    assert.equal(pullRes.receipt.results[0].rarity, 'SR');
    assert.equal(pullRes.receipt.results[0].rewardKind, 'SIGNATURE_CARD');
  }
});

// 11. Persistence, Migration, Upgrade/Rank-Up, Universal Inventory & No Auto-Grant
runTest('11. SR cards persist via migration, obey upgrade/rank-up/lock rules, appear in Universal Inventory, and are never auto-granted', () => {
  const freshInv = createEmptyInventory();
  assert.equal(Object.keys(freshInv.signatureCardInstances ?? {}).length, 0);

  const c1 = createSignatureCardInstance('card_sr_gen_atk_001', { instanceId: 'sc_sr_p1' });
  const c2 = createSignatureCardInstance('card_sr_gen_atk_001', { instanceId: 'sc_sr_p2' });
  let inv: PlayerInventoryState = {
    ...makeRichInventory(),
    signatureCardInstances: { [c1.instanceId]: c1, [c2.instanceId]: c2 },
  };
  const up = upgradeSignatureCardLevel(inv, c1.instanceId, { [CARD_EXP_MATERIAL_ID.BASIC]: 2 });
  assert.equal(up.ok, true);
  inv = up.nextInventory;

  const locked = setSignatureCardLock(inv, c2.instanceId, true).nextInventory;
  assert.equal(rankUpSignatureCard(locked, c1.instanceId, [c2.instanceId]).ok, false);

  const rk = rankUpSignatureCard(inv, c1.instanceId, [c2.instanceId]);
  assert.equal(rk.ok, true);
  inv = rk.nextInventory;

  const migrated = normalizeSignatureCardInstancesForMigration(inv.signatureCardInstances);
  assert.equal(migrated[c1.instanceId].level, inv.signatureCardInstances![c1.instanceId].level);
  assert.equal(migrated[c1.instanceId].rank, 2);
  assert.equal(migrated[c2.instanceId], undefined);

  const roster = createAllOwnedRoster();
  const entries = buildUniversalInventoryEntries(inv, roster);
  assert.ok(entries.some((e) => e.kind === 'signatureCard' && e.definition.cardId === 'card_sr_gen_atk_001'));
});

console.log(`SUMMARY: ${passed} passed, ${failed} failed (total ${passed + failed})`);
if (failed > 0) process.exit(1);
