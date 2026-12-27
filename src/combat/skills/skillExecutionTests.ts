/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.4-A Skill Execution Core Test Suite
 *
 * Covers all 12 required Phase 04.4-A verification criteria + full 80-skill
 * eligibility audit. Pure, deterministic, isolated in memory; zero mutation
 * of permanent Rider Database, Skill Database, Roster, or Saves.
 */

import {
  COMBAT_TIMING_CONFIG,
  createDevPrototypeSnapshot,
  getCombatUnitById,
  getUnitCurrentHp,
  initializeCombatSessionFromSnapshot,
  setUnitCurrentHp,
} from '../../combatState';
import type {
  CombatSession,
  CombatStats,
  EnemyEncounterDefinition,
} from '../../combatState';
import {
  RIDER_BY_ID,
  createDefaultStarterRoster,
} from '../../riderDatabase';
import { SKILL_BY_ID } from '../../skillDatabase';
import type { SkillSlotKey } from '../../skillDatabase';
import { createFixedRandomSource, createSeededRandomSource } from '../damage';
import {
  advanceOpeningPresentation,
  disposeCombatSession,
  setCombatSessionPaused,
  setCombatSessionSpeed,
  startCombatSession,
  stepCombatSimulation,
} from '../simulation';
import {
  ALL_SKILL_EFFECT_CATEGORIES,
  SKILL_EFFECT_HANDLER_REGISTRY,
  applyResolvedParametersToSkill,
  classifySkillEffects,
  evaluateSkillExecutionEligibility,
  requestAndValidateSkillExecution,
  resolveSkillExecutionAtHit,
  resolveUnitSkillForExecution,
} from './index';
import { executeSupportedSkillInTestSession } from './skillTestHarness';

export interface SkillExecutionTestCaseResult {
  readonly id: string;
  readonly name: string;
  readonly passed: boolean;
  readonly details: string;
}

export interface SkillExecutionTestSuiteReport {
  readonly total: number;
  readonly passed: number;
  readonly failed: number;
  readonly eligibleSkillIds: readonly string[];
  readonly results: readonly SkillExecutionTestCaseResult[];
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
  slotId: 'E1' | 'E2' | 'E3' = 'E1',
  overrides?: Partial<EnemyEncounterDefinition> & { stats?: Partial<CombatStats> }
): EnemyEncounterDefinition {
  const position =
    slotId === 'E1' ? 'front' : slotId === 'E2' ? 'rearUpper' : 'rearLower';
  return {
    enemyId: overrides?.enemyId ?? `sktest_enemy_${slotId.toLowerCase()}`,
    displayName: overrides?.displayName ?? `Test Dummy ${slotId}`,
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
    silhouetteVariant: overrides?.silhouetteVariant ?? (position === 'front' ? 'front' : position === 'rearUpper' ? 'upper' : 'lower'),
    accentColor: overrides?.accentColor ?? '#64748b',
    isTemporaryFixture: true,
  };
}

function createRunningRiderSession(
  riderId: string,
  options?: {
    starLevel?: number;
    skillLevels?: Partial<Record<SkillSlotKey, number>>;
    stats?: Partial<CombatStats>;
    enemies?: EnemyEncounterDefinition[];
  }
): { session: CombatSession; rosterSnapshotBefore: string; roster: ReturnType<typeof createDefaultStarterRoster> } {
  const rider = RIDER_BY_ID[riderId];
  if (!rider) {
    throw new Error(`Unknown test riderId: ${riderId}`);
  }
  const roster = createDefaultStarterRoster();
  const baseRec = roster.ownedRiders[riderId];
  roster.ownedRiders[riderId] = {
    ...(baseRec ?? {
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
  const templateMember = baseSnap.members[0];
  const snapshot = {
    ...baseSnap,
    members: [
      {
        ...templateMember,
        teamSlotId: 'P1' as const,
        riderId: rider.id,
        riderIdentityId: rider.id,
        formId: null,
        level: 1,
        limitBreakStage: 0,
        starLevel: options?.starLevel ?? 0,
        resolvedStats: makeStats(options?.stats),
        skillIds: {
          basicAttack: rider.skills.basicAttack,
          activeSkill: rider.skills.activeSkill,
          ultimateSkill: rider.skills.ultimateSkill,
          passiveSkill: rider.skills.passiveSkill,
        },
      },
    ],
  };

  let session = initializeCombatSessionFromSnapshot(snapshot, {
    roster,
    isDevFixtureSession: true,
    enemies: options?.enemies ?? [makeEnemy('E1')],
  });
  session = startCombatSession(session).session;
  session = advanceOpeningPresentation(session, COMBAT_TIMING_CONFIG.openingDurationMs).session;
  return { session, rosterSnapshotBefore, roster };
}

function assert(cond: boolean, msg: string): void {
  if (!cond) {
    throw new Error(msg);
  }
}

export function runAllSkillExecutionTests(): SkillExecutionTestSuiteReport {
  const results: SkillExecutionTestCaseResult[] = [];
  const run = (id: string, name: string, fn: () => string) => {
    try {
      const details = fn();
      results.push({ id, name, passed: true, details });
    } catch (err) {
      results.push({
        id,
        name,
        passed: false,
        details: err instanceof Error ? err.message : String(err),
      });
    }
  };

  // Audit all 80 production skills once for the report
  const allSkills = Object.values(SKILL_BY_ID);
  const eligibleSkillIds = allSkills
    .filter((s) => classifySkillEffects(s).supported)
    .map((s) => s.skillId)
    .sort();

  // 1. Valid Skill Data Resolution (Original -> Form -> Awakening -> Skill Level Scaling)
  run('SK-01', 'Valid skill data resolution pipeline', () => {
    const { session: baseSession } = createRunningRiderSession('heisei_04_faiz', {
      starLevel: 0,
      skillLevels: { activeSkill: 1, ultimateSkill: 1 },
    });
    const { session: scaledSession } = createRunningRiderSession('heisei_04_faiz', {
      starLevel: 5,
      skillLevels: { activeSkill: 10, ultimateSkill: 10 },
    });

    const baseFaiz = baseSession.playerUnits[0];
    const scaledFaiz = scaledSession.playerUnits[0];

    const activeBase = resolveUnitSkillForExecution(baseFaiz, 'activeSkill');
    const activeScaled = resolveUnitSkillForExecution(scaledFaiz, 'activeSkill');
    const ultBase = resolveUnitSkillForExecution(baseFaiz, 'ultimateSkill');
    const ultScaled = resolveUnitSkillForExecution(scaledFaiz, 'ultimateSkill');

    assert(Boolean(activeBase && activeScaled && ultBase && ultScaled), 'Missing resolved Faiz skills.');
    assert(activeBase!.scaledParameters['effects[0].scalingMultiplier'] === 2.3, 'Base Sparkle Cut multiplier mismatch.');
    assert(activeBase!.scaledParameters['effects[0].bonusCritRatePoints'] === 25, 'Base Sparkle Cut bonus CRIT mismatch.');
    assert(activeScaled!.scaledParameters['effects[0].bonusCritRatePoints'] === 35, '★5 Sparkle Cut Awakening CRIT bonus not applied.');
    assert(
      Number(activeScaled!.scaledParameters['effects[0].scalingMultiplier']) > 3.1,
      'Lv.10 Sparkle Cut scaling multiplier did not scale up.'
    );
    assert(ultBase!.scaledParameters['effects[0].defIgnorePercent'] === 25, 'Base Crimson Smash DEF Ignore mismatch.');
    assert(ultScaled!.scaledParameters['effects[0].defIgnorePercent'] === 35, '★5 Crimson Smash Awakening DEF Ignore not applied.');
    assert(
      Math.abs(Number(ultScaled!.scaledParameters['effects[0].scalingMultiplier']) - 6.96) < 0.001,
      'Lv.10 Crimson Smash multiplier expected 6.96.'
    );

    const projected = applyResolvedParametersToSkill(ultScaled!);
    assert(projected.effects[0].defIgnorePercent === 35, 'Projected skill did not receive scaled defIgnorePercent.');
    assert(
      SKILL_BY_ID['skill_heisei_04_faiz_base_ultimate'].effects[0].defIgnorePercent === 25,
      'Immutable SKILL_BY_ID definition was mutated!'
    );

    return 'Sparkle Cut (2.3→3.128, +25→+35pp CRIT) & Crimson Smash (4.8→6.96, 25→35% DEF Ign); SKILL_BY_ID immutable.';
  });

  // 2. Invalid Caster Rejection
  run('SK-02', 'Invalid & defeated caster rejection without mutation', () => {
    const { session } = createRunningRiderSession('heisei_04_faiz');
    const caster = session.playerUnits[0];
    const target = session.enemyUnits[0];

    const missingRes = requestAndValidateSkillExecution(session, {
      casterBattleUnitId: 'non_existent_unit',
      skillSlot: 'activeSkill',
      targetBattleUnitId: target.battleUnitId,
    });
    assert(!missingRes.ok && missingRes.rejectionCode === 'INVALID_CASTER', 'Missing caster should reject.');
    assert(missingRes.session === session, 'Session reference mutated on missing caster rejection.');

    const deadSession = setUnitCurrentHp(session, caster.battleUnitId, 0);
    const deadRes = requestAndValidateSkillExecution(deadSession, {
      casterBattleUnitId: caster.battleUnitId,
      skillSlot: 'activeSkill',
      targetBattleUnitId: target.battleUnitId,
    });
    assert(!deadRes.ok && deadRes.rejectionCode === 'CASTER_INELIGIBLE', 'Defeated caster should reject.');
    assert(deadRes.session === deadSession, 'Session reference mutated on defeated caster rejection.');
    assert(!deadRes.session.actionController.isActionLocked, 'Action lock leaked on rejection.');

    return 'Rejected missing & defeated caster with zero session mutation or lock leak.';
  });

  // 3. Invalid Target Rejection
  run('SK-03', 'Invalid, defeated & friendly-fire target rejection', () => {
    const { session } = createRunningRiderSession('heisei_04_faiz');
    const caster = session.playerUnits[0];
    const target = session.enemyUnits[0];

    const missingT = requestAndValidateSkillExecution(session, {
      casterBattleUnitId: caster.battleUnitId,
      skillSlot: 'activeSkill',
      targetBattleUnitId: 'ghost_target',
    });
    assert(!missingT.ok && missingT.rejectionCode === 'INVALID_TARGET', 'Missing target should reject.');
    assert(missingT.session === session, 'Session mutated on missing target.');

    const ff = requestAndValidateSkillExecution(session, {
      casterBattleUnitId: caster.battleUnitId,
      skillSlot: 'activeSkill',
      targetBattleUnitId: caster.battleUnitId,
    });
    assert(!ff.ok && ff.rejectionCode === 'FRIENDLY_FIRE_BLOCKED', 'Friendly fire should reject.');
    assert(ff.session === session, 'Session mutated on friendly fire rejection.');

    const deadTargetSession = setUnitCurrentHp(session, target.battleUnitId, 0);
    const deadT = requestAndValidateSkillExecution(deadTargetSession, {
      casterBattleUnitId: caster.battleUnitId,
      skillSlot: 'activeSkill',
      targetBattleUnitId: target.battleUnitId,
    });
    assert(!deadT.ok && deadT.rejectionCode === 'TARGET_INELIGIBLE', 'Defeated target should reject.');
    assert(deadT.session === deadTargetSession, 'Session mutated on defeated target rejection.');

    return 'Rejected missing, friendly-fire, and defeated targets cleanly.';
  });

  // 4. Unsupported Effect Rejection across ALL 12 unimplemented categories + 80-skill audit
  run('SK-04', 'Strict unsupported effect rejection & 80-skill audit', () => {
    assert(ALL_SKILL_EFFECT_CATEGORIES.length === 13, 'Expected 13 canonical effect categories.');
    const supportedCats = ALL_SKILL_EFFECT_CATEGORIES.filter(
      (c) => SKILL_EFFECT_HANDLER_REGISTRY[c].supported
    );
    assert(
      supportedCats.length === 12 &&
        supportedCats.includes('DIRECT_DAMAGE') &&
        supportedCats.includes('MULTI_HIT_DAMAGE') &&
        supportedCats.includes('MULTI_TARGET_DAMAGE') &&
        supportedCats.includes('HEALING') &&
        supportedCats.includes('SHIELD') &&
        supportedCats.includes('BUFF') &&
        supportedCats.includes('DEBUFF') &&
        supportedCats.includes('DAMAGE_OVER_TIME') &&
        supportedCats.includes('DISPEL') &&
        supportedCats.includes('CROWD_CONTROL') &&
        supportedCats.includes('ACTION_MANIPULATION') &&
        supportedCats.includes('SURVIVAL_EFFECTS') &&
        !supportedCats.includes('PASSIVE_TRIGGERS'),
      `Expected 12 supported categories in Phase 04.4-D (all except PASSIVE_TRIGGERS), got: ${supportedCats.join(', ')}`
    );

    // Must explicitly reject deferred / resource / conditional / cooldown / passive skills with zero partial execution:
    const mustRejectIds: Array<{ id: string; riderId: string; slot: SkillSlotKey; label: string }> = [
      { id: 'skill_heisei_01_kuuga_mighty_ultimate', riderId: 'heisei_01_kuuga', slot: 'ultimateSkill', label: 'Kuuga Ult (CONDITIONAL_EFFECT)' },
      { id: 'skill_heisei_05_blade_base_ultimate', riderId: 'heisei_05_blade', slot: 'ultimateSkill', label: 'Blade Ult (Rouse Stack)' },
      { id: 'skill_heisei_09_kiva_base_ultimate', riderId: 'heisei_09_kiva', slot: 'ultimateSkill', label: 'Kiva Ult (conditional BLEED)' },
      { id: 'skill_heisei_10_decade_base_active', riderId: 'heisei_10_decade', slot: 'activeSkill', label: 'Decade Active (RESOURCE_GAIN)' },
      { id: 'skill_heisei_10_decade_base_ultimate', riderId: 'heisei_10_decade', slot: 'ultimateSkill', label: 'Decade Ult (RESOURCE_CONSUME)' },
      { id: 'skill_heisei_12_ooo_base_basic', riderId: 'heisei_12_ooo', slot: 'basicAttack', label: 'OOO Basic (RESOURCE_GAIN)' },
      { id: 'skill_heisei_12_ooo_base_active', riderId: 'heisei_12_ooo', slot: 'activeSkill', label: 'OOO Active (RESOURCE_GAIN)' },
      { id: 'skill_heisei_12_ooo_base_ultimate', riderId: 'heisei_12_ooo', slot: 'ultimateSkill', label: 'OOO Ult (RESOURCE_CONSUME)' },
      { id: 'skill_heisei_15_gaim_base_ultimate', riderId: 'heisei_15_gaim', slot: 'ultimateSkill', label: 'Gaim Ult (RESOURCE_CONSUME)' },
      { id: 'skill_heisei_16_drive_base_ultimate', riderId: 'heisei_16_drive', slot: 'ultimateSkill', label: 'Drive Ult (CONDITIONAL_EFFECT)' },
      { id: 'skill_heisei_18_ex_aid_base_ultimate', riderId: 'heisei_18_ex_aid', slot: 'ultimateSkill', label: 'Ex-Aid Ult (MODIFY_COOLDOWN)' },
      { id: 'skill_heisei_14_wizard_base_passive', riderId: 'heisei_14_wizard', slot: 'passiveSkill', label: 'Wizard Passive (deferred to 04.4-E)' },
      { id: 'skill_heisei_17_ghost_base_passive', riderId: 'heisei_17_ghost', slot: 'passiveSkill', label: 'Ghost Passive (deferred to 04.4-E)' },
      { id: 'skill_heisei_04_faiz_base_passive', riderId: 'heisei_04_faiz', slot: 'passiveSkill', label: 'Faiz Passive (deferred)' },
    ];

    for (const item of mustRejectIds) {
      const { session } = createRunningRiderSession(item.riderId);
      const caster = session.playerUnits[0];
      const target = session.enemyUnits[0];
      const hpBefore = getUnitCurrentHp(target);
      const res = requestAndValidateSkillExecution(session, {
        casterBattleUnitId: caster.battleUnitId,
        skillSlot: item.slot,
        targetBattleUnitId: target.battleUnitId,
      });
      assert(!res.ok, `${item.label} (${item.id}) MUST be rejected in Phase 04.4-D!`);
      assert(res.session === session, `${item.label} mutated session!`);
      assert(getUnitCurrentHp(res.session.enemyUnits[0]) === hpBefore, `${item.label} dealt partial damage!`);
    }

    assert(allSkills.length === 80, `Expected 80 total skills, found ${allSkills.length}`);
    assert(
      eligibleSkillIds.length === 49,
      `Expected 49 eligible skills (22 offensive + 5 Phase 04.4-C + 22 Phase 04.4-D), found ${eligibleSkillIds.length}`
    );

    return `80/80 audited: 49 eligible (22 offensive + 5 Phase 04.4-C + 22 Phase 04.4-D), 31 rejected honestly; 14/14 sentinel deferred/unsupported/passive skills blocked with 0 HP loss.`;
  });

  // 5. Duplicate Execution Prevention
  run('SK-05', 'Duplicate execution ID prevention', () => {
    const { session } = createRunningRiderSession('heisei_04_faiz');
    const caster = session.playerUnits[0];
    const target = session.enemyUnits[0];
    const fixedExecId = 'exec_dup_test_001';

    const first = executeSupportedSkillInTestSession(
      session,
      {
        executionId: fixedExecId,
        casterBattleUnitId: caster.battleUnitId,
        skillSlot: 'activeSkill',
        targetBattleUnitId: target.battleUnitId,
      },
      { randomSource: createFixedRandomSource(0.99) }
    );
    assert(first.requestResult.ok && first.completed, 'First execution should succeed and complete.');
    const hpAfterFirst = getUnitCurrentHp(getCombatUnitById(first.session, target.battleUnitId)!);

    const dup = requestAndValidateSkillExecution(first.session, {
      executionId: fixedExecId,
      casterBattleUnitId: caster.battleUnitId,
      skillSlot: 'activeSkill',
      targetBattleUnitId: target.battleUnitId,
    });
    assert(!dup.ok && dup.rejectionCode === 'DUPLICATE_EXECUTION', 'Duplicate execution ID must reject.');
    assert(dup.session === first.session, 'Duplicate rejection mutated session.');
    assert(
      getUnitCurrentHp(getCombatUnitById(dup.session, target.battleUnitId)!) === hpAfterFirst,
      'Duplicate execution applied damage!'
    );

    return `Execution ID "${fixedExecId}" consumed once; duplicate rejected with 0 extra damage.`;
  });

  // 6. Action Lock Acquisition & Safe Release (including target invalidated mid-windup)
  run('SK-06', 'Action lock acquisition, busy rejection & safe release', () => {
    const { session } = createRunningRiderSession('heisei_04_faiz');
    const caster = session.playerUnits[0];
    const target = session.enemyUnits[0];

    const started = requestAndValidateSkillExecution(session, {
      casterBattleUnitId: caster.battleUnitId,
      skillSlot: 'activeSkill',
      targetBattleUnitId: target.battleUnitId,
    });
    assert(started.ok, 'Expected valid skill execution start.');
    assert(started.session.actionController.isActionLocked, 'Action lock must be held during execution.');
    assert(started.session.activeAction?.executionState === 'EXECUTING', 'Expected EXECUTING state.');

    // Busy lock rejection
    const busy = requestAndValidateSkillExecution(started.session, {
      casterBattleUnitId: caster.battleUnitId,
      skillSlot: 'ultimateSkill',
      targetBattleUnitId: target.battleUnitId,
    });
    assert(!busy.ok && busy.rejectionCode === 'ACTION_LOCK_BUSY', 'Second action must be blocked by Action Lock.');

    // Cancel scenario: target defeated before hitAtMs -> lock released, no damage error
    const deadMidWindup = setUnitCurrentHp(started.session, target.battleUnitId, 0);
    const afterStep = stepCombatSimulation(deadMidWindup, 250);
    assert(!afterStep.session.actionController.isActionLocked, 'Action lock must release after cancellation/outcome.');
    assert(afterStep.session.activeAction === null, 'Active action must be cleared.');

    // Full normal completion releases lock cleanly
    const completedRun = executeSupportedSkillInTestSession(session, {
      casterBattleUnitId: caster.battleUnitId,
      skillSlot: 'activeSkill',
      targetBattleUnitId: target.battleUnitId,
    });
    assert(completedRun.completed, 'Expected normal completion.');
    assert(!completedRun.session.actionController.isActionLocked, 'Action lock must release after completion.');
    assert(completedRun.session.activeAction === null, 'Active action must be null after completion.');

    return 'Lock held during EXECUTING, blocks concurrent request, releases cleanly on cancel and completion.';
  });

  // 7. Supported Direct-Damage Execution (Faiz Sparkle Cut +25pp CRIT & Crimson Smash 25% DEF Ignore)
  run('SK-07', 'Supported DIRECT_DAMAGE execution (Sparkle Cut & Crimson Smash)', () => {
    // High DEF enemy so 25% DEF Ignore produces clearly measurable extra damage
    const tankyEnemy = makeEnemy('E1', { stats: { hp: 20000, defense: 600 } });

    // 7a. Sparkle Cut (230% ATK, +25pp CRIT Rate) vs roll 0.30 (base crit 10% misses, 10+25=35% hits!)
    const { session: sActive } = createRunningRiderSession('heisei_04_faiz', {
      starLevel: 0,
      skillLevels: { activeSkill: 1 },
      stats: { attack: 500, criticalRate: 10, criticalDamage: 150 },
      enemies: [tankyEnemy],
    });
    const runActive = executeSupportedSkillInTestSession(
      sActive,
      {
        casterBattleUnitId: sActive.playerUnits[0].battleUnitId,
        skillSlot: 'activeSkill',
        targetBattleUnitId: sActive.enemyUnits[0].battleUnitId,
      },
      { randomSource: createFixedRandomSource(0.30) }
    );
    assert(runActive.completed, 'Sparkle Cut did not complete.');
    const dmgEvtActive = runActive.allEmittedEvents.find((e) => e.type === 'DAMAGE_APPLIED');
    assert(Boolean(dmgEvtActive?.damageResult), 'Missing DAMAGE_APPLIED event for Sparkle Cut.');
    assert(dmgEvtActive!.damageResult!.isCritical === true, 'Expected +25pp CRIT Rate to trigger CRIT at roll 0.30.');

    // 7b. Crimson Smash (480% ATK, 25% DEF Ignore) star 0 vs star 5 (35% DEF Ignore)
    const { session: sUlt0 } = createRunningRiderSession('heisei_04_faiz', {
      starLevel: 0,
      skillLevels: { ultimateSkill: 1 },
      stats: { attack: 500, criticalRate: 0 },
      enemies: [tankyEnemy],
    });
    const { session: sUlt5 } = createRunningRiderSession('heisei_04_faiz', {
      starLevel: 5,
      skillLevels: { ultimateSkill: 1 },
      stats: { attack: 500, criticalRate: 0 },
      enemies: [tankyEnemy],
    });
    const runUlt0 = executeSupportedSkillInTestSession(
      sUlt0,
      {
        casterBattleUnitId: sUlt0.playerUnits[0].battleUnitId,
        skillSlot: 'ultimateSkill',
        targetBattleUnitId: sUlt0.enemyUnits[0].battleUnitId,
      },
      { randomSource: createFixedRandomSource(0.99) }
    );
    const runUlt5 = executeSupportedSkillInTestSession(
      sUlt5,
      {
        casterBattleUnitId: sUlt5.playerUnits[0].battleUnitId,
        skillSlot: 'ultimateSkill',
        targetBattleUnitId: sUlt5.enemyUnits[0].battleUnitId,
      },
      { randomSource: createFixedRandomSource(0.99) }
    );
    const dmg0 = runUlt0.allEmittedEvents.find((e) => e.type === 'DAMAGE_APPLIED')!.damageResult!.calculatedDamage;
    const dmg5 = runUlt5.allEmittedEvents.find((e) => e.type === 'DAMAGE_APPLIED')!.damageResult!.calculatedDamage;
    assert(dmg5 > dmg0, `Expected ★5 Crimson Smash (35% DEF Ignore: ${dmg5}) > ★0 (25% DEF Ignore: ${dmg0}).`);

    // Verify full lifecycle event order
    const types = runUlt0.allEmittedEvents.map((e) => e.type);
    const reqIdx = types.indexOf('SKILL_EXECUTION_REQUESTED');
    const valIdx = types.indexOf('SKILL_EXECUTION_VALIDATED');
    const hitIdx = types.indexOf('ACTION_HIT');
    const resIdx = types.indexOf('SKILL_EXECUTION_RESOLVED');
    const cmpIdx = types.indexOf('SKILL_EXECUTION_COMPLETED');
    assert(
      reqIdx >= 0 && valIdx > reqIdx && hitIdx > valIdx && resIdx > hitIdx && cmpIdx > resIdx,
      `Lifecycle events out of order: ${types.join(' -> ')}`
    );

    return `Sparkle Cut CRIT@0.30=${dmgEvtActive!.damageResult!.calculatedDamage}; Crimson Smash ★0=${dmg0} vs ★5=${dmg5}; lifecycle order verified.`;
  });

  // 8. Exactly-Once Damage Application
  run('SK-08', 'Exactly-once hit-time damage application', () => {
    const { session } = createRunningRiderSession('heisei_04_faiz');
    const caster = session.playerUnits[0];
    const target = session.enemyUnits[0];

    const started = requestAndValidateSkillExecution(session, {
      casterBattleUnitId: caster.battleUnitId,
      skillSlot: 'ultimateSkill',
      targetBattleUnitId: target.battleUnitId,
    });
    assert(Boolean(started.ok && started.session.activeAction), 'Failed to start ultimate.');

    // Step across hit boundary
    const atHit = stepCombatSimulation(started.session, 250, {
      randomSource: createFixedRandomSource(0.99),
    });
    const hpAfterHit = getUnitCurrentHp(getCombatUnitById(atHit.session, target.battleUnitId)!);
    assert(atHit.session.activeAction?.damageApplied === true, 'Expected damageApplied=true after hit.');

    // Attempt direct re-resolution of same hit action -> must be a no-op
    const emitted: never[] = [];
    const retry = resolveSkillExecutionAtHit(atHit.session, atHit.session.activeAction!, emitted);
    assert(retry.ok && retry.session === atHit.session && emitted.length === 0, 'Repeated hit call must be a no-op.');

    // Step to completion -> HP must NOT decrease again
    const done = stepCombatSimulation(atHit.session, 400, {
      randomSource: createFixedRandomSource(0.99),
    });
    const hpAtDone = getUnitCurrentHp(getCombatUnitById(done.session, target.battleUnitId)!);
    assert(hpAtDone === hpAfterHit, `Expected HP unchanged after hit (${hpAfterHit} vs ${hpAtDone}).`);

    return `Damage applied exactly once (HP ${getUnitCurrentHp(target)} → ${hpAfterHit}); re-invocation & recovery added 0 dmg.`;
  });

  // 9. Pause & x1/x2 Speed Compatibility (Determinism)
  run('SK-09', 'Pause protection & x1/x2 deterministic speed parity', () => {
    const { session: base1 } = createRunningRiderSession('heisei_04_faiz');
    const { session: base2 } = createRunningRiderSession('heisei_04_faiz');

    // Pause blocks skill execution request
    const paused = setCombatSessionPaused(base1, true).session;
    const rejPaused = requestAndValidateSkillExecution(paused, {
      casterBattleUnitId: paused.playerUnits[0].battleUnitId,
      skillSlot: 'activeSkill',
      targetBattleUnitId: paused.enemyUnits[0].battleUnitId,
    });
    assert(!rejPaused.ok && rejPaused.rejectionCode === 'BATTLE_PAUSED', 'Paused battle must reject skill request.');

    // Compare x1 (50ms steps) vs x2 (100ms sim steps)
    const run1 = executeSupportedSkillInTestSession(
      setCombatSessionSpeed(base1, 1).session,
      {
        executionId: 'det_exec_1',
        casterBattleUnitId: base1.playerUnits[0].battleUnitId,
        skillSlot: 'activeSkill',
        targetBattleUnitId: base1.enemyUnits[0].battleUnitId,
      },
      {
        stepChunkMs: 50,
        randomSource: createSeededRandomSource(12345),
      }
    );
    const run2 = executeSupportedSkillInTestSession(
      setCombatSessionSpeed(base2, 2).session,
      {
        executionId: 'det_exec_1',
        casterBattleUnitId: base2.playerUnits[0].battleUnitId,
        skillSlot: 'activeSkill',
        targetBattleUnitId: base2.enemyUnits[0].battleUnitId,
      },
      {
        stepChunkMs: 50,
        randomSource: createSeededRandomSource(12345),
      }
    );
    const hp1 = getUnitCurrentHp(run1.session.enemyUnits[0]);
    const hp2 = getUnitCurrentHp(run2.session.enemyUnits[0]);
    assert(run1.completed && run2.completed, 'Both x1 and x2 runs must complete.');
    assert(hp1 === hp2, `x1/x2 parity mismatch: ${hp1} vs ${hp2}`);

    return `Pause rejected request; x1 and x2 produced identical target HP=${hp1}.`;
  });

  // 10. Terminal Battle State Protection
  run('SK-10', 'Terminal state protection (victory/defeat blocks skill)', () => {
    const { session } = createRunningRiderSession('heisei_04_faiz');
    const deadEnemy = setUnitCurrentHp(session, session.enemyUnits[0].battleUnitId, 0);
    const finished = stepCombatSimulation(deadEnemy, 50).session;
    assert(finished.battleOutcome === 'victory' && finished.phase === 'finished', 'Expected victory terminal state.');

    const rej = requestAndValidateSkillExecution(finished, {
      casterBattleUnitId: finished.playerUnits[0].battleUnitId,
      skillSlot: 'activeSkill',
      targetBattleUnitId: finished.enemyUnits[0].battleUnitId,
    });
    assert(!rej.ok && rej.rejectionCode === 'BATTLE_ENDED', 'Terminal session must reject skill request.');
    assert(rej.session === finished, 'Terminal rejection mutated session.');

    return 'Victory state rejected new skill execution with BATTLE_ENDED and zero mutation.';
  });

  // 11. Existing Basic Attack Regression
  run('SK-11', 'Existing automatic basic attack regression', () => {
    const { session } = createRunningRiderSession('heisei_04_faiz', {
      stats: { speed: 150, attack: 350, hp: 5000 },
      enemies: [makeEnemy('E1', { stats: { speed: 100, hp: 5000 } })],
    });
    const hpBefore = getUnitCurrentHp(session.enemyUnits[0]);
    const res = stepCombatSimulation(session, 3000, {
      randomSource: createFixedRandomSource(0.99),
    });
    const dmgEvents = res.emittedEvents.filter((e) => e.type === 'DAMAGE_APPLIED');
    assert(dmgEvents.length >= 1, 'Expected automatic basic attack damage within 3000ms at SPD 150.');
    const hpAfter = getUnitCurrentHp(res.session.enemyUnits[0]);
    assert(hpAfter < hpBefore, 'Enemy HP should decrease from automatic basic attack.');

    return `Automatic basic attack fired cleanly (${dmgEvents.length} dmg event(s); HP ${hpBefore} → ${hpAfter}).`;
  });

  // 12. Battle Exit / Disposal Cleanup & Permanent Data Immutability
  run('SK-12', 'Disposal cleanup & permanent player data immutability', () => {
    const { session, rosterSnapshotBefore, roster } = createRunningRiderSession('heisei_04_faiz', {
      starLevel: 5,
      skillLevels: { activeSkill: 7, ultimateSkill: 4 },
    });
    const skillDefBefore = JSON.stringify(SKILL_BY_ID['skill_heisei_04_faiz_base_ultimate']);

    const started = requestAndValidateSkillExecution(session, {
      casterBattleUnitId: session.playerUnits[0].battleUnitId,
      skillSlot: 'ultimateSkill',
      targetBattleUnitId: session.enemyUnits[0].battleUnitId,
    });
    assert(started.ok, 'Expected active execution before disposal.');

    const disposed = disposeCombatSession(started.session);
    assert(disposed.phase === 'disposed' && disposed.activeAction === null, 'Disposal must clear activeAction.');
    assert(!disposed.actionController.isActionLocked, 'Disposal must release Action Lock.');

    const afterDispose = requestAndValidateSkillExecution(disposed, {
      casterBattleUnitId: disposed.playerUnits[0].battleUnitId,
      skillSlot: 'activeSkill',
      targetBattleUnitId: disposed.enemyUnits[0].battleUnitId,
    });
    assert(!afterDispose.ok && afterDispose.rejectionCode === 'INVALID_SESSION', 'Disposed session must reject.');

    assert(JSON.stringify(roster) === rosterSnapshotBefore, 'Roster save data was mutated!');
    assert(
      JSON.stringify(SKILL_BY_ID['skill_heisei_04_faiz_base_ultimate']) === skillDefBefore,
      'SKILL_BY_ID was mutated!'
    );

    return 'Disposal cleared activeAction & lock, rejected post-exit execution; roster & SKILL_BY_ID untouched.';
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
