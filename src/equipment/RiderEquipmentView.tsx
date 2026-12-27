/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { memo, useMemo } from 'react';
import { RarityFrame } from '../RarityFrame';
import {
  EQUIPMENT_SET_ORDER,
  getOwnedEquipmentInstance,
} from '../progression/equipmentDatabase';
import type {
  EquipmentLoadout,
  EquipmentSlot,
  StandardEquipmentSlot,
} from '../progression/equipmentDatabase';
import {
  formatBuildStatValue,
  resolveCurrentProjectedBuildStats,
} from '../progression/equipmentPreview';
import type { PlayerInventoryState } from '../progression/itemDatabase';
import type { RiderStats } from '../riderDatabase';
import type { Language } from '../i18n';
import { EquipmentArtwork, EquipmentSetEmblem, EquipmentSlotGlyph } from './EquipmentCard';
import {
  EQUIPMENT_UI_TEXT,
  getLocalizedRiderStatLabel,
  getLocalizedSetDesc,
  getLocalizedSetName,
  getLocalizedSlotLabel,
} from './equipmentI18n';

const STAT_DISPLAY_ORDER: readonly { key: keyof RiderStats; unit: 'FLAT' | 'PERCENT_POINTS' }[] = [
  { key: 'hp', unit: 'FLAT' },
  { key: 'attack', unit: 'FLAT' },
  { key: 'defense', unit: 'FLAT' },
  { key: 'speed', unit: 'FLAT' },
  { key: 'criticalRate', unit: 'PERCENT_POINTS' },
  { key: 'criticalDamage', unit: 'PERCENT_POINTS' },
  { key: 'effectHitRate', unit: 'PERCENT_POINTS' },
  { key: 'effectResistance', unit: 'PERCENT_POINTS' },
  { key: 'blockRate', unit: 'PERCENT_POINTS' },
  { key: 'healingBonus', unit: 'PERCENT_POINTS' },
];

function SlotButton({
  slot,
  loadout,
  inventory,
  lang,
  onClick,
  positionClass,
  inactivePlaceholder = false,
}: {
  slot: EquipmentSlot;
  loadout: EquipmentLoadout;
  inventory: PlayerInventoryState;
  lang: Language;
  onClick?: () => void;
  positionClass: string;
  inactivePlaceholder?: boolean;
}) {
  const t = EQUIPMENT_UI_TEXT[lang];
  const instanceId = loadout[slot];
  const instance = instanceId ? getOwnedEquipmentInstance(inventory, instanceId) : null;

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={inactivePlaceholder}
      data-equipment-slot={slot}
      aria-label={`${getLocalizedSlotLabel(slot, lang)}${
        inactivePlaceholder
          ? ` (${t.exclusivePhaseNote})`
          : instance
            ? ` ${instance.rarity} +${instance.enhancementLevel}`
            : ` (${t.emptySlot})`
      }`}
      title={inactivePlaceholder ? t.exclusivePhaseNote : getLocalizedSlotLabel(slot, lang)}
      className={`absolute ${positionClass} z-10 flex h-[74px] w-[74px] flex-col items-center justify-center sm:h-[82px] sm:w-[82px] ${
        inactivePlaceholder ? 'cursor-not-allowed opacity-70' : 'cursor-pointer hover:brightness-110'
      }`}
    >
      <RarityFrame
        rarity={instance?.rarity ?? null}
        size="static"
        animated={false}
        className="h-full w-full"
      >
        <div className="relative flex h-full w-full flex-col items-center justify-center bg-[#12161D]/90 p-1">
          {instance ? (
            <>
              <span className="absolute left-1 top-1 text-[9px] font-bold leading-none text-[#E8E9ED] tabular-nums">
                +{instance.enhancementLevel}
              </span>
              <EquipmentArtwork
                setId={instance.setId}
                definitionId={instance.definitionId}
                slot={slot}
                className="h-8 w-8 sm:h-9 sm:w-9"
              />
              <span className="mt-0.5 max-w-full truncate pb-2 text-[8px] font-medium text-[#D4B477]">
                {getLocalizedSetName(instance.setId, lang)}
              </span>
            </>
          ) : (
            <>
              <EquipmentSlotGlyph
                slot={slot}
                color={inactivePlaceholder ? '#525C6E' : '#9299A6'}
                className="h-6 w-6 opacity-75"
              />
              <span className="mt-1 text-[8px] font-semibold leading-tight text-[#9299A6]">
                {inactivePlaceholder ? t.exclusivePlaceholder : getLocalizedSlotLabel(slot, lang)}
              </span>
              {inactivePlaceholder && (
                <span className="text-[7px] leading-tight text-[#525C6E]">
                  {t.exclusivePhaseNote}
                </span>
              )}
            </>
          )}
        </div>
      </RarityFrame>
    </button>
  );
}

/**
 * Overlay slots positioned around the static transparent Rider Full Art in Section C.
 * Does NOT wrap or animate the Full Art image.
 */
export const EquipmentStageSlotsOverlay = memo(function EquipmentStageSlotsOverlay({
  loadout,
  inventory,
  lang,
  onOpenSlot,
}: {
  loadout: EquipmentLoadout;
  inventory: PlayerInventoryState;
  lang: Language;
  onOpenSlot: (slot: StandardEquipmentSlot) => void;
}) {
  return (
    <div className="pointer-events-none absolute inset-0" data-testid="equipment-stage-slots">
      <div className="pointer-events-auto">
        <SlotButton
          slot="weapon"
          loadout={loadout}
          inventory={inventory}
          lang={lang}
          onClick={() => onOpenSlot('weapon')}
          positionClass="left-3 top-6 sm:left-4 sm:top-10"
        />
        <SlotButton
          slot="armor"
          loadout={loadout}
          inventory={inventory}
          lang={lang}
          onClick={() => onOpenSlot('armor')}
          positionClass="bottom-20 left-3 sm:bottom-24 sm:left-4"
        />
        <SlotButton
          slot="accessory"
          loadout={loadout}
          inventory={inventory}
          lang={lang}
          onClick={() => onOpenSlot('accessory')}
          positionClass="right-3 top-6 sm:right-4 sm:top-10"
        />
        <SlotButton
          slot="boots"
          loadout={loadout}
          inventory={inventory}
          lang={lang}
          onClick={() => onOpenSlot('boots')}
          positionClass="bottom-20 right-3 sm:bottom-24 sm:right-4"
        />
        <SlotButton
          slot="exclusive"
          loadout={loadout}
          inventory={inventory}
          lang={lang}
          positionClass="bottom-3 left-1/2 -translate-x-1/2"
          inactivePlaceholder
        />
      </div>
    </div>
  );
});

/**
 * Right-column (Section D) Equipment summary showing Projected Build Stats,
 * active/incomplete Set Bonuses, Special Effects, and Inventory button.
 */
export const RiderEquipmentSummaryPanel = memo(function RiderEquipmentSummaryPanel({
  progressionStats,
  loadout,
  inventory,
  collectibleId,
  isOwned,
  inheritsFromParent,
  isIndependentVariant,
  lang,
  onOpenInventory,
  onOpenSetInfo,
}: {
  progressionStats: RiderStats;
  loadout: EquipmentLoadout;
  inventory: PlayerInventoryState;
  collectibleId: string;
  isOwned: boolean;
  inheritsFromParent: boolean;
  isIndependentVariant: boolean;
  lang: Language;
  onOpenInventory: () => void;
  onOpenSetInfo: () => void;
}) {
  const t = EQUIPMENT_UI_TEXT[lang];

  const resolved = useMemo(
    () => resolveCurrentProjectedBuildStats(progressionStats, loadout, inventory, collectibleId),
    [progressionStats, loadout, inventory, collectibleId]
  );

  const presentSets = resolved.setResolution.allPresentSets;
  const activeTwoCount = resolved.setResolution.activeSets.reduce(
    (sum, s) => sum + (s.requiredPieces === 2 ? s.activeStacks : 0),
    0
  );
  const activeTwoUnique = new Set(
    resolved.setResolution.activeSets
      .filter((s) => s.requiredPieces === 2)
      .map((s) => s.setId)
  ).size;
  const hasFourPiece = resolved.setResolution.activeSets.some((s) => s.requiredPieces === 4);

  const comboTag = hasFourPiece
    ? t.activeFourPiece
    : activeTwoCount >= 2 && activeTwoUnique === 1
      ? t.doubleTwoPiece
      : activeTwoUnique >= 2
        ? t.mixedTwoPiece
        : null;

  return (
    <div className="flex h-full flex-col gap-2.5" data-testid="equipment-summary-panel">
      {/* Header + Inventory Action */}
      <div className="details-panel-block">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="font-pixel text-[10px] tracking-[0.06em] text-[#D4B477]">
              {t.projectedBuildStats}
            </div>
            <div className="mt-0.5 text-[9px] text-[#9299A6]">{t.previewOnlyBadge}</div>
          </div>
          <button
            type="button"
            onClick={onOpenInventory}
            data-action="open-equipment-inventory"
            className="shrink-0 cursor-pointer border border-[#D4B477] bg-[#D4B477] px-3 py-1.5 text-[10px] font-bold text-[#0C0E12] hover:bg-[#e1c48d]"
          >
            {t.openInventory}
          </button>
        </div>

        {(inheritsFromParent || isIndependentVariant || !isOwned) && (
          <div className="mt-2 border-t border-[#303642]/70 pt-1.5 text-[9px] text-[#D4B477]">
            {!isOwned
              ? t.unownedReadOnly
              : isIndependentVariant
                ? t.independentFormLoadout
                : t.sharedFormLoadout}
          </div>
        )}
      </div>

      {/* Projected Build Stats Table */}
      <div className="details-panel-block">
        <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] tabular-nums">
          {STAT_DISPLAY_ORDER.map(({ key, unit }) => {
            const baseVal = progressionStats[key];
            const projVal = resolved.buildStats[key];
            const delta = Math.round((projVal - baseVal) * 100) / 100;
            return (
              <div
                key={key}
                className="flex items-center justify-between gap-1 border-b border-[#303642]/45 py-1"
              >
                <span className="truncate text-[10px] text-[#9299A6]">
                  {getLocalizedRiderStatLabel(key, lang)}
                </span>
                <span className="shrink-0 font-semibold text-[#E8E9ED]">
                  {formatBuildStatValue(projVal, unit)}
                  {delta !== 0 && (
                    <span
                      className={`ml-1 text-[9px] ${
                        delta > 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      ({delta > 0 ? '+' : ''}
                      {unit === 'PERCENT_POINTS' ? `${delta}pp` : delta})
                    </span>
                  )}
                </span>
              </div>
            );
          })}
        </div>

        {/* Special Effects separated explicitly */}
        <div className="mt-2.5 border-t border-[#303642] pt-2">
          <div className="flex items-center justify-between text-[9px]">
            <span className="font-semibold text-[#D4B477]">{t.specialEffects}</span>
            <span className="text-[#9299A6]">{t.specialEffectInactive}</span>
          </div>
          <div className="mt-1 grid grid-cols-2 gap-2 text-[10px] tabular-nums">
            {resolved.specialEffects.map((fx) => (
              <div
                key={fx.effectId}
                className="flex items-center justify-between border border-[#303642]/70 bg-[#0C0E12]/60 px-2 py-1"
              >
                <span className="text-[#9299A6]">
                  {fx.effectId === 'def_ignore' ? t.defIgnore : t.lifesteal}
                </span>
                <span className="font-semibold text-[#E8E9ED]">{fx.currentPercent}%</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Active & Incomplete Set Bonuses */}
      <div className="details-panel-block">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-semibold tracking-[0.06em] text-[#D4B477]">
            {t.setBonuses}
            {comboTag ? ` · ${comboTag}` : ''}
          </span>
          <button
            type="button"
            onClick={onOpenSetInfo}
            className="cursor-pointer text-[10px] text-[#9299A6] hover:text-[#E8E9ED]"
          >
            {t.setInfo}
          </button>
        </div>

        {presentSets.length === 0 ? (
          <div className="mt-2 text-[11px] text-[#9299A6]">{t.noActiveSets}</div>
        ) : (
          <div className="mt-2 divide-y divide-[#303642]/60 text-[11px]">
            {[...presentSets]
              .sort(
                (a, b) =>
                  EQUIPMENT_SET_ORDER.indexOf(a.setId) - EQUIPMENT_SET_ORDER.indexOf(b.setId)
              )
              .map((entry) => {
                const isActive = entry.activeStacks > 0;
                return (
                  <div key={entry.setId} className="py-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex min-w-0 items-center gap-1.5 font-semibold ${
                          isActive ? 'text-[#E8E9ED]' : 'text-[#9299A6]'
                        }`}
                      >
                        <EquipmentSetEmblem
                          setId={entry.setId}
                          className={`h-4 w-4 shrink-0 ${isActive ? '' : 'opacity-45'}`}
                        />
                        <span className="truncate">
                          {getLocalizedSetName(entry.setId, lang)}{' '}
                          <span className="text-[10px] font-normal tabular-nums">
                            ({entry.equippedPieces}/{entry.requiredPieces})
                          </span>
                        </span>
                      </span>
                      <span
                        className={`text-[10px] font-semibold ${
                          isActive ? 'text-emerald-400' : 'text-[#9299A6]'
                        }`}
                      >
                        {isActive
                          ? `${t.activated}${entry.activeStacks > 1 ? ` ×${entry.activeStacks}` : ''}`
                          : t.incomplete}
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
      </div>
    </div>
  );
});
