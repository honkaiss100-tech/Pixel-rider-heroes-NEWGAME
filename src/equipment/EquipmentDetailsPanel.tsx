/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { memo } from 'react';
import { RarityFrame } from '../RarityFrame';
import { PixelLockIcon } from '../RiderCard';
import { RIDER_BY_ID } from '../riderDatabase';
import type { PlayerRosterSaveData } from '../riderDatabase';
import {
  EQUIPMENT_DEFINITION_REGISTRY,
  EQUIPMENT_ENHANCEMENT_MAX_LEVEL,
  EXCLUSIVE_EQUIPMENT_SLOT,
  getEquipmentEnhancementRemainingCapacity,
} from '../progression/equipmentDatabase';
import type { EquipmentInstance } from '../progression/equipmentDatabase';
import { evaluateEquipmentSaleEligibility } from '../progression/equipmentManagement';
import { formatEquipmentStatValue } from '../progression/equipmentPreview';
import type { PlayerInventoryState } from '../progression/itemDatabase';
import type { Language } from '../i18n';
import {
  EQUIPMENT_UI_TEXT,
  getLocalizedSetDesc,
  getLocalizedSetName,
  getLocalizedSlotLabel,
  getLocalizedStatLabel,
} from './equipmentI18n';
import { EquipmentArtwork, EquipmentSetEmblem, SubStatRollDots } from './EquipmentCard';

export interface EquipmentDetailsPanelProps {
  instance: EquipmentInstance | null;
  equippedRiderId: string | null;
  activeRiderId: string;
  activeRiderOwned: boolean;
  /** When false (Global Inventory mode), hides Rider-specific Equip/Unequip/Transfer/Compare buttons. */
  showRiderActions?: boolean;
  inventory: PlayerInventoryState;
  roster: PlayerRosterSaveData;
  lang: Language;
  onEquip: () => void;
  onUnequip: () => void;
  onTransfer: () => void;
  onCompare: () => void;
  onEnhance: () => void;
  onToggleLock: () => void;
  onSell: () => void;
  onOpenRollHistory: () => void;
  onOpenSetInfo: () => void;
}

export const EquipmentDetailsPanel = memo(function EquipmentDetailsPanel({
  instance,
  equippedRiderId,
  activeRiderId,
  activeRiderOwned,
  showRiderActions = true,
  inventory,
  roster,
  lang,
  onEquip,
  onUnequip,
  onTransfer,
  onCompare,
  onEnhance,
  onToggleLock,
  onSell,
  onOpenRollHistory,
  onOpenSetInfo,
}: EquipmentDetailsPanelProps) {
  const t = EQUIPMENT_UI_TEXT[lang];

  if (!instance) {
    return (
      <div className="flex h-full min-h-0 items-center justify-center border border-[#303642] bg-[#181C24] p-4 text-center text-xs text-[#9299A6]">
        {t.selectItemPrompt}
      </div>
    );
  }

  const def = EQUIPMENT_DEFINITION_REGISTRY[instance.definitionId];
  const displayName =
    def?.localizedName[lang] ??
    `${getLocalizedSetName(instance.setId, lang)} ${getLocalizedSlotLabel(instance.slot, lang)}`;
  const isExclusive = instance.slot === EXCLUSIVE_EQUIPMENT_SLOT;
  const equippedRider = equippedRiderId ? RIDER_BY_ID[equippedRiderId] : null;
  const isEquippedOnActive = equippedRiderId === activeRiderId;
  const isEquippedOnOther = Boolean(equippedRiderId && equippedRiderId !== activeRiderId);
  const activeLoadoutSlotOccupied = Boolean(
    roster.ownedRiders[activeRiderId]?.equipmentReferences?.[instance.slot] && !isEquippedOnActive
  );

  const saleElig = evaluateEquipmentSaleEligibility(inventory, roster, instance.instanceId);
  const hasIncompleteHistory = instance.subStats.some((s) => !Array.isArray(s.rolls) || s.rolls.length === 0);

  let nextExpReq: number | null = null;
  if (!isExclusive && instance.enhancementLevel < EQUIPMENT_ENHANCEMENT_MAX_LEVEL) {
    const cap = getEquipmentEnhancementRemainingCapacity(
      instance.enhancementLevel,
      instance.enhancementExp,
      instance.rarity,
      instance.enhancementLevel + 1,
      instance.slot
    );
    if (cap.ok) {
      nextExpReq = instance.enhancementExp + cap.remainingCapacity;
    }
  }

  const expPercent =
    nextExpReq && nextExpReq > 0
      ? Math.min(100, Math.round((instance.enhancementExp / nextExpReq) * 100))
      : instance.enhancementLevel >= EQUIPMENT_ENHANCEMENT_MAX_LEVEL
        ? 100
        : 0;

  let sellBlockedLabel = '';
  if (!saleElig.sellable) {
    if (saleElig.blockingCode === 'SALE_ITEM_SECRET_UNSELLABLE') sellBlockedLabel = t.unsellableSecret;
    else if (saleElig.blockingCode === 'SALE_ITEM_EXCLUSIVE_UNSELLABLE') sellBlockedLabel = t.unsellableExclusive;
    else if (saleElig.blockingCode === 'SALE_ITEM_LOCKED') sellBlockedLabel = t.unsellableLocked;
    else if (saleElig.blockingCode === 'SALE_ITEM_EQUIPPED') sellBlockedLabel = t.unsellableEquipped;
  }

  return (
    <div
      className="flex h-full min-h-0 flex-col border border-[#303642] bg-[#181C24]"
      data-testid="equipment-details-panel"
    >
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {/* Header */}
        <div className="flex items-start gap-2.5 border-b border-[#303642] pb-2.5">
          <div className="h-14 w-14 shrink-0">
            <RarityFrame rarity={instance.rarity} size="static" animated={false} className="h-full w-full">
              <div className="flex h-full w-full items-center justify-center bg-[#12161D]">
                <EquipmentArtwork
                  setId={instance.setId}
                  definitionId={instance.definitionId}
                  slot={instance.slot}
                  className="h-9 w-9"
                />
              </div>
            </RarityFrame>
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-xs font-semibold text-[#E8E9ED]">
                {displayName}
              </span>
              <span className="shrink-0 text-xs font-bold text-[#D4B477] tabular-nums">
                +{instance.enhancementLevel}
              </span>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[10px] text-[#9299A6]">
              <span>{getLocalizedSlotLabel(instance.slot, lang)}</span>
              <span aria-hidden="true">·</span>
              <span>{instance.rarity}</span>
              <span aria-hidden="true">·</span>
              <span className={instance.locked ? 'text-[#D4B477]' : 'text-[#9299A6]'}>
                {instance.locked ? t.locked : t.unlocked}
              </span>
            </div>
            <div className="mt-1 text-[10px] text-[#E8E9ED]/85">
              {equippedRider
                ? `${t.equippedBy}: ${equippedRider.name}`
                : t.unequipped}
            </div>
          </div>
        </div>

        {/* Partial Enhancement EXP bar */}
        {!isExclusive && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10px] tabular-nums">
              <span className="text-[#9299A6]">{t.enhancementLevel}</span>
              <span className="text-[#E8E9ED]">
                {instance.enhancementLevel >= EQUIPMENT_ENHANCEMENT_MAX_LEVEL
                  ? t.maxLevelReached
                  : `${instance.enhancementExp.toLocaleString()} / ${(nextExpReq ?? 0).toLocaleString()} EXP`}
              </span>
            </div>
            <div className="h-1.5 w-full bg-[#0C0E12]">
              <div
                className="h-full bg-[#D4B477]"
                style={{ width: `${expPercent}%` }}
              />
            </div>
          </div>
        )}

        {/* Main Stat */}
        <div className="border border-[#303642] bg-[#0C0E12]/70 px-2.5 py-2">
          <div className="text-[10px] font-medium text-[#9299A6]">{t.mainStat}</div>
          <div className="mt-0.5 flex items-baseline justify-between gap-2">
            <span className="text-xs text-[#E8E9ED]">
              {getLocalizedStatLabel(instance.mainStat.statId, lang)}
            </span>
            <span className="text-sm font-bold text-[#D4B477] tabular-nums">
              {formatEquipmentStatValue(instance.mainStat.statId, instance.mainStat.value)}
            </span>
          </div>
        </div>

        {/* Sub Stats + Gold Roll Dots */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold tracking-[0.06em] text-[#D4B477]">
              {t.subStats} ({instance.subStats.length}/4)
            </span>
            <button
              type="button"
              onClick={onOpenRollHistory}
              className="cursor-pointer text-[10px] text-[#D4B477] underline-offset-2 hover:underline"
            >
              {t.rollHistory}
            </button>
          </div>
          {instance.subStats.length === 0 ? (
            <div className="text-[11px] text-[#9299A6]">{t.noSubStats}</div>
          ) : (
            <div className="divide-y divide-[#303642]/60 border border-[#303642] bg-[#0C0E12]/50 px-2.5">
              {instance.subStats.map((sub) => {
                const hasHistory = Array.isArray(sub.rolls) && sub.rolls.length > 0;
                return (
                  <div
                    key={sub.statId}
                    className="flex items-center justify-between gap-2 py-1.5 text-[11px]"
                  >
                    <span className="min-w-0 truncate text-[#9299A6]">
                      {getLocalizedStatLabel(sub.statId, lang)}
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <SubStatRollDots
                        rollCount={sub.rolls?.length ?? 0}
                        hasHistory={hasHistory}
                      />
                      <span className="min-w-[46px] text-right font-semibold text-[#E8E9ED] tabular-nums">
                        {formatEquipmentStatValue(sub.statId, sub.value)}
                      </span>
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          {hasIncompleteHistory && (
            <div className="text-[9px] leading-snug text-[#D4B477]/90">
              {t.legacyHistoryIncomplete}
            </div>
          )}
        </div>

        {/* Set Information */}
        <div className="border border-[#303642] bg-[#0C0E12]/50 p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-[#D4B477]">
              <EquipmentSetEmblem setId={instance.setId} className="h-4 w-4 shrink-0" />
              <span className="truncate">{getLocalizedSetName(instance.setId, lang)}</span>
            </span>
            <button
              type="button"
              onClick={onOpenSetInfo}
              className="cursor-pointer text-[10px] text-[#9299A6] hover:text-[#E8E9ED]"
            >
              {t.setInfo}
            </button>
          </div>
          <div className="mt-1 text-[10px] leading-relaxed text-[#9299A6]">
            {getLocalizedSetDesc(instance.setId, lang)}
          </div>
        </div>
      </div>

      {/* Contextual Action Bar */}
      <div className="shrink-0 space-y-1.5 border-t border-[#303642] bg-[#12161D] p-2.5">
        {showRiderActions && activeRiderOwned && !isExclusive && (
          <div className="grid grid-cols-2 gap-1.5">
            {isEquippedOnActive ? (
              <button
                type="button"
                onClick={onUnequip}
                className="cursor-pointer border border-[#303642] bg-[#181C24] px-2.5 py-2 text-[11px] font-semibold text-[#E8E9ED] hover:border-[#D4B477]"
              >
                {t.unequip}
              </button>
            ) : isEquippedOnOther ? (
              <button
                type="button"
                onClick={onTransfer}
                className="cursor-pointer border border-[#D4B477] bg-[#D4B477] px-2.5 py-2 text-[11px] font-bold text-[#0C0E12] hover:bg-[#e1c48d]"
              >
                {t.transfer}
              </button>
            ) : (
              <button
                type="button"
                onClick={onEquip}
                className="cursor-pointer border border-[#D4B477] bg-[#D4B477] px-2.5 py-2 text-[11px] font-bold text-[#0C0E12] hover:bg-[#e1c48d]"
              >
                {activeLoadoutSlotOccupied ? t.replace : t.equip}
              </button>
            )}

            <button
              type="button"
              onClick={onCompare}
              className="cursor-pointer border border-[#303642] bg-[#181C24] px-2.5 py-2 text-[11px] font-semibold text-[#E8E9ED] hover:border-[#D4B477]"
            >
              {t.compare}
            </button>
          </div>
        )}

        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={onEnhance}
            disabled={isExclusive}
            className="cursor-pointer border border-[#D4B477]/70 bg-[#181C24] px-2 py-1.5 text-[10px] font-semibold text-[#D4B477] hover:bg-[#D4B477]/15 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {t.enhance}
          </button>
          <button
            type="button"
            onClick={onToggleLock}
            className="flex cursor-pointer items-center justify-center gap-1 border border-[#303642] bg-[#181C24] px-2 py-1.5 text-[10px] font-semibold text-[#E8E9ED] hover:border-[#D4B477]"
          >
            <PixelLockIcon className="h-3 w-3" />
            <span>{instance.locked ? t.unlock : t.lock}</span>
          </button>
          <button
            type="button"
            onClick={onSell}
            disabled={!saleElig.sellable}
            title={!saleElig.sellable ? sellBlockedLabel : undefined}
            className="cursor-pointer border border-rose-500/50 bg-[#181C24] px-2 py-1.5 text-[10px] font-semibold text-rose-300 hover:bg-rose-500/15 disabled:cursor-not-allowed disabled:border-[#303642] disabled:text-[#525C6E]"
          >
            {t.sell}
          </button>
        </div>
        {!saleElig.sellable && sellBlockedLabel && (
          <div className="text-center text-[9px] text-[#9299A6]">{sellBlockedLabel}</div>
        )}
      </div>
    </div>
  );
});
