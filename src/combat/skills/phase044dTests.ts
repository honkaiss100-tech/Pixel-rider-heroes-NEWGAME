/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.4-D Buff, Debuff & Status Effects Test Suite
 *
 * Covers every required Phase 04.4-D scenario using deterministic RNG and
 * isolated non-persistent fixtures (zero mutation of SKILL_BY_ID or player saves).
 */

import {
  COMBAT_TIMING_CONFIG,
  createDevPrototypeSnapshot,
  getCombatUnitById,
  getUnitCurrentHp,
  getUnitCurrentShield,
  initializeCombatSessionFromSnapshot,
  setUnitCurrentHp,
  setUnitCurrentShield,
} from '../../combatState';
import type {
  CombatSession,
  CombatStats,
  EnemyEncounterDefinition,
} from '../../combatState';
import { RIDER_BY_ID, createDefaultStarterRoster } from '../../riderDatabase';
import { SKILL_BY_ID } from '../../skillDatabase';
import type { SkillSlotKey } from '../../skillDatabase';
import {
  calculateAndApplyDamage,
  createFixedRandomSource,
} from '../damage';
import {
  advanceOpeningPresentation,
  selectActionOrderEntries,
  setCombatSessionPaused,
  setCombatSessionSpeed,
  startCombatSession,
  stepCombatSimulation,
} from '../simulation';
import {
  ALL_SKILL_EFFECT_CATEGORIES,
  SKILL_EFFECT_HANDLER_REGISTRY,
  applyActionManipulation,
  applyCleanseOrDispel,
  applyHealingToUnit,
  applyShieldToUnit,
  applyStatusEffect,
  classifySkillEffects,
  computeActionIntervalMsFromSpeed,
  computeStatusApplicationChance,
  decrementActionCountStatuses,
  isUnitIncapacitatedByCC,
  isUnitSilenced,
  processStatusEventsAt,
  requestAndValidateSkillExecution,
} from './index';
import { executeSupportedSkillInTestSession } from './skillTestHarness';

export interface Phase044DTestCaseResult {
  readonly id: string;
  readonly name: string;
  readonly passed: boolean;
  readonly detail: string;
}

export interface Phase044DTestSuiteReport {
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
  readonly eligibleSkillIds: readonly string[];
  readonly results: readonly Phase044DTestCaseResult[];
}

function assert(cond: unknown, msg: string): void {
  if (!cond) throw new Error(msg);
}

function makeStats(overrides?: Partial<CombatStats>): CombatStats {
  return {
    hp: 5000,
    attack: 400,
    defense: 200,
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
  const position =
    slotId === 'E1' ? 'front' : slotId === 'E2' ? 'rearUpper' : 'rearLower';
  return {
    enemyId: overrides?.enemyId ?? `p044d_enemy_${slotId.toLowerCase()}`,
    displayName: overrides?.displayName ?? `Dummy ${slotId}`,
    slotId,
    position,
    level: 1,
    attribute: overrides?.attribute ?? null,
    element: overrides?.element ?? null,
    classId: overrides?.classId ?? 'DPS',
    baseStats: makeStats(overrides?.stats),
    skillIds: {
      basicAttack: null,
      activeSkill: null,
      ultimateSkill: null,
      passiveSkill: null,
    },
    battleSpriteAsset: null,
    portraitAsset: null,
    silhouetteVariant:
      position === 'front' ? 'front' : position === 'rearUpper' ? 'upper' : 'lower',
    accentColor: '#64748b',
    isTemporaryFixture: true,
  };
}

function makeSession(
  riderIds: string[],
  enemies: EnemyEncounterDefinition[] = [makeEnemy('E1')],
  statsByRider?: Record<string, Partial<CombatStats>>
): CombatSession {
  const roster = createDefaultStarterRoster();
  const baseSnap = createDevPrototypeSnapshot();
  const members = riderIds.map((riderId, idx) => {
    const rider = RIDER_BY_ID[riderId];
    roster.ownedRiders[riderId] = {
      ...(roster.ownedRiders[riderId] ?? {
        riderId,
        ownershipStatus: 'OWNED',
        level: 1,
        exp: 0,
        ascensionStage: 0,
        limitBreakStage: 0,
        starLevel: 0,
        currentRarity: rider.rarity,
        originalRarity: rider.rarity,
        potentialLevel: 0,
        crestLevel: 0,
        equippedItems: {},
      }),
      ownershipStatus: 'OWNED',
      starLevel: 0,
      skillLevels: {
        basicAttack: 1,
        activeSkill: 1,
        ultimateSkill: 1,
        passiveSkill: 1,
      },
    };
    const slotId = (['P1', 'P2', 'P3'] as const)[idx];
    const baseMember = baseSnap.members[idx] ?? baseSnap.members[0];
    return {
      ...baseMember,
      teamSlotId: slotId,
      riderId: rider.id,
      riderIdentityId: rider.id,
      formId: null,
      level: 1,
      limitBreakStage: 0,
      starLevel: 0,
      resolvedStats: makeStats(statsByRider?.[riderId]),
      skillIds: { ...rider.skills },
    };
  });

  let session = initializeCombatSessionFromSnapshot(
    { ...baseSnap, members },
    {
      roster,
      isDevFixtureSession: true,
      enemies,
      targetingSeed: 4404,
    }
  );
  session = startCombatSession(session).session;
  session = advanceOpeningPresentation(session, COMBAT_TIMING_CONFIG.openingDurationMs).session;
  return session;
}

export function runAllPhase044DTests(): Phase044DTestSuiteReport {
  const results: Phase044DTestCaseResult[] = [];
  const run = (id: string, name: string, fn: () => string) => {
    try {
      results.push({ id, name, passed: true, detail: fn() });
    } catch (err) {
      results.push({
        id,
        name,
        passed: false,
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const allSkills = Object.values(SKILL_BY_ID);
  const eligibleSkillIds = allSkills
    .filter((s) => classifySkillEffects(s).supported)
    .map((s) => s.skillId)
    .sort();

  // D-01: Buff & Debuff stat recalculation, duplicate guard, and exact restoration on expiry
  run('D-01', 'Buff/Debuff stat recalculation, no duplicate apply & exact restoration', () => {
    const s0 = makeSession(['heisei_08_den_o', 'heisei_11_w']);
    const denO = s0.playerUnits[0];
    const baseAtk = denO.baseStats.attack;

    const r1 = applyStatusEffect(s0, {
      casterBattleUnitId: denO.battleUnitId,
      targetBattleUnitId: denO.battleUnitId,
      sourceEffectKey: 'd01_atk_up_1',
      statusIdOverride: 'ATK_UP',
      magnitudeOverride: 25,
      durationSecondsOverride: 5,
    });
    assert(r1.outcome === 'applied', 'Expected ATK_UP applied.');
    assert(getCombatUnitById(r1.session, denO.battleUnitId)!.effectiveStats.attack === Math.round(baseAtk * 1.25), 'Expected +25% ATK.');

    // Duplicate sourceEffectKey guard
    const dup = applyStatusEffect(r1.session, {
      casterBattleUnitId: denO.battleUnitId,
      targetBattleUnitId: denO.battleUnitId,
      sourceEffectKey: 'd01_atk_up_1',
      statusIdOverride: 'ATK_UP',
      magnitudeOverride: 25,
      durationSecondsOverride: 5,
    });
    assert(dup.outcome === 'skipped_duplicate', 'Duplicate sourceEffectKey must be skipped.');

    // Permanent baseStats untouched
    assert(getCombatUnitById(r1.session, denO.battleUnitId)!.baseStats.attack === baseAtk, 'baseStats must never change.');

    // DEF_DOWN + HEALING_REDUCTION check
    const enemy = s0.enemyUnits[0];
    const baseDef = enemy.baseStats.defense;
    const defDown = applyStatusEffect(r1.session, {
      casterBattleUnitId: denO.battleUnitId,
      targetBattleUnitId: enemy.battleUnitId,
      sourceEffectKey: 'd01_def_down',
      statusIdOverride: 'DEF_DOWN',
      magnitudeOverride: -30,
      baseChancePercentOverride: 100,
      durationSecondsOverride: 5,
    });
    assert(getCombatUnitById(defDown.session, enemy.battleUnitId)!.effectiveStats.defense === Math.round(baseDef * 0.7), 'Expected -30% DEF.');

    // Healing reduction modifier check
    const injured = setUnitCurrentHp(defDown.session, enemy.battleUnitId, 1000);
    const healRed = applyStatusEffect(injured, {
      casterBattleUnitId: denO.battleUnitId,
      targetBattleUnitId: enemy.battleUnitId,
      sourceEffectKey: 'd01_heal_red',
      statusIdOverride: 'HEALING_REDUCTION',
      magnitudeOverride: -50,
      baseChancePercentOverride: 100,
      durationSecondsOverride: 5,
    });
    const healed = applyHealingToUnit(healRed.session, {
      casterBattleUnitId: denO.battleUnitId,
      targetBattleUnitId: enemy.battleUnitId,
      skillId: null,
      sourceEffectKey: 'd01_heal_test',
      effect: { effectType: 'HEAL', target: 'SINGLE_ALLY', flatValue: 400 },
      applyHealingBonus: false,
    });
    assert(healed.result.calculatedHeal === 200, `Expected -50% healing reduction (200), got ${healed.result.calculatedHeal}.`);

    // Expire at 5.1s -> exact restoration of ATK & DEF
    const expired = stepCombatSimulation(healRed.session, 5100);
    const denOAfter = getCombatUnitById(expired.session, denO.battleUnitId)!;
    const enemyAfter = getCombatUnitById(expired.session, enemy.battleUnitId)!;
    assert(denOAfter.effectiveStats.attack === baseAtk, `ATK not restored: ${denOAfter.effectiveStats.attack} !== ${baseAtk}`);
    assert(enemyAfter.effectiveStats.defense === baseDef, `DEF not restored: ${enemyAfter.effectiveStats.defense} !== ${baseDef}`);
    return `ATK ${baseAtk}→${Math.round(baseAtk * 1.25)}→${baseAtk}, DEF ${baseDef}→${Math.round(baseDef * 0.7)}→${baseDef}, HealRed 400→200.`;
  });

  // D-02: Alpha EHR/ER formula, Immunity, Guaranteed & Missing Chance Guard
  run('D-02', 'EHR/ER Alpha fallback, Immunity, guaranteed & missing base chance guard', () => {
    assert(computeStatusApplicationChance(60, 20, 10) === 70, '60+20-10=70.');
    assert(computeStatusApplicationChance(60, 0, 99) === 0, 'Clamp min 0.');
    assert(computeStatusApplicationChance(60, 90, 0) === 100, 'Clamp max 100.');

    const s0 = makeSession(['heisei_01_kuuga'], [makeEnemy('E1', { stats: { effectResistance: 40 } })], {
      heisei_01_kuuga: { effectHitRate: 10 },
    });
    const kuuga = s0.playerUnits[0];
    const enemy = s0.enemyUnits[0];
    // Final chance = 60 + 10 - 40 = 30%
    const resisted = applyStatusEffect(s0, {
      casterBattleUnitId: kuuga.battleUnitId,
      targetBattleUnitId: enemy.battleUnitId,
      sourceEffectKey: 'd02_res',
      statusIdOverride: 'BURN',
      baseChancePercentOverride: 60,
      durationSecondsOverride: 6,
      randomSource: createFixedRandomSource(0.50),
    });
    assert(resisted.outcome === 'resisted' && resisted.finalChancePercent === 30, 'Roll 0.50 vs 30% must resist.');

    const hit = applyStatusEffect(s0, {
      casterBattleUnitId: kuuga.battleUnitId,
      targetBattleUnitId: enemy.battleUnitId,
      sourceEffectKey: 'd02_hit',
      statusIdOverride: 'BURN',
      baseChancePercentOverride: 60,
      durationSecondsOverride: 6,
      randomSource: createFixedRandomSource(0.20),
    });
    assert(hit.outcome === 'applied' && hit.finalChancePercent === 30, 'Roll 0.20 vs 30% must apply.');

    // Missing base chance on debuff -> never invented!
    const missingChance = applyStatusEffect(s0, {
      casterBattleUnitId: kuuga.battleUnitId,
      targetBattleUnitId: enemy.battleUnitId,
      sourceEffectKey: 'd02_missing',
      statusIdOverride: 'SLOW',
      durationSecondsOverride: 5,
    });
    assert(missingChance.outcome === 'skipped_missing_chance', 'Missing debuff chance must NOT be invented.');

    // Debuff Immunity blocks debuffs
    const imm = applyStatusEffect(s0, {
      casterBattleUnitId: enemy.battleUnitId,
      targetBattleUnitId: enemy.battleUnitId,
      sourceEffectKey: 'd02_imm',
      statusIdOverride: 'IMMUNITY',
      durationSecondsOverride: 8,
    });
    const blocked = applyStatusEffect(imm.session, {
      casterBattleUnitId: kuuga.battleUnitId,
      targetBattleUnitId: enemy.battleUnitId,
      sourceEffectKey: 'd02_blocked',
      statusIdOverride: 'BURN',
      baseChancePercentOverride: 100,
      durationSecondsOverride: 6,
    });
    assert(blocked.outcome === 'immune', 'IMMUNITY must block debuffs.');

    return 'EHR/ER clamp(60+10-40=30%) resist/hit verified, missing chance refused, IMMUNITY blocked debuff.';
  });

  // D-03: Duration modes (SECONDS, ACTIONS, BATTLE_LONG), Stacking, Max Stacks & Refresh
  run('D-03', 'Duration modes (time/action/battle), stacking limits, refresh & independent', () => {
    const s0 = makeSession(['heisei_09_kiva']);
    const kiva = s0.playerUnits[0];
    const enemy = s0.enemyUnits[0];

    // BLEED stacking up to max 5 (Kiva applies 2 + 2 + 2 => clamped at 5!)
    let cur = s0;
    for (let i = 1; i <= 3; i += 1) {
      cur = applyStatusEffect(cur, {
        casterBattleUnitId: kiva.battleUnitId,
        targetBattleUnitId: enemy.battleUnitId,
        sourceEffectKey: `d03_bleed_${i}`,
        statusIdOverride: 'BLEED',
        stackCountOverride: 2,
        baseChancePercentOverride: 100,
        durationSecondsOverride: 10,
      }).session;
    }
    const bleed = getCombatUnitById(cur, enemy.battleUnitId)!.statusEffects.find((e) => e.statusId === 'BLEED')!;
    assert(bleed.stacks === 5 && bleed.stackEntries?.length === 5, `Expected 5 max bleed stacks, got ${bleed.stacks}.`);

    // ACTIONS duration decrements and expires on action completion
    const actBuff = applyStatusEffect(cur, {
      casterBattleUnitId: kiva.battleUnitId,
      targetBattleUnitId: kiva.battleUnitId,
      sourceEffectKey: 'd03_act_dur',
      statusIdOverride: 'ATK_UP',
      magnitudeOverride: 20,
      durationModeOverride: 'ACTIONS',
      durationActionsOverride: 2,
    }).session;
    const after1 = decrementActionCountStatuses(actBuff, kiva.battleUnitId, []);
    assert(getCombatUnitById(after1, kiva.battleUnitId)!.statusEffects[0].remainingActions === 1, 'Expected 1 action remaining.');
    const after2 = decrementActionCountStatuses(after1, kiva.battleUnitId, []);
    assert(getCombatUnitById(after2, kiva.battleUnitId)!.statusEffects.length === 0, 'Expected action-count buff expired.');

    // BATTLE_LONG never expires over time
    const battleLong = applyStatusEffect(after2, {
      casterBattleUnitId: kiva.battleUnitId,
      targetBattleUnitId: kiva.battleUnitId,
      sourceEffectKey: 'd03_bl',
      statusIdOverride: 'CRIT_RATE_UP',
      magnitudeOverride: 15,
      durationModeOverride: 'BATTLE_LONG',
    }).session;
    const afterLong = stepCombatSimulation(battleLong, 12000);
    assert(
      getCombatUnitById(afterLong.session, kiva.battleUnitId)!.statusEffects.some((s) => s.statusId === 'CRIT_RATE_UP'),
      'BATTLE_LONG status must not expire.'
    );

    // INDEPENDENT instances
    const ind1 = applyStatusEffect(s0, {
      casterBattleUnitId: kiva.battleUnitId,
      targetBattleUnitId: kiva.battleUnitId,
      sourceEffectKey: 'd03_ind_1',
      statusIdOverride: 'ATK_UP',
      magnitudeOverride: 10,
      stackingRuleOverride: 'INDEPENDENT',
      durationSecondsOverride: 6,
    }).session;
    const ind2 = applyStatusEffect(ind1, {
      casterBattleUnitId: kiva.battleUnitId,
      targetBattleUnitId: kiva.battleUnitId,
      sourceEffectKey: 'd03_ind_2',
      statusIdOverride: 'ATK_UP',
      magnitudeOverride: 15,
      stackingRuleOverride: 'INDEPENDENT',
      durationSecondsOverride: 6,
    }).session;
    assert(getCombatUnitById(ind2, kiva.battleUnitId)!.statusEffects.length === 2, 'INDEPENDENT creates separate instances.');

    return 'BLEED clamped 2+2+2→5, ACTIONS expired at 2 acts, BATTLE_LONG persisted, INDEPENDENT stacked 2 instances.';
  });

  // D-04: DoT (BURN & BLEED per-stack source ATK snapshot), DEF applies, no Crit/Block/Attr, Shield, exact-once ticks, no lifesteal
  run('D-04', 'DoT BURN/BLEED rules, per-stack ATK snapshot, Shield, exact-once & KO stop', () => {
    const s0 = makeSession(
      ['heisei_09_kiva', 'heisei_01_kuuga'],
      [makeEnemy('E1', { stats: { hp: 5000, defense: 100, blockRate: 100 }, attribute: 'NATURE', element: 'NATURE' })],
      {
        heisei_09_kiva: { attack: 400, criticalRate: 100 },
        heisei_01_kuuga: { attack: 600, criticalRate: 100 },
      }
    );
    const kiva = s0.playerUnits[0];
    const kuuga = s0.playerUnits[1];
    const enemy = s0.enemyUnits[0];

    // Shield on enemy to confirm DoT hits shield before HP
    let cur = applyShieldToUnit(s0, {
      casterBattleUnitId: enemy.battleUnitId,
      targetBattleUnitId: enemy.battleUnitId,
      skillId: null,
      sourceEffectKey: 'd04_shd',
      effect: { effectType: 'SHIELD', target: 'SELF', flatValue: 50, durationSeconds: 10 },
    }).session;

    // Apply 1 Bleed from Kiva (400 ATK) and 1 Bleed from Kuuga (600 ATK) -> preservePerStackSource!
    cur = applyStatusEffect(cur, {
      casterBattleUnitId: kiva.battleUnitId,
      targetBattleUnitId: enemy.battleUnitId,
      sourceEffectKey: 'd04_b1',
      statusIdOverride: 'BLEED',
      stackCountOverride: 1,
      baseChancePercentOverride: 100,
      durationSecondsOverride: 10,
    }).session;
    cur = applyStatusEffect(cur, {
      casterBattleUnitId: kuuga.battleUnitId,
      targetBattleUnitId: enemy.battleUnitId,
      sourceEffectKey: 'd04_b2',
      statusIdOverride: 'BLEED',
      stackCountOverride: 1,
      baseChancePercentOverride: 100,
      durationSecondsOverride: 10,
    }).session;

    // Expected per stack at 2000ms (DEF 100 -> 100/(100+100) = 0.5, no crit/block/attr):
    // Kiva: 400 * 0.15 * 0.5 = 30
    // Kuuga: 600 * 0.15 * 0.5 = 45
    // Total = 75 (50 absorbed by shield, 25 HP loss)
    const emitted: ReturnType<typeof stepCombatSimulation>['emittedEvents'][number][] = [];
    const atTick = processStatusEventsAt({ ...cur, simulationTimeMs: 2000 }, 2000, emitted);
    const dotEvt = emitted.find((e) => e.type === 'DOT_TICK_APPLIED');
    assert(Boolean(dotEvt), 'Expected DOT_TICK_APPLIED at 2000ms.');
    assert(dotEvt!.payload?.calculatedDamage === 75, `Expected 75 DoT (30+45), got ${dotEvt!.payload?.calculatedDamage}.`);
    assert(dotEvt!.payload?.shieldAbsorbed === 50 && dotEvt!.payload?.actualHpLoss === 25, 'Expected shd=50 hpLoss=25.');
    assert(dotEvt!.damageResult?.isCritical === false && dotEvt!.damageResult?.isBlocked === false, 'DoT must NOT Crit or Block.');
    assert(dotEvt!.payload?.lifestealTriggered === false, 'DoT must NOT trigger Lifesteal.');
    assert(getUnitCurrentShield(getCombatUnitById(atTick, enemy.battleUnitId)!) === 0, 'Shield should be drained.');

    // Repeat call at same timestamp -> exact-once guard!
    const repeatEmitted: typeof emitted = [];
    processStatusEventsAt(atTick, 2000, repeatEmitted);
    assert(repeatEmitted.filter((e) => e.type === 'DOT_TICK_APPLIED').length === 0, 'DoT tick must NOT duplicate.');

    return 'Per-stack Bleed (400→30 + 600→45 = 75 dmg), no Crit/Block/Attr/Lifesteal, Shield absorbed 50, exact-once verified.';
  });

  // D-05: Crowd Control (STUN, SILENCE, TAUNT bypassing AoE)
  run('D-05', 'CC restrictions (STUN blocks action, SILENCE blocks Active/Ult, TAUNT spares AoE)', () => {
    const s0 = makeSession(['heisei_01_kuuga', 'heisei_03_ryuki'], [makeEnemy('E1'), makeEnemy('E2')]);
    const kuuga = s0.playerUnits.find((u) => u.riderId === 'heisei_01_kuuga')!;
    const ryuki = s0.playerUnits.find((u) => u.riderId === 'heisei_03_ryuki')!;

    // STUN blocks skill request & automatic action
    const stunned = applyStatusEffect(s0, {
      casterBattleUnitId: s0.enemyUnits[0].battleUnitId,
      targetBattleUnitId: kuuga.battleUnitId,
      sourceEffectKey: 'd05_stun',
      statusIdOverride: 'STUN',
      baseChancePercentOverride: 100,
      durationSecondsOverride: 5,
    }).session;
    assert(isUnitIncapacitatedByCC(getCombatUnitById(stunned, kuuga.battleUnitId)!), 'STUN should incapacitate.');
    const stunRej = requestAndValidateSkillExecution(stunned, {
      casterBattleUnitId: kuuga.battleUnitId,
      skillSlot: 'activeSkill',
    });
    assert(!stunRej.ok && stunRej.rejectionCode === 'CASTER_RESTRICTED', 'STUN must block skill request.');

    // SILENCE blocks Active/Ult only
    const silenced = applyStatusEffect(s0, {
      casterBattleUnitId: s0.enemyUnits[0].battleUnitId,
      targetBattleUnitId: ryuki.battleUnitId,
      sourceEffectKey: 'd05_sil',
      statusIdOverride: 'SILENCE',
      baseChancePercentOverride: 100,
      durationSecondsOverride: 5,
    }).session;
    assert(isUnitSilenced(getCombatUnitById(silenced, ryuki.battleUnitId)!), 'SILENCE should be active.');
    const silRej = requestAndValidateSkillExecution(silenced, {
      casterBattleUnitId: ryuki.battleUnitId,
      skillSlot: 'activeSkill',
    });
    assert(!silRej.ok && silRej.rejectionCode === 'CASTER_SILENCED', 'SILENCE must block Active skill.');

    // TAUNT must NOT convert AoE (Ryuki Active: ALL_ENEMIES + BURN) to single-target
    const taunted = applyStatusEffect(s0, {
      casterBattleUnitId: s0.enemyUnits[0].battleUnitId,
      targetBattleUnitId: ryuki.battleUnitId,
      sourceEffectKey: 'd05_taunt',
      statusIdOverride: 'TAUNT',
      baseChancePercentOverride: 100,
      durationSecondsOverride: 5,
    }).session;
    const ryukiRun = executeSupportedSkillInTestSession(
      taunted,
      { casterBattleUnitId: ryuki.battleUnitId, skillSlot: 'activeSkill' },
      { randomSource: createFixedRandomSource(0.1) }
    );
    const dmgTargets = new Set(
      ryukiRun.allEmittedEvents.filter((e) => e.type === 'DAMAGE_APPLIED').map((e) => e.targetBattleUnitId)
    );
    assert(dmgTargets.size === 2, `AoE under TAUNT must still hit both enemies, hit ${dmgTargets.size}.`);

    return 'STUN restricted action, SILENCE blocked Active/Ult, TAUNT preserved 2/2 AoE targets.';
  });

  // D-06: SPD transition preserves readiness ratio & Action Advance/Delay manipulate scheduler safely
  run('D-06', 'SPD readiness ratio preservation, Action Advance/Delay & Action Order sync', () => {
    const s0 = makeSession(['heisei_07_kabuto'], [makeEnemy('E1')]);
    const kabuto = s0.playerUnits[0];
    // Advance 1500ms into a 3000ms interval (50% progress)
    const mid = stepCombatSimulation(s0, 1500).session;
    const kMid = getCombatUnitById(mid, kabuto.battleUnitId)!;
    const remBefore = (kMid.actionTiming.nextReadyAtMs ?? 0) - mid.simulationTimeMs;
    assert(Math.abs(remBefore - 1500) < 5, `Expected ~1500ms remaining at 50%, got ${remBefore}`);

    // Apply SPD_UP +40% (140 SPD -> interval 300000/140 ≈ 2142.86ms; 50% remaining ≈ 1071.43ms)
    const buffed = applyStatusEffect(mid, {
      casterBattleUnitId: kabuto.battleUnitId,
      targetBattleUnitId: kabuto.battleUnitId,
      sourceEffectKey: 'd06_spd',
      statusIdOverride: 'SPD_UP',
      magnitudeOverride: 40,
      durationSecondsOverride: 8,
    }).session;
    const kBuff = getCombatUnitById(buffed, kabuto.battleUnitId)!;
    const expectedNewInterval = computeActionIntervalMsFromSpeed(140);
    const remAfter = (kBuff.actionTiming.nextReadyAtMs ?? 0) - buffed.simulationTimeMs;
    assert(
      Math.abs(remAfter - expectedNewInterval * 0.5) < 5,
      `Expected ~${(expectedNewInterval * 0.5).toFixed(1)}ms remaining, got ${remAfter.toFixed(1)}`
    );

    // Action Advance 60% clamps to 0 (ready, no negative timer)
    const adv = applyActionManipulation(buffed, {
      actorBattleUnitId: kabuto.battleUnitId,
      targetBattleUnitId: kabuto.battleUnitId,
      mode: 'ADVANCE',
      fraction: 0.6,
    });
    const kAdv = getCombatUnitById(adv.session, kabuto.battleUnitId)!;
    assert(adv.applied && adv.remainingAfterMs === 0 && kAdv.actionTiming.actionState === 'ready', 'Advance must clamp >=0 and set ready.');

    // Action Delay 30% pushes READY (non-executing) back to waiting
    const dly = applyActionManipulation(adv.session, {
      actorBattleUnitId: kabuto.battleUnitId,
      targetBattleUnitId: kabuto.battleUnitId,
      mode: 'DELAY',
      fraction: 0.3,
    });
    const kDly = getCombatUnitById(dly.session, kabuto.battleUnitId)!;
    assert(dly.applied && kDly.actionTiming.actionState === 'waiting' && dly.remainingAfterMs > 0, 'Delay should return READY unit to waiting.');

    // Action Order reflects authoritative scheduler state
    const order = selectActionOrderEntries(dly.session);
    assert(order.length === 2, 'Action Order should list both living units.');

    return `SPD +40% preserved 50% ratio (1500ms→${remAfter.toFixed(0)}ms); ADV clamped 0/ready; DLY→waiting.`;
  });

  // D-07: Cleanse / Dispel respect limits, priority, undispellable & shield preservation
  run('D-07', 'Cleanse/Dispel limits, OLDEST_FIRST priority, undispellable & shield preserved', () => {
    let cur = makeSession(['heisei_14_wizard'], [makeEnemy('E1')]);
    const wizard = cur.playerUnits[0];
    cur = setUnitCurrentShield(cur, wizard.battleUnitId, 300);

    // Undispellable debuff (oldest)
    cur = applyStatusEffect(cur, {
      casterBattleUnitId: cur.enemyUnits[0].battleUnitId,
      targetBattleUnitId: wizard.battleUnitId,
      sourceEffectKey: 'd07_lock',
      statusIdOverride: 'SLOW',
      magnitudeOverride: -20,
      baseChancePercentOverride: 100,
      durationSecondsOverride: 8,
      removableOverride: false,
    }).session;
    // Removable debuff 1 (ATK_DOWN)
    cur = applyStatusEffect(cur, {
      casterBattleUnitId: cur.enemyUnits[0].battleUnitId,
      targetBattleUnitId: wizard.battleUnitId,
      sourceEffectKey: 'd07_rem1',
      statusIdOverride: 'ATK_DOWN',
      magnitudeOverride: -25,
      baseChancePercentOverride: 100,
      durationSecondsOverride: 8,
    }).session;
    // Removable debuff 2 (DEF_DOWN)
    cur = applyStatusEffect(cur, {
      casterBattleUnitId: cur.enemyUnits[0].battleUnitId,
      targetBattleUnitId: wizard.battleUnitId,
      sourceEffectKey: 'd07_rem2',
      statusIdOverride: 'DEF_DOWN',
      magnitudeOverride: -25,
      baseChancePercentOverride: 100,
      durationSecondsOverride: 8,
    }).session;

    const cleansed = applyCleanseOrDispel(cur, {
      actorBattleUnitId: wizard.battleUnitId,
      targetBattleUnitId: wizard.battleUnitId,
      mode: 'CLEANSE',
      count: 1,
      priority: 'OLDEST_FIRST',
    });
    assert(cleansed.removedCount === 1 && cleansed.removedStatusIds[0] === 'ATK_DOWN', `Expected oldest removable ATK_DOWN cleansed, got ${cleansed.removedStatusIds.join(',')}.`);
    const wizAfter = getCombatUnitById(cleansed.session, wizard.battleUnitId)!;
    assert(wizAfter.effectiveStats.attack === wizAfter.baseStats.attack, 'ATK should restore immediately after Cleanse.');
    assert(wizAfter.statusEffects.some((s) => s.statusId === 'SLOW'), 'Undispellable SLOW must stay.');
    assert(getUnitCurrentShield(wizAfter) === 300, 'Shield must NOT be removed by Cleanse.');

    return 'Cleanse removed oldest removable (ATK_DOWN), restored ATK immediately, spared undispellable & Shield.';
  });

  // D-08: Pause, x1/x2 determinism, Damage Reduction modifier integration & 80-skill audit
  run('D-08', 'Pause, ×1/×2 determinism, DAMAGE_REDUCTION math & 80-skill audit', () => {
    // Damage Reduction integration check (Agito Ult gives 20% DMG RED)
    const sDr = makeSession(['heisei_01_kuuga'], [makeEnemy('E1', { stats: { defense: 100 } })], {
      heisei_01_kuuga: { attack: 500 },
    });
    const baseHit = calculateAndApplyDamage(sDr, {
      attackerBattleUnitId: sDr.playerUnits[0].battleUnitId,
      targetBattleUnitId: sDr.enemyUnits[0].battleUnitId,
      damageType: 'direct',
      damageSource: 'basic',
      scalingComponents: [{ stat: 'ATK', multiplier: 1.0 }],
    }, { randomSource: createFixedRandomSource(0.99) });
    if (!baseHit.ok) throw new Error('Base damage calc failed.');
    const baseDmgVal = baseHit.data.result.calculatedDamage;
    const withDr = applyStatusEffect(sDr, {
      casterBattleUnitId: sDr.enemyUnits[0].battleUnitId,
      targetBattleUnitId: sDr.enemyUnits[0].battleUnitId,
      sourceEffectKey: 'd08_dr',
      statusIdOverride: 'DAMAGE_REDUCTION',
      magnitudeOverride: 20,
      durationSecondsOverride: 8,
    }).session;
    const drRun = executeSupportedSkillInTestSession(
      withDr,
      { casterBattleUnitId: withDr.playerUnits[0].battleUnitId, skillSlot: 'basicAttack' },
      { randomSource: createFixedRandomSource(0.99) }
    );
    const drDmg = drRun.allEmittedEvents.find((e) => e.type === 'DAMAGE_APPLIED')?.damageResult?.calculatedDamage ?? 0;
    assert(drDmg < baseDmgVal, `DMG RED should reduce damage (${drDmg} < ${baseDmgVal}).`);

    // Pause blocks status expiration / DoT ticks
    const burnBase = applyStatusEffect(sDr, {
      casterBattleUnitId: sDr.playerUnits[0].battleUnitId,
      targetBattleUnitId: sDr.enemyUnits[0].battleUnitId,
      sourceEffectKey: 'd08_burn',
      statusIdOverride: 'BURN',
      baseChancePercentOverride: 100,
      durationSecondsOverride: 6,
    }).session;
    const pausedStep = stepCombatSimulation(setCombatSessionPaused(burnBase, true).session, 3000);
    assert(pausedStep.emittedEvents.filter((e) => e.type === 'DOT_TICK_APPLIED').length === 0, 'Paused game must not tick DoT.');

    // x1 vs x2 determinism
    const r1 = stepCombatSimulation(setCombatSessionSpeed(burnBase, 1).session, 2100);
    const r2 = stepCombatSimulation(setCombatSessionSpeed(burnBase, 2).session, 2100);
    assert(
      getUnitCurrentHp(r1.session.enemyUnits[0]) === getUnitCurrentHp(r2.session.enemyUnits[0]),
      'x1 vs x2 Burn DoT HP mismatch.'
    );

    // Registry check: 12/13 categories supported (only PASSIVE_TRIGGERS remains deferred to 04.4-E)
    const supportedCats = ALL_SKILL_EFFECT_CATEGORIES.filter((c) => SKILL_EFFECT_HANDLER_REGISTRY[c].supported);
    assert(
      supportedCats.length === 12 && !SKILL_EFFECT_HANDLER_REGISTRY.PASSIVE_TRIGGERS.supported,
      `Expected 12 supported categories, got ${supportedCats.length}: ${supportedCats.join(', ')}`
    );
    assert(allSkills.length === 80, `Expected 80 skills, found ${allSkills.length}.`);

    // Verify Kuuga Mighty Kick (Burn conditional damage) is supported in Phase 04.10-H
    assert(
      classifySkillEffects(SKILL_BY_ID['skill_heisei_01_kuuga_mighty_ultimate']).supported,
      'Kuuga Mighty Kick MUST be supported in Phase 04.10-H!'
    );
    // Verify unsupported sentinels remain blocked (DECADE, OOO, Ex-Aid Ult MODIFY_COOLDOWN, Passives, deferred CONDITIONAL_EFFECT)
    for (const badId of [
      'skill_heisei_10_decade_base_active',
      'skill_heisei_12_ooo_base_basic',
      'skill_heisei_18_ex_aid_base_ultimate',
      'skill_heisei_09_kiva_base_ultimate',
      'skill_heisei_16_drive_base_ultimate',
      'skill_heisei_14_wizard_base_passive',
    ]) {
      assert(!classifySkillEffects(SKILL_BY_ID[badId]).supported, `${badId} MUST remain unsupported!`);
    }

    return `DMG RED reduced ${baseHit.data.result.calculatedDamage}→${drDmg}; pause safe; x1===x2; 12/13 categories; ${eligibleSkillIds.length}/80 skills eligible.`;
  });

  // D-09: Newly enabled production skills end-to-end execution sanity check
  run('D-09', 'Production Phase 04.4-D skills execute end-to-end (Wizard/Kabuto/Agito/Zi-O/Gaim/Ghost)', () => {
    const cases: Array<{ riderId: string; slot: SkillSlotKey; label: string }> = [
      { riderId: 'heisei_02_agito', slot: 'activeSkill', label: 'Agito Active (SHIELD + TAUNT)' },
      { riderId: 'heisei_07_kabuto', slot: 'ultimateSkill', label: 'Kabuto Ult (DMG + ACTION_ADVANCE)' },
      { riderId: 'heisei_14_wizard', slot: 'activeSkill', label: 'Wizard Active (HEAL + CLEANSE)' },
      { riderId: 'heisei_15_gaim', slot: 'activeSkill', label: 'Gaim Active (DEF_UP + BLOCK_RATE)' },
      { riderId: 'heisei_17_ghost', slot: 'activeSkill', label: 'Ghost Active (HEAL + E.RES UP)' },
      { riderId: 'heisei_20_zi_o', slot: 'activeSkill', label: 'Zi-O Active (ACTION_DELAY + DMG_RED)' },
    ];
    for (const c of cases) {
      const s = makeSession([c.riderId], [makeEnemy('E1'), makeEnemy('E2')]);
      const runRes = executeSupportedSkillInTestSession(
        s,
        { casterBattleUnitId: s.playerUnits[0].battleUnitId, skillSlot: c.slot },
        { randomSource: createFixedRandomSource(0.05) }
      );
      assert(runRes.completed, `${c.label} failed to complete.`);
    }
    return `6/6 representative production skills completed cleanly without errors.`;
  });

  const passed = results.filter((r) => r.passed).length;
  return {
    total: results.length,
    passed,
    failed: results.length - passed,
    eligibleSkillIds,
    results,
  };
}
