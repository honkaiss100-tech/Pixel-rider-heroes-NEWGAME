/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { memo, useEffect, useState } from 'react';
import {
  ATTRIBUTES,
  BATTLE_SPRITE_SCALE_POLICY,
  getRiderById,
  resolveRiderBattleSprite,
} from './riderDatabase';
import type {
  BattleAnimationState,
  BattleFacingDirection,
  BattleSpriteMetadata,
} from './riderDatabase';
import type { SpriteSheetFrameOverride } from './skillAnimation';

export type BattleSpriteLoadStatus = 'loading' | 'loaded' | 'missing' | 'error';

export interface BattleSpriteAssetReport {
  status: BattleSpriteLoadStatus;
  assetPath: string | null;
  naturalWidth: number | null;
  naturalHeight: number | null;
  metadata: BattleSpriteMetadata | null;
}

const warnedBattleSpriteKeys = new Set<string>();

function warnBattleSpriteAsset(
  riderId: string,
  formId: string | null,
  animationState: BattleAnimationState,
  assetPath: string | null,
  status: 'Missing' | 'Failed to Load'
): void {
  if (!import.meta.env.DEV) {
    return;
  }
  const key = `${riderId}|${formId ?? 'base'}|${animationState}|${assetPath ?? 'none'}|${status}`;
  if (warnedBattleSpriteKeys.has(key)) {
    return;
  }
  warnedBattleSpriteKeys.add(key);
  console.warn(
    `[Asset Warning]\nRider ID: ${riderId}\nForm ID: ${formId ?? 'base'}\nAsset Type: Battle ${animationState} Sprite\nExpected Asset: ${assetPath ?? 'Unassigned'}\nStatus: ${status}\nFallback: Default Battle Silhouette`
  );
}

export interface BattleSpriteProps {
  /** Stable Rider ID from RIDER_DATABASE (e.g. 'heisei_01_kuuga') */
  riderId: string;
  /** Optional Form ID compatible with Hybrid Form System */
  formId?: string | null;
  /** Animation state name (only 'idle' is implemented in Phase 03.4.2-B) */
  animationState?: BattleAnimationState;
  /** Optional facing direction; default is three-quarter right */
  facing?: BattleFacingDirection;
  /** Uniform integer-friendly display scale relative to baseSize (1 = 128px, 2 = 256px, 4 = 512px) */
  scale?: number;
  /** Logical base canvas size in CSS px (default 128 to match native reference) */
  baseSize?: number;
  /** Explicitly allow falling back to static 'idle' when requesting an unimplemented state */
  allowIdleFallback?: boolean;
  /** Developer-only debug overlay master flag (always false in normal gameplay) */
  debug?: boolean;
  /** Fine-grained debug overlays (only active when debug=true) */
  showCanvasBounds?: boolean;
  showContentBounds?: boolean;
  showAnchorMarker?: boolean;
  /** Optional className applied to outer wrapper */
  className?: string;
  /** Optional developer-only 4x4 sprite sheet frame override (Kuuga Phase 04.9-P0 prototype) */
  spriteSheetOverride?: SpriteSheetFrameOverride | null;
  /** Optional asset load telemetry callback for developer preview */
  onAssetReport?: (report: BattleSpriteAssetReport) => void;
}

/** Neutral pixel-art Rider silhouette displayed when a Battle Chibi sprite is unavailable */
function BattleSpriteFallback({
  accentColor,
  anchorX,
  anchorY,
}: {
  accentColor: string;
  anchorX: number;
  anchorY: number;
}) {
  // Positioned so feet rest on anchorY inside the 128x128 reference coordinate space
  const footY = Math.round(anchorY * 128);
  const centerX = Math.round(anchorX * 128);
  const topOffset = footY - 90;

  return (
    <svg
      viewBox="0 0 128 128"
      className="h-full w-full"
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      {/* Subtle twin antennae */}
      <rect x={centerX - 10} y={topOffset + 2} width="3" height="12" fill="#303642" />
      <rect x={centerX + 7} y={topOffset + 2} width="3" height="12" fill="#303642" />
      {/* Helmet */}
      <rect x={centerX - 16} y={topOffset + 12} width="32" height="24" fill="#222731" />
      <rect x={centerX - 14} y={topOffset + 36} width="28" height="4" fill="#181C24" />
      {/* Compound eyes faint hint */}
      <rect x={centerX - 12} y={topOffset + 20} width="10" height="8" fill={accentColor} opacity="0.35" />
      <rect x={centerX + 2} y={topOffset + 20} width="10" height="8" fill={accentColor} opacity="0.35" />
      {/* Torso & shoulders */}
      <rect x={centerX - 20} y={topOffset + 40} width="40" height="22" fill="#1C212B" />
      <rect x={centerX - 26} y={topOffset + 43} width="8" height="22" fill="#181C24" />
      <rect x={centerX + 18} y={topOffset + 43} width="8" height="22" fill="#181C24" />
      {/* Belt */}
      <rect x={centerX - 14} y={topOffset + 62} width="28" height="6" fill="#303642" />
      <rect x={centerX - 4} y={topOffset + 61} width="8" height="8" fill={accentColor} opacity="0.45" />
      {/* Legs & boots anchored on footY */}
      <rect x={centerX - 16} y={topOffset + 68} width="12" height="22" fill="#1A1F28" />
      <rect x={centerX + 4} y={topOffset + 68} width="12" height="22" fill="#1A1F28" />
      <rect x={centerX - 20} y={footY - 4} width="16" height="4" fill="#303642" />
      <rect x={centerX + 4} y={footY - 4} width="16" height="4" fill="#303642" />
    </svg>
  );
}

/**
 * Lightweight, static Battle Chibi sprite renderer (Phase 03.4.2-B).
 * Preserves aspect ratio, standardized anchor (0.5, 0.90625), and crisp pixel rendering.
 * Contains ZERO combat logic, timers, animations, or battle state machines.
 */
function BattleSpriteBase({
  riderId,
  formId = null,
  animationState = 'idle',
  facing = BATTLE_SPRITE_SCALE_POLICY.defaultFacing,
  scale = 1,
  baseSize = BATTLE_SPRITE_SCALE_POLICY.nativeReferenceWidth,
  allowIdleFallback = false,
  debug = false,
  showCanvasBounds = true,
  showContentBounds = true,
  showAnchorMarker = true,
  className = '',
  spriteSheetOverride = null,
  onAssetReport,
}: BattleSpriteProps) {
  const rider = getRiderById(riderId);
  const metadata = resolveRiderBattleSprite(riderId, formId, animationState, {
    allowIdleFallback,
  });
  const assetPath = spriteSheetOverride?.assetPath ?? metadata?.assetPath ?? null;

  const [loadState, setLoadState] = useState<{
    path: string | null;
    status: BattleSpriteLoadStatus;
    naturalWidth: number | null;
    naturalHeight: number | null;
  }>(() => ({
    path: assetPath,
    status: assetPath ? 'loading' : 'missing',
    naturalWidth: null,
    naturalHeight: null,
  }));

  useEffect(() => {
    if (!assetPath) {
      const next = {
        path: null,
        status: 'missing' as const,
        naturalWidth: null,
        naturalHeight: null,
      };
      setLoadState(next);
      warnBattleSpriteAsset(riderId, formId, animationState, null, 'Missing');
      onAssetReport?.({
        status: 'missing',
        assetPath: null,
        naturalWidth: null,
        naturalHeight: null,
        metadata: null,
      });
      return;
    }

    setLoadState((prev) =>
      prev.path === assetPath && (prev.status === 'loaded' || prev.status === 'error')
        ? prev
        : {
            path: assetPath,
            status: 'loading',
            naturalWidth: null,
            naturalHeight: null,
          }
    );
  }, [assetPath, metadata, onAssetReport, riderId, formId, animationState]);

  const effectiveStatus: BattleSpriteLoadStatus =
    !assetPath
      ? 'missing'
      : loadState.path === assetPath
        ? loadState.status
        : 'loading';

  const anchorX = metadata?.anchorX ?? BATTLE_SPRITE_SCALE_POLICY.anchorX;
  const anchorY = metadata?.anchorY ?? BATTLE_SPRITE_SCALE_POLICY.anchorY;
  const canvasPx = Math.round(baseSize * scale);
  const shouldMirror = facing === 'left';
  const accentColor = rider ? ATTRIBUTES[rider.attribute].color : '#9299A6';
  const isUnavailable = !assetPath || effectiveStatus === 'error';

  const contentRectStyle =
    metadata && metadata.width > 0 && metadata.height > 0
      ? {
          left: `${(metadata.contentBounds.x / metadata.width) * 100}%`,
          top: `${(metadata.contentBounds.y / metadata.height) * 100}%`,
          width: `${(metadata.contentBounds.width / metadata.width) * 100}%`,
          height: `${(metadata.contentBounds.height / metadata.height) * 100}%`,
        }
      : null;

  return (
    <div
      className={`relative shrink-0 select-none ${className}`}
      style={{
        width: `${canvasPx}px`,
        height: `${canvasPx}px`,
      }}
      data-rider-id={riderId}
      data-form-id={formId ?? undefined}
      data-animation-state={animationState}
      data-facing={facing}
    >
      {/* Sprite visual layer (mirrorable independently from debug labels) */}
      <div
        className="h-full w-full"
        style={shouldMirror ? { transform: 'scaleX(-1)' } : undefined}
      >
        {!isUnavailable && assetPath && spriteSheetOverride ? (
          (() => {
            const totalCells = spriteSheetOverride.columns * spriteSheetOverride.rows;
            const frameIdx = Math.max(1, Math.min(totalCells, Math.round(spriteSheetOverride.frameIndex))) - 1;
            const col = frameIdx % spriteSheetOverride.columns;
            const row = Math.floor(frameIdx / spriteSheetOverride.columns);
            const cellPx = canvasPx * spriteSheetOverride.renderScale;
            const footOffsetFromTopPx =
              (spriteSheetOverride.baselineY / spriteSheetOverride.frameHeight) * cellPx;
            const targetFootY = canvasPx * spriteSheetOverride.targetAnchorY;
            const targetMidX = canvasPx * anchorX;
            const leftPx = targetMidX - spriteSheetOverride.anchorX * cellPx;
            const topPx = targetFootY - footOffsetFromTopPx;

            return (
              <div
                className="pointer-events-none relative h-full w-full overflow-visible"
                data-sheet-frame={frameIdx + 1}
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
                    src={assetPath}
                    alt={rider ? `${rider.fullName} Frame ${frameIdx + 1}` : `${riderId} Frame ${frameIdx + 1}`}
                    draggable={false}
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onLoad={(e) => {
                      const img = e.currentTarget;
                      setLoadState({
                        path: assetPath,
                        status: 'loaded',
                        naturalWidth: img.naturalWidth,
                        naturalHeight: img.naturalHeight,
                      });
                      onAssetReport?.({
                        status: 'loaded',
                        assetPath,
                        naturalWidth: img.naturalWidth,
                        naturalHeight: img.naturalHeight,
                        metadata,
                      });
                    }}
                    onError={() => {
                      setLoadState({
                        path: assetPath,
                        status: 'error',
                        naturalWidth: null,
                        naturalHeight: null,
                      });
                      warnBattleSpriteAsset(riderId, formId, animationState, assetPath, 'Failed to Load');
                      onAssetReport?.({
                        status: 'error',
                        assetPath,
                        naturalWidth: null,
                        naturalHeight: null,
                        metadata,
                      });
                    }}
                    className="pixel-art block max-w-none select-none"
                    style={{
                      width: `${spriteSheetOverride.columns * 100}%`,
                      height: `${spriteSheetOverride.rows * 100}%`,
                      transform: `translate3d(-${(col / spriteSheetOverride.columns) * 100}%, -${(row / spriteSheetOverride.rows) * 100}%, 0)`,
                    }}
                  />
                </div>
              </div>
            );
          })()
        ) : !isUnavailable && assetPath ? (
          <img
            src={assetPath}
            alt={rider ? `${rider.fullName} — ${rider.baseForm} Battle Sprite` : riderId}
            width={metadata?.width ?? BATTLE_SPRITE_SCALE_POLICY.exportWidth}
            height={metadata?.height ?? BATTLE_SPRITE_SCALE_POLICY.exportHeight}
            draggable={false}
            decoding="async"
            referrerPolicy="no-referrer"
            onLoad={(e) => {
              const img = e.currentTarget;
              const next = {
                path: assetPath,
                status: 'loaded' as const,
                naturalWidth: img.naturalWidth,
                naturalHeight: img.naturalHeight,
              };
              setLoadState(next);
              onAssetReport?.({
                status: 'loaded',
                assetPath,
                naturalWidth: img.naturalWidth,
                naturalHeight: img.naturalHeight,
                metadata,
              });
            }}
            onError={() => {
              const next = {
                path: assetPath,
                status: 'error' as const,
                naturalWidth: null,
                naturalHeight: null,
              };
              setLoadState(next);
              warnBattleSpriteAsset(riderId, formId, animationState, assetPath, 'Failed to Load');
              onAssetReport?.({
                status: 'error',
                assetPath,
                naturalWidth: null,
                naturalHeight: null,
                metadata,
              });
            }}
            className="pixel-art block h-full w-full object-contain"
          />
        ) : (
          <BattleSpriteFallback
            accentColor={accentColor}
            anchorX={anchorX}
            anchorY={anchorY}
          />
        )}
      </div>

      {/* Developer-only debug overlays (strictly hidden unless debug=true) */}
      {debug && showCanvasBounds && (
        <div
          className="pointer-events-none absolute inset-0 border border-dashed border-[#45D9FF]/60"
          aria-hidden="true"
        />
      )}

      {debug && showContentBounds && contentRectStyle && !isUnavailable && (
        <div
          className="pointer-events-none absolute border border-[#22C55E]/75"
          style={
            shouldMirror
              ? {
                  ...contentRectStyle,
                  left: undefined,
                  right: contentRectStyle.left,
                }
              : contentRectStyle
          }
          aria-hidden="true"
        />
      )}

      {debug && showAnchorMarker && (
        <div
          className="pointer-events-none absolute"
          style={{
            left: `${anchorX * 100}%`,
            top: `${anchorY * 100}%`,
            transform: 'translate(-50%, -50%)',
          }}
          aria-hidden="true"
        >
          <span className="block h-3 w-px bg-[#D4B477]" />
          <span className="absolute top-1/2 left-1/2 block h-px w-3 -translate-x-1/2 -translate-y-1/2 bg-[#D4B477]" />
          <span className="absolute top-1/2 left-1/2 block h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 border border-[#0C0E12] bg-[#45D9FF]" />
        </div>
      )}

      {debug && isUnavailable && (
        <div className="pointer-events-none absolute inset-x-1 top-1 border border-[#EF4444]/80 bg-[#0C0E12]/90 px-1.5 py-1 text-[9px] leading-tight text-[#FCA5A5]">
          <div className="font-semibold">
            {effectiveStatus === 'error' ? 'LOAD ERROR' : 'MISSING SPRITE'}
          </div>
          <div className="truncate">{riderId}</div>
          {formId && <div className="truncate">{formId}</div>}
          <div className="truncate text-[#9299A6]">
            {assetPath ?? `state: ${animationState}`}
          </div>
        </div>
      )}
    </div>
  );
}

export const BattleSprite = memo(BattleSpriteBase);
export default BattleSprite;
