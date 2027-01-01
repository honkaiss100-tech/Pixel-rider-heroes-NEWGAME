/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { memo, useEffect, useState } from 'react';
import { ITEM_BY_ID } from './progression/itemDatabase';
import type { ItemDefinition } from './progression/itemDatabase';
import { DynamicRiderCard } from './DynamicRiderCard';

export interface ProgressionItemIconProps {
  itemId: string;
  className?: string;
  alt?: string;
  title?: string;
  /** When true, exposes native tooltip with item name and description if title is omitted. */
  showTooltip?: boolean;
  loading?: 'eager' | 'lazy';
}

/** Crisp pixel-aligned SVG fallback strictly for image load error resilience. */
const ProgressionItemFallbackSvg = memo(function ProgressionItemFallbackSvg({
  def,
  className,
}: {
  def?: ItemDefinition;
  className: string;
}) {
  const color = def?.color ?? '#9299A6';
  const accent = def?.accentColor ?? '#E8E9ED';

  switch (def?.iconKey) {
    case 'gold':
      return (
        <svg viewBox="0 0 12 12" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="3" y="1" width="6" height="10" fill={color} />
          <rect x="1" y="3" width="10" height="6" fill={color} />
          <rect x="4" y="3" width="4" height="6" fill="#8C6726" />
          <rect x="5" y="4" width="2" height="4" fill={accent} />
        </svg>
      );

    case 'memory_basic':
    case 'memory_advanced':
    case 'memory_premium':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="2" y="1" width="12" height="14" fill="#0C0E12" />
          <rect x="3" y="2" width="10" height="12" fill="#222731" />
          <rect x="3" y="2" width="10" height="2" fill={color} />
          <rect x="4" y="13" width="2" height="1" fill="#D4B477" />
          <rect x="7" y="13" width="2" height="1" fill="#D4B477" />
          <rect x="10" y="13" width="2" height="1" fill="#D4B477" />
          <rect x="5" y="5" width="6" height="6" fill={color} />
          <rect x="6" y="6" width="2" height="2" fill={accent} />
          {def.iconKey === 'memory_advanced' && (
            <rect x="9" y="9" width="1" height="1" fill={accent} />
          )}
          {def.iconKey === 'memory_premium' && (
            <>
              <rect x="9" y="5" width="1" height="1" fill="#FFFFFF" />
              <rect x="6" y="9" width="4" height="1" fill={accent} />
            </>
          )}
        </svg>
      );

    case 'rider_core':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="5" y="1" width="6" height="14" fill="#0C0E12" />
          <rect x="1" y="5" width="14" height="6" fill="#0C0E12" />
          <rect x="3" y="3" width="10" height="10" fill="#222731" />
          <rect x="6" y="2" width="4" height="12" fill={color} />
          <rect x="2" y="6" width="12" height="4" fill={color} />
          <rect x="4" y="4" width="8" height="8" fill="#8C6726" />
          <rect x="5" y="5" width="6" height="6" fill={color} />
          <rect x="6" y="6" width="4" height="4" fill={accent} />
        </svg>
      );

    case 'crystal':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="6" y="1" width="4" height="2" fill={accent} />
          <rect x="4" y="3" width="8" height="3" fill={color} />
          <rect x="3" y="6" width="10" height="4" fill={color} />
          <rect x="4" y="10" width="8" height="3" fill={color} />
          <rect x="6" y="13" width="4" height="2" fill="#0C0E12" />
          <rect x="6" y="12" width="4" height="2" fill={color} />
          <rect x="5" y="4" width="2" height="5" fill={accent} />
          <rect x="9" y="7" width="2" height="4" fill="#0C0E12" opacity="0.35" />
          <rect x="7" y="13" width="2" height="1" fill="#0C0E12" opacity="0.55" />
        </svg>
      );

    case 'evolution_core_sr':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="4" y="1" width="8" height="14" fill="#0C0E12" />
          <rect x="1" y="4" width="14" height="8" fill="#0C0E12" />
          <rect x="2" y="5" width="12" height="6" fill="#BFC7D8" />
          <rect x="5" y="2" width="6" height="12" fill="#BFC7D8" />
          <rect x="3" y="3" width="10" height="10" fill="#6D3FA5" />
          <rect x="4" y="4" width="8" height="8" fill="#2C1B47" />
          <rect x="5" y="5" width="6" height="6" fill="#9967D5" />
          <rect x="6" y="6" width="4" height="4" fill="#DCC9FF" />
          <rect x="6" y="6" width="2" height="2" fill="#F5E7FF" />
          <rect x="7" y="1" width="2" height="2" fill="#DCC9FF" />
          <rect x="7" y="13" width="2" height="2" fill="#6D3FA5" />
        </svg>
      );

    case 'evolution_core_ssr':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="4" y="1" width="8" height="14" fill="#0C0E12" />
          <rect x="1" y="4" width="14" height="8" fill="#0C0E12" />
          <rect x="5" y="2" width="6" height="12" fill="#F0BE59" />
          <rect x="2" y="5" width="12" height="6" fill="#F0BE59" />
          <rect x="3" y="3" width="10" height="10" fill="#76511F" />
          <rect x="4" y="4" width="8" height="8" fill="#442D0F" />
          <rect x="5" y="5" width="6" height="6" fill="#D4A43F" />
          <rect x="6" y="6" width="4" height="4" fill="#FFF0B2" />
          <rect x="6" y="6" width="2" height="2" fill="#FFFFFF" />
          <rect x="7" y="1" width="2" height="2" fill="#FFF0B2" />
          <rect x="7" y="13" width="2" height="2" fill="#D4A43F" />
          <rect x="1" y="7" width="2" height="2" fill="#FFF0B2" />
          <rect x="13" y="7" width="2" height="2" fill="#FFF0B2" />
        </svg>
      );

    case 'evolution_core_ur':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="4" y="1" width="8" height="14" fill="#0C0E12" />
          <rect x="1" y="4" width="14" height="8" fill="#0C0E12" />
          <rect x="5" y="2" width="6" height="12" fill="#EBC16B" />
          <rect x="2" y="5" width="12" height="6" fill="#EBC16B" />
          <rect x="3" y="3" width="10" height="10" fill="#1E060B" />
          <rect x="4" y="4" width="8" height="8" fill="#5C0D1B" />
          <rect x="5" y="5" width="6" height="6" fill="#B91C32" />
          <rect x="6" y="6" width="4" height="4" fill="#EF5364" />
          <rect x="6" y="6" width="2" height="2" fill="#FFE4A1" />
          <rect x="7" y="1" width="2" height="2" fill="#EF5364" />
          <rect x="7" y="13" width="2" height="2" fill="#EBC16B" />
          <rect x="1" y="7" width="2" height="2" fill="#EF5364" />
          <rect x="13" y="7" width="2" height="2" fill="#EF5364" />
        </svg>
      );

    case 'rider_card':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="2" y="1" width="12" height="14" fill="#0C0E12" />
          <rect x="3" y="2" width="10" height="12" fill={color} />
          <rect x="4" y="3" width="8" height="10" fill="#181C24" />
          <rect x="5" y="4" width="6" height="5" fill="#2A303C" />
          <rect x="7" y="5" width="2" height="2" fill={accent} />
          <rect x="6" y="7" width="4" height="2" fill={color} />
          <rect x="5" y="10" width="6" height="1" fill="#E8E9ED" opacity="0.7" />
          <rect x="6" y="12" width="4" height="1" fill={color} />
        </svg>
      );

    case 'universal_rider_card':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="2" y="1" width="12" height="14" fill="#0C0E12" />
          <rect x="3" y="2" width="10" height="12" fill="#D4B477" />
          <rect x="4" y="3" width="8" height="10" fill="#181C24" />
          <rect x="7" y="4" width="2" height="1" fill="#FFF0B2" />
          <rect x="6" y="5" width="4" height="1" fill="#D4B477" />
          <rect x="4" y="6" width="8" height="1" fill="#FFF0B2" />
          <rect x="5" y="7" width="6" height="1" fill="#D4B477" />
          <rect x="6" y="8" width="4" height="1" fill="#D4B477" />
          <rect x="5" y="9" width="2" height="1" fill="#8C6726" />
          <rect x="9" y="9" width="2" height="1" fill="#8C6726" />
          <rect x="5" y="11" width="6" height="1" fill="#E8E9ED" opacity="0.8" />
        </svg>
      );

    case 'summon_ticket_standard':
    case 'summon_ticket_featured': {
      const isFeatured = def.iconKey === 'summon_ticket_featured';
      const body = isFeatured ? '#C9A353' : '#659BCD';
      const trim = isFeatured ? '#FFF0B2' : '#D6E6F5';
      const dark = isFeatured ? '#634818' : '#23415E';
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="1" y="4" width="14" height="8" fill={dark} />
          <rect x="2" y="5" width="12" height="6" fill={body} />
          <rect x="1" y="7" width="1" height="2" fill="#12151B" />
          <rect x="14" y="7" width="1" height="2" fill="#12151B" />
          <rect x="3" y="6" width="10" height="1" fill={trim} opacity="0.55" />
          <rect x="4" y="6" width="1" height="4" fill={dark} />
          <rect x="11" y="6" width="1" height="4" fill={dark} />
          <rect x="7" y="6" width="2" height="4" fill={trim} />
          <rect x="6" y="7" width="4" height="2" fill={trim} />
          <rect x="7" y="7" width="2" height="2" fill={isFeatured ? '#8F3138' : dark} />
        </svg>
      );
    }

    default:
      return (
        <svg viewBox="0 0 12 12" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="2" y="2" width="8" height="8" fill="#303642" />
          <rect x="4" y="4" width="4" height="4" fill="#9299A6" />
        </svg>
      );
  }
});

/**
 * Authoritative progression item & Gold currency icon component.
 * Reads 512x512 transparent PNG paths exclusively from ITEM_BY_ID
 * with static SVG fallback only if an asset fails to load.
 */
export const ProgressionItemIcon = memo(function ProgressionItemIcon({
  itemId,
  className = 'h-4 w-4 shrink-0',
  alt = '',
  title,
  showTooltip = false,
  loading = 'eager',
}: ProgressionItemIconProps) {
  const def = ITEM_BY_ID[itemId];
  const iconAsset = def?.iconAsset;
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [iconAsset]);

  const resolvedTitle =
    title ?? (showTooltip && def ? `${def.name} — ${def.description}` : undefined);

  // Route duplicate Rider Cards through the shared 2:3 Dynamic Rider Card Template
  // so Inventory, Requirements, Confirmation, Tooltips, and Reward Previews stay consistent.
  // Universal Rider Card continues to render its untouched dedicated PNG artwork below.
  if (def?.category === 'RIDER_CARD') {
    return (
      <DynamicRiderCard
        itemId={itemId}
        size="micro"
        showQuantity={false}
        showTooltip={showTooltip}
        title={title}
        alt={alt || undefined}
        loading={loading}
        className={`shrink-0 ${className}`}
      />
    );
  }

  if (!iconAsset || imgFailed) {
    return (
      <span
        className="inline-flex shrink-0 items-center justify-center"
        title={resolvedTitle}
        data-item-id={itemId}
        data-asset-status="fallback"
      >
        <ProgressionItemFallbackSvg def={def} className={className} />
      </span>
    );
  }

  return (
    <img
      src={iconAsset}
      alt={alt}
      title={resolvedTitle}
      width={512}
      height={512}
      draggable={false}
      loading={loading}
      decoding="async"
      onError={() => setImgFailed(true)}
      data-item-id={itemId}
      data-asset-status="loaded"
      className={`${className} object-contain select-none`}
    />
  );
});

export default ProgressionItemIcon;
