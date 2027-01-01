/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ATTRIBUTES,
  ATTRIBUTE_ORDER,
  CLASS_ORDER,
  RARITY_ORDER,
  RIDER_CLASSES,
  RIDER_DATABASE,
  getRaritySortPriority,
  migrateAttributeFilter,
  resolveRiderCurrentRarity,
} from './riderDatabase';
import type {
  PlayerRosterSaveData,
  RarityId,
  RiderAttribute,
  RiderClassId,
  RiderDefinition,
} from './riderDatabase';
import { loadHomePreferences } from './homeData';
import { AttributeIcon } from './AttributeIcon';
import { PixelClassIcon, RiderCard } from './RiderCard';
import {
  ATTRIBUTE_LABELS_TH,
  CLASS_LABELS_TH,
  LanguageToggle,
  UI_STRINGS,
  useLanguage,
} from './i18n';

export type ElementFilter = 'ALL' | RiderAttribute;
export type ClassFilter = 'ALL' | RiderClassId;
export type OwnershipFilter = 'ALL' | 'OWNED' | 'UNOWNED';
export type RarityFilter = 'ALL' | RarityId;
export type ArchiveSortMode =
  | 'ERA'
  | 'NAME_ASC'
  | 'LEVEL_DESC'
  | 'LEVEL_ASC'
  | 'RARITY_DESC'
  | 'RARITY_ASC';

export interface ArchiveState {
  elementFilter: ElementFilter;
  classFilter: ClassFilter;
  ownershipFilter: OwnershipFilter;
  rarityFilter: RarityFilter;
  sortMode: ArchiveSortMode;
  selectedRiderId: string | null;
  scrollTop: number;
  previewRarities: boolean;
  searchQuery?: string;
}

export const DEFAULT_ARCHIVE_STATE: ArchiveState = {
  elementFilter: 'ALL',
  classFilter: 'ALL',
  ownershipFilter: 'ALL',
  rarityFilter: 'ALL',
  sortMode: 'ERA',
  selectedRiderId: null,
  scrollTop: 0,
  previewRarities: false,
  searchQuery: '',
};

/**
 * Separate DEVELOPMENT PREVIEW rarity mapping for visually inspecting all 5
 * Rarity Frame tiers (SECRET, UR, SSR, SR, R) without modifying RIDER_DATABASE
 * or player save data. Only used when the user enables Frame Preview.
 */
export const DEV_PREVIEW_RARITY_MAP: Readonly<Record<string, RarityId>> = {
  heisei_01_kuuga: 'UR',
  heisei_02_agito: 'SSR',
  heisei_03_ryuki: 'SR',
  heisei_04_faiz: 'SSR',
  heisei_05_blade: 'R',
  heisei_06_hibiki: 'SR',
  heisei_07_kabuto: 'SSR',
  heisei_08_den_o: 'SSR',
  heisei_09_kiva: 'SR',
  heisei_10_decade: 'UR',
  heisei_11_w: 'SSR',
  heisei_12_ooo: 'SR',
  heisei_13_fourze: 'R',
  heisei_14_wizard: 'SR',
  heisei_15_gaim: 'UR',
  heisei_16_drive: 'R',
  heisei_17_ghost: 'R',
  heisei_18_ex_aid: 'SSR',
  heisei_19_build: 'UR',
  heisei_20_zi_o: 'SECRET',
};

const SORT_OPTIONS: readonly { value: ArchiveSortMode; label: string }[] = [
  { value: 'ERA', label: 'Heisei Era Order' },
  { value: 'NAME_ASC', label: 'Name A–Z' },
  { value: 'LEVEL_DESC', label: 'Level: High to Low' },
  { value: 'LEVEL_ASC', label: 'Level: Low to High' },
  { value: 'RARITY_DESC', label: 'Rarity: High to Low' },
  { value: 'RARITY_ASC', label: 'Rarity: Low to High' },
];

export function resolveDisplayRarity(
  rider: RiderDefinition,
  previewEnabled: boolean,
  roster?: PlayerRosterSaveData | null
): RarityId | null {
  if (rider.rarity) {
    if (roster) {
      return resolveRiderCurrentRarity(rider, roster);
    }
    return rider.rarity;
  }
  if (previewEnabled) {
    return DEV_PREVIEW_RARITY_MAP[rider.id] ?? null;
  }
  return null;
}

/**
 * Pure, stable filtering and sorting helper derived strictly from centralized
 * RIDER_DATABASE without mutating the source array.
 */
export function filterAndSortRiders(
  riders: readonly RiderDefinition[],
  roster: PlayerRosterSaveData,
  state: ArchiveState
): RiderDefinition[] {
  const activeAttrFilter = migrateAttributeFilter(state.elementFilter);
  const filtered = riders.filter((rider) => {
    if (activeAttrFilter !== 'ALL' && rider.attribute !== activeAttrFilter) {
      return false;
    }
    if (state.classFilter !== 'ALL' && rider.class !== state.classFilter) {
      return false;
    }
    const record = roster.ownedRiders[rider.id];
    const isOwned = record?.ownershipStatus === 'OWNED';
    if (state.ownershipFilter === 'OWNED' && !isOwned) {
      return false;
    }
    if (state.ownershipFilter === 'UNOWNED' && isOwned) {
      return false;
    }
    const effectiveRarity = resolveDisplayRarity(rider, state.previewRarities, roster);
    if (state.rarityFilter !== 'ALL' && effectiveRarity !== state.rarityFilter) {
      return false;
    }
    const q = (state.searchQuery ?? '').trim().toLowerCase();
    if (q.length > 0) {
      const hay = `${rider.name} ${rider.fullName} ${rider.id} ${rider.baseForm}`.toLowerCase();
      if (!hay.includes(q)) {
        return false;
      }
    }
    return true;
  });

  // ES2019+ Array.prototype.sort is stable; still tie-break explicitly by eraIndex
  return [...filtered].sort((a, b) => {
    switch (state.sortMode) {
      case 'NAME_ASC':
        return a.name.localeCompare(b.name) || a.eraIndex - b.eraIndex;
      case 'LEVEL_DESC': {
        const recA = roster.ownedRiders[a.id];
        const recB = roster.ownedRiders[b.id];
        const lvlA = recA?.ownershipStatus === 'OWNED' ? recA.level : -1;
        const lvlB = recB?.ownershipStatus === 'OWNED' ? recB.level : -1;
        return lvlB - lvlA || a.eraIndex - b.eraIndex;
      }
      case 'LEVEL_ASC': {
        const recA = roster.ownedRiders[a.id];
        const recB = roster.ownedRiders[b.id];
        const ownA = recA?.ownershipStatus === 'OWNED';
        const ownB = recB?.ownershipStatus === 'OWNED';
        if (ownA !== ownB) return ownA ? -1 : 1;
        const lvlA = ownA && recA ? recA.level : Number.MAX_SAFE_INTEGER;
        const lvlB = ownB && recB ? recB.level : Number.MAX_SAFE_INTEGER;
        return lvlA - lvlB || a.eraIndex - b.eraIndex;
      }
      case 'RARITY_DESC': {
        const priA = getRaritySortPriority(resolveDisplayRarity(a, state.previewRarities, roster));
        const priB = getRaritySortPriority(resolveDisplayRarity(b, state.previewRarities, roster));
        return priB - priA || a.eraIndex - b.eraIndex;
      }
      case 'RARITY_ASC': {
        const priA = getRaritySortPriority(resolveDisplayRarity(a, state.previewRarities, roster));
        const priB = getRaritySortPriority(resolveDisplayRarity(b, state.previewRarities, roster));
        const hasA = priA > 0;
        const hasB = priB > 0;
        if (hasA !== hasB) return hasA ? -1 : 1;
        return priA - priB || a.eraIndex - b.eraIndex;
      }
      case 'ERA':
      default:
        return a.eraIndex - b.eraIndex;
    }
  });
}

function PixelNavIcon({ kind }: { kind: 'back' | 'filter' | 'home' | 'menu' | 'close' }) {
  switch (kind) {
    case 'back':
      return (
        <svg viewBox="0 0 16 16" className="h-4 w-4" shapeRendering="crispEdges" aria-hidden="true">
          <rect x="8" y="3" width="2" height="2" fill="currentColor" />
          <rect x="6" y="5" width="2" height="2" fill="currentColor" />
          <rect x="4" y="7" width="9" height="2" fill="currentColor" />
          <rect x="6" y="9" width="2" height="2" fill="currentColor" />
          <rect x="8" y="11" width="2" height="2" fill="currentColor" />
        </svg>
      );
    case 'filter':
      return (
        <svg viewBox="0 0 16 16" className="h-4 w-4" shapeRendering="crispEdges" aria-hidden="true">
          <rect x="2" y="3" width="12" height="2" fill="currentColor" />
          <rect x="4" y="5" width="8" height="2" fill="currentColor" />
          <rect x="6" y="7" width="4" height="2" fill="currentColor" />
          <rect x="7" y="9" width="2" height="4" fill="currentColor" />
        </svg>
      );
    case 'home':
      return (
        <svg viewBox="0 0 16 16" className="h-4 w-4" shapeRendering="crispEdges" aria-hidden="true">
          <rect x="7" y="2" width="2" height="2" fill="currentColor" />
          <rect x="5" y="4" width="6" height="2" fill="currentColor" />
          <rect x="3" y="6" width="10" height="2" fill="currentColor" />
          <rect x="4" y="8" width="8" height="6" fill="currentColor" />
          <rect x="7" y="10" width="2" height="4" fill="#181C24" />
        </svg>
      );
    case 'menu':
      return (
        <svg viewBox="0 0 16 16" className="h-4 w-4" shapeRendering="crispEdges" aria-hidden="true">
          <rect x="3" y="3" width="10" height="2" fill="currentColor" />
          <rect x="3" y="7" width="10" height="2" fill="currentColor" />
          <rect x="3" y="11" width="10" height="2" fill="currentColor" />
        </svg>
      );
    case 'close':
      return (
        <svg viewBox="0 0 16 16" className="h-4 w-4" shapeRendering="crispEdges" aria-hidden="true">
          <rect x="3" y="3" width="2" height="2" fill="currentColor" />
          <rect x="11" y="3" width="2" height="2" fill="currentColor" />
          <rect x="5" y="5" width="2" height="2" fill="currentColor" />
          <rect x="9" y="5" width="2" height="2" fill="currentColor" />
          <rect x="7" y="7" width="2" height="2" fill="currentColor" />
          <rect x="5" y="9" width="2" height="2" fill="currentColor" />
          <rect x="9" y="9" width="2" height="2" fill="currentColor" />
          <rect x="3" y="11" width="2" height="2" fill="currentColor" />
          <rect x="11" y="11" width="2" height="2" fill="currentColor" />
        </svg>
      );
  }
}

export interface HeroesScreenProps {
  isPortrait: boolean;
  roster: PlayerRosterSaveData;
  archiveState: ArchiveState;
  onUpdateArchiveState: (patch: Partial<ArchiveState>) => void;
  onOpenRiderDetails: (riderId: string) => void;
  onOpenSpriteLab?: () => void;
  onOpenBattlePreview?: () => void;
  onBack: () => void;
  onHome: () => void;
  onReturnToTitle: () => void;
}

export default function HeroesScreen({
  isPortrait,
  roster,
  archiveState,
  onUpdateArchiveState,
  onOpenRiderDetails,
  onOpenSpriteLab,
  onOpenBattlePreview,
  onBack,
  onHome,
  onReturnToTitle,
}: HeroesScreenProps) {
  const { lang } = useLanguage();
  const t = UI_STRINGS[lang];
  const [filterOpen, setFilterOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [isTabHidden, setIsTabHidden] = useState<boolean>(
    typeof document !== 'undefined' ? document.hidden : false
  );
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  const [visibleIds, setVisibleIds] = useState<ReadonlySet<string>>(
    () => new Set(RIDER_DATABASE.map((r) => r.id))
  );

  const gridScrollRef = useRef<HTMLDivElement | null>(null);
  const qualityMode = useMemo(() => loadHomePreferences().quality, []);

  const ownedCount = useMemo(
    () =>
      RIDER_DATABASE.filter(
        (r) => roster.ownedRiders[r.id]?.ownershipStatus === 'OWNED'
      ).length,
    [roster]
  );

  const displayedRiders = useMemo(
    () => filterAndSortRiders(RIDER_DATABASE, roster, archiveState),
    [roster, archiveState]
  );

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (archiveState.elementFilter !== 'ALL') count++;
    if (archiveState.classFilter !== 'ALL') count++;
    if (archiveState.ownershipFilter !== 'ALL') count++;
    if (archiveState.rarityFilter !== 'ALL') count++;
    if ((archiveState.searchQuery ?? '').trim().length > 0) count++;
    return count;
  }, [archiveState]);

  // Restore saved scroll position once on mount
  useEffect(() => {
    const el = gridScrollRef.current;
    if (el && archiveState.scrollTop > 0) {
      el.scrollTop = archiveState.scrollTop;
    }
    // Intentionally run on mount only to restore previous scroll offset
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Track tab visibility and OS reduced-motion preference
  useEffect(() => {
    const onVisChange = () => setIsTabHidden(document.hidden);
    document.addEventListener('visibilitychange', onVisChange);

    const mq = window.matchMedia
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
    const onMotionChange = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    if (mq) {
      if (typeof mq.addEventListener === 'function') {
        mq.addEventListener('change', onMotionChange);
      } else {
        mq.addListener(onMotionChange);
      }
    }

    return () => {
      document.removeEventListener('visibilitychange', onVisChange);
      if (mq) {
        if (typeof mq.removeEventListener === 'function') {
          mq.removeEventListener('change', onMotionChange);
        } else {
          mq.removeListener(onMotionChange);
        }
      }
    };
  }, []);

  // Single shared IntersectionObserver to pause animations for off-screen cards
  useEffect(() => {
    const root = gridScrollRef.current;
    if (!root || typeof IntersectionObserver === 'undefined') {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        setVisibleIds((prev) => {
          let changed = false;
          const next = new Set(prev);
          for (const entry of entries) {
            const id = (entry.target as HTMLElement).getAttribute('data-card-slot');
            if (!id) continue;
            if (entry.isIntersecting && !next.has(id)) {
              next.add(id);
              changed = true;
            } else if (!entry.isIntersecting && next.has(id)) {
              next.delete(id);
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      },
      { root, rootMargin: '60px 0px', threshold: 0.01 }
    );

    const slots = root.querySelectorAll('[data-card-slot]');
    slots.forEach((slot) => observer.observe(slot));

    return () => {
      observer.disconnect();
    };
  }, [displayedRiders]);

  // Close transient panels on Escape key
  useEffect(() => {
    if (!filterOpen && !menuOpen) {
      return;
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFilterOpen(false);
        setMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [filterOpen, menuOpen]);

  const handleScroll = useCallback(() => {
    const el = gridScrollRef.current;
    if (el) {
      onUpdateArchiveState({ scrollTop: el.scrollTop });
    }
  }, [onUpdateArchiveState]);

  const handleResetFilters = useCallback(() => {
    onUpdateArchiveState({
      elementFilter: 'ALL',
      classFilter: 'ALL',
      ownershipFilter: 'ALL',
      rarityFilter: 'ALL',
      searchQuery: '',
    });
  }, [onUpdateArchiveState]);

  const handleSelectRider = useCallback(
    (riderId: string) => {
      onOpenRiderDetails(riderId);
    },
    [onOpenRiderDetails]
  );

  const globalAnimActive = !isPortrait && !isTabHidden && !prefersReducedMotion;

  return (
    <section
      className={`archive-shell ${!globalAnimActive ? 'animations-paused' : ''}`}
      aria-label="Rider Archive Heroes Collection"
    >
      {/* Subtle dark metallic pixel grid backdrop */}
      <div className="archive-bg-texture" aria-hidden="true" />

      {/* 1. COMPACT TOP NAVIGATION BAR */}
      <header className="archive-topbar">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={onBack}
            className="archive-icon-btn"
            aria-label="Back"
            title="Back"
          >
            <PixelNavIcon kind="back" />
          </button>

          <div className="min-w-0 leading-tight">
            <h1 className="font-pixel truncate text-[11px] tracking-[0.06em] text-[#E8E9ED] sm:text-xs">
              {t.riderArchive}
            </h1>
            <div className="mt-0.5 flex items-center gap-2 text-[10px] tracking-[0.12em] text-[#D4B477]">
              <span className="whitespace-nowrap">HEISEI GENERATION</span>
              <span aria-hidden="true" className="text-[#303642]">
                ·
              </span>
              <span className="whitespace-nowrap text-[#9299A6] tabular-nums">
                {ownedCount}/{RIDER_DATABASE.length} {t.owned}
              </span>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <LanguageToggle />

          <button
            type="button"
            onClick={() => {
              setFilterOpen((v) => !v);
              setMenuOpen(false);
            }}
            aria-expanded={filterOpen}
            className={`archive-tool-btn ${
              filterOpen || activeFilterCount > 0 ? 'archive-tool-btn-active' : ''
            }`}
          >
            <PixelNavIcon kind="filter" />
            <span className="hidden whitespace-nowrap sm:inline">Filter</span>
            {activeFilterCount > 0 && (
              <span className="font-pixel text-[8px] text-[#D4B477] tabular-nums">
                {activeFilterCount}
              </span>
            )}
          </button>

          <label className="archive-sort-wrap">
            <span className="sr-only">Sort Riders</span>
            <select
              value={archiveState.sortMode}
              onChange={(e) =>
                onUpdateArchiveState({ sortMode: e.target.value as ArchiveSortMode })
              }
              className="archive-sort-select"
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            onClick={onHome}
            className="archive-icon-btn"
            aria-label="Home"
            title="Home"
          >
            <PixelNavIcon kind="home" />
          </button>

          <button
            type="button"
            onClick={() => {
              setMenuOpen((v) => !v);
              setFilterOpen(false);
            }}
            aria-expanded={menuOpen}
            aria-label="Archive menu"
            title="Menu"
            className={`archive-icon-btn ${menuOpen ? 'archive-tool-btn-active' : ''}`}
          >
            <PixelNavIcon kind="menu" />
          </button>
        </div>
      </header>

      {/* Lightweight Collapsible Filter Panel */}
      {filterOpen && (
        <div
          className="archive-popover archive-filter-panel"
          role="region"
          aria-label="Filter Riders"
        >
          <div className="flex items-center justify-between border-b border-[#303642] pb-2">
            <div className="flex items-center gap-2">
              <span className="font-pixel text-[9px] tracking-[0.06em] text-[#D4B477]">
                FILTERS
              </span>
              <span className="text-[11px] text-[#9299A6] tabular-nums">
                {displayedRiders.length} of {RIDER_DATABASE.length}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleResetFilters}
                className="archive-link-btn"
              >
                Reset
              </button>
              <button
                type="button"
                onClick={() => setFilterOpen(false)}
                className="archive-mini-icon-btn"
                aria-label="Close filters"
              >
                <PixelNavIcon kind="close" />
              </button>
            </div>
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            {/* Class Filter */}
            <div>
              <div className="mb-1.5 text-[10px] font-semibold tracking-[0.08em] text-[#9299A6]">
                CLASS
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => onUpdateArchiveState({ classFilter: 'ALL' })}
                  className={`archive-seg-btn ${
                    archiveState.classFilter === 'ALL' ? 'archive-seg-btn-active' : ''
                  }`}
                >
                  All
                </button>
                {CLASS_ORDER.map((cls) => (
                  <button
                    key={cls}
                    type="button"
                    onClick={() => onUpdateArchiveState({ classFilter: cls })}
                    className={`archive-seg-btn ${
                      archiveState.classFilter === cls ? 'archive-seg-btn-active' : ''
                    }`}
                  >
                    <PixelClassIcon riderClass={cls} className="h-3 w-3" />
                    <span>{lang === 'th' ? CLASS_LABELS_TH[cls] : RIDER_CLASSES[cls].displayName}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Ownership Filter */}
            <div>
              <div className="mb-1.5 text-[10px] font-semibold tracking-[0.08em] text-[#9299A6]">
                OWNERSHIP
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'ALL', label: 'All' },
                    { id: 'OWNED', label: 'Owned' },
                    { id: 'UNOWNED', label: 'Unowned' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateArchiveState({ ownershipFilter: opt.id })}
                    className={`archive-seg-btn ${
                      archiveState.ownershipFilter === opt.id ? 'archive-seg-btn-active' : ''
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Rarity Filter */}
            <div>
              <div className="mb-1.5 text-[10px] font-semibold tracking-[0.08em] text-[#9299A6]">
                RARITY
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => onUpdateArchiveState({ rarityFilter: 'ALL' })}
                  className={`archive-seg-btn ${
                    archiveState.rarityFilter === 'ALL' ? 'archive-seg-btn-active' : ''
                  }`}
                >
                  All
                </button>
                {RARITY_ORDER.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => onUpdateArchiveState({ rarityFilter: r })}
                    className={`archive-seg-btn ${
                      archiveState.rarityFilter === r ? 'archive-seg-btn-active' : ''
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#303642]/70 pt-2.5 text-[11px] text-[#9299A6]">
            <span>
              {archiveState.previewRarities
                ? 'Frame Preview active — sample tiers shown without modifying Rider data.'
                : 'Unassigned Riders appear under All Rarities.'}
            </span>
            <button
              type="button"
              onClick={() =>
                onUpdateArchiveState({ previewRarities: !archiveState.previewRarities })
              }
              aria-pressed={archiveState.previewRarities}
              className={`archive-seg-btn ${
                archiveState.previewRarities ? 'archive-seg-btn-active' : ''
              }`}
            >
              Frame Preview: {archiveState.previewRarities ? 'On' : 'Off'}
            </button>
          </div>
        </div>
      )}

      {/* Compact Quick Menu Popover */}
      {menuOpen && (
        <div
          className="archive-popover archive-menu-panel"
          role="menu"
          aria-label="Archive quick menu"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              onUpdateArchiveState({ previewRarities: !archiveState.previewRarities });
            }}
            className="archive-menu-item"
          >
            <span>Rarity Frame Preview</span>
            <span className="text-[10px] text-[#D4B477]">
              {archiveState.previewRarities ? 'Sample On' : 'Off'}
            </span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              handleResetFilters();
              setMenuOpen(false);
            }}
            className="archive-menu-item"
          >
            <span>Reset Filters</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              onHome();
            }}
            className="archive-menu-item"
          >
            <span>Home Lobby</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              onReturnToTitle();
            }}
            className="archive-menu-item"
          >
            <span>Title Screen</span>
          </button>
          {onOpenSpriteLab && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                onOpenSpriteLab();
              }}
              className="archive-menu-item"
            >
              <span>Battle Sprite Lab</span>
              <span className="text-[10px] text-[#45D9FF]">DEV</span>
            </button>
          )}
          {onOpenBattlePreview && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                onOpenBattlePreview();
              }}
              className="archive-menu-item"
            >
              <span>Battle Scene Preview</span>
              <span className="text-[10px] text-[#D4B477]">DEV</span>
            </button>
          )}
        </div>
      )}

      {/* 2. MAIN WORKSPACE: LEFT VERTICAL ATTRIBUTE RAIL + RIGHT RIDER GRID */}
      <div className="archive-body">
        {/* Compact Vertical Attribute Filter Bar */}
        <aside className="archive-element-rail" aria-label="Filter by Attribute">
          <button
            type="button"
            onClick={() => onUpdateArchiveState({ elementFilter: 'ALL' })}
            aria-pressed={migrateAttributeFilter(archiveState.elementFilter) === 'ALL'}
            className={`archive-elem-btn ${
              migrateAttributeFilter(archiveState.elementFilter) === 'ALL'
                ? 'archive-elem-btn-active'
                : ''
            }`}
            title="All Attributes"
          >
            <span className="font-pixel text-[8px] tracking-wider">ALL</span>
          </button>

          {ATTRIBUTE_ORDER.map((attr) => {
            const meta = ATTRIBUTES[attr];
            const isActive = migrateAttributeFilter(archiveState.elementFilter) === attr;
            return (
              <button
                key={attr}
                type="button"
                onClick={() => onUpdateArchiveState({ elementFilter: attr })}
                aria-pressed={isActive}
                aria-label={meta.displayName}
                title={meta.displayName}
                className={`archive-elem-btn ${isActive ? 'archive-elem-btn-active' : ''}`}
                style={isActive ? { borderColor: meta.color } : undefined}
              >
                <AttributeIcon attribute={attr} size="md" />
                <span className="archive-elem-label">
                  {lang === 'th' ? ATTRIBUTE_LABELS_TH[attr] : meta.displayName}
                </span>
              </button>
            );
          })}
        </aside>

        {/* Responsive Rider Card Grid Container */}
        <div
          ref={gridScrollRef}
          onScroll={handleScroll}
          className="archive-grid-scroll"
          onClick={(e) => {
            if (e.target === e.currentTarget && (filterOpen || menuOpen)) {
              setFilterOpen(false);
              setMenuOpen(false);
            }
          }}
        >
          {/* Quiet inline count / active preview strip */}
          <div className="archive-grid-meta">
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#9299A6]">
              <input
                type="search"
                value={archiveState.searchQuery ?? ''}
                onChange={(e) => onUpdateArchiveState({ searchQuery: e.target.value })}
                placeholder={lang === 'th' ? 'ค้นหาชื่อไรเดอร์...' : 'Search Riders...'}
                aria-label={lang === 'th' ? 'ค้นหาชื่อไรเดอร์' : 'Search Riders'}
                className="w-[140px] border border-[#303641] bg-[#0C0E12] px-2 py-1 text-[10px] text-[#F3E6C9] placeholder:text-[#525C6E] focus:border-[#C9A353] focus:outline-none sm:w-[180px]"
              />
              <span className="tabular-nums text-[#E8E9ED]">
                {displayedRiders.length}
                {displayedRiders.length !== RIDER_DATABASE.length
                  ? ` / ${RIDER_DATABASE.length}`
                  : ''}{' '}
                {t.ridersCount}
              </span>
              {migrateAttributeFilter(archiveState.elementFilter) !== 'ALL' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {(() => {
                      const activeAttr = migrateAttributeFilter(archiveState.elementFilter);
                      if (activeAttr === 'ALL') return '';
                      return lang === 'th'
                        ? ATTRIBUTE_LABELS_TH[activeAttr]
                        : ATTRIBUTES[activeAttr].displayName;
                    })()}
                  </span>
                </>
              )}
              {archiveState.classFilter !== 'ALL' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {lang === 'th'
                      ? CLASS_LABELS_TH[archiveState.classFilter]
                      : RIDER_CLASSES[archiveState.classFilter].displayName}
                  </span>
                </>
              )}
              {archiveState.ownershipFilter !== 'ALL' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {archiveState.ownershipFilter === 'OWNED' ? t.owned : t.notOwned}
                  </span>
                </>
              )}
              {archiveState.rarityFilter !== 'ALL' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{archiveState.rarityFilter}</span>
                </>
              )}
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="archive-link-btn ml-1"
                >
                  Reset
                </button>
              )}
            </div>

            {archiveState.previewRarities && (
              <span className="text-[10px] tracking-[0.06em] text-[#D4B477]">
                Sample Frame Preview Active
              </span>
            )}
          </div>

          {displayedRiders.length > 0 ? (
            <div className="archive-card-grid" role="list" aria-label="Heisei Rider Cards">
              {displayedRiders.map((rider) => {
                const record = roster.ownedRiders[rider.id];
                const isSelected = archiveState.selectedRiderId === rider.id;
                const displayRarity = resolveDisplayRarity(rider, archiveState.previewRarities, roster);
                const isPreviewRarity = Boolean(
                  !rider.rarity && archiveState.previewRarities && displayRarity
                );
                // On LOW quality setting, prioritize animation only on the selected card
                const allowCardAnim =
                  globalAnimActive && (qualityMode === 'HIGH' || isSelected);

                return (
                  <div key={rider.id} data-card-slot={rider.id} role="listitem">
                    <RiderCard
                      rider={rider}
                      playerRecord={record}
                      displayRarity={displayRarity}
                      isPreviewRarity={isPreviewRarity}
                      selected={isSelected}
                      animated={allowCardAnim}
                      reducedMotion={prefersReducedMotion}
                      isVisible={visibleIds.has(rider.id)}
                      onSelect={handleSelectRider}
                    />
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="archive-empty-state" role="status">
              <div className="font-pixel text-xs text-[#D4B477]">NO RIDERS FOUND</div>
              <p className="mt-2 max-w-sm text-xs leading-relaxed text-[#9299A6]">
                No Heisei Riders match the active Attribute, Class, Ownership, or Rarity filters.
              </p>
              <button
                type="button"
                onClick={handleResetFilters}
                className="archive-action-btn mt-4"
              >
                Reset Filters
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
