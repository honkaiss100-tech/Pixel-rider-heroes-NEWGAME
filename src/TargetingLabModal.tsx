/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.3.3-A Developer Advanced Targeting Lab
 *
 * Strictly developer-only tool (opened from CombatStateInspector when DEV + debugMode).
 * Uses the REAL centralized `resolveTarget` resolver with isolated fixtures and
 * an isolated seeded RNG stream. Never modifies production Combat Units or RNG state.
 */

import { memo, useMemo, useState } from 'react';
import {
  TARGETING_CONFIG,
  createStatefulSeededRng,
  resolveTarget,
} from './combat/targeting';
import type {
  AggroModifierReference,
  FocusTargetReference,
  ReadonlyTargetingCombatState,
  TargetMarkReference,
  TargetResolutionResult,
  TargetRule,
  TargetScope,
  TargetScopeMode,
  TargetSide,
  TargetingConfig,
  TargetingPosition,
  TargetingUnitSnapshot,
  TauntTargetingReference,
} from './combat/targeting';
import { runAllTargetingTests } from './combat/targeting/targetingTests';
import type { TargetingTestSuiteReport } from './combat/targeting/targetingTests';

export interface TargetingLabModalProps {
  onClose: () => void;
}

type SlotStatus = 'alive' | 'defeated' | 'empty';

interface LabSlotFixture {
  readonly id: 'E1' | 'E2' | 'E3';
  readonly position: TargetingPosition;
  readonly label: string;
  readonly status: SlotStatus;
  readonly currentHp: number;
  readonly maxHp: number;
  readonly atk: number;
  readonly def: number;
  readonly spd: number;
  readonly aggroBonusPercent: number; // e.g. 0 = 1.0x, 100 = 2.0x, -50 = 0.5x
  readonly isMarked: boolean;
}

interface LabTrialSummary {
  readonly totalTrials: number;
  readonly firstCounts: Readonly<Record<string, number>>;
  readonly inclusionCounts: Readonly<Record<string, number>>;
  readonly invalidCount: number;
  readonly duplicateCount: number;
  readonly fallbackCount: number;
  readonly lastSeed: number;
}

const DEFAULT_SLOTS: readonly LabSlotFixture[] = [
  { id: 'E1', position: 'front', label: 'FRONT', status: 'alive', currentHp: 1800, maxHp: 2400, atk: 180, def: 260, spd: 95, aggroBonusPercent: 0, isMarked: false },
  { id: 'E2', position: 'rearUpper', label: 'REAR UPPER', status: 'alive', currentHp: 900, maxHp: 1800, atk: 320, def: 120, spd: 140, aggroBonusPercent: 0, isMarked: false },
  { id: 'E3', position: 'rearLower', label: 'REAR LOWER', status: 'alive', currentHp: 1200, maxHp: 1500, atk: 380, def: 100, spd: 110, aggroBonusPercent: 0, isMarked: false },
];

const TARGET_RULES: readonly TargetRule[] = [
  'weighted_random',
  'pure_random',
  'highest_atk',
  'highest_def',
  'highest_spd',
  'lowest_hp',
  'lowest_hp_ratio',
  'highest_max_hp',
  'marked_target',
  'front_priority',
  'rear_priority',
];

function formatPct(value: number): string {
  if (!Number.isFinite(value)) return '0.0%';
  return `${(value * 100).toFixed(1)}%`;
}

export const TargetingLabModal = memo(function TargetingLabModal({
  onClose,
}: TargetingLabModalProps) {
  const [slots, setSlots] = useState<readonly LabSlotFixture[]>(DEFAULT_SLOTS);
  const [targetSide, setTargetSide] = useState<TargetSide>('enemy');
  const [targetCount, setTargetCount] = useState<'1' | '2' | '3' | 'all'>('1');
  const [targetScope, setTargetScope] = useState<TargetScope>('any');
  const [scopeMode, setScopeMode] = useState<TargetScopeMode>('preferred');
  const [targetRule, setTargetRule] = useState<TargetRule>('weighted_random');
  const [tauntSource, setTauntSource] = useState<'none' | 'E1' | 'E2' | 'E3' | 'multi_E1_E3'>('none');
  const [focusTarget, setFocusTarget] = useState<'none' | 'E1' | 'E2' | 'E3'>('none');
  const [ignoreTaunt, setIgnoreTaunt] = useState<boolean>(false);
  const [fallbackEnabled, setFallbackEnabled] = useState<boolean>(true);
  const [applyMarkWeight, setApplyMarkWeight] = useState<boolean>(false);
  const [seed, setSeed] = useState<number>(40331001);

  const [lastResult, setLastResult] = useState<TargetResolutionResult | null>(null);
  const [trialSummary, setTrialSummary] = useState<LabTrialSummary | null>(null);
  const [testReport, setTestReport] = useState<TargetingTestSuiteReport | null>(null);

  const labBundle = useMemo(() => {
    const sessionId = 'targeting_lab_isolated';
    const playerActor: TargetingUnitSnapshot = {
      battleUnitId: 'P1',
      combatSessionId: sessionId,
      side: 'player',
      position: 'front',
      slotId: 'P1',
      displayName: 'Actor (P1)',
      classId: 'DPS',
      lifeState: 'alive',
      currentHp: 2000,
      maxHp: 2000,
      effectiveStats: { attack: 300, defense: 120, speed: 120 },
    };

    const enemyUnits: TargetingUnitSnapshot[] = slots
      .filter((s) => s.status !== 'empty')
      .map((s) => ({
        battleUnitId: s.id,
        combatSessionId: sessionId,
        side: 'enemy',
        position: s.position,
        slotId: s.id,
        displayName: `${s.id} (${s.label})`,
        classId: s.id === 'E1' ? 'TANK' : s.id === 'E2' ? 'SUPPORT' : 'DPS',
        lifeState: s.status === 'alive' ? 'alive' : 'defeated',
        currentHp: s.status === 'alive' ? Math.max(1, s.currentHp) : 0,
        maxHp: Math.max(1, s.maxHp),
        effectiveStats: {
          attack: Math.max(0, s.atk),
          defense: Math.max(0, s.def),
          speed: Math.max(1, s.spd),
        },
      }));

    const combatState: ReadonlyTargetingCombatState = {
      sessionId,
      phase: 'running',
      playerUnits: [playerActor],
      enemyUnits,
    };

    const targetingConfig: TargetingConfig = {
      targetSide,
      targetCount: targetCount === 'all' ? 'all' : Number(targetCount),
      targetScope,
      scopeMode,
      targetRule,
      ignoreTaunt,
      allowDuplicateTargets: false,
      fallbackToDefault: fallbackEnabled,
      includeSelfInAllyTarget: true,
    };

    const tauntReferences: TauntTargetingReference[] = [];
    if (tauntSource === 'E1' || tauntSource === 'E2' || tauntSource === 'E3') {
      tauntReferences.push({
        statusInstanceId: `lab_taunt_${tauntSource}`,
        affectedBattleUnitId: 'P1',
        sourceBattleUnitId: tauntSource,
        appliedAtMs: 3000,
        applicationSequence: 1,
      });
    } else if (tauntSource === 'multi_E1_E3') {
      tauntReferences.push(
        {
          statusInstanceId: 'lab_taunt_E1_old',
          affectedBattleUnitId: 'P1',
          sourceBattleUnitId: 'E1',
          appliedAtMs: 3000,
          applicationSequence: 1,
        },
        {
          statusInstanceId: 'lab_taunt_E3_new',
          affectedBattleUnitId: 'P1',
          sourceBattleUnitId: 'E3',
          appliedAtMs: 5000,
          applicationSequence: 2,
        }
      );
    }

    const focusTargetReferences: FocusTargetReference[] =
      focusTarget === 'none'
        ? []
        : [
            {
              affectedBattleUnitId: 'P1',
              focusedBattleUnitId: focusTarget,
              sourceEffectId: `lab_focus_${focusTarget}`,
            },
          ];

    const targetMarkReferences: TargetMarkReference[] = slots
      .filter((s) => s.status !== 'empty' && s.isMarked)
      .map((s) => ({
        statusInstanceId: `lab_mark_${s.id}`,
        markedBattleUnitId: s.id,
        weightMultiplier: 2.0,
      }));

    const aggroModifiers: AggroModifierReference[] = slots
      .filter((s) => s.status !== 'empty' && s.aggroBonusPercent !== 0)
      .map((s) => ({
        sourceId: `lab_aggro_${s.id}`,
        targetBattleUnitId: s.id,
        kind: 'bonus_percent' as const,
        value: s.aggroBonusPercent / 100,
      }));

    // Preview result without consuming production RNG
    const preview = resolveTarget({
      combatSessionId: sessionId,
      actorBattleUnitId: 'P1',
      skillId: 'lab_preview',
      targetingConfig,
      combatState,
      tauntReferences,
      focusTargetReferences,
      targetMarkReferences,
      applyMarkWeightMultiplier: applyMarkWeight,
      aggroModifiers,
      randomSource: createStatefulSeededRng(seed),
    });

    return {
      sessionId,
      combatState,
      targetingConfig,
      tauntReferences,
      focusTargetReferences,
      targetMarkReferences,
      aggroModifiers,
      preview,
    };
  }, [
    slots,
    targetSide,
    targetCount,
    targetScope,
    scopeMode,
    targetRule,
    tauntSource,
    focusTarget,
    ignoreTaunt,
    fallbackEnabled,
    applyMarkWeight,
    seed,
  ]);

  const updateSlot = (id: 'E1' | 'E2' | 'E3', patch: Partial<LabSlotFixture>) => {
    setSlots((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  const handleResolveOnce = () => {
    const res = resolveTarget({
      combatSessionId: labBundle.sessionId,
      actorBattleUnitId: 'P1',
      skillId: 'lab_single_resolve',
      targetingConfig: labBundle.targetingConfig,
      combatState: labBundle.combatState,
      tauntReferences: labBundle.tauntReferences,
      focusTargetReferences: labBundle.focusTargetReferences,
      targetMarkReferences: labBundle.targetMarkReferences,
      applyMarkWeightMultiplier: applyMarkWeight,
      aggroModifiers: labBundle.aggroModifiers,
      randomSource: createStatefulSeededRng(seed),
    });
    setLastResult(res);
  };

  const handleRunTrials = (count: number) => {
    const rng = createStatefulSeededRng(seed);
    const firstCounts: Record<string, number> = {};
    const inclusionCounts: Record<string, number> = {};
    let invalidCount = 0;
    let duplicateCount = 0;
    let fallbackCount = 0;
    let sample: TargetResolutionResult | null = null;

    for (let i = 0; i < count; i += 1) {
      const res = resolveTarget({
        combatSessionId: labBundle.sessionId,
        actorBattleUnitId: 'P1',
        skillId: 'lab_trial',
        targetingConfig: labBundle.targetingConfig,
        combatState: labBundle.combatState,
        tauntReferences: labBundle.tauntReferences,
        focusTargetReferences: labBundle.focusTargetReferences,
        targetMarkReferences: labBundle.targetMarkReferences,
        applyMarkWeightMultiplier: applyMarkWeight,
        aggroModifiers: labBundle.aggroModifiers,
        randomSource: rng,
      });
      if (i === count - 1) sample = res;
      if (!res.success || !res.primaryTargetId) {
        invalidCount += 1;
        continue;
      }
      if (res.fallbackUsed) fallbackCount += 1;
      firstCounts[res.primaryTargetId] = (firstCounts[res.primaryTargetId] ?? 0) + 1;
      const seen = new Set<string>();
      for (const id of res.targetIds) {
        if (seen.has(id)) duplicateCount += 1;
        seen.add(id);
        inclusionCounts[id] = (inclusionCounts[id] ?? 0) + 1;
      }
    }

    if (sample) setLastResult(sample);
    setTrialSummary({
      totalTrials: count,
      firstCounts,
      inclusionCounts,
      invalidCount,
      duplicateCount,
      fallbackCount,
      lastSeed: seed,
    });
  };

  const handleReset = () => {
    setSlots(DEFAULT_SLOTS);
    setTargetSide('enemy');
    setTargetCount('1');
    setTargetScope('any');
    setScopeMode('preferred');
    setTargetRule('weighted_random');
    setTauntSource('none');
    setFocusTarget('none');
    setIgnoreTaunt(false);
    setFallbackEnabled(true);
    setApplyMarkWeight(false);
    setSeed(TARGETING_CONFIG.defaultSeed);
    setLastResult(null);
    setTrialSummary(null);
    setTestReport(null);
  };

  const inspectedByUnit = useMemo(() => {
    const map = new Map(labBundle.preview.candidates.map((c) => [c.battleUnitId, c]));
    return map;
  }, [labBundle.preview.candidates]);

  const activeResult = lastResult ?? labBundle.preview;

  return (
    <div className="damage-lab-backdrop" role="dialog" aria-modal="true" aria-label="Advanced Targeting Lab">
      <div className="damage-lab-modal">
        {/* HEADER */}
        <div className="damage-lab-header">
          <div>
            <div className="font-pixel text-[9px] tracking-[0.08em] text-[#D4B477]">
              PIXEL RIDER HEROES — ADVANCED TARGETING LAB
            </div>
            <div className="mt-0.5 text-[10px] text-[#9299A6]">
              Phase 04.3.3-A Centralized Resolver (Dev-Only · Isolated Fixtures · Zero Production RNG Impact)
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTestReport(runAllTargetingTests())}
              className="damage-lab-btn damage-lab-btn-gold"
            >
              RUN TESTS (A–S)
            </button>
            <button type="button" onClick={handleReset} className="damage-lab-btn">
              RESET LAB
            </button>
            <button type="button" onClick={onClose} className="damage-lab-btn">
              CLOSE
            </button>
          </div>
        </div>

        {/* MAIN WORKSPACE */}
        <div className="damage-lab-grid">
          {/* LEFT: FORMATION INSPECTOR + CONTROLS */}
          <div className="damage-lab-panel space-y-3">
            <div>
              <div className="damage-lab-section-title">
                FORMATION INSPECTOR (300 / 100 / 100 · CLASS AGGRO OFF)
              </div>
              <div className="space-y-1.5">
                {slots.map((slot) => {
                  const info = inspectedByUnit.get(slot.id);
                  const isSelected = activeResult.targetIds.includes(slot.id);
                  const isPrimary = activeResult.primaryTargetId === slot.id;
                  return (
                    <div
                      key={slot.id}
                      className={`border p-2 text-[10px] ${
                        isPrimary
                          ? 'border-[#D4B477] bg-[#222731]'
                          : isSelected
                            ? 'border-[#45D9FF] bg-[#181C24]'
                            : 'border-[#303642] bg-[#0C0E12]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <span className="font-mono font-semibold text-[#E8E9ED]">
                          {slot.id} · {slot.label}
                          {isPrimary ? ' [PRIMARY]' : isSelected ? ' [HIT]' : ''}
                        </span>
                        <div className="flex items-center gap-1">
                          {(['alive', 'defeated', 'empty'] as const).map((st) => (
                            <button
                              key={st}
                              type="button"
                              onClick={() => updateSlot(slot.id, { status: st })}
                              className={`border px-1.5 py-0.5 text-[8px] uppercase ${
                                slot.status === st
                                  ? 'border-[#D4B477] bg-[#222731] text-[#D4B477]'
                                  : 'border-[#303642] text-[#9299A6]'
                              }`}
                            >
                              {st}
                            </button>
                          ))}
                        </div>
                      </div>

                      {slot.status !== 'empty' && (
                        <>
                          <div className="mt-1.5 grid grid-cols-5 gap-1 text-[9px]">
                            <label className="damage-lab-field">
                              <span>HP</span>
                              <input
                                type="number"
                                min={0}
                                value={slot.currentHp}
                                onChange={(e) => updateSlot(slot.id, { currentHp: Number(e.target.value) })}
                              />
                            </label>
                            <label className="damage-lab-field">
                              <span>MaxHP</span>
                              <input
                                type="number"
                                min={1}
                                value={slot.maxHp}
                                onChange={(e) => updateSlot(slot.id, { maxHp: Number(e.target.value) })}
                              />
                            </label>
                            <label className="damage-lab-field">
                              <span>ATK</span>
                              <input
                                type="number"
                                min={0}
                                value={slot.atk}
                                onChange={(e) => updateSlot(slot.id, { atk: Number(e.target.value) })}
                              />
                            </label>
                            <label className="damage-lab-field">
                              <span>DEF</span>
                              <input
                                type="number"
                                min={0}
                                value={slot.def}
                                onChange={(e) => updateSlot(slot.id, { def: Number(e.target.value) })}
                              />
                            </label>
                            <label className="damage-lab-field">
                              <span>SPD</span>
                              <input
                                type="number"
                                min={1}
                                value={slot.spd}
                                onChange={(e) => updateSlot(slot.id, { spd: Number(e.target.value) })}
                              />
                            </label>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[9px] text-[#9299A6]">
                            <label className="flex items-center gap-1">
                              <span>Aggro %:</span>
                              <input
                                type="number"
                                step={25}
                                value={slot.aggroBonusPercent}
                                onChange={(e) =>
                                  updateSlot(slot.id, { aggroBonusPercent: Number(e.target.value) })
                                }
                                className="w-14 border border-[#303642] bg-[#181C24] px-1 py-0.5 text-[#E8E9ED]"
                              />
                            </label>
                            <label className="flex items-center gap-1">
                              <input
                                type="checkbox"
                                checked={slot.isMarked}
                                onChange={(e) => updateSlot(slot.id, { isMarked: e.target.checked })}
                              />
                              <span>Marked</span>
                            </label>
                            <span className="tabular-nums text-[#E8E9ED]">
                              W:{info?.baseWeight ?? 0} × {(info?.aggroMultiplier ?? 1).toFixed(2)} ={' '}
                              <strong className="text-[#D4B477]">{info?.effectiveWeight ?? 0}</strong>
                            </span>
                            <span className={info?.eligible ? 'text-[#22C55E]' : 'text-[#EF4444]'}>
                              {info?.eligible ? 'ELIGIBLE' : info?.ineligibleReason ?? 'NO'}
                            </span>
                            <span className="tabular-nums text-[#45D9FF]">
                              1st:{formatPct(info?.firstSelectionProbability ?? 0)}
                            </span>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="damage-lab-section-title">RESOLVER CONTROLS</div>
              <div className="damage-lab-form-grid">
                <label className="damage-lab-field">
                  <span>Target Side</span>
                  <select value={targetSide} onChange={(e) => setTargetSide(e.target.value as TargetSide)}>
                    <option value="enemy">enemy</option>
                    <option value="ally">ally</option>
                    <option value="self">self</option>
                  </select>
                </label>
                <label className="damage-lab-field">
                  <span>Target Count</span>
                  <select value={targetCount} onChange={(e) => setTargetCount(e.target.value as '1' | '2' | '3' | 'all')}>
                    <option value="1">1 Target</option>
                    <option value="2">2 Targets</option>
                    <option value="3">3 Targets</option>
                    <option value="all">All Targets</option>
                  </select>
                </label>
                <label className="damage-lab-field">
                  <span>Target Scope</span>
                  <select value={targetScope} onChange={(e) => setTargetScope(e.target.value as TargetScope)}>
                    <option value="any">any</option>
                    <option value="front">front</option>
                    <option value="rear">rear</option>
                  </select>
                </label>
                <label className="damage-lab-field">
                  <span>Scope Mode</span>
                  <select value={scopeMode} onChange={(e) => setScopeMode(e.target.value as TargetScopeMode)}>
                    <option value="preferred">preferred</option>
                    <option value="strict">strict</option>
                  </select>
                </label>
                <label className="damage-lab-field">
                  <span>Target Rule</span>
                  <select value={targetRule} onChange={(e) => setTargetRule(e.target.value as TargetRule)}>
                    {TARGET_RULES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="damage-lab-field">
                  <span>Taunt Source</span>
                  <select
                    value={tauntSource}
                    onChange={(e) =>
                      setTauntSource(e.target.value as 'none' | 'E1' | 'E2' | 'E3' | 'multi_E1_E3')
                    }
                  >
                    <option value="none">None</option>
                    <option value="E1">E1 (3.0s)</option>
                    <option value="E2">E2 (3.0s)</option>
                    <option value="E3">E3 (3.0s)</option>
                    <option value="multi_E1_E3">Multi (E1 3.0s + E3 5.0s)</option>
                  </select>
                </label>
                <label className="damage-lab-field">
                  <span>Focus Target</span>
                  <select
                    value={focusTarget}
                    onChange={(e) => setFocusTarget(e.target.value as 'none' | 'E1' | 'E2' | 'E3')}
                  >
                    <option value="none">None</option>
                    <option value="E1">E1</option>
                    <option value="E2">E2</option>
                    <option value="E3">E3</option>
                  </select>
                </label>
                <label className="damage-lab-field">
                  <span>Random Seed</span>
                  <input
                    type="number"
                    value={seed}
                    onChange={(e) => setSeed(Number(e.target.value) || 1)}
                  />
                </label>
              </div>
              <div className="mt-2 flex flex-wrap gap-3 text-[10px] text-[#E8E9ED]">
                <label className="flex items-center gap-1">
                  <input type="checkbox" checked={ignoreTaunt} onChange={(e) => setIgnoreTaunt(e.target.checked)} />
                  <span>Ignore Taunt</span>
                </label>
                <label className="flex items-center gap-1">
                  <input type="checkbox" checked={fallbackEnabled} onChange={(e) => setFallbackEnabled(e.target.checked)} />
                  <span>Fallback Enabled</span>
                </label>
                <label className="flex items-center gap-1">
                  <input type="checkbox" checked={applyMarkWeight} onChange={(e) => setApplyMarkWeight(e.target.checked)} />
                  <span>Mark 2x Weight</span>
                </label>
              </div>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                <button type="button" onClick={handleResolveOnce} className="damage-lab-btn damage-lab-btn-gold">
                  RESOLVE TARGET
                </button>
                <button type="button" onClick={() => handleRunTrials(100)} className="damage-lab-btn">
                  RUN 100 TRIALS
                </button>
                <button type="button" onClick={() => handleRunTrials(1000)} className="damage-lab-btn">
                  RUN 1,000 TRIALS
                </button>
                <button type="button" onClick={() => handleRunTrials(10000)} className="damage-lab-btn">
                  RUN 10,000 TRIALS
                </button>
              </div>
            </div>
          </div>

          {/* RIGHT: RESOLUTION OUTPUT, STATS & TESTS */}
          <div className="damage-lab-panel space-y-3">
            <div>
              <div className="damage-lab-section-title">LATEST RESOLUTION</div>
              <div className="border border-[#303642] bg-[#0C0E12] p-2 text-[10px] tabular-nums">
                <div className="grid grid-cols-2 gap-x-2 gap-y-1">
                  <span className="text-[#9299A6]">Status</span>
                  <span className={activeResult.success ? 'text-[#22C55E]' : 'text-[#EF4444]'}>
                    {activeResult.success ? 'SUCCESS' : activeResult.failureReason}
                  </span>
                  <span className="text-[#9299A6]">Primary / Targets</span>
                  <span className="font-mono text-[#D4B477]">
                    {activeResult.primaryTargetId ?? '—'} [{activeResult.targetIds.join(', ') || 'none'}]
                  </span>
                  <span className="text-[#9299A6]">Applied Rule</span>
                  <span className="text-[#E8E9ED]">{activeResult.appliedTargetRule}</span>
                  <span className="text-[#9299A6]">Override / Fallback</span>
                  <span className="text-[#E8E9ED]">
                    {activeResult.overrideSource ?? 'None'} · FB:{activeResult.fallbackUsed ? 'YES' : 'NO'}
                  </span>
                  <span className="text-[#9299A6]">RNG Rolls Consumed</span>
                  <span className="text-[#E8E9ED]">{activeResult.consumedRngRolls}</span>
                </div>
                {activeResult.failureDetail && (
                  <div className="mt-1 text-[9px] text-[#EF4444]">{activeResult.failureDetail}</div>
                )}
              </div>
            </div>

            <div>
              <div className="damage-lab-section-title">
                THEORETICAL & STATISTICAL PROBABILITIES
                {trialSummary ? ` (${trialSummary.totalTrials.toLocaleString()} TRIALS)` : ''}
              </div>
              <div className="overflow-x-auto border border-[#303642] bg-[#0C0E12]">
                <table className="w-full text-left text-[9.5px] tabular-nums">
                  <thead className="border-b border-[#303642] bg-[#181C24] text-[#9299A6]">
                    <tr>
                      <th className="px-2 py-1">Unit</th>
                      <th className="px-2 py-1">Exp 1st</th>
                      <th className="px-2 py-1">Obs 1st</th>
                      <th className="px-2 py-1">Exp Incl</th>
                      <th className="px-2 py-1">Obs Incl</th>
                    </tr>
                  </thead>
                  <tbody>
                    {labBundle.preview.candidates.map((c) => {
                      const obs1 = trialSummary?.firstCounts[c.battleUnitId] ?? 0;
                      const obsI = trialSummary?.inclusionCounts[c.battleUnitId] ?? 0;
                      const total = trialSummary?.totalTrials ?? 0;
                      return (
                        <tr key={c.battleUnitId} className="border-b border-[#1E232E] text-[#E8E9ED]">
                          <td className="px-2 py-1 font-mono">{c.slotId}</td>
                          <td className="px-2 py-1 text-[#45D9FF]">{formatPct(c.firstSelectionProbability)}</td>
                          <td className="px-2 py-1">
                            {total > 0 ? `${obs1} (${formatPct(obs1 / total)})` : '—'}
                          </td>
                          <td className="px-2 py-1 text-[#D4B477]">{formatPct(c.inclusionProbability)}</td>
                          <td className="px-2 py-1">
                            {total > 0 ? `${obsI} (${formatPct(obsI / total)})` : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {trialSummary && (
                <div className="mt-1.5 flex flex-wrap gap-3 text-[9.5px] tabular-nums text-[#9299A6]">
                  <span>Invalid: <strong className="text-[#E8E9ED]">{trialSummary.invalidCount}</strong></span>
                  <span>Duplicates: <strong className={trialSummary.duplicateCount === 0 ? 'text-[#22C55E]' : 'text-[#EF4444]'}>{trialSummary.duplicateCount}</strong></span>
                  <span>Fallbacks: <strong className="text-[#E8E9ED]">{trialSummary.fallbackCount}</strong></span>
                  <span>Seed: <strong className="text-[#D4B477]">{trialSummary.lastSeed}</strong></span>
                </div>
              )}
              <div className="mt-1 text-[8.5px] text-[#9299A6]">
                Note: 1st-selection % and total inclusion % differ on multi-target draws (e.g. 2 targets at 300/100/100: 1st 60/20/20 vs Incl 90/55/55).
              </div>
            </div>

            {testReport && (
              <div>
                <div className="damage-lab-section-title">
                  VALIDATION SUITE: {testReport.passed}/{testReport.total} PASSED
                </div>
                <div className="max-h-48 overflow-y-auto border border-[#303642] bg-[#0C0E12] p-1.5 text-[9px]">
                  {testReport.results.map((r) => (
                    <div key={r.id} className="border-b border-[#1E232E] py-1">
                      <span className={r.passed ? 'font-bold text-[#22C55E]' : 'font-bold text-[#EF4444]'}>
                        [{r.passed ? 'PASS' : 'FAIL'}] {r.id}
                      </span>{' '}
                      <span className="text-[#E8E9ED]">{r.name}</span>
                      <div className="text-[#9299A6]">{r.detail}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});

export default TargetingLabModal;
