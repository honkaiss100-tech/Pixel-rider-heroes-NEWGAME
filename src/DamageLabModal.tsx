/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 04.3.2 Developer Damage Lab (DEV-ONLY)
 *
 * Strictly gated by `import.meta.env.DEV && debugMode`.
 * Uses ONLY the centralized Damage Calculation Engine (src/combat/damage/).
 * Never mutates permanent Rider Database, Skill Database, Roster, or Team Presets.
 */

import { memo, useMemo, useState } from 'react';
import {
  ATTRIBUTE_ORDER,
  RIDER_BY_ID,
  RIDER_DATABASE,
  RIDER_FORMS,
  getRiderForms,
  resolveEffectiveFormTraits,
  resolveRiderSkills,
} from './riderDatabase';
import type { RiderAttribute } from './riderDatabase';
import {
  SKILL_SLOT_ORDER,
  getSkillById,
} from './skillDatabase';
import type { SkillSlotKey } from './skillDatabase';
import { resolveFormStats } from './teamFormation';
import {
  createDevPrototypeSnapshot,
  getCombatUnitById,
  getUnitCurrentHp,
  getUnitCurrentShield,
  initializeCombatSessionFromSnapshot,
  setUnitCurrentHp,
  setUnitCurrentShield,
} from './combatState';
import type { CombatSession, CombatStats } from './combatState';
import { BATTLE_LAYER_Z_INDEX } from './battleData';
import {
  buildDamageRequestsFromSkill,
  calculateAndApplyMultiHitDamage,
  calculateMultiHitDamagePreview,
  createSeededRandomSource,
  percentPointsToDecimal,
} from './combat/damage';
import type {
  CombatRandomSource,
  DamageModifier,
  DamageRequest,
  DamageType,
  DamageUnitSnapshot,
  MultiHitDamageRequest,
  MultiHitDamageResult,
  ScalingStatSource,
} from './combat/damage';
import { runAllDamageEngineTests } from './combat/damage/damageTests';
import type { DamageTestSuiteReport } from './combat/damage/damageTests';

export interface DamageLabModalProps {
  /** Authoritative preview CombatSession (used read-only to clone an isolated Lab session). */
  sourceSession: CombatSession;
  onClose: () => void;
}

type LabMode = 'CUSTOM' | 'RIDER_DB';
type ForceFlag = 'AUTO' | 'YES' | 'NO';

interface CustomLabValues {
  attackerAtk: number;
  attackerDef: number;
  attackerMaxHp: number;
  targetDef: number;
  targetCurrentHp: number;
  targetMaxHp: number;
  targetShield: number;
  attackerAttribute: RiderAttribute | 'NEUTRAL';
  targetAttribute: RiderAttribute | 'NEUTRAL';
  scalingStat: ScalingStatSource;
  skillMultiplierPct: number;
  hybridSecondaryStat: 'NONE' | ScalingStatSource;
  hybridSecondaryPct: number;
  damageType: DamageType;
  defensePenetrationPct: number;
  critRatePct: number;
  critDamagePct: number;
  blockRatePct: number;
  damageDealtBonusPct: number;
  damageReceivedReductionPct: number;
  hitCount: number;
  randomSeed: number;
}

const DEFAULT_CUSTOM_VALUES: CustomLabValues = {
  attackerAtk: 300,
  attackerDef: 100,
  attackerMaxHp: 1350,
  targetDef: 100,
  targetCurrentHp: 500,
  targetMaxHp: 1000,
  targetShield: 200,
  attackerAttribute: 'FORCE',
  targetAttribute: 'NATURE',
  scalingStat: 'ATK',
  skillMultiplierPct: 500,
  hybridSecondaryStat: 'NONE',
  hybridSecondaryPct: 0,
  damageType: 'direct',
  defensePenetrationPct: 0,
  critRatePct: 25,
  critDamagePct: 150,
  blockRatePct: 20,
  damageDealtBonusPct: 20,
  damageReceivedReductionPct: 0,
  hitCount: 1,
  randomSeed: 42,
};

function toNumber(raw: string, fallback = 0): number {
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function buildIsolatedLabSession(source: CombatSession): CombatSession {
  if (source.status !== 'ERROR' && source.playerUnits.length > 0 && source.enemyUnits.length > 0) {
    return {
      ...source,
      sessionId: `${source.sessionId}_lab`,
      playerUnits: source.playerUnits.map((u) => ({ ...u })),
      enemyUnits: source.enemyUnits.map((u) => ({ ...u })),
    };
  }
  return initializeCombatSessionFromSnapshot(createDevPrototypeSnapshot(), {
    isDevFixtureSession: true,
  });
}

export const DamageLabModal = memo(function DamageLabModal({
  sourceSession,
  onClose,
}: DamageLabModalProps) {
  const [mode, setMode] = useState<LabMode>('CUSTOM');
  const [custom, setCustom] = useState<CustomLabValues>(DEFAULT_CUSTOM_VALUES);
  const [forceCrit, setForceCrit] = useState<ForceFlag>('YES');
  const [forceBlock, setForceBlock] = useState<ForceFlag>('YES');
  const [rollCounter, setRollCounter] = useState(0);

  // Mode B — Existing Rider Data selections
  const [attackerRiderId, setAttackerRiderId] = useState<string>('heisei_01_kuuga');
  const [attackerFormId, setAttackerFormId] = useState<string>('form_heisei_01_kuuga_base');
  const [attackerLevel, setAttackerLevel] = useState<number>(1);
  const [skillSlot, setSkillSlot] = useState<SkillSlotKey>('ultimateSkill');
  const [rouseStacks, setRouseStacks] = useState<number>(0);
  const [targetHasBurn, setTargetHasBurn] = useState<boolean>(false);
  const [damageEffectIndex, setDamageEffectIndex] = useState<number>(0);

  // Mode B — Isolated Lab Session state for optional "Apply Test Damage"
  const [labSession, setLabSession] = useState<CombatSession>(() =>
    buildIsolatedLabSession(sourceSession)
  );
  const [targetUnitId, setTargetUnitId] = useState<string>(
    () => labSession.enemyUnits[0]?.battleUnitId ?? ''
  );
  const [labShieldInput, setLabShieldInput] = useState<number>(0);

  // Active calculation output
  const [lastResult, setLastResult] = useState<MultiHitDamageResult | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [testReport, setTestReport] = useState<DamageTestSuiteReport | null>(null);

  const attackerRider = RIDER_BY_ID[attackerRiderId] ?? RIDER_DATABASE[0];
  const attackerForms = useMemo(() => getRiderForms(attackerRider.id), [attackerRider.id]);
  const resolvedForm = useMemo(
    () =>
      RIDER_FORMS.find(
        (f) => f.formId === attackerFormId && f.parentRiderId === attackerRider.id
      ) ?? attackerForms[0],
    [attackerFormId, attackerForms, attackerRider.id]
  );

  const resolvedAttackerStats = useMemo(() => {
    const base = resolveFormStats(attackerRider, resolvedForm);
    const lvl = Math.max(1, Math.floor(attackerLevel || 1));
    if (lvl <= 1) return base;
    const growth = attackerRider.statGrowth;
    const delta = lvl - 1;
    return {
      ...base,
      hp: base.hp + growth.hpGrowth * delta,
      attack: base.attack + growth.attackGrowth * delta,
      defense: base.defense + growth.defenseGrowth * delta,
      speed: base.speed + growth.speedGrowth * delta,
    } satisfies CombatStats;
  }, [attackerLevel, attackerRider, resolvedForm]);

  const resolvedAttackerAttribute = useMemo(() => {
    return resolvedForm
      ? resolveEffectiveFormTraits(attackerRider, resolvedForm).attribute
      : attackerRider.attribute;
  }, [attackerRider, resolvedForm]);

  const resolvedSkills = useMemo(
    () => resolveRiderSkills(attackerRider, resolvedForm),
    [attackerRider, resolvedForm]
  );
  const selectedSkillRef = resolvedSkills[skillSlot];
  const selectedSkillDef = selectedSkillRef?.skillId
    ? getSkillById(selectedSkillRef.skillId) ?? selectedSkillRef
    : null;

  const isCritBlockDisabled = mode === 'CUSTOM' && custom.damageType !== 'direct';

  const makeRng = (stepOffset: number): CombatRandomSource => {
    const rng = createSeededRandomSource(custom.randomSeed);
    for (let i = 0; i < stepOffset; i += 1) {
      rng.next();
    }
    return rng;
  };

  const resolveForceBool = (flag: ForceFlag): boolean | undefined => {
    if (flag === 'YES') return true;
    if (flag === 'NO') return false;
    return undefined;
  };

  const buildCustomInputs = (
    overrideHitCount?: number,
    overrideValues?: Partial<CustomLabValues>
  ): {
    attacker: DamageUnitSnapshot;
    target: DamageUnitSnapshot;
    multiRequest: MultiHitDamageRequest;
  } => {
    const v = { ...custom, ...overrideValues };
    const atkAttr = v.attackerAttribute === 'NEUTRAL' ? null : v.attackerAttribute;
    const tgtAttr = v.targetAttribute === 'NEUTRAL' ? null : v.targetAttribute;

    const attacker: DamageUnitSnapshot = {
      battleUnitId: 'lab_custom_attacker',
      side: 'player',
      attribute: atkAttr,
      element: atkAttr,
      effectiveStats: {
        hp: Math.max(1, v.attackerMaxHp),
        attack: v.attackerAtk,
        defense: v.attackerDef,
        speed: 100,
        criticalRate: v.critRatePct,
        criticalDamage: v.critDamagePct,
        effectHitRate: 0,
        effectResistance: 0,
        blockRate: 0,
        healingBonus: 0,
      },
      maxHp: Math.max(1, v.attackerMaxHp),
      currentHp: Math.max(1, v.attackerMaxHp),
      currentShield: 0,
      lifeState: 'alive',
    };

    const target: DamageUnitSnapshot = {
      battleUnitId: 'lab_custom_target',
      side: 'enemy',
      attribute: tgtAttr,
      element: tgtAttr,
      effectiveStats: {
        hp: Math.max(1, v.targetMaxHp),
        attack: 100,
        defense: v.targetDef,
        speed: 100,
        criticalRate: 0,
        criticalDamage: 150,
        effectHitRate: 0,
        effectResistance: 0,
        blockRate: v.blockRatePct,
        healingBonus: 0,
      },
      maxHp: Math.max(1, v.targetMaxHp),
      currentHp: Math.max(0, Math.min(v.targetMaxHp, v.targetCurrentHp)),
      currentShield: Math.max(0, v.targetShield),
      lifeState: v.targetCurrentHp > 0 ? 'alive' : 'defeated',
    };

    const scalingComponents: { stat: ScalingStatSource; multiplier: number }[] = [
      {
        stat: v.scalingStat,
        multiplier: percentPointsToDecimal(v.skillMultiplierPct),
      },
    ];
    if (v.hybridSecondaryStat !== 'NONE' && v.hybridSecondaryPct > 0) {
      scalingComponents.push({
        stat: v.hybridSecondaryStat,
        multiplier: percentPointsToDecimal(v.hybridSecondaryPct),
      });
    }

    const modifiers: DamageModifier[] = [];
    if (v.damageDealtBonusPct !== 0) {
      modifiers.push({
        id: 'lab_dealt_bonus',
        label: `Damage Dealt ${v.damageDealtBonusPct >= 0 ? '+' : ''}${v.damageDealtBonusPct}%`,
        category: 'damageDealtIncrease',
        value: percentPointsToDecimal(v.damageDealtBonusPct),
        appliesToDirect: true,
        appliesToDot: false,
        appliesToTrueDamage: false,
      });
    }
    if (v.damageReceivedReductionPct !== 0) {
      modifiers.push({
        id: 'lab_recv_reduct',
        label: `Damage Received -${v.damageReceivedReductionPct}%`,
        category: 'damageReceivedReduction',
        value: percentPointsToDecimal(v.damageReceivedReductionPct),
        appliesToDirect: true,
        appliesToDot: false,
        appliesToTrueDamage: false,
      });
    }

    const count = Math.max(1, Math.floor(overrideHitCount ?? v.hitCount));
    const singleHit: MultiHitDamageRequest['hits'][number] = {
      damageType: v.damageType,
      scalingComponents,
      defensePenetration: percentPointsToDecimal(v.defensePenetrationPct),
      canCritical: true,
      canBlock: true,
      modifiers,
      forceCritical: resolveForceBool(forceCrit),
      forceBlock: resolveForceBool(forceBlock),
    };

    return {
      attacker,
      target,
      multiRequest: {
        attackerBattleUnitId: attacker.battleUnitId,
        targetBattleUnitId: target.battleUnitId,
        damageSource: 'ultimate',
        hits: Array.from({ length: count }, () => singleHit),
      },
    };
  };

  const adaptedModeBPlan = useMemo(() => {
    if (!selectedSkillDef) return null;
    return buildDamageRequestsFromSkill(
      selectedSkillDef,
      `lab_rider_${attackerRider.id}`,
      targetUnitId || 'lab_target',
      {
        rouseStacks,
        targetHasBurn,
        damageEffectIndex,
      }
    );
  }, [
    attackerRider.id,
    damageEffectIndex,
    rouseStacks,
    selectedSkillDef,
    targetHasBurn,
    targetUnitId,
  ]);

  const runPreviewCalculation = (options?: {
    advanceRoll?: boolean;
    hitCountOverride?: number;
    customOverride?: Partial<CustomLabValues>;
  }) => {
    setLastError(null);
    const nextStep = options?.advanceRoll ? rollCounter + 1 : rollCounter;
    if (options?.advanceRoll) {
      setRollCounter(nextStep);
    }
    const rng = makeRng(nextStep);

    if (mode === 'CUSTOM') {
      const { attacker, target, multiRequest } = buildCustomInputs(
        options?.hitCountOverride,
        options?.customOverride
      );
      const outcome = calculateMultiHitDamagePreview(attacker, target, multiRequest, {
        randomSource: rng,
      });
      if (!outcome.ok) {
        setLastResult(null);
        setLastError(`[${outcome.errorCode}] ${outcome.message}`);
        return;
      }
      setLastResult(outcome.data);
      return;
    }

    // MODE B — Existing Rider Data against selected target in isolated Lab session
    if (!selectedSkillDef) {
      setLastResult(null);
      setLastError(
        `${attackerRider.name} has no ${skillSlot} definition assigned in Skill Database yet (no fabricated skill).`
      );
      return;
    }
    if (!adaptedModeBPlan || !adaptedModeBPlan.hasDamagingEffect || !adaptedModeBPlan.multiHitRequest) {
      setLastResult(null);
      setLastError(
        `"${selectedSkillDef.skillName}" is a non-damaging or unsupported skill in Phase 04.3.2.`
      );
      return;
    }

    const liveTarget = getCombatUnitById(labSession, targetUnitId);
    if (!liveTarget) {
      setLastResult(null);
      setLastError('Select a valid target unit from the isolated Lab session.');
      return;
    }

    const attackerSnap: DamageUnitSnapshot = {
      battleUnitId: `lab_rider_${attackerRider.id}`,
      side: 'player',
      attribute: resolvedAttackerAttribute,
      element: resolvedAttackerAttribute,
      effectiveStats: resolvedAttackerStats,
      maxHp: Math.round(resolvedAttackerStats.hp),
      currentHp: Math.round(resolvedAttackerStats.hp),
      currentShield: 0,
      lifeState: 'alive',
    };

    const targetSnap: DamageUnitSnapshot = {
      battleUnitId: liveTarget.battleUnitId,
      side: liveTarget.side,
      attribute: liveTarget.attribute ?? liveTarget.element,
      element: liveTarget.attribute ?? liveTarget.element,
      effectiveStats: liveTarget.effectiveStats,
      maxHp: liveTarget.maxHp,
      currentHp: getUnitCurrentHp(liveTarget),
      currentShield: getUnitCurrentShield(liveTarget),
      lifeState: liveTarget.lifeState,
    };

    const forcedHits = adaptedModeBPlan.multiHitRequest.hits.map((hit) => ({
      ...hit,
      forceCritical: options?.advanceRoll ? undefined : resolveForceBool(forceCrit),
      forceBlock: options?.advanceRoll ? undefined : resolveForceBool(forceBlock),
    }));

    const outcome = calculateMultiHitDamagePreview(
      attackerSnap,
      targetSnap,
      {
        ...adaptedModeBPlan.multiHitRequest,
        hits: forcedHits,
      },
      { randomSource: rng }
    );

    if (!outcome.ok) {
      setLastResult(null);
      setLastError(`[${outcome.errorCode}] ${outcome.message}`);
      return;
    }
    setLastResult(outcome.data);
  };

  const handleApplyTestDamageToLabSession = () => {
    setLastError(null);
    if (mode !== 'RIDER_DB') {
      setLastError('Switch to Mode B (Existing Rider Data) to apply damage to the isolated Lab session.');
      return;
    }
    if (!adaptedModeBPlan?.multiHitRequest) {
      setLastError('Selected skill has no executable damage request.');
      return;
    }

    const liveTarget = getCombatUnitById(labSession, targetUnitId);
    if (!liveTarget) {
      setLastError('Target unit not found in isolated Lab session.');
      return;
    }

    // Use a session-resident attacker (or clone attacker into isolated session)
    const sessionAttacker = labSession.playerUnits[0];
    if (!sessionAttacker) {
      setLastError('No player unit in isolated Lab session.');
      return;
    }

    const tempAttackerSession: CombatSession = {
      ...labSession,
      playerUnits: [
        {
          ...sessionAttacker,
          riderId: attackerRider.id,
          displayName: attackerRider.name,
          attribute: resolvedAttackerAttribute,
          element: resolvedAttackerAttribute,
          effectiveStats: resolvedAttackerStats,
        },
        ...labSession.playerUnits.slice(1),
      ],
    };

    const hits = adaptedModeBPlan.multiHitRequest.hits.map((h) => ({
      ...h,
      forceCritical: resolveForceBool(forceCrit),
      forceBlock: resolveForceBool(forceBlock),
    }));

    const outcome = calculateAndApplyMultiHitDamage(
      tempAttackerSession,
      {
        ...adaptedModeBPlan.multiHitRequest,
        attackerBattleUnitId: sessionAttacker.battleUnitId,
        targetBattleUnitId: liveTarget.battleUnitId,
        hits,
      },
      { randomSource: makeRng(rollCounter) }
    );

    if (!outcome.ok) {
      setLastError(`[${outcome.errorCode}] ${outcome.message}`);
      return;
    }

    // Restore original playerUnits[0] metadata while keeping updated target HP/Shield/lifeState
    setLabSession({
      ...outcome.data.session,
      playerUnits: labSession.playerUnits,
    });
    setLastResult(outcome.data.result);
  };

  const handleResetAll = () => {
    setCustom(DEFAULT_CUSTOM_VALUES);
    setForceCrit('YES');
    setForceBlock('YES');
    setRollCounter(0);
    setLastResult(null);
    setLastError(null);
  };

  const handleResetLabSession = () => {
    const fresh = buildIsolatedLabSession(sourceSession);
    setLabSession(fresh);
    setTargetUnitId(fresh.enemyUnits[0]?.battleUnitId ?? '');
    setLabShieldInput(0);
    setLastResult(null);
    setLastError(null);
  };

  const handleSetLabTargetShield = (shieldValue: number) => {
    const safeShield = Math.max(0, Math.round(shieldValue));
    setLabShieldInput(safeShield);
    if (!targetUnitId) return;
    setLabSession((prev) => setUnitCurrentShield(prev, targetUnitId, safeShield));
  };

  const handleSetLabTargetHpPercent = (ratio: number) => {
    if (!targetUnitId) return;
    const unit = getCombatUnitById(labSession, targetUnitId);
    if (!unit) return;
    setLabSession((prev) =>
      setUnitCurrentHp(prev, targetUnitId, Math.round(unit.maxHp * ratio))
    );
  };

  const primaryHit = lastResult?.hits[0] ?? null;
  const activeLabTarget = getCombatUnitById(labSession, targetUnitId);

  return (
    <div
      className="damage-lab-backdrop"
      style={{ zIndex: BATTLE_LAYER_Z_INDEX.overlayModal + 2 }}
      role="dialog"
      aria-modal="true"
      aria-label="Developer Damage Lab"
    >
      <div className="damage-lab-modal">
        {/* Header */}
        <div className="damage-lab-header">
          <div>
            <div className="font-pixel text-[9px] tracking-[0.08em] text-[#D4B477]">
              PIXEL RIDER HEROES — DEVELOPER DAMAGE LAB
            </div>
            <div className="mt-0.5 text-[10px] text-[#9299A6]">
              Phase 04.3.2 Authoritative Damage Engine (Dev-Only · Never mutates permanent saves)
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTestReport(runAllDamageEngineTests())}
              className="damage-lab-btn damage-lab-btn-gold"
            >
              RUN VALIDATION SUITE
            </button>
            <button
              type="button"
              onClick={onClose}
              className="damage-lab-btn"
            >
              CLOSE
            </button>
          </div>
        </div>

        {/* Mode Tabs */}
        <div className="damage-lab-mode-bar">
          <button
            type="button"
            onClick={() => {
              setMode('CUSTOM');
              setLastError(null);
            }}
            className={`damage-lab-tab ${mode === 'CUSTOM' ? 'is-active' : ''}`}
          >
            MODE A — CUSTOM TEST VALUES
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('RIDER_DB');
              setLastError(null);
            }}
            className={`damage-lab-tab ${mode === 'RIDER_DB' ? 'is-active' : ''}`}
          >
            MODE B — EXISTING RIDER DATA
          </button>
        </div>

        {/* Main Workspace Grid */}
        <div className="damage-lab-grid">
          {/* LEFT: INPUTS */}
          <div className="damage-lab-panel">
            {mode === 'CUSTOM' ? (
              <div className="space-y-2.5">
                <div className="damage-lab-section-title">CUSTOM COMBAT PARAMETERS</div>
                <div className="damage-lab-form-grid">
                  <label className="damage-lab-field">
                    <span>Attacker ATK</span>
                    <input
                      type="number"
                      min={0}
                      value={custom.attackerAtk}
                      onChange={(e) =>
                        setCustom((p) => ({ ...p, attackerAtk: toNumber(e.target.value) }))
                      }
                    />
                  </label>
                  <label className="damage-lab-field">
                    <span>Attacker DEF</span>
                    <input
                      type="number"
                      min={0}
                      value={custom.attackerDef}
                      onChange={(e) =>
                        setCustom((p) => ({ ...p, attackerDef: toNumber(e.target.value) }))
                      }
                    />
                  </label>
                  <label className="damage-lab-field">
                    <span>Attacker Max HP</span>
                    <input
                      type="number"
                      min={1}
                      value={custom.attackerMaxHp}
                      onChange={(e) =>
                        setCustom((p) => ({ ...p, attackerMaxHp: toNumber(e.target.value, 1) }))
                      }
                    />
                  </label>
                  <label className="damage-lab-field">
                    <span>Target DEF</span>
                    <input
                      type="number"
                      min={0}
                      value={custom.targetDef}
                      onChange={(e) =>
                        setCustom((p) => ({ ...p, targetDef: toNumber(e.target.value) }))
                      }
                    />
                  </label>
                  <label className="damage-lab-field">
                    <span>Target Current HP</span>
                    <input
                      type="number"
                      min={0}
                      value={custom.targetCurrentHp}
                      onChange={(e) =>
                        setCustom((p) => ({ ...p, targetCurrentHp: toNumber(e.target.value) }))
                      }
                    />
                  </label>
                  <label className="damage-lab-field">
                    <span>Target Max HP</span>
                    <input
                      type="number"
                      min={1}
                      value={custom.targetMaxHp}
                      onChange={(e) =>
                        setCustom((p) => ({ ...p, targetMaxHp: toNumber(e.target.value, 1) }))
                      }
                    />
                  </label>
                  <label className="damage-lab-field">
                    <span>Target Shield</span>
                    <input
                      type="number"
                      min={0}
                      value={custom.targetShield}
                      onChange={(e) =>
                        setCustom((p) => ({ ...p, targetShield: toNumber(e.target.value) }))
                      }
                    />
                  </label>
                  <label className="damage-lab-field">
                    <span>Attacker Attribute</span>
                    <select
                      value={custom.attackerAttribute}
                      onChange={(e) =>
                        setCustom((p) => ({
                          ...p,
                          attackerAttribute: e.target.value as RiderAttribute | 'NEUTRAL',
                        }))
                      }
                    >
                      {ATTRIBUTE_ORDER.map((attr) => (
                        <option key={attr} value={attr}>
                          {attr}
                        </option>
                      ))}
                      <option value="NEUTRAL">NEUTRAL</option>
                    </select>
                  </label>
                  <label className="damage-lab-field">
                    <span>Target Attribute</span>
                    <select
                      value={custom.targetAttribute}
                      onChange={(e) =>
                        setCustom((p) => ({
                          ...p,
                          targetAttribute: e.target.value as RiderAttribute | 'NEUTRAL',
                        }))
                      }
                    >
                      {ATTRIBUTE_ORDER.map((attr) => (
                        <option key={attr} value={attr}>
                          {attr}
                        </option>
                      ))}
                      <option value="NEUTRAL">NEUTRAL</option>
                    </select>
                  </label>
                  <label className="damage-lab-field">
                    <span>Primary Scaling Stat</span>
                    <select
                      value={custom.scalingStat}
                      onChange={(e) =>
                        setCustom((p) => ({
                          ...p,
                          scalingStat: e.target.value as ScalingStatSource,
                        }))
                      }
                    >
                      <option value="ATK">ATK</option>
                      <option value="DEF">DEF</option>
                      <option value="MAX_HP">MAX HP</option>
                    </select>
                  </label>
                  <label className="damage-lab-field">
                    <span>Skill Multiplier (%)</span>
                    <input
                      type="number"
                      min={0}
                      value={custom.skillMultiplierPct}
                      onChange={(e) =>
                        setCustom((p) => ({
                          ...p,
                          skillMultiplierPct: toNumber(e.target.value),
                        }))
                      }
                    />
                  </label>
                  <label className="damage-lab-field">
                    <span>Hybrid 2nd Stat (%)</span>
                    <div className="flex gap-1">
                      <select
                        value={custom.hybridSecondaryStat}
                        onChange={(e) =>
                          setCustom((p) => ({
                            ...p,
                            hybridSecondaryStat: e.target.value as 'NONE' | ScalingStatSource,
                          }))
                        }
                        className="w-1/2"
                      >
                        <option value="NONE">NONE</option>
                        <option value="ATK">ATK</option>
                        <option value="DEF">DEF</option>
                        <option value="MAX_HP">HP</option>
                      </select>
                      <input
                        type="number"
                        min={0}
                        value={custom.hybridSecondaryPct}
                        disabled={custom.hybridSecondaryStat === 'NONE'}
                        onChange={(e) =>
                          setCustom((p) => ({
                            ...p,
                            hybridSecondaryPct: toNumber(e.target.value),
                          }))
                        }
                        className="w-1/2"
                      />
                    </div>
                  </label>
                  <label className="damage-lab-field">
                    <span>Damage Type</span>
                    <select
                      value={custom.damageType}
                      onChange={(e) =>
                        setCustom((p) => ({
                          ...p,
                          damageType: e.target.value as DamageType,
                        }))
                      }
                    >
                      <option value="direct">direct</option>
                      <option value="damageOverTime">damageOverTime</option>
                      <option value="true">true</option>
                    </select>
                  </label>
                  <label className="damage-lab-field">
                    <span>Defense Pen (%)</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={custom.defensePenetrationPct}
                      onChange={(e) =>
                        setCustom((p) => ({
                          ...p,
                          defensePenetrationPct: toNumber(e.target.value),
                        }))
                      }
                    />
                  </label>
                  <label className="damage-lab-field">
                    <span>CRIT Rate (%)</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={custom.critRatePct}
                      onChange={(e) =>
                        setCustom((p) => ({ ...p, critRatePct: toNumber(e.target.value) }))
                      }
                    />
                  </label>
                  <label className="damage-lab-field">
                    <span>CRIT DMG (%)</span>
                    <input
                      type="number"
                      min={100}
                      value={custom.critDamagePct}
                      onChange={(e) =>
                        setCustom((p) => ({ ...p, critDamagePct: toNumber(e.target.value, 100) }))
                      }
                    />
                  </label>
                  <label className="damage-lab-field">
                    <span>Block Rate (%)</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={custom.blockRatePct}
                      onChange={(e) =>
                        setCustom((p) => ({ ...p, blockRatePct: toNumber(e.target.value) }))
                      }
                    />
                  </label>
                  <label className="damage-lab-field">
                    <span>DMG Dealt Bonus (%)</span>
                    <input
                      type="number"
                      value={custom.damageDealtBonusPct}
                      onChange={(e) =>
                        setCustom((p) => ({
                          ...p,
                          damageDealtBonusPct: toNumber(e.target.value),
                        }))
                      }
                    />
                  </label>
                  <label className="damage-lab-field">
                    <span>DMG Recv Reduct (%)</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={custom.damageReceivedReductionPct}
                      onChange={(e) =>
                        setCustom((p) => ({
                          ...p,
                          damageReceivedReductionPct: toNumber(e.target.value),
                        }))
                      }
                    />
                  </label>
                  <label className="damage-lab-field">
                    <span>Hit Count</span>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={custom.hitCount}
                      onChange={(e) =>
                        setCustom((p) => ({
                          ...p,
                          hitCount: Math.max(1, Math.min(10, toNumber(e.target.value, 1))),
                        }))
                      }
                    />
                  </label>
                  <label className="damage-lab-field">
                    <span>Random Seed</span>
                    <input
                      type="number"
                      value={custom.randomSeed}
                      onChange={(e) =>
                        setCustom((p) => ({ ...p, randomSeed: toNumber(e.target.value, 1) }))
                      }
                    />
                  </label>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="damage-lab-section-title">
                  EXISTING RIDER & SKILL DATABASE
                </div>
                <div className="damage-lab-form-grid">
                  <label className="damage-lab-field">
                    <span>Rider (RIDER_DATABASE)</span>
                    <select
                      value={attackerRider.id}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setAttackerRiderId(nextId);
                        const forms = getRiderForms(nextId);
                        if (forms[0]) setAttackerFormId(forms[0].formId);
                        setDamageEffectIndex(0);
                      }}
                    >
                      {RIDER_DATABASE.map((r) => (
                        <option key={r.id} value={r.id}>
                          #{String(r.eraIndex).padStart(2, '0')} {r.name} ({r.attribute} · {r.class})
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="damage-lab-field">
                    <span>Form</span>
                    <select
                      value={resolvedForm?.formId ?? ''}
                      onChange={(e) => setAttackerFormId(e.target.value)}
                    >
                      {attackerForms.map((f) => (
                        <option key={f.formId} value={f.formId}>
                          {f.formName}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="damage-lab-field">
                    <span>Preview Level</span>
                    <input
                      type="number"
                      min={1}
                      max={60}
                      value={attackerLevel}
                      onChange={(e) =>
                        setAttackerLevel(Math.max(1, Math.min(60, toNumber(e.target.value, 1))))
                      }
                    />
                  </label>

                  <label className="damage-lab-field">
                    <span>Skill Slot</span>
                    <select
                      value={skillSlot}
                      onChange={(e) => {
                        setSkillSlot(e.target.value as SkillSlotKey);
                        setDamageEffectIndex(0);
                      }}
                    >
                      {SKILL_SLOT_ORDER.map((meta) => (
                        <option key={meta.slotKey} value={meta.slotKey}>
                          {meta.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {/* Resolved Rider Stats Summary */}
                <div className="damage-lab-info-box">
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-[#E8E9ED]">
                    <span>Attr: <strong className="text-[#D4B477]">{resolvedAttackerAttribute}</strong></span>
                    <span>HP: <strong>{resolvedAttackerStats.hp}</strong></span>
                    <span>ATK: <strong>{resolvedAttackerStats.attack}</strong></span>
                    <span>DEF: <strong>{resolvedAttackerStats.defense}</strong></span>
                    <span>CRIT: <strong>{resolvedAttackerStats.criticalRate}%</strong></span>
                    <span>CDMG: <strong>{resolvedAttackerStats.criticalDamage}%</strong></span>
                  </div>
                </div>

                {/* Selected Skill Info & Unsupported Effects */}
                {selectedSkillDef ? (
                  <div className="damage-lab-info-box space-y-1">
                    <div className="flex items-center justify-between text-[10px]">
                      <strong className="text-[#D4B477]">{selectedSkillDef.skillName}</strong>
                      <span className="text-[#9299A6]">{selectedSkillDef.skillId}</span>
                    </div>
                    <p className="text-[10px] leading-snug text-[#E8E9ED]/85">
                      {selectedSkillDef.description}
                    </p>

                    {/* Optional contextual condition toggles */}
                    {selectedSkillDef.effects.some(
                      (ef) => ef.effectType === 'CONDITIONAL_EFFECT' && ef.statusEffectId === 'BURN'
                    ) && (
                      <label className="mt-1 flex items-center gap-1.5 text-[10px] text-[#FFD064]">
                        <input
                          type="checkbox"
                          checked={targetHasBurn}
                          onChange={(e) => setTargetHasBurn(e.target.checked)}
                        />
                        Simulate target afflicted with Burn (+conditional damage)
                      </label>
                    )}

                    {selectedSkillDef.effects.some(
                      (ef) => typeof ef.perStackScalingMultiplier === 'number'
                    ) && (
                      <label className="mt-1 flex items-center gap-2 text-[10px] text-[#75C8F5]">
                        <span>Rouse Stacks (0–5):</span>
                        <input
                          type="number"
                          min={0}
                          max={5}
                          value={rouseStacks}
                          onChange={(e) =>
                            setRouseStacks(Math.max(0, Math.min(5, toNumber(e.target.value, 0))))
                          }
                          className="w-12 border border-[#303642] bg-[#0C0E12] px-1 text-[#E8E9ED]"
                        />
                      </label>
                    )}

                    {selectedSkillDef.effects.filter((e) => e.effectType === 'DAMAGE').length > 1 && (
                      <label className="mt-1 flex items-center gap-2 text-[10px] text-[#E8E9ED]">
                        <span>Damage Component:</span>
                        <select
                          value={damageEffectIndex}
                          onChange={(e) => setDamageEffectIndex(toNumber(e.target.value, 0))}
                          className="border border-[#303642] bg-[#0C0E12] px-1 text-[#E8E9ED]"
                        >
                          {selectedSkillDef.effects
                            .filter((e) => e.effectType === 'DAMAGE')
                            .map((e, idx) => (
                              <option key={idx} value={idx}>
                                #{idx + 1}: {e.note ?? e.target} (
                                {Math.round((e.scalingMultiplier ?? 0) * 100)}% {e.scalingStat})
                              </option>
                            ))}
                        </select>
                      </label>
                    )}

                    {adaptedModeBPlan && adaptedModeBPlan.unsupportedEffects.length > 0 && (
                      <div className="mt-1 border-t border-[#303642] pt-1 text-[9.5px] text-[#EAB308]">
                        <div className="font-semibold">UNSUPPORTED / DEFERRED EFFECTS:</div>
                        <ul className="list-disc pl-4">
                          {adaptedModeBPlan.unsupportedEffects.map((msg, idx) => (
                            <li key={idx}>{msg}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="damage-lab-info-box text-[10px] text-[#EAB308]">
                    No skill definition assigned for {attackerRider.name} ({skillSlot}) in Skill
                    Database yet. Missing definitions are never fabricated.
                  </div>
                )}

                {/* Isolated Lab Session Target Selector */}
                <div className="damage-lab-section-title pt-1">
                  ISOLATED LAB SESSION TARGET
                </div>
                <div className="damage-lab-form-grid">
                  <label className="damage-lab-field col-span-2">
                    <span>Target Combat Unit</span>
                    <select
                      value={targetUnitId}
                      onChange={(e) => setTargetUnitId(e.target.value)}
                    >
                      {labSession.enemyUnits.map((u) => (
                        <option key={u.battleUnitId} value={u.battleUnitId}>
                          {u.slotId} · {u.displayName} (HP {getUnitCurrentHp(u)}/{u.maxHp}, DEF{' '}
                          {u.effectiveStats.defense}, SHD {getUnitCurrentShield(u)}, {u.lifeState.toUpperCase()})
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {activeLabTarget && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[9.5px]">
                    <span className="text-[#9299A6]">Lab Target Controls:</span>
                    <button
                      type="button"
                      onClick={() => handleSetLabTargetHpPercent(1)}
                      className="damage-lab-mini-btn"
                    >
                      HP 100%
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSetLabTargetHpPercent(0.1)}
                      className="damage-lab-mini-btn"
                    >
                      HP 10%
                    </button>
                    <label className="inline-flex items-center gap-1 text-[#75C8F5]">
                      <span>Shield:</span>
                      <input
                        type="number"
                        min={0}
                        value={labShieldInput}
                        onChange={(e) => handleSetLabTargetShield(toNumber(e.target.value, 0))}
                        className="w-16 border border-[#303642] bg-[#0C0E12] px-1 py-0.5 text-[#E8E9ED]"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={handleResetLabSession}
                      className="damage-lab-mini-btn ml-auto"
                    >
                      RESET LAB SESSION
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Shared Developer Controls (Section 33) */}
            <div className="mt-3 border-t border-[#303642] pt-2.5 space-y-2">
              <div className="damage-lab-section-title">DEVELOPER CONTROLS</div>
              <div className="flex flex-wrap items-center gap-3 text-[10px]">
                <label className="flex items-center gap-1">
                  <span className="text-[#FFD064]">Force Critical:</span>
                  <select
                    value={isCritBlockDisabled ? 'NO' : forceCrit}
                    disabled={isCritBlockDisabled}
                    onChange={(e) => setForceCrit(e.target.value as ForceFlag)}
                    className="border border-[#303642] bg-[#0C0E12] px-1.5 py-0.5 text-[#E8E9ED]"
                  >
                    <option value="AUTO">AUTO (RNG)</option>
                    <option value="YES">YES</option>
                    <option value="NO">NO</option>
                  </select>
                </label>

                <label className="flex items-center gap-1">
                  <span className="text-[#75C8F5]">Force Block:</span>
                  <select
                    value={isCritBlockDisabled ? 'NO' : forceBlock}
                    disabled={isCritBlockDisabled}
                    onChange={(e) => setForceBlock(e.target.value as ForceFlag)}
                    className="border border-[#303642] bg-[#0C0E12] px-1.5 py-0.5 text-[#E8E9ED]"
                  >
                    <option value="AUTO">AUTO (RNG)</option>
                    <option value="YES">YES</option>
                    <option value="NO">NO</option>
                  </select>
                </label>
                {isCritBlockDisabled && (
                  <span className="text-[9px] text-[#9299A6]">
                    (Disabled for {custom.damageType})
                  </span>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => runPreviewCalculation()}
                  className="damage-lab-btn damage-lab-btn-gold"
                >
                  CALCULATE DAMAGE
                </button>
                <button
                  type="button"
                  onClick={() => runPreviewCalculation({ advanceRoll: true })}
                  className="damage-lab-btn"
                >
                  ROLL HIT (#{rollCounter})
                </button>
                {mode === 'CUSTOM' && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setCustom((p) => ({ ...p, hitCount: 3 }));
                        runPreviewCalculation({ hitCountOverride: 3 });
                      }}
                      className="damage-lab-btn"
                    >
                      TEST MULTI-HIT (×3)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const patch = { targetShield: 400, targetCurrentHp: 2000, targetMaxHp: 2000 };
                        setCustom((p) => ({ ...p, ...patch }));
                        runPreviewCalculation({ customOverride: patch });
                      }}
                      className="damage-lab-btn"
                    >
                      PREVIEW SHIELD
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const patch = { targetShield: 0, targetCurrentHp: 100, targetMaxHp: 1000 };
                        setCustom((p) => ({ ...p, ...patch }));
                        runPreviewCalculation({ customOverride: patch });
                      }}
                      className="damage-lab-btn"
                    >
                      PREVIEW OVERKILL
                    </button>
                  </>
                )}
                {mode === 'RIDER_DB' && (
                  <button
                    type="button"
                    onClick={handleApplyTestDamageToLabSession}
                    className="damage-lab-btn damage-lab-btn-danger"
                  >
                    APPLY TEST DAMAGE (LAB SESSION)
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleResetAll}
                  className="damage-lab-btn"
                >
                  RESET
                </button>
              </div>
            </div>
          </div>

          {/* RIGHT: BREAKDOWN */}
          <div className="damage-lab-panel flex flex-col gap-2.5">
            <div className="damage-lab-section-title">CALCULATION BREAKDOWN</div>

            {lastError && (
              <div className="border border-[#EF4444] bg-[#241215] px-2.5 py-2 text-[10px] text-[#FCA5A5]">
                {lastError}
              </div>
            )}

            {!lastResult && !lastError && (
              <div className="border border-[#303642] bg-[#0C0E12] px-3 py-6 text-center text-[10px] text-[#9299A6]">
                Configure parameters and click <strong>CALCULATE DAMAGE</strong> or{' '}
                <strong>ROLL HIT</strong> to inspect the authoritative Damage Engine breakdown.
              </div>
            )}

            {lastResult && primaryHit && (
              <>
                {/* Primary / Summary Table */}
                <div className="damage-lab-breakdown-box">
                  <div className="damage-lab-kv-row">
                    <span>RAW DAMAGE</span>
                    <span className="tabular-nums text-[#E8E9ED]">
                      {lastResult.hits.length === 1
                        ? primaryHit.rawDamage
                        : `${primaryHit.rawDamage} × ${lastResult.hits.length} hits`}
                    </span>
                  </div>
                  <div className="damage-lab-kv-row">
                    <span>EFFECTIVE DEF</span>
                    <span className="tabular-nums text-[#E8E9ED]">
                      {primaryHit.effectiveDefense.toFixed(0)} (base {primaryHit.targetDefense}, pen{' '}
                      {Math.round(primaryHit.defensePenetration * 100)}%)
                    </span>
                  </div>
                  <div className="damage-lab-kv-row">
                    <span>DEFENSE MULTIPLIER</span>
                    <span className="tabular-nums text-[#E8E9ED]">
                      {primaryHit.defenseMultiplier.toFixed(4)}
                    </span>
                  </div>
                  <div className="damage-lab-kv-row">
                    <span>ATTRIBUTE MULTIPLIER</span>
                    <span className="tabular-nums text-[#E8E9ED]">
                      {primaryHit.attributeMultiplier.toFixed(2)} ({primaryHit.attributeRelationship.toUpperCase()})
                    </span>
                  </div>

                  {lastResult.hits.length === 1 && (
                    <>
                      <div className="damage-lab-kv-row">
                        <span>CRITICAL MULTIPLIER</span>
                        <span className="tabular-nums text-[#FFD064]">
                          {primaryHit.criticalMultiplier.toFixed(2)}{' '}
                          <span className="damage-lab-tag">
                            {primaryHit.isCritical ? 'CRITICAL' : 'NORMAL'}
                          </span>
                        </span>
                      </div>
                      <div className="damage-lab-kv-row">
                        <span>BLOCK MULTIPLIER</span>
                        <span className="tabular-nums text-[#75C8F5]">
                          {primaryHit.blockMultiplier.toFixed(2)}{' '}
                          <span className="damage-lab-tag">
                            {primaryHit.isBlocked ? 'BLOCKED' : 'UNBLOCKED'}
                          </span>
                        </span>
                      </div>
                    </>
                  )}

                  <div className="damage-lab-kv-row">
                    <span>DAMAGE BONUS</span>
                    <span className="tabular-nums text-[#E8E9ED]">
                      {primaryHit.damageModifierMultiplier.toFixed(2)}
                    </span>
                  </div>

                  <div className="damage-lab-kv-row border-t border-[#303642] pt-1 font-semibold">
                    <span>CALCULATED DAMAGE</span>
                    <span className="tabular-nums text-[#D4B477]">
                      {lastResult.totalCalculatedDamage}
                    </span>
                  </div>
                  <div className="damage-lab-kv-row">
                    <span>SHIELD ABSORBED</span>
                    <span className="tabular-nums text-[#75C8F5]">
                      {lastResult.totalShieldAbsorbed} ({lastResult.shieldBefore} → {lastResult.shieldAfter})
                    </span>
                  </div>
                  <div className="damage-lab-kv-row">
                    <span>ACTUAL HP LOSS</span>
                    <span className="tabular-nums text-[#EF4444]">
                      {lastResult.totalActualHpLoss}
                    </span>
                  </div>
                  <div className="damage-lab-kv-row">
                    <span>OVERKILL DAMAGE</span>
                    <span className="tabular-nums text-[#FFD064]">
                      {lastResult.totalOverkillDamage}
                    </span>
                  </div>
                  <div className="damage-lab-kv-row">
                    <span>REMAINING HP</span>
                    <span className="tabular-nums text-[#E8E9ED]">
                      {lastResult.hpAfter} (from {lastResult.hpBefore})
                    </span>
                  </div>
                  <div className="damage-lab-kv-row border-t border-[#303642] pt-1">
                    <span>TARGET STATE</span>
                    <span
                      className={`font-pixel text-[8px] ${
                        lastResult.targetDefeated ? 'text-[#EF4444]' : 'text-[#35B966]'
                      }`}
                    >
                      {lastResult.targetDefeated ? 'DEFEATED' : 'ALIVE'}
                    </span>
                  </div>
                </div>

                {/* Multi-Hit Individual Breakdown */}
                <div className="damage-lab-section-title">
                  HIT LOG ({lastResult.hits.length} EXECUTED · {lastResult.skippedHits} SKIPPED)
                </div>
                <div className="text-[9px] text-[#9299A6]">
                  Execution ID: <span className="font-mono text-[#E8E9ED]">{lastResult.abilityExecutionId}</span>
                </div>
                <div className="max-h-44 space-y-1 overflow-y-auto pr-1">
                  {lastResult.hits.map((hit) => (
                    <div key={hit.calculationId} className="damage-lab-hit-row">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#D4B477]">
                          HIT #{hit.hitIndex} · DMG {hit.calculatedDamage}
                        </span>
                        <span className="flex flex-wrap gap-1 text-[8.5px]">
                          <span className={hit.isCritical ? 'text-[#FFD064]' : 'text-[#9299A6]'}>
                            [{hit.isCritical ? `CRITICAL ×${hit.criticalMultiplier.toFixed(2)}` : 'NORMAL'}]
                          </span>
                          <span className={hit.isBlocked ? 'text-[#75C8F5]' : 'text-[#9299A6]'}>
                            [{hit.isBlocked ? 'BLOCKED ×0.50' : 'UNBLOCKED'}]
                          </span>
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap gap-x-3 tabular-nums text-[9px] text-[#9299A6]">
                        <span>Shield: {hit.shieldBefore}→{hit.shieldAfter} (abs {hit.shieldAbsorbed})</span>
                        <span>HP: {hit.hpBefore}→{hit.hpAfter} (-{hit.actualHpLoss})</span>
                        {hit.overkillDamage > 0 && (
                          <span className="text-[#FFD064]">Overkill: {hit.overkillDamage}</span>
                        )}
                        {hit.targetDefeated && (
                          <span className="font-semibold text-[#EF4444]">DEFEATED</span>
                        )}
                      </div>
                    </div>
                  ))}
                  {lastResult.skippedHits > 0 && (
                    <div className="border border-[#303642] bg-[#0C0E12] px-2 py-1 text-[9.5px] text-[#9299A6]">
                      [{lastResult.skippedHits} remaining Hit(s) skipped — target already DEFEATED]
                    </div>
                  )}
                </div>
              </>
            )}

            {/* Validation Suite Output */}
            {testReport && (
              <div className="mt-1 border-t border-[#303642] pt-2">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="damage-lab-section-title mb-0">
                    VALIDATION SUITE ({testReport.passed}/{testReport.total} PASSED)
                  </span>
                  <span
                    className={
                      testReport.failed === 0 ? 'text-[#35B966] font-semibold' : 'text-[#EF4444] font-semibold'
                    }
                  >
                    {testReport.failed === 0 ? 'ALL PASSED' : `${testReport.failed} FAILED`}
                  </span>
                </div>
                <ul className="mt-1 max-h-36 space-y-1 overflow-y-auto pr-1 text-[9px]">
                  {testReport.results.map((r) => (
                    <li
                      key={r.id}
                      className={`border px-1.5 py-1 ${
                        r.passed
                          ? 'border-[#253B2F] bg-[#101A14] text-[#E8E9ED]'
                          : 'border-[#5B2121] bg-[#241215] text-[#FCA5A5]'
                      }`}
                    >
                      <div className="flex justify-between gap-2 font-semibold">
                        <span>{r.name}</span>
                        <span className={r.passed ? 'text-[#35B966]' : 'text-[#EF4444]'}>
                          {r.passed ? 'PASS' : 'FAIL'}
                        </span>
                      </div>
                      <div className="text-[#9299A6]">{r.details}</div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});

export default DamageLabModal;
