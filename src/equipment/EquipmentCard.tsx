/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { memo, useEffect, useState } from 'react';
import { RarityFrame } from '../RarityFrame';
import { PixelLockIcon } from '../RiderCard';
import { RIDER_BY_ID } from '../riderDatabase';
import {
  resolveEquipmentIconAsset,
  resolveEquipmentSetEmblemAsset,
  warnEquipmentAssetLoadFailureOnce,
} from '../assets/dungeonAssetRegistry';
import { DungeonSetEmblem } from '../modes/DungeonSetEmblem';
import type {
  EquipmentInstance,
  EquipmentSetId,
  EquipmentSlot,
} from '../progression/equipmentDatabase';
import type { Language } from '../i18n';
import { getLocalizedSetName } from './equipmentI18n';

/** Crisp pixel-art slot glyphs used as fallback when equipment artwork is missing/unavailable. */
export const EquipmentSlotGlyph = memo(function EquipmentSlotGlyph({
  slot,
  className = 'h-7 w-7',
  color = '#D4B477',
}: {
  slot: EquipmentSlot;
  className?: string;
  color?: string;
}) {
  switch (slot) {
    case 'weapon':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="11" y="1" width="3" height="3" fill="#E8E9ED" />
          <rect x="9" y="3" width="3" height="3" fill="#BFC7D8" />
          <rect x="7" y="5" width="3" height="3" fill="#9299A6" />
          <rect x="5" y="7" width="3" height="3" fill="#BFC7D8" />
          <rect x="3" y="8" width="5" height="2" fill={color} />
          <rect x="6" y="10" width="2" height="2" fill={color} />
          <rect x="2" y="11" width="3" height="3" fill="#76511F" />
          <rect x="1" y="13" width="2" height="2" fill={color} />
        </svg>
      );
    case 'armor':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="4" y="2" width="3" height="2" fill={color} />
          <rect x="9" y="2" width="3" height="2" fill={color} />
          <rect x="2" y="4" width="12" height="4" fill="#9299A6" />
          <rect x="4" y="4" width="8" height="2" fill="#E8E9ED" />
          <rect x="4" y="8" width="8" height="5" fill="#647084" />
          <rect x="6" y="7" width="4" height="3" fill={color} />
          <rect x="5" y="13" width="6" height="1" fill="#303642" />
        </svg>
      );
    case 'accessory':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="6" y="2" width="4" height="3" fill={color} />
          <rect x="7" y="3" width="2" height="2" fill="#FFF0B2" />
          <rect x="4" y="5" width="8" height="2" fill="#9299A6" />
          <rect x="3" y="7" width="2" height="5" fill="#BFC7D8" />
          <rect x="11" y="7" width="2" height="5" fill="#BFC7D8" />
          <rect x="5" y="12" width="6" height="2" fill="#9299A6" />
          <rect x="6" y="8" width="4" height="2" fill={color} />
        </svg>
      );
    case 'boots':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="4" y="2" width="5" height="6" fill="#9299A6" />
          <rect x="4" y="2" width="5" height="2" fill={color} />
          <rect x="3" y="8" width="7" height="3" fill="#647084" />
          <rect x="3" y="11" width="10" height="3" fill="#303642" />
          <rect x="10" y="10" width="3" height="2" fill="#9299A6" />
          <rect x="3" y="13" width="10" height="1" fill={color} />
        </svg>
      );
    case 'exclusive':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="6" y="2" width="4" height="2" fill="#647084" />
          <rect x="4" y="4" width="8" height="2" fill="#525C6E" />
          <rect x="2" y="6" width="12" height="4" fill="#303642" />
          <rect x="4" y="10" width="8" height="2" fill="#525C6E" />
          <rect x="6" y="12" width="4" height="2" fill="#647084" />
          <rect x="6" y="6" width="4" height="4" fill="#181C24" />
          <rect x="7" y="7" width="2" height="2" fill="#9299A6" />
        </svg>
      );
  }
});

/**
 * Lazy-loading Equipment icon resolved strictly by canonical `(setId, slot)`.
 * Falls back cleanly to shared stepped-pixel `EquipmentSlotGlyph` until batch artwork is imported.
 */
export const EquipmentArtwork = memo(function EquipmentArtwork({
  setId,
  slot,
  alt = '',
  className = 'h-10 w-10',
}: {
  definitionId?: string;
  setId?: EquipmentSetId | null;
  slot: EquipmentSlot;
  alt?: string;
  className?: string;
}) {
  const resolved = resolveEquipmentIconAsset(setId, slot);
  const src = resolved.isAvailable ? resolved.src : null;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <span
        className="inline-flex items-center justify-center"
        data-asset-id={resolved.assetId ?? ''}
        data-asset-status="fallback"
      >
        <EquipmentSlotGlyph slot={resolved.fallbackSlot} className={className} />
      </span>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      draggable={false}
      referrerPolicy="no-referrer"
      onError={() => {
        setFailed(true);
        warnEquipmentAssetLoadFailureOnce(resolved.assetId, src);
      }}
      data-asset-id={resolved.assetId ?? ''}
      data-asset-status="loaded"
      className={`${className} pixel-art object-contain select-none`}
    />
  );
});

/**
 * Shared Equipment Set Emblem resolved strictly by canonical `setId`.
 * Uses one emblem per set regardless of rarity or active/inactive/2pc/4pc state.
 * Falls back cleanly to existing `DungeonSetEmblem` SVG until emblem sheet H8-E1 is imported.
 */
export const EquipmentSetEmblem = memo(function EquipmentSetEmblem({
  setId,
  alt = '',
  className = 'h-4 w-4 shrink-0',
}: {
  setId: EquipmentSetId;
  alt?: string;
  className?: string;
}) {
  const resolved = resolveEquipmentSetEmblemAsset(setId);
  const src = resolved.isAvailable ? resolved.src : null;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed || !resolved.setId) {
    return (
      <span
        className="inline-flex shrink-0 items-center justify-center"
        data-emblem-asset-id={resolved.assetId ?? ''}
        data-asset-status="fallback"
      >
        <DungeonSetEmblem setId={setId} className={className} />
      </span>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      draggable={false}
      referrerPolicy="no-referrer"
      onError={() => {
        setFailed(true);
        warnEquipmentAssetLoadFailureOnce(resolved.assetId, src);
      }}
      data-emblem-asset-id={resolved.assetId ?? ''}
      data-asset-status="loaded"
      className={`${className} pixel-art object-contain select-none`}
    />
  );
});

/**
 * Renders one gold dot per recorded Initial, Unlock, or Upgrade Roll.
 * Never fabricates dots for missing legacy roll history.
 */
export const SubStatRollDots = memo(function SubStatRollDots({
  rollCount,
  hasHistory,
}: {
  rollCount: number;
  hasHistory: boolean;
}) {
  if (!hasHistory) {
    return (
      <span
        className="text-[9px] text-[#9299A6]/80"
        title="Roll history unavailable"
        data-roll-history="incomplete"
      >
        ?
      </span>
    );
  }
  const safeCount = Math.max(0, Math.min(6, Math.floor(rollCount)));
  return (
    <span
      className="inline-flex items-center gap-[2px]"
      aria-label={`${safeCount} roll${safeCount === 1 ? '' : 's'}`}
      data-roll-dots={safeCount}
    >
      {Array.from({ length: safeCount }).map((_, idx) => (
        <span
          key={idx}
          className="inline-block h-[5px] w-[5px] border border-[#76511F] bg-[#D4B477]"
        />
      ))}
    </span>
  );
});

export interface EquipmentCardProps {
  instance: EquipmentInstance;
  equippedRiderId: string | null;
  selected: boolean;
  multiSelectMode: boolean;
  checked: boolean;
  lang: Language;
  onSelect: (instanceId: string) => void;
  onToggleCheck?: (instanceId: string) => void;
}

/**
 * Shared Equipment Inventory Card displaying ONLY approved Phase F fields:
 *  - Rarity frame and label
 *  - Equipment icon
 *  - Enhancement level
 *  - Set icon / name
 *  - Lock status
 *  - Equipped Rider indicator
 */
export const EquipmentCard = memo(function EquipmentCard({
  instance,
  equippedRiderId,
  selected,
  multiSelectMode,
  checked,
  lang,
  onSelect,
  onToggleCheck,
}: EquipmentCardProps) {
  const rider = equippedRiderId ? RIDER_BY_ID[equippedRiderId] : null;
  const setName = getLocalizedSetName(instance.setId, lang);

  const handleClick = () => {
    if (multiSelectMode && onToggleCheck) {
      onToggleCheck(instance.instanceId);
    } else {
      onSelect(instance.instanceId);
    }
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      data-equipment-card={instance.instanceId}
      aria-pressed={multiSelectMode ? checked : selected}
      className="group relative flex h-full w-full cursor-pointer flex-col text-left focus-visible:outline-2 focus-visible:outline-[#D4B477]"
    >
      <RarityFrame
        rarity={instance.rarity}
        size="static"
        animated={false}
        selected={selected || checked}
        className="h-full w-full"
      >
        <div className="relative flex h-full w-full flex-col justify-between bg-[#12161D] p-1.5">
          {/* Top row: Enhancement level + Lock / Multi-select checkbox */}
          <div className="flex items-start justify-between gap-1">
            <span className="text-[10px] font-bold leading-none text-[#E8E9ED] tabular-nums">
              +{instance.enhancementLevel}
            </span>
            <div className="flex items-center gap-1">
              {instance.locked && (
                <span
                  className="text-[#D4B477]"
                  aria-label="Locked"
                  title="Locked"
                >
                  <PixelLockIcon className="h-3 w-3" />
                </span>
              )}
              {multiSelectMode && (
                <span
                  className={`inline-flex h-3.5 w-3.5 items-center justify-center border text-[9px] font-bold leading-none ${
                    checked
                      ? 'border-[#D4B477] bg-[#D4B477] text-[#0C0E12]'
                      : 'border-[#525C6E] bg-[#0C0E12] text-transparent'
                  }`}
                  aria-hidden="true"
                >
                  ✓
                </span>
              )}
            </div>
          </div>

          {/* Center: Equipment Icon */}
          <div className="flex flex-1 items-center justify-center py-0.5">
            <EquipmentArtwork
              setId={instance.setId}
              definitionId={instance.definitionId}
              slot={instance.slot}
              className="h-9 w-9 sm:h-10 sm:w-10"
            />
          </div>

          {/* Bottom row: Set emblem + name + Equipped Rider indicator */}
          <div className="space-y-0.5 pb-3">
            <div className="flex items-center justify-center gap-1 text-[9px] font-medium leading-tight text-[#D4B477]">
              <EquipmentSetEmblem setId={instance.setId} className="h-3 w-3 shrink-0" />
              <span className="truncate">{setName}</span>
            </div>
            {rider && (
              <div className="truncate text-center text-[8px] leading-tight text-[#E8E9ED]/90">
                {rider.name}
              </div>
            )}
          </div>
        </div>
      </RarityFrame>
    </button>
  );
});
