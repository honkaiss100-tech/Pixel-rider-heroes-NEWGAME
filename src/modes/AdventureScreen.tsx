/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — S Quality Adventure UI Rebirth
 *
 * Original illustration-driven retro pixel-art campaign & stage selector:
 * - Obsidian #12151B · Steel #303641 · Ancient Gold #C9A353 · Crimson #8F3138 · Ivory #F3E6C9
 * - Two-region always-landscape expedition board (568×320 → 2560×1080)
 * - Uses existing authorized Burning Church backdrops with distinct temporary per-stage crops
 * - Uses shared monster asset registry (resolveMonsterAssetEntry) for real wave encounter portraits
 *   (dedicated PNG portraits for Bat Monster & Spider Boss; controlled Pose 1 crops for regular monsters)
 * - Uses existing ProgressionItemIcon for authoritative Gold/EXP rewards
 */

import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  Home,
  Lock,
  Shield,
  Skull,
  Swords,
} from 'lucide-react';
import {
  CAMPAIGN_CHAPTERS,
  CAMPAIGN_DIFFICULTY_PROFILES,
  evaluateStageStatus,
  getCampaignStageById,
  getChapterProgressSummary,
  getChapterStages,
  getStageRewardTable,
  isStageEnterable,
} from '../battleData';
import type {
  CampaignDifficultyId,
  CampaignStageDefinition,
} from '../battleData';
import type { EnemyEncounterDefinition } from '../combatState';
import { LanguageToggle, useLanguage } from '../i18n';
import { GOLD_ITEM_ID } from '../progression/itemDatabase';
import type { PlayerInventoryState } from '../progression/itemDatabase';
import { ProgressionItemIcon } from '../ProgressionItemIcon';
import { resolveMonsterAssetEntry } from '../monsterDatabase';
import type { MonsterAssetRegistryEntry } from '../monsterDatabase';
import { MODE_UI_TEXT } from './modeI18n';
import burningChurchAltBg from '../assets/images/kuuga_burning_church_bg_1798126402455.jpg';

export interface AdventureScreenProps {
  inventory: PlayerInventoryState;
  initialStageId?: string | null;
  onBack: () => void;
  onHome: () => void;
  onSelectStageForTeam: (stageId: string) => void;
}

const DIFFICULTY_ORDER: readonly CampaignDifficultyId[] = ['NORMAL', 'HARD', 'HELL'];

/**
 * Temporary per-stage visual crop presets derived solely from the two authorized
 * Chapter 01 Burning Church artworks until dedicated per-stage illustrations exist.
 */
interface StageArtCropPreset {
  readonly useAltArt?: boolean;
  readonly position: string;
  readonly scale: number;
  readonly tintClass: string;
}

const STAGE_ART_CROPS: Readonly<Record<string, StageArtCropPreset>> = Object.freeze({
  '1-1': { position: '18% 62%', scale: 1.25, tintClass: 'bg-[#12151B]/22' },
  '1-2': { position: '38% 58%', scale: 1.32, tintClass: 'bg-[#1B1618]/24' },
  '1-3': { position: '62% 55%', scale: 1.28, tintClass: 'bg-[#161922]/24' },
  '1-4': { position: '80% 48%', scale: 1.35, tintClass: 'bg-[#21151B]/26' },
  '1-5': { useAltArt: true, position: '50% 42%', scale: 1.18, tintClass: 'bg-[#2A1018]/30' },
  '1-6': { position: '28% 36%', scale: 1.38, tintClass: 'bg-[#18141A]/24' },
  '1-7': { position: '74% 66%', scale: 1.32, tintClass: 'bg-[#1C1616]/26' },
  '1-8': { position: '52% 28%', scale: 1.42, tintClass: 'bg-[#201319]/28' },
  '1-9': { position: '48% 52%', scale: 1.24, tintClass: 'bg-[#2A1216]/32' },
  '1-10': { useAltArt: true, position: '50% 24%', scale: 1.26, tintClass: 'bg-[#2D0F16]/34' },
});

function resolveStageArtCrop(stage: CampaignStageDefinition): StageArtCropPreset & { src: string } {
  const shortCode = stage.stageCode.replace('STAGE ', '').trim();
  const preset = STAGE_ART_CROPS[shortCode] ?? {
    position: '50% 50%',
    scale: 1.15,
    tintClass: 'bg-[#12151B]/25',
  };
  return {
    ...preset,
    src: preset.useAltArt ? burningChurchAltBg : stage.backgroundAsset,
  };
}

interface GroupedMonsterEntry {
  readonly key: string;
  readonly displayName: string;
  readonly count: number;
  readonly registry: MonsterAssetRegistryEntry | null;
}

/** Groups duplicate monster archetypes within a single wave preserving order & exact quantities. */
function groupWaveEnemies(enemies: readonly EnemyEncounterDefinition[]): GroupedMonsterEntry[] {
  const map = new Map<string, GroupedMonsterEntry>();
  for (const spawn of enemies) {
    const registry = resolveMonsterAssetEntry(spawn.enemyId, spawn.battleSpriteAsset ?? null);
    const key = registry?.archetypeId ?? spawn.displayName.toLowerCase();
    const existing = map.get(key);
    if (existing) {
      map.set(key, { ...existing, count: existing.count + 1 });
    } else {
      map.set(key, {
        key,
        displayName: registry?.displayName ?? spawn.displayName,
        count: 1,
        registry,
      });
    }
  }
  return Array.from(map.values());
}

/**
 * Renders an approved monster portrait from the shared registry.
 * Uses standalone portrait PNGs for Bat Monster & Spider Boss, and controlled
 * Pose 1 single-frame upper-body crops for the 4 regular monster sprite sheets.
 * Never displays the entire 4×4 sheet and never renders dummy silhouettes.
 */
function MonsterEncounterPortrait({
  registry,
  displayName,
  sizeClass,
  featured = false,
}: {
  registry: MonsterAssetRegistryEntry | null;
  displayName: string;
  sizeClass: string;
  featured?: boolean;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  const dedicatedPortrait = registry?.portraitAsset ?? null;
  const sheetSrc = registry?.spriteSheetAsset ?? null;
  const src = dedicatedPortrait ?? sheetSrc;

  if (!src || failedSrc === src) {
    return (
      <div
        className={`flex shrink-0 items-center justify-center border border-[#303641] bg-[#0C0E12] text-[#9AA1AD] ${sizeClass}`}
        aria-label={displayName}
      >
        <Skull className="h-4 w-4" />
      </div>
    );
  }

  // Standalone approved portrait (Bat Monster & Spider Boss)
  if (dedicatedPortrait) {
    return (
      <img
        src={dedicatedPortrait}
        alt={displayName}
        draggable={false}
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailedSrc(dedicatedPortrait)}
        data-monster-portrait-source="dedicated"
        data-monster-archetype={registry?.archetypeId}
        className={`pixel-art block shrink-0 select-none ${
          featured ? 'object-contain object-bottom' : 'object-cover object-top'
        } ${sizeClass}`}
      />
    );
  }

  // Controlled single-frame Pose 1 crop from 4×4 RGBA master sheet
  const crop = registry?.portraitCrop ?? {
    columns: 4,
    rows: 4,
    frameIndex: 1,
    cropX: 50,
    cropY: 36,
    cropScale: 2.0,
  };
  const zeroIdx = Math.max(0, crop.frameIndex - 1);
  const col = zeroIdx % crop.columns;
  const row = Math.floor(zeroIdx / crop.columns);

  return (
    <div
      className={`relative shrink-0 overflow-hidden select-none ${sizeClass}`}
      data-monster-portrait-source="sheet_crop"
      data-monster-archetype={registry?.archetypeId}
      data-portrait-frame={crop.frameIndex}
      aria-label={displayName}
    >
      <div
        className="h-full w-full"
        style={{
          transformOrigin: `${crop.cropX}% ${crop.cropY}%`,
          transform: featured ? `scale(1.25)` : `scale(${crop.cropScale})`,
        }}
      >
        <img
          src={src}
          alt={displayName}
          draggable={false}
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailedSrc(src)}
          className="pixel-art block max-w-none select-none"
          style={{
            width: `${crop.columns * 100}%`,
            height: `${crop.rows * 100}%`,
            transform: `translate3d(-${(col / crop.columns) * 100}%, -${(row / crop.rows) * 100}%, 0)`,
          }}
        />
      </div>
    </div>
  );
}

/** Resolves the featured monster to spotlight inside the illustrated card/diorama. */
function resolveFeaturedStageMonster(stage: CampaignStageDefinition): GroupedMonsterEntry | null {
  const bossWave = stage.waves.find((w) => w.isBossWave);
  if (bossWave && bossWave.enemies.length > 0) {
    const grouped = groupWaveEnemies(bossWave.enemies);
    const bossMatch = grouped.find(
      (g) => g.registry?.roleId === 'CHAPTER_BOSS' || g.registry?.roleId === 'MINI_BOSS'
    );
    return bossMatch ?? grouped[0] ?? null;
  }
  const lastWave = stage.waves[stage.waves.length - 1];
  if (lastWave && lastWave.enemies.length > 0) {
    const grouped = groupWaveEnemies(lastWave.enemies);
    return grouped[grouped.length - 1] ?? grouped[0] ?? null;
  }
  return null;
}

export default function AdventureScreen({
  inventory,
  initialStageId,
  onBack,
  onHome,
  onSelectStageForTeam,
}: AdventureScreenProps) {
  const { lang } = useLanguage();
  const copy = MODE_UI_TEXT[lang];
  const clearedStageIds = useMemo(
    () => (Array.isArray(inventory.clearedStageIds) ? inventory.clearedStageIds : []),
    [inventory.clearedStageIds]
  );

  const [selectedChapterId, setSelectedChapterId] = useState<string>(
    CAMPAIGN_CHAPTERS[0]?.chapterId ?? ''
  );
  const [selectedDifficulty, setSelectedDifficulty] = useState<CampaignDifficultyId>('NORMAL');

  const activeChapter = useMemo(
    () =>
      CAMPAIGN_CHAPTERS.find((c) => c.chapterId === selectedChapterId) ??
      CAMPAIGN_CHAPTERS[0] ??
      null,
    [selectedChapterId]
  );

  const chapterStages = useMemo(
    () => (activeChapter ? getChapterStages(activeChapter.chapterId) : []),
    [activeChapter]
  );

  const progressSummary = useMemo(
    () =>
      activeChapter
        ? getChapterProgressSummary(activeChapter.chapterId, clearedStageIds)
        : null,
    [activeChapter, clearedStageIds]
  );

  const totalChapterWaves = useMemo(
    () => chapterStages.reduce((sum, s) => sum + s.waves.length, 0),
    [chapterStages]
  );

  const [selectedStageId, setSelectedStageId] = useState<string>(() => {
    if (initialStageId && getCampaignStageById(initialStageId)) {
      return initialStageId;
    }
    const summary = activeChapter
      ? getChapterProgressSummary(activeChapter.chapterId, clearedStageIds)
      : null;
    return (
      summary?.nextUnlockedStageId ??
      chapterStages[chapterStages.length - 1]?.stageId ??
      chapterStages[0]?.stageId ??
      ''
    );
  });

  const selectedStage: CampaignStageDefinition | null = useMemo(() => {
    const match = chapterStages.find((s) => s.stageId === selectedStageId);
    return match ?? chapterStages[0] ?? null;
  }, [chapterStages, selectedStageId]);

  const selectedStatus = selectedStage
    ? evaluateStageStatus(selectedStage.stageId, clearedStageIds)
    : 'UNAVAILABLE';
  const canEnterSelected = selectedStage
    ? isStageEnterable(selectedStage.stageId, clearedStageIds) &&
      CAMPAIGN_DIFFICULTY_PROFILES[selectedDifficulty].available
    : false;
  const selectedRewardTable = selectedStage
    ? getStageRewardTable(selectedStage.rewardTableId)
    : null;
  const selectedArt = selectedStage ? resolveStageArtCrop(selectedStage) : null;
  const selectedFeaturedMonster = useMemo(
    () => (selectedStage ? resolveFeaturedStageMonster(selectedStage) : null),
    [selectedStage]
  );

  const missingPrereqCodes = useMemo(() => {
    if (!selectedStage) return [];
    const clearedSet = new Set(clearedStageIds);
    return selectedStage.prerequisiteStageIds
      .filter((id) => !clearedSet.has(id))
      .map((id) => getCampaignStageById(id)?.stageCode ?? id);
  }, [selectedStage, clearedStageIds]);

  const statusMeta = (status: ReturnType<typeof evaluateStageStatus>) => {
    switch (status) {
      case 'CLEARED':
        return {
          label: copy.stageClearedBadge,
          cls: 'border-[#35B966] bg-[#0F2418]/95 text-[#7BE3A1]',
        };
      case 'UNLOCKED':
        return {
          label: copy.stageUnlockedBadge,
          cls: 'border-[#C9A353] bg-[#241C0F]/95 text-[#F3E6C9]',
        };
      case 'LOCKED':
        return {
          label: copy.stageLockedBadge,
          cls: 'border-[#303641] bg-[#12151B]/95 text-[#9AA1AD]',
        };
      default:
        return {
          label: copy.stageUnavailableBadge,
          cls: 'border-[#303641] bg-[#12151B]/95 text-[#7B8291]',
        };
    }
  };

  const encounterMeta = (stage: CampaignStageDefinition) => {
    switch (stage.encounterType) {
      case 'CHAPTER_BOSS':
        return {
          label: copy.chapterBossBadge,
          cls: 'border-[#C9A353] bg-[#4A171C]/95 text-[#F3E6C9]',
          isBoss: true,
        };
      case 'MINI_BOSS':
        return {
          label: copy.miniBossBadge,
          cls: 'border-[#8F3138] bg-[#2F131B]/95 text-[#F3E6C9]',
          isBoss: true,
        };
      case 'PRE_BOSS':
        return {
          label: copy.encounterPreBoss,
          cls: 'border-[#8F3138] bg-[#241215]/95 text-[#F2B1B5]',
          isBoss: false,
        };
      case 'ELITE':
        return {
          label: copy.encounterElite,
          cls: 'border-[#C9A353]/85 bg-[#1B1E28]/95 text-[#F3E6C9]',
          isBoss: false,
        };
      default:
        return {
          label: copy.encounterNormal,
          cls: 'border-[#303641] bg-[#12151B]/90 text-[#C2C8D4]',
          isBoss: stage.hasBossEncounter,
        };
    }
  };

  const isSelectedBoss =
    selectedStage?.encounterType === 'CHAPTER_BOSS' ||
    selectedStage?.encounterType === 'MINI_BOSS';

  return (
    <div
      className="relative flex h-dvh w-screen flex-col overflow-hidden bg-[#12151B] text-[#F3E6C9] select-none"
      data-screen="adventure"
    >
      {/* Subtle Full-Scene Atmospheric Backdrop */}
      {activeChapter && (
        <div
          className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-20"
          style={{ backgroundImage: `url(${burningChurchAltBg})` }}
          aria-hidden="true"
        />
      )}
      <div
        className="pointer-events-none absolute inset-0 bg-[#12151B]/78"
        aria-hidden="true"
      />

      {/* Compact Pixel Top Bar */}
      <header className="prh-pixel-header prh-safe-pad-x prh-safe-pad-top relative z-20 flex shrink-0 items-center justify-between gap-2 pb-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            className="prh-pixel-btn flex cursor-pointer items-center gap-1 px-2.5 py-1.5 font-pixel text-[8px] whitespace-nowrap shrink-0"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            <span>{copy.back}</span>
          </button>
          <button
            type="button"
            onClick={onHome}
            className="prh-pixel-btn flex cursor-pointer items-center justify-center px-2 py-1.5 shrink-0"
            aria-label={copy.home}
            title={copy.home}
          >
            <Home className="h-3.5 w-3.5 text-[#C9A353]" />
          </button>
          <h1 className="truncate font-pixel text-[10px] tracking-wider text-[#F3E6C9] sm:text-xs">
            {copy.adventureTitle}
          </h1>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {progressSummary && (
            <div className="hidden items-center gap-2 border-2 border-[#303641] bg-[#12151B] px-2.5 py-1 sm:flex">
              <span className="font-pixel text-[8px] text-[#C9A353] tabular-nums whitespace-nowrap">
                {progressSummary.clearedCount}/{progressSummary.totalStages} {copy.chapterProgressLabel}
              </span>
              <div className="h-2 w-16 border border-[#303641] bg-[#0C0E12]">
                <div
                  className="h-full bg-[#C9A353] transition-[width] duration-200"
                  style={{ width: `${progressSummary.completionPercent}%` }}
                />
              </div>
            </div>
          )}
          <LanguageToggle />
        </div>
      </header>

      {/* Two-Region Illustrated Expedition Board (Always Landscape Side-by-Side) */}
      <main className="prh-safe-pad-x prh-safe-pad-bottom relative z-10 flex min-h-0 flex-1 flex-row gap-2.5 overflow-hidden pt-2 sm:gap-3 sm:pt-2.5">
        {/* LEFT REGION: Illustrated Chapter Banner + Difficulty Rail + Scrollable Stage Cards */}
        <section className="flex min-w-0 flex-1 flex-col gap-2 overflow-hidden sm:gap-2.5">
          {/* Illustrated Chapter Banner */}
          <div className="relative flex shrink-0 flex-wrap items-center justify-between gap-2 overflow-hidden border-2 border-[#C9A353]/85 bg-[#12151B] px-3 py-2 shadow-[inset_0_0_0_1px_#303641,0_3px_0_#08090D]">
            <div
              className="pointer-events-none absolute inset-0 bg-cover opacity-55"
              style={{
                backgroundImage: `url(${burningChurchAltBg})`,
                backgroundPosition: '68% 36%',
              }}
              aria-hidden="true"
            />
            <div
              className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#12151B]/95 via-[#12151B]/72 to-[#12151B]/35"
              aria-hidden="true"
            />

            <div className="relative z-10 flex min-w-0 items-center gap-2.5">
              <div className="hidden h-9 w-9 shrink-0 items-center justify-center border-2 border-[#C9A353] bg-[#211A0E]/90 text-[#C9A353] sm:flex">
                <Swords className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px]">
                  <span className="font-pixel text-[8px] tracking-wider text-[#C9A353]">
                    {activeChapter?.chapterCode}
                  </span>
                  <span aria-hidden="true" className="text-[#C9A353]/50">·</span>
                  <span className="font-medium text-[#F3E6C9]/85 tabular-nums">
                    {chapterStages.length} Stages · {totalChapterWaves} {copy.wavesLabel}
                  </span>
                  {progressSummary?.isCompleted && (
                    <span className="inline-flex items-center gap-1 border border-[#35B966] bg-[#0F2418]/95 px-1.5 py-0.5 font-pixel text-[7px] text-[#7BE3A1]">
                      <CheckCircle2 className="h-2.5 w-2.5" />
                      {copy.chapterClearedBadge}
                    </span>
                  )}
                </div>
                <div className="truncate text-sm font-bold text-[#F3E6C9] drop-shadow-[0_2px_0_#08090D] sm:text-base">
                  {lang === 'th' ? activeChapter?.chapterNameTh : activeChapter?.chapterName}
                </div>
              </div>
            </div>

            {/* Difficulty Controls */}
            <div className="relative z-10 flex shrink-0 items-center gap-1">
              {DIFFICULTY_ORDER.map((diffId) => {
                const profile = CAMPAIGN_DIFFICULTY_PROFILES[diffId];
                const isSelected = selectedDifficulty === diffId;
                return (
                  <button
                    key={diffId}
                    type="button"
                    disabled={!profile.available}
                    onClick={() => setSelectedDifficulty(diffId)}
                    title={profile.unconfiguredReason ?? undefined}
                    className={`flex items-center gap-1 border-2 px-2 py-1 font-pixel text-[8px] whitespace-nowrap ${
                      isSelected && profile.available
                        ? 'cursor-pointer border-[#C9A353] bg-[#261E10] text-[#F3E6C9]'
                        : profile.available
                          ? 'cursor-pointer border-[#303641] bg-[#12151B]/95 text-[#C2C8D4] hover:border-[#C9A353]'
                          : 'cursor-not-allowed border-[#242832] bg-[#0D1016]/90 text-[#697080]'
                    }`}
                  >
                    {!profile.available && <Lock className="h-2.5 w-2.5" />}
                    <span>{lang === 'th' ? profile.labelTh : profile.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Chapter Switcher (rendered automatically when >1 chapter exists) */}
          {CAMPAIGN_CHAPTERS.length > 1 && (
            <div className="flex shrink-0 gap-1.5 overflow-x-auto">
              {CAMPAIGN_CHAPTERS.map((chap) => (
                <button
                  key={chap.chapterId}
                  type="button"
                  onClick={() => setSelectedChapterId(chap.chapterId)}
                  className={`shrink-0 cursor-pointer border-2 px-2.5 py-1 font-pixel text-[8px] whitespace-nowrap ${
                    chap.chapterId === activeChapter?.chapterId
                      ? 'border-[#C9A353] bg-[#261E10] text-[#F3E6C9]'
                      : 'border-[#303641] bg-[#12151B] text-[#9AA1AD]'
                  }`}
                >
                  {chap.chapterCode}: {lang === 'th' ? chap.chapterNameTh : chap.chapterName}
                </button>
              ))}
            </div>
          )}

          {/* Illustrated Stage Card Grid */}
          <div className="grid min-h-0 flex-1 grid-cols-2 gap-2 overflow-y-auto pr-1 pb-1 md:grid-cols-3 xl:grid-cols-5 lg:content-start">
            {chapterStages.map((stage) => {
              const status = evaluateStageStatus(stage.stageId, clearedStageIds);
              const badge = statusMeta(status);
              const encounter = encounterMeta(stage);
              const art = resolveStageArtCrop(stage);
              const isSelected = selectedStage?.stageId === stage.stageId;
              const isLocked = status === 'LOCKED' || status === 'UNAVAILABLE';
              const isBossStage =
                stage.encounterType === 'CHAPTER_BOSS' || stage.encounterType === 'MINI_BOSS';
              const featured = isBossStage ? resolveFeaturedStageMonster(stage) : null;
              const waveCount = stage.waves.length;

              return (
                <button
                  key={stage.stageId}
                  type="button"
                  onClick={() => setSelectedStageId(stage.stageId)}
                  data-stage-card={stage.stageId}
                  data-stage-selected={isSelected ? 'true' : 'false'}
                  className={`group relative flex cursor-pointer flex-col overflow-hidden border-2 text-left transition-colors ${
                    isSelected
                      ? 'border-[#C9A353] bg-[#1B1F29] shadow-[inset_0_0_0_1px_#C9A353,0_3px_0_#08090D]'
                      : isBossStage
                        ? 'border-[#8F3138] bg-[#191217] hover:border-[#C9A353]'
                        : isLocked
                          ? 'border-[#2B313C] bg-[#101319] hover:border-[#C9A353]/60'
                          : 'border-[#303641] bg-[#12151B] hover:border-[#C9A353]/85'
                  }`}
                >
                  {/* Illustrated Artwork Frame (large art, stays visible even when locked) */}
                  <div className="relative h-22 w-full shrink-0 overflow-hidden border-b-2 border-[#303641] bg-[#0C0E12] sm:h-26 xl:h-30">
                    <img
                      src={art.src}
                      alt={lang === 'th' ? stage.stageNameTh : stage.stageName}
                      referrerPolicy="no-referrer"
                      className={`h-full w-full object-cover transition-transform duration-300 ${
                        isLocked
                          ? 'opacity-72 brightness-75 saturate-75'
                          : 'opacity-92 group-hover:scale-105'
                      }`}
                      style={{
                        objectPosition: art.position,
                        transform: `scale(${art.scale})`,
                      }}
                    />
                    <div className={`pointer-events-none absolute inset-0 ${art.tintClass}`} />
                    <div
                      className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#12151B]/95 via-transparent to-[#0C0E12]/50"
                      aria-hidden="true"
                    />

                    {/* Boss Portrait Spotlight directly inside Stage 1-5 & 1-10 cards */}
                    {isBossStage && featured?.registry && (
                      <div className="pointer-events-none absolute right-0.5 bottom-0 z-10 h-18 w-18 sm:h-22 sm:w-22 xl:h-24 xl:w-24">
                        <MonsterEncounterPortrait
                          registry={featured.registry}
                          displayName={featured.displayName}
                          sizeClass={`h-full w-full drop-shadow-[0_2px_0_#08090D] ${
                            isLocked ? 'brightness-80 saturate-75' : ''
                          }`}
                          featured
                        />
                      </div>
                    )}

                    {/* Top Left: Stage Code */}
                    <span className="absolute top-1 left-1 z-20 border border-[#C9A353]/70 bg-[#12151B]/95 px-1.5 py-0.5 font-pixel text-[8px] text-[#F3E6C9] tabular-nums">
                      {stage.stageCode.replace('STAGE ', '')}
                    </span>

                    {/* Top Right: Status */}
                    <span
                      className={`absolute top-1 right-1 z-20 border px-1 py-0.5 font-pixel text-[7px] ${badge.cls}`}
                    >
                      {badge.label}
                    </span>

                    {/* Bottom Left: Encounter / Boss Badge */}
                    {(isBossStage || stage.encounterType !== 'NORMAL') && (
                      <span
                        className={`absolute bottom-1 left-1 z-20 inline-flex items-center gap-1 border px-1 py-0.5 font-pixel text-[7px] ${encounter.cls}`}
                      >
                        {encounter.isBoss && <Skull className="h-2.5 w-2.5" />}
                        {encounter.label}
                      </span>
                    )}

                    {/* Controlled Locked Overlay (never obscures artwork completely) */}
                    {isLocked && (
                      <div
                        className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-[#0C0E12]/38"
                        aria-hidden="true"
                      >
                        <div className="flex h-7 w-7 items-center justify-center border-2 border-[#303641] bg-[#12151B]/90">
                          <Lock className="h-3.5 w-3.5 text-[#C9A353]/85" />
                        </div>
                      </div>
                    )}

                    {/* Selected Corner Pips */}
                    {isSelected && (
                      <>
                        <span className="pointer-events-none absolute top-0 left-0 z-30 h-2 w-2 bg-[#C9A353]" aria-hidden="true" />
                        <span className="pointer-events-none absolute top-0 right-0 z-30 h-2 w-2 bg-[#C9A353]" aria-hidden="true" />
                      </>
                    )}
                  </div>

                  {/* Stage Card Footer */}
                  <div className="flex flex-1 flex-col gap-1 px-2 py-1.5">
                    <div
                      className={`truncate text-xs font-bold ${
                        isSelected ? 'text-[#C9A353]' : 'text-[#F3E6C9]'
                      }`}
                    >
                      {lang === 'th' ? stage.stageNameTh : stage.stageName}
                    </div>
                    <div className="mt-auto flex items-center justify-between text-[10px] text-[#9AA1AD] tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <Shield className="h-3 w-3 text-[#C9A353]" />
                        {waveCount} {waveCount === 1 ? copy.waveSingularLabel : copy.wavesLabel}
                      </span>
                      <span className={isBossStage ? 'font-bold text-[#E26D75]' : 'text-[#9AA1AD]'}>
                        {isBossStage ? 'BOSS' : `${stage.supportedTeamSize.max} MAX`}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* RIGHT REGION: Selected Stage Diorama + Real Monster Portraits + Rewards + Prepare Team */}
        <aside className="prh-pixel-panel flex min-h-0 w-[230px] shrink-0 flex-col overflow-hidden sm:w-[270px] md:w-[300px] lg:w-[340px]">
          {selectedStage && selectedArt ? (
            <>
              {/* Illustrated Selected-Stage Diorama Banner */}
              <div
                className={`relative h-28 w-full shrink-0 overflow-hidden border-b-2 sm:h-34 lg:h-38 ${
                  isSelectedBoss ? 'border-[#C9A353]' : 'border-[#303641]'
                } bg-[#0C0E12]`}
              >
                <img
                  src={selectedArt.src}
                  alt={lang === 'th' ? selectedStage.stageNameTh : selectedStage.stageName}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover opacity-90"
                  style={{
                    objectPosition: selectedArt.position,
                    transform: `scale(${selectedArt.scale})`,
                  }}
                />
                <div className={`pointer-events-none absolute inset-0 ${selectedArt.tintClass}`} />
                <div
                  className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#12151B] via-[#12151B]/35 to-[#0C0E12]/45"
                  aria-hidden="true"
                />

                {/* Featured Monster Artwork Standing in Scene */}
                {selectedFeaturedMonster?.registry && (
                  <div className="pointer-events-none absolute right-1 bottom-0 z-10 h-26 w-26 sm:h-32 sm:w-32 lg:h-36 lg:w-36">
                    <MonsterEncounterPortrait
                      registry={selectedFeaturedMonster.registry}
                      displayName={selectedFeaturedMonster.displayName}
                      sizeClass="h-full w-full drop-shadow-[0_3px_0_#08090D]"
                      featured
                    />
                  </div>
                )}

                {/* Stage Meta Overlay */}
                <div className="relative z-20 flex h-full flex-col justify-between p-2.5 pr-20 sm:pr-24">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="border border-[#C9A353] bg-[#12151B]/95 px-1.5 py-0.5 font-pixel text-[8px] text-[#C9A353] tabular-nums">
                      {selectedStage.stageCode}
                    </span>
                    <span
                      className={`border px-1.5 py-0.5 font-pixel text-[7px] ${
                        statusMeta(selectedStatus).cls
                      }`}
                    >
                      {statusMeta(selectedStatus).label}
                    </span>
                  </div>

                  <div>
                    {isSelectedBoss && (
                      <div className="mb-1 inline-flex items-center gap-1 border border-[#C9A353] bg-[#8F3138] px-1.5 py-0.5 font-pixel text-[7px] text-[#F3E6C9]">
                        <Skull className="h-2.5 w-2.5" />
                        <span>{encounterMeta(selectedStage).label}</span>
                      </div>
                    )}
                    <h2 className="text-sm font-bold leading-tight text-[#F3E6C9] drop-shadow-[0_2px_0_#08090D] sm:text-base">
                      {lang === 'th' ? selectedStage.stageNameTh : selectedStage.stageName}
                    </h2>
                  </div>
                </div>
              </div>

              {/* Scrollable Details: Wave Monster Previews + Rewards + Prerequisites */}
              <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto p-2.5 sm:p-3">
                <p className="text-[11px] leading-relaxed text-[#C2C8D4]">
                  {lang === 'th' ? selectedStage.descriptionTh : selectedStage.description}
                </p>

                {/* Wave-by-Wave Monster Encounter Previews */}
                <div className="border-2 border-[#303641] bg-[#0D1016] p-2">
                  <div className="mb-2 flex items-center justify-between font-pixel text-[8px] text-[#C9A353] tabular-nums">
                    <span>
                      {selectedStage.waves.length}{' '}
                      {selectedStage.waves.length === 1
                        ? copy.waveSingularLabel
                        : copy.wavesLabel}
                    </span>
                    <span className="text-[#9AA1AD]">
                      {selectedStage.supportedTeamSize.min}-{selectedStage.supportedTeamSize.max}{' '}
                      {copy.teamSizeLabel}
                    </span>
                  </div>

                  <div className="flex flex-col gap-2">
                    {selectedStage.waves.map((wave) => {
                      const grouped = groupWaveEnemies(wave.enemies);
                      return (
                        <div
                          key={wave.waveNumber}
                          className={`border-2 p-1.5 ${
                            wave.isBossWave
                              ? 'border-[#8F3138] bg-[#211216]'
                              : 'border-[#252B36] bg-[#12151B]'
                          }`}
                        >
                          <div className="mb-1.5 flex items-center justify-between gap-1 text-[10px]">
                            <span
                              className={`inline-flex items-center gap-1 font-bold ${
                                wave.isBossWave ? 'text-[#C9A353]' : 'text-[#F3E6C9]'
                              }`}
                            >
                              {wave.isBossWave && <Skull className="h-3 w-3 text-[#E26D75]" />}
                              <span>W{wave.waveNumber}</span>
                              <span aria-hidden="true" className="text-[#303641]">·</span>
                              <span className="truncate font-normal text-[#C2C8D4]">
                                {wave.label}
                              </span>
                            </span>
                            <span className="shrink-0 font-pixel text-[7px] text-[#9AA1AD] tabular-nums">
                              {wave.enemies.length}
                            </span>
                          </div>

                          {/* Real Monster Portrait Strip with Quantities */}
                          <div className="flex flex-wrap gap-1.5">
                            {grouped.map((entry) => {
                              const isBossMonster =
                                entry.registry?.roleId === 'CHAPTER_BOSS' ||
                                entry.registry?.roleId === 'MINI_BOSS';
                              return (
                                <div
                                  key={`${wave.waveNumber}_${entry.key}`}
                                  title={`${entry.displayName} ×${entry.count}`}
                                  className={`flex items-center gap-1.5 border bg-[#0C0E12] pr-2 ${
                                    isBossMonster ? 'border-[#C9A353]' : 'border-[#303641]'
                                  }`}
                                >
                                  <MonsterEncounterPortrait
                                    registry={entry.registry}
                                    displayName={entry.displayName}
                                    sizeClass={
                                      isBossMonster
                                        ? 'h-10 w-10 border-r border-[#C9A353]/60 bg-[#1B1216]'
                                        : 'h-9 w-9 border-r border-[#303641] bg-[#151922]'
                                    }
                                  />
                                  <div className="min-w-0 py-0.5 leading-tight">
                                    <div className="max-w-[92px] truncate text-[10px] font-semibold text-[#F3E6C9]">
                                      {entry.displayName}
                                    </div>
                                    <div className="font-pixel text-[8px] text-[#C9A353] tabular-nums">
                                      ×{entry.count}
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Authoritative Rewards with Pixel Icons */}
                <div className="border-2 border-[#303641] bg-[#0D1016] p-2">
                  <div className="mb-1.5 font-pixel text-[8px] text-[#9AA1AD]">
                    {copy.rewardsSectionTitle}
                  </div>
                  {selectedRewardTable?.rewardsConfigured ? (
                    <div className="flex flex-wrap items-center gap-2">
                      {selectedRewardTable.goldReward > 0 && (
                        <div className="flex items-center gap-2 border border-[#303641] bg-[#12151B] px-2 py-1">
                          <ProgressionItemIcon
                            itemId={GOLD_ITEM_ID}
                            className="h-5 w-5 shrink-0"
                          />
                          <div className="leading-tight tabular-nums">
                            {selectedStatus !== 'CLEARED' &&
                            typeof selectedRewardTable.firstClearGoldReward === 'number' ? (
                              <>
                                <div className="text-xs font-bold text-[#C9A353]">
                                  {selectedRewardTable.firstClearGoldReward.toLocaleString()} Gold
                                </div>
                                <div className="text-[9px] text-[#9AA1AD]">
                                  First Clear · Repeat {selectedRewardTable.goldReward.toLocaleString()}
                                </div>
                              </>
                            ) : (
                              <>
                                <div className="text-xs font-bold text-[#C9A353]">
                                  {selectedRewardTable.goldReward.toLocaleString()} Gold
                                </div>
                                <div className="text-[9px] text-[#9AA1AD]">Clear Reward</div>
                              </>
                            )}
                          </div>
                        </div>
                      )}
                      {selectedRewardTable.characterExpReward > 0 && (
                        <div className="flex items-center gap-1.5 border border-[#303641] bg-[#12151B] px-2 py-1">
                          <span className="font-pixel text-[8px] text-[#7BE3A1]">EXP</span>
                          <span className="text-xs font-bold text-[#F3E6C9] tabular-nums">
                            +{selectedRewardTable.characterExpReward.toLocaleString()}
                          </span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="text-[10px] leading-snug text-[#9AA1AD]">
                      {copy.rewardsUnconfiguredNote}
                    </p>
                  )}
                  {selectedRewardTable?.firstClearUnlocksResourceDungeonsEasy && (
                    <p className="mt-1.5 text-[10px] font-semibold text-[#7BE3A1]">
                      {copy.unlocksDungeonsNote}
                    </p>
                  )}
                </div>

                {selectedStatus === 'LOCKED' && missingPrereqCodes.length > 0 && (
                  <div className="flex items-center gap-2 border-2 border-[#8F3138] bg-[#241215] px-2.5 py-1.5 text-[10px] text-[#F3E6C9]">
                    <Lock className="h-3.5 w-3.5 shrink-0 text-[#E26D75]" />
                    <span>
                      {copy.prereqPrefix} {missingPrereqCodes.join(', ')}
                    </span>
                  </div>
                )}

                {progressSummary?.isCompleted && (
                  <div className="flex items-center gap-2 border-2 border-[#35B966] bg-[#0F2418] px-2.5 py-1.5 text-[10px] text-[#7BE3A1]">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span>{copy.chapterCompleteNote}</span>
                  </div>
                )}
              </div>

              {/* Pinned Bottom Prepare Team Action */}
              <div className="shrink-0 border-t-2 border-[#303641] bg-[#0E1015] p-2.5">
                <button
                  type="button"
                  disabled={!canEnterSelected}
                  onClick={() => {
                    if (canEnterSelected && selectedStage) {
                      onSelectStageForTeam(selectedStage.stageId);
                    }
                  }}
                  className={`flex w-full items-center justify-center gap-1.5 px-3 py-2.5 font-pixel text-[9px] whitespace-nowrap ${
                    canEnterSelected
                      ? 'prh-pixel-btn-gold cursor-pointer'
                      : 'cursor-not-allowed border-2 border-[#303641] bg-[#181C24] text-[#6B7280]'
                  }`}
                >
                  {canEnterSelected ? (
                    <Swords className="h-3.5 w-3.5" />
                  ) : (
                    <Lock className="h-3.5 w-3.5" />
                  )}
                  <span>{copy.prepareTeamCta}</span>
                </button>
              </div>
            </>
          ) : null}
        </aside>
      </main>
    </div>
  );
}
