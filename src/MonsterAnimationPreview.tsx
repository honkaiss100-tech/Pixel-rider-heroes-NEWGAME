/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BattleSpeedMode } from './battleData';
import {
  BAT_MONSTER_ANIMATION_CONFIG,
  MONSTER_ANIMATION_REGISTRY,
  buildSpriteSheetFrameOverride,
  getMonsterFrameSourceRect,
  resolveAnimationPlaybackProfile,
  resolveMonsterAnimationFrame,
  validateMonsterSpriteSheetConfig,
  validateMonsterSpriteSheetDimensions,
} from './skillAnimation';
import type {
  CinematicPlaybackMode,
  MonsterAnimationConfig,
  MonsterVisualState,
} from './skillAnimation';

export interface MonsterAnimationPreviewProps {
  scale: 1 | 2 | 4;
  showBaseline: boolean;
  showBounds: boolean;
  showAnchor: boolean;
  showChecker: boolean;
  onClose: () => void;
  onStartMonsterTestBattle?: () => void;
}

const MONSTER_LIST: readonly MonsterAnimationConfig[] = Object.freeze(
  Object.values(MONSTER_ANIMATION_REGISTRY)
);

const ANIMATION_OPTIONS: readonly {
  readonly id: MonsterVisualState;
  readonly label: string;
  readonly frames: string;
  readonly loop: boolean;
  readonly stepMs: number;
  readonly stepCount: number;
}[] = Object.freeze([
  { id: 'IDLE', label: 'IDLE', frames: '01–02', loop: true, stepMs: 650, stepCount: 2 },
  { id: 'RUN', label: 'RUN', frames: '03–04', loop: true, stepMs: 220, stepCount: 2 },
  { id: 'BASIC_ATTACK', label: 'BASIC ATTACK', frames: '05–08', loop: false, stepMs: 210, stepCount: 4 },
  { id: 'ACTIVE_SKILL', label: 'ACTIVE SKILL', frames: '09–11', loop: false, stepMs: 320, stepCount: 3 },
  { id: 'ULTIMATE', label: 'ULTIMATE', frames: '13–15', loop: false, stepMs: 420, stepCount: 3 },
  { id: 'HIT', label: 'HIT REACTION', frames: '12', loop: false, stepMs: 360, stepCount: 1 },
  { id: 'DEFEAT', label: 'DEFEAT', frames: '16', loop: false, stepMs: 600, stepCount: 1 },
]);

type AssetLoadStatus = 'loading' | 'loaded' | 'portrait_fallback' | 'error';

function resolvePreviewSample(
  cfg: MonsterAnimationConfig,
  animState: MonsterVisualState,
  stepIdx: number
) {
  if (animState === 'IDLE') {
    return resolveMonsterAnimationFrame(cfg, {
      lifeState: 'alive',
      isAttacker: false,
      isTargetHit: false,
      idleTick: stepIdx % 2,
      subTick: 0,
    });
  }
  if (animState === 'RUN') {
    return resolveMonsterAnimationFrame(cfg, {
      lifeState: 'alive',
      isAttacker: true,
      isTargetHit: false,
      actionType: 'basic',
      actionPhase: 'windup',
      idleTick: 0,
      subTick: stepIdx % 2,
    });
  }
  if (animState === 'BASIC_ATTACK') {
    const s = Math.max(0, Math.min(3, stepIdx));
    if (s === 0) {
      return resolveMonsterAnimationFrame(cfg, {
        lifeState: 'alive',
        isAttacker: true,
        isTargetHit: false,
        actionType: 'basic',
        actionPhase: 'windup',
        idleTick: 0,
        subTick: 2,
      });
    }
    if (s === 1) {
      return resolveMonsterAnimationFrame(cfg, {
        lifeState: 'alive',
        isAttacker: true,
        isTargetHit: false,
        actionType: 'basic',
        actionPhase: 'hit',
        idleTick: 0,
        subTick: 0,
      });
    }
    if (s === 2) {
      return resolveMonsterAnimationFrame(cfg, {
        lifeState: 'alive',
        isAttacker: true,
        isTargetHit: false,
        actionType: 'basic',
        actionPhase: 'hit',
        idleTick: 0,
        subTick: 1,
      });
    }
    return resolveMonsterAnimationFrame(cfg, {
      lifeState: 'alive',
      isAttacker: true,
      isTargetHit: false,
      actionType: 'basic',
      actionPhase: 'recovery',
      idleTick: 0,
      subTick: 0,
    });
  }
  if (animState === 'ACTIVE_SKILL') {
    const phases = ['windup', 'hit', 'recovery'] as const;
    return resolveMonsterAnimationFrame(cfg, {
      lifeState: 'alive',
      isAttacker: true,
      isTargetHit: false,
      actionType: 'active',
      actionPhase: phases[Math.max(0, Math.min(2, stepIdx))],
      idleTick: 0,
      subTick: 0,
    });
  }
  if (animState === 'ULTIMATE') {
    const phases = ['windup', 'hit', 'recovery'] as const;
    return resolveMonsterAnimationFrame(cfg, {
      lifeState: 'alive',
      isAttacker: true,
      isTargetHit: false,
      actionType: 'ultimate',
      actionPhase: phases[Math.max(0, Math.min(2, stepIdx))],
      idleTick: 0,
      subTick: 0,
    });
  }
  if (animState === 'HIT') {
    return resolveMonsterAnimationFrame(cfg, {
      lifeState: 'alive',
      isAttacker: false,
      isTargetHit: true,
      idleTick: 0,
      subTick: 0,
    });
  }
  return resolveMonsterAnimationFrame(cfg, {
    lifeState: 'defeated',
    isAttacker: false,
    isTargetHit: false,
    idleTick: 0,
    subTick: 0,
  });
}

/**
 * Developer-only Live Monster Animation Preview (Phase 05.8-H).
 * Renders the real approved 4×4 RGBA monster sprite sheets and portraits with
 * zero save-data, reward, or progression side effects.
 */
export default function MonsterAnimationPreview({
  scale,
  showBaseline,
  showBounds,
  showAnchor,
  showChecker,
  onClose,
  onStartMonsterTestBattle,
}: MonsterAnimationPreviewProps) {
  const [selectedMonsterId, setSelectedMonsterId] = useState<string>(
    BAT_MONSTER_ANIMATION_CONFIG.monsterId
  );
  const [selectedState, setSelectedState] = useState<MonsterVisualState>('IDLE');
  const [isPlaying, setIsPlaying] = useState(true);
  const [playbackMode, setPlaybackMode] = useState<CinematicPlaybackMode>('normal');
  const [speed, setSpeed] = useState<BattleSpeedMode>(1);
  const [stepIdx, setStepIdx] = useState(0);
  const [completedOnce, setCompletedOnce] = useState(false);
  const [sheetStatus, setSheetStatus] = useState<AssetLoadStatus>('loading');
  const [sheetDimensions, setSheetDimensions] = useState<{ w: number; h: number } | null>(null);
  const [portraitStatus, setPortraitStatus] = useState<AssetLoadStatus>('loading');
  const [portraitDimensions, setPortraitDimensions] = useState<{ w: number; h: number } | null>(
    null
  );
  const [fallbackReason, setFallbackReason] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  const activeConfig = useMemo(
    () => MONSTER_LIST.find((m) => m.monsterId === selectedMonsterId) ?? MONSTER_LIST[0],
    [selectedMonsterId]
  );

  const configValidation = useMemo(
    () => validateMonsterSpriteSheetConfig(activeConfig),
    [activeConfig]
  );

  const activeOption = useMemo(
    () => ANIMATION_OPTIONS.find((a) => a.id === selectedState) ?? ANIMATION_OPTIONS[0],
    [selectedState]
  );

  const playbackProfile = useMemo(
    () => resolveAnimationPlaybackProfile(playbackMode, speed),
    [playbackMode, speed]
  );

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  // Reset asset diagnostics when switching monsters
  useEffect(() => {
    setSheetStatus(configValidation.valid ? 'loading' : 'error');
    setSheetDimensions(null);
    setPortraitStatus('loading');
    setPortraitDimensions(null);
    setFallbackReason(configValidation.valid ? null : configValidation.errors.join('; '));
    setStepIdx(0);
    setCompletedOnce(false);
  }, [activeConfig, configValidation]);

  // Step timer driven strictly by selected state, loop mode, and protected playback speed
  useEffect(() => {
    clearTimer();
    if (!isPlaying) return;
    if (!activeOption.loop && completedOnce) return;

    const baseStepMs =
      selectedState === 'IDLE' ? activeConfig.idleFramePeriodMs : activeOption.stepMs;
    const modeFactor = playbackMode === 'quick' && selectedState !== 'IDLE' ? 0.62 : 1.0;
    const effectiveSpeed = selectedState === 'IDLE' ? 1.0 : playbackProfile.effectiveSpeed;
    const delayMs = Math.max(80, Math.round((baseStepMs * modeFactor) / effectiveSpeed));

    timerRef.current = window.setTimeout(() => {
      if (activeOption.loop) {
        setStepIdx((prev) => (prev + 1) % activeOption.stepCount);
      } else if (stepIdx + 1 < activeOption.stepCount) {
        setStepIdx((prev) => prev + 1);
      } else {
        setCompletedOnce(true);
        setIsPlaying(false);
      }
    }, delayMs);

    return clearTimer;
  }, [
    activeConfig.idleFramePeriodMs,
    activeOption,
    clearTimer,
    completedOnce,
    isPlaying,
    playbackMode,
    playbackProfile.effectiveSpeed,
    selectedState,
    stepIdx,
  ]);

  const sample = useMemo(
    () => resolvePreviewSample(activeConfig, selectedState, stepIdx),
    [activeConfig, selectedState, stepIdx]
  );

  const override = useMemo(
    () => buildSpriteSheetFrameOverride(activeConfig.sheet, sample.frameIndex),
    [activeConfig.sheet, sample.frameIndex]
  );

  const frameRect = useMemo(
    () =>
      getMonsterFrameSourceRect(
        activeConfig,
        sample.frameIndex,
        sheetDimensions?.w,
        sheetDimensions?.h
      ),
    [activeConfig, sample.frameIndex, sheetDimensions]
  );

  const stagePx = scale === 4 ? 360 : scale === 2 ? 290 : 210;
  const cellPx = stagePx * override.renderScale;
  const targetFootY = stagePx * override.targetAnchorY;
  const targetMidX = stagePx * 0.5;
  const leftPx = targetMidX - override.anchorX * cellPx;
  const topPx = targetFootY - (override.baselineY / override.frameHeight) * cellPx;
  const airborneLiftPx =
    sample.airborneOffsetRatio > 0 ? Math.round(stagePx * sample.airborneOffsetRatio) : 0;

  const handleSelectState = useCallback((stateId: MonsterVisualState) => {
    setSelectedState(stateId);
    setStepIdx(0);
    setCompletedOnce(false);
    setIsPlaying(true);
  }, []);

  const handleReplay = useCallback(() => {
    setStepIdx(0);
    setCompletedOnce(false);
    setIsPlaying(true);
  }, []);

  const handleReset = useCallback(() => {
    setSelectedMonsterId(BAT_MONSTER_ANIMATION_CONFIG.monsterId);
    setSelectedState('IDLE');
    setPlaybackMode('normal');
    setSpeed(1);
    setStepIdx(0);
    setCompletedOnce(false);
    setIsPlaying(true);
  }, []);

  const resolvedEnemyId = activeConfig.matchEnemyIds[0] ?? activeConfig.monsterId;
  const statusColor =
    sheetStatus === 'loaded'
      ? 'text-[#22C55E]'
      : sheetStatus === 'portrait_fallback'
        ? 'text-[#F59E0B]'
        : sheetStatus === 'error'
          ? 'text-[#EF4444]'
          : 'text-[#D4B477]';

  return (
    <div className="min-h-0 flex-1 overflow-auto p-3 sm:p-4" data-monster-preview="true">
      {/* Monster Selector & Test Battle Launcher */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border border-[#303642] bg-[#181C24] p-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[10px] font-semibold tracking-wider text-[#9299A6]">
            MONSTER
          </span>
          {MONSTER_LIST.map((m) => {
            const active = m.monsterId === activeConfig.monsterId;
            return (
              <button
                key={m.monsterId}
                type="button"
                onClick={() => {
                  setSelectedMonsterId(m.monsterId);
                  setStepIdx(0);
                  setCompletedOnce(false);
                  setIsPlaying(true);
                }}
                aria-pressed={active}
                className={`cursor-pointer border px-2.5 py-1.5 font-pixel text-[8px] ${
                  active
                    ? 'border-[#D4B477] bg-[#D4B477] text-[#0C0E12]'
                    : 'border-[#303642] bg-[#0C0E12] text-[#E8E9ED] hover:border-[#D4B477]/70'
                }`}
              >
                {m.displayName.toUpperCase()} ({m.role === 'chapter_boss' ? 'BOSS' : 'MINI BOSS'})
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {onStartMonsterTestBattle && (
            <button
              type="button"
              onClick={onStartMonsterTestBattle}
              className="cursor-pointer border border-[#22C55E] bg-[#112619] px-2.5 py-1.5 font-pixel text-[8px] text-[#86EFAC] hover:bg-[#22C55E] hover:text-[#0C0E12]"
            >
              TEST BATTLE (BAT + SPIDER)
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer border border-[#303642] bg-[#0C0E12] px-2.5 py-1.5 font-pixel text-[8px] text-[#E8E9ED] hover:border-[#D4B477]"
          >
            CLOSE
          </button>
        </div>
      </div>

      {/* Animation State & Playback Controls */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border border-[#303642] bg-[#181C24] p-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {ANIMATION_OPTIONS.map((opt) => {
            const active = selectedState === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleSelectState(opt.id)}
                aria-pressed={active}
                className={`cursor-pointer border px-2 py-1.5 font-pixel text-[7px] ${
                  active
                    ? 'border-[#45D9FF] bg-[#45D9FF] text-[#0C0E12]'
                    : 'border-[#303642] bg-[#0C0E12] text-[#E8E9ED] hover:border-[#45D9FF]/70'
                }`}
              >
                {opt.label} ({opt.frames})
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              if (!activeOption.loop && completedOnce) {
                handleReplay();
              } else {
                setIsPlaying(true);
              }
            }}
            className="cursor-pointer border border-[#303642] bg-[#0C0E12] px-2 py-1 text-[10px] font-semibold text-[#86EFAC] hover:border-[#22C55E]"
          >
            Play
          </button>
          <button
            type="button"
            onClick={() => setIsPlaying(false)}
            className="cursor-pointer border border-[#303642] bg-[#0C0E12] px-2 py-1 text-[10px] font-semibold text-[#FDE68A] hover:border-[#F59E0B]"
          >
            Pause
          </button>
          <button
            type="button"
            onClick={handleReplay}
            className="cursor-pointer border border-[#303642] bg-[#0C0E12] px-2 py-1 text-[10px] font-semibold text-[#E8E9ED] hover:border-[#D4B477]"
          >
            Replay
          </button>
          <button
            type="button"
            onClick={() => setPlaybackMode('normal')}
            aria-pressed={playbackMode === 'normal'}
            className={`cursor-pointer border px-2 py-1 text-[10px] font-semibold ${
              playbackMode === 'normal'
                ? 'border-[#D4B477] bg-[#D4B477] text-[#0C0E12]'
                : 'border-[#303642] bg-[#0C0E12] text-[#9299A6]'
            }`}
          >
            Normal
          </button>
          <button
            type="button"
            onClick={() => setPlaybackMode('quick')}
            aria-pressed={playbackMode === 'quick'}
            className={`cursor-pointer border px-2 py-1 text-[10px] font-semibold ${
              playbackMode === 'quick'
                ? 'border-[#45D9FF] bg-[#45D9FF] text-[#0C0E12]'
                : 'border-[#303642] bg-[#0C0E12] text-[#9299A6]'
            }`}
          >
            Quick
          </button>
          <button
            type="button"
            onClick={() => setSpeed(1)}
            aria-pressed={speed === 1}
            className={`cursor-pointer border px-2 py-1 text-[10px] font-semibold tabular-nums ${
              speed === 1
                ? 'border-[#D4B477] bg-[#D4B477] text-[#0C0E12]'
                : 'border-[#303642] bg-[#0C0E12] text-[#9299A6]'
            }`}
          >
            ×1
          </button>
          <button
            type="button"
            onClick={() => setSpeed(2)}
            aria-pressed={speed === 2}
            className={`cursor-pointer border px-2 py-1 text-[10px] font-semibold tabular-nums ${
              speed === 2
                ? 'border-[#D4B477] bg-[#D4B477] text-[#0C0E12]'
                : 'border-[#303642] bg-[#0C0E12] text-[#9299A6]'
            }`}
          >
            ×2
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="cursor-pointer border border-[#303642] bg-[#0C0E12] px-2 py-1 text-[10px] font-semibold text-[#FCA5A5] hover:border-[#EF4444]"
          >
            Reset
          </button>
        </div>
      </div>

      {/* Stage + Diagnostics Grid */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_360px]">
        {/* Live Sprite Stage */}
        <div className="flex flex-col items-center justify-center border border-[#303642] bg-[#12151B] p-4">
          <div
            className="relative shrink-0 overflow-visible"
            style={{
              width: `${stagePx}px`,
              height: `${stagePx}px`,
              backgroundImage: showChecker
                ? 'linear-gradient(45deg, #1b1f29 25%, transparent 25%), linear-gradient(-45deg, #1b1f29 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #1b1f29 75%), linear-gradient(-45deg, transparent 75%, #1b1f29 75%)'
                : undefined,
              backgroundSize: showChecker ? '16px 16px' : undefined,
              backgroundPosition: showChecker ? '0 0, 0 8px, 8px -8px, -8px 0' : undefined,
              backgroundColor: '#111318',
              outline: showBounds ? '1px dashed rgba(212,180,119,0.5)' : undefined,
            }}
            data-preview-monster-id={activeConfig.monsterId}
            data-preview-frame={frameRect.frameIndex}
            data-preview-status={sheetStatus}
          >
            {/* Ground shadow */}
            <div
              className="pointer-events-none absolute rounded-full bg-black/55"
              style={{
                left: `${targetMidX}px`,
                top: `${targetFootY}px`,
                width: `${Math.round(stagePx * 0.56)}px`,
                height: `${Math.max(8, Math.round(stagePx * 0.08))}px`,
                transform:
                  airborneLiftPx > 0
                    ? 'translate(-50%, -50%) scale(0.76, 0.72)'
                    : 'translate(-50%, -50%)',
                opacity: airborneLiftPx > 0 ? 0.45 : 0.8,
              }}
            />

            {/* Separate VFX Overlay */}
            {sample.showVfx && activeConfig.vfxTheme === 'sonic' && (
              <svg
                viewBox="0 0 64 64"
                className="battle-monster-vfx-sonic pointer-events-none absolute top-[44%] -left-5 z-20 h-14 w-14"
                aria-hidden="true"
              >
                <path
                  d="M44 10 C28 18 28 46 44 54"
                  fill="none"
                  stroke="#C4B5FD"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  opacity="0.9"
                />
                <path
                  d="M54 16 C42 22 42 42 54 48"
                  fill="none"
                  stroke="#7C3AED"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  opacity="0.85"
                />
              </svg>
            )}
            {sample.showVfx && activeConfig.vfxTheme === 'web' && (
              <svg
                viewBox="0 0 80 80"
                className="battle-monster-vfx-web pointer-events-none absolute top-[50%] left-[48%] z-20 h-24 w-24"
                aria-hidden="true"
              >
                <polygon
                  points="40,6 68,22 68,58 40,74 12,58 12,22"
                  fill="none"
                  stroke="#E2E8F0"
                  strokeWidth="2"
                  opacity="0.8"
                />
                <polygon
                  points="40,18 58,28 58,52 40,62 22,52 22,28"
                  fill="none"
                  stroke="#EF4444"
                  strokeWidth="1.5"
                  opacity="0.72"
                />
              </svg>
            )}

            {/* Real sprite sheet render (or approved static portrait fallback) */}
            {sheetStatus === 'portrait_fallback' && activeConfig.portraitAsset ? (
              <img
                src={activeConfig.portraitAsset}
                alt={`${activeConfig.displayName} static fallback`}
                draggable={false}
                className="pixel-art absolute inset-0 h-full w-full object-contain"
              />
            ) : (
              <div
                className="pointer-events-none relative z-10 h-full w-full overflow-visible"
                style={
                  airborneLiftPx > 0
                    ? { transform: `translate3d(0, -${airborneLiftPx}px, 0)` }
                    : undefined
                }
              >
                <div
                  className="pixel-art absolute overflow-hidden"
                  style={{
                    left: `${leftPx}px`,
                    top: `${topPx}px`,
                    width: `${cellPx}px`,
                    height: `${cellPx}px`,
                  }}
                >
                  <img
                    src={override.assetPath}
                    alt={`${activeConfig.displayName} Frame ${frameRect.frameIndex}`}
                    draggable={false}
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onLoad={(e) => {
                      const img = e.currentTarget;
                      const dimCheck = validateMonsterSpriteSheetDimensions(
                        activeConfig,
                        img.naturalWidth,
                        img.naturalHeight
                      );
                      setSheetDimensions({ w: img.naturalWidth, h: img.naturalHeight });
                      if (!dimCheck.valid) {
                        setSheetStatus('portrait_fallback');
                        setFallbackReason(dimCheck.errors.join('; '));
                      } else {
                        setSheetStatus('loaded');
                        setFallbackReason(null);
                      }
                    }}
                    onError={() => {
                      setSheetStatus(activeConfig.portraitAsset ? 'portrait_fallback' : 'error');
                      setFallbackReason(`Failed to load sheet ${override.assetPath}`);
                    }}
                    className="pixel-art block max-w-none select-none"
                    style={{
                      width: `${override.columns * 100}%`,
                      height: `${override.rows * 100}%`,
                      transform: `translate3d(-${(frameRect.col / override.columns) * 100}%, -${(frameRect.row / override.rows) * 100}%, 0)`,
                    }}
                  />
                </div>
              </div>
            )}

            {/* Guides */}
            {showBaseline && (
              <div
                className="pointer-events-none absolute right-0 left-0 z-30 border-t border-[#22C55E]/80"
                style={{ top: `${targetFootY}px` }}
              />
            )}
            {showAnchor && (
              <div
                className="pointer-events-none absolute z-30 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#45D9FF] bg-[#45D9FF]/40"
                style={{ left: `${targetMidX}px`, top: `${targetFootY}px` }}
              />
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-center gap-3 text-[10px] text-[#9299A6]">
            <span>
              State: <strong className="text-[#E8E9ED]">{sample.state}</strong>
            </span>
            <span className="tabular-nums">
              Frame: <strong className="text-[#D4B477]">{String(frameRect.frameIndex).padStart(2, '0')}/16</strong>
            </span>
            <span className="tabular-nums">
              Speed: <strong className="text-[#45D9FF]">{playbackProfile.label}</strong>
            </span>
            <span>
              Facing: <strong className="text-[#E8E9ED]">{activeConfig.facing}</strong>
            </span>
          </div>
        </div>

        {/* Developer Diagnostics Panel + Approved Portrait Check */}
        <div className="flex flex-col gap-3">
          <div className="border border-[#303642] bg-[#181C24] p-3">
            <h2 className="mb-2 border-b border-[#303642] pb-1.5 font-pixel text-[8px] text-[#D4B477]">
              DEVELOPER DIAGNOSTICS
            </h2>
            <dl className="grid grid-cols-[120px_1fr] gap-x-2 gap-y-1.5 text-[10px]">
              <dt className="text-[#9299A6]">Enemy ID</dt>
              <dd className="break-all font-mono text-[#E8E9ED]">{resolvedEnemyId}</dd>

              <dt className="text-[#9299A6]">Monster ID</dt>
              <dd className="break-all font-mono text-[#E8E9ED]">{activeConfig.monsterId}</dd>

              <dt className="text-[#9299A6]">Resolved Asset</dt>
              <dd className="break-all font-mono text-[#CBD5E1]">{override.assetPath}</dd>

              <dt className="text-[#9299A6]">Load Status</dt>
              <dd className={`font-mono font-semibold uppercase ${statusColor}`}>
                {sheetStatus}
              </dd>

              <dt className="text-[#9299A6]">Image Size</dt>
              <dd className="font-mono tabular-nums text-[#E8E9ED]">
                {sheetDimensions ? `${sheetDimensions.w} × ${sheetDimensions.h}` : 'Pending…'}
              </dd>

              <dt className="text-[#9299A6]">Animation State</dt>
              <dd className="font-mono text-[#45D9FF]">{sample.state}</dd>

              <dt className="text-[#9299A6]">Sprite Frame</dt>
              <dd className="font-mono tabular-nums text-[#D4B477]">
                {String(frameRect.frameIndex).padStart(2, '0')} / 16 (row {frameRect.row + 1}, col{' '}
                {frameRect.col + 1})
              </dd>

              <dt className="text-[#9299A6]">Source Coords</dt>
              <dd className="font-mono tabular-nums text-[#E8E9ED]">
                x={frameRect.srcX}, y={frameRect.srcY}, w={frameRect.srcWidth}, h={frameRect.srcHeight}
              </dd>

              <dt className="text-[#9299A6]">Target Height</dt>
              <dd className="font-mono tabular-nums text-[#E8E9ED]">
                {Math.round(activeConfig.targetHeightRatio * 100)}% of Rider (scale{' '}
                {activeConfig.sheet.renderScale})
              </dd>

              <dt className="text-[#9299A6]">Fallback Reason</dt>
              <dd className="break-words font-mono text-[#FCA5A5]">
                {fallbackReason ?? 'None'}
              </dd>
            </dl>
          </div>

          {/* Approved Portrait Verification */}
          <div className="flex items-center gap-3 border border-[#303642] bg-[#181C24] p-3">
            <div className="h-16 w-16 shrink-0 overflow-hidden border border-[#D4B477]/60 bg-[#0C0E12]">
              {activeConfig.portraitAsset ? (
                <img
                  src={activeConfig.portraitAsset}
                  alt={`${activeConfig.displayName} portrait`}
                  draggable={false}
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onLoad={(e) => {
                    setPortraitStatus('loaded');
                    setPortraitDimensions({
                      w: e.currentTarget.naturalWidth,
                      h: e.currentTarget.naturalHeight,
                    });
                  }}
                  onError={() => setPortraitStatus('error')}
                  className="pixel-art h-full w-full object-contain"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center px-1 text-center font-mono text-[8px] text-[#9299A6]">
                  Sheet #01
                </div>
              )}
            </div>
            <div className="min-w-0 text-[10px]">
              <div className="font-pixel text-[8px] text-[#D4B477]">APPROVED PORTRAIT</div>
              <div className="mt-1 truncate font-mono text-[#CBD5E1]">
                {activeConfig.portraitAsset ?? 'Uses 4×4 sheet neutral idle (no separate file)'}
              </div>
              <div className="mt-0.5 font-mono text-[#9299A6]">
                Status:{' '}
                <span
                  className={
                    !activeConfig.portraitAsset
                      ? 'text-[#D4B477]'
                      : portraitStatus === 'loaded'
                        ? 'text-[#22C55E]'
                        : 'text-[#EF4444]'
                  }
                >
                  {activeConfig.portraitAsset ? portraitStatus : 'sheet_only'}
                </span>
                {activeConfig.portraitAsset && portraitDimensions
                  ? ` · ${portraitDimensions.w}×${portraitDimensions.h}`
                  : ''}
              </div>
            </div>
          </div>

          <div className="border border-[#303642] bg-[#12151B] p-2.5 text-[10px] text-[#9299A6]">
            Read-only developer preview. Actions here never modify save data, rewards, or campaign
            progression.
          </div>
        </div>
      </div>
    </div>
  );
}
