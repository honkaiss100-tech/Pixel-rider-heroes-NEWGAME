/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { memo } from 'react';
import type { Language } from '../i18n';
import {
  UNIVERSAL_CATEGORY_ORDER,
  UNIVERSAL_CATEGORY_REGISTRY,
} from './universalInventoryRegistry';
import type { UniversalCategoryId } from './universalInventoryRegistry';

/** Original crisp 16×16 stepped-pixel category icons (no copied assets). */
export const UniversalCategoryIcon = memo(function UniversalCategoryIcon({
  category,
  active,
  className = 'h-4 w-4 shrink-0',
}: {
  category: UniversalCategoryId;
  active?: boolean;
  className?: string;
}) {
  const primary = active ? '#C9A353' : '#9299A6';
  const hi = active ? '#F3E6C9' : '#BFC7D8';

  switch (category) {
    case 'ALL':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="2" y="2" width="5" height="5" fill={primary} />
          <rect x="9" y="2" width="5" height="5" fill={hi} />
          <rect x="2" y="9" width="5" height="5" fill={hi} />
          <rect x="9" y="9" width="5" height="5" fill={primary} />
          <rect x="3" y="3" width="2" height="2" fill="#12151B" opacity="0.35" />
          <rect x="10" y="10" width="2" height="2" fill="#12151B" opacity="0.35" />
        </svg>
      );
    case 'EQUIPMENT':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="11" y="1" width="3" height="3" fill={hi} />
          <rect x="9" y="3" width="3" height="3" fill={primary} />
          <rect x="7" y="5" width="3" height="3" fill={hi} />
          <rect x="5" y="7" width="3" height="3" fill={primary} />
          <rect x="3" y="8" width="5" height="2" fill={hi} />
          <rect x="6" y="10" width="2" height="2" fill={hi} />
          <rect x="2" y="11" width="3" height="3" fill={primary} />
          <rect x="1" y="13" width="2" height="2" fill={hi} />
        </svg>
      );
    case 'MATERIALS':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="6" y="1" width="4" height="2" fill={hi} />
          <rect x="4" y="3" width="8" height="3" fill={primary} />
          <rect x="3" y="6" width="10" height="4" fill={primary} />
          <rect x="4" y="10" width="8" height="3" fill={primary} />
          <rect x="6" y="13" width="4" height="2" fill={primary} />
          <rect x="5" y="4" width="2" height="5" fill={hi} />
        </svg>
      );
    case 'CONSUMABLES':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="6" y="1" width="4" height="2" fill={hi} />
          <rect x="6" y="3" width="4" height="3" fill={primary} />
          <rect x="4" y="6" width="8" height="2" fill={primary} />
          <rect x="3" y="8" width="10" height="5" fill={primary} />
          <rect x="5" y="13" width="6" height="2" fill={primary} />
          <rect x="5" y="9" width="2" height="3" fill={hi} />
        </svg>
      );
    case 'SUMMON':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="7" y="1" width="2" height="4" fill={hi} />
          <rect x="7" y="11" width="2" height="4" fill={hi} />
          <rect x="1" y="7" width="4" height="2" fill={hi} />
          <rect x="11" y="7" width="4" height="2" fill={hi} />
          <rect x="5" y="5" width="6" height="6" fill={primary} />
          <rect x="6" y="6" width="4" height="4" fill={hi} />
        </svg>
      );
    case 'FRAGMENTS':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="3" y="1" width="10" height="14" fill={primary} />
          <rect x="4" y="2" width="8" height="12" fill="#12151B" />
          <rect x="5" y="3" width="6" height="6" fill={hi} />
          <rect x="5" y="10" width="6" height="1" fill={primary} />
          <rect x="6" y="12" width="4" height="1" fill={primary} />
        </svg>
      );
    case 'SIGNATURE_CARDS':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="3" y="1" width="10" height="14" fill={primary} />
          <rect x="4" y="2" width="8" height="12" fill="#12151B" />
          <rect x="7" y="4" width="2" height="2" fill={hi} />
          <rect x="5" y="6" width="6" height="2" fill={primary} />
          <rect x="7" y="8" width="2" height="2" fill={hi} />
          <rect x="5" y="11" width="6" height="1" fill={hi} opacity="0.85" />
          <rect x="6" y="13" width="4" height="1" fill={primary} />
        </svg>
      );
    case 'SPECIAL':
      return (
        <svg viewBox="0 0 16 16" className={className} shapeRendering="crispEdges" aria-hidden="true">
          <rect x="6" y="2" width="4" height="2" fill={hi} />
          <rect x="3" y="4" width="10" height="3" fill={primary} />
          <rect x="2" y="7" width="12" height="2" fill={hi} />
          <rect x="4" y="9" width="8" height="3" fill={primary} />
          <rect x="6" y="12" width="4" height="2" fill={primary} />
        </svg>
      );
  }
});

export interface CategoryRailProps {
  activeCategory: UniversalCategoryId;
  counts: Readonly<Record<UniversalCategoryId, number>>;
  lang: Language;
  onSelect: (category: UniversalCategoryId) => void;
}

/**
 * Compact vertical landscape navigation rail.
 * Icon-only (`52px`) on compact landscape widths so the item grid keeps maximum
 * width, expanding to full labels (`156px`) on wide desktops (`lg:`).
 */
export const CategoryRail = memo(function CategoryRail({
  activeCategory,
  counts,
  lang,
  onSelect,
}: CategoryRailProps) {
  return (
    <nav
      aria-label={lang === 'th' ? 'หมวดหมู่กระเป๋า' : 'Inventory categories'}
      className="flex w-[52px] shrink-0 flex-col gap-1 overflow-y-auto overflow-x-hidden border-r border-[#303641] bg-[#141820] p-1 lg:w-[156px] lg:p-1.5"
      data-testid="universal-category-rail"
    >
      {UNIVERSAL_CATEGORY_ORDER.map((catId) => {
        const meta = UNIVERSAL_CATEGORY_REGISTRY[catId];
        const active = activeCategory === catId;
        const count = counts[catId] ?? 0;
        const isEmptyFuture = !meta.implemented && count === 0;

        return (
          <button
            key={catId}
            type="button"
            onClick={() => onSelect(catId)}
            aria-current={active ? 'true' : undefined}
            title={`${meta.label[lang]} (${count})`}
            data-category-tab={catId}
            className={`relative flex w-full cursor-pointer items-center justify-center gap-2 border px-1.5 py-2 text-left transition-colors lg:justify-between lg:px-2.5 lg:py-2 ${
              active
                ? 'border-[#C9A353] bg-[#C9A353]/15 text-[#F3E6C9]'
                : isEmptyFuture
                  ? 'border-transparent bg-transparent text-[#525C6E] hover:border-[#303641] hover:text-[#9299A6]'
                  : 'border-transparent bg-transparent text-[#9299A6] hover:border-[#303641] hover:bg-[#181C24] hover:text-[#F3E6C9]'
            }`}
          >
            {active && (
              <span
                className="absolute inset-y-0 left-0 w-[3px] bg-[#C9A353]"
                aria-hidden="true"
              />
            )}
            <span className="flex min-w-0 items-center gap-2">
              <UniversalCategoryIcon category={catId} active={active} />
              <span className="hidden min-w-0 truncate text-[11px] font-semibold lg:inline">
                {meta.label[lang]}
              </span>
            </span>
            <span
              className={`hidden shrink-0 px-1 py-[1px] text-[9px] font-bold tabular-nums lg:inline ${
                active
                  ? 'bg-[#C9A353] text-[#0C0E12]'
                  : count > 0
                    ? 'bg-[#0C0E12] text-[#9299A6]'
                    : 'text-[#525C6E]'
              }`}
            >
              {count}
            </span>
            {/* Tiny indicator dot for populated categories in slim mobile rail */}
            {count > 0 && !active && (
              <span
                className="absolute right-1 top-1 h-1.5 w-1.5 bg-[#C9A353]/70 lg:hidden"
                aria-hidden="true"
              />
            )}
          </button>
        );
      })}
    </nav>
  );
});
