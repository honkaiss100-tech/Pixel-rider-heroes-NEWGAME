/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { memo } from 'react';
import type { Language } from '../i18n';
import {
  formatBuildStatDelta,
  formatBuildStatValue,
  formatEquipmentStatDelta,
  formatEquipmentStatValue,
} from '../progression/equipmentPreview';
import { RarityFrame } from '../RarityFrame';
import type { EquipmentInstance } from '../progression/equipmentDatabase';
import type {
  EquipmentPreviewComparisonResult,
  SetBonusImpactEntry,
} from '../progression/equipmentPreview';
import { EquipmentArtwork, EquipmentSetEmblem } from './EquipmentCard';
import {
  EQUIPMENT_UI_TEXT,
  getLocalizedRiderStatLabel,
  getLocalizedSetDesc,
  getLocalizedSetName,
  getLocalizedStatLabel,
} from './equipmentI18n';

function deltaColorClass(delta: number): string {
  if (delta > 0) return 'text-emerald-400';
  if (delta < 0) return 'text-rose-400';
  return 'text-[#9299A6]';
}

function deltaPrefixGlyph(delta: number): string {
  if (delta > 0) return '▲ ';
  if (delta < 0) return '▼ ';
  return '— ';
}

function setStatusStyle(status: SetBonusImpactEntry['status']): {
  labelKey: 'activated' | 'deactivated' | 'retained' | 'incomplete';
  textClass: string;
} {
  switch (status) {
    case 'ACTIVATED':
      return { labelKey: 'activated', textClass: 'text-emerald-400' };
    case 'DEACTIVATED':
      return { labelKey: 'deactivated', textClass: 'text-rose-400' };
    case 'RETAINED':
      return { labelKey: 'retained', textClass: 'text-[#D4B477]' };
    case 'INCOMPLETE':
      return { labelKey: 'incomplete', textClass: 'text-[#9299A6]' };
  }
}

export interface EquipmentComparisonPanelProps {
  preview: EquipmentPreviewComparisonResult;
  lang: Language;
  showItemLayer?: boolean;
  currentInstance?: EquipmentInstance | null;
  candidateInstance?: EquipmentInstance | null;
}

/**
 * Shared read-only 3-layer Equipment Comparison Panel:
 *  1. Item Comparison (Main Stat & Sub Stat differences)
 *  2. Set Bonus Impact (activated, deactivated, retained, incomplete)
 *  3. Projected Build Comparison (Current vs Projected + separate Special Effects)
 */
export const EquipmentComparisonPanel = memo(function EquipmentComparisonPanel({
  preview,
  lang,
  showItemLayer = true,
  currentInstance = null,
  candidateInstance = null,
}: EquipmentComparisonPanelProps) {
  const t = EQUIPMENT_UI_TEXT[lang];
  const { itemComparison, setSummary, statRows, specialEffects } = preview;

  const comboLabel =
    setSummary.activeFourPieceCount > 0
      ? t.activeFourPiece
      : setSummary.isDoubleTwoPiece
        ? t.doubleTwoPiece
        : setSummary.isMixedTwoPiece
          ? t.mixedTwoPiece
          : null;

  return (
    <div className="space-y-3" data-testid="equipment-comparison-panel">
      {/* Layer 1: Item Comparison */}
      {showItemLayer && itemComparison.rows.length > 0 && (
        <section className="border border-[#303642] bg-[#0C0E12]/70 p-2.5">
          <h3 className="text-[10px] font-semibold tracking-[0.06em] text-[#D4B477]">
            {t.itemComparison}
          </h3>
          {(currentInstance || candidateInstance) && (
            <div className="mt-2 flex items-center justify-center gap-3 border-b border-[#303642]/60 pb-2">
              <div className="flex items-center gap-2 text-[10px] text-[#9299A6]">
                <div className="h-10 w-10 shrink-0">
                  <RarityFrame
                    rarity={currentInstance?.rarity ?? null}
                    size="icon"
                    animated={false}
                    className="h-full w-full"
                  >
                    <div className="flex h-full w-full items-center justify-center bg-[#12161D]">
                      <EquipmentArtwork
                        setId={currentInstance?.setId ?? null}
                        slot={currentInstance?.slot ?? candidateInstance?.slot ?? 'weapon'}
                        className="h-6 w-6"
                      />
                    </div>
                  </RarityFrame>
                </div>
                <span>{currentInstance ? `+${currentInstance.enhancementLevel}` : t.emptySlot}</span>
              </div>
              <span className="text-xs text-[#D4B477]" aria-hidden="true">→</span>
              <div className="flex items-center gap-2 text-[10px] text-[#E8E9ED]">
                <div className="h-10 w-10 shrink-0">
                  <RarityFrame
                    rarity={candidateInstance?.rarity ?? null}
                    size="icon"
                    animated={false}
                    className="h-full w-full"
                  >
                    <div className="flex h-full w-full items-center justify-center bg-[#12161D]">
                      <EquipmentArtwork
                        setId={candidateInstance?.setId ?? null}
                        slot={candidateInstance?.slot ?? currentInstance?.slot ?? 'weapon'}
                        className="h-6 w-6"
                      />
                    </div>
                  </RarityFrame>
                </div>
                <span>{candidateInstance ? `+${candidateInstance.enhancementLevel}` : t.emptySlot}</span>
              </div>
            </div>
          )}
          <div className="mt-1.5 divide-y divide-[#303642]/60 text-[11px]">
            {itemComparison.rows.map((row) => (
              <div
                key={row.statId}
                className="flex items-center justify-between gap-2 py-1 tabular-nums"
              >
                <span className="min-w-0 truncate text-[#9299A6]">
                  {getLocalizedStatLabel(row.statId, lang)}
                  {row.isMainStat && (
                    <span className="ml-1 text-[9px] text-[#D4B477]">*</span>
                  )}
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="text-[#9299A6]">
                    {formatEquipmentStatValue(row.statId, row.currentValue)}
                  </span>
                  <span className="text-[#525C6E]">→</span>
                  <span className="font-semibold text-[#E8E9ED]">
                    {formatEquipmentStatValue(row.statId, row.candidateValue)}
                  </span>
                  <span className={`min-w-[54px] text-right font-semibold ${deltaColorClass(row.delta)}`}>
                    {row.delta === 0 ? '—' : `${deltaPrefixGlyph(row.delta)}${formatEquipmentStatDelta(row.statId, row.delta)}`}
                  </span>
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Layer 2: Set Bonus Impact */}
      <section className="border border-[#303642] bg-[#0C0E12]/70 p-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[10px] font-semibold tracking-[0.06em] text-[#D4B477]">
            {t.setBonusImpact}
          </h3>
          {comboLabel && (
            <span className="text-[9px] font-medium text-[#D4B477]">{comboLabel}</span>
          )}
        </div>
        {setSummary.entries.length === 0 ? (
          <div className="mt-1.5 text-[11px] text-[#9299A6]">{t.noActiveSets}</div>
        ) : (
          <div className="mt-1.5 divide-y divide-[#303642]/60 text-[11px]">
            {setSummary.entries.map((entry) => {
              const st = setStatusStyle(entry.status);
              return (
                <div key={entry.setId} className="py-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-[#E8E9ED]">
                      <EquipmentSetEmblem
                        setId={entry.setId}
                        className={`h-4 w-4 shrink-0 ${
                          entry.status === 'INCOMPLETE' || entry.status === 'DEACTIVATED'
                            ? 'opacity-45'
                            : ''
                        }`}
                      />
                      <span className="truncate">
                        {getLocalizedSetName(entry.setId, lang)}{' '}
                        <span className="text-[10px] font-normal text-[#9299A6] tabular-nums">
                          ({entry.currentPieces}/{entry.requiredPieces} → {entry.projectedPieces}/{entry.requiredPieces})
                        </span>
                      </span>
                    </span>
                    <span className={`text-[10px] font-semibold ${st.textClass}`}>
                      {t[st.labelKey]}
                      {entry.projectedStacks > 1 ? ` ×${entry.projectedStacks}` : ''}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[10px] text-[#9299A6]">
                    {getLocalizedSetDesc(entry.setId, lang)}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Layer 3: Projected Build Comparison */}
      <section className="border border-[#303642] bg-[#0C0E12]/70 p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <h3 className="text-[10px] font-semibold tracking-[0.06em] text-[#D4B477]">
            {t.buildComparison}
          </h3>
          <span className="text-[9px] text-[#9299A6]">{t.previewOnlyBadge}</span>
        </div>
        <div className="mt-1.5 grid grid-cols-4 gap-1 border-b border-[#303642] pb-1 text-[9px] font-semibold text-[#9299A6]">
          <span>{t.sortStat}</span>
          <span className="text-right">{t.current}</span>
          <span className="text-right">{t.projected}</span>
          <span className="text-right">{t.diff}</span>
        </div>
        <div className="divide-y divide-[#303642]/50 text-[11px] tabular-nums">
          {statRows.map((row) => (
            <div key={row.key} className="grid grid-cols-4 items-center gap-1 py-1">
              <span className="truncate text-[#9299A6]">
                {getLocalizedRiderStatLabel(row.key, lang)}
              </span>
              <span className="text-right text-[#9299A6]">
                {formatBuildStatValue(row.currentValue, row.unit)}
              </span>
              <span className="text-right font-semibold text-[#E8E9ED]">
                {formatBuildStatValue(row.projectedValue, row.unit)}
              </span>
              <span className={`text-right font-semibold ${deltaColorClass(row.delta)}`}>
                {row.delta === 0
                  ? '—'
                  : `${deltaPrefixGlyph(row.delta)}${formatBuildStatDelta(row.delta, row.unit)}`}
              </span>
            </div>
          ))}
        </div>

        {/* Special Effects separated explicitly (never converted to ATK/Healing/Power Score) */}
        <div className="mt-2.5 border-t border-[#303642] pt-2">
          <div className="flex items-center justify-between gap-2 text-[10px]">
            <span className="font-semibold text-[#D4B477]">{t.specialEffects}</span>
            <span className="text-[9px] text-[#9299A6]">{t.specialEffectInactive}</span>
          </div>
          <div className="mt-1 divide-y divide-[#303642]/50 text-[11px] tabular-nums">
            {specialEffects.map((fx) => (
              <div key={fx.effectId} className="grid grid-cols-4 items-center gap-1 py-1">
                <span className="truncate text-[#9299A6]">
                  {fx.effectId === 'def_ignore' ? t.defIgnore : t.lifesteal}
                </span>
                <span className="text-right text-[#9299A6]">{fx.currentPercent}%</span>
                <span className="text-right font-semibold text-[#E8E9ED]">
                  {fx.projectedPercent}%
                </span>
                <span className={`text-right font-semibold ${deltaColorClass(fx.deltaPercent)}`}>
                  {fx.deltaPercent === 0
                    ? '—'
                    : `${deltaPrefixGlyph(fx.deltaPercent)}${fx.deltaPercent > 0 ? '+' : ''}${fx.deltaPercent} pp`}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
});
