/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.3.3-A Centralized Advanced Target Resolver
 *
 * Single authoritative, pure, side-effect-free target selection engine.
 * Implements the approved 10-step resolution priority:
 *   01. Valid Target Filter
 *   02. Skill Target Side and Strict Scope
 *   03. Skill Target Count
 *   04. Taunt Override (Latest Valid Taunt Wins)
 *   05. Focus Target Override
 *   06. Explicit Special Target Rule
 *   07. Applicable Future Equipment Rule
 *   08. Effective Target Weight (positionWeight * aggroMultiplier * optional markMultiplier)
 *   09. Weighted Random Selection (seeded, without replacement for multi-target)
 *   10. Target Lock (via LockedActionTargets stored on ActiveCombatAction)
 *
 * Does NOT apply damage, modify HP, execute skills, create statuses,
 * modify equipment, or mutate permanent Rider/Skill/Save data.
 * Never calls unseeded Math.random().
 */

import type { CombatRandomSource } from '../damage/damageTypes';
import {
  STABLE_POSITION_ORDER,
  TARGETING_CONFIG,
  createStatefulSeededRng,
  deriveTargetingStreamSeed,
  getBasePositionWeight,
  isValidPosition,
  isValidRandomUnitValue,
  isValidTargetWeight,
} from './targetingConfig';
import type { TargetingPosition } from './targetingConfig';
import type {
  AggroModifierReference,
  EquipmentTargetingRuleModifier,
  FocusTargetReference,
  LockedTargetHitValidation,
  ReadonlyTargetingCombatState,
  SplashTargetResolutionResult,
  TargetCandidateInspection,
  TargetMarkReference,
  TargetOverrideSource,
  TargetResolutionRequest,
  TargetResolutionResult,
  TargetRule,
  TargetScope,
  TargetingConfig,
  TargetingUnitSnapshot,
  TauntTargetingReference,
} from './targetingTypes';
import { DEFAULT_BASIC_ATTACK_TARGETING_CONFIG } from './targetingTypes';

// =============================================================================
// INTERNAL HELPERS
// =============================================================================

function hashStringToUint32(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1;
}

function positionSortRank(position: string): number {
  const idx = STABLE_POSITION_ORDER.indexOf(position as TargetingPosition);
  return idx === -1 ? STABLE_POSITION_ORDER.length : idx;
}

function compareUnitsDeterministically(
  a: TargetingUnitSnapshot,
  b: TargetingUnitSnapshot
): number {
  const posDelta = positionSortRank(a.position) - positionSortRank(b.position);
  if (posDelta !== 0) return posDelta;
  return a.battleUnitId.localeCompare(b.battleUnitId);
}

function getAllUnits(state: ReadonlyTargetingCombatState): TargetingUnitSnapshot[] {
  return [...state.playerUnits, ...state.enemyUnits];
}

function findUnitById(
  state: ReadonlyTargetingCombatState,
  battleUnitId: string
): TargetingUnitSnapshot | null {
  return (
    state.playerUnits.find((u) => u.battleUnitId === battleUnitId) ??
    state.enemyUnits.find((u) => u.battleUnitId === battleUnitId) ??
    null
  );
}

function isUnitAlive(unit: TargetingUnitSnapshot): boolean {
  return (
    !unit.disposed &&
    unit.lifeState === 'alive' &&
    Number.isFinite(unit.maxHp) &&
    unit.maxHp > 0 &&
    Number.isFinite(unit.currentHp) &&
    unit.currentHp > 0
  );
}

function matchesScope(unit: TargetingUnitSnapshot, scope: TargetScope): boolean {
  if (scope === 'any') return true;
  if (scope === 'front') return unit.position === 'front';
  if (scope === 'rear') return unit.position === 'rearUpper' || unit.position === 'rearLower';
  return false;
}

function validateTargetCount(
  targetCount: TargetingConfig['targetCount']
): { valid: true; count: number | 'all' } | { valid: false; detail: string } {
  if (targetCount === 'all') {
    return { valid: true, count: 'all' };
  }
  if (
    typeof targetCount !== 'number' ||
    !Number.isFinite(targetCount) ||
    !Number.isInteger(targetCount) ||
    targetCount <= 0
  ) {
    return {
      valid: false,
      detail: `Invalid targetCount (${String(targetCount)}). Expected positive integer or "all".`,
    };
  }
  return { valid: true, count: targetCount };
}

/**
 * Resolves the combined incoming Aggro multiplier for a single unit.
 * Production default (no modifiers): 1.0.
 * Class-based aggro is strictly disabled (classId is never read).
 */
export function resolveAggroMultiplier(
  battleUnitId: string,
  modifiers?: readonly AggroModifierReference[]
): { valid: true; multiplier: number } | { valid: false; detail: string } {
  if (!modifiers || modifiers.length === 0) {
    return { valid: true, multiplier: TARGETING_CONFIG.defaultAggroMultiplier };
  }

  let additiveBonus = 0;
  let multiplicativeFactor = 1.0;

  for (const mod of modifiers) {
    if (mod.targetBattleUnitId !== battleUnitId) continue;
    if (typeof mod.value !== 'number' || !Number.isFinite(mod.value)) {
      return {
        valid: false,
        detail: `Non-finite aggro modifier value from "${mod.sourceId}" for unit "${battleUnitId}".`,
      };
    }
    if (mod.kind === 'bonus_percent') {
      additiveBonus += mod.value;
    } else if (mod.kind === 'multiplier') {
      if (mod.value < 0) {
        return {
          valid: false,
          detail: `Negative aggro multiplier (${mod.value}) from "${mod.sourceId}" for unit "${battleUnitId}".`,
        };
      }
      multiplicativeFactor *= mod.value;
    }
  }

  const combined = Math.max(0, 1 + additiveBonus) * multiplicativeFactor;
  if (!isValidTargetWeight(combined)) {
    return {
      valid: false,
      detail: `Resolved aggro multiplier (${combined}) is invalid for unit "${battleUnitId}".`,
    };
  }
  return { valid: true, multiplier: combined };
}

/**
 * Resolves Target Mark metadata for a unit.
 * Distinct from Taunt and Focus Target — does NOT force targeting.
 */
function resolveMarkInfo(
  battleUnitId: string,
  combatSessionId: string,
  markRefs?: readonly TargetMarkReference[],
  applyMarkWeightMultiplier = false
): { valid: true; isMarked: boolean; multiplier: number } | { valid: false; detail: string } {
  if (!markRefs || markRefs.length === 0) {
    return { valid: true, isMarked: false, multiplier: TARGETING_CONFIG.defaultMarkWeightMultiplier };
  }

  let isMarked = false;
  let multiplier = TARGETING_CONFIG.defaultMarkWeightMultiplier;

  for (const ref of markRefs) {
    if (ref.markedBattleUnitId !== battleUnitId) continue;
    if (ref.isValid === false) continue;
    if (ref.combatSessionId && ref.combatSessionId !== combatSessionId) continue;
    isMarked = true;
    if (applyMarkWeightMultiplier && ref.weightMultiplier !== undefined) {
      if (!isValidTargetWeight(ref.weightMultiplier)) {
        return {
          valid: false,
          detail: `Invalid Target Mark weightMultiplier (${ref.weightMultiplier}) on "${battleUnitId}".`,
        };
      }
      multiplier *= ref.weightMultiplier;
    }
  }

  return { valid: true, isMarked, multiplier };
}

/**
 * Calculates effective target weight from position + aggro + optional mark multiplier.
 * Strictly validates against negative, NaN, and Infinity weights.
 */
export function calculateEffectiveTargetWeight(params: {
  position: TargetingPosition | string;
  positionWeightOverrides?: Readonly<Partial<Record<TargetingPosition, number>>>;
  aggroMultiplier?: number;
  markMultiplier?: number;
}): { valid: true; baseWeight: number; effectiveWeight: number } | { valid: false; detail: string } {
  const baseWeight = getBasePositionWeight(params.position, params.positionWeightOverrides);
  if (baseWeight === null) {
    return {
      valid: false,
      detail: `Invalid position or base weight for position "${String(params.position)}".`,
    };
  }

  const aggro = params.aggroMultiplier ?? TARGETING_CONFIG.defaultAggroMultiplier;
  if (!isValidTargetWeight(aggro)) {
    return {
      valid: false,
      detail: `Invalid aggroMultiplier (${String(aggro)}).`,
    };
  }

  const mark = params.markMultiplier ?? TARGETING_CONFIG.defaultMarkWeightMultiplier;
  if (!isValidTargetWeight(mark)) {
    return {
      valid: false,
      detail: `Invalid markMultiplier (${String(mark)}).`,
    };
  }

  const effectiveWeight = baseWeight * aggro * mark;
  if (!isValidTargetWeight(effectiveWeight)) {
    return {
      valid: false,
      detail: `Invalid effectiveTargetWeight (${String(effectiveWeight)}).`,
    };
  }

  return { valid: true, baseWeight, effectiveWeight };
}

// =============================================================================
// WEIGHTED RANDOM SELECTION (SEEDED, FLOATING-POINT SAFE)
// =============================================================================

export interface WeightedCandidateEntry {
  readonly battleUnitId: string;
  readonly effectiveWeight: number;
}

export interface WeightedSelectOutcome<T extends WeightedCandidateEntry> {
  readonly ok: boolean;
  readonly selected: T | null;
  readonly failureReason?: 'NO_CANDIDATES' | 'INVALID_WEIGHT' | 'ALL_WEIGHTS_ZERO' | 'INVALID_RNG_VALUE';
  readonly usedZeroWeightUniformFallback?: boolean;
  readonly consumedRngRolls: number;
}

/**
 * Selects one candidate using weighted random sampling with strict validation
 * and floating-point boundary handling.
 * Never calls unseeded Math.random().
 */
export function selectWeightedTarget<T extends WeightedCandidateEntry>(
  candidates: readonly T[],
  rng: CombatRandomSource,
  options?: { allowZeroWeightUniformFallback?: boolean }
): WeightedSelectOutcome<T> {
  if (!candidates || candidates.length === 0) {
    return { ok: false, selected: null, failureReason: 'NO_CANDIDATES', consumedRngRolls: 0 };
  }

  let totalWeight = 0;
  for (const candidate of candidates) {
    if (!candidate.battleUnitId || typeof candidate.battleUnitId !== 'string') {
      return { ok: false, selected: null, failureReason: 'INVALID_WEIGHT', consumedRngRolls: 0 };
    }
    if (!isValidTargetWeight(candidate.effectiveWeight)) {
      return { ok: false, selected: null, failureReason: 'INVALID_WEIGHT', consumedRngRolls: 0 };
    }
    totalWeight += candidate.effectiveWeight;
  }

  if (!Number.isFinite(totalWeight)) {
    return { ok: false, selected: null, failureReason: 'INVALID_WEIGHT', consumedRngRolls: 0 };
  }

  if (totalWeight <= 0) {
    if (!options?.allowZeroWeightUniformFallback) {
      return { ok: false, selected: null, failureReason: 'ALL_WEIGHTS_ZERO', consumedRngRolls: 0 };
    }
    const uniformRoll = rng.next();
    if (!isValidRandomUnitValue(uniformRoll)) {
      return { ok: false, selected: null, failureReason: 'INVALID_RNG_VALUE', consumedRngRolls: 1 };
    }
    const idx = Math.min(candidates.length - 1, Math.floor(uniformRoll * candidates.length));
    return {
      ok: true,
      selected: candidates[idx],
      usedZeroWeightUniformFallback: true,
      consumedRngRolls: 1,
    };
  }

  const rawRoll = rng.next();
  if (!isValidRandomUnitValue(rawRoll)) {
    return { ok: false, selected: null, failureReason: 'INVALID_RNG_VALUE', consumedRngRolls: 1 };
  }

  // Only consider positive-weight candidates for the weighted draw
  let remaining = rawRoll * totalWeight;
  let lastPositive: T | null = null;
  for (const candidate of candidates) {
    if (candidate.effectiveWeight <= 0) continue;
    lastPositive = candidate;
    remaining -= candidate.effectiveWeight;
    if (remaining < 0) {
      return { ok: true, selected: candidate, consumedRngRolls: 1 };
    }
  }

  // Floating-point boundary guard: return last strictly positive candidate
  return {
    ok: lastPositive !== null,
    selected: lastPositive,
    failureReason: lastPositive ? undefined : 'ALL_WEIGHTS_ZERO',
    consumedRngRolls: 1,
  };
}

// =============================================================================
// DYNAMIC PROBABILITY CALCULATORS (READ-ONLY — NEVER CONSUME RNG)
// =============================================================================

/**
 * Computes exact theoretical first-selection probability for each candidate
 * given the effective weights and optional forced override.
 */
export function computeFirstSelectionProbabilities(
  candidates: readonly WeightedCandidateEntry[],
  options?: {
    forcedTargetId?: string | null;
    pureRandom?: boolean;
    allowZeroWeightUniformFallback?: boolean;
  }
): Map<string, number> {
  const result = new Map<string, number>();
  if (candidates.length === 0) return result;

  if (options?.forcedTargetId && candidates.some((c) => c.battleUnitId === options.forcedTargetId)) {
    for (const c of candidates) {
      result.set(c.battleUnitId, c.battleUnitId === options.forcedTargetId ? 1 : 0);
    }
    return result;
  }

  if (options?.pureRandom) {
    const p = 1 / candidates.length;
    for (const c of candidates) result.set(c.battleUnitId, p);
    return result;
  }

  const totalWeight = candidates.reduce((sum, c) => sum + Math.max(0, c.effectiveWeight), 0);
  if (totalWeight <= 0) {
    if (options?.allowZeroWeightUniformFallback !== false) {
      const p = 1 / candidates.length;
      for (const c of candidates) result.set(c.battleUnitId, p);
    } else {
      for (const c of candidates) result.set(c.battleUnitId, 0);
    }
    return result;
  }

  for (const c of candidates) {
    result.set(c.battleUnitId, Math.max(0, c.effectiveWeight) / totalWeight);
  }
  return result;
}

/**
 * Computes exact analytical inclusion probability for each candidate being
 * included ANYWHERE in a `targetCount` selection without replacement.
 *
 * Example (300/100/100, targetCount = 2):
 *   First-selection: Front 60% / Rear Upper 20% / Rear Lower 20%
 *   Inclusion:       Front 90% / Rear Upper 55% / Rear Lower 55%
 */
export function computeExactInclusionProbabilities(
  candidates: readonly WeightedCandidateEntry[],
  targetCount: number | 'all',
  options?: {
    forcedTargetId?: string | null;
    pureRandom?: boolean;
    allowZeroWeightUniformFallback?: boolean;
  }
): Map<string, number> {
  const inclusion = new Map<string, number>();
  for (const c of candidates) inclusion.set(c.battleUnitId, 0);
  if (candidates.length === 0) return inclusion;

  if (targetCount === 'all' || targetCount >= candidates.length) {
    // Wait: if zero-weight fallback disabled and all weights zero, inclusion stays 0
    if (
      targetCount !== 'all' &&
      !options?.pureRandom &&
      !options?.forcedTargetId &&
      options?.allowZeroWeightUniformFallback === false &&
      candidates.reduce((sum, c) => sum + Math.max(0, c.effectiveWeight), 0) <= 0
    ) {
      return inclusion;
    }
    for (const c of candidates) inclusion.set(c.battleUnitId, 1);
    return inclusion;
  }

  if (targetCount <= 0) return inclusion;

  const visit = (
    pool: readonly WeightedCandidateEntry[],
    remainingPicks: number,
    pathProb: number,
    forcedId: string | null | undefined
  ): void => {
    if (remainingPicks <= 0 || pool.length === 0 || pathProb <= 0) return;
    const stepProbs = computeFirstSelectionProbabilities(pool, {
      forcedTargetId: forcedId,
      pureRandom: options?.pureRandom,
      allowZeroWeightUniformFallback: options?.allowZeroWeightUniformFallback,
    });
    for (let i = 0; i < pool.length; i += 1) {
      const picked = pool[i];
      const p = stepProbs.get(picked.battleUnitId) ?? 0;
      if (p <= 0) continue;
      const branchProb = pathProb * p;
      inclusion.set(picked.battleUnitId, (inclusion.get(picked.battleUnitId) ?? 0) + branchProb);
      if (remainingPicks > 1) {
        const nextPool = pool.slice(0, i).concat(pool.slice(i + 1));
        visit(nextPool, remainingPicks - 1, branchProb, null);
      }
    }
  };

  visit(candidates, targetCount, 1, options?.forcedTargetId ?? null);
  return inclusion;
}

// =============================================================================
// TAUNT & FOCUS OVERRIDE EXTRACTION
// =============================================================================

function collectTauntReferences(
  actor: TargetingUnitSnapshot,
  request: TargetResolutionRequest
): TauntTargetingReference[] {
  if (request.tauntReferences) {
    return request.tauntReferences.filter(
      (r) => r.affectedBattleUnitId === actor.battleUnitId
    );
  }
  const refs: TauntTargetingReference[] = [];
  if (actor.statusEffects) {
    for (const eff of actor.statusEffects) {
      if (eff.statusId !== 'TAUNT' || !eff.sourceBattleUnitId) continue;
      const appliedAtMs =
        typeof eff.metadata?.appliedAtMs === 'number' ? eff.metadata.appliedAtMs : 0;
      const applicationSequence =
        typeof eff.metadata?.applicationSequence === 'number'
          ? eff.metadata.applicationSequence
          : 0;
      refs.push({
        statusInstanceId: eff.instanceId,
        affectedBattleUnitId: actor.battleUnitId,
        sourceBattleUnitId: eff.sourceBattleUnitId,
        appliedAtMs,
        applicationSequence,
        isValid: eff.metadata?.isValid === false ? false : true,
        combatSessionId:
          typeof eff.metadata?.combatSessionId === 'string'
            ? eff.metadata.combatSessionId
            : request.combatSessionId,
      });
    }
  }
  return refs;
}

/**
 * Provisional Latest Valid Taunt Wins rule:
 *   1) Most recent appliedAtMs descending
 *   2) Higher applicationSequence descending
 *   3) Stable statusInstanceId ascending
 */
function resolveLatestValidTaunt(
  actor: TargetingUnitSnapshot,
  eligibleIds: Set<string>,
  request: TargetResolutionRequest
): TauntTargetingReference | null {
  const refs = collectTauntReferences(actor, request);
  if (refs.length === 0) return null;

  const sorted = [...refs].sort((a, b) => {
    if (a.appliedAtMs !== b.appliedAtMs) return b.appliedAtMs - a.appliedAtMs;
    if (a.applicationSequence !== b.applicationSequence) {
      return b.applicationSequence - a.applicationSequence;
    }
    return a.statusInstanceId.localeCompare(b.statusInstanceId);
  });

  for (const ref of sorted) {
    if (ref.isValid === false) continue;
    if (ref.combatSessionId && ref.combatSessionId !== request.combatSessionId) continue;
    if (!eligibleIds.has(ref.sourceBattleUnitId)) continue;
    const sourceUnit = findUnitById(request.combatState, ref.sourceBattleUnitId);
    if (!sourceUnit || !isUnitAlive(sourceUnit) || sourceUnit.side === actor.side) continue;
    if (sourceUnit.combatSessionId && sourceUnit.combatSessionId !== request.combatSessionId) {
      continue;
    }
    return ref;
  }

  return null;
}

function resolveValidFocusTarget(
  actor: TargetingUnitSnapshot,
  eligibleIds: Set<string>,
  request: TargetResolutionRequest
): FocusTargetReference | null {
  const refs = request.focusTargetReferences;
  if (!refs || refs.length === 0) return null;

  for (const ref of refs) {
    if (ref.affectedBattleUnitId !== actor.battleUnitId) continue;
    if (ref.isValid === false) continue;
    if (ref.combatSessionId && ref.combatSessionId !== request.combatSessionId) continue;
    if (!eligibleIds.has(ref.focusedBattleUnitId)) continue;
    const targetUnit = findUnitById(request.combatState, ref.focusedBattleUnitId);
    if (!targetUnit || !isUnitAlive(targetUnit) || targetUnit.side === actor.side) continue;
    if (targetUnit.combatSessionId && targetUnit.combatSessionId !== request.combatSessionId) {
      continue;
    }
    return ref;
  }

  return null;
}

// =============================================================================
// SPECIAL TARGET RULE FILTERING
// =============================================================================

interface EvaluatedCandidate extends WeightedCandidateEntry {
  readonly unit: TargetingUnitSnapshot;
  readonly baseWeight: number;
  readonly aggroMultiplier: number;
  readonly markMultiplier: number;
  readonly isMarked: boolean;
}

function selectExtremeSubset(
  pool: readonly EvaluatedCandidate[],
  metric: (u: TargetingUnitSnapshot) => number,
  mode: 'max' | 'min'
): EvaluatedCandidate[] {
  if (pool.length === 0) return [];
  let best = metric(pool[0].unit);
  for (let i = 1; i < pool.length; i += 1) {
    const val = metric(pool[i].unit);
    if (mode === 'max' ? val > best : val < best) {
      best = val;
    }
  }
  const eps = TARGETING_CONFIG.tieEpsilon;
  return pool.filter((c) => Math.abs(metric(c.unit) - best) <= eps);
}

function narrowCandidatesByRule(
  pool: readonly EvaluatedCandidate[],
  rule: TargetRule
): { subset: EvaluatedCandidate[]; matchedRule: boolean; isPureRandom: boolean } {
  if (pool.length === 0) return { subset: [], matchedRule: false, isPureRandom: false };

  switch (rule) {
    case 'weighted_random':
      return { subset: [...pool], matchedRule: true, isPureRandom: false };
    case 'pure_random':
      return { subset: [...pool], matchedRule: true, isPureRandom: true };
    case 'highest_atk':
      return {
        subset: selectExtremeSubset(pool, (u) => u.effectiveStats.attack, 'max'),
        matchedRule: true,
        isPureRandom: false,
      };
    case 'highest_def':
      return {
        subset: selectExtremeSubset(pool, (u) => u.effectiveStats.defense, 'max'),
        matchedRule: true,
        isPureRandom: false,
      };
    case 'highest_spd':
      return {
        subset: selectExtremeSubset(pool, (u) => u.effectiveStats.speed, 'max'),
        matchedRule: true,
        isPureRandom: false,
      };
    case 'lowest_hp':
      return {
        subset: selectExtremeSubset(pool, (u) => u.currentHp, 'min'),
        matchedRule: true,
        isPureRandom: false,
      };
    case 'lowest_hp_ratio':
      return {
        subset: selectExtremeSubset(
          pool,
          (u) => (u.maxHp > 0 ? u.currentHp / u.maxHp : Number.POSITIVE_INFINITY),
          'min'
        ),
        matchedRule: true,
        isPureRandom: false,
      };
    case 'highest_max_hp':
      return {
        subset: selectExtremeSubset(pool, (u) => u.maxHp, 'max'),
        matchedRule: true,
        isPureRandom: false,
      };
    case 'marked_target': {
      const marked = pool.filter((c) => c.isMarked);
      return {
        subset: marked,
        matchedRule: marked.length > 0,
        isPureRandom: false,
      };
    }
    case 'front_priority': {
      const front = pool.filter((c) => c.unit.position === 'front');
      return {
        subset: front,
        matchedRule: front.length > 0,
        isPureRandom: false,
      };
    }
    case 'rear_priority': {
      const rear = pool.filter(
        (c) => c.unit.position === 'rearUpper' || c.unit.position === 'rearLower'
      );
      return {
        subset: rear,
        matchedRule: rear.length > 0,
        isPureRandom: false,
      };
    }
  }
}

function makeFailure(
  reason: TargetResolutionResult['failureReason'],
  detail: string,
  appliedTargetRule: string,
  candidates: readonly TargetCandidateInspection[] = [],
  consumedRngRolls = 0,
  fallbackUsed = false
): TargetResolutionResult {
  const eligible = candidates.filter((c) => c.eligible);
  return {
    success: false,
    primaryTargetId: null,
    targetIds: [],
    appliedTargetRule,
    fallbackUsed,
    failureReason: reason,
    failureDetail: detail,
    candidateIds: eligible.map((c) => c.battleUnitId),
    candidateWeights: eligible.map((c) => c.effectiveWeight),
    candidates,
    consumedRngRolls,
  };
}

// =============================================================================
// MAIN CENTRALIZED TARGET RESOLVER
// =============================================================================

/**
 * Resolves one or more battle targets strictly following Phase 04.3.3-A rules.
 * Pure function — never mutates combat state, HP, RNG previews, or databases.
 */
export function resolveTarget(request: TargetResolutionRequest): TargetResolutionResult {
  const { combatSessionId, actorBattleUnitId, targetingConfig, combatState } = request;
  const equipmentMod: EquipmentTargetingRuleModifier | null =
    request.equipmentRuleModifier ?? null;

  // Step 01 — Validate Combat Session
  if (!combatSessionId || !combatState || combatState.sessionId !== combatSessionId) {
    return makeFailure(
      'INVALID_SESSION',
      `Combat session mismatch: expected "${combatSessionId}", got "${combatState?.sessionId ?? 'null'}".`,
      targetingConfig.targetRule
    );
  }
  if (combatState.phase === 'disposed') {
    return makeFailure(
      'SESSION_DISPOSED',
      `Combat session "${combatSessionId}" is disposed.`,
      targetingConfig.targetRule
    );
  }

  // Validate actor
  if (!actorBattleUnitId) {
    return makeFailure('INVALID_ACTOR', 'Missing actorBattleUnitId.', targetingConfig.targetRule);
  }
  const actor = findUnitById(combatState, actorBattleUnitId);
  if (!actor || (actor.combatSessionId && actor.combatSessionId !== combatSessionId)) {
    return makeFailure(
      'INVALID_ACTOR',
      `Actor "${actorBattleUnitId}" not found in session "${combatSessionId}".`,
      targetingConfig.targetRule
    );
  }
  if (!isUnitAlive(actor)) {
    return makeFailure(
      'ACTOR_INELIGIBLE',
      `Actor "${actorBattleUnitId}" is not alive or is disposed.`,
      targetingConfig.targetRule
    );
  }

  // Step 03 — Validate Target Count
  const countValidation = validateTargetCount(targetingConfig.targetCount);
  if (!countValidation.valid) {
    return makeFailure('INVALID_TARGET_COUNT', countValidation.detail, targetingConfig.targetRule);
  }

  // Effective rule & scope (equipment modifier applies only when allowed by §29 & §30)
  let effectiveRule: TargetRule = targetingConfig.targetRule;
  let effectiveScope: TargetScope = targetingConfig.targetScope;
  let effectiveScopeMode = targetingConfig.scopeMode;
  let ruleOverrideSource: TargetOverrideSource | undefined;
  let ruleOverrideDetail: string | undefined;

  if (equipmentMod && targetingConfig.targetSide === 'enemy') {
    const skillHasExplicitRule = targetingConfig.targetRule !== TARGETING_CONFIG.defaultTargetRule;
    if (
      equipmentMod.targetRule &&
      (!skillHasExplicitRule || equipmentMod.overrideExplicitSkillRule)
    ) {
      effectiveRule = equipmentMod.targetRule;
      ruleOverrideSource = 'EQUIPMENT_RULE';
      ruleOverrideDetail = equipmentMod.sourceId;
    }
    if (
      equipmentMod.targetScope &&
      equipmentMod.targetScope !== 'any' &&
      targetingConfig.scopeMode !== 'strict'
    ) {
      effectiveScope = equipmentMod.targetScope;
      effectiveScopeMode = equipmentMod.scopeMode ?? 'preferred';
    }
  }

  const excludedSet = new Set(targetingConfig.excludeBattleUnitIds ?? []);
  const allUnits = getAllUnits(combatState).sort(compareUnitsDeterministically);

  // Build candidate inspection & valid target pool
  const evaluatedPool: EvaluatedCandidate[] = [];
  const inspectedAll: TargetCandidateInspection[] = [];
  let weightValidationError: string | null = null;

  for (const unit of allUnits) {
    // Check base eligibility
    let eligible = true;
    let ineligibleReason: string | undefined;

    if (!unit.battleUnitId) {
      eligible = false;
      ineligibleReason = 'Invalid unit ID';
    } else if (unit.combatSessionId && unit.combatSessionId !== combatSessionId) {
      eligible = false;
      ineligibleReason = 'Wrong session';
    } else if (unit.disposed) {
      eligible = false;
      ineligibleReason = 'Disposed';
    } else if (!isValidPosition(unit.position)) {
      eligible = false;
      ineligibleReason = 'Invalid position';
    } else if (excludedSet.has(unit.battleUnitId)) {
      eligible = false;
      ineligibleReason = 'Excluded';
    } else if (!isUnitAlive(unit)) {
      eligible = false;
      ineligibleReason = 'Defeated';
    } else if (targetingConfig.targetSide === 'self') {
      if (unit.battleUnitId !== actor.battleUnitId) {
        eligible = false;
        ineligibleReason = 'Not self';
      }
    } else if (targetingConfig.targetSide === 'enemy') {
      if (unit.side === actor.side) {
        eligible = false;
        ineligibleReason = 'Allied unit';
      }
    } else if (targetingConfig.targetSide === 'ally') {
      if (unit.side !== actor.side) {
        eligible = false;
        ineligibleReason = 'Enemy unit';
      } else if (
        targetingConfig.includeSelfInAllyTarget === false &&
        unit.battleUnitId === actor.battleUnitId
      ) {
        eligible = false;
        ineligibleReason = 'Self excluded';
      }
    }

    // Step 02 — Enforce STRICT scope (never violated by overrides or fallback)
    if (eligible && effectiveScopeMode === 'strict' && !matchesScope(unit, effectiveScope)) {
      eligible = false;
      ineligibleReason = `Outside strict ${effectiveScope} scope`;
    }

    // Step 08 — Compute Effective Target Weight (independent of class!)
    const aggroRes = resolveAggroMultiplier(unit.battleUnitId, request.aggroModifiers);
    const markRes = resolveMarkInfo(
      unit.battleUnitId,
      combatSessionId,
      request.targetMarkReferences,
      request.applyMarkWeightMultiplier ?? false
    );

    if (!aggroRes.valid) {
      if (eligible) weightValidationError = aggroRes.detail;
      inspectedAll.push({
        battleUnitId: unit.battleUnitId,
        slotId: unit.slotId,
        displayName: unit.displayName ?? unit.slotId,
        side: unit.side,
        position: unit.position,
        lifeState: unit.lifeState,
        baseWeight: 0,
        aggroMultiplier: 0,
        markMultiplier: 1,
        effectiveWeight: 0,
        isMarked: false,
        eligible: false,
        ineligibleReason: aggroRes.detail,
        firstSelectionProbability: 0,
        inclusionProbability: 0,
      });
      continue;
    }

    if (!markRes.valid) {
      if (eligible) weightValidationError = markRes.detail;
      inspectedAll.push({
        battleUnitId: unit.battleUnitId,
        slotId: unit.slotId,
        displayName: unit.displayName ?? unit.slotId,
        side: unit.side,
        position: unit.position,
        lifeState: unit.lifeState,
        baseWeight: 0,
        aggroMultiplier: aggroRes.multiplier,
        markMultiplier: 0,
        effectiveWeight: 0,
        isMarked: false,
        eligible: false,
        ineligibleReason: markRes.detail,
        firstSelectionProbability: 0,
        inclusionProbability: 0,
      });
      continue;
    }

    const weightRes = calculateEffectiveTargetWeight({
      position: unit.position,
      positionWeightOverrides: targetingConfig.positionWeightOverrides,
      aggroMultiplier: aggroRes.multiplier,
      markMultiplier: markRes.multiplier,
    });

    if (!weightRes.valid) {
      if (eligible) weightValidationError = weightRes.detail;
      inspectedAll.push({
        battleUnitId: unit.battleUnitId,
        slotId: unit.slotId,
        displayName: unit.displayName ?? unit.slotId,
        side: unit.side,
        position: unit.position,
        lifeState: unit.lifeState,
        baseWeight: 0,
        aggroMultiplier: aggroRes.multiplier,
        markMultiplier: markRes.multiplier,
        effectiveWeight: 0,
        isMarked: markRes.isMarked,
        eligible: false,
        ineligibleReason: weightRes.detail,
        firstSelectionProbability: 0,
        inclusionProbability: 0,
      });
      continue;
    }

    inspectedAll.push({
      battleUnitId: unit.battleUnitId,
      slotId: unit.slotId,
      displayName: unit.displayName ?? unit.slotId,
      side: unit.side,
      position: unit.position,
      lifeState: unit.lifeState,
      baseWeight: weightRes.baseWeight,
      aggroMultiplier: aggroRes.multiplier,
      markMultiplier: markRes.multiplier,
      effectiveWeight: weightRes.effectiveWeight,
      isMarked: markRes.isMarked,
      eligible,
      ineligibleReason,
      firstSelectionProbability: 0,
      inclusionProbability: 0,
    });

    if (eligible) {
      evaluatedPool.push({
        unit,
        battleUnitId: unit.battleUnitId,
        baseWeight: weightRes.baseWeight,
        aggroMultiplier: aggroRes.multiplier,
        markMultiplier: markRes.multiplier,
        effectiveWeight: weightRes.effectiveWeight,
        isMarked: markRes.isMarked,
      });
    }
  }

  if (weightValidationError) {
    return makeFailure('INVALID_WEIGHT', weightValidationError, effectiveRule, inspectedAll);
  }

  if (evaluatedPool.length === 0) {
    return makeFailure(
      'NO_VALID_TARGETS',
      'No legally eligible targets found.',
      effectiveRule,
      inspectedAll
    );
  }

  // Self targeting shortcut (no Taunt/Focus/RNG)
  if (targetingConfig.targetSide === 'self') {
    const selfUnit = evaluatedPool[0];
    const finalized = inspectedAll.map((c) =>
      c.battleUnitId === selfUnit.battleUnitId
        ? { ...c, firstSelectionProbability: 1, inclusionProbability: 1 }
        : c
    );
    return {
      success: true,
      primaryTargetId: selfUnit.battleUnitId,
      targetIds: [selfUnit.battleUnitId],
      appliedTargetRule: 'self',
      fallbackUsed: false,
      candidateIds: [selfUnit.battleUnitId],
      candidateWeights: [selfUnit.effectiveWeight],
      candidates: finalized,
      consumedRngRolls: 0,
    };
  }

  // All-targets shortcut: select EVERY eligible unit, ignore Taunt, consume 0 RNG!
  if (countValidation.count === 'all') {
    const selectedIds = evaluatedPool.map((c) => c.battleUnitId);
    const finalized = inspectedAll.map((c) =>
      c.eligible
        ? { ...c, firstSelectionProbability: 1, inclusionProbability: 1 }
        : c
    );
    return {
      success: true,
      primaryTargetId: selectedIds[0] ?? null,
      targetIds: selectedIds,
      appliedTargetRule: 'all_targets',
      fallbackUsed: false,
      candidateIds: selectedIds,
      candidateWeights: evaluatedPool.map((c) => c.effectiveWeight),
      candidates: finalized,
      consumedRngRolls: 0,
    };
  }

  // Step 04 & 05 — Forced overrides (enemy-targeting only!)
  const eligibleIdSet = new Set(evaluatedPool.map((c) => c.battleUnitId));
  let forcedPrimaryId: string | null = null;
  let overrideSource: TargetOverrideSource | undefined = ruleOverrideSource;
  let overrideDetail: string | undefined = ruleOverrideDetail;

  if (targetingConfig.targetSide === 'enemy') {
    const ignoreTaunt =
      Boolean(targetingConfig.ignoreTaunt) || Boolean(equipmentMod?.ignoreTauntAuthorized);
    if (!ignoreTaunt) {
      const validTaunt = resolveLatestValidTaunt(actor, eligibleIdSet, request);
      if (validTaunt) {
        forcedPrimaryId = validTaunt.sourceBattleUnitId;
        overrideSource = 'TAUNT';
        overrideDetail = validTaunt.statusInstanceId;
      }
    }

    if (!forcedPrimaryId) {
      const validFocus = resolveValidFocusTarget(actor, eligibleIdSet, request);
      if (validFocus) {
        forcedPrimaryId = validFocus.focusedBattleUnitId;
        overrideSource = 'FOCUS_TARGET';
        overrideDetail = validFocus.sourceEffectId;
      }
    }
  }

  // Deterministic RNG stream fallback (NEVER uses Math.random!)
  const rng: CombatRandomSource =
    request.randomSource ??
    createStatefulSeededRng(
      deriveTargetingStreamSeed(
        hashStringToUint32(`${combatSessionId}|${actorBattleUnitId}|${request.actionId ?? request.skillId}`)
      )
    );

  // Compute theoretical probability preview (pure — consumes 0 RNG!)
  const firstProbs = computeFirstSelectionProbabilities(evaluatedPool, {
    forcedTargetId: forcedPrimaryId,
    pureRandom: !forcedPrimaryId && effectiveRule === 'pure_random',
    allowZeroWeightUniformFallback: !targetingConfig.disallowZeroWeightFallback,
  });
  const inclusionProbs = computeExactInclusionProbabilities(
    evaluatedPool,
    countValidation.count,
    {
      forcedTargetId: forcedPrimaryId,
      pureRandom: !forcedPrimaryId && effectiveRule === 'pure_random',
      allowZeroWeightUniformFallback: !targetingConfig.disallowZeroWeightFallback,
    }
  );
  const finalizedInspections = inspectedAll.map((c) => ({
    ...c,
    firstSelectionProbability: firstProbs.get(c.battleUnitId) ?? 0,
    inclusionProbability: inclusionProbs.get(c.battleUnitId) ?? 0,
  }));

  // Step 06–09 — Select up to targetCount unique targets without replacement
  const requestedCount = countValidation.count;
  const maxUniquePicks = targetingConfig.allowDuplicateTargets
    ? requestedCount
    : Math.min(requestedCount, evaluatedPool.length);

  let remainingPool = [...evaluatedPool];
  const selectedIds: string[] = [];
  let fallbackUsed = false;
  let consumedRngRolls = 0;
  let appliedTargetRule: string = effectiveRule;

  for (let pickIndex = 0; pickIndex < maxUniquePicks; pickIndex += 1) {
    if (remainingPool.length === 0) break;

    // Apply forced primary target on the FIRST pick only
    if (pickIndex === 0 && forcedPrimaryId) {
      const forcedEntry = remainingPool.find((c) => c.battleUnitId === forcedPrimaryId);
      if (forcedEntry) {
        selectedIds.push(forcedEntry.battleUnitId);
        if (!targetingConfig.allowDuplicateTargets) {
          remainingPool = remainingPool.filter((c) => c.battleUnitId !== forcedEntry.battleUnitId);
        }
        appliedTargetRule =
          overrideSource === 'TAUNT' ? 'taunt_forced' : 'focus_target_forced';
        continue;
      }
    }

    // Apply preferred scope filter (front / rear) before special rule if scopeMode === 'preferred'
    let pickPool = remainingPool;
    if (effectiveScopeMode === 'preferred' && effectiveScope !== 'any') {
      const scoped = remainingPool.filter((c) => matchesScope(c.unit, effectiveScope));
      if (scoped.length > 0) {
        pickPool = scoped;
      } else if (targetingConfig.fallbackToDefault) {
        fallbackUsed = true;
        pickPool = remainingPool;
      } else {
        if (selectedIds.length === 0) {
          return makeFailure(
            'NO_MATCHING_RULE_TARGET',
            `No eligible target matches preferred scope "${effectiveScope}" and fallback is disabled.`,
            effectiveRule,
            finalizedInspections,
            consumedRngRolls,
            false
          );
        }
        break;
      }
    }

    // Apply target rule
    const ruleResult = narrowCandidatesByRule(pickPool, effectiveRule);
    let selectionCandidates = ruleResult.subset;
    let usePureRandom = ruleResult.isPureRandom;

    if (!ruleResult.matchedRule || selectionCandidates.length === 0) {
      if (targetingConfig.fallbackToDefault) {
        fallbackUsed = true;
        selectionCandidates = pickPool;
        usePureRandom = false;
        if (pickIndex === 0 && !forcedPrimaryId) {
          appliedTargetRule = TARGETING_CONFIG.defaultTargetRule;
        }
      } else {
        if (selectedIds.length === 0) {
          return makeFailure(
            'NO_MATCHING_RULE_TARGET',
            `No eligible target matches rule "${effectiveRule}" and fallback is disabled.`,
            effectiveRule,
            finalizedInspections,
            consumedRngRolls,
            false
          );
        }
        break;
      }
    } else if (pickIndex === 0 && !forcedPrimaryId) {
      appliedTargetRule = effectiveRule;
    }

    // Single deterministic candidate — no RNG roll required!
    if (selectionCandidates.length === 1) {
      const sole = selectionCandidates[0];
      selectedIds.push(sole.battleUnitId);
      if (!targetingConfig.allowDuplicateTargets) {
        remainingPool = remainingPool.filter((c) => c.battleUnitId !== sole.battleUnitId);
      }
      continue;
    }

    const weightedPool = usePureRandom
      ? selectionCandidates.map((c) => ({ ...c, effectiveWeight: 1 }))
      : selectionCandidates;

    const pickOutcome = selectWeightedTarget(weightedPool, rng, {
      allowZeroWeightUniformFallback: !targetingConfig.disallowZeroWeightFallback,
    });
    consumedRngRolls += pickOutcome.consumedRngRolls;

    if (!pickOutcome.ok || !pickOutcome.selected) {
      const reason =
        pickOutcome.failureReason === 'INVALID_RNG_VALUE'
          ? 'INVALID_RNG_VALUE'
          : pickOutcome.failureReason === 'ALL_WEIGHTS_ZERO'
            ? 'ALL_WEIGHTS_ZERO'
            : pickOutcome.failureReason === 'INVALID_WEIGHT'
              ? 'INVALID_WEIGHT'
              : 'NO_VALID_TARGETS';
      return makeFailure(
        reason,
        `Target selection failed: ${pickOutcome.failureReason ?? 'UNKNOWN'}.`,
        appliedTargetRule,
        finalizedInspections,
        consumedRngRolls,
        fallbackUsed
      );
    }

    if (pickOutcome.usedZeroWeightUniformFallback && !overrideSource) {
      overrideSource = 'ZERO_WEIGHT_UNIFORM_FALLBACK';
      fallbackUsed = true;
    }

    selectedIds.push(pickOutcome.selected.battleUnitId);
    if (!targetingConfig.allowDuplicateTargets) {
      remainingPool = remainingPool.filter(
        (c) => c.battleUnitId !== pickOutcome.selected!.battleUnitId
      );
    }
  }

  if (selectedIds.length === 0) {
    return makeFailure(
      'NO_VALID_TARGETS',
      'No target could be selected.',
      appliedTargetRule,
      finalizedInspections,
      consumedRngRolls,
      fallbackUsed
    );
  }

  return {
    success: true,
    primaryTargetId: selectedIds[0],
    targetIds: selectedIds,
    appliedTargetRule,
    overrideSource,
    overrideDetail,
    fallbackUsed,
    candidateIds: evaluatedPool.map((c) => c.battleUnitId),
    candidateWeights: evaluatedPool.map((c) => c.effectiveWeight),
    candidates: finalizedInspections,
    consumedRngRolls,
  };
}

// =============================================================================
// PRIMARY + SPLASH TARGETING FOUNDATION (E.G. RYUKI DRAGON RIDER KICK)
// =============================================================================

/**
 * Resolves a primary target followed by secondary splash targets ("other enemies").
 * Primary target is strictly excluded from secondary resolution.
 * A valid Taunt may override the primary target without removing eligible splash targets.
 */
export function resolvePrimaryAndSplashTargets(
  request: TargetResolutionRequest,
  secondaryConfig?: Partial<TargetingConfig>
): SplashTargetResolutionResult {
  const primary = resolveTarget(request);
  if (!primary.success || !primary.primaryTargetId) {
    return {
      primary,
      secondary: makeFailure(
        'NO_VALID_TARGETS',
        'No primary target resolved for splash attack.',
        secondaryConfig?.targetRule ?? 'all_targets'
      ),
    };
  }

  const splashTargetingConfig: TargetingConfig = {
    targetSide: secondaryConfig?.targetSide ?? request.targetingConfig.targetSide,
    targetCount: secondaryConfig?.targetCount ?? 'all',
    targetScope: secondaryConfig?.targetScope ?? 'any',
    scopeMode: secondaryConfig?.scopeMode ?? 'strict',
    targetRule: secondaryConfig?.targetRule ?? 'weighted_random',
    ignoreTaunt: true, // Splash hits other eligible targets without Taunt exclusion
    allowDuplicateTargets: false,
    fallbackToDefault: secondaryConfig?.fallbackToDefault ?? true,
    excludeBattleUnitIds: [
      ...(request.targetingConfig.excludeBattleUnitIds ?? []),
      primary.primaryTargetId,
    ],
  };

  const secondary = resolveTarget({
    ...request,
    targetingConfig: splashTargetingConfig,
  });

  return { primary, secondary };
}

// =============================================================================
// HIT-TIME LOCKED TARGET VALIDATION (NO RETARGETING, NO RNG)
// =============================================================================

/**
 * Validates a previously locked target right before damage execution.
 * Never rerolls, redirects, or consumes RNG.
 */
export function validateLockedTargetAtHitTime(params: {
  expectedSessionId: string;
  expectedActionId: string;
  actualActionId: string;
  combatState: ReadonlyTargetingCombatState;
  actorBattleUnitId: string;
  targetBattleUnitId: string;
  expectedTargetSide?: 'enemy' | 'ally' | 'self';
}): LockedTargetHitValidation {
  const {
    expectedSessionId,
    expectedActionId,
    actualActionId,
    combatState,
    actorBattleUnitId,
    targetBattleUnitId,
    expectedTargetSide = 'enemy',
  } = params;

  if (
    !expectedSessionId ||
    !combatState ||
    combatState.sessionId !== expectedSessionId ||
    combatState.phase === 'disposed'
  ) {
    return { valid: false, reason: 'INVALID_SESSION' };
  }

  if (!expectedActionId || expectedActionId !== actualActionId) {
    return { valid: false, reason: 'INVALID_ACTION' };
  }

  const actor = findUnitById(combatState, actorBattleUnitId);
  if (!actor) {
    return { valid: false, reason: 'INVALID_ACTOR' };
  }
  if (!isUnitAlive(actor)) {
    return { valid: false, reason: 'ACTOR_INELIGIBLE' };
  }

  const target = findUnitById(combatState, targetBattleUnitId);
  if (!target) {
    return { valid: false, reason: 'INVALID_TARGET' };
  }
  if (target.disposed) {
    return { valid: false, reason: 'TARGET_DISPOSED' };
  }
  if (!isUnitAlive(target)) {
    return { valid: false, reason: 'TARGET_DEFEATED' };
  }

  if (expectedTargetSide === 'enemy' && target.side === actor.side) {
    return { valid: false, reason: 'INVALID_TARGET_SIDE' };
  }
  if (expectedTargetSide === 'ally' && target.side !== actor.side) {
    return { valid: false, reason: 'INVALID_TARGET_SIDE' };
  }
  if (expectedTargetSide === 'self' && target.battleUnitId !== actor.battleUnitId) {
    return { valid: false, reason: 'INVALID_TARGET_SIDE' };
  }

  return { valid: true };
}

/**
 * Resolves a Skill's effective TargetingConfig by merging optional skill-level
 * overrides on top of the approved Basic Attack default.
 */
export function buildBasicAttackTargetingConfig(
  overrides?: Partial<TargetingConfig>
): TargetingConfig {
  if (!overrides) return DEFAULT_BASIC_ATTACK_TARGETING_CONFIG;
  return {
    ...DEFAULT_BASIC_ATTACK_TARGETING_CONFIG,
    ...overrides,
  };
}

/**
 * Computes a read-only dynamic probability preview for the opposing side
 * of a given actor side (NEVER consumes RNG).
 */
export function previewSideTargetProbabilities(
  combatState: ReadonlyTargetingCombatState,
  attackerSide: 'player' | 'enemy',
  options?: {
    positionWeightOverrides?: Readonly<Partial<Record<TargetingPosition, number>>>;
    aggroModifiers?: readonly AggroModifierReference[];
  }
): TargetCandidateInspection[] {
  const opposingUnits =
    attackerSide === 'player' ? combatState.enemyUnits : combatState.playerUnits;
  const sorted = [...opposingUnits].sort(compareUnitsDeterministically);

  const evaluated: EvaluatedCandidate[] = [];
  const raw: TargetCandidateInspection[] = [];

  for (const unit of sorted) {
    const alive = isUnitAlive(unit);
    const aggro = resolveAggroMultiplier(unit.battleUnitId, options?.aggroModifiers);
    const aggroMult = aggro.valid ? aggro.multiplier : 1;
    const weightRes = calculateEffectiveTargetWeight({
      position: unit.position,
      positionWeightOverrides: options?.positionWeightOverrides,
      aggroMultiplier: aggroMult,
    });
    const baseWeight = weightRes.valid ? weightRes.baseWeight : 0;
    const effectiveWeight = weightRes.valid ? weightRes.effectiveWeight : 0;
    const eligible = alive && weightRes.valid && aggro.valid;

    raw.push({
      battleUnitId: unit.battleUnitId,
      slotId: unit.slotId,
      displayName: unit.displayName ?? unit.slotId,
      side: unit.side,
      position: unit.position,
      lifeState: unit.lifeState,
      baseWeight,
      aggroMultiplier: aggroMult,
      markMultiplier: 1,
      effectiveWeight,
      isMarked: false,
      eligible,
      ineligibleReason: eligible ? undefined : alive ? 'Invalid weight' : 'Defeated',
      firstSelectionProbability: 0,
      inclusionProbability: 0,
    });

    if (eligible) {
      evaluated.push({
        unit,
        battleUnitId: unit.battleUnitId,
        baseWeight,
        aggroMultiplier: aggroMult,
        markMultiplier: 1,
        effectiveWeight,
        isMarked: false,
      });
    }
  }

  const probs = computeFirstSelectionProbabilities(evaluated);
  return raw.map((c) => ({
    ...c,
    firstSelectionProbability: probs.get(c.battleUnitId) ?? 0,
    inclusionProbability: probs.get(c.battleUnitId) ?? 0,
  }));
}
