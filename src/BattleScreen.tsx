/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { toggleSkillReservation } from './skillDatabase';
import type { SkillDefinition, SkillReservationEntry } from './skillDatabase';
import {
  BATTLE_CHARACTER_SCALE_POLICY,
  BURNING_CHURCH_STAGE,
  PROTOTYPE_ENEMY_PLACEHOLDERS,
  PROTOTYPE_PLAYER_TEAM,
  computeBattleBackgroundRect,
} from './battleData';
import type { BattleSpeedMode } from './battleData';
import type { BattleEntrySnapshot } from './teamFormation';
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

export interface BattleScreenProps {
  battleSnapshot?: BattleEntrySnapshot | null;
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

/**
 * Phase 04.1.1 — Hybrid Battle Scene & Battlefield Visual Refinement (Static)
 *
 * - Dedicated combat-ready Burning Church HD pixel-art environment
 * - Floor-locked ground anchors & static contact shadows
 * - Medium Battle Sprite scale with perspective scaling & depth sorting
 * - Premium Metallic Pixel HP Bars (Approved Design B) + Pixel Element Icons
 * - Approved compact Seven Knights Re:BIRTH-inspired Battle Control preserved
 * - Zero combat simulation, timers, particles, animations, or AI
 */
export default function BattleScreen({
  battleSnapshot = null,
  onExit,
}: BattleScreenProps) {
  const deployedTeamSlots = battleSnapshot?.teamSlots ?? PROTOTYPE_PLAYER_TEAM;
  const sessionKey = battleSnapshot
    ? `${battleSnapshot.presetId}:${battleSnapshot.createdAt}`
    : 'dev_prototype';
  const [viewport, setViewport] = useState<ViewportSize>(readViewportSize);
  const [paused, setPaused] = useState(false);
  const [autoBattle, setAutoBattle] = useState(false);
  const [battleSpeed, setBattleSpeed] = useState<BattleSpeedMode>(1);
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

  // Always start a new battle session with clean temporary reservations
  useEffect(() => {
    setReservations([]);
    setSelectedSkillKey(null);
    setNotice(null);
  }, [sessionKey]);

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

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (inspectedSkill) {
        setInspectedSkill(null);
      } else {
        setPaused((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [inspectedSkill]);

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
    [deployedTeamSlots, reservations]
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
    setBattleSpeed((prev) => (prev === 1 ? 2 : 1));
  }, []);

  const handleInspectSkill = useCallback((skill: SkillDefinition) => {
    setInspectedSkill(skill);
  }, []);

  return (
    <section
      className="battle-screen"
      aria-label="Burning Church battle scene preview"
      data-stage-id={BURNING_CHURCH_STAGE.stageId}
      data-auto-ui={autoBattle ? 'ON' : 'OFF'}
      data-speed-ui={battleSpeed}
      data-debug-mode={debugMode ? 'ON' : 'OFF'}
    >
      {/* Battlefield Camera, Floor-Locked Dedicated Background & Formation */}
      <BattleCamera mode={BURNING_CHURCH_STAGE.activeCameraMode}>
        <BattleBackground
          backgroundAsset={BURNING_CHURCH_STAGE.backgroundAsset}
          stageName={BURNING_CHURCH_STAGE.stageName}
          bgRect={bgRect}
        />

        <BattleFormation
          teamSlots={deployedTeamSlots}
          enemies={PROTOTYPE_ENEMY_PLACEHOLDERS}
          baseCanvasSize={baseCanvasSize}
          bgRect={bgRect}
          floorRegion={BURNING_CHURCH_STAGE.floorRegion}
          debugMode={debugMode}
        />
      </BattleCamera>

      {/* Top Floating Battle HUD */}
      <BattleTopHUD
        stageCode={BURNING_CHURCH_STAGE.stageCode}
        stageName={BURNING_CHURCH_STAGE.stageName}
        waveCurrent={BURNING_CHURCH_STAGE.waveCurrent}
        waveTotal={BURNING_CHURCH_STAGE.waveTotal}
        onPause={() => setPaused(true)}
      />

      {/* Bottom-Left Compact Utility Controls (UI state only) */}
      <div className="battle-bottom-left" aria-label="Battle utility toggles">
        <AutoBattleControl enabled={autoBattle} onToggle={handleToggleAuto} />
        <BattleSpeedControl speed={battleSpeed} onToggle={handleToggleSpeed} />
      </div>

      {/* Bottom-Right Approved Compact 7K Battle Control */}
      <BattleControl
        teamSlots={deployedTeamSlots}
        reservations={reservations}
        maxReservations={BURNING_CHURCH_STAGE.maxReservations}
        selectedSkillKey={selectedSkillKey}
        notice={notice}
        onToggleReserve={handleToggleReserve}
        onResetReservations={handleResetReservations}
        onInspectSkill={handleInspectSkill}
      />

      {/* Skill Information Overlay (long-press / right-click / i button) */}
      {inspectedSkill && (
        <SkillInformationOverlay
          skill={inspectedSkill}
          onClose={() => setInspectedSkill(null)}
        />
      )}

      {/* Lightweight Presentation Pause Overlay */}
      {paused && (
        <BattlePauseOverlay
          stageCode={BURNING_CHURCH_STAGE.stageCode}
          stageName={BURNING_CHURCH_STAGE.stageName}
          debugMode={debugMode}
          onToggleDebug={
            import.meta.env.DEV ? () => setDebugMode((prev) => !prev) : undefined
          }
          onResume={() => setPaused(false)}
          onExit={onExit}
        />
      )}
    </section>
  );
}
