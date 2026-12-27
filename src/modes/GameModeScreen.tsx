/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Cookie Run: Kingdom-inspired location-based Game Mode selection screen
 * styled strictly in the PIXEL RIDER HEROES Dark Premium Pixel RPG aesthetic.
 *
 * Only connects implemented destinations (Adventure, Resource Dungeons, Team Formation).
 * Unimplemented modes (Skill Training, Arena) remain visibly locked/unavailable.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { WheelEvent } from 'react';
import { ChevronLeft, ChevronRight, Lock } from 'lucide-react';
import { GAME_MODE_COVER_ASSETS } from '../assets/dungeonAssetRegistry';
import { LanguageToggle, useLanguage } from '../i18n';
import { ProgressionItemIcon } from '../ProgressionItemIcon';
import {
  GOLD_ITEM_ID,
  SKILL_TRAINING_DUNGEON_CONFIG,
} from '../progression/itemDatabase';
import type { PlayerInventoryState } from '../progression/itemDatabase';
import { getDungeonCatalogMetadata } from '../progression/equipmentFarming';
import { MODE_UI_TEXT } from './modeI18n';

export type GameModeCardId =
  | 'adventure'
  | 'resource_dungeons'
  | 'team_formation'
  | 'skill_training'
  | 'arena';

interface GameModeDestination {
  readonly id: GameModeCardId;
  readonly indexLabel: string;
  readonly title: string;
  readonly desc: string;
  readonly statusText: string;
  readonly accentHex: string;
  readonly borderHex: string;
  readonly imageSrc: string | null;
  readonly fallbackGradient: string;
  readonly available: boolean;
  readonly actionLabel?: string;
}

export interface GameModeScreenProps {
  inventory: PlayerInventoryState;
  initialScrollLeft: number;
  selectedModeId: GameModeCardId;
  onScrollChange: (scrollLeft: number) => void;
  onSelectModeId: (id: GameModeCardId) => void;
  onBack: () => void;
  onHome: () => void;
  onOpenAdventure: () => void;
  onOpenDungeons: () => void;
  onOpenTeam: () => void;
}

function ModeDestinationArtwork({
  src,
  alt,
  fallbackGradient,
  accentHex,
  locked,
  iconType,
}: {
  src: string | null;
  alt: string;
  fallbackGradient: string;
  accentHex: string;
  locked: boolean;
  iconType: GameModeCardId;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className="relative flex h-full w-full items-center justify-center overflow-hidden"
        style={{ background: fallbackGradient }}
        aria-hidden="true"
      >
        {/* Crisp architectural stepped-pixel silhouette when environment artwork is not yet created */}
        <svg
          viewBox="0 0 160 120"
          className="h-full w-full opacity-55"
          preserveAspectRatio="xMidYMid slice"
          shapeRendering="crispEdges"
        >
          <rect x="0" y="92" width="160" height="28" fill="#0C0E12" />
          <rect x="0" y="88" width="160" height="4" fill="#181C24" />
          {iconType === 'skill_training' ? (
            <>
              <rect x="36" y="42" width="88" height="46" fill="#181C24" />
              <rect x="44" y="28" width="72" height="16" fill="#222731" />
              <rect x="64" y="20" width="32" height="10" fill="#303642" />
              <rect x="70" y="48" width="20" height="40" fill="#0C0E12" />
              <rect x="74" y="52" width="12" height="26" fill={accentHex} opacity="0.32" />
              <rect x="20" y="58" width="18" height="30" fill="#141820" />
              <rect x="122" y="58" width="18" height="30" fill="#141820" />
            </>
          ) : (
            <>
              <rect x="18" y="34" width="24" height="54" fill="#181C24" />
              <rect x="118" y="34" width="24" height="54" fill="#181C24" />
              <rect x="42" y="48" width="76" height="40" fill="#222731" />
              <rect x="58" y="36" width="44" height="14" fill="#303642" />
              <rect x="68" y="56" width="24" height="32" fill="#0C0E12" />
              <rect x="72" y="60" width="16" height="24" fill={accentHex} opacity="0.28" />
            </>
          )}
        </svg>
        <div
          className={`absolute inset-0 ${locked ? 'bg-[#0C0E12]/40' : ''}`}
        />
      </div>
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
      onError={() => setFailed(true)}
      className={`pixel-art block h-full w-full object-cover object-center transition-transform duration-200 ${
        locked ? 'grayscale-[65%] brightness-[0.6]' : 'group-hover:scale-[1.03]'
      }`}
    />
  );
}

export default function GameModeScreen({
  inventory,
  initialScrollLeft,
  selectedModeId,
  onScrollChange,
  onSelectModeId,
  onBack,
  onHome,
  onOpenAdventure,
  onOpenDungeons,
  onOpenTeam,
}: GameModeScreenProps) {
  const { lang } = useLanguage();
  const t = MODE_UI_TEXT[lang];
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(true);

  // Derive real dungeon unlock summary strictly from authoritative catalog
  const dungeonCatalog = getDungeonCatalogMetadata(inventory);
  const totalUnlockedDifficulties = dungeonCatalog.reduce(
    (sum, d) => sum + d.difficulties.filter((diff) => diff.unlocked).length,
    0
  );
  const totalDifficulties = dungeonCatalog.reduce((sum, d) => sum + d.difficulties.length, 0);

  const destinations: readonly GameModeDestination[] = [
    {
      id: 'adventure',
      indexLabel: '01',
      title: t.modeAdventureTitle,
      desc: t.modeAdventureDesc,
      statusText: t.modeAdventureStatus,
      accentHex: '#F97316',
      borderHex: 'rgba(249, 115, 22, 0.58)',
      imageSrc: GAME_MODE_COVER_ASSETS.adventure,
      fallbackGradient: 'linear-gradient(180deg, #24130f 0%, #3d1d12 52%, #0c0e12 100%)',
      available: true,
      actionLabel: t.enter,
    },
    {
      id: 'resource_dungeons',
      indexLabel: '02',
      title: t.modeDungeonTitle,
      desc: t.modeDungeonDesc,
      statusText: `${t.modeDungeonStatus} · ${totalUnlockedDifficulties}/${totalDifficulties} ${t.activeCount}`,
      accentHex: '#D4B477',
      borderHex: 'rgba(212, 180, 119, 0.72)',
      imageSrc: GAME_MODE_COVER_ASSETS.resourceDungeons,
      fallbackGradient: 'linear-gradient(180deg, #1b1114 0%, #2b1418 52%, #0c0e12 100%)',
      available: true,
      actionLabel: t.open,
    },
    {
      id: 'team_formation',
      indexLabel: '03',
      title: t.modeTeamTitle,
      desc: t.modeTeamDesc,
      statusText: t.modeTeamStatus,
      accentHex: '#38BDF8',
      borderHex: 'rgba(56, 189, 248, 0.52)',
      imageSrc: GAME_MODE_COVER_ASSETS.teamFormation,
      fallbackGradient: 'linear-gradient(180deg, #131922 0%, #1a2636 52%, #0c0e12 100%)',
      available: true,
      actionLabel: t.open,
    },
    {
      id: 'skill_training',
      indexLabel: '04',
      title: t.modeSkillTitle,
      desc: t.modeSkillDesc,
      statusText: `${t.modeSkillStatus} · ${SKILL_TRAINING_DUNGEON_CONFIG.difficulties.length}`,
      accentHex: '#A855F7',
      borderHex: '#303642',
      imageSrc: GAME_MODE_COVER_ASSETS.skillTraining,
      fallbackGradient: 'linear-gradient(180deg, #171321 0%, #221a30 52%, #0c0e12 100%)',
      available: false,
    },
    {
      id: 'arena',
      indexLabel: '05',
      title: t.modeArenaTitle,
      desc: t.modeArenaDesc,
      statusText: t.modeArenaStatus,
      accentHex: '#647084',
      borderHex: '#303642',
      imageSrc: GAME_MODE_COVER_ASSETS.arena,
      fallbackGradient: 'linear-gradient(180deg, #14161c 0%, #1e222b 52%, #0c0e12 100%)',
      available: false,
    },
  ];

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

  const handleActivateCard = useCallback(
    (dest: GameModeDestination) => {
      onSelectModeId(dest.id);
      if (!dest.available) return;
      if (dest.id === 'adventure') onOpenAdventure();
      if (dest.id === 'resource_dungeons') onOpenDungeons();
      if (dest.id === 'team_formation') onOpenTeam();
    },
    [onOpenAdventure, onOpenDungeons, onOpenTeam, onSelectModeId]
  );

  return (
    <section
      className="fixed inset-0 flex h-full w-full flex-col overflow-hidden bg-[#0C0E12] text-[#E8E9ED]"
      aria-label={t.gameModesTitle}
    >
      {/* Subtle architectural dark grid backdrop (pure static CSS, zero animation loops) */}
      <div
        className="pointer-events-none absolute inset-0 opacity-35"
        style={{
          backgroundImage:
            'radial-gradient(circle at 50% 0%, rgba(212,180,119,0.09) 0%, transparent 55%), linear-gradient(180deg, rgba(24,28,36,0.4) 0%, #0C0E12 100%)',
        }}
        aria-hidden="true"
      />

      {/* Top Navigation Bar */}
      <header className="relative z-10 flex h-12 shrink-0 items-center justify-between gap-4 border-b-2 border-[#303642] bg-[#181C24]/95 px-3 sm:h-14 sm:px-5">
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
              {t.gameModesTitle}
            </h1>
            <p className="hidden truncate text-[11px] text-[#9299A6] sm:block">
              {t.gameModesSubtitle}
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

      {/* Main Horizontally Scrollable Destination Deck */}
      <div className="relative z-10 flex min-h-0 flex-1 items-center">
        {/* Desktop left scroll control */}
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
          {destinations.map((dest) => {
            const isSelected = selectedModeId === dest.id;
            return (
              <button
                key={dest.id}
                type="button"
                disabled={!dest.available}
                onClick={() => handleActivateCard(dest)}
                aria-pressed={isSelected}
                data-mode-card={dest.id}
                className={`group relative flex h-full max-h-[440px] w-[240px] shrink-0 flex-col overflow-hidden border-2 bg-[#181C24] text-left transition-transform duration-200 focus-visible:outline-2 focus-visible:outline-[#D4B477] sm:w-[276px] lg:w-[300px] ${
                  dest.available
                    ? 'cursor-pointer hover:-translate-y-1 active:translate-y-0'
                    : 'cursor-not-allowed opacity-75'
                }`}
                style={{
                  borderColor: isSelected
                    ? dest.accentHex
                    : dest.available
                      ? dest.borderHex
                      : '#303642',
                  clipPath:
                    'polygon(0 8px, 8px 0, calc(100% - 8px) 0, 100% 8px, 100% calc(100% - 8px), calc(100% - 8px) 100%, 8px 100%, 0 calc(100% - 8px))',
                }}
              >
                {/* Full-bleed illustrated destination background */}
                <div className="relative h-full w-full flex-1 overflow-hidden bg-[#0C0E12]">
                  <ModeDestinationArtwork
                    src={dest.imageSrc}
                    alt={dest.title}
                    fallbackGradient={dest.fallbackGradient}
                    accentHex={dest.accentHex}
                    locked={!dest.available}
                    iconType={dest.id}
                  />

                  {/* Subtle top accent rail */}
                  <div
                    className="pointer-events-none absolute inset-x-0 top-0 h-[3px]"
                    style={{
                      backgroundColor: dest.available ? dest.accentHex : '#303642',
                      opacity: isSelected ? 1 : 0.72,
                    }}
                    aria-hidden="true"
                  />

                  {/* Measured contrast scrim for bottom card copy */}
                  <div
                    className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0C0E12] via-[#0C0E12]/60 to-transparent"
                    aria-hidden="true"
                  />

                  {/* Top unboxed index & availability readout */}
                  <div className="pointer-events-none absolute inset-x-3 top-3 flex items-center justify-between gap-2 text-[11px] font-semibold">
                    <span
                      className="font-pixel text-[10px] tracking-wider tabular-nums"
                      style={{ color: dest.available ? dest.accentHex : '#9299A6' }}
                    >
                      {dest.indexLabel}
                    </span>
                    {!dest.available && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-medium text-[#9299A6]">
                        <Lock className="h-3 w-3" />
                        {t.locked}
                      </span>
                    )}
                  </div>

                  {/* Bottom destination content */}
                  <div className="absolute inset-x-0 bottom-0 flex flex-col gap-1.5 p-3.5 sm:p-4">
                    <div className="text-[11px] font-medium text-[#9299A6]">
                      {dest.statusText}
                    </div>
                    <h2 className="text-base font-bold leading-tight tracking-wide text-[#E8E9ED] sm:text-lg">
                      {dest.title}
                    </h2>
                    <p className="line-clamp-2 text-xs leading-relaxed text-[#C7D5E5]/90">
                      {dest.desc}
                    </p>

                    <div className="mt-1.5 flex items-center justify-between border-t border-[#303642]/85 pt-2.5">
                      {dest.available ? (
                        <span
                          className="text-xs font-bold tracking-wide whitespace-nowrap"
                          style={{ color: dest.accentHex }}
                        >
                          {dest.actionLabel}
                        </span>
                      ) : (
                        <span className="text-xs font-medium text-[#9299A6] whitespace-nowrap">
                          {t.comingSoon}
                        </span>
                      )}
                      {dest.available && (
                        <ChevronRight
                          className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-1"
                          style={{ color: dest.accentHex }}
                        />
                      )}
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Desktop right scroll control */}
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
