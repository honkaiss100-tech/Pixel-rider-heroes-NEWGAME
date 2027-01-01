/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { RIDER_BY_ID, RIDER_FORMS, getRiderBaseForm, resolveEffectiveFormTraits } from './riderDatabase';
import type { ElementId } from './riderDatabase';
import { SKILL_BY_ID } from './skillDatabase';
import type { TeamFormationSlot } from './skillDatabase';
import { getMonsterSkillById } from './monsterDatabase';
import { BattleSprite } from './BattleSprite';
import { PremiumPixelHPBar } from './PremiumPixelHPBar';
import { getUnitCurrentHp, getUnitCurrentShield, getUnitMaxHp } from './combatState';
import type { ActiveCombatAction, CombatLifeState, CombatUnit } from './combatState';
import type { AttributeRelationship } from './combat/damage';
import {
  MOVEMENT_PRESENTATION_TIMING,
  buildSpriteSheetFrameOverride,
  classifyAttackMovementProfile,
  getMonsterAnimationConfigByEnemyId,
  getMonsterFrameSourceRect,
  getRiderSkillAnimationConfig,
  getSkillAnimationSequenceBySkillId,
  resolveBattleFrameForPhase,
  resolveMonsterAnimationFrame,
  resolveMovementDurationMs,
  validateMonsterSpriteSheetConfig,
  validateMonsterSpriteSheetDimensions,
} from './skillAnimation';
import type {
  AttackMovementProfile,
  CameraShakeStrength,
  MonsterAnimationConfig,
  MonsterFrameSample,
  SkillAuraVfxKind,
  SkillImpactVfxKind,
} from './skillAnimation';
import {
  AncientWarriorAura,
  CinematicCharacterFocusFx,
  CinematicGroundRing,
  CinematicImpactBurst,
  PixelVfxCanvas,
} from './UltimateCutIn';
import {
  BATTLE_LAYER_Z_INDEX,
  DEFAULT_FORMATION_SLOTS,
  ENEMY_SLOT_ORDER,
  PLAYER_SLOT_ORDER,
  projectFloorPoint,
  resolveGroundAnchor,
} from './battleData';
import type {
  BattleBackgroundRect,
  BattleCameraMode,
  BattleEnemyPlaceholder,
  BattleFloorRegion,
  BattleSide,
  BattleSlotId,
  BattleSpeedMode,
  OverheadStatusSlotData,
} from './battleData';

export type FloatingCombatTextKind =
  | 'damage'
  | 'dot'
  | 'heal'
  | 'shield'
  | 'shield_break'
  | 'death_prevention'
  | 'revive'
  | 'status_buff'
  | 'status_debuff'
  | 'status_control'
  | 'resist'
  | 'immune'
  | 'cleanse'
  | 'dispel'
  | 'action_manip'
  | 'passive'
  | 'passive_stack'
  | 'passive_aura'
  | 'counterattack'
  | 'lifesteal'
  | 'awakening';

export interface FloatingCombatTextItem {
  readonly eventId: string;
  readonly targetBattleUnitId: string;
  readonly kind?: FloatingCombatTextKind;
  readonly displayDamage: number;
  readonly labelText?: string;
  readonly isCritical: boolean;
  readonly isBlocked: boolean;
  readonly isTrueDamage?: boolean;
  readonly isSplash?: boolean;
  readonly hitIndex?: number;
  readonly damagePattern?: string;
  readonly attributeRelationship: AttributeRelationship;
  readonly createdAtSimMs: number;
  readonly expiresAtSimMs: number;
  readonly offsetIndex: number;
}

// =============================================================================
// LAYER 1–2: DEDICATED BURNING CHURCH BATTLE BACKGROUND & CAMERA
// =============================================================================

export interface BattleBackgroundProps {
  backgroundAsset: string;
  stageName: string;
  bgRect: BattleBackgroundRect;
}

/**
 * Dedicated static Burning Church HD pixel-art battle environment.
 * Positioned using the exact computed bgRect so floor coordinates stay locked
 * to the visible stone tiles across all landscape viewports.
 * Zero animations, zero particles, zero dynamic lighting.
 */
export const BattleBackground = memo(function BattleBackground({
  backgroundAsset,
  stageName,
  bgRect,
}: BattleBackgroundProps) {
  const [bgFailed, setBgFailed] = useState(false);

  return (
    <div className="battle-bg-layers" aria-hidden="true">
      {/* Layer 1: Background Architecture & Stone Battlefield Floor */}
      <div
        className="battle-layer"
        style={{ zIndex: BATTLE_LAYER_Z_INDEX.backgroundArchitecture }}
      >
        {!bgFailed ? (
          <img
            src={backgroundAsset}
            alt={stageName}
            draggable={false}
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setBgFailed(true)}
            className="pixel-art battle-bg-img-locked"
            style={{
              left: `${bgRect.left}px`,
              top: `${bgRect.top}px`,
              width: `${bgRect.width}px`,
              height: `${bgRect.height}px`,
            }}
          />
        ) : (
          <div className="battle-bg-fallback" />
        )}
      </div>

      {/* Layer 2: Subtle static atmospheric framing keeping characters visually dominant */}
      <div
        className="battle-layer battle-mid-scrim"
        style={{ zIndex: BATTLE_LAYER_Z_INDEX.battlefieldFloor }}
      />
    </div>
  );
});

export interface BattleCameraProps {
  /** Only 'DEFAULT' is active in Phase 04.1.1; future modes remain inactive. */
  mode?: BattleCameraMode;
  /** Optional developer-only impact shake strength (Phase 04.9-P0.3 prototype). */
  shakeStrength?: CameraShakeStrength;
  /** Key incremented to retrigger shake on each impact cleanly. */
  shakeKey?: string;
  /** Pause freezes shake animation cleanly. */
  isPaused?: boolean;
  children: ReactNode;
}

/**
 * Fixed cinematic side-facing battle camera wrapper (CZN-inspired).
 */
export function BattleCamera({
  mode = 'DEFAULT',
  shakeStrength = 'none',
  shakeKey,
  isPaused = false,
  children,
}: BattleCameraProps) {
  const shakeClass =
    shakeStrength === 'heavy'
      ? 'battle-camera-shake-heavy'
      : shakeStrength === 'light'
        ? 'battle-camera-shake-light'
        : shakeStrength === 'micro'
          ? 'battle-camera-shake-micro'
          : '';

  return (
    <div
      key={shakeStrength !== 'none' ? shakeKey : undefined}
      className={`battle-camera ${shakeClass} ${isPaused ? 'battle-anim-paused' : ''}`}
      data-camera-mode={mode}
      data-camera-active="DEFAULT"
      data-camera-shake={shakeStrength}
    >
      {children}
    </div>
  );
}

// =============================================================================
// OVERHEAD CHARACTER HUD (PREMIUM METALLIC PIXEL HP BAR + ELEMENT ICON)
// =============================================================================

export interface CharacterOverheadHUDProps {
  label: string;
  side: BattleSide;
  currentHP?: number;
  maxHP?: number;
  shieldAmount?: number;
  hpPercent?: number;
  element?: ElementId | null;
  buffs?: readonly OverheadStatusSlotData[];
  debuffs?: readonly OverheadStatusSlotData[];
  isTargeted?: boolean;
  isBoss?: boolean;
}

export const CharacterOverheadHUD = memo(function CharacterOverheadHUD({
  label,
  side,
  currentHP,
  maxHP,
  shieldAmount = 0,
  hpPercent,
  element = null,
  buffs = [],
  debuffs = [],
  isTargeted = false,
  isBoss = false,
}: CharacterOverheadHUDProps) {
  const combinedStatuses =
    buffs.length > 0 || debuffs.length > 0 ? [...buffs, ...debuffs] : [];

  return (
    <div
      className={`battle-overhead-hud ${isTargeted ? 'battle-overhead-targeted' : ''}`}
      data-side={side}
      data-boss={isBoss ? 'true' : undefined}
    >
      <PremiumPixelHPBar
        label={label}
        currentHP={currentHP}
        maxHP={maxHP}
        shieldAmount={shieldAmount}
        hpPercentage={hpPercent}
        attribute={side === 'PLAYER' ? element : null}
        isEnemy={side === 'ENEMY'}
        statusEffects={combinedStatuses}
        displayVariant="overhead"
      />
    </div>
  );
});

// =============================================================================
// REFINED NEUTRAL ENEMY RIDER SILHOUETTE (TEMPORARY — NOT IN RIDER_DATABASE)
// =============================================================================

function EnemyRiderSilhouette({
  enemy,
  canvasPx,
}: {
  enemy: BattleEnemyPlaceholder;
  canvasPx: number;
}) {
  // Exact 128x128 reference space aligned to footY = 116 (0.90625)
  const hornHeight =
    enemy.silhouetteVariant === 'front'
      ? 15
      : enemy.silhouetteVariant === 'upper'
        ? 11
        : 9;

  return (
    <div
      className="relative shrink-0 select-none"
      style={{ width: `${canvasPx}px`, height: `${canvasPx}px` }}
      data-enemy-placeholder={enemy.tempId}
      data-facing="left"
      role="img"
      aria-label={`${enemy.displayLabel} (temporary enemy silhouette)`}
    >
      <div className="h-full w-full" style={{ transform: 'scaleX(-1)' }}>
        <svg
          viewBox="0 0 128 128"
          className="block h-full w-full"
          aria-hidden="true"
        >
          {/* Crisp dark armored silhouette with contoured Chibi proportions (~3.25 heads) */}
          <g shapeRendering="geometricPrecision">
            {/* Back cape / scarf hint */}
            <path
              d="M48 48 L30 62 L35 66 L44 58 L38 72 L46 68 L52 54 Z"
              fill="#17141C"
              stroke="#08090D"
              strokeWidth="1.5"
            />
            {/* Back horn & front horn */}
            <path
              d={`M54 ${26 - hornHeight + 9} L47 ${26 - hornHeight} L51 30 Z`}
              fill="#232833"
              stroke="#08090D"
              strokeWidth="1.5"
            />
            <path
              d={`M70 ${26 - hornHeight + 10} L79 ${26 - hornHeight - 1} L74 31 Z`}
              fill="#2B303D"
              stroke="#08090D"
              strokeWidth="1.5"
            />
            {/* Back leg & grounded boot (y = 116) */}
            <path
              d="M48 80 L41 99 L35 111 L33 116 L51 116 L52 108 L57 93 L59 80 Z"
              fill="#14171F"
              stroke="#08090D"
              strokeWidth="1.8"
            />
            <path d="M40 94 L53 95 L50 113 L36 113 Z" fill="#1F242F" />
            {/* Front leg & grounded boot (y = 116) */}
            <path
              d="M68 80 L76 99 L81 111 L85 116 L66 116 L64 109 L62 94 L61 80 Z"
              fill="#191D26"
              stroke="#08090D"
              strokeWidth="1.8"
            />
            <path d="M64 94 L77 94 L80 112 L66 112 Z" fill="#272D3A" />
            {/* Boot toe highlights */}
            <rect x="35" y="112" width="14" height="3" fill="#2F3544" />
            <rect x="68" y="112" width="15" height="3" fill="#353B4B" />
            {/* Rear arm */}
            <path
              d="M46 53 L38 66 L41 75 L47 73 L46 65 L52 57 Z"
              fill="#151820"
              stroke="#08090D"
              strokeWidth="1.6"
            />
            {/* Waist & torso armor */}
            <path
              d="M49 52 L79 52 L76 78 L52 78 Z"
              fill="#181C24"
              stroke="#08090D"
              strokeWidth="1.8"
            />
            {/* Chest plate contour */}
            <path
              d="M50 53 L64 56 L78 53 L75 68 L64 70 L53 68 Z"
              fill="#242936"
              stroke="#08090D"
              strokeWidth="1.4"
            />
            <path d="M64 56 L76 54 L73 65 L64 67 Z" fill="#2E3443" opacity="0.8" />
            {/* Shoulder pauldrons */}
            <path
              d="M43 52 Q47 46 56 50 L54 61 L42 60 Z"
              fill="#222733"
              stroke="#08090D"
              strokeWidth="1.6"
            />
            <path
              d="M72 50 Q82 46 86 52 L87 60 L74 61 Z"
              fill="#292F3E"
              stroke="#08090D"
              strokeWidth="1.6"
            />
            {/* Rider Belt */}
            <rect x="50" y="74" width="28" height="7" fill="#232833" stroke="#08090D" strokeWidth="1.4" />
            <rect x="59" y="73" width="11" height="9" fill="#0F1218" stroke="#08090D" strokeWidth="1.2" />
            <rect x="61" y="75" width="7" height="5" fill={enemy.accentColor} opacity="0.72" />
            {/* Forward raised fighting arm */}
            <path
              d="M78 55 L89 65 L93 58 L98 61 L91 74 L81 67 L75 59 Z"
              fill="#232834"
              stroke="#08090D"
              strokeWidth="1.6"
            />
            <circle cx="94" cy="59" r="3.5" fill="#1C2029" stroke="#08090D" strokeWidth="1.4" />
            {/* Helmet dome (heroic Chibi head proportion) */}
            <path
              d="M46 34 C46 21 55 15 65 15 C76 15 84 22 84 35 C84 46 76 53 64 53 C53 53 46 46 46 34 Z"
              fill="#191D26"
              stroke="#08090D"
              strokeWidth="2"
            />
            {/* Helmet ridge / crest */}
            <path
              d="M63 15 L69 16 L71 38 L64 42 L61 36 Z"
              fill="#282E3B"
            />
            {/* Subtle compound visor eyes */}
            <path
              d="M52 33 Q57 29 63 34 Q61 42 54 41 Q51 39 52 33 Z"
              fill={enemy.accentColor}
              opacity="0.7"
              stroke="#08090D"
              strokeWidth="1.2"
            />
            <path
              d="M68 33 Q76 28 82 32 Q82 40 74 42 Q69 41 68 33 Z"
              fill={enemy.accentColor}
              opacity="0.86"
              stroke="#08090D"
              strokeWidth="1.2"
            />
            {/* Chin / crusher guard */}
            <path
              d="M54 43 L66 44 L76 42 L74 51 L65 53 L56 50 Z"
              fill="#232833"
              stroke="#08090D"
              strokeWidth="1.4"
            />
            <line x1="59" y1="47" x2="72" y2="47" stroke="#0C0E12" strokeWidth="1.4" />
            {/* Forehead gem */}
            <rect x="64" y="24" width="3" height="4" fill={enemy.accentColor} opacity="0.65" />
          </g>
        </svg>
      </div>
    </div>
  );
}

// =============================================================================
// LAYER 3–5: CONTACT SHADOWS, DEPTH-SORTED FORMATION & OVERHEAD HP BARS
// =============================================================================

interface RenderUnitEntry {
  readonly key: string;
  readonly slotId: BattleSlotId;
  readonly side: BattleSide;
  readonly role: string;
  readonly screenX: number;
  readonly screenY: number;
  readonly normX: number;
  readonly normY: number;
  readonly renderDepth: number;
  readonly perspectiveScale: number;
  readonly canvasPx: number;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly headTopY: number;
  readonly shadowWidthPx: number;
  readonly shadowHeightPx: number;
  readonly label: string;
  readonly currentHP?: number;
  readonly maxHP?: number;
  readonly shieldAmount?: number;
  readonly hpPercent?: number;
  readonly lifeState: CombatLifeState;
  readonly remainingSeconds?: number;
  readonly element: ElementId | null;
  readonly riderId?: string;
  readonly formId?: string | null;
  readonly facing: 'left' | 'right';
  readonly enemy?: BattleEnemyPlaceholder;
  readonly isBoss?: boolean;
  readonly monsterConfig?: MonsterAnimationConfig | null;
  readonly statuses?: readonly OverheadStatusSlotData[];
}

// =============================================================================
// AUTHORITATIVE ANIMATED MONSTER SPRITE (PHASE 05.8-F)
// =============================================================================

const AnimatedMonsterSprite = memo(function AnimatedMonsterSprite({
  monsterConfig,
  sample,
  enemy,
  canvasPx,
  anchorX,
  isPaused,
}: {
  monsterConfig: MonsterAnimationConfig;
  sample: MonsterFrameSample;
  enemy: BattleEnemyPlaceholder;
  canvasPx: number;
  anchorX: number;
  isPaused: boolean;
}) {
  const [sheetError, setSheetError] = useState<{ path: string; reason: string } | null>(null);
  const [portraitFailedPath, setPortraitFailedPath] = useState<string | null>(null);
  const [naturalSize, setNaturalSize] = useState<{ path: string; w: number; h: number } | null>(
    null
  );
  const override = buildSpriteSheetFrameOverride(monsterConfig.sheet, sample.frameIndex);
  const frameRect = getMonsterFrameSourceRect(
    monsterConfig,
    sample.frameIndex,
    naturalSize?.path === override.assetPath ? naturalSize.w : undefined,
    naturalSize?.path === override.assetPath ? naturalSize.h : undefined
  );
  const isSheetFailed = sheetError?.path === override.assetPath;
  const fallbackReason = isSheetFailed ? sheetError.reason : null;
  const idleClass =
    sample.state === 'IDLE'
      ? monsterConfig.vfxTheme === 'sonic' || monsterConfig.vfxTheme === 'mystic'
        ? 'battle-monster-idle-bat'
        : 'battle-monster-idle-spider'
      : '';
  const pausedClass = isPaused ? 'battle-anim-paused' : '';

  // Static approved portrait fallback if the 4×4 sheet fails to load or fails dimension check
  if (isSheetFailed) {
    const portraitPath = monsterConfig.portraitAsset;
    if (portraitPath && portraitFailedPath !== portraitPath) {
      const staticPx = Math.round(canvasPx * monsterConfig.targetHeightRatio * 0.85);
      const staticLeft = canvasPx * anchorX - staticPx * 0.5;
      const staticTop = canvasPx * override.targetAnchorY - staticPx;
      return (
        <div
          className="pointer-events-none relative shrink-0 select-none overflow-visible"
          style={{ width: `${canvasPx}px`, height: `${canvasPx}px` }}
          data-monster-id={monsterConfig.monsterId}
          data-monster-state={sample.state}
          data-asset-status="portrait_fallback"
          data-fallback-reason={fallbackReason ?? 'Sheet failed to load'}
          data-resolved-asset={portraitPath}
          data-facing={monsterConfig.facing}
        >
          <img
            src={portraitPath}
            alt={`${monsterConfig.displayName} (static portrait fallback)`}
            draggable={false}
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => {
              console.warn(
                `[MonsterAsset] Static portrait fallback also failed for ${monsterConfig.monsterId}: ${portraitPath}`
              );
              setPortraitFailedPath(portraitPath);
            }}
            className={`pixel-art absolute object-contain select-none ${idleClass} ${pausedClass}`}
            style={{
              left: `${staticLeft}px`,
              top: `${staticTop}px`,
              width: `${staticPx}px`,
              height: `${staticPx}px`,
            }}
          />
        </div>
      );
    }
    return (
      <div
        className="pointer-events-none relative h-full w-full"
        data-monster-id={monsterConfig.monsterId}
        data-asset-status="silhouette_fallback"
        data-fallback-reason={fallbackReason ?? 'Sheet and portrait failed to load'}
      >
        <EnemyRiderSilhouette enemy={enemy} canvasPx={canvasPx} />
      </div>
    );
  }

  const col = frameRect.col;
  const row = frameRect.row;
  const cellPx = canvasPx * override.renderScale;
  const footOffsetFromTopPx = (override.baselineY / override.frameHeight) * cellPx;
  const targetFootY = canvasPx * override.targetAnchorY;
  const targetMidX = canvasPx * anchorX;
  const leftPx = targetMidX - override.anchorX * cellPx;
  const topPx = targetFootY - footOffsetFromTopPx;
  const airborneLiftPx =
    sample.airborneOffsetRatio > 0 ? Math.round(canvasPx * sample.airborneOffsetRatio) : 0;
  const decodedReady = naturalSize?.path === override.assetPath;

  return (
    <div
      className="pointer-events-none relative shrink-0 select-none overflow-visible"
      style={{ width: `${canvasPx}px`, height: `${canvasPx}px` }}
      data-monster-id={monsterConfig.monsterId}
      data-monster-state={sample.state}
      data-sheet-frame={frameRect.frameIndex}
      data-frame-rect={`${frameRect.srcX},${frameRect.srcY},${frameRect.srcWidth},${frameRect.srcHeight}`}
      data-asset-status={decodedReady ? 'loaded' : 'loading'}
      data-natural-size={decodedReady ? `${naturalSize.w}x${naturalSize.h}` : undefined}
      data-resolved-asset={override.assetPath}
      data-facing={monsterConfig.facing}
      role="img"
      aria-label={`${monsterConfig.displayName} ${sample.state.toLowerCase()} frame ${frameRect.frameIndex}`}
    >
      {/* Separate atmospheric VFX overlay (outside sprite sheet pixels, never alters gameplay) */}
      {sample.showVfx && monsterConfig.vfxTheme === 'sonic' && (
        <svg
          viewBox="0 0 64 64"
          className={`battle-monster-vfx-sonic pointer-events-none absolute top-[44%] -left-5 z-10 h-14 w-14 ${pausedClass}`}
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
      {sample.showVfx && monsterConfig.vfxTheme === 'web' && (
        <svg
          viewBox="0 0 80 80"
          className={`battle-monster-vfx-web pointer-events-none absolute top-[50%] left-[48%] z-10 h-24 w-24 ${pausedClass}`}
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
          <line x1="40" y1="6" x2="40" y2="74" stroke="#CBD5E1" strokeWidth="1" opacity="0.6" />
          <line x1="12" y1="22" x2="68" y2="58" stroke="#CBD5E1" strokeWidth="1" opacity="0.6" />
          <line x1="68" y1="22" x2="12" y2="58" stroke="#CBD5E1" strokeWidth="1" opacity="0.6" />
        </svg>
      )}
      {sample.showVfx && monsterConfig.vfxTheme === 'mystic' && (
        <svg
          viewBox="0 0 64 64"
          className={`battle-monster-vfx-sonic pointer-events-none absolute top-[38%] -left-4 z-10 h-14 w-14 ${pausedClass}`}
          aria-hidden="true"
        >
          <circle cx="32" cy="32" r="18" fill="none" stroke="#5EEAD4" strokeWidth="2.5" strokeDasharray="6 4" opacity="0.88" />
          <circle cx="20" cy="24" r="3" fill="#CCFBF1" opacity="0.9" />
          <circle cx="44" cy="40" r="2.5" fill="#99F6E4" opacity="0.85" />
          <circle cx="14" cy="38" r="2" fill="#5EEAD4" opacity="0.8" />
        </svg>
      )}
      {sample.showVfx && monsterConfig.vfxTheme === 'armor' && (
        <svg
          viewBox="0 0 64 64"
          className={`battle-monster-vfx-web pointer-events-none absolute top-[44%] left-[48%] z-10 h-20 w-20 -translate-x-1/2 -translate-y-1/2 ${pausedClass}`}
          aria-hidden="true"
        >
          <path
            d="M32 8 L52 16 V32 C52 44 43 52 32 56 C21 52 12 44 12 32 V16 Z"
            fill="none"
            stroke="#C4B5FD"
            strokeWidth="2.5"
            opacity="0.85"
          />
          <path
            d="M32 15 L45 20.5 V31.5 C45 39.5 39 45.5 32 48.5 C25 45.5 19 39.5 19 31.5 V20.5 Z"
            fill="none"
            stroke="#8B5CF6"
            strokeWidth="1.5"
            opacity="0.72"
          />
        </svg>
      )}

      {/* Sprite sheet frame container (native left-facing — no horizontal mirroring) */}
      <div
        className={`relative h-full w-full overflow-visible ${idleClass} ${pausedClass}`}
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
            alt={`${monsterConfig.displayName} Frame ${frameRect.frameIndex}`}
            draggable={false}
            decoding="async"
            referrerPolicy="no-referrer"
            onLoad={(e) => {
              const img = e.currentTarget;
              const dimCheck = validateMonsterSpriteSheetDimensions(
                monsterConfig,
                img.naturalWidth,
                img.naturalHeight
              );
              if (!dimCheck.valid) {
                const reason = dimCheck.errors.join('; ');
                console.warn(`[MonsterAsset] Invalid sheet dimensions for ${monsterConfig.monsterId}: ${reason}`);
                setSheetError({ path: override.assetPath, reason });
                return;
              }
              setNaturalSize({ path: override.assetPath, w: img.naturalWidth, h: img.naturalHeight });
            }}
            onError={() => {
              const reason = `HTTP/decode error loading ${override.assetPath}`;
              console.warn(`[MonsterAsset] Failed to load sheet for ${monsterConfig.monsterId}: ${reason}`);
              setSheetError({ path: override.assetPath, reason });
            }}
            className="pixel-art block max-w-none select-none"
            style={{
              width: `${override.columns * 100}%`,
              height: `${override.rows * 100}%`,
              transform: `translate3d(-${(col / override.columns) * 100}%, -${(row / override.rows) * 100}%, 0)`,
            }}
          />
        </div>
      </div>
    </div>
  );
});

function mapCombatStatusesToOverhead(
  statusEffects: readonly {
    instanceId: string;
    statusId: string;
    displayName?: string;
    description?: string;
    category?: 'BUFF' | 'DEBUFF';
    effectKind?: string;
    stacks: number;
    magnitude?: number;
    durationMode?: 'SECONDS' | 'ACTIONS' | 'BATTLE_LONG';
    remainingDurationSeconds: number | null;
    remainingActions?: number | null;
    removable?: boolean;
    metadata?: Readonly<Record<string, unknown>>;
  }[] | undefined
): OverheadStatusSlotData[] {
  if (!statusEffects || statusEffects.length === 0) return [];
  return statusEffects
    .filter((st) => st.metadata?.hideFromStatusBar !== true)
    .map((st) => {
    const idUpper = String(st.statusId).toUpperCase();
    const category: OverheadStatusSlotData['category'] =
      st.effectKind === 'SHIELD' || idUpper === 'SHIELD'
        ? 'SHIELD'
        : st.effectKind === 'CONTROL' ||
            idUpper === 'STUN' ||
            idUpper === 'FREEZE' ||
            idUpper === 'SILENCE' ||
            idUpper === 'TAUNT'
          ? 'CONTROL'
          : st.category === 'DEBUFF'
            ? 'DEBUFF'
            : 'BUFF';
    return {
      statusId: String(st.statusId),
      category,
      instanceId: st.instanceId,
      displayName: st.displayName,
      description: st.description,
      stacks: st.stacks,
      magnitude: st.magnitude,
      durationMode: st.durationMode,
      remainingDurationSeconds: st.remainingDurationSeconds,
      remainingActions: st.remainingActions,
      removable: st.removable,
    };
  });
}

export interface BattleFormationProps {
  teamSlots: readonly TeamFormationSlot[];
  enemies: readonly BattleEnemyPlaceholder[];
  /** Authoritative player Combat Units from CombatSession (overrides demo HP when provided). */
  playerUnits?: readonly CombatUnit[];
  /** Authoritative enemy Combat Units from CombatSession (overrides demo HP when provided). */
  enemyUnits?: readonly CombatUnit[];
  /** Authoritative active action from CombatSession for lightweight visual feedback only. */
  activeAction?: ActiveCombatAction | null;
  /** True when combat simulation is paused (freezes feedback animations). */
  isPaused?: boolean;
  /** Simulation speed (x1/x2) scaling visual animation duration only. */
  battleSpeed?: BattleSpeedMode;
  /** Bounded transient floating combat text items from resolved DAMAGE_APPLIED events. */
  floatingTexts?: readonly FloatingCombatTextItem[];
  baseCanvasSize: number;
  bgRect: BattleBackgroundRect;
  floorRegion: BattleFloorRegion;
  selectedSlotId?: BattleSlotId | null;
  debugMode?: boolean;
  /** Developer-only toggle enabling Phase 04.9-P0 Kuuga sprite sheet prototype inside BattleScreen. */
  kuugaPrototypeEnabled?: boolean;
  /** Active passive aura/stack indicators keyed by battleUnitId (strictly event-driven). */
  unitPassiveAuras?: Readonly<
    Record<
      string,
      {
        readonly key: string;
        readonly label: string;
        readonly stacks: number;
        readonly maxStacks: number;
        readonly durationMs?: number;
      }
    >
  >;
  /** Current session & wave identity so transient VFX clear immediately across waves/sessions. */
  sessionId?: string;
  waveCurrent?: number;
  /** When true (QUICK mode), omits optional defeat disintegration VFX for crisp instant removal. */
  isQuickMode?: boolean;
}

export interface DefeatVfxAnchor {
  readonly screenX: number;
  readonly screenY: number;
  readonly canvasPx: number;
  readonly anchorY: number;
  readonly headTopY: number;
  readonly side: 'PLAYER' | 'ENEMY';
  readonly accentColor: string;
}

interface DefeatDisintegrationBurst {
  readonly id: string;
  readonly screenX: number;
  readonly screenY: number;
  readonly sizePx: number;
  readonly color: string;
  readonly durationMs: number;
}

const DEFEAT_BURST_SHARDS: readonly {
  readonly x: number;
  readonly y: number;
  readonly dx: number;
  readonly dy: number;
  readonly s: number;
  readonly d: number;
}[] = [
  { x: -18, y: -38, dx: -26, dy: -22, s: 6, d: 0 },
  { x: 0, y: -44, dx: 4, dy: -30, s: 7, d: 20 },
  { x: 18, y: -36, dx: 26, dy: -20, s: 6, d: 10 },
  { x: -24, y: -20, dx: -32, dy: -8, s: 5, d: 30 },
  { x: 22, y: -20, dx: 30, dy: -10, s: 5, d: 25 },
  { x: -10, y: -12, dx: -18, dy: 6, s: 6, d: 40 },
  { x: 10, y: -14, dx: 20, dy: 4, s: 6, d: 35 },
  { x: 0, y: -26, dx: -6, dy: -34, s: 5, d: 15 },
];

/**
 * Authoritative battlefield visibility predicate.
 * Defeated or zero-HP units are immediately excluded from all rendered layers
 * (sprites, ground shadows, HP bars, status icons, target highlights, lunges).
 */
export function isRenderUnitAlive(unit: {
  readonly lifeState: CombatLifeState;
  readonly currentHP?: number;
}): boolean {
  return unit.lifeState === 'alive' && (unit.currentHP === undefined || unit.currentHP > 0);
}

/**
 * Separates Contact Shadows, Depth-Sorted Characters, and Overhead HP Bars
 * into distinct layers so shadows ground every foot, front units cleanly
 * overlap rear units by ground-anchor Y, and HP bars remain readable above sprites.
 */
export const BattleFormation = memo(function BattleFormation({
  teamSlots,
  enemies,
  playerUnits,
  enemyUnits,
  activeAction = null,
  isPaused = false,
  battleSpeed = 1,
  floatingTexts = [],
  baseCanvasSize,
  bgRect,
  floorRegion,
  selectedSlotId = null,
  debugMode = false,
  kuugaPrototypeEnabled = false,
  unitPassiveAuras,
  sessionId,
  waveCurrent,
  isQuickMode = false,
}: BattleFormationProps) {
  const allUnits = useMemo<RenderUnitEntry[]>(() => {
    const playerBySlot = new Map<string, TeamFormationSlot>();
    for (const slot of teamSlots) {
      playerBySlot.set(slot.teamSlotId, slot);
    }

    const playerCombatBySlot = new Map<string, CombatUnit>();
    if (playerUnits) {
      for (const unit of playerUnits) {
        playerCombatBySlot.set(unit.slotId, unit);
      }
    }

    const enemyBySlot = new Map<string, BattleEnemyPlaceholder>();
    for (const enemy of enemies) {
      enemyBySlot.set(enemy.slotId, enemy);
    }

    const enemyCombatBySlot = new Map<string, CombatUnit>();
    if (enemyUnits) {
      for (const unit of enemyUnits) {
        enemyCombatBySlot.set(unit.slotId, unit);
      }
    }

    const list: RenderUnitEntry[] = [];

    // Player Riders
    for (const slotId of PLAYER_SLOT_ORDER) {
      const placement = DEFAULT_FORMATION_SLOTS[slotId];
      const combatUnit = playerCombatBySlot.get(slotId);
      const slot = playerBySlot.get(slotId);
      const riderId = combatUnit?.riderId ?? slot?.riderId ?? null;
      const rider = riderId ? RIDER_BY_ID[riderId] : undefined;
      if (!combatUnit && (!slot || !slot.riderId)) continue;
      if (!rider) continue;

      const anchor = resolveGroundAnchor(rider.id, placement.facing);
      const point = projectFloorPoint(placement.x, placement.y, bgRect);
      const canvasPx = Math.round(baseCanvasSize * placement.perspectiveScale);
      const shadowWidthPx = Math.round(canvasPx * Math.max(0.46, anchor.stanceWidth * 1.12));
      const shadowHeightPx = Math.max(8, Math.round(shadowWidthPx * 0.17));

      const activeForm =
        (slot?.formId ?? combatUnit?.formId
          ? RIDER_FORMS.find(
              (f) =>
                f.formId === (combatUnit?.formId ?? slot?.formId) &&
                f.parentRiderId === rider.id
            )
          : undefined) ?? getRiderBaseForm(rider.id);
      const effectiveElement =
        combatUnit?.attribute ??
        combatUnit?.element ??
        (activeForm
          ? resolveEffectiveFormTraits(rider, activeForm).attribute
          : rider.attribute);

      list.push({
        key: combatUnit?.battleUnitId ?? slotId,
        slotId,
        side: 'PLAYER',
        role: placement.role,
        screenX: point.x,
        screenY: point.y,
        normX: placement.x,
        normY: placement.y,
        renderDepth: placement.renderDepth,
        perspectiveScale: placement.perspectiveScale,
        canvasPx,
        anchorX: anchor.anchorX,
        anchorY: anchor.anchorY,
        headTopY: anchor.headTopY,
        shadowWidthPx,
        shadowHeightPx,
        label: combatUnit?.displayName ?? rider.name,
        currentHP: combatUnit ? getUnitCurrentHp(combatUnit) : undefined,
        maxHP: combatUnit ? getUnitMaxHp(combatUnit) : undefined,
        shieldAmount: combatUnit ? getUnitCurrentShield(combatUnit) : 0,
        hpPercent: combatUnit ? undefined : placement.demoHpPercent,
        lifeState: combatUnit?.lifeState ?? 'alive',
        remainingSeconds: combatUnit?.actionTimer.remainingSeconds,
        element: effectiveElement,
        riderId: rider.id,
        formId: activeForm?.formId ?? combatUnit?.formId ?? slot?.formId ?? null,
        facing: placement.facing,
        statuses: mapCombatStatusesToOverhead(combatUnit?.statusEffects),
      });
    }

    // Neutral Enemy Villain Rider Silhouettes (skip empty slots during live multi-wave combat)
    const isLiveEnemyMode = Array.isArray(enemyUnits) && enemyUnits.length > 0;
    for (const slotId of ENEMY_SLOT_ORDER) {
      const placement = DEFAULT_FORMATION_SLOTS[slotId];
      const combatUnit = enemyCombatBySlot.get(slotId);
      const enemy = isLiveEnemyMode ? undefined : enemyBySlot.get(slotId);
      if (!combatUnit && !enemy) continue;

      const resolvedEnemy: BattleEnemyPlaceholder = enemy ?? {
        slotId,
        tempId: combatUnit!.riderId,
        displayLabel: combatUnit!.displayName,
        accentColor: combatUnit!.assets.accentColor ?? '#D74444',
        silhouetteVariant:
          combatUnit!.assets.silhouetteVariant ??
          (slotId === 'E1' ? 'front' : slotId === 'E2' ? 'upper' : 'lower'),
        demoHpPercent: 100,
      };

      const isBoss = Boolean(combatUnit?.isBoss);
      const candidateMonsterConfig = combatUnit
        ? getMonsterAnimationConfigByEnemyId(combatUnit.riderId, combatUnit.assets.battleSprite)
        : null;
      const candidateValidation = candidateMonsterConfig
        ? validateMonsterSpriteSheetConfig(candidateMonsterConfig)
        : null;
      if (candidateMonsterConfig && candidateValidation && !candidateValidation.valid) {
        console.warn(
          `[MonsterAsset] Config validation failed for ${combatUnit?.riderId}: ${candidateValidation.errors.join('; ')}`
        );
      }
      const monsterConfig =
        candidateMonsterConfig && candidateValidation?.valid ? candidateMonsterConfig : null;
      // Phase 05.9-B Universal Character Scale = 100%: all Riders, normal enemies, elites,
      // mini-bosses, and chapter bosses share the exact same neutral idle height.
      const bossScale = 1;
      const anchor = resolveGroundAnchor(null, placement.facing);
      const point = projectFloorPoint(placement.x, placement.y, bgRect);
      const canvasPx = Math.round(baseCanvasSize * placement.perspectiveScale);
      const shadowWidthPx = Math.round(
        canvasPx * (monsterConfig ? (monsterConfig.role === 'chapter_boss' ? 0.68 : 0.58) : 0.52)
      );
      const shadowHeightPx = Math.max(8, Math.round(shadowWidthPx * 0.17));
      const headTopY = monsterConfig
        ? Math.round(
            (monsterConfig.sheet.targetAnchorY - 0.7871 * monsterConfig.targetHeightRatio) * 1000
          ) / 1000
        : 0.08;

      list.push({
        key: combatUnit?.battleUnitId ?? slotId,
        slotId,
        side: 'ENEMY',
        role: placement.role,
        screenX: point.x,
        screenY: point.y,
        normX: placement.x,
        normY: placement.y,
        renderDepth: placement.renderDepth,
        perspectiveScale: placement.perspectiveScale * bossScale,
        canvasPx,
        anchorX: anchor.anchorX,
        anchorY: anchor.anchorY,
        headTopY,
        shadowWidthPx,
        shadowHeightPx,
        label: combatUnit?.displayName ?? resolvedEnemy.displayLabel,
        currentHP: combatUnit ? getUnitCurrentHp(combatUnit) : undefined,
        maxHP: combatUnit ? getUnitMaxHp(combatUnit) : undefined,
        shieldAmount: combatUnit ? getUnitCurrentShield(combatUnit) : 0,
        hpPercent: combatUnit ? undefined : resolvedEnemy.demoHpPercent,
        lifeState: combatUnit?.lifeState ?? 'alive',
        remainingSeconds: combatUnit?.actionTimer.remainingSeconds,
        element: combatUnit?.element ?? null,
        facing: placement.facing,
        enemy: resolvedEnemy,
        isBoss,
        monsterConfig,
        statuses: mapCombatStatusesToOverhead(combatUnit?.statusEffects),
      });
    }

    // Depth sort strictly by ground-contact depth (never rarity, class, or ID)
    return list.sort((a, b) => a.renderDepth - b.renderDepth || a.screenY - b.screenY);
  }, [baseCanvasSize, bgRect, enemies, enemyUnits, playerUnits, teamSlots]);

  // Authoritative battlefield living-unit filter: defeated units unmount immediately
  // from sprites, contact shadows, HP bars, status icons, target highlights, and lunges.
  const units = useMemo<RenderUnitEntry[]>(
    () => allUnits.filter(isRenderUnitAlive),
    [allUnits]
  );

  // Decoupled defeat VFX burst + last-known anchor cache (for killing-blow floating text only).
  // Never blocks queue, input, wave transitions, or combat simulation.
  const sceneKey = `${sessionId ?? ''}:${waveCurrent ?? 0}`;
  const prevSceneKeyRef = useRef<string>(sceneKey);
  const prevAliveKeysRef = useRef<Set<string>>(new Set());
  const lastUnitAnchorRef = useRef<Map<string, DefeatVfxAnchor>>(new Map());
  const burstTimersRef = useRef<Map<string, number>>(new Map());
  const [defeatBursts, setDefeatBursts] = useState<DefeatDisintegrationBurst[]>([]);

  useEffect(() => {
    const timers = burstTimersRef.current;
    return () => {
      timers.forEach((timerId) => window.clearTimeout(timerId));
      timers.clear();
    };
  }, []);

  useEffect(() => {
    if (prevSceneKeyRef.current !== sceneKey) {
      prevSceneKeyRef.current = sceneKey;
      prevAliveKeysRef.current = new Set();
      lastUnitAnchorRef.current.clear();
      burstTimersRef.current.forEach((timerId) => window.clearTimeout(timerId));
      burstTimersRef.current.clear();
      setDefeatBursts([]);
    }

    const nextAliveKeys = new Set<string>();
    const newlyDefeated: DefeatDisintegrationBurst[] = [];
    const burstDurationMs = Math.max(160, Math.round(320 / battleSpeed));

    for (const unit of allUnits) {
      if (isRenderUnitAlive(unit)) {
        nextAliveKeys.add(unit.key);
        lastUnitAnchorRef.current.set(unit.key, {
          screenX: unit.screenX,
          screenY: unit.screenY,
          canvasPx: unit.canvasPx,
          anchorY: unit.anchorY,
          headTopY: unit.headTopY,
          side: unit.side,
          accentColor: unit.enemy?.accentColor ?? (unit.side === 'ENEMY' ? '#F87171' : '#FDE68A'),
        });
      } else if (prevAliveKeysRef.current.has(unit.key) && !isQuickMode) {
        const cached = lastUnitAnchorRef.current.get(unit.key);
        const burstX = cached?.screenX ?? unit.screenX;
        const burstY = cached?.screenY ?? unit.screenY;
        const burstColor =
          cached?.accentColor ??
          unit.enemy?.accentColor ??
          (unit.side === 'ENEMY' ? '#F87171' : '#FDE68A');
        const id = `defeat_${sceneKey}_${unit.key}_${Date.now()}`;
        newlyDefeated.push({
          id,
          screenX: burstX,
          screenY: burstY,
          sizePx: Math.max(48, Math.round((cached?.canvasPx ?? unit.canvasPx) * 0.42)),
          color: burstColor,
          durationMs: burstDurationMs,
        });
      }
    }

    prevAliveKeysRef.current = nextAliveKeys;

    if (newlyDefeated.length > 0) {
      setDefeatBursts((prev) => [...prev, ...newlyDefeated].slice(-8));
      for (const burst of newlyDefeated) {
        const timerId = window.setTimeout(() => {
          burstTimersRef.current.delete(burst.id);
          setDefeatBursts((prev) => prev.filter((item) => item.id !== burst.id));
        }, burst.durationMs + 60);
        burstTimersRef.current.set(burst.id, timerId);
      }
    }
  }, [allUnits, battleSpeed, isQuickMode, sceneKey]);

  // Natural unscaled idle frame ticks shared across all 6 approved Chapter 01 monsters
  const hasLivingAgileMonster = useMemo(
    () =>
      units.some(
        (u) =>
          u.lifeState === 'alive' &&
          Boolean(u.monsterConfig) &&
          (u.monsterConfig?.idleFramePeriodMs ?? 800) <= 680
      ),
    [units]
  );
  const hasLivingHeavyMonster = useMemo(
    () =>
      units.some(
        (u) =>
          u.lifeState === 'alive' &&
          Boolean(u.monsterConfig) &&
          (u.monsterConfig?.idleFramePeriodMs ?? 800) > 680
      ),
    [units]
  );
  const isAnyMonsterAttacking = useMemo(
    () =>
      Boolean(
        activeAction &&
          units.some(
            (u) =>
              u.key === activeAction.actorBattleUnitId &&
              u.lifeState === 'alive' &&
              Boolean(u.monsterConfig)
          )
      ),
    [activeAction, units]
  );

  const activeMonsterActionKey =
    isAnyMonsterAttacking && activeAction
      ? `${activeAction.actionId}:${activeAction.phase}`
      : null;
  const activeMonsterPhase =
    isAnyMonsterAttacking && activeAction ? activeAction.phase : null;

  const [agileIdleTick, setAgileIdleTick] = useState(0);
  const [heavyIdleTick, setHeavyIdleTick] = useState(0);
  const [monsterSubTickState, setMonsterSubTickState] = useState<{
    actionKey: string | null;
    step: number;
  }>({ actionKey: null, step: 0 });
  const monsterSubTick =
    monsterSubTickState.actionKey === activeMonsterActionKey
      ? monsterSubTickState.step
      : 0;

  useEffect(() => {
    if (!hasLivingAgileMonster || isPaused) return;
    const id = window.setInterval(() => setAgileIdleTick((t) => (t === 0 ? 1 : 0)), 620);
    return () => window.clearInterval(id);
  }, [hasLivingAgileMonster, isPaused]);

  useEffect(() => {
    if (!hasLivingHeavyMonster || isPaused) return;
    const id = window.setInterval(() => setHeavyIdleTick((t) => (t === 0 ? 1 : 0)), 850);
    return () => window.clearInterval(id);
  }, [hasLivingHeavyMonster, isPaused]);

  useEffect(() => {
    if (!activeMonsterActionKey) {
      setMonsterSubTickState((prev) =>
        prev.actionKey === null && prev.step === 0 ? prev : { actionKey: null, step: 0 }
      );
      return;
    }
    setMonsterSubTickState({ actionKey: activeMonsterActionKey, step: 0 });
    if (isPaused || (activeMonsterPhase !== 'windup' && activeMonsterPhase !== 'hit')) {
      return;
    }
    // Smooth speed-aware sub-step cadence (capped at 1.25× at ×2, independent of Quick Mode)
    // so Run A (03) -> Run B (04) -> Anticipation (05) and Impact (06) -> Follow-through (07) read cleanly.
    const speedFactor = battleSpeed === 2 ? 1.25 : 1;
    const maxStep = activeMonsterPhase === 'windup' ? 2 : 1;
    const stepMs =
      activeMonsterPhase === 'windup'
        ? Math.max(85, Math.round(160 / speedFactor))
        : Math.max(60, Math.round(90 / speedFactor));
    const id = window.setInterval(() => {
      setMonsterSubTickState((prev) => {
        if (prev.actionKey !== activeMonsterActionKey) {
          return { actionKey: activeMonsterActionKey, step: 0 };
        }
        if (prev.step >= maxStep) {
          return prev;
        }
        return { actionKey: activeMonsterActionKey, step: prev.step + 1 };
      });
    }, stepMs);
    return () => window.clearInterval(id);
  }, [activeMonsterActionKey, activeMonsterPhase, battleSpeed, isPaused]);

  const floorTopLeft = projectFloorPoint(floorRegion.leftX, floorRegion.topY, bgRect);
  const floorBottomRight = projectFloorPoint(floorRegion.rightX, floorRegion.bottomY, bgRect);

  const kuugaHitFlashKey = useMemo(() => {
    if (!kuugaPrototypeEnabled || !activeAction || activeAction.phase !== 'hit') {
      return null;
    }
    const actor = units.find(
      (u) => u.key === activeAction.actorBattleUnitId && u.side === 'PLAYER'
    );
    if (!actor?.riderId) return null;
    const cfg = getRiderSkillAnimationConfig(actor.riderId);
    if (!cfg) return null;
    const seq =
      getSkillAnimationSequenceBySkillId(actor.riderId, activeAction.skillId) ??
      cfg.sequences.basicAttack;
    const sample = resolveBattleFrameForPhase(seq, 'hit');
    return sample.impactFlash ? activeAction.actionId : null;
  }, [activeAction, kuugaPrototypeEnabled, units]);

  return (
    <>
      {/* Layer 3: Reusable Static Contact Shadows anchored directly under feet */}
      <div
        className="battle-layer battle-shadows-layer"
        style={{ zIndex: BATTLE_LAYER_Z_INDEX.contactShadows }}
        aria-hidden="true"
      >
        {units.map((unit) => {
          const isAirborneUlt =
            Boolean(
              unit.monsterConfig?.airborneUltimate &&
                unit.lifeState === 'alive' &&
                activeAction?.actorBattleUnitId === unit.key &&
                activeAction.phase === 'hit' &&
                (SKILL_BY_ID[activeAction.skillId] ?? getMonsterSkillById(activeAction.skillId))
                  ?.skillType === 'ULTIMATE_SKILL'
            );
          return (
            <span
              key={`shadow_${unit.key}`}
              className={`battle-contact-shadow ${
                unit.side === 'ENEMY' ? 'battle-contact-shadow-enemy' : ''
              }`}
              style={{
                left: `${unit.screenX}px`,
                top: `${unit.screenY}px`,
                width: `${unit.shadowWidthPx}px`,
                height: `${unit.shadowHeightPx}px`,
                ...(isAirborneUlt
                  ? {
                      transform: 'translate(-50%, -50%) scale(0.76, 0.72)',
                      opacity: 0.48,
                    }
                  : undefined),
              }}
            />
          );
        })}
      </div>

      {/* Layer 4: Depth-Sorted Character Sprites + Lightweight Attack/Hit Feedback */}
      <div
        className="battle-layer battle-formation-layer"
        style={{ zIndex: BATTLE_LAYER_Z_INDEX.characterSprites }}
        aria-label="Battlefield 3v3 formation"
      >
        {units.map((unit, idx) => {
          const isAttacker = activeAction?.actorBattleUnitId === unit.key;
          const isTargetHit =
            unit.lifeState === 'alive' &&
            activeAction?.phase === 'hit' &&
            (activeAction.targetBattleUnitId === unit.key ||
              (activeAction.damagePattern === 'aoe' &&
                (activeAction.lockedTargets?.targetIds.includes(unit.key) ?? false)) ||
              (activeAction.damagePattern === 'multi_target' &&
                (activeAction.lockedTargets?.targetIds.includes(unit.key) ?? false)));
          const burstModifier =
            activeAction?.damagePattern === 'aoe'
              ? 'is-aoe'
              : activeAction?.damagePattern === 'splash'
                ? 'is-splash'
                : activeAction?.damagePattern === 'multi_hit'
                  ? 'is-multi-hit'
                  : '';
          const activeSkillDef =
            isAttacker && activeAction
              ? SKILL_BY_ID[activeAction.skillId] ?? getMonsterSkillById(activeAction.skillId)
              : null;
          const activeSigSeq =
            isAttacker && unit.side === 'PLAYER' && unit.riderId && activeAction
              ? getSkillAnimationSequenceBySkillId(unit.riderId, activeAction.skillId)
              : null;
          const isSignatureCinematic = Boolean(
            activeSigSeq &&
              (activeSigSeq.cutsceneMode === 'mini' ||
                activeSigSeq.cutsceneMode === 'fullscreen')
          );
          const movementProfile: AttackMovementProfile | null =
            isAttacker && activeAction
              ? classifyAttackMovementProfile(activeSkillDef, {
                  isSignatureCinematic,
                  isRangedUnit: unit.monsterConfig?.attackRange === 'ranged',
                })
              : null;

          // Compute real pixel delta toward the intended target for MELEE_APPROACH attacks.
          // Formation anchor coordinates remain permanently untouched; only `.battle-unit-motion` translates.
          let attackDx = 0;
          let attackDy = 0;
          let windupDx = unit.side === 'PLAYER' ? -10 : 10;
          if (isAttacker && movementProfile === 'MELEE_APPROACH' && activeAction) {
            const targetUnit =
              units.find((u) => u.key === activeAction.targetBattleUnitId && isRenderUnitAlive(u)) ??
              units.find((u) => u.side !== unit.side && isRenderUnitAlive(u)) ??
              null;
            if (targetUnit) {
              const rawDx = targetUnit.screenX - unit.screenX;
              const rawDy = targetUnit.screenY - unit.screenY;
              const distance = Math.hypot(rawDx, rawDy);
              const contactSpacing = Math.round((unit.canvasPx + targetUnit.canvasPx) * 0.3);
              if (distance > contactSpacing) {
                const travelRatio = (distance - contactSpacing) / distance;
                attackDx = Math.round(rawDx * travelRatio);
                attackDy = Math.round(rawDy * travelRatio);
              } else {
                attackDx = Math.round(Math.sign(rawDx || (unit.side === 'PLAYER' ? 1 : -1)) * 18);
                attackDy = 0;
              }
              windupDx = Math.max(-22, Math.min(22, Math.round(-attackDx * 0.12)));
            } else {
              attackDx = unit.side === 'PLAYER' ? 34 : -34;
              attackDy = 0;
            }
          }

          const motionClass = isAttacker
            ? movementProfile === 'SIGNATURE_CINEMATIC'
              ? ''
              : movementProfile === 'SUPPORT_STATIONARY'
                ? activeAction.phase === 'hit'
                  ? 'battle-anim-support-cast'
                  : ''
                : movementProfile === 'RANGED_STATIONARY'
                  ? activeAction.phase === 'hit'
                    ? 'battle-anim-ranged-cast'
                    : ''
                  : activeAction.phase === 'windup'
                    ? 'battle-anim-windup'
                    : activeAction.phase === 'hit'
                      ? 'battle-anim-lunge'
                      : 'battle-anim-recovery'
            : isTargetHit
              ? 'battle-anim-hit'
              : '';
          const pausedClass = isPaused ? 'battle-anim-paused' : '';
          // Distance-aware ordinary melee movement timing (applied ONCE; max 1.25× at ×2, independent of Quick Mode).
          const travelDistancePx =
            movementProfile === 'MELEE_APPROACH' ? Math.hypot(attackDx, attackDy) : 0;
          const animDurationMs = isAttacker
            ? movementProfile === 'MELEE_APPROACH'
              ? activeAction.phase === 'windup'
                ? battleSpeed === 2
                  ? MOVEMENT_PRESENTATION_TIMING.anticipationMs2x
                  : MOVEMENT_PRESENTATION_TIMING.anticipationMs1x
                : activeAction.phase === 'hit'
                  ? resolveMovementDurationMs({
                      phase: 'approach',
                      distancePx: travelDistancePx,
                      battleSpeed,
                    })
                  : resolveMovementDurationMs({
                      phase: 'return',
                      distancePx: travelDistancePx,
                      battleSpeed,
                    })
              : activeAction.phase === 'windup'
                ? battleSpeed === 2
                  ? MOVEMENT_PRESENTATION_TIMING.anticipationMs2x
                  : MOVEMENT_PRESENTATION_TIMING.anticipationMs1x
                : activeAction.phase === 'hit'
                  ? battleSpeed === 2
                    ? MOVEMENT_PRESENTATION_TIMING.hitImpactHoldMs2x
                    : MOVEMENT_PRESENTATION_TIMING.hitImpactHoldMs1x
                  : Math.round(300 / (battleSpeed === 2 ? 1.25 : 1))
            : undefined;

          // Developer-only Kuuga Phase 04.9-P0 sprite sheet frame override (synchronized strictly to authoritative phase)
          const kuugaCfg =
            kuugaPrototypeEnabled && unit.side === 'PLAYER' && unit.riderId
              ? getRiderSkillAnimationConfig(unit.riderId)
              : null;
          const activeKuugaSeq =
            isAttacker && kuugaCfg && activeAction
              ? getSkillAnimationSequenceBySkillId(unit.riderId, activeAction.skillId) ??
                kuugaCfg.sequences.basicAttack
              : null;
          const kuugaBattleSample =
            activeKuugaSeq &&
            activeAction &&
            (activeAction.phase === 'windup' ||
              activeAction.phase === 'hit' ||
              activeAction.phase === 'recovery')
              ? resolveBattleFrameForPhase(activeKuugaSeq, activeAction.phase)
              : null;
          const kuugaSpriteOverride =
            kuugaCfg && kuugaBattleSample
              ? buildSpriteSheetFrameOverride(kuugaCfg.sheet, kuugaBattleSample.frameIndex)
              : null;
          const passiveAura = unitPassiveAuras?.[unit.key] ?? null;
          const activeAura: SkillAuraVfxKind = passiveAura
            ? 'ancient_warrior_gold'
            : kuugaBattleSample?.aura ?? 'none';
          const activeImpact: SkillImpactVfxKind = kuugaBattleSample?.impact ?? 'none';

          const motionStyle: CSSProperties | undefined =
            isAttacker && movementProfile === 'MELEE_APPROACH'
              ? ({
                  '--attack-dx': `${attackDx}px`,
                  '--attack-dy': `${attackDy}px`,
                  '--windup-dx': `${windupDx}px`,
                  ...(animDurationMs && !isPaused
                    ? { transitionDuration: `${animDurationMs}ms` }
                    : {}),
                } as CSSProperties)
              : animDurationMs && !isPaused
                ? { transitionDuration: `${animDurationMs}ms` }
                : isTargetHit && !isPaused
                  ? { animationDuration: `${Math.round(180 / battleSpeed)}ms` }
                  : undefined;

          const monsterActionType: 'basic' | 'active' | 'ultimate' | null =
            isAttacker && activeAction && unit.monsterConfig
              ? activeSkillDef?.skillType === 'ULTIMATE_SKILL'
                ? 'ultimate'
                : activeSkillDef?.skillType === 'ACTIVE_SKILL'
                  ? 'active'
                  : 'basic'
              : null;
          const monsterPhase: 'windup' | 'hit' | 'recovery' | null =
            isAttacker &&
            activeAction &&
            (activeAction.phase === 'windup' ||
              activeAction.phase === 'hit' ||
              activeAction.phase === 'recovery')
              ? activeAction.phase
              : null;
          const monsterSample: MonsterFrameSample | null = unit.monsterConfig
            ? resolveMonsterAnimationFrame(unit.monsterConfig, {
                lifeState: unit.lifeState === 'defeated' ? 'defeated' : 'alive',
                isAttacker,
                isTargetHit,
                actionType: monsterActionType,
                actionPhase: monsterPhase,
                idleTick:
                  unit.monsterConfig.idleFramePeriodMs > 680
                    ? heavyIdleTick
                    : agileIdleTick,
                subTick: monsterSubTick,
              })
            : null;
          return (
            <div
              key={unit.key}
              className={`battle-unit-anchor ${pausedClass}`}
              data-side={unit.side}
              data-slot-id={unit.slotId}
              data-role={unit.role}
              data-life-state={unit.lifeState}
              data-render-depth={unit.renderDepth}
              data-perspective-scale={unit.perspectiveScale}
              data-movement-profile={movementProfile ?? undefined}
              data-monster-unit={unit.monsterConfig ? 'true' : undefined}
              style={{
                left: `${unit.screenX}px`,
                top: `${unit.screenY}px`,
                zIndex: isAttacker ? units.length + 2 : idx + 1,
                width: `${unit.canvasPx}px`,
                height: `${unit.canvasPx}px`,
                transform: `translate(-${unit.anchorX * 100}%, -${unit.anchorY * 100}%)`,
              }}
            >
              <div
                className={`battle-unit-motion ${motionClass} ${pausedClass}`}
                style={motionStyle}
              >
                {passiveAura ? (
                  <AncientWarriorAura
                    key={`aura_${passiveAura.key}`}
                    mode="absorption"
                    durationMs={passiveAura.durationMs}
                    paused={isPaused}
                  />
                ) : activeAura !== 'none' ? (
                  <div className="vfx-ancient-warrior-aura" aria-hidden="true">
                    <PixelVfxCanvas
                      kind="golden_aura"
                      durationMs={420}
                      loop={true}
                      paused={isPaused}
                      tone={activeAura === 'red_gold_charge' ? 'crimson' : 'gold'}
                      intensity={activeAura === 'red_gold_charge' ? 1.0 : 0.82}
                      className="h-full w-full"
                    />
                  </div>
                ) : null}

                {kuugaBattleSample && kuugaBattleSample.groundRing !== 'none' && (
                  <CinematicGroundRing
                    key={`gring_${activeAction?.actionId ?? unit.key}_${kuugaBattleSample.groundRing}`}
                    kind={kuugaBattleSample.groundRing}
                    paused={isPaused}
                  />
                )}

                {kuugaCfg &&
                  kuugaBattleSample &&
                  activeAction?.phase === 'hit' &&
                  unit.side === 'PLAYER' &&
                  unit.riderId && (
                    <div
                      className="pointer-events-none absolute inset-0 z-0 opacity-40"
                      style={{
                        transform: `translate3d(${unit.facing === 'left' ? 14 : -14}px, 0, 0)`,
                        filter: 'drop-shadow(0 0 6px #FFC857) saturate(1.4)',
                      }}
                      aria-hidden="true"
                    >
                      <BattleSprite
                        riderId={unit.riderId}
                        formId={unit.formId ?? null}
                        animationState="idle"
                        facing={unit.facing}
                        baseSize={unit.canvasPx}
                        scale={1}
                        spriteSheetOverride={buildSpriteSheetFrameOverride(
                          kuugaCfg.sheet,
                          Math.max(1, kuugaBattleSample.frameIndex - 1)
                        )}
                      />
                    </div>
                  )}

                {unit.side === 'PLAYER' && unit.riderId ? (
                  <BattleSprite
                    riderId={unit.riderId}
                    formId={unit.formId ?? null}
                    animationState="idle"
                    facing={unit.facing}
                    baseSize={unit.canvasPx}
                    scale={1}
                    spriteSheetOverride={kuugaSpriteOverride}
                    className="battle-unit-sprite"
                  />
                ) : unit.monsterConfig && monsterSample && unit.enemy ? (
                  <AnimatedMonsterSprite
                    monsterConfig={unit.monsterConfig}
                    sample={monsterSample}
                    enemy={unit.enemy}
                    canvasPx={unit.canvasPx}
                    anchorX={unit.anchorX}
                    isPaused={isPaused}
                  />
                ) : unit.enemy ? (
                  <EnemyRiderSilhouette enemy={unit.enemy} canvasPx={unit.canvasPx} />
                ) : null}

                {kuugaBattleSample &&
                  (kuugaBattleSample.beltGlow ||
                    kuugaBattleSample.fistFlame ||
                    kuugaBattleSample.kickLegTrail) && (
                    <CinematicCharacterFocusFx
                      beltGlow={kuugaBattleSample.beltGlow}
                      fistFlame={kuugaBattleSample.fistFlame}
                      fistFlameMode={activeAction?.phase === 'windup' ? 'gather' : 'trail'}
                      kickLegTrail={kuugaBattleSample.kickLegTrail}
                      facing={unit.facing}
                      frameIndex={kuugaBattleSample.frameIndex}
                    />
                  )}

                {kuugaBattleSample?.landingDust && kuugaBattleSample.groundRing !== 'blast' && (
                  <CinematicGroundRing
                    key={`dust_${activeAction?.actionId ?? unit.key}`}
                    kind="blast"
                  />
                )}

                {activeImpact !== 'none' && activeAction && (
                  <CinematicImpactBurst
                    key={`kvfx_${activeAction.actionId}_${activeImpact}`}
                    kind={activeImpact}
                    facing={unit.facing}
                  />
                )}

                {passiveAura && (
                  <div
                    key={`passive_badge_${passiveAura.key}`}
                    className="kuuga-passive-stack-badge"
                    data-passive-stacks={passiveAura.stacks}
                  >
                    {passiveAura.label} {passiveAura.stacks}/{passiveAura.maxStacks}
                  </div>
                )}

                {isTargetHit && (
                  <svg
                    key={`impact_${activeAction.actionId}_${activeAction.appliedHitKeys?.length ?? 0}_${unit.key}`}
                    viewBox="0 0 64 64"
                    className={`battle-impact-burst ${burstModifier} ${pausedClass}`}
                    style={{ animationDuration: `${Math.round(180 / battleSpeed)}ms` }}
                    aria-hidden="true"
                  >
                    <polygon
                      points="32,4 37,25 58,20 40,32 56,48 35,40 30,60 25,40 6,46 22,32 8,16 27,25"
                      fill={
                        burstModifier === 'is-aoe'
                          ? '#FCA5A5'
                          : burstModifier === 'is-splash'
                            ? '#FDBA74'
                            : burstModifier === 'is-multi-hit'
                              ? '#67E8F9'
                              : '#FDE68A'
                      }
                      stroke="#08090D"
                      strokeWidth="2"
                    />
                    <circle cx="32" cy="32" r="7" fill="#FFFFFF" />
                  </svg>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {defeatBursts.length > 0 && (
        <div
          className="battle-layer battle-defeat-burst-layer"
          style={{ zIndex: BATTLE_LAYER_Z_INDEX.characterSprites + 1 }}
          aria-hidden="true"
        >
          {defeatBursts.map((burst) => (
            <div
              key={burst.id}
              className={`battle-defeat-burst ${isPaused ? 'battle-anim-paused' : ''}`}
              data-defeat-burst={burst.id}
              style={{
                left: `${burst.screenX}px`,
                top: `${burst.screenY}px`,
              }}
            >
              {DEFEAT_BURST_SHARDS.map((shard, idx) => (
                <span
                  key={idx}
                  className="battle-defeat-shard"
                  style={
                    {
                      left: `${Math.round((shard.x / 40) * burst.sizePx)}px`,
                      top: `${Math.round((shard.y / 40) * burst.sizePx)}px`,
                      width: `${shard.s}px`,
                      height: `${shard.s}px`,
                      backgroundColor: idx % 2 === 0 ? burst.color : '#FFFFFF',
                      '--burst-dx': `${shard.dx}px`,
                      '--burst-dy': `${shard.dy}px`,
                      animationDuration: `${burst.durationMs}ms`,
                      animationDelay: `${shard.d}ms`,
                    } as CSSProperties
                  }
                />
              ))}
            </div>
          ))}
        </div>
      )}

      {kuugaHitFlashKey && (
        <div
          key={`kflash_${kuugaHitFlashKey}`}
          className="cinematic-impact-flash"
          aria-hidden="true"
        />
      )}

      {/* Layer 5: Overhead HP Bars & Element Icons (always readable above sprites) */}
      <div
        className="battle-layer battle-overhead-layer"
        style={{ zIndex: BATTLE_LAYER_Z_INDEX.overheadHud }}
        aria-label="Character overhead health bars"
      >
        {units.map((unit) => {
          // Exact head-top clearance derived from measured sprite bounds & scale
          const visibleHeightAboveFoot = (unit.anchorY - unit.headTopY) * unit.canvasPx;
          const clearancePx = Math.max(6, Math.round(unit.canvasPx * 0.032));
          const hpBottomY = unit.screenY - visibleHeightAboveFoot - clearancePx;

          return (
            <div
              key={`hud_${unit.key}`}
              className={`battle-overhead-anchor ${isPaused ? 'battle-anim-paused' : ''}`}
              data-hud-slot={unit.slotId}
              style={{
                left: `${unit.screenX}px`,
                top: `${hpBottomY}px`,
                zIndex: Math.round(unit.renderDepth),
              }}
            >
              <CharacterOverheadHUD
                label={unit.label}
                side={unit.side}
                currentHP={unit.currentHP}
                maxHP={unit.maxHP}
                shieldAmount={unit.shieldAmount}
                hpPercent={unit.hpPercent}
                element={unit.element}
                buffs={unit.statuses?.filter((s) => s.category === 'BUFF' || s.category === 'SHIELD')}
                debuffs={unit.statuses?.filter((s) => s.category === 'DEBUFF' || s.category === 'CONTROL')}
                isTargeted={selectedSlotId === unit.slotId}
                isBoss={unit.isBoss}
              />
            </div>
          );
        })}
      </div>

      {/* Layer 5.5: Bounded Floating Combat Text (read-only from resolved DAMAGE_APPLIED events) */}
      {floatingTexts.length > 0 && (
        <div
          className="battle-layer battle-floating-text-layer"
          style={{ zIndex: BATTLE_LAYER_Z_INDEX.overheadHud + 2 }}
          aria-hidden="true"
        >
          {floatingTexts.map((item) => {
            const targetUnit =
              units.find((u) => u.key === item.targetBattleUnitId) ??
              lastUnitAnchorRef.current.get(item.targetBattleUnitId);
            if (!targetUnit) return null;
            const visibleHeightAboveFoot =
              (targetUnit.anchorY - targetUnit.headTopY) * targetUnit.canvasPx;
            const hitVerticalStep =
              typeof item.hitIndex === 'number' && item.hitIndex > 1
                ? (item.hitIndex - 1) * -14
                : 0;
            const baseY =
              targetUnit.screenY - visibleHeightAboveFoot * 0.72 + hitVerticalStep;
            const staggerX = ((item.offsetIndex % 3) - 1) * 18;
            const durationMs = Math.round(900 / battleSpeed);

            const kind = item.kind ?? 'damage';
            const kindClass =
              kind === 'heal'
                ? 'is-heal'
                : kind === 'dot'
                  ? 'is-dot'
                  : kind === 'shield'
                    ? 'is-shield'
                    : kind === 'shield_break'
                      ? 'is-shield-break'
                      : kind === 'death_prevention'
                        ? 'is-death-prevention'
                        : kind === 'revive'
                          ? 'is-revive'
                          : kind === 'status_buff'
                            ? 'is-status-buff'
                            : kind === 'status_debuff'
                              ? 'is-status-debuff'
                              : kind === 'status_control'
                                ? 'is-status-control'
                                : kind === 'resist' || kind === 'immune'
                                  ? 'is-status-resist'
                                  : kind === 'cleanse' || kind === 'dispel'
                                    ? 'is-status-cleanse'
                                    : kind === 'action_manip'
                                      ? 'is-action-manip'
                                      : kind === 'passive' || kind === 'passive_aura'
                                        ? 'is-passive'
                                        : kind === 'passive_stack'
                                          ? 'is-passive-stack'
                                          : kind === 'counterattack'
                                            ? 'is-counterattack'
                                            : kind === 'lifesteal'
                                              ? 'is-lifesteal'
                                              : kind === 'awakening'
                                                ? 'is-awakening'
                                                : '';
            const primaryText =
              kind === 'heal'
                ? `+${item.displayDamage}`
                : kind === 'shield'
                  ? `+${item.displayDamage}`
                  : kind === 'dot'
                    ? `-${item.displayDamage}`
                    : kind === 'shield_break'
                      ? 'BREAK'
                      : kind === 'death_prevention'
                        ? item.labelText ?? 'SAVED'
                        : kind === 'revive'
                          ? item.labelText ?? 'REVIVE'
                          : kind === 'status_buff' ||
                              kind === 'status_debuff' ||
                              kind === 'status_control' ||
                              kind === 'resist' ||
                              kind === 'immune' ||
                              kind === 'cleanse' ||
                              kind === 'dispel' ||
                              kind === 'action_manip' ||
                              kind === 'passive' ||
                              kind === 'passive_stack' ||
                              kind === 'passive_aura' ||
                              kind === 'counterattack' ||
                              kind === 'awakening'
                            ? item.labelText ?? ''
                            : kind === 'lifesteal'
                              ? `+${item.displayDamage}`
                              : String(item.displayDamage);

            return (
              <div
                key={item.eventId}
                className={`battle-fct-item ${kindClass} ${
                  item.isCritical ? 'is-critical' : ''
                } ${item.isBlocked ? 'is-blocked' : ''} ${
                  item.isTrueDamage ? 'is-true' : ''
                } ${item.isSplash ? 'is-splash' : ''} ${
                  isPaused ? 'battle-anim-paused' : ''
                }`}
                style={{
                  left: `${targetUnit.screenX + staggerX}px`,
                  top: `${baseY}px`,
                  animationDuration: `${durationMs}ms`,
                }}
                data-fct-event-id={item.eventId}
                data-fct-kind={kind}
                data-fct-crit={item.isCritical ? 'true' : undefined}
                data-fct-block={item.isBlocked ? 'true' : undefined}
                data-fct-true={item.isTrueDamage ? 'true' : undefined}
                data-fct-splash={item.isSplash ? 'true' : undefined}
                data-fct-attr={item.attributeRelationship}
              >
                {kind === 'damage' &&
                  (item.isTrueDamage ||
                    item.isCritical ||
                    item.isBlocked ||
                    item.isSplash ||
                    item.attributeRelationship === 'advantage' ||
                    item.attributeRelationship === 'disadvantage') && (
                    <div className="battle-fct-labels">
                      {item.isTrueDamage && (
                        <span className="battle-fct-tag is-true">TRUE</span>
                      )}
                      {item.isSplash && (
                        <span className="battle-fct-tag is-splash">SPLASH</span>
                      )}
                      {item.isCritical && (
                        <span className="battle-fct-tag is-critical">CRITICAL</span>
                      )}
                      {item.isBlocked && (
                        <span className="battle-fct-tag is-block">BLOCK</span>
                      )}
                      {item.attributeRelationship === 'advantage' && (
                        <span className="battle-fct-tag is-advantage">ADVANTAGE</span>
                      )}
                      {item.attributeRelationship === 'disadvantage' && (
                        <span className="battle-fct-tag is-weak">WEAK</span>
                      )}
                    </div>
                  )}
                {kind !== 'damage' &&
                  item.labelText &&
                  kind !== 'death_prevention' &&
                  kind !== 'revive' &&
                  kind !== 'status_buff' &&
                  kind !== 'status_debuff' &&
                  kind !== 'status_control' &&
                  kind !== 'resist' &&
                  kind !== 'immune' &&
                  kind !== 'cleanse' &&
                  kind !== 'dispel' &&
                  kind !== 'action_manip' &&
                  kind !== 'passive' &&
                  kind !== 'passive_stack' &&
                  kind !== 'passive_aura' &&
                  kind !== 'counterattack' &&
                  kind !== 'awakening' && (
                  <div className="battle-fct-labels">
                    <span className={`battle-fct-tag ${kindClass}`}>{item.labelText}</span>
                  </div>
                )}
                <span className="battle-fct-number">{primaryText}</span>
              </div>
            );
          })}
        </div>
      )}

      {/* Optional Developer-Only Visual Debug Overlay (strictly disabled by default) */}
      {debugMode && (
        <div
          className="battle-layer battle-debug-layer"
          style={{ zIndex: BATTLE_LAYER_Z_INDEX.debugOverlay }}
          aria-hidden="true"
        >
          {/* Valid battlefield floor region */}
          <div
            className="battle-debug-floor"
            style={{
              left: `${floorTopLeft.x}px`,
              top: `${floorTopLeft.y}px`,
              width: `${floorBottomRight.x - floorTopLeft.x}px`,
              height: `${floorBottomRight.y - floorTopLeft.y}px`,
            }}
          >
            <span className="battle-debug-tag">
              FLOOR ({floorRegion.leftX}..{floorRegion.rightX}, {floorRegion.topY}..{floorRegion.bottomY})
            </span>
          </div>

          {/* HUD Exclusion zone indicators */}
          <div className="battle-debug-hud-top">
            <span className="battle-debug-tag">TOP HUD ZONE</span>
          </div>
          <div className="battle-debug-hud-control">
            <span className="battle-debug-tag">BATTLE CONTROL ZONE</span>
          </div>

          {/* Per-unit bounding boxes, foot anchors, depth, and scale */}
          {units.map((unit) => (
            <div key={`dbg_${unit.key}`}>
              <div
                className="battle-debug-bbox"
                style={{
                  left: `${unit.screenX - unit.anchorX * unit.canvasPx}px`,
                  top: `${unit.screenY - unit.anchorY * unit.canvasPx}px`,
                  width: `${unit.canvasPx}px`,
                  height: `${unit.canvasPx}px`,
                }}
              />
              <div
                className="battle-debug-anchor"
                style={{
                  left: `${unit.screenX}px`,
                  top: `${unit.screenY}px`,
                }}
              >
                <span className="battle-debug-cross-h" />
                <span className="battle-debug-cross-v" />
                <span className="battle-debug-meta">
                  {unit.slotId} · ({unit.normX.toFixed(2)},{unit.normY.toFixed(2)}) · z{unit.renderDepth} · {Math.round(unit.perspectiveScale * 100)}%
                  {typeof unit.currentHP === 'number' && typeof unit.maxHP === 'number'
                    ? ` · ${unit.currentHP}/${unit.maxHP}`
                    : ''}
                  {typeof unit.remainingSeconds === 'number'
                    ? ` · ${unit.remainingSeconds.toFixed(2)}s`
                    : ''}
                  {unit.lifeState === 'defeated' ? ' · KO' : ''}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
});
