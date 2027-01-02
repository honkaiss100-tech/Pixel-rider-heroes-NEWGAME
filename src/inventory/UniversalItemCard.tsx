/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { memo } from 'react';
import { ProgressionItemIcon } from '../ProgressionItemIcon';
import { RarityFrame } from '../RarityFrame';
import { PixelLockIcon } from '../RiderCard';
import { RIDER_BY_ID } from '../riderDatabase';
import type { Language } from '../i18n';
import { EquipmentArtwork, EquipmentSetEmblem } from '../equipment/EquipmentCard';
import { getLocalizedSetName } from '../equipment/equipmentI18n';
import { SignatureCardArt } from '../cards/SignatureCardArt';
import type { UniversalInventoryEntry } from './universalInventoryRegistry';

export interface UniversalItemCardProps {
  entry: UniversalInventoryEntry;
  selected: boolean;
  multiSelectMode?: boolean;
  checked?: boolean;
  lang: Language;
  onSelect: (entry: UniversalInventoryEntry) => void;
  onToggleCheck?: (instanceId: string) => void;
}

/**
 * Standardized pixel-art item card shared by Equipment, Materials, Fragments,
 * and extensible future inventory categories.
 *
 * Guarantees non-zero height (`min-h-[104px]`) so responsive grids never
 * collapse on mobile landscape viewports.
 */
export const UniversalItemCard = memo(function UniversalItemCard({
  entry,
  selected,
  multiSelectMode = false,
  checked = false,
  lang,
  onSelect,
  onToggleCheck,
}: UniversalItemCardProps) {
  if (entry.kind === 'equipment') {
    const { instance, equippedRiderId } = entry;
    const rider = equippedRiderId ? RIDER_BY_ID[equippedRiderId] : null;
    const setName = getLocalizedSetName(instance.setId, lang);

    const handleClick = () => {
      if (multiSelectMode && onToggleCheck) {
        onToggleCheck(instance.instanceId);
      } else {
        onSelect(entry);
      }
    };

    return (
      <button
        type="button"
        onClick={handleClick}
        data-universal-card={entry.entryKey}
        data-equipment-card={instance.instanceId}
        aria-pressed={multiSelectMode ? checked : selected}
        className="group relative flex h-[112px] min-h-[104px] w-full cursor-pointer flex-col text-left focus-visible:outline-2 focus-visible:outline-[#C9A353]"
      >
        <RarityFrame
          rarity={instance.rarity}
          size="static"
          animated={false}
          selected={selected || checked}
          className="h-full w-full"
        >
          <div className="relative flex h-full w-full flex-col justify-between bg-[#12151B] p-1.5">
            <div className="flex items-start justify-between gap-1">
              <span className="text-[10px] font-bold leading-none text-[#F3E6C9] tabular-nums">
                +{instance.enhancementLevel}
              </span>
              <div className="flex items-center gap-1">
                {instance.locked && (
                  <span className="text-[#C9A353]" aria-label="Locked" title="Locked">
                    <PixelLockIcon className="h-3 w-3" />
                  </span>
                )}
                {multiSelectMode && (
                  <span
                    className={`inline-flex h-3.5 w-3.5 items-center justify-center border text-[9px] font-bold leading-none ${
                      checked
                        ? 'border-[#C9A353] bg-[#C9A353] text-[#0C0E12]'
                        : 'border-[#525C6E] bg-[#0C0E12] text-transparent'
                    }`}
                    aria-hidden="true"
                  >
                    ✓
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-1 items-center justify-center py-0.5">
              <EquipmentArtwork
                setId={instance.setId}
                definitionId={instance.definitionId}
                slot={instance.slot}
                className="h-9 w-9 sm:h-10 sm:w-10"
              />
            </div>

            <div className="space-y-0.5 pb-2.5">
              <div className="flex items-center justify-center gap-1 text-[9px] font-medium leading-tight text-[#C9A353]">
                <EquipmentSetEmblem setId={instance.setId} className="h-3 w-3 shrink-0" />
                <span className="truncate">{setName}</span>
              </div>
              {rider && (
                <div className="truncate text-center text-[8px] leading-tight text-[#F3E6C9]/85">
                  {rider.name}
                </div>
              )}
            </div>
          </div>
        </RarityFrame>
      </button>
    );
  }

  if (entry.kind === 'signatureCard') {
    const displayName = lang === 'th' ? entry.nameTh : entry.nameEn;
    return (
      <button
        type="button"
        onClick={() => onSelect(entry)}
        data-universal-card={entry.entryKey}
        data-signature-card={entry.instance.instanceId}
        aria-pressed={selected}
        title={displayName}
        className={`group relative flex h-[132px] min-h-[124px] w-full cursor-pointer flex-col items-center justify-center bg-[#12151B] p-1 text-left transition-colors focus-visible:outline-2 focus-visible:outline-[#C9A353] ${
          selected ? 'border border-[#C9A353] ring-1 ring-[#C9A353]' : 'border border-[#303641] hover:border-[#C9A353]/70'
        }`}
      >
        <SignatureCardArt
          cardId={entry.definition.cardId}
          size="md"
          level={entry.instance.level}
          rank={entry.instance.rank}
          locked={entry.instance.locked}
          equipped={Boolean(entry.equippedRiderId)}
          lang={lang}
          className="h-full w-auto max-h-[120px]"
        />
      </button>
    );
  }

  // Stackable entry (Material / Fragment / Rider Card / Future Category)
  const displayName = lang === 'th' ? entry.nameTh : entry.nameEn;
  const qtyText =
    entry.quantity >= 100000
      ? `${Math.floor(entry.quantity / 1000)}k`
      : entry.quantity.toLocaleString();

  const innerContent = (
    <div className="relative flex h-full w-full flex-col justify-between bg-[#12151B] p-1.5">
      <div className="flex items-start justify-between gap-1">
        <span className="truncate text-[8px] font-semibold uppercase tracking-[0.04em] text-[#9299A6]">
          {entry.category === 'FRAGMENTS' ? 'CARD' : entry.itemDef.expValue ? `+${entry.itemDef.expValue}` : ''}
        </span>
        {entry.linkedRiderId && (
          <span className="shrink-0 bg-[#181C24] px-1 text-[8px] font-bold text-[#C9A353]">
            ★
          </span>
        )}
      </div>

      <div className="flex flex-1 items-center justify-center py-0.5">
        <ProgressionItemIcon
          itemId={entry.itemId}
          alt={displayName}
          className="h-10 w-10 sm:h-11 sm:w-11"
        />
      </div>

      <div className="flex items-end justify-between gap-1 pb-2.5">
        <span className="min-w-0 truncate text-[9px] font-medium leading-tight text-[#F3E6C9]/90">
          {entry.shortName}
        </span>
        <span
          className="shrink-0 border border-[#303641] bg-[#0C0E12] px-1 py-[1px] text-[9px] font-bold leading-none text-[#F3E6C9] tabular-nums"
          title={`×${entry.quantity.toLocaleString()}`}
        >
          ×{qtyText}
        </span>
      </div>
    </div>
  );

  return (
    <button
      type="button"
      onClick={() => onSelect(entry)}
      data-universal-card={entry.entryKey}
      aria-pressed={selected}
      className="group relative flex h-[112px] min-h-[104px] w-full cursor-pointer flex-col text-left focus-visible:outline-2 focus-visible:outline-[#C9A353]"
      title={displayName}
    >
      {entry.rarity ? (
        <RarityFrame
          rarity={entry.rarity}
          size="static"
          animated={false}
          selected={selected}
          className="h-full w-full"
        >
          {innerContent}
        </RarityFrame>
      ) : (
        <div
          className={`h-full w-full border ${
            selected ? 'border-[#C9A353] ring-1 ring-[#C9A353]' : 'border-[#303641]'
          }`}
        >
          {innerContent}
        </div>
      )}
    </button>
  );
});
