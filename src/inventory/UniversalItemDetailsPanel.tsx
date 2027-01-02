/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { memo, useMemo } from 'react';
import { ProgressionItemIcon } from '../ProgressionItemIcon';
import { RarityFrame } from '../RarityFrame';
import { PixelLockIcon } from '../RiderCard';
import { RIDER_BY_ID } from '../riderDatabase';
import type { PlayerRosterSaveData } from '../riderDatabase';
import type { PlayerInventoryState } from '../progression/itemDatabase';
import { UNIVERSAL_RIDER_CARD_ID } from '../progression/itemDatabase';
import type { Language } from '../i18n';
import { EquipmentDetailsPanel } from '../equipment/EquipmentDetailsPanel';
import { SignatureCardArt } from '../cards/SignatureCardArt';
import {
  formatCardModifiersSummary,
  resolveSignatureCardContribution,
} from '../cards/signatureCardEngine';
import { CARD_CLASS_DISPLAY_LABELS } from '../cards/signatureCardRegistry';
import {
  UNIVERSAL_INVENTORY_TEXT,
  getEntrySubcategoryLabel,
  getStackableUsageMeta,
  resolveItemAcquisitionSources,
} from './universalInventoryRegistry';
import type {
  ItemAcquisitionSource,
  UniversalInventoryEntry,
} from './universalInventoryRegistry';

export interface UniversalItemDetailsPanelProps {
  entry: UniversalInventoryEntry | null;
  activeRiderId: string;
  activeRiderOwned: boolean;
  showRiderEquipmentActions: boolean;
  inventory: PlayerInventoryState;
  roster: PlayerRosterSaveData;
  lang: Language;
  /** Optional close button for mobile/compact drawer presentation. */
  onCloseDrawer?: () => void;
  // Equipment actions (only invoked when entry.kind === 'equipment')
  onEquip: () => void;
  onUnequip: () => void;
  onTransfer: () => void;
  onCompare: () => void;
  onEnhance: () => void;
  onToggleLock: () => void;
  onSell: () => void;
  onOpenRollHistory: () => void;
  onOpenSetInfo: () => void;
  // Real acquisition source navigation (Global Inventory mode)
  onNavigateToStage?: (stageId: string) => void;
  onNavigateToDungeon?: (dungeonId?: string) => void;
}

const AcquisitionSourcesList = memo(function AcquisitionSourcesList({
  sources,
  lang,
  onNavigateToStage,
  onNavigateToDungeon,
}: {
  sources: readonly ItemAcquisitionSource[];
  lang: Language;
  onNavigateToStage?: (stageId: string) => void;
  onNavigateToDungeon?: (dungeonId?: string) => void;
}) {
  const t = UNIVERSAL_INVENTORY_TEXT[lang];

  if (sources.length === 0) {
    return <div className="text-[10px] text-[#9299A6]">{t.noSourcesYet}</div>;
  }

  return (
    <div className="space-y-1.5">
      {sources.map((src, idx) => {
        const label = lang === 'th' ? src.labelTh : src.labelEn;
        const detail = lang === 'th' ? src.detailTh : src.detailEn;
        const lockReason = lang === 'th' ? src.lockReasonTh : src.lockReasonEn;
        const canGo =
          src.unlocked &&
          ((src.kind === 'stage' && Boolean(src.targetId && onNavigateToStage)) ||
            (src.kind === 'dungeon' && Boolean(src.targetId && onNavigateToDungeon)));

        const handleGo = () => {
          if (!canGo || !src.targetId) return;
          if (src.kind === 'stage') onNavigateToStage?.(src.targetId);
          else if (src.kind === 'dungeon') onNavigateToDungeon?.(src.targetId);
        };

        return (
          <div
            key={`${src.kind}-${src.targetId ?? idx}`}
            className="flex items-center justify-between gap-2 border border-[#303641] bg-[#0C0E12]/70 px-2.5 py-2"
          >
            <div className="min-w-0 flex-1">
              <div className="truncate text-[10px] font-semibold text-[#F3E6C9]">{label}</div>
              <div className="truncate text-[9px] text-[#9299A6]">
                {detail}
                {!src.unlocked && lockReason ? ` · ${lockReason}` : ''}
              </div>
            </div>
            {src.kind === 'planned' ? (
              <span className="shrink-0 border border-[#303641] bg-[#181C24] px-1.5 py-0.5 text-[8px] font-semibold uppercase tracking-[0.04em] text-[#9299A6]">
                {t.plannedTag}
              </span>
            ) : canGo ? (
              <button
                type="button"
                onClick={handleGo}
                className="shrink-0 cursor-pointer border border-[#C9A353] bg-[#C9A353] px-2 py-1 text-[9px] font-bold text-[#0C0E12] hover:bg-[#dec07a]"
              >
                {t.go}
              </button>
            ) : (
              <span className="inline-flex shrink-0 items-center gap-1 border border-[#303641] bg-[#181C24] px-1.5 py-0.5 text-[8px] font-semibold text-[#9299A6]">
                <PixelLockIcon className="h-2.5 w-2.5" />
                {t.lockedTag}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
});

/**
 * Adaptive Right Item Details Panel for Universal Inventory.
 * Renders Equipment actions ONLY on Equipment items, Material purpose/sources
 * on Materials, and Linked Rider info on Rider Cards / Fragments.
 */
export const UniversalItemDetailsPanel = memo(function UniversalItemDetailsPanel({
  entry,
  activeRiderId,
  activeRiderOwned,
  showRiderEquipmentActions,
  inventory,
  roster,
  lang,
  onCloseDrawer,
  onEquip,
  onUnequip,
  onTransfer,
  onCompare,
  onEnhance,
  onToggleLock,
  onSell,
  onOpenRollHistory,
  onOpenSetInfo,
  onNavigateToStage,
  onNavigateToDungeon,
}: UniversalItemDetailsPanelProps) {
  const t = UNIVERSAL_INVENTORY_TEXT[lang];

  const acquisitionSources = useMemo(
    () => (entry ? resolveItemAcquisitionSources(entry, inventory) : []),
    [entry, inventory]
  );

  if (!entry) {
    return (
      <div className="flex h-full min-h-0 flex-col border border-[#303641] bg-[#181C24]">
        {onCloseDrawer && (
          <div className="flex shrink-0 items-center justify-between border-b border-[#303641] px-3 py-2">
            <span className="text-[10px] font-semibold tracking-[0.06em] text-[#C9A353]">
              {t.detailsTitle}
            </span>
            <button
              type="button"
              onClick={onCloseDrawer}
              className="cursor-pointer border border-[#303641] bg-[#0C0E12] px-2 py-0.5 text-[10px] text-[#F3E6C9]"
            >
              {t.closeDetails}
            </button>
          </div>
        )}
        <div className="flex flex-1 items-center justify-center p-4 text-center text-xs text-[#9299A6]">
          {t.selectItemPrompt}
        </div>
      </div>
    );
  }

  // Equipment Entry: reuse authoritative EquipmentDetailsPanel + real acquisition sources
  if (entry.kind === 'equipment') {
    return (
      <div className="flex h-full min-h-0 flex-col overflow-hidden bg-[#181C24]">
        {onCloseDrawer && (
          <div className="flex shrink-0 items-center justify-between border-b border-[#303641] bg-[#12151B] px-3 py-1.5">
            <span className="text-[10px] font-semibold tracking-[0.06em] text-[#C9A353]">
              {t.detailsTitle}
            </span>
            <button
              type="button"
              onClick={onCloseDrawer}
              className="cursor-pointer border border-[#303641] bg-[#181C24] px-2.5 py-0.5 text-[10px] font-semibold text-[#F3E6C9]"
            >
              {t.closeDetails}
            </button>
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-hidden">
          <EquipmentDetailsPanel
            instance={entry.instance}
            equippedRiderId={entry.equippedRiderId}
            activeRiderId={activeRiderId}
            activeRiderOwned={activeRiderOwned}
            showRiderActions={showRiderEquipmentActions}
            inventory={inventory}
            roster={roster}
            lang={lang}
            onEquip={onEquip}
            onUnequip={onUnequip}
            onTransfer={onTransfer}
            onCompare={onCompare}
            onEnhance={onEnhance}
            onToggleLock={onToggleLock}
            onSell={onSell}
            onOpenRollHistory={onOpenRollHistory}
            onOpenSetInfo={onOpenSetInfo}
          />
        </div>
        {!showRiderEquipmentActions && acquisitionSources.length > 0 && (
          <div className="max-h-[132px] shrink-0 overflow-y-auto border-t border-[#303641] bg-[#12151B] p-2.5">
            <div className="mb-1.5 text-[9px] font-semibold uppercase tracking-[0.06em] text-[#C9A353]">
              {t.acquisitionSources}
            </div>
            <AcquisitionSourcesList
              sources={acquisitionSources}
              lang={lang}
              onNavigateToStage={onNavigateToStage}
              onNavigateToDungeon={onNavigateToDungeon}
            />
          </div>
        )}
      </div>
    );
  }

  // Signature Card Entry (separate from Equipment & Rider Star-Enhancement Cards)
  if (entry.kind === 'signatureCard') {
    const { instance, definition, equippedRiderId } = entry;
    const displayName = definition.localizedName[lang];
    const classLabel = CARD_CLASS_DISPLAY_LABELS[definition.requiredClass][lang];
    const assignedRider = equippedRiderId ? RIDER_BY_ID[equippedRiderId] : null;
    const assocRider = definition.signatureRiderId
      ? RIDER_BY_ID[definition.signatureRiderId]
      : null;
    const contrib = resolveSignatureCardContribution(
      instance,
      equippedRiderId ?? definition.signatureRiderId ?? '__preview__'
    );
    const passiveSummary = contrib ? formatCardModifiersSummary(contrib.passiveModifiers, lang) : [];
    const sigSummary =
      contrib && contrib.signatureModifiers
        ? formatCardModifiersSummary(contrib.signatureModifiers, lang)
        : definition.signatureBonus
          ? formatCardModifiersSummary(
              definition.signatureBonus.valuesByRank[Math.max(0, Math.min(4, instance.rank - 1))],
              lang
            )
          : [];

    return (
      <div
        className="flex h-full min-h-0 flex-col border border-[#303641] bg-[#181C24]"
        data-testid="universal-signature-card-details"
      >
        {onCloseDrawer && (
          <div className="flex shrink-0 items-center justify-between border-b border-[#303641] bg-[#12151B] px-3 py-1.5">
            <span className="text-[10px] font-semibold tracking-[0.06em] text-[#C9A353]">
              {t.detailsTitle}
            </span>
            <button
              type="button"
              onClick={onCloseDrawer}
              className="cursor-pointer border border-[#303641] bg-[#181C24] px-2.5 py-0.5 text-[10px] font-semibold text-[#F3E6C9]"
            >
              {t.closeDetails}
            </button>
          </div>
        )}

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
          <div className="flex items-start gap-3 border-b border-[#303641] pb-3">
            <SignatureCardArt
              cardId={definition.cardId}
              size="sm"
              mode="detail"
              level={instance.level}
              rank={instance.rank}
              locked={instance.locked}
              equipped={Boolean(equippedRiderId)}
              lang={lang}
              className="w-[78px] shrink-0"
            />
            <div className="min-w-0 flex-1">
              <h2 className="text-xs font-bold leading-snug text-[#F3E6C9]">{displayName}</h2>
              <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-[#9299A6]">
                <span className="font-semibold text-[#C9A353]">{definition.rarity}</span>
                <span>·</span>
                <span>{classLabel}</span>
              </div>
              <div className="mt-1.5 text-[10px] tabular-nums text-[#F3E6C9]">
                LV.{instance.level} · R{instance.rank}
                {instance.locked ? ` · ${lang === 'th' ? 'ล็อก' : 'LOCKED'}` : ''}
              </div>
              <div className="mt-1 text-[9px] text-[#9299A6]">
                {assignedRider
                  ? `${lang === 'th' ? 'ติดตั้งกับ' : 'Equipped by'}: ${assignedRider.name}`
                  : lang === 'th'
                    ? 'ยังไม่ได้ติดตั้ง'
                    : 'Not equipped'}
              </div>
            </div>
          </div>

          {contrib && (
            <div className="grid grid-cols-3 gap-1.5 border border-[#303641] bg-[#0C0E12]/70 p-2 text-center text-[10px] tabular-nums">
              <div>
                <div className="text-[8px] text-[#9299A6]">HP</div>
                <div className="font-bold text-[#F3E6C9]">+{contrib.baseStats.hp}</div>
              </div>
              <div>
                <div className="text-[8px] text-[#9299A6]">ATK</div>
                <div className="font-bold text-[#F3E6C9]">+{contrib.baseStats.attack}</div>
              </div>
              <div>
                <div className="text-[8px] text-[#9299A6]">DEF</div>
                <div className="font-bold text-[#F3E6C9]">+{contrib.baseStats.defense}</div>
              </div>
            </div>
          )}

          <div className="border border-[#303641] bg-[#0C0E12]/70 p-2.5 text-[10px]">
            <div className="font-semibold uppercase tracking-[0.06em] text-[#C9A353]">
              {lang === 'th' ? 'พาสซีฟการ์ด' : 'Card Passive'}
            </div>
            <div className="mt-0.5 font-semibold text-[#F3E6C9]">
              {definition.passiveEffect.localizedName[lang]}
            </div>
            {definition.passiveEffect.localizedDescription && (
              <p className="mt-1 text-[9px] leading-snug text-[#F3E6C9]/85">
                {definition.passiveEffect.localizedDescription[lang]}
              </p>
            )}
            {passiveSummary.length > 0 && (
              <div className="mt-1 text-[9px] text-[#D4B477]">{passiveSummary.join(' · ')}</div>
            )}
          </div>

          {definition.signatureBonus && (
            <div className="border border-[#C9A353]/45 bg-[#12151B] p-2.5 text-[10px]">
              <div className="font-semibold uppercase tracking-[0.06em] text-[#C9A353]">
                {lang === 'th' ? 'โบนัสประจำตัว' : 'Signature Bonus'}
                {assocRider ? ` · ${assocRider.name}` : ''}
              </div>
              <div className="mt-0.5 font-semibold text-[#F3E6C9]">
                {definition.signatureBonus.localizedName[lang]}
              </div>
              {sigSummary.length > 0 && (
                <div className="mt-1 text-[9px] text-[#F3E6C9]/90">{sigSummary.join(' · ')}</div>
              )}
            </div>
          )}

          <div className="space-y-1.5">
            <div className="text-[9px] font-semibold uppercase tracking-[0.06em] text-[#C9A353]">
              {t.acquisitionSources}
            </div>
            <AcquisitionSourcesList sources={acquisitionSources} lang={lang} />
          </div>

          <div className="border-t border-[#303641] pt-2 text-[9px] text-[#9299A6]">
            {lang === 'th'
              ? 'ติดตั้งหรืออัปเกรดได้จากหน้า รายละเอียดไรเดอร์ → แท็บ การ์ด'
              : 'Equip or upgrade in Rider Details → Card tab.'}
          </div>
        </div>
      </div>
    );
  }

  // Stackable Entry: Materials / Fragments / Rider Cards / Future categories
  const displayName = lang === 'th' ? entry.nameTh : entry.nameEn;
  const subLabel = getEntrySubcategoryLabel(entry, lang);
  const usageMeta = getStackableUsageMeta(entry.itemDef);
  const linkedRider = entry.linkedRiderId ? RIDER_BY_ID[entry.linkedRiderId] : null;
  const isUniversalCard = entry.itemId === UNIVERSAL_RIDER_CARD_ID;

  return (
    <div
      className="flex h-full min-h-0 flex-col border border-[#303641] bg-[#181C24]"
      data-testid="universal-item-details-panel"
    >
      {onCloseDrawer && (
        <div className="flex shrink-0 items-center justify-between border-b border-[#303641] bg-[#12151B] px-3 py-1.5">
          <span className="text-[10px] font-semibold tracking-[0.06em] text-[#C9A353]">
            {t.detailsTitle}
          </span>
          <button
            type="button"
            onClick={onCloseDrawer}
            className="cursor-pointer border border-[#303641] bg-[#181C24] px-2.5 py-0.5 text-[10px] font-semibold text-[#F3E6C9]"
          >
            {t.closeDetails}
          </button>
        </div>
      )}

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {/* Artwork + Name + Rarity + Owned Quantity */}
        <div className="flex items-start gap-3 border-b border-[#303641] pb-3">
          <div className="h-16 w-16 shrink-0">
            {entry.rarity ? (
              <RarityFrame rarity={entry.rarity} size="static" animated={false} className="h-full w-full">
                <div className="flex h-full w-full items-center justify-center bg-[#12151B]">
                  <ProgressionItemIcon
                    itemId={entry.itemId}
                    alt={displayName}
                    className="h-12 w-12"
                  />
                </div>
              </RarityFrame>
            ) : (
              <div className="flex h-full w-full items-center justify-center border border-[#303641] bg-[#12151B]">
                <ProgressionItemIcon
                  itemId={entry.itemId}
                  alt={displayName}
                  className="h-12 w-12"
                />
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <h2 className="text-xs font-bold leading-snug text-[#F3E6C9]">{displayName}</h2>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-[#9299A6]">
              <span>{subLabel}</span>
              {entry.rarity && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-[#C9A353]">{entry.rarity}</span>
                </>
              )}
            </div>
            <div className="mt-2 inline-flex items-center gap-1.5 border border-[#303641] bg-[#0C0E12] px-2 py-0.5 text-[10px] tabular-nums">
              <span className="text-[#9299A6]">{t.ownedQty}:</span>
              <span className="font-bold text-[#F3E6C9]">
                ×{entry.quantity.toLocaleString()}
              </span>
            </div>
          </div>
        </div>

        {/* Linked Rider / Universal Card Info */}
        {(linkedRider || isUniversalCard) && (
          <div className="border border-[#C9A353]/50 bg-[#12151B] px-2.5 py-2">
            {linkedRider ? (
              <div className="flex items-center justify-between gap-2 text-[10px]">
                <span className="text-[#9299A6]">{t.linkedRider}</span>
                <span className="font-semibold text-[#C9A353]">
                  {linkedRider.fullName} ({linkedRider.rarity})
                </span>
              </div>
            ) : (
              <div className="text-[10px] font-semibold text-[#C9A353]">
                {t.universalRatioNote}
              </div>
            )}
          </div>
        )}

        {/* Applicable Upgrade System */}
        <div className="border border-[#303641] bg-[#0C0E12]/70 px-2.5 py-2">
          <div className="text-[9px] font-semibold uppercase tracking-[0.06em] text-[#C9A353]">
            {t.usedInSystem}
          </div>
          <div className="mt-0.5 text-xs font-semibold text-[#F3E6C9]">
            {lang === 'th' ? usageMeta.systemTh : usageMeta.systemEn}
          </div>
          <div className="mt-1 text-[10px] leading-relaxed text-[#9299A6]">
            {lang === 'th' ? usageMeta.summaryTh : usageMeta.summaryEn}
          </div>
        </div>

        {/* Description */}
        <div className="space-y-1">
          <div className="text-[9px] font-semibold uppercase tracking-[0.06em] text-[#9299A6]">
            {t.description}
          </div>
          <p className="text-[11px] leading-relaxed text-[#F3E6C9]/85">
            {entry.descriptionEn}
          </p>
        </div>

        {/* Real Acquisition Sources */}
        <div className="space-y-1.5">
          <div className="text-[9px] font-semibold uppercase tracking-[0.06em] text-[#C9A353]">
            {t.acquisitionSources}
          </div>
          <AcquisitionSourcesList
            sources={acquisitionSources}
            lang={lang}
            onNavigateToStage={onNavigateToStage}
            onNavigateToDungeon={onNavigateToDungeon}
          />
        </div>
      </div>
    </div>
  );
});
