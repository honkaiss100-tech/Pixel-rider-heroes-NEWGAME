/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import type { EquipmentInventoryQueryItem } from '../progression/equipmentManagement';
import type { Language } from '../i18n';
import { EquipmentCard } from './EquipmentCard';

export interface VirtualizedEquipmentGridProps {
  items: readonly EquipmentInventoryQueryItem[];
  selectedInstanceId: string | null;
  multiSelectMode: boolean;
  checkedIds: ReadonlySet<string>;
  lang: Language;
  initialScrollTop: number;
  onScrollTopChange: (scrollTop: number) => void;
  onSelect: (instanceId: string) => void;
  onToggleCheck: (instanceId: string) => void;
  emptyMessage: string;
}

const CARD_HEIGHT = 112;
const GAP = 8;
const ROW_HEIGHT = CARD_HEIGHT + GAP;
const MIN_CARD_WIDTH = 92;
const OVERSCAN_ROWS = 2;

/**
 * Lightweight Virtualized Equipment Grid supporting 2,000+ Equipment Instances
 * by rendering only visible rows plus a small overscan window.
 * Preserves and restores scrollTop cleanly across modal transitions.
 */
export function VirtualizedEquipmentGrid({
  items,
  selectedInstanceId,
  multiSelectMode,
  checkedIds,
  lang,
  initialScrollTop,
  onScrollTopChange,
  onSelect,
  onToggleCheck,
  emptyMessage,
}: VirtualizedEquipmentGridProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [viewport, setViewport] = useState<{ width: number; height: number }>({
    width: 600,
    height: 400,
  });
  const [scrollTop, setScrollTop] = useState(initialScrollTop);
  const restoredRef = useRef(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const measure = () => {
      setViewport({
        width: Math.max(180, el.clientWidth || 600),
        height: Math.max(140, el.clientHeight || 400),
      });
    };
    measure();

    window.addEventListener('resize', measure);
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => {
        ro.disconnect();
        window.removeEventListener('resize', measure);
      };
    }
    return () => window.removeEventListener('resize', measure);
  }, []);

  // Restore saved scrollTop once on mount
  useEffect(() => {
    const el = containerRef.current;
    if (!el || restoredRef.current) return;
    el.scrollTop = initialScrollTop;
    setScrollTop(initialScrollTop);
    restoredRef.current = true;
  }, [initialScrollTop]);

  const columns = useMemo(() => {
    const usableWidth = Math.max(MIN_CARD_WIDTH, viewport.width - 16);
    return Math.max(2, Math.floor((usableWidth + GAP) / (MIN_CARD_WIDTH + GAP)));
  }, [viewport.width]);

  const totalRows = Math.ceil(items.length / columns);
  const totalHeight = totalRows > 0 ? totalRows * ROW_HEIGHT - GAP + 16 : 0;

  const { startRow, endRow, visibleItems } = useMemo(() => {
    if (items.length === 0) {
      return { startRow: 0, endRow: 0, visibleItems: [] as { item: EquipmentInventoryQueryItem; row: number; col: number }[] };
    }
    const first = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN_ROWS);
    const last = Math.min(
      totalRows - 1,
      Math.ceil((scrollTop + viewport.height) / ROW_HEIGHT) + OVERSCAN_ROWS
    );
    const slice: { item: EquipmentInventoryQueryItem; row: number; col: number }[] = [];
    for (let row = first; row <= last; row += 1) {
      const base = row * columns;
      for (let col = 0; col < columns; col += 1) {
        const idx = base + col;
        if (idx >= items.length) break;
        slice.push({ item: items[idx], row, col });
      }
    }
    return { startRow: first, endRow: last, visibleItems: slice };
  }, [items, scrollTop, viewport.height, totalRows, columns]);

  const cardWidth = useMemo(() => {
    const usable = Math.max(MIN_CARD_WIDTH, viewport.width - 16 - GAP * (columns - 1));
    return usable / columns;
  }, [viewport.width, columns]);

  if (items.length === 0) {
    return (
      <div className="flex h-full min-h-[180px] items-center justify-center border border-[#303642] bg-[#0C0E12]/60 p-6 text-center text-xs text-[#9299A6]">
        {emptyMessage}
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      onScroll={(e) => {
        const nextTop = e.currentTarget.scrollTop;
        setScrollTop(nextTop);
        onScrollTopChange(nextTop);
      }}
      className="relative h-full min-h-[140px] flex-1 overflow-y-auto overflow-x-hidden border border-[#303642] bg-[#0C0E12]/70"
      data-testid="virtualized-equipment-grid"
      data-total-items={items.length}
      data-rendered-cards={visibleItems.length}
      data-row-window={`${startRow}-${endRow}`}
    >
      <div className="relative w-full" style={{ height: `${totalHeight}px` }}>
        {visibleItems.map(({ item, row, col }) => (
          <div
            key={item.instance.instanceId}
            className="absolute"
            style={{
              top: `${8 + row * ROW_HEIGHT}px`,
              left: `${8 + col * (cardWidth + GAP)}px`,
              width: `${cardWidth}px`,
              height: `${CARD_HEIGHT}px`,
            }}
          >
            <EquipmentCard
              instance={item.instance}
              equippedRiderId={item.equippedRiderId}
              selected={item.instance.instanceId === selectedInstanceId}
              multiSelectMode={multiSelectMode}
              checked={checkedIds.has(item.instance.instanceId)}
              lang={lang}
              onSelect={onSelect}
              onToggleCheck={onToggleCheck}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
