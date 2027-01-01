/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { getRiderById } from './riderDatabase';
import type { BattleSpeedMode } from './battleData';
import { BattleSprite } from './BattleSprite';
import {
  DEFAULT_READY_ASSET_VALIDATION,
  DEFAULT_SIGNATURE_CUTIN_PALETTE,
  KUUGA_FRAME_ANCHORS,
  KUUGA_SKILL_ANIMATION_CONFIG,
  MONSTER_POSE_FRAMES,
  applyEasing,
  buildSpriteSheetFrameOverride,
  getMonsterAnimationConfigByEnemyId,
  getMonsterFrameSourceRect,
  getRiderSkillAnimationConfig,
  getSequencePlaybackDurationMs,
  resolveAnimationPlaybackProfile,
  resolveCinematicCameraTransform,
  resolveCutInPhase,
  resolveSkillPresentation,
  resolveSpritePointToCanvasPercent,
  sampleSkillAnimationForMode,
  validateMonsterSpriteSheetDimensions,
} from './skillAnimation';
import type {
  ActiveSkillCutsceneState,
  CinematicPlaybackMode,
  CutInEyeFocusConfig,
  CutInPaletteConfig,
  CutInPhase,
  SkillImpactVfxKind,
  SkillPresentationConfig,
  SkillPreviewAssetValidation,
} from './skillAnimation';
import {
  PROCEDURAL_VFX_SPECS,
  renderProceduralPixelVfx,
  sharedAdaptiveVfxMonitor,
} from './proceduralPixelVfx';
import type { AdaptiveVfxQualityTier, ProceduralPixelVfxKind } from './proceduralPixelVfx';

// =============================================================================
// LOCALIZED CONTROL LABELS (THAI & ENGLISH)
// =============================================================================

export interface SkillCutsceneLabels {
  readonly replay?: string;
  readonly pause?: string;
  readonly resume?: string;
  readonly close?: string;
  readonly skip?: string;
  readonly ultimateKicker?: string;
  readonly passiveKicker?: string;
  readonly stackLabel?: string;
  readonly fallbackNotice?: string;
  readonly previewTag?: string;
  readonly modeNormal?: string;
  readonly modeQuick?: string;
  readonly speedLimitedHint?: string;
  readonly nextModePrefix?: string;
}

// =============================================================================
// 1. UNIVERSAL ULTIMATE FULL ART CUT-IN (REUSABLE FOR ALL RIDERS)
// =============================================================================

export interface UltimateCutInProps {
  /** Rider ID resolved against RIDER_DATABASE to reuse existing Full Art assets. */
  riderId: string;
  /** Optional subtitle displayed beneath the skill name (defaults to Rider base form). */
  subtitle?: string;
  /** Bold metallic display title of the Ultimate Skill (e.g. "MIGHTY KICK"). */
  skillName: string;
  /** Optional localized kicker text (default "ULTIMATE FINISH"). */
  kickerLabel?: string;
  /** Optional localized skip button label (default "SKIP"). */
  skipLabel?: string;
  /** Set false when validation reports Full Art is missing to render clean fallback. */
  allowFullArt?: boolean;
  /** Optional R8 Attack Cut-in artwork path (replaces default Rider Full Art, disables standing eye-focus crop). */
  artAsset?: string;
  /** Primary slash/accent hex color. */
  accentColor?: string;
  /** Secondary highlight hex color. */
  secondaryColor?: string;
  /** Optional R1 motion-graphic palette (defaults to crimson/antique-gold/ivory/charcoal). */
  palette?: CutInPaletteConfig;
  /** Optional eye-focus framing coordinates inside the Rider's existing Full Art. */
  eyeFocus?: CutInEyeFocusConfig;
  /** Playback mode ('normal' = full signature cut-in, 'quick' = compact ~0.38s cut-in). */
  mode?: CinematicPlaybackMode;
  /** Optional pre-resolved phase from shared timeline sampler. */
  phase?: CutInPhase;
  /** Optional pre-resolved sub-phase progress [0..1]. */
  phaseProgress?: number;
  /** Whether the cut-in overlay is currently active. */
  visible: boolean;
  /** Normalized progress [0..1] for deterministic timeline / scrubber sync. */
  progress?: number;
  /** Pause flag freezes CSS animations cleanly. */
  isPaused?: boolean;
  /** Speed multiplier (x1/x2). */
  speed?: BattleSpeedMode;
  /** Optional cancel/skip handler. */
  onCancel?: () => void;
}

/**
 * Original Signature JRPG Motion-Graphics Cut-In (R1).
 *
 * Palette: Crimson, Antique Gold, Ivory, Charcoal.
 * Features:
 *  - Asymmetrical stepped architectural panels (original tokusatsu crest geometry)
 *  - Crisp pure-CSS pixel halftone textures
 *  - Independent parallax motion for backdrop, stepped panels, artwork, typography,
 *    and golden highlights driven purely by the single timeline clock
 *  - Brief eye-focus visor beat with deterministic procedural pixel glint sweep
 *    before transitioning cleanly into battle
 *  - Normal (full ~0.70s) & Quick (compact ~0.38s) support at ×1 and ×2 speed
 */
export const UltimateCutIn = memo(function UltimateCutIn({
  riderId,
  subtitle,
  skillName,
  kickerLabel = 'ULTIMATE FINISH',
  skipLabel = 'SKIP',
  allowFullArt = true,
  artAsset,
  accentColor = DEFAULT_SIGNATURE_CUTIN_PALETTE.crimson,
  secondaryColor = DEFAULT_SIGNATURE_CUTIN_PALETTE.antiqueGold,
  palette = DEFAULT_SIGNATURE_CUTIN_PALETTE,
  eyeFocus,
  mode = 'normal',
  phase: phaseProp,
  phaseProgress: phaseProgressProp,
  visible,
  progress,
  isPaused = false,
  speed = 1,
  onCancel,
}: UltimateCutInProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const rider = getRiderById(riderId);
  const isAttackArt = Boolean(artAsset);
  const fullArtSrc = allowFullArt && !imgFailed ? artAsset ?? rider?.assets.fullArt ?? null : null;

  useEffect(() => {
    setImgFailed(false);
  }, [riderId, artAsset, allowFullArt, visible]);

  if (!visible) return null;

  const resolvedSubtitle = subtitle ?? rider?.baseForm.toUpperCase() ?? '';
  const isQuick = mode === 'quick';

  const p =
    typeof progress === 'number' && Number.isFinite(progress)
      ? Math.max(0, Math.min(1, progress))
      : 0.42;

  const resolvedPhaseObj =
    phaseProp && phaseProp !== 'none' && typeof phaseProgressProp === 'number'
      ? { phase: phaseProp, phaseProgress: Math.max(0, Math.min(1, phaseProgressProp)) }
      : resolveCutInPhase(p, mode);
  const cutInPhase = resolvedPhaseObj.phase;
  const pt = resolvedPhaseObj.phaseProgress;

  // Independent layer kinematics (pure functions of single timeline progress p)
  // NORMAL (900ms): panel_enter (0-120) -> art_reveal (120-300) -> eye_focus (300-500) -> title_reveal (500-750) -> exit (750-900)
  // QUICK  (400ms): panel_enter (0-80)  -> combined_reveal (80-320) -> exit (320-400)
  const driftT = applyEasing('linear', p);
  let overlayOpacity = 1;
  let upperSlabX = 0;
  let lowerSlabX = 0;
  let goldRailX = 0;
  let halftoneShiftX = -driftT * 32;
  let speedLineOffsetPx = -driftT * (isQuick ? 140 : 220);
  let speedLineOpacity = 0.72;
  let portraitX = 0;
  let portraitY = 0;
  let portraitScale = 1;
  let portraitOpacity = 0;
  let typeX = 0;
  let typeY = 0;
  let typeOpacity = 0;
  let typeLetterSpacing = isQuick ? 0.08 : 0.09;
  let highlightSweepX = -120;
  let goldBarScale = 0;
  let bracketSpread = 0; // px outward
  let eyeApertureOpen = 0; // [0..1]
  let eyeFocusOpacity = 0;
  let eyeImageScale = 1;
  let eyeGlintProgress = 0;
  let flashBloomOpacity = 0;
  let titleGlintProgress = 0;

  if (cutInPhase === 'panel_enter') {
    const e = applyEasing('easeOutExpo', pt);
    overlayOpacity = Math.min(1, pt * 3.0);
    upperSlabX = (1 - e) * (isQuick ? -48 : -54);
    lowerSlabX = (1 - e) * (isQuick ? 48 : 56);
    goldRailX = (1 - e) * (isQuick ? -64 : -76);
    bracketSpread = (1 - e) * 18;
    speedLineOpacity = 0.35 + e * 0.45;
    portraitOpacity = isQuick ? e * 0.25 : 0;
    portraitX = -26;
    typeOpacity = 0;
    goldBarScale = pt * 0.14;
    flashBloomOpacity = (1 - pt) * (isQuick ? 0.3 : 0.22);
  } else if (cutInPhase === 'art_reveal') {
    // Normal 120–300ms: Full Art hero entrance (typography held back for clean focal hierarchy)
    const e = applyEasing('easeOutExpo', pt);
    const eSoft = applyEasing('easeOutCubic', pt);
    overlayOpacity = 1;
    upperSlabX = eSoft * 1.6;
    lowerSlabX = -eSoft * 1.8;
    goldRailX = eSoft * 3.0;
    bracketSpread = (1 - eSoft) * 4;
    portraitX = (1 - e) * -26;
    portraitY = (1 - e) * 5;
    portraitScale = 1.11 - e * 0.11;
    portraitOpacity = Math.min(1, e * 1.25);
    typeOpacity = 0;
    speedLineOpacity = 0.78;
    goldBarScale = 0.14 + pt * 0.18;
    flashBloomOpacity = pt < 0.28 ? (1 - pt / 0.28) * 0.16 : 0;
  } else if (cutInPhase === 'eye_focus') {
    // Normal 300–500ms: Cinematic helmet & eye visor beat
    const openE = applyEasing('easeOutExpo', Math.min(1, pt * 2.4));
    const closeE = pt > 0.8 ? applyEasing('easeInQuad', (pt - 0.8) / 0.2) : 0;
    overlayOpacity = 1;
    upperSlabX = 1.6 + pt * 3.2;
    lowerSlabX = -1.8 - pt * 3.4;
    goldRailX = 3.0 + pt * 6.0;
    portraitX = pt * 2.4;
    portraitScale = 1.0 + pt * 0.04;
    portraitOpacity = Math.max(0.28, 1 - openE * 0.65);
    typeOpacity = 0;
    speedLineOpacity = 0.48;
    eyeApertureOpen = openE * (1 - closeE * 0.28);
    eyeFocusOpacity = Math.min(1, pt * 4.5) * (1 - closeE * 0.2);
    eyeImageScale = 0.96 + pt * 0.13;
    eyeGlintProgress = Math.max(0, Math.min(1, (pt - 0.06) / 0.88));
    goldBarScale = 0.32 + pt * 0.24;
    flashBloomOpacity = pt < 0.2 ? (1 - pt / 0.2) * 0.28 : 0;
  } else if (cutInPhase === 'title_reveal') {
    // Normal 500–750ms: Bold skill title reveal + sweeping golden energy highlight
    const eType = applyEasing('easeOutExpo', Math.min(1, pt * 1.4));
    const eArt = applyEasing('easeOutCubic', pt);
    overlayOpacity = 1;
    upperSlabX = 4.8 + eArt * 2.8;
    lowerSlabX = -5.2 - eArt * 3.0;
    goldRailX = 9.0 + eArt * 4.2;
    portraitX = -2.0 + eArt * 2.0;
    portraitY = -eArt * 1.0;
    portraitScale = 1.0 + eArt * 0.035;
    portraitOpacity = 0.72 + Math.min(0.28, pt * 1.1);
    typeX = (1 - eType) * 30;
    typeY = (1 - eType) * -2;
    typeOpacity = Math.min(1, eType * 1.2);
    typeLetterSpacing = 0.17 - eType * 0.08;
    highlightSweepX = -120 + applyEasing('easeOutCubic', pt) * 285;
    titleGlintProgress = Math.min(1, pt * 1.15);
    speedLineOpacity = 0.84;
    eyeApertureOpen = Math.max(0, (1 - Math.min(1, pt * 4.2)) * 0.72);
    eyeFocusOpacity = Math.max(0, 1 - Math.min(1, pt * 4.5));
    goldBarScale = 0.56 + pt * 0.44;
    flashBloomOpacity = pt < 0.18 ? (1 - pt / 0.18) * 0.2 : 0;
  } else if (cutInPhase === 'combined_reveal') {
    // Quick 80–320ms: Simultaneous character + skill title reveal (bespoke dual-focal layout)
    const eIn = applyEasing('easeOutExpo', Math.min(1, pt * 2.1));
    const eDrift = applyEasing('linear', pt);
    overlayOpacity = 1;
    upperSlabX = eDrift * 3.4;
    lowerSlabX = -eDrift * 3.6;
    goldRailX = eDrift * 6.8;
    portraitX = (1 - eIn) * -20 + eDrift * 2.2;
    portraitY = (1 - eIn) * 3;
    portraitScale = 1.08 - eIn * 0.08 + eDrift * 0.03;
    portraitOpacity = Math.min(1, 0.25 + eIn * 0.75);
    typeX = (1 - eIn) * 24 - eDrift * 1.8;
    typeY = 0;
    typeOpacity = Math.min(1, eIn * 1.25);
    typeLetterSpacing = 0.14 - eIn * 0.06;
    highlightSweepX = -115 + applyEasing('easeOutCubic', pt) * 270;
    titleGlintProgress = pt;
    speedLineOpacity = 0.88;
    goldBarScale = 0.14 + pt * 0.86;
    flashBloomOpacity = pt < 0.22 ? (1 - pt / 0.22) * 0.22 : 0;
  } else {
    // Exit transition (Normal 750–900ms, Quick 320–400ms): seamless split into battle stage
    const e = applyEasing('easeInQuad', pt);
    overlayOpacity = Math.max(0, 1 - e);
    upperSlabX = (isQuick ? 3.4 : 7.6) + e * 30;
    lowerSlabX = (isQuick ? -3.6 : -8.2) - e * 30;
    goldRailX = (isQuick ? 6.8 : 13.2) + e * 40;
    bracketSpread = e * 16;
    portraitX = (isQuick ? 2.2 : 0) + e * 16;
    portraitScale = (isQuick ? 1.03 : 1.035) + e * 0.08;
    portraitOpacity = Math.max(0, 1 - e * 1.15);
    typeX = (isQuick ? -1.8 : 0) - e * 16;
    typeOpacity = Math.max(0, 1 - e * 1.3);
    speedLineOpacity = Math.max(0, 0.8 * (1 - e));
    goldBarScale = 1;
    flashBloomOpacity = (1 - pt) * (isQuick ? 0.26 : 0.22);
  }

  // Resolved eye-focus crop geometry (default tuned for Kuuga's Full Art helmet + eyes)
  const resolvedEyeFocus: CutInEyeFocusConfig = eyeFocus ?? {
    centerX: 0.36,
    centerY: 0.19,
    zoom: 2.35,
    framingBiasX: 4,
  };
  const eyeLeftPct = (50 + (resolvedEyeFocus.framingBiasX ?? 0) - resolvedEyeFocus.centerX * 100 * resolvedEyeFocus.zoom).toFixed(2);
  const eyeTopPct = (50 - resolvedEyeFocus.centerY * 100 * resolvedEyeFocus.zoom).toFixed(2);
  const eyeSizePct = (resolvedEyeFocus.zoom * 100).toFixed(2);

  // R8: When rendering supplied mid-air Attack Cut-in artwork, keep full diving pose framed with smooth motion zoom
  if (isAttackArt && cutInPhase !== 'panel_enter' && cutInPhase !== 'exit') {
    const attackZoomE = applyEasing('easeOutCubic', p);
    portraitOpacity = Math.max(portraitOpacity, 0.96);
    portraitScale = 1.0 + attackZoomE * 0.14;
    portraitX = (1 - attackZoomE) * -10;
    portraitY = (1 - attackZoomE) * 6;
    if (cutInPhase === 'eye_focus') {
      typeOpacity = Math.max(typeOpacity, Math.min(1, pt * 1.4));
      typeX = (1 - applyEasing('easeOutExpo', Math.min(1, pt * 1.4))) * 18;
      highlightSweepX = -90 + pt * 180;
    }
  }

  const showEyeFocus = !isAttackArt && eyeFocusOpacity > 0.02;

  return (
    <div
      className={`ultimate-cutin-overlay ${isQuick ? 'is-quick' : 'is-normal'} ${
        isPaused ? 'battle-anim-paused' : ''
      }`}
      data-rider-id={riderId}
      data-skill-name={skillName}
      data-cutin-mode={mode}
      data-cutin-phase={cutInPhase}
      data-speed={speed}
      role="presentation"
      aria-label={`Signature cut-in: ${skillName}`}
      style={{
        ['--cutin-crimson' as string]: palette.crimson,
        ['--cutin-deep-crimson' as string]: palette.deepCrimson,
        ['--cutin-gold' as string]: palette.antiqueGold,
        ['--cutin-ivory' as string]: palette.ivory,
        ['--cutin-charcoal' as string]: palette.charcoal,
        ['--cutin-accent' as string]: accentColor,
        ['--cutin-secondary' as string]: secondaryColor,
        opacity: overlayOpacity,
      }}
    >
      {/* Layer 1: Charcoal Matte Backdrop + Pixel Halftone Field (parallax depth 1) */}
      <div className="ultimate-cutin-backdrop" aria-hidden="true">
        <div
          className="ultimate-cutin-halftone"
          style={{
            transform: `translate3d(${halftoneShiftX.toFixed(2)}px, 0, 0)`,
          }}
        />
        <div className="ultimate-cutin-vignette" />
      </div>

      {/* Layer 2: Upper-Left Asymmetrical Stepped Charcoal/Crimson Slab (parallax depth 2) */}
      <div
        className="ultimate-cutin-slab-upper"
        style={{
          transform: `translate3d(${upperSlabX.toFixed(2)}%, 0, 0)`,
        }}
        aria-hidden="true"
      >
        <div className="ultimate-cutin-slab-halftone" />
        <div className="ultimate-cutin-slab-gold-trim" />
      </div>

      {/* Layer 3: Lower-Right Asymmetrical Stepped Crimson/Charcoal Slab (parallax depth 3) */}
      <div
        className="ultimate-cutin-slab-lower"
        style={{
          transform: `translate3d(${lowerSlabX.toFixed(2)}%, 0, 0)`,
        }}
        aria-hidden="true"
      >
        <div className="ultimate-cutin-slab-halftone is-ivory" />
        <div className="ultimate-cutin-slab-gold-trim is-lower" />
      </div>

      {/* Layer 4: Midground Stepped Antique Gold Architectural Rail (parallax depth 4) */}
      <div
        className="ultimate-cutin-gold-rail"
        style={{
          transform: `translate3d(${goldRailX.toFixed(2)}%, -50%, 0)`,
        }}
        aria-hidden="true"
      >
        <div className="ultimate-cutin-gold-rail-inner" />
        <div
          className="ultimate-cutin-streaks"
          style={{
            backgroundPosition: `${speedLineOffsetPx.toFixed(1)}px 0px`,
            opacity: Number(speedLineOpacity.toFixed(2)),
          }}
        />
        <div className="ultimate-cutin-ivory-pin is-top" />
        <div className="ultimate-cutin-ivory-pin is-bottom" />
      </div>

      {/* Layer 5: Character Full Art Portrait Chamber (independent animation) */}
      <div
        className={`ultimate-cutin-portrait-wrap ${isAttackArt ? 'is-attack-art' : ''}`}
        style={{
          transform: `translate3d(${portraitX.toFixed(2)}%, ${portraitY.toFixed(2)}%, 0) scale(${portraitScale.toFixed(4)})`,
          opacity: portraitOpacity,
        }}
        aria-hidden="true"
      >
        <div className="ultimate-cutin-portrait-frame" />
        <div className="ultimate-cutin-portrait-backlight" />
        {fullArtSrc ? (
          <img
            src={fullArtSrc}
            alt={rider ? `${rider.fullName} Full Art` : riderId}
            draggable={false}
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="pixel-art ultimate-cutin-portrait"
          />
        ) : (
          <div className="ultimate-cutin-portrait-fallback font-pixel">
            <span>{rider?.name?.toUpperCase() ?? 'HERO'}</span>
          </div>
        )}
      </div>

      {/* Layer 6: Independent Typography Block & Sweeping Antique Gold Highlights */}
      <div
        className="ultimate-cutin-banner"
        style={{
          transform: `translate3d(${typeX.toFixed(2)}%, ${typeY.toFixed(2)}%, 0)`,
          opacity: typeOpacity,
        }}
      >
        <div className="ultimate-cutin-kicker">
          <span className="ultimate-cutin-kicker-crest" aria-hidden="true" />
          <span>{kickerLabel}</span>
          {isQuick && <span className="ultimate-cutin-kicker-mode">QUICK</span>}
        </div>
        <div className="ultimate-cutin-title-wrap">
          <div
            className="ultimate-cutin-title font-pixel"
            style={{ letterSpacing: `${typeLetterSpacing.toFixed(3)}em` }}
          >
            {skillName}
          </div>
          <div
            className="ultimate-cutin-title-sheen"
            style={{
              transform: `translate3d(${highlightSweepX.toFixed(2)}%, 0, 0) skewX(-18deg)`,
            }}
            aria-hidden="true"
          />
        </div>
        {resolvedSubtitle && (
          <div className="ultimate-cutin-subtitle-row">
            <span className="ultimate-cutin-subtitle-tick" aria-hidden="true" />
            <span className="ultimate-cutin-subtitle">{resolvedSubtitle}</span>
          </div>
        )}
        <div className="ultimate-cutin-bar" aria-hidden="true">
          <div
            className="ultimate-cutin-bar-fill"
            style={{ transform: `scaleX(${goldBarScale.toFixed(3)})` }}
          />
        </div>
        {/* Deterministic procedural pixel crest flash sweeping across typography */}
        {cutInPhase !== 'eye_focus' && titleGlintProgress > 0.05 && (
          <div className="ultimate-cutin-title-fx" aria-hidden="true">
            <PixelVfxCanvas
              kind="signature_flash"
              progress={Math.min(1, titleGlintProgress)}
              intensity={isQuick ? 0.92 : 1.0}
              seed={701}
              className="h-full w-full"
            />
          </div>
        )}
      </div>

      {/* Layer 7: Independent Stepped Gold Corner Crest Brackets */}
      <div
        className="ultimate-cutin-brackets"
        style={{
          inset: `clamp(12px, 3vh, 26px) clamp(14px, 3vw, 30px)`,
          transform: `scale(${(1 + bracketSpread / 360).toFixed(4)})`,
        }}
        aria-hidden="true"
      >
        <span className="ultimate-cutin-bracket is-tl" />
        <span className="ultimate-cutin-bracket is-tr" />
        <span className="ultimate-cutin-bracket is-bl" />
        <span className="ultimate-cutin-bracket is-br" />
      </div>

      {/* Layer 8: Brief Eye-Focus Visor Aperture (reuses exact existing Full Art) */}
      {showEyeFocus && (
        <div
          className="ultimate-cutin-eyefocus-stage"
          style={{ opacity: eyeFocusOpacity }}
          aria-hidden="true"
        >
          <div className="ultimate-cutin-eyefocus-backdrop" />
          <div
            className="ultimate-cutin-eyefocus-aperture"
            style={{
              transform: `translate3d(0, -50%, 0) scaleY(${Math.max(0.08, eyeApertureOpen).toFixed(4)})`,
            }}
          >
            <div className="ultimate-cutin-eyefocus-halftone" />
            {fullArtSrc ? (
              <div
                className="ultimate-cutin-eyefocus-art-wrap"
                style={{
                  transform: `scale(${eyeImageScale.toFixed(4)})`,
                }}
              >
                <img
                  src={fullArtSrc}
                  alt=""
                  draggable={false}
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="pixel-art ultimate-cutin-eyefocus-art"
                  style={{
                    width: `${eyeSizePct}%`,
                    height: 'auto',
                    maxWidth: 'none',
                    left: `${eyeLeftPct}%`,
                    top: `${eyeTopPct}%`,
                  }}
                />
              </div>
            ) : (
              <div className="ultimate-cutin-eyefocus-fallback font-pixel">
                {rider?.name?.toUpperCase() ?? 'HERO'}
              </div>
            )}
            <div className="ultimate-cutin-eyefocus-shade" />
            {/* Deterministic ivory-gold pixel visor glint directly across the compound eyes */}
            <div className="ultimate-cutin-eyefocus-glint">
              <PixelVfxCanvas
                kind="signature_flash"
                progress={eyeGlintProgress}
                intensity={1.2}
                seed={919}
                className="h-full w-full"
              />
            </div>
            <div className="ultimate-cutin-eyefocus-trim is-top" />
            <div className="ultimate-cutin-eyefocus-trim is-bottom" />
          </div>
        </div>
      )}

      {/* Subtle Ivory-Gold Snap Flash on Entry / Eye Focus Lock / Battle Transition */}
      {flashBloomOpacity > 0.01 && (
        <div
          className="ultimate-cutin-snap-flash"
          style={{ opacity: Number(flashBloomOpacity.toFixed(3)) }}
          aria-hidden="true"
        />
      )}

      {onCancel && (
        <button
          type="button"
          onClick={onCancel}
          className="ultimate-cutin-skip"
          aria-label={skipLabel}
        >
          {skipLabel}
        </button>
      )}
    </div>
  );
});

// =============================================================================
// 1B. REUSABLE SKILL PRESENTATION HIERARCHY BANNER (R2)
// Basic: none · Active: compact title · Passive: minimal notice · Ultimate: cut-in
// =============================================================================

export interface SkillPresentationBannerProps {
  presentation: SkillPresentationConfig;
  skillName: string;
  kickerLabel?: string;
  /** Canonical elapsed time in ms (keeps pause/resume/scrub/×1/×2/Quick synced). */
  canonicalElapsedMs: number;
}

export const SkillPresentationBanner = memo(function SkillPresentationBanner({
  presentation,
  skillName,
  kickerLabel,
  canonicalElapsedMs,
}: SkillPresentationBannerProps) {
  if (
    !presentation.showBanner ||
    presentation.tier === 'none' ||
    presentation.tier === 'signature_cutin'
  ) {
    return null;
  }

  const dur = Math.max(240, presentation.bannerDurationMs);
  if (canonicalElapsedMs < 0 || canonicalElapsedMs >= dur) {
    return null;
  }

  const t = canonicalElapsedMs / dur;
  const enterEnd = 0.16;
  const exitStart = 0.8;
  let opacity = 1;
  let shiftX = 0;

  if (t < enterEnd) {
    const e = applyEasing('easeOutExpo', t / enterEnd);
    opacity = e;
    shiftX = (1 - e) * -18;
  } else if (t > exitStart) {
    const e = applyEasing('easeInQuad', (t - exitStart) / (1 - exitStart));
    opacity = Math.max(0, 1 - e);
    shiftX = e * 10;
  }

  const isPassiveNotice = presentation.tier === 'passive_notice';

  return (
    <div
      className={`skill-presentation-banner ${
        isPassiveNotice ? 'is-passive-notice' : 'is-compact-title'
      }`}
      data-presentation-tier={presentation.tier}
      style={{
        ['--spb-accent' as string]:
          presentation.accentColor ?? DEFAULT_SIGNATURE_CUTIN_PALETTE.crimson,
        ['--spb-gold' as string]:
          presentation.secondaryColor ?? DEFAULT_SIGNATURE_CUTIN_PALETTE.antiqueGold,
        opacity: Number(opacity.toFixed(3)),
        transform: `translate3d(${shiftX.toFixed(1)}px, 0, 0)`,
      }}
      aria-hidden="true"
    >
      <span className="skill-presentation-crest" />
      <div className="skill-presentation-copy">
        {isPassiveNotice && kickerLabel && (
          <span className="skill-presentation-kicker font-pixel">{kickerLabel}</span>
        )}
        <span className="skill-presentation-name font-pixel">
          {skillName.toUpperCase()}
        </span>
      </div>
      {!isPassiveNotice && (
        <span
          className="skill-presentation-underline"
          style={{ transform: `scaleX(${Math.min(1, t / 0.72).toFixed(3)})` }}
        />
      )}
    </div>
  );
});

// =============================================================================
// 2. PROCEDURAL HD PIXEL VFX CANVAS RENDERER (PHASE 04.9-P0.7)
// =============================================================================

export interface PixelVfxCanvasProps {
  /** Which procedural HD pixel-art effect to render. */
  kind: ProceduralPixelVfxKind;
  /**
   * Normalized timeline progress [0..1] for deterministic single-timeline sync.
   * When omitted (e.g., live BattleArena ambient aura), runs one lightweight
   * self-cleaning requestAnimationFrame loop that halts on pause or unmount.
   */
  progress?: number;
  /** Cycle duration (ms) when running in live ambient mode (progress omitted). */
  durationMs?: number;
  /** Loop live playback? Defaults to true. */
  loop?: boolean;
  /** Pause live playback cleanly. */
  paused?: boolean;
  /** Tone override for aura effects ('gold' | 'crimson'). */
  tone?: 'gold' | 'crimson';
  /** Flame/ember behavior mode for directional/chargeable VFX. */
  mode?: 'gather' | 'trail' | 'impact';
  /** Intensity multiplier [0.1..1.5]. */
  intensity?: number;
  /** Deterministic seed for visual variation across instances. */
  seed?: number;
  /** Mirror horizontally (for left-facing characters). */
  mirrorX?: boolean;
  /** Optional rotation angle (degrees). */
  rotateDeg?: number;
  /** Optional adaptive VFX quality tier ('full' | 'reduced'). */
  qualityTier?: AdaptiveVfxQualityTier;
  /** Extra classes for positioning and sizing. */
  className?: string;
  /** Extra inline styles. */
  style?: CSSProperties;
}

/**
 * Renders a crisp, real-time procedural HD pixel-art effect onto an integer
 * pixel Canvas 2D surface (`imageSmoothingEnabled = false`, CSS pixelated).
 * Zero image sheets, zero blur, zero lingering particles on cancel/unmount.
 */
export const PixelVfxCanvas = memo(function PixelVfxCanvas({
  kind,
  progress,
  durationMs = 420,
  loop = true,
  paused = false,
  tone = 'gold',
  mode,
  intensity = 1,
  seed = 101,
  mirrorX = false,
  rotateDeg = 0,
  qualityTier,
  className = '',
  style,
}: PixelVfxCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const spec = PROCEDURAL_VFX_SPECS[kind];
  const isDeterministic = typeof progress === 'number' && Number.isFinite(progress);

  // Deterministic mode: draw synchronously whenever any timeline input changes (zero rAF loop)
  useEffect(() => {
    if (!isDeterministic) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    renderProceduralPixelVfx(ctx, kind, {
      progress: progress!,
      tone,
      mode,
      intensity,
      seed,
      mirrorX,
      qualityTier,
    });
  }, [isDeterministic, kind, progress, tone, mode, intensity, seed, mirrorX, qualityTier]);

  // Live ambient mode (BattleArena idle/charge aura when progress is omitted)
  useEffect(() => {
    if (isDeterministic) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let disposed = false;
    let startTs = performance.now();
    const safeDur = Math.max(80, durationMs);

    const drawAt = (now: number) => {
      const elapsed = Math.max(0, now - startTs);
      const raw = elapsed / safeDur;
      const p = loop ? raw % 1 : Math.min(1, raw);
      renderProceduralPixelVfx(ctx, kind, {
        progress: p,
        tone,
        mode,
        intensity,
        seed,
        mirrorX,
        qualityTier,
      });
      if (!disposed && !paused && (loop || raw < 1)) {
        rafId = requestAnimationFrame(drawAt);
      }
    };

    if (paused) {
      drawAt(startTs);
    } else {
      rafId = requestAnimationFrame(drawAt);
    }

    return () => {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      ctx.clearRect(0, 0, spec.width, spec.height);
    };
  }, [isDeterministic, kind, durationMs, loop, paused, tone, mode, intensity, seed, mirrorX, qualityTier, spec.width, spec.height]);

  const transformStyle = rotateDeg !== 0 ? `rotate(${rotateDeg}deg)` : undefined;
  const mergedStyle: CSSProperties = transformStyle
    ? { transform: transformStyle, ...style }
    : style ?? {};

  return (
    <canvas
      ref={canvasRef}
      width={spec.width}
      height={spec.height}
      className={`pixel-vfx-canvas ${className}`}
      data-vfx-kind={kind}
      data-vfx-mode="procedural"
      aria-hidden="true"
      style={mergedStyle}
    />
  );
});

// =============================================================================
// 3. COMPOSITE PIXEL VFX PRIMITIVES (SHARED: BATTLE ARENA + LAB + CUTSCENE)
// =============================================================================

export const CinematicSpeedLines = memo(function CinematicSpeedLines({
  mode,
  facing = 'right',
  shiftPx,
}: {
  mode: 'dash' | 'dive';
  facing?: 'left' | 'right';
  /** Optional deterministic scroll offset driven strictly by elapsedMs (exact ×1/×2 sync). */
  shiftPx?: number;
}) {
  const isDeterministic = typeof shiftPx === 'number' && Number.isFinite(shiftPx);
  const rotateDeg = mode === 'dive' ? 24 : -6;
  const mirrorPrefix = facing === 'left' ? 'scaleX(-1) ' : '';
  return (
    <div
      className={`cinematic-speed-lines ${mode === 'dive' ? 'is-dive' : 'is-dash'} ${
        facing === 'left' ? 'is-mirrored' : ''
      } ${isDeterministic ? 'is-deterministic' : ''}`}
      style={
        isDeterministic
          ? { transform: `${mirrorPrefix}rotate(${rotateDeg}deg) translate3d(${-shiftPx!}px, 0, 0)` }
          : undefined
      }
      aria-hidden="true"
    />
  );
});

export const CinematicGroundRing = memo(function CinematicGroundRing({
  kind,
  progress,
  paused = false,
}: {
  kind: 'charge' | 'blast';
  progress?: number;
  paused?: boolean;
}) {
  if (kind === 'charge') {
    return (
      <div className="vfx-ground-shockwave is-charge" aria-hidden="true">
        <PixelVfxCanvas
          kind="ground_charge"
          progress={progress !== undefined ? (progress * 1.4) % 1 : undefined}
          durationMs={520}
          loop={true}
          paused={paused}
          className="h-full w-full"
        />
      </div>
    );
  }
  return (
    <div className="vfx-ground-shockwave is-blast" aria-hidden="true">
      <PixelVfxCanvas
        kind="ground_shockwave"
        progress={progress}
        durationMs={420}
        loop={false}
        paused={paused}
        className="h-full w-full"
      />
    </div>
  );
});

export const CinematicEmberBurst = memo(function CinematicEmberBurst({
  intensity,
  progress,
  paused = false,
  qualityTier,
}: {
  intensity: 'low' | 'high' | 'fade';
  progress?: number;
  paused?: boolean;
  qualityTier?: AdaptiveVfxQualityTier;
}) {
  const level = intensity === 'high' ? 1.1 : intensity === 'fade' ? 0.55 : 0.78;
  return (
    <div className="vfx-ambient-aura" aria-hidden="true">
      <PixelVfxCanvas
        kind="ember_burst"
        progress={progress !== undefined ? (progress * 1.6) % 1 : undefined}
        durationMs={intensity === 'fade' ? 620 : 420}
        loop={true}
        paused={paused}
        intensity={level}
        qualityTier={qualityTier}
        className="h-full w-full"
      />
    </div>
  );
});

export const CinematicCharacterFocusFx = memo(function CinematicCharacterFocusFx({
  beltGlow,
  fistFlame,
  fistFlameMode = 'trail',
  fistFlameIntensity = 1,
  kickLegTrail,
  kickFootCharge = false,
  kickFootChargeIntensity = 0.75,
  facing = 'right',
  frameIndex = 1,
  progress,
  paused = false,
  qualityTier,
}: {
  beltGlow: boolean;
  fistFlame: boolean;
  fistFlameMode?: 'gather' | 'trail';
  fistFlameIntensity?: number;
  kickLegTrail: boolean;
  kickFootCharge?: boolean;
  kickFootChargeIntensity?: number;
  facing?: 'left' | 'right';
  frameIndex?: number;
  progress?: number;
  paused?: boolean;
  qualityTier?: AdaptiveVfxQualityTier;
}) {
  const isLeft = facing === 'left';
  const anchors = KUUGA_FRAME_ANCHORS[frameIndex] ?? KUUGA_FRAME_ANCHORS[1];
  const beltPos = resolveSpritePointToCanvasPercent(
    KUUGA_SKILL_ANIMATION_CONFIG.sheet,
    frameIndex,
    anchors.belt,
    facing
  );
  const fistPos = resolveSpritePointToCanvasPercent(
    KUUGA_SKILL_ANIMATION_CONFIG.sheet,
    frameIndex,
    anchors.fist,
    facing
  );
  const footPos = resolveSpritePointToCanvasPercent(
    KUUGA_SKILL_ANIMATION_CONFIG.sheet,
    frameIndex,
    anchors.kickFoot,
    facing
  );
  // Subtle organic flicker synced strictly to single elapsedMs timeline
  const flamePulse = progress !== undefined ? 0.94 + Math.sin(progress * Math.PI * 2) * 0.08 : 1;

  return (
    <>
      {beltGlow && (
        <div
          className="vfx-belt-spark"
          style={{ left: `${beltPos.leftPct.toFixed(2)}%`, top: `${beltPos.topPct.toFixed(2)}%` }}
          aria-hidden="true"
        >
          <PixelVfxCanvas
            kind="belt_charge"
            progress={progress !== undefined ? (progress * 1.5) % 1 : undefined}
            durationMs={300}
            loop={true}
            paused={paused}
            className="h-full w-full"
          />
        </div>
      )}
      {fistFlame && (
        <div
          className={`vfx-fist-flame ${isLeft ? 'is-mirrored' : ''}`}
          style={{
            left: `${fistPos.leftPct.toFixed(2)}%`,
            top: `${fistPos.topPct.toFixed(2)}%`,
          }}
          aria-hidden="true"
        >
          <PixelVfxCanvas
            kind="flame_punch"
            progress={progress !== undefined ? (progress * 1.5) % 1 : undefined}
            durationMs={320}
            loop={true}
            paused={paused}
            mode={fistFlameMode}
            mirrorX={isLeft}
            intensity={Math.max(0.32, Math.min(1.2, fistFlameIntensity)) * flamePulse}
            qualityTier={qualityTier}
            className="h-full w-full"
          />
        </div>
      )}
      {kickFootCharge && !kickLegTrail && (
        <div
          className={`vfx-kick-foot-charge ${isLeft ? 'is-mirrored' : ''}`}
          style={{
            left: `${footPos.leftPct.toFixed(2)}%`,
            top: `${footPos.topPct.toFixed(2)}%`,
          }}
          aria-hidden="true"
        >
          <PixelVfxCanvas
            kind="flame_trail"
            progress={progress !== undefined ? (progress * 1.4) % 1 : undefined}
            durationMs={340}
            loop={true}
            paused={paused}
            mode="gather"
            mirrorX={isLeft}
            intensity={Math.max(0.32, Math.min(1, kickFootChargeIntensity)) * flamePulse}
            seed={407}
            qualityTier={qualityTier}
            className="h-full w-full"
          />
        </div>
      )}
      {kickLegTrail && (
        <div
          className={`vfx-kick-flame-trail ${isLeft ? 'is-mirrored' : ''}`}
          style={{
            left: `${footPos.leftPct.toFixed(2)}%`,
            top: `${footPos.topPct.toFixed(2)}%`,
          }}
          aria-hidden="true"
        >
          <PixelVfxCanvas
            kind="flame_trail"
            progress={progress !== undefined ? (progress * 1.6) % 1 : undefined}
            durationMs={280}
            loop={true}
            paused={paused}
            mode="trail"
            mirrorX={isLeft}
            intensity={flamePulse}
            qualityTier={qualityTier}
            className="h-full w-full"
          />
        </div>
      )}
    </>
  );
});

export const CinematicImpactBurst = memo(function CinematicImpactBurst({
  kind,
  facing = 'right',
  frameIndex,
  progress,
  paused = false,
  qualityTier,
}: {
  kind: Exclude<SkillImpactVfxKind, 'none'>;
  facing?: 'left' | 'right';
  frameIndex?: number;
  progress?: number;
  paused?: boolean;
  qualityTier?: AdaptiveVfxQualityTier;
}) {
  const isLeft = facing === 'left';
  let anchorStyle: CSSProperties = isLeft ? { left: '12%' } : {};
  if (frameIndex !== undefined) {
    const anchors = KUUGA_FRAME_ANCHORS[frameIndex] ?? KUUGA_FRAME_ANCHORS[6];
    const point = kind === 'kick_explosion' ? anchors.kickFoot : anchors.fist;
    const pos = resolveSpritePointToCanvasPercent(
      KUUGA_SKILL_ANIMATION_CONFIG.sheet,
      frameIndex,
      point,
      facing
    );
    anchorStyle = {
      left: `${pos.leftPct.toFixed(2)}%`,
      top: `${pos.topPct.toFixed(2)}%`,
    };
  }

  if (kind === 'punch_flash') {
    return (
      <div
        className="vfx-impact-wrap is-punch-flash"
        style={anchorStyle}
        aria-hidden="true"
      >
        <PixelVfxCanvas
          kind="impact_sparks"
          progress={progress}
          durationMs={240}
          loop={false}
          paused={paused}
          qualityTier={qualityTier}
          className="h-full w-full"
        />
      </div>
    );
  }

  if (kind === 'fiery_punch') {
    // Smooth growth on strike & natural dissipation into embers at end of impact window
    const p = progress !== undefined ? Math.max(0, Math.min(1, progress)) : 0.45;
    const grow = p < 0.16 ? 0.55 + (p / 0.16) * 0.55 : 1.1;
    const dissipate = p > 0.58 ? Math.max(0.18, 1 - (p - 0.58) / 0.42) : 1;
    const flameIntensity = grow * dissipate;
    return (
      <div
        className={`vfx-impact-wrap is-fiery-punch ${isLeft ? 'is-mirrored' : ''}`}
        style={anchorStyle}
        aria-hidden="true"
      >
        <PixelVfxCanvas
          kind="flame_punch"
          progress={progress}
          durationMs={340}
          loop={false}
          paused={paused}
          mirrorX={isLeft}
          intensity={flameIntensity}
          qualityTier={qualityTier}
          className="absolute inset-0 h-full w-full"
        />
        <PixelVfxCanvas
          kind="impact_sparks"
          progress={progress}
          durationMs={260}
          loop={false}
          paused={paused}
          intensity={Math.max(0.25, 1.05 * dissipate)}
          seed={303}
          qualityTier={qualityTier}
          className="absolute h-[82%] w-[62%]"
          style={{
            left: isLeft ? '32%' : '68%',
            top: '50%',
            transform: 'translate(-50%, -50%)',
          }}
        />
      </div>
    );
  }

  return (
    <div
      className="vfx-impact-wrap is-kick-explosion"
      style={anchorStyle}
      aria-hidden="true"
    >
      <PixelVfxCanvas
        kind="fire_explosion"
        progress={progress}
        durationMs={500}
        loop={false}
        paused={paused}
        intensity={1.08}
        qualityTier={qualityTier}
        className="absolute inset-0 h-full w-full"
      />
      <PixelVfxCanvas
        kind="impact_sparks"
        progress={progress !== undefined ? Math.min(1, progress * 1.35) : undefined}
        durationMs={320}
        loop={false}
        paused={paused}
        intensity={1.25}
        seed={509}
        qualityTier={qualityTier}
        className="absolute inset-[4%] h-[92%] w-[92%]"
      />
    </div>
  );
});

export const AncientWarriorAura = memo(function AncientWarriorAura({
  progress,
  mode = 'aura',
  durationMs,
  paused = false,
}: {
  progress?: number;
  mode?: 'aura' | 'absorption';
  durationMs?: number;
  paused?: boolean;
}) {
  return (
    <div className="vfx-ancient-warrior-aura" aria-hidden="true">
      <PixelVfxCanvas
        kind={mode === 'absorption' ? 'ancient_absorption' : 'golden_aura'}
        progress={progress}
        durationMs={durationMs ?? (mode === 'absorption' ? 920 : 520)}
        loop={mode !== 'absorption'}
        paused={paused}
        tone="gold"
        className="h-full w-full"
      />
    </div>
  );
});

// =============================================================================
// 4. REUSABLE IMMERSIVE SKILL CUTSCENE STAGE (NO DEBUG OVERLAYS)
// =============================================================================

function CutsceneEnemyTarget({
  accentColor,
  variant,
  canvasPx,
  recoilFactor,
  recoilStrength,
  showBurn,
  delayedExplosion = false,
  delayedExplosionProgress = 0,
  paused = false,
  qualityTier,
  targetRiderId,
  targetSpriteAsset,
  targetPortraitAsset,
  targetIsDefeated = false,
  targetFacing = 'left',
  isDeveloperPreview = false,
}: {
  accentColor: string;
  variant: 'front' | 'upper' | 'lower';
  canvasPx: number;
  recoilFactor: number;
  recoilStrength: 'none' | 'light' | 'medium' | 'heavy';
  showBurn: boolean;
  delayedExplosion?: boolean;
  delayedExplosionProgress?: number;
  paused?: boolean;
  qualityTier?: AdaptiveVfxQualityTier;
  targetRiderId?: string | null;
  targetSpriteAsset?: string | null;
  targetPortraitAsset?: string | null;
  targetIsDefeated?: boolean;
  targetFacing?: 'left' | 'right';
  isDeveloperPreview?: boolean;
}) {
  const [sheetErrorPath, setSheetErrorPath] = useState<string | null>(null);
  const [portraitErrorPath, setPortraitErrorPath] = useState<string | null>(null);
  const [naturalSize, setNaturalSize] = useState<{ path: string; w: number; h: number } | null>(
    null
  );

  const monsterCfg = useMemo(
    () =>
      isDeveloperPreview
        ? null
        : getMonsterAnimationConfigByEnemyId(targetRiderId ?? null, targetSpriteAsset ?? null),
    [isDeveloperPreview, targetRiderId, targetSpriteAsset]
  );

  const maxShift = recoilStrength === 'heavy' ? 24 : recoilStrength === 'medium' ? 16 : 9;
  const maxRot = recoilStrength === 'heavy' ? 6 : recoilStrength === 'medium' ? 4 : 2;
  const tx = (recoilFactor * maxShift).toFixed(2);
  const ty = (-recoilFactor * (recoilStrength === 'heavy' ? 6 : 2)).toFixed(2);
  const rot = (recoilFactor * maxRot).toFixed(2);
  const brightness = (1 + recoilFactor * (recoilStrength === 'heavy' ? 1.15 : 0.75)).toFixed(2);

  // Immediately hide defeated live target sprite while keeping detached explosion VFX running.
  const hideLiveTarget = targetIsDefeated && !isDeveloperPreview;

  const renderApprovedMonster = () => {
    if (!monsterCfg) return null;
    const frameIndex =
      recoilFactor > 0.05
        ? MONSTER_POSE_FRAMES.HIT_REACTION
        : MONSTER_POSE_FRAMES.NEUTRAL_IDLE;
    const override = buildSpriteSheetFrameOverride(monsterCfg.sheet, frameIndex);
    const isSheetFailed = sheetErrorPath === override.assetPath;

    if (isSheetFailed) {
      const fallbackPortrait = targetPortraitAsset ?? monsterCfg.portraitAsset;
      if (fallbackPortrait && portraitErrorPath !== fallbackPortrait) {
        const staticPx = Math.round(canvasPx * monsterCfg.targetHeightRatio * 0.85);
        return (
          <img
            src={fallbackPortrait}
            alt={monsterCfg.displayName}
            draggable={false}
            decoding="async"
            referrerPolicy="no-referrer"
            data-cutscene-target-source="portrait_fallback"
            data-monster-id={monsterCfg.monsterId}
            onError={() => setPortraitErrorPath(fallbackPortrait)}
            className="pixel-art block select-none object-contain"
            style={{
              width: `${staticPx}px`,
              height: `${staticPx}px`,
              transform: targetFacing === 'right' ? 'scaleX(-1)' : undefined,
            }}
          />
        );
      }
      return null;
    }

    const frameRect = getMonsterFrameSourceRect(
      monsterCfg,
      frameIndex,
      naturalSize?.path === override.assetPath ? naturalSize.w : undefined,
      naturalSize?.path === override.assetPath ? naturalSize.h : undefined
    );
    const cellPx = canvasPx * override.renderScale;
    const footOffsetFromTopPx = (override.baselineY / override.frameHeight) * cellPx;
    const targetFootY = canvasPx * override.targetAnchorY;
    const targetMidX = canvasPx * 0.5;
    const leftPx = targetMidX - override.anchorX * cellPx;
    const topPx = targetFootY - footOffsetFromTopPx;

    return (
      <div
        className="pointer-events-none relative h-full w-full overflow-visible"
        data-cutscene-target-source="monster_sheet"
        data-monster-id={monsterCfg.monsterId}
        data-sheet-frame={frameRect.frameIndex}
        data-resolved-asset={override.assetPath}
        data-facing={targetFacing}
        style={{ transform: targetFacing === 'right' ? 'scaleX(-1)' : undefined }}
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
            alt={`${monsterCfg.displayName} Frame ${frameRect.frameIndex}`}
            draggable={false}
            decoding="async"
            referrerPolicy="no-referrer"
            onLoad={(e) => {
              const img = e.currentTarget;
              const dimCheck = validateMonsterSpriteSheetDimensions(
                monsterCfg,
                img.naturalWidth,
                img.naturalHeight
              );
              if (!dimCheck.valid) {
                setSheetErrorPath(override.assetPath);
                return;
              }
              setNaturalSize({ path: override.assetPath, w: img.naturalWidth, h: img.naturalHeight });
            }}
            onError={() => setSheetErrorPath(override.assetPath)}
            className="pixel-art block max-w-none select-none"
            style={{
              width: `${override.columns * 100}%`,
              height: `${override.rows * 100}%`,
              transform: `translate3d(-${(frameRect.col / override.columns) * 100}%, -${(frameRect.row / override.rows) * 100}%, 0)`,
            }}
          />
        </div>
      </div>
    );
  };

  const renderDeveloperDummy = () => {
    const hornHeight = variant === 'front' ? 15 : variant === 'upper' ? 11 : 9;
    return (
      <div
        className="h-full w-full"
        style={{ transform: 'scaleX(-1)' }}
        data-cutscene-target-source="developer_dummy"
      >
        <svg viewBox="0 0 128 128" className="block h-full w-full">
          <g shapeRendering="geometricPrecision">
            <path d="M48 48 L30 62 L35 66 L44 58 L38 72 L46 68 L52 54 Z" fill="#17141C" stroke="#08090D" strokeWidth="1.5" />
            <path d={`M54 ${26 - hornHeight + 9} L47 ${26 - hornHeight} L51 30 Z`} fill="#232833" stroke="#08090D" strokeWidth="1.5" />
            <path d={`M70 ${26 - hornHeight + 10} L79 ${26 - hornHeight - 1} L74 31 Z`} fill="#2B303D" stroke="#08090D" strokeWidth="1.5" />
            <path d="M48 80 L41 99 L35 111 L33 116 L51 116 L52 108 L57 93 L59 80 Z" fill="#14171F" stroke="#08090D" strokeWidth="1.8" />
            <path d="M68 80 L76 99 L81 111 L85 116 L66 116 L64 109 L62 94 L61 80 Z" fill="#191D26" stroke="#08090D" strokeWidth="1.8" />
            <path d="M49 52 L79 52 L76 78 L52 78 Z" fill="#181C24" stroke="#08090D" strokeWidth="1.8" />
            <path d="M50 53 L64 56 L78 53 L75 68 L64 70 L53 68 Z" fill="#242936" stroke="#08090D" strokeWidth="1.4" />
            <rect x="50" y="74" width="28" height="7" fill="#232833" stroke="#08090D" strokeWidth="1.4" />
            <rect x="61" y="75" width="7" height="5" fill={accentColor} opacity="0.82" />
            <path d="M46 34 C46 21 55 15 65 15 C76 15 84 22 84 35 C84 46 76 53 64 53 C53 53 46 46 46 34 Z" fill="#191D26" stroke="#08090D" strokeWidth="2" />
            <path d="M52 33 Q57 29 63 34 Q61 42 54 41 Q51 39 52 33 Z" fill={accentColor} opacity="0.72" stroke="#08090D" strokeWidth="1.2" />
            <path d="M68 33 Q76 28 82 32 Q82 40 74 42 Q69 41 68 33 Z" fill={accentColor} opacity="0.88" stroke="#08090D" strokeWidth="1.2" />
            <path d="M54 43 L66 44 L76 42 L74 51 L65 53 L56 50 Z" fill="#232833" stroke="#08090D" strokeWidth="1.4" />
          </g>
        </svg>
      </div>
    );
  };

  // Never fall back to dummy silhouette for live combat targets.
  const canRenderDummy = isDeveloperPreview || (!monsterCfg && !targetRiderId && !targetSpriteAsset);

  return (
    <div
      className="relative flex flex-col items-center justify-end"
      style={{ width: `${canvasPx}px`, height: `${canvasPx}px` }}
      data-cutscene-target-defeated={hideLiveTarget ? 'true' : 'false'}
      aria-hidden="true"
    >
      {!hideLiveTarget && showBurn && (
        <div className="absolute -top-3 z-20 whitespace-nowrap border border-[#F97316] bg-[#1C0F08]/95 px-2 py-0.5 font-pixel text-[8px] text-[#FDBA74]">
          BURN
        </div>
      )}
      {!hideLiveTarget && (
        <div
          className="flex h-full w-full items-end justify-center"
          style={{
            transformOrigin: '50% 90%',
            transform: recoilFactor > 0 ? `translate3d(${tx}px, ${ty}px, 0) rotate(${rot}deg)` : undefined,
            filter: recoilFactor > 0.05 ? `brightness(${brightness})` : undefined,
            willChange: 'transform',
          }}
        >
          {monsterCfg ? renderApprovedMonster() : canRenderDummy ? renderDeveloperDummy() : null}
        </div>
      )}
      {/* Delayed cosmetic explosion anchored on target (~1.3–1.5x target sprite height, zero extra damage) */}
      {delayedExplosion && (
        <div className="vfx-delayed-explosion" data-vfx-role="delayed-explosion" aria-hidden="true">
          <PixelVfxCanvas
            kind="fire_explosion"
            progress={delayedExplosionProgress}
            durationMs={550}
            loop={false}
            paused={paused}
            intensity={0.96}
            seed={709}
            qualityTier={qualityTier}
            className="h-full w-full"
          />
        </div>
      )}
    </div>
  );
}

export interface SkillCutsceneStageProps {
  cutscene: ActiveSkillCutsceneState;
  /** Optional Burning Church (or stage) background asset path. */
  backgroundAsset?: string | null;
  /** Base sprite canvas size (px). */
  canvasPx?: number;
  /** External pause override (e.g. BattleScreen pause menu). */
  externalPaused?: boolean;
  /** Facing direction (default right). */
  facing?: 'left' | 'right';
  /** Force fullscreen overlay presentation even for inline skills (used by Character Details Skill Preview). */
  forceFullscreen?: boolean;
  /** Keep end-frame visible without auto-fading out (used by Character Details Skill Preview so Replay is effortless). */
  holdFinalFrame?: boolean;
  /** Show conditional Burn badge (strictly when Burn actually applies). */
  showBurnApplied?: boolean;
  /** Show minimal corner speed/pause/skip controls (no debug overlays!). */
  showMinimalControls?: boolean;
  /** Position mode: fixed fullscreen overlay for Battle Test / Details, or contained stage for Sprite Lab. */
  layout?: 'overlay' | 'contained';
  /** Optional validated asset state for graceful fallbacks. */
  assetValidation?: SkillPreviewAssetValidation;
  /** Optional localized button/kicker labels (Thai & English). */
  labels?: SkillCutsceneLabels;
  /** R8: Reduced-flash mode softens high-contrast impact frames (also honors prefers-reduced-motion). */
  reducedFlash?: boolean;
  /** R9: Queued presentation mode that applies to the NEXT animation sequence. */
  pendingMode?: CinematicPlaybackMode;
  /** Live authoritative defeat override so defeated targets disappear immediately mid-cinematic. */
  targetIsDefeated?: boolean;
  onReplay?: () => void;
  onTogglePause?: () => void;
  onToggleSpeed?: () => void;
  onToggleMode?: () => void;
  onCancel?: () => void;
}

const CinematicKickSplashOverlay = memo(function CinematicKickSplashOverlay({
  src,
  progress,
  facing = 'right',
}: {
  src: string;
  progress: number;
  facing?: 'left' | 'right';
}) {
  const p = Math.max(0, Math.min(1, progress));
  // Smooth cinematic motion: crisp punch-in -> slow burning push -> fast dive exit
  let scale = 1.04;
  let tiltDeg = 0;
  let txPct = 0;
  let opacity = 1;
  let flashOpacity = 0;
  let glintP = 0;

  if (p < 0.16) {
    const e = applyEasing('easeOutExpo', p / 0.16);
    scale = 1.18 - e * 0.15;
    tiltDeg = (1 - e) * -2.6;
    txPct = (1 - e) * -2.5;
    opacity = Math.min(1, e * 1.4);
    flashOpacity = (1 - p / 0.16) * 0.62;
    glintP = 0;
  } else if (p < 0.84) {
    const midT = (p - 0.16) / 0.68;
    const e = applyEasing('easeOutCubic', midT);
    scale = 1.03 + e * 0.06;
    tiltDeg = e * 0.8;
    txPct = e * 1.2;
    opacity = 1;
    flashOpacity = 0;
    glintP = Math.max(0, Math.min(1, (midT - 0.15) / 0.7));
  } else {
    const outT = (p - 0.84) / 0.16;
    const e = applyEasing('easeInQuad', outT);
    scale = 1.09 + e * 0.16;
    tiltDeg = 0.8 + e * 2.0;
    txPct = 1.2 + e * 5.0;
    opacity = Math.max(0, 1 - e * 0.85);
    flashOpacity = e * 0.78;
    glintP = 1;
  }

  const mirror = facing === 'left' ? -1 : 1;

  return (
    <div
      className="cinematic-kick-splash-overlay"
      data-kick-splash="active"
      style={{ opacity: Number(opacity.toFixed(3)) }}
      aria-hidden="true"
    >
      <div
        className="cinematic-kick-splash-frame"
        style={{
          transform: `scaleX(${mirror}) translate3d(${txPct.toFixed(2)}%, 0, 0) scale(${scale.toFixed(4)}) rotate(${tiltDeg.toFixed(2)}deg)`,
        }}
      >
        <img
          src={src}
          alt=""
          draggable={false}
          decoding="async"
          referrerPolicy="no-referrer"
          className="cinematic-kick-splash-img"
        />
        {/* Subtle warm energy glow anchored right behind the burning kicking sole */}
        <div
          className="cinematic-kick-splash-boot-glow"
          style={{ opacity: Number((0.45 + Math.sin(p * Math.PI) * 0.45).toFixed(3)) }}
        />
        {glintP > 0.05 && glintP < 0.98 && (
          <div className="cinematic-kick-splash-boot-glint">
            <PixelVfxCanvas
              kind="signature_flash"
              progress={glintP}
              intensity={1.1}
              seed={821}
              className="h-full w-full"
            />
          </div>
        )}
      </div>
      <div className="cinematic-kick-splash-vignette" />
      <div className="cinematic-kick-splash-rail is-top" />
      <div className="cinematic-kick-splash-rail is-bottom" />
      {flashOpacity > 0.01 && (
        <div
          className="cinematic-kick-splash-flash"
          style={{ opacity: Number(flashOpacity.toFixed(3)) }}
        />
      )}
    </div>
  );
});

/**
 * Shared Immersive Skill Cutscene Stage (R1).
 *
 * Used identically for Battle Test cutscenes, Sprite Lab previews, and Character
 * Details full-screen Skill Previews. Driven by one timeline clock supporting
 * Normal & Quick playback modes, ×1/×2 speed, mathematically edge-safe camera
 * shots, procedural HD pixel VFX, and safe asset/lifecycle fallbacks.
 */
export const SkillCutsceneStage = memo(function SkillCutsceneStage({
  cutscene,
  backgroundAsset = null,
  canvasPx = 240,
  externalPaused = false,
  facing = 'right',
  forceFullscreen = false,
  holdFinalFrame = false,
  showBurnApplied = false,
  showMinimalControls = true,
  layout = 'overlay',
  assetValidation = DEFAULT_READY_ASSET_VALIDATION,
  labels,
  pendingMode,
  targetIsDefeated,
  onReplay,
  onTogglePause,
  onToggleSpeed,
  onToggleMode,
  onCancel,
}: SkillCutsceneStageProps) {
  const { sequence, elapsedMs, isPaused, isPlaying, speed, mode, actionId } = cutscene;
  const playbackProfile = resolveAnimationPlaybackProfile(mode, speed);
  const effectiveSpeed = cutscene.effectiveSpeed ?? playbackProfile.effectiveSpeed;
  const isSpeedLimited = cutscene.isSpeedLimited ?? playbackProfile.isSpeedLimited;
  const queuedMode = pendingMode ?? mode;
  const hasQueuedModeChange = queuedMode !== mode;
  const stageRef = useRef<HTMLElement | null>(null);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: 960,
    height: 540,
  });
  const [bgFailed, setBgFailed] = useState(false);

  useEffect(() => {
    setBgFailed(false);
  }, [backgroundAsset, sequence.id, actionId]);

  // Track actual stage bounds so camera shake bleed margin never exposes empty edges
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageSize((prev) =>
          Math.abs(prev.width - rect.width) > 2 || Math.abs(prev.height - rect.height) > 2
            ? { width: Math.round(rect.width), height: Math.round(rect.height) }
            : prev
        );
      }
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  const paused = isPaused || externalPaused;
  const totalPlaybackMs = getSequencePlaybackDurationMs(sequence, mode);
  const isComplete = !isPlaying && elapsedMs >= totalPlaybackMs;
  const isFullscreen = forceFullscreen || sequence.cutsceneMode === 'fullscreen';
  const isPassive = Boolean(sequence.isPassivePreview);
  const presentation = useMemo(() => resolveSkillPresentation(sequence), [sequence]);
  const dirSign = facing === 'left' ? -1 : 1;

  const canUseSkillSheet = assetValidation.hasSkillSheet;
  const canUseFullArt = assetValidation.hasFullArt;
  const resolvedBg = assetValidation.hasBackground && !bgFailed ? backgroundAsset : null;

  const replayLabel = labels?.replay ?? 'REPLAY';
  const pauseLabel = labels?.pause ?? 'PAUSE';
  const resumeLabel = labels?.resume ?? 'RESUME';
  const closeLabel = labels?.close ?? 'CLOSE';
  const skipLabel = labels?.skip ?? 'SKIP';
  const stackLabel = labels?.stackLabel ?? 'STACK';
  const normalLabel = labels?.modeNormal ?? 'NORMAL';
  const quickLabel = labels?.modeQuick ?? 'QUICK';

  const sampled = useMemo(
    () => sampleSkillAnimationForMode(sequence, elapsedMs, mode),
    [sequence, elapsedMs, mode]
  );

  const riderSheetConfig = useMemo(
    () => getRiderSkillAnimationConfig(sequence.riderId)?.sheet ?? null,
    [sequence.riderId]
  );
  const effectiveCanUseSkillSheet = canUseSkillSheet && riderSheetConfig !== null;

  const kuugaOverride = useMemo(
    () =>
      effectiveCanUseSkillSheet && riderSheetConfig
        ? buildSpriteSheetFrameOverride(riderSheetConfig, sampled.frameIndex)
        : undefined,
    [effectiveCanUseSkillSheet, riderSheetConfig, sampled.frameIndex]
  );

  // Edge-safe shot-based camera transform (guaranteed zero blank edges under zoom + pan + shake)
  const resolvedCamera = useMemo(
    () =>
      resolveCinematicCameraTransform(sampled, {
        facing,
        isPassive,
        minZoom:
          sequence.skillSlot === 'basicAttack' || sequence.skillSlot === 'ultimateSkill'
            ? 1.0
            : 1.03,
        stageWidthPx: stageSize.width,
        stageHeightPx: stageSize.height,
      }),
    [sampled, facing, isPassive, sequence.skillSlot, stageSize.width, stageSize.height]
  );

  // Adaptive VFX quality read synchronously from the shared rAF monitor (zero extra re-renders)
  const vfxQuality = sharedAdaptiveVfxMonitor.getSnapshot();

  const kuugaTx = Math.round(sampled.dxRatio * canvasPx * dirSign);
  const kuugaTy = Math.round(sampled.dyRatio * canvasPx);

  // Passive demo stack count escalates cleanly during absorption & awakening (canonical time synced)
  const passiveMaxStacks = sequence.passiveMaxStacks ?? 5;
  const passiveDemoStacks = useMemo(() => {
    if (!isPassive) return 0;
    const cMs = sampled.canonicalElapsedMs;
    if (cMs < 450) return 0;
    if (cMs < 920) return 1;
    if (cMs < 1150) return 2;
    if (cMs < 1350) return 3;
    return passiveMaxStacks;
  }, [isPassive, sampled.canonicalElapsedMs, passiveMaxStacks]);

  // Smooth fade-out on final 140ms (disabled when holding final frame in Details Preview)
  const remainingMs = Math.max(0, totalPlaybackMs - elapsedMs);
  const exitWindowMs = mode === 'quick' ? 100 : 140;
  const exitOpacity = !holdFinalFrame && remainingMs < exitWindowMs ? remainingMs / exitWindowMs : 1;

  // Dynamic ground reflection glow during charge/impact
  const hasWarmLighting =
    sampled.beltGlow ||
    sampled.fistFlame ||
    sampled.kickLegTrail ||
    sampled.impact !== 'none' ||
    sampled.aura !== 'none';

  const wrapperClass =
    layout === 'overlay'
      ? `skill-cutscene-overlay ${isFullscreen ? 'is-fullscreen' : 'is-mini'} ${isPassive ? 'is-passive-mode' : ''}`
      : `skill-cutscene-contained ${isPassive ? 'is-passive-mode' : ''}`;

  const camTxPct = resolvedCamera.translateXPercent + (resolvedCamera.shakeX / Math.max(1, stageSize.width)) * 100;
  const camTyPct = resolvedCamera.translateYPercent + (resolvedCamera.shakeY / Math.max(1, stageSize.height)) * 100;

  return (
    <section
      ref={stageRef}
      className={`${wrapperClass} ${paused ? 'battle-anim-paused' : ''}`}
      data-cutscene-id={sequence.id}
      data-cutscene-mode={isFullscreen ? 'fullscreen' : sequence.cutsceneMode}
      data-presentation-tier={presentation.tier}
      data-playback-mode={mode}
      data-pending-mode={queuedMode}
      data-camera-shot={resolvedCamera.shotType}
      data-shot-id={sampled.shotId ?? undefined}
      data-speed={speed}
      data-effective-speed={effectiveSpeed.toFixed(2)}
      data-speed-limited={isSpeedLimited ? 'true' : 'false'}
      data-vfx-quality={vfxQuality.tier}
      data-asset-status={assetValidation.status}
      aria-label={`${sequence.skillName} preview`}
      style={{
        opacity: exitOpacity,
      }}
    >
      {/* Clamped shot-driven camera wrapper (centered origin + translate3d → scale guarantees zero black edges) */}
      <div
        className="skill-cutscene-camera"
        style={{
          transform: `translate3d(${camTxPct.toFixed(3)}%, ${camTyPct.toFixed(3)}%, 0) scale(${resolvedCamera.scale.toFixed(4)})`,
          transformOrigin: '50% 50%',
        }}
      >
        {resolvedBg ? (
          <img
            src={resolvedBg}
            alt=""
            draggable={false}
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setBgFailed(true)}
            className="pixel-art skill-cutscene-bg"
          />
        ) : (
          <div className="skill-cutscene-bg-fallback" />
        )}

        {/* Atmospheric lighting scrim (seamless crimson-gold transition out of R2 cut-in, restoring cleanly to 0 in SHOT 07) */}
        <div
          className={`skill-cutscene-dim ${isPassive ? 'is-passive' : isFullscreen ? 'is-crimson-gold' : ''}`}
          style={{
            opacity: sampled.camera.dimOpacity,
          }}
          aria-hidden="true"
        />

        {/* Dynamic ambient rim light reflection (simplified in reduced adaptive quality) */}
        {hasWarmLighting && vfxQuality.secondaryGlow && (
          <div
            className={`skill-cutscene-lighting-bloom ${
              sampled.delayedExplosion || sampled.impact === 'kick_explosion'
                ? 'is-explosion'
                : isPassive
                  ? 'is-gold'
                  : 'is-crimson'
            }`}
            aria-hidden="true"
          />
        )}

        {/* High-speed diagonal action lines driven strictly from single elapsedMs timeline */}
        {!isPassive && sampled.speedLines !== 'none' && (
          <CinematicSpeedLines
            mode={sampled.speedLines}
            facing={facing}
            shiftPx={sampled.speedLineShiftPx}
          />
        )}

        {/* Participating units stage */}
        <div className={`skill-cutscene-stage-row ${isPassive ? 'is-centered' : ''}`}>
          {/* Participating Hero (Kuuga Mighty Form) */}
          <div
            className="relative flex flex-col items-center"
            style={{ width: `${canvasPx}px`, height: `${canvasPx}px` }}
          >
            {/* Origin launch shockwave & dust when leaping upward */}
            {sampled.launchBurst && (
              <div
                key={`launch_${sequence.id}_${sampled.stepIndex}`}
                className="vfx-ground-shockwave is-blast"
                aria-hidden="true"
              >
                <PixelVfxCanvas
                  kind="ground_shockwave"
                  progress={sampled.localProgress}
                  className="h-full w-full"
                />
              </div>
            )}

            {/* R8: Stationary world-anchored procedural footstep fire (stays planted as hero runs past) */}
            {!isPassive &&
              sampled.activeFootstepFires.map((fire) => (
                <div
                  key={`footstep_${sequence.id}_${fire.id}`}
                  className="vfx-footstep-fire"
                  style={{
                    transform: `translate3d(calc(-50% + ${Math.round(fire.dxRatio * canvasPx * dirSign)}px), 0, 0)`,
                  }}
                  aria-hidden="true"
                >
                  <PixelVfxCanvas
                    kind="footstep_fire"
                    progress={fire.progress}
                    seed={fire.seed}
                    mirrorX={facing === 'left'}
                    qualityTier={vfxQuality.tier}
                    className="h-full w-full"
                  />
                </div>
              ))}

            {/* Motion afterimages (suppressed under sustained load to protect FPS) */}
            {!isPassive &&
              vfxQuality.allowAfterimages &&
              sampled.afterimages.map((ghost, gi) => (
                <div
                  key={`ghost_${sequence.id}_${gi}`}
                  className="pointer-events-none absolute top-0 left-0 z-0"
                  style={{
                    transform: `translate3d(${Math.round(ghost.dxRatio * canvasPx * dirSign)}px, ${Math.round(ghost.dyRatio * canvasPx)}px, 0)`,
                    opacity: ghost.opacity,
                    filter: `drop-shadow(0 0 6px ${ghost.tint}) saturate(1.25) brightness(1.12)`,
                  }}
                  aria-hidden="true"
                >
                  <BattleSprite
                    riderId={sequence.riderId}
                    formId={sequence.formId}
                    animationState="idle"
                    facing={facing}
                    baseSize={canvasPx}
                    scale={1}
                    spriteSheetOverride={
                      effectiveCanUseSkillSheet && riderSheetConfig
                        ? buildSpriteSheetFrameOverride(
                            riderSheetConfig,
                            ghost.frameIndex
                          )
                        : undefined
                    }
                  />
                </div>
              ))}

            {/* Animated Kuuga Sprite + attached HD Pixel VFX layers */}
            <div
              className="relative z-10"
              style={{
                width: `${canvasPx}px`,
                height: `${canvasPx}px`,
                transform: `translate3d(${kuugaTx}px, ${kuugaTy}px, 0)`,
                willChange: 'transform',
              }}
            >
              {/* Ground shadow */}
              <div
                className="skill-cutscene-shadow"
                style={{
                  opacity: Math.max(0.18, 0.72 + sampled.dyRatio * 0.7),
                  transform: `translate(-50%, ${Math.round(-sampled.dyRatio * canvasPx)}px) scale(${Math.max(0.45, 1 + sampled.dyRatio * 0.5)})`,
                }}
                aria-hidden="true"
              />

              {/* Charging Aura / Ancient Warrior Energy Absorption driven from single elapsedMs timeline */}
              {sampled.aura !== 'none' && (
                <div
                  className={`vfx-ancient-warrior-aura ${isPassive ? 'is-passive-surge' : ''}`}
                  aria-hidden="true"
                >
                  {isPassive ? (
                    <PixelVfxCanvas
                      kind="ancient_absorption"
                      progress={sampled.progress}
                      intensity={sampled.embers === 'fade' ? 0.65 : 1.05}
                      className="h-full w-full"
                    />
                  ) : (
                    <PixelVfxCanvas
                      kind="golden_aura"
                      progress={sampled.vfxLoopProgress}
                      tone={sampled.aura === 'red_gold_charge' ? 'crimson' : 'gold'}
                      intensity={sampled.embers === 'fade' ? 0.55 : 0.96}
                      className="h-full w-full"
                    />
                  )}
                </div>
              )}

              {/* Ground Shockwave / Charge Ring / Crater */}
              {sampled.groundRing !== 'none' && (
                <CinematicGroundRing
                  kind={sampled.groundRing}
                  progress={sampled.localProgress}
                  paused={paused}
                />
              )}

              <BattleSprite
                riderId={sequence.riderId}
                formId={sequence.formId}
                animationState="idle"
                facing={facing}
                baseSize={canvasPx}
                scale={1}
                spriteSheetOverride={kuugaOverride}
              />

              {/* Belt spark, Fist flame, Boot charge & Diagonal Kick trail locked to measured pixels */}
              {(sampled.beltGlow ||
                sampled.fistFlame ||
                sampled.kickFootCharge ||
                sampled.kickLegTrail) && (
                <CinematicCharacterFocusFx
                  beltGlow={sampled.beltGlow}
                  fistFlame={sampled.fistFlame}
                  fistFlameMode={sampled.fistChargeMode === 'gather' ? 'gather' : 'trail'}
                  fistFlameIntensity={
                    sampled.fistChargeIntensity > 0 ? sampled.fistChargeIntensity : 1
                  }
                  kickFootCharge={sampled.kickFootCharge}
                  kickFootChargeIntensity={sampled.kickFootChargeIntensity}
                  kickLegTrail={sampled.kickLegTrail}
                  facing={facing}
                  frameIndex={sampled.frameIndex}
                  progress={sampled.vfxLoopProgress}
                  paused={paused}
                  qualityTier={vfxQuality.tier}
                />
              )}

              {/* Rising/fading ambient embers for aftermath & charge polish */}
              {sampled.embers !== 'none' && !isPassive && (
                <CinematicEmberBurst
                  intensity={sampled.embers}
                  progress={sampled.vfxLoopProgress}
                  paused={paused}
                  qualityTier={vfxQuality.tier}
                />
              )}

              {/* Landing dust shockwave */}
              {sampled.landingDust && sampled.groundRing !== 'blast' && (
                <CinematicGroundRing
                  kind="blast"
                  progress={sampled.localProgress}
                  paused={paused}
                />
              )}

              {/* Finishing Impact VFX anchored directly to exact contact pixel */}
              {sampled.impact !== 'none' && (
                <CinematicImpactBurst
                  kind={sampled.impact}
                  facing={facing}
                  frameIndex={sampled.frameIndex}
                  progress={sampled.impactLocalProgress}
                  paused={paused}
                  qualityTier={vfxQuality.tier}
                />
              )}

              {/* Ancient Warrior Passive Stack Activation Emblem (Preview Demo) */}
              {isPassive && passiveDemoStacks > 0 && (
                <div
                  key={`passive_stack_${passiveDemoStacks}`}
                  className="kuuga-passive-preview-emblem"
                  style={{ animationDuration: `${Math.round(260 / effectiveSpeed)}ms` }}
                  aria-hidden="true"
                >
                  <div className="kuuga-passive-preview-emblem-title font-pixel">
                    {stackLabel} {passiveDemoStacks}/{passiveMaxStacks}
                  </div>
                  <div className="kuuga-passive-preview-emblem-bonus">
                    {sequence.passiveStackBonusLabel ?? 'ATK +5%'}
                    {passiveDemoStacks > 1 ? ` ×${passiveDemoStacks}` : ''}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Participating Locked Target Enemy (real approved monster sheet in live combat; dummy only in developer preview) */}
          {!isPassive && (
            <CutsceneEnemyTarget
              accentColor={cutscene.targetAccentColor}
              variant={cutscene.targetVariant}
              canvasPx={canvasPx}
              recoilFactor={sampled.recoilFactor}
              recoilStrength={sampled.enemyRecoil}
              showBurn={showBurnApplied && sampled.impact === 'fiery_punch'}
              delayedExplosion={sampled.delayedExplosion}
              delayedExplosionProgress={sampled.delayedExplosionProgress}
              paused={paused}
              qualityTier={vfxQuality.tier}
              targetRiderId={cutscene.targetRiderId}
              targetSpriteAsset={cutscene.targetSpriteAsset}
              targetPortraitAsset={cutscene.targetPortraitAsset}
              targetIsDefeated={targetIsDefeated ?? cutscene.targetIsDefeated ?? false}
              targetFacing={cutscene.targetFacing ?? (facing === 'right' ? 'left' : 'right')}
              isDeveloperPreview={cutscene.isDeveloperPreview ?? false}
            />
          )}
        </div>
      </div>

      {/* Subtle cinematic letterbox bars & localized title tag during fullscreen sequences */}
      {isFullscreen && (
        <>
          <div className="skill-cutscene-letterbox is-top" aria-hidden="true" />
          <div className="skill-cutscene-letterbox is-bottom" aria-hidden="true" />
          {presentation.tier === 'signature_cutin' && !sampled.cutInActive && !sampled.splashAsset && (
            <div className="skill-cutscene-title-tag font-pixel" aria-hidden="true">
              {sequence.skillName.toUpperCase()}
            </div>
          )}
          {assetValidation.status === 'degraded' && labels?.fallbackNotice && (
            <div className="skill-cutscene-fallback-tag font-pixel" aria-hidden="true">
              {labels.fallbackNotice}
            </div>
          )}
        </>
      )}

      {/* Pre-dive full-screen Kick Splash Cut (attached pixel art, zero impact frames) */}
      {sampled.splashAsset && (
        <CinematicKickSplashOverlay
          src={sampled.splashAsset}
          progress={sampled.splashProgress}
          facing={facing}
        />
      )}

      {/* Controlled impact flash driven directly from elapsedMs timeline */}
      {sampled.flashOpacity > 0.01 && (
        <div
          className={`cinematic-impact-flash is-deterministic ${isPassive ? 'is-gold-soft' : ''}`}
          style={{ opacity: Number(sampled.flashOpacity.toFixed(3)) }}
          aria-hidden="true"
        />
      )}

      {/* Data-driven Skill Presentation Hierarchy Banner (Active compact title / Passive minimal notice / Basic none) */}
      {!sampled.cutInActive && !sampled.splashAsset && (
        <SkillPresentationBanner
          presentation={presentation}
          skillName={sequence.skillName}
          kickerLabel={labels?.passiveKicker}
          canonicalElapsedMs={sampled.canonicalElapsedMs}
        />
      )}

      {/* Signature Full Art / Mid-Air Attack Cut-In (Ultimate only) */}
      {presentation.tier === 'signature_cutin' && sequence.cutIn && sampled.cutInActive && (
        <UltimateCutIn
          riderId={sequence.riderId}
          skillName={sequence.cutIn.skillName}
          subtitle={sequence.cutIn.subtitle}
          kickerLabel={labels?.ultimateKicker}
          skipLabel={onReplay ? closeLabel : skipLabel}
          allowFullArt={canUseFullArt}
          artAsset={sequence.cutIn.artAsset}
          accentColor={sequence.cutIn.accentColor}
          secondaryColor={sequence.cutIn.secondaryColor}
          palette={sequence.cutIn.palette}
          eyeFocus={sequence.cutIn.eyeFocus}
          mode={mode}
          phase={sampled.cutInPhase}
          phaseProgress={sampled.cutInPhaseProgress}
          visible={true}
          progress={sampled.cutInProgress}
          isPaused={paused}
          speed={speed}
          onCancel={onCancel}
        />
      )}

      {/* Minimal non-debug playback controls (Replay / Normal-Quick / ×1-×2 / Pause / Close or Skip) */}
      {showMinimalControls && !sampled.cutInActive && !sampled.splashAsset && (
        <div className="skill-cutscene-controls" aria-label="Cutscene controls">
          {onReplay && (
            <button
              type="button"
              onClick={onReplay}
              className={`skill-cutscene-ctrl-btn ${isComplete ? 'is-highlight' : ''}`}
              aria-label={replayLabel}
            >
              ↻ {replayLabel}
            </button>
          )}
          {onToggleMode && (
            <button
              type="button"
              onClick={onToggleMode}
              className={`skill-cutscene-ctrl-btn ${queuedMode === 'quick' ? 'is-mode-quick' : ''}`}
              aria-label={`Mode ${mode === 'quick' ? quickLabel : normalLabel}${
                hasQueuedModeChange
                  ? ` (${labels?.nextModePrefix ?? 'NEXT'}: ${queuedMode === 'quick' ? quickLabel : normalLabel})`
                  : ''
              }`}
              aria-pressed={queuedMode === 'quick'}
              title={
                hasQueuedModeChange
                  ? `${labels?.nextModePrefix ?? 'NEXT'}: ${queuedMode === 'quick' ? quickLabel : normalLabel} — applies on next Ultimate cinematic`
                  : queuedMode === 'quick'
                    ? 'Quick Mode: short Ultimate cinematic only. Does not affect battle speed or non-Ultimate animations.'
                    : 'Normal/Quick changes Ultimate cinematic length only (applies to the next sequence).'
              }
            >
              {mode === 'quick' ? quickLabel : normalLabel}
              {hasQueuedModeChange && (
                <span className="ml-1 text-[#FFC857]">
                  → {queuedMode === 'quick' ? quickLabel : normalLabel}
                </span>
              )}
            </button>
          )}
          {onToggleSpeed && (
            <button
              type="button"
              onClick={onToggleSpeed}
              className="skill-cutscene-ctrl-btn"
              aria-label={`Speed ${speed}x`}
              title="Toggle battle speed (×1 / ×2). Independent of Quick Mode."
            >
              ×{speed}
            </button>
          )}
          {onTogglePause && !isComplete && (
            <button
              type="button"
              onClick={onTogglePause}
              className="skill-cutscene-ctrl-btn"
              aria-label={paused ? resumeLabel : pauseLabel}
            >
              {paused ? resumeLabel : pauseLabel}
            </button>
          )}
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="skill-cutscene-ctrl-btn is-skip"
              aria-label={onReplay ? closeLabel : skipLabel}
            >
              {onReplay ? closeLabel : skipLabel}
            </button>
          )}
        </div>
      )}
    </section>
  );
});

export default UltimateCutIn;
