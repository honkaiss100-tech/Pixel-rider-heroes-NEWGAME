/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * PIXEL RIDER HEROES — Phase 05.6 Premium Adventure Campaign Screen
 *
 * Dark Premium Pixel RPG chapter/stage selector reusing the Burning Church
 * backdrop, authoritative `clearedStageIds` progression, honest reward status,
 * wave counts, Boss indicator, and locked difficulty rail.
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
  Users,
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
import type { CampaignDifficultyId, CampaignStageDefinition } from '../battleData';
import { LanguageToggle, useLanguage } from '../i18n';
import type { PlayerInventoryState } from '../progression/itemDatabase';
import { MODE_UI_TEXT } from './modeI18n';

export interface AdventureScreenProps {
  inventory: PlayerInventoryState;
  initialStageId?: string | null;
  onBack: () => void;
  onHome: () => void;
  onSelectStageForTeam: (stageId: string) => void;
}

const DIFFICULTY_ORDER: readonly CampaignDifficultyId[] = ['NORMAL', 'HARD', 'HELL'];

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

  const missingPrereqCodes = useMemo(() => {
    if (!selectedStage) return [];
    const clearedSet = new Set(clearedStageIds);
    return selectedStage.prerequisiteStageIds
      .filter((id) => !clearedSet.has(id))
      .map((id) => getCampaignStageById(id)?.stageCode ?? id);
  }, [selectedStage, clearedStageIds]);

  const statusBadge = (status: ReturnType<typeof evaluateStageStatus>) => {
    switch (status) {
      case 'CLEARED':
        return {
          label: copy.stageClearedBadge,
          cls: 'border-[#3D8B62]/80 bg-[#132C20]/90 text-[#6EE7A8]',
        };
      case 'UNLOCKED':
        return {
          label: copy.stageUnlockedBadge,
          cls: 'border-[#C89B3C]/80 bg-[#2C2210]/90 text-[#F3D27A]',
        };
      case 'LOCKED':
        return {
          label: copy.stageLockedBadge,
          cls: 'border-[#3A404D] bg-[#14171E]/90 text-[#7F8796]',
        };
      default:
        return {
          label: copy.stageUnavailableBadge,
          cls: 'border-[#3A404D] bg-[#14171E]/90 text-[#6B7280]',
        };
    }
  };

  const encounterMeta = (stage: CampaignStageDefinition) => {
    switch (stage.encounterType) {
      case 'CHAPTER_BOSS':
        return {
          label: copy.chapterBossBadge,
          cls: 'border-[#D97706]/90 bg-[#3B180B]/95 text-[#FBBF24]',
          isBoss: true,
        };
      case 'MINI_BOSS':
        return {
          label: copy.miniBossBadge,
          cls: 'border-[#A855F7]/85 bg-[#2A1240]/95 text-[#E9D5FF]',
          isBoss: true,
        };
      case 'PRE_BOSS':
        return {
          label: copy.encounterPreBoss,
          cls: 'border-[#DC2626]/75 bg-[#311216]/90 text-[#FCA5A5]',
          isBoss: false,
        };
      case 'ELITE':
        return {
          label: copy.encounterElite,
          cls: 'border-[#2563EB]/75 bg-[#10203F]/90 text-[#93C5FD]',
          isBoss: false,
        };
      default:
        return {
          label: copy.encounterNormal,
          cls: 'border-[#3D4352] bg-[#151923]/90 text-[#B6BECA]',
          isBoss: stage.hasBossEncounter,
        };
    }
  };

  return (
    <div className="relative flex h-screen w-screen flex-col overflow-hidden bg-[#0A0B0F] text-[#F1ECE1] select-none">
      {/* Chapter Backdrop Layer */}
      {activeChapter && (
        <div
          className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-28"
          style={{ backgroundImage: `url(${activeChapter.backgroundAsset})` }}
          aria-hidden="true"
        />
      )}
      <div
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#0A0B0F]/88 via-[#0A0B0F]/76 to-[#07080B]/96"
        aria-hidden="true"
      />

      {/* Top Navigation Bar */}
      <header className="relative z-20 flex shrink-0 items-center justify-between border-b border-[#2B303A]/90 bg-[#0D1016]/90 px-4 py-2.5 backdrop-blur-sm sm:px-6">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onBack}
            className="flex cursor-pointer items-center gap-1.5 rounded border border-[#3A404D] bg-[#161A23] px-2.5 py-1.5 text-xs font-bold tracking-wider text-[#E5DFD2] uppercase transition hover:border-[#C89B3C]/70 hover:text-white"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            <span>{copy.back}</span>
          </button>
          <button
            type="button"
            onClick={onHome}
            className="flex cursor-pointer items-center gap-1.5 rounded border border-[#2F3542] bg-[#13161E] px-2.5 py-1.5 text-xs font-bold tracking-wider text-[#B6BCC8] uppercase transition hover:border-[#C89B3C]/60 hover:text-white"
            aria-label={copy.home}
          >
            <Home className="h-3.5 w-3.5" />
          </button>
          <div className="ml-1">
            <h1 className="font-mono text-sm font-black tracking-[0.14em] text-[#F5E8C7] uppercase sm:text-base">
              {copy.adventureTitle}
            </h1>
            <p className="hidden text-[11px] text-[#98A0AE] sm:block">
              {copy.adventureSubtitle}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {progressSummary && (
            <div className="hidden items-center gap-2 rounded border border-[#2F3542] bg-[#13161E]/90 px-3 py-1 sm:flex">
              <span className="font-mono text-[10px] font-bold tracking-wider text-[#9BA3B1] uppercase">
                {progressSummary.clearedCount}/{progressSummary.totalStages}{' '}
                {copy.chapterProgressLabel}
              </span>
              <div className="h-1.5 w-16 overflow-hidden rounded-sm bg-[#252A35]">
                <div
                  className="h-full bg-gradient-to-r from-[#C89B3C] to-[#F3D27A] transition-all duration-300"
                  style={{ width: `${progressSummary.completionPercent}%` }}
                />
              </div>
            </div>
          )}
          <LanguageToggle />
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 sm:p-5 lg:flex-row lg:gap-4 lg:overflow-hidden">
        {/* Left Column: Chapter Banner + Difficulty Rail + Stage Cards */}
        <section className="flex min-h-0 flex-1 flex-col gap-3">
          {/* Chapter Selector & Banner */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#3A3528] bg-[#12141B]/90 px-4 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded border border-[#C89B3C]/60 bg-[#251E10] text-[#F3D27A]">
                <Swords className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[10px] font-black tracking-[0.16em] text-[#C89B3C] uppercase">
                    {activeChapter?.chapterCode}
                  </span>
                  {progressSummary?.isCompleted && (
                    <span className="inline-flex items-center gap-1 rounded border border-[#3D8B62]/80 bg-[#132C20] px-1.5 py-0.5 font-mono text-[9px] font-bold tracking-wider text-[#6EE7A8] uppercase">
                      <CheckCircle2 className="h-2.5 w-2.5" />
                      {copy.chapterClearedBadge}
                    </span>
                  )}
                </div>
                <div className="truncate font-mono text-base font-black tracking-wide text-[#F6EFE2] sm:text-lg">
                  {lang === 'th'
                    ? activeChapter?.chapterNameTh
                    : activeChapter?.chapterName}
                </div>
                <div className="text-[11px] text-[#969EAE]">
                  {lang === 'th'
                    ? activeChapter?.themeLabelTh
                    : activeChapter?.themeLabel}
                </div>
              </div>
            </div>

            {/* Difficulty Rail */}
            <div className="flex items-center gap-1.5">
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
                    className={`flex items-center gap-1 rounded border px-2.5 py-1 font-mono text-[10px] font-black tracking-wider uppercase transition ${
                      isSelected && profile.available
                        ? 'cursor-pointer border-[#C89B3C] bg-[#2D2310] text-[#F7DC8C]'
                        : profile.available
                          ? 'cursor-pointer border-[#343A46] bg-[#161922] text-[#AEB6C4] hover:border-[#C89B3C]/60'
                          : 'cursor-not-allowed border-[#262A34] bg-[#101218] text-[#5B6270]'
                    }`}
                  >
                    {!profile.available && <Lock className="h-2.5 w-2.5" />}
                    <span>{lang === 'th' ? profile.labelTh : profile.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Chapter Pills (if multiple chapters are added in future) */}
          {CAMPAIGN_CHAPTERS.length > 1 && (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {CAMPAIGN_CHAPTERS.map((chap) => (
                <button
                  key={chap.chapterId}
                  type="button"
                  onClick={() => setSelectedChapterId(chap.chapterId)}
                  className={`shrink-0 cursor-pointer rounded border px-3 py-1 font-mono text-[10px] font-bold tracking-wider uppercase ${
                    chap.chapterId === activeChapter?.chapterId
                      ? 'border-[#C89B3C] bg-[#251E10] text-[#F3D27A]'
                      : 'border-[#2E3440] bg-[#13161E] text-[#9BA3B1]'
                  }`}
                >
                  {chap.chapterCode}: {lang === 'th' ? chap.chapterNameTh : chap.chapterName}
                </button>
              ))}
            </div>
          )}

          {/* Stage Grid */}
          <div className="grid min-h-0 flex-1 grid-cols-2 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-3 xl:grid-cols-5 lg:content-start">
            {chapterStages.map((stage) => {
              const status = evaluateStageStatus(stage.stageId, clearedStageIds);
              const badge = statusBadge(status);
              const encounter = encounterMeta(stage);
              const isSelected = selectedStage?.stageId === stage.stageId;
              const isLocked = status === 'LOCKED' || status === 'UNAVAILABLE';
              const waveCount = stage.waves.length;

              return (
                <button
                  key={stage.stageId}
                  type="button"
                  onClick={() => setSelectedStageId(stage.stageId)}
                  className={`group relative flex cursor-pointer flex-col overflow-hidden rounded-md border text-left transition ${
                    isSelected
                      ? 'border-[#C89B3C] bg-[#171A23] shadow-[0_0_20px_rgba(200,155,60,0.18)]'
                      : isLocked
                        ? 'border-[#282D38] bg-[#101218]/90 opacity-75 hover:border-[#3D4352]'
                        : 'border-[#333946] bg-[#12151E]/95 hover:border-[#C89B3C]/65'
                  }`}
                >
                  {/* Thumbnail Header */}
                  <div className="relative h-20 w-full shrink-0 overflow-hidden border-b border-[#252A35] bg-[#0B0D12]">
                    <img
                      src={stage.backgroundAsset}
                      alt={stage.stageName}
                      className={`h-full w-full object-cover transition duration-300 ${
                        isLocked ? 'grayscale contrast-75 opacity-45' : 'opacity-80 group-hover:scale-105'
                      }`}
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#12151E] via-transparent to-[#0A0B0F]/40" />

                    <div className="absolute top-1.5 left-1.5 flex items-center gap-1">
                      <span className="rounded border border-[#3E4554] bg-[#0B0D12]/85 px-1.5 py-0.5 font-mono text-[9px] font-black tracking-widest text-[#E8DFCE] uppercase">
                        {stage.stageCode.replace('STAGE ', '')}
                      </span>
                    </div>

                    <span
                      className={`absolute top-1.5 right-1.5 rounded border px-1.5 py-0.5 font-mono text-[8px] font-bold tracking-wider uppercase ${badge.cls}`}
                    >
                      {badge.label}
                    </span>

                    <span
                      className={`absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[8px] font-black tracking-wider uppercase ${encounter.cls}`}
                    >
                      {encounter.isBoss && <Skull className="h-2.5 w-2.5" />}
                      {encounter.label}
                    </span>

                    {isLocked && (
                      <div className="absolute inset-0 flex items-center justify-center bg-[#090B0F]/35">
                        <Lock className="h-5 w-5 text-[#8B93A3]" />
                      </div>
                    )}
                  </div>

                  {/* Stage Card Body */}
                  <div className="flex flex-1 flex-col gap-1 p-2.5">
                    <div className="truncate font-mono text-xs font-black tracking-wide text-[#F4ECE0]">
                      {lang === 'th' ? stage.stageNameTh : stage.stageName}
                    </div>
                    <p className="line-clamp-2 text-[10px] leading-snug text-[#949CAE]">
                      {lang === 'th' ? stage.descriptionTh : stage.description}
                    </p>
                    <div className="mt-auto flex items-center justify-between pt-1.5 font-mono text-[9px] font-bold tracking-wider text-[#B6BECA] uppercase">
                      <span className="inline-flex items-center gap-1">
                        <Shield className="h-3 w-3 text-[#C89B3C]" />
                        {waveCount}{' '}
                        {waveCount === 1 ? copy.waveSingularLabel : copy.wavesLabel}
                      </span>
                      {typeof stage.difficultyTarget === 'number' ? (
                        <span className="text-[#8D95A5]">
                          {stage.difficultyTarget}/100
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[#8D95A5]">
                          <Users className="h-3 w-3" />
                          {stage.supportedTeamSize.min}-{stage.supportedTeamSize.max}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Right Detail Panel */}
        <aside className="flex min-h-0 w-full shrink-0 flex-col rounded-md border border-[#323846] bg-[#11141C]/95 p-4 backdrop-blur-sm lg:w-80">
          {selectedStage ? (
            <>
              <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
                <div className="flex items-start justify-between gap-2 border-b border-[#262C38] pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[10px] font-black tracking-[0.15em] text-[#C89B3C] uppercase">
                        {selectedStage.stageCode}
                      </span>
                      {(() => {
                        const meta = encounterMeta(selectedStage);
                        return (
                          <span
                            className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[9px] font-black uppercase ${meta.cls}`}
                          >
                            {meta.isBoss && <Skull className="h-2.5 w-2.5" />}
                            {meta.label}
                          </span>
                        );
                      })()}
                    </div>
                    <h2 className="mt-0.5 font-mono text-base font-black text-[#F6EFE2]">
                      {lang === 'th'
                        ? selectedStage.stageNameTh
                        : selectedStage.stageName}
                    </h2>
                  </div>
                  <span
                    className={`shrink-0 rounded border px-2 py-0.5 font-mono text-[9px] font-bold tracking-wider uppercase ${
                      statusBadge(selectedStatus).cls
                    }`}
                  >
                    {statusBadge(selectedStatus).label}
                  </span>
                </div>

                <p className="mt-3 text-xs leading-relaxed text-[#A8B0BE]">
                  {lang === 'th'
                    ? selectedStage.descriptionTh
                    : selectedStage.description}
                </p>

                {/* Wave Breakdown */}
                <div className="mt-3 rounded border border-[#252B36] bg-[#0D1016] p-2.5">
                  <div className="mb-1.5 flex items-center justify-between font-mono text-[10px] font-bold tracking-wider text-[#9098A8] uppercase">
                    <span>
                      {selectedStage.waves.length}{' '}
                      {selectedStage.waves.length === 1
                        ? copy.waveSingularLabel
                        : copy.wavesLabel}
                    </span>
                    {typeof selectedStage.difficultyTarget === 'number' && (
                      <span className="text-[#C89B3C]">
                        {copy.difficultyTargetLabel}: {selectedStage.difficultyTarget}/100
                      </span>
                    )}
                  </div>
                  <div className="flex flex-col gap-1">
                    {selectedStage.waves.map((wave) => (
                      <div
                        key={wave.waveNumber}
                        className="flex flex-col gap-0.5 rounded bg-[#141822] px-2 py-1.5 font-mono text-[10px]"
                      >
                        <div className="flex items-center justify-between">
                          <span
                            className={
                              wave.isBossWave
                                ? 'font-black text-[#FBBF24]'
                                : 'font-semibold text-[#D6D0C4]'
                            }
                          >
                            W{wave.waveNumber} · {wave.label}
                          </span>
                          <span className="text-[#8E96A5]">
                            {wave.enemies.length} {wave.enemies.length === 1 ? 'foe' : 'foes'}
                          </span>
                        </div>
                        <div className="truncate text-[9px] text-[#7F8796]">
                          {wave.enemies.map((e) => e.displayName).join(', ')}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

              {/* Honest Reward Status */}
              <div className="mt-3 rounded border border-[#252B36] bg-[#0D1016] p-2.5">
                <div className="mb-1 font-mono text-[10px] font-bold tracking-wider text-[#9098A8] uppercase">
                  {copy.rewardsSectionTitle}
                </div>
                {selectedRewardTable?.rewardsConfigured ? (
                  <div className="flex flex-wrap gap-2 font-mono text-[11px] text-[#E6DEC9]">
                    {selectedRewardTable.goldReward > 0 && (
                      <span>Gold: {selectedRewardTable.goldReward}</span>
                    )}
                    {selectedRewardTable.characterExpReward > 0 && (
                      <span>EXP: {selectedRewardTable.characterExpReward}</span>
                    )}
                  </div>
                ) : (
                  <p className="text-[11px] leading-snug text-[#8D95A5]">
                    {copy.rewardsUnconfiguredNote}
                  </p>
                )}
                {selectedRewardTable?.firstClearUnlocksResourceDungeonsEasy && (
                  <p className="mt-1.5 font-mono text-[10px] font-bold text-[#6EE7A8]">
                    {copy.unlocksDungeonsNote}
                  </p>
                )}
              </div>

              {selectedStatus === 'LOCKED' && missingPrereqCodes.length > 0 && (
                <div className="mt-3 flex items-center gap-2 rounded border border-[#5A4220] bg-[#241B0E] px-2.5 py-2 text-[11px] text-[#F3D27A]">
                  <Lock className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {copy.prereqPrefix} {missingPrereqCodes.join(', ')}
                  </span>
                </div>
              )}

              {progressSummary?.isCompleted && (
                <div className="mt-3 flex items-center gap-2 rounded border border-[#2F6B4D] bg-[#11261C] px-2.5 py-2 text-[11px] text-[#6EE7A8]">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>{copy.chapterCompleteNote}</span>
                </div>
              )}
              </div>

              <div className="shrink-0 pt-3">
                <button
                  type="button"
                  disabled={!canEnterSelected}
                  onClick={() => {
                    if (canEnterSelected && selectedStage) {
                      onSelectStageForTeam(selectedStage.stageId);
                    }
                  }}
                  className={`flex w-full items-center justify-center gap-2 rounded border px-4 py-2.5 font-mono text-xs font-black tracking-[0.14em] uppercase transition ${
                    canEnterSelected
                      ? 'cursor-pointer border-[#E2BA5A] bg-gradient-to-b from-[#C89B3C] to-[#9E7625] text-[#0D0F14] shadow-[0_4px_16px_rgba(200,155,60,0.3)] hover:brightness-110'
                      : 'cursor-not-allowed border-[#2D3340] bg-[#181C24] text-[#656D7B]'
                  }`}
                >
                  {canEnterSelected ? (
                    <Swords className="h-4 w-4" />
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
