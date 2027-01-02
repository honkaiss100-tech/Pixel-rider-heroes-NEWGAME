/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Master Validation Suite for Phase 04-R2-C
 * (Six General SSR Cards: Art Import, Advanced Passive Integration, Combat Runtime, Gacha & Persistence)
 *
 * Run with: npx tsx src/cards/masterBatch04R2CTests.ts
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
  CARD_COMMANDER_STATUS_ID,
  CARD_DIVINE_GRACE_STATUS_ID,
  CARD_IRON_DOMINION_STATUS_ID,
  CARD_SACRED_PROTECTION_STATUS_ID,
  applyCardCommanderAfterActiveSupport,
  applyCardDivineGraceAfterHeal,
  applyCardIronDominionAfterActiveSkill,
  consumeSacredProtectionAfterAction,
  restoreSacredProtectionAtTurnStart,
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
import { STANDARD_EQUIPMENT_SLOTS } from '../progression/equipmentDatabase';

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
    gold: 1_000_000,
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
  members: readonly { riderId: string; cardId: string; slot: 'P1' | 'P2' | 'P3' }[]
): { session: CombatSession; roster: PlayerRosterSaveData; inventory: PlayerInventoryState } {
  const roster = createAllOwnedRoster();
  let inv = makeRichInventory();
  const instances: Record<string, ReturnType<typeof createSignatureCardInstance>> = {};
  for (let i = 0; i < members.length; i += 1) {
    const inst = createSignatureCardInstance(members[i].cardId, { instanceId: `sc_ssr_t_${i}` });
    instances[inst.instanceId] = inst;
  }
  inv = { ...inv, signatureCardInstances: instances };
  for (let i = 0; i < members.length; i += 1) {
    const res = equipSignatureCard(inv, roster, `sc_ssr_t_${i}`, members[i].riderId);
    assert.equal(res.ok, true, `Failed to equip ${members[i].cardId} on ${members[i].riderId}`);
    inv = res.nextInventory;
  }

  const slots: TeamPreset['slots'] = { P1: null, P2: null, P3: null };
  for (const m of members) {
    slots[m.slot] = { riderId: m.riderId, formId: null };
  }
  const preset: TeamPreset = { id: 'p_04r2c', name: 'Phase 04-R2-C Test', slots };
  const snapRes = buildBattleEntrySnapshot(preset, roster, { stageId: 'stage_1_1', inventory: inv });
  assert.equal(snapRes.ok, true);
  assert.ok(snapRes.snapshot);
  const session = initializeCombatSessionFromSnapshot(snapRes.snapshot!, {
    stageCode: '1-1',
    stageName: 'Test',
  });
  return { session, roster, inventory: inv };
}

function setUnitHp(session: CombatSession, unitId: string, hp: number, maxHp?: number): CombatSession {
  const update = (u: CombatUnit): CombatUnit => {
    if (u.battleUnitId !== unitId) return u;
    const nextMax = maxHp ?? u.maxHp;
    const clampedHp = Math.max(0, Math.min(nextMax, hp));
    return {
      ...u,
      maxHp: nextMax,
      currentHp: clampedHp,
      lifeState: clampedHp > 0 ? 'alive' : 'defeated',
    };
  };
  return {
    ...session,
    playerUnits: session.playerUnits.map(update),
    enemyUnits: session.enemyUnits.map(update),
  };
}

function setUnitAtk(session: CombatSession, unitId: string, atk: number): CombatSession {
  const update = (u: CombatUnit): CombatUnit =>
    u.battleUnitId === unitId
      ? {
          ...u,
          baseStats: { ...u.baseStats, attack: atk },
          effectiveStats: { ...u.effectiveStats, attack: atk },
        }
      : u;
  return {
    ...session,
    playerUnits: session.playerUnits.map(update),
    enemyUnits: session.enemyUnits.map(update),
  };
}

function addExtraEnemy(session: CombatSession, count: number): CombatSession {
  const base = session.enemyUnits[0];
  const extras: CombatUnit[] = [];
  for (let i = 1; i < count; i += 1) {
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

console.log('=== PHASE 04-R2-C GENERAL SSR CARD VALIDATION SUITE ===');

const SSR_SPECS = [
  {
    cardId: 'card_ssr_gen_atk_001',
    code: 'SSR-ATK-001',
    nameEn: 'Final Verdict',
    cls: 'DPS',
    passiveName: 'Execution',
    keys: { lowHpTargetDmgPercent: 18 },
  },
  {
    cardId: 'card_ssr_gen_atk_002',
    code: 'SSR-ATK-002',
    nameEn: 'Absolute Precision',
    cls: 'DPS',
    passiveName: 'Perfect Focus',
    keys: { criticalRate: 8, criticalDamage: 15 },
  },
  {
    cardId: 'card_ssr_gen_def_001',
    code: 'SSR-DEF-001',
    nameEn: 'Eternal Aegis',
    cls: 'TANK',
    passiveName: 'Sacred Protection',
    keys: { firstAttackDmgReductionPercent: 18 },
  },
  {
    cardId: 'card_ssr_gen_def_002',
    code: 'SSR-DEF-002',
    nameEn: 'Titan’s Will',
    cls: 'TANK',
    passiveName: 'Iron Dominion',
    keys: { hpPercent: 10, activeSkillSelfDefUpPercent: 15 },
  },
  {
    cardId: 'card_ssr_gen_sup_001',
    code: 'SSR-SUP-001',
    nameEn: 'Radiant Covenant',
    cls: 'SUPPORT',
    passiveName: 'Divine Grace',
    keys: { healingBonus: 12, lowHpHealAllyDefUpPercent: 10 },
  },
  {
    cardId: 'card_ssr_gen_sup_002',
    code: 'SSR-SUP-002',
    nameEn: 'Battle Symphony',
    cls: 'SUPPORT',
    passiveName: 'Commander',
    keys: { battleSymphonyAllyAtkUpPercent: 10 },
  },
] as const;

// 1. Artwork manifest & disk verification (18 total: 6 R + 6 SR + 6 SSR)
runTest('1. All 6 General SSR artworks are mapped in manifest and exist on disk (18 total FINAL)', () => {
  assert.equal(CARD_ASSET_MANIFEST_STATS.totalSuppliedInBatch04R2, 6);
  assert.equal(CARD_ASSET_MANIFEST_STATS.totalSuppliedInBatch04R2B, 6);
  assert.equal(CARD_ASSET_MANIFEST_STATS.totalSuppliedInBatch04R2C, 6);
  assert.equal(CARD_ASSET_MANIFEST_STATS.successfullyImportedCount, 18);
  assert.equal(CARD_ASSET_MANIFEST_STATS.unassignedPendingCount, 0);
  assert.equal(UNASSIGNED_SUPPLIED_CARD_ART_MANIFEST.length, 0);

  for (const spec of SSR_SPECS) {
    const entry = MAPPED_CARD_ASSET_BY_CARD_ID[spec.cardId];
    assert.ok(entry, `Missing manifest entry for ${spec.cardId}`);
    assert.equal(entry.artStatus, 'FINAL');
    assert.equal(entry.referenceCode, spec.code);
    const diskPath = path.join(process.cwd(), 'public', entry.assetPath);
    assert.ok(fs.existsSync(diskPath), `Missing image on disk: ${diskPath}`);
  }
});

// 2. Registry definitions, EN/TH descriptions, flat R1-R5, zero Signature Bonus
runTest('2. All 6 General SSR definitions match finalized specs with EN/TH copy and no Signature Bonus', () => {
  const summary = getCardCollectionSummary();
  assert.equal(summary.totalRegistered, 38);
  assert.equal(summary.generalRTotal, 6);
  assert.equal(summary.generalSrTotal, 6);
  assert.equal(summary.generalSsrTotal, 6);
  assert.equal(summary.availableCount, 35); // 17 active Signature + 6 R + 6 SR + 6 SSR
  assert.equal(summary.pendingSpecCount, 3); // 3 pending Signature (Gaim, Drive, Ex-Aid)
  assert.equal(summary.finalArtCount, 18);

  for (const spec of SSR_SPECS) {
    const def = SIGNATURE_CARD_BY_ID[spec.cardId];
    assert.ok(def, `Missing def ${spec.cardId}`);
    assert.equal(def.cardKind, 'GENERAL');
    assert.equal(def.rarity, 'SSR');
    assert.equal(def.requiredClass, spec.cls);
    assert.equal(def.localizedName.en, spec.nameEn);
    assert.equal(def.passiveEffect.localizedName.en, spec.passiveName);
    assert.ok(def.passiveEffect.localizedDescription?.en);
    assert.ok(def.passiveEffect.localizedDescription?.th);
    assert.equal(def.signatureRiderId, null);
    assert.equal(def.signatureBonus, null);
    assert.equal(def.abilityStatus, 'IMPLEMENTED');
    assert.equal(def.available, true);
    for (let rankIdx = 0; rankIdx < 5; rankIdx += 1) {
      const vals = def.passiveEffect.valuesByRank[rankIdx] as Record<string, number>;
      for (const [k, expected] of Object.entries(spec.keys)) {
        assert.equal(vals[k], expected, `${spec.cardId} rank ${rankIdx + 1} ${k} mismatch`);
      }
    }
  }
});

// 3. Final Verdict (SSR-ATK-001): exact 40% HP boundary, Basic/Active/Ult, per-target, DoT/true excluded
runTest('3. Final Verdict activates at exact 40% HP on Basic/Active/Ult, evaluates per-target, excludes DoT/true', () => {
  let { session } = buildTestSession([
    { riderId: 'heisei_10_decade', cardId: 'card_ssr_gen_atk_001', slot: 'P1' },
  ]);
  session = addExtraEnemy(session, 2);
  const atk = session.playerUnits[0];
  const eLow = session.enemyUnits[0];
  const eHigh = session.enemyUnits[1];

  session = setUnitHp(session, eLow.battleUnitId, 400, 1000); // exact 40%
  session = setUnitHp(session, eHigh.battleUnitId, 401, 1000); // just above 40%

  for (const src of ['basic', 'active', 'ultimate'] as const) {
    const hitExact40 = calculateDamageInSession(session, {
      attackerBattleUnitId: atk.battleUnitId,
      targetBattleUnitId: eLow.battleUnitId,
      damageType: 'direct',
      damageSource: src,
      scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
      canCritical: false,
      canBlock: false,
    });
    const hitAbove40 = calculateDamageInSession(session, {
      attackerBattleUnitId: atk.battleUnitId,
      targetBattleUnitId: eHigh.battleUnitId,
      damageType: 'direct',
      damageSource: src,
      scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
      canCritical: false,
      canBlock: false,
    });
    assert.ok(hitExact40.ok && hitAbove40.ok);
    assert.ok(
      Math.abs(hitExact40.data.modifierBreakdown.skillModifierMultiplier - 1.18) < 1e-6,
      `Expected +18% on ${src} at exact 40% HP`
    );
    assert.equal(hitAbove40.data.modifierBreakdown.skillModifierMultiplier, 1);
    assert.ok(hitExact40.data.calculatedDamage > hitAbove40.data.calculatedDamage);
  }

  // DoT and True Damage excluded even at 20% HP
  session = setUnitHp(session, eLow.battleUnitId, 200, 1000);
  const dotHit = calculateDamageInSession(session, {
    attackerBattleUnitId: atk.battleUnitId,
    targetBattleUnitId: eLow.battleUnitId,
    damageType: 'damageOverTime',
    damageSource: 'statusEffect',
    scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
    canCritical: false,
    canBlock: false,
  });
  const trueHit = calculateDamageInSession(session, {
    attackerBattleUnitId: atk.battleUnitId,
    targetBattleUnitId: eLow.battleUnitId,
    damageType: 'true',
    damageSource: 'active',
    scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
    canCritical: false,
    canBlock: false,
  });
  assert.ok(dotHit.ok && trueHit.ok);
  assert.equal(dotHit.data.modifierBreakdown.skillModifierMultiplier, 1);
  assert.equal(trueHit.data.modifierBreakdown.skillModifierMultiplier, 1);
});

// 4. Absolute Precision (SSR-ATK-002): +8 pp CRIT Rate & +15 pp CRIT DMG, removed on unequip
runTest('4. Absolute Precision grants +8 pp CRIT Rate and +15 pp CRIT DMG with no duplicates and clean unequip', () => {
  const roster = createAllOwnedRoster();
  const baseInv = makeRichInventory();
  const rider = RIDER_BY_ID.heisei_10_decade;

  const baseStats = calculateCharacterStatsForRoster(rider, roster, { inventory: baseInv });
  const card = createSignatureCardInstance('card_ssr_gen_atk_002', { instanceId: 'sc_ssr_prec' });
  const eqInv = equipSignatureCard(
    { ...baseInv, signatureCardInstances: { [card.instanceId]: card } },
    roster,
    card.instanceId,
    rider.id
  ).nextInventory;
  const withCard = calculateCharacterStatsForRoster(rider, roster, { inventory: eqInv });

  assert.equal(withCard.finalStats.criticalRate - baseStats.finalStats.criticalRate, 8);
  assert.equal(withCard.finalStats.criticalDamage - baseStats.finalStats.criticalDamage, 15);

  // Unequip restores exact baseline
  const uneqInv: PlayerInventoryState = {
    ...eqInv,
    signatureCardInstances: {
      [card.instanceId]: { ...eqInv.signatureCardInstances![card.instanceId], assignedRiderId: null },
    },
  };
  const afterUneq = calculateCharacterStatsForRoster(rider, roster, { inventory: uneqInv });
  assert.equal(afterUneq.finalStats.criticalRate, baseStats.finalStats.criticalRate);
  assert.equal(afterUneq.finalStats.criticalDamage, baseStats.finalStats.criticalDamage);
});

// 5. Eternal Aegis (SSR-DEF-001): battle start, multi-hit same action, consume once, reset at turn start, DoT/true ignored, cap respected
runTest('5. Eternal Aegis reduces first eligible attack action (incl. multi-hit), consumes once, resets on turn start, ignores DoT/true, respects cap', () => {
  let { session } = buildTestSession([
    { riderId: 'heisei_02_agito', cardId: 'card_ssr_gen_def_001', slot: 'P1' },
  ]);
  const tank = session.playerUnits[0];
  const enemy = session.enemyUnits[0];

  // Available immediately at battle start
  const initSp = tank.statusEffects.find((s) => s.statusId === CARD_SACRED_PROTECTION_STATUS_ID);
  assert.ok(initSp && initSp.metadata?.available === true);

  // DoT does NOT trigger or consume Sacred Protection
  const dotRes = calculateAndApplyDamage(session, {
    attackerBattleUnitId: enemy.battleUnitId,
    targetBattleUnitId: tank.battleUnitId,
    damageType: 'damageOverTime',
    damageSource: 'statusEffect',
    scalingComponents: [{ stat: 'ATK', multiplier: 0.5 }],
    canCritical: false,
    canBlock: false,
  });
  assert.ok(dotRes.ok);
  assert.equal(dotRes.data.result.modifierBreakdown.damageReceivedReductionMultiplier, 1);
  session = dotRes.data.session;
  assert.equal(
    session.playerUnits[0].statusEffects.find((s) => s.statusId === CARD_SACRED_PROTECTION_STATUS_ID)?.metadata?.available,
    true
  );

  // True damage ignored
  const trueRes = calculateDamageInSession(session, {
    attackerBattleUnitId: enemy.battleUnitId,
    targetBattleUnitId: tank.battleUnitId,
    damageType: 'true',
    damageSource: 'active',
    scalingComponents: [{ stat: 'ATK', multiplier: 0.5 }],
    canCritical: false,
    canBlock: false,
  });
  assert.ok(trueRes.ok);
  assert.equal(trueRes.data.modifierBreakdown.damageReceivedReductionMultiplier, 1);

  // Multi-hit triggering action (exec_1): BOTH hits get -18% reduction
  const h1 = calculateAndApplyDamage(session, {
    attackerBattleUnitId: enemy.battleUnitId,
    targetBattleUnitId: tank.battleUnitId,
    abilityExecutionId: 'exec_enemy_1',
    damageType: 'direct',
    damageSource: 'active',
    scalingComponents: [{ stat: 'ATK', multiplier: 0.5 }],
    canCritical: false,
    canBlock: false,
  });
  assert.ok(h1.ok);
  assert.ok(Math.abs(h1.data.result.modifierBreakdown.damageReceivedReductionMultiplier - 0.82) < 1e-6);
  session = h1.data.session;

  const h2 = calculateAndApplyDamage(session, {
    attackerBattleUnitId: enemy.battleUnitId,
    targetBattleUnitId: tank.battleUnitId,
    abilityExecutionId: 'exec_enemy_1',
    damageType: 'direct',
    damageSource: 'active',
    scalingComponents: [{ stat: 'ATK', multiplier: 0.5 }],
    canCritical: false,
    canBlock: false,
  });
  assert.ok(h2.ok);
  assert.ok(Math.abs(h2.data.result.modifierBreakdown.damageReceivedReductionMultiplier - 0.82) < 1e-6);
  session = h2.data.session;

  // Complete triggering action -> consumed!
  session = consumeSacredProtectionAfterAction(session, ['exec_enemy_1']);
  assert.equal(
    session.playerUnits[0].statusEffects.find((s) => s.statusId === CARD_SACRED_PROTECTION_STATUS_ID)?.metadata?.available,
    false
  );

  // Second enemy action before wearer's next turn -> NO reduction
  const secondAct = calculateAndApplyDamage(session, {
    attackerBattleUnitId: enemy.battleUnitId,
    targetBattleUnitId: tank.battleUnitId,
    abilityExecutionId: 'exec_enemy_2',
    damageType: 'direct',
    damageSource: 'basic',
    scalingComponents: [{ stat: 'ATK', multiplier: 0.5 }],
    canCritical: false,
    canBlock: false,
  });
  assert.ok(secondAct.ok);
  assert.equal(secondAct.data.result.modifierBreakdown.damageReceivedReductionMultiplier, 1);
  session = secondAct.data.session;

  // Wearer's next turn starts -> Sacred Protection restored!
  session = restoreSacredProtectionAtTurnStart(session, tank.battleUnitId);
  assert.equal(
    session.playerUnits[0].statusEffects.find((s) => s.statusId === CARD_SACRED_PROTECTION_STATUS_ID)?.metadata?.available,
    true
  );

  // Cap check: 60% existing DR + 18% Sacred Protection -> clamped to 65% total (0.35 multiplier)
  const capCheck = calculateDamageInSession(session, {
    attackerBattleUnitId: enemy.battleUnitId,
    targetBattleUnitId: tank.battleUnitId,
    abilityExecutionId: 'exec_cap',
    damageType: 'direct',
    damageSource: 'basic',
    scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
    modifiers: [
      {
        id: 'heavy_dr',
        category: 'damageReceivedReduction',
        value: 0.6,
        label: 'Heavy DR',
        appliesToDirect: true,
        appliesToDot: false,
        appliesToTrueDamage: false,
      },
    ],
    canCritical: false,
    canBlock: false,
  });
  assert.ok(capCheck.ok);
  assert.ok(Math.abs(capCheck.data.modifierBreakdown.damageReceivedReductionMultiplier - 0.35) < 1e-6);
  assert.ok(capCheck.data.calculatedDamage > 0, 'Never grants invulnerability');
});

// 6. Titan's Will (SSR-DEF-002): +10% max HP static + 2-turn DEF +15% on Active Skill, no stack, no heal on refresh
runTest('6. Titan’s Will gives +10% max HP and 2-turn non-stacking DEF +15% on Active Skill without restoring HP', () => {
  const roster = createAllOwnedRoster();
  const baseInv = makeRichInventory();
  const tankRider = RIDER_BY_ID.heisei_02_agito;
  const baseStats = calculateCharacterStatsForRoster(tankRider, roster, { inventory: baseInv });
  const card = createSignatureCardInstance('card_ssr_gen_def_002', { instanceId: 'sc_titan' });
  const eqInv = equipSignatureCard(
    { ...baseInv, signatureCardInstances: { [card.instanceId]: card } },
    roster,
    card.instanceId,
    tankRider.id
  ).nextInventory;
  const withCard = calculateCharacterStatsForRoster(tankRider, roster, { inventory: eqInv });
  // Base HP + card flat HP + 10% progression HP
  assert.ok(withCard.finalStats.hp >= baseStats.finalStats.hp + Math.round(baseStats.layers.progressionStats.hp * 0.1));

  let { session } = buildTestSession([
    { riderId: 'heisei_02_agito', cardId: 'card_ssr_gen_def_002', slot: 'P1' },
  ]);
  const tank = session.playerUnits[0];
  session = setUnitHp(session, tank.battleUnitId, Math.floor(tank.maxHp * 0.6));
  const hpBefore = session.playerUnits[0].currentHp;

  // Activate Iron Dominion after Active Skill
  session = applyCardIronDominionAfterActiveSkill(session, tank.battleUnitId, 'act_active_1', recalculateUnitStatsAndTiming);
  let tAfter = session.playerUnits[0];
  assert.equal(tAfter.effectiveStats.defense, Math.round(tank.baseStats.defense * 1.15));
  assert.equal(tAfter.currentHp, hpBefore, 'Must never restore HP');
  const idBuf = tAfter.statusEffects.find((s) => s.statusId === CARD_IRON_DOMINION_STATUS_ID)!;
  assert.equal(idBuf.remainingActions, 2);

  // Turn 1 ends -> remainingActions becomes 1, still active
  session = decrementActionCountStatuses(session, tank.battleUnitId, []);
  tAfter = session.playerUnits[0];
  assert.equal(tAfter.statusEffects.find((s) => s.statusId === CARD_IRON_DOMINION_STATUS_ID)?.remainingActions, 1);
  assert.equal(tAfter.effectiveStats.defense, Math.round(tank.baseStats.defense * 1.15));

  // Refresh with second Active Skill -> non-stacking, resets remainingActions to 2, HP unchanged
  session = applyCardIronDominionAfterActiveSkill(session, tank.battleUnitId, 'act_active_2', recalculateUnitStatsAndTiming);
  tAfter = session.playerUnits[0];
  assert.equal(tAfter.statusEffects.filter((s) => s.statusId === CARD_IRON_DOMINION_STATUS_ID).length, 1);
  assert.equal(tAfter.statusEffects.find((s) => s.statusId === CARD_IRON_DOMINION_STATUS_ID)?.remainingActions, 2);
  assert.equal(tAfter.effectiveStats.defense, Math.round(tank.baseStats.defense * 1.15));
  assert.equal(tAfter.currentHp, hpBefore);

  // 2 turns end -> expires cleanly back to base DEF
  session = decrementActionCountStatuses(session, tank.battleUnitId, []);
  session = decrementActionCountStatuses(session, tank.battleUnitId, []);
  tAfter = session.playerUnits[0];
  assert.equal(tAfter.statusEffects.some((s) => s.statusId === CARD_IRON_DOMINION_STATUS_ID), false);
  assert.equal(tAfter.effectiveStats.defense, tank.baseStats.defense);
});

// 7. Radiant Covenant (SSR-SUP-001): +12% healingBonus static + DEF +10% on lowest pre-heal <50% ally, excl. wearer, tie-break
runTest('7. Radiant Covenant adds +12% healingBonus and grants DEF +10% to lowest pre-heal <50% ally (excl. wearer, deterministic tie-break)', () => {
  const roster = createAllOwnedRoster();
  const baseInv = makeRichInventory();
  const wBase = calculateCharacterStatsForRoster(RIDER_BY_ID.heisei_11_w, roster, { inventory: baseInv });
  const card = createSignatureCardInstance('card_ssr_gen_sup_001', { instanceId: 'sc_rad' });
  const eqInv = equipSignatureCard(
    { ...baseInv, signatureCardInstances: { [card.instanceId]: card } },
    roster,
    card.instanceId,
    'heisei_11_w'
  ).nextInventory;
  const wWithCard = calculateCharacterStatsForRoster(RIDER_BY_ID.heisei_11_w, roster, { inventory: eqInv });
  assert.equal(wWithCard.finalStats.healingBonus - wBase.finalStats.healingBonus, 12);

  let { session } = buildTestSession([
    { riderId: 'heisei_11_w', cardId: 'card_ssr_gen_sup_001', slot: 'P1' },
    { riderId: 'heisei_10_decade', cardId: 'card_r_atk_001', slot: 'P2' },
    { riderId: 'heisei_02_agito', cardId: 'card_r_def_001', slot: 'P3' },
  ]);
  const sup = session.playerUnits.find((u) => u.riderId === 'heisei_11_w')!;
  const a1 = session.playerUnits.find((u) => u.riderId === 'heisei_10_decade')!;
  const a2 = session.playerUnits.find((u) => u.riderId === 'heisei_02_agito')!;

  // Healing output really uses +12% healingBonus
  const rawHeal = calculateHealing({
    caster: sup,
    target: a1,
    effect: { effectType: 'HEAL', target: 'SINGLE_ALLY', flatValue: 100 },
    skillId: 'test_heal',
    sourceEffectKey: 'test_heal_1',
  });
  assert.equal(
    rawHeal.calculatedHeal,
    Math.round(100 * (1 + sup.effectiveStats.healingBonus / 100))
  );

  // Exact tie at 0.30 pre-heal HP ratio between a1 & a2 (and wearer excluded even at 0.10!)
  const expectedWinnerId = a1.battleUnitId.localeCompare(a2.battleUnitId) <= 0 ? a1.battleUnitId : a2.battleUnitId;
  const expectedLoserId = expectedWinnerId === a1.battleUnitId ? a2.battleUnitId : a1.battleUnitId;

  // Test >= 50% does NOT trigger
  session = applyCardDivineGraceAfterHeal(
    session,
    sup.battleUnitId,
    [{ battleUnitId: a1.battleUnitId, preHealHpRatio: 0.5 }],
    'act_dg_none',
    recalculateUnitStatsAndTiming
  );
  assert.equal(
    session.playerUnits.some((u) => u.statusEffects.some((s) => s.statusId === CARD_DIVINE_GRACE_STATUS_ID)),
    false
  );

  // Defeated ally & wearer excluded; tie breaks by battleUnitId ascending
  session = applyCardDivineGraceAfterHeal(
    session,
    sup.battleUnitId,
    [
      { battleUnitId: sup.battleUnitId, preHealHpRatio: 0.1 },
      { battleUnitId: a2.battleUnitId, preHealHpRatio: 0.3 },
      { battleUnitId: a1.battleUnitId, preHealHpRatio: 0.3 },
    ],
    'act_dg_1',
    recalculateUnitStatsAndTiming
  );
  // Duplicate call with same actionId is a no-op
  session = applyCardDivineGraceAfterHeal(
    session,
    sup.battleUnitId,
    [{ battleUnitId: expectedLoserId, preHealHpRatio: 0.1 }],
    'act_dg_1',
    recalculateUnitStatsAndTiming
  );

  const winner = session.playerUnits.find((u) => u.battleUnitId === expectedWinnerId)!;
  const loser = session.playerUnits.find((u) => u.battleUnitId === expectedLoserId)!;
  assert.equal(winner.effectiveStats.defense, Math.round(winner.baseStats.defense * 1.1));
  assert.equal(loser.statusEffects.some((s) => s.statusId === CARD_DIVINE_GRACE_STATUS_ID), false);
  assert.equal(
    session.playerUnits.find((u) => u.battleUnitId === sup.battleUnitId)!.statusEffects.some((s) => s.statusId === CARD_DIVINE_GRACE_STATUS_ID),
    false
  );

  // Expires after 1 target turn
  session = decrementActionCountStatuses(session, expectedWinnerId, []);
  const winnerExp = session.playerUnits.find((u) => u.battleUnitId === expectedWinnerId)!;
  assert.equal(winnerExp.statusEffects.some((s) => s.statusId === CARD_DIVINE_GRACE_STATUS_ID), false);
  assert.equal(winnerExp.effectiveStats.defense, winner.baseStats.defense);
});

// 8. Battle Symphony (SSR-SUP-002): highest current ATK excl. wearer, tie-break, once/turn, no recursion, refresh
runTest('8. Battle Symphony boosts ATK +10% on highest current ATK affected ally (excl. wearer, tie-break, non-stacking)', () => {
  let { session } = buildTestSession([
    { riderId: 'heisei_11_w', cardId: 'card_ssr_gen_sup_002', slot: 'P1' },
    { riderId: 'heisei_10_decade', cardId: 'card_r_atk_001', slot: 'P2' },
    { riderId: 'heisei_02_agito', cardId: 'card_r_def_001', slot: 'P3' },
  ]);
  const sup = session.playerUnits.find((u) => u.riderId === 'heisei_11_w')!;
  const a1 = session.playerUnits.find((u) => u.riderId === 'heisei_10_decade')!;
  const a2 = session.playerUnits.find((u) => u.riderId === 'heisei_02_agito')!;

  // Give supporter higher ATK to verify wearer is excluded
  session = setUnitAtk(session, sup.battleUnitId, 9999);
  session = setUnitAtk(session, a1.battleUnitId, 500);
  session = setUnitAtk(session, a2.battleUnitId, 800);

  session = applyCardCommanderAfterActiveSupport(
    session,
    sup.battleUnitId,
    [sup.battleUnitId, a1.battleUnitId, a2.battleUnitId],
    'act_cmd_1',
    recalculateUnitStatsAndTiming
  );
  // Same actionId guard
  session = applyCardCommanderAfterActiveSupport(
    session,
    sup.battleUnitId,
    [a1.battleUnitId],
    'act_cmd_1',
    recalculateUnitStatsAndTiming
  );

  assert.equal(
    session.playerUnits.find((u) => u.battleUnitId === a2.battleUnitId)!.effectiveStats.attack,
    880
  );
  assert.equal(
    session.playerUnits.find((u) => u.battleUnitId === a1.battleUnitId)!.statusEffects.some((s) => s.statusId === CARD_COMMANDER_STATUS_ID),
    false
  );
  assert.equal(
    session.playerUnits.find((u) => u.battleUnitId === sup.battleUnitId)!.statusEffects.some((s) => s.statusId === CARD_COMMANDER_STATUS_ID),
    false
  );

  // Refresh without stacking
  session = applyCardCommanderAfterActiveSupport(
    session,
    sup.battleUnitId,
    [a2.battleUnitId],
    'act_cmd_2',
    recalculateUnitStatsAndTiming
  );
  const a2Ref = session.playerUnits.find((u) => u.battleUnitId === a2.battleUnitId)!;
  assert.equal(a2Ref.statusEffects.filter((s) => s.statusId === CARD_COMMANDER_STATUS_ID).length, 1);
  assert.equal(a2Ref.effectiveStats.attack, 880);

  // Expires after 1 target turn
  session = decrementActionCountStatuses(session, a2.battleUnitId, []);
  const a2Exp = session.playerUnits.find((u) => u.battleUnitId === a2.battleUnitId)!;
  assert.equal(a2Exp.statusEffects.some((s) => s.statusId === CARD_COMMANDER_STATUS_ID), false);
  assert.equal(a2Exp.effectiveStats.attack, 800);

  // Deterministic tie-break when current ATK matches
  session = setUnitAtk(session, a1.battleUnitId, 600);
  session = setUnitAtk(session, a2.battleUnitId, 600);
  const expectedTieWinner = a1.battleUnitId.localeCompare(a2.battleUnitId) <= 0 ? a1.battleUnitId : a2.battleUnitId;
  session = applyCardCommanderAfterActiveSupport(
    session,
    sup.battleUnitId,
    [a2.battleUnitId, a1.battleUnitId],
    'act_cmd_tie',
    recalculateUnitStatsAndTiming
  );
  assert.equal(
    session.playerUnits.find((u) => u.battleUnitId === expectedTieWinner)!.statusEffects.some((s) => s.statusId === CARD_COMMANDER_STATUS_ID),
    true
  );
});

// 9. Class restrictions, Equipment slots intact, Gacha pool & odds, Persistence & Universal Inventory
runTest('9. Class restrictions, 4-slot Equipment compat, Card/Rider gacha pools (10,000 bps), persistence & Universal Inventory', () => {
  const roster = createAllOwnedRoster();
  assert.equal(STANDARD_EQUIPMENT_SLOTS.length, 4);

  const atk = createSignatureCardInstance('card_ssr_gen_atk_001', { instanceId: 'sc_ssr_c1' });
  const atk2 = createSignatureCardInstance('card_ssr_gen_atk_001', { instanceId: 'sc_ssr_c2' });
  let inv: PlayerInventoryState = {
    ...makeRichInventory(),
    signatureCardInstances: { [atk.instanceId]: atk, [atk2.instanceId]: atk2 },
  };
  assert.equal(equipSignatureCard(inv, roster, atk.instanceId, 'heisei_02_agito').ok, false);
  assert.equal(equipSignatureCard(inv, roster, atk.instanceId, 'heisei_11_w').ok, false);
  assert.equal(equipSignatureCard(inv, roster, atk.instanceId, 'heisei_10_decade').ok, true);

  // Never auto-granted
  assert.equal(Object.keys(createEmptyInventory().signatureCardInstances ?? {}).length, 0);

  // Upgrade, lock, rank-up & migration
  const up = upgradeSignatureCardLevel(inv, atk.instanceId, { [CARD_EXP_MATERIAL_ID.BASIC]: 2 });
  assert.equal(up.ok, true);
  inv = up.nextInventory;
  const locked = setSignatureCardLock(inv, atk2.instanceId, true).nextInventory;
  assert.equal(rankUpSignatureCard(locked, atk.instanceId, [atk2.instanceId]).ok, false);
  const rk = rankUpSignatureCard(inv, atk.instanceId, [atk2.instanceId]);
  assert.equal(rk.ok, true);
  inv = rk.nextInventory;
  const migrated = normalizeSignatureCardInstancesForMigration(inv.signatureCardInstances);
  assert.equal(migrated[atk.instanceId].rank, 2);
  assert.equal(migrated[atk2.instanceId], undefined);

  // Universal Inventory exposes General SSR Card
  const entries = buildUniversalInventoryEntries(inv, roster);
  assert.ok(entries.some((e) => e.kind === 'signatureCard' && e.definition.cardId === 'card_ssr_gen_atk_001'));

  // Gacha pools & 10,000 bps integrity
  const cardStd = getSummonBannerById(STANDARD_CARD_BANNER_ID)!;
  const cardFeat = getSummonBannerById(FEATURED_CARD_BANNER_ID)!;
  const riderStd = getSummonBannerById(STANDARD_RIDER_BANNER_ID)!;
  const riderFeat = getSummonBannerById(FEATURED_RIDER_BANNER_ID)!;

  assert.equal(getBannerRarityTotalBps(cardStd), 10_000);
  assert.equal(getBannerRarityTotalBps(cardFeat), 10_000);
  assert.equal(getBannerRarityTotalBps(riderStd), 10_000);
  assert.equal(getBannerRarityTotalBps(riderFeat), 10_000);

  const cardPool = getBannerPoolByRarity(cardStd);
  const availIds = new Set(getAllAvailableSignatureCards().map((c) => c.cardId));
  for (const spec of SSR_SPECS) {
    assert.ok(cardPool.SSR.includes(spec.cardId), `Missing ${spec.cardId} in SSR pool`);
    assert.ok(availIds.has(spec.cardId));
  }
  assert.equal(cardPool.SSR.includes('card_ssr_gaim_golden_fruit_ward'), false);
  assert.equal(getBannerPoolByRarity(riderStd).R.length, 0);

  // Pull an SSR Card cleanly (rng=0.05 falls in SSR 15% band: UR 0.02..SSR 0.17)
  const pullRes = executeSummonTransaction(roster, makeRichInventory(), {
    transactionId: 'tx_ssr_card_01',
    bannerId: STANDARD_CARD_BANNER_ID,
    quantity: 1,
    rng: seqRng([0.05, 0.99]),
  });
  assert.equal(pullRes.ok, true);
  if (pullRes.ok) {
    assert.equal(pullRes.receipt.results[0].rarity, 'SSR');
    assert.equal(pullRes.receipt.results[0].rewardKind, 'SIGNATURE_CARD');
  }
});

console.log(`SUMMARY: ${passed} passed, ${failed} failed (total ${passed + failed})`);
if (failed > 0) process.exit(1);
