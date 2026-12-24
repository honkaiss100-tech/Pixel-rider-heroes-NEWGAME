/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState } from 'react';
import { ELEMENTS, RIDER_CLASSES } from './riderDatabase';
import type {
  ElementId,
  PlayerRiderRecord,
  RarityId,
  RiderClassId,
  RiderDefinition,
} from './riderDatabase';
import { RarityFrame } from './RarityFrame';

/** Original crisp 16x16 pixel art Element icons (zero emoji) */
export function PixelElementIcon({
  element,
  className = 'h-4 w-4',
}: {
  element: ElementId;
  className?: string;
}) {
  const color = ELEMENTS[element].color;
  switch (element) {
    case 'FIRE':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="7" y="1" width="2" height="2" fill="#FFF0B2" />
          <rect x="6" y="3" width="4" height="2" fill="#F97316" />
          <rect x="4" y="5" width="8" height="4" fill={color} />
          <rect x="3" y="7" width="10" height="5" fill={color} />
          <rect x="5" y="12" width="6" height="2" fill="#991B1B" />
          <rect x="6" y="8" width="4" height="4" fill="#FACC15" />
          <rect x="7" y="9" width="2" height="3" fill="#FFF0B2" />
        </svg>
      );
    case 'WATER':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="7" y="1" width="2" height="2" fill="#BFDBFE" />
          <rect x="6" y="3" width="4" height="2" fill="#60A5FA" />
          <rect x="4" y="5" width="8" height="4" fill={color} />
          <rect x="3" y="8" width="10" height="4" fill={color} />
          <rect x="5" y="12" width="6" height="2" fill="#1D4ED8" />
          <rect x="5" y="7" width="2" height="3" fill="#DBEAFE" />
        </svg>
      );
    case 'WIND':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="2" y="4" width="9" height="2" fill={color} />
          <rect x="10" y="2" width="3" height="2" fill="#86EFAC" />
          <rect x="12" y="3" width="2" height="2" fill={color} />
          <rect x="1" y="7" width="12" height="2" fill="#86EFAC" />
          <rect x="12" y="8" width="2" height="2" fill={color} />
          <rect x="3" y="10" width="8" height="2" fill={color} />
          <rect x="9" y="12" width="3" height="2" fill="#15803D" />
        </svg>
      );
    case 'LIGHT':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="7" y="1" width="2" height="3" fill="#FEF08A" />
          <rect x="7" y="12" width="2" height="3" fill={color} />
          <rect x="1" y="7" width="3" height="2" fill="#FEF08A" />
          <rect x="12" y="7" width="3" height="2" fill={color} />
          <rect x="3" y="3" width="2" height="2" fill={color} />
          <rect x="11" y="3" width="2" height="2" fill={color} />
          <rect x="3" y="11" width="2" height="2" fill={color} />
          <rect x="11" y="11" width="2" height="2" fill={color} />
          <rect x="5" y="5" width="6" height="6" fill={color} />
          <rect x="6" y="6" width="4" height="4" fill="#FEF9C3" />
        </svg>
      );
    case 'DARK':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="6" y="2" width="5" height="2" fill="#E9D5FF" />
          <rect x="4" y="4" width="4" height="2" fill={color} />
          <rect x="3" y="6" width="3" height="4" fill={color} />
          <rect x="4" y="10" width="4" height="2" fill="#7E22CE" />
          <rect x="6" y="12" width="5" height="2" fill="#7E22CE" />
          <rect x="10" y="11" width="3" height="2" fill={color} />
          <rect x="11" y="9" width="2" height="2" fill={color} />
          <rect x="10" y="3" width="2" height="2" fill="#E9D5FF" />
          <rect x="11" y="5" width="2" height="2" fill="#D8B4FE" />
        </svg>
      );
  }
}

/** Original crisp 16x16 pixel art Class icons (zero emoji) */
export function PixelClassIcon({
  riderClass,
  className = 'h-3.5 w-3.5',
}: {
  riderClass: RiderClassId;
  className?: string;
}) {
  switch (riderClass) {
    case 'DPS':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="11" y="2" width="3" height="3" fill="#FCA5A5" />
          <rect x="9" y="4" width="3" height="3" fill="#EF4444" />
          <rect x="7" y="6" width="3" height="3" fill="#E8E9ED" />
          <rect x="5" y="8" width="3" height="3" fill="#9299A6" />
          <rect x="3" y="10" width="3" height="3" fill="#D4B477" />
          <rect x="2" y="12" width="2" height="2" fill="#D4B477" />
          <rect x="3" y="8" width="2" height="2" fill="#D4B477" />
          <rect x="6" y="11" width="2" height="2" fill="#D4B477" />
        </svg>
      );
    case 'TANK':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="3" y="2" width="10" height="2" fill="#93C5FD" />
          <rect x="2" y="4" width="12" height="5" fill="#60A5FA" />
          <rect x="3" y="9" width="10" height="2" fill="#3B82F6" />
          <rect x="5" y="11" width="6" height="2" fill="#2563EB" />
          <rect x="7" y="13" width="2" height="2" fill="#1D4ED8" />
          <rect x="7" y="4" width="2" height="7" fill="#E8E9ED" />
        </svg>
      );
    case 'SUPPORT':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="6" y="2" width="4" height="12" fill="#4ADE80" />
          <rect x="2" y="6" width="12" height="4" fill="#4ADE80" />
          <rect x="7" y="3" width="2" height="10" fill="#DCFCE7" />
          <rect x="3" y="7" width="10" height="2" fill="#DCFCE7" />
        </svg>
      );
  }
}

export function PixelLockIcon({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 12 12" className={className} shapeRendering="crispEdges" aria-hidden="true">
      <rect x="4" y="1" width="4" height="1" fill="#C7D5E5" />
      <rect x="3" y="2" width="1" height="3" fill="#C7D5E5" />
      <rect x="8" y="2" width="1" height="3" fill="#C7D5E5" />
      <rect x="2" y="5" width="8" height="6" fill="#303642" />
      <rect x="2" y="5" width="8" height="1" fill="#9299A6" />
      <rect x="5" y="7" width="2" height="2" fill="#D4B477" />
    </svg>
  );
}

/** Neutral pixel-art Rider silhouette shown strictly when a Rider's portrait is missing */
function NeutralRiderSilhouette({ elementColor }: { elementColor: string }) {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-b from-[#1A202B] via-[#12161E] to-[#0C0E12] px-2 pt-3 pb-7">
      <svg
        viewBox="0 0 40 48"
        className="h-[62%] w-auto max-w-[78%] opacity-85"
        shapeRendering="crispEdges"
        aria-hidden="true"
      >
        {/* Subtle twin antenna crest */}
        <rect x="13" y="3" width="2" height="6" fill="#3A4354" />
        <rect x="15" y="7" width="2" height="4" fill="#3A4354" />
        <rect x="25" y="3" width="2" height="6" fill="#3A4354" />
        <rect x="23" y="7" width="2" height="4" fill="#3A4354" />
        {/* Helmet silhouette */}
        <rect x="14" y="9" width="12" height="3" fill="#2A313E" />
        <rect x="11" y="12" width="18" height="12" fill="#222731" />
        <rect x="12" y="24" width="16" height="4" fill="#181C24" />
        {/* Visor / compound eyes faint element accent */}
        <rect x="13" y="15" width="5" height="5" fill={elementColor} opacity="0.5" />
        <rect x="22" y="15" width="5" height="5" fill={elementColor} opacity="0.5" />
        <rect x="14" y="16" width="2" height="2" fill="#E8E9ED" opacity="0.28" />
        <rect x="23" y="16" width="2" height="2" fill="#E8E9ED" opacity="0.28" />
        {/* Shoulders & chest plate */}
        <rect x="15" y="28" width="10" height="3" fill="#1E232D" />
        <rect x="7" y="31" width="26" height="6" fill="#222731" />
        <rect x="5" y="33" width="5" height="10" fill="#1A1F28" />
        <rect x="30" y="33" width="5" height="10" fill="#1A1F28" />
        <rect x="11" y="37" width="18" height="9" fill="#161A22" />
        <rect x="18" y="33" width="4" height="5" fill={elementColor} opacity="0.28" />
      </svg>
      <span className="mt-1 text-[9px] font-medium tracking-[0.08em] text-[#9299A6]/80">
        NO ART
      </span>
    </div>
  );
}

export interface RiderCardProps {
  rider: RiderDefinition;
  playerRecord?: PlayerRiderRecord;
  /** Effective rarity shown (real Rider rarity, or separate dev preview tier if enabled) */
  displayRarity: RarityId | null;
  isPreviewRarity?: boolean;
  selected?: boolean;
  animated?: boolean;
  reducedMotion?: boolean;
  isVisible?: boolean;
  onSelect: (riderId: string) => void;
}

/**
 * Reusable 2:3 Rider Portrait Card with exact 9-layer visual stack:
 *  01 Card Background
 *  02 Rider Portrait (lazy-loaded, non-chibi, neutral silhouette fallback)
 *  03 Rarity Frame (shared RarityFrame component)
 *  04 Subtle Rarity Effects (compositor-only, inside RarityFrame)
 *  05 Element Icon (top-left)
 *  06 Class Icon (top-right)
 *  07 Ownership Lock & Selection Reticle
 *  08 Rider Name & Actual Level (owned only)
 *  09 Rarity Emblem (inside RarityFrame bottom crest)
 */
export function RiderCard({
  rider,
  playerRecord,
  displayRarity,
  isPreviewRarity = false,
  selected = false,
  animated = true,
  reducedMotion = false,
  isVisible = true,
  onSelect,
}: RiderCardProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const isOwned = playerRecord?.ownershipStatus === 'OWNED';
  const actualLevel = isOwned && playerRecord ? playerRecord.level : null;
  const elementMeta = ELEMENTS[rider.element];
  const classMeta = RIDER_CLASSES[rider.class];

  // Use dedicated collection portrait first, falling back to fullArt for Kuuga; never cross-Rider fallback
  const portraitSrc = rider.assets.portrait ?? rider.assets.fullArt;
  const hasPortrait = Boolean(portraitSrc) && !imgFailed;

  return (
    <button
      type="button"
      data-rider-id={rider.id}
      onClick={() => onSelect(rider.id)}
      aria-pressed={selected}
      aria-label={`${rider.fullName}, ${elementMeta.displayName}, ${classMeta.displayName}, ${
        displayRarity ?? 'Rarity unassigned'
      }, ${isOwned ? `Owned, Level ${actualLevel}` : 'Unowned'}`}
      className="rider-card-btn group relative block w-full cursor-pointer text-left focus:outline-none"
    >
      <div className="rider-card-aspect">
        <RarityFrame
          rarity={displayRarity}
          size="full"
          animated={animated}
          selected={selected}
          owned={isOwned}
          reducedMotion={reducedMotion}
          isVisible={isVisible}
          className="h-full w-full"
        >
          {/* Layer 01: Dark metallic card background with faint element tint */}
          <div
            className="rider-card-bg"
            style={{
              backgroundImage: `radial-gradient(ellipse 90% 65% at 50% 24%, ${elementMeta.color}22 0%, transparent 72%)`,
            }}
            aria-hidden="true"
          />

          {/* Layer 02: Non-chibi Rider Portrait (lazy loaded, preserves aspect ratio) */}
          <div className={`rider-card-portrait ${!isOwned ? 'rider-card-portrait-unowned' : ''}`}>
            {hasPortrait && portraitSrc ? (
              <img
                src={portraitSrc}
                alt={rider.fullName}
                loading="lazy"
                decoding="async"
                draggable={false}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="pixel-art block h-full w-full object-contain object-bottom pt-1.5"
              />
            ) : (
              <NeutralRiderSilhouette elementColor={elementMeta.color} />
            )}
          </div>

          {/* Contrast scrim behind bottom name & level */}
          <div className="rider-card-scrim" aria-hidden="true" />

          {/* Layer 05: Top-left Element Icon (secondary accent) */}
          <span
            className="rider-card-icon-badge rider-card-icon-left"
            title={elementMeta.displayName}
            style={{ borderColor: `${elementMeta.color}AA` }}
          >
            <PixelElementIcon element={rider.element} className="h-3.5 w-3.5" />
          </span>

          {/* Layer 06: Top-right Class Icon */}
          <span
            className="rider-card-icon-badge rider-card-icon-right"
            title={classMeta.displayName}
          >
            <PixelClassIcon riderClass={rider.class} className="h-3.5 w-3.5" />
          </span>

          {/* Layer 07: Compact lock indicator for unowned Riders */}
          {!isOwned && (
            <span
              className="rider-card-lock-badge"
              aria-hidden="true"
              title="Unowned"
            >
              <PixelLockIcon className="h-3 w-3" />
            </span>
          )}

          {/* Optional unobtrusive marker when viewing sample preview rarity */}
          {isPreviewRarity && displayRarity && (
            <span className="rider-card-preview-dot" aria-hidden="true" title="Preview tier" />
          )}

          {/* Layer 08: Rider Name & actual Level (only shown if owned) */}
          <div className="rider-card-footer">
            <div className="flex items-end justify-between gap-1">
              {actualLevel !== null ? (
                <span className="rider-card-level font-pixel tabular-nums">
                  <span className="text-[7px] text-[#D4B477]">LV</span>
                  {actualLevel}
                </span>
              ) : (
                <span className="text-[8px] font-medium tracking-wider text-[#9299A6]/85">
                  LOCKED
                </span>
              )}
              <span className="truncate text-[10px] font-semibold leading-tight tracking-wide text-[#E8E9ED] sm:text-[11px]">
                {rider.name}
              </span>
            </div>
          </div>
        </RarityFrame>
      </div>
    </button>
  );
}
