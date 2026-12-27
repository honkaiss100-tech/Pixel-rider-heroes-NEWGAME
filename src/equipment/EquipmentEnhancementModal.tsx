/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { ProgressionItemIcon } from '../ProgressionItemIcon';
import {
  EQUIPMENT_ENHANCEMENT_MAX_LEVEL,
  EXCLUSIVE_EQUIPMENT_SLOT,
} from '../progression/equipmentDatabase';
import type {
  CommittedEquipmentEnhancementTxRecord,
  EquipmentInstance,
} from '../progression/equipmentDatabase';
import {
  createZeroEnhancementMaterialCounts,
  executeEquipmentEnhancementTransaction,
  getAvailableEnhancementMaterials,
  prepareEquipmentEnhancementTransaction,
  previewEquipmentEnhancementFromInventory,
} from '../progression/equipmentEnhancementResources';
import type {
  EquipmentEnhancementMaterialCounts,
  EquipmentEnhancementSelectionMode,
} from '../progression/equipmentEnhancementResources';
import { formatEquipmentStatValue } from '../progression/equipmentPreview';
import {
  EQUIPMENT_ENHANCEMENT_MATERIAL_ORDER,
  ITEM_BY_ID,
} from '../progression/itemDatabase';
import type {
  EquipmentEnhancementMaterialId,
  InventorySaveResult,
  PlayerInventoryState,
} from '../progression/itemDatabase';
import type { Language } from '../i18n';
import { RarityFrame } from '../RarityFrame';
import { EquipmentArtwork, EquipmentSetEmblem } from './EquipmentCard';
import { EquipmentModal } from './EquipmentModal';
import {
  EQUIPMENT_UI_TEXT,
  ROLL_QUALITY_LABELS,
  getLocalizedSetName,
  getLocalizedSlotLabel,
  getLocalizedStatLabel,
} from './equipmentI18n';

export interface EquipmentEnhancementModalProps {
  open: boolean;
  instance: EquipmentInstance | null;
  inventory: PlayerInventoryState;
  lang: Language;
  onClose: () => void;
  onCommitted: (nextInventory: PlayerInventoryState, updatedInstance: EquipmentInstance) => void;
  persistInventoryFn?: (nextInventory: PlayerInventoryState) => InventorySaveResult;
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);
  return reduced;
}

function makeTxId(instanceId: string): string {
  return `enh_${instanceId}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Shared Phase 03.5.5-F Enhancement Modal wired exclusively to C1–C3 services.
 * Preview never invokes RNG or reveals future stat types/quality.
 * Committing runs one atomic transaction; skipping the 0.65s reveal animation
 * never cancels, repeats, or rerolls a committed enhancement.
 */
export function EquipmentEnhancementModal({
  open,
  instance,
  inventory,
  lang,
  onClose,
  onCommitted,
  persistInventoryFn,
}: EquipmentEnhancementModalProps) {
  const t = EQUIPMENT_UI_TEXT[lang];
  const reducedMotion = usePrefersReducedMotion();

  const [mode, setMode] = useState<EquipmentEnhancementSelectionMode>('AUTO');
  const [targetLevel, setTargetLevel] = useState<number>(EQUIPMENT_ENHANCEMENT_MAX_LEVEL);
  const [manualSelected, setManualSelected] = useState<EquipmentEnhancementMaterialCounts>(
    createZeroEnhancementMaterialCounts
  );
  const [isPending, setIsPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [committedRecord, setCommittedRecord] =
    useState<CommittedEquipmentEnhancementTxRecord | null>(null);
  const [isRevealing, setIsRevealing] = useState(false);
  const revealTimerRef = useRef<number | null>(null);

  const clearRevealTimer = () => {
    if (revealTimerRef.current !== null) {
      window.clearTimeout(revealTimerRef.current);
      revealTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearRevealTimer();
  }, []);

  // Reset modal transient state when opened for a different item
  useEffect(() => {
    if (!open || !instance) return;
    clearRevealTimer();
    setMode('AUTO');
    setTargetLevel(Math.min(EQUIPMENT_ENHANCEMENT_MAX_LEVEL, Math.max(instance.enhancementLevel + 1, instance.enhancementLevel)));
    setManualSelected(createZeroEnhancementMaterialCounts());
    setErrorMessage(null);
    setCommittedRecord(null);
    setIsRevealing(false);
    setIsPending(false);
  }, [open, instance?.instanceId]);

  const available = useMemo(() => getAvailableEnhancementMaterials(inventory), [inventory]);

  const isMaxLevel = Boolean(instance && instance.enhancementLevel >= EQUIPMENT_ENHANCEMENT_MAX_LEVEL);
  const isExclusive = Boolean(instance && instance.slot === EXCLUSIVE_EQUIPMENT_SLOT);

  const preview = useMemo(() => {
    if (!open || !instance || isExclusive) return null;
    const res = previewEquipmentEnhancementFromInventory(instance, inventory, mode, {
      selectedMaterials: mode === 'MANUAL' ? manualSelected : undefined,
      targetLevel: mode === 'MAX' ? EQUIPMENT_ENHANCEMENT_MAX_LEVEL : targetLevel,
    });
    return res.ok ? res : null;
  }, [open, instance, isExclusive, inventory, mode, manualSelected, targetLevel]);

  const updateManualCount = (materialId: EquipmentEnhancementMaterialId, nextVal: number) => {
    const maxOwned = available[materialId] ?? 0;
    const clamped = Math.max(0, Math.min(maxOwned, Math.floor(Number.isFinite(nextVal) ? nextVal : 0)));
    setMode('MANUAL');
    setManualSelected((prev) => ({
      ...prev,
      [materialId]: clamped,
    }));
    setErrorMessage(null);
  };

  const handleReset = () => {
    setMode('MANUAL');
    setManualSelected(createZeroEnhancementMaterialCounts());
    setErrorMessage(null);
  };

  const handleEnhance = () => {
    if (!instance || isPending || !preview || preview.validationStatus !== 'READY') {
      return;
    }
    setIsPending(true);
    setErrorMessage(null);

    try {
      const txId = makeTxId(instance.instanceId);
      const effectiveTarget = mode === 'MAX' ? EQUIPMENT_ENHANCEMENT_MAX_LEVEL : targetLevel;
      const prepared = prepareEquipmentEnhancementTransaction(
        txId,
        instance,
        inventory,
        mode,
        {
          selectedMaterials: mode === 'MANUAL' ? manualSelected : undefined,
          targetLevel: effectiveTarget,
        }
      );

      if (!prepared.ok) {
        setErrorMessage(prepared.message);
        setIsPending(false);
        return;
      }

      const result = executeEquipmentEnhancementTransaction({
        transactionId: txId,
        instanceId: instance.instanceId,
        inventory,
        mode,
        selectedMaterials: mode === 'MANUAL' ? manualSelected : undefined,
        targetLevel: effectiveTarget,
        preparedTransaction: prepared.transaction,
        persistFn: persistInventoryFn,
      });

      if (!result.ok) {
        setErrorMessage(result.message);
        setIsPending(false);
        return;
      }

      onCommitted(result.inventory, result.instance);
      setCommittedRecord(result.record);
      setManualSelected(createZeroEnhancementMaterialCounts());
      setIsPending(false);

      if (reducedMotion) {
        setIsRevealing(false);
      } else {
        setIsRevealing(true);
        clearRevealTimer();
        revealTimerRef.current = window.setTimeout(() => {
          setIsRevealing(false);
          revealTimerRef.current = null;
        }, 650);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Enhancement failed.');
      setIsPending(false);
    }
  };

  const handleSkipReveal = () => {
    clearRevealTimer();
    setIsRevealing(false);
  };

  const canConfirm =
    Boolean(preview && preview.validationStatus === 'READY' && !isPending && !isMaxLevel && !isExclusive);

  return (
    <EquipmentModal
      open={open && Boolean(instance)}
      title={t.enhanceTitle}
      subtitle={
        instance
          ? `${getLocalizedSlotLabel(instance.slot, lang)} · ${instance.rarity} · +${instance.enhancementLevel}`
          : undefined
      }
      onClose={() => {
        clearRevealTimer();
        onClose();
      }}
      closeDisabled={isPending}
      maxWidthClass="max-w-2xl"
      testId="equipment-enhancement-modal"
      footer={
        committedRecord ? (
          <>
            {isRevealing ? (
              <button
                type="button"
                onClick={handleSkipReveal}
                className="cursor-pointer border border-[#D4B477] bg-[#181C24] px-4 py-2 text-xs font-semibold text-[#D4B477]"
              >
                {t.skip}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (instance && instance.enhancementLevel < EQUIPMENT_ENHANCEMENT_MAX_LEVEL) {
                    setCommittedRecord(null);
                    setMode('AUTO');
                    setTargetLevel(Math.min(EQUIPMENT_ENHANCEMENT_MAX_LEVEL, instance.enhancementLevel + 1));
                  } else {
                    onClose();
                  }
                }}
                className="cursor-pointer border border-[#303642] bg-[#181C24] px-3 py-2 text-xs font-semibold text-[#E8E9ED] hover:border-[#D4B477]"
              >
                {instance && instance.enhancementLevel < EQUIPMENT_ENHANCEMENT_MAX_LEVEL
                  ? t.enhance
                  : t.close}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                clearRevealTimer();
                onClose();
              }}
              className="cursor-pointer border border-[#D4B477] bg-[#D4B477] px-4 py-2 text-xs font-bold text-[#0C0E12]"
            >
              {t.close}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={handleReset}
              disabled={isPending || isMaxLevel || isExclusive}
              className="cursor-pointer border border-[#303642] bg-[#181C24] px-3 py-2 text-xs font-semibold text-[#9299A6] hover:border-[#D4B477] hover:text-[#E8E9ED] disabled:opacity-40"
            >
              {t.resetSelection}
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={isPending}
              className="cursor-pointer border border-[#303642] bg-[#181C24] px-3 py-2 text-xs font-semibold text-[#E8E9ED] hover:border-[#D4B477]"
            >
              {t.cancel}
            </button>
            <button
              type="button"
              onClick={handleEnhance}
              disabled={!canConfirm}
              data-action="confirm-enhance"
              className="cursor-pointer border border-[#D4B477] bg-[#D4B477] px-4 py-2 text-xs font-bold text-[#0C0E12] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {isPending ? t.enhancing : t.enhance}
            </button>
          </>
        )
      }
    >
      {instance && committedRecord ? (
        <div className="space-y-3" data-testid="enhancement-result-summary">
          <div
            className={`border border-[#D4B477] bg-[#0C0E12] p-3 text-center transition-opacity duration-300 ${
              isRevealing ? 'opacity-80 scale-[0.99]' : 'opacity-100 scale-100'
            }`}
            style={{
              transitionProperty: 'opacity, transform',
            }}
          >
            <div className="font-pixel text-[11px] tracking-[0.06em] text-[#D4B477]">
              {t.enhancementResult}
            </div>
            <div className="mt-2 flex items-center justify-center gap-3 text-lg font-bold tabular-nums">
              <span className="text-[#9299A6]">+{committedRecord.previousLevel}</span>
              <span className="text-[#D4B477]">→</span>
              <span className="text-emerald-400">+{committedRecord.projectedLevel}</span>
            </div>
            <div className="mt-1 text-[10px] text-[#9299A6] tabular-nums">
              {t.acceptedExp}: {committedRecord.acceptedExp.toLocaleString()} · {t.goldCost}:{' '}
              {committedRecord.goldCost.toLocaleString()}
              {committedRecord.refundedCredit > 0
                ? ` · ${t.refundedCredit}: ${committedRecord.refundedCredit.toLocaleString()}`
                : ''}
            </div>
          </div>

          <div className="border border-[#303642] bg-[#0C0E12]/70 p-3">
            <h3 className="text-[10px] font-semibold tracking-[0.06em] text-[#D4B477]">
              {t.milestones} ({committedRecord.executedMilestones.length})
            </h3>
            {committedRecord.executedMilestones.length === 0 ? (
              <div className="mt-2 text-[11px] text-[#9299A6]">{t.noMilestonesCrossed}</div>
            ) : (
              <div className="mt-2 divide-y divide-[#303642]/60 text-[11px]">
                {[...committedRecord.executedMilestones]
                  .sort((a, b) => a.milestone - b.milestone)
                  .map((m) => {
                    const q = ROLL_QUALITY_LABELS[m.qualityId];
                    return (
                      <div
                        key={`${m.milestone}_${m.statId}`}
                        className="flex items-center justify-between gap-2 py-1.5 tabular-nums"
                      >
                        <div className="min-w-0">
                          <span className="font-bold text-[#D4B477]">+{m.milestone}</span>{' '}
                          <span className="text-[#9299A6]">
                            [{m.action === 'UNLOCK' ? t.newUnlocks : t.existingUpgrades}]
                          </span>{' '}
                          <span className="text-[#E8E9ED]">
                            {getLocalizedStatLabel(m.statId, lang)}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <span className="font-semibold text-emerald-400">
                            +{formatEquipmentStatValue(m.statId, m.value)}
                          </span>
                          <span className="text-[10px] font-semibold" style={{ color: q.color }}>
                            {q[lang]}
                          </span>
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        </div>
      ) : instance && isMaxLevel ? (
        <div className="border border-[#D4B477]/60 bg-[#0C0E12] p-6 text-center">
          <div className="font-pixel text-xs text-[#D4B477]">{t.maxLevelReached}</div>
          <div className="mt-2 text-xs text-[#E8E9ED]">
            {getLocalizedStatLabel(instance.mainStat.statId, lang)}:{' '}
            <strong className="text-[#D4B477] tabular-nums">
              {formatEquipmentStatValue(instance.mainStat.statId, instance.mainStat.value)}
            </strong>
          </div>
        </div>
      ) : instance && (
        <div className="space-y-3">
          {/* Compact Target Equipment Visual Header */}
          <div className="flex items-center gap-2.5 border border-[#303642] bg-[#0C0E12]/70 p-2">
            <div className="h-11 w-11 shrink-0">
              <RarityFrame
                rarity={instance.rarity}
                size="icon"
                animated={false}
                className="h-full w-full"
              >
                <div className="flex h-full w-full items-center justify-center bg-[#12161D]">
                  <EquipmentArtwork
                    setId={instance.setId}
                    definitionId={instance.definitionId}
                    slot={instance.slot}
                    className="h-7 w-7"
                  />
                </div>
              </RarityFrame>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#E8E9ED]">
                <EquipmentSetEmblem setId={instance.setId} className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">
                  {getLocalizedSetName(instance.setId, lang)} · {getLocalizedSlotLabel(instance.slot, lang)}
                </span>
              </div>
              <div className="mt-0.5 text-[10px] text-[#9299A6] tabular-nums">
                {instance.rarity} · +{instance.enhancementLevel}
              </div>
            </div>
          </div>

          {/* Mode Tabs + Target Level */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex border border-[#303642] bg-[#0C0E12]">
              {(['MANUAL', 'AUTO', 'MAX'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setMode(m);
                    if (m === 'MAX') setTargetLevel(EQUIPMENT_ENHANCEMENT_MAX_LEVEL);
                    setErrorMessage(null);
                  }}
                  className={`cursor-pointer px-3 py-1.5 text-[10px] font-bold tracking-[0.04em] ${
                    mode === m
                      ? 'bg-[#D4B477] text-[#0C0E12]'
                      : 'text-[#9299A6] hover:text-[#E8E9ED]'
                  }`}
                >
                  {m === 'MANUAL' ? t.modeManual : m === 'AUTO' ? t.modeAuto : t.modeMax}
                </button>
              ))}
            </div>

            {mode !== 'MAX' && (
              <div className="flex items-center gap-2 text-[11px]">
                <label htmlFor="enhance-target-level" className="text-[#9299A6]">
                  {t.targetLevel}
                </label>
                <select
                  id="enhance-target-level"
                  value={targetLevel}
                  onChange={(e) => setTargetLevel(Number(e.target.value))}
                  className="border border-[#303642] bg-[#0C0E12] px-2 py-1 text-xs font-semibold text-[#D4B477] tabular-nums"
                >
                  {Array.from(
                    { length: EQUIPMENT_ENHANCEMENT_MAX_LEVEL - instance.enhancementLevel },
                    (_, i) => instance.enhancementLevel + i + 1
                  ).map((lvl) => (
                    <option key={lvl} value={lvl}>
                      +{lvl}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Materials Grid */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {EQUIPMENT_ENHANCEMENT_MATERIAL_ORDER.map((matId) => {
              const def = ITEM_BY_ID[matId];
              const ownedQty = available[matId] ?? 0;
              const selectedQty =
                mode === 'MANUAL'
                  ? manualSelected[matId] ?? 0
                  : preview?.selectedMaterials[matId] ?? 0;
              const consumedQty = preview?.consumedMaterials[matId] ?? 0;
              const unusedQty = preview?.unconsumedMaterials[matId] ?? 0;
              return (
                <div
                  key={matId}
                  className="flex items-center gap-2.5 border border-[#303642] bg-[#0C0E12]/70 p-2"
                >
                  <ProgressionItemIcon itemId={matId} className="h-8 w-8 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[11px] font-semibold text-[#E8E9ED]">
                      {def?.name ?? matId}
                    </div>
                    <div className="mt-0.5 text-[9px] text-[#9299A6] tabular-nums">
                      {t.owned}: {ownedQty.toLocaleString()} · {t.consumed}:{' '}
                      <span className="text-[#D4B477]">{consumedQty.toLocaleString()}</span>
                      {unusedQty > 0 ? ` · ${t.unused}: ${unusedQty.toLocaleString()}` : ''}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => updateManualCount(matId, selectedQty - 1)}
                      disabled={selectedQty <= 0}
                      className="h-6 w-6 cursor-pointer border border-[#303642] bg-[#181C24] text-xs font-bold text-[#E8E9ED] disabled:opacity-35"
                    >
                      −
                    </button>
                    <input
                      type="number"
                      min={0}
                      max={ownedQty}
                      value={selectedQty}
                      onChange={(e) => updateManualCount(matId, Number(e.target.value))}
                      aria-label={`${def?.name ?? matId} quantity`}
                      className="h-6 w-14 border border-[#303642] bg-[#181C24] px-1 text-center text-[11px] font-semibold text-[#E8E9ED] tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() => updateManualCount(matId, selectedQty + 1)}
                      disabled={selectedQty >= ownedQty}
                      className="h-6 w-6 cursor-pointer border border-[#303642] bg-[#181C24] text-xs font-bold text-[#E8E9ED] disabled:opacity-35"
                    >
                      +
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Read-only Enhancement Preview */}
          {preview && (
            <div className="space-y-2 border border-[#303642] bg-[#0C0E12]/80 p-3 text-[11px] tabular-nums">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#303642]/70 pb-2">
                <div>
                  <span className="text-[#9299A6]">{t.enhancementLevel}: </span>
                  <span className="font-semibold text-[#E8E9ED]">+{preview.currentLevel}</span>
                  <span className="mx-1.5 text-[#D4B477]">→</span>
                  <span className="font-bold text-emerald-400">+{preview.projectedLevel}</span>
                </div>
                <div>
                  <span className="text-[#9299A6]">
                    {getLocalizedStatLabel(preview.mainStatId, lang)}:{' '}
                  </span>
                  <span className="text-[#E8E9ED]">
                    {formatEquipmentStatValue(preview.mainStatId, preview.currentMainStatValue)}
                  </span>
                  <span className="mx-1 text-[#D4B477]">→</span>
                  <span className="font-bold text-emerald-400">
                    {formatEquipmentStatValue(preview.mainStatId, preview.projectedMainStatValue)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4">
                <div>
                  <div className="text-[9px] text-[#9299A6]">{t.acceptedExp}</div>
                  <div className="font-semibold text-[#E8E9ED]">
                    {preview.acceptedExp.toLocaleString()}
                  </div>
                </div>
                <div>
                  <div className="text-[9px] text-[#9299A6]">{t.goldCost}</div>
                  <div
                    className={`inline-flex items-center gap-1 font-semibold ${
                      preview.goldCost > preview.availableGold ? 'text-rose-400' : 'text-[#D4B477]'
                    }`}
                  >
                    <ProgressionItemIcon itemId="gold" className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {preview.goldCost.toLocaleString()} / {preview.availableGold.toLocaleString()}
                    </span>
                  </div>
                </div>
                <div>
                  <div className="text-[9px] text-[#9299A6]">{t.refundedCredit}</div>
                  <div className="inline-flex items-center gap-1 font-semibold text-[#E8E9ED]">
                    <ProgressionItemIcon
                      itemId="equipment_exp_credit"
                      className="h-3.5 w-3.5 shrink-0"
                    />
                    <span>{preview.refundedCredit.toLocaleString()}</span>
                  </div>
                </div>
                <div>
                  <div className="text-[9px] text-[#9299A6]">{t.milestones}</div>
                  <div className="font-semibold text-[#D4B477]">
                    {preview.pendingSubStatRollCount} ({t.newUnlocks}: {preview.pendingUnlockCount} /{' '}
                    {t.existingUpgrades}: {preview.pendingUpgradeCount})
                  </div>
                </div>
              </div>

              <div className="border-t border-[#303642]/60 pt-1.5 text-[10px] text-[#9299A6]">
                {t.previewNoRngNote}
              </div>
              {preview.validationStatus === 'INSUFFICIENT_GOLD' && (
                <div className="text-[10px] font-semibold text-rose-400">
                  {t.insufficientGold}
                </div>
              )}
            </div>
          )}

          {errorMessage && (
            <div className="border border-rose-500/60 bg-rose-950/40 px-3 py-2 text-[11px] text-rose-300">
              {errorMessage}
            </div>
          )}
        </div>
      )}
    </EquipmentModal>
  );
}
