/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ATTRIBUTES,
  BATTLE_ANIMATION_STATES,
  BATTLE_SPRITE_SCALE_POLICY,
  BATCH_01_BATTLE_RIDER_IDS,
  RIDER_BY_ID,
  RIDER_CLASSES,
  getRiderBaseForm,
  resolveRiderBattleSprite,
} from './riderDatabase';
import type {
  BattleAnimationState,
  BattleFacingDirection,
} from './riderDatabase';
import { BURNING_CHURCH_STAGE } from './battleData';
import type { BattleSpeedMode } from './battleData';
import { BattleSprite } from './BattleSprite';
import type { BattleSpriteAssetReport } from './BattleSprite';
import UltimateCutIn, {
  AncientWarriorAura,
  CinematicCharacterFocusFx,
  CinematicGroundRing,
  CinematicImpactBurst,
  CinematicSpeedLines,
  PixelVfxCanvas,
  SkillCutsceneStage,
} from './UltimateCutIn';
import {
  KUUGA_SKILL_ANIMATION_CONFIG,
  buildSpriteSheetFrameOverride,
  getSequencePlaybackDurationMs,
  mapCanonicalMsToPlaybackMs,
  resolveCinematicCameraTransform,
  resolveEffectiveAnimationSpeed,
  sampleSkillAnimationForMode,
  useSkillCutsceneController,
} from './skillAnimation';
import type { CinematicPlaybackMode, SkillAnimationSequence } from './skillAnimation';
import MonsterAnimationPreview from './MonsterAnimationPreview';

export interface BattleSpriteLabScreenProps {
  onClose: () => void;
  onStartMonsterTestBattle?: () => void;
}

const SCALE_OPTIONS = [1, 2, 4] as const;
type ScaleOption = (typeof SCALE_OPTIONS)[number];

/**
 * Developer-only quality control preview for Phase 03.4.2-B.
 * Dark Premium Pixel RPG palette: #0C0E12, #181C24, #303642, #D4B477, #E8E9ED.
 * Completely separate from normal gameplay and main navigation.
 */
export default function BattleSpriteLabScreen({
  onClose,
  onStartMonsterTestBattle,
}: BattleSpriteLabScreenProps) {
  const [scale, setScale] = useState<ScaleOption>(() => {
    if (typeof window !== 'undefined' && (window.innerWidth < 1100 || window.innerHeight <= 480)) {
      return 1;
    }
    return 2;
  });
  const [showBaseline, setShowBaseline] = useState(true);
  const [showBounds, setShowBounds] = useState(true);
  const [showAnchor, setShowAnchor] = useState(true);
  const [showChecker, setShowChecker] = useState(true);
  const [facing, setFacing] = useState<BattleFacingDirection>('right');
  const [selectedState, setSelectedState] = useState<BattleAnimationState>('idle');
  const [reports, setReports] = useState<Record<string, BattleSpriteAssetReport>>({});

  // Phase 04.9-P0.4: Shared Cutscene Controller reused identically with BattleScreen
  const [labMode, setLabMode] = useState<'batch01' | 'kuugaAnim' | 'monsterAnim'>('batch01');
  const [animSeqKey, setAnimSeqKey] = useState<'basicAttack' | 'activeSkill' | 'ultimateSkill'>('basicAttack');
  const [animSpeed, setAnimSpeed] = useState<BattleSpeedMode>(1);
  const [animMode, setAnimMode] = useState<CinematicPlaybackMode>('normal');
  const [showIdleCompare, setShowIdleCompare] = useState(true);
  const [passivePreviewActive, setPassivePreviewActive] = useState(false);
  const [passiveStackCount, setPassiveStackCount] = useState(0);
  const [passiveTriggerToken, setPassiveTriggerToken] = useState(0);
  const [simulateBurnApplied, setSimulateBurnApplied] = useState(false);
  const passiveTimerRef = useRef<number | null>(null);

  const activeSequence: SkillAnimationSequence =
    KUUGA_SKILL_ANIMATION_CONFIG.sequences[animSeqKey];

  const cutsceneCtrl = useSkillCutsceneController({
    externalSpeed: animSpeed,
    externalMode: animMode,
  });

  const activeCutscene = cutsceneCtrl.active;
  const effectiveLabMode: CinematicPlaybackMode =
    activeCutscene && activeCutscene.sequence.id === activeSequence.id
      ? activeCutscene.mode
      : animMode;
  const effectiveLabSpeed = resolveEffectiveAnimationSpeed(effectiveLabMode, animSpeed);
  const totalPlaybackDurationMs = getSequencePlaybackDurationMs(activeSequence, effectiveLabMode);
  const animElapsedMs =
    activeCutscene && activeCutscene.sequence.id === activeSequence.id
      ? activeCutscene.elapsedMs
      : 0;
  const animPlaying = Boolean(
    activeCutscene && activeCutscene.sequence.id === activeSequence.id && activeCutscene.isPlaying
  );
  const animPaused = Boolean(
    activeCutscene && activeCutscene.sequence.id === activeSequence.id && activeCutscene.isPaused
  );
  const showCutsceneOverlay = Boolean(
    activeCutscene &&
      activeCutscene.sequence.id === activeSequence.id &&
      (activeSequence.cutsceneMode === 'mini' || activeSequence.cutsceneMode === 'fullscreen')
  );

  const cancelAnimationLoop = useCallback(() => {
    cutsceneCtrl.clear();
  }, [cutsceneCtrl]);

  const clearPassivePreview = useCallback(() => {
    if (passiveTimerRef.current !== null) {
      window.clearTimeout(passiveTimerRef.current);
      passiveTimerRef.current = null;
    }
    setPassivePreviewActive(false);
  }, []);

  // Cleanup passive timer on unmount
  useEffect(() => {
    return () => {
      clearPassivePreview();
    };
  }, [clearPassivePreview]);

  const handleSelectSequence = useCallback(
    (key: 'basicAttack' | 'activeSkill' | 'ultimateSkill') => {
      cutsceneCtrl.clear();
      setAnimSeqKey(key);
    },
    [cutsceneCtrl]
  );

  const handlePlaySequence = useCallback(() => {
    if (
      activeCutscene &&
      activeCutscene.sequence.id === activeSequence.id &&
      activeCutscene.elapsedMs < totalPlaybackDurationMs
    ) {
      if (activeCutscene.isPaused) {
        cutsceneCtrl.setPaused(false);
        return;
      }
      if (!activeCutscene.isPlaying) {
        cutsceneCtrl.start({
          sequence: activeSequence,
          targetLabel: 'Target',
          initialSpeed: animSpeed,
          initialMode: animMode,
        });
        return;
      }
    }
    cutsceneCtrl.start({
      sequence: activeSequence,
      targetLabel: 'Target',
      initialSpeed: animSpeed,
      initialMode: animMode,
    });
  }, [activeCutscene, activeSequence, animMode, animSpeed, cutsceneCtrl, totalPlaybackDurationMs]);

  const handleCancelSequence = useCallback(() => {
    cutsceneCtrl.cancel();
  }, [cutsceneCtrl]);

  const handleTriggerPassivePreview = useCallback(() => {
    clearPassivePreview();
    const nextStack =
      passiveStackCount >= KUUGA_SKILL_ANIMATION_CONFIG.passive.maxStacks
        ? 1
        : passiveStackCount + 1;
    setPassiveStackCount(nextStack);
    setPassiveTriggerToken((t) => t + 1);
    setPassivePreviewActive(true);
    const effectivePassiveSpeed = resolveEffectiveAnimationSpeed(animMode, animSpeed);
    const durMs = Math.round(
      KUUGA_SKILL_ANIMATION_CONFIG.passive.previewDurationMs / effectivePassiveSpeed
    );
    passiveTimerRef.current = window.setTimeout(() => {
      passiveTimerRef.current = null;
      setPassivePreviewActive(false);
    }, durMs);
  }, [animSpeed, clearPassivePreview, passiveStackCount]);

  const sampledKuuga = useMemo(
    () => sampleSkillAnimationForMode(activeSequence, animElapsedMs, effectiveLabMode),
    [activeSequence, animElapsedMs, effectiveLabMode]
  );

  const kuugaSheetOverride = useMemo(
    () =>
      buildSpriteSheetFrameOverride(
        KUUGA_SKILL_ANIMATION_CONFIG.sheet,
        sampledKuuga.frameIndex
      ),
    [sampledKuuga.frameIndex]
  );

  const batchRiders = useMemo(
    () =>
      BATCH_01_BATTLE_RIDER_IDS.map((id) => {
        const rider = RIDER_BY_ID[id];
        const baseForm = getRiderBaseForm(id);
        return { rider, baseForm };
      }).filter((entry) => Boolean(entry.rider)),
    []
  );

  const handleReport = useCallback((riderId: string, report: BattleSpriteAssetReport) => {
    setReports((prev) => {
      const existing = prev[riderId];
      if (
        existing &&
        existing.status === report.status &&
        existing.naturalWidth === report.naturalWidth &&
        existing.naturalHeight === report.naturalHeight &&
        existing.assetPath === report.assetPath
      ) {
        return prev;
      }
      return { ...prev, [riderId]: report };
    });
  }, []);

  const loadedCount = useMemo(
    () =>
      batchRiders.filter((entry) => reports[entry.rider.id]?.status === 'loaded').length,
    [batchRiders, reports]
  );

  const canvasPx = BATTLE_SPRITE_SCALE_POLICY.nativeReferenceWidth * scale;
  const baselineFromTopPx = Math.round(canvasPx * BATTLE_SPRITE_SCALE_POLICY.anchorY);
  const slotMinWidth = Math.max(156, canvasPx + 12);

  return (
    <section
      className="fixed inset-0 z-30 flex flex-col overflow-hidden bg-[#0C0E12] text-[#E8E9ED]"
      aria-label="Battle Sprite Lab — Heisei Batch 01"
    >
      {/* Compact Header Bar */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b-2 border-[#303642] bg-[#181C24] px-3 py-2 sm:px-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-pixel text-[10px] tracking-[0.05em] text-[#D4B477] sm:text-xs">
              BATTLE SPRITE LAB — HEISEI BATCH 01
            </h1>
            <span className="border border-[#303642] bg-[#0C0E12] px-1.5 py-0.5 text-[9px] font-semibold tracking-wider text-[#9299A6]">
              DEV QA
            </span>
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-[#9299A6]">
            <span>KUUGA | AGITO | RYUKI | FAIZ | BLADE</span>
            <span className="text-[#303642]">·</span>
            <span className="tabular-nums text-[#E8E9ED]">
              Loaded {loadedCount}/{batchRiders.length}
            </span>
            <span className="text-[#303642]">·</span>
            <span className="tabular-nums">
              Anchor ({BATTLE_SPRITE_SCALE_POLICY.anchorX}, {BATTLE_SPRITE_SCALE_POLICY.anchorY})
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              cancelAnimationLoop();
              clearPassivePreview();
              setLabMode('batch01');
            }}
            aria-pressed={labMode === 'batch01'}
            className={`cursor-pointer border px-2.5 py-1.5 font-pixel text-[8px] ${
              labMode === 'batch01'
                ? 'border-[#D4B477] bg-[#D4B477] text-[#0C0E12]'
                : 'border-[#303642] bg-[#0C0E12] text-[#9299A6] hover:text-[#E8E9ED]'
            }`}
          >
            BATCH 01 IDLE
          </button>
          <button
            type="button"
            onClick={() => setLabMode('kuugaAnim')}
            aria-pressed={labMode === 'kuugaAnim'}
            className={`cursor-pointer border px-2.5 py-1.5 font-pixel text-[8px] ${
              labMode === 'kuugaAnim'
                ? 'border-[#EF4444] bg-[#EF4444] text-[#0C0E12]'
                : 'border-[#303642] bg-[#0C0E12] text-[#FCA5A5] hover:border-[#EF4444]'
            }`}
          >
            KUUGA ANIM LAB
          </button>
          <button
            type="button"
            onClick={() => {
              cancelAnimationLoop();
              clearPassivePreview();
              setLabMode('monsterAnim');
            }}
            aria-pressed={labMode === 'monsterAnim'}
            className={`cursor-pointer border px-2.5 py-1.5 font-pixel text-[8px] ${
              labMode === 'monsterAnim'
                ? 'border-[#22C55E] bg-[#22C55E] text-[#0C0E12]'
                : 'border-[#303642] bg-[#0C0E12] text-[#86EFAC] hover:border-[#22C55E]'
            }`}
          >
            MONSTER PREVIEW
          </button>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer border border-[#303642] bg-[#0C0E12] px-3 py-1.5 font-pixel text-[9px] text-[#E8E9ED] hover:border-[#D4B477] hover:text-[#D4B477]"
          >
            EXIT LAB
          </button>
        </div>
      </header>

      {/* Compact Controls Strip */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#303642] bg-[#12151B] px-3 py-1.5 sm:px-4">
        {/* Scale Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[10px] font-semibold tracking-wider text-[#9299A6]">
            SCALE
          </span>
          {SCALE_OPTIONS.map((opt) => {
            const active = scale === opt;
            return (
              <button
                key={opt}
                type="button"
                onClick={() => setScale(opt)}
                aria-pressed={active}
                className={`cursor-pointer border px-2 py-1 text-[10px] font-semibold tabular-nums ${
                  active
                    ? 'border-[#D4B477] bg-[#D4B477] text-[#0C0E12]'
                    : 'border-[#303642] bg-[#181C24] text-[#E8E9ED] hover:border-[#D4B477]/70'
                }`}
              >
                {opt}× ({opt * 128}px)
              </button>
            );
          })}
        </div>

        {/* Overlay Toggles */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { label: 'Baseline', active: showBaseline, toggle: () => setShowBaseline((v) => !v) },
              { label: 'Bounds', active: showBounds, toggle: () => setShowBounds((v) => !v) },
              { label: 'Anchor', active: showAnchor, toggle: () => setShowAnchor((v) => !v) },
              { label: 'Checker', active: showChecker, toggle: () => setShowChecker((v) => !v) },
            ] as const
          ).map((btn) => (
            <button
              key={btn.label}
              type="button"
              onClick={btn.toggle}
              aria-pressed={btn.active}
              className={`cursor-pointer border px-2 py-1 text-[10px] font-semibold ${
                btn.active
                  ? 'border-[#D4B477] bg-[#222731] text-[#D4B477]'
                  : 'border-[#303642] bg-[#181C24] text-[#9299A6] hover:text-[#E8E9ED]'
              }`}
            >
              {btn.label}
            </button>
          ))}

          <button
            type="button"
            onClick={() => setFacing((prev) => (prev === 'right' ? 'left' : 'right'))}
            aria-pressed={facing === 'left'}
            className={`cursor-pointer border px-2 py-1 text-[10px] font-semibold ${
              facing === 'left'
                ? 'border-[#45D9FF] bg-[#222731] text-[#45D9FF]'
                : 'border-[#303642] bg-[#181C24] text-[#E8E9ED] hover:border-[#45D9FF]/70'
            }`}
          >
            Facing: {facing === 'right' ? 'Right' : 'Mirror L'}
          </button>

          {labMode === 'batch01' && (
            <label className="inline-flex items-center gap-1.5 border border-[#303642] bg-[#181C24] px-2 py-0.5 text-[10px]">
              <span className="text-[#9299A6]">State</span>
              <select
                value={selectedState}
                onChange={(e) => setSelectedState(e.target.value as BattleAnimationState)}
                className="cursor-pointer bg-[#181C24] text-[10px] font-semibold text-[#E8E9ED] focus:outline-none"
              >
                {BATTLE_ANIMATION_STATES.map((st) => (
                  <option key={st} value={st} className="bg-[#181C24] text-[#E8E9ED]">
                    {st === 'idle' ? 'idle (Ready)' : `${st} (Reserved)`}
                  </option>
                ))}
              </select>
            </label>
          )}
          {labMode === 'kuugaAnim' && (
            <button
              type="button"
              onClick={() => setShowIdleCompare((v) => !v)}
              aria-pressed={showIdleCompare}
              className={`cursor-pointer border px-2 py-1 text-[10px] font-semibold ${
                showIdleCompare
                  ? 'border-[#22C55E] bg-[#222731] text-[#22C55E]'
                  : 'border-[#303642] bg-[#181C24] text-[#9299A6]'
              }`}
            >
              Idle Compare
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Stage */}
      {labMode === 'monsterAnim' ? (
        <MonsterAnimationPreview
          scale={scale}
          showBaseline={showBaseline}
          showBounds={showBounds}
          showAnchor={showAnchor}
          showChecker={showChecker}
          onClose={onClose}
          onStartMonsterTestBattle={onStartMonsterTestBattle}
        />
      ) : labMode === 'kuugaAnim' ? (
        <div className="min-h-0 flex-1 overflow-auto p-3 sm:p-4">
          {/* Sequence & Playback Controls */}
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border border-[#303642] bg-[#181C24] p-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { key: 'basicAttack', label: 'MIGHTY PUNCH (0.8s)' },
                  { key: 'activeSkill', label: 'MIGHTY ASSAULT (1.5s)' },
                  { key: 'ultimateSkill', label: 'MIGHTY KICK (3.5s)' },
                ] as const
              ).map((item) => {
                const active = animSeqKey === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => handleSelectSequence(item.key)}
                    aria-pressed={active}
                    className={`cursor-pointer border px-2.5 py-1.5 font-pixel text-[8px] ${
                      active
                        ? 'border-[#D4B477] bg-[#D4B477] text-[#0C0E12]'
                        : 'border-[#303642] bg-[#0C0E12] text-[#E8E9ED] hover:border-[#D4B477]/70'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={handleTriggerPassivePreview}
                className="cursor-pointer border border-[#FFC857] bg-[#222731] px-2.5 py-1.5 font-pixel text-[8px] text-[#FFE8A3] hover:bg-[#FFC857] hover:text-[#0C0E12]"
              >
                ANCIENT WARRIOR ({passiveStackCount}/5)
              </button>

              {animSeqKey === 'activeSkill' && (
                <button
                  type="button"
                  onClick={() => setSimulateBurnApplied((v) => !v)}
                  aria-pressed={simulateBurnApplied}
                  className={`cursor-pointer border px-2 py-1.5 font-pixel text-[7px] ${
                    simulateBurnApplied
                      ? 'border-[#F97316] bg-[#F97316] text-[#0C0E12]'
                      : 'border-[#303642] bg-[#0C0E12] text-[#9299A6] hover:border-[#F97316]/70'
                  }`}
                  title="Preview Burn indicator strictly when Burn is actually applied"
                >
                  BURN APPLIED: {simulateBurnApplied ? 'ON' : 'OFF'}
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handlePlaySequence}
                className="cursor-pointer border border-[#22C55E] bg-[#22C55E]/15 px-2.5 py-1.5 font-pixel text-[8px] text-[#86EFAC] hover:bg-[#22C55E] hover:text-[#0C0E12]"
              >
                PLAY
              </button>
              <button
                type="button"
                onClick={() => cutsceneCtrl.togglePause()}
                disabled={!animPlaying && animElapsedMs === 0}
                className={`cursor-pointer border px-2.5 py-1.5 font-pixel text-[8px] disabled:opacity-40 ${
                  animPaused
                    ? 'border-[#EAB308] bg-[#EAB308] text-[#0C0E12]'
                    : 'border-[#303642] bg-[#0C0E12] text-[#E8E9ED]'
                }`}
              >
                {animPaused ? 'RESUME' : 'PAUSE'}
              </button>
              <button
                type="button"
                onClick={handleCancelSequence}
                className="cursor-pointer border border-[#EF4444]/70 bg-[#0C0E12] px-2.5 py-1.5 font-pixel text-[8px] text-[#FCA5A5] hover:bg-[#EF4444] hover:text-[#0C0E12]"
              >
                CANCEL
              </button>
              <button
                type="button"
                onClick={() => setAnimMode((m) => (m === 'quick' ? 'normal' : 'quick'))}
                aria-pressed={animMode === 'quick'}
                title={
                  animPlaying
                    ? 'Applies to the next animation sequence'
                    : animMode === 'quick'
                      ? 'Quick Mode limits ×2 playback to 1.25× to preserve cinematic readability.'
                      : 'Switch between full Normal and condensed Quick presentation'
                }
                className={`cursor-pointer border px-2.5 py-1.5 font-pixel text-[8px] ${
                  animMode === 'quick'
                    ? 'border-[#D4B477] bg-[#A81C20] text-[#FAF5E8]'
                    : 'border-[#303642] bg-[#0C0E12] text-[#D4B477]'
                }`}
              >
                {animMode === 'quick' ? 'QUICK' : 'NORMAL'}
                {activeCutscene && animPlaying && activeCutscene.mode !== animMode
                  ? ' (NEXT)'
                  : ''}
              </button>
              <button
                type="button"
                onClick={() => setAnimSpeed((s) => (s === 1 ? 2 : 1))}
                aria-pressed={animSpeed === 2}
                title={
                  animMode === 'quick' && animSpeed === 2
                    ? 'Quick Mode limits ×2 playback to 1.25× to preserve cinematic readability.'
                    : 'Toggle playback speed (×1 / ×2)'
                }
                className={`cursor-pointer border px-2.5 py-1.5 font-pixel text-[8px] ${
                  animSpeed === 2
                    ? 'border-[#45D9FF] bg-[#45D9FF] text-[#0C0E12]'
                    : 'border-[#303642] bg-[#0C0E12] text-[#45D9FF]'
                }`}
              >
                {animMode === 'quick' && animSpeed === 2
                  ? 'SPEED ×2 (1.25×)'
                  : `SPEED ×${animSpeed}`}
              </button>
            </div>
          </div>

          {/* Interactive Stage: Uses Shared Immersive SkillCutsceneStage for Active/Ultimate */}
          {showCutsceneOverlay && activeCutscene ? (
            <div className="mx-auto h-[380px] w-full overflow-hidden border border-[#303642]">
              <SkillCutsceneStage
                cutscene={activeCutscene}
                backgroundAsset={BURNING_CHURCH_STAGE.backgroundAsset}
                canvasPx={Math.max(160, Math.min(256, canvasPx))}
                facing={facing}
                showBurnApplied={animSeqKey === 'activeSkill' && simulateBurnApplied}
                showMinimalControls={true}
                layout="contained"
                pendingMode={animMode}
                onTogglePause={() => cutsceneCtrl.togglePause()}
                onToggleMode={() => setAnimMode((m) => (m === 'quick' ? 'normal' : 'quick'))}
                onToggleSpeed={() => setAnimSpeed((s) => (s === 1 ? 2 : 1))}
                onCancel={handleCancelSequence}
              />
            </div>
          ) : (() => {
            const dirSign = facing === 'left' ? -1 : 1;
            const shakeClass =
              sampledKuuga.camera.shake === 'heavy'
                ? 'battle-camera-shake-heavy'
                : sampledKuuga.camera.shake === 'light'
                  ? 'battle-camera-shake-light'
                  : sampledKuuga.camera.shake === 'micro'
                    ? 'battle-camera-shake-micro'
                    : '';
            const resolvedCam = resolveCinematicCameraTransform(sampledKuuga, {
              facing,
              minZoom: animSeqKey === 'basicAttack' || animSeqKey === 'ultimateSkill' ? 1.0 : 1.03,
              stageWidthPx: 960,
              stageHeightPx: 320,
            });
            const kuugaTx = Math.round(sampledKuuga.dxRatio * canvasPx * dirSign);
            const kuugaTy = Math.round(sampledKuuga.dyRatio * canvasPx);
            const recoilClass =
              sampledKuuga.enemyRecoil === 'heavy'
                ? 'cinematic-target-recoil-heavy'
                : sampledKuuga.enemyRecoil === 'medium'
                  ? 'cinematic-target-recoil-medium'
                  : sampledKuuga.enemyRecoil === 'light'
                    ? 'cinematic-target-recoil-light'
                    : '';
            const showBurnTag =
              animSeqKey === 'activeSkill' &&
              simulateBurnApplied &&
              sampledKuuga.impact === 'fiery_punch';

            return (
              <div
                className={`relative mx-auto flex min-h-[320px] w-full items-end justify-center overflow-hidden border border-[#303642] px-6 pt-16 pb-10 ${
                  showChecker ? 'sprite-lab-checker' : 'bg-[#0C0E12]'
                } ${shakeClass} ${animPaused ? 'battle-anim-paused' : ''}`}
                data-playback-mode={activeCutscene?.mode ?? animMode}
                data-pending-mode={animMode}
                data-effective-speed={resolveEffectiveAnimationSpeed(
                  activeCutscene?.mode ?? animMode,
                  animSpeed
                ).toFixed(2)}
                data-speed-limited={
                  (activeCutscene?.mode ?? animMode) === 'quick' && animSpeed === 2
                    ? 'true'
                    : 'false'
                }
                data-camera-shot={resolvedCam.shotType}
              >
                {sampledKuuga.camera.dimOpacity > 0.01 && (
                  <div
                    className="cinematic-stage-dim"
                    style={{ opacity: sampledKuuga.camera.dimOpacity }}
                    aria-hidden="true"
                  />
                )}

                {sampledKuuga.speedLines !== 'none' && (
                  <CinematicSpeedLines
                    mode={sampledKuuga.speedLines}
                    facing={facing}
                    shiftPx={sampledKuuga.speedLineShiftPx}
                  />
                )}

                <div
                  className="relative z-10 flex w-full items-end justify-center"
                  style={{
                    transform: `translate3d(${(resolvedCam.translateXPercent + (resolvedCam.shakeX / 960) * 100).toFixed(2)}%, ${(resolvedCam.translateYPercent + (resolvedCam.shakeY / 320) * 100).toFixed(2)}%, 0) scale(${resolvedCam.scale.toFixed(4)})`,
                    transformOrigin: '50% 50%',
                    willChange: 'transform',
                  }}
                >
                  {showBaseline && (
                    <div
                      className="pointer-events-none absolute inset-x-0 z-0 border-t border-[#D4B477]/80"
                      style={{
                        bottom: `${Math.round(canvasPx * (1 - BATTLE_SPRITE_SCALE_POLICY.anchorY)) + 20}px`,
                      }}
                      aria-hidden="true"
                    >
                      <span className="absolute -top-4 left-2 bg-[#0C0E12]/90 px-1 text-[9px] font-semibold text-[#D4B477] tabular-nums">
                        SHARED GROUND BASELINE Y={BATTLE_SPRITE_SCALE_POLICY.anchorY}
                      </span>
                    </div>
                  )}

                  <div className="relative z-10 flex items-end gap-14">
                    {showIdleCompare && (
                      <div className="flex flex-col items-center opacity-75">
                        <BattleSprite
                          riderId="heisei_01_kuuga"
                          formId="form_heisei_01_kuuga_base"
                          animationState="idle"
                          facing={facing}
                          scale={scale}
                          debug={true}
                          showCanvasBounds={showBounds}
                          showContentBounds={showBounds}
                          showAnchorMarker={showAnchor}
                        />
                        <span className="mt-1 bg-[#0C0E12]/90 px-1.5 py-0.5 text-[9px] text-[#9299A6]">
                          idle.png (ref)
                        </span>
                      </div>
                    )}

                    <div className="relative flex flex-col items-center">
                      {sampledKuuga.launchBurst && (
                        <CinematicGroundRing
                          key={`launch_${sampledKuuga.sequenceId}_${sampledKuuga.stepIndex}`}
                          kind="blast"
                          progress={sampledKuuga.localProgress}
                        />
                      )}

                      {sampledKuuga.afterimages.map((ghost, gi) => (
                        <div
                          key={`ghost_${sampledKuuga.sequenceId}_${gi}`}
                          className="pointer-events-none absolute top-0 left-0 z-0"
                          style={{
                            transform: `translate3d(${Math.round(ghost.dxRatio * canvasPx * dirSign)}px, ${Math.round(ghost.dyRatio * canvasPx)}px, 0)`,
                            opacity: ghost.opacity,
                            filter: `drop-shadow(0 0 6px ${ghost.tint}) saturate(1.45) brightness(1.18)`,
                          }}
                          aria-hidden="true"
                        >
                          <BattleSprite
                            riderId="heisei_01_kuuga"
                            formId="form_heisei_01_kuuga_base"
                            animationState="idle"
                            facing={facing}
                            scale={scale}
                            spriteSheetOverride={buildSpriteSheetFrameOverride(
                              KUUGA_SKILL_ANIMATION_CONFIG.sheet,
                              ghost.frameIndex
                            )}
                          />
                        </div>
                      ))}

                      <div
                        className="relative z-10"
                        style={{
                          transform: `translate3d(${kuugaTx}px, ${kuugaTy}px, 0)`,
                          willChange: 'transform',
                        }}
                      >
                        {passivePreviewActive ? (
                          <AncientWarriorAura mode="absorption" />
                        ) : sampledKuuga.aura !== 'none' ? (
                          <div className="vfx-ancient-warrior-aura" aria-hidden="true">
                            <PixelVfxCanvas
                              kind="golden_aura"
                              progress={sampledKuuga.vfxLoopProgress}
                              tone={sampledKuuga.aura === 'red_gold_charge' ? 'crimson' : 'gold'}
                              intensity={sampledKuuga.aura === 'red_gold_charge' ? 1.05 : 0.85}
                              className="h-full w-full"
                            />
                          </div>
                        ) : null}

                        {sampledKuuga.groundRing !== 'none' && (
                          <CinematicGroundRing
                            kind={sampledKuuga.groundRing}
                            progress={sampledKuuga.localProgress}
                          />
                        )}

                        <BattleSprite
                          riderId="heisei_01_kuuga"
                          formId="form_heisei_01_kuuga_base"
                          animationState="idle"
                          facing={facing}
                          scale={scale}
                          spriteSheetOverride={kuugaSheetOverride}
                          debug={true}
                          showCanvasBounds={showBounds}
                          showContentBounds={false}
                          showAnchorMarker={showAnchor}
                        />

                        {(sampledKuuga.beltGlow ||
                          sampledKuuga.fistFlame ||
                          sampledKuuga.kickFootCharge ||
                          sampledKuuga.kickLegTrail) && (
                          <CinematicCharacterFocusFx
                            beltGlow={sampledKuuga.beltGlow}
                            fistFlame={sampledKuuga.fistFlame}
                            fistFlameMode={sampledKuuga.fistChargeMode === 'gather' ? 'gather' : 'trail'}
                            fistFlameIntensity={
                              sampledKuuga.fistChargeIntensity > 0
                                ? sampledKuuga.fistChargeIntensity
                                : 1
                            }
                            kickFootCharge={sampledKuuga.kickFootCharge}
                            kickFootChargeIntensity={sampledKuuga.kickFootChargeIntensity}
                            kickLegTrail={sampledKuuga.kickLegTrail}
                            facing={facing}
                            frameIndex={sampledKuuga.frameIndex}
                            progress={sampledKuuga.vfxLoopProgress}
                            paused={animPaused}
                          />
                        )}

                        {sampledKuuga.landingDust && sampledKuuga.groundRing !== 'blast' && (
                          <CinematicGroundRing
                            kind="blast"
                            progress={sampledKuuga.localProgress}
                            paused={animPaused}
                          />
                        )}

                        {sampledKuuga.impact !== 'none' && (
                          <CinematicImpactBurst
                            kind={sampledKuuga.impact}
                            facing={facing}
                            frameIndex={sampledKuuga.frameIndex}
                            progress={sampledKuuga.impactLocalProgress}
                            paused={animPaused}
                          />
                        )}

                        {passivePreviewActive && (
                          <div
                            key={`passive_${passiveTriggerToken}`}
                            className="kuuga-passive-stack-badge"
                            data-passive-stacks={passiveStackCount}
                          >
                            ANCIENT WARRIOR {passiveStackCount}/{KUUGA_SKILL_ANIMATION_CONFIG.passive.maxStacks}
                          </div>
                        )}
                      </div>

                      <span className="mt-1 bg-[#0C0E12]/90 px-1.5 py-0.5 text-[9px] text-[#D4B477] tabular-nums">
                        skill_sheet.png · Frame {sampledKuuga.frameIndex} ({sampledKuuga.phaseLabel})
                      </span>
                    </div>

                    <div
                      className="relative flex flex-col items-center justify-end pb-2"
                      style={{ height: `${canvasPx}px` }}
                      aria-hidden="true"
                    >
                      {showBurnTag && (
                        <div className="absolute -top-2 whitespace-nowrap border border-[#F97316] bg-[#1C0F08]/95 px-1.5 py-0.5 font-pixel text-[7px] text-[#FDBA74]">
                          BURN
                        </div>
                      )}
                      {sampledKuuga.delayedExplosion && (
                        <div className="pointer-events-none absolute bottom-2 left-1/2 z-20 h-[112px] w-[112px] -translate-x-1/2">
                          <PixelVfxCanvas
                            kind="fire_explosion"
                            progress={sampledKuuga.delayedExplosionProgress}
                            durationMs={550}
                            loop={false}
                            paused={animPaused}
                            intensity={0.96}
                            seed={709}
                            className="h-full w-full"
                          />
                        </div>
                      )}
                      <div
                        key={recoilClass ? `tgt_${sampledKuuga.sequenceId}_${sampledKuuga.stepIndex}` : 'tgt_idle'}
                        className={`flex h-20 w-10 items-center justify-center border border-dashed border-[#EF4444] bg-[#EF4444]/15 text-[8px] font-bold text-[#FCA5A5] ${recoilClass}`}
                      >
                        TGT
                      </div>
                      <span className="mt-1 text-[8px] text-[#9299A6]">Target</span>
                    </div>
                  </div>
                </div>

                {sampledKuuga.impactFlash && (
                  <div
                    key={`flash_${sampledKuuga.sequenceId}_${sampledKuuga.stepIndex}`}
                    className="cinematic-impact-flash"
                    aria-hidden="true"
                  />
                )}

                {activeSequence.cutIn && sampledKuuga.cutInActive && (
                  <UltimateCutIn
                    riderId={activeSequence.riderId}
                    skillName={activeSequence.cutIn.skillName}
                    subtitle={activeSequence.cutIn.subtitle}
                    accentColor={activeSequence.cutIn.accentColor}
                    secondaryColor={activeSequence.cutIn.secondaryColor}
                    palette={activeSequence.cutIn.palette}
                    eyeFocus={activeSequence.cutIn.eyeFocus}
                    mode={effectiveLabMode}
                    phase={sampledKuuga.cutInPhase}
                    phaseProgress={sampledKuuga.cutInPhaseProgress}
                    visible={true}
                    progress={sampledKuuga.cutInProgress}
                    isPaused={animPaused}
                    speed={animSpeed}
                    onCancel={handleCancelSequence}
                  />
                )}
              </div>
            );
          })()}

          {/* Timeline Scrubber & Frame Order Readout */}
          <div className="mt-3 border border-[#303642] bg-[#181C24] p-3 text-[10px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-pixel text-[8px] text-[#D4B477]">
                  {activeSequence.skillName.toUpperCase()}
                </span>
                <span className="tabular-nums text-[#E8E9ED]">
                  {Math.round(animElapsedMs)}ms / {totalPlaybackDurationMs}ms ({(totalPlaybackDurationMs / effectiveLabSpeed / 1000).toFixed(2)}s real · {effectiveLabMode.toUpperCase()} {effectiveLabSpeed.toFixed(2)}×)
                </span>
                <span className="text-[#9299A6]">·</span>
                <span className="tabular-nums text-[#45D9FF]">
                  Frame {sampledKuuga.frameIndex} (r{Math.floor((sampledKuuga.frameIndex - 1) / 4)} c{(sampledKuuga.frameIndex - 1) % 4})
                </span>
                <span className="text-[#9299A6]">·</span>
                <span className="text-[#EAB308]">{sampledKuuga.phaseLabel}</span>
                <span className="text-[#9299A6]">·</span>
                <span className="tabular-nums text-[#D4B477]">
                  Shot {sampledKuuga.cameraShot.type}
                </span>
                {sampledKuuga.cutInActive && (
                  <span className="tabular-nums text-[#FCA5A5]">
                    Cut-In {sampledKuuga.cutInPhase}
                  </span>
                )}
                <span className="text-[#9299A6]">·</span>
                <span className="tabular-nums text-[#9299A6]">
                  Cam {Math.round(sampledKuuga.camera.zoom * 100)}%
                </span>
                <span className="tabular-nums text-[#9299A6]">
                  Dim {Math.round(sampledKuuga.camera.dimOpacity * 100)}%
                </span>
                {sampledKuuga.isHitStopActive && (
                  <span className="border border-[#EF4444] bg-[#EF4444]/20 px-1.5 py-0.5 font-pixel text-[7px] text-[#FCA5A5]">
                    HIT STOP
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1 tabular-nums">
                {(() => {
                  const activeOrderIdx =
                    activeSequence.frameOrder.length === activeSequence.steps.length
                      ? sampledKuuga.stepIndex
                      : activeSequence.frameOrder.indexOf(sampledKuuga.frameIndex);
                  return activeSequence.frameOrder.map((frameNum, idx) => (
                    <span
                      key={`${activeSequence.id}_f_${idx}`}
                      className={`border px-1.5 py-0.5 text-[9px] font-semibold ${
                        idx === activeOrderIdx && !sampledKuuga.cutInActive
                          ? 'border-[#D4B477] bg-[#D4B477] text-[#0C0E12]'
                          : 'border-[#303642] bg-[#0C0E12] text-[#9299A6]'
                      }`}
                    >
                      F{frameNum}
                    </span>
                  ));
                })()}
              </div>
            </div>

            {animSeqKey === 'activeSkill' && (
              <div className="mt-2 flex flex-wrap gap-1.5 text-[9px] tabular-nums">
                {(
                  [
                    { label: 'Gather', min: 0, max: 250 },
                    { label: 'Dash', min: 250, max: 550 },
                    { label: 'Impact', min: 550, max: 850 },
                    { label: 'Embers', min: 850, max: 1100 },
                    { label: 'Recover', min: 1100, max: 1501 },
                  ] as const
                ).map((m) => {
                  const startPlayMs = mapCanonicalMsToPlaybackMs(activeSequence, m.min, animMode);
                  const endPlayMs = mapCanonicalMsToPlaybackMs(activeSequence, Math.min(m.max, activeSequence.previewDurationMs), animMode);
                  const active =
                    sampledKuuga.canonicalElapsedMs >= m.min &&
                    sampledKuuga.canonicalElapsedMs < m.max;
                  return (
                    <button
                      key={m.label}
                      type="button"
                      onClick={() => {
                        if (activeCutscene && activeCutscene.sequence.id === activeSequence.id) {
                          cutsceneCtrl.seek(startPlayMs);
                        } else {
                          cutsceneCtrl.start({
                            sequence: activeSequence,
                            targetLabel: 'Target',
                            startPaused: true,
                            initialSpeed: animSpeed,
                            initialMode: animMode,
                          });
                          cutsceneCtrl.seek(startPlayMs);
                        }
                      }}
                      className={`cursor-pointer border px-1.5 py-0.5 ${
                        active
                          ? 'border-[#F59E0B] bg-[#F59E0B]/20 text-[#FDE68A]'
                          : 'border-[#303642] bg-[#0C0E12] text-[#9299A6] hover:text-[#E8E9ED]'
                      }`}
                    >
                      {(startPlayMs / 1000).toFixed(2)}–{(endPlayMs / 1000).toFixed(2)}s {m.label}
                    </button>
                  );
                })}
              </div>
            )}

            {animSeqKey === 'ultimateSkill' && (
              <div className="mt-2 flex flex-wrap gap-1.5 text-[9px] tabular-nums">
                {(
                  [
                    { label: 'Cut-In', min: 0, max: 900 },
                    { label: 'Foot Charge', min: 900, max: 1550 },
                    { label: 'Foot Focus', min: 1550, max: 2050 },
                    { label: 'Impact Pass', min: 2050, max: 2280 },
                    { label: 'Landing', min: 2280, max: 2600 },
                    { label: 'Delayed Blast', min: 2600, max: 3150 },
                    { label: 'Restore', min: 3150, max: 3501 },
                  ] as const
                ).map((m) => {
                  const startPlayMs = mapCanonicalMsToPlaybackMs(activeSequence, m.min, animMode);
                  const endPlayMs = mapCanonicalMsToPlaybackMs(activeSequence, Math.min(m.max, activeSequence.previewDurationMs), animMode);
                  const active =
                    sampledKuuga.canonicalElapsedMs >= m.min &&
                    sampledKuuga.canonicalElapsedMs < m.max;
                  return (
                    <button
                      key={m.label}
                      type="button"
                      onClick={() => {
                        if (activeCutscene && activeCutscene.sequence.id === activeSequence.id) {
                          cutsceneCtrl.seek(startPlayMs);
                        } else {
                          cutsceneCtrl.start({
                            sequence: activeSequence,
                            targetLabel: 'Target',
                            startPaused: true,
                            initialSpeed: animSpeed,
                            initialMode: animMode,
                          });
                          cutsceneCtrl.seek(startPlayMs);
                        }
                      }}
                      className={`cursor-pointer border px-1.5 py-0.5 ${
                        active
                          ? 'border-[#EF4444] bg-[#EF4444]/20 text-[#FCA5A5]'
                          : 'border-[#303642] bg-[#0C0E12] text-[#9299A6] hover:text-[#E8E9ED]'
                      }`}
                    >
                      {(startPlayMs / 1000).toFixed(2)}–{(endPlayMs / 1000).toFixed(2)}s {m.label}
                    </button>
                  );
                })}
              </div>
            )}

            <input
              type="range"
              min={0}
              max={totalPlaybackDurationMs}
              step={10}
              value={Math.min(totalPlaybackDurationMs, Math.round(animElapsedMs))}
              onChange={(e) => {
                const targetMs = Number(e.target.value);
                if (activeCutscene && activeCutscene.sequence.id === activeSequence.id) {
                  cutsceneCtrl.seek(targetMs);
                } else {
                  cutsceneCtrl.start({
                    sequence: activeSequence,
                    targetLabel: 'Target',
                    startPaused: true,
                    initialSpeed: animSpeed,
                    initialMode: animMode,
                  });
                  cutsceneCtrl.seek(targetMs);
                }
              }}
              className="mt-2.5 w-full cursor-pointer accent-[#D4B477]"
              aria-label="Animation timeline scrubber"
            />

            <div className="mt-2 border-t border-[#303642] pt-2 text-[10px] text-[#9299A6]">
              <span className="font-semibold text-[#EAB308]">Timing Compatibility: </span>
              {activeSequence.timingCompatibilityNote}
            </div>
          </div>
        </div>
      ) : (
      <div className="min-h-0 flex-1 overflow-auto p-3 sm:p-4">
        <div
          className={`relative mx-auto w-max min-w-full border border-[#303642] ${
            showChecker ? 'sprite-lab-checker' : 'bg-[#0C0E12]'
          }`}
        >
          {/* Shared Horizontal Ground Baseline across all 5 Riders */}
          {showBaseline && (
            <div
              className="pointer-events-none absolute inset-x-0 z-10 border-t border-[#D4B477]"
              style={{ top: `${baselineFromTopPx + 12}px` }}
              aria-hidden="true"
            >
              <span className="absolute -top-4 left-2 bg-[#0C0E12]/90 px-1 text-[9px] font-semibold text-[#D4B477] tabular-nums">
                BASELINE Y={BATTLE_SPRITE_SCALE_POLICY.exportBaselineY}/512 ({BATTLE_SPRITE_SCALE_POLICY.nativeBaselineY}/128)
              </span>
            </div>
          )}

          <div className="flex flex-nowrap items-start justify-center gap-1 pt-3 pb-2">
            {batchRiders.map(({ rider, baseForm }) => {
              const report = reports[rider.id];
              const meta = resolveRiderBattleSprite(
                rider.id,
                baseForm?.formId ?? null,
                selectedState,
                { allowIdleFallback: false }
              );
              const statusLabel =
                selectedState !== 'idle'
                  ? 'RESERVED'
                  : report?.status === 'loaded'
                    ? 'LOADED'
                    : report?.status === 'error'
                      ? 'ERROR'
                      : report?.status === 'missing'
                        ? 'MISSING'
                        : 'LOADING';
              const statusColor =
                statusLabel === 'LOADED'
                  ? '#22C55E'
                  : statusLabel === 'RESERVED'
                    ? '#D4B477'
                    : statusLabel === 'LOADING'
                      ? '#45D9FF'
                      : '#EF4444';
              const mirrorNote = facing === 'left' && meta && !meta.mirrorAllowed;

              return (
                <div
                  key={rider.id}
                  className="flex shrink-0 flex-col items-center border-r border-[#303642]/50 last:border-r-0"
                  style={{ minWidth: `${slotMinWidth}px` }}
                >
                  {/* Sprite Canvas */}
                  <BattleSprite
                    riderId={rider.id}
                    formId={baseForm?.formId ?? null}
                    animationState={selectedState}
                    facing={facing}
                    scale={scale}
                    debug={true}
                    showCanvasBounds={showBounds}
                    showContentBounds={showBounds}
                    showAnchorMarker={showAnchor}
                    onAssetReport={(rep) => handleReport(rider.id, rep)}
                  />

                  {/* Compact Technical Metadata Panel */}
                  <div className="mt-2 w-full border-t border-[#303642] bg-[#181C24]/95 px-2.5 py-2 text-left text-[10px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-pixel text-[9px] text-[#E8E9ED]">
                        {String(rider.eraIndex).padStart(2, '0')}. {rider.name.toUpperCase()}
                      </span>
                      <span
                        className="border px-1 py-0.5 text-[8px] font-bold tracking-wider"
                        style={{
                          borderColor: statusColor,
                          color: statusColor,
                        }}
                      >
                        {statusLabel}
                      </span>
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[9px] text-[#9299A6]">
                      <span className="text-[#E8E9ED]">{rider.baseForm}</span>
                      <span>·</span>
                      <span className="text-[#D4B477]">{rider.rarity ?? 'TBD'}</span>
                      <span>·</span>
                      <span style={{ color: ATTRIBUTES[rider.attribute].color }}>
                        {ATTRIBUTES[rider.attribute].displayName}
                      </span>
                      <span>·</span>
                      <span>{RIDER_CLASSES[rider.class].displayName}</span>
                    </div>

                    <div className="mt-1.5 space-y-0.5 border-t border-[#303642]/70 pt-1 text-[9px] text-[#9299A6] tabular-nums">
                      <div className="flex justify-between gap-2">
                        <span>Dimensions</span>
                        <span className="text-[#E8E9ED]">
                          {report?.naturalWidth && report?.naturalHeight
                            ? `${report.naturalWidth}×${report.naturalHeight}`
                            : meta
                              ? `${meta.width}×${meta.height}`
                              : '—'}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span>Bounds</span>
                        <span className="text-[#E8E9ED]">
                          {meta
                            ? `${meta.contentBounds.width}×${meta.contentBounds.height}`
                            : '—'}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span>Facing</span>
                        <span className={mirrorNote ? 'text-[#D4B477]' : 'text-[#E8E9ED]'}>
                          {mirrorNote ? 'Mirror* (asym.)' : facing}
                        </span>
                      </div>
                      <div className="truncate text-[8px] text-[#9299A6]/85" title={rider.id}>
                        ID: {rider.id}
                      </div>
                      <div
                        className="truncate text-[8px] text-[#9299A6]/85"
                        title={baseForm?.formId ?? 'none'}
                      >
                        Form: {baseForm?.formId ?? 'none'}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Concise Scale & Policy Footer Note */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border border-[#303642] bg-[#181C24] px-3 py-2 text-[10px] text-[#9299A6]">
          <span>
            Scale Policy: Uniform humanoid Battle Chibi proportions (Kuuga master ref). Boss,
            Tank, Rarity, HP, and ATK do not auto-scale sprite size.
          </span>
          <span>
            *Asymmetric weapons/belts marked{' '}
            <span className="text-[#D4B477]">mirrorAllowed: false</span> should receive
            dedicated left-facing sprites in a future phase.
          </span>
        </div>
      </div>
      )}
    </section>
  );
}
