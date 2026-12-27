/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Dedicated horizontally scrollable Resource Dungeon destination screen.
 * Displays the five approved Dungeons with generated HD pixel art environments,
 * distinct architectural accents, localized names, authoritative reward icons,
 * and real unlock progression from `getDungeonCatalogMetadata(inventory)`.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { WheelEvent } from 'react';
import { ChevronLeft, ChevronRight, Lock } from 'lucide-react';
import { getDungeonCoverAsset } from '../assets/dungeonAssetRegistry';
import { getLocalizedSetName } from '../equipment/equipmentI18n';
import { LanguageToggle, useLanguage } from '../i18n';
import { ProgressionItemIcon } from '../ProgressionItemIcon';
import { getDungeonCatalogMetadata } from '../progression/equipmentFarming';
import type { ResourceDungeonId } from '../progression/equipmentDatabase';
import { GOLD_ITEM_ID } from '../progression/itemDatabase';
import type { PlayerInventoryState } from '../progression/itemDatabase';
import { DungeonSetEmblem } from './DungeonSetEmblem';
import { EnhancementMaterialIcon } from './EnhancementMaterialIcon';
import type { EnhancementStoneItemId } from './EnhancementMaterialIcon';
import { MODE_UI_TEXT } from './modeI18n';

const FORGE_STONE_IDS: readonly EnhancementStoneItemId[] = [
  'enhancement_stone_basic',
  'enhancement_stone_advanced',
  'enhancement_stone_master',
];

export interface DungeonSelectScreenProps {
  inventory: PlayerInventoryState;
  selectedDungeonId: ResourceDungeonId;
  initialScrollLeft: number;
  onScrollChange: (scrollLeft: number) => void;
  onSelectDungeon: (dungeonId: ResourceDungeonId) => void;
  onBack: () => void;
  onHome: () => void;
}

function DungeonCoverImage({
  dungeonId,
  alt,
  fallbackLabel,
}: {
  dungeonId: ResourceDungeonId;
  alt: string;
  fallbackLabel: string;
}) {
  const asset = getDungeonCoverAsset(dungeonId);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [asset.src]);

  if (!asset.src || failed) {
    return (
      <div
        className="flex h-full w-full flex-col items-center justify-center px-3 text-center"
        style={{ background: asset.fallbackGradient }}
        data-asset-id={asset.assetId}
        data-asset-status="fallback"
      >
        <span className="text-[11px] font-medium text-[#9299A6]">{fallbackLabel}</span>
      </div>
    );
  }

  return (
    <img
      src={asset.src}
      alt={alt}
      loading="lazy"
      decoding="async"
      draggable={false}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      data-asset-id={asset.assetId}
      data-asset-status="loaded"
      className="pixel-art block h-full w-full object-cover object-center transition-transform duration-200 group-hover:scale-[1.03]"
    />
  );
}

export default function DungeonSelectScreen({
  inventory,
  selectedDungeonId,
  initialScrollLeft,
  onScrollChange,
  onSelectDungeon,
  onBack,
  onHome,
}: DungeonSelectScreenProps) {
  const { lang } = useLanguage();
  const t = MODE_UI_TEXT[lang];
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);

  const catalog = getDungeonCatalogMetadata(inventory);
  const sharedPity = catalog[0]?.masterPityCounter ?? 0;
  const pityThreshold = catalog[0]?.masterPityThreshold ?? 19;

  const updateScrollArrows = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 8);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 8);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollLeft = initialScrollLeft;
    updateScrollArrows();
    const onResize = () => updateScrollArrows();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [initialScrollLeft, updateScrollArrows]);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    onScrollChange(el.scrollLeft);
    updateScrollArrows();
  }, [onScrollChange, updateScrollArrows]);

  const handleWheel = useCallback((event: WheelEvent<HTMLDivElement>) => {
    const el = scrollRef.current;
    if (!el) return;
    if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
      el.scrollLeft += event.deltaY;
    }
  }, []);

  const scrollByAmount = useCallback((direction: -1 | 1) => {
    const el = scrollRef.current;
    if (!el) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollBy({
      left: direction * Math.max(280, el.clientWidth * 0.6),
      behavior: prefersReduced ? 'auto' : 'smooth',
    });
  }, []);

  return (
    <section
      className="fixed inset-0 flex h-full w-full flex-col overflow-hidden bg-[#0C0E12] text-[#E8E9ED]"
      aria-label={t.dungeonsTitle}
    >
      {/* Top Bar */}
      <header className="relative z-10 flex h-12 shrink-0 items-center justify-between gap-3 border-b-2 border-[#303642] bg-[#181C24]/95 px-3 sm:h-14 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex min-h-[36px] shrink-0 cursor-pointer items-center gap-1 border border-[#303642] bg-[#0C0E12] px-3 text-xs font-semibold text-[#E8E9ED] transition-colors hover:border-[#D4B477] hover:text-[#D4B477] focus-visible:outline-2 focus-visible:outline-[#D4B477] whitespace-nowrap"
          >
            <ChevronLeft className="h-4 w-4" />
            {t.back}
          </button>
          <div className="min-w-0">
            <h1 className="truncate font-pixel text-xs tracking-wide text-[#D4B477] sm:text-sm">
              {t.dungeonsTitle}
            </h1>
            <p className="hidden truncate text-[11px] text-[#9299A6] sm:block">
              {t.dungeonsSubtitle} · {t.masterPityTitle}:{' '}
              <span className="font-semibold text-[#E8E9ED] tabular-nums">
                {sharedPity}/{pityThreshold}
              </span>
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#D4B477] tabular-nums">
            <ProgressionItemIcon itemId={GOLD_ITEM_ID} className="h-4 w-4 shrink-0" showTooltip />
            {inventory.gold.toLocaleString()}
          </div>
          <LanguageToggle />
          <button
            type="button"
            onClick={onHome}
            className="hidden min-h-[36px] shrink-0 cursor-pointer items-center border border-[#303642] bg-[#0C0E12] px-3 text-xs font-semibold text-[#9299A6] transition-colors hover:border-[#D4B477] hover:text-[#E8E9ED] focus-visible:outline-2 focus-visible:outline-[#D4B477] sm:inline-flex whitespace-nowrap"
          >
            {t.home}
          </button>
        </div>
      </header>

      {/* Horizontally Scrollable 5-Dungeon Destination Cards */}
      <div className="relative z-10 flex min-h-0 flex-1 items-center">
        <button
          type="button"
          aria-label={t.scrollLeft}
          disabled={!canScrollLeft}
          onClick={() => scrollByAmount(-1)}
          className={`absolute left-2 z-20 hidden h-11 w-10 cursor-pointer items-center justify-center border-2 border-[#303642] bg-[#181C24]/92 text-[#E8E9ED] transition-colors sm:flex ${
            canScrollLeft
              ? 'hover:border-[#D4B477] hover:text-[#D4B477]'
              : 'cursor-default opacity-30'
          }`}
        >
          <ChevronLeft className="h-5 w-5" />
        </button>

        <div
          ref={scrollRef}
          onScroll={handleScroll}
          onWheel={handleWheel}
          className="dprpg-hscroll flex h-full w-full items-center gap-3 overflow-x-auto overflow-y-hidden px-4 py-3 sm:gap-4 sm:px-14 sm:py-5"
        >
          {catalog.map((entry, idx) => {
            const def = entry.definition;
            const asset = getDungeonCoverAsset(def.dungeonId);
            const isSelected = selectedDungeonId === def.dungeonId;
            const unlockedCount = entry.difficulties.filter((d) => d.unlocked).length;
            const clearedCount = entry.difficulties.filter((d) => d.cleared).length;
            const dungeonName = def.localizedName[lang];
            const isMaterialDungeon = def.dungeonType === 'MATERIAL_DUNGEON';

            return (
              <button
                key={def.dungeonId}
                type="button"
                onClick={() => onSelectDungeon(def.dungeonId)}
                aria-pressed={isSelected}
                data-dungeon-card={def.dungeonId}
                className="group relative flex h-full max-h-[452px] w-[248px] shrink-0 cursor-pointer flex-col overflow-hidden border-2 bg-[#181C24] text-left transition-transform duration-200 hover:-translate-y-1 active:translate-y-0 focus-visible:outline-2 focus-visible:outline-[#D4B477] sm:w-[286px] lg:w-[310px]"
                style={{
                  borderColor: isSelected ? asset.accentHex : asset.accentBorderHex,
                  clipPath:
                    'polygon(0 8px, 8px 0, calc(100% - 8px) 0, 100% 8px, 100% calc(100% - 8px), calc(100% - 8px) 100%, 8px 100%, 0 calc(100% - 8px))',
                }}
              >
                {/* Environment Artwork with centered landmark crop */}
                <div className="relative h-full w-full flex-1 overflow-hidden bg-[#0C0E12]">
                  <DungeonCoverImage
                    dungeonId={def.dungeonId}
                    alt={dungeonName}
                    fallbackLabel={t.fallbackArt}
                  />

                  {/* Top accent bar */}
                  <div
                    className="pointer-events-none absolute inset-x-0 top-0 h-[3px]"
                    style={{ backgroundColor: asset.accentHex }}
                    aria-hidden="true"
                  />

                  {/* Readability scrim */}
                  <div
                    className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0C0E12] via-[#0C0E12]/55 to-[#0C0E12]/25"
                    aria-hidden="true"
                  />

                  {/* Top metadata line: Index · Unlock state */}
                  <div className="pointer-events-none absolute inset-x-3 top-3 flex items-center justify-between gap-2">
                    <span
                      className="font-pixel text-[10px] tracking-wider tabular-nums"
                      style={{ color: asset.accentHex }}
                    >
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#E8E9ED]/90 tabular-nums">
                      {unlockedCount === 0 && <Lock className="h-3 w-3 text-[#9299A6]" />}
                      {unlockedCount}/{entry.difficulties.length} {t.unlockedProgress}
                    </span>
                  </div>

                  {/* Bottom Card Content */}
                  <div className="absolute inset-x-0 bottom-0 flex flex-col gap-1.5 p-3.5 sm:p-4">
                    <div
                      className="text-[11px] font-medium"
                      style={{ color: asset.accentHex }}
                    >
                      {isMaterialDungeon ? t.materialDungeonType : t.equipmentDungeonType}
                    </div>
                    <h2 className="text-base font-bold leading-snug tracking-wide text-[#E8E9ED] sm:text-lg">
                      {dungeonName}
                    </h2>
                    <p className="truncate text-[11px] text-[#C7D5E5]/85">
                      {asset.localizedTheme[lang]}
                    </p>

                    {/* Actual Possible Rewards Row (Set Emblems or Enhancement Stones ONLY) */}
                    <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 border-t border-[#303642]/85 pt-2">
                      {isMaterialDungeon
                        ? FORGE_STONE_IDS.map((stoneId) => (
                            <span
                              key={stoneId}
                              className="inline-flex items-center gap-1 text-[10px] font-medium text-[#E8E9ED]/90"
                            >
                              <EnhancementMaterialIcon itemId={stoneId} className="h-5 w-5" />
                            </span>
                          ))
                        : def.setIds.map((setId) => (
                            <span
                              key={setId}
                              className="inline-flex items-center gap-1 text-[10px] font-medium text-[#E8E9ED]/90"
                              title={getLocalizedSetName(setId, lang)}
                            >
                              <DungeonSetEmblem setId={setId} className="h-4 w-4 shrink-0" />
                              <span className="max-w-[78px] truncate">
                                {getLocalizedSetName(setId, lang)}
                              </span>
                            </span>
                          ))}
                    </div>

                    {/* Footer Action Line */}
                    <div className="mt-1 flex items-center justify-between text-xs">
                      <span className="text-[11px] text-[#9299A6] tabular-nums">
                        {clearedCount > 0
                          ? `${clearedCount}/${entry.difficulties.length} ${t.clearedProgress}`
                          : unlockedCount === 0
                            ? t.notUnlockedYet
                            : t.available}
                      </span>
                      <span
                        className="inline-flex items-center gap-0.5 font-bold whitespace-nowrap"
                        style={{ color: asset.accentHex }}
                      >
                        {t.viewDetails}
                        <ChevronRight className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-1" />
                      </span>
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          aria-label={t.scrollRight}
          disabled={!canScrollRight}
          onClick={() => scrollByAmount(1)}
          className={`absolute right-2 z-20 hidden h-11 w-10 cursor-pointer items-center justify-center border-2 border-[#303642] bg-[#181C24]/92 text-[#E8E9ED] transition-colors sm:flex ${
            canScrollRight
              ? 'hover:border-[#D4B477] hover:text-[#D4B477]'
              : 'cursor-default opacity-30'
          }`}
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>
    </section>
  );
}
