/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { memo, useMemo, useState } from 'react';
import {
  getAllCombatUnits,
  selectActionOrder,
  selectNormalTarget,
} from './combatState';
import type { CombatSession, CombatUnit } from './combatState';
import { BATTLE_LAYER_Z_INDEX } from './battleData';
import DamageLabModal from './DamageLabModal';

export interface CombatStateInspectorProps {
  session: CombatSession;
  onSetUnitHpRatio: (battleUnitId: string, ratio: number) => void;
  onReinitialize: () => void;
}

function formatSec(value: number): string {
  if (!Number.isFinite(value)) return '—';
  return `${value.toFixed(2)}s`;
}

function SkillAvailabilityBadges({ unit }: { unit: CombatUnit }) {
  const entries: { key: 'B' | 'A' | 'U' | 'P'; available: boolean; title: string }[] = [
    {
      key: 'B',
      available: unit.skills.basicAttack.available,
      title: unit.skills.basicAttack.definition?.skillName ?? unit.skills.basicAttack.missingReason ?? 'Missing',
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

/**
 * Developer-ONLY Combat State Inspector (Phase 04.3.1 + 04.3.2 Damage Lab).
 * Strictly gated by `import.meta.env.DEV && debugMode` in BattleScreen.
 * Never mutates permanent player saves or triggers combat execution.
 */
export const CombatStateInspector = memo(function CombatStateInspector({
  session,
  onSetUnitHpRatio,
  onReinitialize,
}: CombatStateInspectorProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [damageLabOpen, setDamageLabOpen] = useState(false);

  const actionOrder = useMemo(() => selectActionOrder(session), [session]);
  const playerTarget = useMemo(
    () => selectNormalTarget(session, 'player'),
    [session]
  );
  const enemyTarget = useMemo(
    () => selectNormalTarget(session, 'enemy'),
    [session]
  );
  const allUnits = useMemo(() => getAllCombatUnits(session), [session]);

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
            onClick={() => setDamageLabOpen(true)}
            className="combat-inspector-btn border-[#D4B477] text-[#D4B477]"
            title="Open Phase 04.3.2 Developer Damage Lab"
          >
            DAMAGE LAB
          </button>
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
        <div className="combat-inspector-body">
          {/* SESSION INFO */}
          <div className="combat-inspector-section">
            <div className="combat-inspector-section-title">SESSION</div>
            <div className="combat-inspector-kv-grid">
              <span>ID</span>
              <span className="truncate font-mono text-[#E8E9ED]" title={session.sessionId}>
                {session.sessionId}
              </span>
              <span>Stage</span>
              <span className="truncate text-[#E8E9ED]">
                {session.stageId}
              </span>
              <span>Wave</span>
              <span className="tabular-nums text-[#E8E9ED]">
                {session.waveCurrent}/{session.waveTotal}
              </span>
              <span>Status</span>
              <span className="text-[#45D9FF]">
                {session.status}
                {session.isDevFixtureSession ? ' (DEV FIXTURE)' : ''}
              </span>
              <span>Units</span>
              <span className="tabular-nums text-[#E8E9ED]">
                P:{session.playerUnits.length} / E:{session.enemyUnits.length}
              </span>
              <span>Speed / Pause</span>
              <span className="tabular-nums text-[#E8E9ED]">
                ×{session.battleSpeed} · {session.isPaused ? 'PAUSED' : 'ACTIVE'}
              </span>
              <span>Sim Time</span>
              <span className="tabular-nums text-[#E8E9ED]">
                {formatSec(session.elapsedSimulationTime)}
              </span>
              <span>Action</span>
              <span className="text-[#E8E9ED]">
                {session.actionController.currentAction?.actionId ?? 'null'} (lock:{String(session.actionController.isActionLocked)})
              </span>
              <span>Target (P→E)</span>
              <span className="text-[#E8E9ED]">
                {playerTarget ? `${playerTarget.slotId} ${playerTarget.displayName}` : 'NONE'}
              </span>
              <span>Target (E→P)</span>
              <span className="text-[#E8E9ED]">
                {enemyTarget ? `${enemyTarget.slotId} ${enemyTarget.displayName}` : 'NONE'}
              </span>
            </div>
          </div>

          {/* ACTION ORDER (READ-ONLY SELECTOR) */}
          <div className="combat-inspector-section">
            <div className="combat-inspector-section-title">
              ACTION ORDER DATA ({actionOrder.length})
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
                    <span className="ml-auto tabular-nums text-[#D4B477]">
                      {formatSec(entry.remainingSeconds)}
                      {entry.isCurrentAction ? ' ★' : ''}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>

          {/* UNITS */}
          <div className="combat-inspector-section">
            <div className="combat-inspector-section-title">
              COMBAT UNITS ({allUnits.length})
            </div>
            <div className="flex flex-col gap-1.5">
              {allUnits.map((unit) => (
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
                  <div className="mt-0.5 truncate font-mono text-[8px] text-[#9299A6]" title={unit.battleUnitId}>
                    {unit.battleUnitId}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[9px] text-[#E8E9ED]">
                    <span>Lv.{unit.level}</span>
                    {unit.formName && <span className="text-[#9299A6]">{unit.formName}</span>}
                    <span className="tabular-nums font-semibold">
                      HP {unit.currentHp}/{unit.maxHp}
                    </span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap gap-x-2 tabular-nums text-[8.5px] text-[#9299A6]">
                    <span>ATK {unit.effectiveStats.attack}</span>
                    <span>DEF {unit.effectiveStats.defense}</span>
                    <span>SPD {unit.effectiveStats.speed}</span>
                    <span>CR {unit.effectiveStats.criticalRate}%</span>
                    <span>CD {unit.effectiveStats.criticalDamage}%</span>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between gap-1 text-[8.5px] text-[#D4B477]">
                    <span className="tabular-nums">
                      Int {formatSec(unit.actionTimer.intervalSeconds)} · Rem {formatSec(unit.actionTimer.remainingSeconds)}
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
                </div>
              ))}
            </div>
          </div>

          {session.diagnostics.length > 0 && (
            <div className="combat-inspector-section">
              <div className="combat-inspector-section-title">
                DIAGNOSTICS ({session.diagnostics.length})
              </div>
              <ul className="space-y-0.5 text-[8.5px] text-[#EAB308]">
                {session.diagnostics.slice(0, 8).map((d, idx) => (
                  <li key={`${d.code}_${idx}`}>
                    [{d.severity.toUpperCase()}] {d.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </aside>
    {damageLabOpen && (
      <DamageLabModal
        sourceSession={session}
        onClose={() => setDamageLabOpen(false)}
      />
    )}
    </>
  );
});

export default CombatStateInspector;
