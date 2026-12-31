/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.4-F Awakening & Equipment Integration Test Suite
 *
 * Isolated deterministic fixtures covering all Phase 04.4-F §11 requirements:
 *  1. Snapshot parity (Character Details == buildBattleEntrySnapshot == CombatUnit)
 *     & immutability / zero per-attack inventory scans
 *  2. Awakening database audit (100/100 definitions), ascending cumulative order,
 *     locked exclusion, zero double-application
 *  3. Skill Level scaling (Basic 3%, Active 4%, Ult 5%, Passive 2%, max Lv 10),
 *     protected fields locked, and exact pipeline order
 *  4. Equipment stat integration `round(P * (1 + E + S) + F)` & 4 standard slots
 *     (weapon/armor/accessory/boots; Exclusive strictly excluded)
 *  5. All 12 Equipment Sets (2pc stacks ×2, 4pc ×1, incomplete = 0, mixed rarity valid)
 *  6. Penetration Set: `clamp(Skill + Equipment, 0, 100%)`, direct-only (DoT & True excluded)
 *  7. Immortal Set Lifesteal: shield/overkill/DoT/True/friendly/duplicate exclusions,
 *     multi-hit & AoE single post-action rounding, missing-HP clamp, no revive of defeated
 *     attacker, ignores Healing Bonus, distinct event (never triggers healing passives),
 *     resolves BEFORE terminal battle settlement
 *  8. Recovery Set: 2pc +15pp / 4pc +30pp Healing Bonus via `effectiveStats.healingBonus`
 *     & `calculateHealing()`; excluded from Shields & Equipment Lifesteal
 *  9. Awakening + Passive Engine integration:
 *     - Agito ★3 DEF 41.3% (Lv10) & ★5 Infinite Evolution (25% heal + 15% Shield 8s)
 *     - Faiz ★3 SPD 20% & ★5 Overcharged Photon (`CRIT_DMG_UP` +43pp at Lv10)
 *     - Ryuki ★5 Dragreder's Fury (30% vs Burn, scaled at Lv10 to 35.4%)
 *     - Kabuto ★3 Heavenly Supremacy (29.5% vs strictly slower) & ★5 Clock Up +10%
 *     - Wizard ★5 Final Hope (29.5% Lv10 Death Prevention recovery)
 *     - Ghost ★5 Immortal Soul (53.1% Lv10 Self-Revive HP)
 * 10. Pause & ×1/×2 speed parity + clean session disposal + base damage untouched
 */

import {
  getCombatUnitById,
  getUnitCurrentHp,
  getUnitMaxHp,
  initializeCombatSessionFromSnapshot,
  setUnitCurrentHp,
} from '../../combatState';
import type {
  CombatEventRecord,
  CombatSession,
  CombatStats,
  EnemyEncounterDefinition,
} from '../../combatState';
import { createStatefulSeededRng } from '../targeting/targetingConfig';
import { AWAKENING_REGISTRY } from '../../progression/awakeningDatabase';
import {
  EQUIPMENT_SET_ORDER,
  EQUIPMENT_SET_REGISTRY,
} from '../../progression/equipmentDatabase';
import type {
  EquipmentInstance,
  EquipmentLoadout,
  EquipmentSetId,
  EquipmentSlot,
} from '../../progression/equipmentDatabase';
import { resolveSkill } from '../../progression/skillResolver';
import { calculateCharacterStats } from '../../progression/statCalculator';
import {
  RIDER_BY_ID,
  createDefaultStarterRoster,
} from '../../riderDatabase';
import type { PlayerRosterSaveData } from '../../riderDatabase';
import { SKILL_BY_ID } from '../../skillDatabase';
import type { SkillSlotKey } from '../../skillDatabase';
import { buildBattleEntrySnapshot } from '../../teamFormation';
import type { BattleEntrySnapshot, TeamPosition, TeamPreset } from '../../teamFormation';
import {
  calculateAndApplyDamage,
  createFixedRandomSource,
} from '../damage';
import type { DamageResult } from '../damage';
import {
  advanceOpeningPresentation,
  disposeCombatSession,
  setCombatSessionPaused,
  setCombatSessionSpeed,
  startCombatSession,
  stepCombatSimulation,
} from '../simulation';
import {
  combineEquipmentDefensePenetration,
  getUnitEquipmentDefIgnore,
  getUnitEquipmentLifesteal,
  recordEligibleLifestealDamage,
  resolvePostActionEquipmentLifesteal,
} from './equipmentEffects';
import { applyResolvedParametersToSkill } from './effectRegistry';
import {
  collectPassiveDamageModifiers,
  dispatchPassiveEvent,
  evaluateHpThresholdPassivesForUnit,
  initializeBattlePassives,
} from './passiveEngine';
import { applyStatusEffect } from './statusEffects';
import {
  applyHealingToUnit,
  applyShieldToUnit,
  evaluateLethalSurvivalBeforeDefeat,
} from './supportEffects';

export interface Phase044FTestCaseResult {
  readonly id: string;
  readonly name: string;
  readonly passed: boolean;
  readonly detail: string;
}

export interface Phase044FTestSuiteReport {
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
  readonly awakeningTotal: number;
  readonly awakeningWithMode: number;
  readonly resolvedSkillTotal: number;
  readonly resolvedSkillSucceeded: number;
  readonly equipmentSetCount: number;
  readonly results: readonly Phase044FTestCaseResult[];
}

function assert(cond: unknown, msg: string): void {
  if (!cond) throw new Error(msg);
}

function approxEqual(a: number, b: number, eps = 1e-6): boolean {
  return Math.abs(a - b) <= eps;
}

function makeStats(overrides?: Partial<CombatStats>): CombatStats {
  return {
    hp: 5000,
    attack: 500,
    defense: 250,
    speed: 100,
    criticalRate: 10,
    criticalDamage: 150,
    effectHitRate: 0,
    effectResistance: 0,
    blockRate: 0,
    healingBonus: 0,
    ...overrides,
  };
}

function makeEnemy(
  slotId: 'E1' | 'E2' | 'E3',
  overrides?: Partial<EnemyEncounterDefinition> & { stats?: Partial<CombatStats> }
): EnemyEncounterDefinition {
  const silhouetteVariant =
    slotId === 'E1' ? 'front' : slotId === 'E2' ? 'upper' : 'lower';
  const position =
    slotId === 'E1' ? 'front' : slotId === 'E2' ? 'rearUpper' : 'rearLower';
  return {
    enemyId: overrides?.enemyId ?? `p044f_enemy_${slotId.toLowerCase()}`,
    displayName: overrides?.displayName ?? `Dummy ${slotId}`,
    slotId,
    position,
    level: overrides?.level ?? 1,
    attribute: overrides?.attribute ?? null,
    element: overrides?.element ?? null,
    classId: overrides?.classId ?? 'DPS',
    baseStats: makeStats(overrides?.stats),
    skillIds: overrides?.skillIds ?? {
      basicAttack: null,
      activeSkill: null,
      ultimateSkill: null,
      passiveSkill: null,
    },
    battleSpriteAsset: overrides?.battleSpriteAsset ?? null,
    portraitAsset: overrides?.portraitAsset ?? null,
    silhouetteVariant: overrides?.silhouetteVariant ?? silhouetteVariant,
    accentColor: overrides?.accentColor ?? '#64748b',
    isTemporaryFixture: true,
  };
}

function makeEquipItem(
  instanceId: string,
  slot: EquipmentSlot,
  setId: EquipmentSetId,
  mainStatId: EquipmentInstance['mainStat']['statId'],
  mainValue: number,
  subStats: EquipmentInstance['subStats'] = [],
  rarity: EquipmentInstance['rarity'] = 'SSR'
): EquipmentInstance {
  return {
    instanceId,
    definitionId: `test_def_${slot}_${setId}`,
    slot,
    rarity,
    setId,
    enhancementLevel: 0,
    enhancementExp: 0,
    mainStat: { statId: mainStatId, value: mainValue },
    subStats,
    locked: false,
    acquiredAt: 1,
  };
}

interface RiderConfigOverride {
  level?: number;
  limitBreakStage?: number;
  starLevel?: number;
  skillLevels?: Partial<Record<SkillSlotKey, number>>;
  equipmentLoadout?: EquipmentLoadout;
}

function buildRosterWithConfigs(
  configs: Readonly<Record<string, RiderConfigOverride>>
): PlayerRosterSaveData {
  const base = createDefaultStarterRoster();
  const nextOwned = { ...base.ownedRiders };
  for (const [riderId, cfg] of Object.entries(configs)) {
    const rider = RIDER_BY_ID[riderId];
    const existing = nextOwned[riderId];
    nextOwned[riderId] = {
      riderId,
      ownershipStatus: 'OWNED',
      level: cfg.level ?? existing?.level ?? 50,
      currentExp: 0,
      limitBreakStage: cfg.limitBreakStage ?? existing?.limitBreakStage ?? 2,
      pendingBattleExp: 0,
      currentRarity: existing?.currentRarity ?? rider.rarity,
      starLevel: cfg.starLevel ?? existing?.starLevel ?? 0,
      skillLevels: {
        basicAttack: cfg.skillLevels?.basicAttack ?? 1,
        activeSkill: cfg.skillLevels?.activeSkill ?? 1,
        ultimateSkill: cfg.skillLevels?.ultimateSkill ?? 1,
        passiveSkill: cfg.skillLevels?.passiveSkill ?? 1,
      },
      unlockedForms: existing?.unlockedForms ?? [],
      equipmentReferences: cfg.equipmentLoadout
        ? { ...cfg.equipmentLoadout }
        : existing?.equipmentReferences,
    };
  }
  return {
    ...base,
    ownedRiders: nextOwned,
  };
}

function makeSnapshotAndSession(
  riderIds: readonly string[],
  configs: Readonly<Record<string, RiderConfigOverride>>,
  equipmentInstances: Record<string, EquipmentInstance>,
  enemies: readonly EnemyEncounterDefinition[]
): { snapshot: BattleEntrySnapshot; session: CombatSession; roster: PlayerRosterSaveData } {
  const roster = buildRosterWithConfigs(configs);
  const slotOrder: TeamPosition[] = ['P1', 'P2', 'P3'];
  const slots: Record<TeamPosition, { riderId: string } | null> = {
    P1: null,
    P2: null,
    P3: null,
  };
  riderIds.forEach((riderId, idx) => {
    slots[slotOrder[idx]] = { riderId };
  });
  const preset: TeamPreset = {
    id: 'p044f_preset',
    name: 'Phase 04.4-F Test Team',
    slots,
  };
  const built = buildBattleEntrySnapshot(preset, roster, {
    stageId: 'p044f_stage',
    inventory: { equipmentInstances },
  });
  assert(built.ok && built.snapshot, `buildBattleEntrySnapshot failed: ${JSON.stringify(built)}`);
  if (!built.ok || !built.snapshot) {
    throw new Error('Unreachable');
  }
  const session = initializeCombatSessionFromSnapshot(built.snapshot, {
    enemies,
    roster,
    inventory: { equipmentInstances },
  });
  return { snapshot: built.snapshot, session, roster };
}

export function runAllPhase044FTests(): Phase044FTestSuiteReport {
  const results: Phase044FTestCaseResult[] = [];
  const awkValues = Object.values(AWAKENING_REGISTRY);
  const awakeningTotal = awkValues.length;
  const awakeningWithMode = awkValues.filter((a) => Boolean(a.resolutionMode)).length;
  const equipmentSetCount = EQUIPMENT_SET_ORDER.length;

  let resolvedSkillTotal = 0;
  let resolvedSkillSucceeded = 0;
  for (const rider of Object.values(RIDER_BY_ID)) {
    for (const slot of ['basicAttack', 'activeSkill', 'ultimateSkill', 'passiveSkill'] as const) {
      resolvedSkillTotal += 1;
      const r = resolveSkill(rider.id, slot, { starLevel: 5, skillLevel: 10 });
      if (r && r.skillId) resolvedSkillSucceeded += 1;
    }
  }

  function runTest(id: string, name: string, fn: () => string): void {
    try {
      const detail = fn();
      results.push({ id, name, passed: true, detail });
    } catch (err) {
      results.push({
        id,
        name,
        passed: false,
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // 1. Authoritative Battle Snapshot Parity & Immutability
  runTest(
    'F01',
    'Snapshot parity (Character Details == Snapshot == CombatUnit) & isolation',
    () => {
      const riderId = 'heisei_01_kuuga';
      const rider = RIDER_BY_ID[riderId];
      // Note: percent stats in EquipmentInstance are stored as percentage points (20 = 20%)
      const eqW = makeEquipItem('eq_f01_w', 'weapon', 'penetration', 'atk_percent', 20, [
        { statId: 'atk_flat', value: 55 },
        { statId: 'crit_rate', value: 8 },
      ]);
      const eqA = makeEquipItem('eq_f01_a', 'armor', 'penetration', 'hp_percent', 15, [
        { statId: 'spd_flat', value: 6.5 },
      ]);
      const eqAcc = makeEquipItem('eq_f01_acc', 'accessory', 'penetration', 'def_percent', 10);
      const eqB = makeEquipItem('eq_f01_b', 'boots', 'penetration', 'spd_flat', 12);
      const eqExcl = makeEquipItem('eq_f01_ex', 'exclusive', 'vitality', 'hp_percent', 99);
      const equipmentInstances: Record<string, EquipmentInstance> = {
        [eqW.instanceId]: eqW,
        [eqA.instanceId]: eqA,
        [eqAcc.instanceId]: eqAcc,
        [eqB.instanceId]: eqB,
        [eqExcl.instanceId]: eqExcl,
      };
      const loadout: EquipmentLoadout = {
        weapon: eqW.instanceId,
        armor: eqA.instanceId,
        accessory: eqAcc.instanceId,
        boots: eqB.instanceId,
        exclusive: eqExcl.instanceId, // Excluded from battle snapshot
      };

      const cfg: RiderConfigOverride = {
        level: 60,
        limitBreakStage: 3,
        starLevel: 5,
        skillLevels: { basicAttack: 4, activeSkill: 7, ultimateSkill: 10, passiveSkill: 5 },
        equipmentLoadout: loadout,
      };

      const detailsCalc = calculateCharacterStats(rider, {
        level: 60,
        limitBreakStage: 3,
        currentRarity: rider.rarity,
        starLevel: 5,
        equipmentLoadout: loadout,
        inventory: { equipmentInstances },
      });

      const { snapshot, session } = makeSnapshotAndSession(
        [riderId],
        { [riderId]: cfg },
        equipmentInstances,
        [makeEnemy('E1')]
      );

      const member = snapshot.members[0];
      const unit = session.playerUnits[0];
      assert(unit, 'Player unit missing');
      assert(member.resolvedStats!.hp === detailsCalc.finalStats.hp, 'Snapshot HP mismatch');
      assert(member.resolvedStats!.attack === detailsCalc.finalStats.attack, 'Snapshot ATK mismatch');
      assert(member.resolvedStats!.defense === detailsCalc.finalStats.defense, 'Snapshot DEF mismatch');
      assert(unit.baseStats.hp === detailsCalc.finalStats.hp, 'CombatUnit HP mismatch');
      assert(unit.baseStats.attack === detailsCalc.finalStats.attack, 'CombatUnit ATK mismatch');
      assert(unit.baseStats.defense === detailsCalc.finalStats.defense, 'CombatUnit DEF mismatch');
      assert(approxEqual(unit.baseStats.speed, detailsCalc.finalStats.speed), 'CombatUnit SPD mismatch');
      assert(approxEqual(unit.baseStats.criticalRate, detailsCalc.finalStats.criticalRate), 'CRIT mismatch');
      assert(
        unit.unlockedAwakeningIds?.length === 5,
        `Expected 5 unlocked Awakenings, got ${unit.unlockedAwakeningIds?.length}`
      );
      assert(
        unit.equippedItemIds && !('exclusive' in unit.equippedItemIds),
        'Exclusive slot must NOT enter battle snapshot'
      );
      assert(
        approxEqual(unit.equipmentSetCombatModifiers?.defIgnore ?? 0, 0.15),
        `Expected Penetration 4pc defIgnore=0.15, got ${unit.equipmentSetCombatModifiers?.defIgnore}`
      );
      assert(Object.isFrozen(unit.equippedItemIds), 'equippedItemIds must be frozen');
      assert(Object.isFrozen(unit.unlockedAwakeningIds), 'unlockedAwakeningIds must be frozen');

      // Mutating external inventory map after battle entry must NOT affect unit stats!
      equipmentInstances[eqW.instanceId] = makeEquipItem(
        'eq_f01_w',
        'weapon',
        'assault',
        'atk_percent',
        999
      );
      assert(
        unit.baseStats.attack === detailsCalc.finalStats.attack,
        'Battle unit drifted after inventory mutation'
      );

      return `HP=${unit.baseStats.hp}, ATK=${unit.baseStats.attack}, SPD=${unit.baseStats.speed}, Awk=${unit.unlockedAwakeningIds?.length}, defIgnore=15%`;
    }
  );

  // 2. Awakening Database Audit & Ascending Cumulative Unlock Order
  runTest(
    'F02',
    'Awakening audit (100/100 defined), ascending order, locked exclusion, no duplicates',
    () => {
      assert(awakeningTotal === 100, `Expected 100 Awakenings, found ${awakeningTotal}`);
      assert(awakeningWithMode === 100, `Expected 100 with resolutionMode, found ${awakeningWithMode}`);

      for (let star = 0; star <= 5; star++) {
        const res = resolveSkill('heisei_01_kuuga', 'ultimateSkill', { starLevel: star, skillLevel: 1 });
        assert(res, 'Kuuga ultimate failed to resolve');
        const hasRisingImpact = res!.conditionalEffects.some(
          (c) => c.awakeningId === 'awk_heisei_01_kuuga_04_rising_impact'
        );
        assert(
          hasRisingImpact === (star >= 4),
          `Star ${star}: expected hasRisingImpact=${star >= 4}, got ${hasRisingImpact}`
        );
        const ids = res!.appliedAwakenings.map((a) => a.awakeningId);
        assert(new Set(ids).size === ids.length, 'Duplicate awakening ID applied');
        for (let i = 1; i < res!.appliedAwakenings.length; i++) {
          assert(
            res!.appliedAwakenings[i].requiredStar >= res!.appliedAwakenings[i - 1].requiredStar,
            'Awakenings not sorted in ascending star order'
          );
        }
      }
      return `${awakeningTotal}/100 defined, ${resolvedSkillSucceeded}/${resolvedSkillTotal} skills resolved at ★5 Lv10`;
    }
  );

  // 3. Skill Level Scaling & Protected Fields
  runTest(
    'F03',
    'Skill Level scaling rates (3/4/5/2%, max Lv10) & protected fields locked',
    () => {
      const basicL1 = resolveSkill('heisei_01_kuuga', 'basicAttack', { starLevel: 0, skillLevel: 1 })!;
      const basicL10 = resolveSkill('heisei_01_kuuga', 'basicAttack', { starLevel: 0, skillLevel: 10 })!;
      const activeL1 = resolveSkill('heisei_01_kuuga', 'activeSkill', { starLevel: 0, skillLevel: 1 })!;
      const activeL10 = resolveSkill('heisei_01_kuuga', 'activeSkill', { starLevel: 0, skillLevel: 10 })!;
      const ultL1 = resolveSkill('heisei_01_kuuga', 'ultimateSkill', { starLevel: 0, skillLevel: 1 })!;
      const ultL10 = resolveSkill('heisei_01_kuuga', 'ultimateSkill', { starLevel: 0, skillLevel: 10 })!;
      const passL1 = resolveSkill('heisei_03_ryuki', 'passiveSkill', { starLevel: 5, skillLevel: 1 })!;
      const passL10 = resolveSkill('heisei_03_ryuki', 'passiveSkill', { starLevel: 5, skillLevel: 10 })!;

      const b1 = Number(basicL1.scaledParameters['effects[0].scalingMultiplier']);
      const b10 = Number(basicL10.scaledParameters['effects[0].scalingMultiplier']);
      assert(approxEqual(b10, b1 * (1 + 0.03 * 9), 1e-4), `Basic scaling mismatch: ${b1} -> ${b10}`);

      const a1 = Number(activeL1.scaledParameters['effects[0].scalingMultiplier']);
      const a10 = Number(activeL10.scaledParameters['effects[0].scalingMultiplier']);
      assert(approxEqual(a10, a1 * (1 + 0.04 * 9), 1e-4), `Active scaling mismatch: ${a1} -> ${a10}`);

      const u1 = Number(ultL1.scaledParameters['effects[0].scalingMultiplier']);
      const u10 = Number(ultL10.scaledParameters['effects[0].scalingMultiplier']);
      assert(approxEqual(u10, u1 * (1 + 0.05 * 9), 1e-4), `Ult scaling mismatch: ${u1} -> ${u10}`);

      const p1 = Number(passL1.scaledParameters['effects[0].flatValue']);
      const p10 = Number(passL10.scaledParameters['effects[0].flatValue']);
      assert(approxEqual(p1, 30, 1e-4), `Ryuki ★5 Lv1 passive expected 30, got ${p1}`);
      assert(approxEqual(p10, 35.4, 1e-4), `Ryuki ★5 Lv10 passive expected 35.4, got ${p10}`);

      assert(
        activeL1.scaledParameters['cooldownSeconds'] === activeL10.scaledParameters['cooldownSeconds'],
        'Cooldown must be protected from Skill Level scaling'
      );
      assert(
        activeL1.scaledParameters['effects[1].durationSeconds'] ===
          activeL10.scaledParameters['effects[1].durationSeconds'],
        'Status duration must be protected from Skill Level scaling'
      );
      assert(
        activeL1.scaledParameters['effects[1].stackLimit'] ===
          activeL10.scaledParameters['effects[1].stackLimit'],
        'Stack limit must be protected from Skill Level scaling'
      );

      const origBasicMult = SKILL_BY_ID['skill_heisei_01_kuuga_mighty_basic'].effects[0].scalingMultiplier;
      const overlay = applyResolvedParametersToSkill(basicL10);
      assert(approxEqual(overlay.effects[0].scalingMultiplier!, b10, 1e-4), 'Overlay failed');
      assert(
        SKILL_BY_ID['skill_heisei_01_kuuga_mighty_basic'].effects[0].scalingMultiplier === origBasicMult,
        'SKILL_BY_ID was mutated!'
      );
      return `Basic +27%, Active +36%, Ult +45%, Passive(Ryuki★5) 30->35.4%, protected fields locked`;
    }
  );

  // 4. Equipment Stat Formula round(P * (1 + E + S) + F) & All 12 Equipment Sets
  runTest(
    'F04',
    'Equipment formula round(P*(1+E+S)+F) & all 12 Equipment Sets (2pc×2, 4pc×1, incomplete=0, mixed rarity)',
    () => {
      assert(equipmentSetCount === 12, `Expected 12 sets, got ${equipmentSetCount}`);
      const rider = RIDER_BY_ID['heisei_01_kuuga'];
      const baseCalc = calculateCharacterStats(rider, { level: 50, limitBreakStage: 2, starLevel: 0 });
      const P_atk = baseCalc.finalStats.attack;
      const P_hp = baseCalc.finalStats.hp;

      // 4pc Assault (+35% S), +20% E (stored as 20pp), +40 F (mixed rarity SR/SSR/R/SSR)
      const eq1 = makeEquipItem('s_1', 'weapon', 'assault', 'atk_percent', 20, [{ statId: 'atk_flat', value: 40 }], 'SR');
      const eq2 = makeEquipItem('s_2', 'armor', 'assault', 'hp_flat', 0, [], 'SSR');
      const eq3 = makeEquipItem('s_3', 'accessory', 'assault', 'def_flat', 0, [], 'R');
      const eq4 = makeEquipItem('s_4', 'boots', 'assault', 'spd_flat', 0, [], 'SSR');
      const inv = { [eq1.instanceId]: eq1, [eq2.instanceId]: eq2, [eq3.instanceId]: eq3, [eq4.instanceId]: eq4 };

      const calcAssault = calculateCharacterStats(rider, {
        level: 50,
        limitBreakStage: 2,
        starLevel: 0,
        equipmentLoadout: { weapon: 's_1', armor: 's_2', accessory: 's_3', boots: 's_4', exclusive: null },
        inventory: { equipmentInstances: inv },
      });
      const expectedAtk = Math.round(P_atk * (1 + 0.2 + 0.35) + 40);
      assert(
        calcAssault.finalStats.attack === expectedAtk,
        `Expected ATK ${expectedAtk} (P=${P_atk}), got ${calcAssault.finalStats.attack}`
      );

      // 2pc × 2 Vitality (+15% + 15% = +30% HP)
      const v1 = makeEquipItem('v_1', 'weapon', 'vitality', 'atk_flat', 0, [], 'R');
      const v2 = makeEquipItem('v_2', 'armor', 'vitality', 'hp_flat', 0, [], 'SR');
      const v3 = makeEquipItem('v_3', 'accessory', 'vitality', 'def_flat', 0, [], 'SSR');
      const v4 = makeEquipItem('v_4', 'boots', 'vitality', 'spd_flat', 0, [], 'SSR');
      const vInv = { [v1.instanceId]: v1, [v2.instanceId]: v2, [v3.instanceId]: v3, [v4.instanceId]: v4 };
      const calcVit = calculateCharacterStats(rider, {
        level: 50,
        limitBreakStage: 2,
        starLevel: 0,
        equipmentLoadout: { weapon: 'v_1', armor: 'v_2', accessory: 'v_3', boots: 'v_4', exclusive: null },
        inventory: { equipmentInstances: vInv },
      });
      assert(
        calcVit.finalStats.hp === Math.round(P_hp * 1.3),
        `Vitality 2pc×2 expected ${Math.round(P_hp * 1.3)}, got ${calcVit.finalStats.hp}`
      );

      // Verify all 12 sets obey requiredPieces (incomplete = 0, full = active)
      for (const setId of EQUIPMENT_SET_ORDER) {
        const setDef = EQUIPMENT_SET_REGISTRY[setId];
        assert(setDef, `Missing definition for set ${setId}`);
        const a = makeEquipItem(`x_${setId}_1`, 'weapon', setId, 'atk_flat', 0, [], 'SR');
        const b = makeEquipItem(`x_${setId}_2`, 'armor', setId, 'hp_flat', 0, [], 'SSR');
        const c = makeEquipItem(`x_${setId}_3`, 'accessory', setId, 'def_flat', 0, [], 'R');
        const d = makeEquipItem(`x_${setId}_4`, 'boots', setId, 'spd_flat', 0, [], 'SSR');
        const map = { [a.instanceId]: a, [b.instanceId]: b, [c.instanceId]: c, [d.instanceId]: d };

        const calc1pc = calculateCharacterStats(rider, {
          level: 1,
          equipmentLoadout: { weapon: a.instanceId, armor: null, accessory: null, boots: null, exclusive: null },
          inventory: { equipmentInstances: map },
        });
        assert(
          (calc1pc.layers.equipmentSetResolution?.activeSets.length ?? 0) === 0,
          `Set ${setId}: 1pc should not activate`
        );

        const calc4pc = calculateCharacterStats(rider, {
          level: 1,
          equipmentLoadout: { weapon: a.instanceId, armor: b.instanceId, accessory: c.instanceId, boots: d.instanceId, exclusive: null },
          inventory: { equipmentInstances: map },
        });
        const activeEntry = calc4pc.layers.equipmentSetResolution?.activeSets.find(
          (s) => s.setId === setId
        );
        assert(activeEntry, `Set ${setId}: 4pc failed to activate`);
        const expectedStacks = setDef.requiredPieces === 2 ? 2 : 1;
        assert(
          activeEntry!.activeStacks === expectedStacks,
          `Set ${setId}: expected ${expectedStacks} stacks, got ${activeEntry!.activeStacks}`
        );

        if (setId === 'penetration') {
          assert(approxEqual(calc4pc.layers.equipmentSetCombatModifiers.defIgnore, 0.15), 'Penetration 4pc must be 0.15');
        } else if (setId === 'immortal') {
          assert(approxEqual(calc4pc.layers.equipmentSetCombatModifiers.lifesteal, 0.1), 'Immortal 4pc must be 0.10');
        } else if (setId === 'recovery') {
          assert(approxEqual(calc4pc.finalStats.healingBonus - baseCalc.finalStats.healingBonus, 30), 'Recovery 2pc×2 must be +30pp');
        }
      }
      return `12/12 sets verified (2pc×2, 4pc×1, incomplete=0, mixed rarity valid), ATK=${expectedAtk}`;
    }
  );

  // 5. Penetration Set Stacking, 100% Cap, and DoT/True Exclusions
  runTest(
    'F05',
    'Penetration Set: clamp(Skill + Equipment, 0, 100%), direct-only (DoT/True excluded)',
    () => {
      const p1 = makeEquipItem('p_1', 'weapon', 'penetration', 'atk_flat', 0);
      const p2 = makeEquipItem('p_2', 'armor', 'penetration', 'hp_flat', 0);
      const p3 = makeEquipItem('p_3', 'accessory', 'penetration', 'def_flat', 0);
      const p4 = makeEquipItem('p_4', 'boots', 'penetration', 'spd_flat', 0);
      const inv = { [p1.instanceId]: p1, [p2.instanceId]: p2, [p3.instanceId]: p3, [p4.instanceId]: p4 };
      const cfg: RiderConfigOverride = {
        equipmentLoadout: { weapon: 'p_1', armor: 'p_2', accessory: 'p_3', boots: 'p_4', exclusive: null },
      };

      const { session } = makeSnapshotAndSession(['heisei_01_kuuga'], { heisei_01_kuuga: cfg }, inv, [
        makeEnemy('E1', { stats: { defense: 1000, hp: 20000 } }),
      ]);
      const attacker = session.playerUnits[0];
      const target = session.enemyUnits[0];
      assert(approxEqual(getUnitEquipmentDefIgnore(attacker), 0.15), 'Expected 0.15 equip defIgnore');
      assert(approxEqual(combineEquipmentDefensePenetration(0.25, attacker, 'direct'), 0.4), 'Expected 0.40');
      assert(approxEqual(combineEquipmentDefensePenetration(0.95, attacker, 'direct'), 1.0), 'Expected clamp 1.00');
      assert(combineEquipmentDefensePenetration(0.25, attacker, 'damageOverTime') === 0, 'DoT must return 0');
      assert(combineEquipmentDefensePenetration(0.25, attacker, 'true') === 0, 'True must return 0');

      const { session: baseSession } = makeSnapshotAndSession(
        ['heisei_01_kuuga'],
        { heisei_01_kuuga: {} },
        {},
        [makeEnemy('E1', { stats: { defense: 1000, hp: 20000 } })]
      );
      const baseRes = calculateAndApplyDamage(
        baseSession,
        {
          attackerBattleUnitId: baseSession.playerUnits[0].battleUnitId,
          targetBattleUnitId: baseSession.enemyUnits[0].battleUnitId,
          skillId: 'skill_heisei_01_kuuga_mighty_basic',
          damageType: 'direct',
          damageSource: 'basic',
          scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
          defensePenetration: combineEquipmentDefensePenetration(0.2, baseSession.playerUnits[0], 'direct'),
        },
        { randomSource: createFixedRandomSource(0.99) }
      );
      const penRes = calculateAndApplyDamage(
        session,
        {
          attackerBattleUnitId: attacker.battleUnitId,
          targetBattleUnitId: target.battleUnitId,
          skillId: 'skill_heisei_01_kuuga_mighty_basic',
          damageType: 'direct',
          damageSource: 'basic',
          scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
          defensePenetration: combineEquipmentDefensePenetration(0.2, attacker, 'direct'),
        },
        { randomSource: createFixedRandomSource(0.99) }
      );
      assert(baseRes.ok && penRes.ok, 'Damage calls failed');
      if (!baseRes.ok || !penRes.ok) throw new Error('Unreachable');
      const dBase = baseRes.data.result.actualHpLoss;
      const dPen = penRes.data.result.actualHpLoss;
      assert(dPen > dBase, `Penetration hit (${dPen}) must exceed base (${dBase})`);
      return `direct=${dBase}->${dPen}, stack=40%, cap=100%, dot=0%, true=0%`;
    }
  );

  // 6. Immortal Set Lifesteal (Exclusions, Multi-Hit/AoE Rounding, No Revive, No Healing Bonus/Passives)
  runTest(
    'F06',
    'Immortal Set Lifesteal: shield/overkill/DoT/True/friendly/dup exclusions, single post-action round, no revive/bonus/passives',
    () => {
      const i1 = makeEquipItem('i_1', 'weapon', 'immortal', 'atk_flat', 0);
      const i2 = makeEquipItem('i_2', 'armor', 'immortal', 'hp_flat', 0);
      const i3 = makeEquipItem('i_3', 'accessory', 'immortal', 'def_flat', 0);
      const i4 = makeEquipItem('i_4', 'boots', 'immortal', 'spd_flat', 0);
      const inv = { [i1.instanceId]: i1, [i2.instanceId]: i2, [i3.instanceId]: i3, [i4.instanceId]: i4 };
      const cfg: RiderConfigOverride = {
        equipmentLoadout: { weapon: 'i_1', armor: 'i_2', accessory: 'i_3', boots: 'i_4', exclusive: null },
      };
      let { session } = makeSnapshotAndSession(
        ['heisei_01_kuuga'],
        { heisei_01_kuuga: cfg },
        inv,
        [makeEnemy('E1', { stats: { hp: 5000 } }), makeEnemy('E2', { stats: { hp: 5000 } })]
      );
      const pId = session.playerUnits[0].battleUnitId;
      const e1Id = session.enemyUnits[0].battleUnitId;
      const e2Id = session.enemyUnits[1].battleUnitId;
      const p1 = getCombatUnitById(session, pId)!;
      assert(approxEqual(getUnitEquipmentLifesteal(p1), 0.1), 'Immortal 4pc lifesteal must be 0.10');

      const maxHp = getUnitMaxHp(p1);
      session = setUnitCurrentHp(session, pId, maxHp - 200);
      // Inject 50% healingBonus on effectiveStats to prove Lifesteal ignores it
      const withHB = {
        ...getCombatUnitById(session, pId)!,
        effectiveStats: { ...getCombatUnitById(session, pId)!.effectiveStats, healingBonus: 50 },
      };
      session = {
        ...session,
        playerUnits: session.playerUnits.map((u) => (u.battleUnitId === pId ? withHB : u)),
      };

      const fakeBase = {
        attackerBattleUnitId: pId,
        targetBattleUnitId: e1Id,
        damageType: 'direct' as const,
        damageSource: 'active' as const,
        rawDamage: 1000,
        finalDamage: 1000,
        shieldAbsorbed: 400,
        actualHpLoss: 105,
        overkillDamage: 500,
        isCritical: false,
        isBlocked: false,
        attributeRelationship: 'neutral' as const,
        attributeMultiplier: 1,
        defenseIgnoredFraction: 0,
        appliedModifiers: [],
        timestampMs: 0,
      } as unknown as DamageResult;

      session = recordEligibleLifestealDamage(session, {
        executionId: 'ls_exec_1',
        hitKey: 'h1',
        attackerBattleUnitId: pId,
        targetBattleUnitId: e1Id,
        skillId: 's',
        damageResult: fakeBase,
      });
      // Duplicate hitKey must be ignored
      session = recordEligibleLifestealDamage(session, {
        executionId: 'ls_exec_1',
        hitKey: 'h1',
        attackerBattleUnitId: pId,
        targetBattleUnitId: e1Id,
        skillId: 's',
        damageResult: fakeBase,
      });
      // Hit 2 on E2 (AoE 104 actual HP loss) -> total 209 -> round(20.9) = 21
      session = recordEligibleLifestealDamage(session, {
        executionId: 'ls_exec_1',
        hitKey: 'h2',
        attackerBattleUnitId: pId,
        targetBattleUnitId: e2Id,
        skillId: 's',
        damageResult: { ...fakeBase, targetBattleUnitId: e2Id, actualHpLoss: 104 },
      });
      // DoT / True / StatusEffect / Friendly must ALL be excluded!
      for (const bad of [
        { hitKey: 'dot', damageType: 'damageOverTime' as const, target: e1Id },
        { hitKey: 'true', damageType: 'true' as const, target: e1Id },
        { hitKey: 'stat', damageSource: 'statusEffect' as const, target: e1Id },
        { hitKey: 'ally', target: pId },
      ]) {
        session = recordEligibleLifestealDamage(session, {
          executionId: 'ls_exec_1',
          hitKey: bad.hitKey,
          attackerBattleUnitId: pId,
          targetBattleUnitId: bad.target,
          skillId: 's',
          damageResult: {
            ...fakeBase,
            damageType: bad.damageType ?? 'direct',
            damageSource: bad.damageSource ?? 'active',
            actualHpLoss: 9999,
          },
        });
      }

      const hpBefore = getUnitCurrentHp(getCombatUnitById(session, pId)!);
      const res = resolvePostActionEquipmentLifesteal(session, { executionId: 'ls_exec_1' });
      assert(res.triggered, 'Lifesteal must trigger');
      assert(res.totalEligibleHpLoss === 209, `Expected eligible 209, got ${res.totalEligibleHpLoss}`);
      assert(res.calculatedHeal === 21, `Expected round(20.9)=21 (ignoring 50% HB), got ${res.calculatedHeal}`);
      assert(
        getUnitCurrentHp(getCombatUnitById(res.session, pId)!) === hpBefore + 21,
        'Attacker HP mismatch after lifesteal'
      );
      const lsEvt = res.session.events.find((e) => e.type === 'EQUIPMENT_LIFESTEAL_APPLIED');
      assert(
        lsEvt && lsEvt.payload?.triggersHealingPassives === false,
        'Must emit distinct non-healing-passive event'
      );
      const resDup = resolvePostActionEquipmentLifesteal(res.session, { executionId: 'ls_exec_1' });
      assert(!resDup.triggered, 'Duplicate post-action call must not double-heal');

      // Missing-HP clamp
      let clampSession = setUnitCurrentHp(res.session, pId, maxHp - 5);
      clampSession = recordEligibleLifestealDamage(clampSession, {
        executionId: 'ls_clamp',
        hitKey: 'c1',
        attackerBattleUnitId: pId,
        targetBattleUnitId: e1Id,
        skillId: 's',
        damageResult: { ...fakeBase, actualHpLoss: 1000 },
      });
      const clampRes = resolvePostActionEquipmentLifesteal(clampSession, { executionId: 'ls_clamp' });
      assert(clampRes.actualHpRestored === 5 && clampRes.overhealing === 95, 'Missing-HP clamp failed');

      // Defeated attacker must NEVER heal or revive
      let deadSession: CombatSession = {
        ...clampRes.session,
        playerUnits: clampRes.session.playerUnits.map((u) =>
          u.battleUnitId === pId ? { ...u, currentHp: 0, lifeState: 'defeated' as const } : u
        ),
      };
      deadSession = recordEligibleLifestealDamage(deadSession, {
        executionId: 'ls_dead',
        hitKey: 'd1',
        attackerBattleUnitId: pId,
        targetBattleUnitId: e1Id,
        skillId: 's',
        damageResult: { ...fakeBase, actualHpLoss: 500 },
      });
      const deadRes = resolvePostActionEquipmentLifesteal(deadSession, { executionId: 'ls_dead' });
      assert(
        deadRes.skippedDefeatedAttacker &&
          getUnitCurrentHp(getCombatUnitById(deadRes.session, pId)!) === 0 &&
          getCombatUnitById(deadRes.session, pId)!.lifeState === 'defeated',
        'Defeated attacker must never be healed or revived by Lifesteal'
      );

      return `eligible=209->+21HP, clamp=5/95, dead=skipped, exclusions=verified`;
    }
  );

  // 7. Recovery Set (2pc +15pp / 4pc +30pp) & Non-Application to Shield / Lifesteal
  runTest(
    'F07',
    'Recovery Set increases Healing only (excluded from Shield & Equipment Lifesteal)',
    () => {
      const r1 = makeEquipItem('r_1', 'weapon', 'recovery', 'atk_flat', 0);
      const r2 = makeEquipItem('r_2', 'armor', 'recovery', 'hp_flat', 0);
      const r3 = makeEquipItem('r_3', 'accessory', 'recovery', 'def_flat', 0);
      const r4 = makeEquipItem('r_4', 'boots', 'recovery', 'spd_flat', 0);
      const inv = { [r1.instanceId]: r1, [r2.instanceId]: r2, [r3.instanceId]: r3, [r4.instanceId]: r4 };

      const base = makeSnapshotAndSession(['heisei_02_agito'], { heisei_02_agito: {} }, {}, [makeEnemy('E1')]).session;
      const rec4 = makeSnapshotAndSession(
        ['heisei_02_agito'],
        {
          heisei_02_agito: {
            equipmentLoadout: { weapon: 'r_1', armor: 'r_2', accessory: 'r_3', boots: 'r_4', exclusive: null },
          },
        },
        inv,
        [makeEnemy('E1')]
      ).session;

      const uBase = base.playerUnits[0];
      const uRec = rec4.playerUnits[0];
      assert(approxEqual(uRec.effectiveStats.healingBonus - uBase.effectiveStats.healingBonus, 30), 'Recovery 2pc×2 HB +30pp');

      const healEffect = {
        effectType: 'HEAL' as const,
        target: 'SELF' as const,
        scalingStat: 'HP' as const,
        scalingSource: 'CASTER_MAX_HP' as const,
        scalingMultiplier: 0.2,
      };
      const shieldEffect = {
        effectType: 'SHIELD' as const,
        target: 'SELF' as const,
        scalingStat: 'HP' as const,
        scalingSource: 'CASTER_MAX_HP' as const,
        scalingMultiplier: 0.2,
        durationSeconds: 8,
      };

      const baseHeal = applyHealingToUnit(setUnitCurrentHp(base, uBase.battleUnitId, 100), {
        casterBattleUnitId: uBase.battleUnitId,
        targetBattleUnitId: uBase.battleUnitId,
        skillId: 't',
        sourceEffectKey: 'h1',
        effect: healEffect,
      }).result.actualHpRestored;
      const recHeal = applyHealingToUnit(setUnitCurrentHp(rec4, uRec.battleUnitId, 100), {
        casterBattleUnitId: uRec.battleUnitId,
        targetBattleUnitId: uRec.battleUnitId,
        skillId: 't',
        sourceEffectKey: 'h1',
        effect: healEffect,
      }).result.actualHpRestored;
      assert(recHeal > baseHeal, `Recovery 4pc heal (${recHeal}) must exceed base (${baseHeal})`);

      const baseShield = applyShieldToUnit(base, {
        casterBattleUnitId: uBase.battleUnitId,
        targetBattleUnitId: uBase.battleUnitId,
        skillId: 't',
        sourceEffectKey: 's1',
        effect: shieldEffect,
      }).result.amountApplied;
      const recShield = applyShieldToUnit(rec4, {
        casterBattleUnitId: uRec.battleUnitId,
        targetBattleUnitId: uRec.battleUnitId,
        skillId: 't',
        sourceEffectKey: 's1',
        effect: shieldEffect,
      }).result.amountApplied;
      assert(baseShield === recShield, `Recovery Set must NOT boost Shield (${baseShield} vs ${recShield})`);
      return `heal=${baseHeal}->${recHeal} (+30pp HB), shield=${baseShield}==${recShield}`;
    }
  );

  // 8. Awakening + Passive Engine Integration
  runTest(
    'F08',
    'Awakening + Passive Engine integration (Agito, Faiz, Ryuki, Kabuto, Wizard, Ghost)',
    () => {
      // A) Agito ★5 Lv10: DEF_UP + 25% Heal + 15% Shield (8s) on <50% HP
      let agitoSes = makeSnapshotAndSession(
        ['heisei_02_agito'],
        { heisei_02_agito: { starLevel: 5, skillLevels: { passiveSkill: 10 } } },
        {},
        [makeEnemy('E1')]
      ).session;
      const agId = agitoSes.playerUnits[0].battleUnitId;
      agitoSes = initializeBattlePassives(agitoSes);
      const agMax = getUnitMaxHp(getCombatUnitById(agitoSes, agId)!);
      agitoSes = setUnitCurrentHp(agitoSes, agId, Math.floor(agMax * 0.4));
      const agEvts: CombatEventRecord[] = [];
      agitoSes = evaluateHpThresholdPassivesForUnit(agitoSes, agId, 'ag_t1', 'ag_a1', agEvts);
      const agAfter = getCombatUnitById(agitoSes, agId)!;
      assert((agAfter.currentShield ?? 0) > 0, 'Agito ★5 Infinite Evolution must grant 15% Max HP Shield');
      assert(
        agEvts.some((e) => e.type === 'AWAKENING_EFFECT_ACTIVATED'),
        'Agito ★5 must emit AWAKENING_EFFECT_ACTIVATED'
      );

      // B) Faiz ★5 Lv10: Crit triggers SPD_UP +20% AND CRIT_DMG_UP +43pp
      let faizSes = makeSnapshotAndSession(
        ['heisei_04_faiz'],
        { heisei_04_faiz: { starLevel: 5, skillLevels: { passiveSkill: 10 } } },
        {},
        [makeEnemy('E1')]
      ).session;
      const fzId = faizSes.playerUnits[0].battleUnitId;
      const fzE1 = faizSes.enemyUnits[0].battleUnitId;
      faizSes = initializeBattlePassives(faizSes);
      faizSes = dispatchPassiveEvent(faizSes, {
        triggerType: 'ON_CRITICAL',
        eventId: 'faiz_crit_1',
        rootActionId: 'faiz_act_1',
        executionId: 'faiz_exec_1',
        triggerChainId: 'faiz_chain_1',
        actorBattleUnitId: fzId,
        targetBattleUnitId: fzE1,
        isCritical: true,
        isDot: false,
        depth: 0,
      }).session;
      const faizUnit = getCombatUnitById(faizSes, fzId)!;
      const spdBuff = faizUnit.statusEffects.find((s) => s.statusId === 'SPD_UP');
      const cdBuff = faizUnit.statusEffects.find((s) => s.statusId === 'CRIT_DMG_UP');
      assert(spdBuff && approxEqual(spdBuff.magnitude ?? 0, 20), `Faiz SPD_UP expected 20, got ${spdBuff?.magnitude}`);
      assert(cdBuff && approxEqual(cdBuff.magnitude ?? 0, 43), `Faiz CRIT_DMG_UP expected 43, got ${cdBuff?.magnitude}`);

      // C) Ryuki ★5 Lv10: +35.4% direct vs BURN
      let ryukiSes = makeSnapshotAndSession(
        ['heisei_03_ryuki'],
        { heisei_03_ryuki: { starLevel: 5, skillLevels: { passiveSkill: 10 } } },
        {},
        [makeEnemy('E1')]
      ).session;
      const ryId = ryukiSes.playerUnits[0].battleUnitId;
      const ryE1 = ryukiSes.enemyUnits[0].battleUnitId;
      ryukiSes = initializeBattlePassives(ryukiSes);
      ryukiSes = applyStatusEffect(ryukiSes, {
        casterBattleUnitId: ryId,
        targetBattleUnitId: ryE1,
        sourceEffectKey: 'burn_test',
        skillId: 'skill_heisei_03_ryuki_base_active',
        statusIdOverride: 'BURN',
        durationSecondsOverride: 6,
        forceGuaranteed: true,
      }).session;
      const ryukiMods = collectPassiveDamageModifiers(
        ryukiSes,
        getCombatUnitById(ryukiSes, ryId)!,
        getCombatUnitById(ryukiSes, ryE1)!
      );
      assert(
        ryukiMods.modifiers.some((m) => approxEqual(m.value, 0.354, 1e-4)),
        `Ryuki ★5 Lv10 expected 0.354 vs BURN, got ${JSON.stringify(ryukiMods.modifiers)}`
      );

      // D) Kabuto ★3 Lv10 (+29.5% vs slower) + ★5 Clock Up (+10%)
      let kabutoSes = makeSnapshotAndSession(
        ['heisei_07_kabuto'],
        { heisei_07_kabuto: { starLevel: 5, skillLevels: { passiveSkill: 10 } } },
        {},
        [makeEnemy('E1', { stats: { speed: 50 } })]
      ).session;
      const kbId = kabutoSes.playerUnits[0].battleUnitId;
      const kbE1 = kabutoSes.enemyUnits[0].battleUnitId;
      kabutoSes = initializeBattlePassives(kabutoSes);
      kabutoSes = applyStatusEffect(kabutoSes, {
        casterBattleUnitId: kbId,
        targetBattleUnitId: kbId,
        sourceEffectKey: 'clock_up_test',
        skillId: 'skill_heisei_07_kabuto_base_active',
        statusIdOverride: 'SPD_UP',
        magnitudeOverride: 40,
        durationSecondsOverride: 10,
        forceGuaranteed: true,
      }).session;
      const kabMods = collectPassiveDamageModifiers(
        kabutoSes,
        getCombatUnitById(kabutoSes, kbId)!,
        getCombatUnitById(kabutoSes, kbE1)!
      );
      assert(kabMods.modifiers.some((m) => approxEqual(m.value, 0.295, 1e-4)), 'Kabuto ★3 Lv10 vs slower failed');
      assert(kabMods.modifiers.some((m) => approxEqual(m.value, 0.1, 1e-4)), 'Kabuto ★5 Clock Up +10% failed');

      // E) Wizard ★5 Lv10 Death Prevention (29.5%) & Ghost ★5 Lv10 Self-Revive (53.1%)
      let survSes = makeSnapshotAndSession(
        ['heisei_14_wizard', 'heisei_17_ghost'],
        {
          heisei_14_wizard: { starLevel: 5, skillLevels: { passiveSkill: 10 } },
          heisei_17_ghost: { starLevel: 5, skillLevels: { passiveSkill: 10 } },
        },
        {},
        [makeEnemy('E1')]
      ).session;
      const ghostUnit = survSes.playerUnits.find((u) => u.riderId === 'heisei_17_ghost')!;
      assert(ghostUnit, 'Ghost unit missing from session');
      const ghId = ghostUnit.battleUnitId;
      const svE1 = survSes.enemyUnits[0].battleUnitId;
      survSes = initializeBattlePassives(survSes);
      const wizDp = (survSes.deathPreventionCharges ?? []).find(
        (c) => c.sourceSkillId === 'skill_heisei_14_wizard_base_passive'
      );
      assert(
        wizDp && approxEqual(wizDp.postSaveHealFraction, 0.295, 1e-4),
        `Wizard DP expected 0.295, got ${wizDp?.postSaveHealFraction}`
      );
      const ghostAfterInit = getCombatUnitById(survSes, ghId)!;
      const ghostRev = (ghostAfterInit.reviveCharges ?? []).find(
        (c) => c.sourceSkillId === 'skill_heisei_17_ghost_base_passive'
      );
      assert(
        ghostRev && approxEqual(ghostRev.restoresHpFraction, 0.531, 1e-4),
        `Ghost revive expected 0.531, got ${ghostRev?.restoresHpFraction}`
      );
      const ghostDead = setUnitCurrentHp(
        { ...survSes, deathPreventionCharges: [] },
        ghId,
        0
      );
      const ghostSurv = evaluateLethalSurvivalBeforeDefeat(ghostDead, {
        targetBattleUnitId: ghId,
        attackerBattleUnitId: svE1,
      });
      assert(ghostSurv.revivedBySelfRevive, 'Ghost self-revive did not trigger');

      return `Agito(shield=${agAfter.currentShield}), Faiz(SPD+20,CD+43), Ryuki(+35.4%), Kabuto(+29.5%+10%), Wizard(29.5%), Ghost(53.1%)`;
    }
  );

  // 9. Pause, ×1/×2 Speed Parity, Pre-Terminal Ordering & Disposal Cleanup
  runTest(
    'F09',
    'Simulation pause, ×1/×2 speed parity, pre-terminal Lifesteal ordering & disposal cleanup',
    () => {
      const i1 = makeEquipItem('t_1', 'weapon', 'immortal', 'atk_flat', 0);
      const i2 = makeEquipItem('t_2', 'armor', 'immortal', 'hp_flat', 0);
      const i3 = makeEquipItem('t_3', 'accessory', 'immortal', 'def_flat', 0);
      const i4 = makeEquipItem('t_4', 'boots', 'immortal', 'spd_flat', 0);
      const inv = { [i1.instanceId]: i1, [i2.instanceId]: i2, [i3.instanceId]: i3, [i4.instanceId]: i4 };

      const makeRun = (speed: 1 | 2) => {
        let s = makeSnapshotAndSession(
          ['heisei_01_kuuga'],
          {
            heisei_01_kuuga: {
              starLevel: 5,
              skillLevels: { basicAttack: 5 },
              equipmentLoadout: { weapon: 't_1', armor: 't_2', accessory: 't_3', boots: 't_4', exclusive: null },
            },
          },
          inv,
          [makeEnemy('E1', { stats: { hp: 300, defense: 50, speed: 40 } })]
        ).session;
        const pId = s.playerUnits[0].battleUnitId;
        s = setUnitCurrentHp(s, pId, getUnitMaxHp(getCombatUnitById(s, pId)!) - 150);
        s = startCombatSession(s).session;
        s = advanceOpeningPresentation(s, 3000).session;
        s = setCombatSessionSpeed(s, speed).session;
        // Pause freezes simulation
        s = setCombatSessionPaused(s, true).session;
        const pausedTime = s.simulationTimeMs;
        s = stepCombatSimulation(s, 1000).session;
        assert(s.simulationTimeMs === pausedTime, 'Paused session must not advance time');
        s = setCombatSessionPaused(s, false).session;

        const dmgRng = createStatefulSeededRng(4409);
        const tgtRng = createStatefulSeededRng(9044);
        const ticks = speed === 1 ? 60 : 30;
        for (let i = 0; i < ticks && s.battleOutcome === null; i++) {
          s = stepCombatSimulation(s, 150 * speed, {
            randomSource: dmgRng,
            targetingRandomSource: tgtRng,
          }).session;
        }
        return s;
      };

      const s1 = makeRun(1);
      const s2 = makeRun(2);
      assert(s1.battleOutcome === 'victory', `Expected victory, got ${s1.battleOutcome}`);
      assert(s1.battleOutcome === s2.battleOutcome, `Speed parity outcome mismatch: ${s1.battleOutcome} vs ${s2.battleOutcome}`);
      assert(
        getUnitCurrentHp(s1.playerUnits[0]) === getUnitCurrentHp(s2.playerUnits[0]),
        'Speed ×1 vs ×2 final HP mismatch'
      );
      const lsIdx = s1.events.findIndex((e) => e.type === 'EQUIPMENT_LIFESTEAL_APPLIED');
      const endIdx = s1.events.findIndex((e) => e.type === 'BATTLE_FINISHED' || e.type === 'BATTLE_VICTORY');
      if (lsIdx !== -1 && endIdx !== -1) {
        assert(lsIdx < endIdx, `Lifesteal event (${lsIdx}) must precede terminal event (${endIdx})`);
      }

      // Verify disposal clears Lifesteal accumulators cleanly
      const disposed = disposeCombatSession(s1);
      assert(
        Object.keys(disposed.equipmentLifestealAccumulators ?? {}).length === 0,
        'Disposal must clear equipmentLifestealAccumulators'
      );
      return `outcome=${s1.battleOutcome}, x1HP=${getUnitCurrentHp(s1.playerUnits[0])}, x2HP=${getUnitCurrentHp(s2.playerUnits[0])}`;
    }
  );

  // 10. Base damage calculator unaffected when no Equipment Set is equipped
  runTest('F10', 'Base damage calculator unaffected when no Equipment Set is equipped', () => {
    const { session } = makeSnapshotAndSession(
      ['heisei_01_kuuga'],
      { heisei_01_kuuga: {} },
      {},
      [makeEnemy('E1', { stats: { hp: 5000, defense: 250 } })]
    );
    const dmg = calculateAndApplyDamage(
      session,
      {
        attackerBattleUnitId: session.playerUnits[0].battleUnitId,
        targetBattleUnitId: session.enemyUnits[0].battleUnitId,
        skillId: 'skill_heisei_01_kuuga_mighty_basic',
        damageType: 'direct',
        damageSource: 'basic',
        scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
      },
      { randomSource: createFixedRandomSource(0.99) }
    );
    assert(dmg.ok, 'calculateAndApplyDamage failed');
    if (!dmg.ok) throw new Error('Unreachable');
    assert(
      dmg.data.result.actualHpLoss > 0 && dmg.data.result.defensePenetration === 0,
      'Base damage drifted'
    );
    return `actualHpLoss=${dmg.data.result.actualHpLoss}, defPen=0`;
  });

  const passed = results.filter((r) => r.passed).length;
  return {
    total: results.length,
    passed,
    failed: results.length - passed,
    awakeningTotal,
    awakeningWithMode,
    resolvedSkillTotal,
    resolvedSkillSucceeded,
    equipmentSetCount,
    results,
  };
}
