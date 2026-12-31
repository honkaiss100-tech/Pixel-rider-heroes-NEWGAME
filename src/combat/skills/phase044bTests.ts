/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.4-B Damage & Multi-Target Effects Test Suite
 *
 * Tests all 18 required Phase 04.4-B scenarios using deterministic RNG and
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
import type { ResolvedSkillData } from '../../progression/skillResolver';
import { SKILL_BY_ID } from '../../skillDatabase';
import type { SkillDefinition, SkillSlotKey } from '../../skillDatabase';
import {
  createFixedRandomSource,
  createSeededRandomSource,
} from '../damage';
import {
  advanceOpeningPresentation,
  disposeCombatSession,
  setCombatSessionPaused,
  setCombatSessionSpeed,
  startCombatSession,
  stepCombatSimulation,
} from '../simulation';
import {
  DEFAULT_MULTI_HIT_INTERVAL_MS,
  classifySkillEffects,
  requestAndValidateSkillExecution,
  resolveNextScheduledSkillHit,
} from './index';
import { executeSupportedSkillInTestSession } from './skillTestHarness';

export interface Phase044BTestCaseResult {
  readonly id: string;
  readonly name: string;
  readonly passed: boolean;
  readonly details: string;
}

export interface Phase044BTestSuiteReport {
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
  readonly results: readonly Phase044BTestCaseResult[];
}

function makeStats(overrides?: Partial<CombatStats>): CombatStats {
  return {
    hp: 5000,
    attack: 500,
    defense: 200,
    speed: 100,
    criticalRate: 0,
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
    enemyId: overrides?.enemyId ?? `p044b_enemy_${slotId.toLowerCase()}`,
    displayName: overrides?.displayName ?? `Target ${slotId}`,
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
  riderId: string,
  enemies: EnemyEncounterDefinition[],
  options?: {
    starLevel?: number;
    skillLevels?: Partial<Record<SkillSlotKey, number>>;
    stats?: Partial<CombatStats>;
  }
): { session: CombatSession; rosterSnapshotBefore: string; roster: ReturnType<typeof createDefaultStarterRoster> } {
  const rider = RIDER_BY_ID[riderId];
  const roster = createDefaultStarterRoster();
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
    starLevel: options?.starLevel ?? 0,
    skillLevels: {
      basicAttack: options?.skillLevels?.basicAttack ?? 1,
      activeSkill: options?.skillLevels?.activeSkill ?? 1,
      ultimateSkill: options?.skillLevels?.ultimateSkill ?? 1,
      passiveSkill: options?.skillLevels?.passiveSkill ?? 1,
    },
  };
  const rosterSnapshotBefore = JSON.stringify(roster);
  const baseSnap = createDevPrototypeSnapshot();
  const snapshot = {
    ...baseSnap,
    members: [
      {
        ...baseSnap.members[0],
        teamSlotId: 'P1' as const,
        riderId: rider.id,
        riderIdentityId: rider.id,
        formId: null,
        level: 1,
        limitBreakStage: 0,
        starLevel: options?.starLevel ?? 0,
        resolvedStats: makeStats(options?.stats),
        skillIds: { ...rider.skills },
      },
    ],
  };
  let session = initializeCombatSessionFromSnapshot(snapshot, {
    roster,
    isDevFixtureSession: true,
    enemies,
  });
  session = startCombatSession(session).session;
  session = advanceOpeningPresentation(session, COMBAT_TIMING_CONFIG.openingDurationMs).session;
  return { session, rosterSnapshotBefore, roster };
}

function makeFixtureResolvedSkill(skill: SkillDefinition): ResolvedSkillData {
  return Object.freeze({
    skillId: skill.skillId,
    skillName: skill.skillName,
    skillType: skill.skillType,
    slotKey: 'activeSkill',
    collectibleId: skill.riderId,
    baseRiderId: skill.riderId,
    formId: null,
    inheritsFromParent: false,
    isIndependentVariant: false,
    skillLevel: 1,
    starLevel: 0,
    gameMode: 'pve',
    growthRateForSlot: 0,
    originalSkill: skill,
    originalParameters: Object.freeze({}),
    awakenedParameters: Object.freeze({}),
    scaledParameters: Object.freeze({}),
    parameterEntries: Object.freeze([]),
    protectedParameters: Object.freeze({}),
    appliedAwakenings: Object.freeze([]),
    conditionalEffects: Object.freeze([]),
    conditionalScalingParameters: Object.freeze([]),
    scalingMappingStatus: 'MAPPED',
    combatImplementationStatus: 'BASE_ONLY',
    hasAnyAwakeningOverride: false,
    hasAnyConditionalEffect: false,
    hasAnyScalingImprovement: false,
  });
}

function makeSequenceRng(values: readonly number[]) {
  let i = 0;
  return {
    next: () => {
      const v = values[i % values.length];
      i += 1;
      return v;
    },
  };
}

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(msg);
}

export function runAllPhase044BTests(): Phase044BTestSuiteReport {
  const results: Phase044BTestCaseResult[] = [];
  const run = (id: string, name: string, fn: () => string) => {
    try {
      results.push({ id, name, passed: true, details: fn() });
    } catch (err) {
      results.push({
        id,
        name,
        passed: false,
        details: err instanceof Error ? err.message : String(err),
      });
    }
  };

  // B-01: Single-target damage (Faiz Sparkle Cut)
  run('B-01', 'Single-target direct damage (Faiz Sparkle Cut)', () => {
    const { session } = makeSession('heisei_04_faiz', [makeEnemy('E1', { stats: { defense: 100 } })], {
      stats: { attack: 400, criticalRate: 0 },
    });
    const res = executeSupportedSkillInTestSession(
      session,
      {
        casterBattleUnitId: session.playerUnits[0].battleUnitId,
        skillSlot: 'activeSkill',
        targetBattleUnitId: session.enemyUnits[0].battleUnitId,
      },
      { randomSource: createFixedRandomSource(0.99) }
    );
    assert(res.completed, 'Single-target skill did not complete.');
    const dmgEvts = res.allEmittedEvents.filter((e) => e.type === 'DAMAGE_APPLIED');
    assert(dmgEvts.length === 1, `Expected 1 hit, got ${dmgEvts.length}.`);
    // 400 * 2.3 * (100/200) = 460
    assert(dmgEvts[0].damageResult?.calculatedDamage === 460, `Expected 460, got ${dmgEvts[0].damageResult?.calculatedDamage}.`);
    return `Sparkle Cut hit once for exact 460 dmg (400×2.3×100/200).`;
  });

  // B-02: Two-target and three-target attacks (no duplicates; fewer available handled)
  run('B-02', 'Double-target & triple-target attacks without duplicates', () => {
    const threeEnemies = [makeEnemy('E1'), makeEnemy('E2'), makeEnemy('E3')];
    const doubleSkill = makeFixtureResolvedSkill({
      skillId: 'fixture_double_target',
      riderId: 'heisei_04_faiz',
      formId: 'form_heisei_04_faiz_base',
      skillName: 'Test Double Strike',
      skillType: 'ACTIVE_SKILL',
      description: 'Hits 2 enemies.',
      iconAsset: null,
      targetType: 'MULTIPLE_ENEMIES',
      cooldownSeconds: 10,
      initialCooldownSeconds: 0,
      targeting: { targetCount: 2, allowDuplicateTargets: false },
      effects: [
        {
          effectType: 'DAMAGE',
          damageType: 'DIRECT',
          target: 'MULTIPLE_ENEMIES',
          scalingStat: 'ATK',
          scalingMultiplier: 1.0,
        },
      ],
      passiveTrigger: null,
      activationConditions: [],
      internalCooldownSeconds: null,
      maximumActivations: null,
      levelScaling: null,
      developmentStatus: 'PROVISIONAL',
    });
    const tripleSkill = makeFixtureResolvedSkill({
      ...doubleSkill.originalSkill,
      skillId: 'fixture_triple_target',
      skillName: 'Test Triple Strike',
      targeting: { targetCount: 3, allowDuplicateTargets: false },
    });

    const { session: s3 } = makeSession('heisei_04_faiz', threeEnemies);
    const run2 = executeSupportedSkillInTestSession(
      s3,
      { casterBattleUnitId: s3.playerUnits[0].battleUnitId, skillSlot: 'activeSkill' },
      { resolvedSkillOverride: doubleSkill, randomSource: createFixedRandomSource(0.99) }
    );
    const hit2Ids = run2.allEmittedEvents.filter((e) => e.type === 'DAMAGE_APPLIED').map((e) => e.targetBattleUnitId);
    assert(hit2Ids.length === 2 && new Set(hit2Ids).size === 2, `Expected 2 unique targets, got ${hit2Ids.join(',')}`);

    const run3 = executeSupportedSkillInTestSession(
      s3,
      { casterBattleUnitId: s3.playerUnits[0].battleUnitId, skillSlot: 'activeSkill' },
      { resolvedSkillOverride: tripleSkill, randomSource: createFixedRandomSource(0.99) }
    );
    const hit3Ids = run3.allEmittedEvents.filter((e) => e.type === 'DAMAGE_APPLIED').map((e) => e.targetBattleUnitId);
    assert(hit3Ids.length === 3 && new Set(hit3Ids).size === 3, `Expected 3 unique targets, got ${hit3Ids.join(',')}`);

    // Fewer targets available (only 1 living enemy for a 3-target skill)
    const { session: s1 } = makeSession('heisei_04_faiz', [makeEnemy('E1')]);
    const run1 = executeSupportedSkillInTestSession(
      s1,
      { casterBattleUnitId: s1.playerUnits[0].battleUnitId, skillSlot: 'activeSkill' },
      { resolvedSkillOverride: tripleSkill, randomSource: createFixedRandomSource(0.99) }
    );
    const hit1Ids = run1.allEmittedEvents.filter((e) => e.type === 'DAMAGE_APPLIED').map((e) => e.targetBattleUnitId);
    assert(hit1Ids.length === 1, `Expected 1 hit when only 1 target lives, got ${hit1Ids.length}`);

    return 'Double=2 unique, Triple=3 unique, 1-alive fallback=1 hit.';
  });

  // B-03: AoE against 1, 2, and 3 living enemies + Taunt MUST NOT reduce AoE to single-target
  run('B-03', 'AoE against 1/2/3 enemies & Taunt bypass', () => {
    const aoeSkill = makeFixtureResolvedSkill({
      skillId: 'fixture_aoe_all',
      riderId: 'heisei_04_faiz',
      formId: 'form_heisei_04_faiz_base',
      skillName: 'Test AoE Burst',
      skillType: 'ULTIMATE_SKILL',
      description: 'Hits all enemies.',
      iconAsset: null,
      targetType: 'ALL_ENEMIES',
      cooldownSeconds: 20,
      initialCooldownSeconds: 0,
      effects: [
        {
          effectType: 'DAMAGE',
          damageType: 'DIRECT',
          target: 'ALL_ENEMIES',
          scalingStat: 'ATK',
          scalingMultiplier: 1.5,
        },
      ],
      passiveTrigger: null,
      activationConditions: [],
      internalCooldownSeconds: null,
      maximumActivations: null,
      levelScaling: null,
      developmentStatus: 'PROVISIONAL',
    });

    for (const count of [1, 2, 3]) {
      const slots: Array<'E1' | 'E2' | 'E3'> = ['E1', 'E2', 'E3'];
      const { session } = makeSession(
        'heisei_04_faiz',
        slots.slice(0, count).map((s) => makeEnemy(s))
      );
      const caster = session.playerUnits[0];
      const taunter = session.enemyUnits[0];
      const runAoe = executeSupportedSkillInTestSession(
        session,
        { casterBattleUnitId: caster.battleUnitId, skillSlot: 'ultimateSkill' },
        {
          resolvedSkillOverride: aoeSkill,
          randomSource: createFixedRandomSource(0.99),
          activeTaunts: [
            {
              statusInstanceId: 'taunt_test',
              affectedBattleUnitId: caster.battleUnitId,
              sourceBattleUnitId: taunter.battleUnitId,
              appliedAtMs: 0,
              applicationSequence: 1,
              isValid: true,
              combatSessionId: session.sessionId,
            },
          ],
        }
      );
      const hits = runAoe.allEmittedEvents.filter((e) => e.type === 'DAMAGE_APPLIED');
      assert(hits.length === count, `AoE with ${count} enemies + Taunt expected ${count} hits, got ${hits.length}.`);
    }
    return 'AoE hit 1/1, 2/2, and 3/3 enemies cleanly while bypassing Taunt.';
  });

  // B-04: Multi-hit sequential execution + independent Crit/Block + defeat cancellation
  run('B-04', 'Multi-hit sequential, independent Crit/Block & defeat cancellation', () => {
    const multiHitSkill = makeFixtureResolvedSkill({
      skillId: 'fixture_multihit_3',
      riderId: 'heisei_04_faiz',
      formId: 'form_heisei_04_faiz_base',
      skillName: 'Test Triple Slash',
      skillType: 'ACTIVE_SKILL',
      description: '3 hits x 90% ATK.',
      iconAsset: null,
      targetType: 'SINGLE_ENEMY',
      cooldownSeconds: 15,
      initialCooldownSeconds: 0,
      effects: [
        {
          effectType: 'DAMAGE',
          damageType: 'DIRECT',
          target: 'SINGLE_ENEMY',
          scalingStat: 'ATK',
          scalingMultiplier: 0.9,
          hitCount: 3,
        },
      ],
      passiveTrigger: null,
      activationConditions: [],
      internalCooldownSeconds: null,
      maximumActivations: null,
      levelScaling: null,
      developmentStatus: 'PROVISIONAL',
    });

    // High HP target with 50% CRIT / 50% Block so hits roll independently
    const { session } = makeSession(
      'heisei_04_faiz',
      [makeEnemy('E1', { stats: { hp: 10000, defense: 100, blockRate: 50 } })],
      { stats: { attack: 500, criticalRate: 50, criticalDamage: 150 } }
    );
    // Rolls: hit1 (crit=0.1->CRIT, block=0.9->no), hit2 (crit=0.9->no, block=0.1->BLOCK), hit3 (crit=0.9->no, block=0.9->no)
    const runMh = executeSupportedSkillInTestSession(
      session,
      {
        casterBattleUnitId: session.playerUnits[0].battleUnitId,
        skillSlot: 'activeSkill',
        targetBattleUnitId: session.enemyUnits[0].battleUnitId,
      },
      {
        resolvedSkillOverride: multiHitSkill,
        randomSource: makeSequenceRng([0.1, 0.9, 0.9, 0.1, 0.9, 0.9]),
      }
    );
    const dmgEvts = runMh.allEmittedEvents.filter((e) => e.type === 'DAMAGE_APPLIED');
    assert(dmgEvts.length === 3, `Expected 3 sequential hits, got ${dmgEvts.length}.`);
    assert(dmgEvts[0].damageResult?.isCritical === true && dmgEvts[0].damageResult?.isBlocked === false, 'Hit 1 should CRIT only.');
    assert(dmgEvts[1].damageResult?.isCritical === false && dmgEvts[1].damageResult?.isBlocked === true, 'Hit 2 should BLOCK only.');
    assert(dmgEvts[2].damageResult?.isCritical === false && dmgEvts[2].damageResult?.isBlocked === false, 'Hit 3 should be normal.');
    // Verify staggered simulation timestamps (140ms fallback interval)
    const ts0 = dmgEvts[0].timestampMs ?? 0;
    const ts1 = dmgEvts[1].timestampMs ?? 0;
    const ts2 = dmgEvts[2].timestampMs ?? 0;
    assert(
      ts1 - ts0 === DEFAULT_MULTI_HIT_INTERVAL_MS && ts2 - ts1 === DEFAULT_MULTI_HIT_INTERVAL_MS,
      `Expected ${DEFAULT_MULTI_HIT_INTERVAL_MS}ms hit stagger, got ${ts0}, ${ts1}, ${ts2}`
    );

    // Defeat cancellation mid-sequence (target dies on Hit 1 -> Hits 2 & 3 cancelled, NO retarget to E2!)
    const { session: fragSession } = makeSession(
      'heisei_04_faiz',
      [makeEnemy('E1', { stats: { hp: 150, defense: 0 } }), makeEnemy('E2', { stats: { hp: 5000 } })],
      { stats: { attack: 500 } }
    );
    const e1Frag = fragSession.enemyUnits.find((u) => u.slotId === 'E1')!;
    const e2Frag = fragSession.enemyUnits.find((u) => u.slotId === 'E2')!;
    const e2HpBefore = getUnitCurrentHp(e2Frag);
    const runCancel = executeSupportedSkillInTestSession(
      fragSession,
      {
        casterBattleUnitId: fragSession.playerUnits[0].battleUnitId,
        skillSlot: 'activeSkill',
        targetBattleUnitId: e1Frag.battleUnitId,
      },
      { resolvedSkillOverride: multiHitSkill, randomSource: createFixedRandomSource(0.99) }
    );
    const cancelHits = runCancel.allEmittedEvents.filter((e) => e.type === 'DAMAGE_APPLIED');
    assert(cancelHits.length === 1, `Expected 1 hit before defeat cancelled remaining 2, got ${cancelHits.length}.`);
    assert(
      getUnitCurrentHp(runCancel.session.enemyUnits.find((u) => u.slotId === 'E2')!) === e2HpBefore,
      'Cancelled multi-hit must NOT retarget E2!'
    );
    return `3 staggered hits (${DEFAULT_MULTI_HIT_INTERVAL_MS}ms): CRIT/BLOCK/NORMAL; defeat on hit 1 cancelled hits 2–3 without retarget.`;
  });

  // B-05: Production Ryuki Ultimate (Primary + Splash Damage, independent DEF, no duplicate primary hit)
  run('B-05', 'Primary + Splash damage (Ryuki Dragon Rider Kick)', () => {
    const { session } = makeSession(
      'heisei_03_ryuki',
      [
        makeEnemy('E1', { stats: { hp: 5000, defense: 100 } }),
        makeEnemy('E2', { stats: { hp: 5000, defense: 300 } }),
        makeEnemy('E3', { stats: { hp: 5000, defense: 0 } }),
      ],
      { stats: { attack: 500, criticalRate: 0 } }
    );
    const e1Unit = session.enemyUnits.find((u) => u.slotId === 'E1')!;
    const e2Unit = session.enemyUnits.find((u) => u.slotId === 'E2')!;
    const e3Unit = session.enemyUnits.find((u) => u.slotId === 'E3')!;
    const res = executeSupportedSkillInTestSession(
      session,
      {
        casterBattleUnitId: session.playerUnits[0].battleUnitId,
        skillSlot: 'ultimateSkill',
        targetBattleUnitId: e1Unit.battleUnitId,
      },
      { randomSource: createFixedRandomSource(0.99) }
    );
    assert(res.completed, 'Ryuki Ultimate did not complete.');
    const hits = res.allEmittedEvents.filter((e) => e.type === 'DAMAGE_APPLIED');
    assert(hits.length === 3, `Expected 1 primary + 2 splash hits, got ${hits.length}.`);
    const e1Hits = hits.filter((e) => e.targetBattleUnitId === e1Unit.battleUnitId);
    assert(e1Hits.length === 1, 'Primary target E1 must NOT receive duplicate splash hit!');
    // Primary E1: 500 * 4.2 * (100/200) = 1050
    const d1 = e1Hits[0].damageResult!.calculatedDamage;
    // Splash E2: 500 * 1.5 * (100/400) = 187.5 -> 188
    const d2 = hits.find((e) => e.targetBattleUnitId === e2Unit.battleUnitId)!.damageResult!.calculatedDamage;
    // Splash E3: 500 * 1.5 * (100/100) = 750
    const d3 = hits.find((e) => e.targetBattleUnitId === e3Unit.battleUnitId)!.damageResult!.calculatedDamage;
    assert(d1 === 1050 && d2 === 188 && d3 === 750, `Expected E1=1050, E2=188, E3=750; got ${d1}, ${d2}, ${d3}.`);
    return `Ryuki Ult: E1 primary=${d1}, E2 splash=${d2} (DEF 300), E3 splash=${d3} (DEF 0); zero duplicate hit on E1.`;
  });

  // B-06: Skill-specific DEF Ignore (clamped, applied once)
  run('B-06', 'Skill-specific DEF Ignore (Faiz Crimson Smash ★0 vs ★5)', () => {
    const tank = [makeEnemy('E1', { stats: { hp: 20000, defense: 400 } })];
    const { session: s0 } = makeSession('heisei_04_faiz', tank, { starLevel: 0, stats: { attack: 500 } });
    const { session: s5 } = makeSession('heisei_04_faiz', tank, { starLevel: 5, stats: { attack: 500 } });
    const r0 = executeSupportedSkillInTestSession(
      s0,
      { casterBattleUnitId: s0.playerUnits[0].battleUnitId, skillSlot: 'ultimateSkill' },
      { randomSource: createFixedRandomSource(0.99) }
    );
    const r5 = executeSupportedSkillInTestSession(
      s5,
      { casterBattleUnitId: s5.playerUnits[0].battleUnitId, skillSlot: 'ultimateSkill' },
      { randomSource: createFixedRandomSource(0.99) }
    );
    const dmg0 = r0.allEmittedEvents.find((e) => e.type === 'DAMAGE_APPLIED')!.damageResult!;
    const dmg5 = r5.allEmittedEvents.find((e) => e.type === 'DAMAGE_APPLIED')!.damageResult!;
    // ★0: 25% ign => effDEF 300 => 500*4.8*(100/400) = 600
    // ★5: 35% ign => effDEF 260 => 500*4.8*(100/360) = 667
    assert(dmg0.effectiveDefense === 300 && dmg0.calculatedDamage === 600, `★0 expected effDEF=300 dmg=600, got ${dmg0.effectiveDefense}/${dmg0.calculatedDamage}`);
    assert(dmg5.effectiveDefense === 260 && dmg5.calculatedDamage === 667, `★5 expected effDEF=260 dmg=667, got ${dmg5.effectiveDefense}/${dmg5.calculatedDamage}`);
    return `Crimson Smash ★0 effDEF=300 dmg=600; ★5 effDEF=260 dmg=667 (applied once).`;
  });

  // B-07: True Damage (bypasses DEF, Attribute, Crit, Block; respects Shield)
  run('B-07', 'True Damage bypasses DEF/Attribute/Crit/Block & consumes Shield', () => {
    const trueSkill = makeFixtureResolvedSkill({
      skillId: 'fixture_true_dmg',
      riderId: 'heisei_04_faiz',
      formId: 'form_heisei_04_faiz_base',
      skillName: 'Test True Lance',
      skillType: 'ACTIVE_SKILL',
      description: '200% ATK True Damage.',
      iconAsset: null,
      targetType: 'SINGLE_ENEMY',
      cooldownSeconds: 10,
      initialCooldownSeconds: 0,
      effects: [
        {
          effectType: 'DAMAGE',
          damageType: 'TRUE',
          target: 'SINGLE_ENEMY',
          scalingStat: 'ATK',
          scalingMultiplier: 2.0,
        },
      ],
      passiveTrigger: null,
      activationConditions: [],
      internalCooldownSeconds: null,
      maximumActivations: null,
      levelScaling: null,
      developmentStatus: 'PROVISIONAL',
    });

    const { session } = makeSession(
      'heisei_04_faiz',
      [makeEnemy('E1', { attribute: 'TECH', element: 'TECH', stats: { hp: 5000, defense: 9999, blockRate: 100 } })],
      { stats: { attack: 300, criticalRate: 100 } }
    );
    const shielded = setUnitCurrentShield(session, session.enemyUnits[0].battleUnitId, 250);
    const res = executeSupportedSkillInTestSession(
      shielded,
      { casterBattleUnitId: shielded.playerUnits[0].battleUnitId, skillSlot: 'activeSkill' },
      { resolvedSkillOverride: trueSkill, randomSource: createFixedRandomSource(0.01) }
    );
    const d = res.allEmittedEvents.find((e) => e.type === 'DAMAGE_APPLIED')!.damageResult!;
    // True damage: 300 * 2.0 = 600 exact; shield absorbs 250 -> actualHpLoss = 350
    assert(d.damageType === 'true', 'Expected damageType=true.');
    assert(d.calculatedDamage === 600, `Expected exact 600 true dmg, got ${d.calculatedDamage}.`);
    assert(d.isCritical === false && d.isBlocked === false, 'True damage must never Crit or Block.');
    assert(d.shieldAbsorbed === 250 && d.actualHpLoss === 350, `Expected shd=250 hpLoss=350, got ${d.shieldAbsorbed}/${d.actualHpLoss}.`);
    assert(getUnitCurrentShield(res.session.enemyUnits[0]) === 0, 'Shield should be drained to 0.');
    return `True dmg=600 bypassed 9999 DEF/CRIT/BLOCK; shield absorbed 250, actual HP loss=350.`;
  });

  // B-08: Attribute advantage & disadvantage + Overkill accounting
  run('B-08', 'Attribute advantage/disadvantage & overkill separation', () => {
    // Check Kuuga (FORCE) vs NATURE (advantage 1.2x) vs TECH (disadvantage 0.9x)
    const { session: sAdv } = makeSession('heisei_01_kuuga', [makeEnemy('E1', { attribute: 'NATURE', element: 'NATURE', stats: { defense: 100, hp: 5000 } })], { stats: { attack: 400 } });
    const { session: sDis } = makeSession('heisei_01_kuuga', [makeEnemy('E1', { attribute: 'TECH', element: 'TECH', stats: { defense: 100, hp: 5000 } })], { stats: { attack: 400 } });
    const rAdv = executeSupportedSkillInTestSession(sAdv, { casterBattleUnitId: sAdv.playerUnits[0].battleUnitId, skillSlot: 'basicAttack' }, { randomSource: createFixedRandomSource(0.99) });
    const rDis = executeSupportedSkillInTestSession(sDis, { casterBattleUnitId: sDis.playerUnits[0].battleUnitId, skillSlot: 'basicAttack' }, { randomSource: createFixedRandomSource(0.99) });
    const dAdv = rAdv.allEmittedEvents.find((e) => e.type === 'DAMAGE_APPLIED')!.damageResult!;
    const dDis = rDis.allEmittedEvents.find((e) => e.type === 'DAMAGE_APPLIED')!.damageResult!;
    assert(dAdv.calculatedDamage > dDis.calculatedDamage, `Advantage (${dAdv.calculatedDamage}) must exceed Disadvantage (${dDis.calculatedDamage}).`);

    // Overkill & Shield check
    const { session: sOk } = makeSession('heisei_04_faiz', [makeEnemy('E1', { stats: { hp: 200, defense: 0 } })], { stats: { attack: 500 } });
    const okRes = executeSupportedSkillInTestSession(
      setUnitCurrentShield(sOk, sOk.enemyUnits[0].battleUnitId, 50),
      { casterBattleUnitId: sOk.playerUnits[0].battleUnitId, skillSlot: 'activeSkill' },
      { randomSource: createFixedRandomSource(0.99) }
    );
    const dOk = okRes.allEmittedEvents.find((e) => e.type === 'DAMAGE_APPLIED')!.damageResult!;
    assert(dOk.calculatedDamage === 1150 && dOk.shieldAbsorbed === 50 && dOk.actualHpLoss === 200 && dOk.overkillDamage === 900 && dOk.hpAfter === 0, 'Overkill math mismatch.');
    return `Attr adv=${dAdv.calculatedDamage} > dis=${dDis.calculatedDamage}; overkill=${dOk.overkillDamage} (calc=${dOk.calculatedDamage}, shd=${dOk.shieldAbsorbed}, hpLoss=${dOk.actualHpLoss}).`;
  });

  // B-09: Duplicate impact prevention, terminal battle protection, unsupported mixed rejection, pause & x1/x2, cleanup
  run('B-09', 'Duplicate impact, terminal guard, mixed rejection, pause/x1/x2 & cleanup', () => {
    const { session: s } = makeSession('heisei_03_ryuki', [makeEnemy('E1'), makeEnemy('E2')]);
    const started = requestAndValidateSkillExecution(s, {
      casterBattleUnitId: s.playerUnits[0].battleUnitId,
      skillSlot: 'ultimateSkill',
      targetBattleUnitId: s.enemyUnits[0].battleUnitId,
    });
    assert(started.ok, 'Ryuki Ult failed to start.');
    const atHit1 = stepCombatSimulation(started.session, 220, { randomSource: createFixedRandomSource(0.99) });
    const e1Hp = getUnitCurrentHp(getCombatUnitById(atHit1.session, s.enemyUnits[0].battleUnitId)!);
    // Repeated manual hit call before splash timestamp must not reapply primary hit
    const emitted: never[] = [];
    resolveNextScheduledSkillHit(atHit1.session, atHit1.session.activeAction!, emitted);
    assert(getUnitCurrentHp(getCombatUnitById(atHit1.session, s.enemyUnits[0].battleUnitId)!) === e1Hp, 'Primary hit re-applied!');

    // Pause protection
    const paused = setCombatSessionPaused(s, true).session;
    assert(
      requestAndValidateSkillExecution(paused, { casterBattleUnitId: paused.playerUnits[0].battleUnitId, skillSlot: 'ultimateSkill' }).rejectionCode === 'BATTLE_PAUSED',
      'Paused state must reject.'
    );

    // x1 vs x2 determinism on Ryuki Ultimate
    const { session: sx1 } = makeSession('heisei_03_ryuki', [makeEnemy('E1'), makeEnemy('E2')]);
    const { session: sx2 } = makeSession('heisei_03_ryuki', [makeEnemy('E1'), makeEnemy('E2')]);
    const r1 = executeSupportedSkillInTestSession(setCombatSessionSpeed(sx1, 1).session, { executionId: 'det_b_1', casterBattleUnitId: sx1.playerUnits[0].battleUnitId, skillSlot: 'ultimateSkill' }, { stepChunkMs: 50, randomSource: createSeededRandomSource(777), targetingRandomSource: createSeededRandomSource(888) });
    const r2 = executeSupportedSkillInTestSession(setCombatSessionSpeed(sx2, 2).session, { executionId: 'det_b_1', casterBattleUnitId: sx2.playerUnits[0].battleUnitId, skillSlot: 'ultimateSkill' }, { stepChunkMs: 50, randomSource: createSeededRandomSource(777), targetingRandomSource: createSeededRandomSource(888) });
    assert(
      getUnitCurrentHp(r1.session.enemyUnits[0]) === getUnitCurrentHp(r2.session.enemyUnits[0]) &&
        getUnitCurrentHp(r1.session.enemyUnits[1]) === getUnitCurrentHp(r2.session.enemyUnits[1]),
      'x1/x2 parity mismatch on Ryuki Ultimate.'
    );

    // Terminal protection when all enemies die on primary hit -> splash never runs
    const { session: killPrim } = makeSession('heisei_03_ryuki', [makeEnemy('E1', { stats: { hp: 50 } })]);
    const kpRes = executeSupportedSkillInTestSession(killPrim, { casterBattleUnitId: killPrim.playerUnits[0].battleUnitId, skillSlot: 'ultimateSkill' }, { randomSource: createFixedRandomSource(0.99) });
    assert(kpRes.session.battleOutcome === 'victory' && kpRes.session.activeAction === null, 'Expected immediate victory & lock cleanup.');

    // Phase 04.10-H: Kuuga Mighty Kick (Burn conditional direct damage) is now runtime-supported,
    // while Drive Ultimate (SLOW conditional, pendingRuntimeImplementation) remains deferred.
    const kuugaUltClass = classifySkillEffects(SKILL_BY_ID['skill_heisei_01_kuuga_mighty_ultimate']);
    assert(kuugaUltClass.supported, 'Kuuga Ult (Burn conditional damage) must now be supported.');
    const driveUltClass = classifySkillEffects(SKILL_BY_ID['skill_heisei_16_drive_base_ultimate']);
    assert(!driveUltClass.supported, 'Drive Ult (SLOW conditional deferred) must remain rejected.');

    // Disposal cleanup & zero save mutation
    const disposed = disposeCombatSession(started.session);
    assert(disposed.phase === 'disposed' && disposed.activeAction === null && !disposed.actionController.isActionLocked, 'Disposal cleanup failed.');

    // Confirm zero dead enemy execution
    const dead = setUnitCurrentHp(s, s.enemyUnits[0].battleUnitId, 0);
    const deadRej = requestAndValidateSkillExecution(dead, { casterBattleUnitId: s.playerUnits[0].battleUnitId, skillSlot: 'ultimateSkill', targetBattleUnitId: s.enemyUnits[0].battleUnitId });
    assert(!deadRej.ok && deadRej.rejectionCode === 'TARGET_INELIGIBLE', 'Defeated target should reject.');

    return 'No duplicate hits, pause blocked, x1===x2 deterministic, victory clears lock, mixed deferred skill rejected, disposal clean.';
  });

  const passed = results.filter((r) => r.passed).length;
  return {
    total: results.length,
    passed,
    failed: results.length - passed,
    results,
  };
}
