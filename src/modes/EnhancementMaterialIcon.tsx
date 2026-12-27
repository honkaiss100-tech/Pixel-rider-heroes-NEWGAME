/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { memo, useEffect, useState } from 'react';
import { ITEM_BY_ID } from '../progression/itemDatabase';
import { EnhancementStoneGlyph } from './DungeonSetEmblem';

export type EnhancementStoneItemId =
  | 'enhancement_stone_basic'
  | 'enhancement_stone_advanced'
  | 'enhancement_stone_master';

const TIER_BY_ID: Readonly<Record<EnhancementStoneItemId, 'basic' | 'advanced' | 'master'>> = {
  enhancement_stone_basic: 'basic',
  enhancement_stone_advanced: 'advanced',
  enhancement_stone_master: 'master',
};

/**
 * Displays the Enhancement Stone PNG from ITEM_BY_ID when available,
 * gracefully falling back to our crisp stepped-pixel crystal glyph while
 * PNG files are missing from `public/assets/ui/items/`.
 */
export const EnhancementMaterialIcon = memo(function EnhancementMaterialIcon({
  itemId,
  className = 'h-6 w-6 shrink-0',
  showTooltip = true,
}: {
  itemId: EnhancementStoneItemId;
  className?: string;
  showTooltip?: boolean;
}) {
  const def = ITEM_BY_ID[itemId];
  const src = def?.iconAsset ?? '';
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const title = showTooltip && def ? `${def.name} — ${def.description}` : undefined;

  if (!src || failed) {
    return (
      <span
        className="inline-flex shrink-0 items-center justify-center"
        title={title}
        data-item-id={itemId}
        data-asset-status="fallback"
      >
        <EnhancementStoneGlyph tier={TIER_BY_ID[itemId]} className={className} />
      </span>
    );
  }

  return (
    <img
      src={src}
      alt={def?.name ?? itemId}
      title={title}
      loading="lazy"
      decoding="async"
      draggable={false}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      data-item-id={itemId}
      data-asset-status="loaded"
      className={`${className} object-contain select-none`}
    />
  );
});
