/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { ATTRIBUTES } from './attributeSystem';
import {
  resolveRiderCurrentRarity,
  resolveRiderStarLevel,
} from './riderDatabase';
import type { PlayerRosterSaveData, RiderDefinition, RiderFormDefinition } from './riderDatabase';
import {
  EXP_MATERIAL_ORDER,
  GOLD_ITEM_ID,
  ITEM_BY_ID,
  RIDER_CORE_ITEM_ID,
  getExpMaterialValue,
} from './progression/itemDatabase';
import type { ExpMaterialId, PlayerInventoryState } from './progression/itemDatabase';
import {
  PROGRESSION_CONFIG,
  getExpRequiredForNextLevel,
  getLevelCapForLimitBreakStage,
  getLimitBreakRomanLabel,
  normalizeEmptyMaterialSelection,
  resolveProgressionRiderId,
} from './progression/progressionConfig';
import type { CompleteMaterialSelection } from './progression/progressionConfig';
import {
  computeMaxMaterialSelection,
  executeLimitBreak,
  executeMaterialLevelUp,
  getRiderProgressionSnapshot,
  previewLimitBreak,
  previewMaterialLevelUp,
} from './progression/progressionEngine';
import type { RiderProgressionSnapshot } from './progression/progressionEngine';
import {
  calculateCharacterStats,
  compareCharacterStats,
} from './progression/statCalculator';
import type { GrowingStatKey } from './progression/statGrowthConfig';
import { ProgressionItemIcon } from './ProgressionItemIcon';
import { PixelLockIcon } from './RiderCard';
import { UI_STRINGS, useLanguage } from './i18n';

const STAT_PREVIEW_ROWS: readonly { key: GrowingStatKey; label: string }[] = [
  { key: 'hp', label: 'HP' },
  { key: 'attack', label: 'ATK' },
  { key: 'defense', label: 'DEF' },
];

export interface RiderProgressionPanelProps {
  rider: RiderDefinition;
  activeForm: RiderFormDefinition | null;
  roster: PlayerRosterSaveData;
  inventory: PlayerInventoryState;
  onCommitProgression: (
    nextRoster: PlayerRosterSaveData,
    nextInventory: PlayerInventoryState,
    targetRiderId: string
  ) => { ok: boolean; error?: string };
}

type FeedbackState =
  | { kind: 'success'; message: string }
  | { kind: 'error'; message: string }
  | null;

/**
 * Phase 03.5.1 — Integrated Level Up & Rider Limit Break UI for Character Details Status Tab.
 *
 * Strictly adheres to:
 *  - Dark Premium Pixel RPG palette (#0C0E12, #181C24, #303642, #D4B477, #E8E9ED)
 *  - Zero animations/transitions (static artwork mandate on RiderDetailsScreen)
 *  - No fabricated stat growth previews (deferred to Phase 03.5.2)
 *  - Synchronous in-flight transaction lock + snapshot check to block double-clicks & stale previews
 */
export function RiderProgressionPanel({
  rider,
  activeForm,
  roster,
  inventory,
  onCommitProgression,
}: RiderProgressionPanelProps) {
  const { lang } = useLanguage();
  const t = UI_STRINGS[lang];

  const progressionRiderId = resolveProgressionRiderId(rider.id, activeForm);
  const record = roster.ownedRiders[progressionRiderId];
  const isOwned = record?.ownershipStatus === 'OWNED';

  const [selection, setSelection] = useState<CompleteMaterialSelection>(
    normalizeEmptyMaterialSelection
  );
  const [useExpCredit, setUseExpCredit] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackState>(null);

  // Synchronous re-entrancy guard prevents duplicate transactions on rapid double-click
  const txLockRef = useRef(false);

  const snapshot: RiderProgressionSnapshot | null = useMemo(
    () => (record ? getRiderProgressionSnapshot(record) : null),
    [record]
  );

  // Reset pending selections cleanly when switching Riders / independent variants
  useEffect(() => {
    setSelection(normalizeEmptyMaterialSelection());
    setUseExpCredit(false);
    setFeedback(null);
  }, [progressionRiderId]);

  const currentLevel = snapshot?.level ?? 1;
  const currentExp = snapshot?.currentExp ?? 0;
  const currentStage = snapshot?.limitBreakStage ?? 0;
  const pendingBattleExp = snapshot?.pendingBattleExp ?? 0;
  const currentLevelCap = getLevelCapForLimitBreakStage(currentStage);
  const expRequired = getExpRequiredForNextLevel(currentLevel);
  const isAtMaxLevel = currentLevel >= PROGRESSION_CONFIG.maxLevel;
  const isAtTempLevelCap = !isAtMaxLevel && currentLevel >= currentLevelCap;

  const requestedExpCredit = useExpCredit ? inventory.expCredit : 0;

  const levelUpPreview = useMemo(
    () =>
      previewMaterialLevelUp(roster, inventory, {
        riderId: rider.id,
        form: activeForm,
        materials: selection,
        requestedExpCredit,
      }),
    [activeForm, inventory, requestedExpCredit, rider.id, roster, selection]
  );

  const limitBreakPreview = useMemo(
    () =>
      previewLimitBreak(roster, inventory, {
        riderId: rider.id,
        form: activeForm,
      }),
    [activeForm, inventory, rider.id, roster]
  );

  const currentRarity = useMemo(
    () => resolveRiderCurrentRarity(rider, roster, activeForm),
    [activeForm, rider, roster]
  );
  const currentStarLevel = useMemo(
    () => resolveRiderStarLevel(rider, roster, activeForm),
    [activeForm, rider, roster]
  );

  // Phase 03.5.2 / 03.5.3-A / 03.5.3-B — Authoritative Stat previews (same calculator as commit)
  const currentStatCalc = useMemo(
    () =>
      calculateCharacterStats(rider, {
        form: activeForm,
        level: currentLevel,
        limitBreakStage: currentStage,
        currentRarity,
        starLevel: currentStarLevel,
      }),
    [activeForm, currentLevel, currentRarity, currentStage, currentStarLevel, rider]
  );

  const levelUpStatComparison = useMemo(() => {
    const projected = calculateCharacterStats(rider, {
      form: activeForm,
      level: levelUpPreview.projectedLevel,
      limitBreakStage: currentStage,
      currentRarity,
      starLevel: currentStarLevel,
    });
    return compareCharacterStats(currentStatCalc, projected);
  }, [activeForm, currentRarity, currentStage, currentStarLevel, currentStatCalc, levelUpPreview.projectedLevel, rider]);

  const limitBreakStatComparison = useMemo(() => {
    const nextStage = limitBreakPreview.targetStage ?? currentStage;
    const projected = calculateCharacterStats(rider, {
      form: activeForm,
      level: limitBreakPreview.projectedLevelAfterPending,
      limitBreakStage: nextStage,
      currentRarity,
      starLevel: currentStarLevel,
    });
    return compareCharacterStats(currentStatCalc, projected);
  }, [
    activeForm,
    currentRarity,
    currentStage,
    currentStarLevel,
    currentStatCalc,
    limitBreakPreview.projectedLevelAfterPending,
    limitBreakPreview.targetStage,
    rider,
  ]);

  const expFillPercent = useMemo(() => {
    if (isAtMaxLevel || isAtTempLevelCap) return 100;
    if (!expRequired || expRequired <= 0) return 0;
    return Math.max(0, Math.min(100, Math.round((currentExp / expRequired) * 100)));
  }, [currentExp, expRequired, isAtMaxLevel, isAtTempLevelCap]);

  const hasAnySelection =
    selection.rider_memory_basic > 0 ||
    selection.rider_memory_advanced > 0 ||
    selection.rider_memory_premium > 0 ||
    useExpCredit;

  const handleAdjustMaterial = (id: ExpMaterialId, delta: number) => {
    setFeedback(null);
    const owned = inventory.items[id] ?? 0;
    setSelection((prev) => {
      const nextVal = Math.max(0, Math.min(owned, (prev[id] ?? 0) + delta));
      if (nextVal === prev[id]) return prev;
      return { ...prev, [id]: nextVal };
    });
  };

  const handleReset = () => {
    setFeedback(null);
    setSelection(normalizeEmptyMaterialSelection());
    setUseExpCredit(false);
  };

  const handleMax = () => {
    setFeedback(null);
    const result = computeMaxMaterialSelection(roster, inventory, rider.id, {
      form: activeForm,
      useExpCredit: true,
    });
    setSelection(result.materials);
    setUseExpCredit(result.expCreditToUse > 0);
  };

  const handleConfirmLevelUp = () => {
    if (txLockRef.current || !levelUpPreview.valid || !snapshot) return;
    txLockRef.current = true;
    try {
      const tx = executeMaterialLevelUp(roster, inventory, {
        riderId: rider.id,
        form: activeForm,
        materials: selection,
        requestedExpCredit,
        expectedSnapshot: snapshot,
      });
      if (!tx.ok || !tx.summary) {
        setFeedback({ kind: 'error', message: tx.error ?? t.txFailed });
        return;
      }
      const saveResult = onCommitProgression(
        tx.nextRoster,
        tx.nextInventory,
        tx.summary.riderId
      );
      if (!saveResult.ok) {
        setFeedback({
          kind: 'error',
          message: saveResult.error ?? t.saveFailed,
        });
        return;
      }
      setSelection(normalizeEmptyMaterialSelection());
      setUseExpCredit(false);
      setFeedback({
        kind: 'success',
        message: `LV.${tx.summary.startLevel} → LV.${tx.summary.projectedLevel} (+${tx.summary.acceptedExp.toLocaleString()} EXP)`,
      });
    } finally {
      txLockRef.current = false;
    }
  };

  const handleConfirmLimitBreak = () => {
    if (txLockRef.current || !limitBreakPreview.valid || !snapshot) return;
    txLockRef.current = true;
    try {
      const tx = executeLimitBreak(roster, inventory, {
        riderId: rider.id,
        form: activeForm,
        expectedCurrentStage: snapshot.limitBreakStage,
        expectedSnapshot: snapshot,
      });
      if (!tx.ok || !tx.summary) {
        setFeedback({ kind: 'error', message: tx.error ?? t.txFailed });
        return;
      }
      const saveResult = onCommitProgression(
        tx.nextRoster,
        tx.nextInventory,
        tx.summary.riderId
      );
      if (!saveResult.ok) {
        setFeedback({
          kind: 'error',
          message: saveResult.error ?? t.saveFailed,
        });
        return;
      }
      setSelection(normalizeEmptyMaterialSelection());
      setUseExpCredit(false);
      const roman = tx.summary.stageConfig?.roman ?? String(tx.summary.targetStage ?? '');
      setFeedback({
        kind: 'success',
        message:
          tx.summary.appliedPendingBattleExp > 0
            ? `LB ${roman} · CAP ${tx.summary.nextLevelCap} · LV.${tx.summary.projectedLevelAfterPending}`
            : `LB ${roman} · CAP ${tx.summary.nextLevelCap}`,
      });
    } finally {
      txLockRef.current = false;
    }
  };

  // Unowned read-only display
  if (!isOwned || !record || !snapshot) {
    return (
      <div className="details-panel-block">
        <div className="mb-1.5 text-[10px] font-semibold tracking-[0.08em] text-[#9299A6]">
          {t.progression}
        </div>
        <div className="flex items-center gap-2 text-xs text-[#9299A6]">
          <PixelLockIcon className="h-3.5 w-3.5 shrink-0" />
          <span>{t.progressionUnowned}</span>
        </div>
      </div>
    );
  }

  const crystalMeta = ITEM_BY_ID[limitBreakPreview.crystalItemId];
  const crystalAttrColor = ATTRIBUTES[limitBreakPreview.crystalAttribute].color;
  const goldShort = levelUpPreview.requiredGold > levelUpPreview.availableGold;
  const lbCoreShort = limitBreakPreview.ownedRiderCore < limitBreakPreview.requiredRiderCore;
  const lbCrystalShort = limitBreakPreview.ownedCrystal < limitBreakPreview.requiredCrystal;
  const lbGoldShort = limitBreakPreview.availableGold < limitBreakPreview.requiredGold;

  return (
    <div className="flex flex-col gap-2.5">
      {/* PROGRESSION SUMMARY & EXP BAR */}
      <div className="details-panel-block">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-semibold tracking-[0.08em] text-[#9299A6]">
            {t.progression}
          </span>
          <span className="text-[10px] font-semibold text-[#D4B477] tabular-nums">
            LB {getLimitBreakRomanLabel(currentStage)} / IV
          </span>
        </div>

        {/* Level & Cap readout */}
        <div className="mt-2 flex items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-1.5">
            <span className="font-pixel text-xs text-[#E8E9ED] tabular-nums">
              LV.{currentLevel}
            </span>
            <span className="text-[11px] font-semibold text-[#9299A6] tabular-nums">
              / {currentLevelCap}
            </span>
          </div>

          {!isAtMaxLevel && !isAtTempLevelCap && levelUpPreview.projectedLevel > currentLevel && (
            <span className="font-pixel text-[10px] text-[#D4B477] tabular-nums">
              → LV.{levelUpPreview.projectedLevel}
            </span>
          )}
          {isAtMaxLevel && (
            <span className="font-pixel text-[9px] text-[#D4B477]">
              {t.maxLevel}
            </span>
          )}
          {isAtTempLevelCap && (
            <span className="font-pixel text-[9px] text-[#D4B477]">
              {t.capReached}
            </span>
          )}
        </div>

        {/* Pixel EXP Progress Bar */}
        <div className="mt-1.5">
          <div
            className="prog-exp-track"
            role="progressbar"
            aria-valuenow={expFillPercent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Rider EXP progress"
          >
            <div
              className="prog-exp-fill"
              style={{
                width: `${expFillPercent}%`,
                backgroundColor: isAtMaxLevel
                  ? '#D4B477'
                  : isAtTempLevelCap
                    ? '#D4B477'
                    : '#3B82F6',
              }}
            />
          </div>
          <div className="mt-1 flex items-center justify-between text-[10px] tabular-nums">
            <span className="text-[#9299A6]">{t.exp}</span>
            <span className="font-medium text-[#E8E9ED]">
              {isAtMaxLevel
                ? t.maxLevel
                : isAtTempLevelCap
                  ? 'CAP'
                  : `${currentExp.toLocaleString()} / ${(expRequired ?? 0).toLocaleString()}`}
            </span>
          </div>
        </div>

        {/* Pending Battle EXP readout (preserved across temporary Level Caps) */}
        {pendingBattleExp > 0 && !isAtMaxLevel && (
          <div className="mt-1.5 flex items-center justify-between border-t border-[#303642]/70 pt-1.5 text-[10px] tabular-nums">
            <span className="text-[#9299A6]">{t.pendingBattleExp}</span>
            <span className="font-semibold text-[#D4B477]">
              +{pendingBattleExp.toLocaleString()}
            </span>
          </div>
        )}
      </div>

      {/* MODE A: MAX LEVEL 100 */}
      {isAtMaxLevel && (
        <div className="details-panel-block border-[#D4B477]/60">
          <div className="py-1.5 text-center">
            <div className="font-pixel text-[10px] tracking-[0.06em] text-[#D4B477]">
              {t.maxLevel}
            </div>
            <div className="mt-1 text-[10px] text-[#9299A6]">
              LV.100 · LB IV / IV
            </div>
          </div>
        </div>
      )}

      {/* MODE B: RIDER LIMIT BREAK (At temporary Level Cap 20/40/60/80) */}
      {isAtTempLevelCap && limitBreakPreview.stageConfig && (
        <div className="details-panel-block border-[#D4B477]/70">
          <div className="flex items-center justify-between gap-2">
            <span className="font-pixel text-[9px] tracking-[0.06em] text-[#D4B477]">
              {t.limitBreak} {limitBreakPreview.stageConfig.roman}
            </span>
            <span className="text-[10px] font-semibold text-[#E8E9ED] tabular-nums">
              {t.cap} {limitBreakPreview.currentLevelCap} → {limitBreakPreview.nextLevelCap}
            </span>
          </div>

          <div className="mt-2 space-y-1.5 border-t border-[#303642]/70 pt-2 text-[11px] tabular-nums">
            {/* Rider Core Requirement */}
            <div
              className="flex items-center justify-between gap-2"
              title={`${ITEM_BY_ID[RIDER_CORE_ITEM_ID]?.name} — ${ITEM_BY_ID[RIDER_CORE_ITEM_ID]?.description}`}
            >
              <span className="inline-flex min-w-0 items-center gap-1.5 text-[#E8E9ED]">
                <ProgressionItemIcon itemId={RIDER_CORE_ITEM_ID} className="h-5 w-5 shrink-0" showTooltip />
                <span className="truncate">{ITEM_BY_ID[RIDER_CORE_ITEM_ID]?.name}</span>
              </span>
              <span className={lbCoreShort ? 'font-semibold text-[#EF4444]' : 'font-semibold text-[#E8E9ED]'}>
                {limitBreakPreview.ownedRiderCore} / {limitBreakPreview.requiredRiderCore}
              </span>
            </div>

            {/* Attribute Crystal Requirement (canonical parent base Attribute) */}
            <div
              className="flex items-center justify-between gap-2"
              title={crystalMeta ? `${crystalMeta.name} — ${crystalMeta.description}` : undefined}
            >
              <span className="inline-flex min-w-0 items-center gap-1.5" style={{ color: crystalAttrColor }}>
                <ProgressionItemIcon itemId={limitBreakPreview.crystalItemId} className="h-5 w-5 shrink-0" showTooltip />
                <span className="truncate">{crystalMeta?.name}</span>
              </span>
              <span className={lbCrystalShort ? 'font-semibold text-[#EF4444]' : 'font-semibold text-[#E8E9ED]'}>
                {limitBreakPreview.ownedCrystal} / {limitBreakPreview.requiredCrystal}
              </span>
            </div>

            {/* Gold Requirement */}
            <div
              className="flex items-center justify-between gap-2"
              title={`${ITEM_BY_ID[GOLD_ITEM_ID]?.name} — ${ITEM_BY_ID[GOLD_ITEM_ID]?.description}`}
            >
              <span className="inline-flex items-center gap-1.5 text-[#D4B477]">
                <ProgressionItemIcon itemId={GOLD_ITEM_ID} className="h-4 w-4 shrink-0" showTooltip />
                <span>{t.goldLabel}</span>
              </span>
              <span className={lbGoldShort ? 'font-semibold text-[#EF4444]' : 'font-semibold text-[#E8E9ED]'}>
                {limitBreakPreview.availableGold.toLocaleString()} / {limitBreakPreview.requiredGold.toLocaleString()}
              </span>
            </div>

            {/* Projected HP / ATK / DEF Growth Preview (includes LB bonus + pending Battle EXP) */}
            {limitBreakStatComparison.hasAnyIncrease && (
              <div className="mt-1 space-y-0.5 border-t border-[#303642]/70 pt-1.5 text-[10px]">
                {STAT_PREVIEW_ROWS.map(({ key, label }) => {
                  const before = limitBreakStatComparison.before[key];
                  const after = limitBreakStatComparison.after[key];
                  const delta = limitBreakStatComparison.deltas[key];
                  if (delta <= 0) return null;
                  return (
                    <div key={key} className="flex items-center justify-between gap-2">
                      <span className="text-[#9299A6]">{label}</span>
                      <span className="font-semibold text-[#E8E9ED]">
                        {before.toLocaleString()} →{' '}
                        <span className="text-[#22C55E]">
                          {after.toLocaleString()} (+{delta.toLocaleString()})
                        </span>
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Pending Battle EXP auto-apply projection */}
            {pendingBattleExp > 0 && (
              <div className="mt-1 border-t border-[#303642]/70 pt-1.5 text-[10px]">
                <div className="flex items-center justify-between">
                  <span className="text-[#9299A6]">{t.pendingBattleExp}</span>
                  <span className="font-semibold text-[#D4B477]">
                    +{pendingBattleExp.toLocaleString()} (0 Gold)
                  </span>
                </div>
                <div className="mt-0.5 flex items-center justify-between">
                  <span className="text-[#9299A6]">{t.projectedLevel}</span>
                  <span className="font-semibold text-[#E8E9ED]">
                    LV.{currentLevel} → LV.{limitBreakPreview.projectedLevelAfterPending}
                  </span>
                </div>
                {limitBreakPreview.projectedPendingBattleExpRemaining > 0 && (
                  <div className="mt-0.5 flex items-center justify-between">
                    <span className="text-[#9299A6]">{t.remainingPendingExp}</span>
                    <span className="text-[#9299A6]">
                      +{limitBreakPreview.projectedPendingBattleExpRemaining.toLocaleString()}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleConfirmLimitBreak}
            disabled={!limitBreakPreview.valid}
            className={`prog-confirm-btn mt-2.5 ${
              limitBreakPreview.valid ? 'prog-confirm-btn-gold' : 'prog-confirm-btn-disabled'
            }`}
          >
            <span className="font-pixel text-[10px] tracking-[0.05em]">
              {t.limitBreak}
            </span>
          </button>
        </div>
      )}

      {/* MODE C: MATERIAL LEVEL UP (Below current Level Cap) */}
      {!isAtMaxLevel && !isAtTempLevelCap && (
        <div className="details-panel-block">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold tracking-[0.08em] text-[#D4B477]">
              {t.levelUp}
            </span>
            <span className="text-[10px] text-[#9299A6] tabular-nums">
              LV.{currentLevel} → LV.{levelUpPreview.projectedLevel}
            </span>
          </div>

          {/* Rider Memory Quantity Controls */}
          <div className="space-y-1.5">
            {EXP_MATERIAL_ORDER.map((matId) => {
              const def = ITEM_BY_ID[matId];
              const owned = inventory.items[matId] ?? 0;
              const qty = selection[matId] ?? 0;
              const expVal = getExpMaterialValue(matId);
              return (
                <div
                  key={matId}
                  className="prog-mat-row"
                  title={def ? `${def.name} — ${def.description}` : matId}
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <ProgressionItemIcon itemId={matId} className="h-6 w-6 shrink-0" showTooltip />
                    <div className="min-w-0 leading-tight">
                      <div className="truncate text-[10px] font-semibold text-[#E8E9ED]">
                        {def?.shortName ?? matId}
                      </div>
                      <div className="text-[9px] text-[#9299A6] tabular-nums">
                        +{expVal.toLocaleString()} EXP · x{owned}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleAdjustMaterial(matId, -1)}
                      disabled={qty <= 0}
                      aria-label={`Remove ${def?.name ?? matId}`}
                      className="prog-qty-btn"
                    >
                      -
                    </button>
                    <span className="w-6 text-center text-[11px] font-semibold text-[#E8E9ED] tabular-nums">
                      {qty}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleAdjustMaterial(matId, 1)}
                      disabled={qty >= owned}
                      aria-label={`Add ${def?.name ?? matId}`}
                      className="prog-qty-btn"
                    >
                      +
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Optional Reusable EXP Credit Row (only shown when owned) */}
          {inventory.expCredit > 0 && (
            <button
              type="button"
              onClick={() => {
                setFeedback(null);
                setUseExpCredit((v) => !v);
              }}
              aria-pressed={useExpCredit}
              className={`prog-credit-toggle mt-1.5 ${
                useExpCredit ? 'prog-credit-toggle-active' : ''
              }`}
            >
              <span className="text-[10px] font-semibold text-[#E8E9ED]">
                {t.expCredit}
              </span>
              <span className="text-[10px] font-semibold text-[#D4B477] tabular-nums">
                {useExpCredit ? 'ON · ' : ''}
                {inventory.expCredit.toLocaleString()}
              </span>
            </button>
          )}

          {/* Exact Cost, Stat Preview & Conservation Preview */}
          <div className="mt-2 space-y-1 border-t border-[#303642]/70 pt-2 text-[10px] tabular-nums">
            {levelUpStatComparison.hasAnyIncrease && (
              <div className="mb-1.5 space-y-0.5 border-b border-[#303642]/70 pb-1.5">
                {STAT_PREVIEW_ROWS.map(({ key, label }) => {
                  const before = levelUpStatComparison.before[key];
                  const after = levelUpStatComparison.after[key];
                  const delta = levelUpStatComparison.deltas[key];
                  if (delta <= 0) return null;
                  return (
                    <div key={key} className="flex items-center justify-between gap-2">
                      <span className="text-[#9299A6]">{label}</span>
                      <span className="font-semibold text-[#E8E9ED]">
                        {before.toLocaleString()} →{' '}
                        <span className="text-[#22C55E]">
                          {after.toLocaleString()} (+{delta.toLocaleString()})
                        </span>
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex items-center justify-between">
              <span className="text-[#9299A6]">{t.acceptedExp}</span>
              <span className="font-semibold text-[#E8E9ED]">
                +{levelUpPreview.acceptedExp.toLocaleString()}
              </span>
            </div>

            {levelUpPreview.totalRefundedExp > 0 && (
              <div className="flex items-center justify-between">
                <span className="text-[#9299A6]">{t.refundedExp}</span>
                <span className="font-medium text-[#D4B477]">
                  {levelUpPreview.totalRefundedExp.toLocaleString()}
                  {levelUpPreview.addedExpCredit > 0
                    ? ` (+${levelUpPreview.addedExpCredit} ${t.creditShort})`
                    : ''}
                </span>
              </div>
            )}

            <div
              className="flex items-center justify-between"
              title={`${ITEM_BY_ID[GOLD_ITEM_ID]?.name} — ${ITEM_BY_ID[GOLD_ITEM_ID]?.description}`}
            >
              <span className="inline-flex items-center gap-1 text-[#9299A6]">
                <ProgressionItemIcon itemId={GOLD_ITEM_ID} className="h-3.5 w-3.5 shrink-0" showTooltip />
                {t.requiredGold}
              </span>
              <span className={goldShort ? 'font-semibold text-[#EF4444]' : 'font-semibold text-[#D4B477]'}>
                {levelUpPreview.requiredGold.toLocaleString()}
              </span>
            </div>

            <div
              className="flex items-center justify-between"
              title={`${ITEM_BY_ID[GOLD_ITEM_ID]?.name} — ${ITEM_BY_ID[GOLD_ITEM_ID]?.description}`}
            >
              <span className="inline-flex items-center gap-1 text-[#9299A6]">
                <ProgressionItemIcon itemId={GOLD_ITEM_ID} className="h-3.5 w-3.5 shrink-0" showTooltip />
                {t.availableGold}
              </span>
              <span className="font-medium text-[#E8E9ED]">
                {levelUpPreview.availableGold.toLocaleString()}
              </span>
            </div>
          </div>

          {/* RESET / MAX Controls */}
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={handleReset}
              disabled={!hasAnySelection}
              className="prog-action-btn"
            >
              {t.reset}
            </button>
            <button
              type="button"
              onClick={handleMax}
              className="prog-action-btn prog-action-btn-gold"
            >
              {t.maxBtn}
            </button>
          </div>

          {/* Confirm LEVEL UP */}
          <button
            type="button"
            onClick={handleConfirmLevelUp}
            disabled={!levelUpPreview.valid}
            className={`prog-confirm-btn mt-1.5 ${
              levelUpPreview.valid ? 'prog-confirm-btn-gold' : 'prog-confirm-btn-disabled'
            }`}
          >
            <span className="font-pixel text-[10px] tracking-[0.05em]">
              {t.levelUp}
            </span>
          </button>
        </div>
      )}

      {/* Inline Transaction Feedback (No window.alert) */}
      {feedback && (
        <div
          role="status"
          aria-live="polite"
          className={`border px-2.5 py-1.5 text-[10px] font-medium tabular-nums ${
            feedback.kind === 'success'
              ? 'border-[#D4B477]/80 bg-[#181C24] text-[#D4B477]'
              : 'border-[#EF4444]/80 bg-[#181C24] text-[#EF4444]'
          }`}
        >
          {feedback.message}
        </div>
      )}
    </div>
  );
}
