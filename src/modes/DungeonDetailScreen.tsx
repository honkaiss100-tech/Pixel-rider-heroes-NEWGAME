/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Authoritative Dungeon Detail Presentation Screen.
 *
 * Reuses the exact same shared environment asset across all 5 difficulties.
 * Reads ALL drop tables, stamina costs, recommended Rider levels, set bonuses,
 * unlock states, and shared Master UR Pity exclusively from existing registries.
 * Never bypasses locked difficulties or fabricates battles/rewards.
 */

import { useEffect, useState } from 'react';
import { ChevronLeft, Lock, Shield, Users } from 'lucide-react';
import { getDungeonCoverAsset } from '../assets/dungeonAssetRegistry';
import { getLocalizedSetDesc, getLocalizedSetName } from '../equipment/equipmentI18n';
import { LanguageToggle, useLanguage } from '../i18n';
import { ProgressionItemIcon } from '../ProgressionItemIcon';
import { EQUIPMENT_SET_REGISTRY } from '../progression/equipmentDatabase';
import type {
  DungeonDifficultyId,
  EquipmentSetId,
  ResourceDungeonId,
} from '../progression/equipmentDatabase';
import { getDungeonCatalogMetadata } from '../progression/equipmentFarming';
import { GOLD_ITEM_ID, ITEM_BY_ID } from '../progression/itemDatabase';
import type { PlayerInventoryState } from '../progression/itemDatabase';
import { DungeonSetEmblem } from './DungeonSetEmblem';
import { EnhancementMaterialIcon } from './EnhancementMaterialIcon';
import { DIFFICULTY_LABELS, MODE_UI_TEXT } from './modeI18n';

export interface DungeonDetailScreenProps {
  dungeonId: ResourceDungeonId;
  inventory: PlayerInventoryState;
  onBack: () => void;
  onHome: () => void;
  onOpenTeamPrep: () => void;
}

function formatRatePercent(ratio: number): string {
  const pct = ratio * 100;
  if (pct === 0) return '0%';
  if (Number.isInteger(pct)) return `${pct}%`;
  return `${pct.toFixed(1)}%`;
}

export default function DungeonDetailScreen({
  dungeonId,
  inventory,
  onBack,
  onHome,
  onOpenTeamPrep,
}: DungeonDetailScreenProps) {
  const { lang } = useLanguage();
  const t = MODE_UI_TEXT[lang];
  const [selectedDifficulty, setSelectedDifficulty] = useState<DungeonDifficultyId>('EASY');
  const [selectedTargetSet, setSelectedTargetSet] = useState<EquipmentSetId | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  const catalog = getDungeonCatalogMetadata(inventory);
  const entry = catalog.find((c) => c.definition.dungeonId === dungeonId) ?? catalog[0];
  const def = entry.definition;
  const asset = getDungeonCoverAsset(def.dungeonId);
  const isMaterialDungeon = def.dungeonType === 'MATERIAL_DUNGEON';

  const diffEntry =
    entry.difficulties.find((d) => d.difficulty === selectedDifficulty) ?? entry.difficulties[0];

  // Reset local target set preview when changing dungeon
  useEffect(() => {
    setSelectedTargetSet(null);
    setImgFailed(false);
  }, [dungeonId]);

  const unlockedCount = entry.difficulties.filter((d) => d.unlocked).length;
  const unlockReasonText =
    selectedDifficulty === 'EASY' ? t.unlockViaAdventure : t.unlockPreviousClear;

  return (
    <section
      className="fixed inset-0 flex h-full w-full flex-col overflow-hidden bg-[#0C0E12] text-[#E8E9ED]"
      aria-label={def.localizedName[lang]}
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
            <h1 className="truncate text-sm font-bold tracking-wide text-[#E8E9ED] sm:text-base">
              {def.localizedName[lang]}
            </h1>
            <p className="hidden truncate text-[11px] text-[#9299A6] sm:block">
              {isMaterialDungeon ? t.materialDungeonType : t.equipmentDungeonType} ·{' '}
              {unlockedCount}/{entry.difficulties.length} {t.unlockedProgress}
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

      {/* Main Landscape Split Layout */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto p-3 sm:p-4 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)] lg:overflow-hidden">
        {/* LEFT COLUMN — Wide Environment Showcase + Possible Rewards */}
        <div className="flex min-h-0 flex-col gap-3">
          {/* Wide Cinematic Artwork Header (same shared asset across all difficulties) */}
          <div
            className="relative aspect-[16/9] max-h-[260px] w-full shrink-0 overflow-hidden border-2 bg-[#0C0E12] lg:max-h-[300px]"
            style={{ borderColor: asset.accentBorderHex }}
          >
            {asset.src && !imgFailed ? (
              <img
                src={asset.src}
                alt={def.localizedName[lang]}
                loading="lazy"
                decoding="async"
                draggable={false}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                data-asset-id={asset.assetId}
                className="pixel-art block h-full w-full object-cover object-center"
              />
            ) : (
              <div
                className="flex h-full w-full items-center justify-center text-xs text-[#9299A6]"
                style={{ background: asset.fallbackGradient }}
              >
                {t.fallbackArt}
              </div>
            )}

            <div
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0C0E12] via-[#0C0E12]/30 to-transparent"
              aria-hidden="true"
            />
            <div className="absolute inset-x-0 bottom-0 p-3.5 sm:p-4">
              <div
                className="text-[11px] font-semibold"
                style={{ color: asset.accentHex }}
              >
                {asset.localizedTheme[lang]}
              </div>
              <div className="mt-0.5 text-xs text-[#C7D5E5]/90">
                {asset.localizedLandmark[lang]}
              </div>
            </div>
          </div>

          {/* Possible Rewards / Equipment Sets Panel */}
          <div className="flex min-h-0 flex-1 flex-col border-2 border-[#303642] bg-[#181C24] p-3.5 lg:overflow-y-auto">
            <h2 className="text-xs font-bold tracking-wide text-[#D4B477]">
              {isMaterialDungeon ? t.possibleRewards : t.setBonuses}
            </h2>

            {isMaterialDungeon ? (
              <div className="mt-2.5 flex flex-col gap-2">
                {(
                  [
                    'enhancement_stone_basic',
                    'enhancement_stone_advanced',
                    'enhancement_stone_master',
                  ] as const
                ).map((itemId) => {
                  const item = ITEM_BY_ID[itemId];
                  return (
                    <div
                      key={itemId}
                      className="flex items-center justify-between gap-3 border border-[#303642] bg-[#0C0E12] px-3 py-2"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <EnhancementMaterialIcon itemId={itemId} className="h-7 w-7" />
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-[#E8E9ED]">
                            {item?.name ?? itemId}
                          </div>
                          <div className="truncate text-[11px] text-[#9299A6]">
                            {item?.description}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
                <p className="mt-1 text-[11px] leading-relaxed text-[#9299A6]">
                  {t.noExpCreditDropNote}
                </p>
                <p className="text-[10px] leading-relaxed text-[#9299A6]/80">
                  {t.missingStoneIconsNote}
                </p>
              </div>
            ) : (
              <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-3 lg:grid-cols-1">
                {def.setIds.map((setId) => {
                  const setDef = EQUIPMENT_SET_REGISTRY[setId];
                  return (
                    <div
                      key={setId}
                      className="flex items-start gap-2.5 border border-[#303642] bg-[#0C0E12] px-3 py-2"
                    >
                      <DungeonSetEmblem setId={setId} className="mt-0.5 h-6 w-6 shrink-0" />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 text-xs font-semibold text-[#E8E9ED]">
                          <span>{getLocalizedSetName(setId, lang)}</span>
                          <span className="text-[10px] font-medium text-[#D4B477] tabular-nums">
                            {setDef.requiredPieces === 2 ? t.twoPiece : t.fourPiece}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] leading-snug text-[#9299A6]">
                          {getLocalizedSetDesc(setId, lang)}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN — Difficulty Selector, Authoritative Stats, Target Set / Pity, Team Prep */}
        <div className="flex min-h-0 flex-col gap-3 border-2 border-[#303642] bg-[#181C24] p-3.5 lg:overflow-y-auto">
          {/* Difficulty Selector (Easy / Normal / Hard / Expert / Master) */}
          <div>
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-bold text-[#D4B477]">{t.difficultyLabel}</span>
              <span className="text-[11px] text-[#9299A6]">{t.previewNote}</span>
            </div>
            <div
              className="grid grid-cols-5 gap-1.5"
              role="tablist"
              aria-label={t.difficultyLabel}
            >
              {entry.difficulties.map((d) => {
                const isActive = d.difficulty === selectedDifficulty;
                return (
                  <button
                    key={d.difficulty}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setSelectedDifficulty(d.difficulty)}
                    className={`flex min-h-[44px] cursor-pointer flex-col items-center justify-center border px-1 py-1.5 text-center transition-colors focus-visible:outline-2 focus-visible:outline-[#D4B477] ${
                      isActive
                        ? 'border-[#D4B477] bg-[#222731] text-[#E8E9ED]'
                        : 'border-[#303642] bg-[#0C0E12] text-[#9299A6] hover:border-[#647084] hover:text-[#E8E9ED]'
                    }`}
                    style={isActive ? { borderColor: asset.accentHex } : undefined}
                  >
                    <span className="flex items-center gap-1 text-[11px] font-bold leading-none whitespace-nowrap">
                      {!d.unlocked && <Lock className="h-3 w-3 shrink-0 text-[#9299A6]" />}
                      {DIFFICULTY_LABELS[d.difficulty][lang]}
                    </span>
                    <span className="mt-1 text-[10px] leading-none text-[#9299A6] tabular-nums">
                      LV.{d.recommendedRiderLevel}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Unlock Status Notice (never bypasses locked difficulties) */}
          {!diffEntry.unlocked && (
            <div className="flex items-center gap-2 border border-[#303642] bg-[#0C0E12] px-3 py-2 text-xs text-[#C7D5E5]">
              <Lock className="h-4 w-4 shrink-0 text-[#9299A6]" />
              <span>
                <strong className="font-semibold text-[#E8E9ED]">{t.locked}</strong> ·{' '}
                {unlockReasonText}
              </span>
            </div>
          )}

          {/* Core Authoritative Difficulty Stats */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="border border-[#303642] bg-[#0C0E12] px-2.5 py-2">
              <div className="text-[10px] text-[#9299A6]">{t.recommendedLevel}</div>
              <div className="mt-0.5 text-sm font-bold text-[#E8E9ED] tabular-nums">
                LV.{diffEntry.recommendedRiderLevel}
              </div>
            </div>
            <div className="border border-[#303642] bg-[#0C0E12] px-2.5 py-2">
              <div className="text-[10px] text-[#9299A6]">{t.staminaCost}</div>
              <div className="mt-0.5 text-sm font-bold text-[#38BDF8] tabular-nums">
                {diffEntry.staminaCost}
              </div>
            </div>
            {isMaterialDungeon ? (
              <>
                <div className="border border-[#303642] bg-[#0C0E12] px-2.5 py-2">
                  <div className="text-[10px] text-[#9299A6]">{t.expectedExp}</div>
                  <div className="mt-0.5 text-sm font-bold text-[#F59E0B] tabular-nums">
                    {diffEntry.forgeRewards?.expectedEquipmentExp.toLocaleString() ?? 0}
                  </div>
                </div>
                <div className="border border-[#303642] bg-[#0C0E12] px-2.5 py-2">
                  <div className="text-[10px] text-[#9299A6]">{t.masterChance}</div>
                  <div className="mt-0.5 text-sm font-bold text-[#D4B477] tabular-nums">
                    {formatRatePercent(diffEntry.forgeRewards?.masterStoneChance ?? 0)}
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="border border-[#303642] bg-[#0C0E12] px-2.5 py-2">
                  <div className="text-[10px] text-[#9299A6]">{t.equipmentDrops}</div>
                  <div className="mt-0.5 text-sm font-bold text-[#E8E9ED] tabular-nums">
                    {diffEntry.equipmentDropCount} {t.pieceUnit}
                  </div>
                </div>
                <div className="border border-[#303642] bg-[#0C0E12] px-2.5 py-2">
                  <div className="text-[10px] text-[#9299A6]">{t.goldReward}</div>
                  <div className="mt-0.5 inline-flex items-center gap-1.5 text-sm font-bold text-[#D4B477] tabular-nums">
                    <ProgressionItemIcon itemId={GOLD_ITEM_ID} className="h-3.5 w-3.5 shrink-0" />
                    <span>{diffEntry.goldReward.toLocaleString()}</span>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Authoritative Drop Rates OR Forge Guaranteed Quantities */}
          {isMaterialDungeon && diffEntry.forgeRewards ? (
            <div className="border border-[#303642] bg-[#0C0E12] p-3">
              <div className="mb-2 text-xs font-semibold text-[#E8E9ED]">
                {t.guaranteedStones}
              </div>
              <div className="flex flex-wrap items-center gap-4">
                {diffEntry.forgeRewards.basicStones > 0 && (
                  <div className="flex items-center gap-2 text-xs tabular-nums">
                    <EnhancementMaterialIcon itemId="enhancement_stone_basic" className="h-6 w-6" />
                    <span className="font-bold text-[#E8E9ED]">
                      ×{diffEntry.forgeRewards.basicStones}
                    </span>
                  </div>
                )}
                {diffEntry.forgeRewards.advancedStones > 0 && (
                  <div className="flex items-center gap-2 text-xs tabular-nums">
                    <EnhancementMaterialIcon
                      itemId="enhancement_stone_advanced"
                      className="h-6 w-6"
                    />
                    <span className="font-bold text-[#E8E9ED]">
                      ×{diffEntry.forgeRewards.advancedStones}
                    </span>
                  </div>
                )}
                {diffEntry.forgeRewards.masterStoneChance > 0 && (
                  <div className="flex items-center gap-2 text-xs tabular-nums">
                    <EnhancementMaterialIcon itemId="enhancement_stone_master" className="h-6 w-6" />
                    <span className="font-semibold text-[#F59E0B]">
                      {formatRatePercent(diffEntry.forgeRewards.masterStoneChance)}
                    </span>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="border border-[#303642] bg-[#0C0E12] p-3">
              <div className="mb-2 text-xs font-semibold text-[#E8E9ED]">{t.dropRates}</div>
              <div className="grid grid-cols-5 gap-1.5 text-center">
                {(['R', 'SR', 'SSR', 'UR', 'SECRET'] as const).map((tier) => {
                  const rate = diffEntry.rarityDropTable[tier];
                  const tierColor =
                    tier === 'SECRET'
                      ? '#E879F9'
                      : tier === 'UR'
                        ? '#EF5364'
                        : tier === 'SSR'
                          ? '#D4B477'
                          : tier === 'SR'
                            ? '#A855F7'
                            : '#9299A6';
                  return (
                    <div
                      key={tier}
                      className={`border border-[#303642] bg-[#181C24] py-1.5 ${
                        rate === 0 ? 'opacity-40' : ''
                      }`}
                    >
                      <div className="text-[10px] font-bold" style={{ color: tierColor }}>
                        {tier}
                      </div>
                      <div className="mt-0.5 text-xs font-semibold text-[#E8E9ED] tabular-nums">
                        {formatRatePercent(rate)}
                      </div>
                    </div>
                  );
                })}
              </div>
              {selectedDifficulty === 'MASTER' && (
                <p className="mt-2 text-[11px] text-[#C7D5E5]/85">{t.secretNote}</p>
              )}
            </div>
          )}

          {/* Master Target Set & Shared UR Pity (Equipment Dungeons only) */}
          {!isMaterialDungeon && selectedDifficulty === 'MASTER' && (
            <div className="space-y-2.5 border border-[#303642] bg-[#0C0E12] p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-[#D4B477]">{t.targetSetTitle}</div>
                <div className="text-xs font-semibold text-[#E8E9ED] tabular-nums">
                  {t.masterPityTitle}: {entry.masterPityCounter}/{entry.masterPityThreshold}
                </div>
              </div>
              <p className="text-[11px] text-[#9299A6]">{t.targetSetHint}</p>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedTargetSet(null)}
                  className={`min-h-[34px] cursor-pointer border px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    selectedTargetSet === null
                      ? 'border-[#D4B477] bg-[#222731] text-[#D4B477]'
                      : 'border-[#303642] bg-[#181C24] text-[#9299A6] hover:text-[#E8E9ED]'
                  }`}
                >
                  {t.noTargetSet}
                </button>
                {def.setIds.map((setId) => {
                  const active = selectedTargetSet === setId;
                  return (
                    <button
                      key={setId}
                      type="button"
                      onClick={() => setSelectedTargetSet(setId)}
                      className={`inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 border px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[#222731] text-[#E8E9ED]'
                          : 'border-[#303642] bg-[#181C24] text-[#9299A6] hover:text-[#E8E9ED]'
                      }`}
                      style={active ? { borderColor: asset.accentHex } : undefined}
                    >
                      <DungeonSetEmblem setId={setId} className="h-4 w-4 shrink-0" />
                      {getLocalizedSetName(setId, lang)}
                      {active && (
                        <span className="text-[10px]" style={{ color: asset.accentHex }}>
                          {t.targetRateLabel}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-[#9299A6]">{t.masterPityHint}</p>
            </div>
          )}

          {/* Action Row: Team Preparation (connected) + Honest Unavailable Battle Notice */}
          <div className="mt-auto space-y-2 border-t border-[#303642] pt-3">
            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                onClick={onOpenTeamPrep}
                className="inline-flex min-h-[42px] flex-1 cursor-pointer items-center justify-center gap-2 border-2 border-[#D4B477] bg-[#222731] px-4 text-xs font-bold text-[#D4B477] transition-colors hover:bg-[#D4B477] hover:text-[#0C0E12] focus-visible:outline-2 focus-visible:outline-[#D4B477] whitespace-nowrap"
              >
                <Users className="h-4 w-4 shrink-0" />
                {t.teamPrep}
              </button>
              <button
                type="button"
                disabled
                aria-disabled="true"
                className="inline-flex min-h-[42px] flex-1 cursor-not-allowed items-center justify-center gap-2 border-2 border-[#303642] bg-[#0C0E12] px-4 text-xs font-bold text-[#9299A6] opacity-75 whitespace-nowrap"
              >
                <Shield className="h-4 w-4 shrink-0" />
                {t.startBattleUnavailable}
              </button>
            </div>
            <p className="text-[11px] leading-snug text-[#9299A6]">
              {t.missingCombatDep} {t.missingStaminaDep}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
