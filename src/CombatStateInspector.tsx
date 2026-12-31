/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { memo, useEffect, useMemo, useState } from 'react';
import {
  getAllCombatUnits,
  getCombatUnitById,
  getUnitCurrentShield,
  getUnitRemainingWaitMs,
} from './combatState';
import type { CombatEventRecord, CombatSession, CombatUnit } from './combatState';
import { selectActionOrderEntries } from './combat/simulation';
import type { CombatSimulationDriver } from './combat/simulation';
import { previewSideTargetProbabilities } from './combat/targeting';
import { BATTLE_LAYER_Z_INDEX } from './battleData';
import AttributeLabModal from './AttributeLabModal';
import Batch02InspectorModal from './Batch02InspectorModal';
import DamageLabModal from './DamageLabModal';
import TargetingLabModal from './TargetingLabModal';

export interface CombatStateInspectorProps {
  session: CombatSession;
  driver?: CombatSimulationDriver | null;
  onSetUnitHpRatio: (battleUnitId: string, ratio: number) => void;
  onReinitialize: () => void;
  /** Developer-only Phase 04.9-P0 Kuuga animation prototype toggle. */
  kuugaProtoEnabled?: boolean;
  onToggleKuugaProto?: () => void;
  onPreviewKuugaCutIn?: () => void;
}

type InspectorTab = 'timing' | 'log';

function formatSec(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return '—';
  return `${value.toFixed(decimals)}s`;
}

function formatMsAsSec(ms: number | null | undefined, decimals = 2): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '—';
  return `${(ms / 1000).toFixed(decimals)}s`;
}

function SkillAvailabilityBadges({ unit }: { unit: CombatUnit }) {
  const entries: { key: 'B' | 'A' | 'U' | 'P'; available: boolean; title: string }[] = [
    {
      key: 'B',
      available: unit.skills.basicAttack.available,
      title:
        unit.skills.basicAttack.definition?.skillName ??
        unit.skills.basicAttack.missingReason ??
        (unit.isTemporaryFixture ? 'Dev Enemy Basic Fixture' : 'Missing'),
    },
    {
      key: 'A',
      available: unit.skills.activeSkill.available,
      title: unit.skills.activeSkill.definition?.skillName ?? unit.skills.activeSkill.missingReason ?? 'Missing',
    },
    {
      key: 'U',
      available: unit.skills.ultimateSkill.available,
      title: unit.skills.ultimateSkill.definition?.skillName ?? unit.skills.ultimateSkill.missingReason ?? 'Missing',
    },
    {
      key: 'P',
      available: unit.skills.passiveSkill.available,
      title: unit.skills.passiveSkill.definition?.skillName ?? unit.skills.passiveSkill.missingReason ?? 'Missing',
    },
  ];

  return (
    <span className="inline-flex gap-0.5" aria-label="Skill availability">
      {entries.map((e) => (
        <span
          key={e.key}
          title={`${e.key}: ${e.title}`}
          className={`combat-inspector-skill-badge ${
            e.available ? 'is-available' : 'is-missing'
          }`}
        >
          {e.key}
        </span>
      ))}
    </span>
  );
}

function formatLogDetail(event: CombatEventRecord, session: CombatSession): string {
  if (event.damageResult) {
    const d = event.damageResult;
    const actor = getCombatUnitById(session, d.attackerBattleUnitId);
    const target = getCombatUnitById(session, d.targetBattleUnitId);
    const flags = [
      d.isCritical ? 'CRIT' : null,
      d.isBlocked ? 'BLK' : null,
      d.shieldAbsorbed > 0 ? `SHD-${d.shieldAbsorbed}` : null,
      d.targetDefeated ? 'KO' : null,
    ]
      .filter(Boolean)
      .join(' ');
    return `${actor?.slotId ?? '?'}→${target?.slotId ?? '?'} ${d.calculatedDamage}dmg (HP-${d.actualHpLoss})${flags ? ` [${flags}]` : ''}`;
  }

  if (event.message) {
    return event.message;
  }

  if (event.type === 'TARGET_RESOLVED' && event.payload) {
    const rule = String(event.payload.appliedTargetRule ?? 'weighted_random');
    return `[${rule.toUpperCase()}] → ${event.targetBattleUnitId ?? '?'}`;
  }

  const actor = event.actorBattleUnitId
    ? getCombatUnitById(session, event.actorBattleUnitId)
    : null;
  const target = event.targetBattleUnitId
    ? getCombatUnitById(session, event.targetBattleUnitId)
    : null;
  if (actor && target) return `${actor.slotId} ${actor.displayName} → ${target.slotId} ${target.displayName}`;
  if (actor) return `${actor.slotId} ${actor.displayName}`;
  return '';
}

/**
 * Developer-ONLY Combat State, Action Timing Inspector & Bounded Combat Log
 * (Phase 04.3.1 + 04.3.2 Damage Lab + 04.3.3 Simulation Clock).
 * Strictly gated by `import.meta.env.DEV && debugMode` in BattleScreen.
 * Subscribes directly to driver ticks so the Battlefield itself never rerenders at 20Hz.
 */
export const CombatStateInspector = memo(function CombatStateInspector({
  session,
  driver = null,
  onSetUnitHpRatio,
  onReinitialize,
  kuugaProtoEnabled = false,
  onToggleKuugaProto,
  onPreviewKuugaCutIn,
}: CombatStateInspectorProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [activeTab, setActiveTab] = useState<InspectorTab>('timing');
  const [attributeLabOpen, setAttributeLabOpen] = useState(false);
  const [batch02Open, setBatch02Open] = useState(false);
  const [damageLabOpen, setDamageLabOpen] = useState(false);
  const [targetingLabOpen, setTargetingLabOpen] = useState(false);
  const [liveSession, setLiveSession] = useState<CombatSession>(session);

  useEffect(() => {
    setLiveSession(session);
  }, [session]);

  useEffect(() => {
    if (!driver || collapsed) return;
    setLiveSession(driver.getSession());
    return driver.subscribe((next) => {
      setLiveSession(next);
    });
  }, [driver, collapsed]);

  const current = liveSession;

  const actionOrder = useMemo(() => selectActionOrderEntries(current), [current]);
  const playerTargetPreview = useMemo(
    () =>
      previewSideTargetProbabilities(current, 'player')
        .filter((c) => c.eligible)
        .map((c) => `${c.slotId}:${Math.round(c.firstSelectionProbability * 100)}%`)
        .join(' '),
    [current]
  );
  const enemyTargetPreview = useMemo(
    () =>
      previewSideTargetProbabilities(current, 'enemy')
        .filter((c) => c.eligible)
        .map((c) => `${c.slotId}:${Math.round(c.firstSelectionProbability * 100)}%`)
        .join(' '),
    [current]
  );
  const allUnits = useMemo(() => getAllCombatUnits(current), [current]);
  const activeAction = current.activeAction;
  const lockOwnerUnit = activeAction
    ? getCombatUnitById(current, activeAction.actorBattleUnitId)
    : null;
  const lockedTargetUnit = activeAction
    ? getCombatUnitById(current, activeAction.targetBattleUnitId)
    : null;

  const reversedLog = useMemo(
    () => [...current.events].reverse(),
    [current.events]
  );

  return (
    <>
      <aside
        className={`combat-inspector ${collapsed ? 'combat-inspector-collapsed' : ''}`}
        style={{ zIndex: BATTLE_LAYER_Z_INDEX.debugOverlay + 1 }}
        aria-label="Developer Combat State Inspector"
      >
        <div className="combat-inspector-header">
          <span className="font-pixel text-[8px] tracking-wider text-[#D4B477]">
            DEV COMBAT INSPECTOR
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setAttributeLabOpen(true)}
              className="combat-inspector-btn border-[#22C55E] text-[#22C55E]"
              title="Open Phase 03.4.2-C Developer Attribute Lab"
            >
              ATTR LAB
            </button>
            <button
              type="button"
              onClick={() => setBatch02Open(true)}
              className="combat-inspector-btn border-[#EAB308] text-[#EAB308]"
              title="Open Phase 03.4.3 Batch 02 Developer Inspector"
            >
              BATCH 02
            </button>
            <button
              type="button"
              onClick={() => setTargetingLabOpen(true)}
              className="combat-inspector-btn border-[#45D9FF] text-[#45D9FF]"
              title="Open Phase 04.3.3-A Advanced Targeting Lab"
            >
              TARGET LAB
            </button>
            <button
              type="button"
              onClick={() => setDamageLabOpen(true)}
              className="combat-inspector-btn border-[#D4B477] text-[#D4B477]"
              title="Open Phase 04.3.2 Developer Damage Lab"
            >
              DAMAGE LAB
            </button>
            {onToggleKuugaProto && (
              <button
                type="button"
                onClick={onToggleKuugaProto}
                aria-pressed={kuugaProtoEnabled}
                className={`combat-inspector-btn ${
                  kuugaProtoEnabled
                    ? 'border-[#EF4444] bg-[#EF4444]/20 text-[#FCA5A5]'
                    : 'border-[#303642] text-[#9299A6]'
                }`}
                title="Toggle Phase 04.9-P0 Kuuga Sprite Sheet Animation Prototype"
              >
                KUUGA ANIM {kuugaProtoEnabled ? 'ON' : 'OFF'}
              </button>
            )}
            {onPreviewKuugaCutIn && (
              <button
                type="button"
                onClick={onPreviewKuugaCutIn}
                className="combat-inspector-btn border-[#FFC857] text-[#FFC857]"
                title="Preview Kuuga Mighty Kick Full Art Cut-In"
              >
                CUT-IN
              </button>
            )}
            <button
              type="button"
              onClick={onReinitialize}
              className="combat-inspector-btn"
              title="Reinitialize temporary combat session"
            >
              REINIT
            </button>
            <button
              type="button"
              onClick={() => setCollapsed((prev) => !prev)}
              className="combat-inspector-btn"
            >
              {collapsed ? 'SHOW' : 'HIDE'}
            </button>
          </div>
        </div>

        {!collapsed && (
          <>
            <div className="combat-inspector-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'timing'}
                onClick={() => setActiveTab('timing')}
                className={`combat-inspector-tab ${activeTab === 'timing' ? 'is-active' : ''}`}
              >
                TIMING ({allUnits.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'log'}
                onClick={() => setActiveTab('log')}
                className={`combat-inspector-tab ${activeTab === 'log' ? 'is-active' : ''}`}
              >
                LOG ({current.events.length}/100)
              </button>
            </div>

            <div className="combat-inspector-body">
              {/* GLOBAL SESSION & CLOCK INFO */}
              <div className="combat-inspector-section">
                <div className="combat-inspector-section-title">SESSION & CLOCK</div>
                <div className="combat-inspector-kv-grid">
                  <span>Phase / Status</span>
                  <span className="text-[#45D9FF]">
                    {current.phase.toUpperCase()} / {current.status}
                    {current.isDevFixtureSession ? ' (DEV)' : ''}
                  </span>
                  <span>Sim Time</span>
                  <span className="tabular-nums text-[#E8E9ED]">
                    {formatMsAsSec(current.simulationTimeMs, 3)}
                    {current.phase === 'opening'
                      ? ` (Open ${formatMsAsSec(current.openingRemainingMs, 2)})`
                      : ''}
                  </span>
                  <span>Speed / Pause</span>
                  <span className="tabular-nums text-[#E8E9ED]">
                    ×{current.battleSpeed} · {current.isPaused ? 'PAUSED' : 'ACTIVE'}
                  </span>
                  <span>Action Lock</span>
                  <span className="truncate text-[#E8E9ED]">
                    {lockOwnerUnit
                      ? `${lockOwnerUnit.slotId} ${lockOwnerUnit.displayName} [${activeAction?.phase}]`
                      : 'FREE'}
                  </span>
                  <span>Locked Target</span>
                  <span className="truncate text-[#E8E9ED]">
                    {lockedTargetUnit
                      ? `${lockedTargetUnit.slotId} ${lockedTargetUnit.displayName}`
                      : '—'}
                  </span>
                  <span>Target Odds (P→E)</span>
                  <span className="truncate tabular-nums text-[#45D9FF]" title={playerTargetPreview}>
                    {playerTargetPreview || '—'}
                  </span>
                  <span>Target Odds (E→P)</span>
                  <span className="truncate tabular-nums text-[#F06A6A]" title={enemyTargetPreview}>
                    {enemyTargetPreview || '—'}
                  </span>
                  <span>Outcome</span>
                  <span className="uppercase text-[#D4B477]">
                    {current.battleOutcome ?? 'ONGOING'}
                  </span>
                </div>
              </div>

              {activeTab === 'timing' ? (
                <>
                  {/* FUTURE HSR ACTION ORDER SELECTOR (READ-ONLY) */}
                  <div className="combat-inspector-section">
                    <div className="combat-inspector-section-title">
                      ACTION ORDER SELECTOR ({actionOrder.length})
                    </div>
                    {actionOrder.length === 0 ? (
                      <div className="text-[9px] text-[#9299A6]">No eligible units</div>
                    ) : (
                      <ol className="combat-inspector-order-list">
                        {actionOrder.map((entry, idx) => (
                          <li
                            key={entry.battleUnitId}
                            className={`combat-inspector-order-item ${
                              entry.side === 'player' ? 'is-player' : 'is-enemy'
                            }`}
                          >
                            <span className="tabular-nums text-[#9299A6]">{idx + 1}.</span>
                            <span className="truncate font-semibold text-[#E8E9ED]">
                              {entry.slotId} {entry.displayName}
                            </span>
                            <span className="ml-auto tabular-nums text-[8px] text-[#9299A6]">
                              {entry.actionState.toUpperCase()}
                            </span>
                            <span className="tabular-nums text-[#D4B477]">
                              {entry.isExecuting
                                ? 'EXEC ★'
                                : formatMsAsSec(entry.remainingWaitMs, 2)}
                            </span>
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>

                  {/* PER-UNIT ACTION TIMING INSPECTOR */}
                  <div className="combat-inspector-section">
                    <div className="combat-inspector-section-title">
                      UNIT TIMING ({allUnits.length})
                    </div>
                    <div className="flex flex-col gap-1.5">
                      {allUnits.map((unit) => {
                        const remWaitMs = getUnitRemainingWaitMs(unit, current.simulationTimeMs);
                        return (
                          <div
                            key={unit.battleUnitId}
                            className={`combat-inspector-unit ${
                              unit.lifeState === 'defeated' ? 'is-defeated' : ''
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span
                                className={`font-semibold ${
                                  unit.side === 'player' ? 'text-[#45D9FF]' : 'text-[#F06A6A]'
                                }`}
                              >
                                {unit.slotId} · {unit.displayName}
                              </span>
                              <span className="text-[8px] uppercase text-[#9299A6]">
                                {unit.position} · {unit.lifeState}
                              </span>
                            </div>
                            <div
                              className="mt-0.5 truncate font-mono text-[7.5px] text-[#9299A6]"
                              title={unit.battleUnitId}
                            >
                              {unit.battleUnitId}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[8.5px] text-[#E8E9ED]">
                              <span className="tabular-nums font-semibold">
                                HP {unit.currentHp}/{unit.maxHp}
                              </span>
                              {getUnitCurrentShield(unit) > 0 && (
                                <span className="tabular-nums font-semibold text-[#69B9EF]">
                                  SHD {getUnitCurrentShield(unit)}
                                </span>
                              )}
                              <span className="tabular-nums text-[#D4B477]">
                                {unit.actionTiming.actionState.toUpperCase()}
                              </span>
                              <span className="tabular-nums text-[#9299A6]">
                                Acts:{unit.actionTiming.completedActionCount}
                              </span>
                            </div>
                            {(unit.reviveCharges?.length || 0) > 0 && (
                              <div className="mt-0.5 text-[7.5px] text-[#6EE7B7]">
                                Self-Revive: {unit.reviveCharges!.reduce((s, c) => s + c.remainingActivations, 0)}x
                              </div>
                            )}
                            <div className="mt-0.5 flex flex-wrap gap-x-2 tabular-nums text-[8px] text-[#9299A6]">
                              <span>SPD {unit.effectiveStats.speed}</span>
                              <span>Int {formatMsAsSec(unit.actionTiming.actionIntervalMs, 2)}</span>
                              <span>Wait {formatMsAsSec(remWaitMs, 2)}</span>
                              <span>Rdy {formatMsAsSec(unit.actionTiming.readySinceMs, 2)}</span>
                            </div>
                            <div className="mt-0.5 flex items-center justify-between gap-1 text-[8px] text-[#9299A6]">
                              <span className="tabular-nums">
                                ATK {unit.effectiveStats.attack} · DEF {unit.effectiveStats.defense}
                              </span>
                              <SkillAvailabilityBadges unit={unit} />
                            </div>
                            <div className="mt-1 flex gap-1">
                              {[1, 0.5, 0.2, 0].map((ratio) => (
                                <button
                                  key={ratio}
                                  type="button"
                                  onClick={() => onSetUnitHpRatio(unit.battleUnitId, ratio)}
                                  className="combat-inspector-hp-btn"
                                >
                                  {Math.round(ratio * 100)}%
                                </button>
                              ))}
                            </div>
                            {driver && (
                              <div className="mt-1 flex flex-wrap gap-1">
                                <button
                                  type="button"
                                  onClick={() => driver.applyDebugHealUnit(unit.battleUnitId, 250)}
                                  className="combat-inspector-hp-btn"
                                  title="Test +250 Flat Heal"
                                >
                                  +Heal
                                </button>
                                <button
                                  type="button"
                                  onClick={() => driver.applyDebugShieldUnit(unit.battleUnitId, 300, 8)}
                                  className="combat-inspector-hp-btn"
                                  title="Test +300 Shield (8s)"
                                >
                                  +Shd
                                </button>
                                {unit.side === 'player' && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => driver.applyDebugRegisterDeathPrevention(unit.battleUnitId)}
                                      className="combat-inspector-hp-btn"
                                      title="Arm Team Death Prevention (1x)"
                                    >
                                      +DP
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => driver.applyDebugRegisterSelfRevive(unit.battleUnitId)}
                                      className="combat-inspector-hp-btn"
                                      title="Arm Self-Revive 30% HP (1x)"
                                    >
                                      +SRev
                                    </button>
                                    {unit.lifeState === 'defeated' && (
                                      <button
                                        type="button"
                                        onClick={() => driver.applyDebugReviveUnit(unit.battleUnitId, 0.3)}
                                        className="combat-inspector-hp-btn"
                                        title="Revive defeated unit at 30% HP"
                                      >
                                        Rev
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => driver.applyDebugExecuteSkill(unit.battleUnitId, 'activeSkill')}
                                      className="combat-inspector-hp-btn"
                                      title="Execute Active Skill (if supported)"
                                    >
                                      Act
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => driver.applyDebugExecuteSkill(unit.battleUnitId, 'ultimateSkill')}
                                      className="combat-inspector-hp-btn"
                                      title="Execute Ultimate Skill (if supported)"
                                    >
                                      Ult
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  onClick={() => driver.applyDebugStatus(unit.battleUnitId, 'ATK_UP', { durationSeconds: 8, magnitude: 25 })}
                                  className="combat-inspector-hp-btn"
                                  title="Test +25% ATK UP (8s)"
                                >
                                  +ATK
                                </button>
                                <button
                                  type="button"
                                  onClick={() => driver.applyDebugStatus(unit.battleUnitId, 'BURN', { durationSeconds: 6, category: 'DEBUFF' })}
                                  className="combat-inspector-hp-btn"
                                  title="Test BURN DoT (6s, tick 2s)"
                                >
                                  +Burn
                                </button>
                                <button
                                  type="button"
                                  onClick={() => driver.applyDebugStatus(unit.battleUnitId, 'STUN', { durationSeconds: 4, category: 'DEBUFF' })}
                                  className="combat-inspector-hp-btn"
                                  title="Test STUN CC (4s)"
                                >
                                  +Stun
                                </button>
                                <button
                                  type="button"
                                  onClick={() => driver.applyDebugCleanseOrDispel(unit.battleUnitId, 'CLEANSE', 1)}
                                  className="combat-inspector-hp-btn"
                                  title="Cleanse 1 removable Debuff"
                                >
                                  Clns
                                </button>
                                <button
                                  type="button"
                                  onClick={() => driver.applyDebugActionManip(unit.battleUnitId, 'ADVANCE', 0.3)}
                                  className="combat-inspector-hp-btn"
                                  title="Advance Action Timer 30%"
                                >
                                  Adv
                                </button>
                                <button
                                  type="button"
                                  onClick={() => driver.applyDebugActionManip(unit.battleUnitId, 'DELAY', 0.3)}
                                  className="combat-inspector-hp-btn"
                                  title="Delay Action Timer 30%"
                                >
                                  Dly
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </>
              ) : (
                <div className="combat-inspector-section">
                  <div className="combat-inspector-section-title">
                    COMBAT LOG ({current.events.length} / 100 MAX)
                  </div>
                  {reversedLog.length === 0 ? (
                    <div className="text-[9px] text-[#9299A6]">No events recorded yet.</div>
                  ) : (
                    <ul className="combat-log-list">
                      {reversedLog.map((evt) => (
                        <li
                          key={evt.eventId}
                          className={`combat-log-entry is-${evt.type.toLowerCase()}`}
                        >
                          <span className="tabular-nums text-[#9299A6]">
                            {formatSec(evt.timestampSeconds, 3)}
                          </span>
                          <span className="font-mono font-semibold text-[#D4B477]">
                            {evt.type}
                          </span>
                          <span className="truncate text-[#E8E9ED]" title={formatLogDetail(evt, current)}>
                            {formatLogDetail(evt, current)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {(driver?.getAiDecisionTrace().length ?? 0) > 0 && (
                    <div className="mt-2 border-t border-white/10 pt-1.5">
                      <div className="combat-inspector-section-title">
                        AI TRACE ({driver!.getAiDecisionTrace().length} / 40 MAX)
                      </div>
                      <ul className="space-y-0.5 text-[8px] text-[#9299A6]">
                        {driver!
                          .getAiDecisionTrace()
                          .slice(-6)
                          .reverse()
                          .map((t) => (
                            <li key={t.traceId} className="truncate font-mono">
                              <span
                                className={
                                  t.controller === 'PLAYER_AUTO'
                                    ? 'text-[#35B966]'
                                    : 'text-[#EF9A9A]'
                                }
                              >
                                {t.controller === 'PLAYER_AUTO' ? 'AUTO' : 'AI'}
                              </span>{' '}
                              <span className="text-[#D4B477]">{t.enemyDisplayName}</span>{' '}
                              [{t.personality}] → {t.selectedSkillSlot ?? 'none'}
                              {t.selectedTargetId ? `(${t.selectedTargetId.slice(-2)})` : ''}{' '}
                              {t.selectedScore !== null ? `s=${t.selectedScore}` : ''}
                              {t.fallbackReason ? ` · ${t.fallbackReason}` : ''}
                            </li>
                          ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {current.diagnostics.length > 0 && (
                <div className="combat-inspector-section">
                  <div className="combat-inspector-section-title">
                    DIAGNOSTICS ({current.diagnostics.length})
                  </div>
                  <ul className="space-y-0.5 text-[8.5px] text-[#EAB308]">
                    {current.diagnostics.slice(-8).map((d, idx) => (
                      <li key={`${d.code}_${idx}`}>
                        [{d.severity.toUpperCase()}] {d.message}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </>
        )}
      </aside>
      {damageLabOpen && (
        <DamageLabModal
          sourceSession={current}
          onClose={() => setDamageLabOpen(false)}
        />
      )}
      {attributeLabOpen && (
        <AttributeLabModal onClose={() => setAttributeLabOpen(false)} />
      )}
      {batch02Open && (
        <Batch02InspectorModal onClose={() => setBatch02Open(false)} />
      )}
      {targetingLabOpen && (
        <TargetingLabModal onClose={() => setTargetingLabOpen(false)} />
      )}
    </>
  );
});

export default CombatStateInspector;
