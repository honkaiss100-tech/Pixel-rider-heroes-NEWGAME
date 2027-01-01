/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.6 Authoritative Utility AI Decision Core
 *
 * Pure, deterministic, read-only AI evaluation layer designed for:
 *  - Phase 04.6 Enemy AI (active in this phase)
 *  - Phase 04.7 Intelligent Auto Battle (reusable foundation; NOT activated here)
 *
 * STRICT GUARANTEES:
 *  - Never mutates CombatSession, HP, shields, cooldowns, resources, statuses, or RNG.
 *  - Never accesses private player skill reservations or future RNG outcomes.
 *  - Never bypasses authoritative validation, cooldowns, SPD scheduling, or TAUNT.
 *  - Never selects PASSIVE_SKILL as an active command.
 *  - Evaluates only legal candidates through existing runtime eligibility selectors.
 *  - Uses bounded normalized Utility scores with deterministic tie-breaking.
 */

import type {
  CombatSession,
  CombatUnit,
} from '../../combatState';
import {
  getCombatUnitById,
  getUnitCurrentHp,
  getUnitCurrentShield,
  getUnitMaxHp,
  isUnitEligibleForAction,
  isUnitEligibleForNormalTarget,
} from '../../combatState';
import type { SkillDefinition, SkillEffectDefinition, SkillSlotKey } from '../../skillDatabase';
import type { TauntTargetingReference } from '../targeting';
import {
  evaluateSkillExecutionEligibility,
  selectRemainingCooldownMs,
} from '../skills/skillExecutionService';
import type { SkillExecutionOptions, SkillExecutionRejectionCode } from '../skills/skillExecutionService';
import {
  hasActiveStatus,
  isUnitIncapacitatedByCC,
  isUnitSilenced,
  normalizeStatusId,
  unitHasCrowdControlImmunity,
  unitHasDebuffImmunity,
} from '../skills/statusEffects';
import { calculateHealing } from '../skills/supportEffects';

// =============================================================================
// TYPES & CONFIGURATION
// =============================================================================

export type AiPersonalityProfileId =
  | 'BALANCED'
  | 'AGGRESSIVE'
  | 'DEFENSIVE'
  | 'SUPPORT'
  | 'CONTROLLER'
  | 'BOSS';

export type AiDifficultyProfileId = 'EASY' | 'NORMAL' | 'HARD';

/**
 * Phase 04.7-B Player Auto Battle profile architecture.
 * Production defaults strictly to BALANCED (no speculative profile UI).
 */
export type PlayerAutoProfileId =
  | 'BALANCED'
  | 'AGGRESSIVE'
  | 'SURVIVAL'
  | 'RESOURCE_SAVER';

export const DEFAULT_PLAYER_AUTO_PROFILE: PlayerAutoProfileId = 'BALANCED';

export function resolvePlayerAutoPersonality(
  profile?: PlayerAutoProfileId
): AiPersonalityProfileId {
  switch (profile) {
    case 'AGGRESSIVE':
      return 'AGGRESSIVE';
    case 'SURVIVAL':
      return 'DEFENSIVE';
    case 'RESOURCE_SAVER':
    case 'BALANCED':
    default:
      return 'BALANCED';
  }
}

export type AiActionCategory =
  | 'basic_attack'
  | 'active_attack'
  | 'ultimate_attack'
  | 'single_target_attack'
  | 'aoe_attack'
  | 'healing'
  | 'shield'
  | 'buff'
  | 'debuff'
  | 'crowd_control'
  | 'cleanse'
  | 'revival'
  | 'other';

export interface AiPersonalityWeights {
  readonly offense: number;
  readonly finisher: number;
  readonly aoe: number;
  readonly healing: number;
  readonly shield: number;
  readonly buff: number;
  readonly debuff: number;
  readonly control: number;
  readonly cleanse: number;
  readonly revival: number;
  readonly basicFallbackBias: number;
  /** Minimum meaningful utility score required for an Ultimate to beat a Basic Attack. */
  readonly ultimateMinScore: number;
}

export const AI_PERSONALITY_WEIGHTS: Readonly<
  Record<AiPersonalityProfileId, AiPersonalityWeights>
> = {
  BALANCED: {
    offense: 1.0,
    finisher: 1.0,
    aoe: 1.0,
    healing: 1.0,
    shield: 1.0,
    buff: 1.0,
    debuff: 1.0,
    control: 1.0,
    cleanse: 1.0,
    revival: 1.2,
    basicFallbackBias: 0,
    ultimateMinScore: 42,
  },
  AGGRESSIVE: {
    offense: 1.32,
    finisher: 1.35,
    aoe: 1.22,
    healing: 0.65,
    shield: 0.65,
    buff: 0.85,
    debuff: 0.9,
    control: 0.78,
    cleanse: 0.6,
    revival: 0.85,
    basicFallbackBias: 0,
    ultimateMinScore: 38,
  },
  DEFENSIVE: {
    offense: 0.85,
    finisher: 0.85,
    aoe: 0.85,
    healing: 1.28,
    shield: 1.38,
    buff: 1.15,
    debuff: 0.95,
    control: 1.05,
    cleanse: 1.2,
    revival: 1.25,
    basicFallbackBias: 0,
    ultimateMinScore: 44,
  },
  SUPPORT: {
    offense: 0.75,
    finisher: 0.75,
    aoe: 0.8,
    healing: 1.42,
    shield: 1.25,
    buff: 1.35,
    debuff: 0.9,
    control: 0.85,
    cleanse: 1.35,
    revival: 1.5,
    basicFallbackBias: 0,
    ultimateMinScore: 40,
  },
  CONTROLLER: {
    offense: 0.9,
    finisher: 0.9,
    aoe: 0.95,
    healing: 0.75,
    shield: 0.85,
    buff: 0.9,
    debuff: 1.35,
    control: 1.48,
    cleanse: 0.9,
    revival: 1.0,
    basicFallbackBias: 0,
    ultimateMinScore: 40,
  },
  BOSS: {
    offense: 1.18,
    finisher: 1.22,
    aoe: 1.2,
    healing: 1.0,
    shield: 1.08,
    buff: 1.08,
    debuff: 1.12,
    control: 1.1,
    cleanse: 1.05,
    revival: 1.2,
    basicFallbackBias: 0,
    ultimateMinScore: 36,
  },
};

export interface AiScoreBreakdown {
  readonly base: number;
  readonly offense: number;
  readonly utility: number;
  readonly wastePenalty: number;
  readonly personalityMultiplier: number;
  readonly total: number;
}

export interface AiDecisionCandidate {
  readonly casterBattleUnitId: string;
  readonly skillSlot: Extract<SkillSlotKey, 'basicAttack' | 'activeSkill' | 'ultimateSkill'>;
  readonly skillId: string;
  readonly skillName: string;
  readonly categories: readonly AiActionCategory[];
  /** Explicit target only for selectable single-target skills; undefined preserves resolver rules. */
  readonly targetBattleUnitId: string | undefined;
  readonly targetLabel: string;
  readonly preservesResolverTargeting: boolean;
  readonly score: number;
  readonly breakdown: AiScoreBreakdown;
  readonly reason: string;
}

export interface AiRejectedCandidate {
  readonly skillSlot: SkillSlotKey;
  readonly skillId: string | null;
  readonly skillName: string | null;
  readonly reasonCode: SkillExecutionRejectionCode | 'PASSIVE_EXCLUDED' | 'NO_LEGAL_TARGET' | 'TAUNT_RESTRICTED' | 'CC_RESTRICTED';
  readonly reason: string;
}

export interface AiDecisionOptions {
  readonly personality?: AiPersonalityProfileId;
  readonly difficulty?: AiDifficultyProfileId;
  readonly executionOptions?: SkillExecutionOptions;
}

export interface AiDecisionResult {
  readonly casterBattleUnitId: string;
  readonly casterDisplayName: string;
  readonly casterSide: 'player' | 'enemy';
  readonly personality: AiPersonalityProfileId;
  readonly difficulty: AiDifficultyProfileId;
  readonly simulationTimeMs: number;
  readonly selected: AiDecisionCandidate | null;
  readonly rankedCandidates: readonly AiDecisionCandidate[];
  readonly rejectedCandidates: readonly AiRejectedCandidate[];
  readonly activeTauntTargetId: string | null;
  readonly fallbackReason: string | null;
}

export interface AiDecisionTraceEntry {
  readonly traceId: string;
  readonly sessionId: string;
  readonly timestampMs: number;
  readonly enemyBattleUnitId: string;
  readonly enemyDisplayName: string;
  /** Optional Phase 04.7-B metadata identifying whether trace belongs to Enemy AI or Player Auto. */
  readonly casterSide?: 'player' | 'enemy';
  readonly controller?: 'ENEMY_AI' | 'PLAYER_AUTO';
  readonly personality: AiPersonalityProfileId;
  readonly difficulty: AiDifficultyProfileId;
  readonly candidates: readonly {
    readonly skillSlot: SkillSlotKey;
    readonly skillId: string;
    readonly skillName: string;
    readonly targetBattleUnitId: string | null;
    readonly targetLabel: string;
    readonly score: number;
  }[];
  readonly rejected: readonly AiRejectedCandidate[];
  readonly selectedSkillId: string | null;
  readonly selectedSkillSlot: SkillSlotKey | null;
  readonly selectedTargetId: string | null;
  readonly selectedScore: number | null;
  readonly committedActionId: string | null;
  readonly fallbackReason: string | null;
}

export const MAX_AI_TRACE_ENTRIES = 40;
export const MAX_AI_COMMIT_ATTEMPTS = 4;

// =============================================================================
// CONSTANTS & STATUS CLASSIFICATION
// =============================================================================

const CONTROL_STATUS_IDS = new Set<string>([
  'STUN',
  'FREEZE',
  'SILENCE',
  'TAUNT',
  'SLOW',
  'CONFUSE',
  'SLEEP',
  'PARALYSIS',
  'PETRIFY',
]);

const SELECTABLE_ENEMY_TARGET_TYPES = new Set<string>([
  'SINGLE_ENEMY',
]);

const SELECTABLE_ALLY_TARGET_TYPES = new Set<string>([
  'SINGLE_ALLY',
  'LOWEST_HP_ALLY',
  'HIGHEST_ATK_ALLY',
]);

const NON_SELECTABLE_FORCED_ENEMY_TARGET_TYPES = new Set<string>([
  'RANDOM_ENEMY',
  'LOWEST_HP_ENEMY',
  'ALL_ENEMIES',
  'ALL_OTHER_ENEMIES',
  'MULTIPLE_ENEMIES',
]);

const SLOT_ORDER_PRIORITY: Readonly<
  Record<Extract<SkillSlotKey, 'basicAttack' | 'activeSkill' | 'ultimateSkill'>, number>
> = {
  ultimateSkill: 0,
  activeSkill: 1,
  basicAttack: 2,
};

const EVALUABLE_SLOTS: readonly Extract<
  SkillSlotKey,
  'basicAttack' | 'activeSkill' | 'ultimateSkill'
>[] = ['ultimateSkill', 'activeSkill', 'basicAttack'];

// =============================================================================
// PERSONALITY & TAUNT HELPERS
// =============================================================================

/**
 * Resolves the AI personality profile strictly from explicit encounter/unit
 * configuration or safe BALANCED fallback (never invents arbitrary profiles).
 */
export function resolveAiPersonalityForUnit(
  unit: CombatUnit,
  explicitOverride?: AiPersonalityProfileId
): AiPersonalityProfileId {
  if (explicitOverride && AI_PERSONALITY_WEIGHTS[explicitOverride]) {
    return explicitOverride;
  }
  if (unit.aiPersonality && AI_PERSONALITY_WEIGHTS[unit.aiPersonality]) {
    return unit.aiPersonality;
  }
  return 'BALANCED';
}

/**
 * Mirrors targetResolver.ts Latest Valid Taunt Wins rule purely for read-only
 * legal candidate filtering (zero mutation, zero RNG).
 */
export function resolveActiveTauntTargetIdForUnit(
  session: CombatSession,
  actor: CombatUnit,
  explicitTaunts?: readonly TauntTargetingReference[]
): string | null {
  const opposingPool = actor.side === 'player' ? session.enemyUnits : session.playerUnits;
  const eligibleIds = new Set(
    opposingPool.filter(isUnitEligibleForNormalTarget).map((u) => u.battleUnitId)
  );
  if (eligibleIds.size === 0) return null;

  const refs: TauntTargetingReference[] = [];
  if (explicitTaunts) {
    for (const r of explicitTaunts) {
      if (r.affectedBattleUnitId === actor.battleUnitId) refs.push(r);
    }
  } else {
    for (const eff of actor.statusEffects) {
      if (!eff || eff.metadata?.isValid === false) continue;
      if (normalizeStatusId(eff.statusId) !== 'TAUNT' || !eff.sourceBattleUnitId) continue;
      refs.push({
        statusInstanceId: eff.instanceId,
        affectedBattleUnitId: actor.battleUnitId,
        sourceBattleUnitId: eff.sourceBattleUnitId,
        appliedAtMs:
          typeof eff.metadata?.appliedAtMs === 'number' ? eff.metadata.appliedAtMs : 0,
        applicationSequence:
          typeof eff.metadata?.applicationSequence === 'number'
            ? eff.metadata.applicationSequence
            : 0,
        isValid: true,
        combatSessionId:
          typeof eff.metadata?.combatSessionId === 'string'
            ? eff.metadata.combatSessionId
            : session.sessionId,
      });
    }
  }

  if (refs.length === 0) return null;
  refs.sort((a, b) => {
    if (a.appliedAtMs !== b.appliedAtMs) return b.appliedAtMs - a.appliedAtMs;
    if (a.applicationSequence !== b.applicationSequence) {
      return b.applicationSequence - a.applicationSequence;
    }
    return a.statusInstanceId.localeCompare(b.statusInstanceId);
  });

  for (const ref of refs) {
    if (ref.isValid === false) continue;
    if (ref.combatSessionId && ref.combatSessionId !== session.sessionId) continue;
    if (!eligibleIds.has(ref.sourceBattleUnitId)) continue;
    const src = getCombatUnitById(session, ref.sourceBattleUnitId);
    if (!src || src.side === actor.side || !isUnitEligibleForNormalTarget(src)) continue;
    return src.battleUnitId;
  }
  return null;
}

// =============================================================================
// ACTION CATEGORY & READ-ONLY ESTIMATION HELPERS
// =============================================================================

function classifySkillCategories(
  slot: Extract<SkillSlotKey, 'basicAttack' | 'activeSkill' | 'ultimateSkill'>,
  skill: SkillDefinition
): AiActionCategory[] {
  const cats = new Set<AiActionCategory>();
  if (slot === 'basicAttack') cats.add('basic_attack');
  if (slot === 'activeSkill') cats.add('active_attack');
  if (slot === 'ultimateSkill') cats.add('ultimate_attack');

  const isAoe =
    skill.targetType === 'ALL_ENEMIES' ||
    skill.targetType === 'ALL_OTHER_ENEMIES' ||
    skill.targetType === 'MULTIPLE_ENEMIES';

  for (const eff of skill.effects) {
    switch (eff.effectType) {
      case 'DAMAGE':
      case 'ADDITIONAL_ATTACK':
        cats.add(isAoe ? 'aoe_attack' : 'single_target_attack');
        break;
      case 'HEAL':
        cats.add('healing');
        break;
      case 'SHIELD':
        cats.add('shield');
        break;
      case 'APPLY_BUFF':
      case 'MODIFY_STAT':
      case 'DEATH_PREVENTION':
      case 'ACTION_ADVANCE':
        cats.add('buff');
        break;
      case 'APPLY_DEBUFF':
      case 'ACTION_DELAY':
      case 'DISPEL': {
        const sid = eff.statusEffectId ? normalizeStatusId(eff.statusEffectId) : null;
        if (sid && CONTROL_STATUS_IDS.has(sid)) {
          cats.add('crowd_control');
        } else {
          cats.add('debuff');
        }
        break;
      }
      case 'CLEANSE':
        cats.add('cleanse');
        break;
      case 'SELF_REVIVE':
        cats.add('revival');
        break;
      default:
        cats.add('other');
        break;
    }
  }
  return Array.from(cats);
}

/**
 * Lightweight, strictly read-only damage estimate for candidate comparison.
 * Does NOT call calculateAndApplyDamage, does NOT consume RNG, and does NOT
 * create a second authoritative combat formula — used solely as a relative
 * Utility heuristic.
 */
function estimateRelativeDamage(
  caster: CombatUnit,
  target: CombatUnit,
  effect: SkillEffectDefinition
): number {
  const scalingStat = effect.scalingStat ?? 'ATK';
  const statValue =
    scalingStat === 'DEF'
      ? caster.effectiveStats.defense
      : scalingStat === 'HP'
        ? getUnitMaxHp(caster)
        : scalingStat === 'SPD'
          ? caster.effectiveStats.speed
          : caster.effectiveStats.attack;
  const mult =
    typeof effect.scalingMultiplier === 'number' && Number.isFinite(effect.scalingMultiplier)
      ? Math.max(0.05, effect.scalingMultiplier)
      : 1.0;
  const hits =
    typeof effect.hitCount === 'number' && Number.isFinite(effect.hitCount)
      ? Math.max(1, Math.min(10, Math.floor(effect.hitCount)))
      : 1;
  const flat =
    typeof effect.flatValue === 'number' && Number.isFinite(effect.flatValue)
      ? Math.max(0, effect.flatValue)
      : 0;
  const raw = statValue * mult * hits + flat;
  if (effect.damageType === 'TRUE') return raw;
  const def = Math.max(0, target.effectiveStats.defense);
  const mitigation = 100 / (100 + def * 0.4);
  return raw * mitigation;
}

function getSafeHealEstimate(
  caster: CombatUnit,
  target: CombatUnit,
  effect: SkillEffectDefinition
): number {
  try {
    const res = calculateHealing({
      caster,
      target,
      effect,
      skillId: null,
      sourceEffectKey: 'ai_readonly_preview',
    });
    return Math.max(0, res.actualHpRestored);
  } catch {
    const missing = Math.max(0, getUnitMaxHp(target) - getUnitCurrentHp(target));
    return missing;
  }
}

function isSkillPureSupport(skill: SkillDefinition): boolean {
  if (skill.effects.length === 0) return false;
  return skill.effects.every(
    (e) =>
      e.effectType === 'HEAL' ||
      e.effectType === 'SHIELD' ||
      e.effectType === 'APPLY_BUFF' ||
      e.effectType === 'MODIFY_STAT' ||
      e.effectType === 'CLEANSE' ||
      e.effectType === 'DEATH_PREVENTION' ||
      e.effectType === 'SELF_REVIVE' ||
      e.effectType === 'ACTION_ADVANCE'
  );
}

function getRemovableDebuffCount(unit: CombatUnit): number {
  return unit.statusEffects.filter(
    (st) => st && st.metadata?.isValid !== false && st.category === 'DEBUFF' && st.removable !== false
  ).length;
}

function getRemovableBuffCount(unit: CombatUnit): number {
  return unit.statusEffects.filter(
    (st) => st && st.metadata?.isValid !== false && st.category === 'BUFF' && st.removable !== false
  ).length;
}

function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(200, Math.round(value * 100) / 100));
}

function isEffectOffensive(eff: SkillEffectDefinition): boolean {
  return eff.effectType === 'DAMAGE' || eff.effectType === 'ADDITIONAL_ATTACK';
}

function isEffectDebuffOrControl(eff: SkillEffectDefinition): boolean {
  return eff.effectType === 'APPLY_DEBUFF';
}

// =============================================================================
// UTILITY SCORING
// =============================================================================

function scoreCandidate(params: {
  session: CombatSession;
  caster: CombatUnit;
  slot: Extract<SkillSlotKey, 'basicAttack' | 'activeSkill' | 'ultimateSkill'>;
  skill: SkillDefinition;
  categories: readonly AiActionCategory[];
  evalEnemyTargets: readonly CombatUnit[];
  evalAllyTargets: readonly CombatUnit[];
  alliedDefeatedTargets: readonly CombatUnit[];
  weights: AiPersonalityWeights;
  difficulty: AiDifficultyProfileId;
}): { score: number; breakdown: AiScoreBreakdown; reason: string } {
  const {
    caster,
    slot,
    skill,
    evalEnemyTargets,
    evalAllyTargets,
    alliedDefeatedTargets,
    weights,
    difficulty,
  } = params;

  const isBasic = slot === 'basicAttack';
  const isUltimate = slot === 'ultimateSkill';
  let base = isBasic ? 30 + weights.basicFallbackBias : isUltimate ? 34 : 32;
  let offense = 0;
  let utility = 0;
  let wastePenalty = 0;
  const reasons: string[] = [];

  const hasOffensive = skill.effects.some(isEffectOffensive);
  const pureSupport = isSkillPureSupport(skill);
  const isTrueMultiTarget =
    skill.targetType === 'ALL_ENEMIES' ||
    skill.targetType === 'ALL_OTHER_ENEMIES' ||
    skill.targetType === 'MULTIPLE_ENEMIES';
  const targetCountFactor = isTrueMultiTarget ? Math.max(1, evalEnemyTargets.length) : 1;

  // 1. Offensive Evaluation
  if (hasOffensive && evalEnemyTargets.length > 0) {
    let accumulatedEstimate = 0;
    let finisherBonus = 0;

    for (const target of evalEnemyTargets) {
      const targetHp = getUnitCurrentHp(target);
      const targetMaxHp = Math.max(1, getUnitMaxHp(target));
      const targetShield = getUnitCurrentShield(target);
      const effHp = targetHp + targetShield;
      const missingRatio = Math.max(0, Math.min(1, (targetMaxHp - targetHp) / targetMaxHp));

      let totalEst = 0;
      for (const eff of skill.effects) {
        if (isEffectOffensive(eff)) {
          totalEst += estimateRelativeDamage(caster, target, eff);
        }
      }
      accumulatedEstimate += totalEst;

      // Finisher / threat bonuses only when target selection can meaningfully use them
      if (difficulty !== 'EASY') {
        const weightFactor = isTrueMultiTarget || evalEnemyTargets.length === 1 ? 1.0 : 0.35;
        if (totalEst >= effHp * 0.95 && effHp > 0) {
          finisherBonus = Math.max(finisherBonus, 26 * weights.finisher * weightFactor);
        } else if (missingRatio >= 0.45) {
          finisherBonus = Math.max(finisherBonus, 14 * missingRatio * weights.finisher * weightFactor);
        }
        // Assassin (AGGRESSIVE DPS) focuses vulnerable low-HP / lower-DEF living targets
        if (
          caster.aiPersonality === 'AGGRESSIVE' &&
          caster.classId === 'DPS' &&
          !isTrueMultiTarget &&
          evalEnemyTargets.length === 1
        ) {
          const defVulnerability = Math.max(0, 1 - target.effectiveStats.defense / 160);
          finisherBonus += (missingRatio * 14 + defVulnerability * 10) * weightFactor;
        }
        // Threat weighting (higher ATK/SPD enemies slightly prioritized in NORMAL/HARD)
        if (difficulty === 'HARD') {
          const threat = Math.min(12, target.effectiveStats.attack / 30 + target.effectiveStats.speed / 45);
          finisherBonus += threat * 0.6 * weightFactor;
        } else {
          const threat = Math.min(6, target.effectiveStats.attack / 50);
          finisherBonus += threat * 0.35 * weightFactor;
        }
      }
    }

    const effectiveDamageEstimate = isTrueMultiTarget
      ? accumulatedEstimate
      : accumulatedEstimate / evalEnemyTargets.length;
    const avgCasterMaxScale = Math.max(1, caster.effectiveStats.attack * 1.15);
    const normalizedPower = Math.min(48, (effectiveDamageEstimate / avgCasterMaxScale) * 18);
    let aoeBonus =
      isTrueMultiTarget && targetCountFactor > 1
        ? Math.min(24, (targetCountFactor - 1) * 11) * weights.aoe
        : 0;
    // Boss encounters scale multi-target value dynamically with living opponents
    if (caster.aiPersonality === 'BOSS' && isTrueMultiTarget) {
      if (evalEnemyTargets.length >= 2) {
        aoeBonus += Math.min(16, (evalEnemyTargets.length - 1) * 8);
      } else {
        aoeBonus = Math.max(0, aoeBonus - 8);
      }
    }

    offense = normalizedPower * weights.offense + finisherBonus + aoeBonus;
    if (aoeBonus > 0) reasons.push(`aoe×${targetCountFactor}`);
    if (finisherBonus >= 18) reasons.push('finisher');
  }

  // 2. Non-Offensive Support / Control / Debuff / Cleanse / Revive Evaluation
  for (const eff of skill.effects) {
    if (eff.effectType === 'HEAL') {
      const targets = evalAllyTargets.length > 0 ? evalAllyTargets : [caster];
      let bestHealScore = 0;
      let anyMeaningfulNeed = false;

      for (const ally of targets) {
        const maxHp = Math.max(1, getUnitMaxHp(ally));
        const curHp = getUnitCurrentHp(ally);
        const missing = maxHp - curHp;
        const missingRatio = missing / maxHp;
        if (missingRatio <= 0.02) continue;
        anyMeaningfulNeed = true;
        const estRestore = getSafeHealEstimate(caster, ally, eff);
        const effectiveRatio = Math.min(1, estRestore / maxHp);
        // Strongly reward urgent low-HP healing; avoid wasting heal when barely injured
        const urgency = missingRatio >= 0.55 ? 1.5 : missingRatio >= 0.3 ? 1.15 : 0.65;
        const score = (missingRatio * 52 + effectiveRatio * 30) * urgency;
        bestHealScore = Math.max(bestHealScore, score);
      }

      if (!anyMeaningfulNeed) {
        wastePenalty += pureSupport ? 58 : 16;
        reasons.push('full_hp_waste');
      } else {
        utility += bestHealScore * weights.healing;
        reasons.push('heal');
      }
    } else if (eff.effectType === 'SHIELD') {
      const targets = evalAllyTargets.length > 0 ? evalAllyTargets : [caster];
      let shieldScore = 0;
      let wasted = 0;
      for (const ally of targets) {
        const maxHp = Math.max(1, getUnitMaxHp(ally));
        const curHp = getUnitCurrentHp(ally);
        const curShield = getUnitCurrentShield(ally);
        const hpRatio = curHp / maxHp;
        const missingRatio = 1 - hpRatio;
        const isTankSelfFortify =
          caster.aiPersonality === 'DEFENSIVE' &&
          ally.battleUnitId === caster.battleUnitId &&
          skill.targetType === 'SELF';
        if (
          curShield >= maxHp * 0.4 ||
          (isTankSelfFortify && curShield > 0 && hpRatio > 0.85)
        ) {
          wasted += 1;
          continue;
        }
        const needFactor = curShield === 0 ? (isTankSelfFortify && hpRatio < 0.78 ? 1.55 : 1.2) : 0.7;
        shieldScore = Math.max(shieldScore, (26 + missingRatio * 24) * needFactor);
      }
      if (wasted === targets.length) {
        wastePenalty += pureSupport ? 45 : 12;
        reasons.push('shield_redundant');
      } else {
        utility += shieldScore * weights.shield;
        reasons.push('shield');
      }
    } else if (eff.effectType === 'APPLY_BUFF' || eff.effectType === 'MODIFY_STAT' || eff.effectType === 'DEATH_PREVENTION') {
      const targets = evalAllyTargets.length > 0 ? evalAllyTargets : [caster];
      const statusId = eff.statusEffectId ? normalizeStatusId(eff.statusEffectId) : null;
      let activeCount = 0;
      let usefulCount = 0;
      for (const ally of targets) {
        const alreadyHas = statusId ? hasActiveStatus(ally, statusId) : false;
        if (alreadyHas) {
          activeCount += 1;
        } else {
          usefulCount += 1;
        }
      }
      if (usefulCount === 0 && activeCount > 0) {
        wastePenalty += pureSupport ? 42 : 10;
        reasons.push('buff_active');
      } else {
        const multiBonus = Math.min(14, Math.max(0, usefulCount - 1) * 7);
        utility += (24 + multiBonus) * weights.buff;
        reasons.push('buff');
      }
    } else if (eff.effectType === 'ACTION_ADVANCE') {
      utility += 24 * weights.buff;
      reasons.push('action_adv');
    } else if (eff.effectType === 'ACTION_DELAY') {
      utility += 24 * weights.control;
      reasons.push('action_delay');
    } else if (eff.effectType === 'DISPEL') {
      const totalBuffs = evalEnemyTargets.reduce((sum, e) => sum + getRemovableBuffCount(e), 0);
      if (totalBuffs === 0) {
        wastePenalty += pureSupport ? 45 : 10;
        reasons.push('no_buffs_to_dispel');
      } else {
        utility += Math.min(44, 18 + totalBuffs * 11) * weights.debuff;
        reasons.push(`dispel×${totalBuffs}`);
      }
    } else if (isEffectDebuffOrControl(eff)) {
      const targets = evalEnemyTargets;
      const statusId = eff.statusEffectId ? normalizeStatusId(eff.statusEffectId) : null;
      const isControl = statusId !== null && CONTROL_STATUS_IDS.has(statusId);

      let validUnblocked = 0;
      let immuneCount = 0;
      let duplicateCount = 0;
      for (const enemy of targets) {
        if (unitHasDebuffImmunity(enemy) || (isControl && unitHasCrowdControlImmunity(enemy))) {
          immuneCount += 1;
          continue;
        }
        if (statusId && hasActiveStatus(enemy, statusId)) {
          duplicateCount += 1;
          continue;
        }
        validUnblocked += 1;
      }

      if (targets.length > 0 && validUnblocked === 0) {
        wastePenalty += hasOffensive ? 8 : 48;
        if (immuneCount > 0) reasons.push('target_immune');
        else if (duplicateCount > 0) reasons.push('status_active');
      } else if (validUnblocked > 0) {
        const baseVal = isControl ? 30 : 22;
        const multi = Math.min(12, Math.max(0, validUnblocked - 1) * 6);
        utility += (baseVal + multi) * (isControl ? weights.control : weights.debuff);
        reasons.push(isControl ? 'control' : 'debuff');
      }
    } else if (eff.effectType === 'CLEANSE') {
      const targets = evalAllyTargets.length > 0 ? evalAllyTargets : [caster];
      let totalDebuffs = 0;
      for (const ally of targets) {
        totalDebuffs += getRemovableDebuffCount(ally);
      }
      if (totalDebuffs === 0) {
        wastePenalty += pureSupport ? 50 : 12;
        reasons.push('no_debuffs');
      } else {
        utility += Math.min(48, 22 + totalDebuffs * 12) * weights.cleanse;
        reasons.push(`cleanse×${totalDebuffs}`);
      }
    } else if (eff.effectType === 'SELF_REVIVE') {
      if (alliedDefeatedTargets.length === 0) {
        wastePenalty += pureSupport ? 65 : 15;
        reasons.push('no_fallen_ally');
      } else {
        utility += 58 * weights.revival;
        reasons.push('revive');
      }
    }
  }

  // Ultimate discipline: prevent firing an unimpactful Ultimate (e.g., full-HP heal ult)
  const rawTotal = base + offense + utility - wastePenalty;
  if (isUltimate && rawTotal < weights.ultimateMinScore && !hasOffensive) {
    wastePenalty += 12;
    reasons.push('ult_hold');
  }

  const total = clampScore(base + offense + utility - wastePenalty);
  return {
    score: total,
    breakdown: {
      base,
      offense: Math.round(offense * 100) / 100,
      utility: Math.round(utility * 100) / 100,
      wastePenalty: Math.round(wastePenalty * 100) / 100,
      personalityMultiplier:
        weights === AI_PERSONALITY_WEIGHTS.BALANCED ? 1.0 : 1.0,
      total,
    },
    reason: reasons.length > 0 ? reasons.join('+') : isBasic ? 'basic_fallback' : 'skill_ready',
  };
}

// =============================================================================
// LEGAL CANDIDATE GENERATION & DECISION ENTRY POINT
// =============================================================================

function compareCandidatesDeterministically(
  a: AiDecisionCandidate,
  b: AiDecisionCandidate
): number {
  if (Math.abs(a.score - b.score) > 0.001) {
    return b.score - a.score;
  }
  const slotDiff = SLOT_ORDER_PRIORITY[a.skillSlot] - SLOT_ORDER_PRIORITY[b.skillSlot];
  if (slotDiff !== 0) return slotDiff;
  const skillDiff = a.skillId.localeCompare(b.skillId);
  if (skillDiff !== 0) return skillDiff;
  return (a.targetBattleUnitId ?? '').localeCompare(b.targetBattleUnitId ?? '');
}

/**
 * Generates and scores all legal AI action candidates for `casterBattleUnitId`
 * strictly from the current read-only CombatSession snapshot.
 * Never mutates state, consumes RNG, or reads private player reservations.
 */
export function evaluateUnitAiDecision(
  session: CombatSession,
  casterBattleUnitId: string,
  options?: AiDecisionOptions
): AiDecisionResult {
  const caster = getCombatUnitById(session, casterBattleUnitId);
  const personality = caster
    ? resolveAiPersonalityForUnit(caster, options?.personality)
    : options?.personality ?? 'BALANCED';
  const difficulty: AiDifficultyProfileId = options?.difficulty ?? 'NORMAL';
  const weights = AI_PERSONALITY_WEIGHTS[personality];

  if (!caster) {
    return {
      casterBattleUnitId,
      casterDisplayName: casterBattleUnitId,
      casterSide: 'enemy',
      personality,
      difficulty,
      simulationTimeMs: session.simulationTimeMs,
      selected: null,
      rankedCandidates: [],
      rejectedCandidates: [],
      activeTauntTargetId: null,
      fallbackReason: 'CASTER_NOT_FOUND',
    };
  }

  const baseResult = {
    casterBattleUnitId: caster.battleUnitId,
    casterDisplayName: caster.displayName,
    casterSide: caster.side,
    personality,
    difficulty,
    simulationTimeMs: session.simulationTimeMs,
  };

  if (
    session.phase !== 'running' ||
    session.isPaused ||
    session.battleOutcome !== null ||
    !isUnitEligibleForAction(caster)
  ) {
    return {
      ...baseResult,
      selected: null,
      rankedCandidates: [],
      rejectedCandidates: [],
      activeTauntTargetId: null,
      fallbackReason: !isUnitEligibleForAction(caster) ? 'CASTER_INELIGIBLE' : 'SESSION_NOT_RUNNING',
    };
  }

  if (isUnitIncapacitatedByCC(caster)) {
    return {
      ...baseResult,
      selected: null,
      rankedCandidates: [],
      rejectedCandidates: [
        {
          skillSlot: 'basicAttack',
          skillId: caster.skills.basicAttack.skillId ?? null,
          skillName: caster.skills.basicAttack.definition?.skillName ?? null,
          reasonCode: 'CC_RESTRICTED',
          reason: 'Caster is incapacitated by crowd control.',
        },
      ],
      activeTauntTargetId: null,
      fallbackReason: 'CC_RESTRICTED',
    };
  }

  const activeTauntTargetId = resolveActiveTauntTargetIdForUnit(
    session,
    caster,
    options?.executionOptions?.activeTaunts
  );
  const opposingUnits = caster.side === 'player' ? session.enemyUnits : session.playerUnits;
  const alliedUnits = caster.side === 'player' ? session.playerUnits : session.enemyUnits;
  const livingEnemies = opposingUnits.filter(isUnitEligibleForNormalTarget);
  const livingAllies = alliedUnits.filter(isUnitEligibleForNormalTarget);
  const defeatedAllies = alliedUnits.filter((u) => u.lifeState === 'defeated');

  const candidates: AiDecisionCandidate[] = [];
  const rejectedCandidates: AiRejectedCandidate[] = [];

  // Passive skills are strictly automatic and never selected as active AI commands.
  if (caster.skills.passiveSkill.available && caster.skills.passiveSkill.definition) {
    rejectedCandidates.push({
      skillSlot: 'passiveSkill',
      skillId: caster.skills.passiveSkill.definition.skillId,
      skillName: caster.skills.passiveSkill.definition.skillName,
      reasonCode: 'PASSIVE_EXCLUDED',
      reason: 'Passive skills trigger automatically and cannot be selected by AI.',
    });
  }

  for (const slot of EVALUABLE_SLOTS) {
    const skillRef = caster.skills[slot];
    if (!skillRef?.available || !skillRef.definition) {
      // Skip unauthored slots silently unless enemy has zero special skills
      if (skillRef?.skillId || skillRef?.missingReason) {
        rejectedCandidates.push({
          skillSlot: slot,
          skillId: skillRef.skillId ?? null,
          skillName: skillRef.definition?.skillName ?? null,
          reasonCode: 'SKILL_NOT_OWNED_OR_MISSING',
          reason: skillRef.missingReason ?? 'Skill missing or not owned.',
        });
      }
      continue;
    }

    const skill = skillRef.definition;

    // Authoritative cooldown gate (read-only)
    if (slot !== 'basicAttack') {
      const remCd = selectRemainingCooldownMs(session, caster.battleUnitId, skill.skillId);
      if (remCd > 0) {
        rejectedCandidates.push({
          skillSlot: slot,
          skillId: skill.skillId,
          skillName: skill.skillName,
          reasonCode: 'ON_COOLDOWN',
          reason: `On cooldown (${Math.ceil(remCd / 1000)}s remaining).`,
        });
        continue;
      }
      if (isUnitSilenced(caster)) {
        rejectedCandidates.push({
          skillSlot: slot,
          skillId: skill.skillId,
          skillName: skill.skillName,
          reasonCode: 'CASTER_SILENCED',
          reason: 'Caster is silenced.',
        });
        continue;
      }
    }

    // Authoritative eligibility check via Skill Execution Service
    const elig = evaluateSkillExecutionEligibility(session, caster.battleUnitId, slot, {
      resolvedSkillOverride: options?.executionOptions?.resolvedSkillOverride,
    });
    if (!elig.eligible) {
      rejectedCandidates.push({
        skillSlot: slot,
        skillId: skill.skillId,
        skillName: skill.skillName,
        reasonCode: elig.rejectionCode ?? 'UNSUPPORTED_EFFECTS',
        reason: elig.rejectionReasons.join(' | ') || 'Rejected by skill eligibility rules.',
      });
      continue;
    }

    const categories = classifySkillCategories(slot, skill);
    const hasRevive = skill.effects.some((e) => e.effectType === 'SELF_REVIVE');
    const isPureSupport = isSkillPureSupport(skill);

    // Determine legal target evaluation modes strictly honoring resolver constraints
    if (slot === 'basicAttack') {
      // Preserve authentic weighted-dynamic / taunt targeting for basic attacks
      const evalEnemies = activeTauntTargetId
        ? livingEnemies.filter((e) => e.battleUnitId === activeTauntTargetId)
        : livingEnemies;
      if (evalEnemies.length === 0) {
        rejectedCandidates.push({
          skillSlot: slot,
          skillId: skill.skillId,
          skillName: skill.skillName,
          reasonCode: 'NO_LEGAL_TARGET',
          reason: 'No living enemy target available.',
        });
        continue;
      }
      const scored = scoreCandidate({
        session,
        caster,
        slot,
        skill,
        categories,
        evalEnemyTargets: evalEnemies,
        evalAllyTargets: [],
        alliedDefeatedTargets: [],
        weights,
        difficulty,
      });
      candidates.push({
        casterBattleUnitId: caster.battleUnitId,
        skillSlot: slot,
        skillId: skill.skillId,
        skillName: skill.skillName,
        categories,
        targetBattleUnitId: undefined,
        targetLabel: activeTauntTargetId
          ? `TAUNT:${getCombatUnitById(session, activeTauntTargetId)?.slotId ?? activeTauntTargetId}`
          : 'RESOLVER',
        preservesResolverTargeting: true,
        score: scored.score,
        breakdown: scored.breakdown,
        reason: scored.reason,
      });
      continue;
    }

    // Active / Ultimate target generation
    const targetType = skill.targetType;
    const isSelf = targetType === 'SELF';
    const isAllAllies = targetType === 'ALL_ALLIES';
    const isSelectableAlly = SELECTABLE_ALLY_TARGET_TYPES.has(targetType);
    const isSelectableEnemy = SELECTABLE_ENEMY_TARGET_TYPES.has(targetType) && !isPureSupport;
    const isForcedEnemy = NON_SELECTABLE_FORCED_ENEMY_TARGET_TYPES.has(targetType);

    if (hasRevive && defeatedAllies.length === 0) {
      rejectedCandidates.push({
        skillSlot: slot,
        skillId: skill.skillId,
        skillName: skill.skillName,
        reasonCode: 'NO_LEGAL_TARGET',
        reason: 'No eligible defeated ally for revival.',
      });
      continue;
    }

    if (isSelf || isAllAllies) {
      const allyPool = isSelf ? [caster] : livingAllies;
      if (allyPool.length === 0) {
        rejectedCandidates.push({
          skillSlot: slot,
          skillId: skill.skillId,
          skillName: skill.skillName,
          reasonCode: 'NO_LEGAL_TARGET',
          reason: 'No living allied targets available.',
        });
        continue;
      }
      const scored = scoreCandidate({
        session,
        caster,
        slot,
        skill,
        categories,
        evalEnemyTargets: [],
        evalAllyTargets: allyPool,
        alliedDefeatedTargets: defeatedAllies,
        weights,
        difficulty,
      });
      candidates.push({
        casterBattleUnitId: caster.battleUnitId,
        skillSlot: slot,
        skillId: skill.skillId,
        skillName: skill.skillName,
        categories,
        targetBattleUnitId: isSelf ? caster.battleUnitId : undefined,
        targetLabel: isSelf ? caster.slotId : 'ALL_ALLIES',
        preservesResolverTargeting: !isSelf,
        score: scored.score,
        breakdown: scored.breakdown,
        reason: scored.reason,
      });
    } else if (isSelectableAlly || isPureSupport) {
      if (livingAllies.length === 0) {
        rejectedCandidates.push({
          skillSlot: slot,
          skillId: skill.skillId,
          skillName: skill.skillName,
          reasonCode: 'NO_LEGAL_TARGET',
          reason: 'No living allied targets available.',
        });
        continue;
      }
      for (const ally of livingAllies) {
        const scored = scoreCandidate({
          session,
          caster,
          slot,
          skill,
          categories,
          evalEnemyTargets: [],
          evalAllyTargets: [ally],
          alliedDefeatedTargets: defeatedAllies,
          weights,
          difficulty,
        });
        candidates.push({
          casterBattleUnitId: caster.battleUnitId,
          skillSlot: slot,
          skillId: skill.skillId,
          skillName: skill.skillName,
          categories,
          targetBattleUnitId: ally.battleUnitId,
          targetLabel: ally.slotId,
          preservesResolverTargeting: false,
          score: scored.score,
          breakdown: scored.breakdown,
          reason: scored.reason,
        });
      }
    } else if (isForcedEnemy) {
      if (livingEnemies.length === 0) {
        rejectedCandidates.push({
          skillSlot: slot,
          skillId: skill.skillId,
          skillName: skill.skillName,
          reasonCode: 'NO_LEGAL_TARGET',
          reason: 'No living enemy targets available.',
        });
        continue;
      }
      const scored = scoreCandidate({
        session,
        caster,
        slot,
        skill,
        categories,
        evalEnemyTargets:
          targetType === 'ALL_ENEMIES' ||
          targetType === 'ALL_OTHER_ENEMIES' ||
          targetType === 'MULTIPLE_ENEMIES'
            ? livingEnemies
            : activeTauntTargetId
              ? livingEnemies.filter((e) => e.battleUnitId === activeTauntTargetId)
              : livingEnemies,
        evalAllyTargets: livingAllies,
        alliedDefeatedTargets: defeatedAllies,
        weights,
        difficulty,
      });
      candidates.push({
        casterBattleUnitId: caster.battleUnitId,
        skillSlot: slot,
        skillId: skill.skillId,
        skillName: skill.skillName,
        categories,
        targetBattleUnitId: undefined, // Preserve original forced/random/AoE rule
        targetLabel: targetType,
        preservesResolverTargeting: true,
        score: scored.score,
        breakdown: scored.breakdown,
        reason: scored.reason,
      });
    } else if (isSelectableEnemy) {
      // Strictly honor TAUNT override when evaluating single-target enemy candidates
      const legalEnemies = activeTauntTargetId
        ? livingEnemies.filter((e) => e.battleUnitId === activeTauntTargetId)
        : livingEnemies;
      if (legalEnemies.length === 0) {
        rejectedCandidates.push({
          skillSlot: slot,
          skillId: skill.skillId,
          skillName: skill.skillName,
          reasonCode: 'NO_LEGAL_TARGET',
          reason: 'No legal living enemy target available.',
        });
        continue;
      }
      for (const enemy of legalEnemies) {
        const scored = scoreCandidate({
          session,
          caster,
          slot,
          skill,
          categories,
          evalEnemyTargets: [enemy],
          evalAllyTargets: livingAllies,
          alliedDefeatedTargets: defeatedAllies,
          weights,
          difficulty,
        });
        candidates.push({
          casterBattleUnitId: caster.battleUnitId,
          skillSlot: slot,
          skillId: skill.skillId,
          skillName: skill.skillName,
          categories,
          targetBattleUnitId: enemy.battleUnitId,
          targetLabel: activeTauntTargetId ? `TAUNT:${enemy.slotId}` : enemy.slotId,
          preservesResolverTargeting: false,
          score: scored.score,
          breakdown: scored.breakdown,
          reason: scored.reason,
        });
      }
    } else {
      // Fallback: preserve original resolver targeting for any other authored targetType
      if (livingEnemies.length === 0 && livingAllies.length === 0) {
        rejectedCandidates.push({
          skillSlot: slot,
          skillId: skill.skillId,
          skillName: skill.skillName,
          reasonCode: 'NO_LEGAL_TARGET',
          reason: 'No legal targets available.',
        });
        continue;
      }
      const scored = scoreCandidate({
        session,
        caster,
        slot,
        skill,
        categories,
        evalEnemyTargets: livingEnemies,
        evalAllyTargets: livingAllies,
        alliedDefeatedTargets: defeatedAllies,
        weights,
        difficulty,
      });
      candidates.push({
        casterBattleUnitId: caster.battleUnitId,
        skillSlot: slot,
        skillId: skill.skillId,
        skillName: skill.skillName,
        categories,
        targetBattleUnitId: undefined,
        targetLabel: 'RESOLVER',
        preservesResolverTargeting: true,
        score: scored.score,
        breakdown: scored.breakdown,
        reason: scored.reason,
      });
    }
  }

  candidates.sort(compareCandidatesDeterministically);
  const selected = candidates[0] ?? null;

  return {
    ...baseResult,
    selected,
    rankedCandidates: candidates,
    rejectedCandidates,
    activeTauntTargetId,
    fallbackReason:
      selected === null
        ? 'NO_LEGAL_CANDIDATES'
        : selected.skillSlot === 'basicAttack' &&
            candidates.every((c) => c.skillSlot === 'basicAttack')
          ? 'NO_USABLE_SPECIAL_SKILL'
          : null,
  };
}

/**
 * Phase 04.6 Enemy AI controller delegating directly to the shared Utility AI core.
 * Preserves unit/encounter personality overrides and enemy difficulty settings.
 */
export function evaluateEnemyAiDecision(
  session: CombatSession,
  enemyBattleUnitId: string,
  options?: AiDecisionOptions
): AiDecisionResult {
  const caster = getCombatUnitById(session, enemyBattleUnitId);
  if (caster && caster.side !== 'enemy') {
    return {
      casterBattleUnitId: caster.battleUnitId,
      casterDisplayName: caster.displayName,
      casterSide: caster.side,
      personality: resolveAiPersonalityForUnit(caster, options?.personality),
      difficulty: options?.difficulty ?? 'NORMAL',
      simulationTimeMs: session.simulationTimeMs,
      selected: null,
      rankedCandidates: [],
      rejectedCandidates: [],
      activeTauntTargetId: null,
      fallbackReason: 'SIDE_MISMATCH',
    };
  }
  return evaluateUnitAiDecision(session, enemyBattleUnitId, options);
}

export interface PlayerAutoDecisionOptions {
  readonly profile?: PlayerAutoProfileId;
  readonly executionOptions?: SkillExecutionOptions;
}

/**
 * Phase 04.7-B Player Auto Battle controller delegating directly to the shared
 * Phase 04.6 Utility AI core without duplicating scoring, eligibility, or targeting.
 *
 * Strict guardrails:
 *  - Controls player-side units ONLY.
 *  - Requires authoritative `session.battleControlMode === 'AUTO'`.
 *  - Respects ALL pending manual reservations (never fires when queue is non-empty).
 *  - Uses the BALANCED profile by default.
 */
export function evaluatePlayerAutoDecision(
  session: CombatSession,
  playerBattleUnitId: string,
  options?: PlayerAutoDecisionOptions
): AiDecisionResult {
  const caster = getCombatUnitById(session, playerBattleUnitId);
  const personality = resolvePlayerAutoPersonality(
    options?.profile ?? DEFAULT_PLAYER_AUTO_PROFILE
  );
  const baseRejected = {
    casterBattleUnitId: caster?.battleUnitId ?? playerBattleUnitId,
    casterDisplayName: caster?.displayName ?? playerBattleUnitId,
    casterSide: caster?.side ?? ('player' as const),
    personality,
    difficulty: 'NORMAL' as AiDifficultyProfileId,
    simulationTimeMs: session.simulationTimeMs,
    selected: null,
    rankedCandidates: [] as readonly AiDecisionCandidate[],
    rejectedCandidates: [] as readonly AiRejectedCandidate[],
    activeTauntTargetId: null,
  };

  if (!caster) {
    return { ...baseRejected, fallbackReason: 'CASTER_NOT_FOUND' };
  }
  if (caster.side !== 'player') {
    return { ...baseRejected, fallbackReason: 'SIDE_MISMATCH' };
  }
  if (session.battleControlMode !== 'AUTO') {
    return { ...baseRejected, fallbackReason: 'AUTO_DISABLED' };
  }
  if ((session.skillReservations?.length ?? 0) > 0) {
    return { ...baseRejected, fallbackReason: 'MANUAL_RESERVATION_PENDING' };
  }

  return evaluateUnitAiDecision(session, playerBattleUnitId, {
    personality,
    difficulty: 'NORMAL',
    executionOptions: options?.executionOptions,
  });
}

/**
 * Formats a compact, bounded dev-only decision trace entry (zero full combat snapshot storage).
 */
export function buildAiDecisionTraceEntry(
  sessionId: string,
  traceSequence: number,
  decision: AiDecisionResult,
  committedActionId: string | null,
  fallbackReason?: string | null,
  controller?: 'ENEMY_AI' | 'PLAYER_AUTO'
): AiDecisionTraceEntry {
  const resolvedController =
    controller ?? (decision.casterSide === 'player' ? 'PLAYER_AUTO' : 'ENEMY_AI');
  return {
    traceId: `${sessionId}_ai_${String(traceSequence).padStart(4, '0')}`,
    sessionId,
    timestampMs: decision.simulationTimeMs,
    enemyBattleUnitId: decision.casterBattleUnitId,
    enemyDisplayName: decision.casterDisplayName,
    casterSide: decision.casterSide,
    controller: resolvedController,
    personality: decision.personality,
    difficulty: decision.difficulty,
    candidates: decision.rankedCandidates.slice(0, 8).map((c) => ({
      skillSlot: c.skillSlot,
      skillId: c.skillId,
      skillName: c.skillName,
      targetBattleUnitId: c.targetBattleUnitId ?? null,
      targetLabel: c.targetLabel,
      score: c.score,
    })),
    rejected: decision.rejectedCandidates.slice(0, 8),
    selectedSkillId: decision.selected?.skillId ?? null,
    selectedSkillSlot: decision.selected?.skillSlot ?? null,
    selectedTargetId: decision.selected?.targetBattleUnitId ?? null,
    selectedScore: decision.selected?.score ?? null,
    committedActionId,
    fallbackReason: fallbackReason ?? decision.fallbackReason,
  };
}
