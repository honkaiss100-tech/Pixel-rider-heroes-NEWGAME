/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toggleSkillReservation } from './skillDatabase';
import type { SkillDefinition, SkillReservationEntry } from './skillDatabase';
import {
  BATTLE_CHARACTER_SCALE_POLICY,
  BURNING_CHURCH_STAGE,
  PROTOTYPE_ENEMY_PLACEHOLDERS,
  computeBattleBackgroundRect,
} from './battleData';
import type { PlayerRosterSaveData } from './riderDatabase';
import type { BattleEntrySnapshot } from './teamFormation';
import {
  abortCombatSession,
  createDevPrototypeSnapshot,
  initializeCombatSessionFromSnapshot,
  isUnitEligibleForAction,
  setSessionBattleSpeed,
  setSessionPaused,
  setUnitHpRatio,
} from './combatState';
import type { CombatSession } from './combatState';
import {
  BattleBackground,
  BattleCamera,
  BattleFormation,
} from './BattleArena';
import {
  AutoBattleControl,
  BattleControl,
  BattlePauseOverlay,
  BattleSpeedControl,
  BattleTopHUD,
  SkillInformationOverlay,
} from './BattleControls';
import { CombatStateInspector } from './CombatStateInspector';

export interface BattleScreenProps {
  battleSnapshot?: BattleEntrySnapshot | null;
  /** Authoritative player roster (read-only) for Combat Session validation. */
  roster?: PlayerRosterSaveData;
  onExit: () => void;
}

interface ViewportSize {
  width: number;
  height: number;
}

function readViewportSize(): ViewportSize {
  if (typeof window === 'undefined') {
    return { width: 1366, height: 768 };
  }
  return {
    width: window.innerWidth,
    height: window.innerHeight,
  };
}

/**
 * Medium Battle Sprite standard (~30–33% visible character body height
 * relative to usable battle viewport height at Front 100% depth).
 * Gently tightened on narrower 4:3/3:2 tablets to prevent horizontal crowding.
 */
function computeMediumBaseCanvasSize(viewport: ViewportSize): number {
  const {
    targetVisibleBodyRatio,
    referenceVisibleCanvasRatio,
    minBaseCanvasPx,
    maxBaseCanvasPx,
  } = BATTLE_CHARACTER_SCALE_POLICY;

  const viewRatio = viewport.height > 0 ? viewport.width / viewport.height : 1.78;
  const aspectFactor = viewRatio < 1.55 ? 0.88 : 1.0;
  const targetVisiblePx = viewport.height * targetVisibleBodyRatio * aspectFactor;
  const rawCanvasPx = targetVisiblePx / referenceVisibleCanvasRatio;
  const widthCapPx = viewport.width * 0.235;

  return Math.round(
    Math.max(minBaseCanvasPx, Math.min(rawCanvasPx, widthCapPx, maxBaseCanvasPx))
  );
}

function createFreshCombatSession(
  battleSnapshot: BattleEntrySnapshot | null,
  roster?: PlayerRosterSaveData
): { session: CombatSession; effectiveSnapshot: BattleEntrySnapshot } {
  const isDevFixture = !battleSnapshot;
  const effectiveSnapshot = battleSnapshot ?? createDevPrototypeSnapshot();
  const session = initializeCombatSessionFromSnapshot(effectiveSnapshot, {
    roster,
    isDevFixtureSession: isDevFixture,
    stageCode: BURNING_CHURCH_STAGE.stageCode,
    stageName: BURNING_CHURCH_STAGE.stageName,
    waveCurrent: BURNING_CHURCH_STAGE.waveCurrent,
    waveTotal: BURNING_CHURCH_STAGE.waveTotal,
  });
  return { session, effectiveSnapshot };
}

/**
 * Phase 04.3.1 — Combat State & Initialization (Static Battle Presentation)
 *
 * - Consumes a single authoritative CombatSession created from BattleEntrySnapshot
 * - All valid player & enemy Combat Units begin at full HP (no hardcoded demo HP)
 * - Both battlefield HP Bars and compact Battle Control HP Bars read the same CombatUnit
 * - Action Timers are initialized from SPD (300 / effectiveSPD) and remain static
 * - Zero combat simulation loop (no setInterval / requestAnimationFrame / AI / damage)
 * - Preserves approved Phase 04.1.1 Burning Church battlefield & compact 7K Battle Control
 */
export default function BattleScreen({
  battleSnapshot = null,
  roster,
  onExit,
}: BattleScreenProps) {
  const sessionKey = battleSnapshot
    ? `${battleSnapshot.presetId}:${battleSnapshot.createdAt}`
    : 'dev_prototype';

  const [{ session: combatSession, effectiveSnapshot }, setSessionBundle] = useState(() =>
    createFreshCombatSession(battleSnapshot, roster)
  );
  const deployedTeamSlots = effectiveSnapshot.teamSlots;

  const [viewport, setViewport] = useState<ViewportSize>(readViewportSize);
  const [autoBattle, setAutoBattle] = useState(false);
  const [reservations, setReservations] = useState<SkillReservationEntry[]>([]);
  const [selectedSkillKey, setSelectedSkillKey] = useState<string | null>(null);
  const [inspectedSkill, setInspectedSkill] = useState<SkillDefinition | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [debugMode, setDebugMode] = useState<boolean>(() => {
    if (!import.meta.env.DEV || typeof window === 'undefined') {
      return false;
    }
    const params = new URLSearchParams(window.location.search);
    return params.get('debug') === '1';
  });

  const initializedKeyRef = useRef<string>(sessionKey);

  // Always create a fresh Combat Session and clear temporary reservations when entering a new battle
  useEffect(() => {
    if (initializedKeyRef.current === sessionKey) {
      return;
    }
    initializedKeyRef.current = sessionKey;
    setSessionBundle(createFreshCombatSession(battleSnapshot, roster));
    setReservations([]);
    setSelectedSkillKey(null);
    setInspectedSkill(null);
    setNotice(null);
  }, [battleSnapshot, roster, sessionKey]);

  useEffect(() => {
    const handleResize = () => {
      setViewport(readViewportSize());
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
    };
  }, []);

  const handleSetPaused = useCallback((nextPaused: boolean) => {
    setSessionBundle((prev) => ({
      ...prev,
      session: setSessionPaused(prev.session, nextPaused),
    }));
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (inspectedSkill) {
        setInspectedSkill(null);
      } else if (combatSession.status !== 'ERROR') {
        handleSetPaused(!combatSession.isPaused);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [combatSession.isPaused, combatSession.status, handleSetPaused, inspectedSkill]);

  const bgRect = useMemo(
    () => computeBattleBackgroundRect(viewport.width, viewport.height, BURNING_CHURCH_STAGE),
    [viewport.height, viewport.width]
  );

  const baseCanvasSize = useMemo(
    () => computeMediumBaseCanvasSize(viewport),
    [viewport]
  );

  const handleToggleReserve = useCallback(
    (teamSlotId: string, riderId: string, skill: SkillDefinition) => {
      const unit = combatSession.playerUnits.find((u) => u.slotId === teamSlotId);
      if (unit && !isUnitEligibleForAction(unit)) {
        return;
      }

      const key = `${teamSlotId}:${skill.skillId}`;
      setSelectedSkillKey(key);
      setNotice(null);

      const result = toggleSkillReservation(
        reservations,
        { teamSlotId, riderId, skillId: skill.skillId },
        deployedTeamSlots,
        BURNING_CHURCH_STAGE.maxReservations
      );

      if (result.status === 'ADDED' || result.status === 'REMOVED') {
        setReservations(result.next);
        if (result.status === 'REMOVED') {
          setSelectedSkillKey(null);
        }
      } else if (result.reason) {
        setNotice(
          result.status === 'LIMIT_REACHED'
            ? `MAX ${BURNING_CHURCH_STAGE.maxReservations}`
            : result.reason
        );
      }
    },
    [combatSession.playerUnits, deployedTeamSlots, reservations]
  );

  const handleResetReservations = useCallback(() => {
    setReservations([]);
    setSelectedSkillKey(null);
    setNotice(null);
  }, []);

  const handleToggleAuto = useCallback(() => {
    setAutoBattle((prev) => !prev);
  }, []);

  const handleToggleSpeed = useCallback(() => {
    setSessionBundle((prev) => ({
      ...prev,
      session: setSessionBattleSpeed(
        prev.session,
        prev.session.battleSpeed === 1 ? 2 : 1
      ),
    }));
  }, []);

  const handleInspectSkill = useCallback((skill: SkillDefinition) => {
    setInspectedSkill(skill);
  }, []);

  const handleSetUnitHpRatio = useCallback((battleUnitId: string, ratio: number) => {
    const targetUnit = combatSession.playerUnits.find(
      (u) => u.battleUnitId === battleUnitId
    );
    setSessionBundle((prev) => ({
      ...prev,
      session: setUnitHpRatio(prev.session, battleUnitId, ratio),
    }));
    if (targetUnit && ratio <= 0) {
      setReservations((prevRes) =>
        prevRes
          .filter((entry) => entry.teamSlotId !== targetUnit.slotId)
          .map((entry, idx) => ({ ...entry, reservationOrder: idx + 1 }))
      );
    }
  }, [combatSession.playerUnits]);

  const handleReinitializeSession = useCallback(() => {
    setSessionBundle(createFreshCombatSession(battleSnapshot, roster));
    setReservations([]);
    setSelectedSkillKey(null);
    setNotice(null);
  }, [battleSnapshot, roster]);

  const handleExitBattle = useCallback(() => {
    setSessionBundle((prev) => ({
      ...prev,
      session: abortCombatSession(prev.session),
    }));
    setReservations([]);
    setSelectedSkillKey(null);
    setInspectedSkill(null);
    setNotice(null);
    onExit();
  }, [onExit]);

  // Safe error boundary view for failed Combat Session initialization
  if (combatSession.status === 'ERROR') {
    const errors = combatSession.diagnostics.filter((d) => d.severity === 'error');
    return (
      <section
        className="battle-screen battle-error-screen"
        aria-label="Battle initialization error"
        data-session-id={combatSession.sessionId}
        data-battle-status={combatSession.status}
      >
        <div className="battle-error-panel" role="alert">
          <div className="font-pixel text-xs tracking-[0.08em] text-[#EF4444]">
            BATTLE INITIALIZATION ERROR
          </div>
          <p className="mt-2 text-xs text-[#9299A6]">
            Unable to initialize combat session. Your saved Team Preset and Rider data were not modified.
          </p>
          <ul className="battle-error-list">
            {(errors.length > 0 ? errors : combatSession.diagnostics).map((diag, idx) => (
              <li key={`${diag.code}_${idx}`}>
                <span className="font-mono text-[#D4B477]">[{diag.code}]</span> {diag.message}
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={handleExitBattle}
            className="battle-modal-primary-btn mt-4"
          >
            RETURN TO TEAM FORMATION
          </button>
        </div>
      </section>
    );
  }

  return (
    <section
      className="battle-screen"
      aria-label="Burning Church battle scene"
      data-stage-id={combatSession.stageId}
      data-session-id={combatSession.sessionId}
      data-battle-status={combatSession.status}
      data-auto-ui={autoBattle ? 'ON' : 'OFF'}
      data-speed-ui={combatSession.battleSpeed}
      data-paused={combatSession.isPaused ? 'true' : 'false'}
      data-debug-mode={debugMode ? 'ON' : 'OFF'}
    >
      {/* Battlefield Camera, Floor-Locked Dedicated Background & Formation */}
      <BattleCamera mode={BURNING_CHURCH_STAGE.activeCameraMode}>
        <BattleBackground
          backgroundAsset={BURNING_CHURCH_STAGE.backgroundAsset}
          stageName={combatSession.stageName}
          bgRect={bgRect}
        />

        <BattleFormation
          teamSlots={deployedTeamSlots}
          enemies={PROTOTYPE_ENEMY_PLACEHOLDERS}
          playerUnits={combatSession.playerUnits}
          enemyUnits={combatSession.enemyUnits}
          baseCanvasSize={baseCanvasSize}
          bgRect={bgRect}
          floorRegion={BURNING_CHURCH_STAGE.floorRegion}
          debugMode={debugMode}
        />
      </BattleCamera>

      {/* Top Floating Battle HUD */}
      <BattleTopHUD
        stageCode={combatSession.stageCode}
        stageName={combatSession.stageName}
        waveCurrent={combatSession.waveCurrent}
        waveTotal={combatSession.waveTotal}
        onPause={() => handleSetPaused(true)}
      />

      {/* Bottom-Left Compact Utility Controls (stored in CombatSession) */}
      <div className="battle-bottom-left" aria-label="Battle utility toggles">
        <AutoBattleControl enabled={autoBattle} onToggle={handleToggleAuto} />
        <BattleSpeedControl
          speed={combatSession.battleSpeed}
          onToggle={handleToggleSpeed}
        />
      </div>

      {/* Bottom-Right Approved Compact 7K Battle Control */}
      <BattleControl
        teamSlots={deployedTeamSlots}
        playerUnits={combatSession.playerUnits}
        reservations={reservations}
        maxReservations={BURNING_CHURCH_STAGE.maxReservations}
        selectedSkillKey={selectedSkillKey}
        notice={notice}
        onToggleReserve={handleToggleReserve}
        onResetReservations={handleResetReservations}
        onInspectSkill={handleInspectSkill}
      />

      {/* Developer-ONLY Combat State Inspector (hidden in normal gameplay & prod builds) */}
      {import.meta.env.DEV && debugMode && (
        <CombatStateInspector
          session={combatSession}
          onSetUnitHpRatio={handleSetUnitHpRatio}
          onReinitialize={handleReinitializeSession}
        />
      )}

      {/* Skill Information Overlay (long-press / right-click / i button) */}
      {inspectedSkill && (
        <SkillInformationOverlay
          skill={inspectedSkill}
          onClose={() => setInspectedSkill(null)}
        />
      )}

      {/* Lightweight Presentation Pause Overlay */}
      {combatSession.isPaused && (
        <BattlePauseOverlay
          stageCode={combatSession.stageCode}
          stageName={combatSession.stageName}
          debugMode={debugMode}
          onToggleDebug={
            import.meta.env.DEV ? () => setDebugMode((prev) => !prev) : undefined
          }
          onResume={() => handleSetPaused(false)}
          onExit={handleExitBattle}
        />
      )}
    </section>
  );
}
