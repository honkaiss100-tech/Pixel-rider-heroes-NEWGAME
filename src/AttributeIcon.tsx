/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 03.4.2-C Reusable Attribute Icon Component
 *
 * Single authoritative visual emblem component for FORCE, TECH, NATURE,
 * COSMIC, and MYSTIC. Reads icon asset paths, display names, and colors
 * exclusively from the centralized Attribute Registry.
 *
 * Features:
 *  - Official 256×256 transparent metallic pixel-art PNGs with nearest-neighbor scaling
 *  - Crisp pixel fallback SVG if an asset fails to load (never broken images)
 *  - Sizes: 'xs' (14px), 'sm' (18px), 'md' (22px), 'lg' (30px)
 *  - Optional concise label ('showLabel')
 *  - Accessible alt/aria labels; zero continuous animation
 */

import { memo, useEffect, useState } from 'react';
import {
  ATTRIBUTES,
  isValidAttribute,
  migrateLegacyAttributeValue,
} from './attributeSystem';
import type { LegacyElementId, RiderAttribute } from './attributeSystem';

export type AttributeIconSize = 'xs' | 'sm' | 'md' | 'lg';

export interface AttributeIconProps {
  /** Official Attribute ID (also safely accepts legacy Element IDs during transition). */
  attribute: RiderAttribute | LegacyElementId;
  size?: AttributeIconSize;
  showLabel?: boolean;
  labelOverride?: string;
  className?: string;
  title?: string;
}

const SIZE_PX: Readonly<Record<AttributeIconSize, number>> = {
  xs: 14,
  sm: 18,
  md: 22,
  lg: 30,
};

/** Crisp pixel-aligned SVG fallback strictly for image load error resilience. */
const AttributeFallbackSvg = memo(function AttributeFallbackSvg({
  attribute,
  px,
}: {
  attribute: RiderAttribute;
  px: number;
}) {
  const meta = ATTRIBUTES[attribute];
  const color = meta.color;
  return (
    <svg
      width={px}
      height={px}
      viewBox="0 0 16 16"
      shapeRendering="crispEdges"
      className="shrink-0"
      aria-hidden="true"
    >
      <polygon points="8,1 14,4.5 14,11.5 8,15 2,11.5 2,4.5" fill="#181C24" stroke="#768191" strokeWidth="1" />
      {attribute === 'FORCE' && (
        <>
          <rect x="7" y="4" width="2" height="2" fill={color} />
          <rect x="5" y="6" width="6" height="4" fill={color} />
          <rect x="6" y="10" width="4" height="2" fill={color} />
          <rect x="7" y="7" width="2" height="3" fill="#FDE047" />
        </>
      )}
      {attribute === 'TECH' && (
        <>
          <rect x="5" y="5" width="6" height="6" fill={color} />
          <rect x="6" y="6" width="4" height="4" fill="#0C1322" />
          <rect x="7" y="7" width="2" height="2" fill="#93C5FD" />
          <rect x="4" y="6" width="1" height="1" fill={color} />
          <rect x="11" y="6" width="1" height="1" fill={color} />
          <rect x="6" y="4" width="1" height="1" fill={color} />
          <rect x="6" y="11" width="1" height="1" fill={color} />
        </>
      )}
      {attribute === 'NATURE' && (
        <>
          <rect x="8" y="4" width="3" height="3" fill={color} />
          <rect x="6" y="6" width="5" height="4" fill={color} />
          <rect x="5" y="8" width="4" height="3" fill={color} />
          <rect x="6" y="9" width="4" height="1" fill="#BEF264" />
        </>
      )}
      {attribute === 'COSMIC' && (
        <>
          <rect x="7" y="3" width="2" height="10" fill={color} />
          <rect x="3" y="7" width="10" height="2" fill={color} />
          <rect x="6" y="6" width="4" height="4" fill="#FEF08A" />
          <rect x="7" y="7" width="2" height="2" fill="#FFFFFF" />
        </>
      )}
      {attribute === 'MYSTIC' && (
        <>
          <rect x="7" y="3" width="2" height="2" fill={color} />
          <rect x="5" y="5" width="6" height="5" fill={color} />
          <rect x="6" y="10" width="4" height="2" fill={color} />
          <rect x="7" y="12" width="2" height="1" fill={color} />
          <rect x="6" y="6" width="2" height="2" fill="#E9D5FF" />
        </>
      )}
    </svg>
  );
});

export const AttributeIcon = memo(function AttributeIcon({
  attribute,
  size = 'sm',
  showLabel = false,
  labelOverride,
  className = '',
  title,
}: AttributeIconProps) {
  const canonical: RiderAttribute = isValidAttribute(attribute)
    ? attribute
    : migrateLegacyAttributeValue(attribute).attribute ?? 'FORCE';

  const meta = ATTRIBUTES[canonical];
  const px = SIZE_PX[size] ?? SIZE_PX.sm;
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [meta.iconAsset]);

  const iconNode = imgFailed ? (
    <AttributeFallbackSvg attribute={canonical} px={px} />
  ) : (
    <img
      src={meta.iconAsset}
      alt={showLabel ? '' : `${meta.displayName} Attribute`}
      width={px}
      height={px}
      draggable={false}
      decoding="async"
      onError={() => setImgFailed(true)}
      className="attribute-icon-img shrink-0 select-none"
      style={{ width: px, height: px, imageRendering: 'pixelated' }}
    />
  );

  if (!showLabel) {
    return (
      <span
        className={`inline-flex shrink-0 items-center justify-center ${className}`}
        title={title ?? meta.displayName}
        data-attribute={canonical}
        data-asset-status={imgFailed ? 'fallback' : 'loaded'}
      >
        {iconNode}
      </span>
    );
  }

  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 ${className}`}
      title={title ?? meta.displayName}
      data-attribute={canonical}
      data-asset-status={imgFailed ? 'fallback' : 'loaded'}
    >
      {iconNode}
      <span
        className="font-semibold uppercase leading-none tracking-[0.04em]"
        style={{ color: meta.color }}
      >
        {labelOverride ?? meta.displayName}
      </span>
    </span>
  );
});

export default AttributeIcon;
